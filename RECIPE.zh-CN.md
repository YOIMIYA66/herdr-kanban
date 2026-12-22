# Kanban（任务看板）

为 Herdr Desktop `0.1.21`（`hc 0.1.23`）打造的纯原生 GPUI 任务看板与一体融合实时终端面板，支持自动发现已安装 Agent、DAG 前置依赖防环、本地 `#标签`、单列优先级排序、多选批量整理、完整键盘导航、快速查看 / 评审交接 / 归档、10 步撤销 / 重做栈、任务与终端生命周期联动清理，以及中英双语实时切换。

![Kanban](preview.png)

本文件是面向 Agent 与开发者的完整构建配方（Brief），足以从空目录重建整套布局；同仓库内的代码是已验证通过的一份实现。若后续 Herdr 版本演进或你想定制交互，可直接以本配方为蓝本修改或重建。

## 界面结构

窗口自上而下分为三段（`titlebar: "none"`，macOS 预留 `traffic_lights: [12, 16]`，完全继承 `settings.json` 的深/浅色 `theme()` 与字体，纯实心层级，不使用 `window_blur` 磨砂玻璃）：

1. **顶部栏**（`kanban-header`，`52px`，`chrome`，`window_drag: true`，底部 `1px` 边线）：
   - 左侧：三竖条 `accent` 徽标与空间切换按钮（高 `28px`，`rounded(7)`），显示当前空间的标记、名称、可选的机器标签与箭头。标记随 **空间标记** 选项显示为状态色点或字母；当 Herdr 报告 WSL 发行版且当前空间为本地空间时，追加 `WSL · <发行版>` 标签。
   - 中部：iOS 风格实体分段空间筛选（`全部空间 / 当前空间`）与实体分段优先级筛选（`全部 / 高 / 中 / 低`）。**动效** 为 `Smooth` 时，两组控件均由原生 GPUI 弹性驱动滑动陶瓷滑块。
   - 右侧：内联实时搜索框（`156px`，聚焦或有内容时平滑弹性微扩至 `204px`，通过 `matchesTaskSearch` 支持空格分隔的多词与 `#标签` 组合 AND 检索，筛选时内联展示 `已匹配/总数`，按 `Esc` 清空并交回看板焦点，带清除按钮）、`EN / 中` 实时切换按钮、极简纯单色四角星芒「AI 规划与整理」图标按钮（`mods/kanban/sparkle.svg`）、主操作按钮 `+ 新建任务`（自动继承当前空间、优先级与 `#标签` 筛选）、返回 `主界面` 按钮、设置图标（当 Herdr `0.1.21` `updates()` 检测到待安装更新时在右上角显示 `5px` `accent` 圆点），以及 Windows/Linux 原生窗口控制按钮（`window()?.buttons`）。响应式断点（`computeHeaderLayout`）在窄窗或高缩放下收紧搜索框并折叠次级按钮文字。macOS 无系统标题栏且非全屏时，左侧自动留白 `(traffic_lights[0] + 66) / zoom` px。
   - 底边：横贯顶栏的 `2px` 完成度细线。宽度随当前范围（`全部空间` 或 `当前空间`）内已完成任务的占比变化；未全部完成时为 `accent` 色，全部完成后变为 `ansi2`（翠绿色）。
