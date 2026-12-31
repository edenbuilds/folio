use crate::state::{AppState, SessionBackend, SessionDocument};
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use folio_core::security::{validate_input_file, MAX_PDF_BYTES};
use folio_core::{
    detect_doc_kind, docx, image, markdown, pdf, pptx, tabular, CellEdit, DocKind,
    DocumentMetadata, InitialContent, OpenDocumentResponse, PptxSlideEdit, Result, SheetPage,
    ViewerError,
};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::State;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveResponse {
    pub saved_path: String,
    pub backup_path: Option<String>,
    pub bytes_written: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SampleFileInfo {
    pub name: String,
    pub path: String,
    pub kind: DocKind,
    pub size_bytes: u64,
}

#[tauri::command]
pub fn uses_native_vibrancy() -> bool {
    cfg!(all(target_os = "macos", feature = "oss"))
}

fn sample_dir_candidates(home: &Path) -> Vec<PathBuf> {
    let mut out = vec![home.join("Documents").join("folio-samples")];
    let home_str = home.to_string_lossy();
    if let Some(idx) = home_str.find("/Library/Containers/") {
        let real_home = PathBuf::from(&home_str[..idx]);
        let real_samples = real_home.join("Documents").join("folio-samples");
        if real_samples != out[0] {
            out.push(real_samples);
        }
    }
    out
}

/// Returns the resolved path to `~/Documents/folio-samples` when available,
/// suitable for passing as `defaultPath` to the native Open dialog.
#[tauri::command]
pub fn get_samples_dir() -> Option<String> {
    let home = std::env::var_os("HOME").map(PathBuf::from)?;
    for dir in sample_dir_candidates(&home) {
        match std::fs::metadata(&dir) {
            Ok(meta) if meta.is_dir() => return Some(dir.to_string_lossy().into_owned()),
            // Inside App Sandbox, stat() on ~/Documents returns PermissionDenied;
            // NSOpenPanel runs out-of-process via Powerbox and can still navigate there.
            Err(e) if e.kind() == std::io::ErrorKind::PermissionDenied => {
                return Some(dir.to_string_lossy().into_owned());
            }
            _ => continue,
        }
    }
    None
}

/// Lists supported document files inside `~/Documents/folio-samples` for the Welcome screen.
#[tauri::command]
pub fn list_sample_files() -> Vec<SampleFileInfo> {
    let Some(home) = std::env::var_os("HOME").map(PathBuf::from) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for dir in sample_dir_candidates(&home) {
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            if !meta.is_file() {
                continue;
            }
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') {
                continue;
            }
            let Ok(kind) = detect_doc_kind(&path) else {
                continue;
            };
            out.push(SampleFileInfo {
                name,
                path: path.to_string_lossy().into_owned(),
                kind,
                size_bytes: meta.len(),
            });
        }
        if !out.is_empty() {
            break;
        }
    }
    out.sort_by(|a, b| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()));
    out
}

#[tauri::command]
pub fn drain_pending_opens(state: State<'_, AppState>) -> Vec<String> {
    state
        .drain_pending()
        .into_iter()
        .map(|p| p.to_string_lossy().into_owned())
        .collect()
}

