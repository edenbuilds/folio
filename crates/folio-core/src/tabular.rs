use crate::error::{Result, ViewerError};
use crate::security::{MAX_ARCHIVE_FILE_BYTES, MAX_PAGE_SIZE, MAX_SHEET_ROWS};
use crate::types::{CellEdit, SheetInfo, SheetPage, OLE2_MAGIC};
use calamine::{open_workbook_auto, Data, Reader};
use csv::{ReaderBuilder, StringRecord, WriterBuilder};
use std::fs::File;
use std::io::{BufReader, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

const CHECKPOINT_ROWS: usize = 1_000;

pub struct CsvIndex {
    pub path: PathBuf,
    pub delimiter: u8,
    pub headers: Vec<String>,
    pub col_count: usize,
    pub data_row_count: usize,
    pub has_header: bool,
    pub checkpoints: Vec<u64>,
}

impl CsvIndex {
    pub fn build(path: &Path, delimiter: u8) -> Result<Self> {
        let file_size = std::fs::metadata(path)?.len();
        if file_size == 0 {
            return Ok(Self {
                path: path.to_path_buf(),
                delimiter,
                headers: Vec::new(),
                col_count: 0,
                data_row_count: 0,
                has_header: false,
                checkpoints: vec![0],
            });
        }

        let file = File::open(path)?;
        let mut reader = ReaderBuilder::new()
            .delimiter(delimiter)
            .has_headers(true)
            .flexible(true)
            .from_reader(BufReader::with_capacity(64 * 1024, file));

        let headers: Vec<String> = reader
            .headers()
            .map_err(|e| ViewerError::Parse(format!("CSV header error: {e}")))?
            .iter()
            .map(|s| s.to_string())
            .collect();
        let has_header = looks_like_header_row(&headers);
        let mut col_count = headers.len();

        let mut checkpoints = vec![reader.position().byte()];
        let mut row_idx = 0usize;
        let mut record = StringRecord::new();

        loop {
            let before_byte = reader.position().byte();
            let has_row = reader.read_record(&mut record).map_err(|e| {
                ViewerError::Parse(format!("CSV record error at row {row_idx}: {e}"))
            })?;
            if !has_row {
                break;
            }
            if row_idx > 0 && row_idx.is_multiple_of(CHECKPOINT_ROWS) {
                checkpoints.push(before_byte);
            }
            col_count = col_count.max(record.len());
            row_idx += 1;
            if row_idx > MAX_SHEET_ROWS {
                return Err(ViewerError::LimitExceeded(format!(
                    "CSV exceeds {MAX_SHEET_ROWS} row limit"
                )));
            }
        }

        Ok(Self {
            path: path.to_path_buf(),
            delimiter,
            headers,
            col_count,
            data_row_count: row_idx,
            has_header,
            checkpoints,
        })
    }

    pub fn sheet_info(&self) -> SheetInfo {
        let name = self
            .path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("Data")
            .to_string();
        SheetInfo {
            index: 0,
            name,
            row_count: self.data_row_count,
            col_count: self.col_count,
            hidden: false,
            has_header: self.has_header,
            frozen_rows: usize::from(self.has_header),
        }
    }

    pub fn read_page(&self, offset: usize, limit: usize, filter: Option<&str>) -> Result<SheetPage> {
        let page_limit = limit.clamp(1, MAX_PAGE_SIZE);
        if self.data_row_count == 0 {
            return Ok(SheetPage {
                sheet_index: 0,
                offset,
                total_rows: 0,
                matched_rows: 0,
                col_count: self.col_count,
                headers: self.headers.clone(),
                rows: Vec::new(),
            });
        }

        let needle = filter
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty());

        let mut file = File::open(&self.path)?;
        let (start_row, seek_byte) = if needle.is_some() {
            (0usize, self.checkpoints[0])
        } else {
            let cp_idx = (offset / CHECKPOINT_ROWS).min(self.checkpoints.len() - 1);
            (cp_idx * CHECKPOINT_ROWS, self.checkpoints[cp_idx])
        };
        file.seek(SeekFrom::Start(seek_byte))?;

        let mut reader = ReaderBuilder::new()
            .delimiter(self.delimiter)
            .has_headers(false)
            .flexible(true)
            .from_reader(BufReader::with_capacity(64 * 1024, file));

        let mut record = StringRecord::new();
        let mut rows = Vec::with_capacity(page_limit);
        let mut cursor = start_row;
        let mut matched = 0usize;

        while reader
            .read_record(&mut record)
            .map_err(|e| ViewerError::Parse(format!("CSV read error: {e}")))?
        {
            if let Some(ref q) = needle {
                if record.iter().any(|c| c.to_ascii_lowercase().contains(q)) {
                    if matched >= offset && rows.len() < page_limit {
                        rows.push(record.iter().map(|s| s.to_string()).collect());
                    }
                    matched += 1;
                }
            } else {
                if cursor >= offset && rows.len() < page_limit {
                    rows.push(record.iter().map(|s| s.to_string()).collect());
                }
                cursor += 1;
                if rows.len() >= page_limit {
                    break;
                }
            }
        }

        let matched_rows = if needle.is_some() {
            matched
        } else {
            self.data_row_count
        };

        Ok(SheetPage {
            sheet_index: 0,
            offset,
            total_rows: self.data_row_count,
            matched_rows,
            col_count: self.col_count,
            headers: self.headers.clone(),
            rows,
        })
    }
}

