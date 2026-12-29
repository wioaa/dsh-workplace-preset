/**
 * Host half of dsh-workplace-preset.
 *
 * Owns the per-profile defaults file, the client RPC channel, and the subagent
 * preset routing. Workspace routing for new conversations happens in client.js
 * because the New Session flow lives there.
 */
import { promises as fsp } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export const inject = []

const CHANNEL = '/workplace-preset'
const DATA_VERSION = 1
const PLUGIN_DIR = 'dsh-workplace-preset'
const WRAPPED_MARK = Symbol.for('dsh-workplace-preset.wrapped')

function success(value) {
  return { ok: true, value }
}

function failure(code, message) {
  return { ok: false, error: { code, message } }
}

function errorText(error) {
  return error instanceof Error ? error.message : String(error)
}

export function emptyDefaults() {
  return {
    version: DATA_VERSION,
    workspacePresets: {},
    subagentPreset: null,
    // "Deferred preset" special mode: off unless the user turns it on.
    deferred: { enabled: false, priority: [] },
  }
}

function normalizeDeferred(raw) {
  const next = { enabled: false, priority: [] }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return next
  next.enabled = raw.enabled === true
  if (Array.isArray(raw.priority)) {
    for (const entry of raw.priority) {
      if (typeof entry !== 'string') continue
      const id = entry.trim()
      if (id !== '' && !next.priority.includes(id)) next.priority.push(id)
    }
  }
  return next
}

export function normalizeDefaults(raw) {
  const next = emptyDefaults()
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return next
  const map = raw.workspacePresets
  if (map !== null && typeof map === 'object' && !Array.isArray(map)) {
    for (const [workspaceId, presetId] of Object.entries(map)) {
      if (typeof workspaceId !== 'string' || workspaceId.trim() === '') continue
      if (typeof presetId !== 'string' || presetId.trim() === '') continue
      next.workspacePresets[workspaceId] = presetId.trim()
    }
  }
  if (typeof raw.subagentPreset === 'string' && raw.subagentPreset.trim() !== '') {
    next.subagentPreset = raw.subagentPreset.trim()
  }
  next.deferred = normalizeDeferred(raw.deferred)
  return next
}

export function defaultDefaultsFile(env = process.env) {
  const profile = typeof env.DSH_PROFILE_DIR === 'string' ? env.DSH_PROFILE_DIR.trim() : ''
  const home = typeof env.DSH_HOME === 'string' ? env.DSH_HOME.trim() : ''
  const base = profile !== '' ? profile : home !== '' ? home : join(homedir(), '.dsh')
  return join(base, PLUGIN_DIR, 'defaults.json')
}

/**
 * JSON defaults store. Writes are serialized, applied atomically (temp file +
 * rename), and only become visible in memory after the write succeeded.
 */