#[tauri::command]
pub async fn open_document(
    path: String,
    state: State<'_, AppState>,
) -> Result<OpenDocumentResponse> {
    let input = PathBuf::from(&path);
    let canonical = validate_input_file(&input)?;
    let meta_fs = std::fs::metadata(&canonical)?;
    let size_bytes = meta_fs.len();
    let last_mtime = meta_fs.modified().ok();
    let file_name = canonical
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("Untitled")
        .to_string();
    let kind = detect_doc_kind(&canonical)?;
    let doc_id = Uuid::new_v4().to_string();

    let parsed_path = canonical.clone();
    let id_for_doc = doc_id.clone();
    let (metadata, initial, backend) = tauri::async_runtime::spawn_blocking(move || -> Result<_> {
        match kind {
            DocKind::Markdown => {
                let md = markdown::parse_markdown_file_with_doc_id(&parsed_path, Some(&id_for_doc))?;
                let meta = DocumentMetadata {
                    doc_id: id_for_doc,
                    file_name,
                    size_bytes,
                    kind,
                    sheets: vec![],
                    headings: md.headings.clone(),
                    has_media: false,
                };
                Ok((
                    meta,
                    InitialContent::Markdown {
                        html: md.html,
                        raw_markdown: md.raw_markdown,
                        headings: md.headings,
                    },
                    SessionBackend::Static,
                ))
            }
            DocKind::Docx => {
                let doc = docx::parse_docx_file(&parsed_path)?;
                let meta = DocumentMetadata {
                    doc_id: id_for_doc,
                    file_name,
                    size_bytes,
                    kind,
                    sheets: vec![],
                    headings: doc.headings.clone(),
                    has_media: doc.has_media,
                };
                Ok((
                    meta,
                    InitialContent::Docx {
                        html: doc.html,
                        headings: doc.headings,
                    },
                    SessionBackend::Static,
                ))
            }
            DocKind::Csv | DocKind::Tsv => {
                let delim = if kind == DocKind::Tsv { b'\t' } else { b',' };
                let idx = tabular::CsvIndex::build(&parsed_path, delim)?;
                let sheets = vec![idx.sheet_info()];
                let meta = DocumentMetadata {
                    doc_id: id_for_doc,
                    file_name,
                    size_bytes,
                    kind,
                    sheets: sheets.clone(),
                    headings: vec![],
                    has_media: false,
                };
                Ok((
                    meta,
                    InitialContent::Tabular { sheets },
                    SessionBackend::Csv(idx),
                ))
            }
            DocKind::Spreadsheet => {
                let wb = tabular::WorkbookState::open(&parsed_path)?;
                let sheets = wb.sheets.clone();
                let meta = DocumentMetadata {
                    doc_id: id_for_doc,
                    file_name,
                    size_bytes,
                    kind,
                    sheets: sheets.clone(),
                    headings: vec![],
                    has_media: false,
                };
                Ok((
                    meta,
                    InitialContent::Tabular { sheets },
                    SessionBackend::Workbook(wb),
                ))
            }
            DocKind::Pdf => {
                let total = pdf::validate_pdf_size(&parsed_path)?;
                let stream_url = format!("docstream://localhost/pdf/{id_for_doc}");
                let meta = DocumentMetadata {
                    doc_id: id_for_doc,
                    file_name,
                    size_bytes: total,
                    kind,
                    sheets: vec![],
                    headings: vec![],
                    has_media: false,
                };
                Ok((
                    meta,
                    InitialContent::Pdf {
                        stream_url,
                        size_bytes: total,
                    },
                    SessionBackend::Pdf { path: parsed_path },
                ))
            }
            DocKind::Pptx => {
                let deck = pptx::parse_pptx_file(&parsed_path)?;
                let meta = DocumentMetadata {
                    doc_id: id_for_doc,
                    file_name,
                    size_bytes,
                    kind,
                    sheets: vec![],
                    headings: vec![],
                    has_media: deck.has_media,
                };
                Ok((
                    meta,
                    InitialContent::Pptx {
                        slides: deck.slides,
                        aspect_ratio: deck.aspect_ratio,
                    },
                    SessionBackend::Static,
                ))
            }
            DocKind::Image => {
                let info = image::inspect_image_file(&parsed_path)?;
                let stream_url = format!("docstream://localhost/image/{id_for_doc}");
                let meta = DocumentMetadata {
                    doc_id: id_for_doc,
                    file_name,
                    size_bytes: info.size_bytes,
                    kind,
                    sheets: vec![],
                    headings: vec![],
                    has_media: true,
                };
                Ok((
                    meta,
                    InitialContent::Image {
                        stream_url,
                        mime_type: info.mime_type.clone(),
                        width: info.width,
                        height: info.height,
                        format_label: info.format_label,
                    },
                    SessionBackend::Image {
                        path: parsed_path,
                        mime_type: info.mime_type,
                    },
                ))
            }
        }
    })
    .await
    .map_err(|e| ViewerError::Parse(format!("Worker panicked: {e}")))??;

    let mut sessions = state
        .sessions
        .lock()
        .map_err(|_| ViewerError::Parse("State lock poisoned".into()))?;
    sessions.insert(
        doc_id,
        SessionDocument {
            path: canonical,
            metadata: metadata.clone(),
            backend,
            last_mtime,
        },
    );

    Ok(OpenDocumentResponse { metadata, initial })
}

