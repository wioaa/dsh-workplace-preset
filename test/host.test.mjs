import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  apply,
  createDefaultsStore,
  createRpcHandler,
  defaultDefaultsFile,
  emptyDefaults,
  installSubagentRouting,
  isHealthyPreset,
  normalizeDefaults,
  pickSubagentPreset,
  pickWorkspacePreset,
  providerSupportsIndependentPreset,
  buildDeferredRoutePrompt,
  chooseDeferredPresetWithModel,
  configureDeferredRouteCall,
  deferredCandidates,
  parseDeferredPresetReply,
  routeDeferredPreset,
} from '../index.js'

async function tempFile(t, name = 'defaults.json') {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-wsp-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return join(dir, name)
}

function spawnProvider() {
  return { name: 'spawn', capabilities: { agentPreset: true }, inheritsParentContext: false }
}

function forkProvider() {
  return { name: 'fork', capabilities: { agentPreset: false }, inheritsParentContext: true }
}

function providerWithoutCapability() {
  return { name: 'external', capabilities: { agentPreset: false }, inheritsParentContext: false }
}

class FakeSubagents {
  constructor(providers, calls) {
    this.providers = new Map(providers.map(provider => [provider.name, provider]))
    this.calls = calls
  }

  async startActivation(spec) {
    this.calls.push(spec)
    return { accepted: spec }
  }
}

function makeHarness({ storeData, presets, providers }) {
  const calls = []
  const subagents = new FakeSubagents(providers, calls)
  const agentPresets = {
    defaultId: 'p1',
    async list() { return presets },
  }
  const store = { async read() { return storeData } }
  return { calls, subagents, agentPresets, store, original: subagents.startActivation }
}

test('normalizeDefaults keeps only valid entries', () => {
  const normalized = normalizeDefaults({
    version: 99,
    workspacePresets: { w1: 'p1', ' ': 'p2', w2: '  ', w3: 42 },
    subagentPreset: '  p2  ',
    extra: 'dropped',
  })
  assert.deepEqual(normalized, {
    version: 1,
    workspacePresets: { w1: 'p1' },
    subagentPreset: 'p2',
    deferred: { enabled: false, priority: [] },
  })
  assert.deepEqual(normalizeDefaults(null), emptyDefaults())
  assert.deepEqual(normalizeDefaults('nope'), emptyDefaults())

  // An existing file from before the special mode existed stays off.
  assert.deepEqual(normalizeDefaults({ workspacePresets: { w1: 'p1' } }).deferred, { enabled: false, priority: [] })
  assert.deepEqual(
    normalizeDefaults({ deferred: { enabled: true, priority: ['p2', ' p1 ', 'p2', '', 3, null, 'p3'] } }).deferred,
    { enabled: true, priority: ['p2', 'p1', 'p3'] },
  )
  assert.deepEqual(normalizeDefaults({ deferred: { enabled: 'yes', priority: 'p1' } }).deferred, { enabled: false, priority: [] })
  assert.deepEqual(normalizeDefaults({ deferred: null }).deferred, { enabled: false, priority: [] })
})

test('defaultDefaultsFile prefers the profile directory, then DSH_HOME', () => {
  assert.equal(
    defaultDefaultsFile({ DSH_PROFILE_DIR: 'C:\\profile', DSH_HOME: 'C:\\home' }),
    join('C:\\profile', 'dsh-workplace-preset', 'defaults.json'),
  )
  assert.equal(
    defaultDefaultsFile({ DSH_PROFILE_DIR: ' ', DSH_HOME: 'C:\\home' }),
    join('C:\\home', 'dsh-workplace-preset', 'defaults.json'),
  )
  assert.match(defaultDefaultsFile({}), /dsh-workplace-preset[\\/]defaults\.json$/)
})

test('store reads empty defaults on ENOENT and does not create a file', async (t) => {
  const file = await tempFile(t)
  const store = createDefaultsStore({ filePath: file })
  const state = await store.read()
  assert.deepEqual(state.workspacePresets, {})
  assert.equal(state.subagentPreset, null)
  assert.deepEqual(state.deferred, { enabled: false, priority: [] })
  await assert.rejects(readFile(file, 'utf8'), { code: 'ENOENT' })
})

