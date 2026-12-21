#[cfg(target_os = "windows")]
mod windows;
#[cfg(target_os = "windows")]
pub use windows::*;

#[cfg(unix)]
mod unix;
#[cfg(unix)]
pub use unix::*;

/// Parses a Windows PDH GPU instance name such as
/// `luid_0x00000000_0x00010D5B_phys_0` into `(high_part, low_part)`.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub fn parse_pdh_luid(instance_name: &str) -> Option<(i32, u32)> {
    let lower = instance_name.to_ascii_lowercase();
    let pos = lower.find("luid_0x")?;
    let rest = &lower[pos + 7..];
    let mut parts = rest.split('_');
    let high_hex = parts.next()?;
    let low_hex = parts.next()?.strip_prefix("0x")?;
    let high = u32::from_str_radix(high_hex, 16).ok()? as i32;
    let low = u32::from_str_radix(low_hex, 16).ok()?;
    Some((high, low))
}

/// Filters out Windows NDIS lightweight filters, packet-capture wrappers (e.g., Npcap),
/// loopback adapters, pseudo-tunnel adapters, and idle non-hardware Wi-Fi Direct stubs
/// while keeping real physical adapters and active Layer-3 VPNs such as Tailscale.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub fn is_ignored_windows_network(
    alias: &str,
    description: &str,
    is_hardware: bool,
    in_octets: u64,
    out_octets: u64,
) -> bool {
    let alias_lc = alias.to_ascii_lowercase();
    let desc_lc = description.to_ascii_lowercase();

    let combined_has = |needle: &str| alias_lc.contains(needle) || desc_lc.contains(needle);

    if combined_has("npcap")
        || combined_has("lightweight filter")
        || combined_has("wfp ")
        || combined_has("packet scheduler")
        || combined_has("filter-")
        || combined_has("loopback")
        || combined_has("teredo")
        || combined_has("6to4")
        || combined_has("ip-https")
        || combined_has("isatap")
        || combined_has("kernel debug")
    {
        return true;
    }

    if alias_lc.starts_with("local area connection*")
        && !is_hardware
        && in_octets == 0
        && out_octets == 0
    {
        return true;
    }

    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_windows_pdh_luid_instances() {
        assert_eq!(
            parse_pdh_luid("luid_0x00000000_0x00010D5B_phys_0"),
            Some((0, 0x0001_0D5B))
        );
        assert_eq!(
            parse_pdh_luid("pid_1234_luid_0x00000001_0x0000ABCD_phys_0_eng_0"),
            Some((1, 0xABCD))
        );
        assert_eq!(parse_pdh_luid("luid_invalid"), None);
        assert_eq!(parse_pdh_luid("gpu_adapter_0"), None);
    }

    #[test]
    fn filters_windows_npcap_and_filters_but_keeps_tailscale() {
        assert!(!is_ignored_windows_network(
            "Ethernet",
            "Realtek Gaming 2.5GbE Family Controller",
            true,
            1000,
            2000
        ));
        assert!(!is_ignored_windows_network(
            "Wi-Fi",
            "Intel(R) Wi-Fi 6E AX211",
            true,
            500,
            500
        ));
        assert!(!is_ignored_windows_network(
            "Tailscale",
            "Tailscale Tunnel",
            false,
            250,
            125
        ));
        assert!(!is_ignored_windows_network(
            "WireGuard",
            "WireGuard Tunnel",
            false,
            0,
            0
        ));

        assert!(is_ignored_windows_network(
            "Ethernet-Npcap Packet Driver (NPCAP)-0000",
            "Realtek Gaming 2.5GbE Family Controller-Npcap Packet Driver (NPCAP)-0000",
            false,
            1000,
            2000
        ));
        assert!(is_ignored_windows_network(
            "Npcap Loopback Adapter",
            "Npcap Loopback Adapter",
            false,
            0,
            0
        ));
        assert!(is_ignored_windows_network(
            "Ethernet-WFP Native MAC Layer LightWeight Filter-0000",
            "WFP Native MAC Layer LightWeight Filter",
            false,
            100,
            100
        ));
        assert!(is_ignored_windows_network(
            "Ethernet-QoS Packet Scheduler-0000",
            "QoS Packet Scheduler",
            false,
            100,
            100
        ));
        assert!(is_ignored_windows_network(
            "Local Area Connection* 1",
            "Microsoft Wi-Fi Direct Virtual Adapter",
            false,
            0,
            0
        ));
        assert!(!is_ignored_windows_network(
            "Local Area Connection* 2",
            "Microsoft Wi-Fi Direct Virtual Adapter #2",
            false,
            512,
            128
        ));
    }

    #[test]
    fn decodes_windows_ports_ipv4_loopback_and_hints() {
        assert_eq!(decode_win_port(0x5000), 80);
        assert_eq!(decode_win_port(0x901F), 8080);
        assert_eq!(decode_win_port(0xBB01), 443);
        assert_eq!(decode_win_port(0x0001_5000), 80);

        let raw_ip = u32::from_ne_bytes([127, 0, 0, 1]);
        assert_eq!(decode_win_ipv4(raw_ip).to_string(), "127.0.0.1");

        assert!(is_loopback_address("127.0.0.1"));
        assert!(is_loopback_address("127.0.0.53"));
        assert!(is_loopback_address("::1"));
        assert!(is_loopback_address("::ffff:127.0.0.1"));
        assert!(!is_loopback_address("0.0.0.0"));
        assert!(!is_loopback_address("::"));
        assert!(!is_loopback_address("192.168.1.42"));

        assert_eq!(service_hint_for_port(22), Some("SSH"));
        assert_eq!(service_hint_for_port(443), Some("HTTPS"));
        assert_eq!(service_hint_for_port(1420), Some("Vite / Tauri"));
        assert_eq!(service_hint_for_port(41641), Some("Tailscale"));
        assert_eq!(service_hint_for_port(54321), None);
    }

    #[test]
    fn parses_startup_commands_and_startup_approved_bytes() {
        assert_eq!(
            parse_startup_command(r#""C:\Program Files\App One\app.exe" --minimized"#),
            Some(r"C:\Program Files\App One\app.exe".to_string())
        );
        assert_eq!(
            parse_startup_command(r"C:\Windows\System32\OneDrive.exe /background"),
            Some(r"C:\Windows\System32\OneDrive.exe".to_string())
        );
        assert_eq!(
            parse_startup_command(r"C:\Tools\script.bat arg1"),
            Some(r"C:\Tools\script.bat".to_string())
        );
        assert_eq!(parse_startup_command("   "), None);

        std::env::set_var("BTM_TEST_ROOT", "/opt/test");
        assert_eq!(
            parse_startup_command(r#""%BTM_TEST_ROOT%/bin/helper.exe" --flag"#),
            Some("/opt/test/bin/helper.exe".to_string())
        );
        std::env::remove_var("BTM_TEST_ROOT");

        assert!(is_startup_approved_enabled(&[]));
        assert!(is_startup_approved_enabled(&[0x02, 0, 0, 0]));
        assert!(is_startup_approved_enabled(&[0x06, 0, 0, 0]));
        assert!(!is_startup_approved_enabled(&[0x03, 0, 0, 0]));
        assert!(!is_startup_approved_enabled(&[0x01, 0, 0, 0]));

        let en = build_startup_approved_bytes(true, 123_456);
        assert_eq!(en, [0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
        assert!(is_startup_approved_enabled(&en));

        let dis = build_startup_approved_bytes(false, 0x0102_0304_0506_0708);
        assert_eq!(dis[0], 0x03);
        assert_eq!(&dis[4..12], &0x0102_0304_0506_0708u64.to_le_bytes());
        assert!(!is_startup_approved_enabled(&dis));
    }

    #[test]
    fn guards_protected_windows_services() {
        assert!(is_protected_windows_service("RpcSs"));
        assert!(is_protected_windows_service("windefend"));
        assert!(is_protected_windows_service("MPSSVC"));
        assert!(is_protected_windows_service("EventLog"));
        assert!(!is_protected_windows_service("Spooler"));
        assert!(!is_protected_windows_service("SysMain"));
    }
}

/// Decodes a Windows `MIB_*ROW_OWNER_PID` port value stored in network byte order
/// in the low 16 bits into host byte order.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub fn decode_win_port(raw_port: u32) -> u16 {
    u16::from_be((raw_port & 0xFFFF) as u16)
}

/// Decodes a Windows IPv4 address `DWORD` (`MIB_TCPROW_OWNER_PID.dwLocalAddr`) into `Ipv4Addr`.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub fn decode_win_ipv4(raw_addr: u32) -> std::net::Ipv4Addr {
    std::net::Ipv4Addr::from(raw_addr.to_ne_bytes())
}

/// Returns `true` when an IP address string refers to loopback traffic only.
pub fn is_loopback_address(addr: &str) -> bool {
    addr == "::1" || addr.starts_with("127.") || addr.starts_with("::ffff:127.")
}

/// Returns a concise protocol/developer service label for commonly used ports.
pub fn service_hint_for_port(port: u16) -> Option<&'static str> {
    match port {
        21 => Some("FTP"),
        22 => Some("SSH"),
        53 => Some("DNS"),
        80 => Some("HTTP"),
        135 => Some("RPC"),
        139 | 445 => Some("SMB"),
        443 => Some("HTTPS"),
        1420 => Some("Vite / Tauri"),
        1433 => Some("MSSQL"),
        3000 | 3001 => Some("Dev Server"),
        3306 => Some("MySQL"),
        3389 => Some("RDP"),
        4200 => Some("Angular"),
        5000 | 5001 => Some("Local API"),
        5173 | 5174 => Some("Vite"),
        5353 => Some("mDNS"),
        5432 => Some("PostgreSQL"),
        5900 => Some("VNC"),
        6379 => Some("Redis"),
        8000 | 8080 | 8443 | 8888 => Some("HTTP Alt"),
        9222 => Some("DevTools"),
        11434 => Some("Ollama"),
        27017 => Some("MongoDB"),
        41641 => Some("Tailscale"),
        _ => None,
    }
}

/// Expands `%VAR%` environment placeholders and extracts the executable path from a startup command.
pub fn parse_startup_command(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }

    let extracted = if let Some(after_quote) = trimmed.strip_prefix('"') {
        let end = after_quote.find('"')?;
        after_quote[..end].trim().to_string()
    } else {
        let lower = trimmed.to_ascii_lowercase();
        let exts = [".exe", ".bat", ".cmd", ".lnk", ".msc", ".vbs"];
        let mut found: Option<usize> = None;
        for ext in exts {
            if let Some(pos) = lower.find(ext) {
                let end = pos + ext.len();
                let next_ok = trimmed
                    .as_bytes()
                    .get(end)
                    .map(|b| b.is_ascii_whitespace() || *b == b'"' || *b == b',')
                    .unwrap_or(true);
                if next_ok && found.map(|cur| end < cur).unwrap_or(true) {
                    found = Some(end);
                }
            }
        }
        match found {
            Some(end) => trimmed[..end].trim().to_string(),
            None => trimmed
                .split_whitespace()
                .next()
                .map(|s| s.to_string())
                .unwrap_or_default(),
        }
    };

    if extracted.is_empty() {
        return None;
    }

    Some(expand_percent_env_vars(&extracted))
}