#[tauri::command]
pub fn get_metadata(doc_id: String, state: State<'_, AppState>) -> Result<DocumentMetadata> {
    let sessions = state
        .sessions
        .lock()
        .map_err(|_| ViewerError::Parse("State lock poisoned".into()))?;
    sessions
        .get(&doc_id)
        .map(|d| d.metadata.clone())
        .ok_or_else(|| ViewerError::NotFound(doc_id))
}

#[tauri::command]
pub async fn read_sheet_page(
    doc_id: String,
    sheet_index: usize,
    offset: usize,
    limit: usize,
    filter: Option<String>,
    state: State<'_, AppState>,
) -> Result<SheetPage> {
    let mut sessions = state
        .sessions
        .lock()
        .map_err(|_| ViewerError::Parse("State lock poisoned".into()))?;
    let doc = sessions
        .get_mut(&doc_id)
        .ok_or_else(|| ViewerError::NotFound(doc_id))?;

    match &mut doc.backend {
        SessionBackend::Csv(idx) => idx.read_page(offset, limit, filter.as_deref()),
        SessionBackend::Workbook(wb) => {
            let page = wb.read_page(sheet_index, offset, limit, filter.as_deref())?;
            doc.metadata.sheets = wb.sheets.clone();
            Ok(page)
        }
        _ => Err(ViewerError::Parse("Document is not tabular".into())),
    }
}

#[tauri::command]
pub fn close_document(doc_id: String, state: State<'_, AppState>) -> Result<()> {
    let mut sessions = state
        .sessions
        .lock()
        .map_err(|_| ViewerError::Parse("State lock poisoned".into()))?;
    sessions.remove(&doc_id);
    Ok(())
}

#[cfg(target_os = "macos")]
fn mac_directory(
    directory: objc2_foundation::NSSearchPathDirectory,
    destination: Option<&Path>,
) -> Result<PathBuf> {
    use objc2_foundation::{NSFileManager, NSSearchPathDomainMask, NSURL};

    let url = destination
        .map(|path| {
            NSURL::from_file_path(path)
                .ok_or_else(|| ViewerError::Parse("Invalid destination path".into()))
        })
        .transpose()?;
    NSFileManager::defaultManager()
        .URLForDirectory_inDomain_appropriateForURL_create_error(
            directory,
            NSSearchPathDomainMask::UserDomainMask,
            url.as_deref(),
            true,
        )
        .map_err(|err| std::io::Error::other(err.to_string()))?
        .to_file_path()
        .ok_or_else(|| ViewerError::Parse("Invalid save directory".into()))
}

/// The sandbox grants access to the selected file, not its siblings. Stage on
/// the destination volume and keep first-save backups in Application Support.
pub fn atomic_save_with_backup<F>(
    source_path: Option<&Path>,
    dest_path: &Path,
    is_first_save: bool,
    write_fn: F,
) -> Result<SaveResponse>
where
    F: FnOnce(&Path) -> Result<()>,
{
    #[cfg(target_os = "macos")]
    use objc2_foundation::NSSearchPathDirectory;

    #[cfg(not(target_os = "macos"))]
    let parent = dest_path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .ok_or_else(|| ViewerError::Parse("Destination path has no parent directory.".into()))?;
    #[cfg(not(target_os = "macos"))]
    std::fs::create_dir_all(parent)?;

    let mut backup_path: Option<String> = None;
    let saving_in_place = source_path
        .map(|src| src == dest_path)
        .unwrap_or(false);

    if saving_in_place && is_first_save && let Some(src) = source_path {
        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let stem = src
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("document");
        let ext = src.extension().and_then(|e| e.to_str()).unwrap_or("bak");
        let backup_name = format!("{stem}.orig.{ts}.{ext}");

        #[cfg(all(target_os = "macos", not(test)))]
        let backup_dir = mac_directory(NSSearchPathDirectory::ApplicationSupportDirectory, None)?
            .join("Folio")
            .join(".folio-backups");
        // Keep unit test artifacts in the fixture, outside real user backups.
        #[cfg(any(not(target_os = "macos"), test))]
        let backup_dir = src.parent().unwrap_or(Path::new(".")).join(".folio-backups");
        std::fs::create_dir_all(&backup_dir)?;
        let backup_target = backup_dir.join(backup_name);
        std::fs::copy(src, &backup_target)?;
        backup_path = Some(backup_target.to_string_lossy().into_owned());
    }

    let file_name = dest_path
        .file_name()
        .ok_or_else(|| ViewerError::Parse("Missing destination file name".into()))?;
    #[cfg(target_os = "macos")]
    let staging = mac_directory(NSSearchPathDirectory::ItemReplacementDirectory, Some(dest_path))?;
    #[cfg(target_os = "macos")]
    let tmp_path = staging.join(file_name);
    #[cfg(not(target_os = "macos"))]
    let tmp_path = parent.join(format!(
        ".folio-tmp-{}-{}",
        Uuid::new_v4(),
        file_name.to_string_lossy()
    ));

    let result = write_fn(&tmp_path).and_then(|()| {
        std::fs::rename(&tmp_path, dest_path)?;
        Ok(())
    });
    if result.is_err() {
        let _ = std::fs::remove_file(&tmp_path);
    }
    #[cfg(target_os = "macos")]
    let _ = std::fs::remove_dir(staging);
    result?;

    let bytes_written = std::fs::metadata(dest_path)?.len();
    Ok(SaveResponse {
        saved_path: dest_path.to_string_lossy().into_owned(),
        backup_path,
        bytes_written,
    })
}

