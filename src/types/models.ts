export type ActiveTab =
  | "overview"
  | "processes"
  | "ports"
  | "startup"
  | "services"
  | "tasks"
  | "alerts"
  | "disk"
  | "profiles"
  | "settings";

export type ProcessPriority =
  | "idle"
  | "below_normal"
  | "normal"
  | "above_normal"
  | "high"
  | "realtime";

export type MatchMode = "exact" | "substring" | "regex";
export type ThemePreference = "dark" | "light" | "system";
export type ProcessViewMode = "flat" | "tree";
export type UiDensity = "compact" | "comfortable" | "spacious";
export type CornerRadiusStyle = "sharp" | "rounded" | "pill";
export type SidebarMode = "expanded" | "compact";
export type SidebarPosition = "left" | "right";
export type ChartStyle = "area" | "line" | "step";
export type OverviewColumns = "auto" | "one" | "two" | "three";
export type UnitSystem = "binary" | "iec" | "decimal";
export type StartupTab =
  | "overview"
  | "processes"
  | "ports"
  | "startup"
  | "services"
  | "tasks"
  | "alerts"
  | "disk"
  | "profiles";

export interface CustomColors {
  accentPrimary: string | null;
  bgApp: string | null;
  bgSidebar: string | null;
  bgSurface: string | null;
  bgElevated: string | null;
  accentCpu: string | null;
  accentMem: string | null;
  accentDisk: string | null;
  accentNet: string | null;
  accentGpu: string | null;
  accentDanger: string | null;
}

export interface OverviewWidgets {
  showPerCoreBars: boolean;
  showDiskCard: boolean;
  showNetworkCard: boolean;
  showGpuSection: boolean;
  showTopConsumers: boolean;
}

export interface ProcessColumnVisibility {
  status: boolean;
  disk: boolean;
  gpu: boolean;
  priority: boolean;
  user: boolean;
}

export interface PlatformCapabilities {
  canSetPriority: boolean;
  canSetAffinity: boolean;
  supportsGracefulClose: boolean;
  supportsPerProcessGpu: boolean;
  supportsPerProcessNetwork: boolean;
  notes: string[];
}

export interface HostInfo {
  hostname: string;
  osName: string;
  osVersion: string;
  kernelVersion: string;
  arch: string;
  cpuBrand: string;
  physicalCores: number;
  logicalCores: number;
  isElevated: boolean;
  currentPid: number;
  configPath: string;
  capabilities: PlatformCapabilities;
}

export interface CoreUsage {
  id: number;
  name: string;
  usagePercent: number;
  frequencyMhz: number;
}

export interface CpuOverview {
  totalUsagePercent: number;
  brand: string;
  physicalCores: number;
  logicalCores: number;
  frequencyMhz: number;
  perCore: CoreUsage[];
}

export interface MemoryOverview {
  totalBytes: number;
  usedBytes: number;
  availableBytes: number;
  freeBytes: number;
  usagePercent: number;
  swapTotalBytes: number;
  swapUsedBytes: number;
  swapUsagePercent: number;
}

export interface VolumeInfo {
  name: string;
  mountPoint: string;
  fileSystem: string;
  kind: string;
  totalBytes: number;
  availableBytes: number;
  usedBytes: number;
  usagePercent: number;
  isRemovable: boolean;
  readBytesPerSec: number;
  writeBytesPerSec: number;
}

export interface DiskIoOverview {
  totalReadBytesPerSec: number;
  totalWriteBytesPerSec: number;
  volumes: VolumeInfo[];
}

export interface NetworkInterfaceStats {
  name: string;
  rxBytesPerSec: number;
  txBytesPerSec: number;
  totalRxBytes: number;
  totalTxBytes: number;
}

export interface NetworkOverview {
  totalRxBytesPerSec: number;
  totalTxBytesPerSec: number;
  interfaces: NetworkInterfaceStats[];
}

export interface GpuInfo {
  name: string;
  vendor: string;
  usagePercent: number | null;
  usedMemoryBytes: number | null;
  totalMemoryBytes: number | null;
  temperatureC?: number | null;
  fanSpeedPercent?: number | null;
  coreClockMhz?: number | null;
  memoryClockMhz?: number | null;
  powerDrawWatts?: number | null;
  powerLimitWatts?: number | null;
}

export interface SystemOverview {
  timestampMs: number;
  uptimeSecs: number;
  processCount: number;
  cpu: CpuOverview;
  memory: MemoryOverview;
  disk: DiskIoOverview;
  network: NetworkOverview;
  gpus: GpuInfo[];
}