fn expand_percent_env_vars(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(start) = rest.find('%') {
        out.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        if let Some(end) = after.find('%') {
            let var_name = &after[..end];
            if !var_name.is_empty() {
                if let Ok(val) = std::env::var(var_name) {
                    out.push_str(&val);
                } else if let Ok((_, val)) = std::env::vars()
                    .find(|(k, _)| k.eq_ignore_ascii_case(var_name))
                    .ok_or(())
                {
                    out.push_str(&val);
                } else {
                    out.push('%');
                    out.push_str(var_name);
                    out.push('%');
                }
            } else {
                out.push('%');
            }
            rest = &after[end + 1..];
        } else {
            out.push('%');
            out.push_str(after);
            return out;
        }
    }
    out.push_str(rest);
    out
}

/// Decodes Windows `Explorer\StartupApproved\*` binary flag: even first byte = enabled, odd = disabled.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub fn is_startup_approved_enabled(bytes: &[u8]) -> bool {
    match bytes.first() {
        None => true,
        Some(flag) => flag % 2 == 0,
    }
}

/// Encodes a 12-byte Windows `Explorer\StartupApproved\*` `REG_BINARY` value.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub fn build_startup_approved_bytes(enabled: bool, disabled_filetime: u64) -> [u8; 12] {
    let mut out = [0u8; 12];
    if enabled {
        out[0] = 0x02;
    } else {
        out[0] = 0x03;
        out[4..12].copy_from_slice(&disabled_filetime.to_le_bytes());
    }
    out
}

