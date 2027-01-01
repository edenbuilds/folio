#[cfg(all(feature = "oss", feature = "mas"))]
compile_error!("Enable either `oss` or `mas`, never both.");

#[cfg(not(any(feature = "oss", feature = "mas")))]
compile_error!("Enable one distribution feature: `oss` or `mas`.");

mod byok;
#[cfg(all(debug_assertions, target_os = "macos"))]
mod capture;
mod commands;
mod mcp_connect;
mod migration;
mod state;
mod updater;

use crate::state::{AppState, SessionBackend};
use folio_core::image::mime_for_image_ext;
use folio_core::pdf::read_pdf_range;
use folio_core::security::MAX_IMAGE_BYTES;
use serde::Serialize;
use std::path::{Component, Path, PathBuf};
use std::time::{Duration, Instant};
use tauri::http::{header, Method, Response, StatusCode};
use tauri::{Emitter, Manager, RunEvent};

const WATCH_POLL_INTERVAL: Duration = Duration::from_millis(1200);
const WATCH_SELF_SAVE_IGNORE: Duration = Duration::from_millis(2500);

#[derive(Clone, Serialize)]
struct FileChangedPayload {
    doc_id: String,
    path: String,
}

#[cfg(target_os = "macos")]
fn build_macos_menu(app: &tauri::App) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{
        HELP_SUBMENU_ID, MenuBuilder, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder,
        WINDOW_SUBMENU_ID,
    };

    let action = |id: &str, title: &str, shortcut: &str| {
        let item = MenuItemBuilder::with_id(format!("folio-{id}"), title);
        if shortcut.is_empty() {
            item.build(app)
        } else {
            item.accelerator(shortcut).build(app)
        }
    };
    #[cfg_attr(not(feature = "oss"), allow(unused_mut))]
    let mut app_menu_builder = SubmenuBuilder::new(app, "Folio")
        .item(&action("about", "About Folio", "")?);
    #[cfg(feature = "oss")]
    {
        app_menu_builder = app_menu_builder
            .item(&action("check-updates", "Check for Updates...", "")?);
    }
    let app_menu = app_menu_builder
        .separator()
        .item(&action("settings", "Settings...", "Cmd+,")?)
        .separator()
        .hide_with_text("Hide Folio")
        .hide_others()
        .show_all()
        .separator()
        .item(&action("quit", "Quit Folio", "Cmd+Q")?)
        .build()?;

    // The predefined close_window item owns Cmd+W in AppKit. Keep both
    // close commands in Folio so the active editor can guard dirty tabs.
    let file_menu = SubmenuBuilder::new(app, "File")
        .item(&action("new-tab", "New Tab", "Cmd+T")?)
        .item(&action("open-file", "Open...", "Cmd+O")?)
        .item(&action("quick-switcher", "Quick Switcher...", "Cmd+P")?)
        .separator()
        .item(&action("save", "Save", "Cmd+S")?)
        .item(&action("save-as", "Save As...", "Cmd+Shift+S")?)
        .item(&action("export-as", "Export As...", "CmdOrCtrl+Shift+E")?)
        .item(&action("export-html", "Export HTML...", "")?)
        .item(&action("export-zip", "Export Open Files as ZIP...", "")?)
        .separator()
        .item(&action("esign-pdf", "E-Sign PDF...", "")?)
        .item(&action("redact-pdf", "Redact PDF...", "")?)
        .item(&action("inspect-pdf", "Inspect PDF Structure...", "")?)
        .separator()
        .item(&action("close-tab", "Close Tab", "Cmd+W")?)
        .item(&action("close-window", "Close Window", "Cmd+Shift+W")?)
        .separator()
        .item(&action("print", "Print...", "Cmd+Shift+P")?)
        .build()?;

    let edit_menu = SubmenuBuilder::new(app, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .item(&action("select-all", "Select All", "Cmd+A")?)
        .separator()
        .item(&action("find", "Find...", "Cmd+F")?)
        .item(&action("find-next", "Find Next", "Cmd+G")?)
        .item(&action("find-previous", "Find Previous", "")?)
        .item(&action("global-search", "Search in Folder...", "CmdOrCtrl+Shift+F")?)
        .separator()
        .item(&action("toggle-edit", "Toggle Edit Mode", "Cmd+E")?)
        .build()?;

    let responsive_menu = SubmenuBuilder::new(app, "Responsive Preview")
        .item(&action("preview-fit", "Fit", "Cmd+Alt+1")?)
        .item(&action("preview-desktop", "Desktop (1280px)", "Cmd+Alt+2")?)
        .item(&action("preview-tablet", "Tablet (820px)", "Cmd+Alt+3")?)
        .item(&action("preview-phone", "Phone (390px)", "Cmd+Alt+4")?)
        .item(&action("preview-custom", "Custom Width", "Cmd+Alt+5")?)
        .separator()
        .item(&action("preview-rotate", "Rotate Orientation", "Cmd+Alt+R")?)
        .build()?;

    let view_menu = SubmenuBuilder::new(app, "View")
        .item(&action("command-palette", "Command Palette...", "Cmd+K")?)
        .separator()
        .item(&action("toggle-sidebar", "Toggle Sidebar", "Cmd+Ctrl+S")?)
        .item(&action("toggle-inspector", "Toggle Right Inspector", "Cmd+Alt+0")?)
        .item(&action("toggle-split", "Toggle Split View", "Cmd+\\")?)
        .item(&action("toggle-canvas", "Workspace Canvas", "Cmd+Shift+G")?)
        .item(&action("toggle-focus", "Toggle Focus Mode", "Cmd+Alt+F")?)
        .item(&responsive_menu)
        .item(&action("file-info", "File Info", "Cmd+I")?)
        .item(&action("document-chat", "Chat with Documents...", "Cmd+Shift+J")?)
        .item(&action("document-tools", "Document Tools...", "Cmd+Shift+T")?)
        .separator()
        .item(&action("zoom-in", "Zoom In", "Cmd+=")?)
        .item(&action("zoom-out", "Zoom Out", "Cmd+-")?)
        .item(&action("actual-size", "Actual Size", "Cmd+0")?)
        .separator()
        .item(&action("appearance", "Toggle Appearance", "Cmd+Shift+D")?)
        .item(&action("shortcuts", "Keyboard Shortcuts", "Cmd+/")?)
        .build()?;

    let window_menu = SubmenuBuilder::with_id(app, WINDOW_SUBMENU_ID, "Window")
        .minimize()
        .item(&PredefinedMenuItem::zoom(app, Some("Zoom"))?)
        .separator()
        .item(&action("previous-tab", "Previous Tab", "Cmd+Shift+[")?)
        .item(&action("next-tab", "Next Tab", "Cmd+Shift+]")?)
        .build()?;

    let help_menu = SubmenuBuilder::with_id(app, HELP_SUBMENU_ID, "Help")
        .item(&action("help-shortcuts", "Keyboard Shortcuts", "")?)
        .item(&action("help-acknowledgements", "Acknowledgements", "")?)
        .build()?;

    MenuBuilder::new(app)
        .items(&[&app_menu, &file_menu, &edit_menu, &view_menu, &window_menu, &help_menu])
        .build()
}

