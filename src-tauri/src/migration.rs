#[cfg(any(all(target_os = "macos", feature = "oss"), test))]
use std::fs;
#[cfg(any(all(target_os = "macos", feature = "oss"), test))]
use std::io;
#[cfg(any(all(target_os = "macos", feature = "oss"), test))]
use std::path::{Path, PathBuf};

#[cfg(any(all(target_os = "macos", feature = "oss"), test))]
const CONTAINER_REL: &str = "Library/Containers/app.folioviewer.mac/Data";
#[cfg(any(all(target_os = "macos", feature = "oss"), test))]
const MIGRATION_MARKER_REL: &str = "Library/Application Support/Folio/.migrated-from-sandbox-v1";

#[cfg(any(all(target_os = "macos", feature = "oss"), test))]
const MIGRATION_PATHS: &[&str] = &[
    "Library/Application Support/app.folioviewer.mac",
    "Library/Application Support/Folio",
    "Library/WebKit/app.folioviewer.mac",
    "Library/Preferences/app.folioviewer.mac.plist",
];

#[cfg(any(all(target_os = "macos", feature = "oss"), test))]
#[derive(Debug, Default, PartialEq, Eq)]
pub struct MigrationReport {
    pub skipped: bool,
    pub copied_files: usize,
    pub skipped_existing: usize,
}

#[cfg(any(all(target_os = "macos", feature = "oss"), test))]
fn copy_file_no_clobber_verified(src: &Path, dst: &Path) -> io::Result<bool> {
    if dst.symlink_metadata().is_ok() {
        return Ok(false);
    }
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent)?;
    }
    let src_len = fs::metadata(src)?.len();
    let mut reader = fs::File::open(src)?;
    let mut writer = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(dst)?;
    let copied = io::copy(&mut reader, &mut writer)?;
    writer.sync_all()?;
    drop(writer);

    let dst_len = fs::metadata(dst)?.len();
    if copied != src_len || dst_len != src_len {
        let _ = fs::remove_file(dst);
        return Err(io::Error::other(format!(
            "Verification failed for migrated file {} (expected {src_len} bytes, got {dst_len})",
            dst.display()
        )));
    }
    Ok(true)
}

#[cfg(any(all(target_os = "macos", feature = "oss"), test))]
fn copy_dir_no_clobber_verified(
    src_dir: &Path,
    dst_dir: &Path,
    report: &mut MigrationReport,
) -> io::Result<()> {
    fs::create_dir_all(dst_dir)?;
    for entry in fs::read_dir(src_dir)? {
        let entry = entry?;
        let file_type = entry.file_type()?;
        if file_type.is_symlink() {
            continue;
        }
        let src_path = entry.path();
        let dst_path = dst_dir.join(entry.file_name());
        if file_type.is_dir() {
            copy_dir_no_clobber_verified(&src_path, &dst_path, report)?;
        } else if file_type.is_file() {
            if copy_file_no_clobber_verified(&src_path, &dst_path)? {
                report.copied_files += 1;
            } else {
                report.skipped_existing += 1;
            }
        }
    }
    Ok(())
}

/// One-time, non-destructive migration of app data from the old sandbox
/// container (`~/Library/Containers/app.folioviewer.mac/Data`) to unsandboxed
/// locations under `home_dir`. Copies only missing files, verifies byte sizes,
/// and leaves the old container completely intact.
#[cfg(any(all(target_os = "macos", feature = "oss"), test))]
pub fn migrate_sandbox_container_if_needed(home_dir: &Path) -> io::Result<MigrationReport> {
    let mut report = MigrationReport::default();

    // Never run if HOME itself points inside a sandbox container.
    if home_dir.to_string_lossy().contains("/Library/Containers/") {
        report.skipped = true;
        return Ok(report);
    }

    let container_data = home_dir.join(CONTAINER_REL);
    if !container_data.is_dir() {
        report.skipped = true;
        return Ok(report);
    }

    let marker = home_dir.join(MIGRATION_MARKER_REL);
    if marker.exists() {
        report.skipped = true;
        return Ok(report);
    }

    for rel in MIGRATION_PATHS {
        let src = container_data.join(rel);
        let dst = home_dir.join(rel);
        let Ok(meta) = fs::symlink_metadata(&src) else {
            continue;
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        if meta.is_dir() {
            copy_dir_no_clobber_verified(&src, &dst, &mut report)?;
        } else if meta.is_file() {
            if copy_file_no_clobber_verified(&src, &dst)? {
                report.copied_files += 1;
            } else {
                report.skipped_existing += 1;
            }
        }
    }

    if let Some(parent) = marker.parent() {
        fs::create_dir_all(parent)?;
    }
    let _ = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&marker)
        .and_then(|mut f| {
            use std::io::Write;
            writeln!(f, "migrated")?;
            f.sync_all()
        });

    Ok(report)
}

