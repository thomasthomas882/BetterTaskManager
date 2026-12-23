import { useEffect } from "react";
import { AlertTriangle, X } from "lucide-react";
import type { ProcessSummary } from "../types/models";

interface ProcessActionModalProps {
  process: ProcessSummary | null;
  force: boolean;
  isTree?: boolean;
  childCount: number;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ProcessActionModal({
  process,
  force,
  isTree = false,
  childCount,
  busy,
  onCancel,
  onConfirm,
}: ProcessActionModalProps) {
  useEffect(() => {
    if (!process) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [process, busy, onCancel]);

  if (!process) return null;

  const title = isTree
    ? "Kill Process Tree"
    : force
      ? "Force Kill Process"
      : "End Task";
  const confirmLabel = isTree
    ? "Kill Tree"
    : force
      ? "Force Kill"
      : "End Task";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="proc-action-title"
    >
      <div className="w-full max-w-md rounded-lg surface-card shadow-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle
              className={`w-4 h-4 ${force || isTree ? "text-rose-400" : "text-amber-400"}`}
            />
            <h2
              id="proc-action-title"
              className="text-sm font-semibold text-[var(--text-primary)]"
            >
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 flex flex-col gap-3 text-xs text-[var(--text-secondary)]">
          <p>
            Are you sure you want to{" "}
            <strong className="text-[var(--text-primary)]">
              {isTree
                ? "terminate the entire process tree for"
                : force
                  ? "force terminate"
                  : "end"}
            </strong>{" "}
            <span className="font-semibold text-[var(--text-primary)]">
              {process.name}
            </span>{" "}
            (<span className="font-mono-num">PID {process.pid}</span>)?
          </p>

          <p className="leading-relaxed">
            {isTree
              ? "Kill Process Tree stops descendant child processes bottom-up before terminating the parent process. Better Task Manager and its ancestor processes are protected."
              : force
                ? "Force Kill immediately terminates the process without giving it a chance to save open files or flush state."
                : "End Task requests a graceful close first (WM_CLOSE on Windows / SIGTERM on Unix), falling back if no top-level window exists."}
          </p>

          {childCount > 0 && (
            <div className="px-3 py-2 rounded bg-amber-500/10 border border-amber-500/25 text-amber-300">
              {isTree ? "This will also target " : "Note: This process currently has "}
              <span className="font-mono-num font-semibold">{childCount}</span>{" "}
              direct child process(es){isTree ? " and all of their descendants." : "."}
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="h-8 px-3 rounded-md text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`h-8 px-3.5 rounded-md text-xs font-semibold text-white cursor-pointer disabled:opacity-50 ${
              force || isTree
                ? "bg-rose-600 hover:bg-rose-500"
                : "bg-amber-600 hover:bg-amber-500"
            }`}
          >
            {busy ? "Working..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
