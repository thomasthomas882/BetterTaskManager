import {
  Activity,
  Cpu,
  HardDrive,
  ListTree,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  Settings,
  Sliders,
} from "lucide-react";
import type {
  ActiveTab,
  SidebarMode,
  SidebarPosition,
  SystemOverview,
} from "../types/models";
import { formatPercent } from "../lib/format";

interface SidebarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  system: SystemOverview | null;
  sidebarMode: SidebarMode;
  sidebarPosition: SidebarPosition;
  showGauges: boolean;
  onToggleSidebarMode: () => void;
}

interface NavItem {
  id: ActiveTab;
  label: string;
  icon: typeof Activity;
}

const PRIMARY_ITEMS: NavItem[] = [
  { id: "overview", label: "System Overview", icon: Activity },
  { id: "processes", label: "Processes", icon: ListTree },
  { id: "ports", label: "Ports", icon: Plug },
  { id: "disk", label: "Disk Analyzer", icon: HardDrive },
  { id: "profiles", label: "Performance Profiles", icon: Sliders },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  system,
  sidebarMode,
  sidebarPosition,
  showGauges,
  onToggleSidebarMode,
}: SidebarProps) {
  const isCompact = sidebarMode === "compact";
  const borderClass = sidebarPosition === "right" ? "border-l" : "border-r";

  return (
    <aside
      className={`${
        isCompact ? "w-16" : "w-60"
      } shrink-0 flex flex-col justify-between ${borderClass} border-[var(--border-subtle)] select-none transition-[width] duration-150`}
      style={{ backgroundColor: "var(--bg-sidebar)" }}
    >
      <div>
        <div
          className={`h-14 ${
            isCompact ? "px-2 justify-center" : "px-3.5 justify-between"
          } flex items-center gap-2 border-b border-[var(--border-subtle)]`}
        >
          {!isCompact && (
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-md badge-accent flex items-center justify-center shrink-0">
                <Cpu className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold tracking-tight text-[var(--text-primary)] truncate">
                  Better Task Manager
                </div>
                <div className="text-[11px] text-[var(--text-muted)] truncate">
                  System &amp; Process Utility
                </div>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={onToggleSidebarMode}
            title={isCompact ? "Expand sidebar" : "Collapse sidebar to icon rail"}
            aria-label={isCompact ? "Expand sidebar" : "Collapse sidebar"}
            className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] shrink-0 cursor-pointer"
          >
            {isCompact ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        <nav className="p-2 flex flex-col gap-1" aria-label="Primary Navigation">
          {PRIMARY_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={isCompact ? item.label : undefined}
                aria-label={item.label}
                onClick={() => onSelectTab(item.id)}
                style={{ borderRadius: "var(--radius-control)" }}
                className={`w-full flex items-center ${
                  isCompact ? "justify-center px-2 py-2.5" : "gap-2.5 px-3 py-2"
                } text-[13px] font-medium transition-colors cursor-pointer ${
                  isActive
                    ? "bg-[var(--bg-selected)] text-[var(--text-primary)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isActive ? "text-accent" : "text-[var(--text-muted)]"
                  }`}
                />
                {!isCompact && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="p-2 border-t border-[var(--border-subtle)] flex flex-col gap-2">
        {system && showGauges && !isCompact && (
          <div className="px-2.5 py-2 surface-card flex flex-col gap-2">
            <div>
              <div className="flex items-center justify-between text-[11px] mb-1">
                <span className="text-[var(--text-secondary)]">CPU Load</span>
                <span className="font-mono-num text-[var(--text-primary)]">
                  {formatPercent(system.cpu.totalUsagePercent)}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-500/20 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${Math.min(100, system.cpu.totalUsagePercent)}%`,
                    backgroundColor: "var(--accent-cpu)",
                  }}
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-[11px] mb-1">
                <span className="text-[var(--text-secondary)]">Memory</span>
                <span className="font-mono-num text-[var(--text-primary)]">
                  {formatPercent(system.memory.usagePercent)}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-500/20 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${Math.min(100, system.memory.usagePercent)}%`,
                    backgroundColor: "var(--accent-mem)",
                  }}
                />
              </div>
            </div>
          </div>
        )}

        <button
          type="button"
          title={isCompact ? "Settings" : undefined}
          aria-label="Settings"
          onClick={() => onSelectTab("settings")}
          style={{ borderRadius: "var(--radius-control)" }}
          className={`w-full flex items-center ${
            isCompact ? "justify-center px-2 py-2.5" : "gap-2.5 px-3 py-2"
          } text-[13px] font-medium transition-colors cursor-pointer ${
            activeTab === "settings"
              ? "bg-[var(--bg-selected)] text-[var(--text-primary)]"
              : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          }`}
        >
          <Settings
            className={`w-4 h-4 shrink-0 ${
              activeTab === "settings" ? "text-accent" : "text-[var(--text-muted)]"
            }`}
          />
          {!isCompact && <span>Settings</span>}
        </button>
      </div>
    </aside>
  );
}
