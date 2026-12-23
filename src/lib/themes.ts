import type {
  AppSettings,
  CustomColors,
  OverviewWidgets,
  ProcessColumnVisibility,
} from "../types/models";

export interface ThemePalette {
  bgApp: string;
  bgSidebar: string;
  bgSurface: string;
  bgElevated: string;
  bgHover: string;
  borderSubtle: string;
  borderStrong: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accentPrimary: string;
  accentCpu: string;
  accentMem: string;
  accentDisk: string;
  accentNet: string;
  accentGpu: string;
  accentDanger: string;
  accentWarn: string;
}

export interface ThemePreset {
  id: string;
  name: string;
  description: string;
  recommendedMode: "dark" | "light";
  dark: ThemePalette;
  light: ThemePalette;
}

export const DEFAULT_CUSTOM_COLORS: CustomColors = {
  accentPrimary: null,
  bgApp: null,
  bgSidebar: null,
  bgSurface: null,
  bgElevated: null,
  accentCpu: null,
  accentMem: null,
  accentDisk: null,
  accentNet: null,
  accentGpu: null,
  accentDanger: null,
};

export const DEFAULT_OVERVIEW_WIDGETS: OverviewWidgets = {
  showPerCoreBars: true,
  showDiskCard: true,
  showNetworkCard: true,
  showGpuSection: true,
  showTopConsumers: true,
};

export const DEFAULT_PROCESS_COLUMNS: ProcessColumnVisibility = {
  status: true,
  disk: true,
  gpu: true,
  priority: true,
  user: false,
};

export const DEFAULT_SETTINGS: AppSettings = {
  refreshIntervalMs: 1500,
  theme: "dark",
  defaultProcessView: "flat",
  confirmBeforeKill: true,
  profilePollIntervalMs: 5000,
  themePreset: "slate",
  customColors: { ...DEFAULT_CUSTOM_COLORS },
  uiDensity: "comfortable",
  fontScale: 100,
  cornerRadius: "rounded",
  sidebarMode: "expanded",
  sidebarPosition: "left",
  showSidebarGauges: true,
  defaultTab: "overview",
  chartStyle: "area",
  showChartGrid: true,
  chartHistoryPoints: 60,
  overviewColumns: "auto",
  overviewWidgets: { ...DEFAULT_OVERVIEW_WIDGETS },
  processColumns: { ...DEFAULT_PROCESS_COLUMNS },
  unitSystem: "binary",
  use24HourTime: true,
  portsRefreshIntervalMs: 3000,
  minimizeToTray: true,
  showTrayTooltipMetrics: true,
  hudAlwaysOnTop: true,
  hudOpacity: 94,
  hudShowGpu: true,
  hudShowNet: true,
  hudShowDisk: false,
  launchAtLogin: false,
  startMinimizedToTray: false,
  globalHotkeysEnabled: true,
  hotkeyShowMain: "Ctrl+Alt+B",
  hotkeyToggleHud: "Ctrl+Alt+H",
  checkUpdatesOnStartup: true,
};

export const ACCENT_SWATCHES: Array<{ label: string; hex: string }> = [
  { label: "Sky", hex: "#38bdf8" },
  { label: "Cyan", hex: "#22d3ee" },
  { label: "Blue", hex: "#3b82f6" },
  { label: "Teal", hex: "#14b8a6" },
  { label: "Emerald", hex: "#10b981" },
  { label: "Lime", hex: "#84cc16" },
  { label: "Amber", hex: "#f59e0b" },
  { label: "Orange", hex: "#fb923c" },
  { label: "Rose", hex: "#fb7185" },
  { label: "Slate", hex: "#94a3b8" },
];

