import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import vm from 'node:vm'

const here = dirname(fileURLToPath(import.meta.url))
const source = await readFile(join(here, '..', 'client.js'), 'utf8')

let definition
const sandbox = {
  window: { __ModuleLoader__: { load(def) { definition = def } } },
  console,
  setTimeout,
  clearTimeout,
  document: {
    head: { appendChild(node) { return node } },
    createElement(tag) {
      return { tag, textContent: '', setAttribute() {}, remove() {} }
    },
  },
}
vm.runInNewContext(source, sandbox)

const identityHook = value => value
const fakeReact = {
  createElement(type, props, ...children) { return { type, props, children } },
  Fragment: Symbol('Fragment'),
  useCallback: identityHook,
  useEffect() {},
  useId: () => 'id',
  useLayoutEffect() {},
  useRef: value => ({ current: value }),
  useState: value => [value, () => {}],
  useSyncExternalStore: (subscribe, getSnapshot) => getSnapshot(),
}
const client = definition.factory(id => (id === 'react' ? fakeReact : { createPortal() {} }))
const I = client.__dshWorkplacePresetInternals

// Values returned from the vm realm have foreign prototypes; round-trip them before deepStrictEqual.
const plain = value => JSON.parse(JSON.stringify(value))

function t(key, params) {
  let text = I.ZH[key] ?? key
  if (params) {
    for (const [name, value] of Object.entries(params)) text = text.split(`{${name}}`).join(String(value))
  }
  return text
}

function statePayload(overrides = {}) {
  return {
    presets: [
      { id: 'p1', name: 'One' },
      { id: 'p2', name: 'Two', description: 'fast' },
    ],
    defaultPresetId: 'p1',
    workspacePresets: { w1: 'p2' },
    subagentPreset: 'p2',
    ...overrides,
  }
}

function fakeConnection(handlers) {
  const calls = []
  return {
    calls,
    rpc: {
      async call(channel, endpoint, payload, signal) {
        calls.push({ channel, endpoint, payload, signal })
        const handler = handlers[endpoint]
        if (typeof handler !== 'function') return { ok: false, error: { code: 'unknown-endpoint', message: 'no handler' } }
        return await handler(payload)
      },
    },
  }
}

test('client bundle definition exposes its internals and dictionaries', () => {
  assert.equal(definition.id, 'dsh-workplace-preset')
  assert.ok(I)
  assert.equal(Object.keys(I.ZH).length, Object.keys(I.EN).length)
  for (const key of Object.keys(I.ZH)) assert.ok(Object.hasOwn(I.EN, key), `missing EN key ${key}`)
})

test('normalizeRoutingState drops broken and duplicate presets and sanitizes maps', () => {
  const snapshot = I.normalizeRoutingState({
    presets: [
      { id: 'p1', name: 'One' },
      { id: 'bad', name: 'Bad', broken: 'cannot load' },
      { id: 'p1', name: 'Duplicate' },
      { id: 'p2', name: '  ' },
      { id: '' },
      null,
    ],
    defaultPresetId: 'bad',
    workspacePresets: { w1: 'p1', w2: '', w3: 7 },
    subagentPreset: '',
  })
  assert.equal(snapshot.phase, 'ready')
  assert.deepEqual(plain(snapshot.presets), [
    { id: 'p1', name: 'One', description: '' },
    { id: 'p2', name: 'p2', description: '' },
  ])
  assert.equal(snapshot.defaultPresetId, null)
  assert.deepEqual(plain(snapshot.workspacePresets), { w1: 'p1' })
  assert.equal(snapshot.subagentPreset, null)
})

test('effective defaults ignore ids that are no longer healthy', () => {
  const snapshot = I.normalizeRoutingState(statePayload({ workspacePresets: { w1: 'p2', w2: 'gone' }, subagentPreset: 'gone' }))
  assert.equal(I.effectiveWorkspaceDefault(snapshot, 'w1'), 'p2')
  assert.equal(I.effectiveWorkspaceDefault(snapshot, 'w2'), null)
  assert.equal(I.effectiveWorkspaceDefault(snapshot, 'missing'), null)
  assert.equal(I.effectiveSubagentDefault(snapshot), null)
  assert.equal(I.presetName(snapshot, 'p2'), 'Two')
  assert.equal(I.presetName(snapshot, 'unknown'), 'unknown')
})

