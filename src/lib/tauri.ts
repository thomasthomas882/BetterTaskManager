import { invoke } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { priorityLabel } from "./format";
import { DEFAULT_SETTINGS } from "./themes";
import type {
  ActiveAlertBreach,
  AlertEngineStatus,
  AlertEvent,
  AlertRule,
  AppConfig,
  AppSettings,
  CleanupDryRunResult,
  CleanupExecutionResult,
  CleanupFailureItem,
  CleanupMatchItem,
  CleanupPreset,
  CleanupRule,
  DevArtifactsScanResult,
  DiskBreadcrumb,
  DiskScanProgress,
  DiskSubtreeResponse,
  DiskTreeNode,
  FileLockLookupResult,
  FocusModeConfig,
  FocusModeStatus,
  HostInfo,
  HotkeyStatus,
  PerformanceProfile,
  PortEntry,
  PortsSnapshot,
  PowerPlansSnapshot,
  ProcessActionResult,
  ProcessDetails,
  ProcessPriority,
  ProcessSummary,
  ProcessTreeActionResult,
  ProfileEnforcementEntry,
  ProfileRunSummary,
  ProfileWatcherStatus,
  ScheduledTaskActionResult,
  ScheduledTaskEntry,
  ScheduledTasksSnapshot,
  ServiceAction,
  ServiceActionResult,
  ServiceEntry,
  ServiceStartupType,
  ServicesSnapshot,
  StartupEntry,
  StartupSnapshot,
  StructuredAppError,
  TelemetrySnapshot,
} from "../types/models";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function pickDirectory(defaultPath?: string): Promise<string | null> {
  if (isTauriRuntime()) {
    const selected = await openDialog({
      directory: true,
      multiple: false,
      defaultPath,
      title: "Select Folder to Scan",
    });
    return typeof selected === "string" ? selected : null;
  }
  return "C:\\Users\\emily";
}

// ---------------------------------------------------------------------------
// Realistic browser-preview simulation (used ONLY when opened outside Tauri)
// ---------------------------------------------------------------------------

interface DemoProcState {
  pid: number;
  parentPid: number | null;
  name: string;
  exePath: string;
  status: string;
  baseCpu: number;
  baseMemMb: number;
  baseDiskRead: number;
  baseDiskWrite: number;
  gpuPercent: number | null;
  gpuMemMb: number | null;
  user: string;
  priority: ProcessPriority;
  protectedReason?: string;
  requiresElevation?: boolean;
  cmd: string[];
  cwd: string;
  affinityMask: number;
  runTimeOffset: number;
}

const DEMO_START_MS = Date.now() - 4_320_000;
let demoTick = 0;

let demoConfig: AppConfig = {
  schemaVersion: 1,
  settings: {
    ...DEFAULT_SETTINGS,
  },
  performanceProfiles: [
    {
      id: "demo-prof-1",
      name: "Keep rust-analyzer snappy",
      enabled: true,
      pattern: "rust-analyzer",
      matchMode: "substring",
      caseSensitive: false,
      priority: "below_normal",
      affinityMask: 0x0fff,
      notes: "Limit indexer to 12 threads so UI remains smooth during big builds.",
      createdAt: DEMO_START_MS,
      updatedAt: DEMO_START_MS,
    },
  ],
  cleanupRules: [
    {
      id: "demo-rule-1",
      name: "Windows User Temp & Logs",
      enabled: true,
      targetPath: "C:\\Users\\emily\\AppData\\Local\\Temp",
      recursive: true,
      extensions: ["tmp", "log", "dmp"],
      minAgeDays: 7,
      minSizeBytes: 1024 * 1024,
      useTrash: true,
      skipLocked: true,
      createdAt: DEMO_START_MS,
      updatedAt: DEMO_START_MS,
    },
  ],
  alertRules: [],
  focusMode: {
    enabled: false,
    manualActive: false,
    targetPowerPlanGuid: "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c",
    pauseAlertsDuringFocus: true,
    triggerProcesses: ["eldenring.exe", "cs2.exe"],
  },
};

let demoProcesses: DemoProcState[] = [
  {
    pid: 4,
    parentPid: 0,
    name: "System",
    exePath: "C:\\Windows\\System32\\ntoskrnl.exe",
    status: "Running",
    baseCpu: 0.9,
    baseMemMb: 184,
    baseDiskRead: 320_000,
    baseDiskWrite: 640_000,
    gpuPercent: null,
    gpuMemMb: null,
    user: "NT AUTHORITY\\SYSTEM",
    priority: "high",
    protectedReason: "Windows System kernel process cannot be terminated or modified.",
    cmd: ["System"],
    cwd: "C:\\Windows\\System32",
    affinityMask: 0xffff,
    runTimeOffset: 18400,
  },
  {
    pid: 684,
    parentPid: 4,
    name: "services.exe",
    exePath: "C:\\Windows\\System32\\services.exe",
    status: "Sleeping",
    baseCpu: 0.2,
    baseMemMb: 28,
    baseDiskRead: 12_000,
    baseDiskWrite: 4_000,
    gpuPercent: null,
    gpuMemMb: null,
    user: "NT AUTHORITY\\SYSTEM",
    priority: "normal",
    requiresElevation: true,
    cmd: ["C:\\Windows\\system32\\services.exe"],
    cwd: "C:\\Windows\\System32",
    affinityMask: 0xffff,
    runTimeOffset: 18390,
  },
  {
    pid: 2412,
    parentPid: 684,
    name: "MsMpEng.exe",
    exePath: "C:\\ProgramData\\Microsoft\\Windows Defender\\Platform\\MsMpEng.exe",
    status: "Running",
    baseCpu: 2.1,
    baseMemMb: 412,
    baseDiskRead: 2_800_000,
    baseDiskWrite: 110_000,
    gpuPercent: null,
    gpuMemMb: null,
    user: "NT AUTHORITY\\SYSTEM",
    priority: "normal",
    protectedReason:
      "Windows denied permission (Error 5: Access Denied). Protected Process Light (PPL) security services cannot be modified without kernel-level protection bypass.",
    requiresElevation: true,
    cmd: ['"C:\\ProgramData\\Microsoft\\Windows Defender\\Platform\\MsMpEng.exe"'],
    cwd: "C:\\Windows\\System32",
    affinityMask: 0xffff,
    runTimeOffset: 18350,
  },
  {
    pid: 4120,
    parentPid: 4,
    name: "explorer.exe",
    exePath: "C:\\Windows\\explorer.exe",
    status: "Running",
    baseCpu: 1.4,
    baseMemMb: 245,
    baseDiskRead: 95_000,
    baseDiskWrite: 24_000,
    gpuPercent: 2.3,
    gpuMemMb: 180,
    user: "DESKTOP-DEV\\emily",
    priority: "normal",
    cmd: ["C:\\Windows\\Explorer.EXE"],
    cwd: "C:\\Windows",
    affinityMask: 0xffff,
    runTimeOffset: 17900,
  },
  {
    pid: 8812,
    parentPid: 4120,
    name: "Code.exe",
    exePath: "C:\\Users\\emily\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe",
    status: "Running",
    baseCpu: 6.4,
    baseMemMb: 920,
    baseDiskRead: 640_000,
    baseDiskWrite: 210_000,
    gpuPercent: 4.8,
    gpuMemMb: 340,
    user: "DESKTOP-DEV\\emily",
    priority: "normal",
    cmd: ["C:\\Users\\emily\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe"],
    cwd: "D:\\Projects\\BetterTaskManager",
    affinityMask: 0xffff,
    runTimeOffset: 9420,
  },
  {
    pid: 8944,
    parentPid: 8812,
    name: "rust-analyzer.exe",
    exePath:
      "C:\\Users\\emily\\.vscode\\extensions\\rust-lang.rust-analyzer\\server\\rust-analyzer.exe",
    status: "Running",
    baseCpu: 14.2,
    baseMemMb: 1640,
    baseDiskRead: 1_250_000,
    baseDiskWrite: 45_000,
    gpuPercent: null,
    gpuMemMb: null,
    user: "DESKTOP-DEV\\emily",
    priority: "below_normal",
    cmd: ["rust-analyzer.exe"],
    cwd: "D:\\Projects\\BetterTaskManager",
    affinityMask: 0x0fff,
    runTimeOffset: 9380,
  },
  {
    pid: 9016,
    parentPid: 8812,
    name: "node.exe",
    exePath: "C:\\Program Files\\nodejs\\node.exe",
    status: "Running",
    baseCpu: 3.1,
    baseMemMb: 380,
    baseDiskRead: 140_000,
    baseDiskWrite: 85_000,
    gpuPercent: null,
    gpuMemMb: null,
    user: "DESKTOP-DEV\\emily",
    priority: "normal",
    cmd: ["node.exe", "vite", "--port", "1420"],
    cwd: "D:\\Projects\\BetterTaskManager",
    affinityMask: 0xffff,
    runTimeOffset: 5120,
  },
  {
    pid: 10240,
    parentPid: 4120,
    name: "chrome.exe",
    exePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    status: "Running",
    baseCpu: 5.8,
    baseMemMb: 1180,
    baseDiskRead: 420_000,
    baseDiskWrite: 580_000,
    gpuPercent: 9.2,
    gpuMemMb: 520,
    user: "DESKTOP-DEV\\emily",
    priority: "normal",
    cmd: ["chrome.exe", "--profile-directory=Default"],
    cwd: "C:\\Program Files\\Google\\Chrome\\Application",
    affinityMask: 0xffff,
    runTimeOffset: 11200,
  },
  {
    pid: 10312,
    parentPid: 10240,
    name: "chrome.exe (GPU)",
    exePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    status: "Running",
    baseCpu: 3.7,
    baseMemMb: 460,
    baseDiskRead: 42_000,
    baseDiskWrite: 15_000,
    gpuPercent: 14.5,
    gpuMemMb: 690,
    user: "DESKTOP-DEV\\emily",
    priority: "above_normal",
    cmd: ["chrome.exe", "--type=gpu-process"],
    cwd: "C:\\Program Files\\Google\\Chrome\\Application",
    affinityMask: 0xffff,
    runTimeOffset: 11190,
  },
  {
    pid: 10408,
    parentPid: 10240,
    name: "chrome.exe (Tab)",
    exePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    status: "Sleeping",
    baseCpu: 1.9,
    baseMemMb: 620,
    baseDiskRead: 18_000,
    baseDiskWrite: 32_000,
    gpuPercent: 1.2,
    gpuMemMb: 95,
    user: "DESKTOP-DEV\\emily",
    priority: "normal",
    cmd: ["chrome.exe", "--type=renderer"],
    cwd: "C:\\Program Files\\Google\\Chrome\\Application",
    affinityMask: 0xffff,
    runTimeOffset: 7600,
  },
  {
    pid: 11880,
    parentPid: 4120,
    name: "better-task-manager.exe",
    exePath: "D:\\Projects\\BetterTaskManager\\src-tauri\\target\\debug\\better-task-manager.exe",
    status: "Running",
    baseCpu: 0.7,
    baseMemMb: 84,
    baseDiskRead: 8_000,
    baseDiskWrite: 2_000,
    gpuPercent: 0.8,
    gpuMemMb: 48,
    user: "DESKTOP-DEV\\emily",
    priority: "above_normal",
    cmd: ["better-task-manager.exe"],
    cwd: "D:\\Projects\\BetterTaskManager",
    affinityMask: 0xffff,
    runTimeOffset: 620,
  },
  {
    pid: 12450,
    parentPid: 4120,
    name: "steam.exe",
    exePath: "C:\\Program Files (x86)\\Steam\\steam.exe",
    status: "Sleeping",
    baseCpu: 0.6,
    baseMemMb: 310,
    baseDiskRead: 75_000,
    baseDiskWrite: 12_000,
    gpuPercent: 0.4,
    gpuMemMb: 64,
    user: "DESKTOP-DEV\\emily",
    priority: "normal",
    cmd: ["steam.exe", "-silent"],
    cwd: "C:\\Program Files (x86)\\Steam",
    affinityMask: 0xffff,
    runTimeOffset: 14100,
  },
];

// Demo disk tree for Phase 3 browser preview
const NOW_SECS = Math.floor(Date.now() / 1000);
const DAY_SECS = 86_400;

function makeFileNode(
  name: string,
  parentPath: string,
  sizeBytes: number,
  ageDays: number
): DiskTreeNode {
  const sep = parentPath.endsWith("\\") ? "" : "\\";
  const path = `${parentPath}${sep}${name}`;
  const dotIdx = name.lastIndexOf(".");
  const extension = dotIdx > 0 ? name.slice(dotIdx + 1).toLowerCase() : null;
  return {
    name,
    path,
    sizeBytes,
    isDir: false,
    fileCount: 1,
    dirCount: 0,
    modifiedEpochSecs: NOW_SECS - ageDays * DAY_SECS,
    extension,
    isAggregated: false,
    children: [],
  };
}