2. **四列看板区**（`kanban-board`，`weight: 58`，`min: 180px`，`canvas`，`focusable: true`）：
   - 四等分实心凹槽列（`rounded(14)`，`chrome` 底色 + `1px` `border`，列间距 `12px`）：**待办**（`dim`）、**进行中**（`working`）、**待评审**（`accent`）、**已完成**（`ansi2`），每列独立滚动，列头展示状态点、标题、零位移计数徽章（`min_w(20)`）、单色优先级排序按钮（`mods/kanban/arrow-down-wide-narrow.svg`，原地稳定按 `高 → 中 → 低` 排序，已排好序时呈禁用态），以及多选态下的三态列全选复选框。
   - 仅 **待办** 列头提供 `+` 按钮，点击原地展开智能单行内联极速录入框：支持解析内联 `#标签` 与优先级简写（`!high`、`!med`、`!low`、`!p1`–`!p3`）并实时预览胶囊（保留 `#123` 纯数字引用）；回车建卡并保持聚焦；`Shift + Enter` / `Ctrl/⌘ + Enter` 或 `square-pen` 可带解析结果转完整编辑器；`Esc` 收起。**已完成** 列头在存在归档项时显示归档历史图标（`clock.svg`），在存在已完成任务时显示二次确认批量归档图标（`archive.svg`）；单张 `已完成` 卡片也可通过右键菜单单独归档。
   - 仅在全新空看板时（`!shared("kanban.welcomeSeen")`、无任务、无归档、`nextSeq <= 1`、无搜索词），`待办` 列显示一次可 `×` 跳过的 **欢迎卡片**：*开启 Agent 工作流*，提供 **使用 AI 扫描此仓库** 与 **载入 4 项示例任务**；关闭、点击按钮或创建任意任务后写入 `kanban.welcomeSeen = true`，此后清空看板也不再弹出。
   - 任务卡片（同心圆角 `rounded(10)`，`surface` 底色，悬停抬升至 `raised`，`1px` 细边框，拖拽手势 `cursor_grab` / `cursor_grabbing`，支持 **标准 / 紧凑** 双密度）：
     - 第一行：多选态下按需显示的 `15×15px` 勾选框、任务编号（`T-1`）、静音执行器标识（`Claude Code`、`Codex`、`终端 Shell` 等）、紧凑态下按需显示的远程机器标签，右侧为实时运行状态（`待你确认`、`执行中` 旋转图标、`回合结束`、`空闲就绪`、`启动中`、`终端未关` 或实际程序名）并附带来自原生 `AgentInfo.since` / `TabInfo.working_since` / `changed_at` 的实时耗时（`· <1m`、`· 4m`、`· 2h`）。`Smooth` 动效下，阻塞态状态点带缓慢呼吸脉冲。
     - 第二行：`3×14px`（紧凑态 `3×12px`）圆角优先级色标（`blocked / working / idle`，已完成列为 `ansi2`）配半粗体标题。
     - 第 2.5 行（无标签时不占空间）：单行可点击双色调本地 `#标签` 胶囊（`tagPill`，每张卡片最多 8 个规范化标签，超出折叠为 `+N`）。
     - 第三行（按需显示）：存在未完成前置时显示红色 `等待前置：T-x`（紧凑态依然保留）；**阻塞卡片预览** 为 `On` 且阻塞卡片已关联终端时，直接显示终端最新一行输出；否则显示截断备注（紧凑态折叠）、多空间「全部空间」视图下的空间名，以及按需显示的远程机器标签（`space.machine`）。
     - 第四行：左侧静音悬停图标（`<`、`>`、编辑），右侧场景化动作按钮（`启动 / 重跑 / 聚焦 / 阻塞`；仅在 `blocked` 阻塞态额外提供原生 `速览` 按钮调用 `run("terminal.peek")`；进行中回合结束时额外给出 `送审`，待评审回合结束时对称给出人工确认的 `完成`（`ansi2`）；`已完成` 卡片显示 `重开`，若残留终端则显示警示态 `关终端`）。悬停、选中与聚焦的卡片以 `shadow_2xs` / `shadow_xs` 轻微抬起。
   - 看板顶边与底边状态条（不推动列内容产生位移）：存在标签时顶边按需显示零冗余 **标签筛选栏**（单标签筛选直接内联展示 `已匹配 / 总数` 与一键清除，避免叠出双层筛选条）；存在空间/优先级/搜索或多条件筛选时顶边滑出 `30px` **筛选状态条**（`shouldShowFilterStrip`，显示 `已筛选 X / Y 项任务 · 可点删筛选芯片 · 清空筛选`）；存在未关联卡片的运行中 Agent 时底边显示 `32px` **未绑定 Agent** 条；存在未编辑的 `starter: true` 示例任务时显示 `32px` **示例清理** 条（`当前包含 N 项示例任务 · 一键清除示例 · ×`）；多选卡片时底边展示响应式 **批量操作工具栏**（`computeBatchBarLayout`，支持遵循 DAG 守门并保留被阻卡片选中态的批量移动、批量优先级 `高/中/低`、内联批量增删标签、批量归档与二次确认删除，并内联收拢 `撤销 / 重做` 避免底栏双层堆叠）；任意改动后显示 `32px` **撤销 / 重做** 条（如 `移动任务 T-3 · 可撤销 2 步 · 撤销 · 重做 · ×`，或 `看板已由外部更新（+N · ~M） · 撤销 · ×`）。撤销提示条会自动消失（本地 8 秒、外部更新 15 秒、撤销/重做后 6 秒），栈不受影响。