test('routing client loads lazily, resolves workspace defaults, and saves through RPC', async () => {
  let state = statePayload()
  const connection = fakeConnection({
    state: async () => ({ ok: true, value: state }),
    setWorkspaceDefault: async (payload) => {
      if (payload.presetId === null) delete state.workspacePresets[payload.workspaceId]
      else state.workspacePresets[payload.workspaceId] = payload.presetId
      return { ok: true, value: state }
    },
    setSubagentDefault: async (payload) => {
      state.subagentPreset = payload.presetId
      return { ok: true, value: state }
    },
  })
  const routing = I.createRoutingClient(connection)
  assert.equal(routing.getSnapshot().phase, 'idle')

  let notifications = 0
  const off = routing.subscribe(() => { notifications += 1 })
  const snapshot = await routing.load(false)
  assert.equal(snapshot.phase, 'ready')
  assert.equal(snapshot.workspacePresets.w1, 'p2')
  assert.ok(notifications >= 2, 'loading and ready states notify subscribers')

  // A ready snapshot is not fetched again unless forced.
  const stateCalls = connection.calls.filter(call => call.endpoint === 'state').length
  await routing.load(false)
  assert.equal(connection.calls.filter(call => call.endpoint === 'state').length, stateCalls)

  assert.equal(await routing.resolveWorkspaceDefault('w1'), 'p2')
  assert.equal(await routing.resolveWorkspaceDefault('w2'), undefined)

  await routing.saveWorkspaceDefault('w1', null)
  assert.equal(routing.getSnapshot().workspacePresets.w1, undefined)
  assert.equal(await routing.resolveWorkspaceDefault('w1'), undefined)

  await routing.saveSubagentDefault('p1')
  assert.equal(routing.getSnapshot().subagentPreset, 'p1')
  off()
  const before = notifications
  await routing.saveSubagentDefault(null)
  assert.equal(notifications, before, 'unsubscribed listeners stop receiving updates')
  assert.equal(routing.getSnapshot().subagentPreset, null)
})

test('routing client reports load errors, retries, and never throws from resolve', async () => {
  let fail = true
  let stateCalls = 0
  const connection = fakeConnection({
    state: async () => {
      stateCalls += 1
      return fail ? { ok: false, error: { code: 'internal-error', message: 'boom' } } : { ok: true, value: statePayload() }
    },
  })
  const routing = I.createRoutingClient(connection)
  assert.equal(await routing.resolveWorkspaceDefault('w1'), undefined)
  assert.equal(routing.getSnapshot().phase, 'error')
  assert.match(routing.getSnapshot().error, /boom/)

  fail = false
  const snapshot = await routing.load(false)
  assert.equal(snapshot.phase, 'ready')
  assert.equal(stateCalls, 2)
  assert.equal(await routing.resolveWorkspaceDefault('w1'), 'p2')

  await routing.load(true)
  assert.equal(stateCalls, 3)
})

test('a mutation committed while an initial state load is pending wins over the stale load', async () => {
  let releaseState
  const staleState = statePayload({ workspacePresets: { w1: 'p1' } })
  const freshState = statePayload({ workspacePresets: {}, subagentPreset: 'p2' })
  const connection = fakeConnection({
    state: () => new Promise((resolve) => { releaseState = () => resolve({ ok: true, value: staleState }) }),
    setWorkspaceDefault: async () => ({ ok: true, value: freshState }),
  })
  const routing = I.createRoutingClient(connection)
  const pendingLoad = routing.load(false)
  await routing.saveWorkspaceDefault('w1', null)
  assert.equal(routing.getSnapshot().workspacePresets.w1, undefined)
  releaseState()
  await pendingLoad
  assert.equal(routing.getSnapshot().workspacePresets.w1, undefined, 'stale load must not overwrite newer mutation')
})

class FakeUiWorkspace {
  constructor() {
    this.calls = []
  }

  async openWorkspaceSession(workspaceId, beforeOpen, options) {
    this.calls.push({ session: 'open', workspaceId, beforeOpen, options })
    return undefined
  }

  openWorkspace(workspaceId, beforeOpen, options = {}) {
    return this.openWorkspaceSession(workspaceId, beforeOpen, options)
  }