test('store persists workspace and subagent defaults across instances', async (t) => {
  const file = await tempFile(t)
  const store = createDefaultsStore({ filePath: file })
  await store.setWorkspacePreset('w1', 'p1')
  await store.setWorkspacePreset('w2', 'p2')
  await store.setSubagentPreset('p2')
  await store.setDeferred({ enabled: true, priority: ['p2', 'p1'] })

  const raw = JSON.parse(await readFile(file, 'utf8'))
  assert.equal(raw.version, 1)
  assert.equal(raw.workspacePresets.w1, 'p1')
  assert.equal(raw.workspacePresets.w2, 'p2')
  assert.equal(raw.subagentPreset, 'p2')
  assert.deepEqual(raw.deferred, { enabled: true, priority: ['p2', 'p1'] })

  const reloaded = createDefaultsStore({ filePath: file })
  const state = await reloaded.read()
  assert.deepEqual(state.workspacePresets, { w1: 'p1', w2: 'p2' })
  assert.equal(state.subagentPreset, 'p2')
  assert.deepEqual(state.deferred, { enabled: true, priority: ['p2', 'p1'] })

  // No temporary files are left behind.
  const leftovers = (await readdir(dirname(file))).filter(name => name.endsWith('.tmp'))
  assert.deepEqual(leftovers, [])
})

test('store removes entries with null and preserves earlier changes under concurrent writes', async (t) => {
  const file = await tempFile(t)
  const store = createDefaultsStore({ filePath: file })
  await Promise.all([
    store.setWorkspacePreset('w1', 'p1'),
    store.setSubagentPreset('p2'),
    store.setWorkspacePreset('w2', 'p2'),
  ])
  const state = await store.read()
  assert.deepEqual(state.workspacePresets, { w1: 'p1', w2: 'p2' })
  assert.equal(state.subagentPreset, 'p2')

  await store.setWorkspacePreset('w1', null)
  await store.setSubagentPreset(null)
  const after = await store.read()
  assert.deepEqual(after.workspacePresets, { w2: 'p2' })
  assert.equal(after.subagentPreset, null)

  const reloaded = createDefaultsStore({ filePath: file })
  assert.deepEqual((await reloaded.read()).workspacePresets, { w2: 'p2' })
})

test('store tolerates corrupt JSON without throwing and surfaces write failures', async (t) => {
  const file = await tempFile(t)
  await writeFile(file, '{ not json', 'utf8')
  const warnings = []
  const store = createDefaultsStore({ filePath: file, logger: { warn: (line) => warnings.push(line) } })
  const state = await store.read()
  assert.deepEqual(state.workspacePresets, {})
  assert.equal(warnings.length, 1)

  const failing = {
    readFile: async () => { throw Object.assign(new Error('boom'), { code: 'EACCES' }) },
    mkdir: async () => { throw Object.assign(new Error('disk full'), { code: 'ENOSPC' }) },
    writeFile: async () => {},
    rename: async () => {},
    unlink: async () => {},
  }
  const broken = createDefaultsStore({ filePath: file, fs: failing, logger: { warn: () => {} } })
  await broken.read()
  await assert.rejects(broken.setWorkspacePreset('w1', 'p1'), /disk full/)
  assert.deepEqual((await broken.read()).workspacePresets, {})
})

test('health and pick helpers honor broken presets', () => {
  const healthy = new Set(['p1'])
  assert.equal(isHealthyPreset({ id: 'p1' }), true)
  assert.equal(isHealthyPreset({ id: 'p1', broken: 'bad config' }), false)
  assert.equal(isHealthyPreset({ id: '' }), false)
  assert.equal(pickWorkspacePreset({ workspacePresets: { w1: 'p1', w2: 'gone' } }, 'w1', healthy), 'p1')
  assert.equal(pickWorkspacePreset({ workspacePresets: { w2: 'gone' } }, 'w2', healthy), undefined)
  assert.equal(pickSubagentPreset({ subagentPreset: 'p1' }, healthy), 'p1')
  assert.equal(pickSubagentPreset({ subagentPreset: 'gone' }, healthy), undefined)
  assert.equal(pickSubagentPreset({ subagentPreset: null }, healthy), undefined)
})

test('providerSupportsIndependentPreset only admits independent capable providers', () => {
  const subagents = { providers: new Map([
    ['spawn', spawnProvider()],
    ['fork', forkProvider()],
    ['external', providerWithoutCapability()],
  ]) }
  assert.equal(providerSupportsIndependentPreset(subagents, 'spawn'), true)
  assert.equal(providerSupportsIndependentPreset(subagents, 'fork'), false)
  assert.equal(providerSupportsIndependentPreset(subagents, 'external'), false)
  assert.equal(providerSupportsIndependentPreset(subagents, 'unknown'), false)
  // Runtime without the provider map falls back to the standard spawn name only.
  assert.equal(providerSupportsIndependentPreset({}, 'spawn'), true)
  assert.equal(providerSupportsIndependentPreset({}, 'fork'), false)
})