export function createDefaultsStore(options = {}) {
  const filePath = options.filePath ?? defaultDefaultsFile()
  const fs = options.fs ?? fsp
  const logger = options.logger ?? console
  let state = emptyDefaults()
  let loaded = false
  let loading
  let queue = Promise.resolve()

  async function load() {
    if (loaded) return state
    if (loading === undefined) {
      loading = (async () => {
        let next = emptyDefaults()
        try {
          const text = await fs.readFile(filePath, 'utf8')
          next = normalizeDefaults(JSON.parse(text))
        } catch (error) {
          if (error?.code !== 'ENOENT') {
            logger.warn?.(`[workplace-preset] cannot read ${filePath}: ${errorText(error)}`)
          }
        }
        state = next
        loaded = true
        return state
      })()
    }
    return loading
  }

  async function writeAtomic(payload) {
    await fs.mkdir(dirname(filePath), { recursive: true })
    const temp = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`
    try {
      await fs.writeFile(temp, payload, 'utf8')
      await fs.rename(temp, filePath)
    } catch (error) {
      try { await fs.unlink(temp) } catch { /* temp file may not exist */ }
      throw error
    }
  }

  function mutate(mutator) {
    const run = queue.then(async () => {
      const draft = {
        version: DATA_VERSION,
        workspacePresets: { ...state.workspacePresets },
        subagentPreset: state.subagentPreset,
        deferred: { enabled: state.deferred.enabled, priority: [...state.deferred.priority] },
      }
      mutator(draft)
      const normalized = normalizeDefaults(draft)
      await writeAtomic(`${JSON.stringify(normalized, null, 2)}\n`)
      state = normalized
      return state
    })
    queue = run.catch(() => {})
    return run
  }

  return {
    filePath,
    load,
    async read() {
      const current = await load()
      return {
        ...current,
        workspacePresets: { ...current.workspacePresets },
        deferred: { enabled: current.deferred.enabled, priority: [...current.deferred.priority] },
      }
    },
    async setWorkspacePreset(workspaceId, presetId) {
      await load()
      return mutate((draft) => {
        if (presetId === null) delete draft.workspacePresets[workspaceId]
        else draft.workspacePresets[workspaceId] = presetId
      })
    },
    async setSubagentPreset(presetId) {
      await load()
      return mutate((draft) => {
        draft.subagentPreset = presetId === null ? null : presetId
      })
    },
    async setDeferred({ enabled, priority }) {
      await load()
      return mutate((draft) => {
        draft.deferred = {
          enabled: enabled === true,
          priority: Array.isArray(priority) ? [...priority] : [],
        }
      })
    },
  }
}

export function isHealthyPreset(row) {
  return row !== null && typeof row === 'object' && typeof row.id === 'string' && row.id.trim() !== '' && row.broken === undefined
}

export function pickWorkspacePreset(defaults, workspaceId, healthyIds) {
  const id = defaults?.workspacePresets?.[workspaceId]
  if (typeof id !== 'string' || id === '') return undefined
  return healthyIds instanceof Set ? (healthyIds.has(id) ? id : undefined) : (healthyIds.includes(id) ? id : undefined)
}

export function pickSubagentPreset(defaults, healthyIds) {
  const id = defaults?.subagentPreset
  if (typeof id !== 'string' || id === '') return undefined
  return healthyIds instanceof Set ? (healthyIds.has(id) ? id : undefined) : (healthyIds.includes(id) ? id : undefined)
}

export function providerSupportsIndependentPreset(subagents, providerName) {
  const registry = subagents?.providers
  if (registry !== null && typeof registry === 'object' && typeof registry.get === 'function') {
    const provider = registry.get(providerName)
    if (provider === undefined || provider === null) return false
    return provider.capabilities?.agentPreset === true && provider.inheritsParentContext !== true
  }
  // Older or stripped runtimes without the private provider map: only the standard spawn provider is known to qualify.
  return providerName === 'spawn'
}

async function isHealthyById(agentPresets, presetId) {
  try {
    const rows = await agentPresets.list()
    return Array.isArray(rows) && rows.some(row => isHealthyPreset(row) && row.id === presetId)
  } catch {
    return false
  }
}

/**
 * Route subagent activations that leave the preset to this plugin's configured
 * default. Explicit `spec.agentPreset` always wins; providers that inherit the
 * parent context (such as fork) are never touched.
 */
export function installSubagentRouting(subagents, agentPresets, store, onError = () => {}) {
  if (typeof subagents?.startActivation !== 'function') return () => {}
  const original = subagents.startActivation
  if (original?.[WRAPPED_MARK] === true) return () => {}
  const hadOwn = Object.prototype.hasOwnProperty.call(subagents, 'startActivation')

  const wrapped = async function startActivation(spec) {
    let presetId
    if (spec !== null && typeof spec === 'object' && spec.agentPreset === undefined
      && providerSupportsIndependentPreset(subagents, spec.provider)) {
      // A failure while preparing our default must never block delegation.
      try {
        const defaults = await store.read()
        const candidate = defaults.subagentPreset
        if (typeof candidate === 'string' && candidate !== '' && await isHealthyById(agentPresets, candidate)) {
          presetId = candidate
        }
      } catch (error) {
        onError(error)
      }
    }
    if (presetId === undefined) return await original.call(subagents, spec)
    return await original.call(subagents, { ...spec, agentPreset: presetId })
  }
  try {
    Object.defineProperty(wrapped, WRAPPED_MARK, { value: true })
  } catch { /* non-configurable function: marker is optional for cleanup below */ }
  subagents.startActivation = wrapped

  return () => {
    const current = subagents.startActivation
    if (current !== wrapped && current?.[WRAPPED_MARK] !== true) return
    if (hadOwn) subagents.startActivation = original
    else delete subagents.startActivation
  }
}

function toPresetRow(row) {
  const out = {
    id: row.id,
    name: typeof row.name === 'string' && row.name.trim() !== '' ? row.name : row.id,
  }
  if (typeof row.description === 'string' && row.description.trim() !== '') out.description = row.description
  if (typeof row.order === 'number' && Number.isFinite(row.order)) out.order = row.order
  if (row.broken !== undefined) out.broken = String(row.broken)
  return out
}

/* ---------- deferred preset ("preset 后置") special mode ---------- */

export const DEFERRED_PURPOSE = 'workplace-preset-route'
export const DEFERRED_MAX_TOKENS = 800
export const DEFERRED_TIMEOUT_MS = 12000
const DEFERRED_TEXT_LIMIT = 4000
const DEFERRED_DESCRIPTION_LIMIT = 280

/** Healthy presets in the user-configured priority order; unknown or broken ids are skipped. */
export function deferredCandidates(defaults, healthyRows) {
  const priority = defaults?.deferred?.priority
  if (!Array.isArray(priority) || !Array.isArray(healthyRows)) return []
  const byId = new Map(healthyRows.filter(isHealthyPreset).map(row => [row.id, row]))
  const seen = new Set()
  const out = []
  for (const entry of priority) {
    if (typeof entry !== 'string' || seen.has(entry)) continue
    const row = byId.get(entry)
    if (row === undefined) continue
    seen.add(entry)
    out.push(row)
  }
  return out
}

function clipText(value, limit) {
  return typeof value === 'string' ? value.slice(0, limit) : ''
}

/** Routing instructions plus the user's first message for the small selection call. */
export function buildDeferredRoutePrompt(candidates, text) {
  const lines = [
    'You route a new conversation to the most suitable agent preset.',
    'Pick exactly one preset from the candidates below for what the user is about to ask.',
    'The candidates are listed from highest to lowest priority; prefer an earlier candidate when two are equally suitable.',
    'Reply with the preset id only, exactly as written after "id:", with no explanation or punctuation.',
    '',
    'Candidates:',
  ]
  for (const [index, candidate] of candidates.entries()) {
    const name = typeof candidate.name === 'string' && candidate.name.trim() !== '' ? candidate.name : candidate.id
    const description = clipText(candidate.description, DEFERRED_DESCRIPTION_LIMIT).replace(/\s+/g, ' ').trim()
    lines.push(`${index + 1}. id: ${candidate.id} | name: ${name}${description === '' ? '' : ` | description: ${description}`}`)
  }
  const userText = clipText(typeof text === 'string' ? text : '', DEFERRED_TEXT_LIMIT)
  return {
    system: lines.join('\n'),
    userText: `The user's first message:\n"""\n${userText}\n"""\n\nPreset id:`,
  }
}