#[cfg(all(target_os = "macos", feature = "oss"))]
pub fn run_startup_migration() {
    let Some(home) = std::env::var_os("HOME").filter(|v| !v.is_empty()).map(PathBuf::from) else {
        return;
    };
    if let Err(err) = migrate_sandbox_container_if_needed(&home) {
        eprintln!("Folio sandbox migration warning: {err}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_home(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "folio-migration-test-{label}-{}-{nanos}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn migrates_missing_data_without_overwriting_or_deleting_container() {
        let home = temp_home("copy");
        let container_data = home.join(CONTAINER_REL);
        let old_support = container_data.join("Library/Application Support/Folio");
        let old_webkit = container_data.join("Library/WebKit/app.folioviewer.mac/WebsiteData");
        let old_prefs = container_data.join("Library/Preferences");
        fs::create_dir_all(&old_support).unwrap();
        fs::create_dir_all(&old_webkit).unwrap();
        fs::create_dir_all(&old_prefs).unwrap();

        fs::write(old_support.join("recent.json"), r#"["/docs/old.md"]"#).unwrap();
        fs::write(old_support.join("existing.json"), "OLD").unwrap();
        fs::write(old_webkit.join("localstorage.sqlite3"), b"webkit-bytes-123").unwrap();
        fs::write(old_prefs.join("app.folioviewer.mac.plist"), b"plist-data").unwrap();

        // Pre-populate one destination file to ensure it is NOT overwritten.
        let new_support = home.join("Library/Application Support/Folio");
        fs::create_dir_all(&new_support).unwrap();
        fs::write(new_support.join("existing.json"), "NEW").unwrap();

        let report = migrate_sandbox_container_if_needed(&home).unwrap();
        assert!(!report.skipped);
        assert_eq!(report.copied_files, 3);
        assert_eq!(report.skipped_existing, 1);

        assert_eq!(
            fs::read_to_string(new_support.join("recent.json")).unwrap(),
            r#"["/docs/old.md"]"#
        );
        assert_eq!(
            fs::read_to_string(new_support.join("existing.json")).unwrap(),
            "NEW"
        );
        assert_eq!(
            fs::read(home.join("Library/WebKit/app.folioviewer.mac/WebsiteData/localstorage.sqlite3"))
                .unwrap(),
            b"webkit-bytes-123"
        );
        assert_eq!(
            fs::read(home.join("Library/Preferences/app.folioviewer.mac.plist")).unwrap(),
            b"plist-data"
        );

        // Source container must remain completely intact.
        assert!(old_support.join("recent.json").exists());
        assert!(old_support.join("existing.json").exists());
        assert!(old_webkit.join("localstorage.sqlite3").exists());
        assert!(old_prefs.join("app.folioviewer.mac.plist").exists());

        // Second run is a no-op because marker file exists.
        let second = migrate_sandbox_container_if_needed(&home).unwrap();
        assert!(second.skipped);

        let _ = fs::remove_dir_all(&home);
    }

    #[test]
    fn skips_when_no_container_exists() {
        let home = temp_home("no-container");
        let report = migrate_sandbox_container_if_needed(&home).unwrap();
        assert!(report.skipped);
        assert_eq!(report.copied_files, 0);
        assert!(!home.join(MIGRATION_MARKER_REL).exists());
        let _ = fs::remove_dir_all(&home);
    }
}
