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
}