fn resolve_source_and_dest(
    state: &AppState,
    doc_id: &str,
    save_as_path: Option<String>,
) -> Result<(PathBuf, PathBuf, DocKind, bool)> {
    let sessions = state
        .sessions
        .lock()
        .map_err(|_| ViewerError::Parse("State lock poisoned".into()))?;
    let doc = sessions
        .get(doc_id)
        .ok_or_else(|| ViewerError::NotFound(doc_id.to_string()))?;
    let source_path = doc.path.clone();
    let kind = doc.metadata.kind;
    drop(sessions);

    let dest_path = match save_as_path.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(p) => PathBuf::from(p),
        None => source_path.clone(),
    };

    let is_first_save = if dest_path == source_path {
        state
            .backed_up
            .lock()
            .map(|set| !set.contains(&source_path))
            .unwrap_or(false)
    } else {
        false
    };

    Ok((source_path, dest_path, kind, is_first_save))
}

fn finalize_save_state(state: &AppState, source_path: &Path, dest_path: &Path, resp: &SaveResponse) {
    if resp.backup_path.is_some()
        && let Ok(mut set) = state.backed_up.lock()
    {
        set.insert(source_path.to_path_buf());
    }
    let mtime = std::fs::metadata(dest_path).ok().and_then(|m| m.modified().ok());
    state.mark_saved(dest_path.to_path_buf(), mtime);
}

#[tauri::command]
pub async fn export_html(app: tauri::AppHandle, html: String) -> Result<Option<SaveResponse>> {
    use tauri_plugin_dialog::DialogExt;

    let Some(file) = app.dialog().file()
        .add_filter("HTML", &["html"])
        .set_file_name("Document.html")
        .blocking_save_file()
    else {
        return Ok(None);
    };
    let path = file.into_path().map_err(|err| ViewerError::Parse(err.to_string()))?;
    atomic_save_with_backup(None, &path, false, |tmp| {
        std::fs::write(tmp, html)?;
        Ok(())
    }).map(Some)
}

#[tauri::command]
pub async fn save_markdown(
    doc_id: String,
    markdown: String,
    save_as_path: Option<String>,
    state: State<'_, AppState>,
) -> Result<SaveResponse> {
    let (source_path, dest_path, _kind, is_first_save) =
        resolve_source_and_dest(&state, &doc_id, save_as_path)?;
    let resp = atomic_save_with_backup(Some(&source_path), &dest_path, is_first_save, |tmp| {
        std::fs::write(tmp, markdown.as_bytes())?;
        Ok(())
    })?;
    finalize_save_state(&state, &source_path, &dest_path, &resp);
    Ok(resp)
}

