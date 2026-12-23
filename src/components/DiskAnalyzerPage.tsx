import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpLeft,
  CheckSquare,
  ChevronRight,
  Folder,
  FolderOpen,
  FolderSearch,
  File as FileIcon,
  HardDrive,
  Lock,
  Play,
  Plus,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  X,
  Pencil,
} from "lucide-react";
import type {
  CleanupDryRunResult,
  CleanupExecutionResult,
  CleanupPreset,
  CleanupRule,
  DevArtifactsScanResult,
  DiskScanProgress,
  DiskSubtreeResponse,
  DiskTreeNode,
  FileLockLookupResult,
  StructuredAppError,
  VolumeInfo,
} from "../types/models";
import {
  formatBytes,
  formatPercent,
  formatRelativeAge,
  parseAppError,
} from "../lib/format";
import {
  cancelDiskScan,
  deleteCleanupRule,
  executeCleanupRule,
  findFileLocks,
  getCleanupPresets,
  getDiskScanProgress,
  getDiskSubtree,
  pickDirectory,
  previewCleanupRule,
  revealInFileManager,
  saveCleanupRule,
  scanDevArtifacts,
  startDiskScan,
  terminateProcess,
  toggleCleanupRule,
  trashDiskItem,
} from "../lib/tauri";
import { Treemap } from "./Treemap";
import { AppIcon } from "./AppIcon";

type DiskSubTab = "treemap" | "cleanup";
type ListSortKey = "name" | "size" | "items";

interface DiskAnalyzerPageProps {
  volumes: VolumeInfo[];
  rules: CleanupRule[];
  onRefreshConfig: () => Promise<void>;
  onInspectProcess?: (pid: number) => void;
  onNotify: (kind: "success" | "error", title: string, detail?: string) => void;
}

const EMPTY_RULE_FORM: CleanupRule = {
  id: "",
  name: "",
  enabled: true,
  targetPath: "",
  recursive: true,
  extensions: [],
  minAgeDays: 7,
  minSizeBytes: null,
  useTrash: true,
  skipLocked: true,
  createdAt: 0,
  updatedAt: 0,
};

const PROTECTED_DISK_NAMES = new Set([
  "$recycle.bin",
  "system volume information",
  "pagefile.sys",
  "hiberfil.sys",
  "swapfile.sys",
]);

const PROTECTED_ROOT_DIRS = new Set([
  "windows",
  "program files",
  "program files (x86)",
  "users",
  "recovery",
  "boot",
]);

function isProtectedDiskItem(node: DiskTreeNode): boolean {
  const nameLower = node.name.trim().toLowerCase();
  if (PROTECTED_DISK_NAMES.has(nameLower)) {
    return true;
  }
  const normalized = node.path.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
  if (/^[a-z]:$/.test(normalized)) {
    return true;
  }
  const parts = normalized.split("\\").filter(Boolean);
  if (parts.length === 2 && /^[a-z]:$/.test(parts[0]) && PROTECTED_ROOT_DIRS.has(parts[1])) {
    return true;
  }
  return false;
}

