import type {
  MatchMode,
  ProcessPriority,
  StructuredAppError,
  UnitSystem,
} from "../types/models";

let currentUnitSystem: UnitSystem = "binary";
let currentUse24Hour = true;

export function setFormattingPreferences(prefs: {
  unitSystem: UnitSystem;
  use24HourTime: boolean;
}): void {
  currentUnitSystem = prefs.unitSystem;
  currentUse24Hour = prefs.use24HourTime;
}

export function formatBytes(bytes: number | null | undefined, decimals = 1): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) {
    return "—";
  }
  const base = currentUnitSystem === "decimal" ? 1000 : 1024;
  if (bytes < base) {
    return `${Math.round(bytes)} B`;
  }
  const units =
    currentUnitSystem === "iec"
      ? ["KiB", "MiB", "GiB", "TiB", "PiB"]
      : currentUnitSystem === "decimal"
        ? ["kB", "MB", "GB", "TB", "PB"]
        : ["KB", "MB", "GB", "TB", "PB"];
  let value = bytes / base;
  let unitIdx = 0;
  while (value >= base && unitIdx < units.length - 1) {
    value /= base;
    unitIdx++;
  }
  const fixed = value >= 100 ? 0 : decimals;
  return `${value.toFixed(fixed)} ${units[unitIdx]}`;
}

export function formatRate(bytesPerSec: number | null | undefined): string {
  if (bytesPerSec === null || bytesPerSec === undefined || !Number.isFinite(bytesPerSec)) {
    return "—";
  }
  if (bytesPerSec === 0) {
    return "0 B/s";
  }
  return `${formatBytes(bytesPerSec, 1)}/s`;
}

export function formatPercent(value: number | null | undefined, decimals = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  return `${value.toFixed(decimals)}%`;
}

