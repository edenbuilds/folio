use block2::RcBlock;
use objc2::MainThreadMarker;
use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSImage};
use objc2_foundation::{NSDictionary, NSError, NSNumber, NSString};
use objc2_web_kit::{WKSnapshotConfiguration, WKWebView};
use std::path::PathBuf;
use std::sync::mpsc;
use std::time::Duration;
use tauri::{AppHandle, Emitter, LogicalSize, Manager, Size};

#[tauri::command]
pub fn is_capture_mode() -> bool {
    let enabled = std::env::var("FOLIO_CAPTURE_SHOTS").is_ok();
    if enabled {
        eprintln!("[capture-rs] is_capture_mode -> true");
    }
    enabled
}

#[tauri::command]
pub fn is_capture_round3() -> bool {
    let enabled = matches!(
        std::env::var("FOLIO_CAPTURE_ROUND3").as_deref(),
        Ok("1") | Ok("true")
    );
    if enabled {
        eprintln!("[capture-rs] is_capture_round3 -> true");
    }
    enabled
}

#[tauri::command]
pub fn is_capture_round4() -> bool {
    let enabled = matches!(
        std::env::var("FOLIO_CAPTURE_ROUND4").as_deref(),
        Ok("1") | Ok("true")
    );
    if enabled {
        eprintln!("[capture-rs] is_capture_round4 -> true");
    }
    enabled
}

#[tauri::command]
pub fn capture_log(message: String) {
    eprintln!("[capture-ui] {message}");
}

#[tauri::command]
pub async fn capture_sleep(ms: u64) {
    let _ = tauri::async_runtime::spawn_blocking(move || {
        std::thread::sleep(Duration::from_millis(ms));
    })
    .await;
}

#[tauri::command]
pub async fn resize_capture_window(app: AppHandle, width: f64, height: f64) -> Result<(), String> {
    eprintln!("[capture-rs] resize_capture_window {width}x{height}");
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;
    let current = win.inner_size().ok().map(|s| {
        let scale = win.scale_factor().unwrap_or(2.0);
        (s.width as f64 / scale, s.height as f64 / scale)
    });
    eprintln!("[capture-rs] current logical size: {current:?}");
    if let Some((cw, ch)) = current {
        if (cw - width).abs() < 2.0 && (ch - height).abs() < 2.0 {
            eprintln!("[capture-rs] already at target size");
            return Ok(());
        }
    }
    let (tx, rx) = mpsc::channel::<Result<(), String>>();
    let win_clone = win.clone();
    app.run_on_main_thread(move || {
        let _ = win_clone.set_decorations(false);
        let _ = win_clone.set_always_on_top(true);
        let _ = win_clone.set_position(tauri::Position::Logical(tauri::LogicalPosition::new(0.0, 0.0)));
        let res = win_clone
            .set_size(Size::Logical(LogicalSize::new(width, height)))
            .map_err(|e| format!("Failed to resize window: {e}"));
        let _ = win_clone.show();
        let _ = win_clone.set_focus();
        let after = win_clone.inner_size().ok().map(|s| {
            let scale = win_clone.scale_factor().unwrap_or(2.0);
            (s.width, s.height, scale, s.width as f64 / scale, s.height as f64 / scale)
        });
        eprintln!("[capture-rs] after resize inner_size: {after:?}");
        let _ = tx.send(res);
    })
    .map_err(|e| format!("Failed to schedule resize on main thread: {e}"))?;
    tauri::async_runtime::spawn_blocking(move || {
        rx.recv_timeout(Duration::from_secs(10))
            .map_err(|e| format!("Resize timed out: {e}"))?
    })
    .await
    .map_err(|e| format!("Resize join error: {e}"))?
}

#[tauri::command]
pub fn exit_capture_app(app: AppHandle, code: i32) {
    app.exit(code);
}

#[tauri::command]
pub fn capture_open_file(app: AppHandle, path: String) -> Result<(), String> {
    if !is_capture_mode() {
        return Err("Capture mode is disabled".to_string());
    }
    app.emit_to("main", "folio://open-file", path)
        .map_err(|e| format!("Failed to emit open-file event: {e}"))
}

#[tauri::command]
pub fn capture_home_dir() -> Result<String, String> {
    eprintln!("[capture-rs] capture_home_dir called");
    let res = std::env::var("HOME").map_err(|e| format!("HOME not set: {e}"));
    eprintln!("[capture-rs] capture_home_dir -> {res:?}");
    res
}

