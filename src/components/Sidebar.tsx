import {
  Activity,
  Cpu,
  HardDrive,
  ListTree,
  Plug,
  Settings,
  Sliders,
} from "lucide-react";
import type { ActiveTab, SystemOverview } from "../types/models";
import { formatPercent } from "../lib/format";

interface SidebarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  system: SystemOverview | null;
}

interface NavItem {
  id: ActiveTab;
  label: string;
  icon: typeof Activity;
  badge?: string;
}

const PRIMARY_ITEMS: NavItem[] = [
  { id: "overview", label: "System Overview", icon: Activity },
  { id: "processes", label: "Processes", icon: ListTree },
  { id: "ports", label: "Ports", icon: Plug },
  { id: "disk", label: "Disk Analyzer", icon: HardDrive },
  { id: "profiles", label: "Performance Profiles", icon: Sliders },
];

export function Sidebar({ activeTab, onSelectTab, system }: SidebarProps) {
  return (
    <aside
      className="w-60 shrink-0 flex flex-col justify-between border-r border-[var(--border-subtle)] select-none"
      style={{ backgroundColor: "var(--bg-sidebar)" }}
    >
      <div>
        <div className="h-14 px-4 flex items-center gap-2.5 border-b border-[var(--border-subtle)]">
          <div className="w-7 h-7 rounded-md bg-sky-500/15 border border-sky-500/25 flex items-center justify-center text-sky-400">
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

        <nav className="p-2.5 flex flex-col gap-1" aria-label="Primary Navigation">
          {PRIMARY_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-md text-[13px] font-medium transition-colors cursor-pointer ${
                  isActive
                    ? "bg-[var(--bg-selected)] text-[var(--text-primary)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? "text-sky-400" : "text-[var(--text-muted)]"
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge && (
                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-500/15 text-[var(--text-muted)] whitespace-nowrap shrink-0">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="p-2.5 border-t border-[var(--border-subtle)] flex flex-col gap-2.5">
        {system && (
          <div className="px-2.5 py-2 rounded-md surface-card flex flex-col gap-2">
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
          onClick={() => onSelectTab("settings")}
          className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-[13px] font-medium transition-colors cursor-pointer ${
            activeTab === "settings"
              ? "bg-[var(--bg-selected)] text-[var(--text-primary)]"
              : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          }`}
        >
          <Settings
            className={`w-4 h-4 shrink-0 ${
              activeTab === "settings" ? "text-sky-400" : "text-[var(--text-muted)]"
            }`}
          />
          <span>Settings</span>
        </button>
      </div>
    </aside>
  );
}
