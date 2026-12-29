# dsh-workplace-preset

A DeepSeek Harness (DSH) plugin that gives every workspace a default Agent preset for new conversations, lets you pick a separate default preset for subagents, and offers an opt-in, **off by default** “deferred preset” mode where a model chooses the new conversation's preset from your priority list when the first message arrives. Its settings panel automatically embeds into the [Wioaa Toolbox](https://github.com/wioaa/dsh-wioaa-toolbox) toolbar when that aggregation is active, and otherwise mounts its own standalone Settings entry.

一个 DeepSeek Harness（DSH）插件：为每个工作区的新对话指定默认 Agent 预设，为子智能体单独指定默认预设，并提供一个**默认关闭**的「预设后置」特殊模式。设置面板会优先嵌入 Wioaa 插件工具栏（`dsh-wioaa-toolbox`）；没有启用的工具栏聚合时，自动回退为独立的「设置 → 默认预设」页面。

## 功能

### 1. 工作区新对话默认预设

- **新对话行内设置**：工作区的新对话首页（Hero 输入框旁）显示当前生效的默认预设小按钮，点击即可为「此工作区的新对话」和「子智能体」调整默认预设，无需离开对话。
- **自动带上预设**：无论通过工作区按钮、重新连接已有空白对话，还是直接新建会话，只要调用的是 DSH 的 `uiWorkspace.openWorkspace` / `connectWorkspace`，都会自动带上该工作区的默认预设（该预设仍可用时）。显式传入的 `agentPreset`（包括手动选择）不会被覆盖。
- **工作区右键菜单**：在侧边栏工作区上右键，可在「新对话默认预设」子菜单里直接勾选、或改回「跟随全局默认」。
- **设置页**：设置中集中管理工作区默认预设、子智能体默认预设和特殊模式。入口位置见下一节。

### 2. 子智能体默认预设

- 主智能体派生**没有显式指定预设**的子智能体时，宿主会注入你配置的子智能体默认预设。
- 只作用于支持独立预设的子智能体（`spawn`）；`fork` 类继续继承父对话，不会被改动。
- 工具配置或模型显式指定的 `agentPreset` 始终优先。

### 3. 特殊模式：预设后置（实验性，默认关闭）

在设置面板底部打开开关即可启用；**不开启时插件行为与只做默认预设时完全一致**，不会触发任何模型调用。

开启后的行为：

- 新建对话时**不会预先套用工作区默认预设**；行内小按钮会显示「默认 首条消息决定」。
- 你从输入框发送第一条消息时，客户端先调用宿主 `route`：宿主确认该会话仍未开始（空白会话），读取你配置的候选预设列表，并让**当前默认模型**做一次很小的选择调用（禁止/最低推理强度，最多 800 输出 token，超时 12 秒），从候选中选出一个预设。
- 模型选定后，宿主通过官方 `agentPresets.select` 在会话开始前切换预设，然后再把第一条消息发给 Agent，因此**第一轮回答就使用选中的预设**。
- **优先级列表**：设置面板会列出所有健康预设。勾选的预设才是候选；用 ↑ / ↓ 调整顺序，越靠前优先级越高。首次打开开关时，插件会按注册顺序把所有健康预设填入列表作为起点。
- **安全回退**：模型不可用、超时、输出无法识别，或选中的预设无法挂载时，一律按优先级回退到第一个可用的候选预设；仍无法应用时照常发送，只是保留当前预设。特殊模式永远不会阻塞消息。
- **手动选择优先**：如果在发送前你已经在会话里手动切换过预设，该会话已有预设记录，`route` 会直接放行，不会再覆盖。
- **作用范围**：只影响通过 DSH Web 输入框发送的首条消息所在的新对话（包括未归入工作区的空白对话）。`fork` / 子智能体、队列续跑、其他程序化 `session.prompt` 调用不经过此流程；子智能体默认预设不受特殊模式影响。
- 队列里已有消息后自动唤醒、或其他客户端直接调用宿主 API 时不会触发；本模式面向交互式新对话。

## 设置入口：优先嵌入插件工具栏