#[tauri::command]
pub async fn capture_window_snapshot(app: AppHandle, output_path: String) -> Result<String, String> {
    if !is_capture_mode() {
        return Err("Capture mode is disabled (set FOLIO_CAPTURE_SHOTS=1)".to_string());
    }

    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;

    let raw_path = PathBuf::from(&output_path);
    let target_path = if raw_path.is_absolute() {
        raw_path
    } else {
        let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        manifest_dir
            .parent()
            .unwrap_or(&manifest_dir)
            .join(raw_path)
    };
    if let Some(parent) = target_path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create output directory: {e}"))?;
    }

    eprintln!("[capture-rs] snapshot requested -> {}", target_path.display());
    let (tx, rx) = mpsc::channel::<Result<String, String>>();
    let path_for_cb = target_path.clone();

    win.with_webview(move |webview| {
        let Some(mtm) = MainThreadMarker::new() else {
            let _ = tx.send(Err("Snapshot callback did not run on main thread".to_string()));
            return;
        };

        let wk_ptr = webview.inner().cast::<WKWebView>();
        if wk_ptr.is_null() {
            let _ = tx.send(Err("WKWebView pointer was null".to_string()));
            return;
        }

        let wk_webview: &WKWebView = unsafe { &*wk_ptr };
        let bounds = wk_webview.bounds();
        eprintln!("[capture-rs] wk_webview bounds: {}x{}", bounds.size.width, bounds.size.height);
        let config = unsafe { WKSnapshotConfiguration::new(mtm) };
        let snapshot_width = if bounds.size.width > 1.0 {
            bounds.size.width
        } else {
            1440.0
        };
        unsafe {
            config.setAfterScreenUpdates(true);
            // Set snapshotWidth in points to match current WKWebView width at native 2x Retina backing scale.
            config.setSnapshotWidth(Some(&NSNumber::new_f64(snapshot_width)));
        }

        let tx_cb = tx.clone();
        let out_cb = path_for_cb.clone();
        let handler = RcBlock::new(move |image_ptr: *mut NSImage, error_ptr: *mut NSError| {
            if !error_ptr.is_null() {
                let err = unsafe { &*error_ptr };
                let desc = err.localizedDescription().to_string();
                let _ = tx_cb.send(Err(format!("WKWebView snapshot failed: {desc}")));
                return;
            }
            if image_ptr.is_null() {
                let _ = tx_cb.send(Err("WKWebView snapshot returned null NSImage".to_string()));
                return;
            }

            let image = unsafe { &*image_ptr };
            let Some(tiff_data) = image.TIFFRepresentation() else {
                let _ = tx_cb.send(Err("Failed to extract TIFFRepresentation from NSImage".to_string()));
                return;
            };
            let Some(bitmap_rep) = NSBitmapImageRep::imageRepWithData(&tiff_data) else {
                let _ = tx_cb.send(Err("Failed to create NSBitmapImageRep from snapshot".to_string()));
                return;
            };

            let w = bitmap_rep.pixelsWide();
            let h = bitmap_rep.pixelsHigh();

            let props: objc2::rc::Retained<NSDictionary<NSString, objc2::runtime::AnyObject>> =
                NSDictionary::new();
            let Some(png_data) = (unsafe {
                bitmap_rep.representationUsingType_properties(NSBitmapImageFileType::PNG, &props)
            }) else {
                let _ = tx_cb.send(Err("Failed to encode snapshot as PNG".to_string()));
                return;
            };

            let bytes = unsafe { png_data.as_bytes_unchecked() };
            match std::fs::write(&out_cb, bytes) {
                Ok(()) => {
                    let msg = format!("{} ({}x{}, {} bytes)", out_cb.display(), w, h, bytes.len());
                    let _ = tx_cb.send(Ok(msg));
                }
                Err(e) => {
                    let _ = tx_cb.send(Err(format!("Failed to write PNG {}: {e}", out_cb.display())));
                }
            }
        });

        unsafe {
            wk_webview.takeSnapshotWithConfiguration_completionHandler(Some(&config), &handler);
        }
    })
    .map_err(|e| format!("Failed to access WKWebView: {e}"))?;

    tauri::async_runtime::spawn_blocking(move || {
        rx.recv_timeout(Duration::from_secs(30))
            .map_err(|e| format!("Timed out waiting for WKWebView snapshot: {e}"))?
    })
    .await
    .map_err(|e| format!("Snapshot join error: {e}"))?
}
