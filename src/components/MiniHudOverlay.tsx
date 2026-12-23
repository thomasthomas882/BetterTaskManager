import { useEffect, useState } from "react";
import { GripVertical, Maximize2, Pin, PinOff, X } from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type {
  ActiveAlertBreach,
  AppSettings,
  SystemOverview,
} from "../types/models";
import { formatBytes, formatPercent, formatRate } from "../lib/format";
import { useSettings } from "../hooks/useSettings";
import { useTelemetry } from "../hooks/useTelemetry";
import {
  getAlertStatus,
  isTauriRuntime,
  setHudAlwaysOnTop,
  showMainWindow,
  toggleMiniHud,
} from "../lib/tauri";

interface MiniHudOverlayProps {
  standalone: boolean;
  system?: SystemOverview | null;
  activeBreaches?: ActiveAlertBreach[];
  settings?: AppSettings;
  onToggleAlwaysOnTop?: (next: boolean) => void;
  onOpenMain?: () => void;
  onClose?: () => void;
}

function StandaloneHudInner() {
  const { settings, patchSettings } = useSettings();
  const { snapshot } = useTelemetry(settings.refreshIntervalMs, 20);
  const [breaches, setBreaches] = useState<ActiveAlertBreach[]>([]);

  useEffect(() => {
    let active = true;
    const poll = () => {
      getAlertStatus()
        .then((s) => {
          if (active) setBreaches(s.activeBreaches);
        })
        .catch(() => {});
    };
    poll();
    const id = window.setInterval(poll, Math.max(1500, settings.refreshIntervalMs));
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [settings.refreshIntervalMs]);

  const handlePin = async () => {
    const next = !settings.hudAlwaysOnTop;
    try {
      await setHudAlwaysOnTop(next);
      await patchSettings({ hudAlwaysOnTop: next });
    } catch {
      // ignore if window permission unavailable
    }
  };

  return (
    <HudBarView
      standalone
      system={snapshot?.system ?? null}
      activeBreaches={breaches}
      settings={settings}
      onToggleAlwaysOnTop={() => void handlePin()}
      onOpenMain={() => void showMainWindow()}
      onClose={() => void toggleMiniHud()}
    />
  );
}

function HudBarView({
  standalone,
  system,
  activeBreaches = [],
  settings,
  onToggleAlwaysOnTop,
  onOpenMain,
  onClose,
}: MiniHudOverlayProps) {
  const opacity = Math.max(0.6, Math.min(1, (settings?.hudOpacity ?? 94) / 100));
  const alwaysOnTop = settings?.hudAlwaysOnTop ?? true;
  const showGpu = settings?.hudShowGpu ?? true;
  const showNet = settings?.hudShowNet ?? true;
  const showDisk = settings?.hudShowDisk ?? false;

  const hasCritical = activeBreaches.some((b) => b.severity === "critical");
  const hasBreach = activeBreaches.length > 0;
  const gpu = system?.gpus[0] ?? null;

  const handleDragMouseDown = () => {
    if (standalone && isTauriRuntime()) {
      void getCurrentWindow().startDragging();
    }
  };

  const inner = (
    <div
      style={{
        opacity,
        backgroundColor: "var(--bg-surface)",
        borderColor: hasCritical
          ? "var(--accent-danger)"
          : hasBreach
            ? "var(--accent-warn)"
            : "var(--border-strong)",
      }}
      className={`flex items-center justify-between gap-2.5 px-2.5 py-2 border shadow-xl select-none ${
        standalone ? "h-screen w-screen rounded-none" : "rounded-lg max-w-[540px]"
      }`}
    >
      {/* Drag Grip */}
      <div
        data-tauri-drag-region={standalone ? true : undefined}
        onMouseDown={handleDragMouseDown}
        title={standalone ? "Drag to reposition Mini HUD" : "Mini HUD Preview"}
        className={`flex items-center gap-1 text-[var(--text-muted)] shrink-0 ${
          standalone ? "cursor-move" : ""
        }`}
      >
        <GripVertical className="w-3.5 h-3.5" />
        <span
          className={`w-2 h-2 rounded-full ${
            hasCritical
              ? "bg-rose-500"
              : hasBreach
                ? "bg-amber-500"
                : "bg-emerald-500"
          }`}
          title={
            hasBreach
              ? `${activeBreaches.length} active alert breach(es)`
              : "All thresholds nominal"
          }
        />
      </div>

      {/* Live Compact Metrics */}
      <div
        data-tauri-drag-region={standalone ? true : undefined}
        className="flex items-center flex-wrap gap-x-3 gap-y-1 flex-1 min-w-0 font-mono-num text-[11px]"
      >
        <div className="flex items-center gap-1 whitespace-nowrap">
          <span className="font-sans text-[10px] uppercase text-[var(--text-muted)]">
            CPU
          </span>
          <span className="font-semibold" style={{ color: "var(--accent-cpu)" }}>
            {system ? formatPercent(system.cpu.totalUsagePercent) : "—"}
          </span>
        </div>

        <div className="flex items-center gap-1 whitespace-nowrap">
          <span className="font-sans text-[10px] uppercase text-[var(--text-muted)]">
            RAM
          </span>
          <span className="font-semibold" style={{ color: "var(--accent-mem)" }}>
            {system ? formatPercent(system.memory.usagePercent) : "—"}
          </span>
          {system && (
            <span className="text-[10px] text-[var(--text-secondary)]">
              ({formatBytes(system.memory.usedBytes)})
            </span>
          )}
        </div>

        {showGpu && gpu && (
          <div className="flex items-center gap-1 whitespace-nowrap">
            <span className="font-sans text-[10px] uppercase text-[var(--text-muted)]">
              GPU
            </span>
            <span className="font-semibold" style={{ color: "var(--accent-gpu)" }}>
              {gpu.usagePercent !== null ? formatPercent(gpu.usagePercent) : "—"}
            </span>
            {gpu.temperatureC !== null && gpu.temperatureC !== undefined && (
              <span
                className={`text-[10px] font-medium ${
                  gpu.temperatureC >= 85
                    ? "text-rose-500"
                    : gpu.temperatureC >= 78
                      ? "text-amber-500"
                      : "text-[var(--text-secondary)]"
                }`}
              >
                · {Math.round(gpu.temperatureC)}°C
              </span>
            )}
            {gpu.usedMemoryBytes !== null && (
              <span className="text-[10px] text-[var(--text-secondary)]">
                ({formatBytes(gpu.usedMemoryBytes)})
              </span>
            )}
          </div>
        )}

        {showNet && system && (
          <div className="flex items-center gap-1 whitespace-nowrap">
            <span className="font-sans text-[10px] uppercase text-[var(--text-muted)]">
              NET
            </span>
            <span style={{ color: "var(--accent-net)" }}>
              ↓{formatRate(system.network.totalRxBytesPerSec)}
            </span>
            <span className="text-[var(--text-secondary)]">
              ↑{formatRate(system.network.totalTxBytesPerSec)}
            </span>
          </div>
        )}

        {showDisk && system && (
          <div className="flex items-center gap-1 whitespace-nowrap">
            <span className="font-sans text-[10px] uppercase text-[var(--text-muted)]">
              DSK
            </span>
            <span style={{ color: "var(--accent-disk)" }}>
              R:{formatRate(system.disk.totalReadBytesPerSec)}
            </span>
            <span className="text-[var(--text-secondary)]">
              W:{formatRate(system.disk.totalWriteBytesPerSec)}
            </span>
          </div>
        )}
      </div>

      {/* Controls */}
      <div className="flex items-center gap-0.5 shrink-0">
        {onToggleAlwaysOnTop && (
          <button
            type="button"
            onClick={() => onToggleAlwaysOnTop(!alwaysOnTop)}
            title={alwaysOnTop ? "Unpin always-on-top" : "Pin always-on-top"}
            aria-label={alwaysOnTop ? "Unpin HUD" : "Pin HUD"}
            className={`w-6 h-6 rounded inline-flex items-center justify-center cursor-pointer ${
              alwaysOnTop
                ? "text-accent bg-[var(--accent-primary-soft)]"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            {alwaysOnTop ? (
              <Pin className="w-3 h-3" />
            ) : (
              <PinOff className="w-3 h-3" />
            )}
          </button>
        )}
        {onOpenMain && (
          <button
            type="button"
            onClick={onOpenMain}
            title="Show main window"
            aria-label="Open main window"
            className="w-6 h-6 rounded inline-flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <Maximize2 className="w-3 h-3" />
          </button>
        )}
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            title="Hide Mini HUD"
            aria-label="Close Mini HUD"
            className="w-6 h-6 rounded inline-flex items-center justify-center text-[var(--text-muted)] hover:text-rose-500 hover:bg-rose-500/12 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );

  return inner;
}

export function MiniHudOverlay(props: MiniHudOverlayProps) {
  if (props.standalone) {
    return <StandaloneHudInner />;
  }
  return (
    <div
      className={`fixed z-40 bottom-4 ${
        props.settings?.sidebarPosition === "right" ? "right-4" : "left-4"
      }`}
    >
      <HudBarView {...props} />
    </div>
  );
}
