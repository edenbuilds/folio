use crate::state::{AppState, SessionBackend, SessionDocument};
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use folio_core::security::{validate_input_file, MAX_PDF_BYTES};
use folio_core::{
    archive, detect_doc_kind, docx, image, markdown, pdf, pptx, tabular, CellEdit, DocKind,
    DocumentMetadata, InitialContent, OpenDocumentResponse, PptxSlideEdit, Result, SheetPage,
    ViewerError, ZipArchiveInfo, ZipExportResult,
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

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GlobalSearchHit {
    pub doc_id: Option<String>,
    pub path: String,
    pub file_name: String,
    pub kind: String,
    pub snippet: String,
    pub location: String,
    pub match_count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderSearchResponse {
    pub hits: Vec<GlobalSearchHit>,
    pub scanned_files: usize,
    pub truncated: bool,
}

const MAX_SEARCH_DEPTH: usize = 5;
const MAX_SEARCH_FILE_BYTES: u64 = 10 * 1024 * 1024;
const MAX_SCANNED_FILES: usize = 400;
const DEFAULT_MAX_SEARCH_RESULTS: usize = 50;
const MAX_EXPORT_ROWS: usize = 5_000;
const TABULAR_PAGE_CHUNK: usize = 500;
const SNIPPET_MAX_CHARS: usize = 140;

#[tauri::command]
pub fn uses_native_vibrancy() -> bool {
    cfg!(all(target_os = "macos", feature = "oss"))
}

fn bundled_samples_dir(app: &tauri::AppHandle) -> Option<PathBuf> {
    use tauri::Manager;
    if let Ok(res_dir) = app.path().resource_dir() {
        let bundled = res_dir.join("samples");
        if bundled.is_dir() {
            return Some(bundled);
        }
    }
    let dev_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("resources")
        .join("samples");
    if dev_dir.is_dir() {
        return Some(dev_dir);
    }
    None
}

fn user_samples_dir(app: &tauri::AppHandle) -> Result<PathBuf> {
    use tauri::Manager;
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| ViewerError::Parse(format!("Could not resolve app data directory: {e}")))?;
    Ok(base.join("samples"))
}

fn is_safe_sample_name(name: &str) -> bool {
    if name.is_empty() || name.starts_with('.') || name.contains('/') || name.contains('\\') || name.contains('\0') {
        return false;
    }
    !name.contains("..")
}

fn copy_sample_no_clobber(src_dir: &Path, dst_dir: &Path, name: &str) -> Result<PathBuf> {
    if !is_safe_sample_name(name) {
        return Err(ViewerError::Parse("Invalid sample file name.".into()));
    }
    let src = src_dir.join(name);
    if !src.is_file() {
        return Err(ViewerError::NotFound(format!("Sample file not found: {name}")));
    }
    std::fs::create_dir_all(dst_dir)?;
    let dst = dst_dir.join(name);
    if !dst.exists() {
        let mut reader = std::fs::File::open(&src)?;
        let mut writer = match std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&dst)
        {
            Ok(f) => f,
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                return Ok(dst);
            }
            Err(e) => return Err(e.into()),
        };
        std::io::copy(&mut reader, &mut writer)?;
        writer.sync_all()?;
    }
    Ok(dst)
}

fn list_samples_in_dir(dir: &Path) -> Vec<SampleFileInfo> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        if !is_safe_sample_name(&name) {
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
    out.sort_by(|a, b| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()));
    out
}

/// Returns the resolved bundled samples directory when available.
#[tauri::command]
pub fn get_samples_dir(app: tauri::AppHandle) -> Option<String> {
    bundled_samples_dir(&app).map(|d| d.to_string_lossy().into_owned())
}

/// Lists the three self-contained sample files bundled inside the app resources.
#[tauri::command]
pub fn list_sample_files(app: tauri::AppHandle) -> Vec<SampleFileInfo> {
    let Some(dir) = bundled_samples_dir(&app) else {
        return Vec::new();
    };
    list_samples_in_dir(&dir)
}

/// Copies a bundled sample into the per-user app data directory (no-clobber)
/// and returns the writable path so the signed app bundle is never modified.
#[tauri::command]
pub fn open_sample_file(name: String, app: tauri::AppHandle) -> Result<String> {
    let src_dir = bundled_samples_dir(&app)
        .ok_or_else(|| ViewerError::NotFound("Bundled sample files directory not found.".into()))?;
    let dst_dir = user_samples_dir(&app)?;
    let dst = copy_sample_no_clobber(&src_dir, &dst_dir, &name)?;
    Ok(dst.to_string_lossy().into_owned())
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
    open_session(path, &state).await
}