  connectBlank(workspaceId, options) {
    this.calls.push({ session: 'connectBlank', workspaceId, options })
    return Promise.resolve('session-id')
  }

  connectWorkspace(workspaceId, options = {}) {
    return this.connectBlank(workspaceId, options)
  }

  startSession(workspaceId) {
    // Mirrors DSH: startSession calls this.openWorkspace, so the own-property wrapper must run.
    return this.openWorkspace(workspaceId, undefined, {})
  }
}

function fakeRouting(defaults) {
  const saves = []
  return {
    saves,
    async resolveWorkspaceDefault(workspaceId) {
      if (defaults instanceof Error) throw defaults
      return defaults[workspaceId]
    },
    async saveWorkspaceDefault(workspaceId, presetId) {
      saves.push([workspaceId, presetId])
    },
  }
}

test('installWorkspaceRouting injects workspace defaults without overriding explicit presets', async () => {
  const ui = new FakeUiWorkspace()
  const routing = fakeRouting({ w1: 'p2', w2: undefined })
  const dispose = I.installWorkspaceRouting(ui, routing)

  const beforeOpen = () => {}
  await ui.openWorkspace('w1', beforeOpen)
  assert.equal(ui.calls.at(-1).options.agentPreset, 'p2')
  assert.equal(ui.calls.at(-1).beforeOpen, beforeOpen)

  await ui.openWorkspace('w1', undefined, { agentPreset: 'p1' })
  assert.equal(ui.calls.at(-1).options.agentPreset, 'p1', 'explicit preset is preserved')

  await ui.openWorkspace('w2')
  assert.equal(ui.calls.at(-1).options.agentPreset, undefined, 'workspaces without a default are untouched')

  await ui.connectWorkspace('w1')
  assert.equal(ui.calls.at(-1).options.agentPreset, 'p2')

  await ui.startSession('w1')
  assert.equal(ui.calls.at(-1).options.agentPreset, 'p2')

  // A second installation must not stack wrappers.
  const resolveCount = []
  const countingRouting = {
    async resolveWorkspaceDefault(workspaceId) { resolveCount.push(workspaceId); return 'p1' },
  }
  const noop = I.installWorkspaceRouting(ui, countingRouting)
  await ui.openWorkspace('w1')
  assert.equal(resolveCount.length, 0, 'existing wrapper is detected, no double wrapping')
  noop()

  dispose()
  assert.equal(Object.hasOwn(ui, 'openWorkspace'), false)
  assert.equal(Object.hasOwn(ui, 'connectWorkspace'), false)
  await ui.openWorkspace('w1')
  assert.equal(ui.calls.at(-1).options.agentPreset, undefined)
  await ui.connectWorkspace('w1')
  assert.equal(ui.calls.at(-1).options.agentPreset, undefined)
  dispose()
})

test('installWorkspaceRouting tolerates routing failures and restores third-party own wrappers', async () => {
  const ui = new FakeUiWorkspace()
  const ownOpen = async function ownOpen(workspaceId, beforeOpen, options = {}) {
    ui.calls.push({ session: 'own', workspaceId, options })
  }
  ui.openWorkspace = ownOpen
  const routing = fakeRouting(new Error('rpc down'))
  const dispose = I.installWorkspaceRouting(ui, routing)
  await ui.openWorkspace('w1')
  assert.equal(ui.calls.at(-1).session, 'own')
  assert.deepEqual(plain(ui.calls.at(-1).options), {}, 'failure falls back to original call')
  dispose()
  assert.equal(ui.openWorkspace, ownOpen, 'pre-existing own method is restored')
  assert.equal(I.installWorkspaceRouting(null, routing)(), undefined)
})

