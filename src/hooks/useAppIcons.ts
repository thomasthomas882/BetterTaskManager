import { useEffect, useSyncExternalStore } from "react";
import { getAppIcons } from "../lib/tauri";

const iconCache = new Map<string, string | null>();
const inFlight = new Set<string>();
const listeners = new Set<() => void>();

let cacheVersion = 0;

function emit() {
  cacheVersion += 1;
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): number {
  return cacheVersion;
}

const CHUNK_SIZE = 48;

/**
 * Fetches and caches native application icons in batches for all unseen executable/command paths.
 * Cached hits trigger zero IPC calls and zero extra re-renders across telemetry refreshes.
 */
export function useAppIcons(paths: ReadonlyArray<string | null | undefined>): void {
  const missing: string[] = [];
  const seen = new Set<string>();

  for (const raw of paths) {
    if (!raw) continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (seen.has(trimmed) || iconCache.has(trimmed) || inFlight.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    missing.push(trimmed);
  }

  const missingKey = missing.join("\n");

  useEffect(() => {
    if (!missingKey) return;
    const queue = missingKey.split("\n").filter(Boolean);
    const toFetch = queue.filter((p) => !iconCache.has(p) && !inFlight.has(p));
    if (toFetch.length === 0) return;

    for (const p of toFetch) {
      inFlight.add(p);
    }

    let cancelled = false;

    const runChunks = async () => {
      for (let i = 0; i < toFetch.length; i += CHUNK_SIZE) {
        const chunk = toFetch.slice(i, i + CHUNK_SIZE);
        try {
          const map = await getAppIcons(chunk);
          for (const key of chunk) {
            iconCache.set(key, map[key] ?? null);
            inFlight.delete(key);
          }
          if (!cancelled) {
            emit();
          }
        } catch {
          for (const key of chunk) {
            iconCache.set(key, null);
            inFlight.delete(key);
          }
        }
      }
    };

    void runChunks();

    return () => {
      cancelled = true;
    };
  }, [missingKey]);
}

/**
 * Returns a cached PNG/SVG data URI for the given executable/command path, or null while
 * loading / when no embedded native icon exists (triggering a crisp semantic fallback icon).
 */
export function useAppIcon(path?: string | null): string | null {
  useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  if (!path) return null;
  const trimmed = path.trim();
  if (!trimmed) return null;
  return iconCache.get(trimmed) ?? null;
}
