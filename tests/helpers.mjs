import { registerHooks } from "node:module";

export function createMockTheme() {
  return {
    background: "bg",
    canvas: "canvas",
    chrome: "chrome",
    surface: "surface",
    raised: "raised",
    popover: "popover",
    border: "border",
    input: "input",
    hover: "hover",
    selected: "selected",
    foreground: "fg",
    muted: "muted",
    dim: "dim",
    accent: "accent",
    solid: "solid",
    solid_foreground: "sfg",
    working: "working",
    blocked: "blocked",
    idle: "idle",
    ansi2: "ansi2",
  };
}

export function createMockCx() {
  return {
    notify: () => {},
    spawn: () => {},
    stop_propagation: () => {},
    timer: { after: () => ({ cancel() {} }) },
  };
}

export async function loadKanbanModule(runtimeKey) {
  const dataUrl = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
  const herdrExports = [
    "agents", "spaces", "panes", "terminals", "focused", "props", "run", "theme", "window", "layout",
    "settings", "keys", "knownAgents", "openOverlay", "closeOverlay", "pickFolder", "pickFiles", "setAgentOrder", "appHome",
    "readTextFile", "writeTextFile", "shared", "setShared", "checking", "notify", "nextCommand", "watchFolder",
    "setBadge", "setWindowTitle", "layoutOptions", "home", "terminalRows", "updates",
  ];
  const herdrSource = `
    const runtime = () => globalThis.${runtimeKey};
    ${herdrExports.map((name) => `export const ${name} = (...args) => runtime().${name}(...args);`).join("\n")}
  `;
  const gpuiElementSource = `
    const createElement = () => {
      const element = new Proxy({}, { get: () => () => element });
      return element;
    };
  `;
  const moduleUrls = new Map([
    ["herdr", dataUrl(herdrSource)],
    ["gpui-kit", dataUrl(`${gpuiElementSource} export class View {}; export const div = createElement; export const svg = createElement; export const image = createElement;`)],
    ["gpui-base", dataUrl(`${gpuiElementSource} const createTextState = (opts = {}) => { let v = String(opts?.value ?? ""); const listeners = new Map(); return { value: () => v, set_value: (n) => { v = String(n ?? ""); }, focus: () => {}, on: (ev, fn) => { listeners.set(ev, fn); }, emit: (ev, payload, cx) => listeners.get(ev)?.(payload, cx), release: () => {} }; }; export const h_flex = createElement; export const v_flex = createElement; export class InputState { static new(opts) { return createTextState(opts); } }; export const Input = { new: createElement }; export class TextareaState { static new(opts) { return createTextState(opts); } }; export const Textarea = { new: createElement }; export class ScrollHandle { static new() { return { scroll_to_item: () => {}, release: () => {} }; } }; export const Scrollbar = { new: createElement, vertical: createElement, horizontal: createElement }; export const TextView = { new: createElement, markdown: createElement };`)],
  ]);
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const url = moduleUrls.get(specifier);
      if (url) return { url, shortCircuit: true };
      if (specifier.startsWith("./") && specifier.endsWith(".js") && context.parentURL?.includes("/mods/kanban/")) {
        const resolved = new URL(specifier, context.parentURL);
        resolved.search = runtimeKey;
        return { url: resolved.href, shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
  });

  try {
    const { default: Kanban } = await import(`../mods/kanban/main.js?${runtimeKey}`);
    return {
      Kanban,
      importModule: (name) => import(`../mods/kanban/${name}.js?${runtimeKey}`),
      deregister: () => hooks.deregister(),
    };
  } catch (error) {
    hooks.deregister();
    throw error;
  }
}
