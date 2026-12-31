use crate::state::{AppState, SessionBackend, SessionDocument};
use folio_core::security::validate_input_file;
use folio_core::{
    detect_doc_kind, docx, markdown, pdf, tabular, DocKind, DocumentMetadata, InitialContent,
    OpenDocumentResponse, Result, SheetPage, ViewerError,
};
use std::path::PathBuf;
use tauri::State;
use uuid::Uuid;

#[tauri::command]
pub fn uses_native_vibrancy() -> bool {
    cfg!(all(target_os = "macos", feature = "oss"))
}

fn sample_dir_candidates(home: &std::path::Path) -> Vec<PathBuf> {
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
    let size_bytes = std::fs::metadata(&canonical)?.len();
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
                let md = markdown::parse_markdown_file(&parsed_path)?;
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
            metadata: metadata.clone(),
            backend,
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
