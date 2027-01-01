use crate::error::{Result, ViewerError};
use crate::security::{
    safe_zip_entry_path, validate_input_file, MAX_ZIP_ENTRIES, MAX_ZIP_ENTRY_BYTES,
    MAX_ZIP_TOTAL_BYTES,
};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

static TMP_ZIP_COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZipEntryInfo {
    pub name: String,
    pub path: String,
    pub compressed_size: u64,
    pub uncompressed_size: u64,
    pub is_dir: bool,
    pub extension: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZipArchiveInfo {
    pub path: String,
    pub file_name: String,
    pub total_entries: usize,
    pub total_compressed_size: u64,
    pub total_uncompressed_size: u64,
    pub entries: Vec<ZipEntryInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZipExportResult {
    pub dest_path: String,
    pub file_count: usize,
    pub bytes_written: u64,
    pub skipped: Vec<String>,
}

fn normalize_requested_entry_path(raw: &str) -> Result<String> {
    if raw.is_empty() || raw.contains('\0') || raw.contains('\\') {
        return Err(ViewerError::SecurityViolation(format!(
            "Unsafe archive entry path: {raw}"
        )));
    }
    let rel = Path::new(raw);
    for comp in rel.components() {
        if matches!(
            comp,
            Component::ParentDir | Component::RootDir | Component::Prefix(_)
        ) {
            return Err(ViewerError::SecurityViolation(format!(
                "Traversal component blocked: {raw}"
            )));
        }
    }
    let normalized = rel.to_string_lossy().replace('\\', "/");
    let trimmed = normalized.trim_start_matches("./").trim_end_matches('/');
    if trimmed.is_empty() {
        return Err(ViewerError::SecurityViolation(
            "Archive entry path is empty".into(),
        ));
    }
    Ok(trimmed.to_string())
}

fn validate_dest_join(base_dir: &Path, safe_rel: &str) -> Result<PathBuf> {
    let rel = Path::new(safe_rel);
    for comp in rel.components() {
        if matches!(
            comp,
            Component::ParentDir | Component::RootDir | Component::Prefix(_)
        ) {
            return Err(ViewerError::SecurityViolation(format!(
                "Unsafe extraction path: {safe_rel}"
            )));
        }
    }
    let dest = base_dir.join(rel);
    if !dest.starts_with(base_dir) {
        return Err(ViewerError::SecurityViolation(format!(
            "Extraction escaped destination directory: {safe_rel}"
        )));
    }
    Ok(dest)
}

pub fn list_zip_archive(path: &Path) -> Result<ZipArchiveInfo> {
    let canonical = validate_input_file(path)?;
    let file = File::open(&canonical)?;
    let mut archive = ZipArchive::new(file)
        .map_err(|e| ViewerError::Parse(format!("Invalid or corrupt ZIP archive: {e}")))?;

    if archive.len() > MAX_ZIP_ENTRIES {
        return Err(ViewerError::LimitExceeded(format!(
            "Archive contains too many entries (limit: {MAX_ZIP_ENTRIES})"
        )));
    }

    let mut entries = Vec::with_capacity(archive.len());
    let mut total_compressed_size = 0u64;
    let mut total_uncompressed_size = 0u64;

    for i in 0..archive.len() {
        let entry = archive
            .by_index(i)
            .map_err(|e| ViewerError::Parse(format!("Could not read ZIP entry: {e}")))?;
        let safe_path = safe_zip_entry_path(&entry)?;
        let is_dir = entry.is_dir();
        let entry_path_obj = Path::new(&safe_path);
        let name = entry_path_obj
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(&safe_path)
            .to_string();
        let extension = if is_dir {
            String::new()
        } else {
            entry_path_obj
                .extension()
                .and_then(|e| e.to_str())
                .map(|s| s.to_ascii_lowercase())
                .unwrap_or_default()
        };

        let compressed_size = entry.compressed_size();
        let uncompressed_size = entry.size();
        total_compressed_size = total_compressed_size.saturating_add(compressed_size);
        total_uncompressed_size = total_uncompressed_size.saturating_add(uncompressed_size);

        entries.push(ZipEntryInfo {
            name,
            path: safe_path,
            compressed_size,
            uncompressed_size,
            is_dir,
            extension,
        });
    }

    let file_name = canonical
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("archive.zip")
        .to_string();

    Ok(ZipArchiveInfo {
        path: canonical.to_string_lossy().into_owned(),
        file_name,
        total_entries: entries.len(),
        total_compressed_size,
        total_uncompressed_size,
        entries,
    })
}

pub fn extract_zip_entry_to_dir(
    zip_path: &Path,
    entry_path: &str,
    target_dir: &Path,
) -> Result<PathBuf> {
    let canonical = validate_input_file(zip_path)?;
    let requested = normalize_requested_entry_path(entry_path)?;
    fs::create_dir_all(target_dir)?;
    let canonical_target_dir = fs::canonicalize(target_dir)?;

    let file = File::open(&canonical)?;
    let mut archive = ZipArchive::new(file)
        .map_err(|e| ViewerError::Parse(format!("Invalid or corrupt ZIP archive: {e}")))?;

    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| ViewerError::Parse(format!("Could not read ZIP entry: {e}")))?;
        let safe_path = safe_zip_entry_path(&entry)?;
        let normalized_safe = safe_path.trim_end_matches('/');
        if normalized_safe != requested {
            continue;
        }
        if entry.is_dir() {
            return Err(ViewerError::Parse(
                "Cannot open a directory entry from archive".into(),
            ));
        }

        let dest_path = validate_dest_join(&canonical_target_dir, &safe_path)?;
        if let Some(parent) = dest_path.parent() {
            fs::create_dir_all(parent)?;
        }

        let mut out = File::create(&dest_path)?;
        let mut limited = (&mut entry).take(MAX_ZIP_ENTRY_BYTES.saturating_add(1));
        let copied = io::copy(&mut limited, &mut out)?;
        if copied > MAX_ZIP_ENTRY_BYTES {
            drop(out);
            let _ = fs::remove_file(&dest_path);
            return Err(ViewerError::LimitExceeded(
                "Archive entry exceeds decompressed size cap".into(),
            ));
        }
        out.flush()?;
        return Ok(dest_path);
    }

    Err(ViewerError::Parse(format!(
        "Entry not found in archive: {requested}"
    )))
}

