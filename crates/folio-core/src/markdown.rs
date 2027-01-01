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
    pub raw_markdown: String,
    pub headings: Vec<HeadingItem>,
}

pub fn parse_markdown_file(path: &Path) -> Result<ParsedMarkdown> {
    parse_markdown_file_with_doc_id(path, None)
}

pub fn parse_markdown_file_with_doc_id(path: &Path, doc_id: Option<&str>) -> Result<ParsedMarkdown> {
    let mut raw = Vec::new();
    File::open(path)?
        .take(MAX_MARKDOWN_BYTES + 1)
        .read_to_end(&mut raw)?;
    if (raw.len() as u64) > MAX_MARKDOWN_BYTES {
        return Err(ViewerError::LimitExceeded(
            "Markdown file exceeds 25 MiB limit".into(),
        ));
    }
    let text = String::from_utf8_lossy(&raw).into_owned();
    let mut parsed = parse_markdown_str(&text)?;
    if let Some(id) = doc_id {
        parsed.html = rewrite_relative_image_urls(&parsed.html, id);
    }
    Ok(parsed)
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
    options.render.tasklist_classes = true;
    // Scrub raw HTML and unsafe URL schemes at parse time (defense in depth alongside DOMPurify).
    options.render.r#unsafe = false;

    let arena = Arena::new();
    let root = parse_document(&arena, text, &options);

    let mut headings = Vec::new();
    for node in root.descendants() {
        if let NodeValue::Heading(ref h) = node.data.borrow().value {
            let mut label = String::new();
            for child in node.descendants() {
                match child.data.borrow().value {
                    NodeValue::Text(ref t) => label.push_str(t),
                    NodeValue::Code(ref c) => label.push_str(&c.literal),
                    _ => {}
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

    Ok(ParsedMarkdown {
        html,
        raw_markdown: text.to_string(),
        headings,
    })
}

/// Rewrites relative local image `<img src="...">` attributes into
/// `docstream://localhost/asset/{doc_id}/{encoded_rel_path}` while leaving
/// `http://`, `https://`, `data:`, `blob:`, and `docstream://` URLs untouched.
pub fn rewrite_relative_image_urls(html: &str, doc_id: &str) -> String {
    let mut out = String::with_capacity(html.len() + 64);
    let mut rest = html;

    while let Some(img_idx) = rest.find("<img ") {
        out.push_str(&rest[..img_idx]);
        let after_img = &rest[img_idx..];
        let Some(tag_end) = after_img.find('>') else {
            out.push_str(after_img);
            return out;
        };
        let tag = &after_img[..=tag_end];
        out.push_str(&rewrite_img_tag_src(tag, doc_id));
        rest = &after_img[tag_end + 1..];
    }
    out.push_str(rest);
    out
}

fn rewrite_img_tag_src(tag: &str, doc_id: &str) -> String {
    let marker = "src=\"";
    let Some(src_start) = tag.find(marker) else {
        return tag.to_string();
    };
    let val_start = src_start + marker.len();
    let Some(val_end_rel) = tag[val_start..].find('"') else {
        return tag.to_string();
    };
    let val = &tag[val_start..val_start + val_end_rel];
    let lower = val.trim().to_ascii_lowercase();
    if val.is_empty()
        || lower.starts_with("http://")
        || lower.starts_with("https://")
        || lower.starts_with("data:")
        || lower.starts_with("blob:")
        || lower.starts_with("docstream://")
        || lower.starts_with('/')
    {
        return tag.to_string();
    }
    let trimmed = val.trim().strip_prefix("./").unwrap_or(val.trim());
    let encoded = percent_encode_path(trimmed);
    let mut out = String::with_capacity(tag.len() + 48);
    out.push_str(&tag[..val_start]);
    out.push_str(&format!("docstream://localhost/asset/{doc_id}/{encoded}"));
    out.push_str(&tag[val_start + val_end_rel..]);
    out
}

pub fn percent_encode_path(path: &str) -> String {
    let bytes = path.as_bytes();
    let mut out = String::with_capacity(bytes.len());
    let mut i = 0usize;
    while i < bytes.len() {
        let b = bytes[i];
        if b == b'%'
            && i + 2 < bytes.len()
            && bytes[i + 1].is_ascii_hexdigit()
            && bytes[i + 2].is_ascii_hexdigit()
        {
            out.push('%');
            out.push(bytes[i + 1] as char);
            out.push(bytes[i + 2] as char);
            i += 3;
            continue;
        }
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' | b'/' => {
                out.push(b as char);
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
        i += 1;
    }
    out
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
        assert_eq!(parsed.raw_markdown, md);
        assert!(!parsed.html.contains("<script>"));
        assert!(parsed.html.contains("<table>"));
        assert!(
            parsed.html.contains("id=\"heading-hello-world\""),
            "HTML heading id mismatch: {}",
            parsed.html
        );
    }

    #[test]
    fn rewrites_only_relative_image_sources() {
        let md = "![local](<./img/my pic.png>)\n![rel](logo.svg)\n![ext](https://example.com/a.png)\n![data](data:image/png;base64,AAAA)\n";
        let parsed = parse_markdown_str(md).unwrap();
        let rewritten = rewrite_relative_image_urls(&parsed.html, "doc-123");
        assert!(rewritten.contains("docstream://localhost/asset/doc-123/img/my%20pic.png"), "{rewritten}");
        assert!(rewritten.contains("docstream://localhost/asset/doc-123/logo.svg"), "{rewritten}");
        assert!(rewritten.contains("https://example.com/a.png"), "{rewritten}");
        assert!(rewritten.contains("data:image/png;base64,AAAA"), "{rewritten}");
    }

    #[test]
    fn preserves_inline_code_in_headings_and_slugs() {
        let md = "## Connected MCP Servers (`~/.codex/config.toml`)\n";
        let parsed = parse_markdown_str(md).unwrap();
        assert_eq!(parsed.headings.len(), 1);
        assert_eq!(
            parsed.headings[0].text,
            "Connected MCP Servers (~/.codex/config.toml)"
        );
        assert!(
            parsed.headings[0].id.contains("connected-mcp-servers"),
            "unexpected heading id: {}",
            parsed.headings[0].id
        );
        assert!(
            parsed.headings[0].id.contains("codexconfigtoml"),
            "inline code missing from heading slug: {}",
            parsed.headings[0].id
        );
        assert!(
            parsed.html.contains("<code>~/.codex/config.toml</code>"),
            "inline code missing from rendered HTML: {}",
            parsed.html
        );
    }

    #[test]
    fn handles_empty_markdown_cleanly() {
        let parsed = parse_markdown_str("").unwrap();
        assert_eq!(parsed.raw_markdown, "");
        assert!(parsed.headings.is_empty());
    }

    #[test]
    fn renders_rust_code_tasklists_and_alerts_without_double_escaping() {
        let md = concat!(
            "- [x] Done item\n",
            "- [ ] Todo item\n\n",
            "> [!NOTE]\n",
            "> Live reload watches this file.\n\n",
            "```rust\n",
            "pub fn open(path: &std::path::Path) -> Result<(), Error> {\n",
            "    let x = <dt>::Path;\n",
            "}\n",
            "```\n"
        );
        let parsed = parse_markdown_str(md).unwrap();
        assert!(
            parsed.html.contains("class=\"task-list-item\""),
            "expected task-list-item class: {}",
            parsed.html
        );
        assert!(
            parsed.html.contains("markdown-alert-note"),
            "expected markdown-alert-note class: {}",
            parsed.html
        );
        assert!(
            parsed.html.contains("&lt;dt&gt;::Path"),
            "expected single-escaped <dt>::Path: {}",
            parsed.html
        );
        assert!(
            !parsed.html.contains("&amp;lt;dt&amp;gt;"),
            "code block must not be double-escaped: {}",
            parsed.html
        );
        assert!(
            parsed.html.contains("&amp;std::path::Path"),
            "expected single-escaped &std::path::Path: {}",
            parsed.html
        );
    }
}
