import {
  AlertTriangle,
  ArrowUpRight,
  Cpu,
  HardDrive,
  MemoryStick,
  Monitor,
  Network,
} from "lucide-react";
import type {
  ActiveAlertBreach,
  AlertMetric,
  ChartStyle,
  HistoryPoint,
  OverviewColumns,
  OverviewWidgets,
  ProcessSummary,
  SystemOverview,
} from "../types/models";
import {
  formatBytes,
  formatPercent,
  formatRate,
} from "../lib/format";
import { SparklineChart } from "./SparklineChart";
import { AppIcon } from "./AppIcon";
import { useAppIcons } from "../hooks/useAppIcons";

interface OverviewPageProps {
  system: SystemOverview | null;
  processes: ProcessSummary[];
  history: HistoryPoint[];
  loading: boolean;
  chartStyle: ChartStyle;
  showChartGrid: boolean;
  overviewColumns: OverviewColumns;
  overviewWidgets: OverviewWidgets;
  activeBreaches?: ActiveAlertBreach[];
  onInspectProcess: (pid: number) => void;
}

function columnsGridClass(cols: OverviewColumns): string {
  switch (cols) {
    case "one":
      return "grid-cols-1";
    case "two":
      return "grid-cols-1 md:grid-cols-2";
    case "three":
      return "grid-cols-1 lg:grid-cols-2 xl:grid-cols-3";
    case "auto":
    default:
      return "grid-cols-1 lg:grid-cols-2";
  }
}