test('subagent routing is opt-in and injects the configured healthy preset', async () => {
  const harness = makeHarness({
    storeData: { subagentPreset: 'p2' },
    presets: [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }],
    providers: [spawnProvider(), forkProvider(), providerWithoutCapability()],
  })
  const dispose = installSubagentRouting(harness.subagents, harness.agentPresets, harness.store)

  const spec = { provider: 'spawn', parent: { id: 'root' }, prompt: 'work' }
  await harness.subagents.startActivation(spec)
  assert.equal(harness.calls.at(-1).agentPreset, 'p2')
  assert.equal(spec.agentPreset, undefined, 'caller spec must not be mutated')

  // Explicit tool/model choice always wins.
  await harness.subagents.startActivation({ provider: 'spawn', prompt: 'x', agentPreset: 'p3' })
  assert.equal(harness.calls.at(-1).agentPreset, 'p3')

  // Providers that inherit the parent context are never routed.
  await harness.subagents.startActivation({ provider: 'fork', prompt: 'x' })
  assert.equal(harness.calls.at(-1).agentPreset, undefined)
  await harness.subagents.startActivation({ provider: 'external', prompt: 'x' })
  assert.equal(harness.calls.at(-1).agentPreset, undefined)

  dispose()
  await harness.subagents.startActivation({ provider: 'spawn', prompt: 'after dispose' })
  assert.equal(harness.calls.at(-1).agentPreset, undefined)
  assert.equal(Object.hasOwn(harness.subagents, 'startActivation'), false)
})

test('subagent routing skips absent, broken, or unreadable configuration and never blocks', async () => {
  const missing = makeHarness({
    storeData: { subagentPreset: null },
    presets: [{ id: 'p1' }],
    providers: [spawnProvider()],
  })
  installSubagentRouting(missing.subagents, missing.agentPresets, missing.store)
  await missing.subagents.startActivation({ provider: 'spawn', prompt: 'x' })
  assert.equal(missing.calls.at(-1).agentPreset, undefined)

  const broken = makeHarness({
    storeData: { subagentPreset: 'p2' },
    presets: [{ id: 'p1' }, { id: 'p2', broken: 'cannot load' }],
    providers: [spawnProvider()],
  })
  installSubagentRouting(broken.subagents, broken.agentPresets, broken.store)
  await broken.subagents.startActivation({ provider: 'spawn', prompt: 'x' })
  assert.equal(broken.calls.at(-1).agentPreset, undefined)

  const failingStore = makeHarness({
    storeData: { subagentPreset: 'p2' },
    presets: [{ id: 'p1' }, { id: 'p2' }],
    providers: [spawnProvider()],
  })
  failingStore.store.read = async () => { throw new Error('disk unavailable') }
  const errors = []
  installSubagentRouting(failingStore.subagents, failingStore.agentPresets, failingStore.store, error => errors.push(error))
  await failingStore.subagents.startActivation({ provider: 'spawn', prompt: 'x' })
  assert.equal(failingStore.calls.at(-1).agentPreset, undefined)
  assert.equal(errors.length, 1)

  const failingList = makeHarness({
    storeData: { subagentPreset: 'p2' },
    presets: [],
    providers: [spawnProvider()],
  })
  failingList.agentPresets.list = async () => { throw new Error('registry unavailable') }
  installSubagentRouting(failingList.subagents, failingList.agentPresets, failingList.store)
  await failingList.subagents.startActivation({ provider: 'spawn', prompt: 'x' })
  assert.equal(failingList.calls.at(-1).agentPreset, undefined)
})

test('subagent routing leaves underlying activation errors untouched', async () => {
  const harness = makeHarness({
    storeData: { subagentPreset: 'p2' },
    presets: [{ id: 'p2' }],
    providers: [spawnProvider()],
  })
  harness.subagents.startActivation = async () => { throw new Error('provider rejected') }
  installSubagentRouting(harness.subagents, harness.agentPresets, harness.store)
  await assert.rejects(
    harness.subagents.startActivation({ provider: 'spawn', prompt: 'x' }),
    /provider rejected/,
  )
  const current = harness.subagents.startActivation
  assert.equal(current[Symbol.for('dsh-workplace-preset.wrapped')], true)
})

