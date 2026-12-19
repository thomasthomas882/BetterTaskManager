import type { DiskTreeNode } from "../types/models";

export interface TreemapRect {
  node: DiskTreeNode;
  x: number;
  y: number;
  width: number;
  height: number;
  percentOfParent: number;
  color: string;
}

const ARCHIVE_EXTS = new Set(["zip", "7z", "rar", "tar", "gz", "xz", "iso"]);
const MEDIA_EXTS = new Set([
  "mp4",
  "mkv",
  "mov",
  "avi",
  "webm",
  "mp3",
  "wav",
  "flac",
  "png",
  "jpg",
  "jpeg",
  "webp",
  "psd",
]);
const BINARY_EXTS = new Set([
  "exe",
  "dll",
  "sys",
  "msi",
  "so",
  "dylib",
  "bin",
  "dat",
  "pak",
  "rlib",
]);
const LOG_TEMP_EXTS = new Set(["tmp", "temp", "log", "bak", "dmp", "old", "cache"]);

const FOLDER_SHADES = [
  "#0284c7",
  "#0f766e",
  "#1d4ed8",
  "#0e7490",
  "#0369a1",
  "#15803d",
  "#334155",
  "#047857",
];

export function colorForDiskNode(node: DiskTreeNode, folderIndex = 0): string {
  if (node.isAggregated) {
    return "#475569";
  }
  if (node.isDir) {
    return FOLDER_SHADES[folderIndex % FOLDER_SHADES.length];
  }
  const ext = node.extension?.toLowerCase() ?? "";
  if (LOG_TEMP_EXTS.has(ext)) return "#d97706";
  if (MEDIA_EXTS.has(ext)) return "#0d9488";
  if (ARCHIVE_EXTS.has(ext)) return "#ea580c";
  if (BINARY_EXTS.has(ext)) return "#059669";
  return "#3b82f6";
}

interface WeightedNode {
  node: DiskTreeNode;
  area: number;
  folderIndex: number;
}

/**
 * Pure squarified treemap layout (Bruls, Huizing, van Wijk) keeping tile aspect ratios
 * close to squares so folders and files remain easy to read and click.
 */
export function computeTreemapLayout(
  children: DiskTreeNode[],
  totalParentBytes: number,
  width: number,
  height: number
): TreemapRect[] {
  if (width <= 2 || height <= 2 || children.length === 0) {
    return [];
  }

  const positive = children.filter((c) => c.sizeBytes > 0);
  if (positive.length === 0) {
    return [];
  }

  const sumBytes = positive.reduce((acc, c) => acc + c.sizeBytes, 0);
  const denom = Math.max(1, totalParentBytes, sumBytes);
  const totalArea = width * height;

  let nextFolderIdx = 0;
  const items: WeightedNode[] = positive
    .slice()
    .sort((a, b) => b.sizeBytes - a.sizeBytes)
    .map((node) => {
      const folderIndex = node.isDir && !node.isAggregated ? nextFolderIdx++ : 0;
      return {
        node,
        area: (node.sizeBytes / sumBytes) * totalArea,
        folderIndex,
      };
    });

  const rects: TreemapRect[] = [];
  squarify(items, [], { x: 0, y: 0, w: width, h: height }, denom, rects);
  return rects;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

function worstAspectRatio(row: WeightedNode[], shortSide: number): number {
  if (row.length === 0 || shortSide <= 0) return Infinity;
  let sum = 0;
  let minA = Infinity;
  let maxA = 0;
  for (const item of row) {
    sum += item.area;
    if (item.area < minA) minA = item.area;
    if (item.area > maxA) maxA = item.area;
  }
  if (sum <= 0 || minA <= 0) return Infinity;
  const s2 = shortSide * shortSide;
  return Math.max((s2 * maxA) / (sum * sum), (sum * sum) / (s2 * minA));
}

function layoutRow(
  row: WeightedNode[],
  box: Box,
  denomBytes: number,
  out: TreemapRect[]
): Box {
  const rowArea = row.reduce((acc, r) => acc + r.area, 0);
  if (rowArea <= 0 || box.w <= 0 || box.h <= 0) {
    return box;
  }

  const horizontal = box.w >= box.h;
  if (horizontal) {
    const stripW = Math.min(box.w, rowArea / box.h);
    let cy = box.y;
    for (const item of row) {
      const h = (item.area / rowArea) * box.h;
      out.push({
        node: item.node,
        x: box.x,
        y: cy,
        width: stripW,
        height: h,
        percentOfParent: (item.node.sizeBytes / denomBytes) * 100,
        color: colorForDiskNode(item.node, item.folderIndex),
      });
      cy += h;
    }
    return {
      x: box.x + stripW,
      y: box.y,
      w: Math.max(0, box.w - stripW),
      h: box.h,
    };
  } else {
    const stripH = Math.min(box.h, rowArea / box.w);
    let cx = box.x;
    for (const item of row) {
      const w = (item.area / rowArea) * box.w;
      out.push({
        node: item.node,
        x: cx,
        y: box.y,
        width: w,
        height: stripH,
        percentOfParent: (item.node.sizeBytes / denomBytes) * 100,
        color: colorForDiskNode(item.node, item.folderIndex),
      });
      cx += w;
    }
    return {
      x: box.x,
      y: box.y + stripH,
      w: box.w,
      h: Math.max(0, box.h - stripH),
    };
  }
}

function squarify(
  remaining: WeightedNode[],
  row: WeightedNode[],
  box: Box,
  denomBytes: number,
  out: TreemapRect[]
): void {
  let rem = remaining;
  let currentRow = row;
  let currentBox = box;

  while (rem.length > 0) {
    const shortSide = Math.min(currentBox.w, currentBox.h);
    const next = rem[0];

    if (currentRow.length === 0) {
      currentRow = [next];
      rem = rem.slice(1);
      continue;
    }

    const curWorst = worstAspectRatio(currentRow, shortSide);
    const nextWorst = worstAspectRatio([...currentRow, next], shortSide);

    if (nextWorst <= curWorst) {
      currentRow = [...currentRow, next];
      rem = rem.slice(1);
    } else {
      currentBox = layoutRow(currentRow, currentBox, denomBytes, out);
      currentRow = [];
    }
  }

  if (currentRow.length > 0) {
    layoutRow(currentRow, currentBox, denomBytes, out);
  }
}