const DEFAULT_LIGHT_PALETTE: ThemePalette = {
  bgApp: "#f3f5f8",
  bgSidebar: "#e9edf3",
  bgSurface: "#ffffff",
  bgElevated: "#f1f5f9",
  bgHover: "rgba(15, 23, 42, 0.06)",
  borderSubtle: "rgba(15, 23, 42, 0.12)",
  borderStrong: "rgba(15, 23, 42, 0.24)",
  textPrimary: "#0f172a",
  textSecondary: "#334155",
  textMuted: "#64748b",
  accentPrimary: "#0284c7",
  accentCpu: "#0284c7",
  accentMem: "#059669",
  accentDisk: "#d97706",
  accentNet: "#0d9488",
  accentGpu: "#ea580c",
  accentDanger: "#e11d48",
  accentWarn: "#d97706",
};

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: "slate",
    name: "Slate Default",
    description: "Balanced dark slate with crisp sky blue accents",
    recommendedMode: "dark",
    dark: {
      bgApp: "#0c0f14",
      bgSidebar: "#10141b",
      bgSurface: "#141923",
      bgElevated: "#1a202c",
      bgHover: "rgba(148, 163, 184, 0.08)",
      borderSubtle: "rgba(148, 163, 184, 0.13)",
      borderStrong: "rgba(148, 163, 184, 0.24)",
      textPrimary: "#eef2f7",
      textSecondary: "#9aa7b8",
      textMuted: "#667589",
      accentPrimary: "#38bdf8",
      accentCpu: "#38bdf8",
      accentMem: "#34d399",
      accentDisk: "#f59e0b",
      accentNet: "#2dd4bf",
      accentGpu: "#fb923c",
      accentDanger: "#f43f5e",
      accentWarn: "#f59e0b",
    },
    light: { ...DEFAULT_LIGHT_PALETTE },
  },
  {
    id: "oled",
    name: "Midnight OLED",
    description: "True black background for OLED panels",
    recommendedMode: "dark",
    dark: {
      bgApp: "#000000",
      bgSidebar: "#05070a",
      bgSurface: "#0a0d12",
      bgElevated: "#121720",
      bgHover: "rgba(148, 163, 184, 0.1)",
      borderSubtle: "rgba(148, 163, 184, 0.16)",
      borderStrong: "rgba(148, 163, 184, 0.28)",
      textPrimary: "#f8fafc",
      textSecondary: "#a3b1c6",
      textMuted: "#6b7c93",
      accentPrimary: "#22d3ee",
      accentCpu: "#22d3ee",
      accentMem: "#10b981",
      accentDisk: "#f59e0b",
      accentNet: "#38bdf8",
      accentGpu: "#fb923c",
      accentDanger: "#fb7185",
      accentWarn: "#f59e0b",
    },
    light: { ...DEFAULT_LIGHT_PALETTE, accentPrimary: "#0891b2", accentCpu: "#0891b2" },
  },
  {
    id: "nord",
    name: "Nord Frost",
    description: "Cool muted arctic blues and soft contrast",
    recommendedMode: "dark",
    dark: {
      bgApp: "#242933",
      bgSidebar: "#282e39",
      bgSurface: "#2e3440",
      bgElevated: "#3b4252",
      bgHover: "rgba(216, 222, 233, 0.08)",
      borderSubtle: "rgba(216, 222, 233, 0.14)",
      borderStrong: "rgba(216, 222, 233, 0.26)",
      textPrimary: "#eceff4",
      textSecondary: "#d8dee9",
      textMuted: "#8f9cb1",
      accentPrimary: "#88c0d0",
      accentCpu: "#88c0d0",
      accentMem: "#a3be8c",
      accentDisk: "#ebcb8b",
      accentNet: "#81a1c1",
      accentGpu: "#d08770",
      accentDanger: "#bf616a",
      accentWarn: "#ebcb8b",
    },
    light: {
      ...DEFAULT_LIGHT_PALETTE,
      bgApp: "#eceff4",
      bgSidebar: "#e5e9f0",
      bgSurface: "#f7f9fc",
      bgElevated: "#e5e9f0",
      accentPrimary: "#5e81ac",
      accentCpu: "#5e81ac",
    },
  },
  {
    id: "gruvbox",
    name: "Gruvbox Warm",
    description: "Warm retro charcoal with golden amber highlights",
    recommendedMode: "dark",
    dark: {
      bgApp: "#1d2021",
      bgSidebar: "#232526",
      bgSurface: "#282828",
      bgElevated: "#32302f",
      bgHover: "rgba(235, 219, 178, 0.08)",
      borderSubtle: "rgba(235, 219, 178, 0.13)",
      borderStrong: "rgba(235, 219, 178, 0.25)",
      textPrimary: "#ebdbb2",
      textSecondary: "#d5c4a1",
      textMuted: "#928374",
      accentPrimary: "#fabd2f",
      accentCpu: "#83a598",
      accentMem: "#b8bb26",
      accentDisk: "#fabd2f",
      accentNet: "#8ec07c",
      accentGpu: "#fe8019",
      accentDanger: "#fb4934",
      accentWarn: "#fabd2f",
    },
    light: {
      ...DEFAULT_LIGHT_PALETTE,
      bgApp: "#f9f5d7",
      bgSidebar: "#f2e5bc",
      bgSurface: "#fbf1c7",
      bgElevated: "#ebdbb2",
      textPrimary: "#282828",
      textSecondary: "#3c3836",
      textMuted: "#7c6f64",
      accentPrimary: "#b57614",
      accentCpu: "#076678",
      accentMem: "#79740e",
      accentDisk: "#b57614",
      accentGpu: "#af3a03",
    },
  },
  {
    id: "emerald",
    name: "Carbon Matrix",
    description: "Deep graphite tuned with crisp terminal emerald",
    recommendedMode: "dark",
    dark: {
      bgApp: "#090d0b",
      bgSidebar: "#0c120f",
      bgSurface: "#101713",
      bgElevated: "#16211b",
      bgHover: "rgba(110, 231, 183, 0.08)",
      borderSubtle: "rgba(110, 231, 183, 0.14)",
      borderStrong: "rgba(110, 231, 183, 0.26)",
      textPrimary: "#ecfdf5",
      textSecondary: "#a7f3d0",
      textMuted: "#6b8f7b",
      accentPrimary: "#10b981",
      accentCpu: "#34d399",
      accentMem: "#22c55e",
      accentDisk: "#f59e0b",
      accentNet: "#2dd4bf",
      accentGpu: "#fb923c",
      accentDanger: "#f43f5e",
      accentWarn: "#f59e0b",
    },
    light: { ...DEFAULT_LIGHT_PALETTE, accentPrimary: "#059669", accentCpu: "#059669" },
  },
  {
    id: "solarized",
    name: "Solarized Deep",
    description: "Classic low-glare teal-slate palette",
    recommendedMode: "dark",
    dark: {
      bgApp: "#00242e",
      bgSidebar: "#002b36",
      bgSurface: "#073642",
      bgElevated: "#0c4250",
      bgHover: "rgba(147, 161, 161, 0.1)",
      borderSubtle: "rgba(147, 161, 161, 0.18)",
      borderStrong: "rgba(147, 161, 161, 0.3)",
      textPrimary: "#fdf6e3",
      textSecondary: "#cbd5d5",
      textMuted: "#839496",
      accentPrimary: "#268bd2",
      accentCpu: "#268bd2",
      accentMem: "#859900",
      accentDisk: "#b58900",
      accentNet: "#2aa198",
      accentGpu: "#cb4b16",
      accentDanger: "#dc322f",
      accentWarn: "#b58900",
    },
    light: {
      ...DEFAULT_LIGHT_PALETTE,
      bgApp: "#fdf6e3",
      bgSidebar: "#eee8d5",
      bgSurface: "#fffdf5",
      bgElevated: "#eee8d5",
      textPrimary: "#073642",
      textSecondary: "#586e75",
      textMuted: "#839496",
      accentPrimary: "#268bd2",
      accentNet: "#2aa198",
    },
  },
  {
    id: "rosewood",
    name: "Crimson Graphite",
    description: "Neutral obsidian paired with sharp rose accents",
    recommendedMode: "dark",
    dark: {
      bgApp: "#111013",
      bgSidebar: "#151418",
      bgSurface: "#19171c",
      bgElevated: "#232027",
      bgHover: "rgba(244, 63, 94, 0.08)",
      borderSubtle: "rgba(226, 232, 240, 0.12)",
      borderStrong: "rgba(226, 232, 240, 0.24)",
      textPrimary: "#f5f3f7",
      textSecondary: "#b8b0bd",
      textMuted: "#7f7686",
      accentPrimary: "#fb7185",
      accentCpu: "#fb7185",
      accentMem: "#34d399",
      accentDisk: "#f59e0b",
      accentNet: "#2dd4bf",
      accentGpu: "#fb923c",
      accentDanger: "#f43f5e",
      accentWarn: "#f59e0b",
    },
    light: { ...DEFAULT_LIGHT_PALETTE, accentPrimary: "#e11d48", accentCpu: "#e11d48" },
  },
  {
    id: "paper",
    name: "Warm Paper",
    description: "Soft off-white daylight surface for bright rooms",
    recommendedMode: "light",
    dark: {
      bgApp: "#151412",
      bgSidebar: "#1b1916",
      bgSurface: "#211f1b",
      bgElevated: "#2b2823",
      bgHover: "rgba(245, 240, 230, 0.08)",
      borderSubtle: "rgba(245, 240, 230, 0.13)",
      borderStrong: "rgba(245, 240, 230, 0.25)",
      textPrimary: "#f5f0e6",
      textSecondary: "#c8beae",
      textMuted: "#8d8475",
      accentPrimary: "#38bdf8",
      accentCpu: "#38bdf8",
      accentMem: "#34d399",
      accentDisk: "#f59e0b",
      accentNet: "#2dd4bf",
      accentGpu: "#fb923c",
      accentDanger: "#f43f5e",
      accentWarn: "#f59e0b",
    },
    light: {
      bgApp: "#f6f4ef",
      bgSidebar: "#ece8df",
      bgSurface: "#fffdf9",
      bgElevated: "#f1ede4",
      bgHover: "rgba(28, 25, 23, 0.06)",
      borderSubtle: "rgba(28, 25, 23, 0.12)",
      borderStrong: "rgba(28, 25, 23, 0.24)",
      textPrimary: "#1c1917",
      textSecondary: "#44403c",
      textMuted: "#78716c",
      accentPrimary: "#0369a1",
      accentCpu: "#0369a1",
      accentMem: "#047857",
      accentDisk: "#b45309",
      accentNet: "#0f766e",
      accentGpu: "#c2410c",
      accentDanger: "#be123c",
      accentWarn: "#b45309",
    },
  },
];