#[tauri::command]
pub async fn save_docx(
    doc_id: String,
    html: String,
    save_as_path: Option<String>,
    state: State<'_, AppState>,
) -> Result<SaveResponse> {
    let (source_path, dest_path, _kind, is_first_save) =
        resolve_source_and_dest(&state, &doc_id, save_as_path)?;
    let src_for_write = source_path.clone();
    let dest_for_write = dest_path.clone();
    let resp = tauri::async_runtime::spawn_blocking(move || {
        atomic_save_with_backup(Some(&src_for_write), &dest_for_write, is_first_save, |tmp| {
            docx::write_docx_from_html(Some(&src_for_write), tmp, &html)
        })
    })
    .await
    .map_err(|e| ViewerError::Parse(format!("Save worker panicked: {e}")))??;
    finalize_save_state(&state, &source_path, &dest_path, &resp);
    Ok(resp)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn save_tabular(
    doc_id: String,
    sheet_index: usize,
    edits: Vec<CellEdit>,
    full_rows_if_csv: Option<Vec<Vec<String>>>,
    added_sheets: Option<Vec<String>>,
    deleted_rows: Option<Vec<(usize, usize)>>,
    added_rows: Option<Vec<(usize, Vec<String>)>>,
    save_as_path: Option<String>,
    state: State<'_, AppState>,
) -> Result<SaveResponse> {
    let (source_path, dest_path, kind, is_first_save) =
        resolve_source_and_dest(&state, &doc_id, save_as_path)?;
    let src_for_write = source_path.clone();
    let dest_for_write = dest_path.clone();
    let resp = tauri::async_runtime::spawn_blocking(move || {
        atomic_save_with_backup(Some(&src_for_write), &dest_for_write, is_first_save, |tmp| {
            match kind {
                DocKind::Csv | DocKind::Tsv => {
                    let delim = if kind == DocKind::Tsv { b'\t' } else { b',' };
                    let rows = full_rows_if_csv.ok_or_else(|| {
                        ViewerError::Parse("CSV save requires full_rows_if_csv payload.".into())
                    })?;
                    tabular::save_csv_edits(tmp, delim, &rows)
                }
                DocKind::Spreadsheet => tabular::save_xlsx_edits(
                    &src_for_write,
                    tmp,
                    sheet_index,
                    &edits,
                    added_sheets.as_deref().unwrap_or(&[]),
                    deleted_rows.as_deref().unwrap_or(&[]),
                    added_rows.as_deref().unwrap_or(&[]),
                ),
                _ => Err(ViewerError::Parse("Document is not tabular.".into())),
            }
        })
    })
    .await
    .map_err(|e| ViewerError::Parse(format!("Save worker panicked: {e}")))??;
    finalize_save_state(&state, &source_path, &dest_path, &resp);
    Ok(resp)
}

#[tauri::command]
pub async fn save_pptx(
    doc_id: String,
    slides: Vec<PptxSlideEdit>,
    save_as_path: Option<String>,
    state: State<'_, AppState>,
) -> Result<SaveResponse> {
    let (source_path, dest_path, _kind, is_first_save) =
        resolve_source_and_dest(&state, &doc_id, save_as_path)?;
    let src_for_write = source_path.clone();
    let dest_for_write = dest_path.clone();
    let resp = tauri::async_runtime::spawn_blocking(move || {
        atomic_save_with_backup(Some(&src_for_write), &dest_for_write, is_first_save, |tmp| {
            pptx::save_pptx_edits(Some(&src_for_write), tmp, &slides)
        })
    })
    .await
    .map_err(|e| ViewerError::Parse(format!("Save worker panicked: {e}")))??;
    finalize_save_state(&state, &source_path, &dest_path, &resp);
    Ok(resp)
}

#[tauri::command]
pub async fn save_pdf_bytes(
    doc_id: String,
    bytes_base64: String,
    save_as_path: Option<String>,
    state: State<'_, AppState>,
) -> Result<SaveResponse> {
    let (source_path, dest_path, _kind, is_first_save) =
        resolve_source_and_dest(&state, &doc_id, save_as_path)?;
    let bytes = BASE64
        .decode(bytes_base64.trim())
        .map_err(|e| ViewerError::Parse(format!("Invalid PDF base64 payload: {e}")))?;
    if !bytes.starts_with(b"%PDF-") {
        return Err(ViewerError::Parse(
            "Edited PDF payload is missing a valid %PDF- header.".into(),
        ));
    }
    let resp = atomic_save_with_backup(Some(&source_path), &dest_path, is_first_save, |tmp| {
        std::fs::write(tmp, &bytes)?;
        Ok(())
    })?;
    finalize_save_state(&state, &source_path, &dest_path, &resp);
    Ok(resp)
}

#[tauri::command]
pub async fn save_image_bytes(
    doc_id: String,
    bytes_base64: String,
    save_as_path: Option<String>,
    state: State<'_, AppState>,
) -> Result<SaveResponse> {
    let (source_path, dest_path, _kind, is_first_save) =
        resolve_source_and_dest(&state, &doc_id, save_as_path)?;
    let bytes = BASE64
        .decode(bytes_base64.trim())
        .map_err(|e| ViewerError::Parse(format!("Invalid image base64 payload: {e}")))?;
    if bytes.is_empty() {
        return Err(ViewerError::Parse("Image payload is empty.".into()));
    }
    let resp = atomic_save_with_backup(Some(&source_path), &dest_path, is_first_save, |tmp| {
        std::fs::write(tmp, &bytes)?;
        Ok(())
    })?;
    finalize_save_state(&state, &source_path, &dest_path, &resp);
    Ok(resp)
}

#[tauri::command]
pub async fn read_pdf_bytes(doc_id: String, state: State<'_, AppState>) -> Result<String> {
    let path = {
        let sessions = state
            .sessions
            .lock()
            .map_err(|_| ViewerError::Parse("State lock poisoned".into()))?;
        let doc = sessions
            .get(&doc_id)
            .ok_or_else(|| ViewerError::NotFound(doc_id))?;
        match &doc.backend {
            SessionBackend::Pdf { path } => path.clone(),
            _ => return Err(ViewerError::Parse("Document is not a PDF.".into())),
        }
    };

    let encoded = tauri::async_runtime::spawn_blocking(move || -> Result<String> {
        let size = std::fs::metadata(&path)?.len();
        if size > MAX_PDF_BYTES {
            return Err(ViewerError::LimitExceeded(
                "PDF exceeds safety limit.".into(),
            ));
        }
        let bytes = std::fs::read(&path)?;
        Ok(BASE64.encode(bytes))
    })
    .await
    .map_err(|e| ViewerError::Parse(format!("Worker panicked: {e}")))??;

    Ok(encoded)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "macos")]
    #[test]
    fn selected_file_save_needs_no_sibling_access_and_preserves_failed_writes() {
        let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
        std::fs::create_dir(&dir).unwrap();
        let src = dir.join("note.md");
        std::fs::write(&src, b"original").unwrap();
        let result = atomic_save_with_backup(Some(&src), &src, false, |tmp| {
            assert_ne!(tmp.parent(), src.parent());
            std::fs::write(tmp, b"partial")?;
            Err(ViewerError::Parse("incomplete edit".into()))
        });
        assert!(result.is_err());
        assert_eq!(std::fs::read(&src).unwrap(), b"original");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn atomic_save_creates_first_save_backup_once_and_skips_on_save_as() {
        let dir = std::env::temp_dir().join(format!("folio-save-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let src = dir.join("note.md");
        let copy = dir.join("note-copy.md");
        std::fs::write(&src, b"original content").unwrap();

        // First in-place save creates a backup.
        let r1 = atomic_save_with_backup(Some(&src), &src, true, |tmp| {
            std::fs::write(tmp, b"v2 content")?;
            Ok(())
        })
        .unwrap();
        assert!(r1.backup_path.is_some());
        let backup = PathBuf::from(r1.backup_path.unwrap());
        assert_eq!(std::fs::read_to_string(&backup).unwrap(), "original content");
        assert_eq!(std::fs::read_to_string(&src).unwrap(), "v2 content");

        std::fs::remove_file(backup).unwrap();

        // Second in-place save skips backup.
        let r2 = atomic_save_with_backup(Some(&src), &src, false, |tmp| {
            std::fs::write(tmp, b"v3 content")?;
            Ok(())
        })
        .unwrap();
        assert!(r2.backup_path.is_none());
        assert_eq!(std::fs::read_to_string(&src).unwrap(), "v3 content");

        // Save As skips backup and leaves source untouched.
        let r3 = atomic_save_with_backup(Some(&src), &copy, true, |tmp| {
            std::fs::write(tmp, b"copy content")?;
            Ok(())
        })
        .unwrap();
        assert!(r3.backup_path.is_none());
        assert_eq!(std::fs::read_to_string(&src).unwrap(), "v3 content");
        assert_eq!(std::fs::read_to_string(&copy).unwrap(), "copy content");

        let _ = std::fs::remove_dir_all(&dir);
    }
}