test('workspace menu lists healthy presets with the effective check mark and persists picks', async () => {
  const snapshot = I.normalizeRoutingState(statePayload({
    presets: [
      { id: 'p1', name: 'One' },
      { id: 'p2', name: 'Two' },
      { id: 'bad', name: 'Bad', broken: 'x' },
    ],
    workspacePresets: { w1: 'p2' },
  }))
  const routing = fakeRouting({})
  const notified = []
  const actions = I.buildWorkspaceMenuActions(snapshot, { workspaceId: 'w1', path: 'C:\\w', displayTitle: 'Work' }, routing, t, text => notified.push(text))
  assert.equal(actions.length, 1)
  assert.equal(actions[0].label, I.ZH.menuParent)
  const children = actions[0].children
  assert.deepEqual(plain(children.map(child => child.id)), ['follow-global', 'preset:p1', 'preset:p2'])
  assert.equal(children[0].label.startsWith('✓'), false)
  assert.equal(children[1].label, 'One · 全局默认')
  assert.equal(children[2].label, '✓ Two')
  assert.equal(children[0].failureLabel, I.ZH.saveFailed)

  await children[0].run()
  await children[2].run()
  assert.deepEqual(plain(routing.saves), [['w1', null], ['w1', 'p2']])
  assert.deepEqual(notified, ['已保存', '已保存'])

  const follow = I.buildWorkspaceMenuActions(snapshot, { workspaceId: 'unset' }, routing, t, () => {})
  assert.equal(follow[0].children[0].label.startsWith('✓ '), true, 'follow-global is checked when no healthy default is stored')
  assert.equal(I.buildWorkspaceMenuActions(snapshot, {}, routing, t, () => {}).length, 0)
  assert.equal(I.buildWorkspaceMenuActions({ phase: 'idle' }, { workspaceId: 'w1' }, routing, t, () => {}).length, 0)
})

test('popover option models describe follow-global, default badge, and subagent inherit rows', () => {
  const snapshot = I.normalizeRoutingState(statePayload())
  const wsItems = I.workspaceItems(snapshot, t)
  assert.equal(wsItems[0].title, I.ZH.followGlobal)
  assert.equal(wsItems[0].subtitle, '当前全局默认：One')
  assert.equal(wsItems[1].badge, '全局默认')
  assert.equal(wsItems[2].badge, undefined)
  assert.equal(wsItems[2].titleAttr, 'fast')

  const subItems = I.subagentItems(snapshot, t)
  assert.equal(subItems[0].title, I.ZH.subagentInherit)
  assert.equal(subItems[0].value, null)
  assert.equal(subItems[1].value, 'p1')
  assert.equal(I.followOptionLabel(snapshot, t), '跟随全局默认（One）')
  const noDefault = I.normalizeRoutingState(statePayload({ defaultPresetId: null }))
  assert.equal(I.followOptionLabel(noDefault, t), I.ZH.followGlobalOption)
})

/* ---------- deferred preset special mode ---------- */

test('normalizeRoutingState parses the deferred toggle and keeps only healthy presets in priority order', () => {
  let snapshot = I.normalizeRoutingState(statePayload())
  assert.equal(snapshot.deferredEnabled, false)
  assert.deepEqual(plain(snapshot.deferredPriority), [])

  snapshot = I.normalizeRoutingState(statePayload({
    deferred: { enabled: true, priority: ['p2', 'bad', 'gone', 'p2', 7, 'p1'] },
  }))
  assert.equal(snapshot.deferredEnabled, true)
  assert.deepEqual(plain(snapshot.deferredPriority), ['p2', 'p1'])

  snapshot = I.normalizeRoutingState(statePayload({ deferred: { enabled: 'yes', priority: 'p1' } }))
  assert.equal(snapshot.deferredEnabled, false)
  assert.deepEqual(plain(snapshot.deferredPriority), [])
})

test('deferred priority helpers order included presets first and move or toggle them safely', () => {
  const snapshot = I.normalizeRoutingState(statePayload({
    presets: [
      { id: 'p1', name: 'One' },
      { id: 'p2', name: 'Two' },
      { id: 'p3', name: 'Three' },
    ],
    deferred: { enabled: true, priority: ['p3', 'p1'] },
  }))
  const items = I.orderedDeferredPresets(snapshot)
  assert.deepEqual(plain(items.map(item => [item.preset.id, item.included, item.rank])), [
    ['p3', true, 0],
    ['p1', true, 1],
    ['p2', false, null],
  ])

  assert.deepEqual(plain(I.buildDeferredPriorityAfterToggle(snapshot, 'p2', true)), ['p3', 'p1', 'p2'])
  assert.deepEqual(plain(I.buildDeferredPriorityAfterToggle(snapshot, 'p1', false)), ['p3'])
  assert.deepEqual(plain(I.buildDeferredPriorityAfterToggle(snapshot, 'gone', true)), ['p3', 'p1'])
  assert.deepEqual(plain(I.buildDeferredPriorityAfterToggle(snapshot, 'p2', false)), ['p3', 'p1'])

  assert.deepEqual(plain(I.buildDeferredPriorityAfterMove(snapshot, 'p3', 'up')), ['p3', 'p1'], 'top item cannot move up')
  assert.deepEqual(plain(I.buildDeferredPriorityAfterMove(snapshot, 'p3', 'down')), ['p1', 'p3'])
  assert.deepEqual(plain(I.buildDeferredPriorityAfterMove(snapshot, 'p1', 'up')), ['p1', 'p3'])
  assert.deepEqual(plain(I.buildDeferredPriorityAfterMove(snapshot, 'p1', 'down')), ['p3', 'p1'], 'bottom item cannot move down')
  assert.deepEqual(plain(I.buildDeferredPriorityAfterMove(snapshot, 'p2', 'up')), ['p3', 'p1'], 'excluded item is not movable')
})

