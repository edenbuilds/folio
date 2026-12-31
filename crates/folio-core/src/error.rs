use serde::Serialize;

#[derive(Debug, thiserror::Error)]
pub enum ViewerError {
    #[error("Unsupported file format: {0}")]
    UnsupportedFormat(String),

    #[error("Document session not found: {0}")]
    NotFound(String),

    #[error("File exceeds safety limit: {0}")]
    LimitExceeded(String),

    #[error("Unsafe archive or path rejected: {0}")]
    SecurityViolation(String),

    #[error("Parse failed: {0}")]
    Parse(String),

    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
}

#[derive(Debug, Serialize)]
pub struct ErrorPayload {
    pub code: &'static str,
    pub message: String,
}

impl Serialize for ViewerError {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error> {
        let code = match self {
            Self::UnsupportedFormat(_) => "unsupported_format",
            Self::NotFound(_) => "not_found",
            Self::LimitExceeded(_) => "limit_exceeded",
            Self::SecurityViolation(_) => "security_violation",
            Self::Parse(_) => "parse_error",
            Self::Io(_) => "io_error",
        };
        ErrorPayload {
            code,
            message: self.to_string(),
        }
        .serialize(serializer)
    }
}

pub type Result<T> = std::result::Result<T, ViewerError>;
