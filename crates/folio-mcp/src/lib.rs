use folio_core::archive::{export_files_to_zip_archive_no_clobber, list_zip_archive};
use folio_core::pdf_inspect::inspect_pdf_path;
use folio_core::security::validate_input_file;
use folio_core::{detect_doc_kind, docx, image, markdown, pdf, pptx, tabular, DocKind};
use serde_json::{json, Value};
use std::io::{self, BufRead, Write};
use std::path::{Component, Path, PathBuf};

const PROTOCOL_VERSION: &str = "2025-03-26";
const DEFAULT_MAX_CHARS: usize = 16_000;
const NO_SCOPE_ERROR: &str =
    "No files are approved for AI access. Open Folio and use Connect to AI to choose files.";
const NO_EXPORT_DIR_ERROR: &str =
    "No export directory is approved for AI writes. Open Folio and configure FOLIO_MCP_EXPORT_DIR in Connect to AI.";

pub fn run_cli() -> std::process::ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    run_cli_with_args(&args)
}

pub fn run_cli_with_args(args: &[String]) -> std::process::ExitCode {
    if args.first().map(|s| s.as_str()) == Some("--json") {
        if let Err(err) = run_json_cli(&args[1..]) {
            eprintln!("{}", json!({ "error": err }));
            return std::process::ExitCode::FAILURE;
        }
        return std::process::ExitCode::SUCCESS;
    }

    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut out = stdout.lock();

    for line in stdin.lock().lines() {
        let Ok(raw) = line else { break };
        if raw.trim().is_empty() {
            continue;
        }
        if let Some(resp) = handle_jsonrpc_line(&raw) {
            let _ = writeln!(out, "{resp}");
            let _ = out.flush();
        }
    }
    std::process::ExitCode::SUCCESS
}

fn active_scope_paths() -> Vec<PathBuf> {
    parse_scope_env(std::env::var("FOLIO_MCP_SCOPE_PATHS").ok().as_deref())
}

fn active_export_dir() -> Option<PathBuf> {
    parse_export_dir_env(std::env::var("FOLIO_MCP_EXPORT_DIR").ok().as_deref())
}

fn parse_scope_env(raw: Option<&str>) -> Vec<PathBuf> {
    let Some(val) = raw else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for part in val.split(':') {
        let trimmed = part.trim();
        if trimmed.is_empty() {
            continue;
        }
        let pb = PathBuf::from(trimmed);
        // Only keep paths that actually exist and canonicalize cleanly.
        let Ok(canonical) = std::fs::canonicalize(&pb) else {
            continue;
        };
        if !out.iter().any(|existing| existing == &canonical) {
            out.push(canonical);
        }
    }
    out
}

fn parse_export_dir_env(raw: Option<&str>) -> Option<PathBuf> {
    let val = raw?.trim();
    if val.is_empty() {
        return None;
    }
    let pb = PathBuf::from(val);
    if !pb.is_absolute() {
        return None;
    }
    let canonical = std::fs::canonicalize(&pb).ok()?;
    if canonical.is_dir() {
        Some(canonical)
    } else {
        None
    }
}

fn require_non_empty_scope(scope: &[PathBuf]) -> Result<(), String> {
    if scope.is_empty() {
        return Err(NO_SCOPE_ERROR.to_string());
    }
    Ok(())
}

fn ensure_path_in_scope(path: &Path, scope: &[PathBuf]) -> Result<PathBuf, String> {
    require_non_empty_scope(scope)?;
    let Ok(canonical) = std::fs::canonicalize(path) else {
        return Err("Access denied: file is outside the approved scope.".to_string());
    };
    if scope.iter().any(|allowed| allowed == &canonical) {
        return Ok(canonical);
    }
    Err(format!(
        "Access denied: {} is outside FOLIO_MCP_SCOPE_PATHS.",
        path.display()
    ))
}

fn validate_export_zip_destination(
    raw_output: &str,
    export_dir: Option<&Path>,
    verified_inputs: &[PathBuf],
) -> Result<PathBuf, String> {
    let Some(approved_dir_raw) = export_dir else {
        return Err(NO_EXPORT_DIR_ERROR.to_string());
    };
    let approved_dir = std::fs::canonicalize(approved_dir_raw)
        .map_err(|_| NO_EXPORT_DIR_ERROR.to_string())?;
    if !approved_dir.is_dir() {
        return Err(NO_EXPORT_DIR_ERROR.to_string());
    }

    let trimmed = raw_output.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err("Invalid output_path: path must be a non-empty absolute .zip path.".to_string());
    }
    let out_path = Path::new(trimmed);
    if !out_path.is_absolute() {
        return Err("Invalid output_path: destination must be an absolute path.".to_string());
    }
    for comp in out_path.components() {
        if matches!(comp, Component::ParentDir) {
            return Err("Invalid output_path: path traversal ('..') is not allowed.".to_string());
        }
    }
    let is_zip = out_path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("zip"))
        .unwrap_or(false);
    if !is_zip {
        return Err("Invalid output_path: destination must end with .zip.".to_string());
    }
    let Some(file_name) = out_path.file_name() else {
        return Err("Invalid output_path: missing archive file name.".to_string());
    };
    let Some(parent) = out_path.parent() else {
        return Err("Invalid output_path: missing parent directory.".to_string());
    };
    let canonical_parent = std::fs::canonicalize(parent).map_err(|_| {
        "Export rejected: destination parent directory does not exist or is not approved."
            .to_string()
    })?;
    if !canonical_parent.is_dir() || !canonical_parent.starts_with(&approved_dir) {
        return Err(format!(
            "Export rejected: {} is outside FOLIO_MCP_EXPORT_DIR ({}).",
            out_path.display(),
            approved_dir.display()
        ));
    }

    let dest = canonical_parent.join(file_name);
    if let Ok(meta) = std::fs::symlink_metadata(&dest) {
        if meta.is_dir() {
            return Err("Export rejected: destination path is a directory.".to_string());
        }
        return Err(format!(
            "Export rejected: destination already exists and will not be overwritten: {}",
            dest.display()
        ));
    }
    if verified_inputs.iter().any(|inp| inp == &dest) {
        return Err("Export rejected: output_path cannot match an input file.".to_string());
    }
    Ok(dest)
}

