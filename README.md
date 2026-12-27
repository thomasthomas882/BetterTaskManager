<a id="top"></a>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/hero-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset=".github/assets/hero-light.svg" />
    <img src=".github/assets/hero-dark.svg" alt="Better Task Manager — Fast, native system utility for Windows x64" width="100%" />
  </picture>
</p>

<p align="center">
  <a href="https://github.com/thomasthomas882/BetterTaskManager/releases/latest">
    <img src="https://img.shields.io/github/v/release/thomasthomas882/BetterTaskManager?style=for-the-badge&logo=github&logoColor=white&label=Release&color=0284c7&labelColor=141923" alt="Latest Release" />
  </a>
  <a href="https://github.com/thomasthomas882/BetterTaskManager/releases/latest">
    <img src="https://img.shields.io/github/downloads/thomasthomas882/BetterTaskManager/total?style=for-the-badge&label=Downloads&color=10b981&labelColor=141923" alt="Total Downloads" />
  </a>
  <a href="https://github.com/thomasthomas882/BetterTaskManager/actions/workflows/build-windows.yml">
    <img src="https://img.shields.io/github/actions/workflow/status/thomasthomas882/BetterTaskManager/build-windows.yml?branch=main&style=for-the-badge&logo=githubactions&logoColor=white&label=Windows%20Build&labelColor=141923" alt="Windows Build Status" />
  </a>
  <img src="https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-0284c7?style=for-the-badge&labelColor=141923" alt="Platform: Windows 10 / 11 x64" />
  <a href="LICENSE">
    <img src="https://img.shields.io/github/license/thomasthomas882/BetterTaskManager?style=for-the-badge&label=License&color=6366f1&labelColor=141923" alt="License: MIT" />
  </a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Tauri-v2-24C8DB?style=flat-square&logo=tauri&logoColor=white&labelColor=141923" alt="Tauri v2" />
  <img src="https://img.shields.io/badge/Rust-2021-DEA584?style=flat-square&logo=rust&logoColor=white&labelColor=141923" alt="Rust 2021" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=white&labelColor=141923" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white&labelColor=141923" alt="TypeScript 5.8" />
  <img src="https://img.shields.io/badge/Tailwind%20CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white&labelColor=141923" alt="Tailwind CSS v4" />
</p>

<p align="center">
  <a href="#download">Download</a> &nbsp;·&nbsp;
  <a href="#preview">Preview</a> &nbsp;·&nbsp;
  <a href="#features">Features</a> &nbsp;·&nbsp;
  <a href="#shortcuts">Shortcuts</a> &nbsp;·&nbsp;
  <a href="#tech-stack">Tech Stack</a> &nbsp;·&nbsp;
  <a href="#build-locally">Build Locally</a> &nbsp;·&nbsp;
  <a href="#platform-notes">Platform Notes</a>
</p>

<p align="center">
  <img src=".github/assets/pulse-divider.svg" width="100%" alt="" />
</p>

<a id="download"></a>

## Download for Windows

Always grab the latest prebuilt Windows (x64) release directly—no Actions tab or unzipping needed:

<p align="center">
  <a href="https://github.com/thomasthomas882/BetterTaskManager/releases/latest/download/BetterTaskManager-Portable.exe">
    <img src=".github/assets/btn-portable.svg" width="276" height="75" alt="Download Portable .exe — No install, run directly" />
  </a>
  &nbsp;
  <a href="https://github.com/thomasthomas882/BetterTaskManager/releases/latest/download/BetterTaskManager-Setup.exe">
    <img src=".github/assets/btn-setup.svg" width="276" height="75" alt="Download Setup Installer .exe — Standard Windows NSIS setup" />
  </a>
  &nbsp;
  <a href="https://github.com/thomasthomas882/BetterTaskManager/releases/latest/download/BetterTaskManager-Installer.msi">
    <img src=".github/assets/btn-msi.svg" width="276" height="75" alt="Download MSI Installer .msi — Windows Installer package" />
  </a>
</p>

<p align="center">
  <sub>
    Direct links:
    <a href="https://github.com/thomasthomas882/BetterTaskManager/releases/latest/download/BetterTaskManager-Portable.exe"><b>Portable .exe</b></a> ·
    <a href="https://github.com/thomasthomas882/BetterTaskManager/releases/latest/download/BetterTaskManager-Setup.exe"><b>Setup .exe</b></a> ·
    <a href="https://github.com/thomasthomas882/BetterTaskManager/releases/latest/download/BetterTaskManager-Installer.msi"><b>MSI .msi</b></a> ·
    <a href="https://github.com/thomasthomas882/BetterTaskManager/releases/latest"><b>All Releases &amp; Release Notes</b></a>
  </sub>
