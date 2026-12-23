import { useState } from "react";
import {
  AlertTriangle,
  Bell,
  BellOff,
  CheckCheck,
  Edit3,
  Pause,
  Play,
  Plus,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import type {
  AlertEngineStatus,
  AlertMetric,
  AlertRule,
  AlertSeverity,
} from "../types/models";
import { formatTimeShort, parseAppError } from "../lib/format";
import {
  acknowledgeAllAlerts,
  clearAlertEvents,
  deleteAlertRule,
  saveAlertRule,
  setAlertsEnabled,
  testAlertRule,
  toggleAlertRule,
} from "../lib/tauri";

interface AlertsPageProps {
  rules: AlertRule[];
  status: AlertEngineStatus;
  onRefreshConfig: () => Promise<void>;
  onRefreshStatus: () => Promise<void>;
  onNotify: (
    kind: "success" | "error" | "warning",
    title: string,
    detail?: string
  ) => void;
}

const METRIC_OPTIONS: Array<{
  id: AlertMetric;
  label: string;
  unit: string;
  supportsFilter: boolean;
  filterPlaceholder?: string;
}> = [
  { id: "cpu_total", label: "Total CPU Usage", unit: "%", supportsFilter: false },
  { id: "memory_percent", label: "Memory (RAM) Usage", unit: "%", supportsFilter: false },
  { id: "gpu_usage", label: "GPU Utilization", unit: "%", supportsFilter: true, filterPlaceholder: "Optional GPU name filter (e.g. RTX)" },
  { id: "gpu_vram_percent", label: "GPU Dedicated VRAM", unit: "%", supportsFilter: true, filterPlaceholder: "Optional GPU name filter" },
  { id: "gpu_temp_c", label: "GPU Temperature (°C)", unit: "°C", supportsFilter: true, filterPlaceholder: "Optional GPU name filter (e.g. RTX)" },
  { id: "disk_volume_percent", label: "Disk Volume Usage", unit: "%", supportsFilter: true, filterPlaceholder: "Optional drive filter (e.g. C:\\)" },
  { id: "process_cpu", label: "Process CPU Usage", unit: "%", supportsFilter: true, filterPlaceholder: "Optional process name (e.g. node)" },
  { id: "process_memory_mb", label: "Process Memory (MB)", unit: "MB", supportsFilter: true, filterPlaceholder: "Optional process name (e.g. chrome)" },
];

const STARTER_TEMPLATES: Array<{
  label: string;
  rule: Omit<AlertRule, "id" | "createdAt" | "updatedAt">;
}> = [
  {
    label: "High CPU > 90%",
    rule: {
      name: "High CPU Load",
      enabled: true,
      metric: "cpu_total",
      threshold: 90,
      durationSecs: 10,
      cooldownSecs: 60,
      severity: "warning",
      targetFilter: null,
      sendDesktopNotification: true,
      highlightUi: true,
    },
  },
  {
    label: "High Memory > 88%",
    rule: {
      name: "High Memory Usage",
      enabled: true,
      metric: "memory_percent",
      threshold: 88,
      durationSecs: 5,
      cooldownSecs: 60,
      severity: "critical",
      targetFilter: null,
      sendDesktopNotification: true,
      highlightUi: true,
    },
  },
  {
    label: "GPU VRAM > 90%",
    rule: {
      name: "GPU VRAM Pressure",
      enabled: true,
      metric: "gpu_vram_percent",
      threshold: 90,
      durationSecs: 5,
      cooldownSecs: 120,
      severity: "warning",
      targetFilter: null,
      sendDesktopNotification: true,
      highlightUi: true,
    },
  },
  {
    label: "GPU Temp > 82°C",
    rule: {
      name: "GPU Temperature High",
      enabled: true,
      metric: "gpu_temp_c",
      threshold: 82,
      durationSecs: 5,
      cooldownSecs: 120,
      severity: "critical",
      targetFilter: null,
      sendDesktopNotification: true,
      highlightUi: true,
    },
  },
  {
    label: "Low Disk > 90%",
    rule: {
      name: "Low Disk Space",
      enabled: true,
      metric: "disk_volume_percent",
      threshold: 90,
      durationSecs: 0,
      cooldownSecs: 600,
      severity: "warning",
      targetFilter: null,
      sendDesktopNotification: true,
      highlightUi: true,
    },
  },
  {
    label: "Runaway Process > 4 GB",
    rule: {
      name: "Runaway Process Memory",
      enabled: true,
      metric: "process_memory_mb",
      threshold: 4096,
      durationSecs: 10,
      cooldownSecs: 180,
      severity: "critical",
      targetFilter: null,
      sendDesktopNotification: true,
      highlightUi: true,
    },
  },
];

function metricMeta(metric: AlertMetric) {
  return METRIC_OPTIONS.find((m) => m.id === metric) ?? METRIC_OPTIONS[0];
}

function severityBadgeClass(severity: AlertSeverity): string {
  switch (severity) {
    case "critical":
      return "bg-rose-500/12 text-rose-500 border-rose-500/35";
    case "warning":
      return "bg-amber-500/12 text-amber-500 border-amber-500/35";
    default:
      return "badge-accent";
  }
}

export function AlertsPage({
  rules,
  status,
  onRefreshConfig,
  onRefreshStatus,
  onNotify,
}: AlertsPageProps) {
  const [editing, setEditing] = useState<AlertRule | null>(null);
  const [saving, setSaving] = useState(false);

  const openEditor = (rule?: AlertRule) => {
    if (rule) {
      setEditing({ ...rule });
    } else {
      setEditing({
        id: "",
        name: "",
        enabled: true,
        metric: "cpu_total",
        threshold: 85,
        durationSecs: 5,
        cooldownSecs: 60,
        severity: "warning",
        targetFilter: null,
        sendDesktopNotification: true,
        highlightUi: true,
        createdAt: 0,
        updatedAt: 0,
      });
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    try {
      await saveAlertRule(editing);
      await Promise.all([onRefreshConfig(), onRefreshStatus()]);
      onNotify("success", "Alert rule saved", editing.name);
      setEditing(null);
    } catch (err) {
      onNotify("error", "Cannot save alert rule", parseAppError(err).message);
    } finally {
      setSaving(false);
    }
  };

  const handleApplyTemplate = async (
    tpl: Omit<AlertRule, "id" | "createdAt" | "updatedAt">
  ) => {
    try {
      await saveAlertRule({
        ...tpl,
        id: "",
        createdAt: 0,
        updatedAt: 0,
      });
      await Promise.all([onRefreshConfig(), onRefreshStatus()]);
      onNotify("success", `Added "${tpl.name}" alert rule`);
    } catch (err) {
      onNotify("error", "Failed to add template", parseAppError(err).message);
    }
  };

  const handleToggleRule = async (rule: AlertRule) => {
    try {
      await toggleAlertRule(rule.id, !rule.enabled);
      await Promise.all([onRefreshConfig(), onRefreshStatus()]);
    } catch (err) {
      onNotify("error", "Cannot toggle rule", parseAppError(err).message);
    }
  };

  const handleDeleteRule = async (rule: AlertRule) => {
    try {
      await deleteAlertRule(rule.id);
      await Promise.all([onRefreshConfig(), onRefreshStatus()]);
      onNotify("success", `Deleted "${rule.name}"`);
    } catch (err) {
      onNotify("error", "Cannot delete rule", parseAppError(err).message);
    }
  };

  const handleTestRule = async (rule: AlertRule) => {
    try {
      const ev = await testAlertRule(rule.id);
      await onRefreshStatus();
      onNotify(
        ev.severity === "critical" ? "error" : "warning",
        `Alert Test: ${rule.name}`,
        ev.message
      );
    } catch (err) {
      onNotify("error", "Test failed", parseAppError(err).message);
    }
  };

  const handleToggleEngine = async () => {
    try {
      await setAlertsEnabled(!status.enabled);
      await onRefreshStatus();
    } catch (err) {
      onNotify("error", "Cannot toggle alert engine", parseAppError(err).message);
    }
  };

  const handleAckAll = async () => {
    try {
      await acknowledgeAllAlerts();
      await onRefreshStatus();
    } catch (err) {
      onNotify("error", "Acknowledge failed", parseAppError(err).message);
    }
  };

  const handleClearEvents = async () => {
    try {
      await clearAlertEvents();
      await onRefreshStatus();
    } catch (err) {
      onNotify("error", "Clear log failed", parseAppError(err).message);
    }
  };

  const editingMeta = editing ? metricMeta(editing.metric) : null;

  return (
    <div
      className="w-full flex flex-col"
      style={{ padding: "var(--page-padding)", gap: "var(--grid-gap)" }}
    >
      {/* Engine Status Bar */}
      <section
        className="surface-card flex flex-wrap items-center justify-between gap-3"
        style={{ padding: "var(--card-padding)" }}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-9 h-9 rounded-md flex items-center justify-center shrink-0 border ${
              status.enabled
                ? "badge-accent border-[var(--accent-primary-border)]"
                : "bg-slate-500/12 text-[var(--text-muted)] border-[var(--border-subtle)]"
            }`}
          >
            {status.enabled ? (
              <Bell className="w-4 h-4" />
            ) : (
              <BellOff className="w-4 h-4" />
            )}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Alerts &amp; Resource Thresholds
              </h2>
              <span
                className={`text-[10px] font-medium px-2 py-0.5 rounded border ${
                  status.enabled
                    ? "bg-emerald-500/12 text-emerald-500 border-emerald-500/30"
                    : "bg-slate-500/12 text-[var(--text-muted)] border-[var(--border-subtle)]"
                }`}
              >
                {status.enabled ? "Monitoring" : "Paused"}
              </span>
              {status.unacknowledgedCount > 0 && (
                <span className="text-[10px] font-mono-num font-semibold px-2 py-0.5 rounded bg-rose-500/15 text-rose-500 border border-rose-500/35">
                  {status.unacknowledgedCount} unread
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Trigger Overview card highlights, in-app banners, and OS desktop notifications when metrics exceed thresholds.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleToggleEngine()}
            className="h-8 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            {status.enabled ? (
              <>
                <Pause className="w-3.5 h-3.5" />
                <span>Pause Alerts</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                <span>Resume Alerts</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={status.unacknowledgedCount === 0}
            onClick={() => void handleAckAll()}
            className="h-8 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            <span>Acknowledge All</span>
          </button>

          <button
            type="button"
            onClick={() => openEditor()}
            className="h-8 px-3.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 btn-primary cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Alert Rule</span>
          </button>
        </div>
      </section>

      {/* Active Breaches Callout */}
      {status.activeBreaches.length > 0 && (
        <section
          className="rounded-lg border border-rose-500/35 bg-rose-500/10 flex flex-col gap-2"
          style={{ padding: "var(--card-padding)" }}
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-rose-500 uppercase tracking-wider">
            <AlertTriangle className="w-4 h-4" />
            <span>Active Threshold Breaches ({status.activeBreaches.length})</span>
          </div>
          <div className="flex flex-col gap-1.5">
            {status.activeBreaches.map((b) => (
              <div
                key={b.ruleId}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded border ${severityBadgeClass(
                      b.severity
                    )}`}
                  >
                    {b.severity}
                  </span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    {b.ruleName}
                  </span>
                  <span className="text-[var(--text-secondary)] truncate">
                    {b.message}
                  </span>
                </div>
                <span className="text-[11px] font-mono-num text-[var(--text-muted)] shrink-0">
                  Since {formatTimeShort(b.sinceMs)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Starter Templates */}
      <section
        className="surface-card flex flex-col gap-2.5"
        style={{ padding: "var(--card-padding)" }}
      >
        <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          Quick Starter Templates
        </div>
        <div className="flex flex-wrap gap-2">
          {STARTER_TEMPLATES.map((tpl) => (
            <button
              key={tpl.label}
              type="button"
              onClick={() => void handleApplyTemplate(tpl.rule)}
              className="h-8 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent-primary-border)] cursor-pointer"
            >
              <Plus className="w-3 h-3 text-accent" />
              <span>{tpl.label}</span>
            </button>
          ))}
        </div>
      </section>

      {/* Saved Rules + Recent History */}
      <div
        className="grid grid-cols-1 xl:grid-cols-12"
        style={{ gap: "var(--grid-gap)" }}
      >
        <section
          className="xl:col-span-7 surface-card flex flex-col gap-3"
          style={{ padding: "var(--card-padding)" }}
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Saved Alert Rules ({rules.length})
            </h3>
          </div>

          {rules.length === 0 ? (
            <div className="p-6 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-center text-xs text-[var(--text-muted)]">
              No alert rules configured yet. Pick a starter template above or create a custom rule.
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {rules.map((rule) => {
                const meta = metricMeta(rule.metric);
                return (
                  <div
                    key={rule.id}
                    className="p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <input
                        type="checkbox"
                        checked={rule.enabled}
                        onChange={() => void handleToggleRule(rule)}
                        aria-label={`Enable alert rule ${rule.name}`}
                        className="w-4 h-4 mt-0.5 cursor-pointer shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                            {rule.name}
                          </span>
                          <span
                            className={`text-[10px] font-medium uppercase px-1.5 py-0.5 rounded border ${severityBadgeClass(
                              rule.severity
                            )}`}
                          >
                            {rule.severity}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono-num text-[var(--text-secondary)] mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5">
                          <span>
                            {meta.label} ≥ {rule.threshold}
                            {meta.unit === "MB" ? " MB" : "%"}
                          </span>
                          <span>• {rule.durationSecs}s hold</span>
                          <span>• {rule.cooldownSecs}s cooldown</span>
                          {rule.targetFilter && (
                            <span className="text-accent">• filter: {rule.targetFilter}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleTestRule(rule)}
                        title="Fire a test alert event"
                        className="h-7 px-2.5 rounded text-[11px] font-medium inline-flex items-center gap-1 border border-[var(--accent-primary-border)] bg-[var(--accent-primary-soft)] text-accent cursor-pointer"
                      >
                        <Zap className="w-3 h-3" />
                        <span>Test</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditor(rule)}
                        title="Edit rule"
                        aria-label={`Edit ${rule.name}`}
                        className="w-7 h-7 rounded inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteRule(rule)}
                        title="Delete rule"
                        aria-label={`Delete ${rule.name}`}
                        className="w-7 h-7 rounded inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-rose-500 hover:bg-rose-500/12 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Event History */}
        <section
          className="xl:col-span-5 surface-card flex flex-col gap-3"
          style={{ padding: "var(--card-padding)" }}
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Recent Alert History ({status.recentEvents.length})
            </h3>
            <button
              type="button"
              disabled={status.recentEvents.length === 0}
              onClick={() => void handleClearEvents()}
              className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-35 cursor-pointer"
            >
              Clear Log
            </button>
          </div>

          {status.recentEvents.length === 0 ? (
            <div className="p-6 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-center text-xs text-[var(--text-muted)]">
              No alert events recorded yet. Click Test on a rule to preview notifications.
            </div>
          ) : (
            <div className="flex flex-col gap-2 max-h-96 overflow-y-auto pr-1">
              {status.recentEvents.map((ev) => (
                <div
                  key={ev.id}
                  className={`p-2.5 rounded-md bg-[var(--bg-elevated)] border text-xs flex flex-col gap-1 ${
                    ev.acknowledged
                      ? "border-[var(--border-subtle)] opacity-75"
                      : "border-[var(--accent-primary-border)]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`text-[10px] font-medium uppercase px-1.5 py-0.5 rounded border shrink-0 ${severityBadgeClass(
                          ev.severity
                        )}`}
                      >
                        {ev.severity}
                      </span>
                      <span className="font-semibold text-[var(--text-primary)] truncate">
                        {ev.ruleName}
                      </span>
                    </div>
                    <span className="text-[10px] font-mono-num text-[var(--text-muted)] shrink-0">
                      {formatTimeShort(ev.timestampMs)}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    {ev.message}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Rule Editor Modal */}
      {editing && (
        <div
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editing.id ? "Edit Alert Rule" : "New Alert Rule"}
        >
          <form
            onSubmit={handleSave}
            className="w-full max-w-lg surface-card rounded-lg overflow-hidden shadow-2xl flex flex-col"
          >
            <div className="px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                {editing.id ? "Edit Alert Rule" : "New Alert Rule"}
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 flex flex-col gap-3 text-xs">
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-secondary)]">Rule Name</span>
                <input
                  type="text"
                  required
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  placeholder="e.g. High CPU Load"
                  className="h-9 px-3 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus-accent"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="font-medium text-[var(--text-secondary)]">Metric</span>
                  <select
                    value={editing.metric}
                    onChange={(e) =>
                      setEditing({ ...editing, metric: e.target.value as AlertMetric })
                    }
                    className="h-9 px-2.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus-accent"
                  >
                    {METRIC_OPTIONS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="font-medium text-[var(--text-secondary)]">
                    Threshold ({editingMeta?.unit ?? "%"})
                  </span>
                  <input
                    type="number"
                    required
                    min={1}
                    step="any"
                    value={editing.threshold}
                    onChange={(e) =>
                      setEditing({ ...editing, threshold: Number(e.target.value) })
                    }
                    className="h-9 px-3 rounded font-mono-num bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus-accent"
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="font-medium text-[var(--text-secondary)]">
                    Hold (secs)
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={3600}
                    value={editing.durationSecs}
                    onChange={(e) =>
                      setEditing({ ...editing, durationSecs: Number(e.target.value) })
                    }
                    className="h-9 px-2.5 rounded font-mono-num bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus-accent"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-medium text-[var(--text-secondary)]">
                    Cooldown (secs)
                  </span>
                  <input
                    type="number"
                    min={5}
                    max={86400}
                    value={editing.cooldownSecs}
                    onChange={(e) =>
                      setEditing({ ...editing, cooldownSecs: Number(e.target.value) })
                    }
                    className="h-9 px-2.5 rounded font-mono-num bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus-accent"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-medium text-[var(--text-secondary)]">Severity</span>
                  <select
                    value={editing.severity}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        severity: e.target.value as AlertSeverity,
                      })
                    }
                    className="h-9 px-2 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus-accent"
                  >
                    <option value="info">Info</option>
                    <option value="warning">Warning</option>
                    <option value="critical">Critical</option>
                  </select>
                </label>
              </div>

              {editingMeta?.supportsFilter && (
                <label className="flex flex-col gap-1">
                  <span className="font-medium text-[var(--text-secondary)]">
                    Target Filter (optional)
                  </span>
                  <input
                    type="text"
                    value={editing.targetFilter ?? ""}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        targetFilter: e.target.value || null,
                      })
                    }
                    placeholder={editingMeta.filterPlaceholder}
                    className="h-9 px-3 rounded font-mono-num bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus-accent"
                  />
                </label>
              )}

              <div className="flex flex-col gap-2 pt-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editing.sendDesktopNotification}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        sendDesktopNotification: e.target.checked,
                      })
                    }
                    className="w-4 h-4"
                  />
                  <span className="text-[var(--text-primary)]">
                    Send OS desktop notification when triggered
                  </span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editing.highlightUi}
                    onChange={(e) =>
                      setEditing({ ...editing, highlightUi: e.target.checked })
                    }
                    className="w-4 h-4"
                  />
                  <span className="text-[var(--text-primary)]">
                    Highlight matching System Overview card while breached
                  </span>
                </label>
              </div>
            </div>

            <div className="px-4 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="h-8 px-3 rounded text-xs font-medium bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-8 px-3.5 rounded text-xs font-semibold btn-primary disabled:opacity-50 cursor-pointer"
              >
                {saving ? "Saving..." : "Save Rule"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
