# Kanban（任务看板）

为 Herdr Desktop 打造的纯原生 GPUI 任务看板与堆叠式实时终端停靠栏，支持自动发现已安装 Agent、DAG 前置依赖防环、任务与终端生命周期联动清理，以及中英双语实时切换。

![Kanban](preview.png)

本文件是面向 Agent 与开发者的完整构建配方（Brief），足以从空目录重建整套布局；同仓库内的代码是已验证通过的一份实现。若后续 Herdr 版本演进或你想定制交互，可直接以本配方为蓝本修改或重建。

## 界面结构

窗口自上而下分为三段（`titlebar: "none"`，macOS 预留 `traffic_lights: [12, 16]`，完全继承 `settings.json` 的深/浅色 `theme()` 与字体，纯实心层级，不使用 `window_blur` 磨砂玻璃）：

1. **顶部栏**（`52px`，`chrome`，`window_drag: true`）：
   - 左侧：三竖条 `accent` 徽标、空间快切按钮（`<空间名> ▾`，弹出空间切换菜单，含「打开项目目录…」、「新建空白空间」以及多机场景下按需显示的远程机器角标）、iOS 风格实体分段空间筛选（`全部空间 / 当前空间`）、实体分段优先级筛选（`全部 / 高 / 中 / 低`）。
   - 右侧：内联实时搜索框（`156px`）、`EN / 中` 实时切换按钮、极简纯单色四角星芒「AI 规划与整理」图标按钮（`mods/kanban/sparkle.svg`）、主操作按钮 `+ 新建任务`（`solid` / `solid_foreground`）、返回 `主界面` 按钮、设置图标，以及 Windows/Linux 原生窗口控制按钮（`window()?.buttons`）。macOS 无系统标题栏且非全屏时，左侧自动留白 `(traffic_lights[0] + 66) / zoom` px。
2. **四列看板区**（`weight: 58`，`min: 180px`，`canvas`）：
   - 四等分实心凹槽列（`rounded(14)`，`chrome` 底色 + `1px` `border`，列间距 `12px`）：**待办**（`dim`）、**进行中**（`working`）、**待评审**（`accent`）、**已完成**（`ansi2`），每列独立滚动并展示零位移计数徽章（`min_w(20)`）。
   - 仅 **待办** 列头提供 `+` 按钮，点击原地展开单行内联极速录入框（回车建卡并保持聚焦、`square-pen` 可带草稿转完整编辑器、`Esc` 收起）；**已完成** 列头在有已完成任务时显示二次确认归档图标（`archive.svg`）。
   - 任务卡片（同心圆角 `rounded(10)`，`surface` 底色，悬停抬升至 `raised`，`1px` 细边框，拖拽手势 `cursor_grab` / `cursor_grabbing`，支持 **标准 / 紧凑** 双密度）：
     - 第一行：任务编号（`T-1`）、静音执行器标识（`Claude Code`、`Codex`、`终端 Shell` 等）、紧凑态下按需显示的远程机器角标，右侧为实时运行状态（`待你确认`、`执行中` 旋转图标、`回合结束`、`空闲就绪`、`启动中`、`终端未关` 或实际程序名）并附带来自原生 `TabInfo.working_since` / `changed_at` 的实时耗时（`· <1m`、`· 4m`、`· 2h`）。
     - 第二行：`3×14px`（紧凑态 `3×12px`）圆角优先级色标（`blocked / working / idle`，已完成列为 `ansi2`）配半粗体标题。
     - 第三行（按需显示）：存在未完成前置时显示红色 `等待前置：T-x`（紧凑态依然保留）；否则显示截断备注（紧凑态折叠）、多空间「全部空间」视图下的空间名，以及按需显示的远程机器角标（`space.machine`）。
     - 第四行：左侧静音悬停图标（`<`、`>`、编辑），右侧场景化动作按钮（`启动 / 重跑 / 聚焦 / 阻塞`；仅在 `blocked` 阻塞态额外提供原生 `速览` 按钮调用 `run("terminal.peek")`；进行中回合结束时额外给出 `送审`；`已完成` 卡片显示 `重开`，若残留终端则显示警示态 `关终端`）。
   - 看板底边状态条（不推动列内容产生位移）：存在未关联卡片的运行中 Agent 时显示 `32px` **未绑定 Agent** 条；当 `watchFolder(appHome())` 检测到外部或 AI 更新 `kanban-tasks.json` 时，显示 `30px` **外部更新提示条**（`看板已由外部更新（+N · ~M） · 撤销 · ×`）。
