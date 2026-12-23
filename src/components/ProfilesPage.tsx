import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  CheckCircle2,
  Cpu,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sliders,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import type {
  FocusModeConfig,
  FocusModeStatus,
  HostInfo,
  MatchMode,
  PerformanceProfile,
  PowerPlansSnapshot,
  ProcessPriority,
  ProcessSummary,
  ProfileWatcherStatus,
} from "../types/models";
import {
  defaultAllCoresMask,
  formatAffinityMask,
  formatTimeShort,
  matchModeLabel,
  parseAppError,
  priorityBadgeClass,
  priorityLabel,
  SETTABLE_PRIORITIES,
} from "../lib/format";
import {
  clearProfileEnforcementLog,
  deletePerformanceProfile,
  getPowerStatus,
  getProfileWatcherStatus,
  runPerformanceProfilesNow,
  saveFocusModeConfig,
  savePerformanceProfile,
  setFocusModeManual,
  setPowerPlan,
  setProfileWatcherEnabled,
  togglePerformanceProfile,
} from "../lib/tauri";
import { CoreAffinityPicker } from "./CoreAffinityPicker";

interface ProfilesPageProps {
  profiles: PerformanceProfile[];
  processes: ProcessSummary[];
  hostInfo: HostInfo | null;
  focusMode: FocusModeConfig;
  onRefreshConfig: () => Promise<void>;
  onFocusStatusChanged?: (status: FocusModeStatus) => void;
  onNotify: (kind: "success" | "error", title: string, detail?: string) => void;
}

function matchesProfilePreview(
  pattern: string,
  mode: MatchMode,
  caseSensitive: boolean,
  processName: string
): { matches: boolean; regexError: string | null } {
  const pat = pattern.trim();
  if (!pat) return { matches: false, regexError: null };

  if (mode === "exact") {
    return {
      matches: caseSensitive
        ? processName === pat
        : processName.toLowerCase() === pat.toLowerCase(),
      regexError: null,
    };
  }
  if (mode === "substring") {
    return {
      matches: caseSensitive
        ? processName.includes(pat)
        : processName.toLowerCase().includes(pat.toLowerCase()),
      regexError: null,
    };
  }

  try {
    const re = new RegExp(pat, caseSensitive ? "" : "i");
    return { matches: re.test(processName), regexError: null };
  } catch (err) {
    return {
      matches: false,
      regexError: err instanceof Error ? err.message : "Invalid regex",
    };
  }
}

