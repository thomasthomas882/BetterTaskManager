import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Play,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  X,
} from "lucide-react";
import type {
  HostInfo,
  ScheduledTaskEntry,
  ScheduledTaskState,
  ScheduledTasksSnapshot,
  StructuredAppError,
  UiDensity,
} from "../types/models";
import { formatDateTimeShort, parseAppError } from "../lib/format";
import {
  copyTextToClipboard,
  getScheduledTasks,
  runScheduledTaskNow,
  setScheduledTaskEnabled,
} from "../lib/tauri";
import { AppIcon } from "./AppIcon";
import { useAppIcons } from "../hooks/useAppIcons";

type StateFilter = "all" | "ready" | "running" | "disabled";
type SortKey = "name" | "author" | "state" | "path";
type SortDir = "asc" | "desc";

interface ScheduledTasksPageProps {
  uiDensity: UiDensity;
  hostInfo: HostInfo | null;
  onRestartAsAdmin?: () => void;
  onNotify: (kind: "success" | "error", title: string, detail?: string) => void;
}

const OVERSCAN = 8;

function stateLabel(state: ScheduledTaskState): string {
  switch (state) {
    case "ready":
      return "Ready";
    case "running":
      return "Running";
    case "disabled":
      return "Disabled";
    case "queued":
      return "Queued";
    default:
      return "Unknown";
  }
}

function stateBadgeClass(state: ScheduledTaskState): string {
  switch (state) {
    case "running":
      return "bg-emerald-500/12 text-emerald-500 border-emerald-500/30";
    case "ready":
      return "badge-accent border-[var(--accent-primary-border)]";
    case "disabled":
      return "bg-slate-500/12 text-[var(--text-muted)] border-[var(--border-subtle)]";
    case "queued":
      return "bg-amber-500/12 text-amber-500 border-amber-500/30";
    default:
      return "bg-slate-500/12 text-[var(--text-secondary)] border-[var(--border-subtle)]";
  }
}

function formatTaskTime(iso: string | null): string {
  if (!iso) return "—";
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return iso;
  return formatDateTimeShort(parsed);
}