export function formatUptime(totalSecs: number): string {
  const secs = Math.max(0, Math.floor(totalSecs));
  const days = Math.floor(secs / 86400);
  const hours = Math.floor((secs % 86400) / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  const remSecs = secs % 60;

  if (days > 0) {
    return `${days}d ${hours}h ${mins}m`;
  }
  if (hours > 0) {
    return `${hours}h ${mins}m ${remSecs}s`;
  }
  if (mins > 0) {
    return `${mins}m ${remSecs}s`;
  }
  return `${remSecs}s`;
}

export function formatRelativeAge(epochSecs: number | null | undefined): string {
  if (epochSecs === null || epochSecs === undefined) {
    return "—";
  }
  const nowSecs = Math.floor(Date.now() / 1000);
  const diff = Math.max(0, nowSecs - epochSecs);
  if (diff < 60) return "Just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  const days = Math.floor(diff / 86400);
  if (days < 365) return `${days}d ago`;
  return `${Math.floor(days / 365)}y ago`;
}

export function formatTimeShort(timestampMs: number): string {
  const d = new Date(timestampMs);
  return d.toLocaleTimeString([], {
    hour12: !currentUse24Hour,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function formatDateTimeShort(timestampMs: number): string {
  const d = new Date(timestampMs);
  const datePart = d.toLocaleDateString([], { month: "short", day: "numeric" });
  const timePart = d.toLocaleTimeString([], {
    hour12: !currentUse24Hour,
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${datePart}, ${timePart}`;
}

export const SETTABLE_PRIORITIES: ProcessPriority[] = [
  "idle",
  "below_normal",
  "normal",
  "above_normal",
  "high",
];

export function priorityLabel(priority: ProcessPriority | null | undefined): string {
  switch (priority) {
    case "idle":
      return "Idle";
    case "below_normal":
      return "Below Normal";
    case "normal":
      return "Normal";
    case "above_normal":
      return "Above Normal";
    case "high":
      return "High";
    case "realtime":
      return "Realtime";
    default:
      return "Unknown";
  }
}

export function priorityBadgeClass(priority: ProcessPriority | null | undefined): string {
  switch (priority) {
    case "high":
      return "bg-amber-500/15 text-amber-500 border-amber-500/30";
    case "above_normal":
      return "bg-sky-500/15 text-sky-500 border-sky-500/30";
    case "realtime":
      return "bg-rose-500/15 text-rose-500 border-rose-500/30";
    case "below_normal":
    case "idle":
      return "bg-slate-500/15 text-slate-400 border-slate-500/30";
    case "normal":
      return "bg-emerald-500/12 text-emerald-500 border-emerald-500/25";
    default:
      return "bg-slate-500/10 text-slate-500 border-slate-500/20";
  }
}

export function statusBadgeClass(status: string): string {
  const lower = status.toLowerCase();
  if (lower.includes("run")) {
    return "bg-emerald-500/12 text-emerald-500 border-emerald-500/25";
  }
  if (lower.includes("sleep") || lower.includes("idle")) {
    return "bg-slate-500/12 text-slate-400 border-slate-500/25";
  }
  if (lower.includes("stop") || lower.includes("suspend")) {
    return "bg-amber-500/12 text-amber-500 border-amber-500/25";
  }
  if (lower.includes("zombie") || lower.includes("dead")) {
    return "bg-rose-500/12 text-rose-500 border-rose-500/25";
  }
  return "bg-slate-500/12 text-slate-400 border-slate-500/25";
}

export function matchModeLabel(mode: MatchMode): string {
  switch (mode) {
    case "exact":
      return "Exact";
    case "substring":
      return "Contains";
    case "regex":
      return "Regex";
  }
}

// JavaScript bitwise operators truncate to 32-bit signed ints, so use BigInt for cores >= 32.
export function maskToCoreIndices(mask: number, maxCores = 53): number[] {
  if (!Number.isFinite(mask) || mask <= 0) return [];
  const big = BigInt(Math.floor(mask));
  const limit = Math.min(maxCores, 53);
  const out: number[] = [];
  for (let i = 0; i < limit; i++) {
    if ((big & (1n << BigInt(i))) !== 0n) {
      out.push(i);
    }
  }
  return out;
}

export function coreIndicesToMask(cores: Iterable<number>): number {
  let big = 0n;
  for (const idx of cores) {
    if (idx >= 0 && idx < 53) {
      big |= 1n << BigInt(idx);
    }
  }
  return Number(big);
}

export function defaultAllCoresMask(coreCount: number): number {
  const clamped = Math.max(1, Math.min(53, coreCount));
  return Number((1n << BigInt(clamped)) - 1n);
}

export function formatMaskHex(mask: number | null | undefined): string {
  if (mask === null || mask === undefined || !Number.isFinite(mask)) {
    return "—";
  }
  return `0x${BigInt(Math.max(0, Math.floor(mask))).toString(16).toUpperCase()}`;
}

export function formatAffinityMask(
  mask: number | null | undefined,
  systemMask?: number | null
): string {
  if (mask === null || mask === undefined) {
    return "Unavailable";
  }
  const active = maskToCoreIndices(mask, 53);
  if (active.length === 0) {
    return formatMaskHex(mask);
  }

  const ranges: string[] = [];
  let start = active[0];
  let end = active[0];
  for (let i = 1; i < active.length; i++) {
    if (active[i] === end + 1) {
      end = active[i];
    } else {
      ranges.push(start === end ? `${start}` : `${start}-${end}`);
      start = active[i];
      end = active[i];
    }
  }
  ranges.push(start === end ? `${start}` : `${start}-${end}`);

  const sysCount =
    systemMask !== null && systemMask !== undefined
      ? maskToCoreIndices(systemMask, 53).length
      : 0;
  const countText =
    sysCount > 0 ? `${active.length} of ${sysCount} cores` : `${active.length} cores`;
  return `Cores ${ranges.join(", ")} (${countText})`;
}

export function parseAppError(err: unknown): StructuredAppError {
  if (typeof err === "object" && err !== null) {
    const obj = err as Record<string, unknown>;
    if (typeof obj.message === "string") {
      return {
        code: typeof obj.code === "string" ? obj.code : "ERROR",
        message: obj.message,
        hint: typeof obj.hint === "string" ? obj.hint : null,
        isPermissionDenied: Boolean(obj.isPermissionDenied),
      };
    }
  }
  if (typeof err === "string") {
    try {
      const parsed = JSON.parse(err) as StructuredAppError;
      if (parsed && typeof parsed.message === "string") {
        return parsed;
      }
    } catch {
      // Plain text error string
    }
    return { code: "ERROR", message: err };
  }
  if (err instanceof Error) {
    return { code: "ERROR", message: err.message };
  }
  return { code: "ERROR", message: "An unexpected error occurred." };
}