pub fn extract_zip_all_safe(zip_path: &Path, dest_dir: &Path) -> Result<usize> {
    let canonical = validate_input_file(zip_path)?;
    fs::create_dir_all(dest_dir)?;
    let canonical_dest = fs::canonicalize(dest_dir)?;

    let file = File::open(&canonical)?;
    let mut archive = ZipArchive::new(file)
        .map_err(|e| ViewerError::Parse(format!("Invalid or corrupt ZIP archive: {e}")))?;

    if archive.len() > MAX_ZIP_ENTRIES {
        return Err(ViewerError::LimitExceeded(format!(
            "Archive contains too many entries (limit: {MAX_ZIP_ENTRIES})"
        )));
    }

    let mut extracted_files = 0usize;
    let mut cumulative_bytes = 0u64;

    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| ViewerError::Parse(format!("Could not read ZIP entry: {e}")))?;
        let safe_path = safe_zip_entry_path(&entry)?;
        let dest_path = validate_dest_join(&canonical_dest, &safe_path)?;

        if entry.is_dir() {
            fs::create_dir_all(&dest_path)?;
            continue;
        }

        if let Some(parent) = dest_path.parent() {
            fs::create_dir_all(parent)?;
        }

        let mut out = File::create(&dest_path)?;
        let remaining = MAX_ZIP_TOTAL_BYTES.saturating_sub(cumulative_bytes);
        let entry_cap = MAX_ZIP_ENTRY_BYTES.min(remaining);
        let mut limited = (&mut entry).take(entry_cap.saturating_add(1));
        let copied = io::copy(&mut limited, &mut out)?;
        if copied > entry_cap {
            drop(out);
            let _ = fs::remove_file(&dest_path);
            return Err(ViewerError::LimitExceeded(
                "Archive exceeds safe extraction size limit".into(),
            ));
        }
        cumulative_bytes = cumulative_bytes.saturating_add(copied);
        out.flush()?;
        extracted_files += 1;
    }

    Ok(extracted_files)
}