function tokenBoundaryChar(ch) {
  return /[a-z0-9_-]/i.test(ch)
}

/** Extract one candidate id from a model reply; returns null when nothing recognisable was said. */
export function parseDeferredPresetReply(reply, candidates) {
  if (typeof reply !== 'string' || !Array.isArray(candidates) || candidates.length === 0) return null
  const trimmed = reply.trim()
  if (trimmed === '') return null
  const cleaned = trimmed
    .replace(/^```[a-zA-Z0-9_-]*\s*/, '')
    .replace(/```$/, '')
    .trim()
    .replace(/^[`"'“”‘’\s]+|[`"'“”‘’\s.。:：]+$/g, '')
  for (const candidate of candidates) {
    if (cleaned === candidate.id) return candidate.id
  }
  const cleanedLower = cleaned.toLowerCase()
  for (const candidate of candidates) {
    if (typeof candidate.name === 'string' && candidate.name.trim() !== '' && cleanedLower === candidate.name.trim().toLowerCase()) {
      return candidate.id
    }
  }
  if (/^\d+$/.test(cleaned)) {
    const index = Number(cleaned) - 1
    if (index >= 0 && index < candidates.length) return candidates[index].id
  }
  const lowerReply = trimmed.toLowerCase()
  let best = null
  for (const candidate of candidates) {
    const idLower = candidate.id.toLowerCase()
    let from = 0
    while (from <= lowerReply.length - idLower.length) {
      const index = lowerReply.indexOf(idLower, from)
      if (index < 0) break
      const before = index === 0 ? '' : lowerReply[index - 1]
      const after = index + idLower.length >= lowerReply.length ? '' : lowerReply[index + idLower.length]
      if (!tokenBoundaryChar(before) && !tokenBoundaryChar(after)) {
        if (best === null || index < best.index || (index === best.index && candidate.id.length > best.id.length)) {
          best = { id: candidate.id, index }
        }
        break
      }
      from = index + 1
    }
  }
  return best === null ? null : best.id
}

/** Choose the least reasoning effort the routed model offers, so the small call stays cheap. */
export function configureDeferredRouteCall(controls, info) {
  const efforts = info?.reasoning?.efforts
  if (!Array.isArray(efforts) || efforts.length === 0) return controls
  const lowest = efforts.find(effort => effort && /^(off|none|disabled|minimal)$/i.test(String(effort.id))) ?? efforts[0]
  if (lowest === undefined || lowest === null || typeof lowest.id !== 'string' || lowest.id === '') return controls
  return { ...controls, reasoningEffort: lowest.id }
}

/**
 * Run the one-shot selection call through the deployment's default model.
 * Returns the chosen candidate id, or null when no usable answer was produced.
 */
export async function chooseDeferredPresetWithModel(deps, candidates, text, signal) {
  const { llm, agentDefaultModel } = deps
  if (!llm || typeof llm.prepareCall !== 'function') return null
  if (!agentDefaultModel || typeof agentDefaultModel.currentSelection !== 'function') return null
  const selection = agentDefaultModel.currentSelection()
  if (selection === null || typeof selection !== 'object') return null
  if (typeof selection.provider !== 'string' || selection.provider === '' || typeof selection.model !== 'string' || selection.model === '') return null
  const { system, userText } = buildDeferredRoutePrompt(candidates, text)
  const messages = [{ role: 'user', content: [{ type: 'text', text: userText }] }]
  const call = await llm.prepareCall(
    { provider: selection.provider, model: selection.model, maxTokens: DEFERRED_MAX_TOKENS },
    signal,
    configureDeferredRouteCall,
  )
  let reply = ''
  let finishKind = null
  for await (const chunk of call.stream({
    ...call.config,
    messages,
    system,
    purpose: DEFERRED_PURPOSE,
    signal,
  })) {
    if (chunk?.type === 'text-delta' && typeof chunk.text === 'string') reply += chunk.text
    else if (chunk?.type === 'finish') finishKind = chunk.reason?.kind ?? null
  }
  if (finishKind === 'error' || finishKind === 'aborted') return null
  return parseDeferredPresetReply(reply, candidates)
}

function timeoutSignal(parent, timeoutMs) {
  const controller = new AbortController()
  const timeout = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFERRED_TIMEOUT_MS
  const timer = setTimeout(() => controller.abort(new Error('deferred preset selection timed out')), timeout)
  const onAbort = () => controller.abort(parent?.reason)
  if (parent) {
    if (parent.aborted) controller.abort(parent.reason)
    else parent.addEventListener('abort', onAbort, { once: true })
  }
  return {
    signal: controller.signal,
    dispose() {
      clearTimeout(timer)
      parent?.removeEventListener('abort', onAbort)
    },
  }
}

function notRouted(reason, extra = {}) {
  return { routed: false, reason, ...extra }
}

/**
 * Decide and apply the preset for one unsent conversation when the deferred
 * mode is on. The model picks among the user's priority list; any failure
 * (mode off, model error, invalid output, unselectable preset) leaves the
 * conversation sendable with the safest available preset.
 */
export async function routeDeferredPreset(deps, request, signal) {
  const { store, agentPresets, agents, logger = console } = deps
  if (!store || typeof store.read !== 'function' || !agentPresets) return notRouted('unavailable')
  if (signal?.aborted) return notRouted('aborted')
  let defaults
  try {
    defaults = await store.read()
  } catch {
    return notRouted('store-unavailable')
  }
  if (defaults?.deferred?.enabled !== true) return notRouted('disabled')
  if (!agents || typeof agents.get !== 'function' || typeof agents.turnBoundaryOf !== 'function') return notRouted('unavailable')
  const sessionId = request?.sessionId
  if (typeof sessionId !== 'string' || sessionId === '') return notRouted('invalid-request')

  const inspectBlank = () => {
    let agent
    try { agent = agents.get(sessionId) } catch { return { reason: 'unavailable' } }
    if (!agent) return { reason: 'no-agent' }
    try {
      if (typeof agentPresets.presetForSession === 'function' && agentPresets.presetForSession(agent.session) !== null) {
        return { reason: 'already-started' }
      }
      const boundary = agents.turnBoundaryOf(agent.session)
      if (!boundary || boundary.openTurnStartSeq !== null) return { reason: 'already-started' }
    } catch {
      return { reason: 'unavailable' }
    }
    return { agent }
  }

  const first = inspectBlank()
  if (!first.agent) return notRouted(first.reason)

  let rows
  try {
    const listed = await agentPresets.list()
    rows = Array.isArray(listed) ? listed.filter(isHealthyPreset).map(toPresetRow) : []
  } catch {
    return notRouted('presets-unavailable')
  }
  const candidates = deferredCandidates(defaults, rows)
  if (candidates.length === 0) return notRouted('no-candidates')
  if (signal?.aborted) return notRouted('aborted')

  const askModel = typeof deps.askModel === 'function'
    ? deps.askModel
    : (candidateRows, text, modelSignal) => chooseDeferredPresetWithModel(deps, candidateRows, text, modelSignal)

  let chosenId = null
  let source = 'fallback'
  const timeout = timeoutSignal(signal, deps.timeoutMs)
  try {
    const answer = await askModel(candidates, typeof request.text === 'string' ? request.text : '', timeout.signal)
    if (typeof answer === 'string' && candidates.some(candidate => candidate.id === answer)) {
      chosenId = answer
      source = 'model'
    }
  } catch (error) {
    if (!timeout.signal.aborted) logger?.warn?.(`[workplace-preset] deferred preset model selection failed: ${errorText(error)}`)
  } finally {
    timeout.dispose()
  }
  if (signal?.aborted) return notRouted('aborted')
  if (chosenId === null) {
    chosenId = candidates[0].id
    source = 'fallback'
  }

  // The agent may have changed or started while the model call was in flight.
  const second = inspectBlank()
  if (!second.agent) return notRouted(second.reason)

  const order = [chosenId, ...candidates.map(candidate => candidate.id).filter(id => id !== chosenId)]
  const failures = []
  for (const id of order) {
    if (signal?.aborted) return notRouted('aborted')
    try {
      const selected = await agentPresets.select(second.agent, id)
      return {
        routed: true,
        presetId: typeof selected === 'string' && selected !== '' ? selected : id,
        source: id === chosenId ? source : 'fallback',
      }
    } catch (error) {
      failures.push(`${id}: ${errorText(error)}`)
      logger?.warn?.(`[workplace-preset] could not apply deferred preset ${id}: ${errorText(error)}`)
    }
  }
  return notRouted('select-failed', { error: failures.join('; ') })
}

export function createRpcHandler({
  store,
  agentPresets,
  workspaceRegistry,
  agents,
  llm,
  agentDefaultModel,
  logger,
  timeoutMs,
  askModel,
  resolveService,
}) {
  async function listHealthySorted() {
    let rows = []
    try {
      const listed = await agentPresets.list()
      if (Array.isArray(listed)) rows = listed
    } catch (error) {
      console.warn(`[workplace-preset] cannot list agent presets: ${errorText(error)}`)
    }
    const all = rows.filter(row => row && typeof row.id === 'string').map(toPresetRow)
    return all
      .filter(row => row.broken === undefined)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
  }

  async function buildState() {
    const defaults = await store.read()
    const healthy = await listHealthySorted()
    const defaultId = agentPresets.defaultId
    const defaultPresetId = typeof defaultId === 'string' && healthy.some(row => row.id === defaultId) ? defaultId : null
    return {
      workspacePresets: defaults.workspacePresets,
      subagentPreset: defaults.subagentPreset,
      deferred: { enabled: defaults.deferred.enabled, priority: defaults.deferred.priority },
      presets: healthy,
      defaultPresetId,
    }
  }

  const inflightRoutes = new Map()

  return async function handleRpc(endpoint, payload, signal) {
    try {
      if (endpoint === 'state') return success(await buildState())

      if (endpoint === 'setDeferredMode') {
        if (typeof payload?.enabled !== 'boolean') {
          return failure('invalid-request', 'enabled must be a boolean')
        }
        const defaults = await store.read()
        let priority = defaults.deferred.priority
        if (payload.enabled === true && priority.length === 0) {
          // First enable starts from every healthy preset in registry order; the user can then re-rank.
          priority = (await listHealthySorted()).map(row => row.id)
        }
        await store.setDeferred({ enabled: payload.enabled, priority })
        return success(await buildState())
      }

      if (endpoint === 'setDeferredPriority') {
        if (!Array.isArray(payload?.presetIds)) {
          return failure('invalid-request', 'presetIds must be an array of preset ids')
        }
        const priority = []
        for (const entry of payload.presetIds) {
          if (typeof entry !== 'string' || entry.trim() === '') {
            return failure('invalid-request', 'presetIds must contain non-empty strings')
          }
          const id = entry.trim()
          if (priority.includes(id)) continue
          if (!(await isHealthyById(agentPresets, id))) {
            return failure('preset-not-found', `Unknown or unavailable preset: ${id}`)
          }
          priority.push(id)
        }
        const defaults = await store.read()
        await store.setDeferred({ enabled: defaults.deferred.enabled, priority })
        return success(await buildState())
      }

      if (endpoint === 'route') {
        const sessionId = typeof payload?.sessionId === 'string' ? payload.sessionId : ''
        const service = (name, explicit) => {
          if (explicit !== undefined) return explicit
          if (typeof resolveService !== 'function') return undefined
          try { return resolveService(name) } catch { return undefined }
        }
        const run = () => routeDeferredPreset({
          store,
          agentPresets,
          agents: service('agents', agents),
          llm: service('llm', llm),
          agentDefaultModel: service('agentDefaultModel', agentDefaultModel),
          logger,
          timeoutMs,
          askModel,
        }, payload, signal)
        let result
        if (sessionId !== '' && inflightRoutes.has(sessionId)) {
          result = await inflightRoutes.get(sessionId)
        } else {
          const pending = run()
          if (sessionId !== '') inflightRoutes.set(sessionId, pending)
          try {
            result = await pending
          } finally {
            if (sessionId !== '' && inflightRoutes.get(sessionId) === pending) inflightRoutes.delete(sessionId)
          }
        }
        return success(result)
      }

      if (endpoint === 'setWorkspaceDefault') {
        const workspaceId = payload?.workspaceId
        const presetId = payload?.presetId ?? null
        if (typeof workspaceId !== 'string' || workspaceId.trim() === '') {
          return failure('invalid-request', 'workspaceId must be a non-empty string')
        }
        if (workspaceRegistry.get(workspaceId) === undefined) {
          return failure('workspace-not-found', `Unknown workspace: ${workspaceId}`)
        }
        if (presetId !== null) {
          if (typeof presetId !== 'string' || presetId.trim() === '') {
            return failure('invalid-request', 'presetId must be a non-empty string or null')
          }
          if (!(await isHealthyById(agentPresets, presetId))) {
            return failure('preset-not-found', `Unknown or unavailable preset: ${presetId}`)
          }
        }
        await store.setWorkspacePreset(workspaceId, presetId)
        return success(await buildState())
      }

      if (endpoint === 'setSubagentDefault') {
        const presetId = payload?.presetId ?? null
        if (presetId !== null) {
          if (typeof presetId !== 'string' || presetId.trim() === '') {
            return failure('invalid-request', 'presetId must be a non-empty string or null')
          }
          if (!(await isHealthyById(agentPresets, presetId))) {
            return failure('preset-not-found', `Unknown or unavailable preset: ${presetId}`)
          }
        }
        await store.setSubagentPreset(presetId)
        return success(await buildState())
      }

      return failure('unknown-endpoint', `Unknown endpoint: ${String(endpoint)}`)
    } catch (error) {
      console.warn(`[workplace-preset] request ${String(endpoint)} failed: ${errorText(error)}`)
      return failure('internal-error', errorText(error))
    }
  }
}

export function apply(ctx) {
  const store = createDefaultsStore()
  void store.load()

  ctx.inject(['subagents', 'agentPresets'], (scope) => {
    const subagents = scope.get('subagents')
    const agentPresets = scope.get('agentPresets')
    if (!subagents || !agentPresets) return undefined
    const dispose = installSubagentRouting(subagents, agentPresets, store, (error) => {
      console.warn(`[workplace-preset] subagent routing fell back to parent preset: ${errorText(error)}`)
    })
    return () => {
      try { dispose() } catch { /* scope teardown */ }
    }
  })

  ctx.inject(['connection', 'webServer', 'agentPresets', 'workspaceRegistry'], (scope) => {
    const rpc = scope?.connection?.rpc
    if (typeof rpc?.handle !== 'function') return undefined
    const getService = (name) => {
      try { return scope.get(name) ?? ctx.get?.(name) } catch { return undefined }
    }
    const handler = createRpcHandler({
      store,
      agentPresets: scope.get('agentPresets'),
      workspaceRegistry: scope.get('workspaceRegistry'),
      resolveService: getService,
    })
    const dispose = rpc.handle(CHANNEL, async (endpoint, payload, signal) => {
      if (signal?.aborted) return failure('aborted', 'Request aborted')
      return await handler(endpoint, payload, signal)
    })
    return () => {
      try { if (typeof dispose === 'function') dispose() } catch { /* scope teardown */ }
    }
  })
}

export const __workplacePresetHostInternals = {
  CHANNEL,
  createDefaultsStore,
  createRpcHandler,
  installSubagentRouting,
  deferredCandidates,
  buildDeferredRoutePrompt,
  parseDeferredPresetReply,
  configureDeferredRouteCall,
  chooseDeferredPresetWithModel,
  routeDeferredPreset,
}