fn percent_decode(input: &str) -> Option<String> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0usize;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if i + 2 >= bytes.len() {
                return None;
            }
            let hi = (bytes[i + 1] as char).to_digit(16)?;
            let lo = (bytes[i + 2] as char).to_digit(16)?;
            out.push(((hi << 4) | lo) as u8);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

fn mime_for_asset_path(path: &Path) -> &'static str {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    if let Some((mime, _)) = mime_for_image_ext(&ext) {
        return mime;
    }
    match ext.as_str() {
        "txt" | "md" => "text/plain; charset=utf-8",
        "json" => "application/json",
        "pdf" => "application/pdf",
        _ => "application/octet-stream",
    }
}

#[cfg(target_os = "macos")]
fn decode_lzma_macos(src: &[u8], max_out: usize) -> Option<Vec<u8>> {
    const COMPRESSION_LZMA: u32 = 0x306;
    #[link(name = "compression")]
    unsafe extern "C" {
        fn compression_decode_buffer(
            dst_buffer: *mut u8,
            dst_size: usize,
            src_buffer: *const u8,
            src_size: usize,
            scratch_buffer: *mut std::ffi::c_void,
            algorithm: u32,
        ) -> usize;
    }
    let mut dst = vec![0u8; max_out];
    // SAFETY: `dst` and `src` are valid contiguous buffers with accurate byte lengths;
    // `scratch_buffer` is documented as nullable in Apple's libcompression header.
    let written = unsafe {
        compression_decode_buffer(
            dst.as_mut_ptr(),
            dst.len(),
            src.as_ptr(),
            src.len(),
            std::ptr::null_mut(),
            COMPRESSION_LZMA,
        )
    };
    if written == 0 || written > max_out {
        return None;
    }
    dst.truncate(written);
    Some(dst)
}