async fn open_session(path: String, state: &AppState) -> Result<OpenDocumentResponse> {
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
            DocKind::Json => {
                if size_bytes > folio_core::security::MAX_MARKDOWN_BYTES {
                    return Err(ViewerError::LimitExceeded("JSON exceeds the 25 MiB text limit".into()));
                }
                let raw = std::fs::read_to_string(parsed_path)?;
                let (count, headings) = folio_core::types::json_outline(&raw);
                let meta = DocumentMetadata {
                    doc_id: id_for_doc, file_name, size_bytes, kind, headings,
                    sheets: vec![], has_media: false,
                };
                Ok((meta, InitialContent::Json { raw, count }, SessionBackend::Static))
            }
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
            DocKind::Zip => {
                let archive_info = archive::list_zip_archive(&parsed_path)?;
                let headings = archive_info
                    .entries
                    .iter()
                    .filter(|e| !e.is_dir)
                    .take(200)
                    .enumerate()
                    .map(|(i, e)| folio_core::HeadingItem {
                        level: 1,
                        text: e.path.clone(),
                        id: format!("zip-{i}"),
                    })
                    .collect();
                let meta = DocumentMetadata {
                    doc_id: id_for_doc,
                    file_name,
                    size_bytes,
                    kind,
                    sheets: vec![],
                    headings,
                    has_media: false,
                };
                Ok((
                    meta,
                    InitialContent::Zip {
                        archive: archive_info,
                    },
                    SessionBackend::Static,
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

/// Stage on the destination volume via ItemReplacementDirectory and keep
/// first-save backups in Application Support. Works in both unsandboxed OSS
/// and sandboxed MAS builds.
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
pub async fn save_json(
    doc_id: String,
    content: String,
    save_as_path: Option<String>,
    state: State<'_, AppState>,
) -> Result<SaveResponse> {
    save_json_session(&state, &doc_id, &content, save_as_path)
}

fn save_json_session(
    state: &AppState,
    doc_id: &str,
    content: &str,
    save_as_path: Option<String>,
) -> Result<SaveResponse> {
    let (source, dest, kind, first) = resolve_source_and_dest(state, doc_id, save_as_path)?;
    if kind != DocKind::Json {
        return Err(ViewerError::Parse("Expected a JSON session.".into()));
    }
    if content.len() as u64 > folio_core::security::MAX_MARKDOWN_BYTES {
        return Err(ViewerError::LimitExceeded("JSON exceeds the 25 MiB text limit".into()));
    }
    let resp = atomic_save_with_backup(Some(&source), &dest, first, |tmp| {
        std::fs::write(tmp, content.as_bytes())?;
        Ok(())
    })?;
    finalize_save_state(state, &source, &dest, &resp);
    if source == dest && let Ok(mut sessions) = state.sessions.lock()
        && let Some(doc) = sessions.get_mut(doc_id)
    {
        doc.metadata.size_bytes = resp.bytes_written;
        doc.metadata.headings = folio_core::types::json_outline(content).1;
    }
    Ok(resp)
}

#[tauri::command]
pub async fn import_json_table(path: String) -> std::result::Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = validate_input_file(Path::new(&path)).map_err(|e| e.to_string())?;
        let kind = detect_doc_kind(&path).map_err(|e| e.to_string())?;
        let (headers, rows) = load_tabular_for_export(&path, kind, 0, folio_core::security::MAX_SHEET_ROWS)?;
        rows_to_json(&headers, &rows)
    }).await.map_err(|e| e.to_string())?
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
pub async fn save_xlsx_bytes(
    doc_id: String,
    bytes_base64: String,
    save_as_path: Option<String>,
    state: State<'_, AppState>,
) -> Result<SaveResponse> {
    let (source_path, dest_path, _kind, is_first_save) =
        resolve_source_and_dest(&state, &doc_id, save_as_path)?;
    let bytes = BASE64
        .decode(bytes_base64.trim())
        .map_err(|e| ViewerError::Parse(format!("Invalid XLSX base64 payload: {e}")))?;
    if bytes.len() < 4 || !bytes.starts_with(b"PK\x03\x04") {
        return Err(ViewerError::Parse(
            "Edited XLSX payload is missing a valid ZIP/OOXML header.".into(),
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
pub async fn read_xlsx_bytes(doc_id: String, state: State<'_, AppState>) -> Result<String> {
    let path = {
        let sessions = state
            .sessions
            .lock()
            .map_err(|_| ViewerError::Parse("State lock poisoned".into()))?;
        let doc = sessions
            .get(&doc_id)
            .ok_or_else(|| ViewerError::NotFound(doc_id))?;
        if doc.metadata.kind != DocKind::Spreadsheet {
            return Err(ViewerError::Parse("Document is not a spreadsheet.".into()));
        }
        doc.path.clone()
    };

    let encoded = tauri::async_runtime::spawn_blocking(move || -> Result<String> {
        let size = std::fs::metadata(&path)?.len();
        if size > MAX_PDF_BYTES {
            return Err(ViewerError::LimitExceeded(
                "Workbook exceeds safety limit.".into(),
            ));
        }
        let bytes = std::fs::read(&path)?;
        Ok(BASE64.encode(bytes))
    })
    .await
    .map_err(|e| ViewerError::Parse(format!("Worker panicked: {e}")))??;

    Ok(encoded)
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

fn find_pandoc_binary() -> Option<PathBuf> {
    let candidates = [
        PathBuf::from("pandoc"),
        PathBuf::from("/opt/homebrew/bin/pandoc"),
        PathBuf::from("/usr/local/bin/pandoc"),
    ];
    for candidate in candidates {
        if let Ok(output) = std::process::Command::new(&candidate)
            .arg("--version")
            .output()
        {
            if output.status.success() {
                return Some(candidate);
            }
        }
    }
    None
}

fn parse_pandoc_version(stdout: &[u8]) -> Option<String> {
    let text = String::from_utf8_lossy(stdout);
    let first_line = text.lines().map(str::trim).find(|l| !l.is_empty())?;
    Some(first_line.to_string())
}

fn is_safe_pandoc_format(fmt: &str) -> bool {
    !fmt.is_empty()
        && fmt.len() <= 32
        && fmt
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'+' || b == b'-')
        && !fmt.starts_with('-')
}

#[tauri::command]
pub async fn detect_pandoc() -> std::result::Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let Some(bin) = find_pandoc_binary() else {
            return Ok(None);
        };
        let output = std::process::Command::new(bin)
            .arg("--version")
            .output()
            .map_err(|e| format!("Failed to run pandoc: {e}"))?;
        if !output.status.success() {
            return Ok(None);
        }
        Ok(parse_pandoc_version(&output.stdout))
    })
    .await
    .map_err(|e| format!("Pandoc detection worker panicked: {e}"))?
}

#[tauri::command]
pub async fn convert_with_pandoc(
    input_path: String,
    output_path: String,
    to_format: String,
) -> std::result::Result<String, String> {
    let trimmed_input = input_path.trim().to_string();
    let trimmed_output = output_path.trim().to_string();
    let trimmed_format = to_format.trim().to_string();
    if trimmed_input.is_empty() || trimmed_output.is_empty() {
        return Err("Input and output paths are required.".into());
    }
    if !is_safe_pandoc_format(&trimmed_format) {
        return Err("Invalid pandoc target format.".into());
    }

    tauri::async_runtime::spawn_blocking(move || {
        let in_path = PathBuf::from(&trimmed_input);
        let out_path = PathBuf::from(&trimmed_output);
        if !in_path.is_file() {
            return Err("Input file does not exist.".into());
        }
        let Some(bin) = find_pandoc_binary() else {
            return Err("External pandoc is not installed on PATH.".into());
        };
        // Reserve the output atomically, including when the user selects an existing
        // path through a symlink. Pandoc writes directly to that file descriptor.
        let dest = std::fs::File::create_new(&out_path)
            .map_err(|e| format!("Choose a new output file: {e}"))?;
        let result = std::process::Command::new(bin)
            .arg("-t")
            .arg(&trimmed_format)
            .args(["-o", "-", "--"])
            .arg(&in_path)
            .stdout(dest)
            .output();
        match result {
            Ok(output) if output.status.success() => {}
            failed => {
                let _ = std::fs::remove_file(&out_path);
                let output = failed.map_err(|e| format!("Failed to invoke pandoc: {e}"))?;
                let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
                return Err(if stderr.is_empty() {
                    "Pandoc conversion failed.".into()
                } else {
                    format!("Pandoc error: {stderr}")
                });
            }
        }
        Ok(trimmed_output)
    })
    .await
    .map_err(|e| format!("Pandoc conversion worker panicked: {e}"))?
}

#[tauri::command]
pub async fn inspect_pdf(
    path: String,
) -> std::result::Result<folio_core::pdf_inspect::PdfInspectionReport, String> {
    tauri::async_runtime::spawn_blocking(move || {
        folio_core::pdf_inspect::inspect_pdf_path(Path::new(&path))
    })
    .await
    .map_err(|e| format!("PDF inspection failed: {e}"))?
}

#[tauri::command]
pub async fn csv_to_xlsx(csv: String) -> std::result::Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        tabular::csv_to_xlsx(&csv)
            .map(|bytes| BASE64.encode(bytes))
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("Workbook export failed: {e}"))?
}

#[tauri::command]
pub async fn read_binary_file(path: String) -> std::result::Result<String, String> {
    let trimmed = path.trim().to_string();
    if trimmed.is_empty() {
        return Err("File path is required.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let p = PathBuf::from(&trimmed);
        let meta = std::fs::metadata(&p).map_err(|e| format!("Could not access file: {e}"))?;
        if !meta.is_file() {
            return Err("Selected path is not a regular file.".into());
        }
        if meta.len() > MAX_PDF_BYTES {
            return Err("File exceeds safety size limit.".into());
        }
        let bytes = std::fs::read(&p).map_err(|e| format!("Could not read file: {e}"))?;
        Ok(BASE64.encode(bytes))
    })
    .await
    .map_err(|e| format!("Binary read worker panicked: {e}"))?
}

#[tauri::command]
pub async fn write_binary_file(
    path: String,
    data_base64: String,
    create_new: Option<bool>,
) -> std::result::Result<(), String> {
    let trimmed = path.trim().to_string();
    if trimmed.is_empty() {
        return Err("Output path is required.".into());
    }
    let bytes = BASE64
        .decode(data_base64.trim())
        .map_err(|e| format!("Invalid base64 payload: {e}"))?;
    tauri::async_runtime::spawn_blocking(move || {
        let dest = PathBuf::from(&trimmed);
        let parent = dest
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .unwrap_or_else(|| Path::new("."));
        if !parent.exists() {
            return Err("Output folder does not exist.".into());
        }
        if create_new.unwrap_or(false) {
            use std::io::Write;
            let mut file = std::fs::File::create_new(&dest).map_err(|err| {
                if err.kind() == std::io::ErrorKind::AlreadyExists {
                    "Choose a new file name. Existing files cannot be replaced.".to_string()
                } else {
                    format!("Could not create file: {err}")
                }
            })?;
            if let Err(err) = file.write_all(&bytes).and_then(|_| file.sync_all()) {
                let _ = std::fs::remove_file(&dest);
                return Err(format!("Could not save file: {err}"));
            }
            return Ok(());
        }
        let tmp_name = format!(
            ".{}.folio-tmp-{}",
            dest.file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("output"),
            Uuid::new_v4()
        );
        let tmp_path = parent.join(tmp_name);
        if let Err(err) = std::fs::write(&tmp_path, &bytes) {
            let _ = std::fs::remove_file(&tmp_path);
            return Err(format!("Could not write temporary file: {err}"));
        }
        if let Err(err) = std::fs::rename(&tmp_path, &dest) {
            let _ = std::fs::remove_file(&tmp_path);
            return Err(format!("Could not finalize output file: {err}"));
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("Binary write worker panicked: {e}"))?
}

fn doc_kind_label(kind: DocKind) -> &'static str {
    match kind {
        DocKind::Json => "json",
        DocKind::Markdown => "markdown",
        DocKind::Csv => "csv",
        DocKind::Tsv => "tsv",
        DocKind::Spreadsheet => "spreadsheet",
        DocKind::Docx => "docx",
        DocKind::Pdf => "pdf",
        DocKind::Pptx => "pptx",
        DocKind::Image => "image",
        DocKind::Zip => "zip",
    }
}

fn should_skip_dir_name(name: &str) -> bool {
    name.starts_with('.')
        || matches!(
            name,
            ".git" | "node_modules" | "target" | "dist" | "build" | ".folio-backups"
        )
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum SearchFileKind {
    PlainText(&'static str),
    Docx,
    Spreadsheet,
    Pptx,
}

fn classify_searchable_extension(path: &Path) -> Option<SearchFileKind> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())?;
    match ext.as_str() {
        "json" | "geojson" => Some(SearchFileKind::PlainText("json")),
        "md" | "mdx" | "markdown" => Some(SearchFileKind::PlainText("markdown")),
        "txt" => Some(SearchFileKind::PlainText("text")),
        "csv" => Some(SearchFileKind::PlainText("csv")),
        "tsv" => Some(SearchFileKind::PlainText("tsv")),
        "docx" => Some(SearchFileKind::Docx),
        "xlsx" | "xls" | "xlsm" | "ods" => Some(SearchFileKind::Spreadsheet),
        "pptx" => Some(SearchFileKind::Pptx),
        _ => None,
    }
}

fn collapse_whitespace(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut prev_ws = false;
    for ch in input.chars() {
        if ch.is_whitespace() {
            if !prev_ws && !out.is_empty() {
                out.push(' ');
                prev_ws = true;
            }
        } else {
            out.push(ch);
            prev_ws = false;
        }
    }
    if out.ends_with(' ') {
        out.pop();
    }
    out
}

/// Builds a Unicode-safe snippet of roughly `SNIPPET_MAX_CHARS` characters centered on the first match.
fn build_snippet(text: &str, query_lower: &str) -> String {
    let collapsed = collapse_whitespace(text);
    if collapsed.is_empty() {
        return String::new();
    }
    let lower = collapsed.to_lowercase();
    let Some(match_byte) = lower.find(query_lower) else {
        return collapsed.chars().take(SNIPPET_MAX_CHARS).collect();
    };
    let chars: Vec<char> = collapsed.chars().collect();
    let total_chars = chars.len();
    if total_chars <= SNIPPET_MAX_CHARS {
        return collapsed;
    }
    let start_char = lower[..match_byte].chars().count();
    let query_chars = query_lower.chars().count();
    let context_each_side = SNIPPET_MAX_CHARS.saturating_sub(query_chars) / 2;
    let mut win_start = start_char.saturating_sub(context_each_side);
    let mut win_end = (win_start + SNIPPET_MAX_CHARS).min(total_chars);
    if win_end - win_start < SNIPPET_MAX_CHARS && win_start > 0 {
        win_start = win_end.saturating_sub(SNIPPET_MAX_CHARS);
    }
    // Snap outward boundaries away from the middle of a word when possible.
    if win_start > 0 {
        if let Some(rel) = chars[win_start..start_char.min(total_chars)]
            .iter()
            .position(|c| c.is_whitespace())
        {
            win_start += rel + 1;
        }
    }
    if win_end < total_chars {
        let min_end = (start_char + query_chars).min(win_end);
        if let Some(rel) = chars[min_end..win_end]
            .iter()
            .rposition(|c| c.is_whitespace())
        {
            win_end = min_end + rel;
        }
    }
    let slice: String = chars[win_start..win_end].iter().collect();
    let mut snippet = String::with_capacity(slice.len() + 6);
    if win_start > 0 {
        snippet.push_str("...");
    }
    snippet.push_str(slice.trim());
    if win_end < total_chars {
        snippet.push_str("...");
    }
    snippet
}

fn search_plain_text_content(
    content: &str,
    query_lower: &str,
    is_markdown: bool,
) -> Option<(usize, String, String)> {
    let mut total_matches = 0usize;
    let mut first_line_no = 0usize;
    let mut first_line_text = "";
    let mut first_heading: Option<String> = None;
    let mut current_heading: Option<String> = None;

    for (idx, line) in content.lines().enumerate() {
        let trimmed = line.trim();
        if is_markdown {
            if let Some(h) = trimmed.strip_prefix('#') {
                let h_text = h.trim_start_matches('#').trim();
                if !h_text.is_empty() && trimmed.starts_with('#') {
                    let level_end = trimmed.bytes().take_while(|&b| b == b'#').count();
                    if level_end <= 6 && trimmed.as_bytes().get(level_end) == Some(&b' ') {
                        current_heading = Some(h_text.to_string());
                    }
                }
            }
        }
        let line_lower = line.to_lowercase();
        let count = line_lower.matches(query_lower).count();
        if count > 0 {
            if total_matches == 0 {
                first_line_no = idx + 1;
                first_line_text = line;
                first_heading = current_heading.clone();
            }
            total_matches += count;
        }
    }

    if total_matches == 0 {
        return None;
    }

    let location = match first_heading {
        Some(h) => format!("{h} (Line {first_line_no})"),
        None => format!("Line {first_line_no}"),
    };
    let snippet = build_snippet(first_line_text, query_lower);
    Some((total_matches, snippet, location))
}

fn search_docx_file(path: &Path, query_lower: &str) -> std::result::Result<Option<(usize, String, String)>, String> {
    let parsed = docx::parse_docx_file(path).map_err(|e| e.to_string())?;
    let plain = html_to_plain_text(&parsed.html);
    let mut total_matches = 0usize;
    let mut first_snippet = String::new();
    let mut first_location = String::new();
    let mut current_heading: Option<String> = None;
    let heading_set: Vec<String> = parsed
        .headings
        .iter()
        .map(|h| collapse_whitespace(&h.text))
        .filter(|s| !s.is_empty())
        .collect();

    for (idx, line) in plain.lines().enumerate() {
        let collapsed = collapse_whitespace(line);
        if collapsed.is_empty() {
            continue;
        }
        if heading_set.iter().any(|h| h == &collapsed) {
            current_heading = Some(collapsed.clone());
        }
        let count = collapsed.to_lowercase().matches(query_lower).count();
        if count > 0 {
            if total_matches == 0 {
                first_snippet = build_snippet(&collapsed, query_lower);
                first_location = match &current_heading {
                    Some(h) => format!("{h} (Line {})", idx + 1),
                    None => format!("Line {}", idx + 1),
                };
            }
            total_matches += count;
        }
    }

    if total_matches == 0 {
        Ok(None)
    } else {
        Ok(Some((total_matches, first_snippet, first_location)))
    }
}

fn read_csv_rows(path: &Path, delimiter: u8, max_rows: usize) -> std::result::Result<(Vec<String>, Vec<Vec<String>>), String> {
    let idx = tabular::CsvIndex::build(path, delimiter).map_err(|e| e.to_string())?;
    let headers = idx.headers.clone();
    let mut rows = Vec::new();
    let mut offset = 0usize;
    while rows.len() < max_rows {
        let take = (max_rows - rows.len()).min(TABULAR_PAGE_CHUNK);
        let page = idx.read_page(offset, take, None).map_err(|e| e.to_string())?;
        if page.rows.is_empty() {
            break;
        }
        let fetched = page.rows.len();
        rows.extend(page.rows);
        offset += fetched;
        if fetched < take {
            break;
        }
    }
    Ok((headers, rows))
}

fn read_workbook_sheet_rows(
    wb: &mut tabular::WorkbookState,
    sheet_index: usize,
    max_rows: usize,
) -> std::result::Result<(Vec<String>, Vec<Vec<String>>), String> {
    let mut headers = Vec::new();
    let mut rows = Vec::new();
    let mut offset = 0usize;
    while rows.len() < max_rows {
        let take = (max_rows - rows.len()).min(TABULAR_PAGE_CHUNK);
        let page = wb
            .read_page(sheet_index, offset, take, None)
            .map_err(|e| e.to_string())?;
        if offset == 0 {
            headers = page.headers;
        }
        if page.rows.is_empty() {
            break;
        }
        let fetched = page.rows.len();
        rows.extend(page.rows);
        offset += fetched;
        if fetched < take || offset >= page.total_rows {
            break;
        }
    }
    Ok((headers, rows))
}

fn search_tabular_rows(
    sheet_name: &str,
    headers: &[String],
    rows: &[Vec<String>],
    query_lower: &str,
) -> Option<(usize, String, String)> {
    let mut total_matches = 0usize;
    let mut first_snippet = String::new();
    let mut first_location = String::new();

    if !headers.is_empty() {
        let joined = headers.join(" | ");
        let count = joined.to_lowercase().matches(query_lower).count();
        if count > 0 {
            total_matches += count;
            first_snippet = build_snippet(&joined, query_lower);
            first_location = format!("{sheet_name}, Row 1");
        }
    }

    for (r_idx, row) in rows.iter().enumerate() {
        let joined = row.join(" | ");
        let count = joined.to_lowercase().matches(query_lower).count();
        if count > 0 {
            if total_matches == 0 {
                first_snippet = build_snippet(&joined, query_lower);
                first_location = format!("{sheet_name}, Row {}", r_idx + 2);
            }
            total_matches += count;
        }
    }

    if total_matches == 0 {
        None
    } else {
        Some((total_matches, first_snippet, first_location))
    }
}

fn search_workbook_file(path: &Path, query_lower: &str) -> std::result::Result<Option<(usize, String, String)>, String> {
    let mut wb = tabular::WorkbookState::open(path).map_err(|e| e.to_string())?;
    let sheet_names: Vec<String> = wb.sheets.iter().map(|s| s.name.clone()).collect();
    let mut total_matches = 0usize;
    let mut first_snippet = String::new();
    let mut first_location = String::new();

    for (s_idx, sheet_name) in sheet_names.iter().enumerate() {
        let Ok((headers, rows)) = read_workbook_sheet_rows(&mut wb, s_idx, MAX_EXPORT_ROWS) else {
            continue;
        };
        if let Some((count, snippet, location)) =
            search_tabular_rows(sheet_name, &headers, &rows, query_lower)
        {
            if total_matches == 0 {
                first_snippet = snippet;
                first_location = location;
            }
            total_matches += count;
        }
    }

    if total_matches == 0 {
        Ok(None)
    } else {
        Ok(Some((total_matches, first_snippet, first_location)))
    }
}

fn pptx_slide_plain_text(slide: &folio_core::PptxSlide) -> String {
    let mut parts: Vec<String> = Vec::new();
    let title_trimmed = slide.title.trim();
    if !title_trimmed.is_empty() {
        parts.push(title_trimmed.to_string());
    }
    for tb in &slide.text_boxes {
        for para in &tb.paragraphs {
            let line: String = para.runs.iter().map(|r| r.text.as_str()).collect();
            let t = line.trim();
            if !t.is_empty() && !(tb.is_title && t == title_trimmed) {
                parts.push(t.to_string());
            }
        }
    }
    for table in &slide.tables {
        for row in &table.rows {
            let joined = row.join(" | ");
            if !joined.trim().is_empty() {
                parts.push(joined);
            }
        }
    }
    let notes_trimmed = slide.notes.trim();
    if !notes_trimmed.is_empty() {
        parts.push(notes_trimmed.to_string());
    }
    parts.join("\n")
}

fn search_pptx_file(path: &Path, query_lower: &str) -> std::result::Result<Option<(usize, String, String)>, String> {
    let deck = pptx::parse_pptx_file(path).map_err(|e| e.to_string())?;
    let mut total_matches = 0usize;
    let mut first_snippet = String::new();
    let mut first_location = String::new();

    for (idx, slide) in deck.slides.iter().enumerate() {
        let slide_text = pptx_slide_plain_text(slide);
        let count = slide_text.to_lowercase().matches(query_lower).count();
        if count > 0 {
            if total_matches == 0 {
                first_snippet = build_snippet(&slide_text, query_lower);
                let title = slide.title.trim();
                first_location = if title.is_empty() {
                    format!("Slide {}", idx + 1)
                } else {
                    format!("Slide {}: {title}", idx + 1)
                };
            }
            total_matches += count;
        }
    }

    if total_matches == 0 {
        Ok(None)
    } else {
        Ok(Some((total_matches, first_snippet, first_location)))
    }
}

fn search_single_file(
    doc_id: Option<String>,
    path: &Path,
    file_name: &str,
    query_lower: &str,
) -> Option<GlobalSearchHit> {
    let file_kind = classify_searchable_extension(path)?;
    let (kind_label, outcome) = match file_kind {
        SearchFileKind::PlainText(label) => {
            let bytes = std::fs::read(path).ok()?;
            let text = String::from_utf8_lossy(&bytes);
            (
                label,
                search_plain_text_content(&text, query_lower, label == "markdown"),
            )
        }
        SearchFileKind::Docx => ("docx", search_docx_file(path, query_lower).ok()?),
        SearchFileKind::Spreadsheet => (
            "spreadsheet",
            search_workbook_file(path, query_lower).ok()?,
        ),
        SearchFileKind::Pptx => ("pptx", search_pptx_file(path, query_lower).ok()?),
    };

    let (match_count, snippet, location) = outcome?;
    Some(GlobalSearchHit {
        doc_id,
        path: path.to_string_lossy().into_owned(),
        file_name: file_name.to_string(),
        kind: kind_label.to_string(),
        snippet,
        location,
        match_count,
    })
}

fn sort_and_cap_hits(hits: &mut Vec<GlobalSearchHit>, limit: usize) -> bool {
    hits.sort_by(|a, b| {
        b.match_count
            .cmp(&a.match_count)
            .then_with(|| a.file_name.to_ascii_lowercase().cmp(&b.file_name.to_ascii_lowercase()))
    });
    if hits.len() > limit {
        hits.truncate(limit);
        true
    } else {
        false
    }
}

fn search_open_documents_impl(
    docs: Vec<(String, PathBuf, String, DocKind)>,
    query: &str,
) -> Vec<GlobalSearchHit> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Vec::new();
    }
    let query_lower = trimmed.to_lowercase();
    let mut hits = Vec::new();

    for (doc_id, path, file_name, kind) in docs {
        let hit = match kind {
            DocKind::Json | DocKind::Markdown => std::fs::read(&path).ok().and_then(|bytes| {
                let text = String::from_utf8_lossy(&bytes);
                let (match_count, snippet, location) =
                    search_plain_text_content(&text, &query_lower, kind == DocKind::Markdown)?;
                Some(GlobalSearchHit {
                    doc_id: Some(doc_id),
                    path: path.to_string_lossy().into_owned(),
                    file_name,
                    kind: doc_kind_label(kind).to_string(),
                    snippet,
                    location,
                    match_count,
                })
            }),
            DocKind::Docx => search_docx_file(&path, &query_lower).ok().flatten().map(
                |(match_count, snippet, location)| GlobalSearchHit {
                    doc_id: Some(doc_id),
                    path: path.to_string_lossy().into_owned(),
                    file_name,
                    kind: doc_kind_label(kind).to_string(),
                    snippet,
                    location,
                    match_count,
                },
            ),
            DocKind::Csv | DocKind::Tsv => {
                let delim = if kind == DocKind::Tsv { b'\t' } else { b',' };
                read_csv_rows(&path, delim, MAX_EXPORT_ROWS).ok().and_then(|(headers, rows)| {
                    let (match_count, snippet, location) =
                        search_tabular_rows(&file_name, &headers, &rows, &query_lower)?;
                    Some(GlobalSearchHit {
                        doc_id: Some(doc_id),
                        path: path.to_string_lossy().into_owned(),
                        file_name,
                        kind: doc_kind_label(kind).to_string(),
                        snippet,
                        location,
                        match_count,
                    })
                })
            }
            DocKind::Spreadsheet => search_workbook_file(&path, &query_lower).ok().flatten().map(
                |(match_count, snippet, location)| GlobalSearchHit {
                    doc_id: Some(doc_id),
                    path: path.to_string_lossy().into_owned(),
                    file_name,
                    kind: doc_kind_label(kind).to_string(),
                    snippet,
                    location,
                    match_count,
                },
            ),
            DocKind::Pptx => search_pptx_file(&path, &query_lower).ok().flatten().map(
                |(match_count, snippet, location)| GlobalSearchHit {
                    doc_id: Some(doc_id),
                    path: path.to_string_lossy().into_owned(),
                    file_name,
                    kind: doc_kind_label(kind).to_string(),
                    snippet,
                    location,
                    match_count,
                },
            ),
            DocKind::Pdf | DocKind::Image | DocKind::Zip => None,
        };
        if let Some(h) = hit {
            hits.push(h);
        }
    }

    sort_and_cap_hits(&mut hits, DEFAULT_MAX_SEARCH_RESULTS);
    hits
}

