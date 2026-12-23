import {
  Moon,
  Pause,
  PictureInPicture2,
  Play,
  RefreshCw,
  Shield,
  ShieldAlert,
  Sun,
  Zap,
} from "lucide-react";
import type { ActiveTab, HostInfo, SystemOverview, ThemePreference } from "../types/models";
import { formatUptime } from "../lib/format";
import { isTauriRuntime } from "../lib/tauri";

interface TopBarProps {
  activeTab: ActiveTab;
  hostInfo: HostInfo | null;
  system: SystemOverview | null;
  paused: boolean;
  refreshIntervalMs: number;
  theme: ThemePreference;
  miniHudVisible: boolean;
  focusModeActive?: boolean;
  onRestartAsAdmin?: () => void;
  onToggleMiniHud: () => void;
  onTogglePause: () => void;
  onRefreshNow: () => void;
  onChangeInterval: (ms: number) => void;
  onToggleTheme: () => void;
}

const TAB_TITLES: Record<ActiveTab, string> = {
  overview: "System Overview",
  processes: "Live Processes",
  ports: "Ports Explorer",
  startup: "Startup Apps",
  services: "Windows Services",
  tasks: "Scheduled Tasks",
  alerts: "Alerts & Thresholds",
  disk: "Disk Analyzer",
  profiles: "Performance Profiles",
  settings: "Settings & Diagnostics",
};

const INTERVAL_OPTIONS = [
  { label: "1.0s", value: 1000 },
  { label: "1.5s", value: 1500 },
  { label: "2.0s", value: 2000 },
  { label: "5.0s", value: 5000 },
];

export function TopBar({
  activeTab,
  hostInfo,
  system,
  paused,
  refreshIntervalMs,
  theme,
  miniHudVisible,
  focusModeActive = false,
  onRestartAsAdmin,
  onToggleMiniHud,
  onTogglePause,
  onRefreshNow,
  onChangeInterval,
  onToggleTheme,
}: TopBarProps) {
  const isTauri = isTauriRuntime();
  const isWindows = hostInfo?.osName.toLowerCase().includes("win") ?? false;
  const elevatedLabel = hostInfo?.isElevated
    ? isWindows
      ? "Administrator"
      : "Root / Elevated"
    : "Standard User";

  return (
    <header className="h-14 px-5 flex items-center justify-between gap-4 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] shrink-0">
      <div className="min-w-0 flex items-center gap-2.5">
        <h1 className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0">
          {TAB_TITLES[activeTab]}
        </h1>
        {hostInfo && (
          <div className="hidden lg:flex items-center gap-2 text-xs text-[var(--text-muted)] min-w-0 truncate">
            <span className="shrink-0">•</span>
            <span className="truncate max-w-[160px]" title={`${hostInfo.hostname} — ${hostInfo.osVersion}`}>
              {hostInfo.hostname}
            </span>
            <span className="hidden 2xl:inline shrink-0">•</span>
            <span className="hidden 2xl:inline truncate">{hostInfo.osVersion}</span>
            {system && (
              <>
                <span className="shrink-0">•</span>
                <span className="font-mono-num whitespace-nowrap shrink-0">
                  {system.processCount} procs
                </span>
                <span className="shrink-0">•</span>
                <span className="font-mono-num whitespace-nowrap shrink-0">
                  Up {formatUptime(system.uptimeSecs)}
                </span>
              </>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {focusModeActive && (
          <span
            className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold bg-emerald-500/15 text-emerald-500 border border-emerald-500/35 whitespace-nowrap"
            title="Game / Focus Mode is currently active"
          >
            <Zap className="w-3 h-3" />
            <span>Focus Mode</span>
          </span>
        )}

        {!isTauri && (
          <span
            className="hidden sm:inline-flex items-center px-2 py-1 rounded text-[11px] font-medium bg-sky-500/12 text-sky-500 border border-sky-500/30 whitespace-nowrap"
            title="Running in browser preview outside native Tauri shell using simulated Windows telemetry"
          >
            Preview
          </span>
        )}

        {hostInfo &&
          (!hostInfo.isElevated && onRestartAsAdmin ? (
            <button
              type="button"
              onClick={onRestartAsAdmin}
              title="Click to restart Better Task Manager as Administrator (UAC prompt)"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium border whitespace-nowrap bg-amber-500/12 text-amber-500 border-amber-500/30 hover:bg-amber-500/20 hover:border-amber-500/50 transition-colors cursor-pointer"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>{elevatedLabel}</span>
            </button>
          ) : (
            <span
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium border whitespace-nowrap ${
                hostInfo.isElevated
                  ? "bg-emerald-500/12 text-emerald-500 border-emerald-500/30"
                  : "bg-amber-500/12 text-amber-500 border-amber-500/30"
              }`}
              title={
                hostInfo.isElevated
                  ? "Running with elevated privileges; can manage most non-protected processes."
                  : "Running as standard user."
              }
            >
              {hostInfo.isElevated ? (
                <Shield className="w-3.5 h-3.5" />
              ) : (
                <ShieldAlert className="w-3.5 h-3.5" />
              )}
              <span>{elevatedLabel}</span>
            </span>
          ))}

        <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
          <span className="sr-only">Refresh interval</span>
          <select
            aria-label="Refresh interval"
            value={refreshIntervalMs}
            onChange={(e) => onChangeInterval(Number(e.target.value))}
            className="h-8 px-2 rounded-md text-xs font-mono-num bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-[var(--text-primary)] focus-accent cursor-pointer"
          >
            {INTERVAL_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          onClick={onTogglePause}
          title={paused ? "Resume live updates (Space)" : "Pause live updates (Space)"}
          className={`h-8 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
            paused
              ? "bg-amber-500/15 text-amber-500 border-amber-500/35"
              : "bg-[var(--bg-elevated)] text-[var(--text-primary)] border-[var(--border-strong)] hover:bg-[var(--bg-hover)]"
          }`}
        >
          {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
          <span>{paused ? "Paused" : "Live"}</span>
        </button>

        <button
          type="button"
          onClick={onRefreshNow}
          title="Refresh telemetry now"
          className="h-8 w-8 rounded-md inline-flex items-center justify-center bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={onToggleMiniHud}
          title={miniHudVisible ? "Hide Mini HUD Overlay" : "Show Mini HUD Overlay"}
          aria-label={miniHudVisible ? "Hide Mini HUD" : "Show Mini HUD"}
          className={`h-8 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
            miniHudVisible
              ? "badge-accent border-[var(--accent-primary-border)]"
              : "bg-[var(--bg-elevated)] text-[var(--text-primary)] border-[var(--border-strong)] hover:bg-[var(--bg-hover)]"
          }`}
        >
          <PictureInPicture2 className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">HUD</span>
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          title={`Switch theme (current: ${theme})`}
          className="h-8 w-8 rounded-md inline-flex items-center justify-center bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
        >
          {theme === "light" ? (
            <Moon className="w-3.5 h-3.5" />
          ) : (
            <Sun className="w-3.5 h-3.5" />
          )}
        </button>
      </div>
    </header>
  );
}
