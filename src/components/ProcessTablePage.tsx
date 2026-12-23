import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  Check,
  Cpu,
  FolderOpen,
  GitFork,
  Layers,
  List,
  Pause,
  Play,
  Search,
  Shield,
  ShieldAlert,
  Skull,
  Square,
  X,
} from "lucide-react";
import type {
  HostInfo,
  ProcessColumnVisibility,
  ProcessDetails,
  ProcessPriority,
  ProcessSummary,
  ProcessViewMode,
  StructuredAppError,
  UiDensity,
} from "../types/models";
import {
  defaultAllCoresMask,
  formatAffinityMask,
  formatBytes,
  formatPercent,
  formatRate,
  formatUptime,
  parseAppError,
  priorityBadgeClass,
  priorityLabel,
  SETTABLE_PRIORITIES,
  statusBadgeClass,
} from "../lib/format";
import {
  copyTextToClipboard,
  getProcessDetails,
  setProcessAffinity,
  setProcessPriority,
  setProcessSuspended,
  terminateProcess,
  terminateProcessTree,
} from "../lib/tauri";
import { ProcessActionModal } from "./ProcessActionModal";
import { CoreAffinityPicker } from "./CoreAffinityPicker";
import { AppIcon } from "./AppIcon";
import { useAppIcons } from "../hooks/useAppIcons";

type SortKey =
  | "name"
  | "pid"
  | "status"
  | "cpu"
  | "memory"
  | "disk"
  | "gpu"
  | "user"
  | "priority";
type SortDir = "asc" | "desc";
type QuickFilter = "all" | "active_cpu" | "high_mem";

interface DisplayRow {
  process: ProcessSummary;
  depth: number;
  hasChildren: boolean;
  childCount: number;
  isExpanded: boolean;
}

interface ProcessTablePageProps {
  processes: ProcessSummary[];
  hostInfo: HostInfo | null;
  defaultViewMode: ProcessViewMode;
  confirmBeforeKill: boolean;
  uiDensity: UiDensity;
  visibleColumns: ProcessColumnVisibility;
  selectedPid: number | null;
  onSelectPid: (pid: number | null) => void;
  onRestartAsAdmin?: () => void;
  onNotify: (kind: "success" | "error", title: string, detail?: string) => void;
  onRefreshNow: () => void;
}

const OVERSCAN = 8;

const PRIORITY_RANK: Record<ProcessPriority, number> = {
  idle: 0,
  below_normal: 1,
  normal: 2,
  above_normal: 3,
  high: 4,
  realtime: 5,
};

function compareProcesses(
  a: ProcessSummary,
  b: ProcessSummary,
  key: SortKey,
  dir: SortDir
): number {
  let cmp = 0;
  switch (key) {
    case "name":
      cmp = a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
      break;
    case "pid":
      cmp = a.pid - b.pid;
      break;
    case "status":
      cmp = a.status.localeCompare(b.status);
      break;
    case "cpu":
      cmp = a.cpuPercent - b.cpuPercent;
      break;
    case "memory":
      cmp = a.memoryBytes - b.memoryBytes;
      break;
    case "disk":
      cmp =
        a.diskReadBytesPerSec +
        a.diskWriteBytesPerSec -
        (b.diskReadBytesPerSec + b.diskWriteBytesPerSec);
      break;
    case "gpu":
      cmp = (a.gpuPercent ?? -1) - (b.gpuPercent ?? -1);
      break;
    case "user":
      cmp = (a.user ?? "").localeCompare(b.user ?? "", undefined, {
        sensitivity: "base",
      });
      break;
    case "priority": {
      const ra = a.priority ? PRIORITY_RANK[a.priority] : -1;
      const rb = b.priority ? PRIORITY_RANK[b.priority] : -1;
      cmp = ra - rb;
      break;
    }
  }
  if (cmp !== 0) {
    return dir === "asc" ? cmp : -cmp;
  }
  if (key !== "memory" && a.memoryBytes !== b.memoryBytes) {
    return b.memoryBytes - a.memoryBytes;
  }
  if (key !== "cpu" && a.cpuPercent !== b.cpuPercent) {
    return b.cpuPercent - a.cpuPercent;
  }
  return a.pid - b.pid;
}

