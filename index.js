const WINDOW_ID = "scroll";
const STORAGE_KEY = "settings";
const CHANNEL_NAME = "echo-plugin:vertical-lyric-scroll-clear:settings";

const DEFAULT_SETTINGS = {
  enabled: true,
  autoOpen: true,
  alwaysOnTop: true,
  locked: false,
  clickThrough: false,
  gameOverlay: true,
  anchor: "free",
  anchorMargin: 16,
  layout: "vertical",
  width: 200,
  height: 560,
  fontSize: 30,
  letterSpacing: 2,
  strokeWidth: 3,
  sungColor: "",
  unsungColor: "",
  strokeColor: "",
  backgroundMode: "transparent",
  backgroundColor: "#111827",
  backgroundOpacity: 50,
  backgroundBlur: 24,
  backgroundRadius: 18,
  animateSwitch: true,
  horizontalAnim: "slide-x",
  showSecondary: true,
  showPrevNext: true,
};

const WIDTH_LIMITS = [160, 720];
const HEIGHT_LIMITS = [200, 760];

const ANCHOR_MODES = [
  { value: "top-left", label: "左上角" },
  { value: "top-center", label: "上方居中" },
  { value: "top-right", label: "右上角" },
  { value: "center-left", label: "左侧居中" },
  { value: "center", label: "居中" },
  { value: "center-right", label: "右侧居中" },
  { value: "bottom-left", label: "左下角" },
  { value: "bottom-center", label: "下方居中" },
  { value: "bottom-right", label: "右下角" },
];
const ANCHOR_VALUES = ["free", ...ANCHOR_MODES.map((item) => item.value)];

let state = null;
let settingsDispose = null;
let settingsStyleDispose = null;
let channel = null;
let applyingRemoteSettings = false;

const clamp = (value, min, max) =>
  Math.max(min, Math.min(max, Number(value) || 0));

const isHexColor = (value) => /^#[0-9a-f]{6}$/i.test(String(value || ""));

