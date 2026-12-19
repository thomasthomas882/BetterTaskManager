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
