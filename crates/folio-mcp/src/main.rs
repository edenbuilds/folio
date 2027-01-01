use folio_core::security::validate_input_file;
use folio_core::{detect_doc_kind, docx, image, markdown, pdf, pptx, tabular, DocKind};
use serde_json::{json, Value};
use std::io::{self, BufRead, Write};
use std::path::Path;

const PROTOCOL_VERSION: &str = "2025-03-26";
const DEFAULT_MAX_CHARS: usize = 16_000;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.first().map(|s| s.as_str()) == Some("--json") {
        if let Err(err) = run_cli(&args[1..]) {
            eprintln!("{}", json!({ "error": err }));
            std::process::exit(1);
        }
        return;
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
}

fn run_cli(args: &[String]) -> Result<(), String> {
    let cmd = args.first().map(|s| s.as_str()).ok_or("Usage: folio-mcp --json <summary|section|query|search|html> <path> [arg]")?;
    let path = args.get(1).ok_or("Missing document path")?;
    let value = match cmd {
        "summary" => tool_open_summary(&json!({ "path": path }))?,
        "section" => tool_read_section(&json!({
            "path": path,
            "heading_id": args.get(2),
        }))?,
        "query" => tool_query_sheet(&json!({
            "path": path,
            "filter": args.get(2),
            "limit": 100,
        }))?,
        "search" => {
            let query = args.get(2).ok_or("Missing search query")?;
            tool_search_document(&json!({ "path": path, "query": query }))?
        }
        "html" => tool_export_styled_html(&json!({
            "path": path,
            "theme_id": args.get(2),
        }))?,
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
                "capabilities": { "tools": {} },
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
            match call_tool(name, &args) {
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
            "name": "folio_open_summary",
            "description": "Inspect metadata, heading outline, sheet list, and file size for a local document using Folio's security guards.",
            "inputSchema": {
                "type": "object",
                "required": ["path"],
                "properties": {
                    "path": { "type": "string" }
                }
            }
        },
        {
            "name": "folio_read_section",
            "description": "Read a bounded section slice from a Markdown or DOCX document (optionally anchored to heading_id).",
            "inputSchema": {
                "type": "object",
                "required": ["path"],
                "properties": {
                    "path": { "type": "string" },
                    "heading_id": { "type": "string" },
                    "max_chars": { "type": "integer", "minimum": 200, "maximum": 100000 }
                }
            }
        },
        {
            "name": "folio_query_sheet",
            "description": "Read or filter a bounded page of rows from CSV, TSV, XLS, XLSX, XLSM, or ODS.",
            "inputSchema": {
                "type": "object",
                "required": ["path"],
                "properties": {
                    "path": { "type": "string" },
                    "sheet_index": { "type": "integer", "minimum": 0 },
                    "offset": { "type": "integer", "minimum": 0 },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 500 },
                    "filter": { "type": "string" }
                }
            }
        },
        {
            "name": "folio_search_document",
            "description": "Search text inside Markdown, DOCX, CSV/TSV, or spreadsheets with bounded match count.",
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
            "name": "folio_export_styled_html",
            "description": "Render sanitized standalone HTML for a Markdown or DOCX file using a Folio theme preset.",
            "inputSchema": {
                "type": "object",
                "required": ["path"],
                "properties": {
                    "path": { "type": "string" },
                    "theme_id": { "type": "string" }
                }
            }
        }
    ])
}

fn call_tool(name: &str, args: &Value) -> Result<Value, String> {
    match name {
        "folio_open_summary" => tool_open_summary(args),
        "folio_read_section" => tool_read_section(args),
        "folio_query_sheet" => tool_query_sheet(args),
        "folio_search_document" => tool_search_document(args),
        "folio_export_styled_html" => tool_export_styled_html(args),
        other => Err(format!("Unknown tool: {other}")),
    }
}

fn req_path(args: &Value) -> Result<(std::path::PathBuf, DocKind, u64), String> {
    let raw = args
        .get("path")
        .and_then(|v| v.as_str())
        .ok_or("Missing required string parameter: path")?;
    let canonical = validate_input_file(Path::new(raw)).map_err(|e| e.to_string())?;
    let size = std::fs::metadata(&canonical).map_err(|e| e.to_string())?.len();
    let kind = detect_doc_kind(&canonical).map_err(|e| e.to_string())?;
    Ok((canonical, kind, size))
}

fn tool_open_summary(args: &Value) -> Result<Value, String> {
    let (path, kind, size_bytes) = req_path(args)?;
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
                .map(|(i, s)| json!({
                    "level": 1,
                    "text": if s.title.is_empty() { format!("Slide {}", i + 1) } else { s.title.clone() },
                    "id": format!("slide-{}", i + 1),
                }))
                .collect();
            (json!(slide_headings), json!([]), deck.has_media)
        }
        DocKind::Image => {
            let _ = image::inspect_image_file(&path).map_err(|e| e.to_string())?;
            (json!([]), json!([]), true)
        }
        DocKind::Zip => {
            let info = folio_core::archive::list_zip_archive(&path).map_err(|e| e.to_string())?;
            let entries: Vec<_> = info
                .entries
                .iter()
                .take(100)
                .enumerate()
                .map(|(i, e)| json!({
                    "level": 1,
                    "text": e.path,
                    "id": format!("zip-{}", i),
                }))
                .collect();
            (json!(entries), json!([]), false)
        }
    };

    Ok(json!({
        "fileName": file_name,
        "sizeBytes": size_bytes,
        "kind": kind,
        "headings": headings,
        "sheets": sheets,
        "hasMedia": has_media,
    }))
}

