use crate::error::{Result, ViewerError};
use crate::security::{
    read_zip_entry_bounded, safe_zip_entry_path, MAX_ARCHIVE_FILE_BYTES, MAX_EMBEDDED_IMAGE_BYTES,
    MAX_ZIP_ENTRIES, MAX_ZIP_ENTRY_BYTES, MAX_ZIP_TOTAL_BYTES,
};
use crate::types::HeadingItem;
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use quick_xml::events::{BytesStart, Event};
use quick_xml::Reader;
use std::collections::HashMap;
use std::fs::File;
use std::path::Path;
use zip::ZipArchive;

pub struct ParsedDocx {
    pub html: String,
    pub headings: Vec<HeadingItem>,
    pub has_media: bool,
}

pub fn parse_docx_file(path: &Path) -> Result<ParsedDocx> {
    let file_size = std::fs::metadata(path)?.len();
    if file_size > MAX_ARCHIVE_FILE_BYTES {
        return Err(ViewerError::LimitExceeded(
            "DOCX exceeds 250 MiB file size limit".into(),
        ));
    }

    let file = File::open(path)?;
    let mut archive = ZipArchive::new(file)
        .map_err(|e| ViewerError::Parse(format!("Invalid DOCX archive: {e}")))?;

    if archive.len() > MAX_ZIP_ENTRIES {
        return Err(ViewerError::LimitExceeded(
            "DOCX contains too many archive entries".into(),
        ));
    }

    let mut safe_names = Vec::with_capacity(archive.len());
    for i in 0..archive.len() {
        let entry = archive
            .by_index(i)
            .map_err(|e| ViewerError::Parse(format!("Archive entry error: {e}")))?;
        safe_names.push(safe_zip_entry_path(&entry)?);
    }

    let mut cumulative_bytes = 0u64;
    let doc_xml = read_named(
        &mut archive,
        "word/document.xml",
        MAX_ZIP_ENTRY_BYTES,
        &mut cumulative_bytes,
    )?
    .ok_or_else(|| ViewerError::Parse("DOCX missing word/document.xml".into()))?;

    let rels_map = match read_named(
        &mut archive,
        "word/_rels/document.xml.rels",
        2 * 1024 * 1024,
        &mut cumulative_bytes,
    )? {
        Some(bytes) => parse_relationships(&bytes),
        None => HashMap::new(),
    };

    let mut image_data_uris: HashMap<String, String> = HashMap::new();
    for (rid, target) in &rels_map {
        if target.contains("..") || target.starts_with('/') {
            continue;
        }
        let zip_path = if target.starts_with("word/") {
            target.clone()
        } else {
            format!("word/{target}")
        };
        let Some(mime) = allowed_image_mime(&zip_path) else {
            continue;
        };
        if !safe_names.iter().any(|n| n == &zip_path) {
            continue;
        }
        if let Ok(Some(bytes)) = read_named(
            &mut archive,
            &zip_path,
            MAX_EMBEDDED_IMAGE_BYTES,
            &mut cumulative_bytes,
        ) {
            image_data_uris.insert(rid.clone(), format!("data:{mime};base64,{}", BASE64.encode(bytes)));
        }
    }

    let (html, headings) = render_document_xml(&doc_xml, &image_data_uris)?;
    Ok(ParsedDocx {
        html,
        headings,
        has_media: !image_data_uris.is_empty(),
    })
}

fn read_named(
    archive: &mut ZipArchive<File>,
    name: &str,
    max_entry: u64,
    cumulative: &mut u64,
) -> Result<Option<Vec<u8>>> {
    match archive.by_name(name) {
        Ok(mut entry) => Ok(Some(read_zip_entry_bounded(
            &mut entry,
            max_entry,
            cumulative,
            MAX_ZIP_TOTAL_BYTES,
        )?)),
        Err(zip::result::ZipError::FileNotFound) => Ok(None),
        Err(e) => Err(ViewerError::Parse(format!("ZIP read error for {name}: {e}"))),
    }
}

fn allowed_image_mime(path: &str) -> Option<&'static str> {
    let lower = path.to_ascii_lowercase();
    if lower.ends_with(".png") {
        Some("image/png")
    } else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        Some("image/jpeg")
    } else if lower.ends_with(".gif") {
        Some("image/gif")
    } else if lower.ends_with(".webp") {
        Some("image/webp")
    } else {
        None
    }
}

fn attr_val(tag: &BytesStart<'_>, local_target: &str) -> Option<String> {
    for attr in tag.attributes().flatten() {
        let key = attr.key.as_ref();
        let local = key.rsplit(':').next().unwrap_or(key);
        if local == local_target {
            return Some(attr.value.into_owned());
        }
    }
    None
}

fn parse_relationships(xml: &[u8]) -> HashMap<String, String> {
    let mut reader = Reader::from_reader(xml);
    let mut map = HashMap::new();
    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Empty(ref e)) | Ok(Event::Start(ref e))
                if e.local_name().as_ref() == "Relationship" =>
            {
                if let (Some(id), Some(target)) = (attr_val(e, "Id"), attr_val(e, "Target")) {
                    map.insert(id, target);
                }
            }
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    map
}

