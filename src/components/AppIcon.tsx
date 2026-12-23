import { useEffect, useState } from "react";
import {
  AppWindow,
  CalendarClock,
  Cog,
  Cpu,
  Globe,
  Network,
  Shield,
  Terminal,
} from "lucide-react";
import { useAppIcon } from "../hooks/useAppIcons";

export type AppIconKind = "process" | "service" | "startup" | "task" | "port";

interface AppIconProps {
  path?: string | null;
  name: string;
  kind?: AppIconKind;
  isSystem?: boolean;
  size?: number;
  className?: string;
}

interface FallbackVisual {
  Icon: typeof AppWindow;
  boxClass: string;
}

function chooseFallback(
  name: string,
  kind: AppIconKind,
  isSystem: boolean
): FallbackVisual {
  const lc = name.toLowerCase();

  // Security / Protected / Core Kernel
  if (
    lc.includes("msmpeng") ||
    lc.includes("defender") ||
    lc.includes("windefend") ||
    lc.includes("securityhealth") ||
    lc.includes("vanguard") ||
    lc.includes("battleye") ||
    lc.includes("firewall") ||
    lc.includes("mpssvc")
  ) {
    return {
      Icon: Shield,
      boxClass: "bg-amber-500/12 border-amber-500/30 text-amber-500",
    };
  }

  if (
    lc === "system" ||
    lc === "registry" ||
    lc.includes("ntoskrnl") ||
    lc.includes("csrss") ||
    lc.includes("lsass") ||
    lc.includes("smss") ||
    lc.includes("wininit") ||
    (isSystem && (kind === "process" || kind === "port"))
  ) {
    return {
      Icon: Cpu,
      boxClass: "bg-sky-500/12 border-sky-500/30 text-sky-400",
    };
  }

  // Browsers / Web
  if (
    lc.includes("chrome") ||
    lc.includes("msedge") ||
    lc.includes("edge") ||
    lc.includes("brave") ||
    lc.includes("firefox") ||
    lc.includes("opera") ||
    lc.includes("vivaldi")
  ) {
    return {
      Icon: Globe,
      boxClass: "bg-sky-500/12 border-sky-500/30 text-sky-400",
    };
  }

  // Terminals / Developer runtimes
  if (
    lc.includes("powershell") ||
    lc.includes("pwsh") ||
    lc === "cmd.exe" ||
    lc === "cmd" ||
    lc.includes("conhost") ||
    lc.includes("windowsterminal") ||
    lc.includes("bash") ||
    lc.includes("node") ||
    lc.includes("python") ||
    lc.includes("cargo") ||
    lc.includes("rustc") ||
    lc.includes("java") ||
    lc.includes("dotnet")
  ) {
    return {
      Icon: Terminal,
      boxClass: "bg-emerald-500/12 border-emerald-500/30 text-emerald-400",
    };
  }

  // Networking / VPN / Ports
  if (
    lc.includes("tailscale") ||
    lc.includes("wireguard") ||
    lc.includes("openvpn") ||
    lc.includes("parsec") ||
    kind === "port"
  ) {
    return {
      Icon: Network,
      boxClass: "bg-indigo-500/12 border-indigo-500/30 text-indigo-400",
    };
  }

  // Protected / System services & host binaries
  if (
    lc.includes("svchost") ||
    lc.includes("services.exe") ||
    lc.includes("dashost") ||
    lc.includes("dllhost") ||
    lc.includes("taskhost") ||
    lc.includes("wmiprvse") ||
    kind === "service"
  ) {
    return {
      Icon: Cog,
      boxClass: isSystem
        ? "bg-amber-500/10 border-amber-500/25 text-amber-500"
        : "bg-cyan-500/10 border-cyan-500/25 text-cyan-400",
    };
  }

  if (kind === "task") {
    return {
      Icon: isSystem ? Shield : CalendarClock,
      boxClass: isSystem
        ? "bg-amber-500/12 border-amber-500/30 text-amber-500"
        : "bg-violet-500/12 border-violet-500/30 text-violet-400",
    };
  }

  return {
    Icon: AppWindow,
    boxClass: "bg-slate-500/10 border-[var(--border-subtle)] text-[var(--text-secondary)]",
  };
}

export function AppIcon({
  path,
  name,
  kind = "process",
  isSystem = false,
  size = 16,
  className = "",
}: AppIconProps) {
  const iconUrl = useAppIcon(path);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  useEffect(() => {
    if (failedUrl && failedUrl !== iconUrl) {
      setFailedUrl(null);
    }
  }, [iconUrl, failedUrl]);

  if (iconUrl && failedUrl !== iconUrl) {
    return (
      <img
        src={iconUrl}
        alt=""
        width={size}
        height={size}
        draggable={false}
        onError={() => setFailedUrl(iconUrl)}
        className={`shrink-0 object-contain rounded-[3px] select-none ${className}`}
        style={{ width: size, height: size }}
      />
    );
  }

  const { Icon, boxClass } = chooseFallback(name, kind, isSystem);
  const glyphSize = Math.max(10, Math.round(size * 0.68));

  return (
    <span
      aria-hidden="true"
      className={`shrink-0 inline-flex items-center justify-center rounded-[4px] border select-none ${boxClass} ${className}`}
      style={{ width: size, height: size }}
    >
      <Icon style={{ width: glyphSize, height: glyphSize }} />
    </span>
  );
}