pub fn search_folder_impl(
    folder_path: &Path,
    query: &str,
    max_results: Option<usize>,
) -> std::result::Result<FolderSearchResponse, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(FolderSearchResponse {
            hits: Vec::new(),
            scanned_files: 0,
            truncated: false,
        });
    }
    let root = std::fs::canonicalize(folder_path)
        .map_err(|e| format!("Failed to access folder '{}': {e}", folder_path.display()))?;
    if !root.is_dir() {
        return Err(format!("Path is not a directory: {}", folder_path.display()));
    }

    let query_lower = trimmed.to_lowercase();
    let limit = max_results.unwrap_or(DEFAULT_MAX_SEARCH_RESULTS);
    let mut hits = Vec::new();
    let mut scanned_files = 0usize;
    let mut truncated = false;

    let mut stack: Vec<(PathBuf, usize)> = vec![(root, 0)];
    while let Some((dir, depth)) = stack.pop() {
        let Ok(read_dir) = std::fs::read_dir(&dir) else {
            continue;
        };
        let mut entries: Vec<_> = read_dir.flatten().collect();
        entries.sort_by_key(|e| e.file_name().to_string_lossy().to_ascii_lowercase());

        let mut subdirs = Vec::new();
        for entry in entries {
            let Ok(ft) = entry.file_type() else {
                continue;
            };
            if ft.is_symlink() {
                continue;
            }
            let name = entry.file_name().to_string_lossy().into_owned();
            let path = entry.path();
            if ft.is_dir() {
                if depth < MAX_SEARCH_DEPTH && !should_skip_dir_name(&name) {
                    subdirs.push((path, depth + 1));
                }
                continue;
            }
            if !ft.is_file() || classify_searchable_extension(&path).is_none() {
                continue;
            }
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            if meta.len() > MAX_SEARCH_FILE_BYTES {
                continue;
            }
            if scanned_files >= MAX_SCANNED_FILES {
                truncated = true;
                break;
            }
            scanned_files += 1;
            if let Some(hit) = search_single_file(None, &path, &name, &query_lower) {
                hits.push(hit);
            }
        }
        if truncated {
            break;
        }
        for sd in subdirs.into_iter().rev() {
            stack.push(sd);
        }
    }

    if sort_and_cap_hits(&mut hits, limit) {
        truncated = true;
    }

    Ok(FolderSearchResponse {
        hits,
        scanned_files,
        truncated,
    })
}

