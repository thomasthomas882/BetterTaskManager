import { useCallback, useEffect, useRef, useState } from "react";
import { getHostInfo, getTelemetrySnapshot } from "../lib/tauri";
import type {
  HistoryPoint,
  HostInfo,
  StructuredAppError,
  TelemetrySnapshot,
} from "../types/models";
import { parseAppError } from "../lib/format";

const MAX_HISTORY_POINTS = 60;

export function useTelemetry(refreshIntervalMs: number) {
  const [hostInfo, setHostInfo] = useState<HostInfo | null>(null);
  const [snapshot, setSnapshot] = useState<TelemetrySnapshot | null>(null);
  const [history, setHistory] = useState<HistoryPoint[]>([]);
  const [paused, setPaused] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<StructuredAppError | null>(null);

  const isFetchingRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    getHostInfo()
      .then((info) => {
        if (mountedRef.current) setHostInfo(info);
      })
      .catch((err) => {
        if (mountedRef.current) setError(parseAppError(err));
      });
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fetchTick = useCallback(async () => {
    if (isFetchingRef.current) {
      return;
    }
    isFetchingRef.current = true;
    try {
      const next = await getTelemetrySnapshot();
      if (!mountedRef.current) return;

      setSnapshot(next);
      setError(null);
      setLoading(false);

      const primaryGpu = next.system.gpus.find((g) => g.usagePercent !== null);
      const point: HistoryPoint = {
        timestampMs: next.system.timestampMs,
        cpuPercent: next.system.cpu.totalUsagePercent,
        memoryPercent: next.system.memory.usagePercent,
        diskReadBps: next.system.disk.totalReadBytesPerSec,
        diskWriteBps: next.system.disk.totalWriteBytesPerSec,
        netRxBps: next.system.network.totalRxBytesPerSec,
        netTxBps: next.system.network.totalTxBytesPerSec,
        gpuPercent: primaryGpu?.usagePercent ?? null,
      };

      setHistory((prev) => {
        const appended = [...prev, point];
        return appended.length > MAX_HISTORY_POINTS
          ? appended.slice(appended.length - MAX_HISTORY_POINTS)
          : appended;
      });
    } catch (err) {
      if (mountedRef.current) {
        setError(parseAppError(err));
        setLoading(false);
      }
    } finally {
      isFetchingRef.current = false;
    }
  }, []);

  useEffect(() => {
    fetchTick();
  }, [fetchTick]);

  useEffect(() => {
    if (paused) return undefined;
    const id = window.setInterval(() => {
      void fetchTick();
    }, Math.max(500, refreshIntervalMs));
    return () => window.clearInterval(id);
  }, [paused, refreshIntervalMs, fetchTick]);

  const togglePause = useCallback(() => {
    setPaused((p) => !p);
  }, []);

  return {
    hostInfo,
    snapshot,
    history,
    paused,
    loading,
    error,
    togglePause,
    refreshNow: fetchTick,
  };
}
