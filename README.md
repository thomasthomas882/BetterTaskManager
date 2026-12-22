# Better Task Manager

A cross-platform desktop system utility built with **Tauri v2 (Rust)** and **React + TypeScript + Tailwind CSS**.

## Download for Windows

Always grab the latest prebuilt Windows (x64) release directly—no Actions tab or unzipping needed:

- **[Download Portable `.exe`](https://github.com/thomasthomas882/BetterTaskManager/releases/latest/download/BetterTaskManager-Portable.exe)** — Standalone executable (run directly, no install required).
- **[Download Setup Installer `.exe`](https://github.com/thomasthomas882/BetterTaskManager/releases/latest/download/BetterTaskManager-Setup.exe)** — Standard Windows NSIS installer.
- **[Download MSI Installer `.msi`](https://github.com/thomasthomas882/BetterTaskManager/releases/latest/download/BetterTaskManager-Installer.msi)** — Windows MSI installer package.

View changelog and past builds on **[All Releases & Release Notes](https://github.com/thomasthomas882/BetterTaskManager/releases/latest)**.

> **Windows SmartScreen Note:** Because these builds are not yet code-signed, Windows SmartScreen may show a warning on first launch. Click **More info** → **Run anyway** to proceed.

---

## Features (`v0.4.0`)

### 1. Live Process & System Monitor
- **System Overview:** Real-time telemetry and interactive SVG charts for CPU (overall + per-logical-core bars), Memory (RAM & Swap), Disk I/O & mounted volume capacities, per-interface Network throughput, GPU utilization & dedicated VRAM (where exposed by the OS/driver), and clickable Top CPU / Memory consumers.
- **Process Table:** Virtualized Flat and collapsible Tree views, instant search (`/`), quick filters, multi-column sorting, optional sortable `User` column, keyboard navigation, and a live **Process Inspector** (command line, working directory, parent/child tree links, scheduling priority control, per-core CPU affinity editor, and graceful/forced termination).

### 2. Ports Explorer
- Inspect active TCP/UDP listening sockets and established connections (with IPv4/IPv6 formatting, owning PID/process, state/protocol filters, **Exposed Only** toggle, native clipboard copy, **Inspect owning process**, and safe termination).

### 3. Startup Apps Manager
- Inspect and toggle startup entries from Windows Registry Run keys (`HKCU`, `HKLM`, `WOW6432Node`) and Startup folders via Task Manager-compatible `StartupApproved` flags (plus Linux XDG autostart and macOS LaunchAgents), with scope/status filters, search, command copy, and file reveal.

### 4. Windows / System Services Manager
- Enumerate system services with live state, startup type, PID jump to Processes, start/stop/restart controls, startup type editing, and built-in guards blocking destructive changes to protected core Windows services (`RpcSs`, `WinDefend`, etc.).

### 5. Alerts & Resource Thresholds
- Persistent alert rules for CPU, RAM, GPU, VRAM, disk usage, and per-process CPU/memory with sustained-duration, cooldown, and recovery gating, sidebar unread badge, **System Overview** card breach highlights, in-app toasts, and OS desktop notifications.

### 6. System Tray & Always-On-Top Mini HUD Overlay
- Background system tray icon with menu (`Show`, `Toggle Mini HUD`, `Quit`), live tooltip metrics, optional minimize-to-tray on close, and a frameless draggable Mini HUD overlay synchronized live across windows.

### 7. Automated Performance Profiles
- Create, edit, enable/disable, and delete rules matching processes by **Exact Name**, **Contains (Substring)**, or **Regular Expression** (with live running-process preview).
- Enforce target **scheduling priority** (`Idle` through `High`) and **CPU core affinity bitmasks** via a dedicated low-overhead background watcher thread, plus **Run Now** and a recent **Enforcement Activity Log** that deduplicates permission errors.

### 8. Disk Space Analyzer & Safe Rule Cleanup
- **Parallel Disk Scanner:** Multi-threaded `rayon` directory traversal with progress feedback, symlink/NTFS-junction loop protection, and cancel support.
- **Interactive Squarified Treemap:** Zoomable folder/file treemap with category color coding, hover tooltips, breadcrumb drill-down, breakdown list, **Reveal in File Manager** (`explorer.exe /select,`), and Trash confirmation.
- **Safe Rule-Based Cleanup:** Rules by target directory, extensions, minimum file age, and minimum file size, with **mandatory Dry-Run Preview** and **OS Recycle Bin / Trash** deletion (`trash` crate) by default plus graceful locked/in-use file skipping.

### 9. Customization Studio & Local Persistence
- Full theme & layout customization (8 presets, per-color hex overrides with WCAG contrast text, density, font scale, corner radius, compact/right sidebar, stepped charts, Binary/IEC/Decimal units, 12h/24h clock, JSON export/import, and **Reset Appearance Only**).
- Saved settings, performance profiles, cleanup rules, and alert rules persist atomically in `config.json` inside your OS app data directory (`%AppData%\BetterTaskManager\BetterTaskManager\data\config.json` on Windows), with automatic corrupt-file backup recovery.

---

## Running Locally on Windows

### Prerequisites
1. **Rust** (`rustup` + `cargo`): https://rustup.rs/
2. **Microsoft C++ Build Tools** (Desktop development with C++ workload) and **WebView2 Runtime** (preinstalled on Windows 10/11).
3. **Node.js 20+** and `npm`.

### Commands
```powershell
npm install
npm run tauri dev
```

To build a release Windows installer:
```powershell
npm run tauri build
```

---

## Platform & Permission Caveats
- **Windows Elevation (UAC) & Protected Processes (PPL):** Standard user sessions can adjust/terminate apps launched under your account. Managing elevated processes or services requires running as **Administrator**. Windows Protected Process Light (PPL) and kernel processes (`System`, `csrss.exe`, `MsMpEng.exe`) block modification even when elevated and return clear `Access Denied` hints.
- **Priority Safety:** `Realtime` priority (`REALTIME_PRIORITY_CLASS`) is displayed read-only and blocked from assignment so user processes cannot starve critical OS input/driver threads. *(On Linux/macOS, raising priority below `nice 0` requires `CAP_SYS_NICE` or `root`.)*
- **CPU Core Affinity:** Windows `GetProcessAffinityMask` / `SetProcessAffinityMask` supports up to 64 logical processors within a single processor group; Linux uses `sched_setaffinity`; macOS does not expose hard core affinity pinning.
- **Per-Process Network Activity:** System and per-NIC network throughput are live; per-process socket attribution requires elevated Windows ETW kernel tracing (or Linux eBPF) and reports `—` until enabled.
- **GPU Telemetry:** On Windows, `sysinfo` collects DXGI adapter VRAM and PDH GPU engine counters (dependent on WDDM driver support).
