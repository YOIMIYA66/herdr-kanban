#!/usr/bin/env node
// Zero-dependency repository gate. Mirrors CI exactly:
//   node scripts/verify.mjs [--with-herdr]
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const failures = [];

const step = (title) => console.log(`\n== ${title} ==`);
const fail = (message) => {
  failures.push(message);
  console.error(`  FAIL ${message}`);
};
const readUtf8 = (p) => new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(p));
const listFiles = (dir, ext) =>
  readdirSync(path.join(repoRoot, dir))
    .filter((name) => name.endsWith(ext))
    .sort();

if (Number(process.versions.node.split(".")[0]) < 22) {
  console.error(`Node.js 22 or newer is required (found ${process.version}).`);
  process.exit(1);
}

step("1/8 Unit tests (tests/*.test.mjs)");
const testFiles = listFiles("tests", ".test.mjs").map((name) => `tests/${name}`);
if (testFiles.length === 0) {
  fail("no tests/*.test.mjs files found");
} else {
  try {
    execFileSync(process.execPath, ["--test", ...testFiles], {
      stdio: "inherit",
      cwd: repoRoot,
    });
    console.log("  ok");
  } catch {
    fail(`unit tests failed: node --test ${testFiles.join(" ")}`);
  }
}

step("2/8 Strict UTF-8 JSON (layouts/kanban.json, mods/kanban/mod.json)");
for (const file of ["layouts/kanban.json", "mods/kanban/mod.json"]) {
  const abs = path.join(repoRoot, file);
  if (!existsSync(abs)) {
    fail(`${file} is missing`);
    continue;
  }
  try {
    JSON.parse(readUtf8(abs));
    console.log(`  ok ${file}`);
  } catch (error) {
    fail(`${file} is not valid UTF-8 JSON: ${error.message}`);
  }
}