fn run_json_cli(args: &[String]) -> Result<(), String> {
    let mut scope_override: Option<String> = None;
    let mut rest: Vec<String> = Vec::new();
    let mut i = 0;
    while i < args.len() {
        if args[i] == "--scope" {
            let val = args
                .get(i + 1)
                .ok_or("Missing value for --scope <path[:path...]>")?;
            scope_override = Some(val.clone());
            i += 2;
        } else if let Some(val) = args[i].strip_prefix("--scope=") {
            scope_override = Some(val.to_string());
            i += 1;
        } else {
            rest.push(args[i].clone());
            i += 1;
        }
    }

    let scope = match scope_override {
        Some(raw) => parse_scope_env(Some(&raw)),
        None => active_scope_paths(),
    };
    let cmd = rest.first().map(|s| s.as_str()).ok_or(
        "Usage: folio-mcp --json [--scope <path[:path]>] <open|summary|read|section|query|search|inspect|list-zip|html|export|convert|annotations|group> <path> [arg]",
    )?;
    require_non_empty_scope(&scope)?;
    let path = rest.get(1).ok_or("Missing document path")?;
    let value = match cmd {
        "open" | "summary" => tool_open_document(&json!({ "path": path }), &scope)?,
        "read" | "section" => tool_read_document(
            &json!({
                "path": path,
                "heading_id": rest.get(2),
            }),
            &scope,
        )?,
        "query" => tool_read_document(
            &json!({
                "path": path,
                "filter": rest.get(2),
                "limit": 100,
            }),
            &scope,
        )?,
        "search" => {
            let query = rest.get(2).ok_or("Missing search query")?;
            tool_search_documents(&json!({ "path": path, "query": query }), &scope)?
        }
        "inspect" => tool_inspect_pdf(&json!({ "path": path }), &scope)?,
        "list-zip" => tool_list_zip(&json!({ "path": path }), &scope)?,
        "html" => tool_export_document(
            &json!({
                "path": path,
                "format": "html",
                "theme_id": rest.get(2),
            }),
            &scope,
        )?,
        "export" | "convert" => tool_export_document(
            &json!({
                "path": path,
                "format": rest.get(2).map(|s| s.as_str()).unwrap_or("html"),
                "theme_id": rest.get(3),
            }),
            &scope,
        )?,
        "annotations" => tool_list_annotations(&json!({ "path": path }), &scope)?,
        "group" => {
            let paths: Vec<&str> = rest[1..].iter().map(|s| s.as_str()).collect();
            tool_list_group_files(&json!({ "paths": paths }), &scope)?
        }
        other => return Err(format!("Unknown CLI command: {other}")),
    };
    let json_out = serde_json::to_string_pretty(&value).map_err(|e| e.to_string())?;
    let stdout = io::stdout();
    let mut out = stdout.lock();
    if let Err(err) = writeln!(out, "{json_out}").and_then(|()| out.flush()) {
        if err.kind() == io::ErrorKind::BrokenPipe {
            return Ok(());
        }
        return Err(err.to_string());
    }
    Ok(())
}

pub fn handle_jsonrpc_line(raw: &str) -> Option<String> {
    let scope = active_scope_paths();
    let export_dir = active_export_dir();
    handle_jsonrpc_line_with_scope_and_export(raw, &scope, export_dir.as_deref())
}

pub fn handle_jsonrpc_line_with_scope(raw: &str, scope: &[PathBuf]) -> Option<String> {
    handle_jsonrpc_line_with_scope_and_export(raw, scope, None)
}

pub fn handle_jsonrpc_line_with_scope_and_export(
    raw: &str,
    scope: &[PathBuf],
    export_dir: Option<&Path>,
) -> Option<String> {
    let req: Value = match serde_json::from_str(raw) {
        Ok(v) => v,
        Err(e) => {
            return Some(
                json!({
                    "jsonrpc": "2.0",
                    "id": Value::Null,
                    "error": { "code": -32700, "message": format!("Parse error: {e}") }
                })
                .to_string(),
            );
        }
    };

    let id = req.get("id").cloned();
    let method = req.get("method").and_then(|m| m.as_str()).unwrap_or("");
    let params = req.get("params").cloned().unwrap_or_else(|| json!({}));

    // Notifications carry no `id` and expect no response.
    id.as_ref()?;

    let response = match method {
        "initialize" => json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": {
                "protocolVersion": PROTOCOL_VERSION,
                "capabilities": {
                    "tools": {},
                    "prompts": {},
                    "resources": {}
                },
                "serverInfo": {
                    "name": "folio-mcp",
                    "version": env!("CARGO_PKG_VERSION")
                }
            }
        }),
        "ping" => json!({ "jsonrpc": "2.0", "id": id, "result": {} }),
        "tools/list" => json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": { "tools": list_tools() }
        }),
        "tools/call" => {
            let name = params.get("name").and_then(|n| n.as_str()).unwrap_or("");
            let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
            match call_tool(name, &args, scope, export_dir) {
                Ok(val) => json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "result": {
                        "content": [{
                            "type": "text",
                            "text": serde_json::to_string_pretty(&val).unwrap_or_default()
                        }],
                        "isError": false
                    }
                }),
                Err(err) => json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "result": {
                        "content": [{ "type": "text", "text": err }],
                        "isError": true
                    }
                }),
            }
        }
        "prompts/list" => json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": { "prompts": list_prompts() }
        }),
        "prompts/get" => {
            let name = params.get("name").and_then(|n| n.as_str()).unwrap_or("");
            let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
            match get_prompt(name, &args) {
                Ok(prompt) => json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "result": prompt
                }),
                Err(err) => json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "error": { "code": -32602, "message": err }
                }),
            }
        }
        "resources/list" => json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": { "resources": list_resources(scope) }
        }),
        "resources/read" => {
            let uri = params.get("uri").and_then(|u| u.as_str()).unwrap_or("");
            match read_resource(uri, scope) {
                Ok(contents) => json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "result": { "contents": contents }
                }),
                Err(err) => json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "error": { "code": -32002, "message": err }
                }),
            }
        }
        other => json!({
            "jsonrpc": "2.0",
            "id": id,
            "error": { "code": -32601, "message": format!("Method not found: {other}") }
        }),
    };

    Some(response.to_string())
}