3. **堆叠式实时终端停靠栏**（`workspace`，`weight: 42`，`min: 52px`，`padding: [8, 14]`）：
   - `38px` 圆角停靠栏顶条（`chrome`，`rounded(10)`）：左侧实时状态点与终端计数徽章（`N 运行中` 或 `当前 X · 全部 Y`）；中间横向堆叠当前空间的所有终端标签（含状态点/旋转图标、程序图标、标题与内联 `×` 关闭）；右侧控制组（`+` 启动菜单、右侧分屏、`标准 / 紧凑` 卡片密度图标、以及三态工作区分段切换：`看板 / 分屏 / 终端`，对应 `54px` 收起 / `58:42` / `28:72`）。
   - 下方为 `content: { tab: "active" }` 终端窗格（`10px` 圆角、`30px` 顶栏显示程序图标、名称、可选 Git 分支、`cwd`、实时状态、放大与关闭按钮）。收起时隐藏 `live-terminals` 并将 `workspace` 缩至 `54px`，把约 90% 纵向空间让给看板。

## 交互与逻辑行为

- **本地纯 JSON 持久化与 `watchFolder` 实时热更新**：任务与归档记录通过带 3 次 CAS 重试的 `readTextFile` / `writeTextFile` 原子保存到 `${appHome()}/kanban-tasks.json`（`version: 2`）。原生 `watchFolder(appHome())` 实时监听外部或 AI 对看板文件的改动（通过 FNV-1a 内容指纹精准忽略自身 UI 写入），载入时经 `sanitizeDependencies` 自动剥离悬空与环依赖，遇到损坏 JSON 时保留上次有效状态且绝不覆写磁盘，并在内存中保留上一版快照支持底边 **一键撤销**（零额外落盘文件）。
- **纯原生「AI 规划与整理」**：点击顶栏纯单色四角星芒图标打开 iOS 实体弹窗（`拆解需求 / 整理看板 / 扫描项目`），调用原生 `tab.new` 在底部停靠栏启动本机任意已装 Agent，附带严谨的 v2 Schema 与安全规则指令直接维护 `kanban-tasks.json`（零网络、零 `exec`、零额外 API Key），执行透明可控，保存即热更新。
- **规范化状态机与 DAG 依赖**：
  - 新建任务统一进入 `todo`（待办）。
  - 编辑依赖时自动阻止直接和传递环依赖（`wouldCycle`）。
  - 前置依赖未全部进入 `done`（已完成）前，禁止启动或拖入 `in_progress`（进行中）。
- **跨列与同列拖拽**：按住卡片拖向其他列松开即可跨列流转；拖到同列或异列另一张卡片上方时会画出 `2px` `accent` 插入指示线，松开即插到该卡片之前。双击卡片打开编辑弹窗。
- **零配置自动发现执行器**：通过 `knownAgents()`（首帧优先读 `shared("new-menu.agents")` 缓存）自动列出本机全部已安装 Agent 与内置 `Shell`。点击 **启动** 自动展开终端停靠栏、创建名为 `<id> <短标题>` 的标签页并带入该执行器的 `run` 参数；填写了备注/提示词时作为首条任务指令发送，留空则纯交互式打开；`todo` 卡片自动流转到 `in_progress`（名称含 `review` 的执行器流转到 `in_review`）。编辑弹窗提供 **解绑终端**，支持同一卡片换角色重跑。
- **三源实时状态**：按 `spaceId` 隔离联合查询 `agents()`、`panes()`、`terminals()`，避免跨空间任务号冲突。OSC 7501 的 `done` 仅显示为 **回合结束**，绝不自动把任务标为 **已完成**。
- **任务 ↔ 终端生命周期清理**：
  - 删除含运行中终端的任务时，二次确认提示 **删除并关终端**，确认后安全关闭对应标签（若为该空间最后一个标签，会先建一个空白标签保住工作空间）。
  - 归档已完成任务时，自动关闭归档任务关联的残留终端。