function makeDirNode(
  name: string,
  path: string,
  children: DiskTreeNode[]
): DiskTreeNode {
  const sorted = children.slice().sort((a, b) => b.sizeBytes - a.sizeBytes);
  return {
    name,
    path,
    sizeBytes: sorted.reduce((acc, c) => acc + c.sizeBytes, 0),
    isDir: true,
    fileCount: sorted.reduce((acc, c) => acc + c.fileCount, 0),
    dirCount: sorted.reduce((acc, c) => acc + c.dirCount + (c.isDir ? 1 : 0), 0),
    modifiedEpochSecs: NOW_SECS - DAY_SECS,
    extension: null,
    isAggregated: false,
    children: sorted,
  };
}

let demoDiskRoot: DiskTreeNode = makeDirNode("C:\\", "C:\\", [
  makeDirNode("Users", "C:\\Users", [
    makeDirNode("emily", "C:\\Users\\emily", [
      makeDirNode("Downloads", "C:\\Users\\emily\\Downloads", [
        makeFileNode("Win11_24H2_English_x64.iso", "C:\\Users\\emily\\Downloads", 5_840_000_000, 19),
        makeFileNode("obs-studio-recording-4k.mkv", "C:\\Users\\emily\\Downloads", 3_920_000_000, 5),
        makeFileNode("blender-4.3-windows-x64.zip", "C:\\Users\\emily\\Downloads", 412_000_000, 28),
        makeFileNode("nvidia-driver-566.36.exe", "C:\\Users\\emily\\Downloads", 745_000_000, 14),
        makeFileNode("old-installer-cache.tmp", "C:\\Users\\emily\\Downloads", 285_000_000, 42),
      ]),
      makeDirNode("AppData", "C:\\Users\\emily\\AppData", [
        makeDirNode("Local", "C:\\Users\\emily\\AppData\\Local", [
          makeDirNode("Temp", "C:\\Users\\emily\\AppData\\Local\\Temp", [
            makeFileNode("crash_dump_2026_11.dmp", "C:\\Users\\emily\\AppData\\Local\\Temp", 1_420_000_000, 31),
            makeFileNode("shader_build_cache.tmp", "C:\\Users\\emily\\AppData\\Local\\Temp", 890_000_000, 18),
            makeFileNode("vite_bundle_trace.log", "C:\\Users\\emily\\AppData\\Local\\Temp", 310_000_000, 12),
            makeFileNode("debug_session.lock.tmp", "C:\\Users\\emily\\AppData\\Local\\Temp", 64_000_000, 9),
          ]),
          makeDirNode("Google", "C:\\Users\\emily\\AppData\\Local\\Google", [
            makeFileNode("User Data Cache.pak", "C:\\Users\\emily\\AppData\\Local\\Google", 1_940_000_000, 2),
          ]),
        ]),
      ]),
      makeDirNode("Videos", "C:\\Users\\emily\\Videos", [
        makeFileNode("gameplay_capture_01.mp4", "C:\\Users\\emily\\Videos", 8_600_000_000, 9),
        makeFileNode("screen_demo_final.mp4", "C:\\Users\\emily\\Videos", 2_450_000_000, 3),
      ]),
      makeDirNode("Projects", "C:\\Users\\emily\\Projects", [
        makeDirNode("BetterTaskManager", "C:\\Users\\emily\\Projects\\BetterTaskManager", [
          makeFileNode("target_debug_artifacts.rlib", "C:\\Users\\emily\\Projects\\BetterTaskManager", 2_180_000_000, 1),
          makeFileNode("node_modules_bundle.tar", "C:\\Users\\emily\\Projects\\BetterTaskManager", 480_000_000, 4),
        ]),
      ]),
    ]),
  ]),
  makeDirNode("Games", "C:\\Games", [
    makeDirNode("SteamLibrary", "C:\\Games\\SteamLibrary", [
      makeFileNode("cyber_arena_assets.pak", "C:\\Games\\SteamLibrary", 24_500_000_000, 25),
      makeFileNode("texture_pack_hd.bin", "C:\\Games\\SteamLibrary", 14_200_000_000, 25),
    ]),
  ]),
  makeDirNode("Windows", "C:\\Windows", [
    makeFileNode("WinSxS_ComponentStore.sys", "C:\\Windows", 11_800_000_000, 90),
    makeFileNode("System32_Core.dll", "C:\\Windows", 6_400_000_000, 90),
  ]),
]);

interface DemoScan {
  scanId: string;
  rootPath: string;
  startedAt: number;
  cancelled: boolean;
}

const demoScans = new Map<string, DemoScan>();
const demoDryRuns = new Map<
  string,
  { rule: CleanupRule; matches: CleanupMatchItem[] }
>();

let demoWatcherEnabled = true;
let demoWatcherLastRun: number | null = null;
let demoWatcherTotalApplied = 0;
let demoWatcherLogs: ProfileEnforcementEntry[] = [];

function recomputeNode(node: DiskTreeNode): DiskTreeNode {
  if (!node.isDir) return node;
  const children = node.children.map(recomputeNode).sort((a, b) => b.sizeBytes - a.sizeBytes);
  return {
    ...node,
    children,
    sizeBytes: children.reduce((acc, c) => acc + c.sizeBytes, 0),
    fileCount: children.reduce((acc, c) => acc + c.fileCount, 0),
    dirCount: children.reduce((acc, c) => acc + c.dirCount + (c.isDir ? 1 : 0), 0),
  };
}

function findDemoNodeWithBreadcrumbs(
  node: DiskTreeNode,
  targetPath: string,
  breadcrumbs: DiskBreadcrumb[]
): DiskTreeNode | null {
  const norm = (s: string) => s.replace(/[\\/]+$/, "").toLowerCase();
  breadcrumbs.push({ name: node.name, path: node.path });
  if (norm(node.path) === norm(targetPath)) {
    return node;
  }
  for (const child of node.children) {
    if (child.isDir) {
      const found = findDemoNodeWithBreadcrumbs(child, targetPath, breadcrumbs);
      if (found) return found;
    }
  }
  breadcrumbs.pop();
  return null;
}

function pruneDemoNode(node: DiskTreeNode, targetPath: string): DiskTreeNode {
  const norm = (s: string) => s.replace(/[\\/]+$/, "").toLowerCase();
  const targetNorm = norm(targetPath);
  const filtered = node.children
    .filter((c) => norm(c.path) !== targetNorm)
    .map((c) => (c.isDir ? pruneDemoNode(c, targetPath) : c));
  return recomputeNode({ ...node, children: filtered });
}

function collectFilesInDemo(
  node: DiskTreeNode,
  recursive: boolean,
  out: CleanupMatchItem[]
) {
  for (const child of node.children) {
    if (child.isDir) {
      if (recursive) collectFilesInDemo(child, true, out);
    } else {
      out.push({
        path: child.path,
        sizeBytes: child.sizeBytes,
        modifiedEpochSecs: child.modifiedEpochSecs ?? NOW_SECS,
        extension: child.extension,
      });
    }
  }
}

function demoMatchesProfile(p: PerformanceProfile, procName: string): boolean {
  const target = p.caseSensitive ? procName : procName.toLowerCase();
  const pat = p.caseSensitive ? p.pattern : p.pattern.toLowerCase();
  if (p.matchMode === "exact") return target === pat;
  if (p.matchMode === "substring") return target.includes(pat);
  try {
    const re = new RegExp(p.pattern, p.caseSensitive ? "" : "i");
    return re.test(procName);
  } catch {
    return false;
  }
}

function demoHostInfo(): HostInfo {
  return {
    hostname: "DESKTOP-DEV (Preview)",
    osName: "Windows 11 Pro",
    osVersion: "Windows 11 (Build 26100)",
    kernelVersion: "10.0.26100",
    arch: "x86_64",
    cpuBrand: "AMD Ryzen 7 7800X3D 8-Core Processor",
    physicalCores: 8,
    logicalCores: 16,
    isElevated: false,
    currentPid: 11880,
    configPath:
      "C:\\Users\\emily\\AppData\\Roaming\\BetterTaskManager\\BetterTaskManager\\config.json",
    capabilities: {
      canSetPriority: true,
      canSetAffinity: true,
      supportsGracefulClose: true,
      supportsPerProcessGpu: true,
      supportsPerProcessNetwork: false,
      notes: [
        "Browser preview mode active — simulated Windows telemetry, disk tree, cleanup dry-runs, and profile enforcement shown outside the native Tauri shell.",
      ],
    },
  };
}

function buildDemoSummary(p: DemoProcState, totalMemBytes: number): ProcessSummary {
  const wave = Math.sin((demoTick + p.pid) * 0.45);
  const cpu = Math.max(0.1, Math.min(98, p.baseCpu + wave * (p.baseCpu * 0.28)));
  const memBytes = Math.round((p.baseMemMb + wave * 10) * 1024 * 1024);
  return {
    pid: p.pid,
    parentPid: p.parentPid,
    name: p.name,
    exePath: p.exePath,
    status: p.status,
    cpuPercent: Number(cpu.toFixed(1)),
    memoryBytes: memBytes,
    memoryPercent: Number(((memBytes / totalMemBytes) * 100).toFixed(2)),
    diskReadBytesPerSec: Math.max(0, Math.round(p.baseDiskRead * (1 + wave * 0.35))),
    diskWriteBytesPerSec: Math.max(0, Math.round(p.baseDiskWrite * (1 + wave * 0.35))),
    networkBytesPerSec: null,
    gpuPercent:
      p.gpuPercent !== null ? Math.max(0, Number((p.gpuPercent + wave * 1.4).toFixed(1))) : null,
    gpuMemoryBytes: p.gpuMemMb !== null ? p.gpuMemMb * 1024 * 1024 : null,
    user: p.user,
    priority: p.priority,
    runTimeSecs: p.runTimeOffset + Math.floor((Date.now() - DEMO_START_MS) / 1000),
  };
}