step("3/8 Security invariants (zero network, zero exec/hc in mods/kanban/*.js)");
const FORBIDDEN_CALLS = [
  { label: "fetch(", pattern: /\bfetch\s*\(/ },
  { label: "WebSocket", pattern: /\bWebSocket\b/ },
  { label: "exec(", pattern: /(^|[^.])\bexec\s*\(/ },
  { label: "hc(", pattern: /(^|[^.])\bhc\s*\(/ },
];
const securityFailures = failures.length;
for (const name of listFiles("mods/kanban", ".js")) {
  const file = `mods/kanban/${name}`;
  const lines = readUtf8(path.join(repoRoot, file)).split(/\r?\n/);
  lines.forEach((line, index) => {
    for (const { label, pattern } of FORBIDDEN_CALLS) {
      if (line.match(pattern)) {
        fail(`${file}:${index + 1} contains forbidden ${label}`);
      }
    }
  });
}
if (failures.length === securityFailures) console.log("  ok");

step("4/8 Theme token hygiene (no static #hex literals in mods/kanban/*.js)");
const STATIC_HEX = /["'`]#[0-9a-fA-F]{3,8}["'`]/g;
const hexFailures = failures.length;
for (const name of listFiles("mods/kanban", ".js")) {
  const file = `mods/kanban/${name}`;
  const lines = readUtf8(path.join(repoRoot, file)).split(/\r?\n/);
  lines.forEach((line, index) => {
    const hit = line.match(STATIC_HEX);
    if (hit) fail(`${file}:${index + 1} hardcodes color literal ${hit[0]}`);
  });
}
if (failures.length === hexFailures) console.log("  ok");

step("5/8 Custom monochrome icon SVG hygiene");
const ICON_SVGS = listFiles("mods/kanban", ".svg")
  .filter((name) => name !== "preview.svg")
  .map((name) => `mods/kanban/${name}`);
if (ICON_SVGS.length === 0) fail("no icon SVG files found in mods/kanban");
const ANY_HEX = /#[0-9a-fA-F]{3,8}/;
const ROOT_SVG = /^<svg\b[^>]*>[\s\S]*<\/svg>$/;
const stripProlog = (text) =>
  text
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<\?xml[\s\S]*?\?>/g, "")
    .replace(/<!DOCTYPE[\s\S]*?>/gi, "")
    .trim();

for (const file of ICON_SVGS) {
  const abs = path.join(repoRoot, file);
  if (!existsSync(abs)) {
    fail(`${file} is missing`);
    continue;
  }
  const text = readUtf8(abs);
  if (!text.includes("currentColor")) fail(`${file} must paint with currentColor`);
  if (ANY_HEX.test(text)) fail(`${file} must not contain #hex color literals`);
  const markup = stripProlog(text);
  const opens = (markup.match(/<svg\b/g) || []).length;
  const closes = (markup.match(/<\/svg\s*>/g) || []).length;
  if (!ROOT_SVG.test(markup) || opens !== 1 || closes !== 1) {
    fail(`${file} must be a single well-formed <svg>...</svg> document`);
  }
}

const preview = path.join(repoRoot, "mods/kanban/preview.svg");
if (!existsSync(preview)) {
  fail("mods/kanban/preview.svg is missing");
} else {
  const text = readUtf8(preview);
  if (!text.includes("<svg") || !text.includes("</svg>")) {
    fail("mods/kanban/preview.svg must contain <svg> and </svg>");
  }
}
console.log("  checked");

step("6/8 Installer asset parity (scripts/install.ps1, scripts/install.sh)");
function trackedModFiles() {
  try {
    const out = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "mods/kanban"], {
      cwd: repoRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const names = out
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => path.posix.basename(line.split(path.sep).join("/")));
    if (names.length > 0) return [...new Set(names)].sort();
  } catch {
    // git or .git unavailable: fall back to the on-disk directory listing.
  }
  return readdirSync(path.join(repoRoot, "mods/kanban"))
    .filter((name) => name !== "gpui-kit.d.ts" && name !== "jsconfig.json")
    .sort();
}

const tracked = trackedModFiles();
const installers = [
  {
    file: "scripts/install.ps1",
    parse: (text) => {
      const block = text.match(/foreach\s*\(\s*\$file\s+in\s+@\(([\s\S]*?)\)\s*\)/);
      return block ? [...block[1].matchAll(/'([^']+)'/g)].map((m) => m[1]) : null;
    },
  },
  {
    file: "scripts/install.sh",
    parse: (text) => {
      const block = text.match(/for\s+f\s+in\s+([^;]+);\s*do/);
      return block ? block[1].trim().split(/\s+/) : null;
    },
  },
];

for (const { file, parse } of installers) {
  const abs = path.join(repoRoot, file);
  if (!existsSync(abs)) {
    fail(`${file} is missing`);
    continue;
  }
  const copied = parse(readUtf8(abs));
  if (!copied) {
    fail(`${file}: could not parse the copied filename list`);
    continue;
  }
  for (const name of tracked) {
    if (!copied.includes(name)) fail(`${file} does not copy tracked file mods/kanban/${name}`);
  }
  for (const name of copied) {
    if (!existsSync(path.join(repoRoot, "mods/kanban", name))) {
      fail(`${file} copies mods/kanban/${name}, which does not exist`);
    }
  }
}
for (const shName of listFiles("scripts", ".sh")) {
  const shFile = `scripts/${shName}`;
  const rawBytes = readFileSync(path.join(repoRoot, shFile));
  if (rawBytes.includes(13)) {
    fail(`${shFile} contains CRLF (\\r\\n) line endings; POSIX shell scripts must use LF`);
  }
}
console.log(`  checked ${tracked.length} tracked mod file(s) and POSIX shell LF hygiene`);

step("7/8 Root Markdown relative link & URI check");
const HTML_ATTR = /\b(?:src|srcset|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;
const SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

// Replaces fenced code block lines with empty lines so 1-based line numbers stay intact.
function stripFencedBlocks(text) {
  let fenced = false;
  return text
    .split(/\r?\n/)
    .map((line) => {
      if (/^\s*(?:```|~~~)/.test(line)) {
        fenced = !fenced;
        return "";
      }
      return fenced ? "" : line;
    })
    .join("\n");
}

function lineNumberAt(text, offset) {
  let line = 1;
  for (let i = 0; i < offset; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

// Collects every `](target)` across single or multiple lines, including the outer
// target of a linked image such as `[![alt](img)](page)`.
function markdownTargets(text) {
  const targets = [];
  for (let i = text.indexOf("]("); i !== -1; i = text.indexOf("](", i + 2)) {
    let depth = 1;
    let end = i + 2;
    for (; end < text.length && depth > 0; end += 1) {
      if (text[end] === "\\") {
        end += 1;
      } else if (text[end] === "(") {
        depth += 1;
      } else if (text[end] === ")") {
        depth -= 1;
      }
    }
    if (depth === 0) {
      targets.push({ raw: text.slice(i + 2, end - 1), number: lineNumberAt(text, i) });
    }
  }
  return targets;
}

// Per CommonMark link destination syntax: either `<...>` or non-whitespace before optional title.
function extractDestination(raw) {
  const trimmed = raw.trim();
  if (trimmed.startsWith("<")) {
    const angle = trimmed.match(/^<([^>\r\n]+)>/);
    return angle ? angle[1].trim() : trimmed;
  }
  return trimmed.split(/\s+/)[0] ?? "";
}

function checkTarget(target, file, number) {
  const value = target.trim().replace(/^<|>$/g, "");
  if (!value || value.startsWith("#") || value.startsWith("//")) return;
  if (SCHEME.test(value)) {
    if (/^file:/i.test(value)) fail(`${file}:${number} uses a forbidden file:// URI`);
    return;
  }
  const raw = value.split("#")[0].split("?")[0];
  if (!raw) return;
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = raw;
  }
  if (!existsSync(path.resolve(repoRoot, decoded))) {
    fail(`${file}:${number} links to missing file ${value}`);
  }
}

for (const name of listFiles(".", ".md")) {
  const visible = stripFencedBlocks(readUtf8(path.join(repoRoot, name)));
  visible.split("\n").forEach((line, index) => {
    if (/file:\/\//i.test(line)) fail(`${name}:${index + 1} mentions a forbidden file:// URI`);
  });
  for (const { raw, number } of markdownTargets(visible)) {
    checkTarget(extractDestination(raw), name, number);
  }
  for (const match of visible.matchAll(HTML_ATTR)) {
    const value = match[1] ?? match[2] ?? match[3] ?? "";
    const number = lineNumberAt(visible, match.index ?? 0);
    const isSrcset = /\bsrcset\s*=/i.test(match[0]);
    for (const candidate of isSrcset ? value.split(",") : [value]) {
      checkTarget(candidate.trim().split(/\s+/)[0] ?? "", name, number);
    }
  }
}
console.log("  checked");

step("8/8 Native Herdr check");
if (argv.includes("--with-herdr")) {
  try {
    execFileSync("herdr-app", ["check", "./mods/kanban"], { stdio: "inherit", cwd: repoRoot });
    console.log("  ok");
  } catch (error) {
    fail(
      error && error.code === "ENOENT"
        ? "herdr-app was not found on PATH (required by --with-herdr)"
        : "herdr-app check ./mods/kanban failed",
    );
  }
} else {
  console.log("  skipped native check; enable it with: node scripts/verify.mjs --with-herdr");
}

console.log("");
if (failures.length > 0) {
  console.error(`${failures.length} check(s) failed:`);
  for (const message of failures) console.error(`  - ${message}`);
  process.exit(1);
}
console.log("All checks passed.");