3. **工作区**（`workspace`，`weight: 42`，`min: 52px`，`padding: [8, 14]`，`gap: 8`）：
   - `38px` 停靠栏顶条（`workspace-title`，`chrome`，`radius: 10`，`1px` `border`）：左侧实时状态点与终端计数徽章（`N 运行中` 或 `当前 X · 全部 Y`），有 Agent 阻塞时额外显示 `待你确认 · N` 快捷标签，点击可速览下一个阻塞终端；中间横向堆叠当前空间的所有终端标签（含状态点/旋转图标、程序图标、标题与内联 `×` 关闭）；右侧控制组（`+` 启动菜单、右侧分屏、`文件` 抽栏、`变更` 抽栏、`标准 / 紧凑` 卡片密度图标、以及三态工作区分段切换：`看板 / 分屏 / 终端`）。
   - 顶条下方是 **Seamless Fused Sheet**（`dock-sheet`，一个 `row`，`11px` 外圆角，外部透出 `canvas`）：
     - `live-terminals`：`content: { tab: "active" }`。窗格之间以 `1px` 细线分隔；聚焦窗格带 `1px` `accent` 轮廓，非聚焦窗格覆盖 `0.14` 淡化层（**非活动窗格淡化** 为 `Off` 时取消）。每个窗格的 `32px` 头部由 Kanban Mod 渲染（`role: "pane"`），并启用 `program_background: true`：头部取程序色作为底色，并动态计算符合 WCAG 的文字墨色。
     - `inspector`（`348px`，默认隐藏）：一个堆栈容器，内嵌 Herdr 原生无边框 **文件** 与 **变更** 面板（`{ "mod": "files", "props": { "bare": true } }` 与 `{ "mod": "changes", "props": { "bare": true } }`），与终端区仅隔一条 `1px` 分隔线。
   - 收起时隐藏 `live-terminals` 并将 `workspace` 缩至 `54px`，把约 90% 纵向空间让给看板。

### Settings › Look 选项

布局声明 6 项原生选项，Mod 通过 `layoutOptions()` 读取：

| 选项 | 可选值 | 默认 | 效果 |
|---|---|---|---|
| 窗格间距（Pane gaps） | `Seamless` / `4` / `8` / `12` | `Seamless` | `4`–`12` 会把面板、窗格与检查抽栏改为 `canvas` 底色上的 `11px` 圆角卡片，并应用所选间距，不再是一张融合面板。 |
| 非活动窗格淡化（Inactive pane fade） | `Subtle` / `Off` | `Subtle` | `Off` 会把 `pane.veil` 设为 `0`。 |
| 空间标记（Space marks） | `Color` / `Letter` | `Color` | 空间标记渲染为状态色点或字母。 |
| 卡片密度（Card density） | `Comfortable` / `Compact` | `Comfortable` | 默认卡片密度；停靠栏的切换按钮仍可实时覆盖。 |
| 动效（Motion） | `Smooth` / `Reduced` | `Smooth` | `Smooth` 启用 GPUI 弹性动效与脉冲；`Reduced` 让过渡瞬时完成。 |
| 阻塞卡片预览（Blocked card preview） | `On` / `Off` | `On` | 在已关联终端的阻塞卡片上显示终端最新一行输出。 |

