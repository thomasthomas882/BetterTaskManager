# Better Task Manager

A cross-platform desktop system utility built with **Tauri v2 (Rust)** and **React + TypeScript + Tailwind CSS**.

## Features (All 4 Phases Implemented)

### 1. Live Process & System Monitor
- **System Overview:** Real-time telemetry and interactive SVG charts for CPU (overall + per-logical-core bars), Memory (RAM & Swap), Disk I/O & mounted volume capacities, per-interface Network throughput, GPU utilization/VRAM (where exposed by the OS/driver), and clickable Top CPU / Memory consumers.
- **Process Table:** Virtualized Flat and collapsible Tree views, instant search (`/`), quick filters, multi-column sorting, keyboard navigation, and a live **Process Inspector** (command line, working directory, parent/child tree links, scheduling priority control, per-core CPU affinity editor, and graceful/forced termination).

### 2. Automated Performance Profiles
- Create, edit, enable/disable, and delete rules matching processes by **Exact Name**, **Contains (Substring)**, or **Regular Expression** (with live running-process preview).
- Enforce target **scheduling priority** (`Idle` through `High`) and **CPU core affinity bitmasks** via a dedicated low-overhead background watcher thread, plus **Run Now** and a recent **Enforcement Activity Log** that deduplicates permission errors.

### 3. Disk Space Analyzer & Safe Rule Cleanup
- **Parallel Disk Scanner:** Multi-threaded `rayon` directory traversal with progress feedback, symlink/NTFS-junction loop protection, and cancel support.
- **Interactive Squarified Treemap:** Zoomable folder/file treemap with category color coding, hover tooltips, breadcrumb drill-down, breakdown list, **Reveal in File Manager** (`explorer.exe /select,`), and Trash confirmation.
- **Safe Rule-Based Cleanup:** Rules by target directory, extensions, minimum file age, and minimum file size, with **mandatory Dry-Run Preview** and **OS Recycle Bin / Trash** deletion (`trash` crate) by default plus graceful locked/in-use file skipping.

### 4. Local Persistence & Settings
- Saved settings, cleanup rules, and performance profiles persist atomically in `config.json` inside your OS app data directory (`%AppData%\BetterTaskManager\BetterTaskManager\config.json` on Windows), with automatic corrupt-file backup recovery.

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
