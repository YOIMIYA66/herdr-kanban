# Herdr Kanban

[English](README.md) · [简体中文](README.zh-CN.md)

为 [Herdr Desktop](https://herdr.dev) 打造的**纯原生 GPUI 任务看板布局与 Mod**——配备可堆叠、可关闭、可折叠的底部实时终端停靠栏，内置**中英双语实时切换**，并自动发现本机已安装的全部 AI 编程 Agent。

采用实体层级深/浅色视觉设计（无磨砂玻璃、无 WebView、无独立后台进程），严格坚守本地安全边界。

![Herdr Kanban — 深色中文（折叠终端停靠栏）](docs/kanban-dark-zh.png)

<details>
<summary>查看深色英文与浅色主题实拍截图</summary>

![Herdr Kanban — 深色英文](docs/kanban-dark-en.png)

![Herdr Kanban — 浅色主题](docs/kanban-light-en.png)

</details>

---

## 安全与架构底线

本项目刻意保持极简、可审计的纯原生设计，严守以下四条边界：

- **零网络请求**：不包含任何 `fetch`、`WebSocket`、遥测或云端同步逻辑。
- **零外部命令执行**：`mods/kanban/` 内不调用任何 `exec()` 或 `hc()`。
- **零第三方依赖**：纯 ES 模块，仅使用 Herdr 内置 `gpui-kit`、`gpui-base` 与 `herdr` API。
- **本地纯 JSON 存储**：任务通过 `readTextFile` / `writeTextFile`（带 CAS 原子校验）保存在 `~/.config/herdr-app/kanban-tasks.json`。
- **状态诚实原则**：OSC 7501 的 `done` 明确显示为 **回合结束**（并提供快捷「送审」按钮），绝不会跳过人工确认自动将任务标记为 **已完成**。

---

## 核心特性

- **规范化四列流转**：`待办` → `进行中` → `待评审` → `已完成`
  - 新建任务统一进入 `待办`；`已完成` 列呈归档态，支持二次确认 **归档已完成**（历史保留在 JSON 中）。
  - 支持**跨列拖拽流转**与**同列上下拖拽排序**，同时保留轻量图标快捷移列。
- **前置依赖防环与阻塞**：
  - 编辑前置依赖时自动防止直接/传递环依赖。
  - 前置任务未进入 `已完成` 前，自动拦截启动或拖入 `进行中` 并给出明确提示。
- **零配置自动发现多 Agent**：
  - 调用 Herdr 原生 `knownAgents()`，自动识别本机已安装的所有 Agent（Claude Code、Codex、Copilot、Qoder、Kiro 以及你在 `programs.json` 中配置的自定义角色），并内置普通 `终端 Shell`。
  - 填写了「提示词 / 备注」时，点「启动」会自动作为首条任务指令发送；留空则仅交互式打开终端。
  - 编辑弹窗支持 **解绑终端**，方便同一任务按阶段切换不同角色重跑（例如 Plan → Dev → Review）。
- **三源实时状态追踪**：
  - 联合 `agents()`、`panes()`、`terminals()` 实时呈现 `待你确认`、`执行中`、`回合结束`、`空闲就绪`、`启动中` 或实际运行的程序名。
- **清晰的任务 ↔ 终端生命周期联动**：
  - 删除含运行中终端的任务时，二次确认提示 **删除并关终端**，自动关闭关联终端标签（若为该空间最后一个标签会自动保留空间）。
  - 归档已完成任务时自动清理残留终端；`已完成` 卡片若仍有关联终端未关，会给出 `终端未关` 提示与一键 **关终端** 按钮。
- **堆叠式、可关闭、可折叠实时终端停靠栏**：
  - 常驻显示运行中终端数量（`N 运行中` / `当前 X · 全部 Y`）及最高优先级状态色点。
  - 横向堆叠展示当前空间所有终端标签，每个标签支持悬停直接点 `×` 关闭；支持右侧分屏、窗格最大化/关闭，以及一键收起为 `38px` 精简底条。
- **跨平台与双主题自适应**：
  - 顶部一键 `中 / EN` 实时切换（持久化在 `shared("kanban.lang")`）。
  - 全部使用 `theme()` 语义色，自动适配深色与浅色主题，并内置 macOS 交通灯避让留白。
  - 左上角内置空间快捷切换下拉菜单，配合实时关键词搜索、空间范围与优先级分段筛选。

---

## 安装方式

> 需先安装 **Herdr Desktop**（已在 `herdr-app 0.1.18` + `herdr-core 0.1.23` 上实测验证）。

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

### 手动安装

将以下文件复制到 `~/.config/herdr-app/`（或 `$HERDR_APP_HOME`）：

- `layouts/kanban.json` → `~/.config/herdr-app/layouts/kanban.json`
- `mods/kanban/` → `~/.config/herdr-app/mods/kanban/`

校验安装：

```sh
herdr-app check ~/.config/herdr-app/mods/kanban
```

随后在 Herdr 中打开 **Settings → Look** 选择 `kanban`（或用命令面板切换）。

---

## 可选快捷键配置（`keys.json`）

安装脚本不会改写你的 `keys.json`。如需快捷键，可按需在 `~/.config/herdr-app/keys.json` 中添加：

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

支持的 Mod 命令：`kanban.new`、`kanban.search`、`kanban.toggle_dock`、`kanban.lang`。

---

## 卸载方式

- **Windows**：`pwsh -NoProfile -File .\scripts\uninstall.ps1`（加 `-RemoveData` 可一并删除 `kanban-tasks.json`）
- **macOS / Linux**：`sh ./scripts/uninstall.sh`（加 `--remove-data` 可一并删除 `kanban-tasks.json`）

---

## 本地测试

核心数据逻辑（`mods/kanban/store.js`）与双语词典（`mods/kanban/i18n.js`）零运行时依赖，可直接用 Node.js 运行单元测试：

```sh
node --test tests/store.test.mjs
herdr-app check ./mods/kanban
```

## 开源协议

[MIT](LICENSE)