pub struct CachedSheet {
    pub sheet_index: usize,
    pub headers: Vec<String>,
    pub rows: Vec<Vec<String>>,
    pub col_count: usize,
}

pub struct WorkbookState {
    pub path: PathBuf,
    pub sheets: Vec<SheetInfo>,
    pub cached: Option<CachedSheet>,
}

impl WorkbookState {
    pub fn open(path: &Path) -> Result<Self> {
        let size = std::fs::metadata(path)?.len();
        if size == 0 {
            return Err(ViewerError::Parse("Spreadsheet file is empty.".into()));
        }
        if size > MAX_ARCHIVE_FILE_BYTES {
            return Err(ViewerError::LimitExceeded(
                "Workbook exceeds 250 MiB limit".into(),
            ));
        }

        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
            .unwrap_or_default();
        if ext != "xls" {
            let mut hdr = [0u8; 8];
            let n = File::open(path)?.read(&mut hdr)?;
            if hdr[..n].starts_with(&OLE2_MAGIC) {
                return Err(ViewerError::Parse(
                    "This spreadsheet is encrypted or password-protected. Remove protection in Excel and try again.".into(),
                ));
            }
        }

        let wb = open_workbook_auto(path)
            .map_err(|e| ViewerError::Parse(format!("Invalid or corrupt workbook: {e}")))?;

        let frozen_map = detect_xlsx_frozen_rows(path, &ext);
        let sheets = wb
            .sheets_metadata()
            .iter()
            .enumerate()
            .map(|(index, s)| {
                let frozen_rows = frozen_map.get(index).copied().unwrap_or(1);
                SheetInfo {
                    index,
                    name: s.name.clone(),
                    row_count: 0,
                    col_count: 0,
                    hidden: !matches!(s.visible, calamine::SheetVisible::Visible),
                    has_header: true,
                    frozen_rows,
                }
            })
            .collect();

        Ok(Self {
            path: path.to_path_buf(),
            sheets,
            cached: None,
        })
    }

    pub fn read_page(
        &mut self,
        sheet_index: usize,
        offset: usize,
        limit: usize,
        filter: Option<&str>,
    ) -> Result<SheetPage> {
        if sheet_index >= self.sheets.len() {
            return Err(ViewerError::NotFound(format!("Sheet index {sheet_index}")));
        }
        let page_limit = limit.clamp(1, MAX_PAGE_SIZE);

        let needs_load = self
            .cached
            .as_ref()
            .map(|c| c.sheet_index != sheet_index)
            .unwrap_or(true);

        if needs_load {
            let name = self.sheets[sheet_index].name.clone();
            let mut wb = open_workbook_auto(&self.path)
                .map_err(|e| ViewerError::Parse(format!("Failed to reopen workbook: {e}")))?;
            let range = wb
                .worksheet_range(&name)
                .map_err(|e| ViewerError::Parse(format!("Sheet '{name}' read error: {e}")))?;

            let (total_h, total_w) = range.get_size();
            if total_h > MAX_SHEET_ROWS {
                return Err(ViewerError::LimitExceeded(format!(
                    "Sheet '{name}' exceeds {MAX_SHEET_ROWS} row limit"
                )));
            }

            let mut iter = range.rows();
            let headers: Vec<String> = iter
                .next()
                .map(|r| r.iter().map(format_cell).collect())
                .unwrap_or_default();
            let has_header = looks_like_header_row(&headers);
            let rows: Vec<Vec<String>> = iter
                .map(|r| r.iter().map(format_cell).collect())
                .collect();

            self.sheets[sheet_index].row_count = rows.len();
            self.sheets[sheet_index].col_count = total_w;
            self.sheets[sheet_index].has_header = has_header;
            if self.sheets[sheet_index].frozen_rows == 0 && has_header {
                self.sheets[sheet_index].frozen_rows = 1;
            }
            self.cached = Some(CachedSheet {
                sheet_index,
                headers,
                rows,
                col_count: total_w,
            });
        }

        let cached = self.cached.as_ref().expect("sheet loaded above");
        let needle = filter
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty());

