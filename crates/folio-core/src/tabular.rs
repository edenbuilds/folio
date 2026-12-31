use crate::error::{Result, ViewerError};
use crate::security::{MAX_ARCHIVE_FILE_BYTES, MAX_PAGE_SIZE, MAX_SHEET_ROWS};
use crate::types::{SheetInfo, SheetPage};
use calamine::{open_workbook_auto, Data, Reader};
use csv::{ReaderBuilder, StringRecord};
use std::fs::File;
use std::io::{BufReader, Seek, SeekFrom};
use std::path::{Path, PathBuf};

const CHECKPOINT_ROWS: usize = 1_000;

pub struct CsvIndex {
    pub path: PathBuf,
    pub delimiter: u8,
    pub headers: Vec<String>,
    pub col_count: usize,
    pub data_row_count: usize,
    pub checkpoints: Vec<u64>,
}

impl CsvIndex {
    pub fn build(path: &Path, delimiter: u8) -> Result<Self> {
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
        let mut col_count = headers.len();

        let mut checkpoints = vec![reader.position().byte()];
        let mut row_idx = 0usize;
        let mut record = StringRecord::new();

        loop {
            let before_byte = reader.position().byte();
            let has_row = reader
                .read_record(&mut record)
                .map_err(|e| ViewerError::Parse(format!("CSV record error at row {row_idx}: {e}")))?;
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
        }
    }

    pub fn read_page(&self, offset: usize, limit: usize, filter: Option<&str>) -> Result<SheetPage> {
        let page_limit = limit.clamp(1, MAX_PAGE_SIZE);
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
        if size > MAX_ARCHIVE_FILE_BYTES {
            return Err(ViewerError::LimitExceeded(
                "Workbook exceeds 250 MiB limit".into(),
            ));
        }

        let wb = open_workbook_auto(path)
            .map_err(|e| ViewerError::Parse(format!("Failed to open workbook: {e}")))?;

        let sheets = wb
            .sheets_metadata()
            .iter()
            .enumerate()
            .map(|(index, s)| SheetInfo {
                index,
                name: s.name.clone(),
                row_count: 0,
                col_count: 0,
                hidden: !matches!(s.visible, calamine::SheetVisible::Visible),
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
            let rows: Vec<Vec<String>> = iter
                .map(|r| r.iter().map(format_cell).collect())
                .collect();

            self.sheets[sheet_index].row_count = rows.len();
            self.sheets[sheet_index].col_count = total_w;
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

fn format_cell(cell: &Data) -> String {
    match cell {
        Data::Empty => String::new(),
        Data::String(s) => s.clone(),
        Data::Float(f) => {
            if f.fract() == 0.0 && f.abs() < 1e15 {
                format!("{f:.0}")
            } else {
                format!("{f}")
            }
        }
        Data::Int(i) => i.to_string(),
        Data::Bool(b) => if *b { "TRUE" } else { "FALSE" }.to_string(),
        Data::DateTime(dt) => dt.to_string(),
        Data::DateTimeIso(s) | Data::DurationIso(s) => s.clone(),
        Data::Error(e) => format!("#{e:?}"),
    }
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

        let page = idx.read_page(2050, 10, None).unwrap();
        assert_eq!(page.rows.len(), 10);
        assert_eq!(page.rows[0][0], "2051");

        let filtered = idx.read_page(0, 50, Some("settled")).unwrap();
        assert!(filtered.matched_rows > 0 && filtered.matched_rows < 2500);
        assert!(filtered.rows.iter().all(|r| r.iter().any(|c| c.contains("settled"))));
    }
}
