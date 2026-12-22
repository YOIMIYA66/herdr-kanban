// Pure visual, layout geometry, spring-scroll physics, and color/surface math (zero imports).

let graphemeSegmenter = null;

function getGraphemeSegmenter() {
  if (typeof Intl === "undefined" || typeof Intl.Segmenter !== "function") return null;
  if (!graphemeSegmenter) {
    graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  }
  return graphemeSegmenter;
}

export function sliceGraphemes(text, maxGraphemes, useSegmenter = true) {
  const str = String(text ?? "");
  const limit = Math.max(0, Math.floor(Number(maxGraphemes) || 0));
  if (!str || limit === 0) return "";
  if (str.length <= limit) return str;
  const seg = useSegmenter ? getGraphemeSegmenter() : null;
  if (!seg) return Array.from(str).slice(0, limit).join("");
  let result = "";
  let count = 0;
  for (const { segment } of seg.segment(str)) {
    result += segment;
    count += 1;
    if (count >= limit) break;
  }
  return result;
}

const LEADING_EMOJI_CLUSTER_RE =
  /^(?:\p{Regional_Indicator}{2}|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*)/u;

export function formatSpaceMark(name, useSegmenter = true) {
  const trimmed = String(name ?? "").trimStart();
  if (!trimmed) return "?";
  let mark = "";
  const seg = useSegmenter ? getGraphemeSegmenter() : null;
  if (seg) {
    mark = seg.segment(trimmed)[Symbol.iterator]().next().value?.segment ?? "";
  } else {
    mark = trimmed.match(LEADING_EMOJI_CLUSTER_RE)?.[0] ?? Array.from(trimmed)[0] ?? "";
  }
  return String(mark || "?").toUpperCase();
}

export function truncateGraphemes(text, maxGraphemes, useSegmenter = true) {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  const limit = Math.max(1, Math.floor(Number(maxGraphemes) || 1));
  if (!clean) return "";
  if (clean.length <= limit) return clean;
  const seg = useSegmenter ? getGraphemeSegmenter() : null;
  if (!seg) {
    const units = Array.from(clean);
    if (units.length <= limit) return clean;
    return `${units.slice(0, Math.max(1, limit - 1)).join("").trimEnd()}…`;
  }
  const units = [];
  let exceeds = false;
  for (const { segment } of seg.segment(clean)) {
    if (units.length >= limit) {
      exceeds = true;
      break;
    }
    units.push(segment);
  }
  if (!exceeds) return clean;
  return `${units.slice(0, Math.max(1, limit - 1)).join("").trimEnd()}…`;
}