/// Guard blocking stop/restart/disable of critical Windows OS services.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub fn is_protected_windows_service(service_name: &str) -> bool {
    matches!(
        service_name.trim().to_ascii_lowercase().as_str(),
        "rpcss"
            | "dcomlaunch"
            | "lsm"
            | "samss"
            | "wininit"
            | "coremessagingregistrar"
            | "bfe"
            | "brokerinfrastructure"
            | "power"
            | "plugplay"
            | "eventlog"
            | "cryptsvc"
            | "windefend"
            | "securityhealthservice"
            | "mpssvc"
            | "gpsvc"
    )
}

/// Heuristic startup impact classification based on entry name/command.
pub fn estimate_startup_impact(
    name: &str,
    command: &str,
    enabled: bool,
) -> crate::models::StartupImpact {
    use crate::models::StartupImpact;
    if !enabled {
        return StartupImpact::NotMeasured;
    }
    let hay = format!("{name} {command}").to_ascii_lowercase();
    if [
        "discord",
        "steam",
        "epicgames",
        "epic games",
        "riot",
        "teams",
        "slack",
        "spotify",
        "onedrive",
        "dropbox",
        "googledrive",
        "google drive",
        "docker",
        "creative cloud",
        "adobe",
        "razer",
        "icue",
        "lghub",
        "overwolf",
        "wallpaper",
        "geforce",
        "nvidia",
    ]
    .iter()
    .any(|kw| hay.contains(kw))
    {
        return StartupImpact::High;
    }
    if [
        "chrome",
        "msedge",
        "firefox",
        "brave",
        "update",
        "updater",
        "helper",
        "electron",
        "node",
        "tray",
        "tailscale",
        "syncthing",
    ]
    .iter()
    .any(|kw| hay.contains(kw))
    {
        return StartupImpact::Medium;
    }
    StartupImpact::Low
}