- **可绑定 Mod 命令（`nextCommand()`）**：`kanban.new`、`kanban.ai_plan`、`kanban.search`、`kanban.toggle_dock`、`kanban.lang`。

## 组成与技术依赖

- **布局文件**（`layouts/kanban.json`）：根节点 `column`，设置 `titlebar: "none"`、`traffic_lights: [12, 16]`、`preview: "mods/kanban/preview.svg"`，包含 `kanban-header`、`kanban-board`、`workspace`（`workspace-title` + `live-terminals`）三个子节点。
- **单 Mod 三模块拆分**（`mods/kanban/`）：
  - `main.js`：统一 `View`，按 `props().role` 分发 `header`、`space-picker`、`terminals`、`pane`、`editor`、`ai-planner` 及默认看板视图。
  - `store.js`：零运行时依赖纯业务逻辑（数据归一化、外部依赖自动破环 `sanitizeDependencies`、DAG 防环、阻塞校验、跨列/同列移序、筛选、归档、耗时格式化、内容指纹/差异统计、AI 规划提示词构造）。
  - `i18n.js`：英文（`en`）与简体中文（`zh`）双语词典。
  - `mod.json`：`{ "place": "none" }`，配套 `preview.svg` 与单色四角星芒 `sparkle.svg`。
- **调用的 Herdr API**：`agents`、`spaces`、`panes`、`terminals`、`focused`、`props`、`run`、`theme`、`window`、`layout`、`settings`、`knownAgents`、`openOverlay`、`closeOverlay`、`pickFolder`、`setAgentOrder`、`appHome`、`readTextFile`、`writeTextFile`、`watchFolder`、`shared`、`setShared`、`checking`、`notify`、`nextCommand`。
- **安全边界**：零网络请求（无 `fetch`、`WebSocket`）、零外部命令执行（无 `exec`、`hc`）、零第三方依赖，仅读写 `${appHome()}/kanban-tasks.json`。

## 注意事项

- **不越界执行外部命令**：Git Worktree、Diff 查看与 PR 操作由 Herdr 原生面板/菜单承担，本 Mod 不调用 `exec()`。
- **不覆盖快捷键**：安装脚本不修改用户 `keys.json`；需要快捷键可手动绑定 `layout.switch:kanban` 与 `kanban:*` 命令。
- **命名冲突**：若本机已有同名 `kanban` 布局或 Mod，安装前需同步重命名 `layouts/kanban.json`、`mods/kanban/` 及布局内的 `mod` / `preview` 引用。
- **静态检查保护**：所有文件读写、`knownAgents()` 与 `nextCommand()` 循环均受 `if (checking()) return;` 守卫，确保 `herdr-app check` 无副作用通过。

## 验收标准

- `herdr-app check mods/kanban` 返回退出码 `0`，无报错或警告。
- `node --test tests/store.test.mjs` 全部通过（中英词典键对齐、v1→v2 迁移、DAG 防环、依赖阻塞、同列重排、搜索筛选、已完成归档）。
- 新建任务落入 **待办**；跨列与同列拖拽在重启 Herdr 后仍从 `kanban-tasks.json` 正确恢复。
- 启动任务后在底部堆叠停靠栏打开对应终端并实时同步状态；删除任务或归档已完成时自动安全关闭关联终端且不误关宿主空间。
- 切换 `EN / 中`、切换深/浅主题、折叠/展开停靠栏、切换回 `main` 再切回均正常渲染且无 `*.error` 文件。
