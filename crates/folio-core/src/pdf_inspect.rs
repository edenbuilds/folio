use comrak::{Arena, Options, nodes::NodeValue, parse_document};
use pdf_inspector::{DetectionConfig, MarkdownOptions, PdfOptions, PdfType, ScanStrategy};
use serde::Serialize;
use std::{path::Path, time::Instant};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfInspectionReport {
    pub classification: String,
    pub confidence: f32,
    pub page_count: usize,
    pub text_pages: usize,
    pub scanned_pages: usize,
    pub pages_needing_ocr: Vec<usize>,
    pub markdown: String,
    pub tables: Vec<ExtractedTable>,
    pub elapsed_ms: u64,
    pub pages: Vec<InspectionPage>,
    pub metadata: InspectionMetadata,
    pub blocks: LayoutCounts,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InspectionMetadata {
    pub file_name: String,
    pub size_bytes: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InspectionPage {
    pub number: usize,
    pub snippet: String,
    pub needs_ocr: bool,
}

#[derive(Debug, Default, Serialize)]
pub struct LayoutCounts {
    pub heading: usize,
    pub paragraph: usize,
    pub table: usize,
    pub list: usize,
    pub code: usize,
    pub image: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedTable {
    pub page_hint: Option<usize>,
    pub headers: Vec<String>,
    pub rows: Vec<Vec<String>>,
}

pub fn inspect_pdf_path(path: &Path) -> Result<PdfInspectionReport, String> {
    let start = Instant::now();
    let path = crate::security::validate_input_file(path).map_err(|e| e.to_string())?;
    crate::pdf::validate_pdf_size(&path).map_err(|e| e.to_string())?;
    // Both APIs must see identical bytes. Only the detector exposes pages_with_text.
    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
    let detection = DetectionConfig {
        strategy: ScanStrategy::Full,
        min_text_ops_per_page: 1,
        text_page_ratio_threshold: 1.0,
    };
    let info = pdf_inspector::detect_pdf_type_mem_with_config(&bytes, detection.clone())
        .map_err(|e| format!("Could not inspect PDF: {e}"))?;
    let classification = match info.pdf_type {
        PdfType::Scanned => "Scanned",
        PdfType::ImageBased => "ImageBased",
        PdfType::Mixed => "Mixed",
        PdfType::TextBased => "TextBased",
    };
    // Blank pages and garbled text can need OCR without being scans.
    let scanned_pages = info
        .ocr_reasons_by_page
        .values()
        .filter(|reasons| {
            reasons.iter().any(|reason| {
                matches!(
                    reason.as_str(),
                    pdf_inspector::OCR_REASON_SCANNED
                        | pdf_inspector::OCR_REASON_INVISIBLE_TEXT_LAYER
                )
            })
        })
        .count();
    let (raw, ocr) = if matches!(info.pdf_type, PdfType::Scanned | PdfType::ImageBased) {
        (String::new(), info.pages_needing_ocr)
    } else {
        let options = PdfOptions::new()
            .detection(detection)
            .markdown(MarkdownOptions {
                include_page_numbers: true,
                ..Default::default()
            });
        let result = pdf_inspector::process_pdf_mem_with_options(&bytes, options)
            .map_err(|e| format!("Could not extract PDF text: {e}"))?;
        (
            result.markdown.unwrap_or_default(),
            result.pages_needing_ocr,
        )
    };
    let metadata = InspectionMetadata {
        file_name: path.file_name().unwrap_or_default().to_string_lossy().into_owned(),
        size_bytes: bytes.len(),
    };
    drop(bytes);
    let mut pages: Vec<_> = (1..=info.page_count as usize)
        .map(|number| InspectionPage { number, snippet: String::new(), needs_ocr: false })
        .collect();
    for &number in &ocr {
        if let Some(page) = pages.get_mut((number as usize).saturating_sub(1)) {
            page.needs_ocr = true;
        }
    }
    let mut current = 1;
    for line in raw.lines() {
        if let Some(number) = page_marker(line) {
            current = number;
        } else if let Some(page) = pages.get_mut(current.saturating_sub(1))
            && page.snippet.is_empty() {
            page.snippet = line.trim_start_matches(['#', ' ', '*', '|']).chars().take(180).collect();
        }
    }
    let (tables, blocks) = extract_layout(&raw);
    let markdown = raw
        .lines()
        .filter(|line| page_marker(line).is_none())
        .collect::<Vec<_>>()
        .join("\n");
    Ok(PdfInspectionReport {
        metadata,
        pages,
        blocks,
        classification: classification.into(),
        confidence: info.confidence.clamp(0.0, 1.0),
        page_count: info.page_count as usize,
        text_pages: info.pages_with_text as usize,
        scanned_pages,
        pages_needing_ocr: ocr.into_iter().map(|n| n as usize).collect(),
        markdown: markdown.trim().to_owned(),
        tables,
        elapsed_ms: start.elapsed().as_millis() as u64,
    })
}

fn page_marker(line: &str) -> Option<usize> {
    line.trim()
        .strip_prefix("<!-- Page ")?
        .strip_suffix(" -->")?
        .parse()
        .ok()
}

fn extract_layout(markdown: &str) -> (Vec<ExtractedTable>, LayoutCounts) {
    let mut tables = Vec::new();
    let mut blocks = LayoutCounts::default();
    let mut options = Options::default();
    options.extension.table = true;
    let arena = Arena::new();
    let root = parse_document(&arena, markdown, &options);
    let mut page_hint = None;
    for node in root.descendants() {
        match &node.data.borrow().value {
            NodeValue::HtmlBlock(block) => {
                if let Some(n) = page_marker(&block.literal) {
                    page_hint = Some(n);
                }
            }
            NodeValue::Heading(_) => blocks.heading += 1,
            NodeValue::Paragraph => blocks.paragraph += 1,
            NodeValue::List(_) => blocks.list += 1,
            NodeValue::CodeBlock(_) => blocks.code += 1,
            NodeValue::Image(_) => blocks.image += 1,
            NodeValue::Table(_) => {
                blocks.table += 1;
                let mut rows = node.children().map(|row| {
                    row.children()
                        .map(|cell| {
                            let mut text = String::new();
                            for part in cell.descendants() {
                                match &part.data.borrow().value {
                                    NodeValue::Text(t) => text.push_str(t),
                                    NodeValue::Code(c) => text.push_str(&c.literal),
                                    NodeValue::HtmlInline(t) => text.push_str(t),
                                    _ => {}
                                }
                            }
                            text
                        })
                        .collect()
                });
                if let Some(headers) = rows.next() {
                    tables.push(ExtractedTable {
                        page_hint,
                        headers,
                        rows: rows.collect(),
                    });
                }
            }
            _ => {}
        }
    }
    (tables, blocks)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn inspects_text_fixture_without_modifying_it() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../tests/fixtures/sample.pdf");
        let before = std::fs::read(&path).unwrap();
        let report = inspect_pdf_path(&path).unwrap();
        assert_eq!(report.classification, "TextBased");
        assert!((0.0..=1.0).contains(&report.confidence));
        assert_eq!(
            (report.page_count, report.text_pages, report.scanned_pages),
            (1, 1, 0)
        );
        // Sparse text triggers an OCR recommendation even on a text page.
        assert_eq!(report.pages_needing_ocr, [1]);
        assert!(report.markdown.contains("Folio Synthetic Test PDF"));
        assert_eq!(report.metadata.size_bytes, before.len());
        assert!(report.pages[0].snippet.contains("Folio Synthetic Test PDF"));
        assert!(report.blocks.paragraph + report.blocks.heading > 0);
        assert_eq!(std::fs::read(path).unwrap(), before);
    }

    #[test]
    fn a_blank_page_is_neither_text_nor_a_scan() {
        let path = std::env::temp_dir().join(format!("folio-blank-{}.pdf", std::process::id()));
        let source = include_str!("../../../tests/fixtures/sample.pdf");
        let mut contents = source
            .split_once("xref")
            .unwrap()
            .0
            .replace("/Kids [3 0 R] /Count 1", "/Kids [3 0 R 6 0 R] /Count 2");
        contents
            .push_str("6 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >> endobj\n");
        let xref = contents.len();
        contents.push_str("xref\n0 7\n0000000000 65535 f \n");
        for n in 1..=6 {
            let offset = contents.find(&format!("{n} 0 obj")).unwrap();
            contents.push_str(&format!("{offset:010} 00000 n \n"));
        }
        contents.push_str(&format!(
            "trailer << /Size 7 /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n"
        ));
        std::fs::write(&path, contents).unwrap();
        let report = inspect_pdf_path(&path);
        std::fs::remove_file(path).unwrap();
        let report = report.unwrap();
        assert_eq!(
            (report.page_count, report.text_pages, report.scanned_pages),
            (2, 1, 0)
        );
    }

    #[test]
    fn tables_preserve_escaped_cells_and_page_hints() {
        let (tables, _) = extract_layout(
            "<!-- Page 3 -->\n| Name | Code |\n| :--- | ---: |\n| A \\| B | 01 |\n\nText | here\n\n| X | Y |\n| --- | --- |\n| 1 | 2 |",
        );
        assert_eq!(tables.len(), 2);
        assert_eq!(tables[0].page_hint, Some(3));
        assert_eq!(tables[0].headers, ["Name", "Code"]);
        assert_eq!(tables[0].rows[0], ["A | B", "01"]);
    }
}