function demoSnapshot(): TelemetrySnapshot {
  demoTick += 1;
  const totalMem = 32 * 1024 * 1024 * 1024;
  const processes = demoProcesses.map((p) => buildDemoSummary(p, totalMem));
  const usedByProcs = processes.reduce((acc, p) => acc + p.memoryBytes, 0);
  const usedMem = Math.min(totalMem - 2 * 1024 * 1024 * 1024, usedByProcs + 6_200_000_000);
  const availableMem = totalMem - usedMem;
  const totalCpu = Math.min(
    99,
    Math.max(4, processes.reduce((acc, p) => acc + p.cpuPercent, 0))
  );

  const perCore = Array.from({ length: 16 }, (_, id) => {
    const variance = Math.sin(demoTick * 0.55 + id * 0.8) * 14 + Math.cos(id * 1.3) * 8;
    const usage = Math.max(1, Math.min(99, totalCpu + variance));
    return {
      id,
      name: `CPU ${id}`,
      usagePercent: Number(usage.toFixed(1)),
      frequencyMhz: Math.round(4200 + usage * 8),
    };
  });

  const totalRead = processes.reduce((acc, p) => acc + p.diskReadBytesPerSec, 0);
  const totalWrite = processes.reduce((acc, p) => acc + p.diskWriteBytesPerSec, 0);
  const netRx = Math.max(0, Math.round(420_000 + Math.sin(demoTick * 0.6) * 280_000));
  const netTx = Math.max(0, Math.round(115_000 + Math.cos(demoTick * 0.5) * 65_000));
  const gpuUsage = Number(
    Math.max(4, Math.min(96, 29 + Math.sin(demoTick * 0.4) * 9)).toFixed(1)
  );

  return {
    system: {
      timestampMs: Date.now(),
      uptimeSecs: 18400 + Math.floor((Date.now() - DEMO_START_MS) / 1000),
      processCount: processes.length,
      cpu: {
        totalUsagePercent: Number(totalCpu.toFixed(1)),
        brand: "AMD Ryzen 7 7800X3D 8-Core Processor",
        physicalCores: 8,
        logicalCores: 16,
        frequencyMhz: 4450,
        perCore,
      },
      memory: {
        totalBytes: totalMem,
        usedBytes: usedMem,
        availableBytes: availableMem,
        freeBytes: Math.round(availableMem * 0.62),
        usagePercent: Number(((usedMem / totalMem) * 100).toFixed(1)),
        swapTotalBytes: 8 * 1024 * 1024 * 1024,
        swapUsedBytes: 1_150_000_000,
        swapUsagePercent: 13.4,
      },
      disk: {
        totalReadBytesPerSec: totalRead,
        totalWriteBytesPerSec: totalWrite,
        volumes: [
          {
            name: "Local Disk (C:)",
            mountPoint: "C:\\",
            fileSystem: "NTFS",
            kind: "SSD",
            totalBytes: 1000 * 1024 * 1024 * 1024,
            usedBytes: 612 * 1024 * 1024 * 1024,
            availableBytes: 388 * 1024 * 1024 * 1024,
            usagePercent: 61.2,
            isRemovable: false,
            readBytesPerSec: Math.round(totalRead * 0.72),
            writeBytesPerSec: Math.round(totalWrite * 0.8),
          },
          {
            name: "Games & Media (D:)",
            mountPoint: "D:\\",
            fileSystem: "NTFS",
            kind: "SSD",
            totalBytes: 2000 * 1024 * 1024 * 1024,
            usedBytes: 1180 * 1024 * 1024 * 1024,
            availableBytes: 820 * 1024 * 1024 * 1024,
            usagePercent: 59.0,
            isRemovable: false,
            readBytesPerSec: Math.round(totalRead * 0.28),
            writeBytesPerSec: Math.round(totalWrite * 0.2),
          },
        ],
      },
      network: {
        totalRxBytesPerSec: netRx,
        totalTxBytesPerSec: netTx,
        interfaces: [
          {
            name: "Ethernet (Intel I225-V)",
            rxBytesPerSec: netRx,
            txBytesPerSec: netTx,
            totalRxBytes: 4_820_000_000 + demoTick * netRx,
            totalTxBytes: 980_000_000 + demoTick * netTx,
          },
          {
            name: "Wi-Fi 6E AX211",
            rxBytesPerSec: 0,
            txBytesPerSec: 0,
            totalRxBytes: 120_400_000,
            totalTxBytes: 34_200_000,
          },
        ],
      },
      gpus: [
        {
          name: "NVIDIA GeForce RTX 4070 SUPER",
          vendor: "NVIDIA",
          usagePercent: gpuUsage,
          usedMemoryBytes: 3_420_000_000,
          totalMemoryBytes: 12_884_901_888,
          temperatureC: Math.round(48 + gpuUsage * 0.32),
          fanSpeedPercent: Math.round(30 + gpuUsage * 0.4),
          coreClockMhz: Math.round(2100 + gpuUsage * 8.5),
          memoryClockMhz: 10501,
          powerDrawWatts: Number((42 + gpuUsage * 1.9).toFixed(1)),
          powerLimitWatts: 220.0,
        },
      ],
    },
    processes,
  };
}

// ---------------------------------------------------------------------------
// Public IPC client (Phases 1–4)
// ---------------------------------------------------------------------------

export async function getHostInfo(): Promise<HostInfo> {
  if (isTauriRuntime()) {
    return invoke<HostInfo>("get_host_info");
  }
  return demoHostInfo();
}

export async function getTelemetrySnapshot(): Promise<TelemetrySnapshot> {
  if (isTauriRuntime()) {
    return invoke<TelemetrySnapshot>("get_telemetry_snapshot");
  }
  const snap = demoSnapshot();
  evaluateDemoAlerts(snap);
  return snap;
}

export async function getProcessDetails(pid: number): Promise<ProcessDetails> {
  if (isTauriRuntime()) {
    return invoke<ProcessDetails>("get_process_details", { pid });
  }
  const proc = demoProcesses.find((p) => p.pid === pid);
  if (!proc) {
    throw {
      code: "PROCESS_NOT_FOUND",
      message: `Process ${pid} was not found or has already exited.`,
      isPermissionDenied: false,
    } satisfies StructuredAppError;
  }
  const totalMem = 32 * 1024 * 1024 * 1024;
  const summary = buildDemoSummary(proc, totalMem);
  return {
    summary,
    cmd: proc.cmd,
    cwd: proc.cwd,
    virtualMemoryBytes: summary.memoryBytes * 2,
    totalReadBytes: proc.baseDiskRead * 45,
    totalWrittenBytes: proc.baseDiskWrite * 32,
    startTimeEpochSecs: Math.floor(Date.now() / 1000) - summary.runTimeSecs,
    affinityMask: proc.affinityMask,
    systemAffinityMask: 0xffff,
    childPids: demoProcesses.filter((c) => c.parentPid === pid).map((c) => c.pid),
  };
}

export async function terminateProcess(
  pid: number,
  force: boolean
): Promise<ProcessActionResult> {
  if (isTauriRuntime()) {
    return invoke<ProcessActionResult>("terminate_process", { pid, force });
  }
  const idx = demoProcesses.findIndex((p) => p.pid === pid);
  if (idx === -1) {
    throw {
      code: "PROCESS_NOT_FOUND",
      message: `Process ${pid} was not found or has already exited.`,
      isPermissionDenied: false,
    } satisfies StructuredAppError;
  }
  const target = demoProcesses[idx];
  if (target.pid === 4 || target.pid === 11880) {
    throw {
      code: "PROTECTED_PROCESS",
      message:
        target.protectedReason ??
        `Process ${pid} cannot be terminated from inside Better Task Manager.`,
      hint: "Core operating system and security-protected processes cannot be terminated.",
      isPermissionDenied: true,
    } satisfies StructuredAppError;
  }
  if (target.protectedReason || target.requiresElevation) {
    throw {
      code: "PERMISSION_DENIED",
      message:
        target.protectedReason ??
        `Windows denied permission to terminate PID ${pid} (Error 5: Access Denied).`,
      hint: "This process runs elevated, as a system service, or under Protected Process Light (PPL). Run Better Task Manager as Administrator to manage non-PPL elevated processes.",
      isPermissionDenied: true,
    } satisfies StructuredAppError;
  }

  demoProcesses = demoProcesses.filter((p) => p.pid !== pid);
  return {
    pid,
    action: force ? "force_kill" : "graceful_close",
    message: force
      ? `Force terminated ${target.name} (PID ${pid}) via TerminateProcess.`
      : `Sent WM_CLOSE to ${target.name} (PID ${pid}).`,
    newPriority: null,
  };
}

export async function setProcessPriority(
  pid: number,
  priority: ProcessPriority
): Promise<ProcessActionResult> {
  if (isTauriRuntime()) {
    return invoke<ProcessActionResult>("set_process_priority", { pid, priority });
  }
  const target = demoProcesses.find((p) => p.pid === pid);
  if (!target) {
    throw {
      code: "PROCESS_NOT_FOUND",
      message: `Process ${pid} was not found or has already exited.`,
      isPermissionDenied: false,
    } satisfies StructuredAppError;
  }
  if (target.protectedReason || target.requiresElevation) {
    throw {
      code: "PERMISSION_DENIED",
      message:
        target.protectedReason ??
        `Windows denied permission to adjust priority of PID ${pid} (Error 5: Access Denied).`,
      hint: "Run Better Task Manager as Administrator to modify priority for elevated processes.",
      isPermissionDenied: true,
    } satisfies StructuredAppError;
  }
  target.priority = priority;
  return {
    pid,
    action: "set_priority",
    message: `Priority for ${target.name} (PID ${pid}) updated to ${priorityLabel(priority)}.`,
    newPriority: priority,
  };
}

export async function setProcessAffinity(
  pid: number,
  affinityMask: number
): Promise<ProcessActionResult> {
  if (isTauriRuntime()) {
    return invoke<ProcessActionResult>("set_process_affinity", {
      pid,
      affinityMask,
    });
  }
  const target = demoProcesses.find((p) => p.pid === pid);
  if (!target) {
    throw {
      code: "PROCESS_NOT_FOUND",
      message: `Process ${pid} was not found or has already exited.`,
      isPermissionDenied: false,
    } satisfies StructuredAppError;
  }
  if (target.protectedReason || target.requiresElevation) {
    throw {
      code: "PERMISSION_DENIED",
      message:
        target.protectedReason ??
        `Windows denied permission to set CPU affinity for PID ${pid} (Error 5: Access Denied).`,
      hint: "Run Better Task Manager as Administrator to modify elevated processes.",
      isPermissionDenied: true,
    } satisfies StructuredAppError;
  }
  if (affinityMask <= 0) {
    throw {
      code: "INVALID_INPUT",
      message: "CPU affinity mask must include at least one logical core.",
    } satisfies StructuredAppError;
  }
  target.affinityMask = affinityMask;
  return {
    pid,
    action: "set_affinity",
    message: `CPU affinity for ${target.name} (PID ${pid}) updated to mask 0x${affinityMask
      .toString(16)
      .toUpperCase()}.`,
    newPriority: null,
  };
}

export async function getConfig(): Promise<AppConfig> {
  if (isTauriRuntime()) {
    return invoke<AppConfig>("get_config");
  }
  return structuredClone(demoConfig);
}

export async function updateSettings(settings: AppSettings): Promise<AppConfig> {
  if (isTauriRuntime()) {
    return invoke<AppConfig>("update_settings", { settings });
  }
  demoConfig = { ...demoConfig, settings: structuredClone(settings) };
  return structuredClone(demoConfig);
}

export async function resetConfig(): Promise<AppConfig> {
  if (isTauriRuntime()) {
    return invoke<AppConfig>("reset_config");
  }
  demoConfig = {
    schemaVersion: 1,
    settings: structuredClone(DEFAULT_SETTINGS),
    performanceProfiles: [],
    cleanupRules: [],
    alertRules: [],
    focusMode: {
      enabled: false,
      manualActive: false,
      targetPowerPlanGuid: null,
      pauseAlertsDuringFocus: true,
      triggerProcesses: [],
    },
  };
  return structuredClone(demoConfig);
}

// ---------------------------------------------------------------------------
// Phase 3: Disk Scanner & Safe Cleanup IPC
// ---------------------------------------------------------------------------

export async function startDiskScan(rootPath: string): Promise<DiskScanProgress> {
  if (isTauriRuntime()) {
    return invoke<DiskScanProgress>("start_disk_scan", { rootPath });
  }
  const trimmed = rootPath.trim() || "C:\\";
  const crumbs: DiskBreadcrumb[] = [];
  const found = findDemoNodeWithBreadcrumbs(demoDiskRoot, trimmed, crumbs);
  const target = found ?? demoDiskRoot;
  const scanId = `demo-scan-${Date.now()}`;
  demoScans.set(scanId, {
    scanId,
    rootPath: target.path,
    startedAt: Date.now(),
    cancelled: false,
  });
  return {
    scanId,
    rootPath: target.path,
    state: "running",
    scannedFiles: Math.max(1, Math.floor(target.fileCount * 0.45)),
    scannedDirs: Math.max(1, Math.floor(target.dirCount * 0.45)),
    scannedBytes: Math.floor(target.sizeBytes * 0.45),
    errorCount: 0,
    currentPath: target.children[0]?.path ?? target.path,
    elapsedMs: 45,
    errorMessage: null,
  };
}

export async function getDiskScanProgress(scanId: string): Promise<DiskScanProgress> {
  if (isTauriRuntime()) {
    return invoke<DiskScanProgress>("get_disk_scan_progress", { scanId });
  }
  const scan = demoScans.get(scanId);
  if (!scan) {
    throw { code: "INVALID_INPUT", message: `Scan ${scanId} not found.` };
  }
  const crumbs: DiskBreadcrumb[] = [];
  const target = findDemoNodeWithBreadcrumbs(demoDiskRoot, scan.rootPath, crumbs) ?? demoDiskRoot;
  const elapsed = Date.now() - scan.startedAt;
  const done = scan.cancelled || elapsed >= 320;
  return {
    scanId,
    rootPath: target.path,
    state: scan.cancelled ? "cancelled" : done ? "completed" : "running",
    scannedFiles: target.fileCount,
    scannedDirs: target.dirCount,
    scannedBytes: target.sizeBytes,
    errorCount: target.path === "C:\\" ? 2 : 0,
    currentPath: target.path,
    elapsedMs: elapsed,
    errorMessage: null,
  };
}

export async function cancelDiskScan(scanId: string): Promise<DiskScanProgress> {
  if (isTauriRuntime()) {
    return invoke<DiskScanProgress>("cancel_disk_scan", { scanId });
  }
  const scan = demoScans.get(scanId);
  if (scan) scan.cancelled = true;
  return getDiskScanProgress(scanId);
}

