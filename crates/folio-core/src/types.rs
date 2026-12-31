use crate::error::{Result, ViewerError};
use serde::Serialize;
use std::fs::File;
use std::io::Read;
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum DocKind {
    Markdown,
    Csv,
    Tsv,
    Spreadsheet,
    Docx,
    Pdf,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HeadingItem {
    pub level: u8,
    pub text: String,
    pub id: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SheetInfo {
    pub index: usize,
    pub name: String,
    pub row_count: usize,
    pub col_count: usize,
    pub hidden: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentMetadata {
    pub doc_id: String,
    pub file_name: String,
    pub size_bytes: u64,
    pub kind: DocKind,
    pub sheets: Vec<SheetInfo>,
    pub headings: Vec<HeadingItem>,
    pub has_media: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum InitialContent {
    Markdown {
        html: String,
        headings: Vec<HeadingItem>,
    },
    Docx {
        html: String,
        headings: Vec<HeadingItem>,
    },
    Tabular {
        sheets: Vec<SheetInfo>,
    },
    #[serde(rename_all = "camelCase")]
    Pdf {
        stream_url: String,
        size_bytes: u64,
    },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenDocumentResponse {
    pub metadata: DocumentMetadata,
    pub initial: InitialContent,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SheetPage {
    pub sheet_index: usize,
    pub offset: usize,
    pub total_rows: usize,
    pub matched_rows: usize,
    pub col_count: usize,
    pub headers: Vec<String>,
    pub rows: Vec<Vec<String>>,
}

/// Detect format using magic bytes and extension fallback.
pub fn detect_doc_kind(path: &Path) -> Result<DocKind> {
    let mut header = [0u8; 8];
    let n = File::open(path)?.read(&mut header)?;
    let slice = &header[..n];

    if slice.starts_with(b"%PDF-") {
        return Ok(DocKind::Pdf);
    }

    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    if slice.starts_with(&[0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]) && ext == "xls" {
        return Ok(DocKind::Spreadsheet);
    }

    match ext.as_str() {
        "md" | "mdx" | "markdown" => Ok(DocKind::Markdown),
        "csv" => Ok(DocKind::Csv),
        "tsv" => Ok(DocKind::Tsv),
        "xlsx" | "xlsm" | "xls" | "ods" => Ok(DocKind::Spreadsheet),
        "docx" => Ok(DocKind::Docx),
        "pdf" => Err(ViewerError::Parse(
            "File has .pdf extension but invalid PDF header".into(),
        )),
        other => Err(ViewerError::UnsupportedFormat(if other.is_empty() {
            "unknown".into()
        } else {
            other.into()
        })),
    }
}