export function OverviewPage({
  system,
  processes,
  history,
  loading,
  chartStyle,
  showChartGrid,
  overviewColumns,
  overviewWidgets,
  activeBreaches = [],
  onInspectProcess,
}: OverviewPageProps) {
  const topCpu = [...processes]
    .sort((a, b) => b.cpuPercent - a.cpuPercent)
    .slice(0, 5);
  const topMemory = [...processes]
    .sort((a, b) => b.memoryBytes - a.memoryBytes)
    .slice(0, 5);

  useAppIcons([...topCpu, ...topMemory].map((p) => p.exePath));

  const breachFor = (metrics: AlertMetric[]): ActiveAlertBreach | null => {
    const matching = activeBreaches.filter((b) => metrics.includes(b.metric));
    if (matching.length === 0) return null;
    return matching.find((b) => b.severity === "critical") ?? matching[0];
  };

  const breachCardStyle = (breach: ActiveAlertBreach | null) => ({
    padding: "var(--card-padding)",
    borderColor: breach
      ? breach.severity === "critical"
        ? "var(--accent-danger)"
        : "var(--accent-warn)"
      : undefined,
  });

  const renderBreachBadge = (breach: ActiveAlertBreach | null) => {
    if (!breach) return null;
    const critical = breach.severity === "critical";
    return (
      <span
        className={`inline-flex items-center gap-1 text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded border ${
          critical
            ? "bg-rose-500/15 text-rose-500 border-rose-500/40"
            : "bg-amber-500/15 text-amber-500 border-amber-500/40"
        }`}
        title={breach.message}
      >
        <AlertTriangle className="w-3 h-3" />
        <span>{breach.ruleName}</span>
      </span>
    );
  };

  if (loading && !system) {
    return (
      <div className="p-6 text-sm text-[var(--text-secondary)]">
        Collecting system telemetry...
      </div>
    );
  }

  if (!system) {
    return (
      <div className="p-6 text-sm text-[var(--text-secondary)]">
        No telemetry data available yet.
      </div>
    );
  }

  const timestamps = history.map((h) => h.timestampMs);

  const cardStyle = { padding: "var(--card-padding)" };
  const cpuBreach = breachFor(["cpu_total"]);
  const memBreach = breachFor(["memory_percent"]);
  const diskBreach = breachFor(["disk_volume_percent"]);
  const gpuBreach = breachFor(["gpu_usage", "gpu_vram_percent", "gpu_temp_c"]);

  return (
    <div
      className="flex flex-col w-full"
      style={{ padding: "var(--page-padding)", gap: "var(--grid-gap)" }}
    >
      {/* Primary Telemetry Grid */}
      <div
        className={`grid ${columnsGridClass(overviewColumns)}`}
        style={{ gap: "var(--grid-gap)" }}
      >
        {/* CPU Card */}
        <section className="surface-card flex flex-col gap-3" style={breachCardStyle(cpuBreach)}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">
                <Cpu className="w-3.5 h-3.5" style={{ color: "var(--accent-cpu)" }} />
                <span>Processor (CPU)</span>
                {renderBreachBadge(cpuBreach)}
              </div>
              <div className="text-xs text-[var(--text-muted)] mt-0.5 truncate">
                {system.cpu.brand} • {system.cpu.physicalCores}C / {system.cpu.logicalCores}T
                {system.cpu.frequencyMhz > 0 ? ` • ${(system.cpu.frequencyMhz / 1000).toFixed(2)} GHz` : ""}
              </div>
            </div>
            <div className="text-right shrink-0">
              <div
                className="text-2xl font-semibold font-mono-num leading-none"
                style={{ color: "var(--accent-cpu)" }}
              >
                {formatPercent(system.cpu.totalUsagePercent)}
              </div>
              <div className="text-[11px] text-[var(--text-muted)] mt-1">Utilization</div>
            </div>
          </div>

          <SparklineChart
            timestamps={timestamps}
            fixedMax={100}
            styleVariant={chartStyle}
            showGrid={showChartGrid}
            formatValue={(v) => formatPercent(v)}
            series={[
              {
                label: "Total CPU",
                color: "var(--accent-cpu)",
                values: history.map((h) => h.cpuPercent),
              },
            ]}
          />

          {overviewWidgets.showPerCoreBars && (
            <div className="pt-1 border-t border-[var(--border-subtle)]">
              <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] mb-2">
                <span>Logical Cores ({system.cpu.perCore.length})</span>
                <span>0–100%</span>
              </div>
              <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
                {system.cpu.perCore.map((core) => (
                  <div
                    key={core.id}
                    className="px-1.5 py-1 surface-elevated min-w-0"
                    title={`${core.name}: ${formatPercent(core.usagePercent)} (${core.frequencyMhz} MHz)`}
                  >
                    <div className="flex items-center justify-between gap-1 text-[10px] text-[var(--text-muted)] mb-1">
                      <span className="shrink-0">C{core.id}</span>
                      <span className="font-mono-num text-[var(--text-primary)] shrink-0">
                        {Math.round(core.usagePercent)}%
                      </span>
                    </div>
                    <div className="h-1 rounded-full bg-slate-500/20 overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.min(100, core.usagePercent)}%`,
                          backgroundColor:
                            core.usagePercent > 85
                              ? "var(--accent-danger)"
                              : "var(--accent-cpu)",
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Memory Card */}
        <section className="surface-card flex flex-col gap-3" style={breachCardStyle(memBreach)}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">
                <MemoryStick className="w-3.5 h-3.5" style={{ color: "var(--accent-mem)" }} />
                <span>Memory (RAM &amp; Swap)</span>
                {renderBreachBadge(memBreach)}
              </div>
              <div className="text-xs text-[var(--text-muted)] mt-0.5 font-mono-num">
                {formatBytes(system.memory.usedBytes)} used of{" "}
                {formatBytes(system.memory.totalBytes)}
              </div>
            </div>
            <div className="text-right shrink-0">
              <div
                className="text-2xl font-semibold font-mono-num leading-none"
                style={{ color: "var(--accent-mem)" }}
              >
                {formatPercent(system.memory.usagePercent)}
              </div>
              <div className="text-[11px] text-[var(--text-muted)] mt-1">Committed</div>
            </div>
          </div>

          <SparklineChart
            timestamps={timestamps}
            fixedMax={100}
            styleVariant={chartStyle}
            showGrid={showChartGrid}
            formatValue={(v) => formatPercent(v)}
            series={[
              {
                label: "RAM Used",
                color: "var(--accent-mem)",
                values: history.map((h) => h.memoryPercent),
              },
            ]}
          />

          <div className="grid grid-cols-3 gap-2.5 pt-1 border-t border-[var(--border-subtle)] text-xs">
            <div className="px-2.5 py-2 surface-elevated">
              <div className="text-[11px] text-[var(--text-muted)]">Available</div>
              <div className="font-mono-num font-medium text-[var(--text-primary)] mt-0.5">
                {formatBytes(system.memory.availableBytes)}
              </div>
            </div>
            <div className="px-2.5 py-2 surface-elevated">
              <div className="text-[11px] text-[var(--text-muted)]">In Use</div>
              <div className="font-mono-num font-medium text-[var(--text-primary)] mt-0.5">
                {formatBytes(system.memory.usedBytes)}
              </div>
            </div>
            <div className="px-2.5 py-2 surface-elevated">
              <div className="text-[11px] text-[var(--text-muted)]">
                Swap / Pagefile
              </div>
              <div className="font-mono-num font-medium text-[var(--text-primary)] mt-0.5">
                {system.memory.swapTotalBytes > 0
                  ? `${formatBytes(system.memory.swapUsedBytes)} / ${formatBytes(system.memory.swapTotalBytes)}`
                  : "Disabled"}
              </div>
            </div>
          </div>
        </section>

        {/* Disk I/O & Volumes Card */}
        {overviewWidgets.showDiskCard && (
          <section className="surface-card flex flex-col gap-3" style={breachCardStyle(diskBreach)}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">
                  <HardDrive className="w-3.5 h-3.5" style={{ color: "var(--accent-disk)" }} />
                  <span>Disk I/O &amp; Volumes</span>
                  {renderBreachBadge(diskBreach)}
                </div>
                <div className="text-xs text-[var(--text-muted)] mt-0.5">
                  {system.disk.volumes.length} mounted volume(s)
                </div>
              </div>
              <div className="flex items-center gap-4 text-right shrink-0">
                <div>
                  <div
                    className="text-sm font-semibold font-mono-num"
                    style={{ color: "var(--accent-disk)" }}
                  >
                    {formatRate(system.disk.totalReadBytesPerSec)}
                  </div>
                  <div className="text-[10px] text-[var(--text-muted)]">Read</div>
                </div>
                <div>
                  <div
                    className="text-sm font-semibold font-mono-num"
                    style={{ color: "var(--accent-gpu)" }}
                  >
                    {formatRate(system.disk.totalWriteBytesPerSec)}
                  </div>
                  <div className="text-[10px] text-[var(--text-muted)]">Write</div>
                </div>
              </div>
            </div>

            <SparklineChart
              timestamps={timestamps}
              height={88}
              styleVariant={chartStyle}
              showGrid={showChartGrid}
              formatValue={(v) => formatRate(v)}
              series={[
                {
                  label: "Disk Read",
                  color: "var(--accent-disk)",
                  values: history.map((h) => h.diskReadBps),
                },
                {
                  label: "Disk Write",
                  color: "var(--accent-gpu)",
                  values: history.map((h) => h.diskWriteBps),
                },
              ]}
            />

            <div className="pt-1 border-t border-[var(--border-subtle)] flex flex-col gap-2 max-h-64 overflow-y-auto pr-1">
              {system.disk.volumes.map((vol) => {
                const showKind =
                  vol.kind && vol.kind.toLowerCase() !== "unknown";
                return (
                  <div key={vol.mountPoint} className="text-xs">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="font-medium text-[var(--text-primary)] truncate">
                        {vol.mountPoint}{" "}
                        <span className="text-[var(--text-muted)] font-normal">
                          {vol.name !== vol.mountPoint ? `(${vol.name}) ` : ""}•{" "}
                          {vol.fileSystem || "FS"}
                          {showKind ? ` • ${vol.kind}` : ""}
                        </span>
                      </span>
                      <span className="font-mono-num text-[var(--text-secondary)] shrink-0">
                        {formatBytes(vol.usedBytes)} / {formatBytes(vol.totalBytes)} (
                        {Math.round(vol.usagePercent)}%)
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-500/20 overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.min(100, vol.usagePercent)}%`,
                          backgroundColor:
                            vol.usagePercent > 90
                              ? "var(--accent-danger)"
                              : "var(--accent-disk)",
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Network Card */}
        {overviewWidgets.showNetworkCard && (
          <section className="surface-card flex flex-col gap-3" style={cardStyle}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">
                  <Network className="w-3.5 h-3.5" style={{ color: "var(--accent-net)" }} />
                  <span>Network Throughput</span>
                </div>
                <div className="text-xs text-[var(--text-muted)] mt-0.5">
                  {system.network.interfaces.length} active interface(s)
                </div>
              </div>
              <div className="flex items-center gap-4 text-right shrink-0">
                <div>
                  <div
                    className="text-sm font-semibold font-mono-num"
                    style={{ color: "var(--accent-net)" }}
                  >
                    {formatRate(system.network.totalRxBytesPerSec)}
                  </div>
                  <div className="text-[10px] text-[var(--text-muted)]">Download</div>
                </div>
                <div>
                  <div
                    className="text-sm font-semibold font-mono-num"
                    style={{ color: "var(--accent-cpu)" }}
                  >
                    {formatRate(system.network.totalTxBytesPerSec)}
                  </div>
                  <div className="text-[10px] text-[var(--text-muted)]">Upload</div>
                </div>
              </div>
            </div>

            <SparklineChart
              timestamps={timestamps}
              height={88}
              styleVariant={chartStyle}
              showGrid={showChartGrid}
              formatValue={(v) => formatRate(v)}
              series={[
                {
                  label: "Receive",
                  color: "var(--accent-net)",
                  values: history.map((h) => h.netRxBps),
                },
                {
                  label: "Transmit",
                  color: "var(--accent-cpu)",
                  values: history.map((h) => h.netTxBps),
                },
              ]}
            />

            <div className="pt-1 border-t border-[var(--border-subtle)] flex flex-col gap-1.5 max-h-48 overflow-y-auto pr-1">
              {system.network.interfaces.slice(0, 8).map((iface) => (
                <div
                  key={iface.name}
                  className="flex items-center justify-between gap-3 px-2.5 py-1.5 surface-elevated text-xs"
                >
                  <span className="font-medium text-[var(--text-primary)] truncate">
                    {iface.name}
                  </span>
                  <span className="font-mono-num text-[var(--text-secondary)] shrink-0">
                    ↓ {formatRate(iface.rxBytesPerSec)} • ↑{" "}
                    {formatRate(iface.txBytesPerSec)}
                  </span>
                </div>
              ))}
              {system.network.interfaces.length === 0 && (
                <div className="text-xs text-[var(--text-muted)]">
                  No active network interfaces detected.
                </div>
              )}
            </div>
          </section>
        )}
      </div>

      {/* GPU Row */}
      {overviewWidgets.showGpuSection && (
        <section className="surface-card" style={breachCardStyle(gpuBreach)}>
          <div className="flex items-center justify-between mb-3">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">
              <Monitor className="w-3.5 h-3.5" style={{ color: "var(--accent-gpu)" }} />
              <span>Graphics Processors (GPU)</span>
              {renderBreachBadge(gpuBreach)}
            </div>
            {system.gpus.length === 0 && (
              <span className="text-xs text-[var(--text-muted)]">
                No hardware GPU counters exposed on this host
              </span>
            )}
          </div>

          {system.gpus.length > 0 ? (
            <div
              className="grid grid-cols-1 md:grid-cols-2"
              style={{ gap: "var(--grid-gap)" }}
            >
              {system.gpus.map((gpu, idx) => {
                const vramPct =
                  gpu.usedMemoryBytes !== null &&
                  gpu.totalMemoryBytes !== null &&
                  gpu.totalMemoryBytes > 0
                    ? (gpu.usedMemoryBytes / gpu.totalMemoryBytes) * 100
                    : null;
                return (
                  <div
                    key={`${gpu.name}-${idx}`}
                    className="p-3 surface-elevated flex flex-col gap-2.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-[var(--text-primary)] truncate">
                          {gpu.name}
                        </div>
                        <div className="text-xs text-[var(--text-muted)]">
                          {gpu.vendor}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div
                          className="text-lg font-semibold font-mono-num"
                          style={{ color: "var(--accent-gpu)" }}
                        >
                          {gpu.usagePercent !== null
                            ? formatPercent(gpu.usagePercent)
                            : "N/A"}
                        </div>
                        <div className="text-[10px] text-[var(--text-muted)]">
                          3D / Compute
                        </div>
                      </div>
                    </div>

                    {idx === 0 && history.some((h) => h.gpuPercent !== null) && (
                      <SparklineChart
                        timestamps={timestamps}
                        height={56}
                        fixedMax={100}
                        styleVariant={chartStyle}
                        showGrid={showChartGrid}
                        formatValue={(v) => formatPercent(v)}
                        series={[
                          {
                            label: "GPU",
                            color: "var(--accent-gpu)",
                            values: history.map((h) => h.gpuPercent ?? 0),
                          },
                        ]}
                      />
                    )}

                    {gpu.totalMemoryBytes !== null && (
                      <div className="text-xs">
                        <div className="flex items-center justify-between text-[var(--text-secondary)] mb-1">
                          <span>Dedicated VRAM</span>
                          <span className="font-mono-num">
                            {formatBytes(gpu.usedMemoryBytes)} /{" "}
                            {formatBytes(gpu.totalMemoryBytes)}
                          </span>
                        </div>
                        {vramPct !== null && (
                          <div className="h-1.5 rounded-full bg-slate-500/20 overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all duration-300"
                              style={{
                                width: `${Math.min(100, vramPct)}%`,
                                backgroundColor: "var(--accent-gpu)",
                              }}
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {(gpu.temperatureC != null ||
                      gpu.fanSpeedPercent != null ||
                      gpu.coreClockMhz != null ||
                      gpu.memoryClockMhz != null ||
                      gpu.powerDrawWatts != null) && (
                      <div className="flex flex-wrap gap-1.5 pt-1 text-[11px]">
                        {gpu.temperatureC != null && (
                          <div className="flex-1 min-w-fit px-2.5 py-1.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex flex-col whitespace-nowrap">
                            <span className="text-[9px] uppercase tracking-wider text-[var(--text-muted)]">
                              Temp
                            </span>
                            <span
                              className={`font-mono-num font-semibold ${
                                gpu.temperatureC >= 85
                                  ? "text-rose-500"
                                  : gpu.temperatureC >= 78
                                    ? "text-amber-500"
                                    : "text-[var(--text-primary)]"
                              }`}
                            >
                              {Math.round(gpu.temperatureC)}°C
                            </span>
                          </div>
                        )}
                        {gpu.fanSpeedPercent != null && (
                          <div className="flex-1 min-w-fit px-2.5 py-1.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex flex-col whitespace-nowrap">
                            <span className="text-[9px] uppercase tracking-wider text-[var(--text-muted)]">
                              Fan
                            </span>
                            <span className="font-mono-num font-semibold text-[var(--text-primary)]">
                              {Math.round(gpu.fanSpeedPercent)}%
                            </span>
                          </div>
                        )}
                        {(gpu.coreClockMhz != null || gpu.memoryClockMhz != null) && (
                          <div className="flex-1 min-w-fit px-2.5 py-1.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex flex-col whitespace-nowrap">
                            <span className="text-[9px] uppercase tracking-wider text-[var(--text-muted)]">
                              Clocks
                            </span>
                            <span className="font-mono-num font-semibold text-[var(--text-primary)]">
                              {gpu.coreClockMhz ?? "—"}
                              {gpu.memoryClockMhz != null ? ` / ${gpu.memoryClockMhz}` : ""}{" "}
                              <span className="text-[9px] font-normal text-[var(--text-muted)]">
                                MHz
                              </span>
                            </span>
                          </div>
                        )}
                        {gpu.powerDrawWatts != null && (
                          <div className="flex-1 min-w-fit px-2.5 py-1.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex flex-col whitespace-nowrap">
                            <span className="text-[9px] uppercase tracking-wider text-[var(--text-muted)]">
                              Power
                            </span>
                            <span className="font-mono-num font-semibold text-[var(--text-primary)]">
                              {gpu.powerDrawWatts.toFixed(0)}W
                              {gpu.powerLimitWatts != null
                                ? ` / ${gpu.powerLimitWatts.toFixed(0)}W`
                                : ""}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="text-xs text-[var(--text-muted)] py-1">
              Windows hosts expose GPU usage &amp; dedicated VRAM via DXGI/PDH counters; headless virtualized environments may omit GPU counters.
            </div>
          )}
        </section>
      )}

      {/* Top Consumers Strip */}
      {overviewWidgets.showTopConsumers && (
        <div
          className="grid grid-cols-1 lg:grid-cols-2"
          style={{ gap: "var(--grid-gap)" }}
        >
          <section className="surface-card" style={cardStyle}>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-xs font-medium uppercase tracking-wider text-[var(--text-secondary)]">
                Top CPU Consumers
              </h2>
              <span className="text-[11px] text-[var(--text-muted)]">
                Click to inspect
              </span>
            </div>
            <div className="flex flex-col divide-y divide-[var(--border-subtle)]">
              {topCpu.map((p) => (
                <button
                  key={p.pid}
                  type="button"
                  onClick={() => onInspectProcess(p.pid)}
                  className="py-2 px-2 -mx-2 rounded flex items-center justify-between gap-3 text-left hover:bg-[var(--bg-hover)] transition-colors cursor-pointer group"
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <AppIcon
                      path={p.exePath}
                      name={p.name}
                      kind="process"
                      isSystem={p.pid <= 4}
                      size={16}
                    />
                    <span className="text-xs font-medium text-[var(--text-primary)] truncate">
                      {p.name}
                    </span>
                    <span className="text-[11px] font-mono-num text-[var(--text-muted)] shrink-0">
                      PID {p.pid}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className="text-xs font-mono-num font-medium"
                      style={{ color: "var(--accent-cpu)" }}
                    >
                      {formatPercent(p.cpuPercent)}
                    </span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-[var(--text-muted)] opacity-0 group-hover:opacity-100 transition-opacity" />
                  </div>
                </button>
              ))}
            </div>
          </section>

          <section className="surface-card" style={cardStyle}>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-xs font-medium uppercase tracking-wider text-[var(--text-secondary)]">
                Top Memory Consumers
              </h2>
              <span className="text-[11px] text-[var(--text-muted)]">
                Click to inspect
              </span>
            </div>
            <div className="flex flex-col divide-y divide-[var(--border-subtle)]">
              {topMemory.map((p) => (
                <button
                  key={p.pid}
                  type="button"
                  onClick={() => onInspectProcess(p.pid)}
                  className="py-2 px-2 -mx-2 rounded flex items-center justify-between gap-3 text-left hover:bg-[var(--bg-hover)] transition-colors cursor-pointer group"
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <AppIcon
                      path={p.exePath}
                      name={p.name}
                      kind="process"
                      isSystem={p.pid <= 4}
                      size={16}
                    />
                    <span className="text-xs font-medium text-[var(--text-primary)] truncate">
                      {p.name}
                    </span>
                    <span className="text-[11px] font-mono-num text-[var(--text-muted)] shrink-0">
                      PID {p.pid}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className="text-xs font-mono-num font-medium"
                      style={{ color: "var(--accent-mem)" }}
                    >
                      {formatBytes(p.memoryBytes)}
                    </span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-[var(--text-muted)] opacity-0 group-hover:opacity-100 transition-opacity" />
                  </div>
                </button>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