## 交互与逻辑行为

- **本地纯 JSON 持久化与 `watchFolder` 实时热更新**：任务与归档记录通过带 3 次 CAS 重试的 `readTextFile` / `writeTextFile` 原子保存到 `${appHome()}/kanban-tasks.json`（`version: 2`）。原生 `watchFolder(appHome())` 实时监听外部或 AI 对看板文件的改动（通过 FNV-1a 内容指纹精准忽略自身 UI 写入），载入时经 `sanitizeDependencies` 自动剥离悬空与环依赖，遇到损坏 JSON 时保留上次有效状态且绝不覆写磁盘。
- **10 步统一撤销 / 重做栈（`Ctrl/⌘ + Z`、`Ctrl/⌘ + Shift + Z` / `Ctrl + Y`、`kanban.undo`、`kanban.redo`）**：每次有效看板改动都会把深拷贝的 `{ snapshot, kind, id, count, diff, at }` 条目压入内存 `undoStack`（上限 `MAX_UNDO_STEPS = 10`，经 `hasStoreContentChanged` 自动跳过无变化写入）并清空 `redoStack`。两个栈只存在于看板视图：经由 `shared()` 传递的仅有 `{ rev, kind, id, count }` 元数据，任何数据快照都不会写入 `shared.json`。撤销会把撤销前状态压入 `redoStack`，重做再移回 `undoStack`；写入失败时双栈保持不变，且绝不会关闭运行中的终端。关闭提示条或让其自动消失，都不会清空栈。
- **键盘导航与多选**：看板聚焦时，`↑ ↓ ← →` / `h j k l` 在二维网格中移动选中项（`moveBoardSelection`），目标列通过 `ScrollHandle.scroll_to_item` 保证卡片可见（新建、复制与恢复的任务自动落焦选中）。`Shift + ← / →` 让单卡或全部多选卡片（`batchStepTasks`）跨阶段移动，`Shift + ↑ / ↓`（或 `Shift + j / k`）上下连选多张卡片，`x` 勾选/取消当前卡片，`Ctrl/⌘ + A` 全选当前可见卡片，`Del / ⌫` 触发二次确认批量删除，`Enter` 启动或聚焦（`已完成` 卡片则打开编辑器），`Space` 打开快速查看，`p` 速览阻塞终端，`e` 编辑，`n` 切换快速添加，`a` 打开 AI 规划器，`/` 聚焦搜索，`1 / 2 / 3` 切换工作区模式，`c` 切换密度，`Ctrl/⌘ + Enter` 提交当前弹窗，`?` 打开 21 项快捷键面板，分层 `Esc` 依次退出批量标签模式、删除确认、多选状态或单卡选中。多选同时支持 `Ctrl/⌘ + 点击`、`Shift + 点击` 同列连选（`computeRangeSelection`）、卡片右键菜单与 `kanban.select_mode`。内联输入框聚焦期间暂停看板快捷键。
- **锚定式空间切换器**：点击空间按钮打开 `kind: "popup"`、`frame: "none"` 的浮层，位置由按钮绘制时的 `e.bounds` 计算（`computeSpacePickerLayout`），因此卡片正好悬挂在顶栏正下方、互不遮挡；缺少 bounds 时回退到考虑缩放与交通灯的默认位置。展开期间，触发按钮带 `accent` 边框并显示 `mods/kanban/chevron-up.svg`。再次点击触发按钮即关闭；每行按需显示该空间未完成任务计数（`countOpenTasksBySpace`）；列表超过 6 行可滚动；支持 `↑/↓/j/k/Enter/Esc` 导航。条目列出全部空间，外加「打开项目目录…」与「新建空白空间」。停靠栏 `+` 新建菜单同样通过 `computeDockMenuAnchor` 锚定在按钮正上方。
- **快速查看（`role: "quick-look"`）**：`560×520` 弹窗，显示任务标题、状态、执行器、优先级与可点击 `#标签` 胶囊；支持 `← / →`（`[` / `]`）按列序翻卡（`stepQuickLookTask`）并展示 `index/total` 步进器；提示词备注经 `TextView.markdown(...).raw_html(false)` 渲染；`等待前置` / `解锁后续` DAG 依赖标签可点击跳转并支持 `Backspace` / `Alt + ←` 返回；关联终端时显示 6 行实时快照（`terminalRows()`、`extractTerminalTailLines`，等宽 `font_family`），并提供 `发送 Esc`、`发送 Enter`（`run("terminal.send_key", ...)`），阻塞终端额外提供 `速览`。
- **评审交接（`role: "handoff"`）**：`460×370` 弹窗，自动预选一个与任务构建者不同的已安装 Agent，可填写补充关注点，并可选择同时打开 `变更` 抽栏。确认后卡片移入 `待评审`、切换执行器，并以 `buildReviewTabName` 命名打开评审标签页，提示词由 `buildReviewerPrompt` 生成。
- **Worktree 启动**：位于卡片右键菜单。有提示词时先复制到剪贴板，在卡片上关联标签页名称，再调用 `openOverlay({ mod: "worktree", ... })`，分支名由 `buildWorktreeBranchName` 生成。全程不调用 `exec`。
- **归档浏览器（`role: "archive"`）**：`540×470` 弹窗，支持实时搜索（`filterArchivedTasks`，按 `/` 聚焦搜索框，点击归档条目上的 `#标签` 经 `toggleArchiveTagQuery` 切换模块筛选，内联显示 `已匹配/总数`）、一键 **恢复** 到 `待办`（`restoreArchivedTask`）、单条删除（`removeArchivedTask`）与二次确认清空。
- **任务编辑器（`role: "editor"`）**：标题、备注、优先级、本地标签（`N / 8` 计数、可点删活跃标签与常用标签快速添加）、执行器、空间、目录与依赖（已选依赖经 `orderEligibleDependencies` 保持置顶，且每个依赖带 `5px` 阶段状态微点）。新建任务通过 `resolveEditorCreateDefaults` 自动继承当前空间、优先级与 `#标签` 筛选，若新建后被当前筛选隐藏则给出温和提示。把文件拖入编辑器（`.on_drop()`）或点击 **附加文件**（在 `cx.spawn` 中调用 `pickFiles({ multiple: true })`）会把规范化、去重后的工作区相对路径追加到提示词（`appendDroppedPathsToPrompt`）。支持 `Ctrl/⌘ + Enter` 快捷保存。编辑并保存示例任务时会自动移除 `starter: true`，避免被 **一键清除示例** 误删。
- **纯原生「AI 规划与整理」（`role: "ai-planner"`）**：点击顶栏纯单色四角星芒图标打开弹窗（`拆解需求 / 整理看板 / 扫描项目`），按模式动态切换输入框示例并保留已写草稿，自动记住上次选用的 Agent（`shared("kanban.aiAgent")`），支持 `Ctrl/⌘ + Enter` 直接启动。调用原生 `tab.new` 在底部停靠栏启动本机任意已装 Agent，附带严谨的 v2 Schema 与安全规则指令直接维护 `kanban-tasks.json`（零网络、零 `exec`、零额外 API Key）。Agent 写入文件后看板立即热更新，且该改动可撤销。
- **规范化状态机与 DAG 依赖**：
  - 新建任务统一进入 `todo`（待办）。
  - 编辑依赖时自动阻止直接和传递环依赖（`wouldCycle`）。
  - 前置依赖未全部进入 `done`（已完成）前，禁止启动或拖入 `in_progress`（进行中）。