export async function getDiskSubtree(
  scanId: string,
  targetPath: string | null,
  maxDepth = 2,
  maxChildren = 60
): Promise<DiskSubtreeResponse> {
  if (isTauriRuntime()) {
    return invoke<DiskSubtreeResponse>("get_disk_subtree", {
      scanId,
      targetPath,
      maxDepth,
      maxChildren,
    });
  }
  const scan = demoScans.get(scanId);
  const rootPath = scan?.rootPath ?? "C:\\";
  const lookup = targetPath ?? rootPath;
  const rootCrumbs: DiskBreadcrumb[] = [];
  const rootNode = findDemoNodeWithBreadcrumbs(demoDiskRoot, rootPath, rootCrumbs) ?? demoDiskRoot;

  const crumbs: DiskBreadcrumb[] = [];
  const node = findDemoNodeWithBreadcrumbs(rootNode, lookup, crumbs) ?? rootNode;
  if (crumbs.length === 0) {
    crumbs.push({ name: rootNode.name, path: rootNode.path });
  }

  return {
    scanId,
    rootPath: rootNode.path,
    currentPath: node.path,
    breadcrumbs: crumbs,
    node,
    totalDirectChildren: node.children.length,
  };
}

export async function revealInFileManager(path: string): Promise<void> {
  if (isTauriRuntime()) {
    return invoke<void>("reveal_in_file_manager", { path });
  }
  // Preview no-op (UI displays toast confirming path)
  void path;
}

export async function trashDiskItem(
  scanId: string | null,
  path: string
): Promise<number> {
  if (isTauriRuntime()) {
    return invoke<number>("trash_disk_item", { scanId, path });
  }
  const lower = path.toLowerCase();
  if (lower === "c:\\" || lower === "c:\\windows") {
    throw {
      code: "PERMISSION_DENIED",
      message: `Refused to trash protected system path: ${path}`,
      hint: "Root volumes and critical operating system directories are blocked from deletion.",
      isPermissionDenied: true,
    } satisfies StructuredAppError;
  }
  demoDiskRoot = pruneDemoNode(demoDiskRoot, path);
  return 0;
}

export async function saveCleanupRule(rule: CleanupRule): Promise<CleanupRule> {
  if (isTauriRuntime()) {
    return invoke<CleanupRule>("save_cleanup_rule", { rule });
  }
  const now = Date.now();
  const cleanExts = Array.from(
    new Set(
      rule.extensions
        .map((e) => e.trim().replace(/^\./, "").toLowerCase())
        .filter(Boolean)
    )
  );
  const next: CleanupRule = {
    ...rule,
    id: rule.id || `rule-${now}`,
    extensions: cleanExts,
    createdAt: rule.createdAt || now,
    updatedAt: now,
  };
  const idx = demoConfig.cleanupRules.findIndex((r) => r.id === next.id);
  if (idx >= 0) {
    demoConfig.cleanupRules[idx] = next;
  } else {
    demoConfig.cleanupRules.push(next);
  }
  return structuredClone(next);
}

export async function deleteCleanupRule(id: string): Promise<boolean> {
  if (isTauriRuntime()) {
    return invoke<boolean>("delete_cleanup_rule", { id });
  }
  const prev = demoConfig.cleanupRules.length;
  demoConfig.cleanupRules = demoConfig.cleanupRules.filter((r) => r.id !== id);
  return demoConfig.cleanupRules.length < prev;
}

export async function toggleCleanupRule(
  id: string,
  enabled: boolean
): Promise<CleanupRule> {
  if (isTauriRuntime()) {
    return invoke<CleanupRule>("toggle_cleanup_rule", { id, enabled });
  }
  const rule = demoConfig.cleanupRules.find((r) => r.id === id);
  if (!rule) {
    throw { code: "INVALID_INPUT", message: `Cleanup rule ${id} not found.` };
  }
  rule.enabled = enabled;
  rule.updatedAt = Date.now();
  return structuredClone(rule);
}

export async function previewCleanupRule(ruleId: string): Promise<CleanupDryRunResult> {
  if (isTauriRuntime()) {
    return invoke<CleanupDryRunResult>("preview_cleanup_rule", { ruleId });
  }
  const rule = demoConfig.cleanupRules.find((r) => r.id === ruleId);
  if (!rule) {
    throw { code: "INVALID_INPUT", message: `Cleanup rule ${ruleId} not found.` };
  }
  const crumbs: DiskBreadcrumb[] = [];
  const startNode = findDemoNodeWithBreadcrumbs(demoDiskRoot, rule.targetPath, crumbs);
  if (!startNode) {
    throw {
      code: "INVALID_INPUT",
      message: `Target folder does not exist in preview: ${rule.targetPath}`,
    };
  }
  const allFiles: CleanupMatchItem[] = [];
  collectFilesInDemo(startNode, rule.recursive, allFiles);

  const exts = new Set(rule.extensions.map((e) => e.toLowerCase()));
  const matched = allFiles.filter((f) => {
    if (rule.minSizeBytes && f.sizeBytes < rule.minSizeBytes) return false;
    if (exts.size > 0 && (!f.extension || !exts.has(f.extension.toLowerCase()))) {
      return false;
    }
    if (rule.minAgeDays) {
      const ageDays = (NOW_SECS - f.modifiedEpochSecs) / DAY_SECS;
      if (ageDays < rule.minAgeDays) return false;
    }
    return true;
  });

  matched.sort((a, b) => b.sizeBytes - a.sizeBytes);
  const token = `demo-dry-${Date.now()}`;
  demoDryRuns.set(token, { rule: structuredClone(rule), matches: matched });

  return {
    ruleId: rule.id,
    ruleName: rule.name,
    dryRunToken: token,
    scannedFiles: allFiles.length,
    matchedFiles: matched.length,
    totalReclaimableBytes: matched.reduce((acc, m) => acc + m.sizeBytes, 0),
    skippedEntries: 0,
    truncated: false,
    matches: matched,
  };
}

export async function executeCleanupRule(
  ruleId: string,
  dryRunToken: string,
  selectedPaths?: string[]
): Promise<CleanupExecutionResult> {
  if (isTauriRuntime()) {
    return invoke<CleanupExecutionResult>("execute_cleanup_rule", {
      ruleId,
      dryRunToken,
      selectedPaths: selectedPaths ?? null,
    });
  }
  const snap = demoDryRuns.get(dryRunToken);
  if (!snap || snap.rule.id !== ruleId) {
    throw {
      code: "INVALID_INPUT",
      message: "Dry-run preview expired or invalid. Run a fresh preview first.",
    };
  }
  demoDryRuns.delete(dryRunToken);

  const selectedSet = selectedPaths
    ? new Set(selectedPaths.map((p) => p.toLowerCase()))
    : null;

  let deletedCount = 0;
  let reclaimedBytes = 0;
  let skippedLockedCount = 0;
  const failedItems: CleanupFailureItem[] = [];

  for (const m of snap.matches) {
    if (selectedSet && !selectedSet.has(m.path.toLowerCase())) continue;
    if (m.path.toLowerCase().includes("lock")) {
      skippedLockedCount += 1;
      failedItems.push({
        path: m.path,
        reason: "The process cannot access the file because it is being used by another process.",
      });
      if (!snap.rule.skipLocked) break;
      continue;
    }
    demoDiskRoot = pruneDemoNode(demoDiskRoot, m.path);
    deletedCount += 1;
    reclaimedBytes += m.sizeBytes;
  }

  return {
    ruleId: snap.rule.id,
    ruleName: snap.rule.name,
    deletedCount,
    reclaimedBytes,
    usedTrash: snap.rule.useTrash,
    skippedLockedCount,
    failedItems,
  };
}

// ---------------------------------------------------------------------------
// Phase 4: Performance Profiles IPC
// ---------------------------------------------------------------------------

export async function savePerformanceProfile(
  profile: PerformanceProfile
): Promise<PerformanceProfile> {
  if (isTauriRuntime()) {
    return invoke<PerformanceProfile>("save_performance_profile", { profile });
  }
  if (!profile.name.trim() || !profile.pattern.trim()) {
    throw {
      code: "INVALID_INPUT",
      message: "Profile name and process match pattern are required.",
    };
  }
  if (profile.matchMode === "regex") {
    try {
      new RegExp(profile.pattern, profile.caseSensitive ? "" : "i");
    } catch (e) {
      throw {
        code: "INVALID_INPUT",
        message: `Invalid regular expression: ${String(e)}`,
      };
    }
  }
  if (profile.priority === null && profile.affinityMask === null) {
    throw {
      code: "INVALID_INPUT",
      message: "Choose a target priority and/or CPU core affinity mask.",
    };
  }
  const now = Date.now();
  const next: PerformanceProfile = {
    ...profile,
    id: profile.id || `prof-${now}`,
    createdAt: profile.createdAt || now,
    updatedAt: now,
  };
  const idx = demoConfig.performanceProfiles.findIndex((p) => p.id === next.id);
  if (idx >= 0) {
    demoConfig.performanceProfiles[idx] = next;
  } else {
    demoConfig.performanceProfiles.push(next);
  }
  return structuredClone(next);
}

export async function deletePerformanceProfile(id: string): Promise<boolean> {
  if (isTauriRuntime()) {
    return invoke<boolean>("delete_performance_profile", { id });
  }
  const prev = demoConfig.performanceProfiles.length;
  demoConfig.performanceProfiles = demoConfig.performanceProfiles.filter((p) => p.id !== id);
  return demoConfig.performanceProfiles.length < prev;
}

export async function togglePerformanceProfile(
  id: string,
  enabled: boolean
): Promise<PerformanceProfile> {
  if (isTauriRuntime()) {
    return invoke<PerformanceProfile>("toggle_performance_profile", { id, enabled });
  }
  const prof = demoConfig.performanceProfiles.find((p) => p.id === id);
  if (!prof) {
    throw { code: "INVALID_INPUT", message: `Profile ${id} not found.` };
  }
  prof.enabled = enabled;
  prof.updatedAt = Date.now();
  return structuredClone(prof);
}

export async function runPerformanceProfilesNow(): Promise<ProfileRunSummary> {
  if (isTauriRuntime()) {
    return invoke<ProfileRunSummary>("run_performance_profiles_now");
  }
  const nowMs = Date.now();
  demoWatcherLastRun = nowMs;
  const active = demoConfig.performanceProfiles.filter((p) => p.enabled);

  let matchedProcesses = 0;
  let appliedCount = 0;
  let alreadyCompliantCount = 0;
  let failedCount = 0;
  const entries: ProfileEnforcementEntry[] = [];

  for (const proc of demoProcesses) {
    if (proc.pid === 4) continue;
    const rule = active.find((r) => demoMatchesProfile(r, proc.name));
    if (!rule) continue;
    matchedProcesses += 1;

    const needPrio = rule.priority !== null && proc.priority !== rule.priority;
    const needAff = rule.affinityMask !== null && proc.affinityMask !== rule.affinityMask;
    if (!needPrio && !needAff) {
      alreadyCompliantCount += 1;
      continue;
    }

    if (proc.protectedReason || proc.requiresElevation) {
      failedCount += 1;
      const entry: ProfileEnforcementEntry = {
        timestampMs: nowMs,
        profileId: rule.id,
        profileName: rule.name,
        pid: proc.pid,
        processName: proc.name,
        appliedPriority: null,
        appliedAffinityMask: null,
        success: false,
        message:
          proc.protectedReason ??
          `Windows denied permission for PID ${proc.pid} (Error 5: Access Denied).`,
      };
      entries.push(entry);
      demoWatcherLogs = [entry, ...demoWatcherLogs].slice(0, 200);
      continue;
    }

    const parts: string[] = [];
    if (needPrio && rule.priority) {
      proc.priority = rule.priority;
      parts.push(`Priority -> ${priorityLabel(rule.priority)}`);
    }
    if (needAff && rule.affinityMask) {
      proc.affinityMask = rule.affinityMask;
      parts.push(`Affinity -> 0x${rule.affinityMask.toString(16).toUpperCase()}`);
    }

    appliedCount += 1;
    demoWatcherTotalApplied += 1;
    const entry: ProfileEnforcementEntry = {
      timestampMs: nowMs,
      profileId: rule.id,
      profileName: rule.name,
      pid: proc.pid,
      processName: proc.name,
      appliedPriority: needPrio ? rule.priority : null,
      appliedAffinityMask: needAff ? rule.affinityMask : null,
      success: true,
      message: parts.join(", "),
    };
    entries.push(entry);
    demoWatcherLogs = [entry, ...demoWatcherLogs].slice(0, 200);
  }

  return {
    timestampMs: nowMs,
    scannedProcesses: demoProcesses.length,
    matchedProcesses,
    appliedCount,
    alreadyCompliantCount,
    failedCount,
    entries,
  };
}