fn tool_read_section(args: &Value) -> Result<Value, String> {
    let (path, kind, _) = req_path(args)?;
    let heading_id = args.get("heading_id").and_then(|v| v.as_str());
    let max_chars = args
        .get("max_chars")
        .and_then(|v| v.as_u64())
        .unwrap_or(DEFAULT_MAX_CHARS as u64)
        .clamp(200, 100_000) as usize;

    let html = match kind {
        DocKind::Markdown => markdown::parse_markdown_file(&path).map_err(|e| e.to_string())?.html,
        DocKind::Docx => docx::parse_docx_file(&path).map_err(|e| e.to_string())?.html,
        _ => return Err("folio_read_section supports Markdown and DOCX documents".into()),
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

fn tool_query_sheet(args: &Value) -> Result<Value, String> {
    let (path, kind, _) = req_path(args)?;
    let sheet_index = args.get("sheet_index").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
    let offset = args.get("offset").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
    let limit = args.get("limit").and_then(|v| v.as_u64()).unwrap_or(50) as usize;
    let filter = args.get("filter").and_then(|v| v.as_str());

    let page = match kind {
        DocKind::Csv | DocKind::Tsv => {
            let delim = if kind == DocKind::Tsv { b'\t' } else { b',' };
            let idx = tabular::CsvIndex::build(&path, delim).map_err(|e| e.to_string())?;
            idx.read_page(offset, limit, filter).map_err(|e| e.to_string())?
        }
        DocKind::Spreadsheet => {
            let mut wb = tabular::WorkbookState::open(&path).map_err(|e| e.to_string())?;
            wb.read_page(sheet_index, offset, limit, filter).map_err(|e| e.to_string())?
        }
        _ => return Err("folio_query_sheet supports CSV, TSV, XLS, XLSX, XLSM, and ODS".into()),
    };

    serde_json::to_value(page).map_err(|e| e.to_string())
}

fn tool_search_document(args: &Value) -> Result<Value, String> {
    let (path, kind, _) = req_path(args)?;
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
            let plain = if kind == DocKind::Json { raw } else { strip_tags(&raw) };
            let mut matches = Vec::new();
            for (idx, line) in plain.lines().enumerate() {
                if line.to_ascii_lowercase().contains(&q_lower) {
                    matches.push(json!({ "line": idx + 1, "text": line.trim().chars().take(240).collect::<String>() }));
                    if matches.len() >= max_matches {
                        break;
                    }
                }
            }
            Ok(json!({ "query": query, "count": matches.len(), "matches": matches }))
        }
        DocKind::Csv | DocKind::Tsv | DocKind::Spreadsheet => {
            let page = tool_query_sheet(&json!({
                "path": path,
                "limit": max_matches,
                "filter": query,
            }))?;
            Ok(json!({
                "query": query,
                "matchedRows": page.get("matchedRows"),
                "headers": page.get("headers"),
                "rows": page.get("rows"),
            }))
        }
        DocKind::Pdf => Err("PDF text search is handled in the PDF.js viewer layer".into()),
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
            let info = folio_core::archive::list_zip_archive(&path).map_err(|e| e.to_string())?;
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

fn tool_export_styled_html(args: &Value) -> Result<Value, String> {
    let (path, kind, _) = req_path(args)?;
    let theme_id = args.get("theme_id").and_then(|v| v.as_str()).unwrap_or("warm-editorial");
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
        _ => return Err("folio_export_styled_html supports Markdown and DOCX documents".into()),
    };

    let html = format!(
        "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><style>body{{margin:0 auto;max-width:72ch;padding:40px 24px;background:{bg};color:{fg};font:15px/1.62 -apple-system,BlinkMacSystemFont,system-ui,sans-serif}}a{{color:{accent}}}table{{border-collapse:collapse;width:100%}}th,td{{border:1px solid rgba(128,128,128,.28);padding:6px 10px}}pre{{padding:14px;border-radius:8px;background:rgba(128,128,128,.1);overflow-x:auto}}</style></head><body>{body}</body></html>"
    );

    Ok(json!({ "themeId": theme_id, "html": html }))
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

    fn fixture(name: &str) -> String {
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../tests/fixtures")
            .join(name)
            .to_string_lossy()
            .into_owned()
    }

    #[test]
    fn mcp_initialize_and_list_tools() {
        let init: Value = serde_json::from_str(&handle_jsonrpc_line(r#"{"jsonrpc":"2.0","id":1,"method":"initialize"}"#).unwrap()).unwrap();
        assert_eq!(init["result"]["serverInfo"]["name"], "folio-mcp");

        let list: Value = serde_json::from_str(&handle_jsonrpc_line(r#"{"jsonrpc":"2.0","id":2,"method":"tools/list"}"#).unwrap()).unwrap();
        assert_eq!(list["result"]["tools"].as_array().unwrap().len(), 5);

        assert!(handle_jsonrpc_line(r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#).is_none());
    }

    #[test]
    fn mcp_tools_work_against_synthetic_fixtures() {
        let md = fixture("sample.md");
        let csv = fixture("sample.csv");
        let docx = fixture("sample.docx");

        let sum = tool_open_summary(&json!({ "path": md })).unwrap();
        assert_eq!(sum["kind"], "markdown");

        let q = tool_query_sheet(&json!({ "path": csv, "offset": 2000, "limit": 5 })).unwrap();
        assert_eq!(q["rows"].as_array().unwrap().len(), 5);

        let s = tool_search_document(&json!({ "path": docx, "query": "Latency" })).unwrap();
        assert!(s["count"].as_u64().unwrap() >= 1);

        let exported = tool_export_styled_html(&json!({ "path": md, "theme_id": "swiss-grid" })).unwrap();
        assert!(exported["html"].as_str().unwrap().contains("#e11d48"));
    }
}
