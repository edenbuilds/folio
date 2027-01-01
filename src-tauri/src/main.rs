#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::ffi::OsString;
use std::path::Path;
use std::process::ExitCode;

fn mcp_invocation_args<I: IntoIterator<Item = OsString>>(args: I) -> Option<Vec<String>> {
    let mut iter = args.into_iter();
    let argv0 = iter.next()?;
    let is_mcp_argv0 = Path::new(&argv0)
        .file_name()
        .is_some_and(|name| name == "folio-mcp");
    let rest: Vec<OsString> = iter.collect();
    if rest.first().is_some_and(|arg| arg == "--folio-mcp") {
        return Some(
            rest.into_iter()
                .skip(1)
                .map(|arg| arg.to_string_lossy().into_owned())
                .collect(),
        );
    }
    if is_mcp_argv0 {
        return Some(
            rest.into_iter()
                .map(|arg| arg.to_string_lossy().into_owned())
                .collect(),
        );
    }
    None
}

fn main() -> ExitCode {
    if let Some(mcp_args) = mcp_invocation_args(std::env::args_os()) {
        return folio_mcp::run_cli_with_args(&mcp_args);
    }
    folio_lib::run();
    ExitCode::SUCCESS
}

#[cfg(test)]
mod tests {
    use super::*;

    fn os_args(items: &[&str]) -> Vec<OsString> {
        items.iter().map(OsString::from).collect()
    }

    #[test]
    fn dispatches_on_flag_and_strips_it() {
        let args = mcp_invocation_args(os_args(&[
            "/Applications/Folio.app/Contents/MacOS/folio",
            "--folio-mcp",
            "--json",
            "open",
            "/tmp/a.md",
        ]))
        .unwrap();
        assert_eq!(args, vec!["--json", "open", "/tmp/a.md"]);
    }

    #[test]
    fn dispatches_on_folio_mcp_argv0_basename() {
        let args = mcp_invocation_args(os_args(&[
            "/Applications/Folio.app/Contents/MacOS/folio-mcp",
            "--json",
            "summary",
            "/tmp/a.md",
        ]))
        .unwrap();
        assert_eq!(args, vec!["--json", "summary", "/tmp/a.md"]);
    }

    #[test]
    fn dispatches_on_folio_mcp_argv0_and_strips_optional_flag() {
        let args = mcp_invocation_args(os_args(&["folio-mcp", "--folio-mcp"])).unwrap();
        assert!(args.is_empty());
    }

    #[test]
    fn launches_gui_for_normal_folio_invocation() {
        assert!(mcp_invocation_args(os_args(&["/Applications/Folio.app/Contents/MacOS/folio"])).is_none());
        assert!(mcp_invocation_args(os_args(&[
            "/Applications/Folio.app/Contents/MacOS/folio",
            "/tmp/readme.md"
        ]))
        .is_none());
    }
}
