import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Play,
  RefreshCw,
  RotateCw,
  Search,
  Shield,
  ShieldAlert,
  Square,
  X,
} from "lucide-react";
import type {
  ServiceAction,
  ServiceEntry,
  ServiceStartupType,
  ServiceState,
  ServicesSnapshot,
  StructuredAppError,
  UiDensity,
} from "../types/models";
import { parseAppError } from "../lib/format";
import {
  controlService,
  copyTextToClipboard,
  getServices,
  setServiceStartupType,
} from "../lib/tauri";
import { AppIcon } from "./AppIcon";
import { useAppIcons } from "../hooks/useAppIcons";

type StateFilter = "all" | "running" | "stopped";
type StartupFilter = "all" | "automatic" | "manual" | "disabled";
type SortKey = "displayName" | "name" | "state" | "startupType" | "pid";
type SortDir = "asc" | "desc";

interface ServicesPageProps {
  uiDensity: UiDensity;
  isElevated?: boolean;
  onRestartAsAdmin?: () => void;
  onInspectProcess: (pid: number) => void;
  onNotify: (kind: "success" | "error", title: string, detail?: string) => void;
}

const OVERSCAN = 8;

const SETTABLE_STARTUP_TYPES: ServiceStartupType[] = [
  "automatic",
  "automatic_delayed",
  "manual",
  "disabled",
];

function stateLabel(state: ServiceState): string {
  switch (state) {
    case "running":
      return "Running";
    case "stopped":
      return "Stopped";
    case "start_pending":
      return "Starting";
    case "stop_pending":
      return "Stopping";
    case "paused":
      return "Paused";
    case "pause_pending":
      return "Pausing";
    case "continue_pending":
      return "Resuming";
    default:
      return "Unknown";
  }
}

function stateBadgeClass(state: ServiceState): string {
  switch (state) {
    case "running":
      return "bg-emerald-500/12 text-emerald-500 border-emerald-500/30";
    case "stopped":
      return "bg-slate-500/12 text-[var(--text-muted)] border-[var(--border-subtle)]";
    case "start_pending":
    case "stop_pending":
    case "pause_pending":
    case "continue_pending":
      return "bg-amber-500/12 text-amber-500 border-amber-500/30";
    default:
      return "bg-slate-500/12 text-[var(--text-secondary)] border-[var(--border-subtle)]";
  }
}

function startupLabel(st: ServiceStartupType): string {
  switch (st) {
    case "automatic":
      return "Automatic";
    case "automatic_delayed":
      return "Auto (Delayed)";
    case "manual":
      return "Manual";
    case "disabled":
      return "Disabled";
    case "system":
      return "System";
    default:
      return "Unknown";
  }
}