test('routing client saves deferred mode and priority and routes with session text and signal', async () => {
  let state = statePayload()
  const routeCalls = []
  const connection = fakeConnection({
    state: async () => ({ ok: true, value: state }),
    setDeferredMode: async (payload) => {
      const currentPriority = state.deferred?.priority ?? []
      state = {
        ...state,
        deferred: { enabled: payload.enabled, priority: payload.enabled === true && currentPriority.length === 0 ? ['p1', 'p2'] : currentPriority },
      }
      return { ok: true, value: state }
    },
    setDeferredPriority: async (payload) => {
      state = { ...state, deferred: { enabled: state.deferred?.enabled === true, priority: payload.presetIds } }
      return { ok: true, value: state }
    },
    route: async (payload) => {
      routeCalls.push(payload)
      return { ok: true, value: { routed: true, presetId: 'p2', source: 'model' } }
    },
  })
  const routing = I.createRoutingClient(connection)
  await routing.load(false)

  let snapshot = await routing.saveDeferredMode(true)
  assert.equal(snapshot.deferredEnabled, true)
  assert.deepEqual(plain(snapshot.deferredPriority), ['p1', 'p2'])
  snapshot = await routing.saveDeferredPriority(['p2', 'p1'])
  assert.deepEqual(plain(snapshot.deferredPriority), ['p2', 'p1'])

  const signal = new AbortController().signal
  const result = await routing.route('session-1', 'hello', signal)
  assert.deepEqual(plain(result), { routed: true, presetId: 'p2', source: 'model' })
  assert.deepEqual(plain(routeCalls), [{ sessionId: 'session-1', text: 'hello' }])
  const routeCall = connection.calls.find(call => call.endpoint === 'route')
  assert.equal(routeCall.channel, '/workplace-preset')
  assert.equal(routeCall.signal, signal, 'the send signal is forwarded to the host route')
})

test('installWorkspaceRouting leaves the preset open while deferred mode is on', async () => {
  const ui = new FakeUiWorkspace()
  const base = fakeRouting({ w1: 'p2' })
  let deferredEnabled = true
  const routing = { ...base, getSnapshot: () => ({ deferredEnabled }) }
  const dispose = I.installWorkspaceRouting(ui, routing)

  await ui.openWorkspace('w1')
  assert.equal(ui.calls.at(-1).options.agentPreset, undefined, 'deferred mode must not preselect the workspace default')
  await ui.connectWorkspace('w1')
  assert.equal(ui.calls.at(-1).options.agentPreset, undefined)
  await ui.openWorkspace('w1', undefined, { agentPreset: 'p1' })
  assert.equal(ui.calls.at(-1).options.agentPreset, 'p1', 'explicit presets are still preserved')

  deferredEnabled = false
  await ui.openWorkspace('w1')
  assert.equal(ui.calls.at(-1).options.agentPreset, 'p2')
  dispose()
})

class FakeConversation {
  constructor(order) {
    this.order = order
    this.calls = []
  }

  async sendSession(session, text, attachmentIds, mode, signal, accept) {
    this.order.push('send')
    this.calls.push({ session, text, attachmentIds, mode, signal, accept })
    return { kind: 'success' }
  }
}