export async function getProfileWatcherStatus(): Promise<ProfileWatcherStatus> {
  if (isTauriRuntime()) {
    return invoke<ProfileWatcherStatus>("get_profile_watcher_status");
  }
  return {
    enabled: demoWatcherEnabled,
    pollIntervalMs: demoConfig.settings.profilePollIntervalMs,
    lastRunAtMs: demoWatcherLastRun,
    totalApplied: demoWatcherTotalApplied,
    recentLogs: demoWatcherLogs.slice(),
  };
}

export async function setProfileWatcherEnabled(
  enabled: boolean
): Promise<ProfileWatcherStatus> {
  if (isTauriRuntime()) {
    return invoke<ProfileWatcherStatus>("set_profile_watcher_enabled", { enabled });
  }
  demoWatcherEnabled = enabled;
  return getProfileWatcherStatus();
}

export async function clearProfileEnforcementLog(): Promise<ProfileWatcherStatus> {
  if (isTauriRuntime()) {
    return invoke<ProfileWatcherStatus>("clear_profile_enforcement_log");
  }
  demoWatcherLogs = [];
  return getProfileWatcherStatus();
}

export async function getOpenPorts(): Promise<PortsSnapshot> {
  if (isTauriRuntime()) {
    return invoke<PortsSnapshot>("get_open_ports");
  }

  const byPid = new Map(demoProcesses.map((p) => [p.pid, p]));
  const raw: Array<Omit<PortEntry, "processName" | "exePath">> = [
    {
      protocol: "tcp",
      localAddress: "0.0.0.0",
      localPort: 135,
      remoteAddress: null,
      remotePort: null,
      state: "LISTEN",
      pid: 684,
      isListening: true,
      isLoopback: false,
      serviceHint: "RPC",
    },
    {
      protocol: "tcp",
      localAddress: "0.0.0.0",
      localPort: 445,
      remoteAddress: null,
      remotePort: null,
      state: "LISTEN",
      pid: 4,
      isListening: true,
      isLoopback: false,
      serviceHint: "SMB",
    },
    {
      protocol: "tcp",
      localAddress: "127.0.0.1",
      localPort: 1420,
      remoteAddress: null,
      remotePort: null,
      state: "LISTEN",
      pid: 9016,
      isListening: true,
      isLoopback: true,
      serviceHint: "Vite / Tauri",
    },
    {
      protocol: "tcp",
      localAddress: "0.0.0.0",
      localPort: 3000,
      remoteAddress: null,
      remotePort: null,
      state: "LISTEN",
      pid: 9016,
      isListening: true,
      isLoopback: false,
      serviceHint: "Dev Server",
    },
    {
      protocol: "tcp6",
      localAddress: "::1",
      localPort: 5173,
      remoteAddress: null,
      remotePort: null,
      state: "LISTEN",
      pid: 8812,
      isListening: true,
      isLoopback: true,
      serviceHint: "Vite",
    },
    {
      protocol: "tcp",
      localAddress: "127.0.0.1",
      localPort: 9222,
      remoteAddress: null,
      remotePort: null,
      state: "LISTEN",
      pid: 10240,
      isListening: true,
      isLoopback: true,
      serviceHint: "DevTools",
    },
    {
      protocol: "tcp",
      localAddress: "127.0.0.1",
      localPort: 27036,
      remoteAddress: null,
      remotePort: null,
      state: "LISTEN",
      pid: 12450,
      isListening: true,
      isLoopback: true,
      serviceHint: null,
    },
    {
      protocol: "udp",
      localAddress: "0.0.0.0",
      localPort: 5353,
      remoteAddress: null,
      remotePort: null,
      state: "BOUND",
      pid: 10240,
      isListening: true,
      isLoopback: false,
      serviceHint: "mDNS",
    },
    {
      protocol: "udp6",
      localAddress: "::",
      localPort: 41641,
      remoteAddress: null,
      remotePort: null,
      state: "BOUND",
      pid: 4,
      isListening: true,
      isLoopback: false,
      serviceHint: "Tailscale",
    },
    {
      protocol: "tcp6",
      localAddress: "fd7a:115c:a1e0::7101:efed",
      localPort: 49859,
      remoteAddress: null,
      remotePort: null,
      state: "LISTEN",
      pid: 12450,
      isListening: true,
      isLoopback: false,
      serviceHint: null,
    },
    {
      protocol: "tcp",
      localAddress: "192.168.1.42",
      localPort: 54122,
      remoteAddress: "142.250.190.46",
      remotePort: 443,
      state: "ESTABLISHED",
      pid: 10240,
      isListening: false,
      isLoopback: false,
      serviceHint: null,
    },
    {
      protocol: "tcp",
      localAddress: "192.168.1.42",
      localPort: 54810,
      remoteAddress: "140.82.114.25",
      remotePort: 443,
      state: "ESTABLISHED",
      pid: 8812,
      isListening: false,
      isLoopback: false,
      serviceHint: null,
    },
    {
      protocol: "tcp",
      localAddress: "127.0.0.1",
      localPort: 55002,
      remoteAddress: "127.0.0.1",
      remotePort: 1420,
      state: "ESTABLISHED",
      pid: 11880,
      isListening: false,
      isLoopback: true,
      serviceHint: null,
    },
    {
      protocol: "tcp",
      localAddress: "192.168.1.42",
      localPort: 55104,
      remoteAddress: "23.45.67.89",
      remotePort: 443,
      state: "TIME_WAIT",
      pid: 12450,
      isListening: false,
      isLoopback: false,
      serviceHint: null,
    },
  ];

  const entries: PortEntry[] = raw
    .filter((entry) => entry.pid === null || byPid.has(entry.pid))
    .map((entry) => {
      const proc = entry.pid !== null ? byPid.get(entry.pid) : undefined;
      const processName =
        entry.localPort === 49859
          ? "SilverPalaceClient-Win64-Shipping.exe"
          : (proc?.name ?? null);
      return {
        ...entry,
        processName,
        exePath: proc?.exePath ?? null,
      };
    });

  return {
    timestampMs: Date.now(),
    totalCount: entries.length,
    listeningCount: entries.filter((e) => e.isListening).length,
    establishedCount: entries.filter((e) => e.state === "ESTABLISHED").length,
    entries,
  };
}

export async function copyTextToClipboard(text: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("copy_to_clipboard", { text });
    return;
  }

  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
  } catch {
    // Fall back to hidden textarea + execCommand in restricted browser contexts.
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.top = "-9999px";
  textarea.style.left = "-9999px";
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } finally {
    document.body.removeChild(textarea);
  }
  if (!ok) {
    throw new Error("Browser denied clipboard access.");
  }
}

// ---------------------------------------------------------------------------
// v0.4.0: Startup Apps Manager IPC & Browser Preview
// ---------------------------------------------------------------------------

let demoStartupEntries: StartupEntry[] = [
  {
    id: "registry_hkcu::Discord",
    name: "Discord",
    command: `"C:\\Users\\emily\\AppData\\Local\\Discord\\Update.exe" --processStart Discord.exe`,
    executablePath: "C:\\Users\\emily\\AppData\\Local\\Discord\\Update.exe",
    publisher: "Discord Inc.",
    location: "HKCU\\...\\CurrentVersion\\Run",
    source: "registry_hkcu",
    scope: "current_user",
    enabled: true,
    impact: "high",
    existsOnDisk: true,
    requiresElevation: false,
  },
  {
    id: "registry_hkcu::Steam",
    name: "Steam",
    command: `"C:\\Program Files (x86)\\Steam\\steam.exe" -silent`,
    executablePath: "C:\\Program Files (x86)\\Steam\\steam.exe",
    publisher: "Valve Corporation",
    location: "HKCU\\...\\CurrentVersion\\Run",
    source: "registry_hkcu",
    scope: "current_user",
    enabled: true,
    impact: "high",
    existsOnDisk: true,
    requiresElevation: false,
  },
  {
    id: "registry_hkcu::OneDrive",
    name: "Microsoft OneDrive",
    command: `"C:\\Users\\emily\\AppData\\Local\\Microsoft\\OneDrive\\OneDrive.exe" /background`,
    executablePath: "C:\\Users\\emily\\AppData\\Local\\Microsoft\\OneDrive\\OneDrive.exe",
    publisher: "Microsoft Corporation",
    location: "HKCU\\...\\CurrentVersion\\Run",
    source: "registry_hkcu",
    scope: "current_user",
    enabled: false,
    impact: "not_measured",
    existsOnDisk: true,
    requiresElevation: false,
  },
  {
    id: "registry_hklm::Tailscale",
    name: "Tailscale IPN",
    command: `"C:\\Program Files\\Tailscale\\tailscale-ipn.exe"`,
    executablePath: "C:\\Program Files\\Tailscale\\tailscale-ipn.exe",
    publisher: "Tailscale Inc.",
    location: "HKLM\\...\\CurrentVersion\\Run",
    source: "registry_hklm",
    scope: "all_users",
    enabled: true,
    impact: "medium",
    existsOnDisk: true,
    requiresElevation: true,
  },
  {
    id: "registry_hklm::SecurityHealth",
    name: "Windows Security Notification",
    command: "%windir%\\system32\\SecurityHealthSystray.exe",
    executablePath: "C:\\Windows\\System32\\SecurityHealthSystray.exe",
    publisher: "Microsoft Corporation",
    location: "HKLM\\...\\CurrentVersion\\Run",
    source: "registry_hklm",
    scope: "all_users",
    enabled: true,
    impact: "low",
    existsOnDisk: true,
    requiresElevation: true,
  },
  {
    id: "startup_folder_user::QuickNotes.lnk",
    name: "QuickNotes",
    command: "C:\\Users\\emily\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Startup\\QuickNotes.lnk",
    executablePath: "C:\\Tools\\QuickNotes\\QuickNotes.exe",
    publisher: null,
    location: "C:\\Users\\emily\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Startup",
    source: "startup_folder_user",
    scope: "current_user",
    enabled: true,
    impact: "low",
    existsOnDisk: false,
    requiresElevation: false,
  },
];

export async function getStartupEntries(): Promise<StartupSnapshot> {
  if (isTauriRuntime()) {
    return invoke<StartupSnapshot>("get_startup_entries");
  }
  const entries = structuredClone(demoStartupEntries);
  const enabledCount = entries.filter((e) => e.enabled).length;
  return {
    timestampMs: Date.now(),
    totalCount: entries.length,
    enabledCount,
    disabledCount: entries.length - enabledCount,
    entries,
  };
}

export async function setStartupEntryEnabled(
  id: string,
  enabled: boolean
): Promise<StartupEntry> {
  if (isTauriRuntime()) {
    return invoke<StartupEntry>("set_startup_entry_enabled", { id, enabled });
  }
  const target = demoStartupEntries.find((e) => e.id === id);
  if (!target) {
    throw {
      code: "INVALID_INPUT",
      message: `Startup entry '${id}' was not found.`,
    } satisfies StructuredAppError;
  }
  target.enabled = enabled;
  target.impact = enabled
    ? target.name.toLowerCase().includes("discord") ||
      target.name.toLowerCase().includes("steam") ||
      target.name.toLowerCase().includes("onedrive")
      ? "high"
      : target.name.toLowerCase().includes("tailscale")
        ? "medium"
        : "low"
    : "not_measured";
  return structuredClone(target);
}

// ---------------------------------------------------------------------------
// v0.4.0: Services Manager IPC & Browser Preview
// ---------------------------------------------------------------------------