- **跨列与同列拖拽及卡片菜单**：指针移动超过 `5px`（`hasExceededDragDeadzone`）后拖拽才真正启动；`.on_window_mouse_move` / `.on_window_mouse_up` 保证指针离开看板后也不会残留拖拽状态。按住卡片拖向其他列松开即可跨列流转；拖到同列或异列另一张卡片上方时会画出 `2px` `accent` 插入指示线，松开即插到该卡片之前。双击卡片打开编辑弹窗；右键打开带弹性展开与 `↑/↓/j/k/Enter/Esc` 键盘导航（与鼠标悬停联动）的 `frame: "none"` 卡片上下文菜单（`role: "card-menu"`）。
- **零配置自动发现执行器**：通过 `knownAgents()`（首帧优先读 `shared("new-menu.agents")` 缓存）自动列出本机全部已安装 Agent 与内置 `Shell`。点击 **启动** 自动展开终端停靠栏、创建名为 `<id> <短标题>` 的标签页并带入该执行器的 `run` 参数；填写了备注/提示词时作为首条任务指令发送，留空则纯交互式打开；`todo` 卡片自动流转到 `in_progress`（名称含 `review` 的执行器流转到 `in_review`）。编辑弹窗提供 **解绑终端**，支持同一卡片换角色重跑。
- **三源实时状态**：按 `spaceId` 隔离联合查询 `agents()`、`panes()`、`terminals()`，避免跨空间任务号冲突。OSC 7501 的 `done` 仅显示为 **回合结束**，绝不自动把任务标为 **已完成**。看板同时调用 `setBadge`（阻塞 Agent 数量）与 `setWindowTitle`（如 `Herdr Kanban · 2 待确认 · 1 执行中`），关闭时两者一并清除。
- **任务 ↔ 终端生命周期清理**：
  - 删除含运行中终端的任务时，二次确认提示 **删除并关终端**，确认后安全关闭对应标签（若为该空间最后一个标签，会先建一个空白标签保住工作空间）。
  - 归档已完成任务（单卡或批量）时，自动关闭归档任务关联的残留终端。