test('installConversationRouting routes before the first send and restores the send method on dispose', async () => {
  const order = []
  const conversation = new FakeConversation(order)
  const snapshot = I.normalizeRoutingState(statePayload({ deferred: { enabled: true, priority: ['p1'] } }))
  const routeCalls = []
  const routing = {
    getSnapshot: () => snapshot,
    async route(sessionId, text, signal) {
      order.push('route')
      routeCalls.push({ sessionId, text, signal })
      return { routed: true }
    },
  }
  const dispose = I.installConversationRouting(conversation, routing)
  const session = { sessionId: 's1' }
  const signal = new AbortController().signal
  const accept = () => {}

  const result = await conversation.sendSession(session, 'hello', ['a1'], 'queue', signal, accept)
  assert.deepEqual(plain(result), { kind: 'success' })
  assert.deepEqual(order, ['route', 'send'])
  assert.equal(routeCalls.length, 1)
  assert.deepEqual([routeCalls[0].sessionId, routeCalls[0].text], ['s1', 'hello'])
  assert.equal(routeCalls[0].signal, signal)
  const sent = conversation.calls.at(-1)
  assert.equal(sent.text, 'hello')
  assert.equal(sent.accept, accept)
  assert.deepEqual(plain(sent.attachmentIds), ['a1'])

  // A second installation must not stack wrappers.
  const noop = I.installConversationRouting(conversation, routing)
  await conversation.sendSession(session, 'again')
  assert.equal(routeCalls.length, 2, 'one route per send, not two')
  noop()

  dispose()
  assert.equal(Object.hasOwn(conversation, 'sendSession'), false)
  await conversation.sendSession(session, 'after dispose')
  assert.equal(routeCalls.length, 2, 'no routing after dispose')
})

test('installConversationRouting skips routing when disabled or aborted and never blocks a failing route', async () => {
  const order = []
  const conversation = new FakeConversation(order)
  let snapshot = I.normalizeRoutingState(statePayload({ deferred: { enabled: false, priority: ['p1'] } }))
  let routeCalls = 0
  let fails = false
  const routing = {
    getSnapshot: () => snapshot,
    async route() {
      routeCalls += 1
      if (fails) throw new Error('route unavailable')
      return { routed: true }
    },
  }
  const dispose = I.installConversationRouting(conversation, routing)
  const session = { sessionId: 's1' }

  await conversation.sendSession(session, 'off')
  assert.equal(routeCalls, 0)
  assert.equal(conversation.calls.at(-1).text, 'off')

  snapshot = I.normalizeRoutingState(statePayload({ deferred: { enabled: true, priority: ['p1'] } }))
  fails = true
  const originalWarn = console.warn
  console.warn = () => {}
  try {
    const result = await conversation.sendSession(session, 'still sent')
    assert.deepEqual(plain(result), { kind: 'success' })
  } finally {
    console.warn = originalWarn
  }
  assert.equal(routeCalls, 1)
  assert.equal(conversation.calls.at(-1).text, 'still sent', 'a failed route must not drop the message')

  const aborted = new AbortController()
  aborted.abort()
  await conversation.sendSession(session, 'aborted', [], 'queue', aborted.signal)
  assert.equal(routeCalls, 1, 'aborted sends skip routing')
  assert.equal(conversation.calls.at(-1).text, 'aborted')

  await conversation.sendSession(null, 'no session')
  assert.equal(routeCalls, 1, 'sessions without an id skip routing')
  dispose()
  assert.equal(I.installConversationRouting(null, routing)(), undefined)
})