let demoServices: ServiceEntry[] = [
  {
    name: "RpcSs",
    displayName: "Remote Procedure Call (RPC)",
    description: "The RPCSS service is the Service Control Manager for COM and DCOM servers.",
    state: "running",
    startupType: "automatic",
    pid: 1988,
    binaryPath: "C:\\Windows\\system32\\svchost.exe -k rpcss -p",
    account: "NT AUTHORITY\\NetworkService",
    canStop: false,
    isProtected: true,
  },
  {
    name: "WinDefend",
    displayName: "Microsoft Defender Antivirus Service",
    description: "Helps protect users from malware and other potentially unwanted software.",
    state: "running",
    startupType: "automatic",
    pid: 4120,
    binaryPath: `"C:\\ProgramData\\Microsoft\\Windows Defender\\Platform\\MsMpEng.exe"`,
    account: "LocalSystem",
    canStop: false,
    isProtected: true,
  },
  {
    name: "Spooler",
    displayName: "Print Spooler",
    description: "This service spools print jobs and handles interaction with the printer.",
    state: "running",
    startupType: "automatic",
    pid: 3180,
    binaryPath: "C:\\Windows\\System32\\spoolsv.exe",
    account: "LocalSystem",
    canStop: true,
    isProtected: false,
  },
  {
    name: "Tailscale",
    displayName: "Tailscale",
    description: "Connects this computer to your Tailscale mesh VPN network.",
    state: "running",
    startupType: "automatic",
    pid: 7364,
    binaryPath: `"C:\\Program Files\\Tailscale\\tailscaled.exe"`,
    account: "LocalSystem",
    canStop: true,
    isProtected: false,
  },
  {
    name: "wuauserv",
    displayName: "Windows Update",
    description: "Enables the detection, download, and installation of updates for Windows.",
    state: "stopped",
    startupType: "manual",
    pid: null,
    binaryPath: "C:\\Windows\\system32\\svchost.exe -k netsvcs -p",
    account: "LocalSystem",
    canStop: false,
    isProtected: false,
  },
  {
    name: "SysMain",
    displayName: "SysMain",
    description: "Maintains and improves system performance over time.",
    state: "running",
    startupType: "automatic_delayed",
    pid: 2440,
    binaryPath: "C:\\Windows\\system32\\svchost.exe -k LocalSystemNetworkRestricted -p",
    account: "LocalSystem",
    canStop: true,
    isProtected: false,
  },
  {
    name: "RemoteRegistry",
    displayName: "Remote Registry",
    description: "Enables remote users to modify registry settings on this computer.",
    state: "stopped",
    startupType: "disabled",
    pid: null,
    binaryPath: "C:\\Windows\\system32\\svchost.exe -k localService -p",
    account: "NT AUTHORITY\\LocalService",
    canStop: false,
    isProtected: false,
  },
  {
    name: "BITS",
    displayName: "Background Intelligent Transfer Service",
    description: "Transfers files in the background using idle network bandwidth.",
    state: "running",
    startupType: "automatic_delayed",
    pid: 5120,
    binaryPath: "C:\\Windows\\System32\\svchost.exe -k netsvcs -p",
    account: "LocalSystem",
    canStop: true,
    isProtected: false,
  },
];

export async function getServices(): Promise<ServicesSnapshot> {
  if (isTauriRuntime()) {
    return invoke<ServicesSnapshot>("get_services");
  }
  const entries = structuredClone(demoServices);
  return {
    timestampMs: Date.now(),
    totalCount: entries.length,
    runningCount: entries.filter((s) => s.state === "running").length,
    stoppedCount: entries.filter((s) => s.state === "stopped").length,
    entries,
  };
}

export async function controlService(
  serviceName: string,
  action: ServiceAction
): Promise<ServiceActionResult> {
  if (isTauriRuntime()) {
    return invoke<ServiceActionResult>("control_service", { serviceName, action });
  }
  const svc = demoServices.find((s) => s.name === serviceName);
  if (!svc) {
    throw {
      code: "INVALID_INPUT",
      message: `Service '${serviceName}' was not found.`,
    } satisfies StructuredAppError;
  }
  if ((action === "stop" || action === "restart") && svc.isProtected) {
    throw {
      code: "PERMISSION_DENIED",
      message: `Service '${serviceName}' is protected and cannot be stopped or restarted.`,
      hint: "Core OS services are protected to prevent destabilizing Windows.",
      isPermissionDenied: true,
    } satisfies StructuredAppError;
  }
  if (action === "start" || action === "restart") {
    svc.state = "running";
    svc.pid = svc.pid ?? Math.floor(2000 + Math.random() * 8000);
    svc.canStop = !svc.isProtected;
  } else {
    svc.state = "stopped";
    svc.pid = null;
    svc.canStop = false;
  }
  return {
    serviceName,
    action,
    newState: svc.state,
    newStartupType: null,
    message: `Service '${serviceName}' ${action} completed (state: ${svc.state}).`,
  };
}

export async function setServiceStartupType(
  serviceName: string,
  startupType: ServiceStartupType
): Promise<ServiceActionResult> {
  if (isTauriRuntime()) {
    return invoke<ServiceActionResult>("set_service_startup_type", {
      serviceName,
      startupType,
    });
  }
  const svc = demoServices.find((s) => s.name === serviceName);
  if (!svc) {
    throw {
      code: "INVALID_INPUT",
      message: `Service '${serviceName}' was not found.`,
    } satisfies StructuredAppError;
  }
  if (svc.isProtected) {
    throw {
      code: "PERMISSION_DENIED",
      message: `Service '${serviceName}' is protected and its startup type cannot be modified.`,
      isPermissionDenied: true,
    } satisfies StructuredAppError;
  }
  svc.startupType = startupType;
  return {
    serviceName,
    action: "set_startup_type",
    newState: svc.state,
    newStartupType: startupType,
    message: `Updated startup type for '${serviceName}' to ${startupType}.`,
  };
}

// ---------------------------------------------------------------------------
// v0.4.0: Alerts & Resource Thresholds IPC & Browser Preview
// ---------------------------------------------------------------------------

let demoAlertsEnabled = true;
let demoAlertEvents: AlertEvent[] = [];
let demoActiveBreaches: ActiveAlertBreach[] = [];
const demoBreachSince = new Map<string, number>();
const demoLastFired = new Map<string, number>();

function measureDemoRule(
  rule: AlertRule,
  snap: TelemetrySnapshot
): { observed: number; target: string | null } | null {
  const f = rule.targetFilter?.trim().toLowerCase() || null;
  switch (rule.metric) {
    case "cpu_total":
      return { observed: snap.system.cpu.totalUsagePercent, target: null };
    case "memory_percent":
      return { observed: snap.system.memory.usagePercent, target: null };
    case "gpu_usage": {
      const gpus = snap.system.gpus.filter(
        (g) => (!f || g.name.toLowerCase().includes(f)) && g.usagePercent !== null
      );
      if (gpus.length === 0) return null;
      const top = gpus.reduce((a, b) => ((b.usagePercent ?? 0) > (a.usagePercent ?? 0) ? b : a));
      return { observed: top.usagePercent ?? 0, target: top.name };
    }
    case "gpu_vram_percent": {
      const gpus = snap.system.gpus.filter(
        (g) =>
          (!f || g.name.toLowerCase().includes(f)) &&
          g.usedMemoryBytes !== null &&
          (g.totalMemoryBytes ?? 0) > 0
      );
      if (gpus.length === 0) return null;
      const pct = (g: (typeof gpus)[number]) =>
        ((g.usedMemoryBytes ?? 0) / (g.totalMemoryBytes ?? 1)) * 100;
      const top = gpus.reduce((a, b) => (pct(b) > pct(a) ? b : a));
      return { observed: pct(top), target: top.name };
    }
    case "gpu_temp_c": {
      const gpus = snap.system.gpus.filter(
        (g) =>
          (!f || g.name.toLowerCase().includes(f)) &&
          g.temperatureC !== null &&
          g.temperatureC !== undefined
      );
      if (gpus.length === 0) return null;
      const top = gpus.reduce((a, b) =>
        (b.temperatureC ?? 0) > (a.temperatureC ?? 0) ? b : a
      );
      return { observed: top.temperatureC ?? 0, target: top.name };
    }
    case "disk_volume_percent": {
      const vols = snap.system.disk.volumes.filter(
        (v) =>
          !f ||
          v.mountPoint.toLowerCase().includes(f) ||
          v.name.toLowerCase().includes(f)
      );
      if (vols.length === 0) return null;
      const top = vols.reduce((a, b) => (b.usagePercent > a.usagePercent ? b : a));
      return { observed: top.usagePercent, target: top.mountPoint };
    }
    case "process_cpu": {
      const procs = snap.processes.filter((p) => !f || p.name.toLowerCase().includes(f));
      if (procs.length === 0) return null;
      const top = procs.reduce((a, b) => (b.cpuPercent > a.cpuPercent ? b : a));
      return { observed: top.cpuPercent, target: `${top.name} (PID ${top.pid})` };
    }
    case "process_memory_mb": {
      const procs = snap.processes.filter((p) => !f || p.name.toLowerCase().includes(f));
      if (procs.length === 0) return null;
      const top = procs.reduce((a, b) => (b.memoryBytes > a.memoryBytes ? b : a));
      return {
        observed: top.memoryBytes / (1024 * 1024),
        target: `${top.name} (PID ${top.pid})`,
      };
    }
  }
}

function evaluateDemoAlerts(snap: TelemetrySnapshot): void {
  if (!demoAlertsEnabled) {
    demoActiveBreaches = [];
    demoBreachSince.clear();
    return;
  }
  const now = Date.now();
  const nextBreaches: ActiveAlertBreach[] = [];
  for (const rule of demoConfig.alertRules) {
    if (!rule.enabled) {
      demoBreachSince.delete(rule.id);
      continue;
    }
    const measured = measureDemoRule(rule, snap);
    if (!measured || measured.observed < rule.threshold) {
      demoBreachSince.delete(rule.id);
      continue;
    }
    const sinceMs = demoBreachSince.get(rule.id) ?? now;
    demoBreachSince.set(rule.id, sinceMs);
    const unit = rule.metric === "process_memory_mb" ? " MB" : "%";
    const msg = measured.target
      ? `${rule.name} on ${measured.target}: ${measured.observed.toFixed(1)}${unit} (threshold ${rule.threshold.toFixed(1)}${unit}).`
      : `${rule.name}: ${measured.observed.toFixed(1)}${unit} (threshold ${rule.threshold.toFixed(1)}${unit}).`;

    nextBreaches.push({
      ruleId: rule.id,
      ruleName: rule.name,
      metric: rule.metric,
      severity: rule.severity,
      observedValue: measured.observed,
      threshold: rule.threshold,
      message: msg,
      target: measured.target,
      sinceMs,
    });

    const last = demoLastFired.get(rule.id) ?? 0;
    if (now - sinceMs >= rule.durationSecs * 1000 && now - last >= rule.cooldownSecs * 1000) {
      demoLastFired.set(rule.id, now);
      const ev: AlertEvent = {
        id: `demo-ev-${now}-${Math.random().toString(36).slice(2, 6)}`,
        ruleId: rule.id,
        ruleName: rule.name,
        metric: rule.metric,
        severity: rule.severity,
        observedValue: measured.observed,
        threshold: rule.threshold,
        message: msg,
        target: measured.target,
        timestampMs: now,
        acknowledged: false,
      };
      demoAlertEvents = [ev, ...demoAlertEvents].slice(0, 150);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("btm-alert-triggered", { detail: ev }));
      }
    }
  }
  demoActiveBreaches = nextBreaches;
}

export async function getAlertStatus(): Promise<AlertEngineStatus> {
  if (isTauriRuntime()) {
    return invoke<AlertEngineStatus>("get_alert_status");
  }
  return {
    enabled: demoAlertsEnabled,
    activeBreaches: structuredClone(demoActiveBreaches),
    recentEvents: structuredClone(demoAlertEvents),
    unacknowledgedCount: demoAlertEvents.filter((e) => !e.acknowledged).length,
  };
}

export async function saveAlertRule(rule: AlertRule): Promise<AlertRule> {
  if (isTauriRuntime()) {
    return invoke<AlertRule>("save_alert_rule", { rule });
  }
  const now = Date.now();
  const clean: AlertRule = {
    ...rule,
    id: rule.id || `demo-alert-${now}-${Math.random().toString(36).slice(2, 6)}`,
    name: rule.name.trim(),
    targetFilter: rule.targetFilter?.trim() || null,
    createdAt: rule.createdAt || now,
    updatedAt: now,
  };
  const idx = demoConfig.alertRules.findIndex((r) => r.id === clean.id);
  if (idx >= 0) {
    demoConfig.alertRules[idx] = clean;
  } else {
    demoConfig.alertRules.push(clean);
  }
  return structuredClone(clean);
}

export async function deleteAlertRule(id: string): Promise<boolean> {
  if (isTauriRuntime()) {
    return invoke<boolean>("delete_alert_rule", { id });
  }
  const prev = demoConfig.alertRules.length;
  demoConfig.alertRules = demoConfig.alertRules.filter((r) => r.id !== id);
  demoActiveBreaches = demoActiveBreaches.filter((b) => b.ruleId !== id);
  demoBreachSince.delete(id);
  return demoConfig.alertRules.length < prev;
}

export async function toggleAlertRule(id: string, enabled: boolean): Promise<AlertRule> {
  if (isTauriRuntime()) {
    return invoke<AlertRule>("toggle_alert_rule", { id, enabled });
  }
  const rule = demoConfig.alertRules.find((r) => r.id === id);
  if (!rule) {
    throw { code: "INVALID_INPUT", message: `Alert rule '${id}' not found.` } satisfies StructuredAppError;
  }
  rule.enabled = enabled;
  rule.updatedAt = Date.now();
  return structuredClone(rule);
}

