<div align="center">

<img src="docs/icon.svg" alt="Herdr Kanban" width="56" height="56" />

# Herdr Kanban

**为 [Herdr Desktop](https://herdr.dev) 打造的纯原生 GPUI 任务看板与堆叠式实时终端停靠栏。**

面向多 Agent 编程工作流——实体层级深/浅双主题、无磨砂玻璃、零网络请求、零外部命令执行、零第三方依赖。

[![CI](https://img.shields.io/github/actions/workflow/status/YOIMIYA66/herdr-kanban/test.yml?branch=main&style=flat-square&label=CI&color=2ea043)](https://github.com/YOIMIYA66/herdr-kanban/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-3b82f6?style=flat-square)](LICENSE)
[![Herdr Mod](https://img.shields.io/badge/Herdr-Native%20GPUI-1f232b?style=flat-square)](https://herdr.dev)
[![Zero Network & Exec](https://img.shields.io/badge/安全边界-零网络%20%C2%B7%20零%20Exec-1f232b?style=flat-square)](#安全底线)

[English](README.md) · **简体中文**

[为什么做这个](#为什么做-herdr-kanban) · [核心特性](#核心特性) · [界面预览](#界面预览) · [安全底线](#安全底线) · [安装方式](#安装方式) · [快捷键](#可选快捷键配置)

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/kanban-dark-zh.png" />
  <source media="(prefers-color-scheme: light)" srcset="docs/kanban-light-en.png" />
  <img src="docs/kanban-dark-zh.png" alt="Herdr Kanban 四列任务看板与底部终端停靠栏" width="100%" />
</picture>

<sub>自动跟随你的 GitHub 深色 / 浅色模式切换预览图。</sub>

</div>

---

## 为什么做 Herdr Kanban？

Herdr 官方自带的 `board` 布局侧重于监控运行中 Agent 的实时状态，而重型 Web 编排面板往往需要额外启动本地服务、WebView 或后台守护进程。**Herdr Kanban** 用一套极简可审计的纯原生布局补齐这一空位：

| 能力对比 | 官方 `board` | 重型 Web 编排器 | **Herdr Kanban** |
|---|:---:|:---:|:---:|
| 原生 GPUI 渲染（无 WebView / Electron） | 支持 | 不支持 | **支持** |
| 持久化四列任务流转与 DAG 依赖防环 | 不支持 | 支持 | **支持** |
| 跨列拖拽流转 + 同列拖拽排序 | 不支持 | 支持 | **支持** |
| 可堆叠、可关闭、可折叠底部终端停靠栏 | 不支持 | 视项目而定 | **支持** |
| 零网络、零 `exec`/`hc`、零额外监听端口 | 支持 | 不支持 | **支持** |
| 内置 简体中文 / English 实时切换 | 不支持 | 视项目而定 | **支持** |

---

## 核心特性

### 规范化工作流与依赖约束
- **清晰四列状态机**：`待办` → `进行中` → `待评审` → `已完成`。新建任务统一进入 `待办`；`已完成` 呈清爽归档态，支持二次确认 **归档已完成**（历史保留在 `kanban-tasks.json` 中）。
- **跨列 + 同列拖拽**：支持卡片跨列拖拽，也支持在同一列内拖放到另一张卡片上方调整顺序，同时提供轻量静音图标按钮。
- **DAG 前置依赖防环**：自动拦截直接或传递环依赖；前置任务未移至 `已完成` 前，禁止直接启动或拖入 `进行中` 并给出明确提示。

### 零配置多 Agent 发现与三源实时状态
- **自动发现本机 Agent**：调用 Herdr 原生 `knownAgents()` API，自动识别所有已安装 Agent（`Claude Code`、`Codex`、`Copilot`、`Qoder`、`Kiro` 及你在 `programs.json` 中配置的自定义角色），并内置普通 `终端 Shell`。
- **提示词或纯交互启动**：填写「提示词 / 备注」后点 **启动** 会将其作为首条指令发送；留空则仅交互式打开，不会自动消耗额度。
- **多阶段换角色重跑**：在编辑弹窗点 **解绑终端**，即可让同一张任务按阶段切换不同角色继续执行（如 Plan → Dev → Review）。
- **三源实时状态映射**：联合 `agents()`、`panes()`、`terminals()` 实时呈现 `待你确认`、`执行中`、`回合结束`、`空闲就绪`、`启动中` 或实际运行的程序名，并按 `spaceId` 隔离匹配，防止多项目任务号串台。

### 堆叠式终端停靠栏与生命周期联动
- **可堆叠、可关闭、可折叠停靠栏**：常驻显示运行终端总数（`N 运行中` / `当前 X · 全部 Y`）及紧急状态色点；横向堆叠展示当前空间终端标签（支持内联 `×` 直接关闭）、支持右侧分屏、窗格放大/关闭，以及一键收起为 `38px` 精简底条（约 90% 画面留给看板）。
- **任务 ↔ 终端生命周期清理**：
  - 删除含运行中终端的任务时，二次确认明确提示 **删除并关终端**，自动安全关闭关联终端标签（若为该空间最后一个标签会自动保留空白标签，不会误关整个工作空间）。
  - 归档已完成任务时自动清理残留终端；`已完成` 卡片若仍有关联终端未关，会给出 `终端未关` 警告与一键 **关终端** 按钮。

### 原生跨平台细节
- **实体层级设计**：同心圆角（列 `14px` / 卡片 `10px`）、iOS 风格实体分段控制器、无磨砂玻璃，全部通过 `theme()` 语义色自动适配 Herdr 深/浅双主题。
- **单套代码双语切换**：顶栏一键 `EN / 中` 实时切换，偏好持久保存在 `shared("kanban.lang")`。
- **空间快切与实时搜索**：左上角下拉即可切换空间或打开项目目录；支持按关键词、空间范围、优先级实时组合筛选。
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
| `kanban.search` | 聚焦顶栏任务搜索框 |
| `kanban.toggle_dock` | 收起 / 展开底部实时终端停靠栏 |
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
│   ├── main.js                  # GPUI 视图（顶栏、看板、编辑弹窗、空间快切、停靠栏、窗格头）
│   ├── store.js                 # 纯业务逻辑（数据规范化、DAG 防环、移列排序、筛选与归档）
│   ├── i18n.js                  # 中英双语词典
│   ├── mod.json                 # Mod 配置清单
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
