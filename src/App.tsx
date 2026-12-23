import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, X } from "lucide-react";
import { listen } from "@tauri-apps/api/event";
import type {
  ActiveTab,
  AlertEngineStatus,
  AlertEvent,
  FocusModeStatus,
  UpdateCheckResult,
} from "./types/models";
import { useSettings } from "./hooks/useSettings";
import { useTelemetry } from "./hooks/useTelemetry";
import {
  getAlertStatus,
  getMiniHudVisible,
  getPowerStatus,
  isTauriRuntime,
  restartAsAdmin,
  setHudAlwaysOnTop,
  toggleMiniHud,
} from "./lib/tauri";
import { parseAppError } from "./lib/format";
import { checkForAppUpdate } from "./lib/updates";
import { Sidebar } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { OverviewPage } from "./components/OverviewPage";
import { ProcessTablePage } from "./components/ProcessTablePage";
import { PortsPage } from "./components/PortsPage";
import { StartupAppsPage } from "./components/StartupAppsPage";
import { ServicesPage } from "./components/ServicesPage";
import { ScheduledTasksPage } from "./components/ScheduledTasksPage";
import { AlertsPage } from "./components/AlertsPage";
import { DiskAnalyzerPage } from "./components/DiskAnalyzerPage";
import { ProfilesPage } from "./components/ProfilesPage";
import { SettingsPage } from "./components/SettingsPage";
import { MiniHudOverlay } from "./components/MiniHudOverlay";

interface Toast {
  id: number;
  kind: "success" | "error" | "warning";
  title: string;
  detail?: string;
}

const EMPTY_ALERT_STATUS: AlertEngineStatus = {
  enabled: true,
  activeBreaches: [],
  recentEvents: [],
  unacknowledgedCount: 0,
};