        let (matched_rows, slice): (usize, Vec<Vec<String>>) = match needle {
            None => (
                cached.rows.len(),
                cached
                    .rows
                    .iter()
                    .skip(offset)
                    .take(page_limit)
                    .cloned()
                    .collect(),
            ),
            Some(q) => {
                let mut total = 0usize;
                let mut page = Vec::with_capacity(page_limit);
                for row in &cached.rows {
                    if row.iter().any(|c| c.to_ascii_lowercase().contains(&q)) {
                        if total >= offset && page.len() < page_limit {
                            page.push(row.clone());
                        }
                        total += 1;
                    }
                }
                (total, page)
            }
        };

        Ok(SheetPage {
            sheet_index,
            offset,
            total_rows: cached.rows.len(),
            matched_rows,
            col_count: cached.col_count,
            headers: cached.headers.clone(),
            rows: slice,
        })
    }
}

fn looks_like_header_row(row: &[String]) -> bool {
    if row.is_empty() {
        return false;
    }
    let non_empty: Vec<&str> = row.iter().map(|s| s.trim()).filter(|s| !s.is_empty()).collect();
    if non_empty.is_empty() {
        return false;
    }
    let text_like = non_empty
        .iter()
        .filter(|s| s.parse::<f64>().is_err() && !s.eq_ignore_ascii_case("true") && !s.eq_ignore_ascii_case("false"))
        .count();
    text_like * 2 >= non_empty.len()
}

fn detect_xlsx_frozen_rows(path: &Path, ext: &str) -> Vec<usize> {
    if ext != "xlsx" && ext != "xlsm" {
        return Vec::new();
    }
    let Ok(file) = File::open(path) else {
        return Vec::new();
    };
    let Ok(mut archive) = zip::ZipArchive::new(file) else {
        return Vec::new();
    };
    let mut result = Vec::new();
    for idx in 1..=64 {
        let sheet_path = format!("xl/worksheets/sheet{idx}.xml");
        let Ok(mut entry) = archive.by_name(&sheet_path) else {
            break;
        };
        let mut head = Vec::with_capacity(4096);
        if entry.by_ref().take(4096).read_to_end(&mut head).is_err() {
            result.push(0);
            continue;
        }
        let text = String::from_utf8_lossy(&head);
        let frozen = parse_pane_ysplit(&text);
        result.push(frozen);
    }
    result
}

fn parse_pane_ysplit(xml_head: &str) -> usize {
    let Some(pane_pos) = xml_head.find("<pane ") else {
        return 0;
    };
    let end = xml_head[pane_pos..].find('>').map(|i| pane_pos + i).unwrap_or(xml_head.len());
    let tag = &xml_head[pane_pos..end];
    if !tag.contains("frozen") {
        return 0;
    }
    let Some(y_pos) = tag.find("ySplit=\"") else {
        return 0;
    };
    let after = &tag[y_pos + "ySplit=\"".len()..];
    let Some(close) = after.find('"') else {
        return 0;
    };
    after[..close]
        .parse::<f64>()
        .ok()
        .map(|v| v.round().max(0.0) as usize)
        .unwrap_or(0)
}

fn format_cell(cell: &Data) -> String {
    match cell {
        Data::Empty => String::new(),
        Data::String(s) => s.clone(),
        Data::Float(f) => {
            if f.fract() == 0.0 && f.abs() < 1e15 {
                format!("{f:.0}")
            } else {
                // Trim excessive IEEE-754 trailing float noise while preserving real decimals.
                let s = format!("{f:.10}");
                s.trim_end_matches('0').trim_end_matches('.').to_string()
            }
        }
        Data::Int(i) => i.to_string(),
        Data::Bool(b) => if *b { "TRUE" } else { "FALSE" }.to_string(),
        Data::DateTime(dt) => {
            if let Some(ndt) = dt.as_datetime() {
                if ndt.format("%H:%M:%S").to_string() == "00:00:00" {
                    ndt.format("%Y-%m-%d").to_string()
                } else {
                    ndt.format("%Y-%m-%d %H:%M:%S").to_string()
                }
            } else {
                dt.to_string()
            }
        }
        Data::DateTimeIso(s) | Data::DurationIso(s) => s.clone(),
        Data::Error(e) => format!("#{e:?}"),
    }
}