function rpcHarness({ store, presets, defaultId = 'p1', workspaces = ['w1', 'w2'] }) {
  const registry = { get: id => (workspaces.includes(id) ? { id } : undefined) }
  const agentPresets = { defaultId, async list() { return presets } }
  return createRpcHandler({ store, agentPresets, workspaceRegistry: registry })
}

async function seededStore(t) {
  const file = await tempFile(t)
  const store = createDefaultsStore({ filePath: file, logger: { warn: () => {} } })
  return { store, file }
}

test('RPC state exposes healthy presets, defaults, and stored maps', async (t) => {
  const { store } = await seededStore(t)
  const handle = rpcHarness({
    store,
    presets: [
      { id: 'p2', name: 'Second', order: 2 },
      { id: 'p1', name: 'First', order: 1 },
      { id: 'bad', name: 'Broken', broken: 'bad yaml' },
    ],
  })
  const response = await handle('state', {})
  assert.equal(response.ok, true)
  assert.deepEqual(response.value.presets.map(row => row.id), ['p1', 'p2'])
  assert.equal(response.value.defaultPresetId, 'p1')
  assert.deepEqual(response.value.workspacePresets, {})
  assert.equal(response.value.subagentPreset, null)
})

test('RPC setWorkspaceDefault validates, persists, clears, and returns fresh state', async (t) => {
  const { store, file } = await seededStore(t)
  const handle = rpcHarness({
    store,
    presets: [{ id: 'p1', name: 'First' }, { id: 'p2', name: 'Second' }, { id: 'bad', name: 'Broken', broken: 'x' }],
  })

  let response = await handle('setWorkspaceDefault', { workspaceId: 'w1', presetId: 'p2' })
  assert.equal(response.ok, true)
  assert.equal(response.value.workspacePresets.w1, 'p2')
  assert.equal(JSON.parse(await readFile(file, 'utf8')).workspacePresets.w1, 'p2')

  response = await handle('setWorkspaceDefault', { workspaceId: 'missing', presetId: 'p2' })
  assert.deepEqual([response.ok, response.error.code], [false, 'workspace-not-found'])

  response = await handle('setWorkspaceDefault', { workspaceId: 'w1', presetId: 'bad' })
  assert.deepEqual([response.ok, response.error.code], [false, 'preset-not-found'])

  response = await handle('setWorkspaceDefault', { workspaceId: 'w1', presetId: 'nope' })
  assert.deepEqual([response.ok, response.error.code], [false, 'preset-not-found'])

  response = await handle('setWorkspaceDefault', { workspaceId: 'w1', presetId: 42 })
  assert.deepEqual([response.ok, response.error.code], [false, 'invalid-request'])

  response = await handle('setWorkspaceDefault', { presetId: 'p2' })
  assert.deepEqual([response.ok, response.error.code], [false, 'invalid-request'])

  response = await handle('setWorkspaceDefault', { workspaceId: 'w1', presetId: null })
  assert.equal(response.ok, true)
  assert.deepEqual(response.value.workspacePresets, {})
})

test('RPC setSubagentDefault validates, persists, clears, and rejects unknown endpoints', async (t) => {
  const { store, file } = await seededStore(t)
  const handle = rpcHarness({
    store,
    presets: [{ id: 'p1' }, { id: 'p2', name: 'Second' }, { id: 'bad', broken: 'x' }],
  })

  let response = await handle('setSubagentDefault', { presetId: 'p2' })
  assert.equal(response.ok, true)
  assert.equal(response.value.subagentPreset, 'p2')
  assert.equal(JSON.parse(await readFile(file, 'utf8')).subagentPreset, 'p2')

  response = await handle('setSubagentDefault', { presetId: 'bad' })
  assert.deepEqual([response.ok, response.error.code], [false, 'preset-not-found'])

  response = await handle('setSubagentDefault', { presetId: null })
  assert.equal(response.ok, true)
  assert.equal(response.value.subagentPreset, null)

  response = await handle('setSubagentDefault', { presetId: '' })
  assert.deepEqual([response.ok, response.error.code], [false, 'invalid-request'])

  response = await handle('unknown-endpoint', {})
  assert.deepEqual([response.ok, response.error.code], [false, 'unknown-endpoint'])
})

