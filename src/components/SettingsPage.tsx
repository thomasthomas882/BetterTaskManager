import { RotateCcw, Shield, Info } from "lucide-react";
import type {
  AppConfig,
  AppSettings,
  HostInfo,
  ProcessViewMode,
  ThemePreference,
} from "../types/models";

interface SettingsPageProps {
  config: AppConfig;
  hostInfo: HostInfo | null;
  onSaveSettings: (next: AppSettings) => Promise<AppConfig>;
  onResetDefaults: () => Promise<AppConfig>;
  onNotify: (kind: "success" | "error", title: string, detail?: string) => void;
}

export function SettingsPage({
  config,
  hostInfo,
  onSaveSettings,
  onResetDefaults,
  onNotify,
}: SettingsPageProps) {
  const settings = config.settings;

  const update = async (partial: Partial<AppSettings>) => {
    try {
      await onSaveSettings({ ...settings, ...partial });
      onNotify("success", "Settings saved");
    } catch {
      onNotify("error", "Failed to save settings");
    }
  };

  const handleReset = async () => {
    try {
      await onResetDefaults();
      onNotify("success", "Settings restored to defaults");
    } catch {
      onNotify("error", "Failed to reset configuration");
    }
  };

  return (
    <div className="p-5 max-w-3xl mx-auto w-full flex flex-col gap-4">
      <section className="surface-card rounded-lg p-5 flex flex-col gap-4">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Monitor &amp; Interface Preferences
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Changes are persisted automatically to your local configuration file.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <label className="flex flex-col gap-1.5">
            <span className="font-medium text-[var(--text-secondary)]">
              Telemetry Polling Interval
            </span>
            <select
              value={settings.refreshIntervalMs}
              onChange={(e) =>
                void update({ refreshIntervalMs: Number(e.target.value) })
              }
              className="h-9 px-2.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-mono-num"
            >
              <option value={1000}>1.0 second (Fast)</option>
              <option value={1500}>1.5 seconds (Balanced)</option>
              <option value={2000}>2.0 seconds</option>
              <option value={5000}>5.0 seconds (Low overhead)</option>
            </select>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="font-medium text-[var(--text-secondary)]">
              Color Theme
            </span>
            <select
              value={settings.theme}
              onChange={(e) =>
                void update({ theme: e.target.value as ThemePreference })
              }
              className="h-9 px-2.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
            >
              <option value="dark">Dark Slate</option>
              <option value="light">Light Daylight</option>
              <option value="system">Follow OS Theme</option>
            </select>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="font-medium text-[var(--text-secondary)]">
              Default Process View
            </span>
            <select
              value={settings.defaultProcessView}
              onChange={(e) =>
                void update({
                  defaultProcessView: e.target.value as ProcessViewMode,
                })
              }
              className="h-9 px-2.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
            >
              <option value="flat">Flat List (Sorted by usage)</option>
              <option value="tree">Parent / Child Process Tree</option>
            </select>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="font-medium text-[var(--text-secondary)]">
              Profile Watcher Poll Interval
            </span>
            <select
              value={settings.profilePollIntervalMs}
              onChange={(e) =>
                void update({ profilePollIntervalMs: Number(e.target.value) })
              }
              className="h-9 px-2.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-mono-num"
            >
              <option value={2000}>2.0 seconds (Responsive)</option>
              <option value={5000}>5.0 seconds (Balanced)</option>
              <option value={10000}>10.0 seconds</option>
              <option value={30000}>30.0 seconds (Minimal)</option>
            </select>
          </label>

          <label className="sm:col-span-2 flex items-center justify-between gap-3 p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] cursor-pointer">
            <div>
              <div className="font-medium text-[var(--text-primary)]">
                Confirm Before Termination
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Show warning modal before End Task / Force Kill
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.confirmBeforeKill}
              onChange={(e) =>
                void update({ confirmBeforeKill: e.target.checked })
              }
              className="w-4 h-4 accent-sky-500"
            />
          </label>
        </div>

        <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-[11px] text-[var(--text-muted)] min-w-0">
            <span>Config File: </span>
            <span className="font-mono-num text-[var(--text-secondary)] break-all">
              {hostInfo?.configPath ?? "OS App Data Directory"}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void handleReset()}
            className="h-8 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0 self-start sm:self-auto cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Defaults</span>
          </button>
        </div>
      </section>

      {hostInfo && (
        <section className="surface-card rounded-lg p-5 flex flex-col gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
            <Shield className="w-4 h-4 text-sky-400" />
            <span>Platform Capabilities &amp; Permissions</span>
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
                <span className="text-[var(--text-secondary)]">{cap.label}</span>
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
                  <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-sky-400" />
                  <span>{note}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