插件与 [dsh-wioaa-toolbox](https://github.com/wioaa/dsh-wioaa-toolbox)（Wioaa 插件工具栏 / 工具箱）协作式集成：

- **有工具栏聚合时自动嵌入**：检测到工具箱 hub 处于激活状态时，设置面板登记为工具栏里的「默认预设」页签，与其它 `dsh-*` 工具共用同一条标签栏，不再单独出现在设置列表里。
- **没有工具栏聚合时自动回退**：工具箱未安装、未启用或已停用时，插件自动通过 DSH 原生的 `settings.section` 挂载独立的「设置 → 默认预设」页面。
- **与加载顺序无关**：先加载本插件则先显示独立入口，工具箱稍后加载会自动收拢；工具箱先加载则直接嵌入。
- **热切换**：启用/停用工具箱时，面板会在「工具栏页签」与「独立设置页」之间自动切换；停用本插件时，两边都会清理干净。
- 协作基于共享注册表 `globalThis.__dshWioaaToolboxV1`（约 100 行内联协议，无运行时依赖），不改写任何其它插件的 DOM 或设置注册。

## 使用

1. 正常使用工作区新对话即可默认带上预设；需要调整时点 Hero 行内的小按钮或工作区右键菜单。
2. 打开设置面板（「插件工具栏 → 默认预设」，或没有工具栏时的「设置 → 默认预设」）：
   - 「工作区新对话默认预设」：为每个工作区选择预设或「跟随全局默认」；
   - 「子智能体默认预设」：选择子智能体预设或「跟随父对话（不指定）」；
   - 「特殊模式：预设后置」：打开开关、勾选候选预设并用 ↑ / ↓ 排优先级。

### 不会做什么

- 不会改动 DSH 的全局默认预设设置；「跟随全局默认」即交给 DSH 自己决定。
- 不会覆盖你在会话里手动选择的预设。
- 特殊模式不会预先选好预设再假装是模型决定的；它就是等首条消息到达后才调用模型选择，因此首条回复会多一次模型请求的延迟。

## 兼容性

- 目标运行环境：DSH `0.4.0-rc.1` 及兼容的 `0.4.x`（`engines.dsh: >=0.4.0-rc.1 <0.5.0-0`）。
- 客户端为 Web 插件，仅使用 React、`react-dom` 和宿主提供的 `slots` / `locale` / `connection` / `uiWorkspace` / `conversation` / `contextMenus` / `workspaces` 服务。
- 宿主端使用 `agentPresets`、`subagents`、`workspaceRegistry`、`connection`/`webServer` RPC，以及（仅特殊模式路由时）`agents`、`llm`、`agentDefaultModel` 服务。
- 特殊模式依赖官方 `agentPresets.select` 对未开始会话的切换能力，以及 `ctx.llm.prepareCall` / `stream` 的公开接口；不修改 DSH 核心代码。
- 依赖已有的 `agent-preset/selected` 会话事件，不新增事件类型。

## 安装（GitHub 源码）

当前通过 GitHub 仓库以源码分发，尚未发布到 npm，也未提供离线 Release 包。

```powershell
git clone https://github.com/wioaa/dsh-workplace-preset.git
```

然后在 DSH 的插件管理界面选择该仓库目录（绝对路径）安装并启用。安装器会以本地链接方式把它加入当前 profile 的 `dependencies` 与 `dsh.bundles`，并生成 `cordis.patch.yml` 入口。修改代码后需要在插件管理器中停用再启用（或重启 / 刷新 DSH）以重新加载；卸载时请在插件管理器中停用并移除，不要直接删除目录。

数据文件位置：`<DSH_PROFILE_DIR 或 DSH_HOME 或 ~/.dsh>/dsh-workplace-preset/defaults.json`。首次写入前不会创建该文件；升级时缺失的 `deferred` 字段自动视为关闭。

## 开发与测试

```powershell
node --test test/*.test.mjs
```

需要 Node.js 22 及以上（或使用 DSH 自带的 Node 运行时）。当前包含 48 项自动化测试（宿主 29 项、客户端 19 项），覆盖：

- 默认数据的读写、原子持久化、并发写入、损坏文件容错，以及 `deferred` 缺省/脏数据归一化；
- 子智能体路由的开关、能力判定、显式预设优先、失败不阻塞；
- 特殊模式：默认关闭不调用模型、按优先级列表让模型选择、非法/缺失输出回退、超时回退、所有失败路径不阻塞、非空白会话/缺失会话跳过、信号中止、模型调用准备（默认模型、最低推理强度、单次调用）与回复解析；
- 客户端：字典键一致、状态归一化、优先级勾选/排序纯函数、RPC 读写与竞态、工作区内注入在特殊模式下让位、`sendSession` 拦截的顺序/异常隔离/中止跳过/卸载还原；
- 插件工具栏集成：无工具箱时创建/复用共享注册表并挂载独立设置页、有工具栏 hub 时只呈现页签、停用工具箱自动恢复独立设置页、重新启用再次收拢、插件卸载时清理注册；
- 宿主 RPC：各端点校验、首次启用自动填充候选、持久化与未知端点处理。

## 权限与数据

- 除特殊模式的选择调用外，插件不发起任何网络请求、不采集遥测；特殊模式调用也走 DSH 自身的 LLM 运行时与已配置的模型账号，不新增独立网络连接。
- 只读写本插件自己的 `defaults.json` 与必要的会话预设选择（`agentPresets.select` 产生的原生事件）。
- 客户端只调用本插件的本地 `/workplace-preset` RPC，不新增监听端口。

## 目录结构

```text
dsh-workplace-preset/
├─ index.js            宿主端：默认数据、RPC、子智能体路由、预设后置路由与模型选择
├─ client.js           Web 客户端：行内弹层、右键菜单、设置面板、首条消息拦截、工具栏注册协议、样式与双语文案
├─ cordis.patch.yml    插件 bundle 清单
├─ locale/             中文 / 英文插件元数据
├─ icon.svg            插件图标
└─ test/               host.test.mjs、client.test.mjs
```

## License

MIT © 2026 wioaa
