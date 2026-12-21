import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, AlertCircle, X } from "lucide-react";
import type { ActiveTab } from "./types/models";
import { useSettings } from "./hooks/useSettings";
import { useTelemetry } from "./hooks/useTelemetry";
import { Sidebar } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { OverviewPage } from "./components/OverviewPage";
import { ProcessTablePage } from "./components/ProcessTablePage";
import { PortsPage } from "./components/PortsPage";
import { DiskAnalyzerPage } from "./components/DiskAnalyzerPage";
import { ProfilesPage } from "./components/ProfilesPage";
import { SettingsPage } from "./components/SettingsPage";

interface Toast {
  id: number;
  kind: "success" | "error";
  title: string;
  detail?: string;
}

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

  // Apply configured startup tab once after persisted settings finish loading.
  useEffect(() => {
    if (loaded && !appliedStartupTabRef.current) {
      appliedStartupTabRef.current = true;
      setActiveTab(settings.defaultTab);
    }
  }, [loaded, settings.defaultTab]);

  const notify = useCallback(
    (kind: "success" | "error", title: string, detail?: string) => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
      setToasts((prev) => [...prev.slice(-3), { id, kind, title, detail }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 5000);
    },
    []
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

  const handleInspectFromOverview = (pid: number) => {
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
              onInspectProcess={handleInspectFromOverview}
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
              onInspectProcess={handleInspectFromOverview}
              onNotify={notify}
              onRefreshTelemetry={() => void refreshNow()}
            />
          )}

          {activeTab === "disk" && (
            <DiskAnalyzerPage
              volumes={snapshot?.system.disk.volumes ?? []}
              rules={config.cleanupRules}
              onRefreshConfig={refreshConfig}
              onNotify={notify}
            />
          )}

          {activeTab === "profiles" && (
            <ProfilesPage
              profiles={config.performanceProfiles}
              processes={snapshot?.processes ?? []}
              hostInfo={hostInfo}
              onRefreshConfig={refreshConfig}
              onNotify={notify}
            />
          )}

          {activeTab === "settings" && (
            <SettingsPage
              config={config}
              hostInfo={hostInfo}
              onSaveSettings={saveSettings}
              onPatchSettings={patchSettings}
              onResetAppearance={resetAppearance}
              onResetDefaults={restoreDefaults}
              onNotify={notify}
            />
          )}
        </main>
      </div>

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
                  : "bg-[var(--bg-elevated)] border-rose-500/40 text-[var(--text-primary)]"
              }`}
            >
              {toast.kind === "success" ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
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
