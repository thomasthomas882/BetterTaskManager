import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  FolderOpen,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  X,
} from "lucide-react";
import type {
  StartupEntry,
  StartupImpact,
  StartupScope,
  StartupSnapshot,
  StartupSource,
  StructuredAppError,
  UiDensity,
} from "../types/models";
import { parseAppError } from "../lib/format";
import {
  copyTextToClipboard,
  getStartupEntries,
  revealInFileManager,
  setStartupEntryEnabled,
} from "../lib/tauri";
import { AppIcon } from "./AppIcon";
import { useAppIcons } from "../hooks/useAppIcons";

type ScopeFilter = "all" | StartupScope;
type StatusFilter = "all" | "enabled" | "disabled";
type SortKey = "name" | "publisher" | "source" | "impact" | "status";
type SortDir = "asc" | "desc";

interface StartupAppsPageProps {
  uiDensity: UiDensity;
  isElevated?: boolean;
  onRestartAsAdmin?: () => void;
  onNotify: (kind: "success" | "error", title: string, detail?: string) => void;
}

const STARTUP_GRID_TEMPLATE =
  "minmax(170px, 1.8fr) minmax(120px, 1.1fr) minmax(130px, 1.1fr) 98px 82px 104px";

const IMPACT_RANK: Record<StartupImpact, number> = {
  high: 3,
  medium: 2,
  low: 1,
  not_measured: 0,
};

function impactLabel(impact: StartupImpact): string {
  switch (impact) {
    case "high":
      return "High";
    case "medium":
      return "Medium";
    case "low":
      return "Low";
    default:
      return "Not measured";
  }
}

function impactBadgeClass(impact: StartupImpact): string {
  switch (impact) {
    case "high":
      return "bg-rose-500/12 text-rose-500 border-rose-500/30";
    case "medium":
      return "bg-amber-500/12 text-amber-500 border-amber-500/30";
    case "low":
      return "bg-emerald-500/12 text-emerald-500 border-emerald-500/30";
    default:
      return "bg-slate-500/12 text-[var(--text-muted)] border-[var(--border-subtle)]";
  }
}

function sourceLabel(source: StartupSource): string {
  switch (source) {
    case "registry_hkcu":
      return "HKCU Run";
    case "registry_hklm":
      return "HKLM Run";
    case "registry_hklm_wow64":
      return "HKLM WOW64";
    case "startup_folder_user":
      return "User Startup";
    case "startup_folder_common":
      return "Common Startup";
    case "xdg_autostart_user":
      return "XDG User";
    case "xdg_autostart_system":
      return "XDG System";
    case "launch_agent":
      return "LaunchAgent";
  }
}

