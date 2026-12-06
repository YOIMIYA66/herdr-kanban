<div align="center">

<img src="docs/icon.svg" alt="Herdr Kanban" width="80" height="80" />

# Herdr Kanban

**为 [Herdr Desktop](https://herdr.dev) 打造的纯原生 GPUI 任务看板与堆叠式实时终端停靠栏。**

面向多 Agent 编程工作流——实体层级深/浅双主题、无磨砂玻璃、零网络请求、零外部命令执行、零第三方依赖。

[![CI](https://img.shields.io/github/actions/workflow/status/YOIMIYA66/herdr-kanban/test.yml?branch=main&style=flat-square&label=CI&color=2ea043)](https://github.com/YOIMIYA66/herdr-kanban/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-3b82f6?style=flat-square)](LICENSE)
[![Herdr Mod](https://img.shields.io/badge/Herdr-Native%20GPUI-1f232b?style=flat-square)](https://herdr.dev)
[![Zero Network & Exec](https://img.shields.io/badge/安全边界-零网络%20%C2%B7%20零%20Exec-1f232b?style=flat-square)](#安全底线)

[English](README.md) · **简体中文**

[为什么做这个](#为什么做-herdr-kanban) · [核心特性](#核心特性) · [界面预览](#界面预览) · [安全底线](#安全底线) · [安装方式](#安装方式) · [快捷键](#可选快捷键配置) · [配方说明](RECIPE.zh-CN.md)

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/kanban-dark-zh.png" />
  <source media="(prefers-color-scheme: light)" srcset="docs/kanban-light-en.png" />
  <img src="docs/kanban-dark-zh.png" alt="Herdr Kanban 四列任务看板与底部终端停靠栏" width="100%" />
</picture>

<sub>自动跟随你的 GitHub 深色 / 浅色模式切换预览图。</sub>

</div>

<br />

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>持久化任务流 + DAG 依赖防环</strong><br />
      任务独立于 Agent 进程持久保存在 <code>待办 → 进行中 → 待评审 → 已完成</code>，内置依赖阻塞校验与跨列 / 同列拖拽排序。
    </td>
    <td width="50%" valign="top">
      <strong>CI 自动守门：零网络 · 零 <code>exec</code></strong><br />
      无 <code>fetch</code>、无 <code>WebSocket</code>、无 <code>exec</code>/<code>hc</code>、无第三方依赖，仅本地 JSON 原子读写，每次提交均由 GitHub Actions CI 静态守门。
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>堆叠停靠栏 + 终端生命周期闭环</strong><br />
      实时终端计数、内联 <code>×</code> 关闭、分屏与 38px 折叠；删除/归档自动安全清理关联终端，并诚实区分「回合结束」与「已完成」。
    </td>
    <td width="50%" valign="top">
      <strong>零配置多 Agent 与双语实体美学</strong><br />
      通过 <code>knownAgents()</code> 自动发现全部已装 Agent + 终端 Shell，单份代码 <code>EN / 简体中文</code> 实时切换，无磨砂实体层级深/浅双主题。
    </td>
  </tr>
</table>

---

## 为什么做 Herdr Kanban？

在 Herdr 生态中，看板类布局天然分为三种设计流派——**实时状态型看板**、**重型 PR/CI 编排器** 与 **纯原生持久化任务看板**。**Herdr Kanban** 专注打磨第三类定位：

| 对比维度 | 实时状态型看板<br /><sub>Agent Status Boards</sub> | 重型 PR/CI 编排器<br /><sub>GitHub Orchestrators</sub> | **Herdr Kanban**<br /><sub>纯原生任务看板</sub> |
|---|---|---|---|
| **核心定位** | 监控运行中的 Agent，进程结束卡片即消失 | 围绕 GitHub PR / CI 流水线编排 | **真正的持久化任务流**（`待办 → 进行中 → 待评审 → 已完成`）+ **DAG 依赖防环/阻塞** + **跨列/同列拖拽** |
| **安全与依赖边界** | 较轻量，部分耦合多 Mod 套件 | 常需调用 `exec("gh")`、网络 API 或特定规范 | **CI 自动守门**：零网络、零 `exec`/`hc`、零第三方依赖、纯本地 JSON |
| **终端生命周期** | 多为单向聚焦切换 | 与特定 Worktree / PR 流程绑定 | **可堆叠/可关闭/可折叠停靠栏** + **删除/归档自动清理关联终端**（不误关单标签空间）+ **回合结束 ≠ 已完成** |
| **开箱通用与体验** | 多以英文为主 | 配置门槛相对较高 | **零配置 `knownAgents()` 自动发现全 Agent** + **单份代码 `EN / 简体中文`** + **实心层级深/浅双主题（无磨砂）** + **内置单元测试** |

> [!TIP]
> 如果你想要一个**任务持久不丢、终端不留残渣、零联网零外部命令、装上就能驱动本机任意 Agent** 的原生看板，**Herdr Kanban** 正是为此而做。

---

## 核心特性

### 规范化工作流与依赖约束
- **清晰四列状态机 + 内联极速录入**：`待办` → `进行中` → `待评审` → `已完成`。点 `待办` 列头 `+` 原地展开单行录入框（回车连续建卡、`square-pen` 可带草稿转完整编辑器）；`已完成` 支持二次确认 **归档已完成**。
- **跨列 + 同列拖拽**：支持卡片跨列与同列重排，具备即时 `.active` 按压反馈、`.cursor_grab` 拖拽手势与静音图标按钮。
- **DAG 前置依赖防环**：自动拦截直接或传递环依赖，外部/AI 改写文件重载时自动破环清洗；前置未到 `已完成` 前禁止启动或拖入 `进行中`。

### 纯原生「AI 规划与整理」与实时文件同步
- **AI 规划与整理（顶栏 `✦` 按钮 / `kanban:ai_plan`）**：内置三种模式——**拆解需求**（把想法/笔记生成带优先级和 DAG 依赖的待办卡片）、**整理看板**（去重、打磨标题、平衡优先级与排序）、**扫描项目**（让 Agent 读取当前项目代码与 git 状态梳理待办），直接调度本机已装 Agent 在底部停靠栏透明执行，零网络、零 `exec`、零额外 API Key。
- **原生 `watchFolder` 热更新与一键撤销**：任何终端里的 Agent 或外部编辑器保存 `kanban-tasks.json` 后看板自动热刷新，损坏 JSON 绝不覆盖原文件，并在底边零位移弹出内存级 **撤销** 条。

### 零配置多 Agent 发现与三源实时状态
- **自动发现本机 Agent**：调用 Herdr 原生 `knownAgents()` API，自动识别所有已安装 Agent（`Claude Code`、`Codex`、`Copilot`、`Qoder`、`Kiro` 及你在 `programs.json` 中配置的自定义角色），并内置普通 `终端 Shell`。
- **提示词或纯交互启动**：填写「提示词 / 备注」后点 **启动** 会将其作为首条指令发送；留空则仅交互式打开，不会自动消耗额度。
- **多阶段换角色重跑**：在编辑弹窗点 **解绑终端**，即可让同一张任务按阶段切换不同角色继续执行（如 Plan → Dev → Review）。
- **三源实时状态 + 实时耗时 + 阻塞 `速览`**：联合 `agents()`、`panes()`、`terminals()` 呈现实时状态并附带原生 `TabInfo.working_since` / `changed_at` 耗时（窗口隐藏时自动休眠计时器）；阻塞态（`待你确认`）额外给出原生 **速览**（`run("terminal.peek")`）按钮，无需离开看板即可回复 Agent。

### 堆叠式终端停靠栏与生命周期联动
- **三态工作区布局 + 卡片双密度**：停靠栏右侧集中提供 **看板 / 分屏 / 终端** 三态切换（`54px` 收起 / `58:42` / `28:72`）与 **标准 / 紧凑** 卡片密度开关（15+ 卡片高密度浏览，同时始终保留红色依赖阻塞警告），保持顶栏清爽不拥挤。
- **堆叠标签与任务 ↔ 终端生命周期清理**：
  - 常驻终端计数、横向堆叠标签与内联 `×` 关闭、右侧分屏、窗格放大/关闭。
  - 删除含运行中终端的任务时二次确认 **删除并关终端**，自动保活单标签空间；归档已完成自动清理残留终端，`已完成` 残留终端提供一键 **关终端**。

### 原生跨平台细节
- **实体层级设计**：同心圆角（列 `14px` / 卡片 `10px`）、iOS 风格实体分段控制器、按压瞬时反馈、无磨砂玻璃，全部通过 `theme()` 语义色自动适配 Herdr 深/浅双主题。
- **单套代码双语切换**：顶栏一键 `EN / 中` 实时切换，偏好持久保存在 `shared("kanban.lang")`。
- **空间快切、实时搜索与远程机器角标**：左上角下拉切换空间或打开目录，支持实时组合筛选；仅在存在远程机器空间时按需展示极低噪 `space.machine` 角标，单机用户零视觉干扰。
- **macOS 适配**：`titlebar: "none"` 模式下自动按缩放比例预留左上角交通灯安全区。

---

## 界面预览

| 深色模式（`graphite` · English） | 浅色模式（`paper` · English） |
|---|---|
| ![深色英文](docs/kanban-dark-en.png) | ![浅色英文](docs/kanban-light-en.png) |

<details>
<summary><strong>深色中文 · 折叠终端停靠栏（全高看板模式）</strong></summary>

<br />

![深色中文折叠停靠栏](docs/kanban-dark-zh.png)

</details>

---

## 安全底线

每次推送与 PR 均由 [`.github/workflows/test.yml`](.github/workflows/test.yml) 自动校验：

| 安全边界 | 保障方式 |
|---|---|
| **零网络请求** | CI 静态扫描禁止 `mods/kanban/*.js` 出现 `fetch(` 与 `WebSocket`，零遥测。 |
| **零外部命令执行** | CI 静态扫描禁止 `mods/kanban/*.js` 调用 `exec(` 与 `hc(`。 |
| **零第三方依赖** | 纯 ES 模块，仅依赖 Herdr 内置 `gpui-kit`、`gpui-base`、`herdr`。 |
| **本地纯 JSON 原子存储** | 通过带 CAS 校验的 `readTextFile` / `writeTextFile` 写入 `~/.config/herdr-app/kanban-tasks.json`，文件损坏时跳过写入以保护数据。 |
| **人工主导验收** | Agent 的 OSC 7501 `done` 仅显示为 **回合结束**（并提示快捷「送审」），绝不自动标记为 **已完成**。 |

---

## 安装方式

> 需先安装 **Herdr Desktop**（已在 `herdr-app 0.1.18` + `herdr-core 0.1.23` 实测通过）。

### 一键复制给 AI 自动安装

直接复制以下提示词发给 **Claude Code / Codex CLI / Antigravity / Cursor / Qoder CLI**，即可自动完成安装、校验并保护你现有的 Herdr 配置：

```text
请帮我把 YOIMIYA66/herdr-kanban 安装到本机的 Herdr Desktop 并完成校验：

1. 检查本机已安装 Herdr Desktop（确认 `herdr-app --version` 及 `~/.config/herdr-app/` 或 `$HERDR_APP_HOME` 路径）。
2. 克隆 `https://github.com/YOIMIYA66/herdr-kanban.git` 到本地目录。
3. 按系统运行官方安装脚本：
   - Windows：`pwsh -NoProfile -File .\scripts\install.ps1`
   - macOS / Linux：`sh ./scripts/install.sh`
4. 运行校验：`herdr-app check ~/.config/herdr-app/mods/kanban`（可选同时运行 `node --test tests/store.test.mjs` 跑本地单测）。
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

## 可选快捷键配置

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

| Mod 命令 | 说明 |
|---|---|
| `kanban.new` | 打开「新建任务」弹窗 |
| `kanban.ai_plan` | 打开「AI 规划与整理」弹窗 |
| `kanban.search` | 聚焦顶栏任务搜索框 |
| `kanban.toggle_dock` | 在「看板专注」与上次展开模式间切换 |
| `kanban.lang` | 切换 简体中文 / English |

---

## 仓库结构

```text
herdr-kanban/
├── RECIPE.md                    # Herdr 官方画廊配方说明（English）
├── RECIPE.zh-CN.md              # Herdr 画廊配方说明（简体中文）
├── preview.png                  # Herdr 官方画廊封面截图
├── layouts/kanban.json          # 纯原生三段式布局（顶栏 + 四列看板 + 底部终端停靠栏）
├── mods/kanban/
│   ├── main.js                  # GPUI 视图（顶栏、看板、编辑弹窗、AI 规划器、空间快切、停靠栏、窗格头）
│   ├── store.js                 # 纯业务逻辑（数据规范化、外部依赖自动破环、差异统计、耗时与 AI 提示词）
│   ├── i18n.js                  # 中英双语词典
│   ├── mod.json                 # Mod 配置清单
│   ├── sparkle.svg              # 纯单色四角星芒图标（AI 规划与整理入口）
│   └── preview.svg              # Settings -> Look 预览缩略图
├── scripts/                     # 安全安装与卸载脚本（Windows / POSIX）
├── tests/store.test.mjs         # 零依赖 Node.js 单元测试
└── .github/workflows/test.yml   # 单元测试 + 安全红线自动守门 CI
```

---

## 卸载与本地开发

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
node --test tests/store.test.mjs
herdr-app check ./mods/kanban
```

---

## 开源协议

[MIT](LICENSE)
