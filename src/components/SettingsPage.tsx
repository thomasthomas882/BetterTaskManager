import { useEffect, useMemo, useState } from "react";
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Info,
  Keyboard,
  LayoutGrid,
  Palette,
  PictureInPicture2,
  RefreshCw,
  RotateCcw,
  Shield,
  SlidersHorizontal,
  Table2,
  Upload,
} from "lucide-react";
import type {
  AppConfig,
  AppSettings,
  ChartStyle,
  CornerRadiusStyle,
  CustomColors,
  HostInfo,
  HotkeyStatus,
  OverviewColumns,
  OverviewWidgets,
  ProcessColumnVisibility,
  ProcessViewMode,
  SidebarMode,
  SidebarPosition,
  StartupTab,
  ThemePreference,
  UiDensity,
  UnitSystem,
  UpdateCheckResult,
} from "../types/models";
import {
  copyTextToClipboard,
  getHotkeyStatus,
  openExternalUrl,
  setHudAlwaysOnTop,
} from "../lib/tauri";
import { formatBytes, formatTimeShort } from "../lib/format";
import { APP_VERSION, checkForAppUpdate } from "../lib/updates";
import {
  ACCENT_SWATCHES,
  DEFAULT_CUSTOM_COLORS,
  isValidHexColor,
  mergeSettingsWithDefaults,
  resolveEffectivePalette,
  THEME_PRESETS,
} from "../lib/themes";
import { SparklineChart } from "./SparklineChart";

type SettingsSubTab = "theme" | "layout" | "data" | "behavior";

interface SettingsPageProps {
  config: AppConfig;
  hostInfo: HostInfo | null;
  miniHudVisible?: boolean;
  updateResult?: UpdateCheckResult | null;
  onUpdateResult?: (result: UpdateCheckResult) => void;
  onRestartAsAdmin?: () => void;
  onToggleMiniHud?: () => void;
  onSaveSettings: (next: AppSettings) => Promise<AppConfig>;
  onPatchSettings: (partial: Partial<AppSettings>) => Promise<AppConfig>;
  onResetAppearance: () => Promise<AppConfig>;
  onResetDefaults: () => Promise<AppConfig>;
  onNotify: (kind: "success" | "error", title: string, detail?: string) => void;
}

const PREVIEW_CPU = [18, 22, 26, 21, 34, 42, 38, 46, 35, 29, 33, 28];
const PREVIEW_MEM = [52, 53, 53, 54, 55, 56, 56, 57, 56, 55, 55, 56];
const PREVIEW_TS = PREVIEW_CPU.map(
  (_, idx) => Date.now() - (PREVIEW_CPU.length - 1 - idx) * 2000
);

interface ColorOverrideRowProps {
  label: string;
  description?: string;
  overrideValue: string | null;
  effectiveValue: string;
  onCommit: (hex: string | null) => void;
}

function ColorOverrideRow({
  label,
  description,
  overrideValue,
  effectiveValue,
  onCommit,
}: ColorOverrideRowProps) {
  const [draft, setDraft] = useState(overrideValue ?? effectiveValue);
  const [invalid, setInvalid] = useState(false);

  useEffect(() => {
    setDraft(overrideValue ?? effectiveValue);
    setInvalid(false);
  }, [overrideValue, effectiveValue]);

  const handleTextChange = (raw: string) => {
    setDraft(raw);
    const trimmed = raw.trim();
    if (!trimmed) {
      setInvalid(false);
      return;
    }
    if (isValidHexColor(trimmed)) {
      setInvalid(false);
      onCommit(trimmed.toLowerCase());
    } else {
      setInvalid(true);
    }
  };

  return (
    <div className="flex items-center justify-between gap-3 p-2.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
      <div className="min-w-0">
        <div className="text-xs font-medium text-[var(--text-primary)] truncate">
          {label}
        </div>
        {description && (
          <div className="text-[11px] text-[var(--text-muted)] truncate">
            {description}
          </div>
        )}
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <input
          type="color"
          aria-label={`${label} color picker`}
          value={isValidHexColor(effectiveValue) ? effectiveValue : "#38bdf8"}
          onChange={(e) => onCommit(e.target.value.toLowerCase())}
          className="w-7 h-7 p-0 rounded border border-[var(--border-strong)] bg-transparent cursor-pointer"
        />
        <input
          type="text"
          aria-label={`${label} hex value`}
          value={draft}
          onChange={(e) => handleTextChange(e.target.value)}
          onBlur={() => {
            if (!draft.trim()) {
              onCommit(null);
            } else if (!isValidHexColor(draft)) {
              setDraft(overrideValue ?? effectiveValue);
              setInvalid(false);
            }
          }}
          spellCheck={false}
          className={`w-[78px] h-7 px-2 rounded text-[11px] font-mono-num bg-[var(--bg-surface)] border text-[var(--text-primary)] focus-accent ${
            invalid ? "border-rose-500" : "border-[var(--border-subtle)]"
          }`}
        />
        <button
          type="button"
          disabled={overrideValue === null}
          onClick={() => onCommit(null)}
          title={overrideValue ? "Reset to preset color" : "Using preset color"}
          className="h-7 px-2 rounded text-[10px] font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-35 cursor-pointer"
        >
          Reset
        </button>
      </div>
    </div>
  );
}

interface ToggleRowProps {
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}

function ToggleRow({ label, description, checked, onChange }: ToggleRowProps) {
  return (
    <label className="flex items-center justify-between gap-3 p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] cursor-pointer hover:border-[var(--border-strong)] transition-colors">
      <div className="min-w-0">
        <div className="text-xs font-medium text-[var(--text-primary)]">{label}</div>
        <div className="text-[11px] text-[var(--text-muted)]">{description}</div>
      </div>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="w-4 h-4 shrink-0 cursor-pointer"
      />
    </label>
  );
}