#[tauri::command]
pub async fn search_open_documents(
    query: String,
    state: State<'_, AppState>,
) -> std::result::Result<Vec<GlobalSearchHit>, String> {
    let snapshot: Vec<(String, PathBuf, String, DocKind)> = {
        let sessions = state
            .sessions
            .lock()
            .map_err(|_| "State lock poisoned".to_string())?;
        sessions
            .iter()
            .map(|(id, doc)| {
                (
                    id.clone(),
                    doc.path.clone(),
                    doc.metadata.file_name.clone(),
                    doc.metadata.kind,
                )
            })
            .collect()
    };

    tauri::async_runtime::spawn_blocking(move || search_open_documents_impl(snapshot, &query))
        .await
        .map_err(|e| format!("Search worker panicked: {e}"))
}

#[tauri::command]
pub async fn search_folder(
    folder_path: String,
    query: String,
    max_results: Option<usize>,
) -> std::result::Result<FolderSearchResponse, String> {
    let path = PathBuf::from(folder_path);
    tauri::async_runtime::spawn_blocking(move || search_folder_impl(&path, &query, max_results))
        .await
        .map_err(|e| format!("Folder search worker panicked: {e}"))?
}

fn decode_html_entities(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(amp) = rest.find('&') {
        out.push_str(&rest[..amp]);
        let after = &rest[amp + 1..];
        let Some(semi) = after.find(';') else {
            out.push('&');
            rest = after;
            continue;
        };
        let entity = &after[..semi];
        if entity.len() > 10 || entity.contains(char::is_whitespace) {
            out.push('&');
            rest = after;
            continue;
        }
        let decoded = match entity {
            "amp" => Some("&".to_string()),
            "lt" => Some("<".to_string()),
            "gt" => Some(">".to_string()),
            "quot" => Some("\"".to_string()),
            "apos" | "#39" => Some("'".to_string()),
            "nbsp" => Some(" ".to_string()),
            s if s.starts_with("#x") || s.starts_with("#X") => u32::from_str_radix(&s[2..], 16)
                .ok()
                .and_then(char::from_u32)
                .map(|c| c.to_string()),
            s if s.starts_with('#') => s[1..]
                .parse::<u32>()
                .ok()
                .and_then(char::from_u32)
                .map(|c| c.to_string()),
            _ => None,
        };
        match decoded {
            Some(ch) => {
                out.push_str(&ch);
                rest = &after[semi + 1..];
            }
            None => {
                out.push('&');
                rest = after;
            }
        }
    }
    out.push_str(rest);
    out
}

fn extract_html_attr(tag_inner: &str, name: &str) -> Option<String> {
    let pattern = format!("{name}=\"");
    let start = tag_inner.find(&pattern)? + pattern.len();
    let end = tag_inner[start..].find('"')?;
    Some(decode_html_entities(&tag_inner[start..start + end]))
}

fn normalize_blank_lines(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut blank_run = 0usize;
    for line in input.lines() {
        let trimmed_end = line.trim_end();
        if trimmed_end.is_empty() {
            blank_run += 1;
            if blank_run == 1 && !out.is_empty() {
                out.push('\n');
            }
        } else {
            blank_run = 0;
            out.push_str(trimmed_end);
            out.push('\n');
        }
    }
    while out.ends_with('\n') {
        out.pop();
    }
    if !out.is_empty() {
        out.push('\n');
    }
    out
}

fn escape_md_cell(cell: &str) -> String {
    collapse_whitespace(cell).replace('|', "\\|")
}

fn format_gfm_table(rows: &[Vec<String>]) -> String {
    if rows.is_empty() {
        return String::new();
    }
    let cols = rows.iter().map(Vec::len).max().unwrap_or(0);
    if cols == 0 {
        return String::new();
    }
    let mut out = String::new();
    let push_row = |buf: &mut String, row: &[String]| {
        buf.push('|');
        for i in 0..cols {
            let val = row.get(i).map(|s| escape_md_cell(s)).unwrap_or_default();
            buf.push(' ');
            buf.push_str(&val);
            buf.push_str(" |");
        }
        buf.push('\n');
    };
    push_row(&mut out, &rows[0]);
    out.push('|');
    for _ in 0..cols {
        out.push_str(" --- |");
    }
    out.push('\n');
    for row in &rows[1..] {
        push_row(&mut out, row);
    }
    out
}

fn html_to_markdown(html: &str) -> String {
    let mut out = String::new();
    let mut rest = html;
    let mut list_stack: Vec<(bool, usize)> = Vec::new();
    let mut in_blockquote = false;
    let mut in_table = false;
    let mut table_rows: Vec<Vec<String>> = Vec::new();
    let mut current_row: Vec<String> = Vec::new();
    let mut current_cell = String::new();
    let mut in_cell = false;
    let mut link_href: Option<String> = None;

    let push_text = |s: &str,
                     in_cell: bool,
                     current_cell: &mut String,
                     out: &mut String| {
        if in_cell {
            current_cell.push_str(s);
        } else {
            out.push_str(s);
        }
    };

    while let Some(lt) = rest.find('<') {
        let text_chunk = &rest[..lt];
        if !text_chunk.is_empty() {
            let decoded = decode_html_entities(text_chunk);
            push_text(&decoded, in_cell, &mut current_cell, &mut out);
        }
        let after_lt = &rest[lt + 1..];
        let Some(gt) = after_lt.find('>') else {
            let decoded = decode_html_entities(after_lt);
            push_text(&decoded, in_cell, &mut current_cell, &mut out);
            break;
        };
        let raw_tag = after_lt[..gt].trim();
        rest = &after_lt[gt + 1..];
        if raw_tag.is_empty() || raw_tag.starts_with('!') || raw_tag.starts_with('?') {
            continue;
        }
        let is_closing = raw_tag.starts_with('/');
        let body = raw_tag
            .trim_start_matches('/')
            .trim_end_matches('/')
            .trim();
        let tag_name = body
            .split(|c: char| c.is_whitespace())
            .next()
            .unwrap_or("")
            .to_ascii_lowercase();

        match (tag_name.as_str(), is_closing) {
            ("h1" | "h2" | "h3" | "h4" | "h5" | "h6", false) if !in_cell => {
                let level = tag_name[1..].parse::<usize>().unwrap_or(1);
                if !out.is_empty() && !out.ends_with("\n\n") {
                    if !out.ends_with('\n') {
                        out.push('\n');
                    }
                    out.push('\n');
                }
                for _ in 0..level {
                    out.push('#');
                }
                out.push(' ');
            }
            ("h1" | "h2" | "h3" | "h4" | "h5" | "h6", true) if !in_cell => {
                out.push_str("\n\n");
            }
            ("p" | "header" | "footer", false) if !in_cell => {
                if in_blockquote && (out.is_empty() || out.ends_with('\n')) {
                    out.push_str("> ");
                }
            }
            ("p" | "header" | "footer", true) if !in_cell => {
                if !out.ends_with("\n\n") {
                    if !out.ends_with('\n') {
                        out.push('\n');
                    }
                    out.push('\n');
                }
            }
            ("br", _) => {
                if in_cell {
                    current_cell.push(' ');
                } else {
                    out.push('\n');
                }
            }
            ("strong" | "b", _) => {
                push_text("**", in_cell, &mut current_cell, &mut out);
            }
            ("em" | "i", _) => {
                push_text("*", in_cell, &mut current_cell, &mut out);
            }
            ("s" | "del", _) => {
                push_text("~~", in_cell, &mut current_cell, &mut out);
            }
            ("code", _) => {
                push_text("`", in_cell, &mut current_cell, &mut out);
            }
            ("a", false) if !in_cell => {
                link_href = extract_html_attr(body, "href");
                out.push('[');
            }
            ("a", true) if !in_cell => {
                out.push(']');
                if let Some(href) = link_href.take() {
                    out.push_str(&format!("({href})"));
                }
            }
            ("blockquote", false) if !in_cell => {
                in_blockquote = true;
                if !out.is_empty() && !out.ends_with('\n') {
                    out.push('\n');
                }
            }
            ("blockquote", true) if !in_cell => {
                in_blockquote = false;
                if !out.ends_with('\n') {
                    out.push('\n');
                }
                out.push('\n');
            }
            ("ul", false) if !in_cell => {
                list_stack.push((false, 0));
                if !out.is_empty() && !out.ends_with('\n') {
                    out.push('\n');
                }
            }
            ("ol", false) if !in_cell => {
                list_stack.push((true, 0));
                if !out.is_empty() && !out.ends_with('\n') {
                    out.push('\n');
                }
            }
            ("ul" | "ol", true) if !in_cell => {
                list_stack.pop();
                if list_stack.is_empty() && !out.ends_with("\n\n") {
                    if !out.ends_with('\n') {
                        out.push('\n');
                    }
                    out.push('\n');
                }
            }
            ("li", false) if !in_cell => {
                if !out.is_empty() && !out.ends_with('\n') {
                    out.push('\n');
                }
                let indent = list_stack.len().saturating_sub(1) * 2;
                for _ in 0..indent {
                    out.push(' ');
                }
                if let Some((ordered, counter)) = list_stack.last_mut() {
                    *counter += 1;
                    if *ordered {
                        out.push_str(&format!("{counter}. "));
                    } else {
                        out.push_str("- ");
                    }
                } else {
                    out.push_str("- ");
                }
            }
            ("li", true) if !in_cell => {
                if !out.ends_with('\n') {
                    out.push('\n');
                }
            }
            ("table", false) => {
                in_table = true;
                table_rows.clear();
            }
            ("table", true) => {
                in_table = false;
                if !table_rows.is_empty() {
                    if !out.is_empty() && !out.ends_with("\n\n") {
                        if !out.ends_with('\n') {
                            out.push('\n');
                        }
                        out.push('\n');
                    }
                    out.push_str(&format_gfm_table(&table_rows));
                    out.push('\n');
                    table_rows.clear();
                }
            }
            ("tr", false) if in_table => {
                current_row.clear();
            }
            ("tr", true) if in_table => {
                if !current_row.is_empty() {
                    table_rows.push(std::mem::take(&mut current_row));
                }
            }
            ("th" | "td", false) if in_table => {
                in_cell = true;
                current_cell.clear();
            }
            ("th" | "td", true) if in_table => {
                in_cell = false;
                current_row.push(collapse_whitespace(&current_cell));
                current_cell.clear();
            }
            ("img", false) => {
                if let Some(alt) = extract_html_attr(body, "alt")
                    && !alt.is_empty()
                {
                    push_text(&format!("[Image: {alt}]"), in_cell, &mut current_cell, &mut out);
                }
            }
            _ => {}
        }
    }

    if !rest.is_empty() {
        out.push_str(&decode_html_entities(rest));
    }
    normalize_blank_lines(&out)
}

