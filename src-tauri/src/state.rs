use folio_core::tabular::{CsvIndex, WorkbookState};
use folio_core::DocumentMetadata;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Instant, SystemTime};

pub enum SessionBackend {
    Static,
    Csv(CsvIndex),
    Workbook(WorkbookState),
    Pdf { path: PathBuf },
    Image { path: PathBuf, mime_type: String },
}

pub struct SessionDocument {
    pub path: PathBuf,
    pub metadata: DocumentMetadata,
    pub backend: SessionBackend,
    pub last_mtime: Option<SystemTime>,
}

#[derive(Default)]
pub struct AppState {
    pub sessions: Arc<Mutex<HashMap<String, SessionDocument>>>,
    pub pending_opens: Mutex<Vec<PathBuf>>,
    pub backed_up: Mutex<HashSet<PathBuf>>,
    pub last_saved_at: Arc<Mutex<HashMap<PathBuf, Instant>>>,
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

    pub fn mark_saved(&self, path: PathBuf, new_mtime: Option<SystemTime>) {
        if let Ok(mut saved) = self.last_saved_at.lock() {
            saved.insert(path.clone(), Instant::now());
        }
        if let Ok(mut sessions) = self.sessions.lock() {
            for doc in sessions.values_mut() {
                if doc.path == path {
                    doc.last_mtime = new_mtime;
                }
            }
        }
    }
}