test('RPC state reports a null global default when it is not healthy', async (t) => {
  const { store } = await seededStore(t)
  const handle = rpcHarness({
    store,
    defaultId: 'bad',
    presets: [{ id: 'p1' }, { id: 'bad', broken: 'x' }],
  })
  const response = await handle('state', {})
  assert.equal(response.ok, true)
  assert.equal(response.value.defaultPresetId, null)
})

/* ---------- deferred preset special mode ---------- */

function deferredHarness({
  enabled = true,
  priority = ['p1', 'p2'],
  askModel,
  selectImpl,
  timeoutMs,
  presets = [{ id: 'p1', name: 'One', description: 'general helper' }, { id: 'p2', name: 'Two', description: 'coder' }, { id: 'bad', name: 'Bad', broken: 'x' }],
  presetForSession = () => null,
  openTurnStartSeq = null,
  knownSessions = ['s1'],
} = {}) {
  const agent = { id: 's1', session: { id: 's1' } }
  const storeData = { deferred: { enabled, priority } }
  const selected = []
  const agents = {
    get: id => (knownSessions.includes(id) ? agent : undefined),
    turnBoundaryOf: () => ({ openTurnStartSeq }),
  }
  const agentPresets = {
    async list() { return presets },
    presetForSession,
    async select(target, id) {
      selected.push(id)
      if (selectImpl) return await selectImpl(target, id)
      return id
    },
  }
  return {
    agent,
    agents,
    agentPresets,
    store: { async read() { return storeData } },
    selected,
    askModel: askModel ?? (async () => 'p2'),
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  }
}

test('deferred mode is off by default and never calls the model when disabled', async () => {
  let asked = 0
  const harness = deferredHarness({ enabled: false, askModel: async () => { asked += 1; return 'p2' } })
  const result = await routeDeferredPreset(harness, { sessionId: 's1', text: 'hello' })
  assert.deepEqual(result, { routed: false, reason: 'disabled' })
  assert.equal(asked, 0)
  assert.deepEqual(harness.selected, [])
})

test('deferred routing lets the model pick from the user priority list and selects it before the first turn', async () => {
  const seen = []
  const harness = deferredHarness({
    priority: ['p2', 'p1', 'gone', 'bad'],
    askModel: async (candidates, text) => {
      seen.push({ ids: candidates.map(row => row.id), text })
      return 'p1'
    },
  })
  const result = await routeDeferredPreset(harness, { sessionId: 's1', text: 'refactor this module' })
  assert.deepEqual(result, { routed: true, presetId: 'p1', source: 'model' })
  assert.deepEqual(seen, [{ ids: ['p2', 'p1'], text: 'refactor this module' }])
  assert.deepEqual(harness.selected, ['p1'])
})

test('deferred routing falls back to the highest-priority healthy preset on model errors or invalid answers', async () => {
  for (const askModel of [async () => 'not-a-preset', async () => null, async () => { throw new Error('model down') }]) {
    const harness = deferredHarness({ priority: ['p2', 'p1'], askModel })
    const result = await routeDeferredPreset(harness, { sessionId: 's1', text: 'hello' })
    assert.deepEqual(result, { routed: true, presetId: 'p2', source: 'fallback' })
    assert.deepEqual(harness.selected, ['p2'])
  }
})

test('deferred routing ignores non-blank sessions, missing candidates, and absent agents', async () => {
  let asked = 0
  const counting = async () => { asked += 1; return 'p2' }

  const started = deferredHarness({ askModel: counting, presetForSession: () => 'p1' })
  assert.deepEqual(await routeDeferredPreset(started, { sessionId: 's1', text: 'x' }), { routed: false, reason: 'already-started' })

  const running = deferredHarness({ askModel: counting, openTurnStartSeq: 7 })
  assert.deepEqual(await routeDeferredPreset(running, { sessionId: 's1', text: 'x' }), { routed: false, reason: 'already-started' })

  const noAgent = deferredHarness({ askModel: counting })
  assert.deepEqual(await routeDeferredPreset(noAgent, { sessionId: 'missing', text: 'x' }), { routed: false, reason: 'no-agent' })

  const noCandidates = deferredHarness({ askModel: counting, priority: ['gone', 'bad'] })
  assert.deepEqual(await routeDeferredPreset(noCandidates, { sessionId: 's1', text: 'x' }), { routed: false, reason: 'no-candidates' })

  assert.equal(asked, 0)
  assert.deepEqual([...started.selected, ...running.selected, ...noAgent.selected, ...noCandidates.selected], [])
})

