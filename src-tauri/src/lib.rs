#[cfg(all(feature = "oss", feature = "mas"))]
compile_error!("Enable either `oss` or `mas`, never both.");

#[cfg(not(any(feature = "oss", feature = "mas")))]
compile_error!("Enable one distribution feature: `oss` or `mas`.");

mod byok;
mod commands;
mod state;

use crate::state::{AppState, SessionBackend};
use folio_core::pdf::read_pdf_range;
use std::path::PathBuf;
use tauri::http::{header, Response, StatusCode};
use tauri::{Emitter, Manager, RunEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg_attr(not(feature = "oss"), allow(unused_mut))]
    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::default());

    #[cfg(feature = "oss")]
    {
        builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    }

    let app = builder
        .register_uri_scheme_protocol("docstream", |ctx, request| {
            let uri_path = request.uri().path();
            let Some(doc_id) = uri_path.strip_prefix("/pdf/") else {
                return Response::builder()
                    .status(StatusCode::NOT_FOUND)
                    .body(Vec::new())
                    .unwrap();
            };

            let app_handle = ctx.app_handle();
            let state = app_handle.state::<AppState>();
            let pdf_path: Option<PathBuf> = state
                .sessions
                .lock()
                .ok()
                .and_then(|map| match &map.get(doc_id)?.backend {
                    SessionBackend::Pdf { path } => Some(path.clone()),
                    _ => None,
                });

            let Some(path) = pdf_path else {
                return Response::builder()
                    .status(StatusCode::NOT_FOUND)
                    .body(Vec::new())
                    .unwrap();
            };

            let range_hdr = request
                .headers()
                .get(header::RANGE)
                .and_then(|v| v.to_str().ok());

            match read_pdf_range(&path, range_hdr) {
                Ok((status, _total, content_range, bytes)) => {
                    let mut resp = Response::builder()
                        .status(status)
                        .header(header::CONTENT_TYPE, "application/pdf")
                        .header(header::ACCEPT_RANGES, "bytes")
                        .header(header::CONTENT_LENGTH, bytes.len().to_string())
                        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "tauri://localhost");
                    if !content_range.is_empty() {
                        resp = resp.header(header::CONTENT_RANGE, content_range);
                    }
                    resp.body(bytes).unwrap()
                }
                Err(_) => Response::builder()
                    .status(StatusCode::INTERNAL_SERVER_ERROR)
                    .body(Vec::new())
                    .unwrap(),
            }
        })
        .setup(|app| {
            #[cfg(all(target_os = "macos", feature = "oss"))]
            {
                use window_vibrancy::{apply_vibrancy, NSVisualEffectMaterial};
                if let Some(win) = app.get_webview_window("main") {
                    let _ = apply_vibrancy(&win, NSVisualEffectMaterial::Sidebar, None, None);
                }
            }

            let state = app.state::<AppState>();
            for arg in std::env::args_os().skip(1) {
                let path = PathBuf::from(arg);
                if path.exists() {
                    state.push_pending(path);
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::uses_native_vibrancy,
            commands::drain_pending_opens,
            commands::open_document,
            commands::get_metadata,
            commands::read_sheet_page,
            commands::close_document,
            byok::byok_available,
            byok::byok_set_key,
            byok::byok_has_key,
            byok::byok_delete_key,
            byok::byok_complete,
        ])
        .build(tauri::generate_context!())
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
