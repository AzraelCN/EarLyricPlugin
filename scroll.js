const STORAGE_KEY = "settings";
const CHANNEL_NAME = "echo-plugin:vertical-lyric-scroll-clear:settings";

// 与主程序 DesktopLyricView.vue 对齐的阈值常量
const LYRIC_LOOKAHEAD = 150;
const SYNC_THRESHOLD = 300;
const PLAYBACK_STALE_THRESHOLD = 1800;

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

const ANCHOR_VALUES = [
  "free",
  "top-left",
  "top-center",
  "top-right",
  "center-left",
  "center",
  "center-right",
  "bottom-left",
  "bottom-center",
  "bottom-right",
];

// 锚点对应的水平 / 垂直比例（0 = 靠左/靠上，1 = 靠右/靠下）
const anchorRatio = (anchor) => {
  const [vertical, horizontal] = String(anchor).split("-");
  return {
    x: horizontal === "left" ? 0 : horizontal === "right" ? 1 : 0.5,
    y: vertical === "top" ? 0 : vertical === "bottom" ? 1 : 0.5,
  };
};

const clamp = (value, min, max) =>
  Math.max(min, Math.min(max, Number(value) || 0));

const isHexColor = (value) => /^#[0-9a-f]{6}$/i.test(String(value || ""));

const hexToRgba = (hex, alpha) => {
  const value = String(hex).slice(1);
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

// 感知亮度（0-1），用于自动决定描边用黑还是用白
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
    backgroundMode: pick(
      ["transparent", "solid", "glass"],
      "backgroundMode",
    ),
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
    horizontalAnim: pick(["slide-x", "slide-y"], "horizontalAnim"),
    showSecondary: source.showSecondary ?? DEFAULT_SETTINGS.showSecondary,
    showPrevNext: source.showPrevNext ?? DEFAULT_SETTINGS.showPrevNext,
  };
};

const settingsKey = (settings) => JSON.stringify(normalizeSettings(settings));

const getWindowSize = (settings) => ({
  width: Math.round(clamp(settings.width, ...WIDTH_LIMITS)),
  height: Math.round(clamp(settings.height, ...HEIGHT_LIMITS)),
});

// ===== 歌词时间推算纯函数（对齐主程序）=====

const getLineStartMs = (line) => {
  const charStart = line?.characters?.[0]?.startTime;
  if (Number.isFinite(charStart)) return charStart;
  return Math.round((Number(line?.time) || 0) * 1000);
};