test('deferred routing tries the next healthy preset when the model choice cannot be applied', async () => {
  const harness = deferredHarness({
    priority: ['p1', 'p2'],
    askModel: async () => 'p1',
    selectImpl: async (_agent, id) => {
      if (id === 'p1') throw new Error('cannot mount preset')
      return id
    },
  })
  const result = await routeDeferredPreset(harness, { sessionId: 's1', text: 'hello' })
  assert.deepEqual(result, { routed: true, presetId: 'p2', source: 'fallback' })
  assert.deepEqual(harness.selected, ['p1', 'p2'])

  const failing = deferredHarness({
    priority: ['p1', 'p2'],
    askModel: async () => 'p1',
    selectImpl: async () => { throw new Error('all locked') },
  })
  const none = await routeDeferredPreset(failing, { sessionId: 's1', text: 'hello' })
  assert.equal(none.routed, false)
  assert.equal(none.reason, 'select-failed')
  assert.deepEqual(failing.selected, ['p1', 'p2'])
})

test('deferred routing respects aborts before and during the model call', async () => {
  let asked = 0
  const pre = deferredHarness({ askModel: async () => { asked += 1; return 'p2' } })
  const aborted = new AbortController()
  aborted.abort()
  assert.deepEqual(await routeDeferredPreset(pre, { sessionId: 's1', text: 'x' }, aborted.signal), { routed: false, reason: 'aborted' })

  const controller = new AbortController()
  const during = deferredHarness({
    priority: ['p1', 'p2'],
    askModel: async () => { controller.abort(); return 'p2' },
  })
  assert.deepEqual(await routeDeferredPreset(during, { sessionId: 's1', text: 'x' }, controller.signal), { routed: false, reason: 'aborted' })
  assert.equal(asked, 0)
  assert.deepEqual([...pre.selected, ...during.selected], [])
})

test('deferred routing timeout falls back to the first priority preset', async () => {
  const harness = deferredHarness({
    priority: ['p2', 'p1'],
    timeoutMs: 20,
    askModel: (_candidates, _text, signal) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('aborted by timer')), { once: true })
    }),
  })
  const result = await routeDeferredPreset(harness, { sessionId: 's1', text: 'x' })
  assert.deepEqual(result, { routed: true, presetId: 'p2', source: 'fallback' })
})

test('deferred preset helpers build prompts and parse model replies conservatively', () => {
  const candidates = [
    { id: 'claude-code', name: 'Claude Code', description: 'writes code\nquickly' },
    { id: 'plan', name: 'Plan Mode' },
  ]
  const prompt = buildDeferredRoutePrompt(candidates, 'please help '.repeat(600))
  assert.match(prompt.system, /1\. id: claude-code \| name: Claude Code \| description: writes code quickly/)
  assert.match(prompt.system, /2\. id: plan \| name: Plan Mode/)
  assert.ok(prompt.system.length < 1000, 'descriptions and prompt stay small')
  assert.ok(prompt.userText.length < 4200, 'user text is clipped before sending')
  assert.match(prompt.userText, /Preset id:$/)

  assert.equal(parseDeferredPresetReply('claude-code', candidates), 'claude-code')
  assert.equal(parseDeferredPresetReply('claude-code\n', candidates), 'claude-code')
  assert.equal(parseDeferredPresetReply('```text\nclaude-code\n```', candidates), 'claude-code')
  assert.equal(parseDeferredPresetReply('Preset id: `plan`', candidates), 'plan')
  assert.equal(parseDeferredPresetReply('{"preset":"claude-code"}', candidates), 'claude-code')
  assert.equal(parseDeferredPresetReply('2', candidates), 'plan')
  assert.equal(parseDeferredPresetReply('Claude Code', candidates), 'claude-code')
  assert.equal(parseDeferredPresetReply('plan-extra', candidates), null)
  assert.equal(parseDeferredPresetReply('I cannot decide', candidates), null)
  assert.equal(parseDeferredPresetReply('', candidates), null)
  assert.equal(parseDeferredPresetReply('3', candidates), null)
  assert.equal(parseDeferredPresetReply('plan', []), null)
})

test('deferred candidate selection keeps the user order and skips unhealthy entries', () => {
  const healthy = [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }]
  assert.deepEqual(
    deferredCandidates({ deferred: { enabled: true, priority: ['p3', 'gone', 'p1', 'p3'] } }, healthy).map(row => row.id),
    ['p3', 'p1'],
  )
  assert.deepEqual(deferredCandidates({ deferred: { enabled: true, priority: [] } }, healthy), [])
  assert.deepEqual(deferredCandidates(null, healthy), [])
})

