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

## Features (`v0.5.2`)

### 1. Live Process & System Monitor
- **System Overview:** Real-time telemetry and interactive SVG charts for CPU (overall + per-logical-core bars), Memory (RAM & Swap), Disk I/O & mounted volume capacities, per-interface Network throughput, GPU utilization, dedicated VRAM, and **hardware sensors** (temperature, fan %, core/memory clocks, and power draw/limit via NVML on Windows or Linux sysfs hwmon), plus clickable Top CPU / Memory consumers with native app icons.
- **Process Table & Power Tools:** Virtualized Flat and collapsible Tree views with native executable icons, instant search (`/`), quick filters, multi-column sorting, optional sortable `User` column, keyboard navigation, and a live **Process Inspector** (command line, working directory, parent/child tree links, scheduling priority control, per-core CPU affinity editor, **Suspend / Resume**, bottom-up **Kill Process Tree** with self/ancestor guards, and graceful/forced termination).

### 2. Ports Explorer
- Inspect active TCP/UDP listening sockets and established connections (with native app icons, IPv4/IPv6 formatting, owning PID/process, state/protocol filters, **Exposed Only** toggle, native clipboard copy, **Inspect owning process**, and safe termination).

### 3. Startup Apps Manager
- Inspect and toggle startup entries from Windows Registry Run keys (`HKCU`, `HKLM`, `WOW6432Node`) and Startup folders via Task Manager-compatible `StartupApproved` flags (plus Linux XDG autostart and macOS LaunchAgents), with native app icons, **real PE `CompanyName` publisher detection**, scope/status filters, search, command copy, and file reveal.

### 4. Windows / System Services Manager
- Enumerate system services with live state, binary/service icons, startup type, PID jump to Processes, start/stop/restart controls, startup type editing, and built-in guards blocking destructive changes to protected core Windows services (`RpcSs`, `WinDefend`, etc.).

### 5. Windows Scheduled Tasks Manager
- Inspect and manage scheduled tasks (with action binary icons, **Hide Microsoft Tasks** filter on by default, search, state filters, live state/schedule Inspector, **Enable / Disable**, **Run Now**, and guards protecting core Windows Defender and Windows Update tasks).

### 6. Alerts & Resource Thresholds
- Persistent alert rules for CPU, RAM, GPU usage, VRAM, **GPU temperature (`°C`)**, disk usage, and per-process CPU/memory with sustained-duration, cooldown, and recovery gating, sidebar unread badge, **System Overview** card breach highlights, in-app toasts, and OS desktop notifications.

### 7. System Tray, Mini HUD Overlay & Global Hotkeys
- Background system tray icon with menu (`Show`, `Toggle Mini HUD`, `Quit`), live tooltip metrics (including GPU temp), optional **Launch at Windows Login** / **Start Minimized to Tray** (`--minimized`) / minimize-to-tray on close, **Global Hotkeys** (`Ctrl+Alt+B` to focus main window, `Ctrl+Alt+H` to toggle Mini HUD), and a frameless draggable Mini HUD overlay showing live CPU/RAM/GPU/Temp/Net/Disk synced across windows.

### 8. Automated Performance Profiles & Power / Focus Mode
- Create, edit, enable/disable, and delete rules matching processes by **Exact Name**, **Contains (Substring)**, or **Regular Expression** (with live running-process preview).
- Enforce target **scheduling priority** (`Idle` through `High`) and **CPU core affinity bitmasks** via a dedicated low-overhead background watcher thread, plus **Run Now** and a recent **Enforcement Activity Log** that deduplicates permission errors.
- **Power Plan Switcher & Auto Game / Focus Mode:** Switch OS power schemes directly or automatically when trigger processes run (pausing non-critical alert toasts and restoring your previous power plan on exit).

### 9. Disk Space Analyzer, Safe Presets, Dev Artifacts & File Locks
- **Parallel Disk Scanner:** Multi-threaded `rayon` directory traversal with progress feedback, symlink/NTFS-junction loop protection, and cancel support.
- **Interactive Squarified Treemap:** Zoomable folder/file treemap with category color coding, hover tooltips, breadcrumb drill-down, breakdown list, **Reveal in File Manager** (`explorer.exe /select,`), **File Lock Lookup** (Windows Restart Manager handle lookup with one-click Inspect / End Task), and Trash confirmation.
- **One-Click Safe Presets & Dev Build Artifacts Finder:** Prebuilt Recycle Bin presets (Temp, GPU Shader Cache, Browser Cache, Crash Dumps) plus parallel scanning for regenerable `node_modules`, Rust `target`, `.next`, `dist`, and Python caches.
- **Safe Rule-Based Cleanup:** Rules by target directory, extensions, minimum file age, and minimum file size, with **mandatory Dry-Run Preview** and **OS Recycle Bin / Trash** deletion (`trash` crate) by default plus graceful locked/in-use file skipping.

### 10. Customization Studio, Elevation & In-App Updates
- Full theme & layout customization (8 presets, per-color hex overrides with WCAG contrast text, density, font scale, corner radius, compact/right sidebar, stepped charts, Binary/IEC/Decimal units, 12h/24h clock, JSON export/import, and **Reset Appearance Only**).
- One-click **Restart as Administrator** (UAC relaunch) available in the TopBar, Settings, and inline on `Error 5: Access Denied` banners.
- Built-in **App Updates** checker against GitHub Releases (with optional quiet startup check, sidebar update dot, and direct Portable/Setup download links).
- Saved settings, performance profiles, Focus Mode config, cleanup rules, and alert rules persist atomically in `config.json` inside your OS app data directory (`%AppData%\BetterTaskManager\BetterTaskManager\data\config.json` on Windows), with automatic corrupt-file backup recovery.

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
- **Windows Elevation (UAC) & Protected Processes (PPL):** Standard user sessions can adjust/terminate apps launched under your account. Managing elevated processes, services, or system scheduled tasks requires running as **Administrator** (use the one-click **Restart as Administrator** button). Windows Protected Process Light (PPL) and kernel processes (`System`, `csrss.exe`, `MsMpEng.exe`) block modification even when elevated and return clear `Access Denied` hints.
- **Priority Safety:** `Realtime` priority (`REALTIME_PRIORITY_CLASS`) is displayed read-only and blocked from assignment so user processes cannot starve critical OS input/driver threads. *(On Linux/macOS, raising priority below `nice 0` requires `CAP_SYS_NICE` or `root`.)*
- **CPU Core Affinity:** Windows `GetProcessAffinityMask` / `SetProcessAffinityMask` supports up to 64 logical processors within a single processor group; Linux uses `sched_setaffinity`; macOS does not expose hard core affinity pinning.
- **Per-Process Network Activity:** System and per-NIC network throughput are live; per-process socket attribution requires elevated Windows ETW kernel tracing (or Linux eBPF) and reports `—` until enabled.
- **GPU Telemetry & Sensors:** On Windows, `sysinfo` collects DXGI adapter VRAM and PDH GPU engine counters (WDDM driver support), and `nvml.dll` is dynamically loaded at runtime for NVIDIA temperature, fan %, clocks, and power draw. On Linux, sysfs hwmon provides GPU sensors where exposed.
