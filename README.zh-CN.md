<div align="center">

<img src="docs/icon.svg" alt="Herdr Kanban" width="80" height="80" />

# Herdr Kanban

**为 [Herdr Desktop](https://herdr.dev) 打造的纯原生 GPUI 任务看板与堆叠式实时终端停靠栏。**

面向多 Agent 编程工作流——实体层级深/浅双主题、无磨砂玻璃、零网络请求、零外部命令执行、零第三方依赖。

[![CI](https://github.com/YOIMIYA66/herdr-kanban/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/YOIMIYA66/herdr-kanban/actions/workflows/test.yml)
[![License: MIT](docs/badges/license-mit.svg)](LICENSE)
[![Herdr Mod](docs/badges/herdr-0-1-21-native-gpui.svg)](https://herdr.dev)
[![Zero Network & Exec](docs/badges/exec.svg)](#安全边界)

[English](README.md) · **简体中文**

[为什么做这个](#为什么做-herdr-kanban) · [核心特性](#核心特性) · [界面预览](#界面预览) · [安全边界](#安全边界) · [安装方式](#安装方式) · [命令面板](#命令面板) · [键盘快捷键](#键盘快捷键) · [Look 选项](#settings--look-选项) · [配方说明](RECIPE.zh-CN.md) · [更新日志](CHANGELOG.md) · [参与贡献](CONTRIBUTING.md)

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/kanban-dark-zh.png" />
  <source media="(prefers-color-scheme: light)" srcset="docs/kanban-light-en.png" />
  <img src="docs/kanban-dark-zh.png" alt="Herdr Kanban 四列任务看板与底部一体融合终端面板" width="100%" />
</picture>

<sub>自动跟随你的 GitHub 深色 / 浅色模式切换预览图。</sub>

</div>

<br />

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>持久化任务流 + 大规模批量整理</strong><br />
      任务独立于 Agent 进程持久保存在 <code>待办 → 进行中 → 待评审 → 已完成</code>，内置 DAG 依赖防环、本地 <code>#标签</code>、按列优先级排序、多选批量处理、拖拽重排与 10 步撤销 / 重做栈。
    </td>
    <td width="50%" valign="top">
      <strong>CI 自动守门：零网络 · 零 <code>exec</code></strong><br />
      无 <code>fetch</code>、无 <code>WebSocket</code>、无 <code>exec</code>/<code>hc</code>、无第三方依赖，仅本地 JSON 原子读写，每次提交均由 GitHub Actions CI 静态守门。
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>一体融合终端面板 + 终端生命周期闭环</strong><br />
      实时终端与内嵌 <code>文件</code> / <code>变更</code> 抽栏融为一张面板，支持内联 <code>×</code> 关闭、分屏与折叠；删除/归档自动安全清理关联终端，并诚实区分「回合结束」与「已完成」。
    </td>
    <td width="50%" valign="top">
      <strong>键盘优先的多 Agent 工作流</strong><br />
      全程无需鼠标即可驾驭看板，<code>Space</code> 快速查看任意任务，一键交接给评审 Agent，本机任意 Agent 开箱即用，支持 <code>EN</code> / <code>简体中文</code> 双语切换。
    </td>
  </tr>
</table>

---

## 为什么做 Herdr Kanban？

在 Herdr 生态中，看板类布局天然分为三种设计流派——**实时状态型看板**、**重型 PR/CI 编排器** 与 **纯原生持久化任务看板**。**Herdr Kanban** 专注打磨第三类定位：

| 对比维度 | 实时状态型看板<br /><sub>Agent Status Boards</sub> | 重型 PR/CI 编排器<br /><sub>GitHub Orchestrators</sub> | **Herdr Kanban**<br /><sub>纯原生任务看板</sub> |
|---|---|---|---|
| **核心定位** | 监控运行中的 Agent，进程结束卡片即消失 | 围绕 GitHub PR / CI 流水线编排 | **真正的持久化任务流**（`待办 → 进行中 → 待评审 → 已完成`）+ **DAG 依赖防环/阻塞** + **跨列/同列拖拽** + **10 步撤销** |
| **安全与依赖边界** | 较轻量，部分耦合多 Mod 套件 | 常需调用 `exec("gh")`、网络 API 或特定规范 | **CI 自动守门**：零网络、零 `exec`/`hc`、零第三方依赖、纯本地 JSON |
| **终端生命周期** | 多为单向聚焦切换 | 与特定 Worktree / PR 流程绑定 | **可堆叠/可关闭/可折叠停靠栏** + **删除/归档自动清理关联终端**（不误关单标签空间）+ **回合结束 ≠ 已完成** |
| **开箱通用与体验** | 多以英文为主 | 配置门槛相对较高 | **零配置 `knownAgents()` 自动发现全 Agent** + **单份代码 `EN / 简体中文`** + **深浅主题下一致的原生 GPUI 弹性动效** + **内置单元测试** |

> [!TIP]
> 如果你想要一个**任务持久不丢、终端不留残渣、零联网零外部命令、装上就能驱动本机任意 Agent** 的原生看板，**Herdr Kanban** 正是为此而做。

---

## 核心特性

### 规范化工作流与依赖约束
- **清晰四列状态机 + 智能内联极速录入**：`待办` → `进行中` → `待评审` → `已完成`。点 `待办` 列头 `+`（或按 `n`）原地展开单行录入框，支持内联 `#标签` 与优先级简写（`!high`、`!med`、`!low`、`!p1`–`!p3`）并实时预览标签与优先级胶囊（保留 `#123` 纯数字引用；回车连续建卡、`Shift + Enter` / `Ctrl/⌘ + Enter` 或 `square-pen` 可带解析结果转完整编辑器）。`+ 新建任务` 自动继承当前空间、优先级与 `#标签` 筛选，若新卡被当前筛选隐藏会给出温和提示；`已完成` 支持右键单卡 **归档此任务** 或列头二次确认 **归档已完成**。
- **本地标签与统一标签筛选栏**：每张任务最多附加 8 个纯本地规范化标签（存于 `kanban-tasks.json`）。有标签时按需出现零冗余标签栏——单标签筛选直接内联展示 `已匹配 / 总数` 与一键清除（绝不叠出双层筛选条）；卡片、快速查看与归档均支持双色调 `#标签` 胶囊与 `#标签` 搜索；编辑器内置 `N / 8` 计数、可点删活跃标签与常用标签快速添加。
- **单列一键优先级排序**：列头单色排序按钮（`高 → 中 → 低`）原地稳定排序并保留同优先级手动顺序，不打乱其他列；已排好序时自动呈禁用态，完整接入 10 步撤销 / 重做栈。
- **多选与响应式批量工具栏**：支持 `Ctrl/⌘ + 点击`、`Shift + 点击` 同列连选、`Shift + ↑ / ↓` 键盘连选、`x`、`Ctrl/⌘ + A`、卡片右键菜单、悬停勾选框以及列头三态全选复选框。底部弹性批量工具栏支持原子级批量 **移动**（遵循 DAG 依赖守门，遇到阻塞时自动保留被阻卡片选中态）、批量设 **优先级（高 / 中 / 低）**、内联 **批量标签** 增删、批量 **归档** 与二次确认 **删除**（自动关闭关联终端并清理悬空 `dependsOn`），并在多选态内联收拢 `撤销` / `重做` 按钮避免底栏双层堆叠。
- **跨列 + 同列拖拽**：支持卡片跨列与同列重排；`5px` 拖拽死区避免误触，窗口级鼠标抬起兜底保证拖拽绝不卡死，并具备即时按压反馈与拖拽手势光标。
- **DAG 前置依赖防环**：自动拦截直接或传递环依赖，外部/AI 改写文件重载时自动破环清洗；前置未到 `已完成` 前禁止启动或拖入 `进行中`。
- **10 步统一撤销 / 重做（`Ctrl/⌘ + Z` · `Ctrl/⌘ + Shift + Z` / `Ctrl + Y`）**：同一个内存栈覆盖移动、拖拽、重排、按优先级排序、新建、编辑、删除、复制、解绑、归档、恢复、批量移动/优先级/标签/归档/删除、示例任务、清除示例、评审交接、Worktree 启动、运行任务以及外部 `watchFolder` 更新，并在底边条显示具体任务编号或数量。关掉提示条不会清空栈，写入失败保留栈条目，撤销/重做绝不关闭运行中的终端。

### 键盘优先操控
- **完整二维键盘导航与批量按键**：用 `↑ ↓ ← →` 或 `h j k l` 在卡片间移动（所在列自动滚动到选中项；新建、复制与恢复的任务自动落焦选中），`Shift + ← / →` 跨阶段移动单卡或多选卡片，`Shift + ↑ / ↓`（或 `Shift + j / k`）上下连选多张卡片，`x` 勾选/取消当前卡片，`Ctrl/⌘ + A` 全选当前可见卡片，`Del / ⌫` 触发二次确认批量删除，`Enter` 启动或聚焦，`Space` 快速查看，`p` 速览阻塞终端，`e` 编辑。
- **看板级快捷键与右键菜单**：`n` 快速添加、`a` AI 规划与整理、`/` 搜索（聚焦平滑微扩，按 `Esc` 清空并交回看板焦点）、`1 / 2 / 3` 切换工作区模式、`c` 切换卡片密度、`Ctrl/⌘ + Enter` 弹窗提交、`?` 打开内置 21 项快捷键面板，以及分层 `Esc` 依次退出批量标签输入、删除确认、多选状态或单卡选中。右键卡片弹出带弹性展开与 `↑/↓/j/k/Enter/Esc` 导航的上下文菜单。
- **锚定式空间切换器**：下拉菜单从顶栏空间按钮正下方以向下的弹性动效展开，绝不遮挡顶栏，显示每个空间的未完成任务计数角标，支持 `↑/↓/j/k/Enter/Esc` 并与鼠标悬停联动，超过 6 行自动滚动，并将 **打开项目目录…** 稳妥移交常驻看板视图在 `cx.spawn` 中拉起。

### 多 Agent 工作流
- **快速查看（`Space`）**：Finder 式卡片预览，渲染提示词备注，`等待前置` / `解锁后续` 依赖标签可点击跳转并支持 `Backspace` / `Alt + ←` 返回，支持 `← / →`（`[` / `]`）按列序翻卡与 `index/total` 步进器，附带 6 行实时终端快照，并为阻塞终端提供安全的 `发送 Esc` / `发送 Enter` 与 `速览`。
- **一键评审交接**：自动预选另一个已安装的 Agent，可选同时打开 `变更` Diff 抽栏，并为该任务启动一个结构化的评审标签页。
- **原生 Git Worktree 启动**：直接调用 Herdr 自带的 `worktree` 对话框（零 `exec`），任务提示词自动复制到剪贴板，新标签页名称与卡片关联。
- **归档浏览与恢复**：按 `/` 瞬间聚焦归档搜索框，点击归档条目上的 `#标签` 一键按模块筛选，支持一键恢复到 `待办`、单条删除与二次确认清空。
- **一次性首次引导与一键清除示例**：仅在全新空看板（`nextSeq === 1`）出现一次可 `×` 跳过的欢迎卡片，提供 **使用 AI 扫描此仓库** 与 **载入 4 项示例任务**（中英双语，自带真实 DAG 依赖），使用或关闭后即使清空看板并重启也不再弹出。未编辑的示例任务会在底边显示极简 **一键清除示例** 提示条，一键移除且不影响你新建或编辑过的任务（支持 `Ctrl/⌘ + Z` 撤销）。
- **编辑器文件拖入、原生 `pickFiles()`、依赖状态点与键盘提交**：可把文件拖进任务编辑器，或点击「提示词 / 备注」旁的 **附加文件** 按钮调用原生文件选择器，自动追加规范化、去重后的工作区相对路径；已选依赖始终置顶且每个依赖胶囊带 `5px` 阶段状态微点，任务编辑器与 AI 规划器均支持 `Ctrl/⌘ + Enter` 快捷提交。

### 纯原生「AI 规划与整理」与实时文件同步
- **AI 规划与整理（顶栏 `✦` 按钮 / `kanban.ai_plan`）**：内置三种模式——**拆解需求**（把想法/笔记生成带优先级和 DAG 依赖的待办卡片）、**整理看板**（去重、打磨标题、平衡优先级与排序）、**扫描项目**（让 Agent 读取当前项目代码与 git 状态梳理待办），支持按模式动态切换输入框示例并保留已写草稿、自动记住上次选用的 Agent，直接调度本机已装 Agent 在底部停靠栏透明执行，零网络、零 `exec`、零额外 API Key。
- **原生 `watchFolder` 热更新**：任何终端里的 Agent 或外部编辑器保存 `kanban-tasks.json` 后看板自动热刷新且不产生布局位移，损坏 JSON 绝不覆盖原文件，外部改动同样纳入统一撤销栈。

### 零配置多 Agent 发现与三源实时状态
- **自动发现本机 Agent**：调用 Herdr 原生 `knownAgents()` API，自动识别所有已安装 Agent（`Claude Code`、`Codex`、`Copilot`、`Qoder`、`Kiro` 及你在 `programs.json` 中配置的自定义角色），并内置普通 `终端 Shell`。
- **提示词或纯交互启动**：填写「提示词 / 备注」后点 **启动** 会将其作为首条指令发送；留空则仅交互式打开，不会自动消耗额度。
- **多阶段换角色重跑**：在编辑弹窗点 **解绑终端**，即可让同一张任务按阶段切换不同角色继续执行（如 Plan → Dev → Review）。
- **三源实时状态 + 实时耗时 + 阻塞 `速览`**：联合 `agents()`、`panes()`、`terminals()` 呈现实时状态并附带原生 `TabInfo.working_since` / `changed_at` 耗时（窗口隐藏时自动休眠计时器）；阻塞态（`待你确认`）额外给出原生 **速览**（`run("terminal.peek")`）按钮，无需离开看板即可回复 Agent。
- **系统级状态同步**：Dock 角标与窗口标题跟随看板动态变化（如 `待确认`、`执行中`、`回合结束` 数量），停靠栏的 `待你确认 · N` 快捷标签可直接跳到等待你的 Agent。`WSL · <发行版>` 角标与远程 `space.machine` 标签仅在相关时出现。

### 一体融合终端面板与生命周期联动
- **Seamless Fused Sheet**：终端停靠栏是一张外圆角 `11px` 的融合面板，实时终端堆栈与内嵌的无边框 **文件** / **变更** 检查抽栏并排而立，仅以 `1px` 分隔线相隔。可在 `Settings › Look` 中选择 **Seamless** 或 `4 / 8 / 12` 窗格间距。
- **三态工作区布局 + 卡片双密度**：停靠栏右侧集中提供 **看板 / 分屏 / 终端** 三态切换（`54px` 收起 / `58:42` / `28:72`）与 **标准 / 紧凑** 卡片密度开关（15+ 卡片高密度浏览），保持顶栏清爽不拥挤。
- **堆叠标签与任务 ↔ 终端生命周期清理**：
  - 常驻终端计数、横向堆叠标签与内联 `×` 关闭、右侧分屏、窗格放大/关闭。
  - 删除含运行中终端的任务时二次确认 **删除并关终端**，自动保活单标签空间；归档已完成自动清理残留终端，`已完成` 残留终端提供一键 **关终端**。

### 原生动效与跨平台细节
- **原生 GPUI 弹性动效（`Smooth` / `Reduced`）**：四组分段控件（`范围`、`优先级`、`看板 / 分屏 / 终端`、`AI 规划器`）的滑动陶瓷滑块，内联快速添加、放置占位与撤销条的弹性外壳，`待确认` 状态点的呼吸脉冲，以及悬停时才浮现的卡片底部图标。
- **缩放精确的完成度细线与响应式顶栏**：顶栏下方一条 `2px` 细线按当前筛选范围（`全部空间` / `当前空间`）追踪完成度，从强调色渐变到 100% 时的翠绿色；窄窗或高缩放下自动折叠次级按钮文字防裁切，并在设置图标上接入 Herdr `0.1.21` 的原生 `updates()` 更新提示点。
- **实体层级设计**：同心圆角（列 `14px` / 卡片 `10px`）、iOS 风格实体分段控制器、按压瞬时反馈、无磨砂玻璃，全部通过 `theme()` 语义色自动适配 Herdr 深/浅双主题；启用 `program_background` 的窗格头会动态计算符合 WCAG 的文字墨色。
- **单套代码双语切换**：顶栏一键 `EN / 中` 实时切换，偏好持久保存在 `shared("kanban.lang")`。
- **实时搜索、筛选状态条与远程机器角标**：支持空格分隔的多词 / 多标签组合 AND 检索（如 `#auth login`，顶栏与归档搜索框内联展示实时匹配数）、空间范围、优先级与标签实时组合筛选，支持单筛选胶囊 `×` 关闭、单标签零冗余筛选与空筛态一键 **清空筛选**；仅在存在远程机器空间时按需展示极低噪 `space.machine` 标签。
- **macOS 适配**：`titlebar: "none"` 模式下自动按缩放比例预留左上角交通灯安全区。

---

## 界面预览

| 深色模式（`graphite` · English · 分屏视图） | 浅色模式（`paper` · English · 分屏视图） |
|---|---|
| ![深色英文](docs/kanban-dark-en.png) | ![浅色英文](docs/kanban-light-en.png) |

<details>
<summary><strong>更多视图：全高中文看板 · 归档浏览 · Settings › Look · 快捷键面板</strong></summary>

<br />

**全高看板视图（深色 `graphite` · 简体中文）**

![深色中文全高看板](docs/kanban-dark-zh.png)

**归档浏览与恢复（深色 `graphite` · English）**

![归档浏览器](docs/kanban-archive-dark.png)

**6 项原生 `Settings › Look` 选项（深色 `graphite` · English · Herdr `0.1.21`）**

![Settings Look 选项](docs/kanban-settings-look.png)

**键盘快捷键面板（浅色 `paper` · 简体中文）**

![键盘快捷键](docs/kanban-shortcuts-zh.png)

</details>

---

## 安全边界

每次推送与 PR 均由 [`.github/workflows/test.yml`](.github/workflows/test.yml) 自动校验：

| 安全边界 | 保障方式 |
|---|---|
| **零网络请求** | CI 静态扫描禁止 `mods/kanban/*.js` 出现 `fetch(` 与 `WebSocket`，零遥测。 |
| **零外部命令执行** | CI 静态扫描禁止 `mods/kanban/*.js` 调用 `exec(` 与 `hc(`。 |
| **零第三方依赖** | 纯 ES 模块，仅依赖 Herdr 内置 `gpui-kit`、`gpui-base`、`herdr`。 |
| **本地纯 JSON 原子存储** | 通过带 CAS 校验的 `readTextFile` / `writeTextFile` 写入 `~/.config/herdr-app/kanban-tasks.json`，文件损坏时跳过写入以保护数据。 |
| **人工主导验收** | Agent 的 OSC 7501 `done` 仅显示为 **回合结束**（「进行中」提供一键「送审」，「待评审」提供一键「完成」），绝不自动标记为 **已完成**。 |

---

## 安装方式

> 需先安装 **Herdr Desktop**（已在 `herdr-app 0.1.21` + `herdr-core`（`hc 0.1.23`）实测通过）。

### 一键复制给 AI 自动安装

直接复制以下提示词发给 **Claude Code / Codex CLI / Antigravity / Cursor / Qoder CLI**，即可自动完成安装、校验并保护你现有的 Herdr 配置：

```text
请帮我把 YOIMIYA66/herdr-kanban 安装到本机的 Herdr Desktop 并完成校验：

1. 检查本机已安装 Herdr Desktop（确认 `herdr-app --version`，预期为 herdr-app 0.1.21 与 hc 0.1.23，并确认 `~/.config/herdr-app/` 或 `$HERDR_APP_HOME` 路径）。
2. 克隆 `https://github.com/YOIMIYA66/herdr-kanban.git` 到本地目录。
3. 按系统运行官方安装脚本：
   - Windows：`pwsh -NoProfile -File .\scripts\install.ps1`
   - macOS / Linux：`sh ./scripts/install.sh`
4. 运行校验：`herdr-app check ~/.config/herdr-app/mods/kanban`（可选同时运行 `node scripts/verify.mjs` 跑全套校验与单测）。
5. 安全边界：不要覆盖现有的 `~/.config/herdr-app/keys.json` 或 `kanban-tasks.json`；如建议补充快捷键（`ctrl-shift-l`、`alt-n`、`alt-f`、`alt-d`），请先征得我确认再改 `keys.json`。
6. 校验通过后，提醒我在 Herdr Desktop 的 Settings -> Look 或命令面板（`Ctrl+Shift+P` / `Cmd+Shift+P`）切换到 `kanban` 布局。
```

### Windows（PowerShell 7+）

```powershell
git clone https://github.com/YOIMIYA66/herdr-kanban.git
cd herdr-kanban
pwsh -NoProfile -File .\scripts\install.ps1
```

### macOS / Linux

```sh
git clone https://github.com/YOIMIYA66/herdr-kanban.git
cd herdr-kanban
sh ./scripts/install.sh
```

两个安装脚本都会先把已有的 `kanban` 布局/Mod 备份到 `~/.config/herdr-app/backups/` 再复制，绝不改动 `keys.json`，并在 `herdr-app` 位于 `PATH` 时自动运行 `herdr-app check`。

<details>
<summary><strong>手动安装</strong></summary>

复制到 `~/.config/herdr-app/`（或 `$HERDR_APP_HOME`）：

- `layouts/kanban.json` → `~/.config/herdr-app/layouts/kanban.json`
- `mods/kanban/` → `~/.config/herdr-app/mods/kanban/`

安装后校验：

```sh
herdr-app check ~/.config/herdr-app/mods/kanban
```

</details>

在 Herdr 中打开 **Settings → Look** 选择 `kanban`（或通过命令面板 `Ctrl+Shift+P` / `Cmd+Shift+P` 切换）。

---

## 命令面板

本 Mod 共注册 15 条命令，全部显示在 Herdr 命令面板的 **Kanban** 分组下，定义见 [`mods/kanban/mod.json`](mods/kanban/mod.json)：

| Mod 命令 | 面板标题 | 说明 |
|---|---|---|
| `kanban.new` | Kanban: New Task | 打开「新建任务」弹窗 |
| `kanban.ai_plan` | Kanban: AI Plan &amp; Organize | 打开「AI 规划与整理」弹窗 |
| `kanban.search` | Kanban: Search Tasks | 聚焦顶栏任务搜索框 |
| `kanban.spaces` | Kanban: Switch Space | 打开锚定式空间切换器 |
| `kanban.toggle_changes` | Kanban: Toggle Changes Diff | 显示或隐藏停靠栏中的 `变更` Diff 抽栏 |
| `kanban.toggle_files` | Kanban: Toggle Files Panel | 显示或隐藏停靠栏中的 `文件` 抽栏 |
| `kanban.shortcuts` | Kanban: Keyboard Shortcuts | 打开 `?` 快捷键面板 |
| `kanban.toggle_dock` | Kanban: Board / Split / Terminal | 在「看板专注」与上次展开模式间切换 |
| `kanban.toggle_density` | Kanban: Toggle Card Density | 在「标准」与「紧凑」卡片密度间切换 |
| `kanban.select_mode` | Kanban: Toggle Multi-Select | 切换看板批量多选模式 |
| `kanban.archive` | Kanban: Browse Archived Tasks | 打开归档浏览器 |
| `kanban.undo` | Kanban: Undo Last Change | 撤销上一次看板改动（最多 10 步） |
| `kanban.redo` | Kanban: Redo Last Change | 重做上一次撤销的看板改动（最多 10 步） |
| `kanban.lang` | Kanban: Switch Language (EN/中文) | 切换 简体中文 / English |
| `kanban.export_markdown` | Kanban: Export Board as Markdown | 将当前看板视图复制为 Markdown |

### 可选快捷键配置

安装脚本不会改动你现有的 `keys.json`。如需快捷键，可按需添加到 `~/.config/herdr-app/keys.json`：

```json
{
  "layout:main": {
    "ctrl-shift-l": "layout.switch:kanban"
  },
  "layout:kanban": {
    "ctrl-shift-l": "layout.switch:main",
    "alt-n": "kanban:new",
    "alt-f": "kanban:search",
    "alt-d": "kanban:toggle_dock"
  }
}
```

上表中其余 `kanban:*` 命令均可按同样方式绑定。

---

## 键盘快捷键

在看板上按 `?` 即可打开内置快捷键面板。完整说明见 [`RECIPE.zh-CN.md`](RECIPE.zh-CN.md)。

| 按键 | 操作 |
|---|---|
| `↑ ↓ ← →` / `h j k l` | 选择卡片（二维移动） |
| `Shift + ← / →` | 跨阶段移动卡片（支持多选） |
| `Alt + ↑ / ↓` | 在列内上下调整卡片顺序（也支持 `Alt + j / k`） |
| `Shift + ↑ / ↓` | 上下连选多张卡片（也支持 `Shift + j / k`） |
| `x` | 勾选/取消多选当前卡片 |
| `Ctrl/⌘ + A` | 全选当前可见卡片 |
| `Del / ⌫` | 删除已选卡片（二次确认） |
| `Enter` | 启动 / 聚焦所选卡片 |
| `Space` | 快速查看所选卡片 |
| `p` | 速览待确认终端 |
| `e` | 编辑卡片 |
| 右键 | 卡片菜单 |
| `n` | 在「待办」快速添加（支持 `#标签`、`!high`/`!med`/`!low`） |
| `a` | AI 规划与整理 |
| `/` | 搜索（支持 `#标签`） |
| `1 / 2 / 3` | 看板 / 分屏 / 终端 |
| `c` | 标准 / 紧凑密度 |
| `Ctrl/⌘ + Z` | 撤销上次改动（最多 10 步） |
| `Ctrl/⌘ + Shift + Z` | 重做上次改动（也支持 `Ctrl + Y`） |
| `Ctrl/⌘ + Shift + C` | 导出当前视图为 Markdown |
| `Ctrl/⌘ + Enter` | 保存 / 启动当前弹窗 |
| `?` | 打开快捷键面板 |
| `Esc` | 清除选择 / 关闭 |

---

## Settings › Look 选项

布局自带 6 项原生选项，可直接在 **Settings › Look** 中实时调整，无需手改 JSON：

| 选项 | 可选值（默认项在前） | 作用 |
|---|---|---|
| **窗格间距**（Pane gaps） | `Seamless` · `4` · `8` · `12` | 在一体融合终端面板与浮动圆角卡片之间切换。 |
| **非活动窗格淡化**（Inactive pane fade） | `Subtle` · `Off` | 柔和压暗未聚焦的分屏窗格，让当前 Agent 更突出。 |
| **空间标记**（Space marks） | `Color` · `Letter` | 用状态色点或字母 / Emoji 标记空间。 |
| **卡片密度**（Card density） | `Comfortable` · `Compact` | 看板卡片的默认纵向密度。 |
| **动效**（Motion） | `Smooth` · `Reduced` | 使用平滑的原生 GPUI 弹性动效与轻微提示脉冲，或瞬时切换。 |
| **阻塞卡片预览**（Blocked card preview） | `On` · `Off` | 在已关联终端的阻塞卡片上直接显示最新一行终端输出。 |

---

## 仓库结构

```text
herdr-kanban/
├── README.md                    # 英文 README
├── README.zh-CN.md              # 简体中文 README
├── RECIPE.md                    # Herdr 画廊配方说明（English）
├── RECIPE.zh-CN.md              # Herdr 画廊配方说明（简体中文）
├── CHANGELOG.md                 # 版本更新日志（Keep a Changelog）
├── CONTRIBUTING.md              # 开发环境、工程红线与 PR 检查清单
├── preview.png                  # Herdr 官方画廊封面截图
├── docs/                        # 已脱敏的界面截图（深/浅色，EN / 中文）
├── layouts/kanban.json          # 纯原生布局（顶栏 + 看板 + 融合终端面板）及 6 项 Look 选项
├── mods/kanban/
│   ├── main.js                  # Kanban 视图生命周期、持久化同步、撤销栈、快速录入与 role 路由分发
│   ├── actions.js               # 归档、示例任务、任务/终端启动、评审交接、Worktree、编辑器与右键菜单动作
│   ├── batch.js                 # 多选状态、按列优先级排序、批量动作与看板键盘控制器
│   ├── board.js                 # 四列看板画布、列头、内联快速录入与欢迎/空态视图
│   ├── board-bars.js            # 统一标签筛选栏、筛选状态条、未绑定 Agent 条、示例清理条、批量操作栏与撤销条
│   ├── card.js                  # 任务卡片渲染（优先级、标签、实时状态、耗时、阻塞预览与拖拽交互）
│   ├── ui.js                    # 共享状态键、Herdr 运行时辅助函数与实体质感 GPUI 基础组件
│   ├── chrome.js                # 顶栏、空间切换下拉、可滚动停靠栏启动菜单、融合终端停靠栏与窗格头视图
│   ├── editor.js                # 任务编辑弹窗与 AI 规划与整理弹窗视图
│   ├── overlays.js              # 卡片右键菜单、归档浏览、评审交接、快速查看与快捷键面板
│   ├── store.js                 # 纯业务逻辑（数据规范化、子步骤清单、任务模板、Markdown 导出、标签、多词搜索、批量操作、DAG、撤销栈与 AI 提示词）
│   ├── layout-math.js           # 零导入纯几何、弹簧滚动物理、色彩/缎面材质数学与字素工具
│   ├── i18n.js                  # 中英双语词典
│   ├── mod.json                 # Mod 配置清单（15 条命令面板命令）
│   ├── arrow-down-wide-narrow.svg # 纯单色排序图标（列头按优先级排序）
│   ├── sparkle.svg              # 纯单色四角星芒图标（AI 规划与整理入口）
│   ├── chevron-up.svg           # 纯单色上箭头图标（空间切换器展开态）
│   └── preview.svg              # Settings -> Look 预览缩略图
├── scripts/                     # 安全安装/卸载脚本与统一 verify.mjs 门禁
├── tests/                       # 205 项零依赖 Node.js 单元测试（store、batch-tags、renderers、controller、helpers）
└── .github/                     # CI 工作流、Issue 表单与 PR 模板
```

---

## 卸载与本地校验

### 卸载

默认保留你的 `kanban-tasks.json` 任务记录：

```powershell
# Windows（加 -RemoveData 一并删除 kanban-tasks.json）
pwsh -NoProfile -File .\scripts\uninstall.ps1
```

```sh
# macOS / Linux（加 --remove-data 一并删除 kanban-tasks.json）
sh ./scripts/uninstall.sh
```

### 本地校验

```sh
node scripts/verify.mjs              # 与 CI 完全一致（单测、JSON、安全、#hex、SVG、安装清单对齐、文档链接）
node scripts/verify.mjs --with-herdr # 额外执行 herdr-app check ./mods/kanban
```

---

## 开源协议

[MIT](LICENSE)