- **可绑定 Mod 命令（`nextCommand()`）**：即 `mods/kanban/mod.json` 中声明的全部 14 条命令：`kanban.new`、`kanban.ai_plan`、`kanban.search`、`kanban.spaces`、`kanban.toggle_changes`、`kanban.toggle_files`、`kanban.shortcuts`、`kanban.toggle_dock`、`kanban.toggle_density`、`kanban.select_mode`、`kanban.archive`、`kanban.undo`、`kanban.redo`、`kanban.lang`。

## 组成与技术依赖

- **布局文件**（`layouts/kanban.json`）：根节点 `column`，设置 `titlebar: "none"`、`traffic_lights: [12, 16]`、`preview: "mods/kanban/preview.svg"`，声明 6 项 `options`（`pane_gaps`、`pane_veil`、`space_marks`、`card_density`、`motion`、`blocked_preview`），包含 `kanban-header`、`kanban-board`、`workspace`（`workspace-title` + `dock-sheet`，后者内含 `live-terminals` 与 `inspector`）三个子节点。
- **单 Mod 无环 ES 模块拆分**（`mods/kanban/`）：
  - `main.js`：统一 `View` 入口，负责生命周期、持久化同步、撤销/重做栈、快速录入、拖拽状态以及按 `props().role` 分发 `header`、`space-picker`、`new-menu`、`card-menu`、`terminals`、`pane`、`editor`、`ai-planner`、`quick-look`、`handoff`、`archive`、`shortcuts` 与默认 `board` 视图，并将 `batchMethods` 与 `actionMethods` 组合到 `Kanban.prototype`。
  - `actions.js`：`actionMethods`（归档、欢迎/示例任务、任务/终端启动、评审交接、Worktree 启动、编辑器保存/删除/附加文件、右键菜单动作与终端尾部缓存读取）。
  - `batch.js`：`batchMethods`（多选状态、单列优先级排序、原子批量移动/步进/优先级/标签/归档/删除与看板键盘控制器 `handleBoardKeyDown`）。
  - `board.js`：`renderBoard`（四列看板画布、列头、智能极速录入、欢迎卡片与空态视图）。
  - `board-bars.js`：`renderBoardTopBars`（统一标签筛选栏 + 筛选状态条）与 `renderBoardBottomBars`（未绑定 Agent 条、示例清理条、响应式批量操作工具栏与撤销/重做条）。
  - `card.js`：`renderCard`（任务卡片 1–4 行、多选勾选框、标签胶囊、实时运行态、耗时、阻塞预览与拖拽/点击交互）。
  - `ui.js`：共享状态键、Herdr 运行时辅助函数与复用 GPUI 基础组件（`segmented`、`headerBtn`、`ghostIconBtn`、`cardPillBtn`、`tagPill`、`winBtn`、`sheetSectionLabel`、`sheetEscBtn`、`sheetPill`、`sheetFooterBtn`）。
  - `chrome.js`：顶栏、弹出选择器与停靠栏视图（`renderHeader`、`renderSpacePicker`、`renderNewMenu`、`renderTerminalsBar`、`renderPaneHeader`）。
  - `editor.js`：任务编辑与 AI 规划器弹窗（`renderEditor`、`renderAiPlanner`）。
  - `overlays.js`：右键菜单、归档浏览、评审交接、快速查看与快捷键面板（`renderCardMenu`、`renderArchive`、`renderHandoff`、`renderQuickLook`、`renderShortcuts`）。
  - `store.js`：零运行时依赖纯业务逻辑（数据归一化 `normalizeStore`、标签解析与统计 `normalizeTags` / `parseTagsInput` / `parseQuickAddInput` / `collectTagCounts`、新建默认筛选继承 `resolveEditorCreateDefaults`、多词组合搜索 `tokenizeSearchQuery` / `matchesTaskSearch`、外部依赖自动破环 `sanitizeDependencies`、DAG 防环与候选排序 `wouldCycle` / `unmetDepsOf` / `orderEligibleDependencies` / `canMoveTask`、跨列/同列移序 `moveOrReorderTask`、单列优先级稳定排序 `isColumnSortedByPriority` / `sortColumnByPriority`、批量多选与原子操作 `computeRangeSelection` / `computeColumnSelectionState` / `batchMoveTasks` / `resolveBatchSelectionAfterMove` / `batchStepTasks` / `batchSetPriority` / `batchAddTag` / `batchRemoveTag` / `batchArchiveTasks` / `archiveSingleTask` / `batchDeleteTasks`、二维选择与翻卡 `moveBoardSelection` / `orderTasksByBoardColumns` / `stepQuickLookTask`、筛选 `filterTasks` / `shouldShowFilterStrip` / `isTaskVisibleUnderFilters`、归档、撤销/重做栈 `pushUndoEntry` / `popUndoEntry` / `cloneStoreSnapshot` / `hasStoreContentChanged`、拖拽死区、复制任务、耗时格式化、内容指纹/差异统计、AI 规划提示词、评审交接、Worktree 分支名、归档检索/标签切换/恢复/删除 `filterArchivedTasks` / `toggleArchiveTagQuery` / `restoreArchivedTask` / `removeArchivedTask`、示例任务 `buildStarterTasks` / `shouldShowWelcomeCard` / `clearStarterTasks`、拖入文件路径、终端尾部行提取、停靠栏启动菜单与平滑滚动（`buildNewMenuChoices` / `formatHerdrShortcut` / `isNewMenuScrollable` / `computeNewMenuLayout` / `computeSmoothScrollMetrics` / `applySmoothWheelDelta` / `computeRowRevealScrollY`）、空间任务计数 `countOpenTasksBySpace`、空间切换器与响应式布局 `computeSpacePickerLayout` / `computeHeaderLayout` / `computeBatchBarLayout`、分段滑块几何、完成度、窗格头墨色、空间标记、窗口标题、看板活动汇总）。
  - `i18n.js`：英文（`en`）与简体中文（`zh`）双语词典（`DICT`、`tr`、`trCount`、`normalizeLang`）。
  - `mod.json`：`{ "place": "none", "focusable": true }` 与 14 条命令的 `palette`；配套资源包括 `preview.svg`（`Settings › Look` 缩略图）以及采用 `currentColor` 的纯单色图标 `arrow-down-wide-narrow.svg`、`sparkle.svg`、`chevron-up.svg`。