export function isValidHexColor(value: string | null | undefined): value is string {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value.trim());
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = isValidHexColor(hex) ? hex.trim().slice(1) : "38bdf8";
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function contrastForegroundForHex(hex: string): "#090d12" | "#ffffff" {
  const clean = isValidHexColor(hex) ? hex.trim().slice(1) : "38bdf8";
  const toLinear = (channel: number) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const r = toLinear(parseInt(clean.slice(0, 2), 16));
  const g = toLinear(parseInt(clean.slice(2, 4), 16));
  const b = toLinear(parseInt(clean.slice(4, 6), 16));
  const bgLum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const darkLum = 0.0039; // #090d12
  const whiteLum = 1.0; // #ffffff
  const contrastDark = (Math.max(bgLum, darkLum) + 0.05) / (Math.min(bgLum, darkLum) + 0.05);
  const contrastWhite = (Math.max(bgLum, whiteLum) + 0.05) / (Math.min(bgLum, whiteLum) + 0.05);
  return contrastDark >= contrastWhite ? "#090d12" : "#ffffff";
}

export function getPresetById(id: string | undefined): ThemePreset {
  return THEME_PRESETS.find((p) => p.id === id) ?? THEME_PRESETS[0];
}

export function resolveEffectivePalette(
  settings: AppSettings,
  resolvedMode: "dark" | "light"
): ThemePalette {
  const preset = getPresetById(settings.themePreset);
  const base = resolvedMode === "light" ? preset.light : preset.dark;
  const overrides = settings.customColors;

  return {
    ...base,
    bgApp: isValidHexColor(overrides.bgApp) ? overrides.bgApp : base.bgApp,
    bgSidebar: isValidHexColor(overrides.bgSidebar) ? overrides.bgSidebar : base.bgSidebar,
    bgSurface: isValidHexColor(overrides.bgSurface) ? overrides.bgSurface : base.bgSurface,
    bgElevated: isValidHexColor(overrides.bgElevated) ? overrides.bgElevated : base.bgElevated,
    accentPrimary: isValidHexColor(overrides.accentPrimary)
      ? overrides.accentPrimary
      : base.accentPrimary,
    accentCpu: isValidHexColor(overrides.accentCpu) ? overrides.accentCpu : base.accentCpu,
    accentMem: isValidHexColor(overrides.accentMem) ? overrides.accentMem : base.accentMem,
    accentDisk: isValidHexColor(overrides.accentDisk) ? overrides.accentDisk : base.accentDisk,
    accentNet: isValidHexColor(overrides.accentNet) ? overrides.accentNet : base.accentNet,
    accentGpu: isValidHexColor(overrides.accentGpu) ? overrides.accentGpu : base.accentGpu,
    accentDanger: isValidHexColor(overrides.accentDanger)
      ? overrides.accentDanger
      : base.accentDanger,
  };
}