fn list_tools() -> Value {
    json!([
        {
            "name": "open_document",
            "description": "Open a local document and inspect metadata, heading outline, sheet list, slide outline, or archive summary.",
            "inputSchema": {
                "type": "object",
                "required": ["path"],
                "properties": {
                    "path": { "type": "string" }
                }
            }
        },
        {
            "name": "read_document",
            "description": "Read bounded content from Markdown, DOCX, JSON, PPTX, CSV/TSV, or spreadsheets (supports heading_id, max_chars, sheet_index, offset, limit, filter).",
            "inputSchema": {
                "type": "object",
                "required": ["path"],
                "properties": {
                    "path": { "type": "string" },
                    "heading_id": { "type": "string" },
                    "max_chars": { "type": "integer", "minimum": 200, "maximum": 100000 },
                    "sheet_index": { "type": "integer", "minimum": 0 },
                    "offset": { "type": "integer", "minimum": 0 },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 500 },
                    "filter": { "type": "string" }
                }
            }
        },
        {
            "name": "search_documents",
            "description": "Search text inside Markdown, DOCX, JSON, PPTX, CSV/TSV, spreadsheets, or ZIP archives with bounded match counts.",
            "inputSchema": {
                "type": "object",
                "required": ["path", "query"],
                "properties": {
                    "path": { "type": "string" },
                    "query": { "type": "string" },
                    "max_matches": { "type": "integer", "minimum": 1, "maximum": 100 }
                }
            }
        },
        {
            "name": "inspect_pdf",
            "description": "Inspect PDF classification (text-based vs scanned), page counts, OCR needs, tables, and extracted Markdown via pdf-inspector.",
            "inputSchema": {
                "type": "object",
                "required": ["path"],
                "properties": {
                    "path": { "type": "string" }
                }
            }
        },
        {
            "name": "list_zip",
            "description": "List entries inside a local ZIP archive with zip-slip safety validation.",
            "inputSchema": {
                "type": "object",
                "required": ["path"],
                "properties": {
                    "path": { "type": "string" }
                }
            }
        },
        {
            "name": "export_document",
            "description": "Export a document to sanitized styled HTML, plain text, or JSON summary (themes: warm-editorial, swiss-grid, paper-serif, graphite-dark, terminal-mono, newsletter-clean).",
            "inputSchema": {
                "type": "object",
                "required": ["path"],
                "properties": {
                    "path": { "type": "string" },
                    "format": { "type": "string", "enum": ["html", "text", "markdown", "json", "csv"] },
                    "theme_id": { "type": "string" }
                }
            }
        },
        {
            "name": "export_zip",
            "description": "Bundle one or more local files into a new ZIP archive at output_path.",
            "inputSchema": {
                "type": "object",
                "required": ["paths", "output_path"],
                "properties": {
                    "paths": { "type": "array", "items": { "type": "string" } },
                    "output_path": { "type": "string" }
                }
            }
        },
        {
            "name": "list_annotations",
            "description": "Read saved Folio sidecar annotations (<file>.folio-annotations.json) if present.",
            "inputSchema": {
                "type": "object",
                "required": ["path"],
                "properties": {
                    "path": { "type": "string" }
                }
            }
        },
        {
            "name": "list_group_files",
            "description": "Summarize metadata and readiness across a workspace group of document paths.",
            "inputSchema": {
                "type": "object",
                "required": ["paths"],
                "properties": {
                    "paths": { "type": "array", "items": { "type": "string" } }
                }
            }
        }
    ])
}

fn list_prompts() -> Value {
    json!([
        {
            "name": "summarize-doc",
            "description": "Executive summary with key facts, headings, and citations.",
            "arguments": [
                { "name": "path", "description": "Absolute path to document", "required": true }
            ]
        },
        {
            "name": "extract-tables-json",
            "description": "Extract tabular data into normalized JSON objects.",
            "arguments": [
                { "name": "path", "description": "Absolute path to PDF, spreadsheet, CSV, or Markdown", "required": true }
            ]
        },
        {
            "name": "compare-docs",
            "description": "Structured diff of claims, metrics, and structure across two documents.",
            "arguments": [
                { "name": "path_a", "description": "First document path", "required": true },
                { "name": "path_b", "description": "Second document path", "required": true }
            ]
        },
        {
            "name": "fill-and-sign-pdf",
            "description": "Checklist to inspect a PDF, review fields, and prepare for Folio E-Sign.",
            "arguments": [
                { "name": "path", "description": "Absolute path to PDF", "required": true }
            ]
        },
        {
            "name": "redact-pii",
            "description": "Scan a document for emails, phones, SSNs, cards, and IPv4 addresses before sharing.",
            "arguments": [
                { "name": "path", "description": "Absolute path to document", "required": true }
            ]
        },
        {
            "name": "convert-format",
            "description": "Plan and execute clean conversion between Markdown, HTML, CSV, JSON, YAML, or XLSX.",
            "arguments": [
                { "name": "path", "description": "Source document path", "required": true },
                { "name": "target_format", "description": "Desired output format", "required": true }
            ]
        },
        {
            "name": "group-brief",
            "description": "Produce a unified brief across all files in a Folio workspace group.",
            "arguments": [
                { "name": "paths", "description": "Comma-separated document paths", "required": true }
            ]
        }
    ])
}

fn get_prompt(name: &str, args: &Value) -> Result<Value, String> {
    let arg_str = |key: &str, fallback: &str| -> String {
        args.get(key)
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(fallback)
            .to_string()
    };

    let (description, text) = match name {
        "summarize-doc" => {
            let path = arg_str("path", "<path>");
            (
                "Executive summary with key facts, headings, and citations.",
                format!(
                    "Use Folio MCP tools (open_document, inspect_pdf if PDF, then read_document) on {path}. Produce a concise executive summary with key takeaways, bulleted facts, open risks, and section or page citations."
                ),
            )
        }
        "extract-tables-json" => {
            let path = arg_str("path", "<path>");
            (
                "Extract tabular data into normalized JSON objects.",
                format!(
                    "Inspect {path} with Folio MCP tools (inspect_pdf for PDFs or read_document for CSV/TSV/XLSX/Markdown). Return every table as normalized JSON arrays of objects with consistent snake_case keys and preserved numeric types."
                ),
            )
        }
        "compare-docs" => {
            let a = arg_str("path_a", "<path_a>");
            let b = arg_str("path_b", "<path_b>");
            (
                "Structured diff of claims, metrics, and structure across two documents.",
                format!(
                    "Open and read both {a} and {b} using Folio MCP tools. Compare structure, key claims, numbers, dates, and action items in a concise side-by-side table, highlighting agreements and contradictions."
                ),
            )
        }
        "fill-and-sign-pdf" => {
            let path = arg_str("path", "<path>");
            (
                "Checklist to inspect a PDF, review fields, and prepare for Folio E-Sign.",
                format!(
                    "Run inspect_pdf on {path}. Identify signature lines, date fields, initials, checkboxes, and legal obligations. Provide a short checklist before the user completes signing inside Folio's local E-Sign studio."
                ),
            )
        }
        "redact-pii" => {
            let path = arg_str("path", "<path>");
            (
                "Scan a document for emails, phones, SSNs, cards, and IPv4 addresses before sharing.",
                format!(
                    "Read {path} with Folio MCP tools (or inspect_pdf for PDFs). List every potential email, phone number, SSN, credit card, or IPv4 address with page or line location and suggest what to redact in Folio before sharing externally."
                ),
            )
        }
        "convert-format" => {
            let path = arg_str("path", "<path>");
            let fmt = arg_str("target_format", "html");
            (
                "Plan and execute clean conversion between Markdown, HTML, CSV, JSON, YAML, or XLSX.",
                format!(
                    "Inspect {path} with open_document and convert it to {fmt} using export_document (when supported). Note any formatting or schema details to preserve and recommend saving to a new output path so the original stays untouched."
                ),
            )
        }
        "group-brief" => {
            let paths = arg_str("paths", "<paths>");
            (
                "Produce a unified brief across all files in a Folio workspace group.",
                format!(
                    "Use list_group_files on [{paths}], then read or inspect the key documents in order. Write a single unified brief covering overall purpose, key figures with filename citations, conflicts across files, and recommended next actions."
                ),
            )
        }
        other => return Err(format!("Unknown prompt: {other}")),
    };

    Ok(json!({
        "description": description,
        "messages": [
            {
                "role": "user",
                "content": { "type": "text", "text": text }
            }
        ]
    }))
}

