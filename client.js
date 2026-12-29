window.__ModuleLoader__.load({
  id: 'dsh-workplace-preset',
  factory(require) {
    'use strict'

    const React = require('react')
    const ReactDOM = require('react-dom')
    const h = React.createElement
    const {
      useCallback,
      useEffect,
      useId,
      useLayoutEffect,
      useRef,
      useState,
      useSyncExternalStore,
    } = React

    const NS = 'dsh-workplace-preset'
    const CHANNEL = '/workplace-preset'
    const WRAP_MARK = '__dshWorkplacePresetWrapped'
    const PANEL_WIDTH = 352
    const TOOLBOX_REGISTRY = '__dshWioaaToolboxV1'
    const TOOLBOX_TOOL_ID = 'dsh-workplace-preset'

    /* Shared registry with dsh-wioaa-toolbox: whoever loads first creates it. */
    function toolPanelRegistry() {
      const existing = globalThis[TOOLBOX_REGISTRY]
      if (existing) return existing
      const tools = new Map()
      const hubs = new Set()
      const listeners = new Set()
      let snapshot = []
      let registrations = 0

      const notify = () => {
        snapshot = Array.from(tools.values()).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id))
        for (const listener of Array.from(listeners)) {
          try {
            listener()
          } catch (error) {
            console.error('[wioaa-toolbox] panel listener failed', error)
          }
        }
      }

      const unmountStandalone = (entry) => {
        if (!entry.standaloneDispose) return
        const dispose = entry.standaloneDispose
        entry.standaloneDispose = null
        dispose()
      }

      const sync = (entry) => {
        if (!tools.has(entry.id)) return
        try {
          if (hubs.size > 0) {
            unmountStandalone(entry)
          } else if (!entry.standaloneDispose) {
            const dispose = entry.mountStandalone()
            entry.standaloneDispose = typeof dispose === 'function' ? dispose : () => {}
          }
        } catch (error) {
          console.error('[wioaa-toolbox] panel registration failed', entry.id, error)
        }
      }

      const created = {
        version: 1,
        subscribe(listener) {
          listeners.add(listener)
          return () => {
            listeners.delete(listener)
          }
        },
        getSnapshot() {
          return snapshot
        },
        hasHub() {
          return hubs.size > 0
        },
        registerTool(entry) {
          if (!entry || typeof entry.id !== 'string' || typeof entry.render !== 'function' || typeof entry.mountStandalone !== 'function') {
            throw new TypeError('Invalid tool panel entry')
          }
          if (tools.has(entry.id)) throw new Error('Duplicate tool panel: ' + entry.id)
          const registered = { ...entry, registrationId: ++registrations, standaloneDispose: null }
          tools.set(entry.id, registered)
          sync(registered)
          notify()
          let active = true
          return () => {
            if (!active) return
            active = false
            if (tools.get(entry.id) === registered) tools.delete(entry.id)
            try {
              unmountStandalone(registered)
            } catch (error) {
              console.error('[wioaa-toolbox] standalone cleanup failed', entry.id, error)
            } finally {
              notify()
            }
          }
        },
        registerHub(id) {
          if (typeof id !== 'string' || id === '') throw new TypeError('Hub id is required')
          if (hubs.has(id)) throw new Error('Duplicate tool hub: ' + id)
          hubs.add(id)
          for (const entry of tools.values()) sync(entry)
          notify()
          let active = true
          return () => {
            if (!active) return
            active = false
            hubs.delete(id)
            if (hubs.size === 0) {
              for (const entry of tools.values()) sync(entry)
            }
            notify()
          }
        },
      }
      Object.defineProperty(globalThis, TOOLBOX_REGISTRY, { value: created, configurable: true, enumerable: false, writable: false })
      return created
    }

    function createServiceWorkspaceHook(service) {
      const list = service.list
      return function useServiceWorkspaces(selector) {
        const subscribe = useCallback(listener => list.subscribe(listener), [])
        const getSnapshot = useCallback(() => list.getSnapshot(), [])
        return selector(useSyncExternalStore(subscribe, getSnapshot, getSnapshot))
      }
    }

    const ZH = {
      chipDefault: '默认 {name}',
      chipGlobal: '默认 跟随全局',
      chipGlobalName: '跟随全局',
      chipAria: '默认预设：{state}。打开工作区新对话与子智能体的默认预设设置',
      chipTitle: '工作区新对话与子智能体的默认预设',
      panelTitle: '默认预设',
      panelSubtitle: '只影响之后开始的新对话和子智能体；手动选择始终优先。',
      close: '关闭',
      sectionWorkspace: '此工作区的新对话',
      noWorkspace: '当前会话还没有归入任何工作区，暂时无法设置工作区默认预设。',
      followGlobal: '跟随全局默认',
      followGlobalHint: '当前全局默认：{name}',
      globalUnknown: '由 DSH 的全局默认决定',
      sectionSubagent: '子智能体默认预设',
      subagentInherit: '跟随父对话',
      subagentInheritHint: '不指定预设，子智能体沿用父对话的预设',
      defaultBadge: '全局默认',
      loadingPresets: '正在读取预设列表…',
      loadFailed: '无法读取预设配置。',
      retry: '重试',
      noPresets: '没有可用的 Agent 预设。请先在设置里检查预设配置。',
      saving: '保存中…',
      saveFailed: '保存失败，请稍后重试。',
      saveWorkspaceFailed: '保存工作区默认预设失败，请重试。',
      saveSubagentFailed: '保存子智能体默认预设失败，请重试。',
      savedToast: '已保存',
      footerNote: '子智能体默认仅作用于支持独立预设的子智能体（spawn）；fork 会继承父对话。',
      menuParent: '新对话默认预设',
      settingsNav: '默认预设',
      toolboxDesc: '为每个工作区的新对话和子智能体设置默认预设，并可开启预设后置',
      settingsTitle: '工作区与子智能体默认预设',
      settingsIntro: '为每个工作区的新对话指定默认 Agent 预设，并可为子智能体单独指定默认预设。这些设置只影响之后开始的新对话和子智能体；对话里手动选择的预设始终优先。',
      wsCardTitle: '工作区新对话默认预设',
      wsCardHint: '新建对话会自动带上所选预设。你在对话里手动切换预设时，只影响当前对话，不会改动工作区默认。',
      wsEmpty: '还没有工作区。先在侧边栏创建工作区，再回来设置它的默认预设。',
      loadingWorkspaces: '正在读取工作区列表…',
      wsSelectAria: '工作区「{name}」的新对话默认预设',
      followGlobalOption: '跟随全局默认',
      followGlobalOptionNamed: '跟随全局默认（{name}）',
      subCardTitle: '子智能体默认预设',
      subCardHint: '主智能体派生没有显式指定预设的子智能体时使用该预设。仅对支持独立预设的子智能体（spawn）生效，fork 继续继承父对话；工具配置或模型显式指定的预设始终优先。',
      subSelectLabel: '子智能体使用的预设',
      subSelectAria: '子智能体默认预设',
      subagentInheritOption: '跟随父对话（不指定）',
      deferredCardTitle: '特殊模式：预设后置（实验性）',
      deferredCardHint: '默认关闭。开启后，新建对话不会预先套用工作区默认预设：你发送第一条消息时，由模型从下面的候选预设中挑选一个并切换，然后再开始生成回答。每条新对话会多一次模型请求，首条消息可能稍慢；模型不可用、超时或输出无法识别时，按优先级回退到第一个可用预设。对话中的显式选择和子智能体默认预设不受影响。',
      deferredToggleLabel: '启用预设后置',
      deferredOn: '已开启',
      deferredOff: '已关闭',
      deferredPriorityTitle: '候选预设与优先级（从高到低）',
      deferredPriorityHint: '只有勾选的预设会交给模型挑选；顺序越靠前优先级越高，也作为模型失败时的回退顺序。',
      deferredEmptyPriority: '尚未勾选任何候选预设。请至少勾选一个，否则该模式下第一条消息会沿用当前预设。',
      deferredFallbackHint: '该模式对所有新建对话生效，包括未归入工作区的空白对话。',
      deferredToggleFailed: '保存特殊模式开关失败，请重试。',
      deferredPriorityFailed: '保存候选优先级失败，请重试。',
      deferredPopoverNote: '特殊模式「预设后置」已开启：新对话的预设会在你发送第一条消息时由模型挑选，下面的工作区默认暂不生效；子智能体默认照常生效。',
      chipDeferred: '默认 首条消息决定',
      chipDeferredName: '由模型在第一条消息时挑选',
      includePreset: '将「{name}」加入候选预设',
      moveUp: '上移',
      moveDown: '下移',
      moveUpNamed: '将「{name}」上移',
      moveDownNamed: '将「{name}」下移',
    }

    const EN = {
      chipDefault: 'Default {name}',
      chipGlobal: 'Default: Global',
      chipGlobalName: 'Follow global',
      chipAria: 'Default presets: {state}. Open default preset settings for workspace conversations and subagents',
      chipTitle: 'Default presets for workspace conversations and subagents',
      panelTitle: 'Default presets',
      panelSubtitle: 'Only affects conversations and subagents started afterwards. Explicit choices always win.',
      close: 'Close',
      sectionWorkspace: 'New conversations in this workspace',
      noWorkspace: 'This conversation is not in a workspace yet, so a workspace default cannot be set.',
      followGlobal: 'Follow the global default',
      followGlobalHint: 'Current global default: {name}',
      globalUnknown: 'Decided by the DSH global default',
      sectionSubagent: 'Default subagent preset',
      subagentInherit: 'Follow the parent conversation',
      subagentInheritHint: 'Leave the preset unset; subagents inherit the parent preset',
      defaultBadge: 'Global default',
      loadingPresets: 'Reading presets…',
      loadFailed: 'Could not read the preset configuration.',
      retry: 'Retry',
      noPresets: 'No Agent presets are available. Check the preset configuration in Settings.',
      saving: 'Saving…',
      saveFailed: 'Save failed. Please try again.',
      saveWorkspaceFailed: 'Could not save the workspace default preset. Please try again.',
      saveSubagentFailed: 'Could not save the subagent default preset. Please try again.',
      savedToast: 'Saved',
      footerNote: 'The subagent default only applies to subagents that support independent presets (spawn); fork inherits the parent conversation.',
      menuParent: 'Default preset for new conversations',
      settingsNav: 'Default presets',
      toolboxDesc: 'Defaults for new workspace conversations and subagents, with an optional deferred-preset mode',
      settingsTitle: 'Workspace and subagent default presets',
      settingsIntro: 'Choose a default Agent preset for new conversations in each workspace, and a separate default preset for subagents. These settings only affect conversations and subagents started afterwards; explicit choices in a conversation always win.',
      wsCardTitle: 'Default preset for new workspace conversations',
      wsCardHint: 'New conversations start with the selected preset. Switching the preset inside a conversation only affects that conversation and leaves the workspace default unchanged.',
      wsEmpty: 'No workspaces yet. Create one in the sidebar, then come back to set its default preset.',
      loadingWorkspaces: 'Reading workspaces…',
      wsSelectAria: 'Default preset for new conversations in workspace “{name}”',
      followGlobalOption: 'Follow global default',
      followGlobalOptionNamed: 'Follow global default ({name})',
      subCardTitle: 'Default subagent preset',
      subCardHint: 'Used when the main agent spawns a subagent without an explicit preset. Applies only to subagents that support independent presets (spawn); fork keeps inheriting the parent conversation. A preset set in the tool configuration or chosen by the model always wins.',
      subSelectLabel: 'Preset for subagents',
      subSelectAria: 'Default subagent preset',
      subagentInheritOption: 'Follow parent conversation (unset)',
      deferredCardTitle: 'Special mode: deferred preset (experimental)',
      deferredCardHint: 'Off by default. When enabled, new conversations do not receive the workspace default preset upfront: when you send the first message, a model picks one of the candidate presets below, switches to it, and only then starts answering. Each new conversation adds one small model request and the first reply may be a little slower; if the model is unavailable, times out, or gives no recognisable answer, the first available preset in priority order is used instead. Explicit choices in a conversation and subagent defaults are unaffected.',
      deferredToggleLabel: 'Enable deferred preset',
      deferredOn: 'On',
      deferredOff: 'Off',
      deferredPriorityTitle: 'Candidate presets and priority (highest first)',
      deferredPriorityHint: 'Only checked presets are offered to the model; earlier entries have higher priority and are also the fallback order when the model fails.',
      deferredEmptyPriority: 'No candidate presets are checked. Check at least one, otherwise the first message keeps the current preset in this mode.',
      deferredFallbackHint: 'This mode applies to every new conversation, including blank conversations not in any workspace.',
      deferredToggleFailed: 'Could not save the special mode switch. Please try again.',
      deferredPriorityFailed: 'Could not save the candidate priority list. Please try again.',
      deferredPopoverNote: 'The “deferred preset” special mode is on: the preset for a new conversation is picked by a model when you send the first message, so the workspace defaults below do not apply right now; subagent defaults still apply.',
      chipDeferred: 'Default: chosen on first message',
      chipDeferredName: 'chosen by the model on the first message',
      includePreset: 'Include “{name}” as a candidate preset',
      moveUp: 'Move up',
      moveDown: 'Move down',
      moveUpNamed: 'Move “{name}” up',
      moveDownNamed: 'Move “{name}” down',
    }

    const STYLES = [
      // Hero chip: same compact 28px geometry as the worktree option next to it.
      '.dwp-chip{display:inline-flex;align-items:center;gap:6px;flex:none;height:28px;max-width:260px;margin:0;padding:0 8px;border:none;border-radius:var(--dsw-radius-sm,6px);background:transparent;color:var(--dsw-alias-label-secondary,inherit);font:inherit;font-size:13px;font-weight:500;line-height:20px;white-space:nowrap;cursor:pointer}',
      '.dwp-chip:hover,.dwp-chip[aria-expanded="true"]{background:var(--dsw-alias-interactive-bg-hover,color-mix(in srgb,var(--dsw-alias-label-primary,currentColor) 7%,transparent))}',
      '.dwp-chip:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#3b82f6);outline-offset:1px}',
      '.dwp-chip svg{flex:none}',
      '.dwp-chip-label{min-width:0;overflow:hidden;text-overflow:ellipsis}',
      // Popover panel, portalled to document.body so the hero layout cannot clip it.
      '.dwp-panel{position:fixed;z-index:1200;display:flex;flex-direction:column;box-sizing:border-box;overflow:hidden;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.32));border-radius:14px;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,inherit);box-shadow:0 16px 48px rgba(0,0,0,.2),0 2px 8px rgba(0,0,0,.08);font-family:inherit;font-size:13px;line-height:20px;text-align:left}',
      '.dwp-panel *{box-sizing:border-box}',
      '.dwp-panel:focus{outline:none}',
      '.dwp-panel-head{display:flex;align-items:flex-start;gap:10px;flex:none;padding:14px 12px 10px 16px;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.2))}',
      '.dwp-panel-titles{flex:1;min-width:0}',
      '.dwp-panel-title{margin:0;font-size:15px;font-weight:650;line-height:22px}',
      '.dwp-panel-sub{margin:3px 0 0;color:var(--dsw-alias-label-secondary,inherit);font-size:12px;line-height:18px}',
      '.dwp-iconbtn{display:inline-flex;align-items:center;justify-content:center;flex:none;width:28px;height:28px;margin:0;padding:0;border:none;border-radius:7px;background:transparent;color:var(--dsw-alias-label-tertiary,inherit);cursor:pointer}',
      '.dwp-iconbtn:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary,currentColor) 7%,transparent);color:var(--dsw-alias-label-primary,inherit)}',
      '.dwp-iconbtn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#3b82f6);outline-offset:1px}',
      '.dwp-panel-body{display:flex;flex-direction:column;gap:14px;min-height:0;padding:12px 8px 10px;overflow:auto}',
      '.dwp-section{display:flex;flex-direction:column;gap:3px;min-width:0}',
      '.dwp-section-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;min-width:0;padding:0 8px 3px}',
      '.dwp-section-label{flex:none;color:var(--dsw-alias-label-tertiary,inherit);font-size:11px;font-weight:650;line-height:16px;letter-spacing:.03em}',
      '.dwp-section-meta{min-width:0;overflow:hidden;color:var(--dsw-alias-label-tertiary,inherit);font-size:11px;line-height:16px;text-overflow:ellipsis;white-space:nowrap}',
      '.dwp-rows{display:flex;flex-direction:column;gap:1px}',
      '.dwp-row{display:flex;align-items:center;gap:10px;width:100%;margin:0;padding:7px 8px;border:1px solid transparent;border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:13px;line-height:19px;text-align:left;cursor:pointer}',
      '.dwp-row:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-label-primary,currentColor) 6%,transparent)}',
      '.dwp-row:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#3b82f6);outline-offset:-1px}',
      '.dwp-row:disabled{cursor:default;opacity:.55}',
      '.dwp-row.is-selected{background:color-mix(in srgb,var(--dsw-alias-brand-primary,#3b82f6) 8%,transparent)}',
      '.dwp-row-main{display:flex;flex:1;flex-direction:column;gap:1px;min-width:0}',
      '.dwp-row-title-line{display:flex;align-items:center;gap:6px;min-width:0}',
      '.dwp-row-title{min-width:0;overflow:hidden;font-weight:550;text-overflow:ellipsis;white-space:nowrap}',
      '.dwp-row-sub{overflow:hidden;color:var(--dsw-alias-label-tertiary,inherit);font-size:11px;line-height:16px;text-overflow:ellipsis;white-space:nowrap}',
      '.dwp-row-check{display:inline-flex;align-items:center;justify-content:center;flex:none;width:16px;height:16px;color:var(--dsw-alias-brand-primary,#3b82f6)}',
      '.dwp-tag{display:inline-flex;align-items:center;flex:none;padding:0 6px;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-brand-primary,#3b82f6) 14%,transparent);color:var(--dsw-alias-brand-primary,#3b82f6);font-size:10px;font-weight:600;line-height:16px}',
      '.dwp-note{margin:0;padding:4px 8px;color:var(--dsw-alias-label-tertiary,inherit);font-size:12px;line-height:18px}',
      '.dwp-state{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 8px;color:var(--dsw-alias-label-secondary,inherit);font-size:12px;line-height:18px}',
      '.dwp-error{margin:0;padding:8px 10px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-danger-primary,#d1242f) 28%,transparent);border-radius:9px;background:color-mix(in srgb,var(--dsw-alias-state-danger-primary,#d1242f) 7%,transparent);color:var(--dsw-alias-label-primary,inherit);font-size:12px;line-height:18px}',
      '.dwp-panel-foot{flex:none;padding:9px 16px 11px;border-top:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.2));color:var(--dsw-alias-label-tertiary,inherit);font-size:11px;line-height:16px}',
      '.dwp-linkbtn{display:inline-flex;align-items:center;justify-content:center;flex:none;min-height:26px;margin:0;padding:0 9px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.35));border-radius:7px;background:transparent;color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:12px;cursor:pointer}',
      '.dwp-linkbtn:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary,currentColor) 6%,transparent)}',
      '.dwp-linkbtn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#3b82f6);outline-offset:1px}',
      // Settings page.
      '.dwp-settings{display:flex;flex-direction:column;gap:20px;width:100%;max-width:720px;min-width:0;color:var(--dsw-alias-label-primary,inherit)}',
      '.dwp-settings-head{display:flex;flex-direction:column;gap:6px}',
      '.dwp-settings-title{margin:0;font-size:16px;line-height:24px;font-weight:500;color:var(--dsw-alias-label-primary,inherit)}',
      '.dwp-intro{margin:0;color:var(--dsw-alias-label-tertiary,inherit);font-size:14px;line-height:22px}',
      '.dwp-card{display:flex;flex-direction:column;gap:14px;min-width:0;padding:16px;border:0.5px solid var(--dsw-alias-settings-card-stroke,var(--dsw-alias-border-l1,rgba(127,127,127,.25)));border-radius:var(--dsw-radius-xl,14px);background:var(--dsw-alias-settings-card-fill,transparent)}',
      '.dwp-card-head{display:flex;flex-direction:column;gap:5px}',
      '.dwp-card-title{margin:0;font-size:14px;font-weight:600;line-height:22px}',
      '.dwp-desc{margin:0;color:var(--dsw-alias-label-secondary,inherit);font-size:13px;line-height:20px}',
      '.dwp-settings .dwp-error{margin:0}',
      '.dwp-alert{display:flex;align-items:flex-start;gap:8px;padding:9px 11px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-danger-primary,#d1242f) 28%,transparent);border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-state-danger-primary,#d1242f) 7%,transparent);font-size:12px;line-height:18px}',
      '.dwp-alert-dot{flex:none;width:7px;height:7px;margin-top:5px;border-radius:50%;background:var(--dsw-alias-state-danger-primary,#d1242f)}',
      '.dwp-ws-list{display:flex;flex-direction:column;gap:2px;margin:0;padding:0;list-style:none}',
      '.dwp-ws-row{display:flex;align-items:center;justify-content:space-between;gap:16px;min-width:0;padding:8px 0}',
      '.dwp-ws-list .dwp-ws-row + .dwp-ws-row{border-top:0.5px solid var(--dsw-alias-border-l1,rgba(127,127,127,.2))}',
      '.dwp-ws-meta{display:flex;flex:1;flex-direction:column;gap:1px;min-width:0}',
      '.dwp-ws-name{overflow:hidden;font-size:13px;font-weight:550;line-height:20px;text-overflow:ellipsis;white-space:nowrap}',
      '.dwp-ws-path{overflow:hidden;color:var(--dsw-alias-label-tertiary,inherit);font-size:12px;line-height:17px;text-overflow:ellipsis;white-space:nowrap}',
      '.dwp-select-wrap{position:relative;display:inline-flex;align-items:center;flex:0 1 280px;min-width:170px}',
      '.dwp-select{-webkit-appearance:none;appearance:none;width:100%;height:34px;margin:0;padding:0 30px 0 10px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.32));border-radius:9px;background:var(--dsw-alias-bg-base,transparent);color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:13px;line-height:20px;text-overflow:ellipsis;cursor:pointer}',
      '.dwp-select option{background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#111)}',
      '.dwp-select:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#3b82f6);outline-offset:1px}',
      '.dwp-select:disabled{opacity:.55;cursor:default}',
      '.dwp-select-chevron{position:absolute;right:10px;display:inline-flex;align-items:center;color:var(--dsw-alias-label-tertiary,inherit);pointer-events:none}',
      '.dwp-settings-state{margin:0;color:var(--dsw-alias-label-tertiary,inherit);font-size:13px;line-height:20px}',
      // Deferred preset special mode.
      '.dwp-switch-row{display:flex;align-items:flex-start;justify-content:space-between;gap:16px}',
      '.dwp-switch{display:inline-flex;align-items:center;gap:8px;flex:none;padding-top:2px;cursor:pointer}',
      '.dwp-toggle{-webkit-appearance:none;appearance:none;position:relative;flex:none;width:36px;height:20px;margin:0;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.32));border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-label-primary,currentColor) 12%,transparent);cursor:pointer;transition:background .15s}',
      '.dwp-toggle::after{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:var(--dsw-alias-bg-base,#fff);box-shadow:0 1px 2px rgba(0,0,0,.25);transition:transform .15s}',
      '.dwp-toggle:checked{background:var(--dsw-alias-brand-primary,#3b82f6);border-color:transparent}',
      '.dwp-toggle:checked::after{transform:translateX(16px)}',
      '.dwp-toggle:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#3b82f6);outline-offset:2px}',
      '.dwp-toggle:disabled{opacity:.55;cursor:default}',
      '.dwp-toggle-state{min-width:34px;color:var(--dsw-alias-label-secondary,inherit);font-size:12px;line-height:20px}',
      '.dwp-priority{display:flex;flex-direction:column;gap:8px;padding-top:12px;border-top:0.5px solid var(--dsw-alias-border-l1,rgba(127,127,127,.2))}',
      '.dwp-priority-head{display:flex;flex-direction:column;gap:2px}',
      '.dwp-priority-title{margin:0;font-size:13px;font-weight:600;line-height:20px}',
      '.dwp-hint{margin:0;color:var(--dsw-alias-label-tertiary,inherit);font-size:12px;line-height:18px}',
      '.dwp-priority-list{display:flex;flex-direction:column;gap:2px;margin:0;padding:0;list-style:none}',
      '.dwp-priority-row{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:32px;padding:3px 6px;border-radius:8px}',
      '.dwp-priority-row.is-included{background:color-mix(in srgb,var(--dsw-alias-brand-primary,#3b82f6) 7%,transparent)}',
      '.dwp-priority-label{display:flex;align-items:center;gap:8px;flex:1;min-width:0;cursor:pointer}',
      '.dwp-priority-label input[type=checkbox]{flex:none;width:15px;height:15px;margin:0;accent-color:var(--dsw-alias-brand-primary,#3b82f6);cursor:pointer}',
      '.dwp-priority-label input[type=checkbox]:disabled{cursor:default}',
      '.dwp-priority-rank{display:inline-flex;align-items:center;justify-content:center;flex:none;min-width:18px;height:18px;padding:0 4px;border-radius:5px;background:color-mix(in srgb,var(--dsw-alias-brand-primary,#3b82f6) 14%,transparent);color:var(--dsw-alias-brand-primary,#3b82f6);font-size:11px;font-weight:650;line-height:18px}',
      '.dwp-priority-name{min-width:0;overflow:hidden;font-size:13px;line-height:20px;text-overflow:ellipsis;white-space:nowrap}',
      '.dwp-priority-actions{display:inline-flex;gap:2px;flex:none}',
      '.dwp-movebtn{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;margin:0;padding:0;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.3));border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary,inherit);font:inherit;font-size:12px;line-height:1;cursor:pointer}',
      '.dwp-movebtn:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-label-primary,currentColor) 7%,transparent)}',
      '.dwp-movebtn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#3b82f6);outline-offset:1px}',
      '.dwp-movebtn:disabled{opacity:.35;cursor:default}',
      '@media (max-width:640px){.dwp-chip{max-width:160px}.dwp-ws-row{flex-wrap:wrap;gap:8px}.dwp-select-wrap{flex:1 1 100%;min-width:0}.dwp-switch-row{flex-wrap:wrap;gap:10px}}',
    ].join('\n')

    function rpcCall(connection, endpoint, payload, signal) {
      if (!connection || !connection.rpc || typeof connection.rpc.call !== 'function') {
        const error = new Error('DSH connection is unavailable.')
        error.code = 'client/unavailable'
        return Promise.reject(error)
      }
      return connection.rpc.call(CHANNEL, endpoint, payload || {}, signal)
    }

    function unwrapRpc(response) {
      if (response && response.ok === true) return response.value
      const info = response && response.error ? response.error : {}
      const error = new Error(typeof info.message === 'string' && info.message.trim() !== '' ? info.message : 'Workspace preset request failed.')
      error.code = typeof info.code === 'string' ? info.code : 'unknown'
      throw error
    }

    function errorText(error) {
      return error instanceof Error ? error.message : String(error)
    }

    /* ---------- routing state (transport-free, testable) ---------- */

    function emptyRoutingState() {
      return {
        phase: 'idle',
        error: null,
        presets: [],
        defaultPresetId: null,
        workspacePresets: {},
        subagentPreset: null,
        deferredEnabled: false,
        deferredPriority: [],
      }
    }

    function normalizeRoutingState(value) {
      const rawPresets = value && Array.isArray(value.presets) ? value.presets : []
      const presets = []
      const seen = new Set()
      for (const row of rawPresets) {
        if (!row || typeof row.id !== 'string' || row.id === '' || seen.has(row.id)) continue
        if (row.broken !== undefined) continue
        seen.add(row.id)
        presets.push({
          id: row.id,
          name: typeof row.name === 'string' && row.name.trim() !== '' ? row.name : row.id,
          description: typeof row.description === 'string' ? row.description : '',
        })
      }
      const workspacePresets = {}
      const rawMap = value && value.workspacePresets
      if (rawMap && typeof rawMap === 'object' && !Array.isArray(rawMap)) {
        for (const [workspaceId, presetId] of Object.entries(rawMap)) {
          if (typeof presetId === 'string' && presetId !== '') workspacePresets[workspaceId] = presetId
        }
      }
      const subagentPreset = value && typeof value.subagentPreset === 'string' && value.subagentPreset !== ''
        ? value.subagentPreset
        : null
      const defaultPresetId = value && typeof value.defaultPresetId === 'string' && seen.has(value.defaultPresetId)
        ? value.defaultPresetId
        : null
      const rawDeferred = value && value.deferred && typeof value.deferred === 'object' ? value.deferred : null
      const deferredEnabled = rawDeferred !== null && rawDeferred.enabled === true
      const deferredPriority = []
      if (rawDeferred !== null && Array.isArray(rawDeferred.priority)) {
        for (const entry of rawDeferred.priority) {
          if (typeof entry !== 'string' || !seen.has(entry) || deferredPriority.includes(entry)) continue
          deferredPriority.push(entry)
        }
      }
      return {
        phase: 'ready',
        error: null,
        presets,
        defaultPresetId,
        workspacePresets,
        subagentPreset,
        deferredEnabled,
        deferredPriority,
      }
    }

    /** Candidate presets first (priority order), then the remaining healthy presets. */
    function orderedDeferredPresets(snapshot) {
      const priority = Array.isArray(snapshot?.deferredPriority) ? snapshot.deferredPriority : []
      const presets = Array.isArray(snapshot?.presets) ? snapshot.presets : []
      const taken = new Set()
      const items = []
      for (const id of priority) {
        if (taken.has(id)) continue
        const preset = presets.find(row => row.id === id)
        if (!preset) continue
        taken.add(id)
        items.push({ preset, included: true, rank: items.length })
      }
      for (const preset of presets) {
        if (taken.has(preset.id)) continue
        items.push({ preset, included: false, rank: null })
      }
      return items
    }

    function knownPriority(snapshot) {
      const priority = Array.isArray(snapshot?.deferredPriority) ? snapshot.deferredPriority : []
      const presets = Array.isArray(snapshot?.presets) ? snapshot.presets : []
      const out = []
      for (const id of priority) {
        if (out.includes(id) || !presets.some(row => row.id === id)) continue
        out.push(id)
      }
      return out
    }

    function buildDeferredPriorityAfterToggle(snapshot, presetId, include) {
      const current = knownPriority(snapshot)
      if (!Array.isArray(snapshot?.presets) || !snapshot.presets.some(row => row.id === presetId)) return current
      if (include === true) return current.includes(presetId) ? current : [...current, presetId]
      return current.filter(id => id !== presetId)
    }

    function buildDeferredPriorityAfterMove(snapshot, presetId, direction) {
      const current = knownPriority(snapshot)
      const index = current.indexOf(presetId)
      if (index < 0) return current
      const target = index + (direction === 'up' ? -1 : direction === 'down' ? 1 : 0)
      if (target < 0 || target >= current.length || target === index) return current
      const next = [...current]
      next[index] = current[target]
      next[target] = current[index]
      return next
    }

    function presetName(snapshot, presetId) {
      const preset = snapshot.presets.find(row => row.id === presetId)
      return preset ? preset.name : String(presetId)
    }

    /** Effective workspace default: stored id only if it is still healthy, otherwise "follow global" (null). */
    function effectiveWorkspaceDefault(snapshot, workspaceId) {
      const stored = snapshot.workspacePresets[workspaceId]
      if (typeof stored !== 'string' || stored === '') return null
      return snapshot.presets.some(row => row.id === stored) ? stored : null
    }

    function effectiveSubagentDefault(snapshot) {
      const stored = snapshot.subagentPreset
      if (typeof stored !== 'string' || stored === '') return null
      return snapshot.presets.some(row => row.id === stored) ? stored : null
    }

    function followOptionLabel(snapshot, t) {
      return snapshot.defaultPresetId
        ? t('followGlobalOptionNamed', { name: presetName(snapshot, snapshot.defaultPresetId) })
        : t('followGlobalOption')
    }

    /**
     * Reactive defaults client shared by every surface. `load(false)` fetches
     * once; a failed load leaves phase 'error' so the next call retries.
     */
    function createRoutingClient(connection) {
      let snapshot = emptyRoutingState()
      let inflight = null
      let writeEpoch = 0
      const listeners = new Set()

      function emit() {
        for (const listener of Array.from(listeners)) {
          try { listener() } catch (error) { console.warn('[workplace-preset] listener failed', error) }
        }
      }

      function commit(next) {
        snapshot = next
        emit()
      }

      function load(force) {
        if (!force && snapshot.phase === 'ready') return Promise.resolve(snapshot)
        if (inflight !== null) return inflight
        const epoch = writeEpoch
        commit({ ...snapshot, phase: 'loading', error: null })
        inflight = rpcCall(connection, 'state', {})
          .then(unwrapRpc)
          .then((value) => {
            if (epoch !== writeEpoch) return snapshot
            const next = normalizeRoutingState(value)
            commit(next)
            return next
          }, (error) => {
            if (epoch === writeEpoch) commit({ ...snapshot, phase: 'error', error: errorText(error) })
            throw error
          })
          .finally(() => { inflight = null })
        return inflight
      }

      async function applyMutation(endpoint, payload) {
        const value = unwrapRpc(await rpcCall(connection, endpoint, payload))
        const next = normalizeRoutingState(value)
        writeEpoch += 1
        commit(next)
        return next
      }

      async function resolveWorkspaceDefault(workspaceId) {
        let current = snapshot
        if (current.phase !== 'ready') {
          try { current = await load(false) } catch { return undefined }
        }
        const id = effectiveWorkspaceDefault(current, workspaceId)
        return id === null ? undefined : id
      }

      return {
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        getSnapshot() { return snapshot },
        load,
        resolveWorkspaceDefault,
        saveWorkspaceDefault(workspaceId, presetId) {
          return applyMutation('setWorkspaceDefault', { workspaceId, presetId })
        },
        saveSubagentDefault(presetId) {
          return applyMutation('setSubagentDefault', { presetId })
        },
        saveDeferredMode(enabled) {
          return applyMutation('setDeferredMode', { enabled: enabled === true })
        },
        saveDeferredPriority(presetIds) {
          return applyMutation('setDeferredPriority', { presetIds: Array.isArray(presetIds) ? [...presetIds] : [] })
        },
        async route(sessionId, text, signal) {
          return unwrapRpc(await rpcCall(connection, 'route', { sessionId, text }, signal))
        },
      }
    }

    /* ---------- new-conversation routing (wraps uiWorkspace) ---------- */

    function markWrapped(fn, kind) {
      try {
        Object.defineProperty(fn, WRAP_MARK, { value: kind })
      } catch { /* marker is best-effort */ }
      return fn
    }

    /**
     * Inject the workspace default into uiWorkspace's new-conversation entry
     * points. An explicitly passed agentPreset (including the host's own
     * realignment and explicit callers) is never overridden. Returns a
     * disposer that restores the original methods.
     */
    function installWorkspaceRouting(uiWorkspace, routing) {
      if (!uiWorkspace || typeof uiWorkspace.openWorkspace !== 'function' || typeof uiWorkspace.connectWorkspace !== 'function') {
        return () => {}
      }
      const originalOpen = uiWorkspace.openWorkspace
      const originalConnect = uiWorkspace.connectWorkspace
      if (originalOpen[WRAP_MARK] === 'openWorkspace' && originalConnect[WRAP_MARK] === 'connectWorkspace') {
        return () => {}
      }
      const hadOwnOpen = Object.prototype.hasOwnProperty.call(uiWorkspace, 'openWorkspace')
      const hadOwnConnect = Object.prototype.hasOwnProperty.call(uiWorkspace, 'connectWorkspace')

      async function optionsWithDefault(workspaceId, options) {
        const current = options !== null && typeof options === 'object' && !Array.isArray(options) ? options : {}
        if (current.agentPreset !== undefined) return current
        // Deferred mode decides the preset on the first message instead of here.
        try {
          if (typeof routing.getSnapshot === 'function' && routing.getSnapshot()?.deferredEnabled === true) return current
        } catch { /* fall through to normal injection */ }
        if (typeof workspaceId !== 'string' || workspaceId === '') return current
        let presetId
        try { presetId = await routing.resolveWorkspaceDefault(workspaceId) } catch { return current }
        if (typeof presetId !== 'string' || presetId === '') return current
        return { ...current, agentPreset: presetId }
      }

      const wrappedOpen = markWrapped(async function openWorkspace(workspaceId, beforeOpen, options) {
        const next = await optionsWithDefault(workspaceId, options)
        return await originalOpen.call(uiWorkspace, workspaceId, beforeOpen, next)
      }, 'openWorkspace')
      const wrappedConnect = markWrapped(async function connectWorkspace(workspaceId, options) {
        const next = await optionsWithDefault(workspaceId, options)
        return await originalConnect.call(uiWorkspace, workspaceId, next)
      }, 'connectWorkspace')

      uiWorkspace.openWorkspace = wrappedOpen
      uiWorkspace.connectWorkspace = wrappedConnect

      return () => {
        try {
          if (uiWorkspace.openWorkspace && uiWorkspace.openWorkspace[WRAP_MARK] === 'openWorkspace') {
            if (hadOwnOpen) uiWorkspace.openWorkspace = originalOpen
            else delete uiWorkspace.openWorkspace
          }
          if (uiWorkspace.connectWorkspace && uiWorkspace.connectWorkspace[WRAP_MARK] === 'connectWorkspace') {
            if (hadOwnConnect) uiWorkspace.connectWorkspace = originalConnect
            else delete uiWorkspace.connectWorkspace
          }
        } catch { /* ignore teardown errors */ }
      }
    }

    /* ---------- first-message routing (wraps conversation.sendSession) ---------- */

    /**
     * When the deferred preset special mode is on, let the host pick and apply
     * a preset for this conversation before the first message is admitted.
     * Any routing failure (including an unavailable host) must never block
     * sending: the original prompt still goes out unchanged.
     */
    function installConversationRouting(conversation, routing) {
      if (!conversation || typeof conversation.sendSession !== 'function') return () => {}
      const original = conversation.sendSession
      if (original[WRAP_MARK] === 'sendSession') return () => {}
      const hadOwn = Object.prototype.hasOwnProperty.call(conversation, 'sendSession')

      const wrapped = markWrapped(async function sendSession(session, text, attachmentIds, mode, signal, accept) {
        try {
          let snapshot = routing.getSnapshot()
          if (snapshot && snapshot.phase !== 'ready') {
            try { snapshot = await routing.load(false) } catch { snapshot = routing.getSnapshot() }
          }
          if (snapshot && snapshot.phase === 'ready' && snapshot.deferredEnabled === true
            && session && typeof session.sessionId === 'string' && session.sessionId !== ''
            && !(signal && signal.aborted)) {
            await routing.route(session.sessionId, typeof text === 'string' ? text : '', signal)
          }
        } catch (error) {
          console.warn('[workplace-preset] deferred preset routing failed; sending without it', error)
        }
        return await original.call(conversation, session, text, attachmentIds, mode, signal, accept)
      }, 'sendSession')

      conversation.sendSession = wrapped
      return () => {
        try {
          if (conversation.sendSession && conversation.sendSession[WRAP_MARK] === 'sendSession') {
            if (hadOwn) conversation.sendSession = original
            else delete conversation.sendSession
          }
        } catch { /* ignore teardown errors */ }
      }
    }

    /* ---------- workspace context menu model (testable) ---------- */

    function buildWorkspaceMenuActions(snapshot, target, routing, t, notifySaved) {
      const workspaceId = target && target.workspaceId
      if (!snapshot || snapshot.phase !== 'ready' || typeof workspaceId !== 'string' || workspaceId === '') return []
      const effective = effectiveWorkspaceDefault(snapshot, workspaceId)
      const failureLabel = t('saveFailed')
      const children = [{
        id: 'follow-global',
        label: `${effective === null ? '✓ ' : ''}${followOptionLabel(snapshot, t)}`,
        failureLabel,
        run: async () => {
          await routing.saveWorkspaceDefault(workspaceId, null)
          notifySaved(t('savedToast'))
        },
      }]
      for (const preset of snapshot.presets) {
        children.push({
          id: `preset:${preset.id}`,
          label: `${effective === preset.id ? '✓ ' : ''}${preset.name}${preset.id === snapshot.defaultPresetId ? ` · ${t('defaultBadge')}` : ''}`,
          failureLabel,
          run: async () => {
            await routing.saveWorkspaceDefault(workspaceId, preset.id)
            notifySaved(t('savedToast'))
          },
        })
      }
      return [{ id: 'workspace-default', label: t('menuParent'), children }]
    }

    /* ---------- icons ---------- */

    function IconSliders() {
      return h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M2 4.5h6.5M12.5 4.5H14M2 11.5h1.5M7.5 11.5H14', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }),
        h('circle', { cx: 10.25, cy: 4.5, r: 1.75, stroke: 'currentColor', strokeWidth: 1.4 }),
        h('circle', { cx: 5.25, cy: 11.5, r: 1.75, stroke: 'currentColor', strokeWidth: 1.4 }))
    }

    function IconCheck() {
      return h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M3 8.4l3.2 3.2L13 4.8', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }

    function IconChevron() {
      return h('svg', { width: 12, height: 12, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M4 6l4 4 4-4', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }

    function IconClose() {
      return h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M4 4l8 8M12 4l-8 8', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }))
    }

    /* ---------- shared presentational pieces ---------- */

    function useRoutingSnapshot(routing) {
      return useSyncExternalStore(routing.subscribe, routing.getSnapshot, routing.getSnapshot)
    }

    function SelectControl({ value, options, disabled, ariaLabel, onChange }) {
      return h('span', { className: 'dwp-select-wrap' },
        h('select', {
          className: 'dwp-select',
          value,
          disabled: disabled === true,
          'aria-label': ariaLabel,
          title: ariaLabel,
          onChange: (event) => {
            const next = event.target.value
            onChange(next === '' ? null : next)
          },
        }, options.map(option => h('option', {
          key: option.value === null ? '@inherit' : option.value,
          value: option.value === null ? '' : option.value,
        }, option.label))),
        h('span', { className: 'dwp-select-chevron' }, h(IconChevron)))
    }

    function presetOptions(snapshot, t) {
      return snapshot.presets.map(preset => ({
        value: preset.id,
        label: preset.id === snapshot.defaultPresetId ? `${preset.name} · ${t('defaultBadge')}` : preset.name,
      }))
    }

    function OptionRows({ label, items, value, disabled, onPick }) {
      return h('div', { className: 'dwp-rows', role: 'radiogroup', 'aria-label': label },
        items.map((item) => {
          const selected = value === item.value
          return h('button', {
            key: item.value === null ? '@inherit' : item.value,
            type: 'button',
            role: 'radio',
            'aria-checked': selected,
            className: selected ? 'dwp-row is-selected' : 'dwp-row',
            disabled: disabled === true,
            title: item.titleAttr || undefined,
            onClick: () => { if (!selected && !disabled) onPick(item.value) },
          },
            h('span', { className: 'dwp-row-main' },
              h('span', { className: 'dwp-row-title-line' },
                h('span', { className: 'dwp-row-title' }, item.title),
                item.badge ? h('span', { className: 'dwp-tag' }, item.badge) : null),
              item.subtitle ? h('span', { className: 'dwp-row-sub' }, item.subtitle) : null),
            h('span', { className: 'dwp-row-check', 'aria-hidden': true }, selected ? h(IconCheck) : null))
        }))
    }

    function workspaceItems(snapshot, t) {
      const items = [{
        value: null,
        title: t('followGlobal'),
        subtitle: snapshot.defaultPresetId
          ? t('followGlobalHint', { name: presetName(snapshot, snapshot.defaultPresetId) })
          : t('globalUnknown'),
      }]
      for (const preset of snapshot.presets) {
        items.push({
          value: preset.id,
          title: preset.name,
          badge: preset.id === snapshot.defaultPresetId ? t('defaultBadge') : undefined,
          titleAttr: preset.description || preset.name,
        })
      }
      return items
    }

    function subagentItems(snapshot, t) {
      const items = [{
        value: null,
        title: t('subagentInherit'),
        subtitle: t('subagentInheritHint'),
      }]
      for (const preset of snapshot.presets) {
        items.push({
          value: preset.id,
          title: preset.name,
          badge: preset.id === snapshot.defaultPresetId ? t('defaultBadge') : undefined,
          titleAttr: preset.description || preset.name,
        })
      }
      return items
    }

    /* ---------- hero popover ---------- */

    function PresetPopover({ t, routing, snapshot, workspaceId, workspaceTitle, anchorRef, onClose }) {
      const [pending, setPending] = useState(null)
      const [error, setError] = useState(null)
      const panelRef = useRef(null)
      const titleId = useId()

      useEffect(() => {
        void routing.load(false).catch(() => {})
      }, [routing])

      useLayoutEffect(() => {
        const anchor = anchorRef.current
        const panel = panelRef.current
        if (!anchor || !panel) return
        const rect = anchor.getBoundingClientRect()
        const margin = 8
        const width = Math.max(240, Math.min(PANEL_WIDTH, window.innerWidth - margin * 2))
        const left = Math.max(margin, Math.min(rect.right - width, window.innerWidth - width - margin))
        const top = rect.bottom + 6
        panel.style.left = `${Math.round(left)}px`
        panel.style.top = `${Math.round(top)}px`
        panel.style.width = `${Math.round(width)}px`
        panel.style.maxHeight = `${Math.round(Math.max(200, window.innerHeight - top - margin))}px`
        panel.focus({ preventScroll: true })
      }, [anchorRef])

      useEffect(() => {
        const onPointerDown = (event) => {
          const panel = panelRef.current
          const anchor = anchorRef.current
          if (panel && event.target instanceof Node && panel.contains(event.target)) return
          if (anchor && event.target instanceof Node && anchor.contains(event.target)) return
          onClose(false)
        }
        const onKeyDown = (event) => {
          if (event.key === 'Escape') {
            event.stopPropagation()
            onClose(true)
          }
        }
        const onDismiss = () => onClose(false)
        document.addEventListener('pointerdown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown, true)
        window.addEventListener('resize', onDismiss)
        document.addEventListener('scroll', onDismiss, true)
        return () => {
          document.removeEventListener('pointerdown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown, true)
          window.removeEventListener('resize', onDismiss)
          document.removeEventListener('scroll', onDismiss, true)
        }
      }, [anchorRef, onClose])

      const choose = useCallback(async (kind, presetId) => {
        if (pending !== null) return
        if (kind === 'workspace' && !workspaceId) return
        const current = kind === 'workspace'
          ? effectiveWorkspaceDefault(snapshot, workspaceId)
          : effectiveSubagentDefault(snapshot)
        if (current === presetId) return
        setPending(kind)
        setError(null)
        try {
          if (kind === 'workspace') await routing.saveWorkspaceDefault(workspaceId, presetId)
          else await routing.saveSubagentDefault(presetId)
        } catch (reason) {
          console.warn('[workplace-preset] save failed', reason)
          setError(kind === 'workspace' ? t('saveWorkspaceFailed') : t('saveSubagentFailed'))
        } finally {
          setPending(null)
        }
      }, [pending, snapshot, workspaceId, routing, t])

      const workspaceValue = workspaceId ? effectiveWorkspaceDefault(snapshot, workspaceId) : null
      const subagentValue = effectiveSubagentDefault(snapshot)
      const loading = snapshot.phase === 'loading' && snapshot.presets.length === 0
      const failed = snapshot.phase === 'error' && snapshot.presets.length === 0
      const busy = pending !== null

      let body
      if (loading) {
        body = h('div', { className: 'dwp-state' }, h('span', null, t('loadingPresets')))
      } else if (failed) {
        body = h('div', { className: 'dwp-state' },
          h('span', null, t('loadFailed')),
          h('button', {
            type: 'button',
            className: 'dwp-linkbtn',
            onClick: () => { void routing.load(true).catch(() => {}) },
          }, t('retry')))
      } else {
        const sections = []
        if (snapshot.deferredEnabled === true) {
          sections.push(h('p', { key: 'deferred-note', className: 'dwp-note' }, t('deferredPopoverNote')))
        }
        if (workspaceId) {
          sections.push(h('div', { key: 'workspace', className: 'dwp-section' },
            h('div', { className: 'dwp-section-head' },
              h('span', { className: 'dwp-section-label' }, t('sectionWorkspace')),
              workspaceTitle ? h('span', { className: 'dwp-section-meta', title: workspaceTitle }, workspaceTitle) : null),
            snapshot.presets.length === 0
              ? h('p', { className: 'dwp-note' }, t('noPresets'))
              : h(OptionRows, {
                label: t('sectionWorkspace'),
                items: workspaceItems(snapshot, t),
                value: workspaceValue,
                disabled: busy,
                onPick: (value) => { void choose('workspace', value) },
              })))
        } else {
          sections.push(h('p', { key: 'workspace', className: 'dwp-note' }, t('noWorkspace')))
        }
        sections.push(h('div', { key: 'subagent', className: 'dwp-section' },
          h('div', { className: 'dwp-section-head' },
            h('span', { className: 'dwp-section-label' }, t('sectionSubagent'))),
          snapshot.presets.length === 0
            ? h('p', { className: 'dwp-note' }, t('noPresets'))
            : h(OptionRows, {
              label: t('sectionSubagent'),
              items: subagentItems(snapshot, t),
              value: subagentValue,
              disabled: busy,
              onPick: (value) => { void choose('subagent', value) },
            })))
        body = h('div', { className: 'dwp-panel-body', 'aria-busy': busy }, sections)
      }

      return h('div', {
        ref: panelRef,
        className: 'dwp-panel',
        role: 'dialog',
        'aria-modal': 'false',
        'aria-labelledby': titleId,
        tabIndex: -1,
        'data-dsh-workplace-preset': 'panel',
      },
        h('div', { className: 'dwp-panel-head' },
          h('div', { className: 'dwp-panel-titles' },
            h('h2', { id: titleId, className: 'dwp-panel-title' }, t('panelTitle')),
            h('p', { className: 'dwp-panel-sub' }, t('panelSubtitle'))),
          h('button', {
            type: 'button',
            className: 'dwp-iconbtn',
            'aria-label': t('close'),
            title: t('close'),
            onClick: () => onClose(true),
          }, h(IconClose))),
        body,
        error ? h('div', { className: 'dwp-panel-body', style: { paddingTop: 0, paddingBottom: 8 } },
          h('p', { className: 'dwp-error', role: 'alert' }, error)) : null,
        h('div', { className: 'dwp-panel-foot', role: 'status' }, busy ? t('saving') : t('footerNote')))
    }

    function HeroOptionView(props) {
      const { t, sessionId, useWorkspaces, routing } = props
      const snapshot = useRoutingSnapshot(routing)
      const workspaces = useWorkspaces(state => state)
      const workspace = workspaces && Array.isArray(workspaces.items)
        ? workspaces.items.find(item => item && Array.isArray(item.sessionIds) && item.sessionIds.includes(sessionId))
        : undefined
      const workspaceId = workspace ? workspace.workspaceId : null
      const workspaceTitle = workspace ? (workspace.title || workspace.path || workspaceId) : null
      const effective = workspaceId ? effectiveWorkspaceDefault(snapshot, workspaceId) : null
      const deferredOn = snapshot.deferredEnabled === true
      const stateName = deferredOn ? t('chipDeferredName') : (effective ? presetName(snapshot, effective) : t('chipGlobalName'))
      const chipText = deferredOn ? t('chipDeferred') : (effective ? t('chipDefault', { name: presetName(snapshot, effective) }) : t('chipGlobal'))

      const [open, setOpen] = useState(false)
      const triggerRef = useRef(null)
      const onClose = useCallback((restoreFocus) => {
        setOpen(false)
        if (restoreFocus && triggerRef.current) triggerRef.current.focus()
      }, [])

      useEffect(() => { setOpen(false) }, [sessionId])

      return h(React.Fragment, null,
        h('button', {
          ref: triggerRef,
          type: 'button',
          className: 'dwp-chip',
          title: t('chipTitle'),
          'aria-label': t('chipAria', { state: stateName }),
          'aria-haspopup': 'dialog',
          'aria-expanded': open,
          'data-dsh-workplace-preset': 'chip',
          onClick: () => setOpen(value => !value),
        }, h(IconSliders), h('span', { className: 'dwp-chip-label' }, chipText)),
        open ? ReactDOM.createPortal(h(PresetPopover, {
          t,
          routing,
          snapshot,
          workspaceId,
          workspaceTitle,
          anchorRef: triggerRef,
          onClose,
        }), document.body) : null)
    }

    /* ---------- settings section ---------- */

    function SettingsView(props) {
      const { t, useWorkspaces, routing } = props
      const snapshot = useRoutingSnapshot(routing)
      const workspaces = useWorkspaces(state => state)
      const [pending, setPending] = useState(null)
      const [error, setError] = useState(null)

      useEffect(() => {
        void routing.load(false).catch(() => {})
      }, [routing])

      const runSave = useCallback(async (key, action, failedKey) => {
        setPending(key)
        setError(null)
        try {
          await action()
        } catch (reason) {
          console.warn('[workplace-preset] save failed', reason)
          setError(t(failedKey))
        } finally {
          setPending(null)
        }
      }, [routing, t])

      const busy = pending !== null
      const wsItems = workspaces && Array.isArray(workspaces.items) ? workspaces.items : []
      const workspacesReady = workspaces && workspaces.phase === 'ready'

      const loading = snapshot.phase === 'loading' && snapshot.presets.length === 0
      const failed = snapshot.phase === 'error' && snapshot.presets.length === 0

      let content
      if (loading) {
        content = h('p', { className: 'dwp-settings-state' }, t('loadingPresets'))
      } else if (failed) {
        content = h('div', { className: 'dwp-state', style: { padding: '4px 0' } },
          h('span', null, t('loadFailed')),
          h('button', {
            type: 'button',
            className: 'dwp-linkbtn',
            onClick: () => { void routing.load(true).catch(() => {}) },
          }, t('retry')))
      } else {
        let wsBody
        if (wsItems.length > 0) {
          wsBody = h('ul', { className: 'dwp-ws-list' },
            wsItems.map((workspace) => {
              const workspaceId = workspace.workspaceId
              const name = workspace.title || workspace.path || workspaceId
              const effective = effectiveWorkspaceDefault(snapshot, workspaceId)
              return h('li', { key: workspaceId, className: 'dwp-ws-row' },
                h('div', { className: 'dwp-ws-meta' },
                  h('span', { className: 'dwp-ws-name', title: name }, name),
                  workspace.path ? h('span', { className: 'dwp-ws-path', title: workspace.path }, workspace.path) : null),
                h(SelectControl, {
                  value: effective === null ? '' : effective,
                  disabled: busy || snapshot.presets.length === 0,
                  ariaLabel: t('wsSelectAria', { name }),
                  options: [{ value: null, label: followOptionLabel(snapshot, t) }, ...presetOptions(snapshot, t)],
                  onChange: (presetId) => {
                    void runSave(`workspace:${workspaceId}`,
                      () => routing.saveWorkspaceDefault(workspaceId, presetId),
                      'saveWorkspaceFailed')
                  },
                }))
            }))
        } else if (!workspacesReady) {
          wsBody = h('p', { className: 'dwp-settings-state' }, t('loadingWorkspaces'))
        } else {
          wsBody = h('p', { className: 'dwp-settings-state' }, t('wsEmpty'))
        }

        const subagentEffective = effectiveSubagentDefault(snapshot)
        const deferredOn = snapshot.deferredEnabled === true
        const deferredItems = orderedDeferredPresets(snapshot)
        const includedCount = deferredItems.filter(item => item.included).length

        const setPriority = (nextIds, key) => {
          void runSave(`priority:${key}`, () => routing.saveDeferredPriority(nextIds), 'deferredPriorityFailed')
        }
        const toggleCandidate = (presetId, include) => {
          setPriority(buildDeferredPriorityAfterToggle(snapshot, presetId, include), presetId)
        }
        const moveCandidate = (presetId, direction) => {
          const next = buildDeferredPriorityAfterMove(snapshot, presetId, direction)
          const same = next.length === snapshot.deferredPriority.length && next.every((id, index) => id === snapshot.deferredPriority[index])
          if (same) return
          setPriority(next, `${presetId}:${direction}`)
        }

        const priorityBody = deferredOn
          ? h('div', { className: 'dwp-priority' },
            h('div', { className: 'dwp-priority-head' },
              h('h4', { className: 'dwp-priority-title' }, t('deferredPriorityTitle')),
              h('p', { className: 'dwp-hint' }, t('deferredPriorityHint'))),
            deferredItems.length === 0
              ? h('p', { className: 'dwp-hint' }, t('noPresets'))
              : h('ul', { className: 'dwp-priority-list' },
                deferredItems.map((item) => h('li', {
                  key: item.preset.id,
                  className: item.included ? 'dwp-priority-row is-included' : 'dwp-priority-row',
                },
                  h('label', { className: 'dwp-priority-label' },
                    h('input', {
                      type: 'checkbox',
                      checked: item.included,
                      disabled: busy,
                      'aria-label': t('includePreset', { name: item.preset.name }),
                      onChange: (event) => { toggleCandidate(item.preset.id, event.target.checked) },
                    }),
                    item.included ? h('span', { className: 'dwp-priority-rank', 'aria-hidden': true }, String(item.rank + 1)) : null,
                    h('span', { className: 'dwp-priority-name', title: item.preset.description || item.preset.name }, item.preset.name),
                    item.preset.id === snapshot.defaultPresetId ? h('span', { className: 'dwp-tag' }, t('defaultBadge')) : null),
                  item.included ? h('span', { className: 'dwp-priority-actions' },
                    h('button', {
                      type: 'button',
                      className: 'dwp-movebtn',
                      'aria-label': t('moveUpNamed', { name: item.preset.name }),
                      title: t('moveUp'),
                      disabled: busy || item.rank === 0,
                      onClick: () => moveCandidate(item.preset.id, 'up'),
                    }, '↑'),
                    h('button', {
                      type: 'button',
                      className: 'dwp-movebtn',
                      'aria-label': t('moveDownNamed', { name: item.preset.name }),
                      title: t('moveDown'),
                      disabled: busy || item.rank === includedCount - 1,
                      onClick: () => moveCandidate(item.preset.id, 'down'),
                    }, '↓')) : null))),
            includedCount === 0 ? h('p', { className: 'dwp-hint', role: 'status' }, t('deferredEmptyPriority')) : null,
            h('p', { className: 'dwp-hint' }, t('deferredFallbackHint')))
          : null

        const deferredCard = h('section', { className: 'dwp-card', 'aria-labelledby': `${NS}-deferred-title` },
          h('div', { className: 'dwp-switch-row' },
            h('div', { className: 'dwp-card-head' },
              h('h3', { id: `${NS}-deferred-title`, className: 'dwp-card-title' }, t('deferredCardTitle')),
              h('p', { className: 'dwp-desc' }, t('deferredCardHint'))),
            h('label', { className: 'dwp-switch', title: t('deferredToggleLabel') },
              h('input', {
                type: 'checkbox',
                role: 'switch',
                className: 'dwp-toggle',
                checked: deferredOn,
                disabled: busy,
                'aria-label': t('deferredToggleLabel'),
                onChange: (event) => {
                  const enabled = event.target.checked
                  void runSave('deferred-mode', () => routing.saveDeferredMode(enabled), 'deferredToggleFailed')
                },
              }),
              h('span', { className: 'dwp-toggle-state' }, deferredOn ? t('deferredOn') : t('deferredOff')))),
          priorityBody)

        content = h(React.Fragment, null,
          h('section', { className: 'dwp-card', 'aria-labelledby': `${NS}-ws-title` },
            h('div', { className: 'dwp-card-head' },
              h('h3', { id: `${NS}-ws-title`, className: 'dwp-card-title' }, t('wsCardTitle')),
              h('p', { className: 'dwp-desc' }, t('wsCardHint'))),
            wsBody),
          h('section', { className: 'dwp-card', 'aria-labelledby': `${NS}-sub-title` },
            h('div', { className: 'dwp-card-head' },
              h('h3', { id: `${NS}-sub-title`, className: 'dwp-card-title' }, t('subCardTitle')),
              h('p', { className: 'dwp-desc' }, t('subCardHint'))),
            h('div', { className: 'dwp-ws-row' },
              h('div', { className: 'dwp-ws-meta' },
                h('span', { className: 'dwp-ws-name' }, t('subSelectLabel'))),
              h(SelectControl, {
                value: subagentEffective === null ? '' : subagentEffective,
                disabled: busy || snapshot.presets.length === 0,
                ariaLabel: t('subSelectAria'),
                options: [{ value: null, label: t('subagentInheritOption') }, ...presetOptions(snapshot, t)],
                onChange: (presetId) => {
                  void runSave('subagent', () => routing.saveSubagentDefault(presetId), 'saveSubagentFailed')
                },
              }))),
          deferredCard)
      }

      return h('div', { className: 'dwp-settings', 'data-dsh-workplace-preset': 'settings' },
        h('header', { className: 'dwp-settings-head' },
          h('h2', { className: 'dwp-settings-title' }, t('settingsTitle')),
          h('p', { className: 'dwp-intro' }, t('settingsIntro'))),
        error ? h('div', { className: 'dwp-alert', role: 'alert' },
          h('span', { className: 'dwp-alert-dot', 'aria-hidden': true }),
          h('span', null, error)) : null,
        content)
    }

    /* ---------- plugin entry ---------- */

    return {
      inject: ['slots', 'locale', 'connection', 'uiWorkspace', 'conversation', 'contextMenus', 'workspaces'],
      apply(ctx) {
        const routing = createRoutingClient(ctx.connection)
        const t = ctx.locale.bind(NS)
        const workspacesService = typeof ctx.get === 'function' ? (ctx.get('workspaces') ?? ctx.workspaces) : ctx.workspaces
        const useServiceWorkspaces = workspacesService && workspacesService.list ? createServiceWorkspaceHook(workspacesService) : null
        // The toolbox entry renders outside any slot, so it cannot receive the standard useWorkspaces prop.
        const toolboxUseWorkspaces = useServiceWorkspaces ?? (() => ({ phase: 'loading', items: [] }))

        ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'workplace-preset: dictionaries')
        ctx.effect(() => {
          const style = document.createElement('style')
          style.setAttribute('data-dsh-workplace-preset-style', '')
          style.textContent = STYLES
          document.head.appendChild(style)
          return () => style.remove()
        }, 'workplace-preset: styles')

        // Warm the defaults before the first New Session click.
        void routing.load(false).catch(() => {})

        ctx.effect(() => installWorkspaceRouting(ctx.uiWorkspace, routing), 'workplace-preset: workspace routing')

        const conversationService = typeof ctx.get === 'function' ? (ctx.get('conversation') ?? ctx.conversation) : ctx.conversation
        ctx.effect(() => installConversationRouting(conversationService, routing), 'workplace-preset: conversation routing')

        ctx.slots.inject('conversation.hero.options', () => ctx.slots.register({
          name: 'conversation.hero.options',
          id: 'workplace-preset.option',
          order: -10,
          locale: NS,
        }, function WorkspacePresetOption(props) {
          return h(HeroOptionView, Object.assign({}, props, { routing }))
        }))

        const registry = toolPanelRegistry()
        ctx.effect(() => registry.registerTool({
          id: TOOLBOX_TOOL_ID,
          order: 22,
          label: () => t('settingsNav'),
          description: () => t('toolboxDesc'),
          render: () => h(SettingsView, { t, routing, useWorkspaces: toolboxUseWorkspaces }),
          mountStandalone: () => ctx.slots.inject('settings.section', () => ctx.slots.register({
            name: 'settings.section',
            id: 'workplace-preset',
            order: 22,
            label: () => t('settingsNav'),
            locale: NS,
          }, function WorkspacePresetSettings(props) {
            return h(SettingsView, Object.assign({}, props, {
              routing,
              useWorkspaces: props.useWorkspaces ?? useServiceWorkspaces ?? toolboxUseWorkspaces,
            }))
          })),
        }), 'workplace-preset: toolbox panel')

        ctx.effect(() => ctx.contextMenus.register({
          id: 'workplace-preset.workspaceDefault',
          target: 'workspace',
          order: 150,
          async resolve(target, signal) {
            let snapshot = routing.getSnapshot()
            if (snapshot.phase !== 'ready') {
              try { snapshot = await routing.load(false) } catch { return [] }
            }
            if (signal && signal.aborted) return []
            return buildWorkspaceMenuActions(snapshot, target, routing, t, (text) => {
              ctx.contextMenus.notify(text, true)
            })
          },
        }), 'workplace-preset: workspace menu')
      },
      __dshWorkplacePresetInternals: {
        ZH,
        EN,
        STYLES,
        CHANNEL,
        normalizeRoutingState,
        emptyRoutingState,
        createRoutingClient,
        installWorkspaceRouting,
        installConversationRouting,
        orderedDeferredPresets,
        buildDeferredPriorityAfterToggle,
        buildDeferredPriorityAfterMove,
        effectiveWorkspaceDefault,
        effectiveSubagentDefault,
        presetName,
        followOptionLabel,
        buildWorkspaceMenuActions,
        workspaceItems,
        subagentItems,
        rpcCall,
        unwrapRpc,
        toolPanelRegistry,
        createServiceWorkspaceHook,
      },
    }
  },
})