export function applySettingsToDocument(
  settings: AppSettings,
  resolvedMode: "dark" | "light"
): void {
  const root = document.documentElement;
  const palette = resolveEffectivePalette(settings, resolvedMode);

  root.setAttribute("data-theme", resolvedMode);
  root.setAttribute("data-density", settings.uiDensity);
  root.setAttribute("data-radius", settings.cornerRadius);

  root.style.setProperty("--bg-app", palette.bgApp);
  root.style.setProperty("--bg-sidebar", palette.bgSidebar);
  root.style.setProperty("--bg-surface", palette.bgSurface);
  root.style.setProperty("--bg-elevated", palette.bgElevated);
  root.style.setProperty("--bg-hover", palette.bgHover);
  root.style.setProperty("--bg-selected", hexToRgba(palette.accentPrimary, resolvedMode === "light" ? 0.14 : 0.16));

  root.style.setProperty("--border-subtle", palette.borderSubtle);
  root.style.setProperty("--border-strong", palette.borderStrong);
  root.style.setProperty("--text-primary", palette.textPrimary);
  root.style.setProperty("--text-secondary", palette.textSecondary);
  root.style.setProperty("--text-muted", palette.textMuted);

  root.style.setProperty("--accent-primary", palette.accentPrimary);
  root.style.setProperty("--accent-primary-fg", contrastForegroundForHex(palette.accentPrimary));
  root.style.setProperty("--accent-primary-soft", hexToRgba(palette.accentPrimary, 0.14));
  root.style.setProperty("--accent-primary-border", hexToRgba(palette.accentPrimary, 0.34));

  root.style.setProperty("--accent-cpu", palette.accentCpu);
  root.style.setProperty("--accent-mem", palette.accentMem);
  root.style.setProperty("--accent-disk", palette.accentDisk);
  root.style.setProperty("--accent-net", palette.accentNet);
  root.style.setProperty("--accent-gpu", palette.accentGpu);
  root.style.setProperty("--accent-danger", palette.accentDanger);
  root.style.setProperty("--accent-warn", palette.accentWarn);

  const clampedScale = Math.max(85, Math.min(125, settings.fontScale || 100));
  root.style.setProperty("--font-scale", String(clampedScale / 100));

  const radius =
    settings.cornerRadius === "sharp"
      ? { card: "2px", control: "2px" }
      : settings.cornerRadius === "pill"
        ? { card: "14px", control: "10px" }
        : { card: "8px", control: "6px" };
  root.style.setProperty("--radius-card", radius.card);
  root.style.setProperty("--radius-control", radius.control);

  const density =
    settings.uiDensity === "compact"
      ? { row: "30px", pagePad: "12px", cardPad: "12px", gap: "10px" }
      : settings.uiDensity === "spacious"
        ? { row: "42px", pagePad: "26px", cardPad: "20px", gap: "20px" }
        : { row: "36px", pagePad: "20px", cardPad: "16px", gap: "16px" };
  root.style.setProperty("--row-height", density.row);
  root.style.setProperty("--page-padding", density.pagePad);
  root.style.setProperty("--card-padding", density.cardPad);
  root.style.setProperty("--grid-gap", density.gap);

  root.style.colorScheme = resolvedMode;
}

export function mergeSettingsWithDefaults(partial: Partial<AppSettings>): AppSettings {
  return {
    ...DEFAULT_SETTINGS,
    ...partial,
    customColors: {
      ...DEFAULT_CUSTOM_COLORS,
      ...(partial.customColors ?? {}),
    },
    overviewWidgets: {
      ...DEFAULT_OVERVIEW_WIDGETS,
      ...(partial.overviewWidgets ?? {}),
    },
    processColumns: {
      ...DEFAULT_PROCESS_COLUMNS,
      ...(partial.processColumns ?? {}),
    },
  };
}