fn unique_archive_name(file_name: &str, used: &mut HashSet<String>) -> String {
    let clean = file_name
        .replace(['\\', '/'], "_")
        .trim()
        .to_string();
    let candidate = if clean.is_empty() {
        "file".to_string()
    } else {
        clean
    };
    if used.insert(candidate.to_ascii_lowercase()) {
        return candidate;
    }
    let path = Path::new(&candidate);
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(&candidate);
    let ext = path.extension().and_then(|e| e.to_str());
    for idx in 2..=9_999 {
        let renamed = match ext {
            Some(e) if !e.is_empty() => format!("{stem} ({idx}).{e}"),
            _ => format!("{stem} ({idx})"),
        };
        if used.insert(renamed.to_ascii_lowercase()) {
            return renamed;
        }
    }
    candidate
}

fn ensure_dest_absent(dest_zip_path: &Path) -> Result<()> {
    match fs::symlink_metadata(dest_zip_path) {
        Ok(_) => Err(ViewerError::Io(io::Error::new(
            io::ErrorKind::AlreadyExists,
            format!(
                "Destination already exists and will not be overwritten: {}",
                dest_zip_path.display()
            ),
        ))),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(ViewerError::Io(e)),
    }
}

fn create_unique_temp_zip(parent_dir: &Path) -> Result<(PathBuf, File)> {
    for _ in 0..32 {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let seq = TMP_ZIP_COUNTER.fetch_add(1, Ordering::Relaxed);
        let tmp_name = format!(
            ".folio-export-{}-{nanos}-{seq}.zip.tmp",
            std::process::id()
        );
        let tmp_path = parent_dir.join(tmp_name);
        match OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp_path)
        {
            Ok(file) => return Ok((tmp_path, file)),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(ViewerError::Io(e)),
        }
    }
    Err(ViewerError::Io(io::Error::new(
        io::ErrorKind::AlreadyExists,
        "Could not allocate a unique temporary archive file",
    )))
}

fn publish_no_clobber(tmp_path: &Path, dest_zip_path: &Path) -> Result<()> {
    #[cfg(unix)]
    {
        fs::hard_link(tmp_path, dest_zip_path).map_err(|e| {
            if e.kind() == io::ErrorKind::AlreadyExists {
                ViewerError::Io(io::Error::new(
                    io::ErrorKind::AlreadyExists,
                    format!(
                        "Destination already exists and will not be overwritten: {}",
                        dest_zip_path.display()
                    ),
                ))
            } else {
                ViewerError::Io(e)
            }
        })?;
        let _ = fs::remove_file(tmp_path);
        Ok(())
    }
    #[cfg(not(unix))]
    {
        ensure_dest_absent(dest_zip_path)?;
        fs::rename(tmp_path, dest_zip_path)?;
        Ok(())
    }
}

