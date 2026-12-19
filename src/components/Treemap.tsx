import { useEffect, useMemo, useRef, useState } from "react";
import type { DiskTreeNode } from "../types/models";
import { computeTreemapLayout } from "../lib/treemap";
import { formatBytes, formatPercent } from "../lib/format";

interface TreemapProps {
  parentNode: DiskTreeNode;
  selectedPath: string | null;
  onSelectNode: (node: DiskTreeNode) => void;
  onZoomFolder: (path: string) => void;
}

export function Treemap({
  parentNode,
  selectedPath,
  onSelectNode,
  onZoomFolder,
}: TreemapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [dims, setDims] = useState({ width: 720, height: 320 });
  const [hovered, setHovered] = useState<{
    node: DiskTreeNode;
    pct: number;
    mouseX: number;
    mouseY: number;
  } | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setDims({ width: rect.width, height: rect.height });
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    setHovered(null);
  }, [parentNode.path]);

  const rects = useMemo(
    () =>
      computeTreemapLayout(
        parentNode.children,
        parentNode.sizeBytes,
        dims.width,
        dims.height
      ),
    [parentNode.children, parentNode.sizeBytes, dims.width, dims.height]
  );

  return (
    <div
      ref={containerRef}
      className="relative w-full h-[340px] xl:h-[380px] rounded-md overflow-hidden border border-[var(--border-subtle)] bg-[var(--bg-elevated)] select-none"
      onMouseLeave={() => setHovered(null)}
    >
      {rects.length === 0 ? (
        <div className="h-full flex items-center justify-center text-xs text-[var(--text-muted)]">
          This folder is empty or contains zero-byte files only.
        </div>
      ) : (
        rects.map((r) => {
          const w = Math.max(0, r.width - 2);
          const h = Math.max(0, r.height - 2);
          if (w < 1 || h < 1) return null;

          const isSelected = selectedPath === r.node.path;
          const isHovered = hovered?.node.path === r.node.path;
          const showTitle = w >= 56 && h >= 26;
          const showSize = w >= 70 && h >= 44;

          return (
            <button
              key={r.node.path}
              type="button"
              onClick={() => {
                if (r.node.isAggregated) {
                  onSelectNode(r.node);
                } else if (r.node.isDir) {
                  onZoomFolder(r.node.path);
                } else {
                  onSelectNode(r.node);
                }
              }}
              onMouseMove={(e) => {
                const bounds = containerRef.current?.getBoundingClientRect();
                if (!bounds) return;
                setHovered({
                  node: r.node,
                  pct: r.percentOfParent,
                  mouseX: e.clientX - bounds.left,
                  mouseY: e.clientY - bounds.top,
                });
              }}
              style={{
                left: r.x + 1,
                top: r.y + 1,
                width: w,
                height: h,
                backgroundColor: r.color,
                opacity: isHovered ? 0.96 : 0.88,
              }}
              className={`absolute flex flex-col items-start justify-start rounded-[3px] text-left p-2 overflow-hidden transition-opacity cursor-pointer border ${
                isSelected
                  ? "border-white ring-1 ring-white/80 z-10"
                  : isHovered
                    ? "border-white/75 z-10"
                    : "border-black/25"
              }`}
            >
              {showTitle && (
                <div className="w-full text-[11px] font-medium text-white leading-tight truncate drop-shadow-sm">
                  {r.node.name}
                </div>
              )}
              {showSize && (
                <div className="w-full text-[10px] font-mono-num text-white/85 mt-0.5 truncate">
                  {formatBytes(r.node.sizeBytes)} ({formatPercent(r.percentOfParent, 1)})
                </div>
              )}
            </button>
          );
        })
      )}

      {/* Interactive Tooltip */}
      {hovered && (
        <div
          className="pointer-events-none absolute z-20 max-w-xs px-2.5 py-2 rounded-md shadow-lg surface-elevated text-[11px]"
          style={{
            left:
              hovered.mouseX > dims.width * 0.58
                ? undefined
                : Math.min(dims.width - 210, hovered.mouseX + 12),
            right:
              hovered.mouseX > dims.width * 0.58
                ? Math.max(8, dims.width - hovered.mouseX + 12)
                : undefined,
            top:
              hovered.mouseY > dims.height * 0.6
                ? undefined
                : Math.min(dims.height - 90, hovered.mouseY + 12),
            bottom:
              hovered.mouseY > dims.height * 0.6
                ? Math.max(8, dims.height - hovered.mouseY + 12)
                : undefined,
          }}
        >
          <div className="font-semibold text-[var(--text-primary)] truncate">
            {hovered.node.name}
          </div>
          {!hovered.node.isAggregated && (
            <div className="font-mono-num text-[10px] text-[var(--text-muted)] truncate mt-0.5">
              {hovered.node.path}
            </div>
          )}
          <div className="flex items-center justify-between gap-3 mt-1.5 font-mono-num">
            <span className="text-[var(--text-primary)] font-medium">
              {formatBytes(hovered.node.sizeBytes)}
            </span>
            <span className="text-[var(--text-secondary)]">
              {formatPercent(hovered.pct, 1)}
            </span>
          </div>
          <div className="text-[10px] text-[var(--text-muted)] mt-1">
            {hovered.node.isDir
              ? `${hovered.node.fileCount} files • Click to zoom in`
              : hovered.node.isAggregated
                ? `${hovered.node.fileCount} items combined`
                : "File • Click to select"}
          </div>
        </div>
      )}
    </div>
  );
}