</p>

> [!NOTE]
> **Windows SmartScreen Note:** Because these builds are not yet code-signed, Windows SmartScreen may show a warning on first launch. Click **More info** → **Run anyway** to proceed.

<a id="preview"></a>

## Live Dashboard & Mini HUD Preview

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/dashboard-preview-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset=".github/assets/dashboard-preview-light.svg" />
    <img src=".github/assets/dashboard-preview-dark.svg" alt="Animated preview of Better Task Manager Overview, Top Processes, Disk Treemap, and Floating Mini HUD" width="100%" />
  </picture>
</p>

<p align="center">
  <sub>
    Automatically adapts to GitHub dark &amp; light mode — inside the app, choose from <b>8 built-in theme presets</b>, custom hex colors, layout density, and a draggable <b>floating Mini HUD overlay</b>. <i>(Illustrated vector preview with sample metrics.)</i>
  </sub>
</p>

<p align="center">
  <img src=".github/assets/pulse-divider.svg" width="100%" alt="" />
</p>

<a id="features"></a>

## Features (`v0.5.2`)

<table>
  <tr>
    <td width="50%" valign="top">
      <b>📊 Live Process &amp; System Monitor</b><br />
      Real-time SVG charts for CPU (overall + per-core bars), RAM/Swap, Disk I/O, Network, and NVML/sysfs GPU sensors (temp, fan %, clocks, power), plus a virtualized Flat &amp; Tree Process Table with native app icons, Suspend/Resume, affinity editor, and Kill Process Tree.
    </td>
    <td width="50%" valign="top">
      <b>🌐 Ports Explorer</b><br />
      Inspect active TCP/UDP listening sockets and established connections with native app icons, IPv4/IPv6 formatting, <b>Exposed Only</b> filter, clipboard copy, owning-process jump, and safe termination.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <b>🚀 Startup Apps Manager</b><br />
      Toggle Registry Run keys (<code>HKCU</code>, <code>HKLM</code>, <code>WOW6432Node</code>) and Startup folders via <code>StartupApproved</code> flags with native icons, real PE <code>CompanyName</code> publisher detection, filters, and file reveal.
    </td>
    <td width="50%" valign="top">
      <b>⚙️ Windows / System Services Manager</b><br />
      Live service state, binary icons, startup type editing, PID jump to Processes, start/stop/restart controls, and built-in guards protecting core Windows services (<code>RpcSs</code>, <code>WinDefend</code>, etc.).
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <b>🕒 Windows Scheduled Tasks Manager</b><br />
      Inspect scheduled tasks with action binary icons, <b>Hide Microsoft Tasks</b> enabled by default, live state/schedule Inspector, Enable/Disable, Run Now, and core Defender/Update safety guards.
    </td>
    <td width="50%" valign="top">
      <b>🔔 Alerts &amp; Resource Thresholds</b><br />
      Persistent alert rules for CPU, RAM, GPU usage, VRAM, <b>GPU temperature (°C)</b>, disk usage, and per-process limits with sustained-duration, cooldown, recovery gating, and OS notifications.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <b>🪟 System Tray, Mini HUD &amp; Hotkeys</b><br />
      Tray metrics tooltip, optional launch at login / start minimized (<code>--minimized</code>), customizable global hotkeys (<code>Ctrl+Alt+B</code> &amp; <code>Ctrl+Alt+H</code>), and a frameless draggable Mini HUD synced live across windows.
    </td>
    <td width="50%" valign="top">
      <b>⚡ Performance Profiles &amp; Focus Mode</b><br />
      Automated rules matching processes by exact name, substring, or regex to enforce priority and CPU affinity, plus OS power plan switching and automatic Game / Focus Mode.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <b>💾 Disk Treemap, Cleanup &amp; File Locks</b><br />
      Parallel <code>rayon</code> scanner, zoomable squarified treemap, safe Recycle Bin presets, dev artifact finder (<code>node_modules</code>, <code>target</code>, <code>.next</code>, <code>dist</code>), mandatory Dry-Run Preview, and Restart Manager <b>File Lock Lookup</b>.
    </td>
    <td width="50%" valign="top">
      <b>🎨 Customization Studio, UAC &amp; Updates</b><br />
      8 theme presets with WCAG contrast text, density/font/radius sliders, JSON export/import, one-click <b>Restart as Administrator</b>, and built-in GitHub Releases update checker.
    </td>
  </tr>