export function ProfilesPage({
  profiles,
  processes,
  hostInfo,
  focusMode,
  onRefreshConfig,
  onFocusStatusChanged,
  onNotify,
}: ProfilesPageProps) {
  const [watcher, setWatcher] = useState<ProfileWatcherStatus | null>(null);
  const [runningNow, setRunningNow] = useState(false);

  const [powerSnap, setPowerSnap] = useState<PowerPlansSnapshot | null>(null);
  const [powerBusy, setPowerBusy] = useState(false);
  const [triggerDraft, setTriggerDraft] = useState("");

  const [editing, setEditing] = useState<PerformanceProfile | null>(null);
  const [enableAffinity, setEnableAffinity] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const logicalCores = hostInfo?.logicalCores ?? 16;
  const canSetAffinity = hostInfo?.capabilities.canSetAffinity ?? true;

  const loadWatcherStatus = useCallback(async () => {
    try {
      const s = await getProfileWatcherStatus();
      setWatcher(s);
    } catch {
      // Ignore transient status fetch failure
    }
  }, []);

  const loadPowerStatus = useCallback(async () => {
    try {
      const p = await getPowerStatus();
      setPowerSnap(p);
      onFocusStatusChanged?.(p.focusMode);
    } catch {
      // Ignore transient power status failure
    }
  }, [onFocusStatusChanged]);

  useEffect(() => {
    void loadWatcherStatus();
    void loadPowerStatus();
    const id = window.setInterval(() => {
      void loadWatcherStatus();
      void loadPowerStatus();
    }, 3000);
    return () => window.clearInterval(id);
  }, [loadWatcherStatus, loadPowerStatus]);

  const handleSelectPowerPlan = async (guid: string) => {
    setPowerBusy(true);
    try {
      const msg = await setPowerPlan(guid);
      onNotify("success", "Power Plan Updated", msg);
      await loadPowerStatus();
    } catch (err) {
      onNotify("error", "Cannot switch power plan", parseAppError(err).message);
    } finally {
      setPowerBusy(false);
    }
  };

  const handleToggleFocusManual = async () => {
    const next = !powerSnap?.focusMode.active;
    setPowerBusy(true);
    try {
      const status = await setFocusModeManual(next);
      onFocusStatusChanged?.(status);
      await Promise.all([onRefreshConfig(), loadPowerStatus()]);
      onNotify(
        "success",
        next ? "Focus Mode Activated" : "Focus Mode Exited",
        next
          ? "Switched to configured focus power plan and alert policy."
          : "Restored previous power plan."
      );
    } catch (err) {
      onNotify("error", "Cannot toggle Focus Mode", parseAppError(err).message);
    } finally {
      setPowerBusy(false);
    }
  };

  const handlePatchFocus = async (partial: Partial<FocusModeConfig>) => {
    try {
      await saveFocusModeConfig({ ...focusMode, ...partial });
      await Promise.all([onRefreshConfig(), loadPowerStatus()]);
    } catch (err) {
      onNotify("error", "Failed to save Focus Mode settings", parseAppError(err).message);
    }
  };

  const handleAddTriggerProcess = async () => {
    const trimmed = triggerDraft.trim();
    if (!trimmed) return;
    if (focusMode.triggerProcesses.some((t) => t.toLowerCase() === trimmed.toLowerCase())) {
      setTriggerDraft("");
      return;
    }
    setTriggerDraft("");
    await handlePatchFocus({
      triggerProcesses: [...focusMode.triggerProcesses, trimmed],
    });
  };

  const handleRemoveTriggerProcess = async (name: string) => {
    await handlePatchFocus({
      triggerProcesses: focusMode.triggerProcesses.filter((t) => t !== name),
    });
  };

  const handleRunNow = async () => {
    setRunningNow(true);
    try {
      const res = await runPerformanceProfilesNow();
      await loadWatcherStatus();
      onNotify(
        res.failedCount > 0 && res.appliedCount === 0 ? "error" : "success",
        "Profile Sweep Complete",
        `Matched ${res.matchedProcesses} proc(s): ${res.appliedCount} updated, ${res.alreadyCompliantCount} already compliant${
          res.failedCount > 0 ? `, ${res.failedCount} denied/failed` : ""
        }.`
      );
    } catch (err) {
      onNotify("error", "Profile sweep failed", parseAppError(err).message);
    } finally {
      setRunningNow(false);
    }
  };

  const handleToggleWatcher = async () => {
    if (!watcher) return;
    try {
      const updated = await setProfileWatcherEnabled(!watcher.enabled);
      setWatcher(updated);
      onNotify(
        "success",
        updated.enabled ? "Watcher Resumed" : "Watcher Paused"
      );
    } catch (err) {
      onNotify("error", "Failed to toggle watcher", parseAppError(err).message);
    }
  };

  const handleClearLog = async () => {
    try {
      const updated = await clearProfileEnforcementLog();
      setWatcher(updated);
    } catch (err) {
      onNotify("error", "Failed to clear log", parseAppError(err).message);
    }
  };

  const openEditor = (existing?: PerformanceProfile) => {
    if (existing) {
      setEditing({ ...existing });
      setEnableAffinity(existing.affinityMask !== null);
    } else {
      setEditing({
        id: "",
        name: "",
        enabled: true,
        pattern: "",
        matchMode: "substring",
        caseSensitive: false,
        priority: "above_normal",
        affinityMask: defaultAllCoresMask(logicalCores),
        notes: "",
        createdAt: 0,
        updatedAt: 0,
      });
      setEnableAffinity(false);
    }
    setFormError(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    setFormError(null);

    const payload: PerformanceProfile = {
      ...editing,
      affinityMask: enableAffinity ? editing.affinityMask : null,
      notes: editing.notes?.trim() ? editing.notes.trim() : null,
    };

    try {
      await savePerformanceProfile(payload);
      await onRefreshConfig();
      onNotify("success", "Performance profile saved", payload.name);
      setEditing(null);
    } catch (err) {
      setFormError(parseAppError(err).message);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleRule = async (prof: PerformanceProfile) => {
    try {
      await togglePerformanceProfile(prof.id, !prof.enabled);
      await onRefreshConfig();
    } catch (err) {
      onNotify("error", "Failed to toggle profile", parseAppError(err).message);
    }
  };

  const handleDeleteRule = async (prof: PerformanceProfile) => {
    try {
      await deletePerformanceProfile(prof.id);
      await onRefreshConfig();
      onNotify("success", "Profile deleted", prof.name);
    } catch (err) {
      onNotify("error", "Failed to delete profile", parseAppError(err).message);
    }
  };

  // Live preview of matching active processes inside the modal
  const liveFormMatches = useMemo(() => {
    if (!editing) return { items: [] as ProcessSummary[], regexError: null as string | null };
    let regexError: string | null = null;
    const items: ProcessSummary[] = [];
    for (const p of processes) {
      const res = matchesProfilePreview(
        editing.pattern,
        editing.matchMode,
        editing.caseSensitive,
        p.name
      );
      if (res.regexError) {
        regexError = res.regexError;
        break;
      }
      if (res.matches) items.push(p);
    }
    return { items, regexError };
  }, [editing, processes]);

  const openTemplate = (template: {
    name: string;
    pattern: string;
    matchMode: MatchMode;
    priority: ProcessPriority;
    notes: string;
  }) => {
    setEditing({
      id: "",
      name: template.name,
      enabled: true,
      pattern: template.pattern,
      matchMode: template.matchMode,
      caseSensitive: false,
      priority: template.priority,
      affinityMask: defaultAllCoresMask(logicalCores),
      notes: template.notes,
      createdAt: 0,
      updatedAt: 0,
    });
    setEnableAffinity(false);
    setFormError(null);
  };

  return (
    <div className="p-5 flex flex-col gap-4 w-full">
      {/* Power Plans & Auto Game / Focus Mode */}
      <section className="surface-card rounded-lg p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-0.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Zap className="w-4 h-4 text-accent shrink-0" />
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Power Plans &amp; Auto Game / Focus Mode
              </h2>
              {powerSnap?.focusMode.active && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider bg-amber-500/15 text-amber-500 border border-amber-500/35">
                  Focus Mode Active
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              Switch OS power schemes immediately or automatically when a configured game/app runs, restoring your previous plan on exit.
            </p>
          </div>

          <button
            type="button"
            disabled={powerBusy || !powerSnap?.supported}
            onClick={() => void handleToggleFocusManual()}
            className={`h-8 px-3 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 border cursor-pointer disabled:opacity-50 shrink-0 ${
              powerSnap?.focusMode.active
                ? "bg-amber-500/15 border-amber-500/40 text-amber-500 hover:bg-amber-500/25"
                : "btn-primary border-transparent"
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            <span>
              {powerSnap?.focusMode.active
                ? "Exit Focus Mode"
                : "Activate Focus Mode"}
            </span>
          </button>
        </div>

        {powerSnap?.focusMode.active && (
          <div className="px-3 py-2 rounded-md bg-amber-500/10 border border-amber-500/30 text-[11px] text-[var(--text-primary)] flex flex-wrap items-center gap-2">
            <span className="font-semibold text-amber-500">Active:</span>
            <span>
              {powerSnap.focusMode.matchedProcess
                ? `Triggered by ${powerSnap.focusMode.matchedProcess}`
                : "Manually activated"}
            </span>
            {powerSnap.focusMode.previousPowerPlanName && (
              <span className="text-[var(--text-secondary)]">
                • Will restore <strong>{powerSnap.focusMode.previousPowerPlanName}</strong> on exit
              </span>
            )}
            {powerSnap.focusMode.suppressingAlertNotifications && (
              <span className="text-[var(--text-secondary)]">
                • Non-critical alert toasts paused
              </span>
            )}
          </div>
        )}

        {powerSnap?.note && !powerSnap.supported && (
          <div className="text-[11px] text-[var(--text-muted)]">
            {powerSnap.note}
          </div>
        )}

        {powerSnap && powerSnap.plans.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">
              Active Power Plan
            </span>
            <div className="flex flex-wrap gap-2">
              {powerSnap.plans.map((plan) => (
                <button
                  key={plan.guid}
                  type="button"
                  disabled={powerBusy}
                  onClick={() => void handleSelectPowerPlan(plan.guid)}
                  className={`h-8 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 border cursor-pointer disabled:opacity-50 ${
                    plan.active
                      ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-accent"
                      : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                  }`}
                >
                  {plan.active && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                  <span>{plan.name}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="pt-3 border-t border-[var(--border-subtle)] grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
          <div className="flex flex-col gap-2">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={focusMode.enabled}
                onChange={(e) =>
                  void handlePatchFocus({ enabled: e.target.checked })
                }
                className="w-3.5 h-3.5 shrink-0 cursor-pointer"
              />
              <span className="font-medium text-[var(--text-primary)]">
                Auto-enable Focus Mode when trigger processes run
              </span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={focusMode.pauseAlertsDuringFocus}
                onChange={(e) =>
                  void handlePatchFocus({
                    pauseAlertsDuringFocus: e.target.checked,
                  })
                }
                className="w-3.5 h-3.5 shrink-0 cursor-pointer"
              />
              <span className="text-[var(--text-secondary)]">
                Pause non-critical alert toasts during Focus Mode
              </span>
            </label>

            <label className="flex flex-col gap-1 pt-0.5">
              <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                Target Power Plan for Focus Mode
              </span>
              <select
                value={focusMode.targetPowerPlanGuid ?? ""}
                onChange={(e) =>
                  void handlePatchFocus({
                    targetPowerPlanGuid: e.target.value || null,
                  })
                }
                disabled={!powerSnap?.plans.length}
                className="h-8 px-2.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus-accent"
              >
                <option value="">Keep current plan</option>
                {(powerSnap?.plans ?? []).map((plan) => (
                  <option key={plan.guid} value={plan.guid}>
                    {plan.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">
              Trigger Processes (Games / Heavy Apps)
            </span>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={triggerDraft}
                onChange={(e) => setTriggerDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleAddTriggerProcess();
                  }
                }}
                placeholder="e.g. cyberpunk2077.exe, blender.exe"
                className="flex-1 min-w-0 h-8 px-2.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus-accent"
              />
              <button
                type="button"
                onClick={() => void handleAddTriggerProcess()}
                className="h-8 px-3 rounded-md text-xs font-medium bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5 min-h-[26px]">
              {focusMode.triggerProcesses.length === 0 ? (
                <span className="text-[11px] text-[var(--text-muted)] self-center">
                  No trigger processes configured yet.
                </span>
              ) : (
                focusMode.triggerProcesses.map((procName) => (
                  <span
                    key={procName}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[11px] font-mono-num text-[var(--text-primary)]"
                  >
                    <span>{procName}</span>
                    <button
                      type="button"
                      onClick={() => void handleRemoveTriggerProcess(procName)}
                      aria-label={`Remove trigger ${procName}`}
                      className="text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Watcher Control Bar */}
      <section className="surface-card rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium border ${
              watcher?.enabled !== false
                ? "bg-emerald-500/12 text-emerald-500 border-emerald-500/30"
                : "bg-amber-500/12 text-amber-500 border-amber-500/30"
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>
              Watcher {watcher?.enabled !== false ? "Active" : "Paused"}
            </span>
          </div>

          <div className="text-xs text-[var(--text-secondary)] font-mono-num flex flex-wrap items-center gap-2">
            <span>
              Poll: {((watcher?.pollIntervalMs ?? 5000) / 1000).toFixed(1)}s
            </span>
            <span>•</span>
            <span>Total applied: {watcher?.totalApplied ?? 0}</span>
            {watcher?.lastRunAtMs && (
              <>
                <span>•</span>
                <span>Last sweep: {formatTimeShort(watcher.lastRunAtMs)}</span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleToggleWatcher()}
            className="h-8 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            {watcher?.enabled !== false ? (
              <>
                <Pause className="w-3.5 h-3.5" />
                <span>Pause Watcher</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                <span>Resume Watcher</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={runningNow}
            onClick={() => void handleRunNow()}
            className="h-8 px-3.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 bg-[var(--bg-elevated)] border border-[var(--accent-primary-border)] text-accent hover:bg-[var(--accent-primary-soft)] disabled:opacity-50 cursor-pointer"
          >
            <Zap className="w-3.5 h-3.5" />
            <span>{runningNow ? "Running..." : "Run Now"}</span>
          </button>

          <button
            type="button"
            onClick={() => openEditor()}
            className="h-8 px-3.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 btn-primary cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Profile</span>
          </button>
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Saved Profile Rules */}
        <section className="xl:col-span-7 surface-card rounded-lg p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              <Sliders className="w-3.5 h-3.5 text-sky-400" />
              <span>Performance Profile Rules ({profiles.length})</span>
            </div>
            <span className="text-[11px] text-[var(--text-muted)]">
              First matching enabled rule applies
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 pb-1 border-b border-[var(--border-subtle)]">
            <span className="text-[11px] text-[var(--text-muted)]">
              Starter templates:
            </span>
            <button
              type="button"
              onClick={() =>
                openTemplate({
                  name: "Background Indexer Throttle",
                  pattern: "SearchIndexer",
                  matchMode: "substring",
                  priority: "idle",
                  notes: "Keeps background search indexing from competing with foreground tasks.",
                })
              }
              className="h-7 px-2.5 rounded text-[11px] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              + Indexer Throttle
            </button>
            <button
              type="button"
              onClick={() =>
                openTemplate({
                  name: "Browser Background Limiter",
                  pattern: "^(chrome|msedge|brave)\\.exe$",
                  matchMode: "regex",
                  priority: "below_normal",
                  notes: "Lowers scheduling priority for Chromium-based browser processes.",
                })
              }
              className="h-7 px-2.5 rounded text-[11px] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              + Browser Limiter
            </button>
            <button
              type="button"
              onClick={() =>
                openTemplate({
                  name: "Game / Active App Boost",
                  pattern: "game.exe",
                  matchMode: "exact",
                  priority: "high",
                  notes: "Replace game.exe with your target executable name before saving.",
                })
              }
              className="h-7 px-2.5 rounded text-[11px] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              + Game / App Boost
            </button>
          </div>

          {profiles.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--text-muted)]">
              No performance profiles configured yet. Pick a starter template above or click{" "}
              <strong className="text-[var(--text-primary)]">New Profile</strong>{" "}
              to automatically apply process priority and CPU core affinity.
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {profiles.map((prof) => {
                const matchCount = processes.filter(
                  (p) =>
                    matchesProfilePreview(
                      prof.pattern,
                      prof.matchMode,
                      prof.caseSensitive,
                      p.name
                    ).matches
                ).length;

                return (
                  <div
                    key={prof.id}
                    className={`p-3.5 rounded-md border flex flex-col gap-2 transition-colors ${
                      prof.enabled
                        ? "bg-[var(--bg-elevated)] border-[var(--border-subtle)]"
                        : "bg-[var(--bg-elevated)]/50 border-[var(--border-subtle)] opacity-70"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={prof.enabled}
                          onChange={() => void handleToggleRule(prof)}
                          aria-label={`Enable profile ${prof.name}`}
                          className="w-4 h-4 cursor-pointer shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
                            {prof.name}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px]">
                            <span className="px-1.5 py-0.5 rounded bg-slate-500/15 text-[var(--text-secondary)]">
                              {matchModeLabel(prof.matchMode)}
                            </span>
                            <code className="font-mono-num px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)]">
                              {prof.pattern}
                            </code>
                            {prof.caseSensitive && (
                              <span className="text-[10px] text-[var(--text-muted)]">
                                (case-sensitive)
                              </span>
                            )}
                            <span className="font-mono-num text-[11px] text-sky-400 ml-1">
                              • {matchCount} active
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditor(prof)}
                          title="Edit profile"
                          className="w-7 h-7 rounded inline-flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteRule(prof)}
                          title="Delete profile"
                          className="w-7 h-7 rounded inline-flex items-center justify-center text-[var(--text-muted)] hover:text-rose-500 hover:bg-rose-500/15 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pl-6 text-[11px]">
                      {prof.priority && (
                        <span
                          className={`px-2 py-0.5 rounded border font-medium ${priorityBadgeClass(
                            prof.priority
                          )}`}
                        >
                          Priority: {priorityLabel(prof.priority)}
                        </span>
                      )}
                      {prof.affinityMask !== null && (
                        <span className="px-2 py-0.5 rounded border border-sky-500/30 bg-sky-500/12 text-sky-400 font-mono-num inline-flex items-center gap-1">
                          <Cpu className="w-3 h-3" />
                          <span>{formatAffinityMask(prof.affinityMask)}</span>
                        </span>
                      )}
                    </div>

                    {prof.notes && (
                      <div className="pl-6 text-[11px] text-[var(--text-muted)]">
                        {prof.notes}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Recent Enforcement Activity Log */}
        <section className="xl:col-span-5 surface-card rounded-lg p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Enforcement Activity Log
            </h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void loadWatcherStatus()}
                title="Refresh log"
                className="h-7 px-2 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 text-[11px] cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => void handleClearLog()}
                className="h-7 px-2 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-[11px] cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>

          {!watcher || watcher.recentLogs.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">
              No profile changes logged yet. Click{" "}
              <strong className="text-[var(--text-primary)]">Run Now</strong> or
              let the background watcher enforce an active rule.
            </div>
          ) : (
            <div className="flex flex-col divide-y divide-[var(--border-subtle)] max-h-[460px] overflow-y-auto pr-1">
              {watcher.recentLogs.map((entry, idx) => (
                <div
                  key={`${entry.timestampMs}-${entry.pid}-${idx}`}
                  className="py-2.5 flex flex-col gap-1 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {entry.success ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      ) : (
                        <ShieldAlert className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                      )}
                      <span className="font-medium text-[var(--text-primary)] truncate">
                        {entry.processName}
                      </span>
                      <span className="font-mono-num text-[11px] text-[var(--text-muted)] shrink-0">
                        PID {entry.pid}
                      </span>
                    </div>
                    <span className="font-mono-num text-[10px] text-[var(--text-muted)] shrink-0">
                      {formatTimeShort(entry.timestampMs)}
                    </span>
                  </div>

                  <div className="pl-5 text-[11px] text-[var(--text-secondary)]">
                    <span className="text-sky-400 font-medium">
                      [{entry.profileName}]
                    </span>{" "}
                    <span>{entry.message}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* ================================================================= */}
      {/* MODAL: PROFILE RULE EDITOR                                        */}
      {/* ================================================================= */}
      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSave}
            className="w-full max-w-xl rounded-lg surface-card shadow-xl overflow-hidden flex flex-col max-h-[88vh]"
          >
            <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between shrink-0">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                {editing.id ? "Edit Performance Profile" : "New Performance Profile"}
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 flex flex-col gap-3.5 text-xs overflow-y-auto">
              {formError && (
                <div className="p-2.5 rounded bg-rose-500/12 border border-rose-500/35 text-rose-500">
                  {formError}
                </div>
              )}

              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-secondary)]">
                  Profile Name
                </span>
                <input
                  type="text"
                  required
                  value={editing.name}
                  onChange={(e) =>
                    setEditing({ ...editing, name: e.target.value })
                  }
                  placeholder="e.g. Game Boost / Compiler Throttle"
                  className="h-9 px-3 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus-accent"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label className="sm:col-span-2 flex flex-col gap-1">
                  <span className="font-medium text-[var(--text-secondary)]">
                    Process Name Pattern
                  </span>
                  <input
                    type="text"
                    required
                    value={editing.pattern}
                    onChange={(e) =>
                      setEditing({ ...editing, pattern: e.target.value })
                    }
                    placeholder="e.g. node.exe or ^(chrome|msedge)\.exe$"
                    className="h-9 px-3 rounded font-mono-num bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus-accent"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="font-medium text-[var(--text-secondary)]">
                    Match Mode
                  </span>
                  <select
                    value={editing.matchMode}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        matchMode: e.target.value as MatchMode,
                      })
                    }
                    className="h-9 px-2.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                  >
                    <option value="substring">Contains (Substring)</option>
                    <option value="exact">Exact Name</option>
                    <option value="regex">Regular Expression</option>
                  </select>
                </label>
              </div>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editing.caseSensitive}
                  onChange={(e) =>
                    setEditing({ ...editing, caseSensitive: e.target.checked })
                  }
                  className="w-4 h-4"
                />
                <span className="text-[var(--text-primary)]">
                  Case-sensitive pattern matching
                </span>
              </label>

              {/* Live Match Preview */}
              <div className="p-2.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                <div className="flex items-center justify-between text-[11px] mb-1">
                  <span className="font-medium text-[var(--text-secondary)]">
                    Live Match Preview
                  </span>
                  <span className="font-mono-num text-accent">
                    {liveFormMatches.items.length} running match(es)
                  </span>
                </div>
                {liveFormMatches.regexError ? (
                  <div className="text-[11px] text-rose-500">
                    Regex syntax error: {liveFormMatches.regexError}
                  </div>
                ) : liveFormMatches.items.length === 0 ? (
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {editing.pattern.trim()
                      ? "No currently running processes match this pattern yet."
                      : "Enter a pattern to preview matching processes."}
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {liveFormMatches.items.slice(0, 8).map((p) => (
                      <span
                        key={p.pid}
                        className="px-2 py-0.5 rounded text-[11px] font-mono-num bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                      >
                        {p.name} ({p.pid})
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Priority Selection */}
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-secondary)]">
                  Target Process Priority
                </span>
                <select
                  value={editing.priority ?? ""}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      priority: e.target.value
                        ? (e.target.value as ProcessPriority)
                        : null,
                    })
                  }
                  className="h-9 px-2.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                >
                  <option value="">No Priority Change</option>
                  {SETTABLE_PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {priorityLabel(p)}
                    </option>
                  ))}
                </select>
              </label>

              {/* CPU Core Affinity Mask */}
              <div className="p-3 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-2.5">
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span className="font-medium text-[var(--text-primary)] flex items-center gap-1.5">
                    <Cpu className="w-3.5 h-3.5 text-accent" />
                    <span>Enforce CPU Core Affinity Mask</span>
                  </span>
                  <input
                    type="checkbox"
                    disabled={!canSetAffinity}
                    checked={enableAffinity}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setEnableAffinity(next);
                      if (next && !editing.affinityMask) {
                        setEditing({
                          ...editing,
                          affinityMask: defaultAllCoresMask(logicalCores),
                        });
                      }
                    }}
                    className="w-4 h-4"
                  />
                </label>

                {!canSetAffinity && (
                  <div className="text-[11px] text-amber-500">
                    Hard CPU affinity pinning is not supported on this operating system.
                  </div>
                )}

                {enableAffinity && canSetAffinity && (
                  <CoreAffinityPicker
                    logicalCores={logicalCores}
                    value={editing.affinityMask ?? defaultAllCoresMask(logicalCores)}
                    onChange={(mask) =>
                      setEditing({ ...editing, affinityMask: mask })
                    }
                  />
                )}
              </div>

              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-secondary)]">
                  Notes (optional)
                </span>
                <input
                  type="text"
                  value={editing.notes ?? ""}
                  onChange={(e) =>
                    setEditing({ ...editing, notes: e.target.value })
                  }
                  placeholder="Optional description or reason"
                  className="h-9 px-3 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus-accent"
                />
              </label>
            </div>

            <div className="px-4 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="h-8 px-3 rounded text-xs font-medium bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || !!liveFormMatches.regexError}
                className="h-8 px-4 rounded text-xs font-semibold btn-primary disabled:opacity-45 cursor-pointer"
              >
                {saving ? "Saving..." : "Save Profile"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