fn resolve_xml_ref(name: &str) -> Option<String> {
    match name {
        "amp" => Some("&".into()),
        "lt" => Some("<".into()),
        "gt" => Some(">".into()),
        "quot" => Some("\"".into()),
        "apos" => Some("'".into()),
        s if s.starts_with("#x") || s.starts_with("#X") => u32::from_str_radix(&s[2..], 16)
            .ok()
            .and_then(char::from_u32)
            .map(|c| c.to_string()),
        s if s.starts_with('#') => s[1..]
            .parse::<u32>()
            .ok()
            .and_then(char::from_u32)
            .map(|c| c.to_string()),
        _ => None,
    }
}

fn push_styled(p_plain: &mut String, p_buf: &mut String, text: &str, bold: bool, italic: bool) {
    p_plain.push_str(text);
    let escaped = escape_html(text);
    match (bold, italic) {
        (true, true) => p_buf.push_str(&format!("<strong><em>{escaped}</em></strong>")),
        (true, false) => p_buf.push_str(&format!("<strong>{escaped}</strong>")),
        (false, true) => p_buf.push_str(&format!("<em>{escaped}</em>")),
        (false, false) => p_buf.push_str(&escaped),
    }
}

fn escape_html(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(ch),
        }
    }
    out
}

fn render_document_xml(
    xml: &[u8],
    images: &HashMap<String, String>,
) -> Result<(String, Vec<HeadingItem>)> {
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let mut html = String::with_capacity(xml.len().min(512 * 1024));
    let mut headings = Vec::new();

    let mut in_p = false;
    let mut p_heading_level: Option<u8> = None;
    let mut p_is_list = false;
    let mut p_buf = String::new();
    let mut p_plain = String::new();

    let mut in_t = false;
    let mut bold = false;
    let mut italic = false;
    let mut in_rpr = false;
    let mut in_table = false;

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(ref e)) => match e.local_name().as_ref() {
                "tbl" => {
                    in_table = true;
                    html.push_str("<table><tbody>");
                }
                "tr" if in_table => html.push_str("<tr>"),
                "tc" if in_table => html.push_str("<td>"),
                "p" => {
                    in_p = true;
                    p_heading_level = None;
                    p_is_list = false;
                    p_buf.clear();
                    p_plain.clear();
                }
                "rPr" => in_rpr = true,
                "r" => {
                    bold = false;
                    italic = false;
                }
                "t" if in_p => in_t = true,
                _ => {}
            },
            Ok(Event::Empty(ref e)) => match e.local_name().as_ref() {
                "pStyle" if in_p => {
                    if let Some(val) = attr_val(e, "val") {
                        p_heading_level = parse_heading_level(&val);
                    }
                }
                "numPr" if in_p => p_is_list = true,
                "b" if in_rpr => bold = true,
                "i" if in_rpr => italic = true,
                "br" if in_p => p_buf.push_str("<br/>"),
                "blip" if in_p => {
                    if let Some(rid) = attr_val(e, "embed")
                        && let Some(uri) = images.get(&rid)
                    {
                        p_buf.push_str(&format!(
                            "<img src=\"{uri}\" alt=\"Embedded image\" loading=\"lazy\" />"
                        ));
                    }
                }
                _ => {}
            },
            Ok(Event::Text(ref t)) if in_t => {
                let text = t.xml10_content();
                push_styled(&mut p_plain, &mut p_buf, &text, bold, italic);
            }
            Ok(Event::GeneralRef(ref r)) if in_t => {
                if let Some(decoded) = resolve_xml_ref(r.as_ref()) {
                    push_styled(&mut p_plain, &mut p_buf, &decoded, bold, italic);
                }
            }
            Ok(Event::End(ref e)) => match e.local_name().as_ref() {
                "t" => in_t = false,
                "rPr" => in_rpr = false,
                "p" if in_p => {
                    in_p = false;
                    if let Some(lvl) = p_heading_level {
                        let id = format!("docx-h-{}", headings.len() + 1);
                        headings.push(HeadingItem {
                            level: lvl,
                            text: p_plain.trim().to_string(),
                            id: id.clone(),
                        });
                        html.push_str(&format!("<h{lvl} id=\"{id}\">{p_buf}</h{lvl}>"));
                    } else if p_is_list {
                        html.push_str(&format!("<p class=\"docx-list-item\">&#8226; {p_buf}</p>"));
                    } else if !p_buf.is_empty() {
                        html.push_str(&format!("<p>{p_buf}</p>"));
                    }
                }
                "tc" if in_table => html.push_str("</td>"),
                "tr" if in_table => html.push_str("</tr>"),
                "tbl" => {
                    in_table = false;
                    html.push_str("</tbody></table>");
                }
                _ => {}
            },
            Ok(Event::Eof) => break,
            Err(e) => {
                return Err(ViewerError::Parse(format!(
                    "Malformed document.xml at byte {}: {e}",
                    reader.error_position()
                )));
            }
            _ => {}
        }
        buf.clear();
    }

    Ok((html, headings))
}

fn parse_heading_level(style: &str) -> Option<u8> {
    let lower = style.to_ascii_lowercase();
    if lower == "title" {
        return Some(1);
    }
    lower
        .strip_prefix("heading")
        .and_then(|s| s.trim().parse::<u8>().ok())
        .filter(|lvl| (1..=6).contains(lvl))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_synthetic_docx_fixture() {
        let fixture = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/fixtures/sample.docx");
        let parsed = parse_docx_file(&fixture).unwrap();
        assert_eq!(parsed.headings.len(), 2);
        assert_eq!(parsed.headings[0].text, "Folio Sample Report");
        assert!(parsed.html.contains("<strong>synthetic</strong>"));
        assert!(parsed.html.contains("<table>"));
        assert!(parsed.html.contains("Latency"));
    }
}