export function App() {
  const {
    config,
    settings,
    loaded,
    refreshConfig,
    saveSettings,
    patchSettings,
    resetAppearance,
    restoreDefaults,
  } = useSettings();
  const {
    hostInfo,
    snapshot,
    history,
    paused,
    loading,
    error,
    togglePause,
    refreshNow,
  } = useTelemetry(settings.refreshIntervalMs, settings.chartHistoryPoints);

  const [activeTab, setActiveTab] = useState<ActiveTab>("overview");
  const appliedStartupTabRef = useRef(false);
  const [selectedPid, setSelectedPid] = useState<number | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [alertStatus, setAlertStatus] = useState<AlertEngineStatus>(EMPTY_ALERT_STATUS);
  const [miniHudVisible, setMiniHudVisible] = useState(false);
  const [focusModeStatus, setFocusModeStatus] = useState<FocusModeStatus | null>(null);
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const updateCheckedRef = useRef(false);

  // Apply configured startup tab once after persisted settings finish loading.
  useEffect(() => {
    if (loaded && !appliedStartupTabRef.current) {
      appliedStartupTabRef.current = true;
      setActiveTab(settings.defaultTab);
    }
  }, [loaded, settings.defaultTab]);

  // Quietly check for app updates once on mount in Tauri when enabled.
  useEffect(() => {
    if (!loaded || updateCheckedRef.current) return;
    updateCheckedRef.current = true;
    if (isTauriRuntime() && settings.checkUpdatesOnStartup) {
      void checkForAppUpdate().then(setUpdateResult);
    }
  }, [loaded, settings.checkUpdatesOnStartup]);

  const notify = useCallback(
    (kind: "success" | "error" | "warning", title: string, detail?: string) => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
      setToasts((prev) => [...prev.slice(-3), { id, kind, title, detail }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 5000);
    },
    []
  );

  const refreshAlertStatus = useCallback(async () => {
    try {
      const st = await getAlertStatus();
      setAlertStatus(st);
    } catch {
      // ignore transient IPC error
    }
  }, []);

  // Poll alert engine status whenever telemetry updates
  useEffect(() => {
    void refreshAlertStatus();
  }, [snapshot?.system.timestampMs, refreshAlertStatus]);

  // Lightly sync Power / Focus Mode active status so TopBar pill & alert suppression stay current
  useEffect(() => {
    let active = true;
    const syncPower = () => {
      void getPowerStatus()
        .then((snap) => {
          if (active) setFocusModeStatus(snap.focusMode);
        })
        .catch(() => {});
    };
    syncPower();
    const id = window.setInterval(syncPower, 5000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, []);

  const focusSuppressesNonCritical =
    focusModeStatus?.suppressingAlertNotifications ?? false;

  // Listen for live alert events (Tauri backend event + browser preview custom event)
  useEffect(() => {
    const handleAlertEvent = (ev: AlertEvent) => {
      if (focusSuppressesNonCritical && ev.severity !== "critical") {
        void refreshAlertStatus();
        return;
      }
      notify(
        ev.severity === "critical" ? "error" : "warning",
        `Alert: ${ev.ruleName}`,
        ev.message
      );
      void refreshAlertStatus();
    };

    const onBrowserAlert = (e: Event) => {
      const detail = (e as CustomEvent<AlertEvent>).detail;
      if (detail) handleAlertEvent(detail);
    };
    window.addEventListener("btm-alert-triggered", onBrowserAlert);

    let unlistenAlert: (() => void) | null = null;
    let unlistenHud: (() => void) | null = null;
    let active = true;
    if (isTauriRuntime()) {
      void listen<AlertEvent>("alert-triggered", (event) => {
        handleAlertEvent(event.payload);
      }).then((fn) => {
        if (active) {
          unlistenAlert = fn;
        } else {
          fn();
        }
      });
      void listen<boolean>("hud-visibility-changed", (event) => {
        if (active) setMiniHudVisible(event.payload);
      }).then((fn) => {
        if (active) {
          unlistenHud = fn;
        } else {
          fn();
        }
      });
    }

    return () => {
      active = false;
      window.removeEventListener("btm-alert-triggered", onBrowserAlert);
      if (unlistenAlert) unlistenAlert();
      if (unlistenHud) unlistenHud();
    };
  }, [notify, refreshAlertStatus, focusSuppressesNonCritical]);

  // Sync Mini HUD visibility state on mount (Tauri mode)
  useEffect(() => {
    getMiniHudVisible()
      .then(setMiniHudVisible)
      .catch(() => {});
  }, []);

  const handleRestartAsAdmin = useCallback(async () => {
    try {
      await restartAsAdmin();
    } catch (err) {
      const parsed = parseAppError(err);
      notify("error", "Cannot Restart as Administrator", parsed.message);
    }
  }, [notify]);

  const handleToggleMiniHud = useCallback(async () => {
    try {
      const visible = await toggleMiniHud();
      setMiniHudVisible(visible);
    } catch (err) {
      notify(
        "error",
        "Mini HUD Error",
        err instanceof Error ? err.message : "Could not toggle Mini HUD overlay."
      );
    }
  }, [notify]);

  const handleToggleHudPin = useCallback(
    async (next: boolean) => {
      try {
        await setHudAlwaysOnTop(next);
        await patchSettings({ hudAlwaysOnTop: next });
      } catch {
        // ignore if unsupported in preview
      }
    },
    [patchSettings]
  );

  // Global keyboard shortcut: Space pauses/resumes telemetry when not focused in a form control
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== " ") return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        tag === "BUTTON"
      ) {
        return;
      }
      e.preventDefault();
      togglePause();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [togglePause]);

  const handleInspectFromOtherTab = (pid: number) => {
    setSelectedPid(pid);
    setActiveTab("processes");
  };

  const handleToggleTheme = () => {
    const next = settings.theme === "light" ? "dark" : "light";
    void patchSettings({ theme: next });
  };

  const handleToggleSidebarMode = () => {
    const next = settings.sidebarMode === "compact" ? "expanded" : "compact";
    void patchSettings({ sidebarMode: next });
  };

  return (
    <div
      className={`h-screen w-screen flex overflow-hidden bg-[var(--bg-app)] text-[var(--text-primary)] ${
        settings.sidebarPosition === "right" ? "flex-row-reverse" : "flex-row"
      }`}
    >
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        system={snapshot?.system ?? null}
        sidebarMode={settings.sidebarMode}
        sidebarPosition={settings.sidebarPosition}
        showGauges={settings.showSidebarGauges}
        unacknowledgedAlertCount={alertStatus.unacknowledgedCount}
        updateAvailable={updateResult?.updateAvailable ?? false}
        onToggleSidebarMode={handleToggleSidebarMode}
      />

      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
        <TopBar
          activeTab={activeTab}
          hostInfo={hostInfo}
          system={snapshot?.system ?? null}
          paused={paused}
          refreshIntervalMs={settings.refreshIntervalMs}
          theme={settings.theme}
          miniHudVisible={miniHudVisible}
          focusModeActive={focusModeStatus?.active ?? false}
          onRestartAsAdmin={() => void handleRestartAsAdmin()}
          onToggleMiniHud={() => void handleToggleMiniHud()}
          onTogglePause={togglePause}
          onRefreshNow={() => void refreshNow()}
          onChangeInterval={(ms) => void patchSettings({ refreshIntervalMs: ms })}
          onToggleTheme={handleToggleTheme}
        />

        {error && (
          <div className="mx-5 mt-3 px-3.5 py-2.5 rounded-md bg-rose-500/12 border border-rose-500/30 text-xs text-rose-500 flex items-center gap-2 shrink-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error.message}</span>
          </div>
        )}

        <main className="flex-1 min-h-0 flex flex-col overflow-y-auto">
          {activeTab === "overview" && (
            <OverviewPage
              system={snapshot?.system ?? null}
              processes={snapshot?.processes ?? []}
              history={history}
              loading={loading}
              chartStyle={settings.chartStyle}
              showChartGrid={settings.showChartGrid}
              overviewColumns={settings.overviewColumns}
              overviewWidgets={settings.overviewWidgets}
              activeBreaches={alertStatus.activeBreaches}
              onInspectProcess={handleInspectFromOtherTab}
            />
          )}

          {activeTab === "processes" && (
            <ProcessTablePage
              processes={snapshot?.processes ?? []}
              hostInfo={hostInfo}
              defaultViewMode={settings.defaultProcessView}
              confirmBeforeKill={settings.confirmBeforeKill}
              uiDensity={settings.uiDensity}
              visibleColumns={settings.processColumns}
              selectedPid={selectedPid}
              onSelectPid={setSelectedPid}
              onRestartAsAdmin={() => void handleRestartAsAdmin()}
              onNotify={notify}
              onRefreshNow={() => void refreshNow()}
            />
          )}

          {activeTab === "ports" && (
            <PortsPage
              processes={snapshot?.processes ?? []}
              hostInfo={hostInfo}
              paused={paused}
              confirmBeforeKill={settings.confirmBeforeKill}
              uiDensity={settings.uiDensity}
              refreshIntervalMs={settings.portsRefreshIntervalMs}
              onInspectProcess={handleInspectFromOtherTab}
              onNotify={notify}
              onRefreshTelemetry={() => void refreshNow()}
            />
          )}

          {activeTab === "startup" && (
            <StartupAppsPage
              uiDensity={settings.uiDensity}
              isElevated={hostInfo?.isElevated ?? false}
              onRestartAsAdmin={() => void handleRestartAsAdmin()}
              onNotify={notify}
            />
          )}

          {activeTab === "services" && (
            <ServicesPage
              uiDensity={settings.uiDensity}
              isElevated={hostInfo?.isElevated ?? false}
              onRestartAsAdmin={() => void handleRestartAsAdmin()}
              onInspectProcess={handleInspectFromOtherTab}
              onNotify={notify}
            />
          )}

          {activeTab === "tasks" && (
            <ScheduledTasksPage
              uiDensity={settings.uiDensity}
              hostInfo={hostInfo}
              onRestartAsAdmin={() => void handleRestartAsAdmin()}
              onNotify={notify}
            />
          )}

          {activeTab === "alerts" && (
            <AlertsPage
              rules={config.alertRules}
              status={alertStatus}
              onRefreshConfig={refreshConfig}
              onRefreshStatus={refreshAlertStatus}
              onNotify={notify}
            />
          )}

          {activeTab === "disk" && (
            <DiskAnalyzerPage
              volumes={snapshot?.system.disk.volumes ?? []}
              rules={config.cleanupRules}
              onRefreshConfig={refreshConfig}
              onInspectProcess={handleInspectFromOtherTab}
              onNotify={notify}
            />
          )}

          {activeTab === "profiles" && (
            <ProfilesPage
              profiles={config.performanceProfiles}
              processes={snapshot?.processes ?? []}
              hostInfo={hostInfo}
              focusMode={config.focusMode}
              onRefreshConfig={refreshConfig}
              onFocusStatusChanged={setFocusModeStatus}
              onNotify={notify}
            />
          )}

          {activeTab === "settings" && (
            <SettingsPage
              config={config}
              hostInfo={hostInfo}
              miniHudVisible={miniHudVisible}
              updateResult={updateResult}
              onUpdateResult={setUpdateResult}
              onRestartAsAdmin={() => void handleRestartAsAdmin()}
              onToggleMiniHud={() => void handleToggleMiniHud()}
              onSaveSettings={saveSettings}
              onPatchSettings={patchSettings}
              onResetAppearance={resetAppearance}
              onResetDefaults={restoreDefaults}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {/* Browser preview / in-page floating Mini HUD overlay */}
      {!isTauriRuntime() && miniHudVisible && (
        <MiniHudOverlay
          standalone={false}
          system={snapshot?.system ?? null}
          activeBreaches={alertStatus.activeBreaches}
          settings={settings}
          onToggleAlwaysOnTop={(next) => void handleToggleHudPin(next)}
          onOpenMain={() => setActiveTab("overview")}
          onClose={() => void handleToggleMiniHud()}
        />
      )}

      {/* Toast stack */}
      {toasts.length > 0 && (
        <div
          className={`fixed bottom-4 z-50 flex flex-col gap-2 max-w-sm ${
            settings.sidebarPosition === "right" ? "left-4" : "right-4"
          }`}
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`px-3.5 py-2.5 rounded-md shadow-lg border text-xs flex items-start gap-2.5 ${
                toast.kind === "success"
                  ? "bg-[var(--bg-elevated)] border-emerald-500/35 text-[var(--text-primary)]"
                  : toast.kind === "warning"
                    ? "bg-[var(--bg-elevated)] border-amber-500/40 text-[var(--text-primary)]"
                    : "bg-[var(--bg-elevated)] border-rose-500/40 text-[var(--text-primary)]"
              }`}
            >
              {toast.kind === "success" ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
              ) : toast.kind === "warning" ? (
                <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
              )}
              <div className="flex-1 min-w-0">
                <div className="font-medium">{toast.title}</div>
                {toast.detail && (
                  <div className="text-[11px] text-[var(--text-secondary)] mt-0.5 break-words">
                    {toast.detail}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() =>
                  setToasts((prev) => prev.filter((t) => t.id !== toast.id))
                }
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default App;
