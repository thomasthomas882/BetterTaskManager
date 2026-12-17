import { useCallback, useEffect, useState } from "react";
import { getConfig, resetConfig, updateSettings } from "../lib/tauri";
import type { AppConfig, AppSettings, ThemePreference } from "../types/models";

const DEFAULT_CONFIG: AppConfig = {
  schemaVersion: 1,
  settings: {
    refreshIntervalMs: 1500,
    theme: "dark",
    defaultProcessView: "flat",
    confirmBeforeKill: true,
    profilePollIntervalMs: 5000,
  },
  performanceProfiles: [],
  cleanupRules: [],
};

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
          setConfig(loadedCfg);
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

  // Keep document theme attribute synchronized with settings + OS preference changes
  useEffect(() => {
    const apply = () => {
      const resolved = resolveTheme(config.settings.theme);
      document.documentElement.setAttribute("data-theme", resolved);
    };
    apply();

    if (config.settings.theme === "system" && window.matchMedia) {
      const mq = window.matchMedia("(prefers-color-scheme: light)");
      mq.addEventListener("change", apply);
      return () => mq.removeEventListener("change", apply);
    }
    return undefined;
  }, [config.settings.theme]);

  const saveSettings = useCallback(async (next: AppSettings) => {
    const updated = await updateSettings(next);
    setConfig(updated);
    return updated;
  }, []);

  const patchSettings = useCallback(
    async (partial: Partial<AppSettings>) => {
      const merged: AppSettings = { ...config.settings, ...partial };
      return saveSettings(merged);
    },
    [config.settings, saveSettings]
  );

  const refreshConfig = useCallback(async () => {
    const latest = await getConfig();
    setConfig(latest);
  }, []);

  const restoreDefaults = useCallback(async () => {
    const restored = await resetConfig();
    setConfig(restored);
    return restored;
  }, []);

  return {
    config,
    settings: config.settings,
    loaded,
    refreshConfig,
    saveSettings,
    patchSettings,
    restoreDefaults,
  };
}