export function ServicesPage({
  uiDensity,
  isElevated = false,
  onRestartAsAdmin,
  onInspectProcess,
  onNotify,
}: ServicesPageProps) {
  const rowHeight =
    uiDensity === "compact" ? 30 : uiDensity === "spacious" ? 42 : 36;

  const [snapshot, setSnapshot] = useState<ServicesSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [pendingStartup, setPendingStartup] = useState<ServiceStartupType>("manual");
  const [busyAction, setBusyAction] = useState(false);
  const [copiedBin, setCopiedBin] = useState(false);
  const [error, setError] = useState<StructuredAppError | null>(null);

  const [search, setSearch] = useState("");
  const [stateFilter, setStateFilter] = useState<StateFilter>("all");
  const [startupFilter, setStartupFilter] = useState<StartupFilter>("all");
  const [sortKey, setSortKey] = useState<SortKey>("displayName");
  const [sortDir, setSortDir] = useState<SortDir>("asc");

  const searchRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(460);

  const loadServices = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    try {
      const data = await getServices();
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
    void loadServices(false);
  }, [loadServices]);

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

  const selectedService = useMemo<ServiceEntry | null>(() => {
    if (!selectedName || !snapshot) return null;
    return snapshot.entries.find((s) => s.name === selectedName) ?? null;
  }, [selectedName, snapshot]);

  useEffect(() => {
    if (selectedService) {
      setError(null);
      if (SETTABLE_STARTUP_TYPES.includes(selectedService.startupType)) {
        setPendingStartup(selectedService.startupType);
      } else {
        setPendingStartup("manual");
      }
    }
  }, [selectedService?.name, selectedService?.startupType]);

  const automaticCount = useMemo(() => {
    if (!snapshot) return 0;
    return snapshot.entries.filter(
      (s) => s.startupType === "automatic" || s.startupType === "automatic_delayed"
    ).length;
  }, [snapshot]);

  const filteredEntries = useMemo(() => {
    const list = snapshot?.entries ?? [];
    const q = search.trim().toLowerCase();

    const filtered = list.filter((s) => {
      if (stateFilter === "running" && s.state !== "running") return false;
      if (stateFilter === "stopped" && s.state !== "stopped") return false;
      if (
        startupFilter === "automatic" &&
        s.startupType !== "automatic" &&
        s.startupType !== "automatic_delayed"
      ) {
        return false;
      }
      if (startupFilter === "manual" && s.startupType !== "manual") return false;
      if (startupFilter === "disabled" && s.startupType !== "disabled") return false;
      if (!q) return true;
      return (
        s.displayName.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        (s.description?.toLowerCase().includes(q) ?? false) ||
        (s.pid !== null && String(s.pid).includes(q))
      );
    });

    filtered.sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case "displayName":
          cmp = a.displayName.localeCompare(b.displayName, undefined, {
            sensitivity: "base",
          });
          break;
        case "name":
          cmp = a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
          break;
        case "state":
          cmp = a.state.localeCompare(b.state);
          break;
        case "startupType":
          cmp = a.startupType.localeCompare(b.startupType);
          break;
        case "pid":
          cmp = (a.pid ?? -1) - (b.pid ?? -1);
          break;
      }
      if (cmp !== 0) return sortDir === "asc" ? cmp : -cmp;
      return a.displayName.localeCompare(b.displayName, undefined, {
        sensitivity: "base",
      });
    });

    return filtered;
  }, [snapshot, search, stateFilter, startupFilter, sortKey, sortDir]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(key === "pid" ? "desc" : "asc");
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

  const runAction = async (svc: ServiceEntry, action: ServiceAction) => {
    setBusyAction(true);
    setError(null);
    try {
      const res = await controlService(svc.name, action);
      onNotify("success", `${svc.displayName}`, res.message);
      await loadServices(false);
    } catch (err) {
      const parsed = parseAppError(err);
      setError(parsed);
      onNotify("error", `Cannot ${action} ${svc.displayName}`, parsed.message);
    } finally {
      setBusyAction(false);
    }
  };

  const handleApplyStartupType = async () => {
    if (!selectedService) return;
    setBusyAction(true);
    setError(null);
    try {
      const res = await setServiceStartupType(selectedService.name, pendingStartup);
      onNotify("success", selectedService.displayName, res.message);
      await loadServices(false);
    } catch (err) {
      const parsed = parseAppError(err);
      setError(parsed);
      onNotify("error", `Cannot update ${selectedService.displayName}`, parsed.message);
    } finally {
      setBusyAction(false);
    }
  };

  const handleCopyBinary = async (path: string) => {
    try {
      await copyTextToClipboard(path);
      setCopiedBin(true);
      window.setTimeout(() => setCopiedBin(false), 1500);
    } catch (err) {
      onNotify("error", "Copy failed", parseAppError(err).message);
    }
  };

  const startIdx = Math.max(0, Math.floor(scrollTop / rowHeight) - OVERSCAN);
  const visibleCount = Math.ceil(viewportHeight / rowHeight) + OVERSCAN * 2;
  const endIdx = Math.min(filteredEntries.length, startIdx + visibleCount);
  const visibleRows = filteredEntries.slice(startIdx, endIdx);
  const paddingTop = startIdx * rowHeight;
  const totalHeight = filteredEntries.length * rowHeight;

  const isInspectorOpen = selectedService !== null;

  useAppIcons([
    ...visibleRows.map((s) => s.binaryPath),
    selectedService?.binaryPath,
  ]);
  const gridTemplate = isInspectorOpen
    ? "minmax(120px, 1.5fr) minmax(80px, 0.9fr) 74px 92px 50px 80px"
    : "minmax(180px, 1.8fr) minmax(110px, 1fr) 86px 112px 64px 94px";

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
      <div
        className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden"
        style={{ padding: "var(--page-padding)", gap: "var(--grid-gap)" }}
      >
        {/* KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 shrink-0">
          {[
            { label: "Running", value: snapshot?.runningCount ?? 0, color: "var(--accent-mem)" },
            { label: "Stopped", value: snapshot?.stoppedCount ?? 0, color: "var(--text-secondary)" },
            { label: "Automatic", value: automaticCount, color: "var(--accent-cpu)" },
            { label: "Total Services", value: snapshot?.totalCount ?? 0, color: "var(--text-primary)" },
          ].map((card) => (
            <div key={card.label} className="surface-card px-4 py-2.5 flex flex-col gap-0.5">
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

        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[200px]">
            <div className="relative flex-1 min-w-[180px] max-w-xs">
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
                placeholder="Filter service, name, or PID ( / )"
                aria-label="Filter services"
                className="w-full h-8 pl-8 pr-7 rounded-md text-xs bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-accent"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  aria-label="Clear service search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 text-xs shrink-0">
              {(["all", "running", "stopped"] as StateFilter[]).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setStateFilter(opt)}
                  className={`px-2 py-1 rounded text-[11px] font-medium capitalize cursor-pointer ${
                    stateFilter === opt
                      ? "bg-[var(--bg-selected)] text-accent"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {opt}
                </button>
              ))}
            </div>

            <select
              aria-label="Filter by startup type"
              value={startupFilter}
              onChange={(e) => setStartupFilter(e.target.value as StartupFilter)}
              className="h-8 px-2 rounded-md text-[11px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus-accent cursor-pointer"
            >
              <option value="all">All Startup Types</option>
              <option value="automatic">Automatic</option>
              <option value="manual">Manual</option>
              <option value="disabled">Disabled</option>
            </select>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[11px] font-mono-num text-[var(--text-muted)]">
              {filteredEntries.length} / {snapshot?.totalCount ?? 0}
            </span>
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void loadServices(true)}
              className="h-8 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Virtualized CSS Grid Table */}
        <div className="flex-1 min-h-0 surface-card flex flex-col overflow-hidden">
          <div
            style={{ gridTemplateColumns: gridTemplate }}
            className="grid items-center px-3 h-9 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)] select-none shrink-0"
          >
            <button
              type="button"
              onClick={() => handleSort("displayName")}
              className="text-left hover:text-[var(--text-primary)] cursor-pointer truncate pr-2"
            >
              Display Name{renderSortIcon("displayName")}
            </button>
            <button
              type="button"
              onClick={() => handleSort("name")}
              className="text-left hover:text-[var(--text-primary)] cursor-pointer truncate pr-2"
            >
              Service{renderSortIcon("name")}
            </button>
            <button
              type="button"
              onClick={() => handleSort("state")}
              className="text-left hover:text-[var(--text-primary)] cursor-pointer truncate pr-2"
            >
              State{renderSortIcon("state")}
            </button>
            <button
              type="button"
              onClick={() => handleSort("startupType")}
              className="text-left hover:text-[var(--text-primary)] cursor-pointer truncate pr-2"
            >
              Startup{renderSortIcon("startupType")}
            </button>
            <button
              type="button"
              onClick={() => handleSort("pid")}
              className="text-right hover:text-[var(--text-primary)] cursor-pointer pr-2"
            >
              PID{renderSortIcon("pid")}
            </button>
            <div className="text-right pr-1">Actions</div>
          </div>

          <div
            ref={scrollRef}
            onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
            className="flex-1 min-h-0 overflow-y-auto text-xs"
          >
            {loading && !snapshot ? (
              <div className="p-8 text-center text-[var(--text-muted)]">
                Querying system service manager...
              </div>
            ) : filteredEntries.length === 0 ? (
              <div className="p-8 text-center text-[var(--text-muted)]">
                No services match the current filter.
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
                  {visibleRows.map((svc) => {
                    const isSelected = svc.name === selectedName;
                    return (
                      <div
                        key={svc.name}
                        onClick={() => setSelectedName(svc.name)}
                        style={{
                          height: rowHeight,
                          gridTemplateColumns: gridTemplate,
                        }}
                        className={`grid items-center px-3 border-b border-[var(--border-subtle)] cursor-pointer transition-colors ${
                          isSelected
                            ? "bg-[var(--bg-selected)]"
                            : "hover:bg-[var(--bg-hover)]"
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0 pr-2">
                          <AppIcon
                            path={svc.binaryPath}
                            name={svc.displayName || svc.name}
                            kind="service"
                            isSystem={svc.isProtected}
                            size={16}
                          />
                          <span
                            className="font-medium text-[var(--text-primary)] truncate"
                            title={svc.displayName}
                          >
                            {svc.displayName}
                          </span>
                          {svc.isProtected && (
                            <span
                              className="text-[10px] px-1 py-0.5 rounded bg-amber-500/12 text-amber-500 shrink-0"
                              title="Core protected service"
                            >
                              OS
                            </span>
                          )}
                        </div>

                        <div
                          className="font-mono-num text-[11px] text-[var(--text-secondary)] truncate pr-2"
                          title={svc.name}
                        >
                          {svc.name}
                        </div>

                        <div className="pr-2 min-w-0">
                          <span
                            className={`inline-block text-[10px] font-medium px-1.5 py-0.5 rounded border truncate max-w-full ${stateBadgeClass(
                              svc.state
                            )}`}
                          >
                            {stateLabel(svc.state)}
                          </span>
                        </div>

                        <div className="text-[11px] text-[var(--text-secondary)] truncate pr-2">
                          {startupLabel(svc.startupType)}
                        </div>

                        <div className="text-right font-mono-num text-[var(--text-secondary)] pr-2">
                          {svc.pid ?? "—"}
                        </div>

                        <div className="flex items-center justify-end gap-1">
                          {svc.state !== "running" ? (
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={(e) => {
                                e.stopPropagation();
                                void runAction(svc, "start");
                              }}
                              title={`Start ${svc.displayName}`}
                              aria-label={`Start ${svc.name}`}
                              className="w-6 h-6 rounded inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-emerald-500 hover:bg-emerald-500/12 disabled:opacity-40 cursor-pointer"
                            >
                              <Play className="w-3 h-3" />
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={busyAction || svc.isProtected || !svc.canStop}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void runAction(svc, "stop");
                                }}
                                title={
                                  svc.isProtected
                                    ? "Protected system service"
                                    : `Stop ${svc.displayName}`
                                }
                                aria-label={`Stop ${svc.name}`}
                                className="w-6 h-6 rounded inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-rose-500 hover:bg-rose-500/12 disabled:opacity-30 cursor-pointer"
                              >
                                <Square className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                disabled={busyAction || svc.isProtected}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void runAction(svc, "restart");
                                }}
                                title={
                                  svc.isProtected
                                    ? "Protected system service"
                                    : `Restart ${svc.displayName}`
                                }
                                aria-label={`Restart ${svc.name}`}
                                className="w-6 h-6 rounded inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:bg-[var(--accent-primary-soft)] disabled:opacity-30 cursor-pointer"
                              >
                                <RotateCw className="w-3 h-3" />
                              </button>
                            </>
                          )}
                        </div>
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
      {selectedService && (
        <aside className="w-full lg:w-80 shrink-0 border-t lg:border-t-0 lg:border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-col max-h-[45vh] lg:max-h-none overflow-y-auto">
          <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-start justify-between gap-2 sticky top-0 bg-[var(--bg-surface)] z-10">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <AppIcon
                  path={selectedService.binaryPath}
                  name={selectedService.displayName || selectedService.name}
                  kind="service"
                  isSystem={selectedService.isProtected}
                  size={20}
                />
                <h2 className="text-sm font-semibold text-[var(--text-primary)] truncate">
                  {selectedService.displayName}
                </h2>
              </div>
              <div className="text-[11px] font-mono-num text-[var(--text-muted)] mt-0.5 flex flex-wrap items-center gap-1.5">
                <span className="truncate">{selectedService.name}</span>
                <span
                  className={`text-[10px] font-sans font-medium px-1.5 py-0.5 rounded border ${stateBadgeClass(
                    selectedService.state
                  )}`}
                >
                  {stateLabel(selectedService.state)}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedName(null)}
              aria-label="Close service inspector"
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 flex flex-col gap-3.5 text-xs">
            {error && (
              <div
                role="alert"
                className="p-3 rounded-md bg-rose-500/12 border border-rose-500/35 flex flex-col gap-1"
              >
                <div className="flex items-start gap-2 font-medium text-rose-500">
                  {error.isPermissionDenied ? (
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{error.message}</span>
                </div>
                {error.hint && (
                  <p className="text-[11px] text-[var(--text-secondary)] pl-6">
                    {error.hint}
                  </p>
                )}
                {error.isPermissionDenied && !isElevated && onRestartAsAdmin && (
                  <div className="pl-6 pt-1">
                    <button
                      type="button"
                      onClick={onRestartAsAdmin}
                      className="h-7 px-2.5 rounded text-[11px] font-semibold bg-amber-500/20 border border-amber-500/40 text-amber-400 hover:bg-amber-500/30 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Shield className="w-3.5 h-3.5" />
                      <span>Restart as Administrator</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {selectedService.isProtected && (
              <div className="p-2.5 rounded-md bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-500">
                Protected core service — stop, restart, and startup-type changes are blocked to keep Windows stable.
              </div>
            )}

            {selectedService.description && (
              <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                {selectedService.description}
              </p>
            )}

            {/* Service Actions */}
            <div className="p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-3">
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  disabled={busyAction || selectedService.state === "running"}
                  onClick={() => void runAction(selectedService, "start")}
                  className="h-8 rounded text-[11px] font-medium inline-flex items-center justify-center gap-1 border border-emerald-500/35 bg-emerald-500/12 text-emerald-500 hover:bg-emerald-500/20 disabled:opacity-35 cursor-pointer"
                >
                  <Play className="w-3 h-3" />
                  <span>Start</span>
                </button>
                <button
                  type="button"
                  disabled={
                    busyAction ||
                    selectedService.state !== "running" ||
                    selectedService.isProtected ||
                    !selectedService.canStop
                  }
                  onClick={() => void runAction(selectedService, "stop")}
                  className="h-8 rounded text-[11px] font-medium inline-flex items-center justify-center gap-1 border border-rose-500/35 bg-rose-500/12 text-rose-500 hover:bg-rose-500/20 disabled:opacity-35 cursor-pointer"
                >
                  <Square className="w-3 h-3" />
                  <span>Stop</span>
                </button>
                <button
                  type="button"
                  disabled={
                    busyAction ||
                    selectedService.state !== "running" ||
                    selectedService.isProtected
                  }
                  onClick={() => void runAction(selectedService, "restart")}
                  className="h-8 rounded text-[11px] font-medium inline-flex items-center justify-center gap-1 border border-[var(--accent-primary-border)] bg-[var(--accent-primary-soft)] text-accent disabled:opacity-35 cursor-pointer"
                >
                  <RotateCw className="w-3 h-3" />
                  <span>Restart</span>
                </button>
              </div>

              <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-col gap-1.5">
                <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                  Startup Type
                </span>
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Service startup type"
                    value={pendingStartup}
                    disabled={
                      busyAction ||
                      selectedService.isProtected ||
                      !SETTABLE_STARTUP_TYPES.includes(selectedService.startupType)
                    }
                    onChange={(e) =>
                      setPendingStartup(e.target.value as ServiceStartupType)
                    }
                    className="flex-1 h-8 px-2 rounded text-xs bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus-accent disabled:opacity-45"
                  >
                    <option value="automatic">Automatic</option>
                    <option value="automatic_delayed">Automatic (Delayed)</option>
                    <option value="manual">Manual</option>
                    <option value="disabled">Disabled</option>
                  </select>
                  <button
                    type="button"
                    disabled={
                      busyAction ||
                      selectedService.isProtected ||
                      pendingStartup === selectedService.startupType ||
                      !SETTABLE_STARTUP_TYPES.includes(selectedService.startupType)
                    }
                    onClick={() => void handleApplyStartupType()}
                    className="h-8 px-3 rounded text-xs font-medium btn-primary disabled:opacity-40 cursor-pointer"
                  >
                    Apply
                  </button>
                </div>
              </div>
            </div>

            {/* Metadata */}
            <div className="grid grid-cols-2 gap-2">
              <div className="p-2.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                <div className="text-[10px] uppercase text-[var(--text-muted)]">
                  Process ID
                </div>
                {selectedService.pid ? (
                  <button
                    type="button"
                    onClick={() => onInspectProcess(selectedService.pid!)}
                    className="font-mono-num text-xs font-semibold text-accent hover:underline mt-0.5 cursor-pointer"
                  >
                    PID {selectedService.pid} →
                  </button>
                ) : (
                  <div className="font-mono-num text-xs text-[var(--text-secondary)] mt-0.5">
                    Not running
                  </div>
                )}
              </div>
              <div className="p-2.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                <div className="text-[10px] uppercase text-[var(--text-muted)]">
                  Log On As
                </div>
                <div className="font-mono-num text-[11px] text-[var(--text-primary)] mt-0.5 truncate">
                  {selectedService.account ?? "—"}
                </div>
              </div>
            </div>

            {selectedService.binaryPath && (
              <div>
                <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] mb-1">
                  <span>Binary Path</span>
                  <button
                    type="button"
                    onClick={() => void handleCopyBinary(selectedService.binaryPath!)}
                    className="inline-flex items-center gap-1 text-accent hover:underline cursor-pointer"
                  >
                    {copiedBin ? (
                      <>
                        <Check className="w-3 h-3" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
                <div className="p-2 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] font-mono-num text-[11px] text-[var(--text-primary)] break-all">
                  {selectedService.binaryPath}
                </div>
              </div>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