const calculateLineIndex = (lines, seekMs) => {
  if (!Array.isArray(lines) || lines.length === 0) return -1;
  let index = -1;
  let low = 0;
  let high = lines.length - 1;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    if (seekMs >= getLineStartMs(lines[mid])) {
      index = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return index;
};

const getPreferredSecondary = (lyric, line) => {
  if (!lyric || !line) return "";
  const translated = String(line.translated || "").trim();
  const romanized = String(line.romanized || "").trim();
  const wantsTranslation = lyric.wantTranslation && lyric.hasTranslation;
  const wantsRomanization = lyric.wantRomanization && lyric.hasRomanization;
  if (wantsTranslation && wantsRomanization) {
    return [translated, romanized].filter(Boolean).join(" / ");
  }
  if (wantsRomanization) return romanized || translated;
  if (wantsTranslation) return translated || romanized;
  return translated || romanized;
};

const isYrcLine = (line) => (line?.characters?.length ?? 0) > 1;

// ===== SVG 图标 =====

const svgIcon = (h, name) => {
  const common = {
    class: "vls-icon",
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "2.2",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  };
  const path = (d, extra = {}) => h("path", { d, ...extra });

  if (name === "close") {
    return h("svg", common, [path("M18 6 6 18"), path("M6 6l12 12")]);
  }
  return h("svg", common, [path("M12 2v20")]);
};

export function activateWindow(ctx) {
  const {
    computed,
    createApp,
    h,
    onBeforeUnmount,
    onMounted,
    reactive,
    ref,
    watch,
  } = ctx.vue;

  const App = {
    name: "VerticalLyricScrollWindow",
    setup() {
      const snapshot = ref(null);
      const settings = reactive(normalizeSettings(DEFAULT_SETTINGS));
      const lastSettingsKey = ref(settingsKey(settings));

      // —— 锚点时间（毫秒）与锚点帧时间，用于插值推进（对齐主程序）——
      let baseMs = 0;
      let anchorTick = 0;
      let lastPlaybackUpdateTick = 0;
      // 实时播放进度（毫秒）- 非响应式以提升性能
      let playSeekMsRaw = 0;
      // 当前行索引 - 仅行号变化时才触发 Vue 重渲染
      const activeLineIndex = ref(-1);

      // —— DOM 引用缓存，避免每帧 querySelectorAll ——
      let cachedYrcElements = [];
      let cachedYrcLineKey = "";

      let disposeSnapshot = null;
      let settingsTimer = 0;
      let rafId = 0;
      let rafPaused = true;
      let channel = null;

      // —— 切换动画：上一条歌词快照（离场层）与入场动画序号 ——
      const ghost = ref(null);
      const enterSeq = ref(0);
      let ghostSeq = 0;
      let ghostTimer = 0;
      const lastShown = { primary: "", secondary: "" };

      // ===== 设置同步 =====

      const applySettings = async (value) => {
        const next = normalizeSettings(value);
        const nextKey = settingsKey(next);
        if (nextKey === lastSettingsKey.value) return;
        Object.assign(settings, next);
        lastSettingsKey.value = nextKey;
      };

      const broadcastSettings = () => {
        if (!channel) return;
        try {
          channel.postMessage({
            type: "settings",
            settings: normalizeSettings({ ...settings }),
          });
        } catch (error) {
          console.warn("[vertical-lyric-scroll-clear] 同步设置失败", error);
        }
      };

      const saveSettings = async (value) => {
        const next = normalizeSettings(value);
        Object.assign(settings, next);
        lastSettingsKey.value = settingsKey(next);
        await ctx.storage.set(STORAGE_KEY, next);
        broadcastSettings();
        return next;
      };

      const refreshSettings = async () => {
        try {
          await applySettings(await ctx.storage.get(STORAGE_KEY));
        } catch (error) {
          console.warn("[vertical-lyric-scroll-clear] 读取设置失败", error);
        }
      };

      // ===== computed =====

      const lyric = computed(() => snapshot.value?.lyric ?? null);
      const playback = computed(() => snapshot.value?.playback ?? null);
      const appearance = computed(
        () =>
          snapshot.value?.appearance ?? {
            isDark: true,
            accentColor: "#31cfa1",
          },
      );
      const hasBackdrop = computed(
        () => settings.backgroundMode !== "transparent",
      );
      // 有背景时按背景色亮度决定文字明暗；透明时跟随应用外观
      const theme = computed(() => {
        if (hasBackdrop.value) {
          return getLuminance(settings.backgroundColor) > 0.55
            ? "light"
            : "dark";
        }
        return appearance.value.isDark ? "dark" : "light";
      });
      const activeLine = computed(() => {
        const lines = lyric.value?.lines ?? [];
        const index = activeLineIndex.value;
        return index >= 0 ? (lines[index] ?? null) : null;
      });
      const prevLine = computed(() => {
        const lines = lyric.value?.lines ?? [];
        const index = activeLineIndex.value - 1;
        return index >= 0 ? (lines[index] ?? null) : null;
      });
      const nextLine = computed(() => {
        const lines = lyric.value?.lines ?? [];
        const index = activeLineIndex.value + 1;
        return index > 0 ? (lines[index] ?? null) : null;
      });
      const primaryText = computed(() => {
        if (lyric.value?.isLoading) return lyric.value.tips || "歌词加载中...";
        const lineText = String(activeLine.value?.text || "").trim();
        if (lineText) return lineText;
        return playback.value?.title || "EchoMusic";
      });
      const secondaryText = computed(() => {
        if (!settings.showSecondary) return "";
        return getPreferredSecondary(lyric.value, activeLine.value);
      });
      const prevText = computed(() => {
        if (!settings.showPrevNext) return "";
        return String(prevLine.value?.text || "").trim();
      });
      const nextText = computed(() => {
        if (!settings.showPrevNext) return "";
        return String(nextLine.value?.text || "").trim();
      });
      const isHorizontal = computed(() => settings.layout === "horizontal");
      const customSung = computed(() =>
        isHexColor(settings.sungColor) ? settings.sungColor : "",
      );
      const customUnsung = computed(() =>
        isHexColor(settings.unsungColor) ? settings.unsungColor : "",
      );
      // 已唱颜色：自定义优先，否则用应用强调色
      const playedColor = computed(
        () => customSung.value || appearance.value.accentColor || "#31cfa1",
      );
      // 未唱颜色：自定义优先，否则跟随主题文字色；必须不透明，避免下层描边透出来
      const unplayedColor = computed(
        () =>
          customUnsung.value || (theme.value === "light" ? "#0f172a" : "#ffffff"),
      );
      // 普通歌词（无逐字进度）用已唱色或主题文字色，不用强调色，避免整句变成强调绿
      const textColor = computed(
        () =>
          customSung.value ||
          (theme.value === "light" ? "#0f172a" : "#f8fafc"),
      );
      const backdropStyle = computed(() => {
        if (!hasBackdrop.value) return null;
        const alpha = clamp(settings.backgroundOpacity, 0, 100) / 100;
        const base = {
          backgroundColor: hexToRgba(settings.backgroundColor, alpha),
          borderRadius: `${settings.backgroundRadius}px`,
        };
        if (settings.backgroundMode !== "glass") return base;
        const filter = `blur(${settings.backgroundBlur}px) saturate(150%)`;
        return {
          ...base,
          backdropFilter: filter,
          WebkitBackdropFilter: filter,
          border:
            theme.value === "light"
              ? "1px solid rgba(255, 255, 255, 0.55)"
              : "1px solid rgba(255, 255, 255, 0.16)",
          boxShadow:
            theme.value === "light"
              ? "0 12px 32px rgba(15, 23, 42, 0.14), inset 0 1px 0 rgba(255, 255, 255, 0.65)"
              : "0 12px 32px rgba(0, 0, 0, 0.30), inset 0 1px 0 rgba(255, 255, 255, 0.14)",
        };
      });
      // 描边颜色整句统一：自定义优先；自动时按未唱颜色亮度取纯黑 / 纯白
      const strokeColor = computed(() => {
        if (isHexColor(settings.strokeColor)) return settings.strokeColor;
        return getLuminance(unplayedColor.value) > 0.5 ? "#000000" : "#ffffff";
      });

      // ===== 锚点同步（对齐主程序 syncAnchor）=====

      const syncAnchor = (force = false) => {
        const state = playback.value;
        if (!state) return;
        lastPlaybackUpdateTick = performance.now();
        const newBaseMs = Math.round((state.currentTime || 0) * 1000);
        const ipcDelay =
          performance.now() - (state.updatedAt || performance.now());
        const compensated =
          ipcDelay > 0 && ipcDelay < 1000 ? newBaseMs + ipcDelay : newBaseMs;
        if (force || Math.abs(compensated - playSeekMsRaw) > SYNC_THRESHOLD) {
          baseMs = compensated;
          anchorTick = performance.now();
          playSeekMsRaw = compensated;
        }
        if (!state.isPlaying) {
          baseMs = newBaseMs;
          anchorTick = performance.now();
        }
      };

      // ===== 逐字高亮 DOM 手动更新（对齐主程序 updateYrcDomManual）=====

      const updateYrcDomManual = () => {
        const idx = activeLineIndex.value;
        const line = activeLine.value;
        if (!line || !isYrcLine(line)) {
          cachedYrcElements = [];
          cachedYrcLineKey = "";
          return;
        }

        const key = `${idx}-${lyric.value?.trackId || ""}-${settings.layout}`;
        if (key !== cachedYrcLineKey) {
          const container = ctx.container.querySelector(
            ".vls-primary .vls-fill",
          );
          if (container) {
            cachedYrcElements = Array.from(
              container.querySelectorAll(".vls-word"),
            );
            cachedYrcLineKey = key;
          } else {
            cachedYrcElements = [];
            cachedYrcLineKey = "";
          }
        }

        if (cachedYrcElements.length === 0) return;

        const seekMs =
          playSeekMsRaw +
          Number(lyric.value?.timeOffset || 0) +
          LYRIC_LOOKAHEAD;
        const characters = line.characters;

        for (let i = 0; i < cachedYrcElements.length; i++) {
          const char = characters[i];
          const el = cachedYrcElements[i];
          if (!char || !el) continue;
          const duration = Math.max(
            (char.endTime || 0) - (char.startTime || 0),
            0.001,
          );
          const progress = Math.max(
            Math.min((seekMs - (char.startTime || 0)) / duration, 1),
            0,
          );
          if (isHorizontal.value) {
            el.style.backgroundPositionX = `${100 - progress * 100}%`;
            el.style.backgroundPositionY = "0%";
          } else {
            el.style.backgroundPositionY = `${100 - progress * 100}%`;
            el.style.backgroundPositionX = "0%";
          }
        }
      };

      // ===== RAF 主循环（对齐主程序 useRafFn）=====

      const rafLoop = () => {
        if (rafPaused) return;
        const state = playback.value;
        const now = performance.now();
        const hasFresh =
          now - lastPlaybackUpdateTick <= PLAYBACK_STALE_THRESHOLD;
        if (state?.isPlaying && hasFresh) {
          playSeekMsRaw =
            baseMs + (now - anchorTick) * (state.playbackRate || 1);
        } else {
          playSeekMsRaw = baseMs;
        }

        const seekMs = playSeekMsRaw + Number(lyric.value?.timeOffset || 0);
        const next = calculateLineIndex(lyric.value?.lines ?? [], seekMs);
        if (next !== activeLineIndex.value && next >= 0) {
          activeLineIndex.value = next;
        }

        updateYrcDomManual();
        rafId = window.requestAnimationFrame(rafLoop);
      };

      const resumeRaf = () => {
        if (!rafPaused) return;
        rafPaused = false;
        rafId = window.requestAnimationFrame(rafLoop);
      };

      const pauseRaf = () => {
        rafPaused = true;
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      };

      // ===== 窗口与鼠标策略 =====

      // —— 固定位置 ——
      // ctx.window.move() 返回 { ok, bounds }，bounds 是主进程按显示器范围
      // clamp 之后的真实坐标。用两个极端坐标探测出窗口左上角的可用范围，
      // 就无需自己处理 DPI 缩放与多显示器换算。
      let displayRange = null;
      let anchorApplying = false;
      let anchorPending = false;

      const probeDisplayRange = async (size) => {
        const EXTREME = 1e7;
        const first = await ctx.window
          .move({ x: -EXTREME, y: -EXTREME, ...size })
          .catch(() => null);
        const second = await ctx.window
          .move({ x: EXTREME, y: EXTREME, ...size })
          .catch(() => null);
        const a = first?.ok ? first.bounds : null;
        const b = second?.ok ? second.bounds : null;
        if (!a || !b) return null;
        return { minX: a.x, minY: a.y, maxX: b.x, maxY: b.y };
      };

      const anchorBounds = (range, size) => {
        const ratio = anchorRatio(settings.anchor);
        const margin = clamp(settings.anchorMargin, 0, 80);
        const offsetX = ratio.x === 0 ? margin : ratio.x === 1 ? -margin : 0;
        const offsetY = ratio.y === 0 ? margin : ratio.y === 1 ? -margin : 0;
        return {
          x: Math.round(
            range.minX + (range.maxX - range.minX) * ratio.x + offsetX,
          ),
          y: Math.round(
            range.minY + (range.maxY - range.minY) * ratio.y + offsetY,
          ),
          ...size,
        };
      };

      const applyAnchor = async (force = false) => {
        if (settings.anchor === "free") return;
        if (anchorApplying) {
          anchorPending = true;
          return;
        }
        anchorApplying = true;
        try {
          const size = getWindowSize(settings);
          if (force || !displayRange) {
            displayRange = await probeDisplayRange(size);
          }
          if (!displayRange) return;
          await ctx.window
            .move(anchorBounds(displayRange, size))
            .catch(() => undefined);
        } finally {
          anchorApplying = false;
          if (anchorPending) {
            anchorPending = false;
            void applyAnchor(force);
          }
        }
      };

      const syncWindowSize = () => {
        // 固定位置由 applyAnchor 连尺寸一起定位，避免两次 setBounds 互相覆盖
        if (settings.anchor !== "free") return;
        void ctx.window.move(getWindowSize(settings)).catch(() => undefined);
      };

      // —— 鼠标穿透：把整扇窗口设为忽略鼠标事件（点击 / 滚轮落到下层窗口）——
      let appliedClickThrough = null;
      const syncClickThrough = (force = false) => {
        const ignore = Boolean(settings.clickThrough);
        if (!force && ignore === appliedClickThrough) return;
        appliedClickThrough = ignore;
        try {
          Promise.resolve(
            ctx.window?.setIgnoreMouseEvents?.(ignore),
          ).catch(() => undefined);
        } catch (error) {
          console.warn("[vertical-lyric-scroll-clear] 设置鼠标穿透失败", error);
        }
      };

      // —— 全屏游戏显示：周期性重申置顶（screen-saver 层级），
      //    全屏应用 / 游戏切换后把歌词重新抬回最前 ——
      let topmostTimer = 0;
      const gameOverlayActive = () =>
        Boolean(settings.enabled && settings.gameOverlay && settings.alwaysOnTop);

      const assertTopmost = () => {
        // 窗口被隐藏 / 最小化时不要把它重新 show 出来
        if (document.hidden) return;
        if (!gameOverlayActive()) return;
        try {
          Promise.resolve(ctx.window?.setAlwaysOnTop?.(true)).catch(
            () => undefined,
          );
        } catch (error) {
          console.warn("[vertical-lyric-scroll-clear] 重申窗口置顶失败", error);
        }
      };

      const stopTopmostKeeper = () => {
        if (!topmostTimer) return;
        window.clearInterval(topmostTimer);
        topmostTimer = 0;
      };

      const syncTopmostKeeper = () => {
        if (!gameOverlayActive()) {
          stopTopmostKeeper();
          return;
        }
        assertTopmost();
        if (!topmostTimer) {
          topmostTimer = window.setInterval(assertTopmost, 2000);
        }
      };

      const onVisibilityChange = () => {
        if (!document.hidden) assertTopmost();
      };

      document.addEventListener("visibilitychange", onVisibilityChange);

      // ===== JS 拖动（替代 -webkit-app-region: drag，规避透明窗口残影）=====

      let dragState = null;
      let dragRafId = 0;
      let dragPending = null;

      const flushDrag = () => {
        dragRafId = 0;
        if (!dragState || !dragPending) return;
        const { x, y, width, height } = dragPending;
        dragPending = null;
        void ctx.window.move({ x, y, width, height }).catch(() => undefined);
      };

      const onPointerMove = (event) => {
        if (!dragState) return;
        const deltaX = event.screenX - dragState.startX;
        const deltaY = event.screenY - dragState.startY;
        if (
          !dragState.hasMoved &&
          (Math.abs(deltaX) > 3 || Math.abs(deltaY) > 3)
        ) {
          dragState.hasMoved = true;
        }
        if (dragState.hasMoved) {
          dragPending = {
            x: Math.round(dragState.startWinX + deltaX),
            y: Math.round(dragState.startWinY + deltaY),
            width: dragState.startWinWidth,
            height: dragState.startWinHeight,
          };
          if (!dragRafId) {
            dragRafId = window.requestAnimationFrame(flushDrag);
          }
        }
      };

      const onPointerUp = () => {
        document.removeEventListener("pointermove", onPointerMove);
        document.removeEventListener("pointerup", onPointerUp);
        document.removeEventListener("pointercancel", onPointerUp);
        const moved = Boolean(dragState?.hasMoved);
        if (dragRafId) {
          window.cancelAnimationFrame(dragRafId);
          dragRafId = 0;
          // 固定位置下丢弃这次拖动的结果，松手后由 applyAnchor 归位
          if (moved && settings.anchor !== "free") dragPending = null;
          else flushDrag();
        }
        dragState = null;
        dragPending = null;
        if (moved && settings.anchor !== "free") void applyAnchor();
      };

      const onBodyPointerDown = async (event) => {
        if (event.button !== 0) return;
        // 锁定后不可拖动；鼠标穿透时本来也收不到事件
        if (settings.locked || settings.clickThrough) return;
        const bounds = await ctx.window.getBounds();
        if (!bounds) return;
        dragState = {
          startX: event.screenX,
          startY: event.screenY,
          startWinX: bounds.x,
          startWinY: bounds.y,
          startWinWidth: bounds.width,
          startWinHeight: bounds.height,
          hasMoved: false,
        };
        document.addEventListener("pointermove", onPointerMove);
        document.addEventListener("pointerup", onPointerUp);
        document.addEventListener("pointercancel", onPointerUp);
        event.preventDefault();
      };

      // ===== 生命周期 =====

      onMounted(async () => {
        await refreshSettings();
        syncWindowSize();
        void applyAnchor(true);
        syncClickThrough(true);
        syncTopmostKeeper();

        try {
          snapshot.value = await ctx.nowPlaying.getSnapshot();
          syncAnchor(true);
          if (playback.value?.isPlaying) resumeRaf();
        } catch (error) {
          console.warn("[vertical-lyric-scroll-clear] 读取播放快照失败", error);
        }

        disposeSnapshot = ctx.nowPlaying.onSnapshot((next) => {
          snapshot.value = next;
          syncAnchor();
          if (playback.value?.isPlaying) {
            resumeRaf();
          } else {
            baseMs = playSeekMsRaw;
            anchorTick = performance.now();
            pauseRaf();
          }
        });

        settingsTimer = window.setInterval(refreshSettings, 900);

        if (typeof BroadcastChannel === "function") {
          channel = new BroadcastChannel(CHANNEL_NAME);
          channel.onmessage = (event) => {
            const payload = event.data;
            if (payload?.type === "settings")
              void applySettings(payload.settings);
          };
        }
      });

      onBeforeUnmount(() => {
        disposeSnapshot?.();
        if (settingsTimer) window.clearInterval(settingsTimer);
        if (ghostTimer) window.clearTimeout(ghostTimer);
        stopTopmostKeeper();
        document.removeEventListener("visibilitychange", onVisibilityChange);
        if (appliedClickThrough) {
          try {
            Promise.resolve(ctx.window?.setIgnoreMouseEvents?.(false)).catch(
              () => undefined,
            );
          } catch {
            // ignore
          }
        }
        pauseRaf();
        channel?.close();
      });

      watch(() => [settings.anchor, settings.anchorMargin], () => {
        void applyAnchor();
      });
      watch(() => [settings.width, settings.height], () => {
        if (settings.anchor === "free") syncWindowSize();
        else void applyAnchor(true); // 尺寸变化会让探测出的可用范围失效
      });
      watch(
        () => settings.clickThrough,
        () => syncClickThrough(),
      );
      watch(
        () => [settings.enabled, settings.gameOverlay, settings.alwaysOnTop],
        () => syncTopmostKeeper(),
      );
      // 行切换时清空 DOM 缓存，下一帧 RAF 会重新查询
      watch(activeLineIndex, () => {
        cachedYrcLineKey = "";
      });
      // 排版方向切换时同样清空逐字缓存，并按新方向重绘渐变
      watch(
        () => settings.layout,
        () => {
          cachedYrcLineKey = "";
        },
      );

      // 当前应展示内容的标识（换行 / 换曲 / 加载状态变化都会变化）
      const displayKey = computed(() => {
        const lines = lyric.value?.lines ?? [];
        const line =
          activeLineIndex.value >= 0 ? lines[activeLineIndex.value] : null;
        return [
          lyric.value?.trackId || "",
          activeLineIndex.value,
          line?.text || "",
          playback.value?.title || "",
          lyric.value?.isLoading ? 1 : 0,
        ].join("|");
      });

      // 内容切换：记录离场快照并触发入场动画
      watch(displayKey, () => {
        enterSeq.value += 1;
        if (!settings.animateSwitch || !lastShown.primary) {
          ghost.value = null;
          return;
        }
        ghost.value = {
          id: ++ghostSeq,
          primary: lastShown.primary,
          secondary: lastShown.secondary,
          accent: textColor.value,
        };
        if (ghostTimer) window.clearTimeout(ghostTimer);
        ghostTimer = window.setTimeout(() => {
          ghost.value = null;
          ghostTimer = 0;
        }, 360);
      });

      // ===== 渲染 =====

      // 描边层 + 填充层：两层放同一份内容、叠在同一个网格单元格，
      // 排版完全由同一份节点决定，避免伪元素复制的文字与正文错位
      const textLayers = (fill, stroke) => [
        h("span", { class: "vls-stroke", "aria-hidden": "true" }, stroke ?? fill),
        h("span", { class: "vls-fill" }, fill),
      ];

      const renderPrimary = () => {
        const line = activeLine.value;
        const characters = line?.characters;
        if (Array.isArray(characters) && characters.length > 0) {
          const played = playedColor.value;
          const unplayed = unplayedColor.value;
          const wordStyle = isHorizontal.value
            ? {
                backgroundImage: `linear-gradient(to right, ${played} 50%, ${unplayed} 50%)`,
                backgroundSize: "200% 100%",
                backgroundRepeat: "no-repeat",
                backgroundClip: "text",
                WebkitBackgroundClip: "text",
                color: "transparent",
                backgroundPositionX: "100%",
              }
            : {
                backgroundImage: `linear-gradient(to bottom, ${played} 50%, ${unplayed} 50%)`,
                backgroundSize: "100% 200%",
                backgroundRepeat: "no-repeat",
                backgroundClip: "text",
                WebkitBackgroundClip: "text",
                color: "transparent",
                backgroundPositionY: "100%",
              };
          const fillSpans = characters.map((char, index) =>
            h(
              "span",
              {
                class: "vls-word",
                key: `${index}-${char.text || ""}`,
                style: wordStyle,
              },
              char.text || "",
            ),
          );
          const strokeSpans = characters.map((char, index) =>
            h(
              "span",
              {
                class: "vls-word",
                key: `${index}-${char.text || ""}`,
              },
              char.text || "",
            ),
          );
          return h(
            "div",
            { class: "vls-primary", key: primaryText.value },
            textLayers(fillSpans, strokeSpans),
          );
        }
        return h(
          "div",
          { class: "vls-primary" },
          textLayers(primaryText.value),
        );
      };

      const iconButton = (title, icon, onClick, options = {}) =>
        h(
          "button",
          {
            class: [
              "vls-control",
              options.className || "",
              options.active ? "is-active" : "",
            ],
            type: "button",
            title,
            onClick: (event) => {
              event.stopPropagation();
              onClick(event);
            },
          },
          [svgIcon(h, icon)],
        );

      return () => {
        const playing = Boolean(playback.value?.isPlaying);
        const accent = appearance.value.accentColor || "#31cfa1";
        const style = {
          "--vls-accent": accent,
          "--vls-font-size": `${settings.fontSize}px`,
          "--vls-letter-spacing": `${settings.letterSpacing}px`,
          "--vls-stroke-width": `${settings.strokeWidth}px`,
          "--vls-stroke-color": strokeColor.value,
          color: textColor.value,
          fontFamily: appearance.value.fontFamily || undefined,
        };

        const ghostLayer = ghost.value;
        const currentPrimary = primaryText.value;
        const currentSecondary = secondaryText.value;
        lastShown.primary = currentPrimary;
        lastShown.secondary = currentSecondary;

        return h(
          "div",
          {
            class: [
              "vls-scroll",
              playing ? "is-playing" : "is-paused",
              settings.animateSwitch ? "is-animated" : "",
              settings.locked ? "is-locked" : "",
              settings.clickThrough ? "is-click-through" : "",
            ],
            "data-theme": theme.value,
            "data-layout": isHorizontal.value ? "horizontal" : "vertical",
            // 仅在横排时生效；竖排保持原有左右滑入滑出
            "data-anim":
              isHorizontal.value && settings.horizontalAnim === "slide-y"
                ? "slide-y"
                : "slide-x",
            style,
          },
          [
            backdropStyle.value
              ? h("div", { class: "vls-backdrop", style: backdropStyle.value })
              : null,
            h("div", { class: "vls-body", onPointerdown: onBodyPointerDown }, [
              prevText.value
                ? h(
                    "div",
                    {
                      class: "vls-prev",
                      title: prevText.value,
                      key: `prev-${enterSeq.value}`,
                    },
                    textLayers(prevText.value),
                  )
                : null,
              h("div", { class: "vls-stage" }, [
                h(
                  "div",
                  { class: "vls-current", key: `current-${enterSeq.value}` },
                  [
                    renderPrimary(),
                    currentSecondary
                      ? h(
                          "div",
                          {
                            class: "vls-secondary",
                            title: currentSecondary,
                          },
                          textLayers(currentSecondary),
                        )
                      : null,
                  ],
                ),
                ghostLayer
                  ? h(
                      "div",
                      {
                        class: "vls-ghost",
                        key: `ghost-${ghostLayer.id}`,
                        "aria-hidden": "true",
                      },
                      [
                        h(
                          "div",
                          {
                            class: "vls-ghost-primary",
                            style: { color: ghostLayer.accent },
                          },
                          textLayers(ghostLayer.primary),
                        ),
                        ghostLayer.secondary
                          ? h(
                              "div",
                              { class: "vls-ghost-secondary" },
                              textLayers(ghostLayer.secondary),
                            )
                          : null,
                      ],
                    )
                  : null,
              ]),
              nextText.value
                ? h(
                    "div",
                    {
                      class: "vls-next",
                      title: nextText.value,
                      key: `next-${enterSeq.value}`,
                    },
                    textLayers(nextText.value),
                  )
                : null,
            ]),
            settings.locked || settings.clickThrough
              ? null
              : h("div", { class: "vls-controls" }, [
                  iconButton("关闭", "close", () => ctx.window.close()),
                ]),
          ],
        );
      };
    },
  };

  const app = createApp(App);
  app.mount(ctx.container);
  ctx.dispose(() => app.unmount());
}
