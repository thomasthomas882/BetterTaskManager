import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Check,
  Copy,
  Globe,
  Plug,
  RefreshCw,
  Search,
  Skull,
  Square,
  X,
} from "lucide-react";
import type {
  HostInfo,
  PortEntry,
  PortsSnapshot,
  ProcessSummary,
  StructuredAppError,
  UiDensity,
} from "../types/models";
import { formatTimeShort, parseAppError } from "../lib/format";
import { copyTextToClipboard, getOpenPorts, terminateProcess } from "../lib/tauri";
import { ProcessActionModal } from "./ProcessActionModal";
import { AppIcon } from "./AppIcon";
import { useAppIcons } from "../hooks/useAppIcons";

const PORTS_GRID_TEMPLATE =
  "118px 58px minmax(115px, 1.15fr) 64px minmax(165px, 1.45fr) minmax(105px, 1fr) 96px 116px";

type StateFilter = "listening" | "established" | "all";
type ProtoFilter = "all" | "tcp" | "udp";
type SortKey = "port" | "protocol" | "process" | "pid" | "local" | "remote" | "state";
type SortDir = "asc" | "desc";

interface PortsPageProps {
  processes: ProcessSummary[];
  hostInfo: HostInfo | null;
  paused: boolean;
  confirmBeforeKill: boolean;
  uiDensity: UiDensity;
  refreshIntervalMs: number;
  onInspectProcess: (pid: number) => void;
  onNotify: (kind: "success" | "error", title: string, detail?: string) => void;
  onRefreshTelemetry: () => void;
}

function formatEndpoint(address: string | null, port: number | null): string {
  if (!address || port === null) return "—";
  return address.includes(":") ? `[${address}]:${port}` : `${address}:${port}`;
}

function stateBadgeClass(state: string): string {
  if (state === "LISTEN" || state === "BOUND") {
    return "bg-emerald-500/12 text-emerald-500 border-emerald-500/30";
  }
  if (state === "ESTABLISHED") {
    return "bg-sky-500/12 text-sky-500 border-sky-500/30";
  }
  if (state === "TIME_WAIT" || state === "CLOSE_WAIT" || state === "FIN_WAIT1" || state === "FIN_WAIT2") {
    return "bg-amber-500/12 text-amber-500 border-amber-500/30";
  }
  return "bg-slate-500/12 text-[var(--text-secondary)] border-[var(--border-subtle)]";
}

function protoBadgeClass(proto: PortEntry["protocol"]): string {
  if (proto === "udp" || proto === "udp6") {
    return "bg-teal-500/12 text-teal-500 border-teal-500/30";
  }
  return "bg-sky-500/12 text-sky-500 border-sky-500/30";
}