fn mime_for_kind(kind: DocKind) -> &'static str {
    match kind {
        DocKind::Pdf => "application/pdf",
        DocKind::Markdown => "text/markdown",
        DocKind::Docx => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        DocKind::Csv => "text/csv",
        DocKind::Tsv => "text/tab-separated-values",
        DocKind::Spreadsheet => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        DocKind::Pptx => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        DocKind::Json => "application/json",
        DocKind::Image => "image/*",
        DocKind::Zip => "application/zip",
    }
}

fn list_resources(scope: &[PathBuf]) -> Value {
    if scope.is_empty() {
        return Value::Array(Vec::new());
    }
    let items: Vec<Value> = scope
        .iter()
        .filter_map(|p| {
            let canonical = validate_input_file(p).ok()?;
            let kind = detect_doc_kind(&canonical).ok()?;
            let name = canonical
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("Document")
                .to_string();
            let size = std::fs::metadata(&canonical).ok()?.len();
            Some(json!({
                "uri": format!("file://{}", canonical.to_string_lossy()),
                "name": name,
                "mimeType": mime_for_kind(kind),
                "description": format!("Scoped Folio {:?} document ({} bytes)", kind, size)
            }))
        })
        .collect();
    Value::Array(items)
}

fn read_resource(uri: &str, scope: &[PathBuf]) -> Result<Value, String> {
    require_non_empty_scope(scope)?;
    let raw_path = uri
        .strip_prefix("file://")
        .ok_or_else(|| format!("Unsupported resource URI: {uri}"))?;
    let scoped_path = ensure_path_in_scope(Path::new(raw_path), scope)?;
    let path = validate_input_file(&scoped_path).map_err(|e| e.to_string())?;
    let kind = detect_doc_kind(&path).map_err(|e| e.to_string())?;

    let text = match kind {
        DocKind::Markdown | DocKind::Json => std::fs::read_to_string(&path)
            .map_err(|e| e.to_string())?
            .chars()
            .take(DEFAULT_MAX_CHARS)
            .collect(),
        DocKind::Docx => {
            let html = docx::parse_docx_file(&path).map_err(|e| e.to_string())?.html;
            strip_tags(&html).chars().take(DEFAULT_MAX_CHARS).collect()
        }
        DocKind::Pdf => {
            let report = inspect_pdf_path(&path)?;
            report.markdown.chars().take(DEFAULT_MAX_CHARS).collect()
        }
        _ => {
            let summary = tool_open_document(&json!({ "path": path }), scope)?;
            serde_json::to_string_pretty(&summary).map_err(|e| e.to_string())?
        }
    };

    Ok(json!([
        {
            "uri": uri,
            "mimeType": mime_for_kind(kind),
            "text": text
        }
    ]))
}

fn call_tool(
    name: &str,
    args: &Value,
    scope: &[PathBuf],
    export_dir: Option<&Path>,
) -> Result<Value, String> {
    match name {
        "open_document" | "folio_open_summary" => tool_open_document(args, scope),
        "read_document" | "folio_read_section" | "folio_query_sheet" => {
            tool_read_document(args, scope)
        }
        "search_documents" | "folio_search_document" => tool_search_documents(args, scope),
        "inspect_pdf" => tool_inspect_pdf(args, scope),
        "list_zip" => tool_list_zip(args, scope),
        "export_document" | "folio_export_styled_html" => tool_export_document(args, scope),
        "export_zip" => tool_export_zip(args, scope, export_dir),
        "list_annotations" => tool_list_annotations(args, scope),
        "list_group_files" => tool_list_group_files(args, scope),
        other => Err(format!("Unknown tool: {other}")),
    }
}

fn req_path(args: &Value, scope: &[PathBuf]) -> Result<(PathBuf, DocKind, u64), String> {
    require_non_empty_scope(scope)?;
    let raw = args
        .get("path")
        .and_then(|v| v.as_str())
        .ok_or("Missing required string parameter: path")?;
    let scoped = ensure_path_in_scope(Path::new(raw), scope)?;
    let canonical = validate_input_file(&scoped).map_err(|e| e.to_string())?;
    let size = std::fs::metadata(&canonical).map_err(|e| e.to_string())?.len();
    let kind = detect_doc_kind(&canonical).map_err(|e| e.to_string())?;
    Ok((canonical, kind, size))
}

fn tool_open_document(args: &Value, scope: &[PathBuf]) -> Result<Value, String> {
    let (path, kind, size_bytes) = req_path(args, scope)?;
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("Untitled")
        .to_string();

    let (headings, sheets, has_media) = match kind {
        DocKind::Json => {
            let raw = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
            (json!(folio_core::types::json_outline(&raw).1), json!([]), false)
        }
        DocKind::Markdown => {
            let md = markdown::parse_markdown_file(&path).map_err(|e| e.to_string())?;
            (json!(md.headings), json!([]), false)
        }
        DocKind::Docx => {
            let doc = docx::parse_docx_file(&path).map_err(|e| e.to_string())?;
            (json!(doc.headings), json!([]), doc.has_media)
        }
        DocKind::Csv | DocKind::Tsv => {
            let delim = if kind == DocKind::Tsv { b'\t' } else { b',' };
            let idx = tabular::CsvIndex::build(&path, delim).map_err(|e| e.to_string())?;
            (json!([]), json!([idx.sheet_info()]), false)
        }
        DocKind::Spreadsheet => {
            let wb = tabular::WorkbookState::open(&path).map_err(|e| e.to_string())?;
            (json!([]), json!(wb.sheets), false)
        }
        DocKind::Pdf => {
            let _ = pdf::validate_pdf_size(&path).map_err(|e| e.to_string())?;
            (json!([]), json!([]), false)
        }
        DocKind::Pptx => {
            let deck = pptx::parse_pptx_file(&path).map_err(|e| e.to_string())?;
            let slide_headings: Vec<_> = deck
                .slides
                .iter()
                .enumerate()
                .map(|(i, s)| {
                    json!({
                        "level": 1,
                        "text": if s.title.is_empty() { format!("Slide {}", i + 1) } else { s.title.clone() },
                        "id": format!("slide-{}", i + 1),
                    })
                })
                .collect();
            (json!(slide_headings), json!([]), deck.has_media)
        }
        DocKind::Image => {
            let _ = image::inspect_image_file(&path).map_err(|e| e.to_string())?;
            (json!([]), json!([]), true)
        }
        DocKind::Zip => {
            let info = list_zip_archive(&path).map_err(|e| e.to_string())?;
            let entries: Vec<_> = info
                .entries
                .iter()
                .take(100)
                .enumerate()
                .map(|(i, e)| {
                    json!({
                        "level": 1,
                        "text": e.path,
                        "id": format!("zip-{}", i),
                    })
                })
                .collect();
            (json!(entries), json!([]), false)
        }
    };

    Ok(json!({
        "path": path.to_string_lossy(),
        "fileName": file_name,
        "sizeBytes": size_bytes,
        "kind": kind,
        "headings": headings,
        "sheets": sheets,
        "hasMedia": has_media,
    }))
}

