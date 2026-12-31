use crate::error::{Result, ViewerError};
use crate::security::MAX_IMAGE_BYTES;
use std::fs::File;
use std::io::Read;
use std::path::Path;

#[derive(Debug, Clone)]
pub struct ImageInfo {
    pub mime_type: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub format_label: String,
    pub size_bytes: u64,
}

pub fn mime_for_image_ext(ext: &str) -> Option<(&'static str, &'static str)> {
    match ext.to_ascii_lowercase().as_str() {
        "png" => Some(("image/png", "PNG")),
        "jpg" | "jpeg" => Some(("image/jpeg", "JPEG")),
        "webp" => Some(("image/webp", "WebP")),
        "gif" => Some(("image/gif", "GIF")),
        "svg" => Some(("image/svg+xml", "SVG")),
        "bmp" => Some(("image/bmp", "BMP")),
        "tiff" | "tif" => Some(("image/tiff", "TIFF")),
        "avif" => Some(("image/avif", "AVIF")),
        "ico" => Some(("image/x-icon", "ICO")),
        _ => None,
    }
}

pub fn inspect_image_file(path: &Path) -> Result<ImageInfo> {
    let size_bytes = std::fs::metadata(path)?.len();
    if size_bytes == 0 {
        return Err(ViewerError::Parse("Image file is empty.".into()));
    }
    if size_bytes > MAX_IMAGE_BYTES {
        return Err(ViewerError::LimitExceeded(
            "Image exceeds 100 MiB safety limit.".into(),
        ));
    }

    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    let (mime_type, format_label) = mime_for_image_ext(&ext)
        .ok_or_else(|| ViewerError::UnsupportedFormat(if ext.is_empty() { "unknown".into() } else { ext.clone() }))?;

    // Read up to 256 KiB for header / SOF / SVG dimension inspection.
    let read_cap = (size_bytes as usize).min(256 * 1024);
    let mut buf = Vec::with_capacity(read_cap);
    File::open(path)?
        .take(read_cap as u64)
        .read_to_end(&mut buf)?;

    let (width, height) = validate_and_parse_dimensions(&ext, &buf)?;

    Ok(ImageInfo {
        mime_type: mime_type.to_string(),
        width,
        height,
        format_label: format_label.to_string(),
        size_bytes,
    })
}

