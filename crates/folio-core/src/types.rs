use crate::error::{Result, ViewerError};
use serde::{Deserialize, Serialize};
use std::fs::File;
use std::io::Read;
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DocKind {
    Json,
    Markdown,
    Csv,
    Tsv,
    Spreadsheet,
    Docx,
    Pdf,
    Pptx,
    Image,
    Zip,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeadingItem {
    pub level: u8,
    pub text: String,
    pub id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SheetInfo {
    pub index: usize,
    pub name: String,
    pub row_count: usize,
    pub col_count: usize,
    pub hidden: bool,
    pub has_header: bool,
    pub frozen_rows: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PptxRun {
    pub text: String,
    pub bold: bool,
    pub italic: bool,
    pub font_size_pt: Option<f64>,
    pub color: Option<String>,
    pub bullet_level: Option<u8>,
    pub align: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PptxParagraph {
    pub runs: Vec<PptxRun>,
    pub bullet_level: Option<u8>,
    pub align: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PptxTextBox {
    pub id: String,
    pub x_pct: Option<f64>,
    pub y_pct: Option<f64>,
    pub w_pct: Option<f64>,
    pub h_pct: Option<f64>,
    pub is_title: bool,
    pub paragraphs: Vec<PptxParagraph>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PptxTable {
    pub rows: Vec<Vec<String>>,
    pub x_pct: Option<f64>,
    pub y_pct: Option<f64>,
    pub w_pct: Option<f64>,
    pub h_pct: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PptxImage {
    pub data_uri: String,
    pub x_pct: Option<f64>,
    pub y_pct: Option<f64>,
    pub w_pct: Option<f64>,
    pub h_pct: Option<f64>,
    pub alt: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PptxSlide {
    pub index: usize,
    pub source_path: String,
    pub title: String,
    pub background_color: Option<String>,
    pub text_boxes: Vec<PptxTextBox>,
    pub tables: Vec<PptxTable>,
    pub images: Vec<PptxImage>,
    pub notes: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PptxSlideEdit {
    /// 0-based index into the source presentation's slide order, or None for a newly added slide.
    pub source_index: Option<usize>,
    pub title: String,
    /// Plain text paragraphs for the slide body.
    pub body_paragraphs: Vec<String>,
    pub notes: String,
    pub background_color: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CellEdit {
    /// Defaults to the active sheet for older clients.
    pub sheet_index: Option<usize>,
    /// 0-based absolute sheet row index (0 = first row / header row).
    pub row: usize,
    /// 0-based column index.
    pub col: usize,
    pub value: String,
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
    #[serde(rename_all = "camelCase")]
    Json { raw: String, count: usize },
    #[serde(rename_all = "camelCase")]
    Markdown {
        html: String,
        raw_markdown: String,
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
    #[serde(rename_all = "camelCase")]
    Pptx {
        slides: Vec<PptxSlide>,
        aspect_ratio: f64,
    },
    #[serde(rename_all = "camelCase")]
    Image {
        stream_url: String,
        mime_type: String,
        width: Option<u32>,
        height: Option<u32>,
        format_label: String,
    },
    #[serde(rename_all = "camelCase")]
    Zip {
        archive: crate::archive::ZipArchiveInfo,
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

pub const OLE2_MAGIC: [u8; 8] = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];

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

    if slice.starts_with(&OLE2_MAGIC) {
        return match ext.as_str() {
            "xls" => Ok(DocKind::Spreadsheet),
            "docx" => Err(ViewerError::Parse(
                "This DOCX file is encrypted or password-protected. Remove protection in Word and try again.".into(),
            )),
            "xlsx" | "xlsm" => Err(ViewerError::Parse(
                "This spreadsheet is encrypted or password-protected. Remove protection in Excel and try again.".into(),
            )),
            "pptx" => Err(ViewerError::Parse(
                "This PPTX presentation is encrypted or password-protected. Remove protection in PowerPoint and try again.".into(),
            )),
            _ => Err(ViewerError::UnsupportedFormat(if ext.is_empty() {
                "ole2".into()
            } else {
                ext
            })),
        };
    }

    match ext.as_str() {
        "json" | "geojson" => Ok(DocKind::Json),
        "md" | "mdx" | "markdown" => Ok(DocKind::Markdown),
        "csv" => Ok(DocKind::Csv),
        "tsv" => Ok(DocKind::Tsv),
        "xlsx" | "xlsm" | "xls" | "ods" => Ok(DocKind::Spreadsheet),
        "docx" => Ok(DocKind::Docx),
        "pptx" => Ok(DocKind::Pptx),
        "zip" => Ok(DocKind::Zip),
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "svg" | "bmp" | "tiff" | "tif" | "avif"
        | "ico" => Ok(DocKind::Image),
        "pdf" => Err(ViewerError::Parse(
            "File has .pdf extension but invalid or corrupt PDF header.".into(),
        )),
        other => Err(ViewerError::UnsupportedFormat(if other.is_empty() {
            "unknown".into()
        } else {
            other.into()
        })),
    }
}

/// Invalid JSON must still open so the user can repair it in Raw.
pub fn json_outline(raw: &str) -> (usize, Vec<HeadingItem>) {
    match serde_json::from_str(raw) {
        Ok(serde_json::Value::Array(items)) => (items.len(), vec![]),
        Ok(serde_json::Value::Object(map)) => {
            let headings = map.keys().enumerate().map(|(i, key)| HeadingItem {
                id: format!("json-{i}"),
                text: key.clone(),
                level: 1,
            }).collect();
            (map.len(), headings)
        }
        _ => (0, vec![]),
    }
}

#[test]
fn json_outline_preserves_source_order_and_allows_invalid_drafts() {
    let (count, headings) = json_outline(r#"{"z":null,"a":1}"#);
    assert_eq!(count, 2);
    assert_eq!(headings[0].text, "z");
    assert_eq!(headings[1].id, "json-1");
    assert_eq!(json_outline("[1,2,3]").0, 3);
    assert_eq!(json_outline("{").0, 0);
}