fn tool_read_document(args: &Value, scope: &[PathBuf]) -> Result<Value, String> {
    let (path, kind, _) = req_path(args, scope)?;
    let heading_id = args.get("heading_id").and_then(|v| v.as_str());
    let max_chars = args
        .get("max_chars")
        .and_then(|v| v.as_u64())
        .unwrap_or(DEFAULT_MAX_CHARS as u64)
        .clamp(200, 100_000) as usize;

    match kind {
        DocKind::Csv | DocKind::Tsv => {
            let offset = args.get("offset").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
            let limit = args.get("limit").and_then(|v| v.as_u64()).unwrap_or(50) as usize;
            let filter = args.get("filter").and_then(|v| v.as_str());
            let delim = if kind == DocKind::Tsv { b'\t' } else { b',' };
            let idx = tabular::CsvIndex::build(&path, delim).map_err(|e| e.to_string())?;
            let page = idx.read_page(offset, limit, filter).map_err(|e| e.to_string())?;
            serde_json::to_value(page).map_err(|e| e.to_string())
        }
        DocKind::Spreadsheet => {
            let sheet_index = args.get("sheet_index").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
            let offset = args.get("offset").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
            let limit = args.get("limit").and_then(|v| v.as_u64()).unwrap_or(50) as usize;
            let filter = args.get("filter").and_then(|v| v.as_str());
            let mut wb = tabular::WorkbookState::open(&path).map_err(|e| e.to_string())?;
            let page = wb
                .read_page(sheet_index, offset, limit, filter)
                .map_err(|e| e.to_string())?;
            serde_json::to_value(page).map_err(|e| e.to_string())
        }
        DocKind::Markdown | DocKind::Docx => {
            let html = match kind {
                DocKind::Markdown => markdown::parse_markdown_file(&path).map_err(|e| e.to_string())?.html,
                _ => docx::parse_docx_file(&path).map_err(|e| e.to_string())?.html,
            };
            let slice = if let Some(hid) = heading_id {
                let needle = format!("id=\"{hid}\"");
                let start = html.find(&needle).unwrap_or(0);
                html[start..].chars().take(max_chars).collect::<String>()
            } else {
                html.chars().take(max_chars).collect::<String>()
            };
            Ok(json!({
                "kind": kind,
                "headingId": heading_id,
                "truncated": html.len() > slice.len(),
                "html": slice,
            }))
        }
        DocKind::Json => {
            let raw = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
            let slice: String = raw.chars().take(max_chars).collect();
            Ok(json!({
                "kind": kind,
                "truncated": raw.len() > slice.len(),
                "text": slice,
            }))
        }
        DocKind::Pdf => tool_inspect_pdf(args, scope),
        DocKind::Pptx => {
            let deck = pptx::parse_pptx_file(&path).map_err(|e| e.to_string())?;
            let mut slides_out = Vec::new();
            for s in deck.slides {
                let mut body = String::new();
                for tb in &s.text_boxes {
                    for p in &tb.paragraphs {
                        for r in &p.runs {
                            body.push_str(&r.text);
                        }
                        body.push('\n');
                    }
                }
                slides_out.push(json!({
                    "slide": s.index + 1,
                    "title": s.title,
                    "text": body.trim(),
                    "notes": s.notes
                }));
            }
            Ok(json!({ "kind": kind, "slides": slides_out }))
        }
        DocKind::Zip => tool_list_zip(args, scope),
        DocKind::Image => {
            let info = image::inspect_image_file(&path).map_err(|e| e.to_string())?;
            Ok(json!({
                "kind": kind,
                "image": {
                    "mimeType": info.mime_type,
                    "width": info.width,
                    "height": info.height,
                    "formatLabel": info.format_label,
                    "sizeBytes": info.size_bytes,
                }
            }))
        }
    }
}

fn tool_search_documents(args: &Value, scope: &[PathBuf]) -> Result<Value, String> {
    let (path, kind, _) = req_path(args, scope)?;
    let query = args
        .get("query")
        .and_then(|v| v.as_str())
        .filter(|q| !q.trim().is_empty())
        .ok_or("Missing non-empty parameter: query")?;
    let max_matches = args
        .get("max_matches")
        .and_then(|v| v.as_u64())
        .unwrap_or(25)
        .clamp(1, 100) as usize;
    let q_lower = query.to_ascii_lowercase();

    match kind {
        DocKind::Json | DocKind::Markdown | DocKind::Docx => {
            let raw = if kind == DocKind::Json {
                std::fs::read_to_string(&path).map_err(|e| e.to_string())?
            } else if kind == DocKind::Markdown {
                markdown::parse_markdown_file(&path).map_err(|e| e.to_string())?.html
            } else {
                docx::parse_docx_file(&path).map_err(|e| e.to_string())?.html
            };
            let plain = if kind == DocKind::Json {
                raw
            } else {
                strip_tags(&raw)
            };
            let mut matches = Vec::new();
            for (idx, line) in plain.lines().enumerate() {
                if line.to_ascii_lowercase().contains(&q_lower) {
                    matches.push(json!({
                        "line": idx + 1,
                        "text": line.trim().chars().take(240).collect::<String>()
                    }));
                    if matches.len() >= max_matches {
                        break;
                    }
                }
            }
            Ok(json!({ "query": query, "count": matches.len(), "matches": matches }))
        }
        DocKind::Csv | DocKind::Tsv | DocKind::Spreadsheet => {
            let page = tool_read_document(
                &json!({
                    "path": path,
                    "limit": max_matches,
                    "filter": query,
                }),
                scope,
            )?;
            Ok(json!({
                "query": query,
                "matchedRows": page.get("matchedRows"),
                "headers": page.get("headers"),
                "rows": page.get("rows"),
            }))
        }
        DocKind::Pdf => {
            let report = inspect_pdf_path(&path)?;
            let mut matches = Vec::new();
            for (idx, line) in report.markdown.lines().enumerate() {
                if line.to_ascii_lowercase().contains(&q_lower) {
                    matches.push(json!({
                        "line": idx + 1,
                        "text": line.trim().chars().take(240).collect::<String>()
                    }));
                    if matches.len() >= max_matches {
                        break;
                    }
                }
            }
            Ok(json!({ "query": query, "count": matches.len(), "matches": matches }))
        }
        DocKind::Pptx => {
            let deck = pptx::parse_pptx_file(&path).map_err(|e| e.to_string())?;
            let mut matches = Vec::new();
            for slide in deck.slides {
                let mut text = slide.title.clone();
                for tb in &slide.text_boxes {
                    for p in &tb.paragraphs {
                        for r in &p.runs {
                            text.push(' ');
                            text.push_str(&r.text);
                        }
                    }
                }
                if !slide.notes.is_empty() {
                    text.push(' ');
                    text.push_str(&slide.notes);
                }
                if text.to_ascii_lowercase().contains(&q_lower) {
                    matches.push(json!({
                        "slide": slide.index + 1,
                        "title": slide.title,
                        "text": text.trim().chars().take(240).collect::<String>(),
                    }));
                    if matches.len() >= max_matches {
                        break;
                    }
                }
            }
            Ok(json!({ "query": query, "count": matches.len(), "matches": matches }))
        }
        DocKind::Image => Err("Image files do not contain searchable text".into()),
        DocKind::Zip => {
            let info = list_zip_archive(&path).map_err(|e| e.to_string())?;
            let matches: Vec<_> = info
                .entries
                .into_iter()
                .filter(|e| e.path.to_ascii_lowercase().contains(&q_lower))
                .take(max_matches)
                .map(|e| json!({ "path": e.path, "size": e.uncompressed_size, "isDir": e.is_dir }))
                .collect();
            Ok(json!({ "query": query, "count": matches.len(), "matches": matches }))
        }
    }
}

