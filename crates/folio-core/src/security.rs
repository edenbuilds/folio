use crate::error::{Result, ViewerError};
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use zip::read::ZipFile;

/// Hard defensive ceilings against zip bombs and runaway memory use.
pub const MAX_MARKDOWN_BYTES: u64 = 25 * 1024 * 1024;
pub const MAX_ARCHIVE_FILE_BYTES: u64 = 250 * 1024 * 1024;
pub const MAX_ZIP_ENTRY_BYTES: u64 = 32 * 1024 * 1024;
pub const MAX_ZIP_TOTAL_BYTES: u64 = 160 * 1024 * 1024;
pub const MAX_ZIP_ENTRIES: usize = 4_096;
pub const MAX_EMBEDDED_IMAGE_BYTES: u64 = 8 * 1024 * 1024;
pub const MAX_SHEET_ROWS: usize = 1_000_000;
pub const MAX_PAGE_SIZE: usize = 500;
pub const MAX_PDF_BYTES: u64 = 1024 * 1024 * 1024;
pub const MAX_IMAGE_BYTES: u64 = 100 * 1024 * 1024;
pub const MAX_PPTX_EMBEDDED_IMAGE_BYTES: u64 = 4 * 1024 * 1024;

/// Reject non-files and broken symlinks before opening.
pub fn validate_input_file(path: &Path) -> Result<PathBuf> {
    let canonical = std::fs::canonicalize(path)?;
    let meta = std::fs::metadata(&canonical)?;
    if !meta.is_file() {
        return Err(ViewerError::SecurityViolation(
            "Selected path is not a regular file".into(),
        ));
    }
    Ok(canonical)
}

/// Validates a ZIP entry against zip-slip traversal and Unix symlinks.
pub fn safe_zip_entry_path<R: Read>(entry: &ZipFile<'_, R>) -> Result<String> {
    if let Some(mode) = entry.unix_mode()
        && (mode & 0o170000) == 0o120000
    {
        return Err(ViewerError::SecurityViolation(
            "Archive contains a symlink entry".into(),
        ));
    }

    let raw_name = entry
        .name()
        .map_err(|e| ViewerError::SecurityViolation(format!("Invalid archive entry name: {e}")))?;
    if raw_name.contains('\\') || raw_name.contains('\0') {
        return Err(ViewerError::SecurityViolation(format!(
            "Unsafe entry name: {raw_name}"
        )));
    }

    let enclosed = entry
        .enclosed_name()
        .ok_or_else(|| ViewerError::SecurityViolation(format!("Zip-slip path blocked: {raw_name}")))?;

    for comp in enclosed.components() {
        if matches!(comp, Component::ParentDir | Component::RootDir | Component::Prefix(_)) {
            return Err(ViewerError::SecurityViolation(format!(
                "Traversal component blocked: {raw_name}"
            )));
        }
    }

    Ok(enclosed.to_string_lossy().replace('\\', "/"))
}

/// Reads a ZIP entry while strictly enforcing per-entry and cumulative byte caps.
pub fn read_zip_entry_bounded<R: Read>(
    entry: &mut ZipFile<'_, R>,
    max_entry_bytes: u64,
    cumulative_bytes: &mut u64,
    max_total_bytes: u64,
) -> Result<Vec<u8>> {
    let mut out = Vec::new();
    let mut limited = entry.take(max_entry_bytes.saturating_add(1));
    limited.read_to_end(&mut out)?;

    if (out.len() as u64) > max_entry_bytes {
        return Err(ViewerError::LimitExceeded(
            "Archive entry exceeds decompressed size cap".into(),
        ));
    }

    *cumulative_bytes = cumulative_bytes.saturating_add(out.len() as u64);
    if *cumulative_bytes > max_total_bytes {
        return Err(ViewerError::LimitExceeded(
            "Archive total decompressed size exceeds cap".into(),
        ));
    }

    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Cursor, Write};
    use zip::write::SimpleFileOptions;
    use zip::{ZipArchive, ZipWriter};

    fn make_zip(entries: &[(&str, &[u8])]) -> ZipArchive<Cursor<Vec<u8>>> {
        let mut buf = Vec::new();
        {
            let mut w = ZipWriter::new(Cursor::new(&mut buf));
            for (name, data) in entries {
                w.start_file(*name, SimpleFileOptions::default()).unwrap();
                w.write_all(data).unwrap();
            }
            w.finish().unwrap();
        }
        ZipArchive::new(Cursor::new(buf)).unwrap()
    }

    #[test]
    fn rejects_zip_slip_traversal() {
        let mut arch = make_zip(&[("../../etc/passwd", b"root")]);
        let entry = arch.by_index(0).unwrap();
        let err = safe_zip_entry_path(&entry).unwrap_err();
        assert!(matches!(err, ViewerError::SecurityViolation(_)));
    }

    #[test]
    fn rejects_backslash_entry_names() {
        let mut arch = make_zip(&[("word\\..\\evil.xml", b"x")]);
        let entry = arch.by_index(0).unwrap();
        let err = safe_zip_entry_path(&entry).unwrap_err();
        assert!(matches!(err, ViewerError::SecurityViolation(_)));
    }

    #[test]
    fn enforces_entry_and_total_decompression_caps() {
        let payload = vec![b'A'; 1024];
        let mut arch = make_zip(&[("a.xml", &payload), ("b.xml", &payload)]);
        let mut cum = 0u64;
        let mut e0 = arch.by_index(0).unwrap();
        assert!(read_zip_entry_bounded(&mut e0, 512, &mut cum, 4096).is_err());
        drop(e0);

        let mut e1 = arch.by_index(1).unwrap();
        let ok = read_zip_entry_bounded(&mut e1, 2048, &mut cum, 1024).unwrap();
        assert_eq!(ok.len(), 1024);
        drop(e1);

        let mut e2 = arch.by_index(0).unwrap();
        assert!(read_zip_entry_bounded(&mut e2, 2048, &mut cum, 1500).is_err());
    }
}
