use std::collections::{HashMap, HashSet};
use std::io::Cursor;
use std::sync::Mutex;

use base64::Engine as _;

const MAX_CACHE_ENTRIES: usize = 600;
const HARD_CACHE_CLEAR_LIMIT: usize = 700;
const MAX_UNCACHED_PER_BATCH: usize = 64;

/// Thread-safe in-memory cache mapping normalized executable/shortcut paths to PNG data URIs.
pub struct IconCache {
    cache: Mutex<HashMap<String, Option<String>>>,
}

impl Default for IconCache {
    fn default() -> Self {
        Self::new()
    }
}

impl IconCache {
    pub fn new() -> Self {
        Self {
            cache: Mutex::new(HashMap::new()),
        }
    }

    pub fn get_batch(&self, paths: Vec<String>) -> HashMap<String, Option<String>> {
        let mut results = HashMap::with_capacity(paths.len());
        let mut pending: Vec<(String, String)> = Vec::new();
        let mut pending_keys: HashSet<String> = HashSet::new();

        {
            let guard = self.cache.lock().unwrap_or_else(|e| e.into_inner());
            for raw in paths {
                let Some(normalized) = normalize_icon_target_path(&raw) else {
                    results.insert(raw, None);
                    continue;
                };
                let key = normalized.to_ascii_lowercase();
                if let Some(cached) = guard.get(&key) {
                    results.insert(raw, cached.clone());
                } else {
                    if pending_keys.insert(key.clone()) && pending.len() < MAX_UNCACHED_PER_BATCH {
                        pending.push((key, normalized));
                    }
                    // Save the normalized key so we can attach the extracted icon after locking ends.
                    results.insert(raw, None);
                }
            }
        }

        if pending.is_empty() {
            return results;
        }

        let mut extracted: HashMap<String, Option<String>> = HashMap::with_capacity(pending.len());
        for (key, normalized) in pending {
            let icon = extract_icon_data_uri(&normalized);
            extracted.insert(key, icon);
        }

        {
            let mut guard = self.cache.lock().unwrap_or_else(|e| e.into_inner());
            if guard.len() > HARD_CACHE_CLEAR_LIMIT {
                guard.clear();
            }
            for (key, value) in &extracted {
                if value.is_none() && guard.len() >= MAX_CACHE_ENTRIES {
                    continue;
                }
                guard.insert(key.clone(), value.clone());
            }
        }

        // Fill in results for the original caller keys that matched newly extracted entries.
        let mut filled = HashMap::with_capacity(results.len());
        for (raw, current) in results {
            if current.is_some() {
                filled.insert(raw, current);
            } else if let Some(normalized) = normalize_icon_target_path(&raw) {
                let key = normalized.to_ascii_lowercase();
                if let Some(val) = extracted.get(&key) {
                    filled.insert(raw, val.clone());
                } else {
                    filled.insert(raw, None);
                }
            } else {
                filled.insert(raw, None);
            }
        }

        filled
    }
}