export async function setAlertsEnabled(enabled: boolean): Promise<AlertEngineStatus> {
  if (isTauriRuntime()) {
    return invoke<AlertEngineStatus>("set_alerts_enabled", { enabled });
  }
  demoAlertsEnabled = enabled;
  if (!enabled) {
    demoActiveBreaches = [];
    demoBreachSince.clear();
  }
  return getAlertStatus();
}

export async function acknowledgeAllAlerts(): Promise<AlertEngineStatus> {
  if (isTauriRuntime()) {
    return invoke<AlertEngineStatus>("acknowledge_all_alerts");
  }
  demoAlertEvents = demoAlertEvents.map((e) => ({ ...e, acknowledged: true }));
  return getAlertStatus();
}

export async function clearAlertEvents(): Promise<AlertEngineStatus> {
  if (isTauriRuntime()) {
    return invoke<AlertEngineStatus>("clear_alert_events");
  }
  demoAlertEvents = [];
  return getAlertStatus();
}

export async function testAlertRule(id: string): Promise<AlertEvent> {
  if (isTauriRuntime()) {
    return invoke<AlertEvent>("test_alert_rule", { id });
  }
  const rule = demoConfig.alertRules.find((r) => r.id === id);
  if (!rule) {
    throw { code: "INVALID_INPUT", message: `Alert rule '${id}' not found.` } satisfies StructuredAppError;
  }
  const unit =
    rule.metric === "process_memory_mb"
      ? " MB"
      : rule.metric === "gpu_temp_c"
        ? "°C"
        : "%";
  const ev: AlertEvent = {
    id: `demo-test-${Date.now()}`,
    ruleId: rule.id,
    ruleName: rule.name,
    metric: rule.metric,
    severity: rule.severity,
    observedValue: rule.threshold,
    threshold: rule.threshold,
    message: `[Test] ${rule.name} triggered threshold (${rule.threshold.toFixed(1)}${unit}).`,
    target: rule.targetFilter,
    timestampMs: Date.now(),
    acknowledged: false,
  };
  demoAlertEvents = [ev, ...demoAlertEvents].slice(0, 150);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("btm-alert-triggered", { detail: ev }));
  }
  return structuredClone(ev);
}

// ---------------------------------------------------------------------------
// v0.4.0: System Tray & Mini HUD Window Controls
// ---------------------------------------------------------------------------

let demoHudVisible = false;

export async function toggleMiniHud(): Promise<boolean> {
  if (isTauriRuntime()) {
    return invoke<boolean>("toggle_mini_hud");
  }
  demoHudVisible = !demoHudVisible;
  return demoHudVisible;
}

export async function getMiniHudVisible(): Promise<boolean> {
  if (isTauriRuntime()) {
    return invoke<boolean>("get_mini_hud_visible");
  }
  return demoHudVisible;
}

export async function showMainWindow(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("show_main_window");
  }
}

export async function setHudAlwaysOnTop(enabled: boolean): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("set_hud_always_on_top", { enabled });
    return;
  }
  demoConfig.settings.hudAlwaysOnTop = enabled;
}

// ---------------------------------------------------------------------------
// v0.5.0: UAC, URL Opener, Process Power Tools, File Locks, Cleanup Presets,
//         Dev Artifacts, Power Plans / Focus Mode, Hotkeys & Scheduled Tasks
// ---------------------------------------------------------------------------

export async function restartAsAdmin(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("restart_as_admin");
    return;
  }
  throw {
    code: "UNSUPPORTED_OPERATION",
    message: "UAC elevation relaunch runs only inside the native Windows desktop app.",
    hint: "In the Windows build, clicking Restart as Administrator triggers a UAC prompt and relaunches elevated.",
  } satisfies StructuredAppError;
}

export async function openExternalUrl(url: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("open_external_url", { url });
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

export async function terminateProcessTree(
  pid: number,
  force: boolean
): Promise<ProcessTreeActionResult> {
  if (isTauriRuntime()) {
    return invoke<ProcessTreeActionResult>("terminate_process_tree", { pid, force });
  }
  const target = demoProcesses.find((p) => p.pid === pid);
  if (!target) {
    throw { code: "INVALID_INPUT", message: `Process ${pid} was not found.` } satisfies StructuredAppError;
  }
  if (target.protectedReason) {
    throw {
      code: "PERMISSION_DENIED",
      message: target.protectedReason,
      isPermissionDenied: true,
    } satisfies StructuredAppError;
  }
  const childrenMap = new Map<number, number[]>();
  for (const p of demoProcesses) {
    if (p.parentPid !== null) {
      const list = childrenMap.get(p.parentPid) ?? [];
      list.push(p.pid);
      childrenMap.set(p.parentPid, list);
    }
  }
  const killed: number[] = [];
  const queue = [pid];
  const visited = new Set<number>([pid]);
  while (queue.length > 0) {
    const cur = queue.shift()!;
    killed.push(cur);
    for (const kid of childrenMap.get(cur) ?? []) {
      if (!visited.has(kid)) {
        visited.add(kid);
        queue.push(kid);
      }
    }
  }
  demoProcesses = demoProcesses.filter((p) => !visited.has(p.pid));
  return {
    rootPid: pid,
    terminatedPids: killed.reverse(),
    failed: [],
    message: `Terminated process tree for PID ${pid} (${killed.length} process(es) stopped).`,
  };
}

export async function setProcessSuspended(
  pid: number,
  suspended: boolean
): Promise<ProcessActionResult> {
  if (isTauriRuntime()) {
    return invoke<ProcessActionResult>("set_process_suspended", { pid, suspended });
  }
  const target = demoProcesses.find((p) => p.pid === pid);
  if (!target) {
    throw { code: "INVALID_INPUT", message: `Process ${pid} was not found.` } satisfies StructuredAppError;
  }
  if (target.protectedReason) {
    throw {
      code: "PERMISSION_DENIED",
      message: target.protectedReason,
      isPermissionDenied: true,
    } satisfies StructuredAppError;
  }
  target.status = suspended ? "Suspended" : "Running";
  return {
    pid,
    action: suspended ? "suspend" : "resume",
    message: suspended ? `Suspended ${target.name} (PID ${pid}).` : `Resumed ${target.name} (PID ${pid}).`,
    newPriority: null,
  };
}

export async function findFileLocks(path: string): Promise<FileLockLookupResult> {
  if (isTauriRuntime()) {
    return invoke<FileLockLookupResult>("find_file_locks", { path });
  }
  const clean = path.trim();
  if (!clean) {
    throw { code: "INVALID_INPUT", message: "Path cannot be empty." } satisfies StructuredAppError;
  }
  const holder = demoProcesses.find((p) => p.name.toLowerCase().includes("code")) ?? demoProcesses[3];
  return {
    path: clean,
    supported: true,
    holders: holder
      ? [
          {
            pid: holder.pid,
            name: holder.name,
            appType: "Main Window",
            serviceName: null,
          },
        ]
      : [],
    note: "Simulated Restart Manager lock lookup (browser preview).",
  };
}

export async function getCleanupPresets(): Promise<CleanupPreset[]> {
  if (isTauriRuntime()) {
    return invoke<CleanupPreset[]>("get_cleanup_presets");
  }
  return [
    {
      id: "win_user_temp",
      name: "User Temp Files",
      description: "Temporary files and installers inside your Windows user TEMP directory older than 3 days.",
      category: "System",
      targetPath: "C:\\Users\\emily\\AppData\\Local\\Temp",
      exists: true,
      recursive: true,
      extensions: ["tmp", "log", "bak", "old"],
      minAgeDays: 3,
      minSizeBytes: null,
      skipLocked: true,
    },
    {
      id: "nvidia_dxcache",
      name: "NVIDIA DX Shader Cache",
      description: "Rebuilt automatically by the NVIDIA driver when games launch.",
      category: "GPU Cache",
      targetPath: "C:\\Users\\emily\\AppData\\Local\\NVIDIA\\DXCache",
      exists: true,
      recursive: true,
      extensions: [],
      minAgeDays: 7,
      minSizeBytes: null,
      skipLocked: true,
    },
    {
      id: "chrome_cache",
      name: "Google Chrome Cache",
      description: "Default profile HTTP cache (does not remove bookmarks, history, or logins).",
      category: "Browser",
      targetPath: "C:\\Users\\emily\\AppData\\Local\\Google\\Chrome\\User Data\\Default\\Cache\\Cache_Data",
      exists: true,
      recursive: true,
      extensions: [],
      minAgeDays: 7,
      minSizeBytes: null,
      skipLocked: true,
    },
    {
      id: "win_crash_dumps",
      name: "Windows Crash Dumps",
      description: "Application crash dump (.dmp) files saved under LocalAppData.",
      category: "System",
      targetPath: "C:\\Users\\emily\\AppData\\Local\\CrashDumps",
      exists: true,
      recursive: true,
      extensions: ["dmp", "hdmp", "mdmp"],
      minAgeDays: 0,
      minSizeBytes: null,
      skipLocked: true,
    },
  ];
}

export async function scanDevArtifacts(rootPath: string): Promise<DevArtifactsScanResult> {
  if (isTauriRuntime()) {
    return invoke<DevArtifactsScanResult>("scan_dev_artifacts", { rootPath });
  }
  const base = rootPath.trim() || "C:\\Users\\emily\\Projects";
  const nowSec = Math.floor(Date.now() / 1000);
  const entries = [
    {
      path: `${base}\\BetterTaskManager\\src-tauri\\target`,
      kind: "target",
      projectName: "src-tauri",
      sizeBytes: 3_840_000_000,
      fileCount: 14_280,
      modifiedEpochSecs: nowSec - 7_200,
    },
    {
      path: `${base}\\web-dashboard\\node_modules`,
      kind: "node_modules",
      projectName: "web-dashboard",
      sizeBytes: 642_000_000,
      fileCount: 38_920,
      modifiedEpochSecs: nowSec - 86_400 * 5,
    },
    {
      path: `${base}\\portfolio-site\\.next`,
      kind: ".next",
      projectName: "portfolio-site",
      sizeBytes: 218_500_000,
      fileCount: 1_940,
      modifiedEpochSecs: nowSec - 86_400 * 12,
    },
    {
      path: `${base}\\ml-scripts\\__pycache__`,
      kind: "__pycache__",
      projectName: "ml-scripts",
      sizeBytes: 42_100_000,
      fileCount: 185,
      modifiedEpochSecs: nowSec - 86_400 * 21,
    },
  ];
  return {
    rootPath: base,
    scannedDirs: 184,
    totalBytes: entries.reduce((sum, e) => sum + e.sizeBytes, 0),
    entries,
  };
}

let demoActivePlanGuid = "381b4222-f694-41f0-9685-ff5bb260df2e";
let demoPrevPlanGuid: string | null = null;
let demoPrevPlanName: string | null = null;

const DEMO_POWER_PLANS = [
  { guid: "381b4222-f694-41f0-9685-ff5bb260df2e", name: "Balanced" },
  { guid: "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c", name: "High Performance" },
  { guid: "a1841308-3541-4fab-bc81-f71556f20b4a", name: "Power Saver" },
  { guid: "e9a42b02-d5df-448d-aa00-03f14749eb61", name: "Ultimate Performance" },
];

export async function getPowerStatus(): Promise<PowerPlansSnapshot> {
  if (isTauriRuntime()) {
    return invoke<PowerPlansSnapshot>("get_power_status");
  }
  const active = demoConfig.focusMode.manualActive;
  return {
    supported: true,
    activeGuid: demoActivePlanGuid,
    plans: DEMO_POWER_PLANS.map((p) => ({
      ...p,
      active: p.guid === demoActivePlanGuid,
    })),
    focusMode: {
      active,
      manualActive: demoConfig.focusMode.manualActive,
      matchedProcess: null,
      activePowerPlanGuid: demoActivePlanGuid,
      previousPowerPlanGuid: demoPrevPlanGuid,
      previousPowerPlanName: demoPrevPlanName,
      suppressingAlertNotifications: active && demoConfig.focusMode.pauseAlertsDuringFocus,
    },
    note: null,
  };
}

export async function setPowerPlan(guid: string): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>("set_power_plan", { guid });
  }
  const found = DEMO_POWER_PLANS.find((p) => p.guid === guid);
  if (!found) {
    throw { code: "INVALID_INPUT", message: `Power plan '${guid}' not found.` } satisfies StructuredAppError;
  }
  demoActivePlanGuid = found.guid;
  return `Switched power plan to ${found.name}.`;
}

