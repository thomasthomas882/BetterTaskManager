pub mod cleanup;
pub mod scanner;

use std::path::Path;

pub use cleanup::{get_cleanup_presets, scan_dev_artifacts, CleanupManager};
pub use scanner::DiskScanManager;

/// Removes Windows `\\?\` verbatim path prefixes for display and shell commands.
pub fn clean_path_string(path: &Path) -> String {
    let raw = path.to_string_lossy();
    if let Some(stripped) = raw.strip_prefix(r"\\?\") {
        if let Some(unc) = stripped.strip_prefix("UNC\\") {
            format!(r"\\{unc}")
        } else {
            stripped.to_string()
        }
    } else {
        raw.into_owned()
    }
}

/// Normalizes paths for cross-OS tree matching (trimming trailing separators except roots).
pub fn normalize_lookup_key(raw: &str) -> String {
    let trimmed = raw.strip_prefix(r"\\?\").unwrap_or(raw);
    #[cfg(target_os = "windows")]
    {
        let mut s = trimmed.replace('/', "\\").to_ascii_lowercase();
        while s.len() > 3 && s.ends_with('\\') {
            s.pop();
        }
        s
    }
    #[cfg(not(target_os = "windows"))]
    {
        let mut s = trimmed.to_string();
        while s.len() > 1 && s.ends_with('/') {
            s.pop();
        }
        s
    }
}

/// Rejects filesystem roots and critical OS directories before destructive or Trash operations.
pub fn is_protected_system_path(path: &Path) -> bool {
    let canonical = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    if canonical.parent().is_none() || path.parent().is_none() {
        return true;
    }

    let cleaned = clean_path_string(&canonical);
    #[cfg(target_os = "windows")]
    {
        let lower = cleaned.replace('/', "\\").to_ascii_lowercase();
        let trimmed = lower.trim_end_matches('\\');
        if trimmed.len() <= 2 && trimmed.ends_with(':') {
            return true;
        }
        // Check drive-relative protected roots like X:\Windows, X:\Program Files, etc.
        let after_drive = if trimmed.as_bytes().get(1) == Some(&b':') {
            &trimmed[2..]
        } else {
            trimmed
        };
        matches!(
            after_drive,
            "" | "\\windows"
                | "\\windows\\system32"
                | "\\windows\\syswow64"
                | "\\program files"
                | "\\program files (x86)"
                | "\\programdata\\microsoft"
                | "\\$recycle.bin"
                | "\\system volume information"
                | "\\pagefile.sys"
                | "\\hiberfil.sys"
                | "\\swapfile.sys"
                | "\\recovery"
                | "\\boot"
                | "\\users"
        )
    }

    #[cfg(not(target_os = "windows"))]
    {
        let trimmed = cleaned.trim_end_matches('/');
        matches!(
            trimmed,
            "" | "/bin"
                | "/sbin"
                | "/usr"
                | "/usr/bin"
                | "/usr/lib"
                | "/etc"
                | "/lib"
                | "/lib64"
                | "/boot"
                | "/dev"
                | "/proc"
                | "/sys"
                | "/var"
                | "/home"
                | "/System"
                | "/Library"
                | "/Applications"
                | "/Users"
        )
    }
}