- **依赖导入**：
  - `gpui-kit`：`View`、`div`、`svg`、`image`。
  - `gpui-base`：`h_flex`、`v_flex`、`InputState`、`Input`、`TextareaState`、`Textarea`、`ScrollHandle`、`Scrollbar`、`TextView`。
  - `herdr`：`agents`、`spaces`、`panes`、`terminals`、`focused`、`props`、`run`、`theme`、`window`、`layout`、`settings`、`keys`、`knownAgents`、`openOverlay`、`closeOverlay`、`pickFolder`、`pickFiles`、`setAgentOrder`、`appHome`、`readTextFile`、`writeTextFile`、`shared`、`setShared`、`checking`、`notify`、`nextCommand`、`watchFolder`、`setBadge`、`setWindowTitle`、`layoutOptions`、`home`、`terminalRows`、`updates`。
- **安全边界**：零网络请求（无 `fetch`、`WebSocket`）、零外部命令执行（无 `exec`、`hc`）、零第三方依赖，`mods/kanban/*.js` 与自定义单色图标 SVG 中不出现静态 `#hex` 颜色字面量，且仅读写 `${appHome()}/kanban-tasks.json`。

## 注意事项

- **不越界执行外部命令**：Git Worktree、Diff 查看与 PR 操作由 Herdr 原生对话框与面板承担，本 Mod 不调用 `exec()`。
- **不覆盖快捷键**：安装脚本不修改用户 `keys.json`；需要快捷键可手动绑定 `layout.switch:kanban` 与任意 `kanban:*` 命令。
- **命名冲突**：若本机已有同名 `kanban` 布局或 Mod，安装前需同步重命名 `layouts/kanban.json`、`mods/kanban/` 及布局内的 `mod` / `preview` 引用。安装脚本会先把旧版本备份到 `backups/kanban-<时间戳>/`。
- **静态检查保护**：所有文件读写、`knownAgents()` 与 `nextCommand()` 循环均受 `if (checking()) return;` 守卫，确保 `herdr-app check` 无副作用通过。
- **撤销仅存于内存**：重新加载布局或重启 Herdr 会清空撤销栈。除 `kanban-tasks.json` 外不会持久化任何内容。

## 验收标准

- `herdr-app check mods/kanban` 返回退出码 `0`，无报错或警告。
- `node scripts/verify.mjs --with-herdr` 返回退出码 `0`，全部 172 项单元测试（分布于 `tests/*.test.mjs`）与 `herdr-app check` 通过。
- 新建任务落入 **待办**；跨列与同列拖拽在重启 Herdr 后仍从 `kanban-tasks.json` 正确恢复；`Ctrl/⌘ + Z` 可还原移动且不影响运行中的终端。
- 启动任务后在一体融合面板中打开对应终端并实时同步状态；删除任务或归档已完成时自动安全关闭关联终端且不误关宿主空间。
- `Space` 打开快速查看，`?` 打开快捷键面板，空间切换器正好在触发按钮正下方展开。
- 切换 `EN / 中`、切换深/浅主题、切换全部 6 项 `Settings › Look` 选项、折叠/展开终端停靠栏、切换回 `main` 再切回均正常渲染且无 `*.error` 文件。
