use crate::error::{Result, ViewerError};
use crate::security::MAX_MARKDOWN_BYTES;
use crate::types::HeadingItem;
use comrak::nodes::NodeValue;
use comrak::{format_html, parse_document, Arena, Options};
use std::fs::File;
use std::io::Read;
use std::path::Path;

pub struct ParsedMarkdown {
    pub html: String,
    pub headings: Vec<HeadingItem>,
}

pub fn parse_markdown_file(path: &Path) -> Result<ParsedMarkdown> {
    let mut raw = Vec::new();
    File::open(path)?
        .take(MAX_MARKDOWN_BYTES + 1)
        .read_to_end(&mut raw)?;
    if (raw.len() as u64) > MAX_MARKDOWN_BYTES {
        return Err(ViewerError::LimitExceeded(
            "Markdown file exceeds 25 MiB limit".into(),
        ));
    }
    let text = String::from_utf8_lossy(&raw);
    parse_markdown_str(&text)
}

pub fn parse_markdown_str(text: &str) -> Result<ParsedMarkdown> {
    let mut options = Options::default();
    options.extension.strikethrough = true;
    options.extension.table = true;
    options.extension.autolink = true;
    options.extension.tasklist = true;
    options.extension.footnotes = true;
    options.extension.alerts = true;
    options.extension.math_dollars = true;
    options.extension.header_id_prefix = Some("heading-".to_string());
    // Scrub raw HTML and unsafe URL schemes at parse time (defense in depth alongside DOMPurify).
    options.render.r#unsafe = false;

    let arena = Arena::new();
    let root = parse_document(&arena, text, &options);

    let mut headings = Vec::new();
    for node in root.descendants() {
        if let NodeValue::Heading(ref h) = node.data.borrow().value {
            let mut label = String::new();
            for child in node.descendants() {
                if let NodeValue::Text(ref t) = child.data.borrow().value {
                    label.push_str(t);
                }
            }
            let slug = slugify(&label);
            headings.push(HeadingItem {
                level: h.level,
                text: label,
                id: format!("heading-{slug}"),
            });
        }
    }

    let mut html = String::with_capacity(text.len().saturating_mul(2));
    format_html(root, &options, &mut html)
        .map_err(|e| ViewerError::Parse(format!("Markdown render failed: {e}")))?;

    Ok(ParsedMarkdown { html, headings })
}

fn slugify(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut last_dash = false;
    for ch in input.chars().flat_map(|c| c.to_lowercase()) {
        if ch.is_alphanumeric() {
            out.push(ch);
            last_dash = false;
        } else if (ch.is_whitespace() || ch == '-' || ch == '_') && !last_dash && !out.is_empty() {
            out.push('-');
            last_dash = true;
        }
    }
    out.trim_end_matches('-').to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_gfm_headings_and_strips_raw_script() {
        let md = "# Hello World\n\n<script>alert(1)</script>\n\n| A | B |\n| - | - |\n| 1 | 2 |\n";
        let parsed = parse_markdown_str(md).unwrap();
        assert_eq!(parsed.headings.len(), 1);
        assert_eq!(parsed.headings[0].id, "heading-hello-world");
        assert!(!parsed.html.contains("<script>"));
        assert!(parsed.html.contains("<table>"));
        assert!(
            parsed.html.contains("id=\"heading-hello-world\""),
            "HTML heading id mismatch: {}",
            parsed.html
        );
    }
}