function fakeWorkspacesService() {
  const snapshot = { phase: 'ready', items: [{ workspaceId: 'w1', title: 'Work', sessionIds: [] }] }
  const listeners = new Set()
  return {
    list: {
      getSnapshot: () => snapshot,
      subscribe(listener) {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
    },
    listeners,
  }
}

function createApplyContext() {
  const registered = []
  const injections = []
  const effects = []
  const workspaces = fakeWorkspacesService()
  const ctx = {
    connection: fakeConnection({ state: async () => ({ ok: true, value: statePayload() }) }),
    locale: {
      register() { return () => {} },
      bind() { return t },
    },
    uiWorkspace: {},
    conversation: { sendSession() {} },
    contextMenus: { register() { return () => {} } },
    workspaces,
    get(name) {
      if (name === 'workspaces') return ctx.workspaces
      if (name === 'conversation') return ctx.conversation
      return undefined
    },
    effect(callback, label) {
      effects.push({ label, value: callback() })
    },
    slots: {
      inject(name, callback) {
        injections.push(name)
        return callback()
      },
      register(options, component) {
        const entry = { options, component }
        registered.push(entry)
        return () => {
          const index = registered.indexOf(entry)
          if (index >= 0) registered.splice(index, 1)
        }
      },
    },
  }
  const cleanup = () => {
    for (const effect of effects) {
      if (typeof effect.value === 'function') effect.value()
    }
  }
  return { ctx, registered, injections, effects, workspaces, cleanup }
}

test('client apply embeds the settings panel in the toolbox registry and falls back to standalone settings', () => {
  assert.ok(client.inject.includes('workspaces'))
  const run = createApplyContext()
  client.apply(run.ctx)

  const registry = sandbox.__dshWioaaToolboxV1
  assert.ok(registry, 'the shared toolbox registry is created when the toolbox plugin is not loaded yet')
  assert.equal(I.toolPanelRegistry(), registry, 'an existing registry is reused instead of being replaced')
  assert.equal(registry.version, 1)
  assert.equal(registry.hasHub(), false)
  assert.deepEqual(Array.from(registry.getSnapshot(), entry => entry.id), ['dsh-workplace-preset'])

  const entry = registry.getSnapshot()[0]
  assert.equal(entry.order, 22)
  assert.equal(entry.label(), '默认预设')
  assert.equal(entry.description(), I.ZH.toolboxDesc)
  const rendered = entry.render()
  assert.equal(typeof rendered.props.useWorkspaces, 'function')
  assert.equal(rendered.props.useWorkspaces(state => state).items.length, 1, 'the toolbox panel reads workspaces from the service')

  const section = run.registered.find(item => item.options.name === 'settings.section')
  assert.ok(section, 'without a toolbox hub the plugin mounts its own settings section')
  assert.equal(section.options.id, 'workplace-preset')
  assert.equal(section.options.order, 22)
  assert.equal(section.options.locale, 'dsh-workplace-preset')
  assert.equal(section.options.label(), '默认预设')
  assert.equal(typeof section.component, 'function')
  const standalone = section.component({ useWorkspaces: state => state })
  assert.equal(standalone.type.name, 'SettingsView')
  assert.equal(typeof standalone.props.useWorkspaces, 'function')

  run.cleanup()
  assert.deepEqual(Array.from(registry.getSnapshot()), [])
  assert.equal(run.registered.some(item => item.options.name === 'settings.section'), false)
})

test('client embeds into an active toolbox hub, unmounts the standalone section, and restores it when the hub leaves', () => {
  const registry = I.toolPanelRegistry()
  const leaveHub = registry.registerHub('wioaa-toolbox')
  assert.equal(registry.hasHub(), true)

  const run = createApplyContext()
  client.apply(run.ctx)

  assert.equal(run.injections.includes('settings.section'), false, 'no standalone section while the toolbar aggregation is active')
  assert.equal(run.registered.some(item => item.options.name === 'settings.section'), false)
  assert.deepEqual(Array.from(registry.getSnapshot(), entry => entry.id), ['dsh-workplace-preset'])

  leaveHub()
  assert.equal(registry.hasHub(), false)
  assert.equal(run.injections.filter(name => name === 'settings.section').length, 1, 'leaving the toolbox restores the standalone section')
  assert.equal(run.registered.some(item => item.options.name === 'settings.section'), true)

  const rejoinHub = registry.registerHub('wioaa-toolbox')
  assert.equal(run.registered.some(item => item.options.name === 'settings.section'), false, 're-enabling the toolbox removes the standalone section again')

  rejoinHub()
  assert.equal(run.registered.some(item => item.options.name === 'settings.section'), true)
  run.cleanup()
  assert.deepEqual(Array.from(registry.getSnapshot()), [])
  assert.equal(run.registered.some(item => item.options.name === 'settings.section'), false)
  delete sandbox.__dshWioaaToolboxV1
})

test('createServiceWorkspaceHook reads and subscribes through the workspaces service', () => {
  const service = fakeWorkspacesService()
  const useServiceWorkspaces = I.createServiceWorkspaceHook(service)
  assert.deepEqual(useServiceWorkspaces(state => state).items.map(item => item.workspaceId), ['w1'])
})
