use std::env;
use std::ffi::OsString;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode};

fn resolve_sibling_folio(current_exe: &Path) -> Option<PathBuf> {
    let resolved = std::fs::canonicalize(current_exe).unwrap_or_else(|_| current_exe.to_path_buf());
    let dir = resolved.parent()?;
    #[cfg(windows)]
    let name = "folio.exe";
    #[cfg(not(windows))]
    let name = "folio";
    let candidate = dir.join(name);
    if candidate.is_file() {
        Some(candidate)
    } else {
        None
    }
}

fn build_exec_args<I: IntoIterator<Item = OsString>>(original_args: I) -> Vec<OsString> {
    let mut forwarded = Vec::new();
    forwarded.push(OsString::from("--folio-mcp"));
    forwarded.extend(original_args.into_iter().skip(1));
    forwarded
}

fn main() -> ExitCode {
    let exe_path = match env::current_exe() {
        Ok(p) => p,
        Err(err) => {
            let _ = writeln!(
                std::io::stderr(),
                "folio-mcp error: failed to locate current executable: {err}"
            );
            return ExitCode::FAILURE;
        }
    };

    let Some(sibling) = resolve_sibling_folio(&exe_path) else {
        let dir_display = exe_path
            .parent()
            .map(|p| p.display().to_string())
            .unwrap_or_else(|| "<unknown>".to_string());
        let _ = writeln!(
            std::io::stderr(),
            "folio-mcp error: sibling 'folio' executable not found next to {} (expected in {}).",
            exe_path.display(),
            dir_display
        );
        return ExitCode::FAILURE;
    };

    let args = build_exec_args(env::args_os());

    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        let err = Command::new(&sibling).args(&args).exec();
        let _ = writeln!(
            std::io::stderr(),
            "folio-mcp error: failed to exec {}: {err}",
            sibling.display()
        );
        ExitCode::FAILURE
    }

    #[cfg(not(unix))]
    {
        match Command::new(&sibling).args(&args).status() {
            Ok(status) => {
                if status.success() {
                    ExitCode::SUCCESS
                } else {
                    ExitCode::from(status.code().unwrap_or(1) as u8)
                }
            }
            Err(err) => {
                let _ = writeln!(
                    std::io::stderr(),
                    "folio-mcp error: failed to launch {}: {err}",
                    sibling.display()
                );
                ExitCode::FAILURE
            }
        }
    }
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
        let dir = env::temp_dir().join(format!("folio-mcp-shim-test-{label}-{nanos}"));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn build_exec_args_prepends_flag_and_preserves_rest() {
        let input = vec![
            OsString::from("/Applications/Folio.app/Contents/MacOS/folio-mcp"),
            OsString::from("--json"),
            OsString::from("open"),
            OsString::from("/tmp/doc.md"),
        ];
        let out = build_exec_args(input);
        assert_eq!(
            out,
            vec![
                OsString::from("--folio-mcp"),
                OsString::from("--json"),
                OsString::from("open"),
                OsString::from("/tmp/doc.md"),
            ]
        );
    }

    #[test]
    fn resolve_sibling_finds_folio_and_fails_when_missing() {
        let dir = temp_dir("sibling");
        let shim = dir.join("folio-mcp");
        std::fs::write(&shim, b"").unwrap();
        assert!(resolve_sibling_folio(&shim).is_none());

        let folio = dir.join("folio");
        std::fs::write(&folio, b"").unwrap();
        let found = resolve_sibling_folio(&shim).unwrap();
        assert_eq!(found, std::fs::canonicalize(&folio).unwrap());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[test]
    fn resolve_sibling_follows_symlinked_shim() {
        let dir = temp_dir("symlink");
        let app_dir = dir.join("Folio.app/Contents/MacOS");
        let bin_dir = dir.join("bin");
        std::fs::create_dir_all(&app_dir).unwrap();
        std::fs::create_dir_all(&bin_dir).unwrap();

        let real_shim = app_dir.join("folio-mcp");
        let real_folio = app_dir.join("folio");
        let link = bin_dir.join("folio-mcp");
        std::fs::write(&real_shim, b"").unwrap();
        std::fs::write(&real_folio, b"").unwrap();
        std::os::unix::fs::symlink(&real_shim, &link).unwrap();

        let found = resolve_sibling_folio(&link).unwrap();
        assert_eq!(found, std::fs::canonicalize(&real_folio).unwrap());

        let _ = std::fs::remove_dir_all(&dir);
    }
}
