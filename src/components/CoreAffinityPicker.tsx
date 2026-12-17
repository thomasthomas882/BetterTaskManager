import {
  coreIndicesToMask,
  defaultAllCoresMask,
  formatAffinityMask,
  formatMaskHex,
  maskToCoreIndices,
} from "../lib/format";

interface CoreAffinityPickerProps {
  logicalCores: number;
  value: number;
  disabled?: boolean;
  onChange: (nextMask: number) => void;
}

export function CoreAffinityPicker({
  logicalCores,
  value,
  disabled = false,
  onChange,
}: CoreAffinityPickerProps) {
  const count = Math.max(1, Math.min(53, logicalCores));
  const activeSet = new Set(maskToCoreIndices(value, count));

  const toggleCore = (idx: number) => {
    if (disabled) return;
    const next = new Set(activeSet);
    if (next.has(idx)) {
      if (next.size === 1) return; // Never leave zero cores enabled
      next.delete(idx);
    } else {
      next.add(idx);
    }
    onChange(coreIndicesToMask(next));
  };

  const applyPreset = (predicate: (idx: number) => boolean) => {
    if (disabled) return;
    const next: number[] = [];
    for (let i = 0; i < count; i++) {
      if (predicate(i)) next.push(i);
    }
    if (next.length > 0) {
      onChange(coreIndicesToMask(next));
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange(defaultAllCoresMask(count))}
            className="px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-45 cursor-pointer"
          >
            All
          </button>
          {count >= 2 && (
            <>
              <button
                type="button"
                disabled={disabled}
                onClick={() => applyPreset((i) => i < Math.floor(count / 2))}
                className="px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-45 cursor-pointer"
              >
                First Half
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => applyPreset((i) => i >= Math.floor(count / 2))}
                className="px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-45 cursor-pointer"
              >
                Second Half
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => applyPreset((i) => i % 2 === 0)}
                className="px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-45 cursor-pointer"
              >
                Even
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => applyPreset((i) => i % 2 === 1)}
                className="px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-45 cursor-pointer"
              >
                Odd
              </button>
            </>
          )}
        </div>
        <span className="font-mono-num text-[10px] text-[var(--text-muted)]">
          Mask {formatMaskHex(value)}
        </span>
      </div>

      <div className="grid grid-cols-4 sm:grid-cols-8 gap-1">
        {Array.from({ length: count }, (_, idx) => {
          const checked = activeSet.has(idx);
          return (
            <button
              key={idx}
              type="button"
              disabled={disabled}
              onClick={() => toggleCore(idx)}
              className={`h-7 rounded text-[11px] font-mono-num font-medium border transition-colors cursor-pointer disabled:opacity-50 ${
                checked
                  ? "bg-sky-500/20 border-sky-500/50 text-sky-400"
                  : "bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              C{idx}
            </button>
          );
        })}
      </div>

      <div className="text-[10px] font-mono-num text-[var(--text-muted)]">
        {formatAffinityMask(value)}
      </div>
    </div>
  );
}