export function SettingsPage({
  config,
  hostInfo,
  miniHudVisible = false,
  updateResult: externalUpdateResult = null,
  onUpdateResult,
  onRestartAsAdmin,
  onToggleMiniHud,
  onSaveSettings,
  onPatchSettings,
  onResetAppearance,
  onResetDefaults,
  onNotify,
}: SettingsPageProps) {
  const settings = config.settings;
  const [subTab, setSubTab] = useState<SettingsSubTab>("theme");
  const [saveState, setSaveState] = useState<"idle" | "saved" | "error">("idle");
  const [copiedConfigPath, setCopiedConfigPath] = useState(false);
  const [copiedExport, setCopiedExport] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [importError, setImportError] = useState<string | null>(null);
  const [confirmResetAll, setConfirmResetAll] = useState(false);
  const [hotkeyStatus, setHotkeyStatus] = useState<HotkeyStatus | null>(null);
  const [hotkeyMainDraft, setHotkeyMainDraft] = useState(settings.hotkeyShowMain);
  const [hotkeyHudDraft, setHotkeyHudDraft] = useState(settings.hotkeyToggleHud);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [localUpdateResult, setLocalUpdateResult] =
    useState<UpdateCheckResult | null>(externalUpdateResult);

  const updateResult = externalUpdateResult ?? localUpdateResult;

  useEffect(() => {
    setHotkeyMainDraft(settings.hotkeyShowMain);
  }, [settings.hotkeyShowMain]);

  useEffect(() => {
    setHotkeyHudDraft(settings.hotkeyToggleHud);
  }, [settings.hotkeyToggleHud]);

  const refreshHotkeyStatus = async () => {
    try {
      const st = await getHotkeyStatus();
      setHotkeyStatus(st);
    } catch {
      // ignore transient error
    }
  };

  useEffect(() => {
    if (subTab === "behavior") {
      void refreshHotkeyStatus();
    }
  }, [subTab]);

  const handleSaveHotkey = async (
    key: "hotkeyShowMain" | "hotkeyToggleHud",
    raw: string
  ) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      onNotify("error", "Hotkey cannot be empty");
      return;
    }
    await patch({ [key]: trimmed }, "Global hotkey updated");
    window.setTimeout(() => void refreshHotkeyStatus(), 250);
  };

  const handleCheckUpdates = async () => {
    setCheckingUpdate(true);
    try {
      const res = await checkForAppUpdate();
      setLocalUpdateResult(res);
      onUpdateResult?.(res);
      if (res.error) {
        onNotify("error", "Update check failed", res.error);
      } else if (res.updateAvailable && res.latestVersion) {
        onNotify(
          "success",
          `Update available: v${res.latestVersion}`,
          "Open the download links inside App Updates."
        );
      } else {
        onNotify("success", "Up to date", `Running Better Task Manager v${APP_VERSION}`);
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  const resolvedMode = useMemo<"dark" | "light">(() => {
    if (settings.theme === "light") return "light";
    if (settings.theme === "dark") return "dark";
    if (typeof window !== "undefined" && window.matchMedia) {
      return window.matchMedia("(prefers-color-scheme: light)").matches
        ? "light"
        : "dark";
    }
    return "dark";
  }, [settings.theme]);

  const effectivePalette = useMemo(
    () => resolveEffectivePalette(settings, resolvedMode),
    [settings, resolvedMode]
  );

  const flashSaved = (ok: boolean) => {
    setSaveState(ok ? "saved" : "error");
    window.setTimeout(() => {
      setSaveState("idle");
    }, 1400);
  };

  const patch = async (
    partial: Partial<AppSettings>,
    toastTitle?: string
  ) => {
    try {
      await onPatchSettings(partial);
      flashSaved(true);
      if (toastTitle) onNotify("success", toastTitle);
    } catch {
      flashSaved(false);
      onNotify("error", "Failed to save settings");
    }
  };

  const setCustomColor = (key: keyof CustomColors, hex: string | null) => {
    void patch({
      customColors: {
        ...settings.customColors,
        [key]: hex,
      },
    });
  };

  const setWidget = (key: keyof OverviewWidgets, value: boolean) => {
    void patch({
      overviewWidgets: {
        ...settings.overviewWidgets,
        [key]: value,
      },
    });
  };

  const setProcessColumn = (
    key: keyof ProcessColumnVisibility,
    value: boolean
  ) => {
    void patch({
      processColumns: {
        ...settings.processColumns,
        [key]: value,
      },
    });
  };

  const handleApplyPreset = (presetId: string) => {
    const preset = THEME_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    void patch(
      {
        themePreset: preset.id,
        theme: preset.recommendedMode,
        customColors: { ...DEFAULT_CUSTOM_COLORS },
      },
      `Applied ${preset.name}`
    );
  };

  const handleResetAppearance = async () => {
    try {
      await onResetAppearance();
      flashSaved(true);
      onNotify("success", "Appearance reset to defaults");
    } catch {
      flashSaved(false);
      onNotify("error", "Failed to reset appearance");
    }
  };

  const handleResetAll = async () => {
    try {
      await onResetDefaults();
      setConfirmResetAll(false);
      flashSaved(true);
      onNotify("success", "All settings restored to defaults");
    } catch {
      flashSaved(false);
      onNotify("error", "Failed to reset configuration");
    }
  };

  const handleCopyConfigPath = async () => {
    if (!hostInfo?.configPath) return;
    try {
      await copyTextToClipboard(hostInfo.configPath);
      setCopiedConfigPath(true);
      window.setTimeout(() => setCopiedConfigPath(false), 1500);
    } catch {
      onNotify("error", "Failed to copy config path");
    }
  };

  const handleExportJson = async () => {
    try {
      await copyTextToClipboard(JSON.stringify(settings, null, 2));
      setCopiedExport(true);
      window.setTimeout(() => setCopiedExport(false), 1800);
      onNotify("success", "Settings JSON copied to clipboard");
    } catch {
      onNotify("error", "Failed to copy settings JSON");
    }
  };

  const handleImportJson = async () => {
    setImportError(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(importText);
    } catch {
      setImportError("Invalid JSON syntax. Paste a valid exported settings object.");
      return;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      setImportError("Settings JSON must be a JSON object.");
      return;
    }

    const candidate = parsed as Partial<AppSettings>;
    const merged = mergeSettingsWithDefaults(candidate);
    // Validate customColors client-side so invalid entries revert cleanly
    const cleanColors: CustomColors = { ...DEFAULT_CUSTOM_COLORS };
    for (const key of Object.keys(DEFAULT_CUSTOM_COLORS) as Array<
      keyof CustomColors
    >) {
      const val = merged.customColors[key];
      cleanColors[key] = isValidHexColor(val) ? val.toLowerCase() : null;
    }
    merged.customColors = cleanColors;

    try {
      await onSaveSettings(merged);
      setImportOpen(false);
      setImportText("");
      flashSaved(true);
      onNotify("success", "Settings imported and applied");
    } catch {
      setImportError("Backend rejected the imported settings.");
    }
  };

  const customColorCount = Object.values(settings.customColors).filter(
    Boolean
  ).length;

  const tabs: Array<{ id: SettingsSubTab; label: string; icon: typeof Palette }> = [
    { id: "theme", label: "Theme & Colors", icon: Palette },
    { id: "layout", label: "Layout & UI", icon: LayoutGrid },
    { id: "data", label: "Overview & Tables", icon: Table2 },
    { id: "behavior", label: "Behavior & Diagnostics", icon: SlidersHorizontal },
  ];

  return (
    <div
      className="w-full flex flex-col"
      style={{ padding: "var(--page-padding)", gap: "var(--grid-gap)" }}
    >
      {/* Header + Sub-tabs */}
      <section
        className="surface-card flex flex-col gap-3"
        style={{ padding: "var(--card-padding)" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Customization Studio
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Personalize colors, layout density, sidebar ergonomics, charts, table columns, and polling behavior.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {saveState === "saved" && (
              <span className="text-[11px] font-medium text-emerald-500 inline-flex items-center gap-1">
                <Check className="w-3.5 h-3.5" />
                Saved
              </span>
            )}
            {saveState === "error" && (
              <span className="text-[11px] font-medium text-rose-500">
                Save failed
              </span>
            )}
            <button
              type="button"
              onClick={() => void handleResetAppearance()}
              className="h-8 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Appearance</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[var(--border-subtle)]">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`h-8 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
                  active
                    ? "bg-[var(--bg-selected)] border-[var(--accent-primary-border)] text-accent"
                    : "bg-transparent border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* TAB 1: THEME & COLORS */}
      {subTab === "theme" && (
        <div
          className="grid grid-cols-1 xl:grid-cols-12"
          style={{ gap: "var(--grid-gap)" }}
        >
          <div
            className="xl:col-span-8 flex flex-col"
            style={{ gap: "var(--grid-gap)" }}
          >
            {/* Mode + Presets */}
            <section
              className="surface-card flex flex-col gap-4"
              style={{ padding: "var(--card-padding)" }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                    Color Mode &amp; Presets
                  </h3>
                  <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                    Pick a curated palette, then fine-tune individual colors below.
                  </p>
                </div>

                <div className="flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5 text-xs">
                  {(
                    [
                      { id: "dark", label: "Dark" },
                      { id: "light", label: "Light" },
                      { id: "system", label: "System" },
                    ] as Array<{ id: ThemePreference; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => void patch({ theme: opt.id })}
                      className={`h-7 px-3 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                        settings.theme === opt.id
                          ? "bg-[var(--bg-selected)] text-accent"
                          : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {THEME_PRESETS.map((preset) => {
                  const isActive = settings.themePreset === preset.id;
                  const p =
                    preset.recommendedMode === "light"
                      ? preset.light
                      : preset.dark;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleApplyPreset(preset.id)}
                      className={`text-left p-3 rounded-md border transition-colors cursor-pointer flex flex-col gap-2 ${
                        isActive
                          ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                          {preset.name}
                        </span>
                        {isActive && (
                          <Check className="w-3.5 h-3.5 text-accent shrink-0" />
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        {[
                          p.bgApp,
                          p.bgSurface,
                          p.accentPrimary,
                          p.accentMem,
                          p.accentDisk,
                          p.accentGpu,
                        ].map((swatch, idx) => (
                          <span
                            key={idx}
                            className="h-3.5 flex-1 rounded-sm border border-black/15"
                            style={{ backgroundColor: swatch }}
                          />
                        ))}
                      </div>
                      <span className="text-[10px] text-[var(--text-muted)] line-clamp-2 leading-snug">
                        {preset.description}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Primary Accent */}
            <section
              className="surface-card flex flex-col gap-3"
              style={{ padding: "var(--card-padding)" }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                    Primary Accent Color
                  </h3>
                  <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                    Buttons, active navigation highlights, focus rings, and selections automatically compute WCAG foreground contrast.
                  </p>
                </div>
                {customColorCount > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      void patch(
                        { customColors: { ...DEFAULT_CUSTOM_COLORS } },
                        "Cleared custom color overrides"
                      )
                    }
                    className="h-7 px-2.5 rounded text-[11px] font-medium border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    Clear All Overrides ({customColorCount})
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {ACCENT_SWATCHES.map((swatch) => {
                  const selected =
                    effectivePalette.accentPrimary.toLowerCase() ===
                    swatch.hex.toLowerCase();
                  return (
                    <button
                      key={swatch.hex}
                      type="button"
                      onClick={() => setCustomColor("accentPrimary", swatch.hex)}
                      title={`${swatch.label} (${swatch.hex})`}
                      aria-label={`Accent ${swatch.label}`}
                      className={`h-8 px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        selected
                          ? "border-[var(--text-primary)] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                      }`}
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-black/15 shrink-0"
                        style={{ backgroundColor: swatch.hex }}
                      />
                      <span>{swatch.label}</span>
                    </button>
                  );
                })}
              </div>

              <ColorOverrideRow
                label="Custom Primary Accent"
                description="Active buttons, tabs, sort arrows, and input focus borders"
                overrideValue={settings.customColors.accentPrimary}
                effectiveValue={effectivePalette.accentPrimary}
                onCommit={(hex) => setCustomColor("accentPrimary", hex)}
              />
            </section>

            {/* Surface & Metric Color Overrides */}
            <div
              className="grid grid-cols-1 2xl:grid-cols-2"
              style={{ gap: "var(--grid-gap)" }}
            >
              <section
                className="surface-card flex flex-col gap-2.5"
                style={{ padding: "var(--card-padding)" }}
              >
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  Surface Colors
                </h3>
                <ColorOverrideRow
                  label="App Canvas"
                  description="Main background"
                  overrideValue={settings.customColors.bgApp}
                  effectiveValue={effectivePalette.bgApp}
                  onCommit={(hex) => setCustomColor("bgApp", hex)}
                />
                <ColorOverrideRow
                  label="Sidebar"
                  description="Nav rail background"
                  overrideValue={settings.customColors.bgSidebar}
                  effectiveValue={effectivePalette.bgSidebar}
                  onCommit={(hex) => setCustomColor("bgSidebar", hex)}
                />
                <ColorOverrideRow
                  label="Card Surface"
                  description="Panels & modals"
                  overrideValue={settings.customColors.bgSurface}
                  effectiveValue={effectivePalette.bgSurface}
                  onCommit={(hex) => setCustomColor("bgSurface", hex)}
                />
                <ColorOverrideRow
                  label="Elevated Surface"
                  description="Inputs & chips"
                  overrideValue={settings.customColors.bgElevated}
                  effectiveValue={effectivePalette.bgElevated}
                  onCommit={(hex) => setCustomColor("bgElevated", hex)}
                />
              </section>

              <section
                className="surface-card flex flex-col gap-2.5"
                style={{ padding: "var(--card-padding)" }}
              >
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  Telemetry Metric Colors
                </h3>
                <ColorOverrideRow
                  label="CPU Series"
                  overrideValue={settings.customColors.accentCpu}
                  effectiveValue={effectivePalette.accentCpu}
                  onCommit={(hex) => setCustomColor("accentCpu", hex)}
                />
                <ColorOverrideRow
                  label="Memory Series"
                  overrideValue={settings.customColors.accentMem}
                  effectiveValue={effectivePalette.accentMem}
                  onCommit={(hex) => setCustomColor("accentMem", hex)}
                />
                <ColorOverrideRow
                  label="Disk I/O Series"
                  overrideValue={settings.customColors.accentDisk}
                  effectiveValue={effectivePalette.accentDisk}
                  onCommit={(hex) => setCustomColor("accentDisk", hex)}
                />
                <ColorOverrideRow
                  label="Network Series"
                  overrideValue={settings.customColors.accentNet}
                  effectiveValue={effectivePalette.accentNet}
                  onCommit={(hex) => setCustomColor("accentNet", hex)}
                />
                <ColorOverrideRow
                  label="GPU Series"
                  overrideValue={settings.customColors.accentGpu}
                  effectiveValue={effectivePalette.accentGpu}
                  onCommit={(hex) => setCustomColor("accentGpu", hex)}
                />
                <ColorOverrideRow
                  label="Danger / Critical"
                  overrideValue={settings.customColors.accentDanger}
                  effectiveValue={effectivePalette.accentDanger}
                  onCommit={(hex) => setCustomColor("accentDanger", hex)}
                />
              </section>
            </div>
          </div>

          {/* Live Preview Panel */}
          <aside className="xl:col-span-4 flex flex-col">
            <section
              className="surface-card flex flex-col gap-4 sticky top-4"
              style={{ padding: "var(--card-padding)" }}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  Live Theme Preview
                </h3>
                <span className="badge-accent text-[10px] font-mono-num px-2 py-0.5 rounded">
                  {settings.uiDensity} • {settings.cornerRadius}
                </span>
              </div>

              <div className="p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    Sample Controls
                  </span>
                  <button
                    type="button"
                    className="h-7 px-3 rounded text-[11px] font-semibold btn-primary cursor-default"
                  >
                    Primary Action
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5 text-[10px]">
                  <span className="badge-accent px-2 py-0.5 rounded font-medium">
                    Active Badge
                  </span>
                  <span
                    className="px-2 py-0.5 rounded font-medium border"
                    style={{
                      color: "var(--accent-danger)",
                      borderColor: "var(--border-strong)",
                    }}
                  >
                    Critical State
                  </span>
                  <span className="px-2 py-0.5 rounded font-mono-num bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                    {formatBytes(16 * 1024 * 1024 * 1024)}
                  </span>
                  <span className="px-2 py-0.5 rounded font-mono-num bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                    {formatTimeShort(Date.now())}
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                {[
                  { label: "CPU", value: 42, color: "var(--accent-cpu)" },
                  { label: "Memory", value: 56, color: "var(--accent-mem)" },
                  { label: "Disk", value: 28, color: "var(--accent-disk)" },
                  { label: "Network", value: 64, color: "var(--accent-net)" },
                  { label: "GPU", value: 71, color: "var(--accent-gpu)" },
                ].map((metric) => (
                  <div key={metric.label} className="flex items-center gap-2 text-[11px]">
                    <span className="w-14 text-[var(--text-secondary)]">
                      {metric.label}
                    </span>
                    <div className="flex-1 h-2 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${metric.value}%`,
                          backgroundColor: metric.color,
                        }}
                      />
                    </div>
                    <span className="w-8 text-right font-mono-num text-[var(--text-primary)]">
                      {metric.value}%
                    </span>
                  </div>
                ))}
              </div>

              <div className="pt-2 border-t border-[var(--border-subtle)]">
                <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                  Chart Style ({settings.chartStyle})
                </div>
                <SparklineChart
                  series={[
                    {
                      label: "CPU",
                      color: effectivePalette.accentCpu,
                      values: PREVIEW_CPU,
                    },
                    {
                      label: "Mem",
                      color: effectivePalette.accentMem,
                      values: PREVIEW_MEM,
                    },
                  ]}
                  timestamps={PREVIEW_TS}
                  fixedMax={100}
                  height={92}
                  styleVariant={settings.chartStyle}
                  showGrid={settings.showChartGrid}
                  formatValue={(v) => `${v.toFixed(0)}%`}
                />
              </div>
            </section>
          </aside>
        </div>
      )}

      {/* TAB 2: LAYOUT & UI */}
      {subTab === "layout" && (
        <div
          className="grid grid-cols-1 lg:grid-cols-2"
          style={{ gap: "var(--grid-gap)" }}
        >
          <section
            className="surface-card flex flex-col gap-4"
            style={{ padding: "var(--card-padding)" }}
          >
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Density, Typography &amp; Geometry
            </h3>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                UI Density
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: "compact", label: "Compact", hint: "30px rows" },
                    { id: "comfortable", label: "Comfortable", hint: "36px rows" },
                    { id: "spacious", label: "Spacious", hint: "42px rows" },
                  ] as Array<{ id: UiDensity; label: string; hint: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => void patch({ uiDensity: opt.id })}
                    className={`p-2.5 rounded-md border text-left cursor-pointer transition-colors ${
                      settings.uiDensity === opt.id
                        ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    <div className="text-xs font-semibold text-[var(--text-primary)]">
                      {opt.label}
                    </div>
                    <div className="text-[10px] font-mono-num text-[var(--text-muted)]">
                      {opt.hint}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[var(--text-secondary)]">
                  Font Scale
                </span>
                <span className="font-mono-num font-semibold text-accent">
                  {settings.fontScale}%
                </span>
              </div>
              <input
                type="range"
                min={85}
                max={125}
                step={5}
                aria-label="Font scale percentage"
                value={settings.fontScale}
                onChange={(e) =>
                  void patch({ fontScale: Number(e.target.value) })
                }
                className="w-full cursor-pointer"
              />
              <div className="flex flex-wrap gap-1.5">
                {[90, 95, 100, 105, 110, 115].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => void patch({ fontScale: pct })}
                    className={`h-7 px-2.5 rounded text-[11px] font-mono-num border cursor-pointer ${
                      settings.fontScale === pct
                        ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-accent"
                        : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
                    }`}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                Corner Radius
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: "sharp", label: "Sharp", radius: "2px" },
                    { id: "rounded", label: "Rounded", radius: "6px / 8px" },
                    { id: "pill", label: "Soft Pill", radius: "10px / 14px" },
                  ] as Array<{
                    id: CornerRadiusStyle;
                    label: string;
                    radius: string;
                  }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => void patch({ cornerRadius: opt.id })}
                    className={`p-2.5 border text-left cursor-pointer transition-colors ${
                      opt.id === "sharp"
                        ? "rounded-sm"
                        : opt.id === "pill"
                          ? "rounded-xl"
                          : "rounded-md"
                    } ${
                      settings.cornerRadius === opt.id
                        ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    <div className="text-xs font-semibold text-[var(--text-primary)]">
                      {opt.label}
                    </div>
                    <div className="text-[10px] font-mono-num text-[var(--text-muted)]">
                      {opt.radius}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </section>

          <section
            className="surface-card flex flex-col gap-4"
            style={{ padding: "var(--card-padding)" }}
          >
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Navigation &amp; Startup
            </h3>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                Sidebar Mode
              </span>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: "expanded", label: "Expanded", hint: "Full labels & gauges" },
                    { id: "compact", label: "Compact Rail", hint: "Narrow icon rail" },
                  ] as Array<{ id: SidebarMode; label: string; hint: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => void patch({ sidebarMode: opt.id })}
                    className={`p-2.5 rounded-md border text-left cursor-pointer ${
                      settings.sidebarMode === opt.id
                        ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    <div className="text-xs font-semibold text-[var(--text-primary)]">
                      {opt.label}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      {opt.hint}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                Sidebar Position
              </span>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: "left", label: "Left Edge" },
                    { id: "right", label: "Right Edge" },
                  ] as Array<{ id: SidebarPosition; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => void patch({ sidebarPosition: opt.id })}
                    className={`h-9 px-3 rounded-md border text-xs font-medium cursor-pointer ${
                      settings.sidebarPosition === opt.id
                        ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-accent"
                        : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <ToggleRow
              label="Show Sidebar Mini-Gauges"
              description="Display live CPU and Memory bars inside the expanded sidebar"
              checked={settings.showSidebarGauges}
              onChange={(checked) => void patch({ showSidebarGauges: checked })}
            />

            <label className="flex flex-col gap-1.5 text-xs">
              <span className="font-medium text-[var(--text-secondary)]">
                Default Startup Tab
              </span>
              <select
                value={settings.defaultTab}
                onChange={(e) =>
                  void patch({ defaultTab: e.target.value as StartupTab })
                }
                className="h-9 px-2.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus-accent"
              >
                <option value="overview">System Overview</option>
                <option value="processes">Live Processes</option>
                <option value="ports">Ports Explorer</option>
                <option value="startup">Startup Apps</option>
                <option value="services">Windows Services</option>
                <option value="tasks">Scheduled Tasks</option>
                <option value="alerts">Alerts &amp; Thresholds</option>
                <option value="disk">Disk Analyzer</option>
                <option value="profiles">Performance Profiles</option>
              </select>
            </label>
          </section>
        </div>
      )}

      {/* TAB 3: OVERVIEW & TABLES */}
      {subTab === "data" && (
        <div
          className="grid grid-cols-1 lg:grid-cols-2"
          style={{ gap: "var(--grid-gap)" }}
        >
          <section
            className="surface-card flex flex-col gap-4"
            style={{ padding: "var(--card-padding)" }}
          >
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Charts &amp; Overview Grid
            </h3>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                Chart Style
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: "area", label: "Area Fill" },
                    { id: "line", label: "Line Only" },
                    { id: "step", label: "Stepped" },
                  ] as Array<{ id: ChartStyle; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => void patch({ chartStyle: opt.id })}
                    className={`h-9 px-2.5 rounded-md border text-xs font-medium cursor-pointer ${
                      settings.chartStyle === opt.id
                        ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-accent"
                        : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <ToggleRow
              label="Show Chart Gridlines"
              description="Render horizontal reference gridlines behind sparkline charts"
              checked={settings.showChartGrid}
              onChange={(checked) => void patch({ showChartGrid: checked })}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="flex flex-col gap-1.5">
                <span className="font-medium text-[var(--text-secondary)]">
                  Chart History Length
                </span>
                <select
                  value={settings.chartHistoryPoints}
                  onChange={(e) =>
                    void patch({ chartHistoryPoints: Number(e.target.value) })
                  }
                  className="h-9 px-2.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-mono-num focus-accent"
                >
                  <option value={30}>30 samples</option>
                  <option value={60}>60 samples (Default)</option>
                  <option value={120}>120 samples</option>
                  <option value={240}>240 samples</option>
                </select>
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-medium text-[var(--text-secondary)]">
                  Overview Grid Columns
                </span>
                <select
                  value={settings.overviewColumns}
                  onChange={(e) =>
                    void patch({
                      overviewColumns: e.target.value as OverviewColumns,
                    })
                  }
                  className="h-9 px-2.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus-accent"
                >
                  <option value="auto">Auto (Responsive)</option>
                  <option value="one">1 Column</option>
                  <option value="two">2 Columns</option>
                  <option value="three">3 Columns</option>
                </select>
              </label>
            </div>

            <div className="flex flex-col gap-2 pt-1 border-t border-[var(--border-subtle)]">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                Overview Widgets
              </span>
              <ToggleRow
                label="Per-Core CPU Bars"
                description="Show individual logical core utilization strip"
                checked={settings.overviewWidgets.showPerCoreBars}
                onChange={(v) => setWidget("showPerCoreBars", v)}
              />
              <ToggleRow
                label="Disk I/O & Volumes Card"
                description="Display read/write chart and drive utilization list"
                checked={settings.overviewWidgets.showDiskCard}
                onChange={(v) => setWidget("showDiskCard", v)}
              />
              <ToggleRow
                label="Network Throughput Card"
                description="Display RX/TX throughput chart and active adapters"
                checked={settings.overviewWidgets.showNetworkCard}
                onChange={(v) => setWidget("showNetworkCard", v)}
              />
              <ToggleRow
                label="GPU Utilization Section"
                description="Display GPU load and dedicated VRAM telemetry"
                checked={settings.overviewWidgets.showGpuSection}
                onChange={(v) => setWidget("showGpuSection", v)}
              />
              <ToggleRow
                label="Top Consumers List"
                description="Display highest CPU and memory processes on Overview"
                checked={settings.overviewWidgets.showTopConsumers}
                onChange={(v) => setWidget("showTopConsumers", v)}
              />
            </div>
          </section>

          <section
            className="surface-card flex flex-col gap-4"
            style={{ padding: "var(--card-padding)" }}
          >
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Process Table Columns &amp; Units
            </h3>

            <div className="flex flex-col gap-2">
              <span className="text-[11px] text-[var(--text-muted)]">
                Name, PID, CPU, Memory, and Actions are always shown. Toggle optional columns below:
              </span>
              <ToggleRow
                label="Status Column"
                description="Running, Sleeping, or Idle badge"
                checked={settings.processColumns.status}
                onChange={(v) => setProcessColumn("status", v)}
              />
              <ToggleRow
                label="Disk I/O Column"
                description="Combined per-process read/write throughput"
                checked={settings.processColumns.disk}
                onChange={(v) => setProcessColumn("disk", v)}
              />
              <ToggleRow
                label="GPU Column"
                description="Shown when platform reports per-process GPU stats"
                checked={settings.processColumns.gpu}
                onChange={(v) => setProcessColumn("gpu", v)}
              />
              <ToggleRow
                label="Priority Column"
                description="Current OS scheduling priority class"
                checked={settings.processColumns.priority}
                onChange={(v) => setProcessColumn("priority", v)}
              />
              <ToggleRow
                label="User Account Column"
                description="Owner username for each process when readable"
                checked={settings.processColumns.user}
                onChange={(v) => setProcessColumn("user", v)}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--border-subtle)] text-xs">
              <label className="flex flex-col gap-1.5">
                <span className="font-medium text-[var(--text-secondary)]">
                  Storage &amp; Memory Units
                </span>
                <select
                  value={settings.unitSystem}
                  onChange={(e) =>
                    void patch({ unitSystem: e.target.value as UnitSystem })
                  }
                  className="h-9 px-2.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus-accent"
                >
                  <option value="binary">Binary (GB, base 1024)</option>
                  <option value="iec">IEC (GiB, base 1024)</option>
                  <option value="decimal">Decimal (GB, base 1000)</option>
                </select>
              </label>

              <div className="flex flex-col gap-1.5">
                <span className="font-medium text-[var(--text-secondary)]">
                  Clock &amp; Timestamp Format
                </span>
                <div className="grid grid-cols-2 gap-1.5 h-9">
                  <button
                    type="button"
                    onClick={() => void patch({ use24HourTime: true })}
                    className={`rounded-md border text-xs font-medium cursor-pointer ${
                      settings.use24HourTime
                        ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-accent"
                        : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
                    }`}
                  >
                    24-Hour
                  </button>
                  <button
                    type="button"
                    onClick={() => void patch({ use24HourTime: false })}
                    className={`rounded-md border text-xs font-medium cursor-pointer ${
                      !settings.use24HourTime
                        ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-accent"
                        : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
                    }`}
                  >
                    12-Hour
                  </button>
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* TAB 4: BEHAVIOR & DIAGNOSTICS */}
      {subTab === "behavior" && (
        <div
          className="flex flex-col"
          style={{ gap: "var(--grid-gap)" }}
        >
          <section
            className="surface-card flex flex-col gap-4"
            style={{ padding: "var(--card-padding)" }}
          >
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Polling Intervals &amp; Process Safety
              </h3>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                Balance real-time responsiveness against background CPU overhead.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <label className="flex flex-col gap-1.5">
                <span className="font-medium text-[var(--text-secondary)]">
                  Telemetry Interval
                </span>
                <select
                  value={settings.refreshIntervalMs}
                  onChange={(e) =>
                    void patch({ refreshIntervalMs: Number(e.target.value) })
                  }
                  className="h-9 px-2.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-mono-num focus-accent"
                >
                  <option value={1000}>1.0 s (Fast)</option>
                  <option value={1500}>1.5 s (Balanced)</option>
                  <option value={2000}>2.0 s</option>
                  <option value={5000}>5.0 s (Low overhead)</option>
                </select>
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-medium text-[var(--text-secondary)]">
                  Ports Polling Interval
                </span>
                <select
                  value={settings.portsRefreshIntervalMs}
                  onChange={(e) =>
                    void patch({
                      portsRefreshIntervalMs: Number(e.target.value),
                    })
                  }
                  className="h-9 px-2.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-mono-num focus-accent"
                >
                  <option value={1500}>1.5 s (Fast)</option>
                  <option value={3000}>3.0 s (Balanced)</option>
                  <option value={5000}>5.0 s</option>
                  <option value={10000}>10.0 s (Low overhead)</option>
                </select>
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-medium text-[var(--text-secondary)]">
                  Profile Watcher Interval
                </span>
                <select
                  value={settings.profilePollIntervalMs}
                  onChange={(e) =>
                    void patch({
                      profilePollIntervalMs: Number(e.target.value),
                    })
                  }
                  className="h-9 px-2.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-mono-num focus-accent"
                >
                  <option value={2000}>2.0 s (Responsive)</option>
                  <option value={5000}>5.0 s (Balanced)</option>
                  <option value={10000}>10.0 s</option>
                  <option value={30000}>30.0 s (Minimal)</option>
                </select>
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-medium text-[var(--text-secondary)]">
                  Default Process View
                </span>
                <select
                  value={settings.defaultProcessView}
                  onChange={(e) =>
                    void patch({
                      defaultProcessView: e.target.value as ProcessViewMode,
                    })
                  }
                  className="h-9 px-2.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus-accent"
                >
                  <option value="flat">Flat List (Sorted)</option>
                  <option value="tree">Parent / Child Tree</option>
                </select>
              </label>
            </div>

            <ToggleRow
              label="Confirm Before Termination"
              description="Show warning modal before End Task / Force Kill actions"
              checked={settings.confirmBeforeKill}
              onChange={(checked) => void patch({ confirmBeforeKill: checked })}
            />
          </section>

          {/* System Tray & Mini HUD Overlay */}
          <section
            className="surface-card flex flex-col gap-4"
            style={{ padding: "var(--card-padding)" }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  System Tray &amp; Mini HUD Overlay
                </h3>
                <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                  Keep monitoring quietly in the tray and pin a compact live bar above other windows.
                </p>
              </div>
              {onToggleMiniHud && (
                <button
                  type="button"
                  onClick={onToggleMiniHud}
                  className={`h-8 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 border cursor-pointer ${
                    miniHudVisible
                      ? "badge-accent border-[var(--accent-primary-border)]"
                      : "bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                  }`}
                >
                  <PictureInPicture2 className="w-3.5 h-3.5" />
                  <span>{miniHudVisible ? "Hide Mini HUD" : "Open Mini HUD"}</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
              <ToggleRow
                label="Launch at Windows Login"
                description="Register Better Task Manager to start automatically when you sign in"
                checked={settings.launchAtLogin}
                onChange={(checked) => void patch({ launchAtLogin: checked })}
              />
              <ToggleRow
                label="Start Minimized to Tray"
                description="Launch silently in the system tray without popping open the main window"
                checked={settings.startMinimizedToTray}
                onChange={(checked) =>
                  void patch({ startMinimizedToTray: checked })
                }
              />
              <ToggleRow
                label="Minimize to System Tray on Close"
                description="Hide main window to the tray instead of exiting (quit via tray menu)"
                checked={settings.minimizeToTray}
                onChange={(checked) => void patch({ minimizeToTray: checked })}
              />
              <ToggleRow
                label="Show Live Metrics in Tray Tooltip"
                description="Display live CPU, RAM, and GPU stats when hovering the tray icon"
                checked={settings.showTrayTooltipMetrics}
                onChange={(checked) =>
                  void patch({ showTrayTooltipMetrics: checked })
                }
              />
              <ToggleRow
                label="Mini HUD Always on Top"
                description="Pin the compact floating HUD bar above other desktop windows"
                checked={settings.hudAlwaysOnTop}
                onChange={(checked) => {
                  void setHudAlwaysOnTop(checked).catch(() => {});
                  void patch({ hudAlwaysOnTop: checked });
                }}
              />
              <div className="flex flex-col justify-center gap-1.5 p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[var(--text-primary)]">
                    Mini HUD Opacity
                  </span>
                  <span className="font-mono-num font-semibold text-accent">
                    {settings.hudOpacity}%
                  </span>
                </div>
                <input
                  type="range"
                  min={60}
                  max={100}
                  step={2}
                  aria-label="Mini HUD opacity percentage"
                  value={settings.hudOpacity}
                  onChange={(e) =>
                    void patch({ hudOpacity: Number(e.target.value) })
                  }
                  className="w-full cursor-pointer"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <ToggleRow
                label="Show GPU in HUD"
                description="GPU load & VRAM"
                checked={settings.hudShowGpu}
                onChange={(checked) => void patch({ hudShowGpu: checked })}
              />
              <ToggleRow
                label="Show Network in HUD"
                description="RX / TX throughput"
                checked={settings.hudShowNet}
                onChange={(checked) => void patch({ hudShowNet: checked })}
              />
              <ToggleRow
                label="Show Disk in HUD"
                description="Read / write rate"
                checked={settings.hudShowDisk}
                onChange={(checked) => void patch({ hudShowDisk: checked })}
              />
            </div>
          </section>

          {/* Global Hotkeys */}
          <section
            className="surface-card flex flex-col gap-4"
            style={{ padding: "var(--card-padding)" }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Keyboard className="w-4 h-4 text-accent" />
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                    Global Hotkeys
                  </h3>
                  <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                    System-wide Windows shortcuts to summon the main window or toggle the Mini HUD overlay from any app or game.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void refreshHotkeyStatus()}
                className="h-7 px-2.5 rounded-md text-[11px] font-medium inline-flex items-center gap-1 border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Refresh Status</span>
              </button>
            </div>

            <ToggleRow
              label="Enable Global Hotkeys"
              description="Register keyboard shortcuts globally while Better Task Manager runs"
              checked={settings.globalHotkeysEnabled}
              onChange={(checked) => {
                void patch({ globalHotkeysEnabled: checked }).then(() =>
                  window.setTimeout(() => void refreshHotkeyStatus(), 250)
                );
              }}
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-[var(--text-primary)]">
                    Show / Focus Main Window
                  </span>
                  {hotkeyStatus && (
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded border font-medium ${
                        hotkeyStatus.showMainActive
                          ? "bg-emerald-500/12 text-emerald-500 border-emerald-500/30"
                          : "bg-slate-500/12 text-[var(--text-muted)] border-[var(--border-subtle)]"
                      }`}
                    >
                      {hotkeyStatus.showMainActive
                        ? "Registered"
                        : hotkeyStatus.enabled
                          ? "Inactive"
                          : "Disabled"}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={hotkeyMainDraft}
                    onChange={(e) => setHotkeyMainDraft(e.target.value)}
                    placeholder="Ctrl+Alt+M"
                    className="flex-1 min-w-0 h-8 px-2.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] font-mono-num text-[var(--text-primary)] focus-accent"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveHotkey("hotkeyShowMain", hotkeyMainDraft)}
                    className="h-8 px-3 rounded text-xs font-medium btn-primary cursor-pointer shrink-0"
                  >
                    Apply
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[10px]">
                  {["Ctrl+Alt+M", "Ctrl+Shift+Esc", "Ctrl+Alt+T"].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setHotkeyMainDraft(preset)}
                      className="px-2 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)] font-mono-num cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                {hotkeyStatus?.showMainError && (
                  <div className="text-[11px] text-rose-500">
                    {hotkeyStatus.showMainError}
                  </div>
                )}
              </div>

              <div className="p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-[var(--text-primary)]">
                    Toggle Mini HUD Overlay
                  </span>
                  {hotkeyStatus && (
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded border font-medium ${
                        hotkeyStatus.toggleHudActive
                          ? "bg-emerald-500/12 text-emerald-500 border-emerald-500/30"
                          : "bg-slate-500/12 text-[var(--text-muted)] border-[var(--border-subtle)]"
                      }`}
                    >
                      {hotkeyStatus.toggleHudActive
                        ? "Registered"
                        : hotkeyStatus.enabled
                          ? "Inactive"
                          : "Disabled"}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={hotkeyHudDraft}
                    onChange={(e) => setHotkeyHudDraft(e.target.value)}
                    placeholder="Ctrl+Alt+H"
                    className="flex-1 min-w-0 h-8 px-2.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] font-mono-num text-[var(--text-primary)] focus-accent"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveHotkey("hotkeyToggleHud", hotkeyHudDraft)}
                    className="h-8 px-3 rounded text-xs font-medium btn-primary cursor-pointer shrink-0"
                  >
                    Apply
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[10px]">
                  {["Ctrl+Alt+H", "Ctrl+Shift+O", "Alt+F10"].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setHotkeyHudDraft(preset)}
                      className="px-2 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)] font-mono-num cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                {hotkeyStatus?.toggleHudError && (
                  <div className="text-[11px] text-rose-500">
                    {hotkeyStatus.toggleHudError}
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* App Updates */}
          <section
            className="surface-card flex flex-col gap-3"
            style={{ padding: "var(--card-padding)" }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                    App Updates
                  </h3>
                  <span className="font-mono-num text-[11px] px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)]">
                    v{APP_VERSION}
                  </span>
                  {updateResult?.updateAvailable && updateResult.latestVersion && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-500 font-semibold">
                      v{updateResult.latestVersion} available
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                  Checks GitHub Releases for newer Windows portable and installer builds.
                </p>
              </div>
              <button
                type="button"
                disabled={checkingUpdate}
                onClick={() => void handleCheckUpdates()}
                className="h-8 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${checkingUpdate ? "animate-spin" : ""}`}
                />
                <span>{checkingUpdate ? "Checking..." : "Check for Updates"}</span>
              </button>
            </div>

            <ToggleRow
              label="Check for Updates on Startup"
              description="Quietly check GitHub Releases in the background when the app starts"
              checked={settings.checkUpdatesOnStartup}
              onChange={(checked) =>
                void patch({ checkUpdatesOnStartup: checked })
              }
            />

            {updateResult && (
              <div className="p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-col gap-0.5 min-w-0">
                  {updateResult.error ? (
                    <span className="text-amber-500">
                      Update check failed: {updateResult.error}
                    </span>
                  ) : updateResult.updateAvailable ? (
                    <span className="text-emerald-500 font-medium">
                      Better Task Manager v{updateResult.latestVersion} is ready to download.
                    </span>
                  ) : (
                    <span className="text-[var(--text-primary)] font-medium">
                      You are on the latest version
                      {updateResult.latestVersion ? ` (v${updateResult.latestVersion})` : ""}.
                    </span>
                  )}
                  <span className="text-[11px] text-[var(--text-muted)] font-mono-num">
                    Checked {formatTimeShort(updateResult.checkedAtMs)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void openExternalUrl(updateResult.releaseUrl)}
                    className="h-7 px-2.5 rounded text-[11px] font-medium inline-flex items-center gap-1 border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-strong)] cursor-pointer"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Release Page</span>
                  </button>
                  {updateResult.portableUrl && (
                    <button
                      type="button"
                      onClick={() => void openExternalUrl(updateResult.portableUrl!)}
                      className="h-7 px-2.5 rounded text-[11px] font-medium inline-flex items-center gap-1 btn-primary cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      <span>Portable .exe</span>
                    </button>
                  )}
                  {updateResult.setupUrl && (
                    <button
                      type="button"
                      onClick={() => void openExternalUrl(updateResult.setupUrl!)}
                      className="h-7 px-2.5 rounded text-[11px] font-medium inline-flex items-center gap-1 border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-accent hover:border-[var(--accent-primary-border)] cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      <span>Setup .exe</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Export / Import & Reset */}
          <section
            className="surface-card flex flex-col gap-3"
            style={{ padding: "var(--card-padding)" }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  Backup, Transfer &amp; Reset
                </h3>
                <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                  Export or paste JSON to back up themes, colors, layout, and polling preferences.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleExportJson()}
                  className="h-8 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--border-strong)] cursor-pointer"
                >
                  {copiedExport ? (
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedExport ? "Copied JSON" : "Export Settings JSON"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setImportOpen((v) => !v);
                    setImportError(null);
                  }}
                  className="h-8 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--border-strong)] cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Import JSON</span>
                </button>
              </div>
            </div>

            {importOpen && (
              <div className="p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-2">
                <textarea
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  rows={5}
                  placeholder='Paste exported settings JSON here (e.g. {"themePreset":"nord", ...})'
                  className="w-full p-2.5 rounded text-[11px] font-mono-num bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus-accent"
                />
                {importError && (
                  <div className="text-[11px] text-rose-500">{importError}</div>
                )}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setImportOpen(false);
                      setImportError(null);
                    }}
                    className="h-7 px-3 rounded text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleImportJson()}
                    className="h-7 px-3 rounded text-xs font-semibold btn-primary cursor-pointer"
                  >
                    Validate &amp; Apply
                  </button>
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-col gap-3">
              <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)] min-w-0">
                <span className="shrink-0">Config File:</span>
                <span
                  className="font-mono-num text-[var(--text-secondary)] truncate"
                  title={hostInfo?.configPath ?? "OS App Data Directory"}
                >
                  {hostInfo?.configPath ?? "OS App Data Directory"}
                </span>
                {hostInfo?.configPath && (
                  <button
                    type="button"
                    onClick={() => void handleCopyConfigPath()}
                    title="Copy config file path"
                    aria-label="Copy config file path"
                    className="w-6 h-6 rounded inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] shrink-0 cursor-pointer"
                  >
                    {copiedConfigPath ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleResetAppearance()}
                  className="h-8 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Appearance Only</span>
                </button>

                {!confirmResetAll ? (
                  <button
                    type="button"
                    onClick={() => setConfirmResetAll(true)}
                    className="h-8 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 border border-rose-500/35 bg-rose-500/10 text-rose-500 hover:bg-rose-500/18 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset All Defaults</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleResetAll()}
                      className="h-8 px-3 rounded-md text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white cursor-pointer"
                    >
                      Confirm Reset All
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmResetAll(false)}
                      className="h-8 px-2.5 rounded-md text-xs border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            </div>
          </section>

          {hostInfo && (
            <section
              className="surface-card flex flex-col gap-3"
              style={{ padding: "var(--card-padding)" }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                  <Shield className="w-4 h-4 text-accent" />
                  <span>Platform Capabilities &amp; Permissions</span>
                </div>
                {!hostInfo.isElevated && onRestartAsAdmin && (
                  <button
                    type="button"
                    onClick={onRestartAsAdmin}
                    className="h-7 px-2.5 rounded-md text-[11px] font-semibold inline-flex items-center gap-1.5 bg-amber-500/15 border border-amber-500/40 text-amber-500 hover:bg-amber-500/25 cursor-pointer"
                  >
                    <Shield className="w-3.5 h-3.5" />
                    <span>Restart as Administrator</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                {[
                  {
                    label: "Priority Adjustment",
                    ok: hostInfo.capabilities.canSetPriority,
                  },
                  {
                    label: "CPU Core Affinity",
                    ok: hostInfo.capabilities.canSetAffinity,
                  },
                  {
                    label: "Graceful Close",
                    ok: hostInfo.capabilities.supportsGracefulClose,
                  },
                  {
                    label: "Per-Process GPU",
                    ok: hostInfo.capabilities.supportsPerProcessGpu,
                  },
                  {
                    label: "Per-Process Network",
                    ok: hostInfo.capabilities.supportsPerProcessNetwork,
                  },
                  {
                    label: "Elevated Session",
                    ok: hostInfo.isElevated,
                  },
                ].map((cap) => (
                  <div
                    key={cap.label}
                    className="px-3 py-2 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-center justify-between"
                  >
                    <span className="text-[var(--text-secondary)]">
                      {cap.label}
                    </span>
                    <span
                      className={`font-mono-num text-[11px] font-medium ${
                        cap.ok ? "text-emerald-400" : "text-[var(--text-muted)]"
                      }`}
                    >
                      {cap.ok ? "Yes" : "No"}
                    </span>
                  </div>
                ))}
              </div>

              {hostInfo.capabilities.notes.length > 0 && (
                <div className="flex flex-col gap-1.5 pt-1">
                  {hostInfo.capabilities.notes.map((note, idx) => (
                    <div
                      key={idx}
                      className="flex items-start gap-2 text-[11px] text-[var(--text-muted)]"
                    >
                      <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-accent" />
                      <span>{note}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