fn html_to_plain_text(html: &str) -> String {
    let mut out = String::new();
    let mut rest = html;
    let mut in_cell = false;

    while let Some(lt) = rest.find('<') {
        let text_chunk = &rest[..lt];
        if !text_chunk.is_empty() {
            out.push_str(&decode_html_entities(text_chunk));
        }
        let after_lt = &rest[lt + 1..];
        let Some(gt) = after_lt.find('>') else {
            out.push_str(&decode_html_entities(after_lt));
            break;
        };
        let raw_tag = after_lt[..gt].trim();
        rest = &after_lt[gt + 1..];
        if raw_tag.is_empty() || raw_tag.starts_with('!') || raw_tag.starts_with('?') {
            continue;
        }
        let is_closing = raw_tag.starts_with('/');
        let body = raw_tag
            .trim_start_matches('/')
            .trim_end_matches('/')
            .trim();
        let tag_name = body
            .split(|c: char| c.is_whitespace())
            .next()
            .unwrap_or("")
            .to_ascii_lowercase();

        match (tag_name.as_str(), is_closing) {
            ("th" | "td", false) => {
                if in_cell {
                    out.push('\t');
                }
                in_cell = true;
            }
            ("tr", true) => {
                in_cell = false;
                if !out.ends_with('\n') {
                    out.push('\n');
                }
            }
            ("h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "p" | "li" | "blockquote" | "header" | "footer" | "table", true) => {
                if !out.ends_with('\n') {
                    out.push('\n');
                }
            }
            ("br", _) => out.push('\n'),
            _ => {}
        }
    }

    if !rest.is_empty() {
        out.push_str(&decode_html_entities(rest));
    }
    normalize_blank_lines(&out)
}

fn markdown_to_plain_text(md: &str) -> String {
    let parsed = match folio_core::markdown::parse_markdown_str(md) {
        Ok(p) => return html_to_plain_text(&p.html),
        Err(_) => md,
    };
    normalize_blank_lines(parsed)
}

fn tabular_to_markdown(headers: &[String], rows: &[Vec<String>]) -> String {
    let mut all_rows: Vec<Vec<String>> = Vec::with_capacity(rows.len() + 1);
    if !headers.is_empty() {
        all_rows.push(headers.to_vec());
    }
    for row in rows.iter().take(MAX_EXPORT_ROWS) {
        all_rows.push(row.clone());
    }
    format_gfm_table(&all_rows)
}

fn tabular_to_plain_text(headers: &[String], rows: &[Vec<String>]) -> String {
    let mut out = String::new();
    if !headers.is_empty() {
        out.push_str(&headers.join("\t"));
        out.push('\n');
    }
    for row in rows.iter().take(MAX_EXPORT_ROWS) {
        out.push_str(&row.join("\t"));
        out.push('\n');
    }
    out
}

fn pptx_to_markdown(slides: &[folio_core::PptxSlide]) -> String {
    let mut out = String::new();
    for (idx, slide) in slides.iter().enumerate() {
        if idx > 0 {
            out.push('\n');
        }
        let title_trimmed = slide.title.trim();
        if title_trimmed.is_empty() {
            out.push_str(&format!("## Slide {}\n\n", idx + 1));
        } else {
            out.push_str(&format!("## Slide {}: {title_trimmed}\n\n", idx + 1));
        }
        for tb in &slide.text_boxes {
            for para in &tb.paragraphs {
                let text: String = para.runs.iter().map(|r| r.text.as_str()).collect();
                let trimmed = text.trim();
                if trimmed.is_empty() || (tb.is_title && trimmed == title_trimmed) {
                    continue;
                }
                if let Some(level) = para.bullet_level {
                    let indent = (level as usize) * 2;
                    for _ in 0..indent {
                        out.push(' ');
                    }
                    out.push_str(&format!("- {trimmed}\n"));
                } else {
                    out.push_str(&format!("{trimmed}\n"));
                }
            }
            out.push('\n');
        }
        for table in &slide.tables {
            if !table.rows.is_empty() {
                out.push_str(&format_gfm_table(&table.rows));
                out.push('\n');
            }
        }
        let notes_trimmed = slide.notes.trim();
        if !notes_trimmed.is_empty() {
            for line in notes_trimmed.lines() {
                out.push_str(&format!("> Notes: {line}\n"));
            }
            out.push('\n');
        }
    }
    normalize_blank_lines(&out)
}

fn pptx_to_plain_text(slides: &[folio_core::PptxSlide]) -> String {
    let mut out = String::new();
    for (idx, slide) in slides.iter().enumerate() {
        if idx > 0 {
            out.push('\n');
        }
        let title_trimmed = slide.title.trim();
        if title_trimmed.is_empty() {
            out.push_str(&format!("Slide {}\n", idx + 1));
        } else {
            out.push_str(&format!("Slide {}: {title_trimmed}\n", idx + 1));
        }
        let body = pptx_slide_plain_text(slide);
        for line in body.lines() {
            if line.trim() == title_trimmed && !title_trimmed.is_empty() {
                continue;
            }
            out.push_str(line);
            out.push('\n');
        }
    }
    normalize_blank_lines(&out)
}

fn parse_csv_delimiter(csv_delimiter: Option<&str>) -> std::result::Result<char, String> {
    match csv_delimiter.unwrap_or(",") {
        "" | "," => Ok(','),
        ";" => Ok(';'),
        "\t" | "\\t" | "tab" => Ok('\t'),
        other => Err(format!(
            "Unsupported CSV delimiter '{other}'. Use ',', ';', or '\\t'."
        )),
    }
}

/// RFC 4180 CSV encoder with configurable delimiter.
fn rows_to_csv(headers: &[String], rows: &[Vec<String>], delimiter: char) -> String {
    let mut out = String::new();
    let write_row = |buf: &mut String, row: &[String]| {
        for (i, field) in row.iter().enumerate() {
            if i > 0 {
                buf.push(delimiter);
            }
            let needs_quote = field.contains(delimiter)
                || field.contains('"')
                || field.contains('\n')
                || field.contains('\r');
            if needs_quote {
                buf.push('"');
                for ch in field.chars() {
                    if ch == '"' {
                        buf.push_str("\"\"");
                    } else {
                        buf.push(ch);
                    }
                }
                buf.push('"');
            } else {
                buf.push_str(field);
            }
        }
        buf.push_str("\r\n");
    };
    if !headers.is_empty() {
        write_row(&mut out, headers);
    }
    for row in rows {
        write_row(&mut out, row);
    }
    out
}

fn rows_to_json(headers: &[String], rows: &[Vec<String>]) -> std::result::Result<String, String> {
    let max_cols = headers
        .len()
        .max(rows.iter().map(Vec::len).max().unwrap_or(0));
    let keys: Vec<String> = (0..max_cols)
        .map(|i| {
            headers
                .get(i)
                .map(|h| h.trim())
                .filter(|h| !h.is_empty())
                .map(|h| h.to_string())
                .unwrap_or_else(|| format!("col_{}", i + 1))
        })
        .collect();

    let mut records: Vec<serde_json::Value> = Vec::with_capacity(rows.len());
    for row in rows {
        let mut obj = serde_json::Map::with_capacity(max_cols);
        for (i, key) in keys.iter().enumerate() {
            let val = row.get(i).cloned().unwrap_or_default();
            obj.insert(key.clone(), serde_json::Value::String(val));
        }
        records.push(serde_json::Value::Object(obj));
    }

    serde_json::to_string_pretty(&records).map_err(|e| format!("JSON serialization failed: {e}"))
}