export function PortsPage({
  processes,
  hostInfo,
  paused,
  confirmBeforeKill,
  uiDensity,
  refreshIntervalMs,
  onInspectProcess,
  onNotify,
  onRefreshTelemetry,
}: PortsPageProps) {
  const rowHeightClass =
    uiDensity === "compact"
      ? "h-[30px]"
      : uiDensity === "spacious"
        ? "h-[42px]"
        : "h-9";
  const [snapshot, setSnapshot] = useState<PortsSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<StructuredAppError | null>(null);

  const [search, setSearch] = useState("");
  const [stateFilter, setStateFilter] = useState<StateFilter>("listening");
  const [protoFilter, setProtoFilter] = useState<ProtoFilter>("all");
  const [exposedOnly, setExposedOnly] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>("port");
  const [sortDir, setSortDir] = useState<SortDir>("asc");

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [modalTarget, setModalTarget] = useState<{
    process: ProcessSummary;
    force: boolean;
    childCount: number;
  } | null>(null);

  const searchRef = useRef<HTMLInputElement>(null);

  const loadPorts = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    try {
      const res = await getOpenPorts();
      setSnapshot(res);
      setError(null);
    } catch (err) {
      setError(parseAppError(err));
    } finally {
      setLoading(false);
      if (manual) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadPorts(false);
  }, [loadPorts]);

  useEffect(() => {
    if (paused) return undefined;
    const id = window.setInterval(() => {
      void loadPorts(false);
    }, Math.max(1000, refreshIntervalMs || 3000));
    return () => window.clearInterval(id);
  }, [paused, refreshIntervalMs, loadPorts]);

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

  const processByPid = useMemo(() => {
    const map = new Map<number, ProcessSummary>();
    for (const p of processes) {
      map.set(p.pid, p);
    }
    return map;
  }, [processes]);

  const directChildrenCount = useMemo(() => {
    const counts = new Map<number, number>();
    for (const p of processes) {
      if (p.parentPid !== null && p.parentPid !== p.pid && processByPid.has(p.parentPid)) {
        counts.set(p.parentPid, (counts.get(p.parentPid) ?? 0) + 1);
      }
    }
    return counts;
  }, [processes, processByPid]);

  const filteredEntries = useMemo(() => {
    const list = snapshot?.entries ?? [];
    const q = search.trim().toLowerCase();

    const filtered = list.filter((entry) => {
      if (stateFilter === "listening" && !entry.isListening) return false;
      if (stateFilter === "established" && entry.state !== "ESTABLISHED") return false;
      if (protoFilter === "tcp" && entry.protocol !== "tcp" && entry.protocol !== "tcp6") {
        return false;
      }
      if (protoFilter === "udp" && entry.protocol !== "udp" && entry.protocol !== "udp6") {
        return false;
      }
      if (exposedOnly && entry.isLoopback) return false;
      if (!q) return true;

      return (
        String(entry.localPort).includes(q) ||
        (entry.remotePort !== null && String(entry.remotePort).includes(q)) ||
        entry.localAddress.toLowerCase().includes(q) ||
        (entry.remoteAddress?.toLowerCase().includes(q) ?? false) ||
        entry.protocol.toLowerCase().includes(q) ||
        entry.state.toLowerCase().includes(q) ||
        (entry.pid !== null && String(entry.pid).includes(q)) ||
        (entry.processName?.toLowerCase().includes(q) ?? false) ||
        (entry.serviceHint?.toLowerCase().includes(q) ?? false)
      );
    });

    filtered.sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case "port":
          cmp = a.localPort - b.localPort;
          break;
        case "protocol":
          cmp = a.protocol.localeCompare(b.protocol);
          break;
        case "process":
          cmp = (a.processName ?? "").localeCompare(b.processName ?? "", undefined, {
            sensitivity: "base",
          });
          break;
        case "pid":
          cmp = (a.pid ?? 0) - (b.pid ?? 0);
          break;
        case "local":
          cmp = a.localAddress.localeCompare(b.localAddress);
          break;
        case "remote":
          cmp = (a.remoteAddress ?? "").localeCompare(b.remoteAddress ?? "");
          break;
        case "state":
          cmp = a.state.localeCompare(b.state);
          break;
      }
      if (cmp !== 0) return sortDir === "asc" ? cmp : -cmp;
      if (a.localPort !== b.localPort) return a.localPort - b.localPort;
      return (a.pid ?? 0) - (b.pid ?? 0);
    });

    return filtered;
  }, [snapshot, search, stateFilter, protoFilter, exposedOnly, sortKey, sortDir]);

  useAppIcons(filteredEntries.map((e) => e.exePath));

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

  const handleCopyEndpoint = async (entry: PortEntry, rowKey: string) => {
    const text = formatEndpoint(entry.localAddress, entry.localPort);
    try {
      await copyTextToClipboard(text);
      setCopiedKey(rowKey);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === rowKey ? null : prev));
      }, 1500);
    } catch (err) {
      onNotify("error", "Copy failed", parseAppError(err).message);
    }
  };

  const buildSummaryForPort = (entry: PortEntry): ProcessSummary | null => {
    if (entry.pid === null) return null;
    const live = processByPid.get(entry.pid);
    if (live) return live;
    return {
      pid: entry.pid,
      parentPid: null,
      name: entry.processName ?? `PID ${entry.pid}`,
      exePath: entry.exePath,
      status: "Running",
      cpuPercent: 0,
      memoryBytes: 0,
      memoryPercent: 0,
      diskReadBytesPerSec: 0,
      diskWriteBytesPerSec: 0,
      networkBytesPerSec: null,
      gpuPercent: null,
      gpuMemoryBytes: null,
      user: null,
      priority: null,
      runTimeSecs: 0,
    };
  };

  const executeTerminate = useCallback(
    async (proc: ProcessSummary, force: boolean) => {
      setActionBusy(true);
      try {
        const res = await terminateProcess(proc.pid, force);
        onNotify("success", `${proc.name} (PID ${proc.pid})`, res.message);
        onRefreshTelemetry();
        await loadPorts(false);
      } catch (err) {
        const parsed = parseAppError(err);
        onNotify("error", `Failed to terminate ${proc.name}`, parsed.message);
      } finally {
        setActionBusy(false);
        setModalTarget(null);
      }
    },
    [loadPorts, onNotify, onRefreshTelemetry]
  );

  const requestTerminate = (entry: PortEntry, force: boolean) => {
    const proc = buildSummaryForPort(entry);
    if (!proc) return;
    if (!confirmBeforeKill) {
      void executeTerminate(proc, force);
      return;
    }
    setModalTarget({
      process: proc,
      force,
      childCount: directChildrenCount.get(proc.pid) ?? 0,
    });
  };

  const exposedCount = useMemo(
    () => (snapshot?.entries ?? []).filter((e) => e.isListening && !e.isLoopback).length,
    [snapshot]
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col p-5 gap-4 w-full overflow-hidden">
      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <div className="surface-card rounded-lg px-4 py-3 flex items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Listening / Bound
            </div>
            <div className="text-xl font-semibold font-mono-num text-emerald-500 mt-0.5">
              {snapshot?.listeningCount ?? 0}
            </div>
          </div>
          <Plug className="w-4 h-4 text-emerald-500/80 shrink-0" />
        </div>

        <div className="surface-card rounded-lg px-4 py-3 flex items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Established
            </div>
            <div className="text-xl font-semibold font-mono-num text-sky-400 mt-0.5">
              {snapshot?.establishedCount ?? 0}
            </div>
          </div>
          <Globe className="w-4 h-4 text-sky-400/80 shrink-0" />
        </div>

        <div className="surface-card rounded-lg px-4 py-3 flex items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Exposed Listeners
            </div>
            <div className="text-xl font-semibold font-mono-num text-amber-500 mt-0.5">
              {exposedCount}
            </div>
          </div>
          <AlertCircle className="w-4 h-4 text-amber-500/80 shrink-0" />
        </div>

        <div className="surface-card rounded-lg px-4 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Total Sockets
            </div>
            <div className="text-xl font-semibold font-mono-num text-[var(--text-primary)] mt-0.5">
              {snapshot?.totalCount ?? 0}
            </div>
            {snapshot && (
              <div className="text-[10px] font-mono-num text-[var(--text-muted)] truncate">
                Updated {formatTimeShort(snapshot.timestampMs)}
              </div>
            )}
          </div>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadPorts(true)}
            title="Refresh ports now"
            className="h-8 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50 cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
            <span className="hidden xl:inline">Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="px-3.5 py-2.5 rounded-md bg-rose-500/12 border border-rose-500/35 text-xs text-rose-500 flex items-center gap-2 shrink-0">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error.message}</span>
        </div>
      )}

      {/* Search & Filter Toolbar */}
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
              placeholder="Filter port, process, PID, IP, or service ( / )"
              aria-label="Filter open ports"
              className="w-full h-8 pl-8 pr-7 rounded-md text-xs bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-accent"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Clear port search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 text-xs shrink-0">
            {(
              [
                { id: "listening", label: "Listening" },
                { id: "established", label: "Established" },
                { id: "all", label: "All" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStateFilter(opt.id)}
                className={`px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  stateFilter === opt.id
                    ? "bg-[var(--bg-selected)] text-[var(--text-primary)]"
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
                { id: "tcp", label: "TCP" },
                { id: "udp", label: "UDP" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setProtoFilter(opt.id)}
                className={`px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  protoFilter === opt.id
                    ? "bg-[var(--bg-selected)] text-[var(--text-primary)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setExposedOnly((v) => !v)}
            className={`h-8 px-2.5 rounded-md text-[11px] font-medium border inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
              exposedOnly
                ? "bg-amber-500/15 border-amber-500/40 text-amber-500"
                : "bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
            title="Show only non-loopback sockets (e.g. 0.0.0.0, ::, or LAN addresses)"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Exposed Only</span>
          </button>
        </div>

        <span className="text-[11px] font-mono-num text-[var(--text-muted)] whitespace-nowrap">
          {filteredEntries.length} / {snapshot?.totalCount ?? 0}
        </span>
      </div>

      {/* Ports Table */}
      <div className="flex-1 min-h-0 surface-card rounded-lg flex flex-col overflow-hidden">
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-auto">
          <div className="w-full min-w-[860px] flex flex-col" role="table" aria-label="Open ports and connections">
            {/* Sticky Header */}
            <div
              role="row"
              style={{ gridTemplateColumns: PORTS_GRID_TEMPLATE }}
              className="sticky top-0 z-10 grid items-center px-3 h-9 bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)] select-none shrink-0"
            >
              <button
                type="button"
                role="columnheader"
                onClick={() => handleSort("port")}
                className="text-left hover:text-[var(--text-primary)] cursor-pointer truncate pr-2"
              >
                Port{renderSortIcon("port")}
              </button>
              <button
                type="button"
                role="columnheader"
                onClick={() => handleSort("protocol")}
                className="text-left hover:text-[var(--text-primary)] cursor-pointer truncate pr-2"
              >
                Proto{renderSortIcon("protocol")}
              </button>
              <button
                type="button"
                role="columnheader"
                onClick={() => handleSort("process")}
                className="text-left hover:text-[var(--text-primary)] cursor-pointer truncate pr-2"
              >
                Process{renderSortIcon("process")}
              </button>
              <button
                type="button"
                role="columnheader"
                onClick={() => handleSort("pid")}
                className="text-right hover:text-[var(--text-primary)] cursor-pointer truncate pr-2"
              >
                PID{renderSortIcon("pid")}
              </button>
              <button
                type="button"
                role="columnheader"
                onClick={() => handleSort("local")}
                className="text-left hover:text-[var(--text-primary)] cursor-pointer truncate pr-2"
              >
                Local Address{renderSortIcon("local")}
              </button>
              <button
                type="button"
                role="columnheader"
                onClick={() => handleSort("remote")}
                className="text-left hover:text-[var(--text-primary)] cursor-pointer truncate pr-2"
              >
                Remote Address{renderSortIcon("remote")}
              </button>
              <button
                type="button"
                role="columnheader"
                onClick={() => handleSort("state")}
                className="text-left hover:text-[var(--text-primary)] cursor-pointer truncate pr-2"
              >
                State{renderSortIcon("state")}
              </button>
              <div role="columnheader" className="text-right pr-1">
                Actions
              </div>
            </div>

            {/* Rows */}
            <div className="divide-y divide-[var(--border-subtle)] text-xs" role="rowgroup">
              {loading && !snapshot ? (
                <div className="p-8 text-center text-[var(--text-muted)]">
                  Scanning open TCP/UDP ports...
                </div>
              ) : filteredEntries.length === 0 ? (
                <div className="p-8 text-center text-[var(--text-muted)]">
                  No ports or connections match the current filter.
                </div>
              ) : (
                filteredEntries.map((entry, idx) => {
                  const rowKey = `${entry.protocol}-${entry.localAddress}-${entry.localPort}-${entry.remoteAddress ?? ""}-${entry.remotePort ?? ""}-${entry.pid ?? 0}-${idx}`;
                  const isSelf = entry.pid !== null && hostInfo?.currentPid === entry.pid;
                  const canTerminate = entry.pid !== null && entry.pid > 4 && !isSelf;
                  const isCopied = copiedKey === rowKey;
                  const localEndpoint = formatEndpoint(entry.localAddress, entry.localPort);
                  const remoteEndpoint = formatEndpoint(entry.remoteAddress, entry.remotePort);

                  return (
                    <div
                      key={rowKey}
                      role="row"
                      style={{ gridTemplateColumns: PORTS_GRID_TEMPLATE }}
                      className={`grid items-center px-3 ${rowHeightClass} hover:bg-[var(--bg-hover)] transition-colors`}
                    >
                      {/* Port */}
                      <div role="cell" className="flex items-center gap-1.5 min-w-0 pr-2 font-mono-num">
                        <span className="font-semibold text-[var(--text-primary)] shrink-0">
                          {entry.localPort}
                        </span>
                        {entry.serviceHint && (
                          <span
                            className="text-[10px] font-sans px-1.5 py-0.5 rounded bg-slate-500/15 text-[var(--text-secondary)] truncate"
                            title={entry.serviceHint}
                          >
                            {entry.serviceHint}
                          </span>
                        )}
                      </div>

                      {/* Protocol */}
                      <div role="cell" className="pr-2 min-w-0">
                        <span
                          className={`inline-block text-[10px] font-mono-num font-medium uppercase px-1.5 py-0.5 rounded border ${protoBadgeClass(
                            entry.protocol
                          )}`}
                        >
                          {entry.protocol}
                        </span>
                      </div>

                      {/* Process */}
                      <div role="cell" className="min-w-0 pr-2">
                        {entry.pid !== null ? (
                          <button
                            type="button"
                            onClick={() => onInspectProcess(entry.pid!)}
                            className="flex items-center gap-1.5 text-left font-medium text-[var(--text-primary)] hover:text-sky-400 transition-colors min-w-0 max-w-full cursor-pointer"
                            title={entry.exePath ?? entry.processName ?? `Inspect PID ${entry.pid}`}
                          >
                            <AppIcon
                              path={entry.exePath}
                              name={entry.processName ?? `PID ${entry.pid}`}
                              kind="port"
                              isSystem={entry.pid <= 4}
                              size={16}
                            />
                            <span className="truncate">
                              {entry.processName ?? `PID ${entry.pid}`}
                            </span>
                            {isSelf && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-500 shrink-0">
                                Self
                              </span>
                            )}
                          </button>
                        ) : (
                          <span className="text-[var(--text-muted)] truncate block">
                            System / Unknown
                          </span>
                        )}
                      </div>

                      {/* PID */}
                      <div
                        role="cell"
                        className="text-right font-mono-num text-[var(--text-secondary)] pr-2 truncate"
                      >
                        {entry.pid ?? "—"}
                      </div>

                      {/* Local Address */}
                      <div
                        role="cell"
                        className="flex items-center gap-1.5 min-w-0 pr-2 font-mono-num text-[var(--text-secondary)]"
                      >
                        <span className="truncate" title={localEndpoint}>
                          {localEndpoint}
                        </span>
                        {entry.isListening && (
                          <span
                            className={`text-[10px] font-sans px-1.5 py-0.5 rounded border shrink-0 ${
                              entry.isLoopback
                                ? "bg-slate-500/12 text-[var(--text-muted)] border-[var(--border-subtle)]"
                                : "bg-amber-500/12 text-amber-500 border-amber-500/30"
                            }`}
                          >
                            {entry.isLoopback ? "Local" : "Exposed"}
                          </span>
                        )}
                      </div>

                      {/* Remote Address */}
                      <div
                        role="cell"
                        className="font-mono-num text-[var(--text-muted)] pr-2 truncate"
                        title={remoteEndpoint === "—" ? undefined : remoteEndpoint}
                      >
                        {remoteEndpoint}
                      </div>

                      {/* State */}
                      <div role="cell" className="pr-2 min-w-0">
                        <span
                          className={`inline-block text-[10px] font-mono-num font-medium px-1.5 py-0.5 rounded border max-w-full truncate ${stateBadgeClass(
                            entry.state
                          )}`}
                        >
                          {entry.state}
                        </span>
                      </div>

                      {/* Actions */}
                      <div role="cell" className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => void handleCopyEndpoint(entry, rowKey)}
                          title="Copy local address:port"
                          aria-label={`Copy ${localEndpoint}`}
                          className="w-6 h-6 rounded inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-selected)] cursor-pointer shrink-0"
                        >
                          {isCopied ? (
                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>

                        {entry.pid !== null && (
                          <button
                            type="button"
                            onClick={() => onInspectProcess(entry.pid!)}
                            title="Inspect owning process"
                            aria-label={`Inspect PID ${entry.pid}`}
                            className="w-6 h-6 rounded inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:bg-[var(--accent-primary-soft)] cursor-pointer shrink-0"
                          >
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                        )}

                        {canTerminate && (
                          <>
                            <button
                              type="button"
                              onClick={() => requestTerminate(entry, false)}
                              title="End Task (Graceful close)"
                              aria-label={`End Task PID ${entry.pid}`}
                              className="w-6 h-6 rounded inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-amber-500 hover:bg-amber-500/12 cursor-pointer shrink-0"
                            >
                              <Square className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => requestTerminate(entry, true)}
                              title="Force Kill"
                              aria-label={`Force Kill PID ${entry.pid}`}
                              className="w-6 h-6 rounded inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-rose-500 hover:bg-rose-500/12 cursor-pointer shrink-0"
                            >
                              <Skull className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>

      {modalTarget && (
        <ProcessActionModal
          process={modalTarget.process}
          force={modalTarget.force}
          childCount={modalTarget.childCount}
          busy={actionBusy}
          onCancel={() => setModalTarget(null)}
          onConfirm={() => void executeTerminate(modalTarget.process, modalTarget.force)}
        />
      )}
    </div>
  );
}