const getLuminance = (hex) => {
  const value = String(hex).slice(1);
  const r = parseInt(value.slice(0, 2), 16) / 255;
  const g = parseInt(value.slice(2, 4), 16) / 255;
  const b = parseInt(value.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const normalizeSettings = (value) => {
  const source = value && typeof value === "object" ? value : {};
  const pick = (list, key) =>
    list.includes(String(source[key])) ? String(source[key]) : DEFAULT_SETTINGS[key];

  return {
    enabled: source.enabled ?? DEFAULT_SETTINGS.enabled,
    autoOpen: source.autoOpen ?? DEFAULT_SETTINGS.autoOpen,
    alwaysOnTop: source.alwaysOnTop ?? DEFAULT_SETTINGS.alwaysOnTop,
    locked: source.locked ?? DEFAULT_SETTINGS.locked,
    clickThrough: source.clickThrough ?? DEFAULT_SETTINGS.clickThrough,
    gameOverlay: source.gameOverlay ?? DEFAULT_SETTINGS.gameOverlay,
    anchor: pick(ANCHOR_VALUES, "anchor"),
    anchorMargin: clamp(
      source.anchorMargin ?? DEFAULT_SETTINGS.anchorMargin,
      0,
      80,
    ),
    layout: pick(["vertical", "horizontal"], "layout"),
    width: clamp(source.width ?? DEFAULT_SETTINGS.width, ...WIDTH_LIMITS),
    height: clamp(source.height ?? DEFAULT_SETTINGS.height, ...HEIGHT_LIMITS),
    fontSize: clamp(source.fontSize ?? DEFAULT_SETTINGS.fontSize, 20, 56),
    letterSpacing: clamp(
      source.letterSpacing ?? DEFAULT_SETTINGS.letterSpacing,
      0,
      24,
    ),
    strokeWidth: clamp(source.strokeWidth ?? DEFAULT_SETTINGS.strokeWidth, 0, 8),
    // 旧版的单一歌词颜色迁移为「已唱颜色」
    sungColor: isHexColor(source.sungColor)
      ? String(source.sungColor).toLowerCase()
      : isHexColor(source.lyricColor)
        ? String(source.lyricColor).toLowerCase()
        : "",
    unsungColor: isHexColor(source.unsungColor)
      ? String(source.unsungColor).toLowerCase()
      : "",
    strokeColor: isHexColor(source.strokeColor)
      ? String(source.strokeColor).toLowerCase()
      : "",
    backgroundMode: pick(["transparent", "solid", "glass"], "backgroundMode"),
    backgroundColor: isHexColor(source.backgroundColor)
      ? String(source.backgroundColor).toLowerCase()
      : DEFAULT_SETTINGS.backgroundColor,
    backgroundOpacity: clamp(
      source.backgroundOpacity ?? DEFAULT_SETTINGS.backgroundOpacity,
      0,
      100,
    ),
    backgroundBlur: clamp(
      source.backgroundBlur ?? DEFAULT_SETTINGS.backgroundBlur,
      0,
      40,
    ),
    backgroundRadius: clamp(
      source.backgroundRadius ?? DEFAULT_SETTINGS.backgroundRadius,
      0,
      32,
    ),
    animateSwitch: source.animateSwitch ?? DEFAULT_SETTINGS.animateSwitch,
    horizontalAnim: pick(
      ["slide-x", "slide-y"],
      "horizontalAnim",
    ),
    showSecondary: source.showSecondary ?? DEFAULT_SETTINGS.showSecondary,
    showPrevNext: source.showPrevNext ?? DEFAULT_SETTINGS.showPrevNext,
  };
};

const getWindowSize = (settings) => ({
  width: Math.round(clamp(settings.width, ...WIDTH_LIMITS)),
  height: Math.round(clamp(settings.height, ...HEIGHT_LIMITS)),
});

const broadcastSettings = () => {
  if (!channel || applyingRemoteSettings || !state) return;
  try {
    channel.postMessage({
      type: "settings",
      settings: normalizeSettings({ ...state.settings }),
    });
  } catch (error) {
    console.warn("[vertical-lyric-scroll-clear] 设置同步失败", error);
  }
};

const showWindow = async (ctx, settings = state?.settings) => {
  const next = normalizeSettings(settings);
  if (!next.enabled) return;
  const size = getWindowSize(next);
  await ctx.windows.show(WINDOW_ID, {
    ...size,
    alwaysOnTop: next.alwaysOnTop,
  });
};

const syncWindowPresentation = async (ctx, settings = state?.settings) => {
  const next = normalizeSettings(settings);
  if (!next.enabled) {
    await ctx.windows.hide(WINDOW_ID).catch(() => undefined);
    return;
  }

  const result = await ctx.windows.getBounds(WINDOW_ID).catch(() => null);
  if (!result?.ok) {
    if (next.autoOpen) {
      await showWindow(ctx, next).catch((error) => {
        console.warn("[vertical-lyric-scroll-clear] 打开浮窗失败", error);
      });
    }
    return;
  }

  await ctx.windows
    .show(WINDOW_ID, { alwaysOnTop: next.alwaysOnTop })
    .catch(() => undefined);
};

const saveSettings = async (ctx, values, options = {}) => {
  const next = normalizeSettings(values);
  if (!state) return next;
  state.settings = next;
  await ctx.storage.set(STORAGE_KEY, next);
  if (options.syncWindow !== false) await syncWindowPresentation(ctx, next);
  if (options.broadcast !== false) broadcastSettings();
  return next;
};

const setupSettingsChannel = (ctx) => {
  if (typeof BroadcastChannel !== "function") return;
  channel = new BroadcastChannel(CHANNEL_NAME);
  channel.onmessage = (event) => {
    const payload = event.data;
    if (!payload || payload.type !== "settings") return;
    applyingRemoteSettings = true;
    void saveSettings(ctx, payload.settings, {
      broadcast: false,
      syncWindow: true,
    }).finally(() => {
      applyingRemoteSettings = false;
    });
  };
};

const SETTINGS_CSS = `
.ely-settings {
  display: grid;
  gap: 16px;
  color: var(--color-text-main, #f8fafc);
  font-size: 13px;
}

.ely-head {
  display: grid;
  gap: 4px;
}

.ely-head h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 780;
  letter-spacing: 0.01em;
}

.ely-head p {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--color-text-secondary, rgba(148, 163, 184, 0.9));
}

.ely-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 4px;
  border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--color-text-main, #f8fafc) 10%, transparent);
  background: color-mix(in srgb, var(--color-text-main, #f8fafc) 4%, transparent);
}

.ely-tab {
  flex: 1 1 0;
  min-width: 64px;
  padding: 7px 10px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--color-text-secondary, rgba(148, 163, 184, 0.9));
  font-size: 13px;
  font-weight: 650;
  font-family: inherit;
  cursor: pointer;
  outline: none;
  transition:
    background 140ms ease,
    color 140ms ease;
}

.ely-tab:hover {
  color: var(--color-text-main, #f8fafc);
}

.ely-tab.is-active {
  background: color-mix(in srgb, var(--color-primary, #31cfa1) 18%, var(--surface-elevated-base, #111827));
  color: var(--color-text-main, #f8fafc);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--color-primary, #31cfa1) 45%, transparent);
}

.ely-body {
  display: grid;
  gap: 14px;
}

.ely-group {
  display: grid;
  gap: 12px;
  padding: 14px;
  border-radius: 12px;
  border: 1px solid color-mix(in srgb, var(--color-text-main, #f8fafc) 10%, transparent);
  background: color-mix(in srgb, var(--surface-elevated-base, #111827) 72%, transparent);
}

.ely-group-title {
  margin: 0;
  font-size: 12px;
  font-weight: 720;
  letter-spacing: 0.06em;
  color: var(--color-text-secondary, rgba(148, 163, 184, 0.9));
}

.ely-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 14px;
}

.ely-copy {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.ely-copy span,
.ely-field > span {
  font-weight: 650;
}

.ely-copy small,
.ely-hint {
  font-size: 12px;
  line-height: 1.45;
  color: var(--color-text-secondary, rgba(148, 163, 184, 0.9));
}

.ely-hint {
  margin: 0;
}

.ely-field {
  display: grid;
  gap: 8px;
}

/* ===== 选项卡片（背景模式 / 排版方向） ===== */
.ely-choices {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(96px, 1fr));
  gap: 10px;
}

.ely-choice {
  display: grid;
  justify-items: center;
  gap: 8px;
  padding: 10px 8px 8px;
  border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--color-text-main, #f8fafc) 12%, transparent);
  background: color-mix(in srgb, var(--color-text-main, #f8fafc) 3%, transparent);
  color: var(--color-text-secondary, rgba(148, 163, 184, 0.9));
  font-family: inherit;
  font-size: 12px;
  font-weight: 650;
  cursor: pointer;
  outline: none;
  transition:
    border-color 140ms ease,
    background 140ms ease,
    color 140ms ease,
    transform 140ms ease;
}

.ely-choice:hover {
  transform: translateY(-1px);
  color: var(--color-text-main, #f8fafc);
}

.ely-choice.is-active {
  border-color: color-mix(in srgb, var(--color-primary, #31cfa1) 70%, transparent);
  background: color-mix(in srgb, var(--color-primary, #31cfa1) 12%, transparent);
  color: var(--color-text-main, #f8fafc);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--color-primary, #31cfa1) 28%, transparent);
}

.ely-preview {
  position: relative;
  display: grid;
  place-items: center;
  width: 100%;
  height: 46px;
  border-radius: 7px;
  overflow: hidden;
  background:
    linear-gradient(135deg, #7fb2d9 0%, #e7c39c 48%, #7b6ca8 100%);
}

.ely-preview-panel {
  position: absolute;
  inset: 6px;
  border-radius: 6px;
  transition:
    background 180ms ease,
    border-color 180ms ease;
}

.ely-preview.is-transparent .ely-preview-panel {
  display: none;
}

.ely-preview.is-solid .ely-preview-panel {
  border: 1px solid rgba(255, 255, 255, 0.14);
}

.ely-preview.is-glass .ely-preview-panel {
  border: 1px solid rgba(255, 255, 255, 0.32);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.35);
}

.ely-preview-text {
  position: relative;
  z-index: 1;
  font-size: 14px;
  font-weight: 780;
  letter-spacing: 0.04em;
  text-shadow:
    0 0 2px rgba(0, 0, 0, 0.55),
    0 1px 2px rgba(0, 0, 0, 0.35);
}

.ely-preview-text.is-vertical {
  writing-mode: vertical-rl;
  text-orientation: upright;
  line-height: 1;
}

/* ===== 固定位置九宫格 ===== */
.ely-anchor-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.ely-anchor {
  position: relative;
  height: 56px;
  padding: 0;
  border-radius: 9px;
  border: 1px solid color-mix(in srgb, var(--color-text-main, #f8fafc) 12%, transparent);
  background: color-mix(in srgb, var(--color-text-main, #f8fafc) 3%, transparent);
  color: var(--color-text-secondary, rgba(148, 163, 184, 0.9));
  font-family: inherit;
  cursor: pointer;
  outline: none;
  overflow: hidden;
  transition:
    border-color 140ms ease,
    background 140ms ease,
    color 140ms ease,
    transform 140ms ease;
}

.ely-anchor:hover {
  transform: translateY(-1px);
  color: var(--color-text-main, #f8fafc);
}

.ely-anchor.is-active {
  border-color: color-mix(in srgb, var(--color-primary, #31cfa1) 70%, transparent);
  background: color-mix(in srgb, var(--color-primary, #31cfa1) 12%, transparent);
  color: var(--color-text-main, #f8fafc);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--color-primary, #31cfa1) 28%, transparent);
}

.ely-anchor-dot {
  position: absolute;
  width: 14px;
  height: 10px;
  border-radius: 3px;
  background: color-mix(in srgb, var(--color-text-main, #f8fafc) 45%, transparent);
}

.ely-anchor.is-active .ely-anchor-dot {
  background: var(--color-primary, #31cfa1);
  box-shadow: 0 0 6px color-mix(in srgb, var(--color-primary, #31cfa1) 55%, transparent);
}

.ely-anchor-label {
  position: absolute;
  bottom: 5px;
  left: 0;
  right: 0;
  text-align: center;
  font-size: 11px;
  font-weight: 650;
  line-height: 1;
}

.ely-anchor-free {
  width: 100%;
  padding: 9px 10px;
  border-radius: 9px;
  border: 1px solid color-mix(in srgb, var(--color-text-main, #f8fafc) 12%, transparent);
  background: color-mix(in srgb, var(--color-text-main, #f8fafc) 3%, transparent);
  color: var(--color-text-secondary, rgba(148, 163, 184, 0.9));
  font-family: inherit;
  font-size: 12px;
  font-weight: 650;
  cursor: pointer;
  outline: none;
  transition:
    border-color 140ms ease,
    background 140ms ease,
    color 140ms ease;
}

.ely-anchor-free:hover {
  color: var(--color-text-main, #f8fafc);
}

.ely-anchor-free.is-active {
  border-color: color-mix(in srgb, var(--color-primary, #31cfa1) 70%, transparent);
  background: color-mix(in srgb, var(--color-primary, #31cfa1) 12%, transparent);
  color: var(--color-text-main, #f8fafc);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--color-primary, #31cfa1) 28%, transparent);
}

/* ===== 分段选项（横排换句动画方向） ===== */
.ely-seg {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.ely-seg-btn {
  display: grid;
  justify-items: center;
  gap: 6px;
  padding: 10px 8px 9px;
  border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--color-text-main, #f8fafc) 12%, transparent);
  background: color-mix(in srgb, var(--color-text-main, #f8fafc) 3%, transparent);
  color: var(--color-text-secondary, rgba(148, 163, 184, 0.9));
  font-family: inherit;
  font-size: 12px;
  font-weight: 650;
  cursor: pointer;
  outline: none;
  transition:
    border-color 140ms ease,
    background 140ms ease,
    color 140ms ease,
    transform 140ms ease;
}

.ely-seg-btn:hover {
  transform: translateY(-1px);
  color: var(--color-text-main, #f8fafc);
}

.ely-seg-btn.is-active {
  border-color: color-mix(in srgb, var(--color-primary, #31cfa1) 70%, transparent);
  background: color-mix(in srgb, var(--color-primary, #31cfa1) 12%, transparent);
  color: var(--color-text-main, #f8fafc);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--color-primary, #31cfa1) 28%, transparent);
}

.ely-seg-icon {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--color-text-main, #f8fafc) 8%, transparent);
  color: currentColor;
}

.ely-seg-btn.is-active .ely-seg-icon {
  background: color-mix(in srgb, var(--color-primary, #31cfa1) 22%, transparent);
  color: var(--color-primary, #31cfa1);
}

.ely-seg-icon svg {
  width: 17px;
  height: 17px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.ely-seg-hint {
  font-size: 11px;
  font-weight: 500;
  line-height: 1.35;
  text-align: center;
  color: var(--color-text-secondary, rgba(148, 163, 184, 0.9));
}

/* ===== 颜色 ===== */
.ely-colors {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.ely-swatches {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.ely-swatch {
  display: inline-grid;
  place-items: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border-radius: 50%;
  border: 2px solid color-mix(in srgb, var(--color-text-main, #f8fafc) 22%, transparent);
  background-clip: padding-box;
  font-size: 11px;
  font-family: inherit;
  color: inherit;
  cursor: pointer;
  outline: none;
  transition:
    transform 120ms ease,
    border-color 120ms ease,
    box-shadow 120ms ease;
}

.ely-swatch:hover {
  transform: scale(1.08);
}

.ely-swatch.is-active {
  border-color: var(--color-primary, #31cfa1);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-primary, #31cfa1) 35%, transparent);
}

.ely-swatch-auto {
  width: auto;
  padding: 0 10px;
  border-radius: 13px;
  background: transparent;
}

.ely-custom {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--color-text-secondary, rgba(148, 163, 184, 0.9));
  cursor: pointer;
}

.ely-color-input {
  width: 26px;
  height: 26px;
  padding: 0;
  border: 2px solid color-mix(in srgb, var(--color-text-main, #f8fafc) 22%, transparent);
  border-radius: 50%;
  background: transparent;
  cursor: pointer;
  overflow: hidden;
  appearance: none;
  -webkit-appearance: none;
}

.ely-color-input::-webkit-color-swatch-wrapper {
  padding: 0;
}

.ely-color-input::-webkit-color-swatch {
  border: 0;
  border-radius: 50%;
}

/* ===== 底部操作 ===== */
.ely-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding-top: 2px;
}
`;

// 描边颜色：默认按未唱颜色明暗自动取黑 / 白
const STROKE_PRESETS = [
  { value: "", label: "自动（按文字明暗取黑 / 白）" },
  { value: "#000000", label: "纯黑" },
  { value: "#ffffff", label: "纯白" },
  { value: "#0f172a", label: "墨蓝" },
  { value: "#1f2937", label: "深灰" },
  { value: "#64748b", label: "中灰" },
  { value: "#e2e8f0", label: "浅灰" },
  { value: "#ffd166", label: "暖黄" },
  { value: "#31cfa1", label: "薄荷" },
];

// 已唱部分：默认用应用强调色
const SUNG_PRESETS = [
  { value: "", label: "自动（强调色）" },
  { value: "#ffffff", label: "纯白" },
  { value: "#ffd166", label: "暖黄" },
  { value: "#ff8fab", label: "樱粉" },
  { value: "#31cfa1", label: "薄荷" },
  { value: "#38bdf8", label: "天蓝" },
  { value: "#a78bfa", label: "淡紫" },
  { value: "#ff8a3d", label: "暖橙" },
  { value: "#111827", label: "墨黑" },
];

// 未唱部分：默认跟随主题文字色；全部为不透明色，保证描边不被透底
const UNSUNG_PRESETS = [
  { value: "", label: "自动（主题文字色）" },
  { value: "#ffffff", label: "纯白" },
  { value: "#f1e9da", label: "米白" },
  { value: "#cbd5e1", label: "浅灰" },
  { value: "#94a3b8", label: "雾灰" },
  { value: "#bfdbfe", label: "浅蓝" },
  { value: "#ddd6fe", label: "淡紫" },
  { value: "#0f172a", label: "墨黑" },
  { value: "#334155", label: "深灰" },
];

const BACKGROUND_PRESETS = [
  { value: "#0b0f17", label: "石墨黑" },
  { value: "#111827", label: "午夜蓝" },
  { value: "#1e293b", label: "雾蓝" },
  { value: "#2f3b35", label: "松石" },
  { value: "#3b2333", label: "暮紫" },
  { value: "#5b2b23", label: "赭石" },
  { value: "#f5f1e8", label: "米白" },
  { value: "#ffffff", label: "纯白" },
];

const BACKGROUND_MODES = [
  { value: "transparent", label: "透明" },
  { value: "solid", label: "纯色" },
  { value: "glass", label: "玻璃" },
];

const LAYOUT_MODES = [
  { value: "vertical", label: "竖排" },
  { value: "horizontal", label: "横排" },
];

const HORIZONTAL_ANIM_MODES = [
  {
    value: "slide-x",
    label: "左右滑动",
    hint: "新句从右侧滑入，旧句向左滑出",
    icon: ["M4 12h16", "M8 8l-4 4 4 4", "M16 8l4 4-4 4"],
  },
  {
    value: "slide-y",
    label: "上下滚动",
    hint: "新句自下方滚入，旧句向上滚出",
    icon: ["M12 4v16", "M8 8l4-4 4 4", "M8 16l4 4 4-4"],
  },
];

const TABS = [
  { id: "background", label: "背景" },
  { id: "lyrics", label: "歌词" },
  { id: "layout", label: "布局" },
  { id: "general", label: "常规" },
];

const createSettingsComponent = (ctx) =>
  ctx.vue.defineComponent({
    name: "EarLyricSettings",
    setup() {
      const { computed, defineAsyncComponent, h, ref } = ctx.vue;
      const Button = defineAsyncComponent(ctx.ui.components.Button);
      const Slider = defineAsyncComponent(ctx.ui.components.Slider);
      const Switch = defineAsyncComponent(ctx.ui.components.Switch);

      const settings = computed(() => normalizeSettings(state?.settings));
      const tab = ref("background");

      const patch = (value) => {
        const next = { ...settings.value, ...value };
        // 切换排版方向时自动调整成合适的窗口比例
        if (value.layout && value.layout !== settings.value.layout) {
          if (value.layout === "horizontal") {
            next.width = clamp(Math.max(next.width, 480), ...WIDTH_LIMITS);
            next.height = clamp(260, ...HEIGHT_LIMITS);
          } else {
            next.width = clamp(Math.min(next.width, 220), ...WIDTH_LIMITS);
            next.height = clamp(Math.max(next.height, 520), ...HEIGHT_LIMITS);
          }
        }
        // 切换背景模式时给一组合适的默认透明度
        if (
          value.backgroundMode &&
          value.backgroundMode !== settings.value.backgroundMode
        ) {
          if (value.backgroundMode === "solid") next.backgroundOpacity = 100;
          if (value.backgroundMode === "glass") next.backgroundOpacity = 48;
        }
        // 全屏游戏显示依赖置顶；关掉置顶时同步关掉全屏游戏显示
        if (value.gameOverlay === true) next.alwaysOnTop = true;
        if (value.alwaysOnTop === false) next.gameOverlay = false;
        void saveSettings(ctx, next).catch((error) => {
          const message =
            error instanceof Error ? error.message : "耳畔歌词设置保存失败";
          ctx.toast.warning(message);
        });
      };

      // ===== 基础控件 =====

      const row = (label, key, hint = "") =>
        h("div", { class: "ely-row" }, [
          h("span", { class: "ely-copy" }, [
            h("span", label),
            hint ? h("small", hint) : null,
          ]),
          h(Switch, {
            modelValue: Boolean(settings.value[key]),
            "onUpdate:modelValue": (value) =>
              patch({ [key]: Boolean(value) }),
          }),
        ]);

      const field = (label, control, hint = "") =>
        h("div", { class: "ely-field" }, [
          h("span", label),
          control,
          hint ? h("p", { class: "ely-hint" }, hint) : null,
        ]);

      const slider = (key, min, max, suffix = "") =>
        h(Slider, {
          modelValue: Number(settings.value[key]),
          min,
          max,
          step: 1,
          showValue: true,
          valueSuffix: suffix,
          "onUpdate:modelValue": (value) =>
            patch({ [key]: Number(value) }),
        });

      const group = (title, children) =>
        h("section", { class: "ely-group" }, [
          title ? h("h3", { class: "ely-group-title" }, title) : null,
          ...children.filter(Boolean),
        ]);

      const colorPicker = (key, presets) =>
        h("div", { class: "ely-colors" }, [
          h(
            "div",
            { class: "ely-swatches" },
            presets.map((preset) => {
              const active =
                String(settings.value[key] || "").toLowerCase() ===
                preset.value.toLowerCase();
              return h(
                "button",
                {
                  type: "button",
                  class: [
                    "ely-swatch",
                    preset.value ? "" : "ely-swatch-auto",
                    active ? "is-active" : "",
                  ],
                  title: preset.label,
                  "aria-label": preset.label,
                  style: preset.value
                    ? { background: preset.value }
                    : undefined,
                  onClick: () => patch({ [key]: preset.value }),
                },
                preset.value ? null : "自动",
              );
            }),
          ),
          h("label", { class: "ely-custom", title: "自定义颜色" }, [
            h("input", {
              type: "color",
              class: "ely-color-input",
              value:
                settings.value[key] ||
                (key === "backgroundColor"
                  ? "#111827"
                  : key === "strokeColor"
                    ? "#000000"
                    : "#ffffff"),
              onInput: (event) =>
                patch({ [key]: String(event.target.value || "") }),
            }),
            h("span", "自定义"),
          ]),
        ]);

      // ===== 背景页 =====

      const previewFor = (mode) => {
        const color = settings.value.backgroundColor;
        const opacity = clamp(settings.value.backgroundOpacity, 0, 100) / 100;
        const alpha =
          mode === "glass" ? Math.max(opacity, 0.28) : opacity;
        const panelStyle =
          mode === "transparent"
            ? undefined
            : mode === "glass"
              ? {
                  backgroundColor: color + Math.round(alpha * 255).toString(16).padStart(2, "0"),
                  backdropFilter: "blur(4px) saturate(140%)",
                  WebkitBackdropFilter: "blur(4px) saturate(140%)",
                }
              : {
                  backgroundColor: color + Math.round(alpha * 255).toString(16).padStart(2, "0"),
                };
        return h(
          "span",
          { class: ["ely-preview", `is-${mode}`] },
          [
            h("span", { class: "ely-preview-panel", style: panelStyle }),
            h("span", { class: "ely-preview-text" }, "词"),
          ],
        );
      };

      const modeTiles = (key, modes, renderPreview) =>
        h(
          "div",
          { class: "ely-choices" },
          modes.map((mode) =>
            h(
              "button",
              {
                type: "button",
                class: [
                  "ely-choice",
                  settings.value[key] === mode.value ? "is-active" : "",
                ],
                onClick: () => patch({ [key]: mode.value }),
              },
              [renderPreview(mode.value), h("span", null, mode.label)],
            ),
          ),
        );

      const backgroundTab = () => {
        const mode = settings.value.backgroundMode;
        return [
          group("背景样式", [
            modeTiles("backgroundMode", BACKGROUND_MODES, previewFor),
            mode === "transparent"
              ? h(
                  "p",
                  { class: "ely-hint" },
                  "浮窗完全透明，只保留歌词文字。",
                )
              : null,
            mode === "glass"
              ? h(
                  "p",
                  { class: "ely-hint" },
                  "毛玻璃会模糊浮窗后方的画面，需配合半透明背景使用。",
                )
              : null,
          ]),
          mode === "transparent"
            ? null
            : group("背景外观", [
                field("背景颜色", colorPicker("backgroundColor", BACKGROUND_PRESETS)),
                field("不透明度", slider("backgroundOpacity", 0, 100, "%")),
                mode === "glass"
                  ? field("背景模糊度", slider("backgroundBlur", 0, 40, "px"))
                  : null,
                field("圆角", slider("backgroundRadius", 0, 32, "px")),
              ]),
        ];
      };

      // ===== 歌词页 =====

      const horizontalAnimTiles = () =>
        h(
          "div",
          { class: "ely-seg", role: "radiogroup", "aria-label": "横排换句动画" },
          HORIZONTAL_ANIM_MODES.map((mode) => {
            const active = settings.value.horizontalAnim === mode.value;
            return h(
              "button",
              {
                type: "button",
                role: "radio",
                class: ["ely-seg-btn", active ? "is-active" : ""],
                title: mode.hint,
                "aria-checked": active ? "true" : "false",
                "aria-label": `${mode.label}：${mode.hint}`,
                onClick: () => patch({ horizontalAnim: mode.value }),
              },
              [
                h(
                  "span",
                  { class: "ely-seg-icon", "aria-hidden": "true" },
                  [
                    h(
                      "svg",
                      {
                        viewBox: "0 0 24 24",
                        fill: "none",
                        stroke: "currentColor",
                        "stroke-width": "2",
                        "stroke-linecap": "round",
                        "stroke-linejoin": "round",
                      },
                      mode.icon.map((d) => h("path", { d })),
                    ),
                  ],
                ),
                h("span", null, mode.label),
                h("small", { class: "ely-seg-hint" }, mode.hint),
              ],
            );
          }),
        );

      const lyricsTab = () => [
        group("歌词颜色", [
          field(
            "已唱颜色",
            colorPicker("sungColor", SUNG_PRESETS),
            "逐字歌词中已经唱到的部分使用这个颜色。",
          ),
          field(
            "未唱颜色",
            colorPicker("unsungColor", UNSUNG_PRESETS),
            "逐字歌词中还没唱到的部分使用这个颜色；请选不透明色，否则描边会从字里透出来。",
          ),
          field(
            "描边颜色",
            colorPicker("strokeColor", STROKE_PRESETS),
            "整句歌词（已唱、未唱两段以及副列、上下句）统一使用这一种描边色；选「自动」时按未唱颜色的明暗取纯黑或纯白。",
          ),
        ]),
        group("文字样式", [
          field("字号", slider("fontSize", 20, 56, "px")),
          field("字间距", slider("letterSpacing", 0, 24, "px")),
          field(
            "描边宽度",
            slider("strokeWidth", 0, 8, "px"),
            "设为 0 可关闭描边；描边颜色会按歌词颜色亮度自动取黑 / 白。",
          ),
        ]),
        group("显示内容", [
          row("翻译 / 音译", "showSecondary"),
          row("上一句 / 下一句", "showPrevNext"),
          row(
            "换句动画",
            "animateSwitch",
            "新句滑入、旧句滑出并淡出；关闭后歌词直接切换。",
          ),
          field(
            "横排换句方向",
            horizontalAnimTiles(),
            settings.value.layout === "horizontal"
              ? "仅在横排排版下生效：左右滑动沿用原有动效，上下滚动让新句自下方滚入、旧句向上滚出。竖排始终使用左右滑入滑出。"
              : "当前为竖排排版，这项设置会在切换到横排后生效。",
          ),
        ]),
      ];

      // ===== 布局页 =====

      const layoutTiles = () =>
        h(
          "div",
          { class: "ely-choices" },
          LAYOUT_MODES.map((mode) =>
            h(
              "button",
              {
                type: "button",
                class: [
                  "ely-choice",
                  settings.value.layout === mode.value ? "is-active" : "",
                ],
                onClick: () => patch({ layout: mode.value }),
              },
              [
                h("span", { class: ["ely-preview", `is-${mode.value}`] }, [
                  h("span", {
                    class: ["ely-preview-text", "is-vertical"],
                    style:
                      mode.value === "horizontal"
                        ? { writingMode: "horizontal-tb", textOrientation: "mixed" }
                        : undefined,
                  }, "词"),
                ]),
                h("span", null, mode.label),
              ],
            ),
          ),
        );

      const anchorDotStyle = (value) => {
        const [vertical, horizontal] = String(value).split("-");
        const style = {};
        if (horizontal === "left") style.left = "8px";
        else if (horizontal === "right") style.right = "8px";
        else style.left = "calc(50% - 7px)";
        if (vertical === "top") style.top = "6px";
        else if (vertical === "bottom") style.top = "26px";
        else style.top = "16px";
        return style;
      };

      const anchorTiles = () =>
        h("div", { class: "ely-anchor-grid" }, [
          ...ANCHOR_MODES.map((mode) =>
            h(
              "button",
              {
                type: "button",
                class: [
                  "ely-anchor",
                  settings.value.anchor === mode.value ? "is-active" : "",
                ],
                title: mode.label,
                "aria-label": mode.label,
                "aria-pressed":
                  settings.value.anchor === mode.value ? "true" : "false",
                onClick: () => patch({ anchor: mode.value }),
              },
              [
                h("span", {
                  class: "ely-anchor-dot",
                  style: anchorDotStyle(mode.value),
                }),
                h("span", { class: "ely-anchor-label" }, mode.label),
              ],
            ),
          ),
          h(
            "button",
            {
              type: "button",
              class: [
                "ely-anchor-free",
                settings.value.anchor === "free" ? "is-active" : "",
              ],
              "aria-pressed":
                settings.value.anchor === "free" ? "true" : "false",
              style: { gridColumn: "1 / -1" },
              onClick: () => patch({ anchor: "free" }),
            },
            "自由拖动（不固定位置）",
          ),
        ]);

      const layoutTab = () => [
        group("固定位置", [
          anchorTiles(),
          field(
            "边缘间距",
            slider("anchorMargin", 0, 80, "px"),
            "贴近边缘的锚点会与屏幕边缘留出这段距离；「上方居中 / 下方居中 / 居中」等不含边缘含义的方向不受影响。",
          ),
          h(
            "p",
            { class: "ely-hint" },
            "选择锚点后窗口会立即定位并钉在那里，手动拖动松手后会自动归位；多显示器时按整个桌面范围计算，遇到没有屏幕覆盖的位置会由主程序收回到最近的可用边缘。想随意摆放就选「自由拖动」。",
          ),
        ]),
        group("排版方向", [
          layoutTiles(),
          h(
            "p",
            { class: "ely-hint" },
            "竖排自上而下排列；横排为常见的桌面歌词样式。切换时窗口会自动调整为合适的比例，仍可手动拉伸。",
          ),
        ]),
        group("窗口尺寸", [
          field("窗口宽度", slider("width", ...WIDTH_LIMITS, "px")),
          field("窗口高度", slider("height", ...HEIGHT_LIMITS, "px")),
        ]),
      ];

      // ===== 常规页 =====

      const generalTab = () => [
        group("浮窗", [
          row("启用耳畔歌词", "enabled"),
          row("插件加载时自动打开", "autoOpen"),
          row(
            "窗口置顶",
            "alwaysOnTop",
            "让歌词始终显示在其他窗口之上。",
          ),
        ]),
        group("锁定与鼠标穿透", [
          row(
            "锁定桌面歌词",
            "locked",
            "锁定后无法拖动浮窗，也会隐藏关闭按钮，避免误操作；在本页关闭开关即可解锁。",
          ),
          row(
            "鼠标穿透",
            "clickThrough",
            "开启后鼠标点击与滚轮会直接穿透到下层窗口，浮窗不再响应任何鼠标操作；需要回到本设置页关闭。",
          ),
        ]),
        group("全屏游戏", [
          row(
            "全屏游戏时显示",
            "gameOverlay",
            "持续保持歌词在最顶层，切换到全屏应用或游戏时仍会重新浮现（会自动开启窗口置顶）。建议游戏使用「无边框全屏」或「窗口化全屏」；独占全屏会绕过桌面合成器，任何悬浮窗都无法覆盖。",
          ),
        ]),
      ];

      // ===== 组装 =====

      const contentFor = (id) => {
        if (id === "background") return backgroundTab();
        if (id === "lyrics") return lyricsTab();
        if (id === "layout") return layoutTab();
        return generalTab();
      };

      return () =>
        h("div", { class: "ely-settings" }, [
          h("header", { class: "ely-head" }, [
            h("h2", "耳畔歌词"),
            h("p", "调整桌面歌词的背景、文字、排版与窗口行为，改动会实时同步到浮窗。"),
          ]),
          h(
            "nav",
            { class: "ely-tabs", role: "tablist" },
            TABS.map((item) =>
              h(
                "button",
                {
                  type: "button",
                  role: "tab",
                  class: ["ely-tab", tab.value === item.id ? "is-active" : ""],
                  "aria-selected": tab.value === item.id ? "true" : "false",
                  onClick: () => {
                    tab.value = item.id;
                  },
                },
                item.label,
              ),
            ),
          ),
          h("div", { class: "ely-body" }, contentFor(tab.value).filter(Boolean)),
          h("div", { class: "ely-actions" }, [
            h(
              Button,
              {
                variant: "primary",
                size: "xs",
                onClick: () => showWindow(ctx, settings.value),
              },
              { default: () => "打开浮窗" },
            ),
            h(
              Button,
              {
                variant: "outline",
                size: "xs",
                onClick: () => ctx.windows.hide(WINDOW_ID),
              },
              { default: () => "隐藏浮窗" },
            ),
            h(
              Button,
              {
                variant: "ghost",
                size: "xs",
                onClick: () => patch(DEFAULT_SETTINGS),
              },
              { default: () => "恢复默认" },
            ),
          ]),
        ]);
    },
  });

const registerSettings = (ctx) => {
  settingsDispose?.();
  settingsDispose = ctx.ui.settings.define({
    title: "耳畔歌词",
    description: "调整桌面歌词的背景、文字、排版与窗口行为。",
    component: createSettingsComponent(ctx),
  });
};

export async function activate(ctx) {
  state = ctx.vue.reactive({
    settings: normalizeSettings(await ctx.storage.get(STORAGE_KEY)),
  });

  setupSettingsChannel(ctx);
  settingsStyleDispose = ctx.css.inject(SETTINGS_CSS, {
    id: "vertical-lyric-scroll-clear-settings",
  });
  registerSettings(ctx);

  ctx.commands.register("show", () => showWindow(ctx), {
    title: "打开耳畔歌词",
  });
  ctx.commands.register("hide", () => ctx.windows.hide(WINDOW_ID), {
    title: "隐藏耳畔歌词",
  });

  if (state.settings.enabled && state.settings.autoOpen) {
    await showWindow(ctx, state.settings).catch((error) => {
      console.warn("[vertical-lyric-scroll-clear] 自动打开浮窗失败", error);
    });
  }
}

export async function deactivate(ctx) {
  settingsDispose?.();
  settingsDispose = null;
  settingsStyleDispose?.();
  settingsStyleDispose = null;
  channel?.close();
  channel = null;
  await ctx?.windows?.close?.(WINDOW_ID).catch(() => undefined);
  state = null;
}