fn load_tabular_for_export(
    path: &Path,
    kind: DocKind,
    active_sheet: usize,
    limit: usize,
) -> std::result::Result<(Vec<String>, Vec<Vec<String>>), String> {
    match kind {
        DocKind::Csv => read_csv_rows(path, b',', limit),
        DocKind::Tsv => read_csv_rows(path, b'\t', limit),
        DocKind::Spreadsheet => {
            let mut wb = tabular::WorkbookState::open(path).map_err(|e| e.to_string())?;
            let idx = if active_sheet < wb.sheets.len() {
                active_sheet
            } else {
                0
            };
            read_workbook_sheet_rows(&mut wb, idx, limit)
        }
        _ => Err("Document is not tabular.".into()),
    }
}

fn convert_document_for_export(
    path: &Path,
    kind: DocKind,
    active_sheet: usize,
    format: &str,
    csv_delimiter: Option<&str>,
) -> std::result::Result<String, String> {
    let fmt = format.trim().to_ascii_lowercase();
    match fmt.as_str() {
        "markdown" => match kind {
            DocKind::Markdown => std::fs::read_to_string(path).map_err(|e| e.to_string()),
            DocKind::Docx => {
                let parsed = docx::parse_docx_file(path).map_err(|e| e.to_string())?;
                Ok(html_to_markdown(&parsed.html))
            }
            DocKind::Pptx => {
                let deck = pptx::parse_pptx_file(path).map_err(|e| e.to_string())?;
                Ok(pptx_to_markdown(&deck.slides))
            }
            DocKind::Csv | DocKind::Tsv | DocKind::Spreadsheet => {
                let (headers, rows) = load_tabular_for_export(path, kind, active_sheet, MAX_EXPORT_ROWS)?;
                Ok(tabular_to_markdown(&headers, &rows))
            }
            DocKind::Json | DocKind::Pdf | DocKind::Image | DocKind::Zip => {
                Err("Export to markdown is not supported for this document type.".into())
            }
        },
        "text" => match kind {
            DocKind::Json => std::fs::read_to_string(path).map_err(|e| e.to_string()),
            DocKind::Markdown => {
                let raw = std::fs::read_to_string(path).map_err(|e| e.to_string())?;
                Ok(markdown_to_plain_text(&raw))
            }
            DocKind::Docx => {
                let parsed = docx::parse_docx_file(path).map_err(|e| e.to_string())?;
                Ok(html_to_plain_text(&parsed.html))
            }
            DocKind::Pptx => {
                let deck = pptx::parse_pptx_file(path).map_err(|e| e.to_string())?;
                Ok(pptx_to_plain_text(&deck.slides))
            }
            DocKind::Csv | DocKind::Tsv | DocKind::Spreadsheet => {
                let (headers, rows) = load_tabular_for_export(path, kind, active_sheet, MAX_EXPORT_ROWS)?;
                Ok(tabular_to_plain_text(&headers, &rows))
            }
            DocKind::Pdf | DocKind::Image | DocKind::Zip => {
                Err("Export to plain text is not supported for this document type.".into())
            }
        },
        "csv" => match kind {
            DocKind::Csv | DocKind::Tsv | DocKind::Spreadsheet => {
                let delim = parse_csv_delimiter(csv_delimiter)?;
                let (headers, rows) = load_tabular_for_export(path, kind, active_sheet, MAX_EXPORT_ROWS)?;
                Ok(rows_to_csv(&headers, &rows, delim))
            }
            _ => Err("CSV export is only supported for tabular documents.".into()),
        },
        "json" => match kind {
            DocKind::Csv | DocKind::Tsv | DocKind::Spreadsheet => {
                let (headers, rows) = load_tabular_for_export(path, kind, active_sheet, MAX_EXPORT_ROWS)?;
                rows_to_json(&headers, &rows)
            }
            _ => Err("JSON export is only supported for tabular documents.".into()),
        },
        other => Err(format!(
            "Unsupported export format '{other}'. Expected 'markdown', 'text', 'csv', or 'json'."
        )),
    }
}

#[tauri::command]
pub async fn export_document_as(
    doc_id: String,
    format: String,
    save_path: String,
    csv_delimiter: Option<String>,
    state: State<'_, AppState>,
) -> std::result::Result<SaveResponse, String> {
    let (source_path, kind, active_sheet) = {
        let sessions = state
            .sessions
            .lock()
            .map_err(|_| "State lock poisoned".to_string())?;
        let doc = sessions
            .get(&doc_id)
            .ok_or_else(|| format!("Document not found: {doc_id}"))?;
        let active_sheet = match &doc.backend {
            SessionBackend::Workbook(wb) => wb.cached.as_ref().map(|c| c.sheet_index).unwrap_or(0),
            _ => 0,
        };
        (doc.path.clone(), doc.metadata.kind, active_sheet)
    };

    let dest_trimmed = save_path.trim().to_string();
    if dest_trimmed.is_empty() {
        return Err("Export destination path cannot be empty.".into());
    }
    let dest_path = PathBuf::from(dest_trimmed);

    tauri::async_runtime::spawn_blocking(move || {
        let content = convert_document_for_export(
            &source_path,
            kind,
            active_sheet,
            &format,
            csv_delimiter.as_deref(),
        )?;
        atomic_save_with_backup(None, &dest_path, false, |tmp| {
            std::fs::write(tmp, content.as_bytes())?;
            Ok(())
        })
        .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("Export worker panicked: {e}"))?
}

#[cfg(all(feature = "byok", target_os = "macos"))]
mod chat_keychain {
    use security_framework::passwords;

    const SERVICE: &str = "com.folio.app.chat";
    const ACCOUNT: &str = "openai-compatible-api-key";
    const ITEM_NOT_FOUND: i32 = -25300;

    pub fn set(key: &str) -> Result<(), String> {
        passwords::set_generic_password(SERVICE, ACCOUNT, key.as_bytes())
            .map_err(|_| "Could not save the key in macOS Keychain.".into())
    }

    pub fn read() -> Result<Option<String>, String> {
        match passwords::get_generic_password(SERVICE, ACCOUNT) {
            Ok(bytes) => String::from_utf8(bytes)
                .map(Some)
                .map_err(|_| "Invalid stored key.".into()),
            Err(e) if e.code() == ITEM_NOT_FOUND => Ok(None),
            Err(_) => Err("Could not read macOS Keychain.".into()),
        }
    }

    pub fn delete() -> Result<(), String> {
        match passwords::delete_generic_password(SERVICE, ACCOUNT) {
            Ok(()) => Ok(()),
            Err(e) if e.code() == ITEM_NOT_FOUND => Ok(()),
            Err(_) => Err("Could not remove the key from macOS Keychain.".into()),
        }
    }
}

#[cfg(not(all(feature = "byok", target_os = "macos")))]
mod chat_keychain {
    pub fn set(_: &str) -> Result<(), String> {
        Err("Keychain is unavailable in this build.".into())
    }
    pub fn read() -> Result<Option<String>, String> {
        Ok(None)
    }
    pub fn delete() -> Result<(), String> {
        Err("Keychain is unavailable in this build.".into())
    }
}

#[cfg(feature = "byok")]
pub(crate) use chat_keychain::read as read_chat_key;

#[tauri::command]
pub async fn chat_keychain_set(key: String) -> std::result::Result<(), String> {
    let key = key.trim();
    if key.is_empty() || key.contains(char::is_control) {
        return Err("Enter a valid API key.".into());
    }
    chat_keychain::set(key)
}

#[tauri::command]
pub async fn chat_keychain_status() -> std::result::Result<bool, String> {
    chat_keychain::read().map(|key| key.is_some())
}

#[tauri::command]
pub async fn chat_keychain_delete() -> std::result::Result<(), String> {
    chat_keychain::delete()
}

#[cfg(all(feature = "byok", target_os = "macos"))]
mod esign_keychain {
    use security_framework::passwords;

    const SERVICE: &str = "com.folio.app.esign";
    const ACCOUNT: &str = "saved-signature";
    const ITEM_NOT_FOUND: i32 = -25300;

    pub fn set(data: &str) -> Result<(), String> {
        passwords::set_generic_password(SERVICE, ACCOUNT, data.as_bytes())
            .map_err(|_| "Could not save signature in macOS Keychain.".into())
    }

    pub fn read() -> Result<Option<String>, String> {
        match passwords::get_generic_password(SERVICE, ACCOUNT) {
            Ok(bytes) => String::from_utf8(bytes)
                .map(Some)
                .map_err(|_| "Invalid stored signature data.".into()),
            Err(e) if e.code() == ITEM_NOT_FOUND => Ok(None),
            Err(_) => Err("Could not read signature from macOS Keychain.".into()),
        }
    }

    pub fn delete() -> Result<(), String> {
        match passwords::delete_generic_password(SERVICE, ACCOUNT) {
            Ok(()) => Ok(()),
            Err(e) if e.code() == ITEM_NOT_FOUND => Ok(()),
            Err(_) => Err("Could not remove signature from macOS Keychain.".into()),
        }
    }
}

#[cfg(not(all(feature = "byok", target_os = "macos")))]
mod esign_keychain {
    pub fn set(_: &str) -> Result<(), String> {
        Err("Keychain is unavailable in this build.".into())
    }
    pub fn read() -> Result<Option<String>, String> {
        Ok(None)
    }
    pub fn delete() -> Result<(), String> {
        Err("Keychain is unavailable in this build.".into())
    }
}

const MAX_ESIGN_KEYCHAIN_BYTES: usize = 512 * 1024;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileInfo {
    pub path: String,
    pub file_name: String,
    pub parent_dir: String,
    pub extension: String,
    pub size_bytes: u64,
    pub created_ms: Option<u64>,
    pub modified_ms: Option<u64>,
    pub is_readonly: bool,
    pub encoding: String,
    pub kind: Option<String>,
}

fn system_time_to_ms(t: SystemTime) -> Option<u64> {
    t.duration_since(UNIX_EPOCH)
        .ok()
        .map(|d| d.as_millis() as u64)
}

fn detect_encoding_hint(path: &Path) -> String {
    use std::io::Read;
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    if matches!(
        ext.as_str(),
        "pdf" | "docx" | "xlsx" | "xlsm" | "xls" | "ods" | "pptx" | "zip" | "png" | "jpg"
            | "jpeg" | "webp" | "gif" | "bmp" | "tiff" | "tif" | "avif" | "ico"
    ) {
        return "Binary".to_string();
    }
    let Ok(mut f) = std::fs::File::open(path) else {
        return "Unknown".to_string();
    };
    let mut buf = vec![0u8; 4096];
    let n = f.read(&mut buf).unwrap_or(0);
    let sample = &buf[..n];
    if sample.starts_with(&[0xEF, 0xBB, 0xBF]) {
        return "UTF-8 (BOM)".to_string();
    }
    if sample.starts_with(&[0xFF, 0xFE]) {
        return "UTF-16 LE".to_string();
    }
    if sample.starts_with(&[0xFE, 0xFF]) {
        return "UTF-16 BE".to_string();
    }
    if std::str::from_utf8(sample).is_ok() {
        return if sample.is_ascii() {
            "ASCII / UTF-8".to_string()
        } else {
            "UTF-8".to_string()
        };
    }
    "Binary / Unknown".to_string()
}

#[tauri::command]
pub async fn get_file_info(path: String) -> Result<FileInfo> {
    tauri::async_runtime::spawn_blocking(move || -> Result<FileInfo> {
        let canonical = validate_input_file(Path::new(&path))?;
        let meta = std::fs::metadata(&canonical)?;
        let file_name = canonical
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("Untitled")
            .to_string();
        let parent_dir = canonical
            .parent()
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_default();
        let extension = canonical
            .extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
            .unwrap_or_default();
        let kind = detect_doc_kind(&canonical)
            .ok()
            .map(|k| doc_kind_label(k).to_string());
        Ok(FileInfo {
            path: canonical.to_string_lossy().into_owned(),
            file_name,
            parent_dir,
            extension,
            size_bytes: meta.len(),
            created_ms: meta.created().ok().and_then(system_time_to_ms),
            modified_ms: meta.modified().ok().and_then(system_time_to_ms),
            is_readonly: meta.permissions().readonly(),
            encoding: detect_encoding_hint(&canonical),
            kind,
        })
    })
    .await
    .map_err(|e| ViewerError::Parse(format!("Worker panicked: {e}")))?
}

#[tauri::command]
pub async fn reveal_in_finder(path: String) -> Result<()> {
    let canonical = validate_input_file(Path::new(&path))?;
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg("-R")
            .arg(&canonical)
            .spawn()
            .map_err(|e| ViewerError::Parse(format!("Could not reveal in Finder: {e}")))?;
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = canonical;
    }
    Ok(())
}

