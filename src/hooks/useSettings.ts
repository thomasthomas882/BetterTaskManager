import { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  getConfig,
  isTauriRuntime,
  resetConfig,
  updateSettings,
} from "../lib/tauri";
import { setFormattingPreferences } from "../lib/format";
import {
  applySettingsToDocument,
  DEFAULT_CUSTOM_COLORS,
  DEFAULT_OVERVIEW_WIDGETS,
  DEFAULT_PROCESS_COLUMNS,
  DEFAULT_SETTINGS,
  mergeSettingsWithDefaults,
} from "../lib/themes";
import type { AppConfig, AppSettings, ThemePreference } from "../types/models";

const DEFAULT_FOCUS_MODE = {
  enabled: false,
  manualActive: false,
  targetPowerPlanGuid: null,
  pauseAlertsDuringFocus: true,
  triggerProcesses: [] as string[],
};

const DEFAULT_CONFIG: AppConfig = {
  schemaVersion: 1,
  settings: { ...DEFAULT_SETTINGS },
  performanceProfiles: [],
  cleanupRules: [],
  alertRules: [],
  focusMode: { ...DEFAULT_FOCUS_MODE },
};

function normalizeConfig(raw: AppConfig): AppConfig {
  return {
    ...raw,
    settings: mergeSettingsWithDefaults(raw.settings),
    alertRules: raw.alertRules ?? [],
    focusMode: {
      ...DEFAULT_FOCUS_MODE,
      ...(raw.focusMode ?? {}),
      triggerProcesses: Array.isArray(raw.focusMode?.triggerProcesses)
        ? raw.focusMode.triggerProcesses
        : [],
    },
  };
}

function resolveTheme(pref: ThemePreference): "dark" | "light" {
  if (pref === "light") return "light";
  if (pref === "dark") return "dark";
  if (typeof window !== "undefined" && window.matchMedia) {
    return window.matchMedia("(prefers-color-scheme: light)").matches
      ? "light"
      : "dark";
  }
  return "dark";
}

export function useSettings() {
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    getConfig()
      .then((loadedCfg) => {
        if (active) {
          setConfig(normalizeConfig(loadedCfg));
          setLoaded(true);
        }
      })
      .catch(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  // Keep main and Mini HUD windows synchronized when settings change in another window
  useEffect(() => {
    if (!isTauriRuntime()) return undefined;
    let unlisten: (() => void) | null = null;
    let active = true;
    void listen<AppConfig>("settings-updated", (event) => {
      if (!active) return;
      setConfig(normalizeConfig(event.payload));
    }).then((fn) => {
      if (active) {
        unlisten = fn;
      } else {
        fn();
      }
    });
    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, []);

  // Synchronize theme, colors, density, radius, font scale, and formatters live
  useEffect(() => {
    const apply = () => {
      const resolved = resolveTheme(config.settings.theme);
      applySettingsToDocument(config.settings, resolved);
      setFormattingPreferences({
        unitSystem: config.settings.unitSystem,
        use24HourTime: config.settings.use24HourTime,
      });
    };
    apply();

    if (config.settings.theme === "system" && window.matchMedia) {
      const mq = window.matchMedia("(prefers-color-scheme: light)");
      mq.addEventListener("change", apply);
      return () => mq.removeEventListener("change", apply);
    }
    return undefined;
  }, [config.settings]);

  const saveSettings = useCallback(async (next: AppSettings) => {
    const merged = mergeSettingsWithDefaults(next);
    const updated = await updateSettings(merged);
    setConfig(normalizeConfig(updated));
    return updated;
  }, []);

  const patchSettings = useCallback(
    async (partial: Partial<AppSettings>) => {
      const merged = mergeSettingsWithDefaults({
        ...config.settings,
        ...partial,
      });
      return saveSettings(merged);
    },
    [config.settings, saveSettings]
  );

  const refreshConfig = useCallback(async () => {
    const latest = await getConfig();
    setConfig(normalizeConfig(latest));
  }, []);

  const resetAppearance = useCallback(async () => {
    return saveSettings({
      ...config.settings,
      theme: DEFAULT_SETTINGS.theme,
      themePreset: DEFAULT_SETTINGS.themePreset,
      customColors: { ...DEFAULT_CUSTOM_COLORS },
      uiDensity: DEFAULT_SETTINGS.uiDensity,
      fontScale: DEFAULT_SETTINGS.fontScale,
      cornerRadius: DEFAULT_SETTINGS.cornerRadius,
      sidebarMode: DEFAULT_SETTINGS.sidebarMode,
      sidebarPosition: DEFAULT_SETTINGS.sidebarPosition,
      showSidebarGauges: DEFAULT_SETTINGS.showSidebarGauges,
      chartStyle: DEFAULT_SETTINGS.chartStyle,
      showChartGrid: DEFAULT_SETTINGS.showChartGrid,
      chartHistoryPoints: DEFAULT_SETTINGS.chartHistoryPoints,
      overviewColumns: DEFAULT_SETTINGS.overviewColumns,
      overviewWidgets: { ...DEFAULT_OVERVIEW_WIDGETS },
      processColumns: { ...DEFAULT_PROCESS_COLUMNS },
      unitSystem: DEFAULT_SETTINGS.unitSystem,
      use24HourTime: DEFAULT_SETTINGS.use24HourTime,
    });
  }, [config.settings, saveSettings]);

  const restoreDefaults = useCallback(async () => {
    const restored = await resetConfig();
    setConfig({
      ...restored,
      settings: mergeSettingsWithDefaults(restored.settings),
    });
    return restored;
  }, []);

  return {
    config,
    settings: config.settings,
    loaded,
    refreshConfig,
    saveSettings,
    patchSettings,
    resetAppearance,
    restoreDefaults,
  };
}