/// Best-effort publisher hint derived from executable path segments or well-known entry names.
pub fn infer_publisher(exe_path: Option<&str>, name: &str) -> Option<String> {
    let hay = format!("{} {}", exe_path.unwrap_or(""), name).to_ascii_lowercase();
    let known: &[(&str, &str)] = &[
        ("microsoft", "Microsoft Corporation"),
        ("onedrive", "Microsoft Corporation"),
        ("windows", "Microsoft Corporation"),
        ("edge", "Microsoft Corporation"),
        ("teams", "Microsoft Corporation"),
        ("google", "Google LLC"),
        ("chrome", "Google LLC"),
        ("nvidia", "NVIDIA Corporation"),
        ("amd", "AMD"),
        ("realtek", "Realtek Semiconductor"),
        ("intel", "Intel Corporation"),
        ("discord", "Discord Inc."),
        ("steam", "Valve Corporation"),
        ("valve", "Valve Corporation"),
        ("epic games", "Epic Games"),
        ("spotify", "Spotify AB"),
        ("slack", "Salesforce / Slack"),
        ("dropbox", "Dropbox Inc."),
        ("adobe", "Adobe Inc."),
        ("mozilla", "Mozilla Foundation"),
        ("firefox", "Mozilla Foundation"),
        ("tailscale", "Tailscale Inc."),
        ("docker", "Docker Inc."),
        ("logitech", "Logitech"),
        ("lghub", "Logitech"),
        ("razer", "Razer Inc."),
        ("corsair", "Corsair"),
        ("icue", "Corsair"),
        ("riot", "Riot Games"),
        ("obs", "OBS Project"),
        ("apple", "Apple Inc."),
    ];
    for (needle, publisher) in known {
        if hay.contains(needle) {
            return Some((*publisher).to_string());
        }
    }
    None
}