export interface ProcessSummary {
  pid: number;
  parentPid: number | null;
  name: string;
  exePath: string | null;
  status: string;
  cpuPercent: number;
  memoryBytes: number;
  memoryPercent: number;
  diskReadBytesPerSec: number;
  diskWriteBytesPerSec: number;
  networkBytesPerSec: number | null;
  gpuPercent: number | null;
  gpuMemoryBytes: number | null;
  user: string | null;
  priority: ProcessPriority | null;
  runTimeSecs: number;
}

export interface TelemetrySnapshot {
  system: SystemOverview;
  processes: ProcessSummary[];
}

export interface ProcessDetails {
  summary: ProcessSummary;
  cmd: string[];
  cwd: string | null;
  virtualMemoryBytes: number;
  totalReadBytes: number;
  totalWrittenBytes: number;
  startTimeEpochSecs: number;
  affinityMask: number | null;
  systemAffinityMask: number | null;
  childPids: number[];
}

export interface ProcessActionResult {
  pid: number;
  action: string;
  message: string;
  newPriority: ProcessPriority | null;
}

export interface PerformanceProfile {
  id: string;
  name: string;
  enabled: boolean;
  pattern: string;
  matchMode: MatchMode;
  caseSensitive: boolean;
  priority: ProcessPriority | null;
  affinityMask: number | null;
  notes: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface ProfileEnforcementEntry {
  timestampMs: number;
  profileId: string;
  profileName: string;
  pid: number;
  processName: string;
  appliedPriority: ProcessPriority | null;
  appliedAffinityMask: number | null;
  success: boolean;
  message: string;
}

export interface ProfileRunSummary {
  timestampMs: number;
  scannedProcesses: number;
  matchedProcesses: number;
  appliedCount: number;
  alreadyCompliantCount: number;
  failedCount: number;
  entries: ProfileEnforcementEntry[];
}

export interface ProfileWatcherStatus {
  enabled: boolean;
  pollIntervalMs: number;
  lastRunAtMs: number | null;
  totalApplied: number;
  recentLogs: ProfileEnforcementEntry[];
}

export type DiskScanState = "running" | "completed" | "cancelled" | "failed";

export interface DiskScanProgress {
  scanId: string;
  rootPath: string;
  state: DiskScanState;
  scannedFiles: number;
  scannedDirs: number;
  scannedBytes: number;
  errorCount: number;
  currentPath: string;
  elapsedMs: number;
  errorMessage: string | null;
}

export interface DiskBreadcrumb {
  name: string;
  path: string;
}

export interface DiskTreeNode {
  name: string;
  path: string;
  sizeBytes: number;
  isDir: boolean;
  fileCount: number;
  dirCount: number;
  modifiedEpochSecs: number | null;
  extension: string | null;
  isAggregated: boolean;
  children: DiskTreeNode[];
}

export interface DiskSubtreeResponse {
  scanId: string;
  rootPath: string;
  currentPath: string;
  breadcrumbs: DiskBreadcrumb[];
  node: DiskTreeNode;
  totalDirectChildren: number;
}

export interface CleanupRule {
  id: string;
  name: string;
  enabled: boolean;
  targetPath: string;
  recursive: boolean;
  extensions: string[];
  minAgeDays: number | null;
  minSizeBytes: number | null;
  useTrash: boolean;
  skipLocked: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface CleanupMatchItem {
  path: string;
  sizeBytes: number;
  modifiedEpochSecs: number;
  extension: string | null;
}

export interface CleanupDryRunResult {
  ruleId: string;
  ruleName: string;
  dryRunToken: string;
  scannedFiles: number;
  matchedFiles: number;
  totalReclaimableBytes: number;
  skippedEntries: number;
  truncated: boolean;
  matches: CleanupMatchItem[];
}

export interface CleanupFailureItem {
  path: string;
  reason: string;
}

export interface CleanupExecutionResult {
  ruleId: string;
  ruleName: string;
  deletedCount: number;
  reclaimedBytes: number;
  usedTrash: boolean;
  skippedLockedCount: number;
  failedItems: CleanupFailureItem[];
}

export interface AppSettings {
  refreshIntervalMs: number;
  theme: ThemePreference;
  defaultProcessView: ProcessViewMode;
  confirmBeforeKill: boolean;
  profilePollIntervalMs: number;
  themePreset: string;
  customColors: CustomColors;
  uiDensity: UiDensity;
  fontScale: number;
  cornerRadius: CornerRadiusStyle;
  sidebarMode: SidebarMode;
  sidebarPosition: SidebarPosition;
  showSidebarGauges: boolean;
  defaultTab: StartupTab;
  chartStyle: ChartStyle;
  showChartGrid: boolean;
  chartHistoryPoints: number;
  overviewColumns: OverviewColumns;
  overviewWidgets: OverviewWidgets;
  processColumns: ProcessColumnVisibility;
  unitSystem: UnitSystem;
  use24HourTime: boolean;
  portsRefreshIntervalMs: number;
  minimizeToTray: boolean;
  showTrayTooltipMetrics: boolean;
  hudAlwaysOnTop: boolean;
  hudOpacity: number;
  hudShowGpu: boolean;
  hudShowNet: boolean;
  hudShowDisk: boolean;
  launchAtLogin: boolean;
  startMinimizedToTray: boolean;
  globalHotkeysEnabled: boolean;
  hotkeyShowMain: string;
  hotkeyToggleHud: string;
  checkUpdatesOnStartup: boolean;
}

export interface FocusModeConfig {
  enabled: boolean;
  manualActive: boolean;
  targetPowerPlanGuid: string | null;
  pauseAlertsDuringFocus: boolean;
  triggerProcesses: string[];
}

export interface AppConfig {
  schemaVersion: number;
  settings: AppSettings;
  performanceProfiles: PerformanceProfile[];
  cleanupRules: CleanupRule[];
  alertRules: AlertRule[];
  focusMode: FocusModeConfig;
}

export interface StructuredAppError {
  code: string;
  message: string;
  hint?: string | null;
  isPermissionDenied?: boolean;
}

export interface HistoryPoint {
  timestampMs: number;
  cpuPercent: number;
  memoryPercent: number;
  diskReadBps: number;
  diskWriteBps: number;
  netRxBps: number;
  netTxBps: number;
  gpuPercent: number | null;
}

export type PortProtocol = "tcp" | "tcp6" | "udp" | "udp6";

export interface PortEntry {
  protocol: PortProtocol;
  localAddress: string;
  localPort: number;
  remoteAddress: string | null;
  remotePort: number | null;
  state: string;
  pid: number | null;
  processName: string | null;
  exePath: string | null;
  isListening: boolean;
  isLoopback: boolean;
  serviceHint: string | null;
}

export interface PortsSnapshot {
  timestampMs: number;
  totalCount: number;
  listeningCount: number;
  establishedCount: number;
  entries: PortEntry[];
}

// ---------------------------------------------------------------------------
// v0.4.0: Startup Apps Manager
// ---------------------------------------------------------------------------

export type StartupSource =
  | "registry_hkcu"
  | "registry_hklm"
  | "registry_hklm_wow64"
  | "startup_folder_user"
  | "startup_folder_common"
  | "xdg_autostart_user"
  | "xdg_autostart_system"
  | "launch_agent";

export type StartupScope = "current_user" | "all_users";
export type StartupImpact = "high" | "medium" | "low" | "not_measured";

export interface StartupEntry {
  id: string;
  name: string;
  command: string;
  executablePath: string | null;
  publisher: string | null;
  location: string;
  source: StartupSource;
  scope: StartupScope;
  enabled: boolean;
  impact: StartupImpact;
  existsOnDisk: boolean;
  requiresElevation: boolean;
}

export interface StartupSnapshot {
  timestampMs: number;
  totalCount: number;
  enabledCount: number;
  disabledCount: number;
  entries: StartupEntry[];
}

// ---------------------------------------------------------------------------
// v0.4.0: Windows / System Services Manager
// ---------------------------------------------------------------------------

export type ServiceState =
  | "running"
  | "stopped"
  | "start_pending"
  | "stop_pending"
  | "paused"
  | "pause_pending"
  | "continue_pending"
  | "unknown";

export type ServiceStartupType =
  | "automatic"
  | "automatic_delayed"
  | "manual"
  | "disabled"
  | "system"
  | "unknown";

export type ServiceAction = "start" | "stop" | "restart";

export interface ServiceEntry {
  name: string;
  displayName: string;
  description: string | null;
  state: ServiceState;
  startupType: ServiceStartupType;
  pid: number | null;
  binaryPath: string | null;
  account: string | null;
  canStop: boolean;
  isProtected: boolean;
}

export interface ServicesSnapshot {
  timestampMs: number;
  totalCount: number;
  runningCount: number;
  stoppedCount: number;
  entries: ServiceEntry[];
}

export interface ServiceActionResult {
  serviceName: string;
  action: string;
  newState: ServiceState;
  newStartupType: ServiceStartupType | null;
  message: string;
}

// ---------------------------------------------------------------------------
// v0.4.0: Alerts & Resource Thresholds
// ---------------------------------------------------------------------------

export type AlertMetric =
  | "cpu_total"
  | "memory_percent"
  | "gpu_usage"
  | "gpu_vram_percent"
  | "gpu_temp_c"
  | "disk_volume_percent"
  | "process_cpu"
  | "process_memory_mb";

export type AlertSeverity = "info" | "warning" | "critical";

export interface AlertRule {
  id: string;
  name: string;
  enabled: boolean;
  metric: AlertMetric;
  threshold: number;
  durationSecs: number;
  cooldownSecs: number;
  severity: AlertSeverity;
  targetFilter: string | null;
  sendDesktopNotification: boolean;
  highlightUi: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface AlertEvent {
  id: string;
  ruleId: string;
  ruleName: string;
  metric: AlertMetric;
  severity: AlertSeverity;
  observedValue: number;
  threshold: number;
  message: string;
  target: string | null;
  timestampMs: number;
  acknowledged: boolean;
}

export interface ActiveAlertBreach {
  ruleId: string;
  ruleName: string;
  metric: AlertMetric;
  severity: AlertSeverity;
  observedValue: number;
  threshold: number;
  message: string;
  target: string | null;
  sinceMs: number;
}

export interface AlertEngineStatus {
  enabled: boolean;
  activeBreaches: ActiveAlertBreach[];
  recentEvents: AlertEvent[];
  unacknowledgedCount: number;
}

// ---------------------------------------------------------------------------
// v0.5.0: Process Power Tools, File Locks, Presets, Power/Focus, Hotkeys,
//         Scheduled Tasks & In-App Update Checker
// ---------------------------------------------------------------------------

export interface ProcessTreeFailure {
  pid: number;
  name: string;
  reason: string;
}

export interface ProcessTreeActionResult {
  rootPid: number;
  terminatedPids: number[];
  failed: ProcessTreeFailure[];
  message: string;
}

export interface FileLockHolder {
  pid: number;
  name: string;
  appType: string;
  serviceName: string | null;
}

export interface FileLockLookupResult {
  path: string;
  supported: boolean;
  holders: FileLockHolder[];
  note: string | null;
}

export interface CleanupPreset {
  id: string;
  name: string;
  description: string;
  category: string;
  targetPath: string;
  exists: boolean;
  recursive: boolean;
  extensions: string[];
  minAgeDays: number | null;
  minSizeBytes: number | null;
  skipLocked: boolean;
}

export interface DevArtifactEntry {
  path: string;
  kind: string;
  projectName: string;
  sizeBytes: number;
  fileCount: number;
  modifiedEpochSecs: number;
}

export interface DevArtifactsScanResult {
  rootPath: string;
  scannedDirs: number;
  totalBytes: number;
  entries: DevArtifactEntry[];
}

export interface PowerPlanInfo {
  guid: string;
  name: string;
  active: boolean;
}

export interface FocusModeStatus {
  active: boolean;
  manualActive: boolean;
  matchedProcess: string | null;
  activePowerPlanGuid: string | null;
  previousPowerPlanGuid: string | null;
  previousPowerPlanName: string | null;
  suppressingAlertNotifications: boolean;
}

export interface PowerPlansSnapshot {
  supported: boolean;
  activeGuid: string | null;
  plans: PowerPlanInfo[];
  focusMode: FocusModeStatus;
  note: string | null;
}

export interface HotkeyStatus {
  supported: boolean;
  enabled: boolean;
  showMain: string;
  toggleHud: string;
  showMainActive: boolean;
  toggleHudActive: boolean;
  showMainError: string | null;
  toggleHudError: string | null;
}

export type ScheduledTaskState =
  | "ready"
  | "running"
  | "disabled"
  | "queued"
  | "unknown";

export interface ScheduledTaskEntry {
  id: string;
  name: string;
  path: string;
  state: ScheduledTaskState;
  enabled: boolean;
  author: string | null;
  description: string | null;
  actions: string;
  lastRunTime: string | null;
  nextRunTime: string | null;
  lastTaskResult: number | null;
  isMicrosoft: boolean;
  protected: boolean;
}

export interface ScheduledTasksSnapshot {
  supported: boolean;
  isElevated: boolean;
  totalCount: number;
  readyCount: number;
  runningCount: number;
  disabledCount: number;
  entries: ScheduledTaskEntry[];
  note: string | null;
}

export interface ScheduledTaskActionResult {
  path: string;
  name: string;
  action: string;
  message: string;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  releaseUrl: string;
  portableUrl: string | null;
  setupUrl: string | null;
  publishedAt: string | null;
  checkedAtMs: number;
  error: string | null;
}