export function ScheduledTasksPage({
  uiDensity,
  hostInfo,
  onRestartAsAdmin,
  onNotify,
}: ScheduledTasksPageProps) {
  const rowHeight =
    uiDensity === "compact" ? 32 : uiDensity === "spacious" ? 44 : 38;

  const [snapshot, setSnapshot] = useState<ScheduledTasksSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [copiedAction, setCopiedAction] = useState(false);
  const [error, setError] = useState<StructuredAppError | null>(null);

  const [search, setSearch] = useState("");
  const [stateFilter, setStateFilter] = useState<StateFilter>("all");
  const [hideMicrosoft, setHideMicrosoft] = useState(true);
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortDir, setSortDir] = useState<SortDir>("asc");

  const searchRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(460);

  const loadTasks = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    try {
      const data = await getScheduledTasks();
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
    void loadTasks(false);
  }, [loadTasks]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;
    const update = () => setViewportHeight(el.clientHeight || 460);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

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

  const selectedTask = useMemo<ScheduledTaskEntry | null>(() => {
    if (!selectedId || !snapshot) return null;
    return snapshot.entries.find((t) => t.id === selectedId) ?? null;
  }, [selectedId, snapshot]);

  const filteredEntries = useMemo(() => {
    const list = snapshot?.entries ?? [];
    const q = search.trim().toLowerCase();

    const filtered = list.filter((t) => {
      if (hideMicrosoft && t.isMicrosoft) return false;
      if (stateFilter === "ready" && t.state !== "ready") return false;
      if (stateFilter === "running" && t.state !== "running") return false;
      if (stateFilter === "disabled" && t.state !== "disabled") return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.path.toLowerCase().includes(q) ||
        (t.author?.toLowerCase().includes(q) ?? false) ||
        t.actions.toLowerCase().includes(q)
      );
    });

    filtered.sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case "name":
          cmp = a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
          break;
        case "author":
          cmp = (a.author ?? "").localeCompare(b.author ?? "", undefined, {
            sensitivity: "base",
          });
          break;
        case "state":
          cmp = a.state.localeCompare(b.state);
          break;
        case "path":
          cmp = a.path.localeCompare(b.path, undefined, { sensitivity: "base" });
          break;
      }
      if (cmp !== 0) return sortDir === "asc" ? cmp : -cmp;
      return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
    });

    return filtered;
  }, [snapshot, search, stateFilter, hideMicrosoft, sortKey, sortDir]);

  const totalHeight = filteredEntries.length * rowHeight;
  const startIndex = Math.max(0, Math.floor(scrollTop / rowHeight) - OVERSCAN);
  const endIndex = Math.min(
    filteredEntries.length,
    Math.ceil((scrollTop + viewportHeight) / rowHeight) + OVERSCAN
  );
  const visibleRows = filteredEntries.slice(startIndex, endIndex);

  useAppIcons([
    ...visibleRows.map((t) => t.actions),
    selectedTask?.actions,
  ]);
  const paddingTop = startIndex * rowHeight;

  const gridTemplate = selectedTask
    ? "minmax(170px, 1.8fr) minmax(110px, 1fr) 86px minmax(90px, 0.9fr)"
    : "minmax(200px, 2fr) minmax(130px, 1.1fr) 92px minmax(140px, 1.2fr) 128px";

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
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

  const handleToggleEnabled = async (task: ScheduledTaskEntry) => {
    setBusyAction(true);
    setError(null);
    const nextEnabled = !task.enabled;
    try {
      const res = await setScheduledTaskEnabled(task.path, task.name, nextEnabled);
      onNotify("success", res.message);
      await loadTasks(false);
    } catch (err) {
      const parsed = parseAppError(err);
      setError(parsed);
      onNotify("error", parsed.message, parsed.hint ?? undefined);
    } finally {
      setBusyAction(false);
    }
  };

  const handleRunNow = async (task: ScheduledTaskEntry) => {
    setBusyAction(true);
    setError(null);
    try {
      const res = await runScheduledTaskNow(task.path, task.name);
      onNotify("success", res.message);
      await loadTasks(false);
    } catch (err) {
      const parsed = parseAppError(err);
      setError(parsed);
      onNotify("error", parsed.message, parsed.hint ?? undefined);
    } finally {
      setBusyAction(false);
    }
  };

  const handleCopyAction = async (text: string) => {
    try {
      await copyTextToClipboard(text);
      setCopiedAction(true);
      window.setTimeout(() => setCopiedAction(false), 1800);
    } catch {
      onNotify("error", "Clipboard write failed");
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
      <div
        className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden"
        style={{ padding: "var(--page-padding)", gap: "var(--grid-gap)" }}
      >
        {/* KPI Summary Row */}
        <div
          className="grid grid-cols-2 md:grid-cols-4 shrink-0"
          style={{ gap: "var(--grid-gap)" }}
        >
          {[
            { label: "Total Tasks", value: snapshot?.totalCount ?? 0, color: "var(--text-primary)" },
            { label: "Ready", value: snapshot?.readyCount ?? 0, color: "var(--accent-primary)" },
            { label: "Running", value: snapshot?.runningCount ?? 0, color: "#10b981" },
            { label: "Disabled", value: snapshot?.disabledCount ?? 0, color: "var(--text-muted)" },
          ].map((kpi) => (
            <div
              key={kpi.label}
              className="surface-card flex flex-col gap-0.5"
              style={{ padding: "12px 14px" }}
            >
              <span className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                {kpi.label}
              </span>
              <span
                className="text-xl font-semibold font-mono-num"
                style={{ color: kpi.color }}
              >
                {kpi.value.toLocaleString()}
              </span>
            </div>
          ))}
        </div>

        {error && (
          <div
            role="alert"
            className="px-3.5 py-2.5 rounded-md bg-rose-500/12 border border-rose-500/35 text-xs flex flex-wrap items-center justify-between gap-2 shrink-0"
          >
            <div className="flex items-start gap-2 min-w-0 text-rose-500">
              {error.isPermissionDenied ? (
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <div>
                <div className="font-medium">{error.message}</div>
                {error.hint && (
                  <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                    {error.hint}
                  </div>
                )}
              </div>
            </div>
            {error.isPermissionDenied && hostInfo && !hostInfo.isElevated && onRestartAsAdmin && (
              <button
                type="button"
                onClick={onRestartAsAdmin}
                className="h-7 px-2.5 rounded text-[11px] font-semibold bg-amber-500/20 border border-amber-500/40 text-amber-400 hover:bg-amber-500/30 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <Shield className="w-3.5 h-3.5" />
                <span>Restart as Administrator</span>
              </button>
            )}
          </div>
        )}

        {snapshot && !snapshot.supported && snapshot.note && (
          <div className="px-3.5 py-2.5 rounded-md bg-sky-500/12 border border-sky-500/30 text-xs text-sky-400 shrink-0">
            {snapshot.note}
          </div>
        )}

        {/* Filter Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
            <div className="relative flex-1 min-w-[180px] max-w-xs">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search tasks, author, or action (/)"
                className="w-full h-8 pl-8 pr-7 rounded-md text-xs bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-accent"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 text-[11px]">
              {(["all", "ready", "running", "disabled"] as StateFilter[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStateFilter(st)}
                  className={`h-7 px-2.5 rounded capitalize font-medium cursor-pointer ${
                    stateFilter === st
                      ? "bg-[var(--bg-selected)] text-[var(--text-primary)]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            <label className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={hideMicrosoft}
                onChange={(e) => setHideMicrosoft(e.target.checked)}
                className="w-3.5 h-3.5 cursor-pointer"
              />
              <span>Hide Microsoft Tasks</span>
            </label>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[11px] font-mono-num text-[var(--text-muted)] whitespace-nowrap">
              {filteredEntries.length} / {snapshot?.totalCount ?? 0}
            </span>
            <button
              type="button"
              onClick={() => void loadTasks(true)}
              disabled={refreshing}
              className="h-8 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Virtualized Grid Table */}
        <div className="flex-1 min-h-0 surface-card rounded-lg flex flex-col overflow-hidden">
          <div
            className="grid items-center px-3 h-9 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)] shrink-0"
            style={{ gridTemplateColumns: gridTemplate }}
          >
            <button
              type="button"
              onClick={() => handleSort("name")}
              className="text-left hover:text-[var(--text-primary)] truncate pr-2 cursor-pointer"
            >
              Task Name{renderSortIcon("name")}
            </button>
            <button
              type="button"
              onClick={() => handleSort("author")}
              className="text-left hover:text-[var(--text-primary)] truncate pr-2 cursor-pointer"
            >
              Author{renderSortIcon("author")}
            </button>
            <button
              type="button"
              onClick={() => handleSort("state")}
              className="text-left hover:text-[var(--text-primary)] truncate pr-2 cursor-pointer"
            >
              State{renderSortIcon("state")}
            </button>
            <button
              type="button"
              onClick={() => handleSort("path")}
              className="text-left hover:text-[var(--text-primary)] truncate pr-2 cursor-pointer"
            >
              Folder{renderSortIcon("path")}
            </button>
            {!selectedTask && <div className="text-right">Last Run</div>}
          </div>

          <div
            ref={scrollRef}
            onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
            className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden"
          >
            {loading ? (
              <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                Loading scheduled tasks...
              </div>
            ) : filteredEntries.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                No scheduled tasks match the current filter.
              </div>
            ) : (
              <div style={{ height: totalHeight, position: "relative" }}>
                <div
                  style={{
                    transform: `translateY(${paddingTop}px)`,
                    position: "absolute",
                    top: 0,
                    left: 0,
                    right: 0,
                  }}
                >
                  {visibleRows.map((task) => {
                    const isSelected = selectedId === task.id;
                    return (
                      <div
                        key={task.id}
                        onClick={() => setSelectedId(task.id)}
                        style={{
                          height: rowHeight,
                          gridTemplateColumns: gridTemplate,
                        }}
                        className={`grid items-center px-3 text-xs border-b border-[var(--border-subtle)] cursor-pointer transition-colors ${
                          isSelected
                            ? "bg-[var(--bg-selected)]"
                            : "hover:bg-[var(--bg-hover)]"
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0 pr-2">
                          <AppIcon
                            path={task.actions}
                            name={task.name}
                            kind="task"
                            isSystem={task.protected}
                            size={16}
                          />
                          <span className="font-medium text-[var(--text-primary)] truncate" title={task.name}>
                            {task.name}
                          </span>
                          {task.protected && (
                            <span className="text-[9px] uppercase font-semibold px-1 py-0.5 rounded bg-amber-500/15 text-amber-500 border border-amber-500/30 shrink-0">
                              Core
                            </span>
                          )}
                        </div>
                        <div className="truncate text-[var(--text-secondary)] pr-2">
                          {task.author ?? "—"}
                        </div>
                        <div>
                          <span
                            className={`inline-block text-[10px] font-medium px-1.5 py-0.5 rounded border ${stateBadgeClass(
                              task.state
                            )}`}
                          >
                            {stateLabel(task.state)}
                          </span>
                        </div>
                        <div className="truncate font-mono-num text-[11px] text-[var(--text-muted)] pr-2" title={task.path}>
                          {task.path}
                        </div>
                        {!selectedTask && (
                          <div className="text-right font-mono-num text-[11px] text-[var(--text-secondary)] truncate">
                            {formatTaskTime(task.lastRunTime)}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Inspector Panel */}
      {selectedTask && (
        <aside className="w-full lg:w-80 2xl:w-96 shrink-0 border-t lg:border-t-0 lg:border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-col max-h-[45vh] lg:max-h-none overflow-y-auto">
          <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-start justify-between gap-2 sticky top-0 bg-[var(--bg-surface)] z-10">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <AppIcon
                  path={selectedTask.actions}
                  name={selectedTask.name}
                  kind="task"
                  isSystem={selectedTask.protected}
                  size={20}
                />
                <h2 className="text-sm font-semibold text-[var(--text-primary)] truncate">
                  {selectedTask.name}
                </h2>
                <span
                  className={`text-[10px] font-medium px-1.5 py-0.5 rounded border shrink-0 ${stateBadgeClass(
                    selectedTask.state
                  )}`}
                >
                  {stateLabel(selectedTask.state)}
                </span>
              </div>
              <div className="text-[11px] font-mono-num text-[var(--text-muted)] mt-0.5 truncate">
                {selectedTask.path}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              aria-label="Close task inspector"
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 flex flex-col gap-3.5 text-xs">
            {selectedTask.protected && (
              <div className="p-2.5 rounded-md bg-amber-500/12 border border-amber-500/35 text-[11px] text-amber-500 flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Protected Windows core scheduled task — disabling is blocked to keep Windows Defender, updates, and system maintenance intact.
                </span>
              </div>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busyAction || (selectedTask.enabled && selectedTask.protected)}
                onClick={() => void handleToggleEnabled(selectedTask)}
                className="flex-1 h-8 px-3 rounded-md text-xs font-semibold btn-primary disabled:opacity-45 cursor-pointer"
              >
                {selectedTask.enabled ? "Disable Task" : "Enable Task"}
              </button>
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleRunNow(selectedTask)}
                className="h-8 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-45 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Run Now</span>
              </button>
            </div>

            {selectedTask.description && (
              <div className="p-2.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] leading-relaxed">
                {selectedTask.description}
              </div>
            )}

            <div className="grid grid-cols-1 gap-2">
              <div className="p-2.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                <div className="text-[10px] uppercase text-[var(--text-muted)]">Author</div>
                <div className="text-[11px] text-[var(--text-primary)] mt-0.5">
                  {selectedTask.author ?? "Unknown"}
                </div>
              </div>
              <div className="p-2.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] uppercase text-[var(--text-muted)]">Action</span>
                  {selectedTask.actions && (
                    <button
                      type="button"
                      onClick={() => void handleCopyAction(selectedTask.actions)}
                      title="Copy task action"
                      className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {copiedAction ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                    </button>
                  )}
                </div>
                <div className="font-mono-num text-[11px] text-[var(--text-primary)] mt-0.5 break-all">
                  {selectedTask.actions || "—"}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="p-2.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                  <div className="text-[10px] uppercase text-[var(--text-muted)]">Last Run</div>
                  <div className="font-mono-num text-[11px] text-[var(--text-primary)] mt-0.5">
                    {formatTaskTime(selectedTask.lastRunTime)}
                  </div>
                </div>
                <div className="p-2.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                  <div className="text-[10px] uppercase text-[var(--text-muted)]">Next Run</div>
                  <div className="font-mono-num text-[11px] text-[var(--text-primary)] mt-0.5">
                    {formatTaskTime(selectedTask.nextRunTime)}
                  </div>
                </div>
              </div>
              {selectedTask.lastTaskResult !== null && (
                <div className="p-2.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                  <div className="text-[10px] uppercase text-[var(--text-muted)]">
                    Last Result Code
                  </div>
                  <div className="font-mono-num text-[11px] text-[var(--text-primary)] mt-0.5">
                    0x{(selectedTask.lastTaskResult >>> 0).toString(16).toUpperCase()} ({selectedTask.lastTaskResult})
                  </div>
                </div>
              )}
            </div>
          </div>
        </aside>
      )}
    </div>
  );
}