fn validate_and_parse_dimensions(ext: &str, data: &[u8]) -> Result<(Option<u32>, Option<u32>)> {
    match ext {
        "png" => {
            if data.len() < 24 || &data[0..8] != b"\x89PNG\r\n\x1a\n" || &data[12..16] != b"IHDR" {
                return Err(ViewerError::Parse(
                    "Invalid or corrupt PNG file (missing valid PNG/IHDR header).".into(),
                ));
            }
            let w = u32::from_be_bytes([data[16], data[17], data[18], data[19]]);
            let h = u32::from_be_bytes([data[20], data[21], data[22], data[23]]);
            if w == 0 || h == 0 {
                return Err(ViewerError::Parse("Corrupt PNG dimensions (0x0).".into()));
            }
            Ok((Some(w), Some(h)))
        }
        "jpg" | "jpeg" => {
            if data.len() < 4 || data[0] != 0xFF || data[1] != 0xD8 {
                return Err(ViewerError::Parse(
                    "Invalid or corrupt JPEG file (missing SOI marker).".into(),
                ));
            }
            Ok(parse_jpeg_sof(data))
        }
        "gif" => {
            if data.len() < 10 || (&data[0..6] != b"GIF87a" && &data[0..6] != b"GIF89a") {
                return Err(ViewerError::Parse(
                    "Invalid or corrupt GIF file (missing GIF87a/GIF89a header).".into(),
                ));
            }
            let w = u16::from_le_bytes([data[6], data[7]]) as u32;
            let h = u16::from_le_bytes([data[8], data[9]]) as u32;
            Ok((Some(w), Some(h)))
        }
        "webp" => {
            if data.len() < 16 || &data[0..4] != b"RIFF" || &data[8..12] != b"WEBP" {
                return Err(ViewerError::Parse(
                    "Invalid or corrupt WebP file (missing RIFF/WEBP header).".into(),
                ));
            }
            Ok(parse_webp_dimensions(data))
        }
        "svg" => {
            let text = String::from_utf8_lossy(data);
            let lower = text.to_ascii_lowercase();
            if !lower.contains("<svg") {
                return Err(ViewerError::Parse(
                    "Invalid or corrupt SVG file (missing <svg> root element).".into(),
                ));
            }
            Ok(parse_svg_dimensions(&text))
        }
        "bmp" => {
            if data.len() < 26 || &data[0..2] != b"BM" {
                return Err(ViewerError::Parse(
                    "Invalid or corrupt BMP file (missing BM header).".into(),
                ));
            }
            let w = i32::from_le_bytes([data[18], data[19], data[20], data[21]]).unsigned_abs();
            let h = i32::from_le_bytes([data[22], data[23], data[24], data[25]]).unsigned_abs();
            Ok((if w > 0 { Some(w) } else { None }, if h > 0 { Some(h) } else { None }))
        }
        "tiff" | "tif" => {
            if data.len() < 8
                || (&data[0..4] != b"II*\0" && &data[0..4] != b"MM\0*")
            {
                return Err(ViewerError::Parse(
                    "Invalid or corrupt TIFF file (missing TIFF header).".into(),
                ));
            }
            Ok(parse_tiff_dimensions(data))
        }
        "avif" => {
            if data.len() < 12 || &data[4..8] != b"ftyp" {
                return Err(ViewerError::Parse(
                    "Invalid or corrupt AVIF file (missing ftyp box).".into(),
                ));
            }
            let brand_slice = &data[8..data.len().min(64)];
            let valid = brand_slice
                .windows(4)
                .any(|w| w == b"avif" || w == b"avis" || w == b"mif1" || w == b"msf1" || w == b"heic");
            if !valid {
                return Err(ViewerError::Parse(
                    "Invalid AVIF file (unrecognized ISOBMFF brand).".into(),
                ));
            }
            Ok((None, None))
        }
        "ico" => {
            if data.len() < 22 || data[0..4] != [0, 0, 1, 0] {
                return Err(ViewerError::Parse(
                    "Invalid or corrupt ICO file (missing ICONDIR header).".into(),
                ));
            }
            let count = u16::from_le_bytes([data[4], data[5]]);
            if count == 0 {
                return Err(ViewerError::Parse("ICO file contains no images.".into()));
            }
            let w = if data[6] == 0 { 256 } else { data[6] as u32 };
            let h = if data[7] == 0 { 256 } else { data[7] as u32 };
            Ok((Some(w), Some(h)))
        }
        _ => Err(ViewerError::UnsupportedFormat(ext.to_string())),
    }
}

fn parse_jpeg_sof(data: &[u8]) -> (Option<u32>, Option<u32>) {
    let mut i = 2usize;
    while i + 3 < data.len() {
        if data[i] != 0xFF {
            i += 1;
            continue;
        }
        while i < data.len() && data[i] == 0xFF {
            i += 1;
        }
        if i >= data.len() {
            break;
        }
        let marker = data[i];
        i += 1;
        // Standalone markers (RST, SOI, EOI, TEM) have no length field.
        if marker == 0x00 || marker == 0x01 || (0xD0..=0xD9).contains(&marker) {
            continue;
        }
        if i + 2 > data.len() {
            break;
        }
        let seg_len = u16::from_be_bytes([data[i], data[i + 1]]) as usize;
        if seg_len < 2 || i + seg_len > data.len() {
            break;
        }
        // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
        if matches!(
            marker,
            0xC0..=0xC3 | 0xC5..=0xC7 | 0xC9..=0xCB | 0xCD..=0xCF
        ) && seg_len >= 7
        {
            let h = u16::from_be_bytes([data[i + 3], data[i + 4]]) as u32;
            let w = u16::from_be_bytes([data[i + 5], data[i + 6]]) as u32;
            if w > 0 && h > 0 {
                return (Some(w), Some(h));
            }
        }
        i += seg_len;
    }
    (None, None)
}