/// Normalizes process paths, Windows service binary strings, startup commands, and multi-action
/// scheduled task commands into a single clean executable or shortcut path.
pub fn normalize_icon_target_path(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }

    let first_action = trimmed.split(" ; ").next()?.trim();
    if first_action.is_empty() {
        return None;
    }

    let stripped = first_action
        .strip_prefix(r"\??\")
        .unwrap_or(first_action)
        .trim();

    let expanded_root = if stripped.len() >= 12
        && stripped[..12].eq_ignore_ascii_case(r"\systemroot\")
    {
        let sys_root = std::env::var("SystemRoot")
            .or_else(|_| std::env::var("WINDIR"))
            .unwrap_or_else(|_| r"C:\Windows".to_string());
        format!(
            "{}\\{}",
            sys_root.trim_end_matches('\\'),
            &stripped[12..]
        )
    } else {
        stripped.to_string()
    };

    #[cfg_attr(not(target_os = "windows"), allow(unused_mut))]
    let mut candidate = crate::platform::parse_startup_command(&expanded_root)?;

    #[cfg(target_os = "windows")]
    {
        if !candidate.contains('\\')
            && !candidate.contains('/')
            && candidate.to_ascii_lowercase().ends_with(".exe")
        {
            let sys_root = std::env::var("SystemRoot")
                .or_else(|_| std::env::var("WINDIR"))
                .unwrap_or_else(|_| r"C:\Windows".to_string());
            let sys32 = format!("{}\\System32\\{}", sys_root.trim_end_matches('\\'), candidate);
            if std::path::Path::new(&sys32).exists() {
                candidate = sys32;
            }
        }
    }

    if candidate.is_empty() {
        None
    } else {
        Some(candidate)
    }
}

/// Encodes an RGBA pixel buffer into a base64 PNG data URI, rejecting invalid or blank icons.
pub fn rgba_to_png_data_uri(width: u32, height: u32, rgba: &[u8]) -> Option<String> {
    if width == 0 || height == 0 || width > 256 || height > 256 {
        return None;
    }
    let expected = (width as usize).checked_mul(height as usize)?.checked_mul(4)?;
    if rgba.len() != expected {
        return None;
    }
    if rgba.chunks_exact(4).all(|px| px[3] == 0) {
        return None;
    }

    let mut png_bytes = Vec::with_capacity(1024);
    {
        let mut encoder = png::Encoder::new(Cursor::new(&mut png_bytes), width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        encoder.set_compression(png::Compression::Fast);
        let mut writer = encoder.write_header().ok()?;
        writer.write_image_data(rgba).ok()?;
    }

    let b64 = base64::engine::general_purpose::STANDARD.encode(&png_bytes);
    Some(format!("data:image/png;base64,{b64}"))
}

#[cfg(not(target_os = "windows"))]
fn extract_icon_data_uri(_path: &str) -> Option<String> {
    None
}

#[cfg(target_os = "windows")]
fn extract_icon_data_uri(path: &str) -> Option<String> {
    use std::mem::{size_of, zeroed};
    use std::path::Path;
    use std::ptr::{null, null_mut};

    use windows_sys::Win32::Foundation::HWND;
    use windows_sys::Win32::Graphics::Gdi::{
        DeleteObject, GetDC, GetDIBits, GetObjectW, ReleaseDC, BITMAP, BITMAPINFO,
        BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HDC, HGDIOBJ,
    };
    use windows_sys::Win32::System::Com::{
        CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED,
    };
    use windows_sys::Win32::UI::Shell::{
        ExtractIconExW, SHGetFileInfoW, SHFILEINFOW, SHGFI_ICON, SHGFI_LARGEICON,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        DestroyIcon, GetIconInfo, HICON, ICONINFO,
    };

    struct OwnedIcon(HICON);
    impl Drop for OwnedIcon {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    DestroyIcon(self.0);
                }
            }
        }
    }

    struct OwnedGdiObj(HGDIOBJ);
    impl Drop for OwnedGdiObj {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    DeleteObject(self.0);
                }
            }
        }
    }

    struct ScreenDc(HDC);
    impl Drop for ScreenDc {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    ReleaseDC(null_mut() as HWND, self.0);
                }
            }
        }
    }

    struct ComGuard(bool);
    impl Drop for ComGuard {
        fn drop(&mut self) {
            if self.0 {
                unsafe {
                    CoUninitialize();
                }
            }
        }
    }

    if !Path::new(path).exists() {
        return None;
    }

    let wide: Vec<u16> = path.encode_utf16().chain(std::iter::once(0)).collect();
    let lower = path.to_ascii_lowercase();
    let is_shortcut_or_ico = lower.ends_with(".lnk") || lower.ends_with(".ico");

    let icon_guard = if is_shortcut_or_ico {
        let hr = unsafe { CoInitializeEx(null(), COINIT_APARTMENTTHREADED as u32) };
        let _com = ComGuard(hr == 0 || hr == 1);
        let mut shfi: SHFILEINFOW = unsafe { zeroed() };
        let res = unsafe {
            SHGetFileInfoW(
                wide.as_ptr(),
                0,
                &mut shfi,
                size_of::<SHFILEINFOW>() as u32,
                SHGFI_ICON | SHGFI_LARGEICON,
            )
        };
        if res == 0 || shfi.hIcon.is_null() {
            return None;
        }
        OwnedIcon(shfi.hIcon)
    } else {
        let mut hlarge: HICON = null_mut();
        let mut hsmall: HICON = null_mut();
        let count = unsafe { ExtractIconExW(wide.as_ptr(), 0, &mut hlarge, &mut hsmall, 1) };
        let large_guard = OwnedIcon(hlarge);
        let small_guard = OwnedIcon(hsmall);
        if count == 0 {
            return None;
        }
        if !large_guard.0.is_null() {
            let h = large_guard.0;
            std::mem::forget(large_guard);
            OwnedIcon(h)
        } else if !small_guard.0.is_null() {
            let h = small_guard.0;
            std::mem::forget(small_guard);
            OwnedIcon(h)
        } else {
            return None;
        }
    };

    let mut info: ICONINFO = unsafe { zeroed() };
    let ok = unsafe { GetIconInfo(icon_guard.0, &mut info) };
    let color_guard = OwnedGdiObj(info.hbmColor as HGDIOBJ);
    let mask_guard = OwnedGdiObj(info.hbmMask as HGDIOBJ);
    if ok == 0 {
        return None;
    }

    let dc = ScreenDc(unsafe { GetDC(null_mut() as HWND) });
    if dc.0.is_null() {
        return None;
    }

    let read_dib_bgra = |hdc: HDC, hbm: HGDIOBJ, w: i32, h: i32| -> Option<Vec<u8>> {
        if w <= 0 || h <= 0 || w > 256 || h > 512 {
            return None;
        }
        let mut bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: w,
                biHeight: -h, // top-down scanlines
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB,
                ..unsafe { zeroed() }
            },
            bmiColors: [unsafe { zeroed() }],
        };
        let byte_len = (w as usize).checked_mul(h as usize)?.checked_mul(4)?;
        let mut buf = vec![0u8; byte_len];
        let lines = unsafe {
            GetDIBits(
                hdc,
                hbm as _,
                0,
                h as u32,
                buf.as_mut_ptr().cast(),
                &mut bmi,
                DIB_RGB_COLORS,
            )
        };
        if lines <= 0 {
            None
        } else {
            Some(buf)
        }
    };

    let (width, height, mut rgba) = if !color_guard.0.is_null() {
        let mut bmp: BITMAP = unsafe { zeroed() };
        if unsafe { GetObjectW(color_guard.0, size_of::<BITMAP>() as i32, (&mut bmp as *mut BITMAP).cast()) } == 0 {
            return None;
        }
        let w = bmp.bmWidth;
        let h = bmp.bmHeight;
        let mut pixels = read_dib_bgra(dc.0, color_guard.0, w, h)?;

        let all_alpha_zero = pixels.chunks_exact(4).all(|px| px[3] == 0);
        if all_alpha_zero && !mask_guard.0.is_null() {
            if let Some(mask) = read_dib_bgra(dc.0, mask_guard.0, w, h) {
                for (px, mpx) in pixels.chunks_exact_mut(4).zip(mask.chunks_exact(4)) {
                    if mpx[0] == 0 && mpx[1] == 0 && mpx[2] == 0 {
                        px[3] = 255;
                    } else {
                        px.copy_from_slice(&[0, 0, 0, 0]);
                    }
                }
            }
        }

        if pixels.chunks_exact(4).all(|px| px[3] == 0) {
            for px in pixels.chunks_exact_mut(4) {
                if px[0] != 0 || px[1] != 0 || px[2] != 0 {
                    px[3] = 255;
                }
            }
        }

        (w as u32, h as u32, pixels)
    } else if !mask_guard.0.is_null() {
        let mut bmp: BITMAP = unsafe { zeroed() };
        if unsafe { GetObjectW(mask_guard.0, size_of::<BITMAP>() as i32, (&mut bmp as *mut BITMAP).cast()) } == 0 {
            return None;
        }
        let w = bmp.bmWidth;
        let full_h = bmp.bmHeight;
        if full_h < 2 {
            return None;
        }
        let h = full_h / 2;
        let full = read_dib_bgra(dc.0, mask_guard.0, w, full_h)?;
        let half_len = (w as usize).checked_mul(h as usize)?.checked_mul(4)?;
        if full.len() < half_len * 2 {
            return None;
        }
        let and_half = &full[..half_len];
        let xor_half = &full[half_len..half_len * 2];
        let mut pixels = vec![0u8; half_len];
        for ((out, and_px), xor_px) in pixels
            .chunks_exact_mut(4)
            .zip(and_half.chunks_exact(4))
            .zip(xor_half.chunks_exact(4))
        {
            if and_px[0] == 0 && and_px[1] == 0 && and_px[2] == 0 {
                out[0] = xor_px[0];
                out[1] = xor_px[1];
                out[2] = xor_px[2];
                out[3] = 255;
            }
        }
        (w as u32, h as u32, pixels)
    } else {
        return None;
    };

    // Convert BGRA -> RGBA in place.
    for px in rgba.chunks_exact_mut(4) {
        px.swap(0, 2);
    }

    rgba_to_png_data_uri(width, height, &rgba)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_service_task_and_startup_paths() {
        assert_eq!(
            normalize_icon_target_path(r#""C:\Program Files\App One\app.exe" --flag"#),
            Some(r"C:\Program Files\App One\app.exe".to_string())
        );
        assert_eq!(
            normalize_icon_target_path(r"C:\Program Files\Vendor App\svc.exe -k netsvcs"),
            Some(r"C:\Program Files\Vendor App\svc.exe".to_string())
        );
        assert_eq!(
            normalize_icon_target_path(r"\??\C:\Windows\System32\driver.exe"),
            Some(r"C:\Windows\System32\driver.exe".to_string())
        );
        assert_eq!(
            normalize_icon_target_path(
                r"\SystemRoot\System32\svchost.exe -k DcomLaunch ; C:\Tools\other.exe"
            ),
            Some(
                format!(
                    "{}\\System32\\svchost.exe",
                    std::env::var("SystemRoot")
                        .or_else(|_| std::env::var("WINDIR"))
                        .unwrap_or_else(|_| r"C:\Windows".to_string())
                        .trim_end_matches('\\')
                )
            )
        );
        assert_eq!(
            normalize_icon_target_path(
                r#""C:\First Tool\one.exe" /a ; "C:\Second Tool\two.exe" /b"#
            ),
            Some(r"C:\First Tool\one.exe".to_string())
        );
        assert_eq!(normalize_icon_target_path("   "), None);
    }

    #[test]
    fn encodes_rgba_to_valid_png_data_uri_and_rejects_transparent() {
        let blank = vec![0u8; 4 * 4 * 4];
        assert_eq!(rgba_to_png_data_uri(4, 4, &blank), None);
        assert_eq!(rgba_to_png_data_uri(0, 4, &[]), None);
        assert_eq!(rgba_to_png_data_uri(4, 4, &[255, 0, 0, 255]), None);

        let mut solid = vec![0u8; 2 * 2 * 4];
        for px in solid.chunks_exact_mut(4) {
            px.copy_from_slice(&[56, 189, 248, 255]);
        }
        let uri = rgba_to_png_data_uri(2, 2, &solid).expect("valid PNG data URI");
        let b64 = uri
            .strip_prefix("data:image/png;base64,")
            .expect("data URI prefix");
        let decoded = base64::engine::general_purpose::STANDARD
            .decode(b64)
            .expect("valid base64");
        assert_eq!(&decoded[..8], b"\x89PNG\r\n\x1a\n");
    }

    #[test]
    fn icon_cache_batches_and_deduplicates_paths() {
        let cache = IconCache::new();
        let res = cache.get_batch(vec![
            r#""C:\Apps\Demo\demo.exe" --arg1"#.to_string(),
            r"C:\Apps\Demo\demo.exe --arg2".to_string(),
            "   ".to_string(),
        ]);
        assert_eq!(res.len(), 3);
        assert_eq!(res.get("   "), Some(&None));
        assert_eq!(
            res.get(r#""C:\Apps\Demo\demo.exe" --arg1"#),
            Some(&None)
        );
        assert_eq!(res.get(r"C:\Apps\Demo\demo.exe --arg2"), Some(&None));
    }
}