export function StartupAppsPage({
  uiDensity,
  isElevated = false,
  onRestartAsAdmin,
  onNotify,
}: StartupAppsPageProps) {
  const rowHeightClass =
    uiDensity === "compact"
      ? "h-[34px]"
      : uiDensity === "spacious"
        ? "h-[46px]"
        : "h-10";

  const [snapshot, setSnapshot] = useState<StartupSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<StructuredAppError | null>(null);

  const [search, setSearch] = useState("");
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortDir, setSortDir] = useState<SortDir>("asc");

  const searchRef = useRef<HTMLInputElement>(null);

  const loadEntries = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    try {
      const data = await getStartupEntries();
      setSnapshot(data);
      setError(null);
    } catch (err) {
      setError(parseAppError(err));
    } finally {
      setLoading(false);
      if (manual) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadEntries(false);
  }, [loadEntries]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT";
      if (e.key === "/" && !isInput) {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const highOrBrokenCount = useMemo(() => {
    if (!snapshot) return 0;
    return snapshot.entries.filter(
      (e) => (e.enabled && e.impact === "high") || !e.existsOnDisk
    ).length;
  }, [snapshot]);

  const filteredEntries = useMemo(() => {
    const list = snapshot?.entries ?? [];
    const q = search.trim().toLowerCase();

    const filtered = list.filter((entry) => {
      if (scopeFilter !== "all" && entry.scope !== scopeFilter) return false;
      if (statusFilter === "enabled" && !entry.enabled) return false;
      if (statusFilter === "disabled" && entry.enabled) return false;
      if (!q) return true;
      return (
        entry.name.toLowerCase().includes(q) ||
        entry.command.toLowerCase().includes(q) ||
        (entry.publisher?.toLowerCase().includes(q) ?? false) ||
        entry.location.toLowerCase().includes(q)
      );
    });

    filtered.sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case "name":
          cmp = a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
          break;
        case "publisher":
          cmp = (a.publisher ?? "").localeCompare(b.publisher ?? "", undefined, {
            sensitivity: "base",
          });
          break;
        case "source":
          cmp = sourceLabel(a.source).localeCompare(sourceLabel(b.source));
          break;
        case "impact":
          cmp = IMPACT_RANK[a.impact] - IMPACT_RANK[b.impact];
          break;
        case "status":
          cmp = Number(a.enabled) - Number(b.enabled);
          break;
      }
      if (cmp !== 0) return sortDir === "asc" ? cmp : -cmp;
      return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
    });

    return filtered;
  }, [snapshot, search, scopeFilter, statusFilter, sortKey, sortDir]);

  useAppIcons(filteredEntries.map((e) => e.executablePath));

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(key === "impact" || key === "status" ? "desc" : "asc");
    }
  };

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return null;
    return sortDir === "asc" ? (
      <ArrowUp className="w-3 h-3 text-accent inline ml-1" />
    ) : (
      <ArrowDown className="w-3 h-3 text-accent inline ml-1" />
    );
  };

  const handleToggle = async (entry: StartupEntry) => {
    setBusyId(entry.id);
    setError(null);
    const nextEnabled = !entry.enabled;
    try {
      const updated = await setStartupEntryEnabled(entry.id, nextEnabled);
      setSnapshot((prev) => {
        if (!prev) return prev;
        const entries = prev.entries.map((e) => (e.id === updated.id ? updated : e));
        const enabledCount = entries.filter((e) => e.enabled).length;
        return {
          ...prev,
          entries,
          enabledCount,
          disabledCount: entries.length - enabledCount,
        };
      });
      onNotify(
        "success",
        `${entry.name} ${nextEnabled ? "enabled" : "disabled"}`,
        `Startup entry updated (${sourceLabel(entry.source)}).`
      );
    } catch (err) {
      const parsed = parseAppError(err);
      setError(parsed);
      onNotify("error", `Cannot toggle ${entry.name}`, parsed.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyCommand = async (entry: StartupEntry) => {
    try {
      await copyTextToClipboard(entry.command);
      setCopiedId(entry.id);
      window.setTimeout(() => setCopiedId((cur) => (cur === entry.id ? null : cur)), 1500);
    } catch (err) {
      onNotify("error", "Copy failed", parseAppError(err).message);
    }
  };

  const handleReveal = async (entry: StartupEntry) => {
    const target = entry.executablePath ?? entry.location;
    try {
      await revealInFileManager(target);
    } catch (err) {
      onNotify("error", "Cannot reveal path", parseAppError(err).message);
    }
  };

  return (
    <div
      className="flex-1 min-h-0 flex flex-col overflow-hidden w-full"
      style={{ padding: "var(--page-padding)", gap: "var(--grid-gap)" }}
    >
      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        {[
          { label: "Total Entries", value: snapshot?.totalCount ?? 0, color: "var(--text-primary)" },
          { label: "Enabled", value: snapshot?.enabledCount ?? 0, color: "var(--accent-mem)" },
          { label: "Disabled", value: snapshot?.disabledCount ?? 0, color: "var(--text-secondary)" },
          { label: "High Impact / Missing", value: highOrBrokenCount, color: "var(--accent-disk)" },
        ].map((card) => (
          <div key={card.label} className="surface-card px-4 py-3 flex flex-col gap-0.5">
            <span className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
              {card.label}
            </span>
            <span
              className="text-xl font-semibold font-mono-num"
              style={{ color: card.color }}
            >
              {card.value}
            </span>
          </div>
        ))}
      </div>

      {/* Error banner */}
      {error && (
        <div
          role="alert"
          className="px-3.5 py-2.5 rounded-md bg-rose-500/12 border border-rose-500/35 text-xs flex items-start gap-2.5 shrink-0"
        >
          {error.isPermissionDenied ? (
            <ShieldAlert className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
          )}
          <div className="flex-1 min-w-0">
            <div className="font-medium text-rose-500">{error.message}</div>
            {error.hint && (
              <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                {error.hint}
              </div>
            )}
            {error.isPermissionDenied && !isElevated && onRestartAsAdmin && (
              <button
                type="button"
                onClick={onRestartAsAdmin}
                className="mt-2 h-7 px-2.5 rounded text-[11px] font-semibold bg-amber-500/20 border border-amber-500/40 text-amber-400 hover:bg-amber-500/30 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Shield className="w-3.5 h-3.5" />
                <span>Restart as Administrator</span>
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setSearch("");
                  e.currentTarget.blur();
                }
              }}
              placeholder="Filter name, publisher, command, or path ( / )"
              aria-label="Filter startup apps"
              className="w-full h-8 pl-8 pr-7 rounded-md text-xs bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-accent"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Clear startup search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 text-xs shrink-0">
            {(
              [
                { id: "all", label: "All Scopes" },
                { id: "current_user", label: "Current User" },
                { id: "all_users", label: "All Users" },
              ] as Array<{ id: ScopeFilter; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setScopeFilter(opt.id)}
                className={`px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  scopeFilter === opt.id
                    ? "bg-[var(--bg-selected)] text-accent"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 text-xs shrink-0">
            {(
              [
                { id: "all", label: "All" },
                { id: "enabled", label: "Enabled" },
                { id: "disabled", label: "Disabled" },
              ] as Array<{ id: StatusFilter; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStatusFilter(opt.id)}
                className={`px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  statusFilter === opt.id
                    ? "bg-[var(--bg-selected)] text-accent"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] font-mono-num text-[var(--text-muted)]">
            {filteredEntries.length} / {snapshot?.totalCount ?? 0}
          </span>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadEntries(true)}
            className="h-8 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Fixed CSS Grid Table */}
      <div className="flex-1 min-h-0 surface-card flex flex-col overflow-hidden">
        <div
          style={{ gridTemplateColumns: STARTUP_GRID_TEMPLATE }}
          className="grid items-center px-3 h-9 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)] select-none shrink-0"
        >
          <button
            type="button"
            onClick={() => handleSort("name")}
            className="text-left hover:text-[var(--text-primary)] cursor-pointer truncate pr-2"
          >
            Entry{renderSortIcon("name")}
          </button>
          <button
            type="button"
            onClick={() => handleSort("publisher")}
            className="text-left hover:text-[var(--text-primary)] cursor-pointer truncate pr-2"
          >
            Publisher{renderSortIcon("publisher")}
          </button>
          <button
            type="button"
            onClick={() => handleSort("source")}
            className="text-left hover:text-[var(--text-primary)] cursor-pointer truncate pr-2"
          >
            Scope / Source{renderSortIcon("source")}
          </button>
          <button
            type="button"
            onClick={() => handleSort("impact")}
            className="text-left hover:text-[var(--text-primary)] cursor-pointer truncate pr-2"
          >
            Impact{renderSortIcon("impact")}
          </button>
          <button
            type="button"
            onClick={() => handleSort("status")}
            className="text-left hover:text-[var(--text-primary)] cursor-pointer truncate pr-2"
          >
            Status{renderSortIcon("status")}
          </button>
          <div className="text-right pr-1">Actions</div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[var(--border-subtle)] text-xs">
          {loading && !snapshot ? (
            <div className="p-8 text-center text-[var(--text-muted)]">
              Scanning startup registry keys and folders...
            </div>
          ) : filteredEntries.length === 0 ? (
            <div className="p-8 text-center text-[var(--text-muted)]">
              No startup entries match the current filter.
            </div>
          ) : (
            filteredEntries.map((entry) => {
              const isBusy = busyId === entry.id;
              const isCopied = copiedId === entry.id;
              return (
                <div
                  key={entry.id}
                  style={{ gridTemplateColumns: STARTUP_GRID_TEMPLATE }}
                  className={`grid items-center px-3 ${rowHeightClass} hover:bg-[var(--bg-hover)] transition-colors`}
                >
                  {/* Entry name + badges */}
                  <div className="flex flex-col min-w-0 pr-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <AppIcon
                        path={entry.executablePath}
                        name={entry.name}
                        kind="startup"
                        size={16}
                      />
                      <span
                        className="font-medium text-[var(--text-primary)] truncate"
                        title={entry.command}
                      >
                        {entry.name}
                      </span>
                      {!entry.existsOnDisk && (
                        <span
                          className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/12 text-rose-500 border border-rose-500/30 shrink-0"
                          title="Executable path was not found on disk"
                        >
                          Missing
                        </span>
                      )}
                      {entry.requiresElevation && (
                        <span
                          className="text-[10px] px-1 py-0.5 rounded bg-amber-500/12 text-amber-500 shrink-0"
                          title="Requires Administrator elevation to modify"
                        >
                          Admin
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Publisher */}
                  <div
                    className="text-[var(--text-secondary)] truncate pr-2"
                    title={entry.publisher ?? "Unknown"}
                  >
                    {entry.publisher ?? "—"}
                  </div>

                  {/* Scope / Source */}
                  <div className="min-w-0 pr-2" title={entry.location}>
                    <span className="inline-block text-[10px] font-medium px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] truncate max-w-full">
                      {sourceLabel(entry.source)}
                    </span>
                  </div>

                  {/* Impact */}
                  <div className="pr-2 min-w-0">
                    <span
                      className={`inline-block text-[10px] font-medium px-1.5 py-0.5 rounded border truncate max-w-full ${impactBadgeClass(
                        entry.impact
                      )}`}
                    >
                      {impactLabel(entry.impact)}
                    </span>
                  </div>

                  {/* Status toggle */}
                  <div className="flex items-center">
                    <button
                      type="button"
                      disabled={isBusy}
                      aria-label={`${entry.enabled ? "Disable" : "Enable"} ${entry.name}`}
                      onClick={() => void handleToggle(entry)}
                      className={`h-6 px-2 rounded text-[10px] font-semibold border transition-colors cursor-pointer disabled:opacity-50 ${
                        entry.enabled
                          ? "bg-emerald-500/12 text-emerald-500 border-emerald-500/30 hover:bg-emerald-500/20"
                          : "bg-slate-500/12 text-[var(--text-muted)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {isBusy ? "..." : entry.enabled ? "Enabled" : "Disabled"}
                    </button>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center justify-end gap-1">
                    <button
                      type="button"
                      onClick={() => void handleCopyCommand(entry)}
                      title="Copy startup command"
                      aria-label={`Copy command for ${entry.name}`}
                      className="w-6 h-6 rounded inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-selected)] cursor-pointer shrink-0"
                    >
                      {isCopied ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleReveal(entry)}
                      title="Reveal in File Explorer"
                      aria-label={`Reveal ${entry.name}`}
                      className="w-6 h-6 rounded inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:bg-[var(--accent-primary-soft)] cursor-pointer shrink-0"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