test('deferred selection routes the call through the default model with the lowest reasoning effort', async () => {
  const calls = []
  const llm = {
    async prepareCall(config, signal, configure) {
      calls.push({ kind: 'prepare', config })
      const controls = configure({}, { reasoning: { efforts: [{ id: 'high', name: 'High' }, { id: 'off', name: 'Off' }] } })
      assert.equal(controls.reasoningEffort, 'off')
      return {
        config: { ...config, reasoningEffort: controls.reasoningEffort },
        stream(options) {
          calls.push({ kind: 'stream', options })
          return (async function* generate() {
            yield { type: 'text-delta', index: 0, text: 'thinking... ' }
            yield { type: 'text-delta', index: 0, text: 'p2' }
            yield { type: 'finish', reason: { kind: 'stop' } }
          })()
        },
      }
    },
  }
  const agentDefaultModel = { currentSelection: () => ({ provider: 'deepseek-account', model: 'deepseek-flash' }) }
  const chosen = await chooseDeferredPresetWithModel(
    { llm, agentDefaultModel },
    [{ id: 'p1', name: 'One' }, { id: 'p2', name: 'Two' }],
    'debug this',
    new AbortController().signal,
  )
  assert.equal(chosen, 'p2')
  assert.equal(calls[0].config.provider, 'deepseek-account')
  assert.equal(calls[0].config.model, 'deepseek-flash')
  assert.equal(calls[0].config.maxTokens, 800)
  assert.equal(calls[1].options.purpose, 'workplace-preset-route')
  assert.equal(calls[1].options.system.includes('1. id: p1'), true)
  assert.equal(calls[1].options.messages[0].role, 'user')
})

test('deferred selection returns null for unavailable services, failing streams, and non-lowerable efforts', async () => {
  const candidates = [{ id: 'p1' }, { id: 'p2' }]
  const signal = new AbortController().signal
  assert.equal(await chooseDeferredPresetWithModel({}, candidates, 'x', signal), null)
  assert.equal(await chooseDeferredPresetWithModel({ llm: {} }, candidates, 'x', signal), null)
  const llmFor = (finish) => ({
    async prepareCall(config) {
      return {
        config,
        stream: () => (async function* generate() { yield { type: 'finish', reason: finish } })(),
      }
    },
  })
  const model = { currentSelection: () => ({ provider: 'p', model: 'm' }) }
  assert.equal(await chooseDeferredPresetWithModel({ llm: llmFor({ kind: 'error', failure: 'boom' }), agentDefaultModel: model }, candidates, 'x', signal), null)
  assert.equal(await chooseDeferredPresetWithModel({ llm: llmFor({ kind: 'aborted', failure: 'stop' }), agentDefaultModel: model }, candidates, 'x', signal), null)

  const controls = { temperature: 0 }
  assert.equal(configureDeferredRouteCall(controls, {}), controls)
  assert.deepEqual(configureDeferredRouteCall(controls, { reasoning: { efforts: [{ id: 'high' }, { id: 'low' }] } }), { temperature: 0, reasoningEffort: 'high' })
  assert.deepEqual(configureDeferredRouteCall(controls, { reasoning: { efforts: [{ id: 'off' }, { id: 'high' }] } }), { temperature: 0, reasoningEffort: 'off' })
})