fn parse_webp_dimensions(data: &[u8]) -> (Option<u32>, Option<u32>) {
    if data.len() < 20 {
        return (None, None);
    }
    match &data[12..16] {
        b"VP8X" if data.len() >= 30 => {
            let w = 1 + u32::from_le_bytes([data[24], data[25], data[26], 0]);
            let h = 1 + u32::from_le_bytes([data[27], data[28], data[29], 0]);
            (Some(w), Some(h))
        }
        b"VP8 " if data.len() >= 30 => {
            // Check VP8 frame signature 0x9d 0x01 0x2a at offset 23.
            if data[23] == 0x9D && data[24] == 0x01 && data[25] == 0x2A {
                let w = (u16::from_le_bytes([data[26], data[27]]) & 0x3FFF) as u32;
                let h = (u16::from_le_bytes([data[28], data[29]]) & 0x3FFF) as u32;
                (Some(w), Some(h))
            } else {
                (None, None)
            }
        }
        b"VP8L" if data.len() >= 25 => {
            // Signature byte 0x2f at offset 20.
            if data[20] == 0x2F {
                let bits = u32::from_le_bytes([data[21], data[22], data[23], data[24]]);
                let w = (bits & 0x3FFF) + 1;
                let h = ((bits >> 14) & 0x3FFF) + 1;
                (Some(w), Some(h))
            } else {
                (None, None)
            }
        }
        _ => (None, None),
    }
}

fn parse_tiff_dimensions(data: &[u8]) -> (Option<u32>, Option<u32>) {
    let le = &data[0..2] == b"II";
    let read_u16 = |off: usize| -> Option<u16> {
        let s = data.get(off..off + 2)?;
        Some(if le {
            u16::from_le_bytes([s[0], s[1]])
        } else {
            u16::from_be_bytes([s[0], s[1]])
        })
    };
    let read_u32 = |off: usize| -> Option<u32> {
        let s = data.get(off..off + 4)?;
        Some(if le {
            u32::from_le_bytes([s[0], s[1], s[2], s[3]])
        } else {
            u32::from_be_bytes([s[0], s[1], s[2], s[3]])
        })
    };
    let Some(ifd_off) = read_u32(4).map(|v| v as usize) else {
        return (None, None);
    };
    let Some(entry_count) = read_u16(ifd_off).map(|v| v as usize) else {
        return (None, None);
    };
    let mut w = None;
    let mut h = None;
    for idx in 0..entry_count.min(256) {
        let off = ifd_off + 2 + idx * 12;
        let (Some(tag), Some(field_type)) = (read_u16(off), read_u16(off + 2)) else {
            break;
        };
        let val = match field_type {
            3 => read_u16(off + 8).map(|v| v as u32), // SHORT
            4 => read_u32(off + 8),                   // LONG
            _ => None,
        };
        match tag {
            256 => w = val,
            257 => h = val,
            _ => {}
        }
        if w.is_some() && h.is_some() {
            break;
        }
    }
    (w, h)
}