</table>

<details>
<summary><b>Explore full feature breakdown (v0.5.2) — including Customization Studio, Elevation &amp; Updates</b></summary>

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

</details>

<a id="shortcuts"></a>

## Keyboard Shortcuts & Global Hotkeys

| Shortcut | Scope | Action |
| :--- | :--- | :--- |
| <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>B</kbd> | Global (customizable) | Show / focus main window |
| <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>H</kbd> | Global (customizable) | Toggle floating Mini HUD overlay |
| <kbd>Space</kbd> | In-app | Pause / resume live telemetry updates |
| <kbd>/</kbd> | In-app | Focus search filter (Processes, Ports, Startup, Services, Scheduled Tasks) |
| <kbd>↑</kbd> / <kbd>↓</kbd> | Process Table | Navigate rows |
| <kbd>←</kbd> / <kbd>→</kbd> | Process Tree | Collapse / expand branches |
| <kbd>Esc</kbd> | In-app | Clear search or close active modal |

<a id="tech-stack"></a>

## Tech Stack & Architecture

| Layer | Technologies |
| :--- | :--- |
| **Frontend UI** | React 19, TypeScript 5.8, Tailwind CSS v4, Vite 8, `lucide-react` |
| **Desktop Runtime** | Tauri v2 (system tray, multi-window Mini HUD, dialogs) |
| **Native Backend & Telemetry** | Rust 2021, `sysinfo`, `tokio`, `rayon`, `regex`, `trash`, `png`, `serde` |
| **Windows APIs** | `windows-sys` (Registry, Services, Power, Restart Manager, PDH, IP Helper, Shell/GDI icons, Hotkeys) + dynamic `nvml.dll` loading |

<a id="build-locally"></a>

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

<a id="platform-notes"></a>

## Platform & Permission Caveats

> [!IMPORTANT]
> **Safety first:** Protected core Windows services (`RpcSs`, `WinDefend`), Defender/Update scheduled tasks, and `Realtime` priority assignment are intentionally guarded to keep your system stable.

- **Windows Elevation (UAC) & Protected Processes (PPL):** Standard user sessions can adjust/terminate apps launched under your account. Managing elevated processes, services, or system scheduled tasks requires running as **Administrator** (use the one-click **Restart as Administrator** button). Windows Protected Process Light (PPL) and kernel processes (`System`, `csrss.exe`, `MsMpEng.exe`) block modification even when elevated and return clear `Access Denied` hints.
- **Priority Safety:** `Realtime` priority (`REALTIME_PRIORITY_CLASS`) is displayed read-only and blocked from assignment so user processes cannot starve critical OS input/driver threads. *(On Linux/macOS, raising priority below `nice 0` requires `CAP_SYS_NICE` or `root`.)*
- **CPU Core Affinity:** Windows `GetProcessAffinityMask` / `SetProcessAffinityMask` supports up to 64 logical processors within a single processor group; Linux uses `sched_setaffinity`; macOS does not expose hard core affinity pinning.
- **Per-Process Network Activity:** System and per-NIC network throughput are live; per-process socket attribution requires elevated Windows ETW kernel tracing (or Linux eBPF) and reports `—` until enabled.
- **GPU Telemetry & Sensors:** On Windows, `sysinfo` collects DXGI adapter VRAM and PDH GPU engine counters (WDDM driver support), and `nvml.dll` is dynamically loaded at runtime for NVIDIA temperature, fan %, clocks, and power draw. On Linux, sysfs hwmon provides GPU sensors where exposed.

<p align="center">
  <img src=".github/assets/pulse-divider.svg" width="100%" alt="" />
</p>

<p align="center">
  <sub>
    Built with <b>Tauri v2</b>, <b>Rust</b> &amp; <b>React</b> &nbsp;·&nbsp;
    <a href="LICENSE">MIT License</a> &nbsp;·&nbsp;
    <a href="https://github.com/thomasthomas882/BetterTaskManager/releases/latest">Download Latest</a> &nbsp;·&nbsp;
    <a href="#top">Back to Top ↑</a>
  </sub>
</p>