export function ProcessTablePage({
  processes,
  hostInfo,
  defaultViewMode,
  confirmBeforeKill,
  uiDensity,
  visibleColumns,
  selectedPid,
  onSelectPid,
  onRestartAsAdmin,
  onNotify,
  onRefreshNow,
}: ProcessTablePageProps) {
  const rowHeight =
    uiDensity === "compact" ? 30 : uiDensity === "spacious" ? 42 : 36;
  const [search, setSearch] = useState("");
  const [viewMode, setViewMode] = useState<ProcessViewMode>(defaultViewMode);
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("all");
  const [sortKey, setSortKey] = useState<SortKey>("cpu");
  const [sortDir, setSortDir] = useState<SortDir>("desc");

  // Track explicitly collapsed PIDs in tree mode so new processes expand cleanly by default
  const [collapsedPids, setCollapsedPids] = useState<Set<number>>(new Set());

  const [details, setDetails] = useState<ProcessDetails | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [actionError, setActionError] = useState<StructuredAppError | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const [pendingPriority, setPendingPriority] = useState<ProcessPriority>("normal");
  const [editingAffinity, setEditingAffinity] = useState(false);
  const [pendingAffinityMask, setPendingAffinityMask] = useState<number>(1);
  const [copiedPath, setCopiedPath] = useState(false);

  const [modalTarget, setModalTarget] = useState<{
    process: ProcessSummary;
    force: boolean;
    tree?: boolean;
    childCount: number;
  } | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(520);

  // Sync default view mode when changed in settings
  useEffect(() => {
    setViewMode(defaultViewMode);
  }, [defaultViewMode]);

  // Measure virtualized scroll viewport
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return undefined;
    const updateHeight = () => setViewportHeight(el.clientHeight || 520);
    updateHeight();
    const ro = new ResizeObserver(updateHeight);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Keyboard shortcut: `/` focuses search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT";
      if (e.key === "/" && !isInput) {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const showGpuCol = useMemo(
    () => processes.some((p) => p.gpuPercent !== null || p.gpuMemoryBytes !== null),
    [processes]
  );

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

  const matchesFilter = useCallback(
    (p: ProcessSummary) => {
      if (quickFilter === "active_cpu" && p.cpuPercent < 1.0) {
        return false;
      }
      if (quickFilter === "high_mem" && p.memoryBytes < 100 * 1024 * 1024) {
        return false;
      }
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        String(p.pid).includes(q) ||
        (p.exePath?.toLowerCase().includes(q) ?? false) ||
        (p.user?.toLowerCase().includes(q) ?? false)
      );
    },
    [quickFilter, search]
  );

  const rows: DisplayRow[] = useMemo(() => {
    const isFiltering = search.trim().length > 0 || quickFilter !== "all";

    if (viewMode === "flat") {
      const filtered = processes.filter(matchesFilter);
      filtered.sort((a, b) => compareProcesses(a, b, sortKey, sortDir));
      return filtered.map((p) => {
        const childCount = directChildrenCount.get(p.pid) ?? 0;
        return {
          process: p,
          depth: 0,
          hasChildren: childCount > 0,
          childCount,
          isExpanded: false,
        };
      });
    }

    // Tree mode: preserve matched processes + ancestor chain when filtering
    let visiblePids: Set<number> | null = null;
    if (isFiltering) {
      visiblePids = new Set<number>();
      for (const p of processes) {
        if (matchesFilter(p)) {
          let cur: ProcessSummary | undefined = p;
          const seen = new Set<number>();
          while (cur && !seen.has(cur.pid)) {
            seen.add(cur.pid);
            visiblePids.add(cur.pid);
            cur =
              cur.parentPid !== null && cur.parentPid !== cur.pid
                ? processByPid.get(cur.parentPid)
                : undefined;
          }
        }
      }
    }

    const childrenMap = new Map<number, ProcessSummary[]>();
    const roots: ProcessSummary[] = [];

    for (const p of processes) {
      if (visiblePids && !visiblePids.has(p.pid)) continue;
      const parentVisible =
        p.parentPid !== null &&
        p.parentPid !== p.pid &&
        processByPid.has(p.parentPid) &&
        (!visiblePids || visiblePids.has(p.parentPid));

      if (parentVisible && p.parentPid !== null) {
        const arr = childrenMap.get(p.parentPid);
        if (arr) {
          arr.push(p);
        } else {
          childrenMap.set(p.parentPid, [p]);
        }
      } else {
        roots.push(p);
      }
    }

    roots.sort((a, b) => compareProcesses(a, b, sortKey, sortDir));
    for (const list of childrenMap.values()) {
      list.sort((a, b) => compareProcesses(a, b, sortKey, sortDir));
    }

    const out: DisplayRow[] = [];
    const visited = new Set<number>();

    const markSubtreeVisited = (pid: number) => {
      const children = childrenMap.get(pid) ?? [];
      for (const child of children) {
        if (!visited.has(child.pid)) {
          visited.add(child.pid);
          markSubtreeVisited(child.pid);
        }
      }
    };

    const walk = (node: ProcessSummary, depth: number) => {
      if (visited.has(node.pid)) return;
      visited.add(node.pid);

      const children = childrenMap.get(node.pid) ?? [];
      const hasChildren = children.length > 0;
      const isExpanded = isFiltering || !collapsedPids.has(node.pid);

      out.push({
        process: node,
        depth,
        hasChildren,
        childCount: children.length,
        isExpanded,
      });

      if (hasChildren) {
        if (isExpanded) {
          for (const child of children) {
            walk(child, depth + 1);
          }
        } else {
          markSubtreeVisited(node.pid);
        }
      }
    };

    for (const root of roots) {
      walk(root, 0);
    }

    // Safety pass for any disconnected PID cycle
    for (const p of processes) {
      if (visiblePids && !visiblePids.has(p.pid)) continue;
      if (!visited.has(p.pid)) {
        walk(p, 0);
      }
    }

    return out;
  }, [
    viewMode,
    processes,
    matchesFilter,
    quickFilter,
    search,
    sortKey,
    sortDir,
    directChildrenCount,
    processByPid,
    collapsedPids,
  ]);

  // Fetch detailed process info on selection (and sync priority dropdown)
  useEffect(() => {
    if (selectedPid === null) {
      setDetails(null);
      setActionError(null);
      return;
    }

    let active = true;
    setEditingAffinity(false);
    setActionError(null);
    setDetailsLoading(true);
    getProcessDetails(selectedPid)
      .then((d) => {
        if (!active) return;
        setDetails(d);
        if (d.summary.priority && d.summary.priority !== "realtime") {
          setPendingPriority(d.summary.priority);
        } else {
          setPendingPriority("normal");
        }
        const fallbackMask = defaultAllCoresMask(hostInfo?.logicalCores ?? 16);
        setPendingAffinityMask(d.affinityMask ?? d.systemAffinityMask ?? fallbackMask);
      })
      .catch((err) => {
        if (!active) return;
        setActionError(parseAppError(err));
      })
      .finally(() => {
        if (active) setDetailsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [selectedPid]);

  const selectedSummary = useMemo(
    () => (selectedPid !== null ? processByPid.get(selectedPid) ?? null : null),
    [selectedPid, processByPid]
  );

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(key === "name" || key === "status" || key === "user" ? "asc" : "desc");
    }
  };

  const toggleExpand = (pid: number) => {
    setCollapsedPids((prev) => {
      const next = new Set(prev);
      if (next.has(pid)) {
        next.delete(pid);
      } else {
        next.add(pid);
      }
      return next;
    });
  };

  const expandAll = () => setCollapsedPids(new Set());
  const collapseAll = () => {
    const parents = new Set<number>();
    for (const [pid, count] of directChildrenCount.entries()) {
      if (count > 0) parents.add(pid);
    }
    setCollapsedPids(parents);
  };

  const executeTerminate = useCallback(
    async (proc: ProcessSummary, force: boolean) => {
      setActionBusy(true);
      setActionError(null);
      try {
        const res = await terminateProcess(proc.pid, force);
        onNotify("success", `${proc.name} (PID ${proc.pid})`, res.message);
        if (selectedPid === proc.pid) {
          onSelectPid(null);
        }
        onRefreshNow();
      } catch (err) {
        const parsed = parseAppError(err);
        setActionError(parsed);
        onNotify("error", `Failed to terminate ${proc.name}`, parsed.message);
      } finally {
        setActionBusy(false);
        setModalTarget(null);
      }
    },
    [onNotify, onRefreshNow, onSelectPid, selectedPid]
  );

  const executeTerminateTree = useCallback(
    async (proc: ProcessSummary, force: boolean) => {
      setActionBusy(true);
      setActionError(null);
      try {
        const res = await terminateProcessTree(proc.pid, force);
        onNotify(
          res.failed.length > 0 && res.terminatedPids.length === 0
            ? "error"
            : "success",
          `${proc.name} (PID ${proc.pid}) Tree`,
          res.message
        );
        if (selectedPid !== null && res.terminatedPids.includes(selectedPid)) {
          onSelectPid(null);
        }
        onRefreshNow();
      } catch (err) {
        const parsed = parseAppError(err);
        setActionError(parsed);
        onNotify(
          "error",
          `Failed to terminate tree for ${proc.name}`,
          parsed.message
        );
      } finally {
        setActionBusy(false);
        setModalTarget(null);
      }
    },
    [onNotify, onRefreshNow, onSelectPid, selectedPid]
  );

  const requestTerminate = useCallback(
    (proc: ProcessSummary, force: boolean) => {
      if (!confirmBeforeKill) {
        void executeTerminate(proc, force);
        return;
      }
      setModalTarget({
        process: proc,
        force,
        tree: false,
        childCount: directChildrenCount.get(proc.pid) ?? 0,
      });
    },
    [confirmBeforeKill, directChildrenCount, executeTerminate]
  );

  const requestTerminateTree = useCallback(
    (proc: ProcessSummary, force: boolean) => {
      if (!confirmBeforeKill) {
        void executeTerminateTree(proc, force);
        return;
      }
      setModalTarget({
        process: proc,
        force,
        tree: true,
        childCount: directChildrenCount.get(proc.pid) ?? 0,
      });
    },
    [confirmBeforeKill, directChildrenCount, executeTerminateTree]
  );

  const handleSetSuspended = useCallback(
    async (proc: ProcessSummary, suspended: boolean) => {
      setActionBusy(true);
      setActionError(null);
      try {
        const res = await setProcessSuspended(proc.pid, suspended);
        onNotify(
          "success",
          suspended ? "Process Suspended" : "Process Resumed",
          res.message
        );
        onRefreshNow();
      } catch (err) {
        const parsed = parseAppError(err);
        setActionError(parsed);
        onNotify(
          "error",
          `Cannot ${suspended ? "suspend" : "resume"} ${proc.name}`,
          parsed.message
        );
      } finally {
        setActionBusy(false);
      }
    },
    [onNotify, onRefreshNow]
  );

  const handleApplyPriority = async () => {
    if (!selectedSummary) return;
    setActionBusy(true);
    setActionError(null);
    try {
      const res = await setProcessPriority(selectedSummary.pid, pendingPriority);
      onNotify("success", "Priority Updated", res.message);
      const updated = await getProcessDetails(selectedSummary.pid);
      setDetails(updated);
      onRefreshNow();
    } catch (err) {
      const parsed = parseAppError(err);
      setActionError(parsed);
      onNotify(
        "error",
        `Cannot adjust priority for ${selectedSummary.name}`,
        parsed.message
      );
    } finally {
      setActionBusy(false);
    }
  };

  const handleApplyAffinity = async () => {
    if (!selectedSummary) return;
    setActionBusy(true);
    setActionError(null);
    try {
      const res = await setProcessAffinity(selectedSummary.pid, pendingAffinityMask);
      onNotify("success", "CPU Affinity Updated", res.message);
      const updated = await getProcessDetails(selectedSummary.pid);
      setDetails(updated);
      setEditingAffinity(false);
    } catch (err) {
      const parsed = parseAppError(err);
      setActionError(parsed);
      onNotify(
        "error",
        `Cannot set affinity for ${selectedSummary.name}`,
        parsed.message
      );
    } finally {
      setActionBusy(false);
    }
  };

  const handleCopyPath = async (path: string) => {
    try {
      await copyTextToClipboard(path);
      setCopiedPath(true);
      window.setTimeout(() => setCopiedPath(false), 1500);
    } catch (err) {
      onNotify("error", "Copy failed", parseAppError(err).message);
    }
  };

  // Keyboard navigation inside table
  const handleTableKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (rows.length === 0) return;
    const currentIdx =
      selectedPid !== null
        ? rows.findIndex((r) => r.process.pid === selectedPid)
        : -1;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      const nextIdx = Math.min(rows.length - 1, currentIdx + 1);
      const nextRow = rows[nextIdx];
      onSelectPid(nextRow.process.pid);
      ensureRowVisible(nextIdx);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const nextIdx = currentIdx <= 0 ? 0 : currentIdx - 1;
      const nextRow = rows[nextIdx];
      onSelectPid(nextRow.process.pid);
      ensureRowVisible(nextIdx);
    } else if (e.key === "ArrowLeft" && viewMode === "tree" && currentIdx >= 0) {
      const row = rows[currentIdx];
      if (row.hasChildren && row.isExpanded) {
        e.preventDefault();
        toggleExpand(row.process.pid);
      }
    } else if (e.key === "ArrowRight" && viewMode === "tree" && currentIdx >= 0) {
      const row = rows[currentIdx];
      if (row.hasChildren && !row.isExpanded) {
        e.preventDefault();
        toggleExpand(row.process.pid);
      }
    } else if (e.key === "Delete" && selectedSummary) {
      e.preventDefault();
      requestTerminate(selectedSummary, false);
    }
  };

  const ensureRowVisible = (idx: number) => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const top = idx * rowHeight;
    const bottom = top + rowHeight;
    if (top < el.scrollTop) {
      el.scrollTop = top;
    } else if (bottom > el.scrollTop + el.clientHeight) {
      el.scrollTop = bottom - el.clientHeight;
    }
  };

  // Virtual window slice
  const startIdx = Math.max(0, Math.floor(scrollTop / rowHeight) - OVERSCAN);
  const visibleCount = Math.ceil(viewportHeight / rowHeight) + OVERSCAN * 2;
  const endIdx = Math.min(rows.length, startIdx + visibleCount);
  const visibleRows = rows.slice(startIdx, endIdx);
  const paddingTop = startIdx * rowHeight;
  const totalHeight = rows.length * rowHeight;

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return null;
    return sortDir === "asc" ? (
      <ArrowUp className="w-3 h-3 text-accent inline ml-1" />
    ) : (
      <ArrowDown className="w-3 h-3 text-accent inline ml-1" />
    );
  };

  const isInspectorOpen = selectedPid !== null;
  const showStatusCol = visibleColumns.status;
  const showDiskCol = visibleColumns.disk;
  const showGpuColumn = visibleColumns.gpu && showGpuCol;
  const showUserCol = visibleColumns.user;
  const showPriorityCol = visibleColumns.priority;

  const gridTemplate = useMemo(() => {
    const cols: string[] = [
      isInspectorOpen ? "minmax(110px, 1.5fr)" : "minmax(150px, 1.8fr)",
      isInspectorOpen ? "48px" : "58px",
    ];
    if (showStatusCol) cols.push(isInspectorOpen ? "66px" : "80px");
    cols.push(isInspectorOpen ? "52px" : "64px"); // CPU
    cols.push(isInspectorOpen ? "68px" : "82px"); // Memory
    if (showDiskCol) cols.push(isInspectorOpen ? "74px" : "92px");
    if (showGpuColumn) cols.push(isInspectorOpen ? "46px" : "56px");
    if (showUserCol) cols.push(isInspectorOpen ? "minmax(70px, 0.8fr)" : "minmax(84px, 0.9fr)");
    if (showPriorityCol) cols.push(isInspectorOpen ? "78px" : "96px");
    cols.push(isInspectorOpen ? "52px" : "62px"); // Actions
    return cols.join(" ");
  }, [
    isInspectorOpen,
    showStatusCol,
    showDiskCol,
    showGpuColumn,
    showUserCol,
    showPriorityCol,
  ]);

  const activeDetails = details && details.summary.pid === selectedPid ? details : null;
  const inspectSummary = selectedSummary ?? activeDetails?.summary ?? null;

  useAppIcons([
    ...visibleRows.map((r) => r.process.exePath),
    inspectSummary?.exePath,
  ]);

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
      {/* Main Table Pane */}
      <div
        className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden"
        style={{ padding: "var(--page-padding)", gap: "var(--grid-gap)" }}
      >
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[200px]">
            <div className="relative flex-1 min-w-[190px] max-w-xs">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setSearch("");
                    e.currentTarget.blur();
                  }
                }}
                placeholder="Filter name, PID, or path ( / )"
                aria-label="Filter processes"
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

            <div className="hidden sm:flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 text-xs shrink-0">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "active_cpu", label: "CPU ≥ 1%" },
                  { id: "high_mem", label: "Mem ≥ 100MB" },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setQuickFilter(pill.id)}
                  className={`px-2 py-1 rounded text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    quickFilter === pill.id
                      ? "bg-[var(--bg-selected)] text-[var(--text-primary)]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {viewMode === "tree" && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={expandAll}
                  title="Expand all process trees"
                  className="h-8 px-2 rounded-md text-[11px] font-medium inline-flex items-center gap-1 bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <ChevronsUpDown className="w-3.5 h-3.5" />
                  <span className="hidden 2xl:inline">Expand</span>
                </button>
                <button
                  type="button"
                  onClick={collapseAll}
                  title="Collapse all process trees"
                  className="h-8 px-2 rounded-md text-[11px] font-medium inline-flex items-center gap-1 bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <ChevronsDownUp className="w-3.5 h-3.5" />
                  <span className="hidden 2xl:inline">Collapse</span>
                </button>
              </div>
            )}

            <div className="flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setViewMode("flat")}
                className={`h-7 px-2.5 rounded inline-flex items-center gap-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                  viewMode === "flat"
                    ? "bg-[var(--bg-selected)] text-[var(--text-primary)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span>Flat</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("tree")}
                className={`h-7 px-2.5 rounded inline-flex items-center gap-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                  viewMode === "tree"
                    ? "bg-[var(--bg-selected)] text-[var(--text-primary)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Tree</span>
              </button>
            </div>

            <span className="text-[11px] font-mono-num text-[var(--text-muted)] pl-1 whitespace-nowrap">
              {rows.length} / {processes.length}
            </span>
          </div>
        </div>

        {/* Virtualized Data Table */}
        <div
          className="flex-1 min-h-0 surface-card rounded-lg flex flex-col overflow-hidden focus:outline-none"
          tabIndex={0}
          onKeyDown={handleTableKeyDown}
          aria-label="Process list"
        >
          {/* Header */}
          <div
            className="grid items-center px-3 h-9 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)] select-none shrink-0"
            style={{ gridTemplateColumns: gridTemplate }}
          >
            <button
              type="button"
              onClick={() => handleSort("name")}
              className="text-left hover:text-[var(--text-primary)] cursor-pointer truncate pr-2"
            >
              Name{renderSortIcon("name")}
            </button>
            <button
              type="button"
              onClick={() => handleSort("pid")}
              className="text-right hover:text-[var(--text-primary)] cursor-pointer pr-2"
            >
              PID{renderSortIcon("pid")}
            </button>
            {showStatusCol && (
              <button
                type="button"
                onClick={() => handleSort("status")}
                className="text-left hover:text-[var(--text-primary)] cursor-pointer pl-1 truncate"
              >
                Status{renderSortIcon("status")}
              </button>
            )}
            <button
              type="button"
              onClick={() => handleSort("cpu")}
              className="text-right hover:text-[var(--text-primary)] cursor-pointer pr-2"
            >
              CPU{renderSortIcon("cpu")}
            </button>
            <button
              type="button"
              onClick={() => handleSort("memory")}
              className="text-right hover:text-[var(--text-primary)] cursor-pointer pr-2"
            >
              Memory{renderSortIcon("memory")}
            </button>
            {showDiskCol && (
              <button
                type="button"
                onClick={() => handleSort("disk")}
                className="text-right hover:text-[var(--text-primary)] cursor-pointer pr-2 truncate"
              >
                Disk I/O{renderSortIcon("disk")}
              </button>
            )}
            {showGpuColumn && (
              <button
                type="button"
                onClick={() => handleSort("gpu")}
                className="text-right hover:text-[var(--text-primary)] cursor-pointer pr-2"
              >
                GPU{renderSortIcon("gpu")}
              </button>
            )}
            {showUserCol && (
              <button
                type="button"
                onClick={() => handleSort("user")}
                className="text-left hover:text-[var(--text-primary)] cursor-pointer pl-1 truncate"
              >
                User{renderSortIcon("user")}
              </button>
            )}
            {showPriorityCol && (
              <button
                type="button"
                onClick={() => handleSort("priority")}
                className="text-left hover:text-[var(--text-primary)] cursor-pointer pl-1 truncate"
              >
                Priority{renderSortIcon("priority")}
              </button>
            )}
            <div className="text-right pr-1">Actions</div>
          </div>

          {/* Scrollable Body */}
          <div
            ref={scrollContainerRef}
            onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
            className="flex-1 min-h-0 overflow-y-auto overflow-x-auto"
          >
            {rows.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                No processes match the current filter.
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
                  {visibleRows.map((row) => {
                    const p = row.process;
                    const isSelected = p.pid === selectedPid;
                    const isSelf = hostInfo?.currentPid === p.pid;
                    const diskTotal =
                      p.diskReadBytesPerSec + p.diskWriteBytesPerSec;

                    return (
                      <div
                        key={p.pid}
                        onClick={() => onSelectPid(p.pid)}
                        style={{
                          height: rowHeight,
                          gridTemplateColumns: gridTemplate,
                        }}
                        className={`grid items-center px-3 text-xs border-b border-[var(--border-subtle)] cursor-pointer transition-colors group ${
                          isSelected
                            ? "bg-[var(--bg-selected)]"
                            : "hover:bg-[var(--bg-hover)]"
                        }`}
                      >
                        {/* Name + Tree / Parent indicator */}
                        <div className="flex items-center min-w-0 pr-2">
                          {viewMode === "tree" && (
                            <div
                              className="flex items-center shrink-0"
                              style={{ paddingLeft: `${row.depth * 14}px` }}
                            >
                              {row.hasChildren ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleExpand(p.pid);
                                  }}
                                  aria-label={
                                    row.isExpanded ? "Collapse children" : "Expand children"
                                  }
                                  className="w-5 h-5 mr-1 inline-flex items-center justify-center rounded hover:bg-[var(--bg-hover)] text-[var(--text-muted)]"
                                >
                                  {row.isExpanded ? (
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              ) : (
                                <span className="w-5 mr-1 inline-block shrink-0" />
                              )}
                            </div>
                          )}

                          <AppIcon
                            path={p.exePath}
                            name={p.name}
                            kind="process"
                            isSystem={p.pid <= 4}
                            size={16}
                            className="mr-1.5"
                          />

                          <span
                            className="font-medium text-[var(--text-primary)] truncate"
                            title={p.exePath ?? p.name}
                          >
                            {p.name}
                          </span>

                          {isSelf && (
                            <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded badge-accent shrink-0">
                              Self
                            </span>
                          )}

                          {((viewMode === "flat" && row.childCount > 0) ||
                            (viewMode === "tree" && !row.isExpanded && row.childCount > 0)) && (
                            <span
                              className="ml-1.5 text-[10px] font-mono-num px-1 rounded bg-slate-500/15 text-[var(--text-muted)] shrink-0"
                              title={`${row.childCount} child process(es)`}
                            >
                              +{row.childCount}
                            </span>
                          )}
                        </div>

                        {/* PID */}
                        <div className="text-right font-mono-num text-[var(--text-secondary)] pr-2">
                          {p.pid}
                        </div>

                        {/* Status */}
                        {showStatusCol && (
                          <div className="pl-1 min-w-0">
                            <span
                              className={`inline-block text-[10px] font-medium px-1.5 py-0.5 rounded border truncate max-w-full ${statusBadgeClass(
                                p.status
                              )}`}
                            >
                              {p.status}
                            </span>
                          </div>
                        )}

                        {/* CPU */}
                        <div
                          className={`text-right font-mono-num pr-2 ${
                            p.cpuPercent >= 25
                              ? "text-amber-500 font-semibold"
                              : p.cpuPercent >= 5
                                ? "font-medium"
                                : "text-[var(--text-secondary)]"
                          }`}
                          style={
                            p.cpuPercent >= 5 && p.cpuPercent < 25
                              ? { color: "var(--accent-cpu)" }
                              : undefined
                          }
                        >
                          {formatPercent(p.cpuPercent)}
                        </div>

                        {/* Memory */}
                        <div className="text-right font-mono-num text-[var(--text-primary)] pr-2">
                          {formatBytes(p.memoryBytes)}
                        </div>

                        {/* Disk I/O */}
                        {showDiskCol && (
                          <div className="text-right font-mono-num text-[var(--text-secondary)] pr-2">
                            {diskTotal > 0 ? formatRate(diskTotal) : "0 B/s"}
                          </div>
                        )}

                        {/* Optional GPU */}
                        {showGpuColumn && (
                          <div className="text-right font-mono-num text-[var(--text-secondary)] pr-2">
                            {p.gpuPercent !== null
                              ? formatPercent(p.gpuPercent)
                              : "—"}
                          </div>
                        )}

                        {/* Optional User */}
                        {showUserCol && (
                          <div
                            className="text-left text-[var(--text-secondary)] pl-1 truncate"
                            title={p.user ?? undefined}
                          >
                            {p.user ?? "—"}
                          </div>
                        )}

                        {/* Priority */}
                        {showPriorityCol && (
                          <div className="pl-1 min-w-0">
                            <span
                              className={`inline-block text-[10px] font-medium px-1.5 py-0.5 rounded border truncate max-w-full ${priorityBadgeClass(
                                p.priority
                              )}`}
                            >
                              {priorityLabel(p.priority)}
                            </span>
                          </div>
                        )}

                        {/* Row Quick Actions */}
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              requestTerminate(p, false);
                            }}
                            title="End Task (Graceful close)"
                            className="w-6 h-6 rounded inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-amber-500 hover:bg-amber-500/12 opacity-85 group-hover:opacity-100 cursor-pointer"
                          >
                            <Square className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              requestTerminate(p, true);
                            }}
                            title="Force Kill"
                            className="w-6 h-6 rounded inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-rose-500 hover:bg-rose-500/12 opacity-85 group-hover:opacity-100 cursor-pointer"
                          >
                            <Skull className="w-3.5 h-3.5" />
                          </button>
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

      {/* Process Inspector Side Panel */}
      {selectedPid !== null && (
        <aside className="w-full lg:w-80 2xl:w-96 shrink-0 border-t lg:border-t-0 lg:border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-col max-h-[45vh] lg:max-h-none overflow-y-auto">
          <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-start justify-between gap-2 sticky top-0 bg-[var(--bg-surface)] z-10">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <AppIcon
                  path={inspectSummary?.exePath}
                  name={inspectSummary?.name ?? `PID ${selectedPid}`}
                  kind="process"
                  isSystem={selectedPid <= 4}
                  size={20}
                />
                <h2 className="text-sm font-semibold text-[var(--text-primary)] truncate">
                  {inspectSummary?.name ?? `PID ${selectedPid}`}
                </h2>
                {inspectSummary && (
                  <span
                    className={`text-[10px] font-medium px-1.5 py-0.5 rounded border ${statusBadgeClass(
                      inspectSummary.status
                    )}`}
                  >
                    {inspectSummary.status}
                  </span>
                )}
              </div>
              <div className="text-[11px] font-mono-num text-[var(--text-muted)] mt-0.5 flex flex-wrap items-center gap-2">
                <span>PID {selectedPid}</span>
                {inspectSummary?.parentPid !== null &&
                  inspectSummary?.parentPid !== undefined && (
                    <span>
                      • Parent:{" "}
                      {processByPid.has(inspectSummary.parentPid) ? (
                        <button
                          type="button"
                          onClick={() => onSelectPid(inspectSummary.parentPid!)}
                          className="text-accent hover:underline cursor-pointer"
                        >
                          {inspectSummary.parentPid} (
                          {processByPid.get(inspectSummary.parentPid)?.name})
                        </button>
                      ) : (
                        <span>{inspectSummary.parentPid}</span>
                      )}
                    </span>
                  )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onSelectPid(null)}
              aria-label="Close inspector"
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 flex flex-col gap-4 text-xs">
            {/* Structured Error Banner */}
            {actionError && (
              <div
                role="alert"
                className="p-3 rounded-md bg-rose-500/12 border border-rose-500/35 text-[var(--text-primary)] flex flex-col gap-1.5"
              >
                <div className="flex items-start gap-2 font-medium text-rose-500">
                  {actionError.isPermissionDenied ? (
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{actionError.message}</span>
                </div>
                {actionError.hint && (
                  <p className="text-[11px] text-[var(--text-secondary)] pl-6 leading-relaxed">
                    {actionError.hint}
                  </p>
                )}
                {actionError.isPermissionDenied &&
                  hostInfo &&
                  !hostInfo.isElevated &&
                  onRestartAsAdmin && (
                    <div className="pl-6 pt-0.5">
                      <button
                        type="button"
                        onClick={onRestartAsAdmin}
                        className="h-7 px-2.5 rounded text-[11px] font-semibold inline-flex items-center gap-1.5 bg-amber-500/15 border border-amber-500/40 text-amber-500 hover:bg-amber-500/25 cursor-pointer"
                      >
                        <Shield className="w-3.5 h-3.5" />
                        <span>Restart as Administrator</span>
                      </button>
                    </div>
                  )}
              </div>
            )}

            {/* Quick Process Metrics */}
            {inspectSummary && (
              <div className="grid grid-cols-2 gap-2">
                <div className="p-2.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                  <div className="text-[10px] uppercase text-[var(--text-muted)]">
                    CPU Usage
                  </div>
                  <div
                    className="font-mono-num text-sm font-semibold mt-0.5"
                    style={{ color: "var(--accent-cpu)" }}
                  >
                    {formatPercent(inspectSummary.cpuPercent)}
                  </div>
                </div>
                <div className="p-2.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                  <div className="text-[10px] uppercase text-[var(--text-muted)]">
                    Memory (RSS)
                  </div>
                  <div
                    className="font-mono-num text-sm font-semibold mt-0.5"
                    style={{ color: "var(--accent-mem)" }}
                  >
                    {formatBytes(inspectSummary.memoryBytes)}
                  </div>
                </div>
                <div className="p-2.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                  <div className="text-[10px] uppercase text-[var(--text-muted)]">
                    Disk Rate (R / W)
                  </div>
                  <div className="font-mono-num text-[11px] font-medium text-[var(--text-primary)] mt-0.5">
                    {formatRate(inspectSummary.diskReadBytesPerSec)} /{" "}
                    {formatRate(inspectSummary.diskWriteBytesPerSec)}
                  </div>
                </div>
                <div className="p-2.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                  <div className="text-[10px] uppercase text-[var(--text-muted)]">
                    Run Time
                  </div>
                  <div className="font-mono-num text-[11px] font-medium text-[var(--text-primary)] mt-0.5">
                    {formatUptime(inspectSummary.runTimeSecs)}
                  </div>
                </div>
                {inspectSummary.user && (
                  <div className="col-span-2 p-2.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                    <div className="text-[10px] uppercase text-[var(--text-muted)]">
                      User Account
                    </div>
                    <div className="font-mono-num text-[11px] font-medium text-[var(--text-primary)] mt-0.5 break-all">
                      {inspectSummary.user}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Priority & Termination Controls */}
            {inspectSummary && (
              <div className="p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-3">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                      Scheduling Priority
                    </span>
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded border ${priorityBadgeClass(
                        inspectSummary.priority
                      )}`}
                    >
                      Current: {priorityLabel(inspectSummary.priority)}
                    </span>
                  </div>

                  {inspectSummary.priority === "realtime" ? (
                    <div className="text-[11px] text-amber-500">
                      Realtime priority is protected to prevent system input starvation.
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <select
                        aria-label="Process priority"
                        value={pendingPriority}
                        onChange={(e) =>
                          setPendingPriority(e.target.value as ProcessPriority)
                        }
                        disabled={actionBusy}
                        className="flex-1 h-8 px-2 rounded text-xs bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus-accent"
                      >
                        {SETTABLE_PRIORITIES.map((prio) => (
                          <option key={prio} value={prio}>
                            {priorityLabel(prio)}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={handleApplyPriority}
                        disabled={
                          actionBusy || pendingPriority === inspectSummary.priority
                        }
                        className="h-8 px-3 rounded text-xs font-medium btn-primary disabled:opacity-45 cursor-pointer"
                      >
                        Apply
                      </button>
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => requestTerminate(inspectSummary, false)}
                      className="flex-1 h-8 px-3 rounded text-xs font-medium inline-flex items-center justify-center gap-1.5 border border-amber-500/40 bg-amber-500/12 text-amber-500 hover:bg-amber-500/20 disabled:opacity-50 cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5" />
                      <span>End Task</span>
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => requestTerminate(inspectSummary, true)}
                      className="flex-1 h-8 px-3 rounded text-xs font-medium inline-flex items-center justify-center gap-1.5 border border-rose-500/40 bg-rose-500/12 text-rose-500 hover:bg-rose-500/20 disabled:opacity-50 cursor-pointer"
                    >
                      <Skull className="w-3.5 h-3.5" />
                      <span>Force Kill</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    {(() => {
                      const isSuspended = inspectSummary.status === "Suspended";
                      const childCount =
                        directChildrenCount.get(inspectSummary.pid) ?? 0;
                      return (
                        <>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() =>
                              void handleSetSuspended(
                                inspectSummary,
                                !isSuspended
                              )
                            }
                            className={`flex-1 h-8 px-3 rounded text-xs font-medium inline-flex items-center justify-center gap-1.5 border disabled:opacity-50 cursor-pointer ${
                              isSuspended
                                ? "border-emerald-500/40 bg-emerald-500/12 text-emerald-500 hover:bg-emerald-500/20"
                                : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                            }`}
                          >
                            {isSuspended ? (
                              <>
                                <Play className="w-3.5 h-3.5" />
                                <span>Resume</span>
                              </>
                            ) : (
                              <>
                                <Pause className="w-3.5 h-3.5" />
                                <span>Suspend</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() =>
                              requestTerminateTree(inspectSummary, true)
                            }
                            className="flex-1 h-8 px-3 rounded text-xs font-medium inline-flex items-center justify-center gap-1.5 border border-rose-500/35 bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 disabled:opacity-50 cursor-pointer"
                          >
                            <GitFork className="w-3.5 h-3.5" />
                            <span>
                              {childCount > 0
                                ? `Kill Tree (${childCount})`
                                : "Kill Tree"}
                            </span>
                          </button>
                        </>
                      );
                    })()}
                  </div>
                </div>
              </div>
            )}

            {/* Extended Inspection Details */}
            {detailsLoading && !activeDetails && (
              <div className="text-[var(--text-muted)]">
                Loading process metadata...
              </div>
            )}

            {activeDetails && (
              <div className="flex flex-col gap-3">
                {/* Affinity */}
                <div className="p-2.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                      <Cpu className="w-3.5 h-3.5 text-accent" />
                      <span>CPU Core Affinity Mask</span>
                    </div>
                    {hostInfo?.capabilities.canSetAffinity &&
                      activeDetails.affinityMask !== null && (
                        <button
                          type="button"
                          onClick={() => {
                            if (!editingAffinity) {
                              setPendingAffinityMask(
                                activeDetails.affinityMask ??
                                  defaultAllCoresMask(hostInfo.logicalCores)
                              );
                            }
                            setEditingAffinity((v) => !v);
                          }}
                          className="text-[11px] text-accent hover:underline cursor-pointer"
                        >
                          {editingAffinity ? "Cancel" : "Edit"}
                        </button>
                      )}
                  </div>

                  {!editingAffinity ? (
                    <div className="font-mono-num text-[11px] text-[var(--text-primary)]">
                      {formatAffinityMask(
                        activeDetails.affinityMask,
                        activeDetails.systemAffinityMask
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2 pt-1">
                      <CoreAffinityPicker
                        logicalCores={hostInfo?.logicalCores ?? 16}
                        value={pendingAffinityMask}
                        disabled={actionBusy}
                        onChange={setPendingAffinityMask}
                      />
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => void handleApplyAffinity()}
                        className="h-7 px-3 rounded text-xs font-medium btn-primary disabled:opacity-50 self-end cursor-pointer"
                      >
                        {actionBusy ? "Applying..." : "Apply Affinity"}
                      </button>
                    </div>
                  )}

                  {!hostInfo?.capabilities.canSetAffinity && (
                    <div className="text-[10px] text-[var(--text-muted)]">
                      Hard CPU core pinning is not exposed on this OS.
                    </div>
                  )}
                </div>

                {/* Executable Path */}
                {activeDetails.summary.exePath && (
                  <div>
                    <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] mb-1">
                      <span>Executable Path</span>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopyPath(activeDetails.summary.exePath!)
                        }
                        className="inline-flex items-center gap-1 text-accent hover:underline cursor-pointer"
                      >
                        {copiedPath ? (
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
                      {activeDetails.summary.exePath}
                    </div>
                  </div>
                )}

                {/* Working Dir */}
                {activeDetails.cwd && (
                  <div>
                    <div className="flex items-center gap-1 text-[11px] text-[var(--text-muted)] mb-1">
                      <FolderOpen className="w-3 h-3" />
                      <span>Working Directory</span>
                    </div>
                    <div className="p-2 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] font-mono-num text-[11px] text-[var(--text-secondary)] break-all">
                      {activeDetails.cwd}
                    </div>
                  </div>
                )}

                {/* Command Line */}
                {activeDetails.cmd.length > 0 && (
                  <div>
                    <div className="text-[11px] text-[var(--text-muted)] mb-1">
                      Command Line
                    </div>
                    <div className="p-2 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] font-mono-num text-[11px] text-[var(--text-secondary)] break-all max-h-24 overflow-y-auto">
                      {activeDetails.cmd.join(" ")}
                    </div>
                  </div>
                )}

                {/* Cumulative Stats */}
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className="p-2 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                    <div className="text-[var(--text-muted)]">Virtual Memory</div>
                    <div className="font-mono-num text-[var(--text-primary)] mt-0.5">
                      {formatBytes(activeDetails.virtualMemoryBytes)}
                    </div>
                  </div>
                  <div className="p-2 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                    <div className="text-[var(--text-muted)]">Total Disk R / W</div>
                    <div className="font-mono-num text-[var(--text-primary)] mt-0.5">
                      {formatBytes(activeDetails.totalReadBytes)} /{" "}
                      {formatBytes(activeDetails.totalWrittenBytes)}
                    </div>
                  </div>
                </div>

                {/* Child Processes */}
                {activeDetails.childPids.length > 0 && (
                  <div>
                    <div className="text-[11px] text-[var(--text-muted)] mb-1.5">
                      Child Processes ({activeDetails.childPids.length})
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {activeDetails.childPids.slice(0, 16).map((cpid) => {
                        const child = processByPid.get(cpid);
                        return (
                          <button
                            key={cpid}
                            type="button"
                            onClick={() => onSelectPid(cpid)}
                            className="px-2 py-1 rounded text-[11px] font-mono-num bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-accent hover:border-[var(--accent-primary-border)] cursor-pointer"
                          >
                            {cpid} {child ? `(${child.name})` : ""}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>
      )}

      <ProcessActionModal
        process={modalTarget?.process ?? null}
        force={modalTarget?.force ?? false}
        isTree={modalTarget?.tree ?? false}
        childCount={modalTarget?.childCount ?? 0}
        busy={actionBusy}
        onCancel={() => setModalTarget(null)}
        onConfirm={() => {
          if (modalTarget) {
            if (modalTarget.tree) {
              void executeTerminateTree(modalTarget.process, modalTarget.force);
            } else {
              void executeTerminate(modalTarget.process, modalTarget.force);
            }
          }
        }}
      />
    </div>
  );
}