/// Round-trip XLSX writer powered by `umya-spreadsheet` (MIT).
/// Preserves original styles, formulas, column widths, and untouched sheets.
pub fn save_xlsx_edits(
    source_path: &Path,
    dest_path: &Path,
    sheet_index: usize,
    edits: &[CellEdit],
    added_sheets: &[String],
    deleted_rows: &[(usize, usize)],
    added_rows: &[(usize, Vec<String>)],
) -> Result<()> {
    let mut book = umya_spreadsheet::reader::xlsx::read(source_path)
        .map_err(|e| ViewerError::Parse(format!("Failed to load workbook for saving: {e}")))?;

    for name in added_sheets {
        if !name.trim().is_empty() && book.sheet_by_name(name).is_err() {
            let _ = book.new_sheet(name);
        }
    }

    // Apply absolute coordinates before deletions shift the remaining rows.
    for edit in edits {
        let index = edit.sheet_index.unwrap_or(sheet_index);
        let sheet = book
            .sheet_mut(index)
            .map_err(|_| ViewerError::NotFound(format!("Sheet index {index}")))?;
        set_umya_cell(
            sheet,
            (edit.col + 1) as u32,
            (edit.row + 1) as u32,
            &edit.value,
        );
    }

    // Apply row deletions (sorted descending per sheet so indices remain stable).
    let mut dels = deleted_rows.to_vec();
    dels.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| b.1.cmp(&a.1)));
    for (s_idx, row_idx) in dels {
        if let Ok(sheet) = book.sheet_mut(s_idx) {
            // umya-spreadsheet rows are 1-indexed.
            sheet.remove_row((row_idx + 1) as u32, 1);
        }
    }

    // Apply appended rows.
    for (s_idx, values) in added_rows {
        if let Ok(sheet) = book.sheet_mut(*s_idx) {
            let next_row = sheet.highest_row() + 1;
            for (col_idx, val) in values.iter().enumerate() {
                set_umya_cell(sheet, (col_idx + 1) as u32, next_row, val);
            }
        }
    }

    umya_spreadsheet::writer::xlsx::write(&book, dest_path)
        .map_err(|e| ViewerError::Parse(format!("Failed to write XLSX workbook: {e}")))?;
    Ok(())
}

fn set_umya_cell(sheet: &mut umya_spreadsheet::Worksheet, col: u32, row: u32, value: &str) {
    let cell = sheet.cell_mut((col, row));
    if let Some(formula) = value.strip_prefix('=') {
        cell.set_formula(formula);
    } else if value.is_empty() {
        cell.set_value("");
    } else if value.eq_ignore_ascii_case("true") {
        cell.set_value_bool(true);
    } else if value.eq_ignore_ascii_case("false") {
        cell.set_value_bool(false);
    } else if value == "0" {
        cell.set_value_number(0.0);
    } else if (!value.starts_with('0') || value.starts_with("0."))
        && (!value.starts_with("-0") || value.starts_with("-0."))
        && let Ok(num) = value.parse::<f64>()
        && num.is_finite()
    {
        cell.set_value_number(num);
    } else {
        cell.set_value(value);
    }
}

/// Keep JSON identifiers and formula-like values as literal spreadsheet text.
pub fn csv_to_xlsx(csv: &str) -> Result<Vec<u8>> {
    let mut book = umya_spreadsheet::new_file();
    let sheet = book.sheet_by_name_mut("Sheet1").unwrap();
    let mut reader = ReaderBuilder::new().has_headers(false).from_reader(csv.as_bytes());
    for (row, record) in reader.records().enumerate() {
        let record = record.map_err(|e| ViewerError::Parse(e.to_string()))?;
        if row >= MAX_SHEET_ROWS || record.len() > 16_384 {
            return Err(ViewerError::LimitExceeded("Table exceeds worksheet dimensions".into()));
        }
        for (col, value) in record.iter().enumerate() {
            sheet.cell_mut((col as u32 + 1, row as u32 + 1)).set_value_string(value);
        }
    }
    let mut bytes = Vec::new();
    umya_spreadsheet::writer::xlsx::write_writer(&book, &mut bytes)
        .map_err(|e| ViewerError::Parse(e.to_string()))?;
    Ok(bytes)
}

