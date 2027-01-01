use folio_core::{detect_doc_kind, docx, image, markdown, pdf, pptx, tabular, DocKind};
use std::path::PathBuf;

#[test]
fn parses_all_available_folio_samples_without_panicking() {
    let Some(home) = std::env::var_os("HOME").map(PathBuf::from) else {
        return;
    };
    let samples_dir = home.join("Documents").join("folio-samples");
    if !samples_dir.is_dir() {
        return;
    }

    let mut entries: Vec<PathBuf> = std::fs::read_dir(&samples_dir)
        .unwrap()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_file())
        .collect();
    entries.sort();

    let mut checked = 0usize;
    let mut failures: Vec<String> = Vec::new();
    for path in entries {
        let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        // Skip the 105k-row benchmark CSV in quick unit smoke test? Actually keep it bounded via build().
        let kind = match detect_doc_kind(&path) {
            Ok(k) => k,
            Err(e) => {
                failures.push(format!("{name}: detect failed: {e}"));
                continue;
            }
        };
        checked += 1;
        let res = match kind {
            DocKind::Json => std::fs::read_to_string(&path)
                .map(|raw| { folio_core::types::json_outline(&raw); })
                .map_err(Into::into),
            DocKind::Markdown => markdown::parse_markdown_file_with_doc_id(&path, Some("test"))
                .map(|_| ()),
            DocKind::Docx => docx::parse_docx_file(&path).map(|_| ()),
            DocKind::Pptx => pptx::parse_pptx_file(&path).map(|_| ()),
            DocKind::Image => image::inspect_image_file(&path).map(|_| ()),
            DocKind::Zip => folio_core::archive::list_zip_archive(&path).map(|_| ()),
            DocKind::Pdf => pdf::validate_pdf_size(&path).map(|_| ()),
            DocKind::Csv => tabular::CsvIndex::build(&path, b',').map(|_| ()),
            DocKind::Tsv => tabular::CsvIndex::build(&path, b'\t').map(|_| ()),
            DocKind::Spreadsheet => tabular::WorkbookState::open(&path).and_then(|mut wb| {
                if !wb.sheets.is_empty() {
                    wb.read_page(0, 0, 20, None).map(|_| ())
                } else {
                    Ok(())
                }
            }),
        };
        if let Err(e) = res {
            failures.push(format!("{name} ({kind:?}): {e}"));
        }
    }

    assert!(checked > 0, "Expected at least one sample file");
    assert!(
        failures.is_empty(),
        "Sample parse failures ({}):\n{}",
        failures.len(),
        failures.join("\n")
    );
}

#[test]
fn handles_edge_case_files_gracefully_without_panics() {
    let Some(home) = std::env::var_os("HOME").map(PathBuf::from) else {
        return;
    };
    let edge_dir = home.join("Documents").join("folio-samples").join("edge-cases");
    if !edge_dir.is_dir() {
        return;
    }

    for name in [
        "corrupt.docx",
        "corrupt.pdf",
        "corrupt.xlsx",
        "corrupt.pptx",
        "corrupt.png",
    ] {
        let p = edge_dir.join(name);
        if !p.exists() {
            continue;
        }
        let outcome = match detect_doc_kind(&p) {
            Ok(DocKind::Docx) => docx::parse_docx_file(&p).map(|_| ()),
            Ok(DocKind::Pptx) => pptx::parse_pptx_file(&p).map(|_| ()),
            Ok(DocKind::Spreadsheet) => tabular::WorkbookState::open(&p).map(|_| ()),
            Ok(DocKind::Image) => image::inspect_image_file(&p).map(|_| ()),
            Ok(DocKind::Pdf) => pdf::validate_pdf_size(&p).map(|_| ()),
            Err(e) => Err(e),
            _ => Ok(()),
        };
        assert!(outcome.is_err(), "{name} should return a friendly error");
    }

    let empty_md = edge_dir.join("empty.md");
    if empty_md.exists() {
        let md = markdown::parse_markdown_file(&empty_md).unwrap();
        assert_eq!(md.raw_markdown, "");
    }
    let empty_csv = edge_dir.join("empty.csv");
    if empty_csv.exists() {
        let idx = tabular::CsvIndex::build(&empty_csv, b',').unwrap();
        assert_eq!(idx.data_row_count, 0);
    }
}