fn tool_inspect_pdf(args: &Value, scope: &[PathBuf]) -> Result<Value, String> {
    let (path, kind, _) = req_path(args, scope)?;
    if kind != DocKind::Pdf {
        return Err("inspect_pdf requires a PDF file".into());
    }
    let report = inspect_pdf_path(&path)?;
    serde_json::to_value(report).map_err(|e| e.to_string())
}

fn tool_list_zip(args: &Value, scope: &[PathBuf]) -> Result<Value, String> {
    let (path, kind, _) = req_path(args, scope)?;
    if kind != DocKind::Zip {
        return Err("list_zip requires a ZIP archive".into());
    }
    let info = list_zip_archive(&path).map_err(|e| e.to_string())?;
    serde_json::to_value(info).map_err(|e| e.to_string())
}

fn tool_export_document(args: &Value, scope: &[PathBuf]) -> Result<Value, String> {
    let (path, kind, _) = req_path(args, scope)?;
    let format = args
        .get("format")
        .and_then(|v| v.as_str())
        .unwrap_or("html")
        .to_ascii_lowercase();
    let theme_id = args
        .get("theme_id")
        .and_then(|v| v.as_str())
        .unwrap_or("warm-editorial");

    if format == "json" {
        return tool_open_document(args, scope);
    }

    if format == "text" || format == "markdown" {
        let text = match kind {
            DocKind::Markdown => std::fs::read_to_string(&path).map_err(|e| e.to_string())?,
            DocKind::Json => std::fs::read_to_string(&path).map_err(|e| e.to_string())?,
            DocKind::Docx => strip_tags(&docx::parse_docx_file(&path).map_err(|e| e.to_string())?.html),
            DocKind::Pdf => inspect_pdf_path(&path)?.markdown,
            _ => return Err(format!("export_document format '{format}' is not supported for {:?}", kind)),
        };
        return Ok(json!({ "format": format, "content": text }));
    }

    if format == "csv" {
        let page = tool_read_document(&json!({ "path": path, "limit": 500 }), scope)?;
        let headers = page
            .get("headers")
            .and_then(|v| v.as_array())
            .ok_or("CSV export requires a tabular document")?;
        let rows = page
            .get("rows")
            .and_then(|v| v.as_array())
            .ok_or("CSV export requires rows")?;
        let escape_csv = |s: &str| {
            if s.contains([',', '"', '\n', '\r']) {
                format!("\"{}\"", s.replace('"', "\"\""))
            } else {
                s.to_string()
            }
        };
        let mut lines = Vec::with_capacity(rows.len() + 1);
        lines.push(
            headers
                .iter()
                .map(|h| escape_csv(h.as_str().unwrap_or("")))
                .collect::<Vec<_>>()
                .join(","),
        );
        for row in rows {
            if let Some(cells) = row.as_array() {
                lines.push(
                    cells
                        .iter()
                        .map(|c| escape_csv(c.as_str().unwrap_or("")))
                        .collect::<Vec<_>>()
                        .join(","),
                );
            }
        }
        return Ok(json!({ "format": "csv", "content": lines.join("\n") }));
    }

    let (bg, fg, accent) = match theme_id {
        "swiss-grid" => ("#ffffff", "#111111", "#e11d48"),
        "paper-serif" => ("#f8f4ec", "#24211c", "#7c4a1e"),
        "graphite-dark" => ("#161618", "#f4f4f5", "#0a84ff"),
        "terminal-mono" => ("#0d1117", "#e6edf3", "#3fb950"),
        "newsletter-clean" => ("#fdfdfd", "#1f2937", "#2563eb"),
        _ => ("#fbfaf8", "#18181b", "#007aff"),
    };

    let body = match kind {
        DocKind::Markdown => markdown::parse_markdown_file(&path).map_err(|e| e.to_string())?.html,
        DocKind::Docx => docx::parse_docx_file(&path).map_err(|e| e.to_string())?.html,
        _ => return Err("export_document HTML mode supports Markdown and DOCX documents".into()),
    };

    let html = format!(
        "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><style>body{{margin:0 auto;max-width:72ch;padding:40px 24px;background:{bg};color:{fg};font:15px/1.62 -apple-system,BlinkMacSystemFont,system-ui,sans-serif}}a{{color:{accent}}}table{{border-collapse:collapse;width:100%}}th,td{{border:1px solid rgba(128,128,128,.28);padding:6px 10px}}pre{{padding:14px;border-radius:8px;background:rgba(128,128,128,.1);overflow-x:auto}}</style></head><body>{body}</body></html>"
    );

    Ok(json!({ "format": "html", "themeId": theme_id, "html": html }))
}

fn tool_export_zip(
    args: &Value,
    scope: &[PathBuf],
    export_dir: Option<&Path>,
) -> Result<Value, String> {
    require_non_empty_scope(scope)?;
    let raw_paths = args
        .get("paths")
        .and_then(|v| v.as_array())
        .ok_or("Missing required array parameter: paths")?;
    if raw_paths.is_empty() {
        return Err("paths must contain at least one approved file.".to_string());
    }
    let output_path = args
        .get("output_path")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .ok_or("Missing required string parameter: output_path")?;

    let mut verified_paths = Vec::with_capacity(raw_paths.len());
    for item in raw_paths {
        let raw = item
            .as_str()
            .ok_or("All entries in paths must be strings")?;
        let scoped = ensure_path_in_scope(Path::new(raw), scope)?;
        let canonical = validate_input_file(&scoped).map_err(|e| e.to_string())?;
        verified_paths.push(canonical);
    }

    let validated_dest = validate_export_zip_destination(output_path, export_dir, &verified_paths)?;
    let result = export_files_to_zip_archive_no_clobber(&verified_paths, &validated_dest, true)
        .map_err(|e| e.to_string())?;
    serde_json::to_value(result).map_err(|e| e.to_string())
}