#[cfg(not(target_os = "macos"))]
fn decode_lzma_macos(_src: &[u8], _max_out: usize) -> Option<Vec<u8>> {
    None
}

fn empty_response(status: StatusCode) -> Response<Vec<u8>> {
    Response::builder().status(status).body(Vec::new()).unwrap()
}

fn docstream_allow_origin(request: &tauri::http::Request<Vec<u8>>) -> &'static str {
    #[cfg(debug_assertions)]
    {
        if let Some(origin) = request.headers().get(header::ORIGIN).and_then(|v| v.to_str().ok()) {
            match origin {
                "http://localhost:1420" => return "http://localhost:1420",
                "http://127.0.0.1:1420" => return "http://127.0.0.1:1420",
                "tauri://localhost" => return "tauri://localhost",
                _ => {}
            }
        }
    }
    let _ = request;
    "tauri://localhost"
}

fn apply_docstream_cors(
    mut builder: tauri::http::response::Builder,
    allow_origin: &'static str,
    expose_range_headers: bool,
) -> tauri::http::response::Builder {
    builder = builder.header(header::ACCESS_CONTROL_ALLOW_ORIGIN, allow_origin);
    #[cfg(debug_assertions)]
    {
        builder = builder.header(header::VARY, "Origin");
    }
    if expose_range_headers {
        builder = builder.header(
            header::ACCESS_CONTROL_EXPOSE_HEADERS,
            "Content-Range, Accept-Ranges, Content-Length",
        );
    }
    builder
}