export function DiskAnalyzerPage({
  volumes,
  rules,
  onRefreshConfig,
  onInspectProcess,
  onNotify,
}: DiskAnalyzerPageProps) {
  const [subTab, setSubTab] = useState<DiskSubTab>("treemap");

  // Treemap / Scanner state
  const [scanInput, setScanInput] = useState<string>(
    () => volumes[0]?.mountPoint ?? ""
  );
  const [scanProgress, setScanProgress] = useState<DiskScanProgress | null>(null);
  const [subtree, setSubtree] = useState<DiskSubtreeResponse | null>(null);
  const [selectedNode, setSelectedNode] = useState<DiskTreeNode | null>(null);
  const [scanError, setScanError] = useState<StructuredAppError | null>(null);
  const [listSortKey, setListSortKey] = useState<ListSortKey>("size");
  const [listSortDir, setListSortDir] = useState<"asc" | "desc">("desc");
  const [trashTarget, setTrashTarget] = useState<DiskTreeNode | null>(null);
  const [trashBusy, setTrashBusy] = useState(false);

  const pollTimerRef = useRef<number | null>(null);

  // Rule Editor state
  const [editingRule, setEditingRule] = useState<CleanupRule | null>(null);
  const [extText, setExtText] = useState("");
  const [minSizeMbText, setMinSizeMbText] = useState("");
  const [minAgeText, setMinAgeText] = useState("");
  const [ruleSaving, setRuleSaving] = useState(false);
  const [ruleFormError, setRuleFormError] = useState<string | null>(null);

  // Dry-Run Preview & Execution state
  const [previewBusyId, setPreviewBusyId] = useState<string | null>(null);
  const [dryRun, setDryRun] = useState<CleanupDryRunResult | null>(null);
  const [dryRunRule, setDryRunRule] = useState<CleanupRule | null>(null);
  const [selectedMatchPaths, setSelectedMatchPaths] = useState<Set<string>>(new Set());
  const [execBusy, setExecBusy] = useState(false);
  const [execResult, setExecResult] = useState<CleanupExecutionResult | null>(null);

  // v0.5.0: One-Click Presets, Dev Artifacts Finder & File Lock Lookup
  const [presets, setPresets] = useState<CleanupPreset[]>([]);
  const [presetBusyId, setPresetBusyId] = useState<string | null>(null);
  const [devRootInput, setDevRootInput] = useState<string>(
    () => volumes[0]?.mountPoint ?? ""
  );
  const [devScanning, setDevScanning] = useState(false);
  const [devResult, setDevResult] = useState<DevArtifactsScanResult | null>(null);
  const [devError, setDevError] = useState<string | null>(null);
  const [selectedDevPaths, setSelectedDevPaths] = useState<Set<string>>(new Set());
  const [confirmDevTrash, setConfirmDevTrash] = useState(false);
  const [devTrashBusy, setDevTrashBusy] = useState(false);

  const [lockModalOpen, setLockModalOpen] = useState(false);
  const [lockPath, setLockPath] = useState("");
  const [lockBusy, setLockBusy] = useState(false);
  const [lockResult, setLockResult] = useState<FileLockLookupResult | null>(null);
  const [lockError, setLockError] = useState<string | null>(null);
  const [lockKillingPid, setLockKillingPid] = useState<number | null>(null);

  useEffect(() => {
    void getCleanupPresets()
      .then(setPresets)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!scanInput && volumes.length > 0) {
      setScanInput(volumes[0].mountPoint);
    }
  }, [volumes, scanInput]);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current !== null) {
        window.clearInterval(pollTimerRef.current);
      }
    };
  }, []);

  const loadSubtree = useCallback(
    async (scanId: string, targetPath: string | null) => {
      try {
        const res = await getDiskSubtree(scanId, targetPath, 2, 60);
        setSubtree(res);
        setSelectedNode(null);
      } catch (err) {
        const parsed = parseAppError(err);
        setScanError(parsed);
      }
    },
    []
  );

  const handleStartScan = async (explicitPath?: string) => {
    const pathToScan = (explicitPath ?? scanInput).trim();
    if (!pathToScan) {
      setScanError({ code: "INVALID_INPUT", message: "Choose a drive or folder to scan." });
      return;
    }
    if (explicitPath) setScanInput(explicitPath);

    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }

    setScanError(null);
    setSubtree(null);
    setSelectedNode(null);

    try {
      const initial = await startDiskScan(pathToScan);
      setScanProgress(initial);

      pollTimerRef.current = window.setInterval(async () => {
        try {
          const prog = await getDiskScanProgress(initial.scanId);
          setScanProgress(prog);
          if (prog.state !== "running") {
            if (pollTimerRef.current !== null) {
              window.clearInterval(pollTimerRef.current);
              pollTimerRef.current = null;
            }
            if (prog.state === "completed") {
              await loadSubtree(prog.scanId, null);
            } else if (prog.state === "failed" && prog.errorMessage) {
              setScanError({ code: "SCAN_FAILED", message: prog.errorMessage });
            }
          }
        } catch (err) {
          if (pollTimerRef.current !== null) {
            window.clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
          }
          setScanError(parseAppError(err));
        }
      }, 200);
    } catch (err) {
      setScanError(parseAppError(err));
    }
  };

  const handleCancelScan = async () => {
    if (!scanProgress || scanProgress.state !== "running") return;
    try {
      const prog = await cancelDiskScan(scanProgress.scanId);
      setScanProgress(prog);
    } catch (err) {
      setScanError(parseAppError(err));
    }
  };

  const handleBrowseScanPath = async () => {
    try {
      const chosen = await pickDirectory(scanInput || undefined);
      if (chosen) {
        setScanInput(chosen);
      }
    } catch (err) {
      onNotify("error", "Folder picker failed", parseAppError(err).message);
    }
  };

  const handleReveal = async (path: string) => {
    try {
      await revealInFileManager(path);
      onNotify("success", "Opened in File Manager", path);
    } catch (err) {
      onNotify("error", "Could not open location", parseAppError(err).message);
    }
  };

  const handleConfirmTrash = async () => {
    if (!trashTarget) return;
    setTrashBusy(true);
    try {
      await trashDiskItem(subtree?.scanId ?? null, trashTarget.path);
      onNotify("success", "Moved to Recycle Bin / Trash", trashTarget.name);
      if (subtree) {
        await loadSubtree(subtree.scanId, subtree.currentPath);
        void getDiskScanProgress(subtree.scanId)
          .then(setScanProgress)
          .catch(() => {});
      }
      setTrashTarget(null);
    } catch (err) {
      const parsed = parseAppError(err);
      setScanError(parsed);
      onNotify("error", `Could not trash ${trashTarget.name}`, parsed.message);
    } finally {
      setTrashBusy(false);
    }
  };

  const sortedChildren = useMemo(() => {
    if (!subtree) return [];
    const list = subtree.node.children.slice();
    list.sort((a, b) => {
      let cmp = 0;
      if (listSortKey === "name") {
        cmp = a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
      } else if (listSortKey === "size") {
        cmp = a.sizeBytes - b.sizeBytes;
      } else {
        cmp = a.fileCount - b.fileCount;
      }
      if (cmp === 0) cmp = b.sizeBytes - a.sizeBytes;
      return listSortDir === "asc" ? cmp : -cmp;
    });
    return list;
  }, [subtree, listSortKey, listSortDir]);

  const toggleListSort = (key: ListSortKey) => {
    if (listSortKey === key) {
      setListSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setListSortKey(key);
      setListSortDir(key === "name" ? "asc" : "desc");
    }
  };

  // Cleanup Rule CRUD Handlers
  const openRuleEditor = (rule?: Partial<CleanupRule>) => {
    const base: CleanupRule = {
      ...EMPTY_RULE_FORM,
      targetPath:
        rule?.targetPath ??
        subtree?.currentPath ??
        volumes[0]?.mountPoint ??
        "",
      ...rule,
    };
    setEditingRule(base);
    setExtText(base.extensions.join(", "));
    setMinSizeMbText(
      base.minSizeBytes ? String(Math.round(base.minSizeBytes / (1024 * 1024))) : ""
    );
    setMinAgeText(base.minAgeDays !== null ? String(base.minAgeDays) : "");
    setRuleFormError(null);
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRule) return;
    setRuleSaving(true);
    setRuleFormError(null);

    const parsedExts = extText
      .split(/[,\s]+/)
      .map((s) => s.trim().replace(/^\./, "").toLowerCase())
      .filter(Boolean);

    const ageNum = minAgeText.trim() ? Number(minAgeText) : null;
    if (ageNum !== null && (!Number.isFinite(ageNum) || ageNum < 0)) {
      setRuleFormError("Minimum file age must be a non-negative number of days.");
      setRuleSaving(false);
      return;
    }

    const sizeMb = minSizeMbText.trim() ? Number(minSizeMbText) : null;
    if (sizeMb !== null && (!Number.isFinite(sizeMb) || sizeMb < 0)) {
      setRuleFormError("Minimum file size must be a non-negative number (MB).");
      setRuleSaving(false);
      return;
    }

    try {
      await saveCleanupRule({
        ...editingRule,
        extensions: parsedExts,
        minAgeDays: ageNum !== null ? Math.floor(ageNum) : null,
        minSizeBytes: sizeMb !== null ? Math.floor(sizeMb * 1024 * 1024) : null,
      });
      await onRefreshConfig();
      onNotify("success", "Cleanup rule saved", editingRule.name);
      setEditingRule(null);
    } catch (err) {
      setRuleFormError(parseAppError(err).message);
    } finally {
      setRuleSaving(false);
    }
  };

  const handleDeleteRule = async (rule: CleanupRule) => {
    try {
      await deleteCleanupRule(rule.id);
      await onRefreshConfig();
      onNotify("success", "Cleanup rule deleted", rule.name);
    } catch (err) {
      onNotify("error", "Failed to delete rule", parseAppError(err).message);
    }
  };

  const handleToggleRule = async (rule: CleanupRule) => {
    try {
      await toggleCleanupRule(rule.id, !rule.enabled);
      await onRefreshConfig();
    } catch (err) {
      onNotify("error", "Failed to update rule", parseAppError(err).message);
    }
  };

  const handleRunDryRun = async (rule: CleanupRule) => {
    setPreviewBusyId(rule.id);
    setExecResult(null);
    try {
      const res = await previewCleanupRule(rule.id);
      setDryRunRule(rule);
      setDryRun(res);
      setSelectedMatchPaths(new Set(res.matches.map((m) => m.path)));
    } catch (err) {
      const parsed = parseAppError(err);
      onNotify("error", `Dry-run failed for ${rule.name}`, parsed.message);
    } finally {
      setPreviewBusyId(null);
    }
  };

  const handleExecuteCleanup = async () => {
    if (!dryRun || !dryRunRule || selectedMatchPaths.size === 0) return;
    setExecBusy(true);
    try {
      const selectedList =
        selectedMatchPaths.size === dryRun.matches.length && !dryRun.truncated
          ? undefined
          : Array.from(selectedMatchPaths);
      const res = await executeCleanupRule(
        dryRun.ruleId,
        dryRun.dryRunToken,
        selectedList
      );
      setExecResult(res);
      onNotify(
        "success",
        `Cleanup finished (${res.deletedCount} removed)`,
        `Reclaimed ${formatBytes(res.reclaimedBytes)}${
          res.skippedLockedCount > 0
            ? ` • ${res.skippedLockedCount} locked/skipped`
            : ""
        }`
      );
      if (subtree) {
        await loadSubtree(subtree.scanId, subtree.currentPath);
        void getDiskScanProgress(subtree.scanId)
          .then(setScanProgress)
          .catch(() => {});
      }
    } catch (err) {
      onNotify("error", "Cleanup execution failed", parseAppError(err).message);
    } finally {
      setExecBusy(false);
    }
  };

  // v0.5.0: One-Click Presets, Dev Artifacts & File Lock Lookup Handlers
  const handleApplyPresetAndPreview = async (preset: CleanupPreset) => {
    setPresetBusyId(preset.id);
    try {
      const existing = rules.find(
        (r) =>
          r.name.trim().toLowerCase() === preset.name.trim().toLowerCase() ||
          r.targetPath.trim().toLowerCase() === preset.targetPath.trim().toLowerCase() &&
            r.extensions.join(",") === preset.extensions.join(",")
      );
      let rule = existing;
      if (!rule) {
        rule = await saveCleanupRule({
          id: "",
          name: preset.name,
          enabled: true,
          targetPath: preset.targetPath,
          recursive: preset.recursive,
          extensions: preset.extensions,
          minAgeDays: preset.minAgeDays,
          minSizeBytes: preset.minSizeBytes,
          useTrash: true,
          skipLocked: preset.skipLocked,
          createdAt: 0,
          updatedAt: 0,
        });
        await onRefreshConfig();
        onNotify("success", "Preset rule created", preset.name);
      }
      await handleRunDryRun(rule);
    } catch (err) {
      onNotify(
        "error",
        `Preset failed: ${preset.name}`,
        parseAppError(err).message
      );
    } finally {
      setPresetBusyId(null);
    }
  };

  const handleBrowseDevRoot = async () => {
    try {
      const chosen = await pickDirectory(devRootInput || undefined);
      if (chosen) setDevRootInput(chosen);
    } catch (err) {
      onNotify("error", "Folder picker failed", parseAppError(err).message);
    }
  };

  const handleScanDevArtifacts = async () => {
    const root = devRootInput.trim();
    if (!root) return;
    setDevScanning(true);
    setDevError(null);
    setSelectedDevPaths(new Set());
    try {
      const res = await scanDevArtifacts(root);
      setDevResult(res);
    } catch (err) {
      setDevError(parseAppError(err).message);
    } finally {
      setDevScanning(false);
    }
  };

  const selectedDevBytes = useMemo(() => {
    if (!devResult) return 0;
    return devResult.entries
      .filter((e) => selectedDevPaths.has(e.path))
      .reduce((acc, e) => acc + e.sizeBytes, 0);
  }, [devResult, selectedDevPaths]);

  const handleTrashSelectedDevArtifacts = async () => {
    if (selectedDevPaths.size === 0) return;
    setDevTrashBusy(true);
    let moved = 0;
    let failed = 0;
    let firstErr: string | null = null;
    for (const p of Array.from(selectedDevPaths)) {
      try {
        await trashDiskItem(null, p);
        moved += 1;
      } catch (err) {
        failed += 1;
        if (!firstErr) firstErr = parseAppError(err).message;
      }
    }
    setDevTrashBusy(false);
    setConfirmDevTrash(false);
    if (moved > 0) {
      onNotify(
        failed > 0 ? "error" : "success",
        `Moved ${moved} artifact folder(s) to Trash`,
        failed > 0 ? `${failed} failed: ${firstErr ?? ""}` : undefined
      );
      if (devResult) {
        const remaining = devResult.entries.filter(
          (e) => !selectedDevPaths.has(e.path)
        );
        setDevResult({
          ...devResult,
          entries: remaining,
          totalBytes: remaining.reduce((sum, e) => sum + e.sizeBytes, 0),
        });
      }
      setSelectedDevPaths(new Set());
    } else if (failed > 0) {
      onNotify("error", "Could not trash selected artifacts", firstErr ?? undefined);
    }
  };

  const handleCheckFileLocks = async (targetPath: string) => {
    const clean = targetPath.trim();
    if (!clean) return;
    setLockBusy(true);
    setLockError(null);
    setLockResult(null);
    try {
      const res = await findFileLocks(clean);
      setLockResult(res);
    } catch (err) {
      setLockError(parseAppError(err).message);
    } finally {
      setLockBusy(false);
    }
  };

  const openFileLockLookup = (initialPath: string) => {
    setLockPath(initialPath);
    setLockResult(null);
    setLockError(null);
    setLockModalOpen(true);
    if (initialPath.trim()) {
      void handleCheckFileLocks(initialPath);
    }
  };

  const handleBrowseLockPath = async () => {
    try {
      const chosen = await pickDirectory(lockPath || undefined);
      if (chosen) setLockPath(chosen);
    } catch (err) {
      onNotify("error", "Picker failed", parseAppError(err).message);
    }
  };

  const handleKillLockHolder = async (pid: number, name: string) => {
    setLockKillingPid(pid);
    try {
      const res = await terminateProcess(pid, false);
      onNotify("success", `${name} (PID ${pid})`, res.message);
      if (lockPath.trim()) {
        await handleCheckFileLocks(lockPath);
      }
    } catch (err) {
      onNotify(
        "error",
        `Cannot end ${name} (PID ${pid})`,
        parseAppError(err).message
      );
    } finally {
      setLockKillingPid(null);
    }
  };

  const isScanning = scanProgress?.state === "running";
  const parentTotalBytes = Math.max(1, subtree?.node.sizeBytes ?? 1);

  return (
    <div className="p-5 flex flex-col gap-4 w-full">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setSubTab("treemap")}
            className={`h-8 px-3 rounded inline-flex items-center gap-2 font-medium transition-colors cursor-pointer ${
              subTab === "treemap"
                ? "bg-[var(--bg-selected)] text-[var(--text-primary)]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <HardDrive className="w-3.5 h-3.5 text-sky-400" />
            <span>Space Treemap</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab("cleanup")}
            className={`h-8 px-3 rounded inline-flex items-center gap-2 font-medium transition-colors cursor-pointer ${
              subTab === "cleanup"
                ? "bg-[var(--bg-selected)] text-[var(--text-primary)]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>Rule-Based Cleanup</span>
            <span className="text-[10px] font-mono-num px-1.5 py-0.5 rounded bg-slate-500/15 text-[var(--text-muted)]">
              {rules.length}
            </span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span className="text-[11px] text-[var(--text-muted)]">
            Safe deletions move items to the OS Recycle Bin / Trash by default.
          </span>
          <button
            type="button"
            onClick={() => openFileLockLookup(selectedNode?.path ?? "")}
            className="h-7 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[var(--border-strong)] cursor-pointer shrink-0"
          >
            <Lock className="w-3.5 h-3.5 text-accent" />
            <span>File Lock Lookup</span>
          </button>
        </div>
      </div>

      {/* ================================================================= */}
      {/* TAB 1: SPACE TREEMAP                                              */}
      {/* ================================================================= */}
      {subTab === "treemap" && (
        <div className="flex flex-col gap-4">
          {/* Volume & Directory Picker */}
          <section className="surface-card rounded-lg p-4 flex flex-col gap-3">
            {volumes.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-medium text-[var(--text-muted)] mr-1">
                  Drives:
                </span>
                {volumes.map((v) => (
                  <button
                    key={v.mountPoint}
                    type="button"
                    disabled={isScanning}
                    onClick={() => void handleStartScan(v.mountPoint)}
                    className={`px-2.5 py-1.5 rounded-md border text-xs inline-flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50 ${
                      scanInput === v.mountPoint
                        ? "bg-[var(--bg-selected)] border-sky-500/40 text-[var(--text-primary)]"
                        : "bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <HardDrive className="w-3.5 h-3.5 text-amber-400" />
                    <span className="font-medium">{v.mountPoint}</span>
                    <span className="font-mono-num text-[11px] text-[var(--text-muted)]">
                      {formatBytes(v.usedBytes)} / {formatBytes(v.totalBytes)}
                    </span>
                  </button>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[240px]">
                <FolderSearch className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={scanInput}
                  onChange={(e) => setScanInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !isScanning) {
                      void handleStartScan();
                    }
                  }}
                  placeholder="Enter drive or folder path (e.g. C:\Users\...)"
                  aria-label="Scan directory path"
                  className="w-full h-9 pl-9 pr-3 rounded-md text-xs font-mono-num bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus-accent"
                />
              </div>

              <button
                type="button"
                disabled={isScanning}
                onClick={() => void handleBrowseScanPath()}
                className="h-9 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50 cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span>Browse...</span>
              </button>

              {isScanning ? (
                <button
                  type="button"
                  onClick={() => void handleCancelScan()}
                  className="h-9 px-4 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 bg-rose-600 hover:bg-rose-500 text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Cancel Scan</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleStartScan()}
                  className="h-9 px-4 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 btn-primary cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Scan Space</span>
                </button>
              )}
            </div>

            {scanProgress && (
              <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-3 font-mono-num">
                  <span
                    className={`font-sans font-medium px-2 py-0.5 rounded text-[11px] border ${
                      scanProgress.state === "running"
                        ? "bg-sky-500/15 text-sky-400 border-sky-500/30"
                        : scanProgress.state === "completed"
                          ? "bg-emerald-500/15 text-emerald-500 border-emerald-500/30"
                          : scanProgress.state === "cancelled"
                            ? "bg-amber-500/15 text-amber-500 border-amber-500/30"
                            : "bg-rose-500/15 text-rose-500 border-rose-500/30"
                    }`}
                  >
                    {scanProgress.state.toUpperCase()}
                  </span>
                  <span className="text-[var(--text-primary)]">
                    {formatBytes(scanProgress.scannedBytes)}
                  </span>
                  <span className="text-[var(--text-secondary)]">
                    {scanProgress.scannedFiles.toLocaleString()} files •{" "}
                    {scanProgress.scannedDirs.toLocaleString()} folders
                  </span>
                  <span className="text-[var(--text-muted)]">
                    {(scanProgress.elapsedMs / 1000).toFixed(2)}s
                  </span>
                  {scanProgress.errorCount > 0 && (
                    <span className="text-amber-500">
                      {scanProgress.errorCount} inaccessible skipped
                    </span>
                  )}
                </div>

                {scanProgress.state === "running" && scanProgress.currentPath && (
                  <div className="text-[11px] font-mono-num text-[var(--text-muted)] truncate max-w-md">
                    {scanProgress.currentPath}
                  </div>
                )}
              </div>
            )}

            {scanError && (
              <div className="p-3 rounded-md bg-rose-500/12 border border-rose-500/35 text-xs text-[var(--text-primary)] flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                <div>
                  <div className="font-medium text-rose-500">{scanError.message}</div>
                  {scanError.hint && (
                    <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                      {scanError.hint}
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Interactive Treemap + Breakdown Table */}
          {subtree ? (
            <section className="surface-card rounded-lg p-4 flex flex-col gap-3">
              {/* Breadcrumbs + Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1 text-xs min-w-0">
                  {subtree.breadcrumbs.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        const parentCrumb =
                          subtree.breadcrumbs[subtree.breadcrumbs.length - 2];
                        void loadSubtree(subtree.scanId, parentCrumb.path);
                      }}
                      className="h-7 px-2 mr-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ArrowUpLeft className="w-3.5 h-3.5" />
                      <span>Up</span>
                    </button>
                  )}
                  {subtree.breadcrumbs.map((bc, idx) => {
                    const isLast = idx === subtree.breadcrumbs.length - 1;
                    return (
                      <div key={bc.path} className="flex items-center gap-1">
                        {idx > 0 && (
                          <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                        )}
                        <button
                          type="button"
                          disabled={isLast}
                          onClick={() => void loadSubtree(subtree.scanId, bc.path)}
                          className={`px-2 py-1 rounded text-xs truncate max-w-[200px] ${
                            isLast
                              ? "font-semibold text-[var(--text-primary)] bg-[var(--bg-elevated)]"
                              : "text-sky-400 hover:bg-[var(--bg-hover)] cursor-pointer"
                          }`}
                        >
                          {bc.name}
                        </button>
                      </div>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2 shrink-0 text-xs">
                  <span className="font-mono-num text-[var(--text-secondary)]">
                    Total: <strong className="text-[var(--text-primary)]">{formatBytes(subtree.node.sizeBytes)}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleReveal(subtree.currentPath)}
                    className="h-7 px-2.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>Open Folder</span>
                  </button>
                </div>
              </div>

              {/* Legend */}
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-muted)]">
                {[
                  { label: "Folders", color: "#0284c7" },
                  { label: "Media", color: "#0d9488" },
                  { label: "Temp / Logs", color: "#d97706" },
                  { label: "Archives", color: "#ea580c" },
                  { label: "Binaries", color: "#059669" },
                  { label: "Other Files", color: "#3b82f6" },
                ].map((item) => (
                  <span key={item.label} className="inline-flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-sm inline-block"
                      style={{ backgroundColor: item.color }}
                    />
                    <span>{item.label}</span>
                  </span>
                ))}
              </div>

              <Treemap
                parentNode={subtree.node}
                selectedPath={selectedNode?.path ?? null}
                onSelectNode={(node) => setSelectedNode(node)}
                onZoomFolder={(path) => void loadSubtree(subtree.scanId, path)}
              />

              {/* Selected item inspection bar */}
              {selectedNode && !selectedNode.isAggregated && (
                <div className="px-3 py-2.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-[var(--text-primary)] truncate">
                      {selectedNode.name}{" "}
                      <span className="font-mono-num text-[var(--text-secondary)] ml-1">
                        ({formatBytes(selectedNode.sizeBytes)})
                      </span>
                    </div>
                    <div className="font-mono-num text-[11px] text-[var(--text-muted)] truncate">
                      {selectedNode.path}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {selectedNode.isDir && (
                      <button
                        type="button"
                        onClick={() => void loadSubtree(subtree.scanId, selectedNode.path)}
                        className="h-7 px-2.5 rounded btn-primary font-medium cursor-pointer"
                      >
                        Zoom In
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleReveal(selectedNode.path)}
                      className="h-7 px-2.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>Reveal</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openFileLockLookup(selectedNode.path)}
                      className="h-7 px-2.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>Check Locks</span>
                    </button>
                    {!isProtectedDiskItem(selectedNode) && (
                      <button
                        type="button"
                        onClick={() => setTrashTarget(selectedNode)}
                        className="h-7 px-2.5 rounded bg-rose-500/15 border border-rose-500/35 text-rose-500 hover:bg-rose-500/25 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Trash</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Breakdown List Table */}
              <div className="rounded-md border border-[var(--border-subtle)] overflow-hidden">
                <div className="grid grid-cols-[minmax(200px,2fr)_110px_140px_90px_110px] items-center px-3 h-8 bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                  <button
                    type="button"
                    onClick={() => toggleListSort("name")}
                    className="text-left hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    Name{" "}
                    {listSortKey === "name" &&
                      (listSortDir === "asc" ? (
                        <ArrowUp className="w-3 h-3 inline text-sky-400" />
                      ) : (
                        <ArrowDown className="w-3 h-3 inline text-sky-400" />
                      ))}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleListSort("size")}
                    className="text-right pr-2 hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    Size{" "}
                    {listSortKey === "size" &&
                      (listSortDir === "asc" ? (
                        <ArrowUp className="w-3 h-3 inline text-sky-400" />
                      ) : (
                        <ArrowDown className="w-3 h-3 inline text-sky-400" />
                      ))}
                  </button>
                  <div className="pl-2">% of Folder</div>
                  <button
                    type="button"
                    onClick={() => toggleListSort("items")}
                    className="text-right pr-2 hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    Files
                  </button>
                  <div className="text-right">Actions</div>
                </div>

                <div className="max-h-72 overflow-y-auto divide-y divide-[var(--border-subtle)]">
                  {sortedChildren.map((child) => {
                    const pct = (child.sizeBytes / parentTotalBytes) * 100;
                    const isSelected = selectedNode?.path === child.path;
                    return (
                      <div
                        key={child.path}
                        onClick={() => setSelectedNode(child)}
                        onDoubleClick={() => {
                          if (child.isDir && !child.isAggregated) {
                            void loadSubtree(subtree.scanId, child.path);
                          }
                        }}
                        className={`grid grid-cols-[minmax(200px,2fr)_110px_140px_90px_110px] items-center px-3 h-9 text-xs cursor-pointer ${
                          isSelected
                            ? "bg-[var(--bg-selected)]"
                            : "hover:bg-[var(--bg-hover)]"
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0 pr-2">
                          {child.isDir ? (
                            <Folder className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                          ) : (
                            <FileIcon className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                          )}
                          <span className="truncate font-medium text-[var(--text-primary)]">
                            {child.name}
                          </span>
                          {child.isDir && !child.isAggregated && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void loadSubtree(subtree.scanId, child.path);
                              }}
                              className="text-[10px] text-sky-400 hover:underline shrink-0 cursor-pointer"
                            >
                              Zoom
                            </button>
                          )}
                        </div>

                        <div className="text-right font-mono-num text-[var(--text-primary)] pr-2">
                          {formatBytes(child.sizeBytes)}
                        </div>

                        <div className="pl-2 flex items-center gap-2">
                          <div className="flex-1 h-1.5 rounded-full bg-slate-500/20 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-sky-500"
                              style={{ width: `${Math.min(100, pct)}%` }}
                            />
                          </div>
                          <span className="font-mono-num text-[11px] text-[var(--text-secondary)] w-11 text-right">
                            {formatPercent(pct, 1)}
                          </span>
                        </div>

                        <div className="text-right font-mono-num text-[var(--text-secondary)] pr-2">
                          {child.fileCount.toLocaleString()}
                        </div>

                        <div className="flex items-center justify-end gap-1">
                          {!child.isAggregated && (
                            <>
                              <button
                                type="button"
                                title="Check which processes lock this item"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openFileLockLookup(child.path);
                                }}
                                className="w-6 h-6 rounded inline-flex items-center justify-center text-[var(--text-muted)] hover:text-accent hover:bg-[var(--bg-hover)] cursor-pointer"
                              >
                                <Lock className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                title="Reveal in File Manager"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleReveal(child.path);
                                }}
                                className="w-6 h-6 rounded inline-flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                              >
                                <FolderOpen className="w-3.5 h-3.5" />
                              </button>
                              {!isProtectedDiskItem(child) && (
                                <button
                                  type="button"
                                  title="Move to Trash / Recycle Bin"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setTrashTarget(child);
                                  }}
                                  className="w-6 h-6 rounded inline-flex items-center justify-center text-[var(--text-muted)] hover:text-rose-500 hover:bg-rose-500/15 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
          ) : (
            !isScanning && (
              <div className="surface-card rounded-lg p-8 text-center text-xs text-[var(--text-muted)]">
                Select a drive above or browse to a folder and click{" "}
                <strong className="text-[var(--text-primary)]">Scan Space</strong>{" "}
                to inspect disk usage with an interactive treemap.
              </div>
            )
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: RULE-BASED CLEANUP                                         */}
      {/* ================================================================= */}
      {subTab === "cleanup" && (
        <div className="flex flex-col gap-4">
          {/* One-Click Safe Cleanup Presets */}
          {presets.length > 0 && (
            <section className="surface-card rounded-lg p-4 flex flex-col gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  One-Click Safe Cleanup Presets
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Adds a safe Recycle Bin rule and immediately opens a mandatory Dry-Run Preview.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-2.5">
                {presets.map((preset) => (
                  <div
                    key={preset.id}
                    className="p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col justify-between gap-2.5 min-w-0 overflow-hidden"
                  >
                    <div className="flex flex-col gap-1 min-w-0">
                      <div className="flex items-center justify-between gap-1.5 min-w-0">
                        <span
                          className="text-xs font-semibold text-[var(--text-primary)] truncate"
                          title={preset.name}
                        >
                          {preset.name}
                        </span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-muted)] shrink-0">
                          {preset.category}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                        {preset.description}
                      </p>
                      <div className="font-mono-num text-[10px] text-[var(--text-secondary)] truncate" title={preset.targetPath}>
                        {preset.targetPath}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!preset.exists || presetBusyId === preset.id}
                      onClick={() => void handleApplyPresetAndPreview(preset)}
                      className="h-7 px-2.5 rounded text-[11px] font-semibold btn-primary disabled:opacity-45 cursor-pointer inline-flex items-center justify-center gap-1.5"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>
                        {!preset.exists
                          ? "Not Found"
                          : presetBusyId === preset.id
                            ? "Previewing..."
                            : "Add & Preview"}
                      </span>
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Dev Build Artifacts Finder */}
          <section className="surface-card rounded-lg p-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Dev Build Artifacts Finder
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Scans project trees for regenerable <span className="font-mono-num">node_modules</span>, Rust <span className="font-mono-num">target</span>, <span className="font-mono-num">.next</span>, <span className="font-mono-num">dist</span>, and Python caches.
                </p>
              </div>
              {devResult && devResult.entries.length > 0 && (
                <button
                  type="button"
                  disabled={selectedDevPaths.size === 0 || devTrashBusy}
                  onClick={() => setConfirmDevTrash(true)}
                  className="h-8 px-3 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 bg-amber-600 hover:bg-amber-500 text-white disabled:opacity-45 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>
                    Move Selected to Trash ({selectedDevPaths.size} •{" "}
                    {formatBytes(selectedDevBytes)})
                  </span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={devRootInput}
                onChange={(e) => setDevRootInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleScanDevArtifacts();
                  }
                }}
                placeholder="Select projects root folder (e.g. C:\Users\You\Projects)"
                className="flex-1 min-w-[220px] h-8 px-2.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] font-mono-num text-xs text-[var(--text-primary)] focus-accent"
              />
              <button
                type="button"
                onClick={() => void handleBrowseDevRoot()}
                className="h-8 px-3 rounded-md text-xs bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
              >
                Browse
              </button>
              <button
                type="button"
                disabled={devScanning || !devRootInput.trim()}
                onClick={() => void handleScanDevArtifacts()}
                className="h-8 px-3.5 rounded-md text-xs font-semibold btn-primary disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <FolderSearch className="w-3.5 h-3.5" />
                <span>{devScanning ? "Scanning..." : "Scan Dev Artifacts"}</span>
              </button>
            </div>

            {devError && (
              <div className="p-2.5 rounded bg-rose-500/12 border border-rose-500/35 text-rose-500 text-xs">
                {devError}
              </div>
            )}

            {devResult && (
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                  <span>
                    Scanned <strong className="font-mono-num text-[var(--text-primary)]">{devResult.scannedDirs.toLocaleString()}</strong> folders • Found{" "}
                    <strong className="font-mono-num text-[var(--text-primary)]">{devResult.entries.length}</strong> artifact folders totaling{" "}
                    <strong className="font-mono-num text-amber-500">{formatBytes(devResult.totalBytes)}</strong>
                  </span>
                  {devResult.entries.length > 0 && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedDevPaths(
                            new Set(devResult.entries.map((entry) => entry.path))
                          )
                        }
                        className="text-accent hover:underline cursor-pointer"
                      >
                        Select All
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedDevPaths(new Set())}
                        className="text-[var(--text-secondary)] hover:underline cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                  )}
                </div>

                {devResult.entries.length === 0 ? (
                  <div className="p-3 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
                    No matching build artifact folders found under this directory.
                  </div>
                ) : (
                  <div className="rounded border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] max-h-60 overflow-y-auto">
                    {devResult.entries.map((entry) => {
                      const checked = selectedDevPaths.has(entry.path);
                      return (
                        <label
                          key={entry.path}
                          className="flex items-center justify-between gap-3 px-3 py-2 text-xs hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                setSelectedDevPaths((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(entry.path)) next.delete(entry.path);
                                  else next.add(entry.path);
                                  return next;
                                });
                              }}
                              className="w-3.5 h-3.5 shrink-0"
                            />
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/12 border border-amber-500/30 text-amber-500 font-mono-num shrink-0">
                              {entry.kind}
                            </span>
                            <div className="min-w-0">
                              <div className="font-medium text-[var(--text-primary)] truncate">
                                {entry.projectName}
                              </div>
                              <div className="font-mono-num text-[10px] text-[var(--text-muted)] truncate">
                                {entry.path}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-3 shrink-0 font-mono-num text-[11px]">
                            <span className="text-[var(--text-muted)] hidden sm:inline">
                              {entry.fileCount.toLocaleString()} files
                            </span>
                            <span className="text-[var(--text-primary)] font-semibold w-20 text-right">
                              {formatBytes(entry.sizeBytes)}
                            </span>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </section>

          <div className="surface-card rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Safe Rule-Based Cleanup
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Every rule requires a Dry-Run Preview before deleting. Matched files go to the OS Recycle Bin / Trash by default.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  openRuleEditor({
                    name: "Old Temp & Dump Files",
                    extensions: ["tmp", "dmp", "bak"],
                    minAgeDays: 7,
                    minSizeBytes: 1024 * 1024,
                  })
                }
                className="h-8 px-2.5 rounded-md text-xs bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                + Temp Template
              </button>
              <button
                type="button"
                onClick={() =>
                  openRuleEditor({
                    name: "Old Log Files (>30d)",
                    extensions: ["log"],
                    minAgeDays: 30,
                    minSizeBytes: null,
                  })
                }
                className="h-8 px-2.5 rounded-md text-xs bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                + Logs Template
              </button>
              <button
                type="button"
                onClick={() => openRuleEditor()}
                className="h-8 px-3.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 btn-primary cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Rule</span>
              </button>
            </div>
          </div>

          {rules.length === 0 ? (
            <div className="surface-card rounded-lg p-8 text-center text-xs text-[var(--text-muted)]">
              No cleanup rules saved yet. Click{" "}
              <strong className="text-[var(--text-primary)]">New Rule</strong> or
              use a template above to get started.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {rules.map((rule) => (
                <div
                  key={rule.id}
                  className="surface-card rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="min-w-0 flex flex-col gap-1.5">
                    <div className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={rule.enabled}
                        onChange={() => void handleToggleRule(rule)}
                        aria-label={`Enable rule ${rule.name}`}
                        className="w-4 h-4 cursor-pointer"
                      />
                      <span className="text-sm font-semibold text-[var(--text-primary)] truncate">
                        {rule.name}
                      </span>
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded border font-medium ${
                          rule.useTrash
                            ? "bg-emerald-500/12 text-emerald-500 border-emerald-500/25"
                            : "bg-amber-500/12 text-amber-500 border-amber-500/30"
                        }`}
                      >
                        {rule.useTrash ? "Recycle Bin / Trash" : "Permanent Delete"}
                      </span>
                    </div>

                    <div className="text-xs font-mono-num text-[var(--text-secondary)] truncate">
                      {rule.targetPath}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                      <span className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                        {rule.recursive ? "Recursive" : "Top-level only"}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                        {rule.extensions.length > 0
                          ? `Ext: ${rule.extensions.map((e) => `.${e}`).join(", ")}`
                          : "Any extension"}
                      </span>
                      {rule.minAgeDays !== null && (
                        <span className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                          Age ≥ {rule.minAgeDays}d
                        </span>
                      )}
                      {rule.minSizeBytes !== null && (
                        <span className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                          Size ≥ {formatBytes(rule.minSizeBytes)}
                        </span>
                      )}
                      {rule.skipLocked && (
                        <span className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                          Skip locked files
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={previewBusyId === rule.id}
                      onClick={() => void handleRunDryRun(rule)}
                      className="h-8 px-3 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 btn-primary disabled:opacity-50 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>
                        {previewBusyId === rule.id ? "Scanning..." : "Dry-Run Preview"}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openRuleEditor(rule)}
                      title="Edit rule"
                      className="h-8 w-8 rounded-md inline-flex items-center justify-center bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteRule(rule)}
                      title="Delete rule"
                      className="h-8 w-8 rounded-md inline-flex items-center justify-center bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: TRASH ITEM CONFIRMATION                                    */}
      {/* ================================================================= */}
      {trashTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-lg surface-card shadow-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-rose-500" />
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  Move to Recycle Bin / Trash
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setTrashTarget(null)}
                disabled={trashBusy}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 flex flex-col gap-2.5 text-xs text-[var(--text-secondary)]">
              <p>
                Move{" "}
                <strong className="text-[var(--text-primary)]">
                  {trashTarget.name}
                </strong>{" "}
                (<span className="font-mono-num">{formatBytes(trashTarget.sizeBytes)}</span>)
                to your OS Trash / Recycle Bin?
              </p>
              <div className="p-2 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] font-mono-num text-[11px] break-all">
                {trashTarget.path}
              </div>
            </div>
            <div className="px-4 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex justify-end gap-2">
              <button
                type="button"
                disabled={trashBusy}
                onClick={() => setTrashTarget(null)}
                className="h-8 px-3 rounded text-xs font-medium bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={trashBusy}
                onClick={() => void handleConfirmTrash()}
                className="h-8 px-3.5 rounded text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-50 cursor-pointer"
              >
                {trashBusy ? "Moving..." : "Move to Trash"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: CLEANUP RULE EDITOR                                        */}
      {/* ================================================================= */}
      {editingRule && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveRule}
            className="w-full max-w-lg rounded-lg surface-card shadow-xl overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                {editingRule.id ? "Edit Cleanup Rule" : "Create Cleanup Rule"}
              </h3>
              <button
                type="button"
                onClick={() => setEditingRule(null)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 flex flex-col gap-3.5 text-xs max-h-[75vh] overflow-y-auto">
              {ruleFormError && (
                <div className="p-2.5 rounded bg-rose-500/12 border border-rose-500/35 text-rose-500">
                  {ruleFormError}
                </div>
              )}

              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-secondary)]">
                  Rule Name
                </span>
                <input
                  type="text"
                  required
                  value={editingRule.name}
                  onChange={(e) =>
                    setEditingRule({ ...editingRule, name: e.target.value })
                  }
                  placeholder="e.g. Old Temp & Dump Files"
                  className="h-9 px-3 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus-accent"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-secondary)]">
                  Target Directory
                </span>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={editingRule.targetPath}
                    onChange={(e) =>
                      setEditingRule({ ...editingRule, targetPath: e.target.value })
                    }
                    placeholder="C:\Users\name\AppData\Local\Temp"
                    className="flex-1 h-9 px-3 rounded font-mono-num bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus-accent"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const picked = await pickDirectory(
                        editingRule.targetPath || undefined
                      );
                      if (picked) {
                        setEditingRule({ ...editingRule, targetPath: picked });
                      }
                    }}
                    className="h-9 px-3 rounded bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-[var(--text-primary)] cursor-pointer"
                  >
                    Browse...
                  </button>
                </div>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-secondary)]">
                  File Extensions (comma-separated, leave blank for any)
                </span>
                <input
                  type="text"
                  value={extText}
                  onChange={(e) => setExtText(e.target.value)}
                  placeholder="tmp, log, dmp, bak"
                  className="h-9 px-3 rounded font-mono-num bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus-accent"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="font-medium text-[var(--text-secondary)]">
                    Min File Age (days)
                  </span>
                  <input
                    type="number"
                    min={0}
                    value={minAgeText}
                    onChange={(e) => setMinAgeText(e.target.value)}
                    placeholder="Any"
                    className="h-9 px-3 rounded font-mono-num bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus-accent"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="font-medium text-[var(--text-secondary)]">
                    Min File Size (MB)
                  </span>
                  <input
                    type="number"
                    min={0}
                    value={minSizeMbText}
                    onChange={(e) => setMinSizeMbText(e.target.value)}
                    placeholder="Any"
                    className="h-9 px-3 rounded font-mono-num bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus-accent"
                  />
                </label>
              </div>

              <div className="flex flex-col gap-2 pt-1">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingRule.recursive}
                    onChange={(e) =>
                      setEditingRule({ ...editingRule, recursive: e.target.checked })
                    }
                    className="w-4 h-4"
                  />
                  <span className="text-[var(--text-primary)]">
                    Scan subdirectories recursively
                  </span>
                </label>

                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingRule.useTrash}
                    onChange={(e) =>
                      setEditingRule({ ...editingRule, useTrash: e.target.checked })
                    }
                    className="w-4 h-4"
                  />
                  <span className="text-[var(--text-primary)]">
                    Move matched files to OS Recycle Bin / Trash (Recommended)
                  </span>
                </label>

                {!editingRule.useTrash && (
                  <div className="p-2 rounded bg-amber-500/12 border border-amber-500/35 text-amber-500 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      Permanent deletion bypasses the Recycle Bin and cannot be undone.
                    </span>
                  </div>
                )}

                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingRule.skipLocked}
                    onChange={(e) =>
                      setEditingRule({ ...editingRule, skipLocked: e.target.checked })
                    }
                    className="w-4 h-4"
                  />
                  <span className="text-[var(--text-primary)]">
                    Skip locked or in-use files gracefully
                  </span>
                </label>
              </div>
            </div>

            <div className="px-4 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingRule(null)}
                className="h-8 px-3 rounded text-xs font-medium bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={ruleSaving}
                className="h-8 px-4 rounded text-xs font-semibold btn-primary disabled:opacity-50 cursor-pointer"
              >
                {ruleSaving ? "Saving..." : "Save Rule"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: MANDATORY DRY-RUN PREVIEW & EXECUTION                      */}
      {/* ================================================================= */}
      {dryRun && dryRunRule && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-3xl rounded-lg surface-card shadow-xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  Dry-Run Preview: {dryRun.ruleName}
                </h3>
                <div className="text-[11px] font-mono-num text-[var(--text-muted)] mt-0.5">
                  Scanned {dryRun.scannedFiles.toLocaleString()} files • Matched{" "}
                  {dryRun.matchedFiles.toLocaleString()} files • Reclaimable:{" "}
                  <strong className="text-emerald-500">
                    {formatBytes(dryRun.totalReclaimableBytes)}
                  </strong>
                </div>
              </div>
              <button
                type="button"
                disabled={execBusy}
                onClick={() => {
                  setDryRun(null);
                  setDryRunRule(null);
                  setExecResult(null);
                }}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 flex flex-col gap-3 min-h-0 flex-1 overflow-y-auto text-xs">
              {execResult ? (
                <div className="flex flex-col gap-3">
                  <div className="p-3.5 rounded-md bg-emerald-500/12 border border-emerald-500/30 text-[var(--text-primary)]">
                    <div className="font-semibold text-emerald-500">
                      Cleanup Complete
                    </div>
                    <div className="mt-1 font-mono-num">
                      {execResult.deletedCount} file(s){" "}
                      {execResult.usedTrash ? "moved to Trash / Recycle Bin" : "permanently deleted"}{" "}
                      • {formatBytes(execResult.reclaimedBytes)} reclaimed
                      {execResult.skippedLockedCount > 0
                        ? ` • ${execResult.skippedLockedCount} locked/skipped`
                        : ""}
                    </div>
                  </div>

                  {execResult.failedItems.length > 0 && (
                    <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 flex flex-col gap-1.5">
                      <div className="font-medium text-amber-500">
                        Skipped / Locked Files ({execResult.failedItems.length})
                      </div>
                      <div className="max-h-48 overflow-y-auto flex flex-col gap-1.5">
                        {execResult.failedItems.map((fail) => (
                          <div key={fail.path} className="text-[11px]">
                            <div className="font-mono-num text-[var(--text-primary)] break-all">
                              {fail.path}
                            </div>
                            <div className="text-[var(--text-secondary)]">
                              {fail.reason}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : dryRun.matches.length === 0 ? (
                <div className="p-8 text-center text-[var(--text-muted)]">
                  No files matched this rule&apos;s target path and filter criteria.
                </div>
              ) : (
                <>
                  {dryRun.truncated && (
                    <div className="p-2.5 rounded bg-amber-500/10 border border-amber-500/30 text-amber-500 text-[11px]">
                      Showing the largest 500 matches out of{" "}
                      {dryRun.matchedFiles.toLocaleString()} total matches.
                    </div>
                  )}

                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedMatchPaths(
                            new Set(dryRun.matches.map((m) => m.path))
                          )
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <CheckSquare className="w-3.5 h-3.5" />
                        <span>Select All</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedMatchPaths(new Set())}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <Square className="w-3.5 h-3.5" />
                        <span>Clear</span>
                      </button>
                    </div>
                    <span className="font-mono-num text-[var(--text-secondary)]">
                      {selectedMatchPaths.size} selected
                    </span>
                  </div>

                  <div className="rounded border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] max-h-80 overflow-y-auto">
                    {dryRun.matches.map((m) => {
                      const checked = selectedMatchPaths.has(m.path);
                      return (
                        <label
                          key={m.path}
                          className="flex items-center justify-between gap-3 px-3 py-2 hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                setSelectedMatchPaths((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(m.path)) next.delete(m.path);
                                  else next.add(m.path);
                                  return next;
                                });
                              }}
                              className="w-3.5 h-3.5 shrink-0"
                            />
                            <span className="font-mono-num text-[11px] text-[var(--text-primary)] truncate">
                              {m.path}
                            </span>
                          </div>
                          <div className="flex items-center gap-3 shrink-0 font-mono-num text-[11px]">
                            <span className="text-[var(--text-muted)]">
                              {formatRelativeAge(m.modifiedEpochSecs)}
                            </span>
                            <span className="text-[var(--text-primary)] font-medium w-20 text-right">
                              {formatBytes(m.sizeBytes)}
                            </span>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            <div className="px-4 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                disabled={execBusy}
                onClick={() => {
                  setDryRun(null);
                  setDryRunRule(null);
                  setExecResult(null);
                }}
                className="h-8 px-3 rounded text-xs font-medium bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] cursor-pointer"
              >
                {execResult ? "Close" : "Cancel"}
              </button>
              {!execResult && dryRun.matches.length > 0 && (
                <button
                  type="button"
                  disabled={execBusy || selectedMatchPaths.size === 0}
                  onClick={() => void handleExecuteCleanup()}
                  className={`h-8 px-4 rounded text-xs font-semibold text-white disabled:opacity-45 cursor-pointer ${
                    dryRunRule.useTrash
                      ? "bg-amber-600 hover:bg-amber-500"
                      : "bg-rose-600 hover:bg-rose-500"
                  }`}
                >
                  {execBusy
                    ? "Cleaning..."
                    : dryRunRule.useTrash
                      ? `Move ${selectedMatchPaths.size} to Recycle Bin`
                      : `Permanently Delete ${selectedMatchPaths.size}`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: FILE LOCK LOOKUP                                           */}
      {/* ================================================================= */}
      {lockModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="file-lock-modal-title"
        >
          <div className="w-full max-w-lg rounded-lg surface-card shadow-xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-accent" />
                <h3
                  id="file-lock-modal-title"
                  className="text-sm font-semibold text-[var(--text-primary)]"
                >
                  File Lock Lookup
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setLockModalOpen(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 flex flex-col gap-3 text-xs overflow-y-auto">
              <p className="text-[var(--text-muted)]">
                Check which running processes hold open handles on a file (uses Windows Restart Manager on Windows).
              </p>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={lockPath}
                  onChange={(e) => setLockPath(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleCheckFileLocks(lockPath);
                    }
                  }}
                  placeholder="Enter file or folder path..."
                  className="flex-1 min-w-0 h-8 px-2.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] font-mono-num text-[11px] text-[var(--text-primary)] focus-accent"
                />
                <button
                  type="button"
                  onClick={() => void handleBrowseLockPath()}
                  className="h-8 px-2.5 rounded text-xs bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
                >
                  Browse
                </button>
                <button
                  type="button"
                  disabled={lockBusy || !lockPath.trim()}
                  onClick={() => void handleCheckFileLocks(lockPath)}
                  className="h-8 px-3 rounded text-xs font-semibold btn-primary disabled:opacity-50 cursor-pointer shrink-0"
                >
                  {lockBusy ? "Checking..." : "Check Locks"}
                </button>
              </div>

              {lockError && (
                <div className="p-2.5 rounded bg-rose-500/12 border border-rose-500/35 text-rose-500 text-[11px]">
                  {lockError}
                </div>
              )}

              {lockResult && (
                <div className="flex flex-col gap-2">
                  {lockResult.note && (
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {lockResult.note}
                    </div>
                  )}

                  {lockResult.holders.length === 0 ? (
                    <div className="p-3 rounded bg-emerald-500/10 border border-emerald-500/25 text-emerald-500 text-[11px]">
                      No processes are currently locking this file.
                    </div>
                  ) : (
                    <div className="rounded border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
                      {lockResult.holders.map((holder) => (
                        <div
                          key={`${holder.pid}-${holder.name}`}
                          className="px-3 py-2.5 flex items-center justify-between gap-3 bg-[var(--bg-elevated)]"
                        >
                          <div className="min-w-0 flex items-center gap-2.5">
                            <AppIcon name={holder.name} kind="process" size={16} />
                            <div className="min-w-0">
                              <div className="font-medium text-[var(--text-primary)] truncate">
                                {holder.name}{" "}
                                <span className="font-mono-num text-[var(--text-muted)]">
                                  (PID {holder.pid})
                                </span>
                              </div>
                              <div className="text-[11px] text-[var(--text-muted)] truncate">
                                {holder.appType}
                                {holder.serviceName ? ` • Service: ${holder.serviceName}` : ""}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {onInspectProcess && (
                              <button
                                type="button"
                                onClick={() => {
                                  setLockModalOpen(false);
                                  onInspectProcess(holder.pid);
                                }}
                                className="h-7 px-2.5 rounded text-[11px] font-medium bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-accent hover:border-[var(--accent-primary-border)] cursor-pointer"
                              >
                                Inspect
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={lockKillingPid === holder.pid}
                              onClick={() => void handleKillLockHolder(holder.pid, holder.name)}
                              className="h-7 px-2.5 rounded text-[11px] font-medium bg-rose-500/15 border border-rose-500/35 text-rose-500 hover:bg-rose-500/25 disabled:opacity-50 cursor-pointer"
                            >
                              {lockKillingPid === holder.pid ? "Ending..." : "End Task"}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="px-4 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setLockModalOpen(false)}
                className="h-8 px-3 rounded text-xs font-medium bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: CONFIRM TRASH SELECTED DEV ARTIFACTS                       */}
      {/* ================================================================= */}
      {confirmDevTrash && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-lg surface-card shadow-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-amber-500" />
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  Move Dev Artifacts to Trash
                </h3>
              </div>
              <button
                type="button"
                disabled={devTrashBusy}
                onClick={() => setConfirmDevTrash(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 flex flex-col gap-2 text-xs text-[var(--text-secondary)]">
              <p>
                Move{" "}
                <strong className="text-[var(--text-primary)] font-mono-num">
                  {selectedDevPaths.size}
                </strong>{" "}
                selected build artifact folder(s) totaling{" "}
                <strong className="text-[var(--text-primary)] font-mono-num">
                  {formatBytes(selectedDevBytes)}
                </strong>{" "}
                to your OS Recycle Bin / Trash?
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">
                These folders can be regenerated by running your package manager or build tool.
              </p>
            </div>
            <div className="px-4 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex justify-end gap-2">
              <button
                type="button"
                disabled={devTrashBusy}
                onClick={() => setConfirmDevTrash(false)}
                className="h-8 px-3 rounded text-xs font-medium bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={devTrashBusy}
                onClick={() => void handleTrashSelectedDevArtifacts()}
                className="h-8 px-3.5 rounded text-xs font-semibold bg-amber-600 hover:bg-amber-500 text-white disabled:opacity-50 cursor-pointer"
              >
                {devTrashBusy ? "Moving..." : "Move to Trash"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