/// Writes CSV/TSV rows cleanly using the `csv` crate.
pub fn save_csv_edits(dest_path: &Path, delimiter: u8, rows: &[Vec<String>]) -> Result<()> {
    let mut writer = WriterBuilder::new()
        .delimiter(delimiter)
        .flexible(true)
        .from_path(dest_path)
        .map_err(|e| ViewerError::Parse(format!("Failed to create CSV writer: {e}")))?;
    for row in rows {
        writer
            .write_record(row)
            .map_err(|e| ViewerError::Parse(format!("Failed to write CSV row: {e}")))?;
    }
    writer
        .flush()
        .map_err(|e| ViewerError::Parse(format!("Failed to flush CSV output: {e}")))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn csv_sparse_checkpoints_and_filter_work() {
        let fixture = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/fixtures/sample.csv");
        let idx = CsvIndex::build(&fixture, b',').unwrap();
        assert_eq!(idx.data_row_count, 2500);
        assert!(idx.checkpoints.len() >= 3);
        assert!(idx.sheet_info().has_header);

        let page = idx.read_page(2050, 10, None).unwrap();
        assert_eq!(page.rows.len(), 10);
        assert_eq!(page.rows[0][0], "2051");

        let filtered = idx.read_page(0, 50, Some("settled")).unwrap();
        assert!(filtered.matched_rows > 0 && filtered.matched_rows < 2500);
        assert!(filtered.rows.iter().all(|r| r.iter().any(|c| c.contains("settled"))));
    }

    #[test]
    fn csv_empty_and_round_trip_save_work() {
        let dir = std::env::temp_dir().join(format!("folio-csv-rt-{}", std::process::id()));
        let _ = std::fs::create_dir_all(&dir);
        let empty = dir.join("empty.csv");
        std::fs::write(&empty, b"").unwrap();
        let idx = CsvIndex::build(&empty, b',').unwrap();
        assert_eq!(idx.data_row_count, 0);
        assert_eq!(idx.read_page(0, 10, None).unwrap().rows.len(), 0);

        let out = dir.join("out.csv");
        let rows = vec![
            vec!["Name".into(), "Score".into()],
            vec!["Alice".into(), "42".into()],
            vec!["Bob, Jr.".into(), "99".into()],
        ];
        save_csv_edits(&out, b',', &rows).unwrap();
        let idx2 = CsvIndex::build(&out, b',').unwrap();
        assert_eq!(idx2.headers, vec!["Name", "Score"]);
        assert_eq!(idx2.data_row_count, 2);
        let p = idx2.read_page(0, 10, None).unwrap();
        assert_eq!(p.rows[1][0], "Bob, Jr.");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn csv_workbook_preserves_literal_values() {
        let bytes = csv_to_xlsx("ID,Note\n001,=1+1").unwrap();
        let book = umya_spreadsheet::reader::xlsx::read_reader(std::io::Cursor::new(bytes), true).unwrap();
        let sheet = book.sheet_by_name("Sheet1").unwrap();
        assert_eq!(sheet.cell((1, 2)).unwrap().value(), "001");
        assert_eq!(sheet.cell((2, 2)).unwrap().value(), "=1+1");
        assert!(sheet.cell((2, 2)).unwrap().formula().is_empty());
    }

    #[test]
    fn xlsx_round_trip_edit_preserves_workbook() {
        let dir = std::env::temp_dir().join(format!("folio-xlsx-rt-{}", std::process::id()));
        let _ = std::fs::create_dir_all(&dir);
        let src = dir.join("src.xlsx");
        let dst = dir.join("dst.xlsx");

        let mut book = umya_spreadsheet::new_file();
        let sheet = book.sheet_by_name_mut("Sheet1").unwrap();
        sheet.cell_mut((1, 1)).set_value("Item");
        sheet.cell_mut((2, 1)).set_value("Qty");
        sheet.cell_mut((1, 2)).set_value("Widget");
        sheet.cell_mut((2, 2)).set_value_number(5);
        umya_spreadsheet::writer::xlsx::write(&book, &src).unwrap();

        let edits = vec![
            CellEdit { sheet_index: None, row: 1, col: 1, value: "42".into() },
            CellEdit { sheet_index: Some(1), row: 0, col: 0, value: "Notes".into() },
        ];
        save_xlsx_edits(
            &src,
            &dst,
            0,
            &edits,
            &["Notes".into()],
            &[],
            &[(0, vec!["Gadget".into(), "7".into()])],
        )
        .unwrap();

        let mut wb = WorkbookState::open(&dst).unwrap();
        assert_eq!(wb.sheets.len(), 2);
        let page = wb.read_page(0, 0, 10, None).unwrap();
        assert_eq!(page.headers, vec!["Item", "Qty"]);
        assert_eq!(page.rows[0], vec!["Widget", "42"]);
        assert_eq!(page.rows[1], vec!["Gadget", "7"]);
        assert_eq!(wb.read_page(1, 0, 10, None).unwrap().headers, vec!["Notes"]);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