fn handle_docstream_request(app_handle: &tauri::AppHandle, request: &tauri::http::Request<Vec<u8>>) -> Response<Vec<u8>> {
    let allow_origin = docstream_allow_origin(request);

    if request.method() == Method::OPTIONS {
        return apply_docstream_cors(
            Response::builder()
                .status(StatusCode::NO_CONTENT)
                .header(header::ACCESS_CONTROL_ALLOW_METHODS, "GET, OPTIONS")
                .header(header::ACCESS_CONTROL_ALLOW_HEADERS, "Range, Content-Type"),
            allow_origin,
            true,
        )
        .body(Vec::new())
        .unwrap();
    }

    let uri_path = request.uri().path();
    let state = app_handle.state::<AppState>();

    // 1. PDF byte-range stream: docstream://localhost/pdf/{doc_id}
    if let Some(doc_id) = uri_path.strip_prefix("/pdf/") {
        let pdf_path: Option<PathBuf> = state
            .sessions
            .lock()
            .ok()
            .and_then(|map| match &map.get(doc_id)?.backend {
                SessionBackend::Pdf { path } => Some(path.clone()),
                _ => None,
            });
        let Some(path) = pdf_path else {
            return empty_response(StatusCode::NOT_FOUND);
        };
        let range_hdr = request
            .headers()
            .get(header::RANGE)
            .and_then(|v| v.to_str().ok());

        return match read_pdf_range(&path, range_hdr) {
            Ok((status, _total, content_range, bytes)) => {
                let mut resp = apply_docstream_cors(
                    Response::builder()
                        .status(status)
                        .header(header::CONTENT_TYPE, "application/pdf")
                        .header(header::ACCEPT_RANGES, "bytes")
                        .header(header::CONTENT_LENGTH, bytes.len().to_string()),
                    allow_origin,
                    true,
                );
                if !content_range.is_empty() {
                    resp = resp.header(header::CONTENT_RANGE, content_range);
                }
                resp.body(bytes).unwrap()
            }
            Err(_) => empty_response(StatusCode::INTERNAL_SERVER_ERROR),
        };
    }

    // 2. Image raw stream: docstream://localhost/image/{doc_id}
    if let Some(doc_id) = uri_path.strip_prefix("/image/") {
        let entry: Option<(PathBuf, String)> = state
            .sessions
            .lock()
            .ok()
            .and_then(|map| match &map.get(doc_id)?.backend {
                SessionBackend::Image { path, mime_type } => Some((path.clone(), mime_type.clone())),
                _ => None,
            });
        let Some((path, mime)) = entry else {
            return empty_response(StatusCode::NOT_FOUND);
        };
        let Ok(meta) = std::fs::metadata(&path) else {
            return empty_response(StatusCode::NOT_FOUND);
        };
        if !meta.is_file() || meta.len() > MAX_IMAGE_BYTES {
            return empty_response(StatusCode::FORBIDDEN);
        }
        let Ok(bytes) = std::fs::read(&path) else {
            return empty_response(StatusCode::INTERNAL_SERVER_ERROR);
        };
        return apply_docstream_cors(
            Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, mime)
                .header(header::CONTENT_LENGTH, bytes.len().to_string()),
            allow_origin,
            false,
        )
        .body(bytes)
        .unwrap();
    }

    // 3. Bundled OfficeKit XLSX WASM stored LZMA-compressed (.xz) in Contents/Resources
    // and decoded once on demand via Apple's public libcompression framework.
    if uri_path == "/wasm/duke_sheets_wasm_bg.wasm" {
        static WASM_CACHE: std::sync::OnceLock<Vec<u8>> = std::sync::OnceLock::new();
        let bytes = if let Some(cached) = WASM_CACHE.get() {
            cached.clone()
        } else {
            let Ok(path) = app_handle
                .path()
                .resolve("duke_sheets_wasm_bg.wasm.xz", tauri::path::BaseDirectory::Resource)
            else {
                return empty_response(StatusCode::NOT_FOUND);
            };
            let Ok(compressed) = std::fs::read(&path) else {
                return empty_response(StatusCode::NOT_FOUND);
            };
            let Some(decoded) = decode_lzma_macos(&compressed, 16 * 1024 * 1024) else {
                return empty_response(StatusCode::INTERNAL_SERVER_ERROR);
            };
            if !decoded.starts_with(b"\0asm") {
                return empty_response(StatusCode::INTERNAL_SERVER_ERROR);
            }
            let _ = WASM_CACHE.set(decoded.clone());
            decoded
        };
        return apply_docstream_cors(
            Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, "application/wasm")
                .header(header::CONTENT_LENGTH, bytes.len().to_string()),
            allow_origin,
            false,
        )
        .body(bytes)
        .unwrap();
    }

    // 3. Relative document asset stream: docstream://localhost/asset/{doc_id}/{rel_path}
    if let Some(rest) = uri_path.strip_prefix("/asset/") {
        let Some((doc_id, raw_rel)) = rest.split_once('/') else {
            return empty_response(StatusCode::BAD_REQUEST);
        };
        let Some(decoded_rel) = percent_decode(raw_rel) else {
            return empty_response(StatusCode::BAD_REQUEST);
        };
        if decoded_rel.is_empty()
            || decoded_rel.contains('\0')
            || decoded_rel.contains('\\')
        {
            return empty_response(StatusCode::FORBIDDEN);
        }
        let rel_path = Path::new(&decoded_rel);
        for comp in rel_path.components() {
            if matches!(
                comp,
                Component::ParentDir | Component::RootDir | Component::Prefix(_)
            ) {
                return empty_response(StatusCode::FORBIDDEN);
            }
        }

        let doc_path: Option<PathBuf> = state
            .sessions
            .lock()
            .ok()
            .and_then(|map| map.get(doc_id).map(|d| d.path.clone()));
        let Some(doc_path) = doc_path else {
            return empty_response(StatusCode::NOT_FOUND);
        };
        let Some(base_dir) = doc_path.parent().and_then(|p| std::fs::canonicalize(p).ok()) else {
            return empty_response(StatusCode::NOT_FOUND);
        };
        let candidate = base_dir.join(rel_path);
        let Ok(canonical_target) = std::fs::canonicalize(&candidate) else {
            return empty_response(StatusCode::NOT_FOUND);
        };
        // Strict containment check: resolved asset must stay inside open document's parent dir.
        if !canonical_target.starts_with(&base_dir) {
            return empty_response(StatusCode::FORBIDDEN);
        }
        let Ok(meta) = std::fs::metadata(&canonical_target) else {
            return empty_response(StatusCode::NOT_FOUND);
        };
        if !meta.is_file() || meta.len() > MAX_IMAGE_BYTES {
            return empty_response(StatusCode::FORBIDDEN);
        }
        let Ok(bytes) = std::fs::read(&canonical_target) else {
            return empty_response(StatusCode::INTERNAL_SERVER_ERROR);
        };
        let mime = mime_for_asset_path(&canonical_target);
        return apply_docstream_cors(
            Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, mime)
                .header(header::CONTENT_LENGTH, bytes.len().to_string()),
            allow_origin,
            false,
        )
        .body(bytes)
        .unwrap();
    }

    empty_response(StatusCode::NOT_FOUND)
}