#[tauri::command]
pub async fn open_zip_archive(path: String) -> Result<ZipArchiveInfo> {
    tauri::async_runtime::spawn_blocking(move || archive::list_zip_archive(Path::new(&path)))
        .await
        .map_err(|e| ViewerError::Parse(format!("Worker panicked: {e}")))?
}

#[tauri::command]
pub async fn extract_zip_entry_to_temp(
    zip_path: String,
    entry_path: String,
) -> Result<String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<String> {
        let dir = std::env::temp_dir()
            .join("folio-zip-preview")
            .join(Uuid::new_v4().to_string());
        let extracted = archive::extract_zip_entry_to_dir(Path::new(&zip_path), &entry_path, &dir)?;
        Ok(extracted.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| ViewerError::Parse(format!("Worker panicked: {e}")))?
}

#[tauri::command]
pub async fn extract_zip_all(zip_path: String, dest_dir: String) -> Result<usize> {
    tauri::async_runtime::spawn_blocking(move || {
        archive::extract_zip_all_safe(Path::new(&zip_path), Path::new(&dest_dir))
    })
    .await
    .map_err(|e| ViewerError::Parse(format!("Worker panicked: {e}")))?
}

#[tauri::command]
pub async fn export_files_to_zip(
    paths: Vec<String>,
    dest_zip_path: String,
) -> Result<ZipExportResult> {
    tauri::async_runtime::spawn_blocking(move || {
        let path_bufs: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
        archive::export_files_to_zip_archive_no_clobber(&path_bufs, Path::new(&dest_zip_path), true)
    })
    .await
    .map_err(|e| ViewerError::Parse(format!("Worker panicked: {e}")))?
}

#[tauri::command]
pub async fn esign_keychain_set(data: String) -> std::result::Result<(), String> {
    let trimmed = data.trim();
    if trimmed.is_empty() {
        return Err("Signature data cannot be empty.".into());
    }
    if trimmed.len() > MAX_ESIGN_KEYCHAIN_BYTES {
        return Err("Signature image is too large to store in Keychain (max 512 KB).".into());
    }
    esign_keychain::set(trimmed)
}

#[tauri::command]
pub async fn esign_keychain_get() -> std::result::Result<Option<String>, String> {
    esign_keychain::read()
}