export function formatHerdrShortcut(rawKeys, isMac = false) {
  const labels = isMac
    ? { control: "⌃", alt: "⌥", shift: "⇧", platform: "⌘", function: "Fn" }
    : { control: "Ctrl", alt: "Alt", shift: "⇧", platform: "Super", function: "Fn" };
  const modifier = new Map([
    ["ctrl", "control"],
    ["alt", "alt"],
    ["shift", "shift"],
    ["fn", "function"],
    ["cmd", "platform"],
    ["super", "platform"],
    ["win", "platform"],
    ["secondary", isMac ? "platform" : "control"],
  ]);
  const keyLabels = new Map([
    ...Object.entries(labels),
    ["escape", "Esc"],
    ["pageup", "Page Up"],
    ["pagedown", "Page Down"],
  ]);
  return String(rawKeys ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .map((stroke) => {
      const parts = stroke.split("-");
      const held = new Set();
      let key;
      for (let i = 0; i < parts.length; i += 1) {
        const part = parts[i];
        const lower = part.toLowerCase();
        const mod = modifier.get(lower);
        if (mod) {
          held.add(mod);
        } else if (i === parts.length - 1) {
          if (/^[A-Z]$/.test(part)) held.add("shift");
          key = lower;
        } else if (parts[i + 1] === "" && stroke.endsWith("-")) {
          key = "-";
          break;
        } else if (parts[i + 1]?.length > 1 && parts[i + 1].startsWith(">")) {
          key = part;
          i += 1;
        } else {
          return stroke;
        }
      }
      if (key === undefined) {
        key = ["shift", "control", "alt", "platform", "function"].find((m) => held.has(m));
        if (key === undefined) return stroke;
        held.delete(key);
      }
      const first = [...key][0] ?? "";
      const label = keyLabels.get(key) ?? first.toUpperCase() + key.slice(first.length);
      return [
        ...Object.keys(labels)
          .filter((m) => held.has(m))
          .map((m) => labels[m]),
        label,
      ].join(isMac ? "" : " ");
    })
    .join(", ");
}

export function normalizeNavKey(rawKey) {
  const key = String(rawKey ?? "").toLowerCase();
  if (key === "arrowup") return "up";
  if (key === "arrowdown") return "down";
  if (key === "arrowleft") return "left";
  if (key === "arrowright") return "right";
  return key;
}

export const CARD_MENU_ROW_HEIGHT = 31;
export const CARD_MENU_ROW_GAP = 0;
export const CARD_MENU_HEADER_HEIGHT = 24;
export const CARD_MENU_INLINE_ROW_HEIGHT = 26;
export const CARD_MENU_INLINE_BLOCK_HEIGHT = CARD_MENU_INLINE_ROW_HEIGHT * 2 + 6;
export const CARD_MENU_DIVIDER_HEIGHT = 9;
export const CARD_MENU_PADDING_Y = 5;

export function computeCardMenuWidth(lang = "en") {
  return lang === "zh" ? 260 : 284;
}

export function computeCardMenuHeight({ task, live } = {}) {
  const isDoneCol = task?.column === "done";
  const runtimeRows = isDoneCol
    ? Number(Boolean(live)) + 2
    : 1 +
      Number(live?.status === "blocked" && Boolean(live.address)) +
      Number(task?.column === "in_progress" && live?.status === "done") +
      Number(task?.column === "in_review" && live?.status === "done");
  const operationRows =
    6 +
    Number(task?.column === "in_progress" || task?.column === "in_review") +
    Number(!isDoneCol) +
    Number(Boolean(task?.tabName));
  const totalRows = runtimeRows + operationRows;
  // padding(10) + header(24) + 3*divider(27) + inlineBlock(58) = 119
  const fixedChromeHeight =
    CARD_MENU_PADDING_Y * 2 +
    CARD_MENU_HEADER_HEIGHT +
    CARD_MENU_DIVIDER_HEIGHT * 3 +
    CARD_MENU_INLINE_BLOCK_HEIGHT;
  return fixedChromeHeight + totalRows * (CARD_MENU_ROW_HEIGHT + CARD_MENU_ROW_GAP);
}

export function computeHeaderLayout(
  logicalWidth,
  { lang = "en", hasSpaceBadge = false, searchActive = false } = {},
) {
  const full = {
    compactMain: false,
    compactNewTask: false,
    hideScope: false,
    searchWidth: searchActive ? 204 : 156,
    spaceMaxWidth: hasSpaceBadge ? 230 : 168,
    gap: 8,
  };
  if (typeof logicalWidth !== "number" || !Number.isFinite(logicalWidth) || logicalWidth <= 0) {
    return full;
  }
  const isZh = lang === "zh";
  if (logicalWidth < (isZh ? 850 : 780)) {
    return {
      compactMain: true,
      compactNewTask: true,
      hideScope: true,
      searchWidth: searchActive ? 112 : 84,
      spaceMaxWidth: hasSpaceBadge ? 124 : 98,
      gap: 5,
    };
  }
  if (logicalWidth < (isZh ? 1000 : 930)) {
    return {
      compactMain: true,
      compactNewTask: true,
      hideScope: false,
      searchWidth: searchActive ? 124 : 96,
      spaceMaxWidth: hasSpaceBadge ? 144 : 116,
      gap: 6,
    };
  }
  if (logicalWidth < (isZh ? 1100 : 1020)) {
    return {
      compactMain: true,
      compactNewTask: false,
      hideScope: false,
      searchWidth: searchActive ? 144 : 110,
      spaceMaxWidth: hasSpaceBadge ? 170 : 132,
      gap: 7,
    };
  }
  if (logicalWidth < (isZh ? 1220 : 1140)) {
    return {
      compactMain: false,
      compactNewTask: false,
      hideScope: false,
      searchWidth: searchActive ? 172 : 132,
      spaceMaxWidth: hasSpaceBadge ? 196 : 148,
      gap: 8,
    };
  }
  return full;
}

export function computeBatchBarLayout(logicalWidth, { lang = "en" } = {}) {
  if (typeof logicalWidth !== "number" || !Number.isFinite(logicalWidth) || logicalWidth <= 0) {
    return { compactLabels: false, hideGroupLabels: false, gap: 7 };
  }
  const isZh = lang === "zh";
  if (logicalWidth < (isZh ? 960 : 940)) {
    return { compactLabels: true, hideGroupLabels: true, gap: 4 };
  }
  if (logicalWidth < (isZh ? 1120 : 1080)) {
    return { compactLabels: false, hideGroupLabels: true, gap: 5 };
  }
  return { compactLabels: false, hideGroupLabels: false, gap: 7 };
}

export function computeSegmentedThumbGeometry(widths, activeIndex, gap = 2) {
  if (!Array.isArray(widths) || widths.length === 0 || !Number.isInteger(activeIndex) || activeIndex < 0 || activeIndex >= widths.length) {
    return { left: 0, width: 0 };
  }
  let left = 0;
  for (let i = 0; i < activeIndex; i += 1) left += widths[i] + gap;
  return { left, width: widths[activeIndex] };
}

export function normalizeHeaderWidth(width, zoom = 1) {
  const safeZoom = typeof zoom === "number" && Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  return Math.max(0, Math.round((width ?? 0) / safeZoom));
}

export const NEW_MENU_MAX_UNSCROLLED_AGENTS = 6;
export const NEW_MENU_FIXED_CHROME_HEIGHT = 191;
export const NEW_MENU_VIEWPORT_CHROME_OFFSET = 187;
export const NEW_MENU_ROW_HEIGHT = 32;
export const NEW_MENU_ROW_GAP = 3;

export function isNewMenuScrollable(choiceCount, failed, cardHeight) {
  const totalRows = Math.max(1, Math.floor(Number(choiceCount) || 0) + (failed ? 1 : 0));
  const fullListHeight = totalRows * NEW_MENU_ROW_HEIGHT + Math.max(0, totalRows - 1) * NEW_MENU_ROW_GAP;
  return Number(cardHeight) < NEW_MENU_FIXED_CHROME_HEIGHT + fullListHeight;
}

export function computeSmoothScrollMetrics({
  contentHeight = 0,
  viewportHeight = 0,
  scrollY = 0,
  trackPadding = 6,
  minThumbHeight = 28,
} = {}) {
  const safeViewport = Math.max(0, Number(viewportHeight) || 0);
  const safeContent = Math.max(0, Number(contentHeight) || 0);
  const maxScroll = Math.max(0, Math.round(safeContent - safeViewport));
  const clampedY = Math.max(0, Math.min(maxScroll, Number(scrollY) || 0));
  const scrollable = maxScroll > 1;
  const trackHeight = Math.max(0, Math.round(safeViewport - trackPadding * 2));
  const thumbHeight =
    scrollable && trackHeight > 0 && safeContent > 0
      ? Math.min(trackHeight, Math.max(minThumbHeight, Math.round((safeViewport / safeContent) * trackHeight)))
      : 0;
  const thumbTravel = Math.max(0, trackHeight - thumbHeight);
  const thumbTop = scrollable && maxScroll > 0 ? Math.round((clampedY / maxScroll) * thumbTravel) : 0;
  return {
    maxScroll,
    scrollY: clampedY,
    scrollable,
    trackHeight,
    thumbHeight,
    thumbTop,
    thumbTravel,
    canScrollUp: clampedY > 1,
    canScrollDown: clampedY < maxScroll - 1,
  };
}

export function applySmoothWheelDelta({
  scrollY = 0,
  maxScroll = 0,
  deltaY = 0,
  deltaLinesY = null,
  now = 0,
  lastWheelAt = 0,
  lastWheelDir = 0,
  streak = 0,
} = {}) {
  const safeMax = Math.max(0, Number(maxScroll) || 0);
  const current = Math.max(0, Math.min(safeMax, Number(scrollY) || 0));
  if (safeMax <= 0) {
    return { scrollY: 0, changed: false, inputKind: "wheel", lastWheelAt: now, lastWheelDir: 0, streak: 0 };
  }
  const hasLines = typeof deltaLinesY === "number" && Number.isFinite(deltaLinesY) && deltaLinesY !== 0;
  if (hasLines) {
    const dir = deltaLinesY < 0 ? 1 : -1;
    const rapid = lastWheelDir === dir && now > lastWheelAt && now - lastWheelAt < 140;
    const nextStreak = rapid ? Math.min(4, (Number(streak) || 0) + 1) : 0;
    const boost = 1 + nextStreak * 0.18;
    const base = Math.min(72, Math.abs(deltaLinesY) * 18);
    const next = Math.max(0, Math.min(safeMax, Math.round(current + dir * base * boost)));
    return {
      scrollY: next,
      changed: next !== current,
      inputKind: "wheel",
      lastWheelAt: now,
      lastWheelDir: dir,
      streak: nextStreak,
    };
  }
  const safeDelta = typeof deltaY === "number" && Number.isFinite(deltaY) ? deltaY : 0;
  if (safeDelta === 0) {
    return { scrollY: current, changed: false, inputKind: "touch", lastWheelAt, lastWheelDir, streak };
  }
  const dir = safeDelta < 0 ? 1 : -1;
  const next = Math.max(0, Math.min(safeMax, Math.round((current - safeDelta) * 10) / 10));
  return {
    scrollY: next,
    changed: Math.abs(next - current) >= 0.1,
    inputKind: "touch",
    lastWheelAt: now,
    lastWheelDir: dir,
    streak: 0,
  };
}

export function applyHorizontalWheelDelta({
  scrollX = 0,
  maxScroll = 0,
  deltaX = 0,
  deltaY = 0,
  deltaLinesX = null,
  deltaLinesY = null,
  now = 0,
  lastWheelAt = 0,
  lastWheelDir = 0,
  streak = 0,
} = {}) {
  const hasLinesX = typeof deltaLinesX === "number" && Number.isFinite(deltaLinesX) && deltaLinesX !== 0;
  const hasLinesY = typeof deltaLinesY === "number" && Number.isFinite(deltaLinesY) && deltaLinesY !== 0;
  const activeLines = hasLinesX ? deltaLinesX : hasLinesY ? deltaLinesY : null;
  const activeDelta =
    activeLines !== null
      ? 0
      : typeof deltaX === "number" && Number.isFinite(deltaX) && deltaX !== 0
        ? deltaX
        : typeof deltaY === "number" && Number.isFinite(deltaY)
          ? deltaY
          : 0;
  const res = applySmoothWheelDelta({
    scrollY: scrollX,
    maxScroll,
    deltaY: activeDelta,
    deltaLinesY: activeLines,
    now,
    lastWheelAt,
    lastWheelDir,
    streak,
  });
  return {
    scrollX: res.scrollY,
    changed: res.changed,
    inputKind: res.inputKind,
    lastWheelAt: res.lastWheelAt,
    lastWheelDir: res.lastWheelDir,
    streak: res.streak,
  };
}

export function computeRowRevealScrollY({
  scrollY = 0,
  maxScroll = 0,
  rowIndex = 0,
  rowHeight = NEW_MENU_ROW_HEIGHT,
  rowGap = NEW_MENU_ROW_GAP,
  topPad = 2,
  viewportHeight = 0,
  edgeMargin = 6,
} = {}) {
  const safeMax = Math.max(0, Number(maxScroll) || 0);
  const current = Math.max(0, Math.min(safeMax, Number(scrollY) || 0));
  const safeViewport = Math.max(0, Number(viewportHeight) || 0);
  if (safeMax <= 0 || safeViewport <= 0) return 0;
  const idx = Math.max(0, Math.floor(Number(rowIndex) || 0));
  const rowTop = topPad + idx * (rowHeight + rowGap);
  const rowBottom = rowTop + rowHeight;
  let next = current;
  if (rowTop - edgeMargin < current) next = rowTop - edgeMargin;
  else if (rowBottom + edgeMargin > current + safeViewport) next = rowBottom + edgeMargin - safeViewport;
  return Math.max(0, Math.min(safeMax, Math.round(next)));
}

export function computeNewMenuLayout({
  choiceCount = 0,
  failed = false,
  bounds = null,
  zoom = 1,
  mode = "split",
  boardWeight = null,
  workspaceWeight = null,
} = {}) {
  const safeZoom = typeof zoom === "number" && Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const cardWidth = 276;
  const padX = 8;
  const gapY = 6;
  const headerHeight = 52;
  const topMargin = 10;
  const bottomMargin = 10;
  const rowHeight = NEW_MENU_ROW_HEIGHT;
  const rowGap = NEW_MENU_ROW_GAP;
  // border(2) + padding(16) + terminal(32) + heading(24) + divider(11) + footer 3 rows(94) + 4 outer gaps(8) + cushion(2)
  const fixedChromeHeight = NEW_MENU_FIXED_CHROME_HEIGHT;
  // When overflowing past the cap, show 6 full spacious rows + a 16px peek of the 7th row as a native scroll cue.
  const scrolledListHeight = 6 * rowHeight + 5 * rowGap + 16;
  const minCardHeight = fixedChromeHeight + rowHeight;

  const totalRows = Math.max(1, Math.floor(Number(choiceCount) || 0) + (failed ? 1 : 0));
  const fullListHeight = totalRows * rowHeight + Math.max(0, totalRows - 1) * rowGap;
  const desiredListHeight = totalRows <= NEW_MENU_MAX_UNSCROLLED_AGENTS ? fullListHeight : scrolledListHeight;
  const desiredCardHeight = fixedChromeHeight + desiredListHeight;

  const hasBounds =
    Boolean(bounds) &&
    typeof bounds.x === "number" &&
    Number.isFinite(bounds.x) &&
    typeof bounds.y === "number" &&
    Number.isFinite(bounds.y) &&
    typeof bounds.width === "number" &&
    Number.isFinite(bounds.width) &&
    typeof bounds.height === "number" &&
    Number.isFinite(bounds.height);

  if (!hasBounds) {
    const padTop = 12;
    const padBottom = 6;
    return {
      at: null,
      placement: "above",
      scrollable: totalRows > NEW_MENU_MAX_UNSCROLLED_AGENTS,
      cardWidth,
      cardHeight: desiredCardHeight,
      padLeft: padX,
      padRight: padX,
      padTop,
      padBottom,
      overlayWidth: cardWidth + padX * 2,
      overlayHeight: desiredCardHeight + padTop + padBottom,
    };
  }

  const triggerTop = bounds.y / safeZoom;
  const triggerBottom = (bounds.y + bounds.height) / safeZoom;
  const triggerRight = (bounds.x + bounds.width) / safeZoom;
  const availableAbove = Math.max(0, triggerTop - headerHeight - topMargin - gapY);

  let availableBelow = 0;
  if (mode !== "board") {
    const boardLogicalH = Math.max(120, triggerTop - headerHeight - 8);
    const wBoard = typeof boardWeight === "number" && Number.isFinite(boardWeight) && boardWeight > 0
      ? boardWeight
      : mode === "terminal"
        ? 28
        : 58;
    const wWork = typeof workspaceWeight === "number" && Number.isFinite(workspaceWeight) && workspaceWeight > 0
      ? workspaceWeight
      : mode === "terminal"
        ? 72
        : 42;
    const estimatedWorkspaceH = boardLogicalH * (wWork / wBoard);
    availableBelow = Math.max(0, estimatedWorkspaceH - 38 - gapY - bottomMargin);
  }

  const placement =
    mode !== "board" && availableAbove < desiredCardHeight && availableBelow > availableAbove ? "below" : "above";
  const chosenSpace = placement === "below" ? availableBelow : availableAbove;
  const cardHeight = Math.max(minCardHeight, Math.min(desiredCardHeight, Math.floor(chosenSpace)));
  const scrollable = isNewMenuScrollable(choiceCount, failed, cardHeight);

  const padTop = placement === "above" ? 12 : 4;
  const padBottom = placement === "above" ? 6 : 16;

  const cardLeftLogical = triggerRight - cardWidth;
  const desiredOverlayX = (cardLeftLogical - padX) * safeZoom;
  const overlayX = Math.max(0, Math.round(desiredOverlayX));
  const padLeft = Math.max(0, Math.round((cardLeftLogical * safeZoom - overlayX) / safeZoom));
  const padRight = padX;

  const cardTopLogical = placement === "above" ? triggerTop - gapY - cardHeight : triggerBottom + gapY;
  const desiredOverlayY = (cardTopLogical - padTop) * safeZoom;
  const overlayY = Math.max(0, Math.round(desiredOverlayY));
  const actualPadTop = Math.max(0, Math.round((cardTopLogical * safeZoom - overlayY) / safeZoom));

  return {
    at: { x: overlayX, y: overlayY },
    placement,
    scrollable,
    cardWidth,
    cardHeight,
    padLeft,
    padRight,
    padTop: actualPadTop,
    padBottom,
    overlayWidth: cardWidth + padLeft + padRight,
    overlayHeight: cardHeight + actualPadTop + padBottom,
  };
}

export const SPACE_PICKER_MAX_UNSCROLLED_ROWS = 6;
export const SPACE_PICKER_ROW_HEIGHT = 32;
export const SPACE_PICKER_ROW_GAP = 2;
export const SPACE_PICKER_VIEWPORT_CHROME_OFFSET = 117;
export const SPACE_PICKER_FIXED_CHROME_HEIGHT = 121;

export function computeSpacePickerLayout({ spaceCount = 0, bounds = null, macInset = 14, zoom = 1 } = {}) {
  const safeZoom = typeof zoom === "number" && Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const safeInset = typeof macInset === "number" && Number.isFinite(macInset) && macInset >= 0 ? macInset : 14;
  const cardWidth = 272;
  const padX = 8;
  const padTop = 2;
  const padBottom = 16;
  const gapY = 5;

  const totalRows = Math.max(1, Math.floor(Number(spaceCount) || 0));
  const scrollable = totalRows > SPACE_PICKER_MAX_UNSCROLLED_ROWS;
  const listHeight = scrollable
    ? SPACE_PICKER_MAX_UNSCROLLED_ROWS * SPACE_PICKER_ROW_HEIGHT +
      (SPACE_PICKER_MAX_UNSCROLLED_ROWS - 1) * SPACE_PICKER_ROW_GAP +
      16
    : totalRows * SPACE_PICKER_ROW_HEIGHT + Math.max(0, totalRows - 1) * SPACE_PICKER_ROW_GAP;
  const cardHeight = SPACE_PICKER_FIXED_CHROME_HEIGHT + listHeight;

  const hasBounds =
    bounds &&
    Number.isFinite(Number(bounds.x)) &&
    Number.isFinite(Number(bounds.y)) &&
    Number.isFinite(Number(bounds.height));
  const triggerLeft = hasBounds ? Number(bounds.x) : (safeInset + 23.5) * safeZoom;
  const triggerBottom = hasBounds ? Number(bounds.y) + Number(bounds.height) : 40 * safeZoom;

  const desiredX = triggerLeft - padX * safeZoom;
  const overlayX = Math.max(0, Math.round(desiredX));
  const padLeft = Math.max(0, Math.round((triggerLeft - overlayX) / safeZoom));
  const overlayY = Math.max(0, Math.round(triggerBottom + (gapY - padTop) * safeZoom));

  return {
    at: { x: overlayX, y: overlayY },
    scrollable,
    cardWidth,
    cardHeight,
    padLeft,
    padRight: padX,
    padTop,
    padBottom,
    overlayWidth: cardWidth + padLeft + padX,
    overlayHeight: cardHeight + padTop + padBottom,
  };
}

export function computeCompletionProgress(tasks, trackWidth) {
  const total = tasks.length;
  const done = tasks.filter((t) => t?.column === "done").length;
  const ratio = total > 0 ? done / total : 0;
  const fillWidth =
    total > 0 && trackWidth > 0
      ? Math.max(0, Math.min(Math.round(trackWidth), Math.round(trackWidth * ratio)))
      : 0;
  return { total, done, ratio, fillWidth, allDone: total > 0 && done === total };
}

export function computeProgramInkColors(baseTheme, programBg) {
  if (typeof programBg !== "string" || !/^#[0-9a-fA-F]{6}$/.test(programBg)) return null;
  const rgb = [1, 3, 5].map((offset) => Number.parseInt(programBg.slice(offset, offset + 2), 16));
  const linear = rgb.map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  const blackContrast = (luminance + 0.05) / 0.05;
  const whiteContrast = 1.05 / (luminance + 0.05);
  const ink = blackContrast >= whiteContrast ? [0, 0, 0] : [255, 255, 255];
  const hex = (channels) => "#" + channels.map((channel) => Math.round(channel).toString(16).padStart(2, "0")).join("");
  const mix = (inkWeight) => hex(ink.map((channel, index) => channel * inkWeight + rgb[index] * (1 - inkWeight)));
  return {
    ...baseTheme,
    foreground: hex(ink),
    muted: mix(0.72),
    dim: mix(0.52),
    hover: mix(0.12),
    raised: mix(0.14),
    accent: mix(0.9),
    working: mix(0.84),
    blocked: mix(0.94),
    done: mix(0.66),
  };
}

function parseHexRgb(color) {
  if (typeof color !== "string") return null;
  const raw = color.trim();
  if (/^#[0-9a-fA-F]{3}$/.test(raw)) {
    return [1, 2, 3].map((i) => Number.parseInt(raw[i] + raw[i], 16));
  }
  if (/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(raw)) {
    return [1, 3, 5].map((i) => Number.parseInt(raw.slice(i, i + 2), 16));
  }
  return null;
}

function formatHexRgb(rgb, alpha = null) {
  const clampByte = (v) => Math.max(0, Math.min(255, Math.round(v)));
  const hexByte = (v) => clampByte(v).toString(16).padStart(2, "0");
  const base = "#" + rgb.map(hexByte).join("");
  if (alpha === null || alpha === undefined) return base;
  return base + hexByte(Math.max(0, Math.min(1, Number(alpha))) * 255);
}

function relativeLuminance(rgb) {
  const linear = rgb.map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

export function withAlpha(color, alpha, fallback = color) {
  const rgb = parseHexRgb(color);
  if (!rgb) return fallback;
  return formatHexRgb(rgb, alpha);
}

export function mixColors(colorA, colorB, weightB = 0.5, fallback = colorA) {
  const rgbA = parseHexRgb(colorA);
  const rgbB = parseHexRgb(colorB);
  if (!rgbA || !rgbB) return fallback;
  const w = Math.max(0, Math.min(1, Number(weightB) || 0));
  return formatHexRgb(rgbA.map((channel, index) => channel * (1 - w) + rgbB[index] * w));
}

// Theme-adaptive satin surface, hairline, and iOS tinted semantic material palette.
export function computeSurfacePalette(t = {}) {
  const baseBgRgb = parseHexRgb(t.canvas) ?? parseHexRgb(t.background) ?? parseHexRgb(t.chrome);
  const isDark = baseBgRgb ? relativeLuminance(baseBgRgb) < 0.38 : true;
  const danger = t.blocked || t.ansi1 || t.working;
  const accent = t.accent || t.foreground;
  const warn = t.working || t.accent;
  const done = t.ansi2 || t.done || t.accent;

  const dangerRgb = parseHexRgb(danger);
  const dangerSolidInk = dangerRgb
    ? formatHexRgb(relativeLuminance(dangerRgb) > 0.42 ? [18, 20, 24] : [255, 255, 255])
    : (t.solid_foreground ?? t.foreground);

  const columnBg = isDark
    ? mixColors(t.canvas, t.chrome, 0.72, t.chrome)
    : mixColors(t.chrome, t.foreground, 0.025, t.chrome);
  const cardBase = isDark
    ? mixColors(t.surface, t.raised, 0.36, t.surface)
    : (t.popover || t.surface);
  const cardBg = isDark ? mixColors(cardBase, t.foreground, 0.02, cardBase) : cardBase;
  const cardHoverBg = isDark
    ? mixColors(t.surface, t.raised, 0.82, t.raised)
    : mixColors(cardBg, t.foreground, 0.025, t.hover);

  const wellBg = isDark
    ? mixColors(t.canvas, t.background, 0.55, t.background)
    : mixColors(t.chrome, t.foreground, 0.055, t.background);
  const thumbBg = isDark
    ? mixColors(t.raised, t.foreground, 0.075, t.raised)
    : (t.popover || t.background);
  const popoverBg = t.popover || t.surface;

  return {
    isDark,
    danger,
    dangerSolidInk,

    // Translucent glass hairlines (prevents opaque 1px SDF stair-stepping on rounded corners)
    hairlineFaint: withAlpha(t.foreground, isDark ? 0.06 : 0.065, t.border),
    hairline: withAlpha(t.foreground, isDark ? 0.09 : 0.085, t.border),
    inputBorder: withAlpha(t.foreground, isDark ? 0.125 : 0.14, t.input || t.border),
    hairlineHover: withAlpha(t.foreground, isDark ? 0.16 : 0.15, t.muted),
    hairlineStrong: withAlpha(t.foreground, isDark ? 0.24 : 0.22, t.muted),
    divider: withAlpha(t.foreground, isDark ? 0.075 : 0.08, t.border),
    thumbRim: withAlpha(t.foreground, isDark ? 0.13 : 0.08, t.border),
    popoverBorder: withAlpha(t.foreground, isDark ? 0.125 : 0.10, t.border),

    // 5-step satin elevation ladder
    columnBg,
    columnDropBg: mixColors(columnBg, accent, isDark ? 0.10 : 0.07, t.raised),
    columnBlockedDropBg: mixColors(columnBg, danger, isDark ? 0.10 : 0.07, t.raised),
    emptyWellBg: withAlpha(t.foreground, isDark ? 0.026 : 0.03, t.surface),

    cardBg,
    cardHoverBg,
    cardSelectedBg: mixColors(cardHoverBg, accent, isDark ? 0.09 : 0.06, t.raised),
    cardCheckedBg: mixColors(cardHoverBg, accent, isDark ? 0.15 : 0.10, t.selected),
    cardBlockedBg: mixColors(cardBg, danger, isDark ? 0.08 : 0.05, cardBg),
    cardBlockedHoverBg: mixColors(cardHoverBg, danger, isDark ? 0.11 : 0.07, t.raised),

    wellBg,
    thumbBg,
    popoverBg,
    batchBarBg: mixColors(t.chrome, accent, isDark ? 0.06 : 0.04, t.chrome),
    batchBarBorder: withAlpha(accent, isDark ? 0.34 : 0.28, accent),

    // Borderless Apple tonal fills for neutral interactive controls
    controlBg: withAlpha(t.foreground, isDark ? 0.06 : 0.05, t.surface),
    controlHover: withAlpha(t.foreground, isDark ? 0.11 : 0.09, t.hover),
    controlActive: withAlpha(t.foreground, isDark ? 0.15 : 0.13, t.selected),
    pillBg: withAlpha(t.foreground, isDark ? 0.065 : 0.055, t.chrome),
    pillHover: withAlpha(t.foreground, isDark ? 0.12 : 0.10, t.hover),
    chipBg: withAlpha(t.foreground, isDark ? 0.055 : 0.05, t.chrome),
    chipHover: withAlpha(t.foreground, isDark ? 0.105 : 0.09, t.hover),
    rowHover: t.hover || withAlpha(t.foreground, isDark ? 0.09 : 0.06, t.hover),
    rowActive: t.selected || withAlpha(t.foreground, isDark ? 0.14 : 0.10, t.selected),

    // iOS tinted semantic materials
    accentTint: withAlpha(accent, isDark ? 0.14 : 0.10, t.raised),
    accentTintHover: withAlpha(accent, isDark ? 0.22 : 0.16, t.hover),
    accentRim: withAlpha(accent, isDark ? 0.28 : 0.24, accent),
    accentFocusRing: withAlpha(accent, isDark ? 0.50 : 0.45, accent),

    dangerTint: withAlpha(danger, isDark ? 0.15 : 0.10, t.raised),
    dangerTintHover: withAlpha(danger, isDark ? 0.24 : 0.16, t.hover),
    dangerRim: withAlpha(danger, isDark ? 0.30 : 0.26, danger),
    dangerFocusRing: withAlpha(danger, isDark ? 0.52 : 0.46, danger),

    warnTint: withAlpha(warn, isDark ? 0.14 : 0.11, t.raised),
    warnTintHover: withAlpha(warn, isDark ? 0.22 : 0.17, t.hover),
    warnRim: withAlpha(warn, isDark ? 0.28 : 0.24, warn),

    doneTint: withAlpha(done, isDark ? 0.14 : 0.10, t.raised),
    doneTintHover: withAlpha(done, isDark ? 0.22 : 0.16, t.hover),
    doneRim: withAlpha(done, isDark ? 0.28 : 0.24, done),
  };
}