fn spawn_file_watcher(app_handle: tauri::AppHandle) {
    let state = app_handle.state::<AppState>();
    let sessions = state.sessions.clone();
    let last_saved_at = state.last_saved_at.clone();

    std::thread::spawn(move || loop {
        std::thread::sleep(WATCH_POLL_INTERVAL);
        let snapshot: Vec<(String, PathBuf, Option<std::time::SystemTime>)> = sessions
            .lock()
            .ok()
            .map(|map| {
                map.iter()
                    .map(|(id, doc)| (id.clone(), doc.path.clone(), doc.last_mtime))
                    .collect()
            })
            .unwrap_or_default();

        if snapshot.is_empty() {
            continue;
        }

        let now = Instant::now();
        let mut updates: Vec<(String, PathBuf, std::time::SystemTime)> = Vec::new();
        for (doc_id, path, prev_mtime) in snapshot {
            let Ok(meta) = std::fs::metadata(&path) else {
                continue;
            };
            let Ok(cur_mtime) = meta.modified() else {
                continue;
            };
            if prev_mtime == Some(cur_mtime) {
                continue;
            }
            let recently_saved = last_saved_at
                .lock()
                .ok()
                .and_then(|m| m.get(&path).copied())
                .map(|t| now.duration_since(t) < WATCH_SELF_SAVE_IGNORE)
                .unwrap_or(false);
            if recently_saved {
                continue;
            }
            updates.push((doc_id, path, cur_mtime));
        }

        if updates.is_empty() {
            continue;
        }

        if let Ok(mut map) = sessions.lock() {
            for (doc_id, _path, cur_mtime) in &updates {
                if let Some(doc) = map.get_mut(doc_id) {
                    doc.last_mtime = Some(*cur_mtime);
                }
            }
        }
        for (doc_id, path, _) in updates {
            let _ = app_handle.emit(
                "folio://file-changed",
                FileChangedPayload {
                    doc_id,
                    path: path.to_string_lossy().into_owned(),
                },
            );
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let context = tauri::generate_context!();
    #[cfg_attr(not(feature = "oss"), allow(unused_mut))]
    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::default());

    // Without a configured feed, the plugin would deserialize null and abort startup.
    #[cfg(feature = "oss")]
    if context.config().plugins.0.contains_key("updater") {
        builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    }

    let builder = builder
        .register_uri_scheme_protocol("docstream", |ctx, request| {
            handle_docstream_request(ctx.app_handle(), &request)
        })
        .setup(|app| {
            #[cfg(all(target_os = "macos", feature = "oss"))]
            migration::run_startup_migration();

            #[cfg(target_os = "macos")]
            {
                let menu = build_macos_menu(app)?;
                app.set_menu(menu)?;
            }

            #[cfg(all(target_os = "macos", feature = "oss"))]
            {
                let in_capture = {
                    #[cfg(debug_assertions)]
                    {
                        capture::is_capture_mode()
                    }
                    #[cfg(not(debug_assertions))]
                    {
                        false
                    }
                };
                if !in_capture {
                    use window_vibrancy::{apply_vibrancy, NSVisualEffectMaterial};
                    if let Some(win) = app.get_webview_window("main") {
                        let _ = apply_vibrancy(&win, NSVisualEffectMaterial::Sidebar, None, None);
                    }
                }
            }

            #[cfg(all(debug_assertions, target_os = "macos"))]
            if capture::is_capture_mode() {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.set_size(tauri::Size::Logical(tauri::LogicalSize::new(1440.0, 900.0)));
                    let _ = win.center();
                }
            }

            let state = app.state::<AppState>();
            for arg in std::env::args_os().skip(1) {
                let path = PathBuf::from(arg);
                if path.exists() {
                    state.push_pending(path);
                }
            }

            spawn_file_watcher(app.handle().clone());
            Ok(())
        })
        .on_menu_event(|app_handle, event| {
            if let Some(action) = event.id().as_ref().strip_prefix("folio-") {
                match action {
                    "close-tab" => {
                        let _ = app_handle.emit_to("main", "close-tab", ());
                    }
                    "export-as" => {
                        let _ = app_handle.emit_to("main", "menu:export", ());
                    }
                    "global-search" => {
                        let _ = app_handle.emit_to("main", "menu:global-search", ());
                    }
                    "command-palette" => {
                        let _ = app_handle.emit_to("main", "menu:command-palette", ());
                    }
                    _ => {
                        let _ = app_handle.emit_to("main", "folio://menu", action);
                    }
                }
            }
        });
    #[cfg(all(debug_assertions, target_os = "macos"))]
    let builder = builder.invoke_handler(tauri::generate_handler![
        commands::uses_native_vibrancy,
        commands::get_samples_dir,
        commands::list_sample_files,
        commands::open_sample_file,
        updater::updater_available,
        updater::check_for_updates,
        updater::install_update,
        commands::drain_pending_opens,
        commands::open_document,
        commands::get_metadata,
        commands::read_sheet_page,
        commands::close_document,
        commands::export_html,
        commands::export_document_as,
        commands::search_open_documents,
        commands::search_folder,
        commands::save_json,
        commands::import_json_table,
        commands::save_markdown,
        commands::save_docx,
        commands::save_tabular,
        commands::save_pptx,
        commands::save_pdf_bytes,
        commands::save_xlsx_bytes,
        commands::save_image_bytes,
        commands::read_pdf_bytes,
        commands::read_xlsx_bytes,
        commands::inspect_pdf,
        commands::csv_to_xlsx,
        commands::detect_pandoc,
        commands::convert_with_pandoc,
        commands::read_binary_file,
        commands::write_binary_file,
        commands::get_file_info,
        commands::reveal_in_finder,
        commands::open_zip_archive,
        commands::extract_zip_entry_to_temp,
        commands::extract_zip_all,
        commands::export_files_to_zip,
        byok::byok_available,
        commands::chat_keychain_set,
        commands::chat_keychain_status,
        commands::chat_keychain_delete,
        commands::esign_keychain_set,
        commands::esign_keychain_get,
        commands::esign_keychain_delete,
        mcp_connect::detect_mcp_clients,
        mcp_connect::detect_stale_mcp_entries,
        mcp_connect::update_stale_mcp_entries,
        mcp_connect::preview_mcp_config_merge,
        mcp_connect::connect_mcp_client,
        mcp_connect::disconnect_mcp_client,
        mcp_connect::install_folio_cli,
        mcp_connect::install_folio_skills,
        byok::detect_ollama,
        byok::chat_with_endpoint,
        capture::is_capture_mode,
        capture::is_capture_round3,
        capture::is_capture_round4,
        capture::capture_log,
        capture::capture_sleep,
        capture::resize_capture_window,
        capture::capture_window_snapshot,
        capture::capture_open_file,
        capture::capture_home_dir,
        capture::exit_capture_app,
    ]);

    #[cfg(not(all(debug_assertions, target_os = "macos")))]
    let builder = builder.invoke_handler(tauri::generate_handler![
        commands::uses_native_vibrancy,
        commands::get_samples_dir,
        commands::list_sample_files,
        commands::open_sample_file,
        updater::updater_available,
        updater::check_for_updates,
        updater::install_update,
        commands::drain_pending_opens,
        commands::open_document,
        commands::get_metadata,
        commands::read_sheet_page,
        commands::close_document,
        commands::export_html,
        commands::export_document_as,
        commands::search_open_documents,
        commands::search_folder,
        commands::save_json,
        commands::import_json_table,
        commands::save_markdown,
        commands::save_docx,
        commands::save_tabular,
        commands::save_pptx,
        commands::save_pdf_bytes,
        commands::save_xlsx_bytes,
        commands::save_image_bytes,
        commands::read_pdf_bytes,
        commands::read_xlsx_bytes,
        commands::inspect_pdf,
        commands::csv_to_xlsx,
        commands::detect_pandoc,
        commands::convert_with_pandoc,
        commands::read_binary_file,
        commands::write_binary_file,
        commands::get_file_info,
        commands::reveal_in_finder,
        commands::open_zip_archive,
        commands::extract_zip_entry_to_temp,
        commands::extract_zip_all,
        commands::export_files_to_zip,
        byok::byok_available,
        commands::chat_keychain_set,
        commands::chat_keychain_status,
        commands::chat_keychain_delete,
        commands::esign_keychain_set,
        commands::esign_keychain_get,
        commands::esign_keychain_delete,
        mcp_connect::detect_mcp_clients,
        mcp_connect::detect_stale_mcp_entries,
        mcp_connect::update_stale_mcp_entries,
        mcp_connect::preview_mcp_config_merge,
        mcp_connect::connect_mcp_client,
        mcp_connect::disconnect_mcp_client,
        mcp_connect::install_folio_cli,
        mcp_connect::install_folio_skills,
        byok::detect_ollama,
        byok::chat_with_endpoint,
    ]);

    let app = builder
        .build(context)
        .expect("failed to build Folio Tauri application");

    app.run(|app_handle, event| {
        #[cfg(target_os = "macos")]
        if let RunEvent::Opened { urls } = event {
            let paths: Vec<PathBuf> = urls
                .into_iter()
                .filter_map(|u| u.to_file_path().ok())
                .collect();
            if paths.is_empty() {
                return;
            }
            let state = app_handle.state::<AppState>();
            for p in &paths {
                state.push_pending(p.clone());
            }
            let payload: Vec<String> = paths
                .iter()
                .map(|p| p.to_string_lossy().into_owned())
                .collect();
            let _ = app_handle.emit("documents-opened", payload);
        }
    });
}