fn tool_list_annotations(args: &Value, scope: &[PathBuf]) -> Result<Value, String> {
    let (path, _, _) = req_path(args, scope)?;
    let sidecar = PathBuf::from(format!("{}.folio-annotations.json", path.to_string_lossy()));
    if !sidecar.exists() {
        return Ok(json!({
            "path": path.to_string_lossy(),
            "sidecarPath": sidecar.to_string_lossy(),
            "annotations": []
        }));
    }
    let raw = std::fs::read_to_string(&sidecar).map_err(|e| e.to_string())?;
    let parsed: Value = serde_json::from_str(&raw)
        .map_err(|e| format!("Invalid annotations sidecar JSON: {e}"))?;
    let annotations = if parsed.is_array() {
        parsed
    } else {
        parsed.get("annotations").cloned().unwrap_or_else(|| json!([]))
    };
    Ok(json!({
        "path": path.to_string_lossy(),
        "sidecarPath": sidecar.to_string_lossy(),
        "annotations": annotations
    }))
}

fn tool_list_group_files(args: &Value, scope: &[PathBuf]) -> Result<Value, String> {
    require_non_empty_scope(scope)?;
    let raw_paths = args
        .get("paths")
        .and_then(|v| v.as_array())
        .ok_or("Missing required array parameter: paths")?;

    let mut files = Vec::new();
    for item in raw_paths {
        let Some(raw) = item.as_str() else { continue };
        let path_obj = Path::new(raw);
        let scoped = match ensure_path_in_scope(path_obj, scope) {
            Ok(p) => p,
            Err(err) => {
                files.push(json!({ "path": raw, "ready": false, "error": err }));
                continue;
            }
        };
        let Ok(canonical) = validate_input_file(&scoped) else {
            files.push(json!({ "path": raw, "ready": false, "error": "File not accessible" }));
            continue;
        };
        let size = std::fs::metadata(&canonical).map(|m| m.len()).unwrap_or(0);
        let kind = detect_doc_kind(&canonical).ok();
        let file_name = canonical
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("Untitled");
        files.push(json!({
            "path": canonical.to_string_lossy(),
            "fileName": file_name,
            "kind": kind,
            "sizeBytes": size,
            "ready": kind.is_some()
        }));
    }
    Ok(json!({ "count": files.len(), "files": files }))
}