/// Export files into a brand-new ZIP archive without creating missing parent
/// directories and without ever overwriting an existing file or symlink.
pub fn export_files_to_zip_archive_no_clobber(
    paths: &[PathBuf],
    dest_zip_path: &Path,
    require_all_inputs: bool,
) -> Result<ZipExportResult> {
    if paths.is_empty() {
        return Err(ViewerError::Parse("No files selected for ZIP export".into()));
    }
    if dest_zip_path.as_os_str().is_empty() {
        return Err(ViewerError::Parse("Destination ZIP path is empty".into()));
    }
    let file_name = dest_zip_path
        .file_name()
        .ok_or_else(|| ViewerError::Parse("Destination ZIP path has no file name".into()))?;
    let parent = dest_zip_path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .ok_or_else(|| {
            ViewerError::Parse("Destination ZIP path must have an existing parent directory".into())
        })?;
    let canonical_parent = fs::canonicalize(parent).map_err(|e| {
        ViewerError::Parse(format!(
            "Destination directory does not exist or is inaccessible: {} ({e})",
            parent.display()
        ))
    })?;
    if !canonical_parent.is_dir() {
        return Err(ViewerError::SecurityViolation(
            "Destination parent is not a directory".into(),
        ));
    }
    let canonical_dest = canonical_parent.join(file_name);

    let mut validated_inputs = Vec::with_capacity(paths.len());
    let mut skipped = Vec::new();
    for input in paths {
        match validate_input_file(input) {
            Ok(canonical) => {
                if canonical == canonical_dest {
                    return Err(ViewerError::SecurityViolation(
                        "Output ZIP path cannot be the same as an input file".into(),
                    ));
                }
                validated_inputs.push(canonical);
            }
            Err(e) if require_all_inputs => {
                return Err(ViewerError::Parse(format!(
                    "Cannot include input file {}: {e}",
                    input.display()
                )));
            }
            Err(_) => {
                skipped.push(input.to_string_lossy().into_owned());
            }
        }
    }

    ensure_dest_absent(&canonical_dest)?;

    if validated_inputs.is_empty() {
        return Err(ViewerError::Parse(
            "None of the selected files could be read for ZIP export".into(),
        ));
    }

    let (tmp_path, out_file) = create_unique_temp_zip(&canonical_parent)?;
    let result = (|| -> Result<ZipExportResult> {
        let mut writer = ZipWriter::new(out_file);
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        let mut used_names = HashSet::new();
        let mut file_count = 0usize;

        for canonical in &validated_inputs {
            let revalidated = match validate_input_file(canonical) {
                Ok(c) => c,
                Err(e) if require_all_inputs => {
                    return Err(ViewerError::Parse(format!(
                        "Input file disappeared or is unreadable: {} ({e})",
                        canonical.display()
                    )));
                }
                Err(_) => {
                    skipped.push(canonical.to_string_lossy().into_owned());
                    continue;
                }
            };
            let raw_name = revalidated
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("file");
            let entry_name = unique_archive_name(raw_name, &mut used_names);
            writer
                .start_file(&entry_name, options)
                .map_err(|e| ViewerError::Parse(format!("Could not write ZIP entry: {e}")))?;
            let mut src = File::open(&revalidated).map_err(|e| {
                ViewerError::Parse(format!(
                    "Could not open input file {}: {e}",
                    revalidated.display()
                ))
            })?;
            io::copy(&mut src, &mut writer)?;
            file_count += 1;
        }

        if file_count == 0 {
            return Err(ViewerError::Parse(
                "None of the selected files could be read for ZIP export".into(),
            ));
        }

        let finished = writer
            .finish()
            .map_err(|e| ViewerError::Parse(format!("Could not finalize ZIP archive: {e}")))?;
        finished.sync_all()?;
        drop(finished);

        // Re-verify absent and publish atomically with no overwrite.
        publish_no_clobber(&tmp_path, &canonical_dest)?;
        let bytes_written = fs::metadata(&canonical_dest)?.len();
        Ok(ZipExportResult {
            dest_path: canonical_dest.to_string_lossy().into_owned(),
            file_count,
            bytes_written,
            skipped,
        })
    })();

    if result.is_err() {
        let _ = fs::remove_file(&tmp_path);
    }
    result
}

