use folio_core::tabular::{CsvIndex, WorkbookState};
use folio_core::DocumentMetadata;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;

pub enum SessionBackend {
    Static,
    Csv(CsvIndex),
    Workbook(WorkbookState),
    Pdf { path: PathBuf },
}

pub struct SessionDocument {
    pub metadata: DocumentMetadata,
    pub backend: SessionBackend,
}

#[derive(Default)]
pub struct AppState {
    pub sessions: Mutex<HashMap<String, SessionDocument>>,
    pub pending_opens: Mutex<Vec<PathBuf>>,
}

impl AppState {
    pub fn push_pending(&self, path: PathBuf) {
        if let Ok(mut queue) = self.pending_opens.lock() {
            queue.push(path);
        }
    }

    pub fn drain_pending(&self) -> Vec<PathBuf> {
        self.pending_opens
            .lock()
            .map(|mut q| std::mem::take(&mut *q))
            .unwrap_or_default()
    }
}
