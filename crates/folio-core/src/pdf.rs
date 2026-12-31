use crate::error::{Result, ViewerError};
use crate::security::MAX_PDF_BYTES;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

pub fn validate_pdf_size(path: &Path) -> Result<u64> {
    let size = std::fs::metadata(path)?.len();
    if size > MAX_PDF_BYTES {
        return Err(ViewerError::LimitExceeded(
            "PDF exceeds 1 GiB limit".into(),
        ));
    }
    Ok(size)
}

/// Reads either an initial chunk or an HTTP byte-range slice for PDF.js streaming.
pub fn read_pdf_range(path: &Path, range_header: Option<&str>) -> Result<(u16, u64, String, Vec<u8>)> {
    let total = validate_pdf_size(path)?;
    let mut file = File::open(path)?;

    if let Some(hdr) = range_header.and_then(|h| h.strip_prefix("bytes="))
        && let Some((start_s, end_s)) = hdr.split_once('-')
    {
        let start = start_s.parse::<u64>().unwrap_or(0);
        let default_end = start
            .saturating_add(4 * 1024 * 1024 - 1)
            .min(total.saturating_sub(1));
        let end = if end_s.is_empty() {
            default_end
        } else {
            end_s
                .parse::<u64>()
                .unwrap_or(default_end)
                .min(total.saturating_sub(1))
        };
        if start <= end && start < total {
            let len = (end - start + 1) as usize;
            let mut buf = vec![0u8; len];
            file.seek(SeekFrom::Start(start))?;
            file.read_exact(&mut buf)?;
            return Ok((206, total, format!("bytes {start}-{end}/{total}"), buf));
        }
    }

    let max_initial = total.min(16 * 1024 * 1024) as usize;
    let mut buf = vec![0u8; max_initial];
    file.read_exact(&mut buf)?;
    if max_initial as u64 == total {
        Ok((200, total, String::new(), buf))
    } else {
        let end = (max_initial as u64).saturating_sub(1);
        Ok((206, total, format!("bytes 0-{end}/{total}"), buf))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serves_full_and_ranged_pdf_slices() {
        let fixture = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/fixtures/sample.pdf");
        let (status, total, _cr, bytes) = read_pdf_range(&fixture, None).unwrap();
        assert_eq!(status, 200);
        assert!(bytes.starts_with(b"%PDF-"));
        assert_eq!(bytes.len() as u64, total);

        let (rstatus, _, cr, rbytes) = read_pdf_range(&fixture, Some("bytes=0-15")).unwrap();
        assert_eq!(rstatus, 206);
        assert_eq!(cr, format!("bytes 0-15/{total}"));
        assert_eq!(rbytes.len(), 16);
    }
}