test('RPC deferred mode defaults off, seeds the priority on first enable, validates edits, and persists', async (t) => {
  const { store, file } = await seededStore(t)
  const handle = rpcHarness({
    store,
    presets: [
      { id: 'p2', name: 'Second', order: 2 },
      { id: 'p1', name: 'First', order: 1 },
      { id: 'bad', name: 'Broken', broken: 'x' },
    ],
  })

  let response = await handle('state', {})
  assert.equal(response.ok, true)
  assert.deepEqual(response.value.deferred, { enabled: false, priority: [] })

  response = await handle('setDeferredMode', { enabled: 'yes' })
  assert.deepEqual([response.ok, response.error.code], [false, 'invalid-request'])

  response = await handle('setDeferredMode', { enabled: true })
  assert.equal(response.ok, true)
  assert.equal(response.value.deferred.enabled, true)
  assert.deepEqual(response.value.deferred.priority, ['p1', 'p2'], 'first enable seeds every healthy preset in registry order')
  assert.equal(JSON.parse(await readFile(file, 'utf8')).deferred.enabled, true)

  response = await handle('setDeferredPriority', { presetIds: ['p2', 'p1', 'p2'] })
  assert.equal(response.ok, true)
  assert.deepEqual(response.value.deferred.priority, ['p2', 'p1'])

  response = await handle('setDeferredPriority', { presetIds: 'p1' })
  assert.deepEqual([response.ok, response.error.code], [false, 'invalid-request'])
  response = await handle('setDeferredPriority', { presetIds: [''] })
  assert.deepEqual([response.ok, response.error.code], [false, 'invalid-request'])
  response = await handle('setDeferredPriority', { presetIds: ['gone'] })
  assert.deepEqual([response.ok, response.error.code], [false, 'preset-not-found'])
  response = await handle('setDeferredPriority', { presetIds: ['bad'] })
  assert.deepEqual([response.ok, response.error.code], [false, 'preset-not-found'])

  response = await handle('setDeferredMode', { enabled: false })
  assert.equal(response.ok, true)
  assert.equal(response.value.deferred.enabled, false)
  assert.deepEqual(response.value.deferred.priority, ['p2', 'p1'], 'priority is kept while disabled')

  response = await handle('setDeferredMode', { enabled: true })
  assert.deepEqual(response.value.deferred, { enabled: true, priority: ['p2', 'p1'] }, 're-enabling keeps the user order')

  const reloaded = createDefaultsStore({ filePath: file })
  assert.deepEqual((await reloaded.read()).deferred, { enabled: true, priority: ['p2', 'p1'] })
})

test('RPC route returns early while disabled and applies deferred selection when enabled', async (t) => {
  const { store } = await seededStore(t)
  const selected = []
  let asked = 0
  const handle = rpcHarness({ store, presets: [{ id: 'p1', name: 'One', order: 1 }, { id: 'p2', name: 'Two', order: 2 }] })
  const agent = { id: 's1', session: { id: 's1' } }
  const agents = { get: id => (id === 's1' ? agent : undefined), turnBoundaryOf: () => ({ openTurnStartSeq: null }) }
  const agentPresets = {
    async list() { return [{ id: 'p1', name: 'One', order: 1 }, { id: 'p2', name: 'Two', order: 2 }] },
    presetForSession: () => null,
    async select(_agent, id) { selected.push(id); return id },
  }
  const routeHandler = createRpcHandler({
    store,
    agentPresets,
    workspaceRegistry: { get: () => undefined },
    agents,
    askModel: async () => { asked += 1; return 'p2' },
  })

  let response = await routeHandler('route', { sessionId: 's1', text: 'hello' })
  assert.equal(response.ok, true)
  assert.deepEqual(response.value, { routed: false, reason: 'disabled' })
  assert.equal(asked, 0)

  await store.setDeferred({ enabled: true, priority: ['p1', 'p2'] })
  response = await routeHandler('route', { sessionId: 's1', text: 'hello' })
  assert.equal(response.ok, true)
  assert.deepEqual(response.value, { routed: true, presetId: 'p2', source: 'model' })
  assert.equal(asked, 1)
  assert.deepEqual(selected, ['p2'])

  await handle('setDeferredMode', { enabled: false })
  assert.equal((await handle('state', {})).value.deferred.enabled, false)
})

test('host plugin apply registers the RPC channel and disposes cleanly', async () => {
  const providers = new Map([['spawn', spawnProvider()]])
  const calls = []
  const subagents = {
    providers,
    async startActivation(spec) { calls.push(spec) },
  }
  const agentPresets = { defaultId: 'p1', async list() { return [{ id: 'p1' }] } }
  const workspaceRegistry = { get: id => (id === 'w1' ? { id } : undefined) }
  let handler
  let rpcDisposed = false
  const ctx = {
    inject(names, callback) {
      if (names.includes('subagents')) callback({ get: name => (name === 'subagents' ? subagents : agentPresets) })
      else if (names.includes('connection')) {
        const scope = {
          get: name => ({ agentPresets, workspaceRegistry })[name],
          connection: { rpc: { handle: (channel, fn) => { assert.equal(channel, '/workplace-preset'); handler = fn; return () => { rpcDisposed = true } } } },
          webServer: {},
        }
        callback(scope)
      }
    },
  }
  apply(ctx)
  assert.ok(handler)
  const state = await handler('state', {}, new AbortController().signal)
  assert.equal(state.ok, true)
  const aborted = await handler('state', {}, AbortSignal.abort())
  assert.deepEqual([aborted.ok, aborted.error.code], [false, 'aborted'])
})