fn strip_tags(html: &str) -> String {
    let mut out = String::with_capacity(html.len());
    let mut in_tag = false;
    for ch in html.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => {
                in_tag = false;
                out.push('\n');
            }
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn fixture(name: &str) -> String {
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../tests/fixtures")
            .join(name)
            .to_string_lossy()
            .into_owned()
    }

    fn temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("folio-mcp-test-{label}-{nanos}"));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn mcp_initialize_lists_tools_prompts_and_capabilities() {
        let init: Value = serde_json::from_str(
            &handle_jsonrpc_line_with_scope(r#"{"jsonrpc":"2.0","id":1,"method":"initialize"}"#, &[])
                .unwrap(),
        )
        .unwrap();
        assert_eq!(init["result"]["serverInfo"]["name"], "folio-mcp");
        assert!(init["result"]["capabilities"].get("prompts").is_some());
        assert!(init["result"]["capabilities"].get("resources").is_some());

        let tools: Value = serde_json::from_str(
            &handle_jsonrpc_line_with_scope(r#"{"jsonrpc":"2.0","id":2,"method":"tools/list"}"#, &[])
                .unwrap(),
        )
        .unwrap();
        let tool_arr = tools["result"]["tools"].as_array().unwrap();
        assert_eq!(tool_arr.len(), 9);

        let prompts: Value = serde_json::from_str(
            &handle_jsonrpc_line_with_scope(r#"{"jsonrpc":"2.0","id":3,"method":"prompts/list"}"#, &[])
                .unwrap(),
        )
        .unwrap();
        assert_eq!(prompts["result"]["prompts"].as_array().unwrap().len(), 7);

        let prompt_get: Value = serde_json::from_str(
            &handle_jsonrpc_line_with_scope(
                r#"{"jsonrpc":"2.0","id":4,"method":"prompts/get","params":{"name":"group-brief","arguments":{"paths":"/a.pdf,/b.csv"}}}"#,
                &[],
            )
            .unwrap(),
        )
        .unwrap();
        assert!(prompt_get["result"]["messages"][0]["content"]["text"]
            .as_str()
            .unwrap()
            .contains("/a.pdf,/b.csv"));

        assert!(
            handle_jsonrpc_line_with_scope(r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#, &[])
                .is_none()
        );
    }

    #[test]
    fn mcp_tools_and_scope_resources_work_against_fixtures_and_temp_dir() {
        let md = fixture("sample.md");
        let csv = fixture("sample.csv");
        let docx = fixture("sample.docx");
        let pdf = fixture("sample.pdf");
        let fixture_scope = parse_scope_env(Some(&format!("{md}:{csv}:{docx}:{pdf}")));

        let sum = tool_open_document(&json!({ "path": md }), &fixture_scope).unwrap();
        assert_eq!(sum["kind"], "markdown");

        let q = tool_read_document(&json!({ "path": csv, "offset": 2000, "limit": 5 }), &fixture_scope).unwrap();
        assert_eq!(q["rows"].as_array().unwrap().len(), 5);

        let s = tool_search_documents(&json!({ "path": docx, "query": "Latency" }), &fixture_scope).unwrap();
        assert!(s["count"].as_u64().unwrap() >= 1);

        let inspected = tool_inspect_pdf(&json!({ "path": pdf }), &fixture_scope).unwrap();
        assert_eq!(inspected["classification"], "TextBased");

        let exported =
            tool_export_document(&json!({ "path": md, "format": "html", "theme_id": "swiss-grid" }), &fixture_scope)
                .unwrap();
        assert!(exported["html"].as_str().unwrap().contains("#e11d48"));

        let dir = temp_dir("bundle");
        let export_dir = dir.join("exports");
        std::fs::create_dir_all(&export_dir).unwrap();
        let zip_out = export_dir.join("out.zip");
        let zipped = tool_export_zip(
            &json!({ "paths": [md, csv], "output_path": zip_out }),
            &fixture_scope,
            Some(&export_dir),
        )
        .unwrap();
        assert_eq!(zipped["fileCount"], 2);

        let zip_scope = parse_scope_env(Some(&zip_out.to_string_lossy()));
        let listed = tool_list_zip(&json!({ "path": zip_out }), &zip_scope).unwrap();
        assert_eq!(listed["totalEntries"], 2);

        let grp = tool_list_group_files(&json!({ "paths": [md, pdf] }), &fixture_scope).unwrap();
        assert_eq!(grp["count"], 2);

        // Sidecar annotations check.
        let ann_file = dir.join("note.md");
        std::fs::write(&ann_file, "# Note\n").unwrap();
        let sidecar = dir.join("note.md.folio-annotations.json");
        std::fs::write(&sidecar, r#"{"annotations":[{"id":"a1","type":"highlight","text":"hi"}]}"#).unwrap();
        let allowed = std::fs::canonicalize(&ann_file).unwrap();
        let scope = vec![allowed.clone()];
        let anns = tool_list_annotations(&json!({ "path": ann_file }), &scope).unwrap();
        assert_eq!(anns["annotations"].as_array().unwrap().len(), 1);

        // Scope allowlist enforcement & resources/list + resources/read.
        let res_list: Value = serde_json::from_str(
            &handle_jsonrpc_line_with_scope(r#"{"jsonrpc":"2.0","id":10,"method":"resources/list"}"#, &scope)
                .unwrap(),
        )
        .unwrap();
        assert_eq!(res_list["result"]["resources"].as_array().unwrap().len(), 1);

        let res_read = read_resource(&format!("file://{}", allowed.to_string_lossy()), &scope).unwrap();
        assert!(res_read[0]["text"].as_str().unwrap().contains("# Note"));

        let denied = tool_open_document(&json!({ "path": md }), &scope).unwrap_err();
        assert!(denied.contains("outside FOLIO_MCP_SCOPE_PATHS"));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn empty_scope_denies_all_reads_searches_listings_and_exports() {
        let md = fixture("sample.md");
        let dir = temp_dir("empty-scope");
        let export_dir = dir.join("exports");
        std::fs::create_dir_all(&export_dir).unwrap();
        let zip_out = export_dir.join("out.zip");

        let empty: Vec<PathBuf> = Vec::new();
        assert!(tool_open_document(&json!({ "path": md }), &empty)
            .unwrap_err()
            .contains("No files are approved"));
        assert!(tool_read_document(&json!({ "path": md }), &empty)
            .unwrap_err()
            .contains("No files are approved"));
        assert!(tool_search_documents(&json!({ "path": md, "query": "a" }), &empty)
            .unwrap_err()
            .contains("No files are approved"));
        assert!(tool_export_document(&json!({ "path": md, "format": "html" }), &empty)
            .unwrap_err()
            .contains("No files are approved"));
        assert!(tool_export_zip(
            &json!({ "paths": [md], "output_path": zip_out }),
            &empty,
            Some(&export_dir),
        )
        .unwrap_err()
        .contains("No files are approved"));
        assert!(tool_list_annotations(&json!({ "path": md }), &empty)
            .unwrap_err()
            .contains("No files are approved"));
        assert!(tool_list_group_files(&json!({ "paths": [md] }), &empty)
            .unwrap_err()
            .contains("No files are approved"));
        assert!(read_resource(&format!("file://{md}"), &empty)
            .unwrap_err()
            .contains("No files are approved"));
        assert_eq!(list_resources(&empty).as_array().unwrap().len(), 0);

        // Invalid scope entries must be dropped, leaving scope empty.
        let invalid = parse_scope_env(Some("/nonexistent/folio/file.md:  "));
        assert!(invalid.is_empty());
        assert!(tool_open_document(&json!({ "path": md }), &invalid)
            .unwrap_err()
            .contains("No files are approved"));

        // Sibling file next to approved file is denied.
        let allowed_file = dir.join("allowed.md");
        let sibling_file = dir.join("secret.md");
        std::fs::write(&allowed_file, "ok").unwrap();
        std::fs::write(&sibling_file, "secret").unwrap();
        let scope = parse_scope_env(Some(&allowed_file.to_string_lossy()));
        assert!(tool_open_document(&json!({ "path": sibling_file }), &scope)
            .unwrap_err()
            .contains("outside FOLIO_MCP_SCOPE_PATHS"));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn export_zip_requires_approved_export_dir_and_blocks_escapes_and_clobber() {
        let dir = temp_dir("export-guard");
        let input = dir.join("allowed.md");
        std::fs::write(&input, "# Hello\n").unwrap();
        let export_dir = dir.join("exports");
        let outside_dir = dir.join("outside");
        std::fs::create_dir_all(&export_dir).unwrap();
        std::fs::create_dir_all(&outside_dir).unwrap();
        let scope = parse_scope_env(Some(&input.to_string_lossy()));

        // Missing export dir denied (even though input's parent exists).
        let err = tool_export_zip(
            &json!({ "paths": [input], "output_path": dir.join("in-parent.zip") }),
            &scope,
            None,
        )
        .unwrap_err();
        assert!(err.contains("FOLIO_MCP_EXPORT_DIR"));

        // Out-of-scope output directory denied.
        let err = tool_export_zip(
            &json!({ "paths": [input], "output_path": outside_dir.join("escape.zip") }),
            &scope,
            Some(&export_dir),
        )
        .unwrap_err();
        assert!(err.contains("outside FOLIO_MCP_EXPORT_DIR"));

        // Relative path and '..' traversal denied.
        assert!(tool_export_zip(
            &json!({ "paths": [input], "output_path": "relative.zip" }),
            &scope,
            Some(&export_dir),
        )
        .unwrap_err()
        .contains("absolute"));
        let traversal = format!("{}/../outside/escape.zip", export_dir.display());
        assert!(tool_export_zip(
            &json!({ "paths": [input], "output_path": traversal }),
            &scope,
            Some(&export_dir),
        )
        .unwrap_err()
        .contains("traversal"));

        // Non-.zip extension denied.
        assert!(tool_export_zip(
            &json!({ "paths": [input], "output_path": export_dir.join("bad.txt") }),
            &scope,
            Some(&export_dir),
        )
        .unwrap_err()
        .contains(".zip"));

        // Existing file is never overwritten.
        let existing = export_dir.join("exists.zip");
        std::fs::write(&existing, b"original").unwrap();
        assert!(tool_export_zip(
            &json!({ "paths": [input], "output_path": existing }),
            &scope,
            Some(&export_dir),
        )
        .unwrap_err()
        .contains("will not be overwritten"));
        assert_eq!(std::fs::read(&existing).unwrap(), b"original");

        // Symlink inside export_dir pointing outside is rejected.
        #[cfg(unix)]
        {
            let linked_dir = export_dir.join("linked_out");
            std::os::unix::fs::symlink(&outside_dir, &linked_dir).unwrap();
            assert!(tool_export_zip(
                &json!({ "paths": [input], "output_path": linked_dir.join("sneak.zip") }),
                &scope,
                Some(&export_dir),
            )
            .unwrap_err()
            .contains("outside FOLIO_MCP_EXPORT_DIR"));
            assert!(!outside_dir.join("sneak.zip").exists());
        }

        // Valid export succeeds.
        let good = export_dir.join("good.zip");
        let ok = tool_export_zip(
            &json!({ "paths": [input], "output_path": good }),
            &scope,
            Some(&export_dir),
        )
        .unwrap();
        assert_eq!(ok["fileCount"], 1);
        assert!(good.exists());

        let _ = std::fs::remove_dir_all(&dir);
    }
}