export async function saveFocusModeConfig(focus: FocusModeConfig): Promise<FocusModeConfig> {
  if (isTauriRuntime()) {
    return invoke<FocusModeConfig>("save_focus_mode_config", { focus });
  }
  demoConfig.focusMode = structuredClone(focus);
  return structuredClone(demoConfig.focusMode);
}

export async function setFocusModeManual(active: boolean): Promise<FocusModeStatus> {
  if (isTauriRuntime()) {
    return invoke<FocusModeStatus>("set_focus_mode_manual", { active });
  }
  const wasActive = demoConfig.focusMode.manualActive;
  demoConfig.focusMode.manualActive = active;
  if (!wasActive && active && demoConfig.focusMode.targetPowerPlanGuid) {
    if (demoConfig.focusMode.targetPowerPlanGuid !== demoActivePlanGuid) {
      const cur = DEMO_POWER_PLANS.find((p) => p.guid === demoActivePlanGuid);
      demoPrevPlanGuid = demoActivePlanGuid;
      demoPrevPlanName = cur?.name ?? "Balanced";
      demoActivePlanGuid = demoConfig.focusMode.targetPowerPlanGuid;
    }
  } else if (wasActive && !active && demoPrevPlanGuid) {
    demoActivePlanGuid = demoPrevPlanGuid;
    demoPrevPlanGuid = null;
    demoPrevPlanName = null;
  }
  return {
    active,
    manualActive: active,
    matchedProcess: null,
    activePowerPlanGuid: demoActivePlanGuid,
    previousPowerPlanGuid: demoPrevPlanGuid,
    previousPowerPlanName: demoPrevPlanName,
    suppressingAlertNotifications: active && demoConfig.focusMode.pauseAlertsDuringFocus,
  };
}

export async function getHotkeyStatus(): Promise<HotkeyStatus> {
  if (isTauriRuntime()) {
    return invoke<HotkeyStatus>("get_hotkey_status");
  }
  const en = demoConfig.settings.globalHotkeysEnabled;
  return {
    supported: true,
    enabled: en,
    showMain: demoConfig.settings.hotkeyShowMain,
    toggleHud: demoConfig.settings.hotkeyToggleHud,
    showMainActive: en,
    toggleHudActive: en,
    showMainError: null,
    toggleHudError: null,
  };
}

let demoScheduledTasks: ScheduledTaskEntry[] = [
  {
    id: "\\GoogleUpdateTaskMachineCore",
    name: "GoogleUpdateTaskMachineCore",
    path: "\\",
    state: "ready",
    enabled: true,
    author: "Google LLC",
    description: "Keeps Google Chrome and related components up to date.",
    actions: '"C:\\Program Files (x86)\\Google\\Update\\GoogleUpdate.exe" /c',
    lastRunTime: new Date(Date.now() - 3_600_000).toISOString(),
    nextRunTime: new Date(Date.now() + 3_600_000 * 5).toISOString(),
    lastTaskResult: 0,
    isMicrosoft: false,
    protected: false,
  },
  {
    id: "\\DiscordAutoUpdate",
    name: "DiscordAutoUpdate",
    path: "\\",
    state: "ready",
    enabled: true,
    author: "Discord Inc.",
    description: "Checks for Discord client updates at logon.",
    actions: '"C:\\ProgramData\\SquirrelMachineInstalls\\Discord.exe" --checkInstall',
    lastRunTime: new Date(Date.now() - 86_400_000).toISOString(),
    nextRunTime: new Date(Date.now() + 86_400_000).toISOString(),
    lastTaskResult: 0,
    isMicrosoft: false,
    protected: false,
  },
  {
    id: "\\AdobeGCInvoker",
    name: "AdobeGCInvoker-1.0",
    path: "\\",
    state: "disabled",
    enabled: false,
    author: "Adobe Inc.",
    description: "Runs Adobe Creative Cloud background integrity checks.",
    actions: '"C:\\Program Files (x86)\\Common Files\\Adobe\\AdobeGCClient\\AGCInvokerUtility.exe"',
    lastRunTime: new Date(Date.now() - 86_400_000 * 7).toISOString(),
    nextRunTime: null,
    lastTaskResult: 0,
    isMicrosoft: false,
    protected: false,
  },
  {
    id: "\\NVIDIA GeForce Experience SelfUpdate",
    name: "NvTmRepOnLogon",
    path: "\\",
    state: "running",
    enabled: true,
    author: "NVIDIA Corporation",
    description: "Reports NVIDIA driver telemetry and checks for updates.",
    actions: '"C:\\Program Files\\NVIDIA Corporation\\NvBackend\\NvTmRep.exe"',
    lastRunTime: new Date(Date.now() - 600_000).toISOString(),
    nextRunTime: new Date(Date.now() + 86_400_000).toISOString(),
    lastTaskResult: 267009,
    isMicrosoft: false,
    protected: false,
  },
  {
    id: "\\Microsoft\\Windows\\Windows Defender\\Windows Defender Scheduled Scan",
    name: "Windows Defender Scheduled Scan",
    path: "\\Microsoft\\Windows\\Windows Defender\\",
    state: "ready",
    enabled: true,
    author: "Microsoft Corporation",
    description: "Periodic antivirus scan managed by Windows Security.",
    actions: '"C:\\ProgramData\\Microsoft\\Windows Defender\\Platform\\MpCmdRun.exe" Scan -ScheduleJob',
    lastRunTime: new Date(Date.now() - 86_400_000).toISOString(),
    nextRunTime: new Date(Date.now() + 86_400_000).toISOString(),
    lastTaskResult: 0,
    isMicrosoft: true,
    protected: true,
  },
  {
    id: "\\Microsoft\\Windows\\WindowsUpdate\\Scheduled Start",
    name: "Scheduled Start",
    path: "\\Microsoft\\Windows\\WindowsUpdate\\",
    state: "ready",
    enabled: true,
    author: "Microsoft Corporation",
    description: "Core Windows Update maintenance trigger.",
    actions: "C:\\Windows\\system32\\sc.exe start wuauserv",
    lastRunTime: new Date(Date.now() - 7_200_000).toISOString(),
    nextRunTime: new Date(Date.now() + 14_400_000).toISOString(),
    lastTaskResult: 0,
    isMicrosoft: true,
    protected: true,
  },
  {
    id: "\\Microsoft\\Windows\\Customer Experience Improvement Program\\Consolidator",
    name: "Consolidator",
    path: "\\Microsoft\\Windows\\Customer Experience Improvement Program\\",
    state: "ready",
    enabled: true,
    author: "Microsoft Corporation",
    description: "Collects and uploads Windows Customer Experience usage data.",
    actions: "C:\\Windows\\System32\\wsqmcons.exe",
    lastRunTime: new Date(Date.now() - 18_000_000).toISOString(),
    nextRunTime: new Date(Date.now() + 21_600_000).toISOString(),
    lastTaskResult: 0,
    isMicrosoft: true,
    protected: false,
  },
];

export async function getScheduledTasks(): Promise<ScheduledTasksSnapshot> {
  if (isTauriRuntime()) {
    return invoke<ScheduledTasksSnapshot>("get_scheduled_tasks");
  }
  const readyCount = demoScheduledTasks.filter((t) => t.state === "ready").length;
  const runningCount = demoScheduledTasks.filter((t) => t.state === "running").length;
  const disabledCount = demoScheduledTasks.filter((t) => t.state === "disabled").length;
  return {
    supported: true,
    isElevated: false,
    totalCount: demoScheduledTasks.length,
    readyCount,
    runningCount,
    disabledCount,
    entries: structuredClone(demoScheduledTasks),
    note: null,
  };
}

export async function setScheduledTaskEnabled(
  path: string,
  name: string,
  enabled: boolean
): Promise<ScheduledTaskActionResult> {
  if (isTauriRuntime()) {
    return invoke<ScheduledTaskActionResult>("set_scheduled_task_enabled", { path, name, enabled });
  }
  const task = demoScheduledTasks.find((t) => t.path === path && t.name === name);
  if (!task) {
    throw { code: "INVALID_INPUT", message: `Scheduled task '${name}' not found.` } satisfies StructuredAppError;
  }
  if (!enabled && task.protected) {
    throw {
      code: "PERMISSION_DENIED",
      message: `'${name}' is a protected Windows core scheduled task.`,
      hint: "Disabling core Defender or Windows Update tasks is blocked to keep Windows stable.",
      isPermissionDenied: true,
    } satisfies StructuredAppError;
  }
  task.enabled = enabled;
  task.state = enabled ? "ready" : "disabled";
  return {
    path,
    name,
    action: enabled ? "enable" : "disable",
    message: `Scheduled task '${name}' ${enabled ? "enabled" : "disabled"}.`,
  };
}

export async function runScheduledTaskNow(
  path: string,
  name: string
): Promise<ScheduledTaskActionResult> {
  if (isTauriRuntime()) {
    return invoke<ScheduledTaskActionResult>("run_scheduled_task_now", { path, name });
  }
  const task = demoScheduledTasks.find((t) => t.path === path && t.name === name);
  if (!task) {
    throw { code: "INVALID_INPUT", message: `Scheduled task '${name}' not found.` } satisfies StructuredAppError;
  }
  task.state = "running";
  task.lastRunTime = new Date().toISOString();
  return {
    path,
    name,
    action: "run",
    message: `Started scheduled task '${name}'.`,
  };
}

// ---------------------------------------------------------------------------
// v0.5.2: Native Application Icons IPC + Demo SVG Preview Badges
// ---------------------------------------------------------------------------

function makeDemoSvgIcon(bg: string, label: string, fg = "#ffffff"): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${bg}"/><text x="16" y="21" text-anchor="middle" font-family="Inter,Segoe UI,Arial,sans-serif" font-size="${label.length > 2 ? 10 : 12}" font-weight="700" fill="${fg}">${label}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const DEMO_ICON_RULES: Array<{ match: string; bg: string; label: string; fg?: string }> = [
  { match: "bettertaskmanager", bg: "#0284c7", label: "BT" },
  { match: "better-task-manager", bg: "#0284c7", label: "BT" },
  { match: "code.exe", bg: "#0078d4", label: "VS" },
  { match: "chrome.exe", bg: "#1a73e8", label: "Ch" },
  { match: "googleupdate", bg: "#1a73e8", label: "G" },
  { match: "googledrive", bg: "#0f9d58", label: "GD" },
  { match: "google", bg: "#1a73e8", label: "G" },
  { match: "brave", bg: "#fb542b", label: "Br" },
  { match: "discord", bg: "#5865f2", label: "D" },
  { match: "steam", bg: "#1b2838", label: "St" },
  { match: "tailscale", bg: "#1e293b", label: "TS" },
  { match: "nvidia", bg: "#76b900", label: "NV", fg: "#0b1100" },
  { match: "nvtmrep", bg: "#76b900", label: "NV", fg: "#0b1100" },
  { match: "adobe", bg: "#ff0000", label: "Ad" },
  { match: "onedrive", bg: "#0364b8", label: "OD" },
  { match: "teams", bg: "#5059c9", label: "T" },
  { match: "epic", bg: "#202020", label: "EG" },
  { match: "riot", bg: "#d13639", label: "R" },
  { match: "lghub", bg: "#00b8fc", label: "LG", fg: "#021824" },
  { match: "spotify", bg: "#1db954", label: "Sp", fg: "#041c0d" },
  { match: "explorer.exe", bg: "#eab308", label: "Ex", fg: "#1c1917" },
  { match: "powershell", bg: "#012456", label: "PS" },
  { match: "rust-analyzer", bg: "#dea584", label: "ra", fg: "#1f130d" },
  { match: "cargo", bg: "#b45309", label: "Cg" },
];

const DEMO_FALLBACK_ONLY = [
  "svchost.exe",
  "services.exe",
  "msmpeng.exe",
  "ntoskrnl.exe",
  "registry",
  "wsqmcons.exe",
  "sc.exe",
  "mpcmdrun.exe",
];

function demoIconForPath(raw: string): string | null {
  const lc = raw.toLowerCase();
  if (DEMO_FALLBACK_ONLY.some((tok) => lc.includes(tok))) {
    return null;
  }
  const hit = DEMO_ICON_RULES.find((rule) => lc.includes(rule.match));
  return hit ? makeDemoSvgIcon(hit.bg, hit.label, hit.fg) : null;
}

export async function getAppIcons(
  paths: string[]
): Promise<Record<string, string | null>> {
  if (paths.length === 0) return {};
  if (isTauriRuntime()) {
    return invoke<Record<string, string | null>>("get_app_icons", { paths });
  }
  const out: Record<string, string | null> = {};
  for (const p of paths) {
    out[p] = demoIconForPath(p);
  }
  return out;
}