fn parse_svg_dimensions(text: &str) -> (Option<u32>, Option<u32>) {
    let lower = text.to_ascii_lowercase();
    let Some(start) = lower.find("<svg") else {
        return (None, None);
    };
    let rest = &text[start..];
    let end = rest.find('>').unwrap_or(rest.len());
    let open_tag = &rest[..end];

    let mut w = extract_xml_attr(open_tag, "width").and_then(parse_svg_len);
    let mut h = extract_xml_attr(open_tag, "height").and_then(parse_svg_len);
    if (w.is_none() || h.is_none())
        && let Some(vb) = extract_xml_attr(open_tag, "viewBox")
    {
        let nums: Vec<f64> = vb
            .split(|c: char| c.is_ascii_whitespace() || c == ',')
            .filter(|s| !s.is_empty())
            .filter_map(|s| s.parse::<f64>().ok())
            .collect();
        if nums.len() == 4 {
            if w.is_none() && nums[2] > 0.0 {
                w = Some(nums[2].round() as u32);
            }
            if h.is_none() && nums[3] > 0.0 {
                h = Some(nums[3].round() as u32);
            }
        }
    }
    (w, h)
}

fn extract_xml_attr<'a>(tag: &'a str, attr: &str) -> Option<&'a str> {
    let mut search = tag;
    let target_lower = attr.to_ascii_lowercase();
    while let Some(eq_idx) = search.find('=') {
        let before = search[..eq_idx].trim_end();
        let name_start = before
            .rfind(|c: char| c.is_ascii_whitespace() || c == '<')
            .map(|i| i + 1)
            .unwrap_or(0);
        let name = &before[name_start..];
        let after = search[eq_idx + 1..].trim_start();
        let quote = after.chars().next()?;
        if quote == '"' || quote == '\'' {
            let val_rest = &after[1..];
            let close = val_rest.find(quote)?;
            let val = &val_rest[..close];
            if name.to_ascii_lowercase() == target_lower {
                return Some(val);
            }
            search = &val_rest[close + 1..];
        } else {
            search = after;
        }
    }
    None
}

fn parse_svg_len(raw: &str) -> Option<u32> {
    let s = raw.trim();
    if s.ends_with('%') {
        return None;
    }
    let num_str = s
        .trim_end_matches("px")
        .trim_end_matches("pt")
        .trim_end_matches("em")
        .trim();
    let v = num_str.parse::<f64>().ok()?;
    if v > 0.0 && v.is_finite() {
        Some(v.round() as u32)
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_corrupt_and_empty_images() {
        let err = validate_and_parse_dimensions("png", b"not a png!!!").unwrap_err();
        assert!(matches!(err, ViewerError::Parse(_)));
        let err = validate_and_parse_dimensions("jpg", b"bad").unwrap_err();
        assert!(matches!(err, ViewerError::Parse(_)));
        let err = validate_and_parse_dimensions("svg", b"<html>nope</html>").unwrap_err();
        assert!(matches!(err, ViewerError::Parse(_)));
    }

    #[test]
    fn parses_svg_dimensions_from_viewbox_and_attrs() {
        let svg = br#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"></svg>"#;
        assert_eq!(
            validate_and_parse_dimensions("svg", svg).unwrap(),
            (Some(120), Some(80))
        );
        let svg2 = br#"<svg width="240px" height="64"></svg>"#;
        assert_eq!(
            validate_and_parse_dimensions("svg", svg2).unwrap(),
            (Some(240), Some(64))
        );
    }

    #[test]
    fn parses_png_and_gif_headers() {
        let mut png = Vec::new();
        png.extend_from_slice(b"\x89PNG\r\n\x1a\n");
        png.extend_from_slice(&13u32.to_be_bytes());
        png.extend_from_slice(b"IHDR");
        png.extend_from_slice(&320u32.to_be_bytes());
        png.extend_from_slice(&200u32.to_be_bytes());
        assert_eq!(
            validate_and_parse_dimensions("png", &png).unwrap(),
            (Some(320), Some(200))
        );

        let mut gif = Vec::from(&b"GIF89a"[..]);
        gif.extend_from_slice(&100u16.to_le_bytes());
        gif.extend_from_slice(&50u16.to_le_bytes());
        assert_eq!(
            validate_and_parse_dimensions("gif", &gif).unwrap(),
            (Some(100), Some(50))
        );
    }
}