pub fn export_files_to_zip_archive(
    paths: &[PathBuf],
    dest_zip_path: &Path,
) -> Result<ZipExportResult> {
    export_files_to_zip_archive_no_clobber(paths, dest_zip_path, false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("folio-zip-{label}-{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn list_extract_and_export_round_trip() {
        let dir = temp_dir("roundtrip");
        let a = dir.join("notes.md");
        let b = dir.join("data.csv");
        let dup_dir = dir.join("sub");
        fs::create_dir_all(&dup_dir).unwrap();
        let c = dup_dir.join("notes.md");
        fs::write(&a, "# Hello Folio\n").unwrap();
        fs::write(&b, "a,b\n1,2\n").unwrap();
        fs::write(&c, "# Duplicate name\n").unwrap();

        let zip_path = dir.join("bundle.zip");
        let export = export_files_to_zip_archive(&[a.clone(), b.clone(), c.clone()], &zip_path)
            .unwrap();
        assert_eq!(export.file_count, 3);
        assert!(export.bytes_written > 0);
        assert!(export.skipped.is_empty());

        let info = list_zip_archive(&zip_path).unwrap();
        assert_eq!(info.total_entries, 3);
        assert_eq!(info.entries[0].extension, "md");
        assert_eq!(info.entries[1].extension, "csv");
        assert_eq!(info.entries[2].name, "notes (2).md");

        let single_dir = dir.join("single");
        let extracted = extract_zip_entry_to_dir(&zip_path, "data.csv", &single_dir).unwrap();
        assert_eq!(fs::read_to_string(extracted).unwrap(), "a,b\n1,2\n");

        let all_dir = dir.join("all");
        let count = extract_zip_all_safe(&zip_path, &all_dir).unwrap();
        assert_eq!(count, 3);
        assert_eq!(
            fs::read_to_string(all_dir.join("notes.md")).unwrap(),
            "# Hello Folio\n"
        );
        assert_eq!(
            fs::read_to_string(all_dir.join("notes (2).md")).unwrap(),
            "# Duplicate name\n"
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_zip_slip_on_list_and_extract() {
        let dir = temp_dir("slip");
        let malicious_zip = dir.join("evil.zip");
        {
            let file = File::create(&malicious_zip).unwrap();
            let mut w = ZipWriter::new(file);
            w.start_file("../../escape.txt", SimpleFileOptions::default())
                .unwrap();
            w.write_all(b"pwned").unwrap();
            w.finish().unwrap();
        }

        let list_err = list_zip_archive(&malicious_zip).unwrap_err();
        assert!(matches!(list_err, ViewerError::SecurityViolation(_)));

        let extract_dir = dir.join("out");
        let extract_all_err = extract_zip_all_safe(&malicious_zip, &extract_dir).unwrap_err();
        assert!(matches!(extract_all_err, ViewerError::SecurityViolation(_)));

        let req_err =
            extract_zip_entry_to_dir(&malicious_zip, "../../escape.txt", &extract_dir).unwrap_err();
        assert!(matches!(req_err, ViewerError::SecurityViolation(_)));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn no_clobber_refuses_existing_file_and_symlink_and_handles_concurrency() {
        let dir = temp_dir("noclobber");
        let input = dir.join("doc.md");
        fs::write(&input, "# Doc\n").unwrap();

        // Existing regular file is never overwritten.
        let existing = dir.join("existing.zip");
        fs::write(&existing, b"keep-me").unwrap();
        let err = export_files_to_zip_archive_no_clobber(
            std::slice::from_ref(&input),
            &existing,
            true,
        )
        .unwrap_err();
        assert!(matches!(err, ViewerError::Io(e) if e.kind() == io::ErrorKind::AlreadyExists));
        assert_eq!(fs::read(&existing).unwrap(), b"keep-me");

        // Existing dangling symlink is never overwritten or followed.
        #[cfg(unix)]
        {
            let link = dir.join("dangling.zip");
            let missing_target = dir.join("never-create-me.zip");
            std::os::unix::fs::symlink(&missing_target, &link).unwrap();
            let err = export_files_to_zip_archive_no_clobber(
                std::slice::from_ref(&input),
                &link,
                true,
            )
            .unwrap_err();
            assert!(matches!(err, ViewerError::Io(e) if e.kind() == io::ErrorKind::AlreadyExists));
            assert!(!missing_target.exists());
            assert!(fs::symlink_metadata(&link).is_ok());
        }

        // Input file cannot be used as output.
        let err = export_files_to_zip_archive_no_clobber(
            std::slice::from_ref(&input),
            &input,
            true,
        )
        .unwrap_err();
        assert!(matches!(err, ViewerError::SecurityViolation(_)));

        // Missing input fails entire export when require_all_inputs is true.
        let missing = dir.join("missing.md");
        let fail_out = dir.join("should-not-exist.zip");
        let err = export_files_to_zip_archive_no_clobber(
            &[input.clone(), missing],
            &fail_out,
            true,
        )
        .unwrap_err();
        assert!(matches!(err, ViewerError::Parse(_)));
        assert!(!fail_out.exists());

        // Concurrent exports to the same path produce exactly one archive.
        let race_target = dir.join("race.zip");
        let threads: Vec<_> = (0..6)
            .map(|_| {
                let inp = input.clone();
                let dst = race_target.clone();
                std::thread::spawn(move || export_files_to_zip_archive_no_clobber(&[inp], &dst, true))
            })
            .collect();
        let results: Vec<_> = threads.into_iter().map(|t| t.join().unwrap()).collect();
        let ok_count = results.iter().filter(|r| r.is_ok()).count();
        let exists_count = results
            .iter()
            .filter(|r| matches!(r, Err(ViewerError::Io(e)) if e.kind() == io::ErrorKind::AlreadyExists))
            .count();
        assert_eq!(ok_count, 1);
        assert_eq!(exists_count, 5);
        assert!(race_target.exists());

        // No leftover temp files.
        let leftovers: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().ends_with(".zip.tmp"))
            .collect();
        assert!(leftovers.is_empty());

        let _ = fs::remove_dir_all(&dir);
    }
}