#[tauri::command]
pub async fn esign_keychain_delete() -> std::result::Result<(), String> {
    esign_keychain::delete()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn json_sessions_round_trip_geojson_and_preserve_invalid_input() {
        let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
        std::fs::create_dir(&dir).unwrap();
        let src = dir.join("map.geojson");
        let dest = dir.join("copy.json");
        let original = r#"{"type":"Point","coordinates":[1,2]}"#;
        std::fs::write(&src, original).unwrap();
        let state = AppState::default();
        tauri::async_runtime::block_on(async {
            let doc = open_session(src.to_string_lossy().into_owned(), &state).await.unwrap();
            assert_eq!(doc.metadata.kind, DocKind::Json);
            assert_eq!(doc.metadata.size_bytes as usize, original.len());
            assert_eq!(doc.metadata.headings[0].text, "type");
            let initial = serde_json::to_value(doc.initial).unwrap();
            assert_eq!(initial["kind"], "json");
            assert_eq!(initial["raw"], original);
            assert_eq!(initial["count"], 2);
            let id = doc.metadata.doc_id;
            let copy = Some(dest.to_string_lossy().into_owned());
            save_json_session(&state, &id, "{", copy).unwrap();
            assert_eq!(std::fs::read_to_string(&src).unwrap(), original);
            let draft = open_session(dest.to_string_lossy().into_owned(), &state).await.unwrap();
            assert!(draft.metadata.headings.is_empty());
            let saved = save_json_session(&state, &id, "[1,2]", None).unwrap();
            assert_eq!(std::fs::read_to_string(saved.backup_path.unwrap()).unwrap(), original);
            assert_eq!(std::fs::read_to_string(&src).unwrap(), "[1,2]");
        });
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn table_import_reads_csv_and_first_xlsx_sheet_as_json() {
        let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
        std::fs::create_dir(&dir).unwrap();
        let csv = "name,code\nAda,001\n";
        std::fs::write(dir.join("data.csv"), csv).unwrap();
        std::fs::write(dir.join("data.xlsx"), tabular::csv_to_xlsx(csv).unwrap()).unwrap();
        for name in ["data.csv", "data.xlsx"] {
            let path = dir.join(name).to_string_lossy().into_owned();
            let raw = tauri::async_runtime::block_on(import_json_table(path)).unwrap();
            let data: serde_json::Value = serde_json::from_str(&raw).unwrap();
            assert_eq!(data, serde_json::json!([{"name":"Ada", "code":"001"}]));
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn inspection_and_new_file_commands_preserve_existing_files() {
        let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("../tests/fixtures/sample.pdf");
        let dest = std::env::temp_dir().join(format!("{}.pdf", Uuid::new_v4()));
        let path = dest.to_string_lossy().into_owned();
        let bytes = std::fs::read(src).unwrap();
        tauri::async_runtime::block_on(async {
            write_binary_file(path.clone(), BASE64.encode(&bytes), Some(true)).await.unwrap();
            let report = serde_json::to_value(inspect_pdf(path.clone()).await.unwrap()).unwrap();
            assert_eq!(report["pageCount"], 1);
            assert_eq!(report["textPages"], 1);
            assert_eq!(report["pagesNeedingOcr"][0], 1);
            let result = write_binary_file(path, BASE64.encode("replacement"), Some(true)).await;
            assert!(result.is_err());
        });
        assert_eq!(std::fs::read(&dest).unwrap(), bytes);
        std::fs::remove_file(dest).unwrap();
    }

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

    #[test]
    fn search_folder_skips_ignored_dirs_sorts_by_match_count_and_respects_max_results() {
        let dir = std::env::temp_dir().join(format!("folio-search-test-{}", Uuid::new_v4()));
        std::fs::create_dir_all(dir.join("notes/sub")).unwrap();
        std::fs::create_dir_all(dir.join(".git")).unwrap();
        std::fs::create_dir_all(dir.join("node_modules/pkg")).unwrap();
        std::fs::create_dir_all(dir.join("target/debug")).unwrap();
        std::fs::create_dir_all(dir.join("dist")).unwrap();
        std::fs::create_dir_all(dir.join("build")).unwrap();
        std::fs::create_dir_all(dir.join(".folio-backups")).unwrap();
        std::fs::create_dir_all(dir.join(".hidden")).unwrap();

        std::fs::write(
            dir.join("notes/one.md"),
            "# Architecture\nFolio handles fast search.\n",
        )
        .unwrap();
        std::fs::write(
            dir.join("notes/sub/many.txt"),
            "Folio one\nfolio two\nFOLIO three\n",
        )
        .unwrap();
        std::fs::write(dir.join("data.csv"), "app,notes\nFolio,fast\n").unwrap();
        // Unsupported extension should be ignored.
        std::fs::write(dir.join("skip.bin"), "Folio binary").unwrap();
        // All excluded directories should be skipped.
        for ignored in [
            ".git/config",
            "node_modules/pkg/readme.md",
            "target/debug/out.txt",
            "dist/bundle.txt",
            "build/log.txt",
            ".folio-backups/old.md",
            ".hidden/secret.md",
        ] {
            std::fs::write(dir.join(ignored), "Folio ignored").unwrap();
        }

        let resp = search_folder_impl(&dir, "folio", None).unwrap();
        assert_eq!(resp.scanned_files, 3);
        assert!(!resp.truncated);
        assert_eq!(resp.hits.len(), 3);
        assert_eq!(resp.hits[0].file_name, "many.txt");
        assert_eq!(resp.hits[0].match_count, 3);
        assert_eq!(resp.hits[0].kind, "text");
        assert_eq!(resp.hits[1].file_name, "data.csv");
        assert_eq!(resp.hits[1].match_count, 1);
        assert_eq!(resp.hits[2].file_name, "one.md");
        assert_eq!(resp.hits[2].match_count, 1);
        assert!(resp.hits[2].location.contains("Architecture"));
        assert!(resp.hits[0].doc_id.is_none());

        // max_results truncates and marks truncated = true.
        let capped = search_folder_impl(&dir, "folio", Some(1)).unwrap();
        assert_eq!(capped.hits.len(), 1);
        assert!(capped.truncated);
        assert_eq!(capped.hits[0].file_name, "many.txt");

        // Empty query returns empty without scanning.
        let empty = search_folder_impl(&dir, "   ", None).unwrap();
        assert_eq!(empty.scanned_files, 0);
        assert!(empty.hits.is_empty());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn search_folder_enforces_depth_limit_and_handles_unicode_snippets() {
        let dir = std::env::temp_dir().join(format!("folio-depth-test-{}", Uuid::new_v4()));
        // depth 0 = root, depth 5 = d1/d2/d3/d4/d5 (included), depth 6 = excluded.
        let d5 = dir.join("d1/d2/d3/d4/d5");
        let d6 = d5.join("d6");
        std::fs::create_dir_all(&d6).unwrap();

        let long_line = format!(
            "{} needle {}",
            "alpha ".repeat(25),
            "omega ".repeat(25)
        );
        std::fs::write(d5.join("ok.md"), format!("café {long_line}")).unwrap();
        std::fs::write(d6.join("too-deep.md"), "needle buried").unwrap();

        let resp = search_folder_impl(&dir, "needle", None).unwrap();
        assert_eq!(resp.scanned_files, 1);
        assert_eq!(resp.hits.len(), 1);
        assert!(resp.hits[0].snippet.contains("needle"));
        assert!(resp.hits[0].snippet.len() <= SNIPPET_MAX_CHARS + 16);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn search_folder_finds_matches_in_office_fixtures() {
        let fixtures = Path::new(env!("CARGO_MANIFEST_DIR")).join("../tests/fixtures");
        if !fixtures.exists() {
            return;
        }
        let resp_docx = search_folder_impl(&fixtures, "the", Some(50)).unwrap();
        assert!(resp_docx.scanned_files > 0);
        assert!(!resp_docx.hits.is_empty());
        assert!(
            resp_docx
                .hits
                .iter()
                .any(|h| matches!(h.kind.as_str(), "docx" | "spreadsheet" | "pptx" | "csv"))
        );
    }

    #[test]
    fn export_helpers_convert_markdown_text_csv_and_json() {
        // DOCX HTML -> Markdown
        let html = "<div class=\"docx-page\"><h1>Report</h1><p>Status: <strong>green</strong> and <em>ready</em>.</p><ul><li>One</li><li>Two</li></ul><table><thead><tr><th>Name</th><th>Role</th></tr></thead><tbody><tr><td>Alice</td><td>Lead</td></tr></tbody></table></div>";
        let md = html_to_markdown(html);
        assert!(md.contains("# Report"), "{md}");
        assert!(md.contains("**green**"), "{md}");
        assert!(md.contains("*ready*"), "{md}");
        assert!(md.contains("- One"), "{md}");
        assert!(md.contains("| Name | Role |"), "{md}");
        assert!(md.contains("| Alice | Lead |"), "{md}");

        // DOCX HTML -> Plain Text
        let txt = html_to_plain_text(html);
        assert!(txt.contains("Report"), "{txt}");
        assert!(txt.contains("Status: green and ready."), "{txt}");
        assert!(txt.contains("Alice\tLead"), "{txt}");
        assert!(!txt.contains("<strong>"), "{txt}");

        // Markdown -> Plain Text
        let md_txt = markdown_to_plain_text("# Title\n\nSee **Folio** [docs](https://example.com).");
        assert!(md_txt.contains("Title"), "{md_txt}");
        assert!(md_txt.contains("See Folio docs."), "{md_txt}");
        assert!(!md_txt.contains("**"), "{md_txt}");

        // Tabular -> GFM Markdown
        let headers = vec!["Name".to_string(), "".to_string(), "Notes".to_string()];
        let rows = vec![
            vec!["Alice".to_string(), "42".to_string(), "a;b \"quoted\"".to_string()],
            vec!["Bob".to_string(), "7".to_string(), "line1\nline2".to_string()],
        ];
        let tbl_md = tabular_to_markdown(&headers, &rows);
        assert!(tbl_md.contains("| Name |  | Notes |"), "{tbl_md}");
        assert!(tbl_md.contains("| --- | --- | --- |"), "{tbl_md}");
        assert!(tbl_md.contains("| Alice | 42 | a;b \"quoted\" |"), "{tbl_md}");

        // CSV with semicolon delimiter + RFC 4180 quoting
        let delim = parse_csv_delimiter(Some(";")).unwrap();
        assert_eq!(delim, ';');
        let csv_out = rows_to_csv(&headers, &rows, delim);
        assert_eq!(
            csv_out,
            "Name;;Notes\r\nAlice;42;\"a;b \"\"quoted\"\"\"\r\nBob;7;\"line1\nline2\"\r\n"
        );
        assert_eq!(parse_csv_delimiter(None).unwrap(), ',');
        assert_eq!(parse_csv_delimiter(Some("\\t")).unwrap(), '\t');
        assert!(parse_csv_delimiter(Some("|")).is_err());

        // JSON with fallback header keys (col_1, col_2...)
        let json_out = rows_to_json(&headers, &rows).unwrap();
        let parsed: serde_json::Value = serde_json::from_str(&json_out).unwrap();
        let arr = parsed.as_array().unwrap();
        assert_eq!(arr.len(), 2);
        assert_eq!(arr[0]["Name"], "Alice");
        assert_eq!(arr[0]["col_2"], "42");
        assert_eq!(arr[1]["Notes"], "line1\nline2");

        // PPTX -> Markdown
        let slide = folio_core::PptxSlide {
            index: 0,
            source_path: "ppt/slides/slide1.xml".into(),
            title: "Overview".into(),
            background_color: None,
            text_boxes: vec![folio_core::PptxTextBox {
                id: "tb-1".into(),
                x_pct: None,
                y_pct: None,
                w_pct: None,
                h_pct: None,
                is_title: false,
                paragraphs: vec![folio_core::PptxParagraph {
                    runs: vec![folio_core::PptxRun {
                        text: "Fast viewer".into(),
                        bold: false,
                        italic: false,
                        font_size_pt: None,
                        color: None,
                        bullet_level: Some(0),
                        align: None,
                    }],
                    bullet_level: Some(0),
                    align: None,
                }],
            }],
            tables: vec![],
            images: vec![],
            notes: "Keep it brief".into(),
        };
        let deck_md = pptx_to_markdown(&[slide]);
        assert!(deck_md.contains("## Slide 1: Overview"), "{deck_md}");
        assert!(deck_md.contains("- Fast viewer"), "{deck_md}");
        assert!(deck_md.contains("> Notes: Keep it brief"), "{deck_md}");
    }

    #[test]
    fn search_open_documents_returns_doc_id_and_sorted_hits() {
        let dir = std::env::temp_dir().join(format!("folio-open-search-{}", Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let p1 = dir.join("alpha.md");
        let p2 = dir.join("beta.csv");
        std::fs::write(&p1, "rust rust rust").unwrap();
        std::fs::write(&p2, "lang\nrust\n").unwrap();

        let hits = search_open_documents_impl(
            vec![
                ("id-1".into(), p1, "alpha.md".into(), DocKind::Markdown),
                ("id-2".into(), p2, "beta.csv".into(), DocKind::Csv),
            ],
            "RUST",
        );
        assert_eq!(hits.len(), 2);
        assert_eq!(hits[0].doc_id.as_deref(), Some("id-1"));
        assert_eq!(hits[0].match_count, 3);
        assert_eq!(hits[1].doc_id.as_deref(), Some("id-2"));
        assert_eq!(hits[1].match_count, 1);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn convert_document_for_export_rejects_unsupported_combinations() {
        let dir = std::env::temp_dir().join(format!("folio-exp-err-{}", Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let md_path = dir.join("doc.md");
        std::fs::write(&md_path, "# Hi\n").unwrap();
        assert!(convert_document_for_export(&md_path, DocKind::Markdown, 0, "csv", None).is_err());
        assert!(convert_document_for_export(&md_path, DocKind::Markdown, 0, "json", None).is_err());
        assert!(convert_document_for_export(&md_path, DocKind::Markdown, 0, "xml", None).is_err());
        assert!(convert_document_for_export(&md_path, DocKind::Pdf, 0, "markdown", None).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn installed_pandoc_converts_to_a_new_file_only() {
        if find_pandoc_binary().is_none() {
            return;
        }
        let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
        std::fs::create_dir(&dir).unwrap();
        let md = dir.join("note.md");
        let html = dir.join("note.html");
        std::fs::write(&md, "# Test conversion").unwrap();
        let convert = || convert_with_pandoc(
            md.to_string_lossy().into_owned(),
            html.to_string_lossy().into_owned(),
            "html5".into(),
        );
        tauri::async_runtime::block_on(convert()).unwrap();
        assert!(std::fs::read_to_string(&html).unwrap().contains("Test conversion"));
        assert!(tauri::async_runtime::block_on(convert()).is_err());
        assert_eq!(std::fs::read_to_string(&md).unwrap(), "# Test conversion");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn pandoc_helpers_validate_formats_and_parse_version() {
        assert!(is_safe_pandoc_format("docx"));
        assert!(is_safe_pandoc_format("gfm+hard_line_breaks"));
        assert!(is_safe_pandoc_format("html5"));
        assert!(!is_safe_pandoc_format(""));
        assert!(!is_safe_pandoc_format("--lua-filter=evil.lua"));
        assert!(!is_safe_pandoc_format("docx;rm -rf /"));
        assert_eq!(
            parse_pandoc_version(b"pandoc 3.1.11\nFeatures: +server +lua\n"),
            Some("pandoc 3.1.11".to_string())
        );
        assert_eq!(parse_pandoc_version(b"\n  \n"), None);
    }

    #[test]
    fn bundled_samples_exist_parse_and_copy_without_clobber() {
        let bundled_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("resources")
            .join("samples");
        let items = list_samples_in_dir(&bundled_dir);
        assert_eq!(items.len(), 3, "Expected exactly 3 bundled sample files");

        let total_bytes: u64 = items.iter().map(|i| i.size_bytes).sum();
        assert!(total_bytes < 150 * 1024, "Bundled samples exceed 150 KB: {total_bytes}");

        for item in &items {
            let p = Path::new(&item.path);
            match item.kind {
                DocKind::Markdown => {
                    let md = markdown::parse_markdown_file(p).unwrap();
                    assert!(md.raw_markdown.contains("Harbor Lantern"));
                }
                DocKind::Csv => {
                    let idx = tabular::CsvIndex::build(p, b',').unwrap();
                    assert!(idx.data_row_count > 0);
                    let raw = std::fs::read_to_string(p).unwrap();
                    assert!(raw.contains("Harbor Lantern"));
                }
                DocKind::Pdf => {
                    let size = pdf::validate_pdf_size(p).unwrap();
                    assert!(size > 0);
                    let raw = std::fs::read(p).unwrap();
                    assert!(raw.starts_with(b"%PDF-"));
                }
                other => panic!("Unexpected bundled sample kind: {other:?}"),
            }
        }

        let tmp = std::env::temp_dir().join(format!("folio-samples-copy-{}", Uuid::new_v4()));
        let first = copy_sample_no_clobber(&bundled_dir, &tmp, "Welcome to Folio.md").unwrap();
        std::fs::write(&first, "# User edited copy\n").unwrap();
        let second = copy_sample_no_clobber(&bundled_dir, &tmp, "Welcome to Folio.md").unwrap();
        assert_eq!(first, second);
        assert_eq!(
            std::fs::read_to_string(&second).unwrap(),
            "# User edited copy\n",
            "Repeated open must not overwrite edited copy"
        );
        assert!(copy_sample_no_clobber(&bundled_dir, &tmp, "../Cargo.toml").is_err());
        assert!(copy_sample_no_clobber(&bundled_dir, &tmp, "sub/file.md").is_err());
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
