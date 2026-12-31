use crate::error::{Result, ViewerError};
use crate::security::{
    read_zip_entry_bounded, safe_zip_entry_path, MAX_ARCHIVE_FILE_BYTES, MAX_EMBEDDED_IMAGE_BYTES,
    MAX_ZIP_ENTRIES, MAX_ZIP_ENTRY_BYTES, MAX_ZIP_TOTAL_BYTES,
};
use crate::types::{HeadingItem, OLE2_MAGIC};
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use quick_xml::events::{BytesStart, Event};
use quick_xml::Reader;
use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Write};
use std::path::Path;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

pub struct ParsedDocx {
    pub html: String,
    pub headings: Vec<HeadingItem>,
    pub has_media: bool,
}

pub fn parse_docx_file(path: &Path) -> Result<ParsedDocx> {
    let file_size = std::fs::metadata(path)?.len();
    if file_size == 0 {
        return Err(ViewerError::Parse("DOCX file is empty.".into()));
    }
    if file_size > MAX_ARCHIVE_FILE_BYTES {
        return Err(ViewerError::LimitExceeded(
            "DOCX exceeds 250 MiB file size limit".into(),
        ));
    }

    let mut header = [0u8; 8];
    let n = File::open(path)?.read(&mut header)?;
    if header[..n].starts_with(&OLE2_MAGIC) {
        return Err(ViewerError::Parse(
            "This DOCX file is encrypted or password-protected. Remove protection in Word and try again.".into(),
        ));
    }

    let file = File::open(path)?;
    let mut archive = ZipArchive::new(file)
        .map_err(|e| ViewerError::Parse(format!("Invalid or corrupt DOCX archive: {e}")))?;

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

    let numbering = match read_named(
        &mut archive,
        "word/numbering.xml",
        2 * 1024 * 1024,
        &mut cumulative_bytes,
    )? {
        Some(bytes) => parse_numbering_xml(&bytes),
        None => NumberingMap::default(),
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

    let (body_html, headings) = render_document_xml(&doc_xml, &image_data_uris, &numbering, &rels_map)?;

    // Parse headers (word/header*.xml) and footers (word/footer*.xml) in sorted order.
    let mut header_names: Vec<String> = safe_names
        .iter()
        .filter(|n| n.starts_with("word/header") && n.ends_with(".xml"))
        .cloned()
        .collect();
    header_names.sort();
    let mut footer_names: Vec<String> = safe_names
        .iter()
        .filter(|n| n.starts_with("word/footer") && n.ends_with(".xml"))
        .cloned()
        .collect();
    footer_names.sort();

    let mut header_html = String::new();
    for hname in &header_names {
        if let Ok(Some(bytes)) = read_named(&mut archive, hname, 1024 * 1024, &mut cumulative_bytes)
            && let Ok((part, _)) = render_document_xml(&bytes, &HashMap::new(), &NumberingMap::default(), &rels_map)
        {
            let trimmed = part.trim();
            if !trimmed.is_empty() {
                header_html.push_str(trimmed);
            }
        }
    }

    let mut footer_html = String::new();
    for fname in &footer_names {
        if let Ok(Some(bytes)) = read_named(&mut archive, fname, 1024 * 1024, &mut cumulative_bytes)
            && let Ok((part, _)) = render_document_xml(&bytes, &HashMap::new(), &NumberingMap::default(), &rels_map)
        {
            let trimmed = part.trim();
            if !trimmed.is_empty() {
                footer_html.push_str(trimmed);
            }
        }
    }

    let layout = extract_page_layout(&doc_xml);
    let mut html = String::with_capacity(header_html.len() + body_html.len() + footer_html.len() + 256);
    html.push_str(&format!(
        "<div class=\"docx-page\" data-orientation=\"{}\"",
        layout.orientation
    ));
    if let Some(w) = layout.width_in {
        html.push_str(&format!(" data-page-width-in=\"{w:.2}\""));
    }
    if let Some(h) = layout.height_in {
        html.push_str(&format!(" data-page-height-in=\"{h:.2}\""));
    }
    if let Some(t) = layout.margin_top_in {
        html.push_str(&format!(" data-margin-top-in=\"{t:.2}\""));
    }
    if let Some(r) = layout.margin_right_in {
        html.push_str(&format!(" data-margin-right-in=\"{r:.2}\""));
    }
    if let Some(b) = layout.margin_bottom_in {
        html.push_str(&format!(" data-margin-bottom-in=\"{b:.2}\""));
    }
    if let Some(l) = layout.margin_left_in {
        html.push_str(&format!(" data-margin-left-in=\"{l:.2}\""));
    }
    html.push('>');
    if !header_html.is_empty() {
        html.push_str(&format!("<header class=\"docx-header\">{header_html}</header>"));
    }
    html.push_str(&body_html);
    if !footer_html.is_empty() {
        html.push_str(&format!("<footer class=\"docx-footer\">{footer_html}</footer>"));
    }
    html.push_str("</div>");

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

#[derive(Default)]
struct PageLayout {
    orientation: &'static str,
    width_in: Option<f64>,
    height_in: Option<f64>,
    margin_top_in: Option<f64>,
    margin_right_in: Option<f64>,
    margin_bottom_in: Option<f64>,
    margin_left_in: Option<f64>,
}

fn extract_page_layout(xml: &[u8]) -> PageLayout {
    let mut layout = PageLayout {
        orientation: "portrait",
        ..Default::default()
    };
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let twips_to_in = |s: String| -> Option<f64> {
        let v = s.parse::<f64>().ok()?;
        if v > 0.0 { Some(v / 1440.0) } else { None }
    };
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Empty(ref e)) | Ok(Event::Start(ref e)) => match e.local_name().as_ref() {
                "pgSz" => {
                    if let Some(w) = attr_val(e, "w").and_then(twips_to_in) {
                        layout.width_in = Some(w);
                    }
                    if let Some(h) = attr_val(e, "h").and_then(twips_to_in) {
                        layout.height_in = Some(h);
                    }
                    if let Some(orient) = attr_val(e, "orient")
                        && orient.eq_ignore_ascii_case("landscape")
                    {
                        layout.orientation = "landscape";
                    } else if let (Some(w), Some(h)) = (layout.width_in, layout.height_in)
                        && w > h
                    {
                        layout.orientation = "landscape";
                    }
                }
                "pgMar" => {
                    layout.margin_top_in = attr_val(e, "top").and_then(twips_to_in);
                    layout.margin_right_in = attr_val(e, "right").and_then(twips_to_in);
                    layout.margin_bottom_in = attr_val(e, "bottom").and_then(twips_to_in);
                    layout.margin_left_in = attr_val(e, "left").and_then(twips_to_in);
                }
                _ => {}
            },
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    layout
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

#[derive(Default)]
struct NumberingMap {
    abstract_fmts: HashMap<String, HashMap<u8, bool>>,
    num_to_abstract: HashMap<String, String>,
    num_overrides: HashMap<String, HashMap<u8, bool>>,
}

impl NumberingMap {
    fn is_ordered(&self, num_id: &str, ilvl: u8) -> bool {
        if let Some(ordered) = self.num_overrides.get(num_id).and_then(|m| m.get(&ilvl)) {
            return *ordered;
        }
        if let Some(abs_id) = self.num_to_abstract.get(num_id)
            && let Some(levels) = self.abstract_fmts.get(abs_id)
        {
            if let Some(ordered) = levels.get(&ilvl) {
                return *ordered;
            }
            if let Some(ordered) = levels.get(&0) {
                return *ordered;
            }
        }
        false
    }
}

fn num_fmt_is_ordered(fmt: &str) -> bool {
    matches!(
        fmt.trim().to_ascii_lowercase().as_str(),
        "decimal"
            | "decimalzero"
            | "lowerletter"
            | "upperletter"
            | "lowerroman"
            | "upperroman"
            | "ordinal"
            | "cardinaltext"
            | "ordinaltext"
            | "chicago"
    )
}

fn parse_numbering_xml(xml: &[u8]) -> NumberingMap {
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let mut map = NumberingMap::default();

    let mut cur_abstract_id: Option<String> = None;
    let mut cur_num_id: Option<String> = None;
    let mut cur_lvl: Option<u8> = None;
    let mut in_lvl_override = false;

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(ref e)) => match e.local_name().as_ref() {
                "abstractNum" => cur_abstract_id = attr_val(e, "abstractNumId"),
                "num" => cur_num_id = attr_val(e, "numId"),
                "lvlOverride" if cur_num_id.is_some() => {
                    in_lvl_override = true;
                    cur_lvl = attr_val(e, "ilvl").and_then(|v| v.parse::<u8>().ok());
                }
                "lvl" => {
                    if let Some(lvl) = attr_val(e, "ilvl").and_then(|v| v.parse::<u8>().ok()) {
                        cur_lvl = Some(lvl);
                    }
                }
                "abstractNumId" if cur_num_id.is_some() => {
                    if let (Some(num_id), Some(abs_id)) = (&cur_num_id, attr_val(e, "val")) {
                        map.num_to_abstract.insert(num_id.clone(), abs_id);
                    }
                }
                "numFmt" => {
                    if let (Some(lvl), Some(fmt)) = (cur_lvl, attr_val(e, "val")) {
                        let ordered = num_fmt_is_ordered(&fmt);
                        if in_lvl_override {
                            if let Some(num_id) = &cur_num_id {
                                map.num_overrides
                                    .entry(num_id.clone())
                                    .or_default()
                                    .insert(lvl, ordered);
                            }
                        } else if let Some(abs_id) = &cur_abstract_id {
                            map.abstract_fmts
                                .entry(abs_id.clone())
                                .or_default()
                                .insert(lvl, ordered);
                        }
                    }
                }
                _ => {}
            },
            Ok(Event::Empty(ref e)) => match e.local_name().as_ref() {
                "abstractNumId" if cur_num_id.is_some() => {
                    if let (Some(num_id), Some(abs_id)) = (&cur_num_id, attr_val(e, "val")) {
                        map.num_to_abstract.insert(num_id.clone(), abs_id);
                    }
                }
                "numFmt" => {
                    if let (Some(lvl), Some(fmt)) = (cur_lvl, attr_val(e, "val")) {
                        let ordered = num_fmt_is_ordered(&fmt);
                        if in_lvl_override {
                            if let Some(num_id) = &cur_num_id {
                                map.num_overrides
                                    .entry(num_id.clone())
                                    .or_default()
                                    .insert(lvl, ordered);
                            }
                        } else if let Some(abs_id) = &cur_abstract_id {
                            map.abstract_fmts
                                .entry(abs_id.clone())
                                .or_default()
                                .insert(lvl, ordered);
                        }
                    }
                }
                _ => {}
            },
            Ok(Event::End(ref e)) => match e.local_name().as_ref() {
                "abstractNum" => {
                    cur_abstract_id = None;
                    cur_lvl = None;
                }
                "num" => {
                    cur_num_id = None;
                    in_lvl_override = false;
                    cur_lvl = None;
                }
                "lvlOverride" => {
                    in_lvl_override = false;
                    cur_lvl = None;
                }
                "lvl" if !in_lvl_override => cur_lvl = None,
                _ => {}
            },
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }

    map
}

fn parse_toggle_flag(tag: &BytesStart<'_>, is_underline: bool) -> bool {
    let Some(val) = attr_val(tag, "val") else {
        return true;
    };
    let lower = val.trim().to_ascii_lowercase();
    if matches!(lower.as_str(), "0" | "false" | "off") {
        return false;
    }
    if is_underline && lower == "none" {
        return false;
    }
    true
}

fn safe_hyperlink_url(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.chars().any(char::is_control) {
        return None;
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.starts_with("http://")
        || lower.starts_with("https://")
        || lower.starts_with("mailto:")
        || trimmed.starts_with('#')
    {
        Some(trimmed.to_string())
    } else {
        None
    }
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

#[derive(Clone, Default)]
struct RunStyle {
    bold: bool,
    italic: bool,
    underline: bool,
    strike: bool,
    color: Option<String>,
    highlight: Option<String>,
    size_pt: Option<f64>,
}

fn sanitize_hex_color(raw: &str) -> Option<String> {
    let trimmed = raw.trim().trim_start_matches('#');
    if trimmed.eq_ignore_ascii_case("auto") {
        return None;
    }
    if trimmed.len() == 6 && trimmed.bytes().all(|b| b.is_ascii_hexdigit()) {
        Some(format!("#{}", trimmed.to_ascii_uppercase()))
    } else {
        None
    }
}

fn highlight_to_css(raw: &str) -> Option<&'static str> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "yellow" => Some("#FEF08A"),
        "green" => Some("#BBF7D0"),
        "cyan" => Some("#A5F3FC"),
        "magenta" => Some("#F5D0FE"),
        "blue" => Some("#BFDBFE"),
        "red" => Some("#FECACA"),
        "darkblue" => Some("#93C5FD"),
        "darkcyan" => Some("#67E8F9"),
        "darkgreen" => Some("#86EFAC"),
        "darkmagenta" => Some("#E879F9"),
        "darkred" => Some("#FCA5A5"),
        "darkyellow" => Some("#FDE047"),
        "lightgray" => Some("#E5E7EB"),
        "darkgray" => Some("#D1D5DB"),
        _ => None,
    }
}

fn push_styled(
    p_plain: &mut String,
    p_buf: &mut String,
    text: &str,
    style: &RunStyle,
    record_plain: bool,
) {
    if text.is_empty() {
        return;
    }
    if record_plain {
        p_plain.push_str(text);
    }
    let mut out = escape_html(text);
    if style.italic {
        out = format!("<em>{out}</em>");
    }
    if style.bold {
        out = format!("<strong>{out}</strong>");
    }
    if style.underline {
        out = format!("<u>{out}</u>");
    }
    if style.strike {
        out = format!("<s>{out}</s>");
    }
    let mut css = String::new();
    if let Some(ref c) = style.color {
        css.push_str(&format!("color:{c};"));
    }
    if let Some(ref hl) = style.highlight {
        css.push_str(&format!("background-color:{hl};"));
    }
    if let Some(pt) = style.size_pt {
        css.push_str(&format!("font-size:{pt:.1}pt;"));
    }
    if !css.is_empty() {
        out = format!("<span style=\"{css}\">{out}</span>");
    }
    p_buf.push_str(&out);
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

enum CellPart {
    Html(String),
    Table(usize),
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum VMerge {
    None,
    Restart,
    Continue,
}

struct OpenList {
    ordered: bool,
    num_id: String,
    li_open: bool,
}

struct TableCell {
    colspan: usize,
    vmerge: VMerge,
    parts: Vec<CellPart>,
    list_stack: Vec<OpenList>,
    in_tc_pr: bool,
}

struct TableRow {
    cells: Vec<TableCell>,
    is_header: bool,
}

struct TableData {
    rows: Vec<TableRow>,
    has_borders: bool,
}

struct DocState {
    root_parts: Vec<CellPart>,
    root_lists: Vec<OpenList>,
    tables: Vec<TableData>,
    table_stack: Vec<usize>,
}

impl DocState {
    fn new() -> Self {
        Self {
            root_parts: Vec::new(),
            root_lists: Vec::new(),
            tables: Vec::new(),
            table_stack: Vec::new(),
        }
    }

    fn current_parts_and_lists(&mut self) -> (&mut Vec<CellPart>, &mut Vec<OpenList>) {
        if let Some(&tid) = self.table_stack.last()
            && let Some(row) = self.tables[tid].rows.last_mut()
            && let Some(cell) = row.cells.last_mut()
        {
            (&mut cell.parts, &mut cell.list_stack)
        } else {
            (&mut self.root_parts, &mut self.root_lists)
        }
    }

    fn current_cell_mut(&mut self) -> Option<&mut TableCell> {
        let &tid = self.table_stack.last()?;
        self.tables[tid].rows.last_mut()?.cells.last_mut()
    }

    fn mark_current_row_header(&mut self) {
        if let Some(&tid) = self.table_stack.last()
            && let Some(row) = self.tables[tid].rows.last_mut()
        {
            row.is_header = true;
        }
    }

    fn mark_current_table_bordered(&mut self) {
        if let Some(&tid) = self.table_stack.last() {
            self.tables[tid].has_borders = true;
        }
    }

    fn push_html_to(parts: &mut Vec<CellPart>, s: &str) {
        if s.is_empty() {
            return;
        }
        if let Some(CellPart::Html(existing)) = parts.last_mut() {
            existing.push_str(s);
        } else {
            parts.push(CellPart::Html(s.to_string()));
        }
    }

    fn push_html(&mut self, s: &str) {
        let (parts, _) = self.current_parts_and_lists();
        Self::push_html_to(parts, s);
    }

    fn close_lists_to(&mut self, target_len: usize) {
        let (parts, lists) = self.current_parts_and_lists();
        while lists.len() > target_len {
            if let Some(open) = lists.pop() {
                if open.li_open {
                    Self::push_html_to(parts, "</li>");
                }
                Self::push_html_to(parts, if open.ordered { "</ol>" } else { "</ul>" });
            }
        }
    }

    fn close_all_lists(&mut self) {
        self.close_lists_to(0);
    }

    fn push_list_item(&mut self, level: usize, num_id: &str, ordered: bool, content: &str) {
        let target_depth = level.saturating_add(1);
        let (parts, lists) = self.current_parts_and_lists();

        while lists.len() > target_depth {
            if let Some(open) = lists.pop() {
                if open.li_open {
                    Self::push_html_to(parts, "</li>");
                }
                Self::push_html_to(parts, if open.ordered { "</ol>" } else { "</ul>" });
            }
        }

        if lists.len() == target_depth
            && let Some(top) = lists.last()
            && (top.ordered != ordered || top.num_id != num_id)
            && let Some(open) = lists.pop()
        {
            if open.li_open {
                Self::push_html_to(parts, "</li>");
            }
            Self::push_html_to(parts, if open.ordered { "</ol>" } else { "</ul>" });
        }

        while lists.len() < target_depth {
            let is_target = lists.len() == level;
            Self::push_html_to(parts, if ordered { "<ol>" } else { "<ul>" });
            if !is_target {
                Self::push_html_to(parts, "<li>");
            }
            lists.push(OpenList {
                ordered,
                num_id: num_id.to_string(),
                li_open: !is_target,
            });
        }

        if let Some(top) = lists.last_mut() {
            if top.li_open {
                Self::push_html_to(parts, "</li>");
            }
            Self::push_html_to(parts, "<li>");
            Self::push_html_to(parts, content);
            top.li_open = true;
        }
    }

    fn start_table(&mut self) {
        self.close_all_lists();
        let tid = self.tables.len();
        self.tables.push(TableData {
            rows: Vec::new(),
            has_borders: false,
        });
        let (parts, _) = self.current_parts_and_lists();
        parts.push(CellPart::Table(tid));
        self.table_stack.push(tid);
    }

    fn start_row(&mut self) {
        if let Some(&tid) = self.table_stack.last() {
            self.tables[tid].rows.push(TableRow {
                cells: Vec::new(),
                is_header: false,
            });
        }
    }

    fn start_cell(&mut self) {
        if let Some(&tid) = self.table_stack.last()
            && let Some(row) = self.tables[tid].rows.last_mut()
        {
            row.cells.push(TableCell {
                colspan: 1,
                vmerge: VMerge::None,
                parts: Vec::new(),
                list_stack: Vec::new(),
                in_tc_pr: false,
            });
        }
    }

    fn end_cell(&mut self) {
        self.close_all_lists();
        if let Some(cell) = self.current_cell_mut() {
            cell.in_tc_pr = false;
        }
    }

    fn end_table(&mut self) {
        self.table_stack.pop();
    }

    fn emit_html(&mut self, capacity_hint: usize) -> String {
        self.close_all_lists();

        enum EmitTask<'a> {
            Raw(&'static str),
            OpenCell { is_th: bool, colspan: usize, rowspan: usize },
            Part(&'a CellPart),
        }

        let mut out = String::with_capacity(capacity_hint);
        let mut stack: Vec<EmitTask<'_>> = Vec::with_capacity(self.root_parts.len());
        for part in self.root_parts.iter().rev() {
            stack.push(EmitTask::Part(part));
        }

        while let Some(task) = stack.pop() {
            match task {
                EmitTask::Raw(s) => out.push_str(s),
                EmitTask::OpenCell { is_th, colspan, rowspan } => {
                    out.push_str(if is_th { "<th" } else { "<td" });
                    if colspan > 1 {
                        out.push_str(&format!(" colspan=\"{colspan}\""));
                    }
                    if rowspan > 1 {
                        out.push_str(&format!(" rowspan=\"{rowspan}\""));
                    }
                    out.push('>');
                }
                EmitTask::Part(CellPart::Html(s)) => out.push_str(s),
                EmitTask::Part(CellPart::Table(tid)) => {
                    let table = &self.tables[*tid];
                    let (rowspans, skip) = compute_table_spans(table);
                    let header_count = table
                        .rows
                        .iter()
                        .take_while(|r| r.is_header)
                        .count();
                    stack.push(EmitTask::Raw("</table>"));
                    if header_count < table.rows.len() {
                        stack.push(EmitTask::Raw("</tbody>"));
                        for (r_idx, row) in table.rows.iter().enumerate().skip(header_count).rev() {
                            stack.push(EmitTask::Raw("</tr>"));
                            for (c_idx, cell) in row.cells.iter().enumerate().rev() {
                                if skip[r_idx][c_idx] {
                                    continue;
                                }
                                stack.push(EmitTask::Raw("</td>"));
                                for part in cell.parts.iter().rev() {
                                    stack.push(EmitTask::Part(part));
                                }
                                stack.push(EmitTask::OpenCell {
                                    is_th: false,
                                    colspan: cell.colspan,
                                    rowspan: rowspans[r_idx][c_idx],
                                });
                            }
                            stack.push(EmitTask::Raw("<tr>"));
                        }
                        stack.push(EmitTask::Raw("<tbody>"));
                    }
                    if header_count > 0 {
                        stack.push(EmitTask::Raw("</thead>"));
                        for (r_idx, row) in table.rows.iter().enumerate().take(header_count).rev() {
                            stack.push(EmitTask::Raw("</tr>"));
                            for (c_idx, cell) in row.cells.iter().enumerate().rev() {
                                if skip[r_idx][c_idx] {
                                    continue;
                                }
                                stack.push(EmitTask::Raw("</th>"));
                                for part in cell.parts.iter().rev() {
                                    stack.push(EmitTask::Part(part));
                                }
                                stack.push(EmitTask::OpenCell {
                                    is_th: true,
                                    colspan: cell.colspan,
                                    rowspan: rowspans[r_idx][c_idx],
                                });
                            }
                            stack.push(EmitTask::Raw("<tr>"));
                        }
                        stack.push(EmitTask::Raw("<thead>"));
                    }
                    stack.push(EmitTask::Raw(if table.has_borders {
                        "<table class=\"docx-bordered\">"
                    } else {
                        "<table>"
                    }));
                }
            }
        }

        out
    }
}

fn compute_table_spans(table: &TableData) -> (Vec<Vec<usize>>, Vec<Vec<bool>>) {
    let mut rowspans: Vec<Vec<usize>> = table.rows.iter().map(|r| vec![1; r.cells.len()]).collect();
    let mut skip: Vec<Vec<bool>> = table.rows.iter().map(|r| vec![false; r.cells.len()]).collect();
    let mut active: HashMap<usize, (usize, usize)> = HashMap::new();

    for (r_idx, row) in table.rows.iter().enumerate() {
        let mut col = 0usize;
        let mut incremented: Vec<(usize, usize)> = Vec::new();
        for (c_idx, cell) in row.cells.iter().enumerate() {
            let span = cell.colspan.max(1);
            match cell.vmerge {
                VMerge::Restart => {
                    for k in 0..span {
                        active.insert(col + k, (r_idx, c_idx));
                    }
                }
                VMerge::Continue => {
                    if let Some(&(sr, sc)) = active.get(&col) {
                        if !incremented.contains(&(sr, sc)) {
                            rowspans[sr][sc] += 1;
                            incremented.push((sr, sc));
                        }
                        skip[r_idx][c_idx] = true;
                    }
                }
                VMerge::None => {
                    for k in 0..span {
                        active.remove(&(col + k));
                    }
                }
            }
            col += span;
        }
    }

    (rowspans, skip)
}

fn render_document_xml(
    xml: &[u8],
    images: &HashMap<String, String>,
    numbering: &NumberingMap,
    rels: &HashMap<String, String>,
) -> Result<(String, Vec<HeadingItem>)> {
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let mut state = DocState::new();
    let mut headings = Vec::new();

    let mut in_p = false;
    let mut in_ppr = false;
    let mut in_tbl_pr = false;
    let mut in_tr_pr = false;
    let mut p_heading_level: Option<u8> = None;
    let mut p_is_quote = false;
    let mut p_align: Option<&'static str> = None;
    let mut p_space_before_pt: Option<f64> = None;
    let mut p_space_after_pt: Option<f64> = None;
    let mut p_indent_left_pt: Option<f64> = None;
    let mut in_num_pr = false;
    let mut p_num_ilvl: Option<u8> = None;
    let mut p_num_id: Option<String> = None;
    let mut p_buf = String::new();
    let mut p_plain = String::new();

    let mut in_t = false;
    let mut in_del_text = false;
    let mut in_rpr = false;
    let mut style = RunStyle::default();
    let mut ins_stack: Vec<bool> = Vec::new();
    let mut del_stack: Vec<bool> = Vec::new();
    let mut hyperlink_stack: Vec<bool> = Vec::new();

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(ref e)) => match e.local_name().as_ref() {
                "tbl" => state.start_table(),
                "tblPr" => in_tbl_pr = true,
                "tblBorders" if in_tbl_pr => state.mark_current_table_bordered(),
                "tr" => state.start_row(),
                "trPr" => in_tr_pr = true,
                "tblHeader" if in_tr_pr => state.mark_current_row_header(),
                "tc" => state.start_cell(),
                "tcPr" => {
                    if let Some(cell) = state.current_cell_mut() {
                        cell.in_tc_pr = true;
                    }
                }
                "gridSpan" => {
                    if let Some(cell) = state.current_cell_mut()
                        && cell.in_tc_pr
                        && let Some(n) = attr_val(e, "val").and_then(|v| v.parse::<usize>().ok())
                    {
                        cell.colspan = n.max(1);
                    }
                }
                "vMerge" => {
                    if let Some(cell) = state.current_cell_mut()
                        && cell.in_tc_pr
                    {
                        cell.vmerge = match attr_val(e, "val") {
                            Some(v) if v.eq_ignore_ascii_case("restart") => VMerge::Restart,
                            _ => VMerge::Continue,
                        };
                    }
                }
                "p" => {
                    in_p = true;
                    in_ppr = false;
                    p_heading_level = None;
                    p_is_quote = false;
                    p_align = None;
                    p_space_before_pt = None;
                    p_space_after_pt = None;
                    p_indent_left_pt = None;
                    in_num_pr = false;
                    p_num_ilvl = None;
                    p_num_id = None;
                    p_buf.clear();
                    p_plain.clear();
                    ins_stack.clear();
                    del_stack.clear();
                    hyperlink_stack.clear();
                    style = RunStyle::default();
                }
                "pPr" if in_p => in_ppr = true,
                "numPr" if in_p => in_num_pr = true,
                "ilvl" if in_num_pr => {
                    p_num_ilvl = attr_val(e, "val").and_then(|v| v.parse::<u8>().ok()).map(|v| v.min(8));
                }
                "numId" if in_num_pr => {
                    p_num_id = attr_val(e, "val");
                }
                "hyperlink" if in_p => {
                    let target = attr_val(e, "id")
                        .and_then(|rid| rels.get(&rid).cloned())
                        .or_else(|| attr_val(e, "anchor").map(|a| format!("#{a}")));
                    if let Some(url) = target.as_deref().and_then(safe_hyperlink_url) {
                        p_buf.push_str(&format!(
                            "<a href=\"{}\" target=\"_blank\" rel=\"noopener noreferrer\">",
                            escape_html(&url)
                        ));
                        hyperlink_stack.push(true);
                    } else {
                        hyperlink_stack.push(false);
                    }
                }
                "ins" if in_p && !in_rpr => {
                    p_buf.push_str("<ins class=\"docx-ins\">");
                    ins_stack.push(true);
                }
                "del" if in_p && !in_rpr => {
                    p_buf.push_str("<del class=\"docx-del\">");
                    del_stack.push(true);
                }
                "rPr" => in_rpr = true,
                "b" if in_rpr => style.bold = parse_toggle_flag(e, false),
                "i" if in_rpr => style.italic = parse_toggle_flag(e, false),
                "u" if in_rpr => style.underline = parse_toggle_flag(e, true),
                "strike" if in_rpr => style.strike = parse_toggle_flag(e, false),
                "color" if in_rpr => {
                    if let Some(val) = attr_val(e, "val") {
                        style.color = sanitize_hex_color(&val);
                    }
                }
                "highlight" if in_rpr => {
                    if let Some(val) = attr_val(e, "val") {
                        style.highlight = highlight_to_css(&val).map(|s| s.to_string());
                    }
                }
                "sz" if in_rpr => {
                    if let Some(hp) = attr_val(e, "val").and_then(|v| v.parse::<f64>().ok())
                        && hp > 0.0
                    {
                        style.size_pt = Some((hp / 2.0 * 10.0).round() / 10.0);
                    }
                }
                "r" => style = RunStyle::default(),
                "t" if in_p => in_t = true,
                "delText" if in_p => in_del_text = true,
                _ => {}
            },
            Ok(Event::Empty(ref e)) => match e.local_name().as_ref() {
                "tblHeader" if in_tr_pr => state.mark_current_row_header(),
                "gridSpan" => {
                    if let Some(cell) = state.current_cell_mut()
                        && cell.in_tc_pr
                        && let Some(n) = attr_val(e, "val").and_then(|v| v.parse::<usize>().ok())
                    {
                        cell.colspan = n.max(1);
                    }
                }
                "vMerge" => {
                    if let Some(cell) = state.current_cell_mut()
                        && cell.in_tc_pr
                    {
                        cell.vmerge = match attr_val(e, "val") {
                            Some(v) if v.eq_ignore_ascii_case("restart") => VMerge::Restart,
                            _ => VMerge::Continue,
                        };
                    }
                }
                "pStyle" if in_p => {
                    if let Some(val) = attr_val(e, "val") {
                        p_heading_level = parse_heading_level(&val);
                        let lower = val.to_ascii_lowercase();
                        if lower.contains("quote") {
                            p_is_quote = true;
                        }
                    }
                }
                "jc" if in_ppr => {
                    p_align = attr_val(e, "val").and_then(|v| match v.to_ascii_lowercase().as_str() {
                        "center" => Some("center"),
                        "right" | "end" => Some("right"),
                        "both" | "distribute" => Some("justify"),
                        _ => None,
                    });
                }
                "spacing" if in_ppr => {
                    if let Some(b) = attr_val(e, "before").and_then(|v| v.parse::<f64>().ok())
                        && b > 0.0
                    {
                        p_space_before_pt = Some((b / 20.0 * 10.0).round() / 10.0);
                    }
                    if let Some(a) = attr_val(e, "after").and_then(|v| v.parse::<f64>().ok())
                        && a > 0.0
                    {
                        p_space_after_pt = Some((a / 20.0 * 10.0).round() / 10.0);
                    }
                }
                "ind" if in_ppr => {
                    if let Some(l) = attr_val(e, "left")
                        .or_else(|| attr_val(e, "start"))
                        .and_then(|v| v.parse::<f64>().ok())
                        && l > 0.0
                    {
                        p_indent_left_pt = Some((l / 20.0 * 10.0).round() / 10.0);
                    }
                }
                "ilvl" if in_num_pr => {
                    p_num_ilvl = attr_val(e, "val").and_then(|v| v.parse::<u8>().ok()).map(|v| v.min(8));
                }
                "numId" if in_num_pr => {
                    p_num_id = attr_val(e, "val");
                }
                "b" if in_rpr => style.bold = parse_toggle_flag(e, false),
                "i" if in_rpr => style.italic = parse_toggle_flag(e, false),
                "u" if in_rpr => style.underline = parse_toggle_flag(e, true),
                "strike" if in_rpr => style.strike = parse_toggle_flag(e, false),
                "color" if in_rpr => {
                    if let Some(val) = attr_val(e, "val") {
                        style.color = sanitize_hex_color(&val);
                    }
                }
                "highlight" if in_rpr => {
                    if let Some(val) = attr_val(e, "val") {
                        style.highlight = highlight_to_css(&val).map(|s| s.to_string());
                    }
                }
                "sz" if in_rpr => {
                    if let Some(hp) = attr_val(e, "val").and_then(|v| v.parse::<f64>().ok())
                        && hp > 0.0
                    {
                        style.size_pt = Some((hp / 2.0 * 10.0).round() / 10.0);
                    }
                }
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
            Ok(Event::Text(ref t)) if in_t || in_del_text => {
                let text = t.xml10_content();
                push_styled(&mut p_plain, &mut p_buf, &text, &style, !in_del_text);
            }
            Ok(Event::GeneralRef(ref r)) if in_t || in_del_text => {
                if let Some(decoded) = resolve_xml_ref(r.as_ref()) {
                    push_styled(&mut p_plain, &mut p_buf, &decoded, &style, !in_del_text);
                }
            }
            Ok(Event::End(ref e)) => match e.local_name().as_ref() {
                "t" => in_t = false,
                "delText" => in_del_text = false,
                "rPr" => in_rpr = false,
                "pPr" => in_ppr = false,
                "tblPr" => in_tbl_pr = false,
                "trPr" => in_tr_pr = false,
                "r" => style = RunStyle::default(),
                "numPr" => in_num_pr = false,
                "hyperlink" if in_p => {
                    if hyperlink_stack.pop() == Some(true) {
                        p_buf.push_str("</a>");
                    }
                }
                "ins" if in_p && !in_rpr => {
                    if ins_stack.pop() == Some(true) {
                        p_buf.push_str("</ins>");
                    }
                }
                "del" if in_p && !in_rpr => {
                    if del_stack.pop() == Some(true) {
                        p_buf.push_str("</del>");
                    }
                }
                "tcPr" => {
                    if let Some(cell) = state.current_cell_mut() {
                        cell.in_tc_pr = false;
                    }
                }
                "p" if in_p => {
                    in_p = false;
                    in_ppr = false;
                    in_num_pr = false;
                    let mut p_css = String::new();
                    if let Some(al) = p_align {
                        p_css.push_str(&format!("text-align:{al};"));
                    }
                    if let Some(b) = p_space_before_pt {
                        p_css.push_str(&format!("margin-top:{b:.1}pt;"));
                    }
                    if let Some(a) = p_space_after_pt {
                        p_css.push_str(&format!("margin-bottom:{a:.1}pt;"));
                    }
                    if let Some(ind) = p_indent_left_pt {
                        p_css.push_str(&format!("padding-left:{ind:.1}pt;"));
                    }
                    let style_attr = if p_css.is_empty() {
                        String::new()
                    } else {
                        format!(" style=\"{p_css}\"")
                    };

                    if let Some(lvl) = p_heading_level {
                        state.close_all_lists();
                        let id = format!("docx-h-{}", headings.len() + 1);
                        headings.push(HeadingItem {
                            level: lvl,
                            text: p_plain.trim().to_string(),
                            id: id.clone(),
                        });
                        state.push_html(&format!("<h{lvl} id=\"{id}\"{style_attr}>{p_buf}</h{lvl}>"));
                    } else if let Some(num_id) = p_num_id.as_deref().filter(|id| *id != "0") {
                        if !p_buf.is_empty() {
                            let ilvl = p_num_ilvl.unwrap_or(0);
                            let ordered = numbering.is_ordered(num_id, ilvl);
                            state.push_list_item(ilvl as usize, num_id, ordered, &p_buf);
                        }
                    } else if p_is_quote && !p_buf.is_empty() {
                        state.close_all_lists();
                        state.push_html(&format!("<blockquote{style_attr}><p>{p_buf}</p></blockquote>"));
                    } else if !p_buf.is_empty() {
                        state.close_all_lists();
                        state.push_html(&format!("<p{style_attr}>{p_buf}</p>"));
                    }
                }
                "tc" => state.end_cell(),
                "tbl" => state.end_table(),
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

    let html = state.emit_html(xml.len().min(512 * 1024));
    Ok((html, headings))
}

fn parse_heading_level(style: &str) -> Option<u8> {
    let lower = style.to_ascii_lowercase();
    if lower == "title" {
        return Some(1);
    }
    if lower == "subtitle" {
        return Some(2);
    }
    lower
        .strip_prefix("heading")
        .and_then(|s| s.trim().parse::<u8>().ok())
        .filter(|lvl| (1..=6).contains(lvl))
}

fn escape_xml(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            _ => out.push(ch),
        }
    }
    out
}

fn decode_html_entities(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut chars = input.char_indices().peekable();
    while let Some((i, ch)) = chars.next() {
        if ch == '&'
            && let Some(semi_rel) = input[i + 1..].find(';')
            && semi_rel <= 10
        {
            let entity = &input[i + 1..i + 1 + semi_rel];
            let replacement = match entity {
                "nbsp" => Some(" ".to_string()),
                other => resolve_xml_ref(other),
            };
            if let Some(rep) = replacement {
                out.push_str(&rep);
                for _ in 0..=semi_rel {
                    chars.next();
                }
                continue;
            }
        }
        out.push(ch);
    }
    out
}

/// Converts edited HTML (headings, paragraphs, inline formatting, lists, blockquotes, tables)
/// into valid `word/document.xml`, preserving all other ZIP entries when `source_path` is a
/// valid existing DOCX, or writing a clean minimal OOXML package when creating fresh.
pub fn write_docx_from_html(
    source_path: Option<&Path>,
    dest_path: &Path,
    html: &str,
) -> Result<()> {
    let doc_xml = html_to_document_xml(html);

    if let Some(src) = source_path
        && src.exists()
    {
        let src_file = File::open(src)?;
        if let Ok(mut src_archive) = ZipArchive::new(src_file) {
            let out_file = File::create(dest_path)?;
            let mut writer = ZipWriter::new(out_file);
            let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
            let mut replaced = false;

            for i in 0..src_archive.len() {
                let mut entry = src_archive
                    .by_index(i)
                    .map_err(|e| ViewerError::Parse(format!("ZIP read error: {e}")))?;
                let name = safe_zip_entry_path(&entry)?;
                writer
                    .start_file(&name, opts)
                    .map_err(|e| ViewerError::Parse(format!("ZIP write error: {e}")))?;
                if name == "word/document.xml" {
                    writer.write_all(doc_xml.as_bytes())?;
                    replaced = true;
                } else {
                    let mut buf = Vec::new();
                    entry.read_to_end(&mut buf)?;
                    writer.write_all(&buf)?;
                }
            }
            if !replaced {
                writer
                    .start_file("word/document.xml", opts)
                    .map_err(|e| ViewerError::Parse(format!("ZIP write error: {e}")))?;
                writer.write_all(doc_xml.as_bytes())?;
            }
            writer
                .finish()
                .map_err(|e| ViewerError::Parse(format!("ZIP finalize error: {e}")))?;
            return Ok(());
        }
    }

    write_minimal_docx(dest_path, &doc_xml)
}

fn write_minimal_docx(dest_path: &Path, doc_xml: &str) -> Result<()> {
    let file = File::create(dest_path)?;
    let mut writer = ZipWriter::new(file);
    let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    let content_types = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
</Types>"#;

    let root_rels = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>"#;

    let doc_rels = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>
</Relationships>"#;

    let styles = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:rPr><w:b/><w:sz w:val="40"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading4"><w:name w:val="heading 4"/><w:rPr><w:b/><w:sz w:val="24"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading5"><w:name w:val="heading 5"/><w:rPr><w:b/><w:sz w:val="22"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading6"><w:name w:val="heading 6"/><w:rPr><w:b/><w:sz w:val="20"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:pPr><w:ind w:left="720"/></w:pPr><w:rPr><w:i/></w:rPr></w:style>
</w:styles>"#;

    let numbering = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="0">
    <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/></w:lvl>
    <w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="◦"/></w:lvl>
  </w:abstractNum>
  <w:abstractNum w:abstractNumId="1">
    <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl>
    <w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="lowerLetter"/><w:lvlText w:val="%2."/></w:lvl>
  </w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
  <w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>
</w:numbering>"#;

    for (name, data) in [
        ("[Content_Types].xml", content_types.as_bytes()),
        ("_rels/.rels", root_rels.as_bytes()),
        ("word/_rels/document.xml.rels", doc_rels.as_bytes()),
        ("word/styles.xml", styles.as_bytes()),
        ("word/numbering.xml", numbering.as_bytes()),
        ("word/document.xml", doc_xml.as_bytes()),
    ] {
        writer
            .start_file(name, opts)
            .map_err(|e| ViewerError::Parse(format!("ZIP write error: {e}")))?;
        writer.write_all(data)?;
    }
    writer
        .finish()
        .map_err(|e| ViewerError::Parse(format!("ZIP finalize error: {e}")))?;
    Ok(())
}

#[derive(Clone, Default)]
struct HtmlRunStyle {
    bold: u32,
    italic: u32,
    underline: u32,
    strike: u32,
    code: u32,
}

impl HtmlRunStyle {
    fn rpr_xml(&self) -> String {
        let mut out = String::new();
        if self.bold > 0 {
            out.push_str("<w:b/>");
        }
        if self.italic > 0 {
            out.push_str("<w:i/>");
        }
        if self.underline > 0 {
            out.push_str("<w:u w:val=\"single\"/>");
        }
        if self.strike > 0 {
            out.push_str("<w:strike/>");
        }
        if self.code > 0 {
            out.push_str("<w:rFonts w:ascii=\"Menlo\" w:hAnsi=\"Menlo\" w:cs=\"Menlo\"/><w:sz w:val=\"20\"/>");
        }
        if out.is_empty() {
            String::new()
        } else {
            format!("<w:rPr>{out}</w:rPr>")
        }
    }
}

fn html_to_document_xml(html: &str) -> String {
    let mut body = String::new();
    let mut cur_runs = String::new();
    let mut cur_p_style: Option<String> = None;
    let mut cur_num: Option<(u32, usize)> = None; // (numId, ilvl)
    let mut in_para = false;
    let mut in_quote = false;
    let mut list_stack: Vec<bool> = Vec::new(); // true = ol, false = ul
    let mut in_table = false;
    let mut in_row = false;
    let mut in_cell = false;
    let mut cell_is_header = false;
    let mut row_is_header = false;
    let mut row_xml = String::new();
    let mut cell_xml = String::new();
    let mut outer_cells = Vec::new();
    let mut run_style = HtmlRunStyle::default();
    let mut skip_depth = 0usize; // skip <header class="docx-header">, <footer class="docx-footer">, <script>, <style>

    let flush_para = |runs: &mut String,
                      p_style: &mut Option<String>,
                      num: &mut Option<(u32, usize)>,
                      in_quote: bool,
                      target: &mut String| {
        let mut ppr = String::new();
        if let Some(st) = p_style.take() {
            ppr.push_str(&format!("<w:pStyle w:val=\"{st}\"/>"));
        } else if in_quote {
            ppr.push_str("<w:pStyle w:val=\"Quote\"/>");
        }
        if let Some((nid, ilvl)) = num.take() {
            ppr.push_str(&format!(
                "<w:numPr><w:ilvl w:val=\"{ilvl}\"/><w:numId w:val=\"{nid}\"/></w:numPr>"
            ));
        }
        if !ppr.is_empty() {
            target.push_str(&format!("<w:p><w:pPr>{ppr}</w:pPr>{runs}</w:p>"));
        } else {
            target.push_str(&format!("<w:p>{runs}</w:p>"));
        }
        runs.clear();
    };

    let push_run_text = |raw: &str, style: &HtmlRunStyle, target: &mut String| {
        let decoded = decode_html_entities(raw);
        if decoded.is_empty() {
            return;
        }
        let escaped = escape_xml(&decoded);
        target.push_str(&format!(
            "<w:r>{}<w:t xml:space=\"preserve\">{escaped}</w:t></w:r>",
            style.rpr_xml()
        ));
    };

    let mut pos = 0usize;
    let bytes = html.as_bytes();
    while pos < bytes.len() {
        if bytes[pos] == b'<'
            && let Some(end_rel) = html[pos..].find('>')
        {
            let raw_tag = &html[pos + 1..pos + end_rel];
            pos += end_rel + 1;
            let trimmed = raw_tag.trim();
            if trimmed.is_empty() || trimmed.starts_with('!') || trimmed.starts_with('?') {
                continue;
            }
            let is_closing = trimmed.starts_with('/');
            let is_self_closing = trimmed.ends_with('/');
            let inner = trimmed
                .trim_start_matches('/')
                .trim_end_matches('/')
                .trim();
            let tag_name = inner
                .split(|c: char| c.is_ascii_whitespace())
                .next()
                .unwrap_or("")
                .to_ascii_lowercase();

            if skip_depth > 0 {
                if tag_name == "header" || tag_name == "footer" || tag_name == "script" || tag_name == "style" {
                    if is_closing {
                        skip_depth -= 1;
                    } else if !is_self_closing {
                        skip_depth += 1;
                    }
                }
                continue;
            }

            if !is_closing
                && !is_self_closing
                && (tag_name == "script"
                    || tag_name == "style"
                    || ((tag_name == "header" || tag_name == "footer")
                        && (inner.contains("docx-header") || inner.contains("docx-footer"))))
            {
                skip_depth = 1;
                continue;
            }

            match (is_closing, tag_name.as_str()) {
                (false, "h1" | "h2" | "h3" | "h4" | "h5" | "h6") => {
                    if in_para {
                        let target = if in_cell { &mut cell_xml } else { &mut body };
                        flush_para(&mut cur_runs, &mut cur_p_style, &mut cur_num, in_quote, target);
                    }
                    let lvl = &tag_name[1..];
                    cur_p_style = Some(format!("Heading{lvl}"));
                    in_para = true;
                }
                (true, "h1" | "h2" | "h3" | "h4" | "h5" | "h6") => {
                    if in_para {
                        let target = if in_cell { &mut cell_xml } else { &mut body };
                        flush_para(&mut cur_runs, &mut cur_p_style, &mut cur_num, in_quote, target);
                        in_para = false;
                    }
                }
                (false, "p") => {
                    if in_para && !in_cell && cur_runs.is_empty() && cur_num.is_some() {
                        // <p> inside <li> keeps list item open.
                    } else {
                        if in_para {
                            let target = if in_cell { &mut cell_xml } else { &mut body };
                            flush_para(&mut cur_runs, &mut cur_p_style, &mut cur_num, in_quote, target);
                        }
                        in_para = true;
                    }
                }
                (true, "p") => {
                    if in_para && cur_num.is_none() {
                        let target = if in_cell { &mut cell_xml } else { &mut body };
                        flush_para(&mut cur_runs, &mut cur_p_style, &mut cur_num, in_quote, target);
                        in_para = false;
                    }
                }
                (false, "blockquote") => in_quote = true,
                (true, "blockquote") => {
                    if in_para {
                        let target = if in_cell { &mut cell_xml } else { &mut body };
                        flush_para(&mut cur_runs, &mut cur_p_style, &mut cur_num, in_quote, target);
                        in_para = false;
                    }
                    in_quote = false;
                }
                (false, "ul") => {
                    if in_para && !cur_runs.is_empty() {
                        let target = if in_cell { &mut cell_xml } else { &mut body };
                        flush_para(&mut cur_runs, &mut cur_p_style, &mut cur_num, in_quote, target);
                        in_para = false;
                    }
                    list_stack.push(false);
                }
                (false, "ol") => {
                    if in_para && !cur_runs.is_empty() {
                        let target = if in_cell { &mut cell_xml } else { &mut body };
                        flush_para(&mut cur_runs, &mut cur_p_style, &mut cur_num, in_quote, target);
                        in_para = false;
                    }
                    list_stack.push(true);
                }
                (true, "ul" | "ol") => {
                    if in_para {
                        let target = if in_cell { &mut cell_xml } else { &mut body };
                        flush_para(&mut cur_runs, &mut cur_p_style, &mut cur_num, in_quote, target);
                        in_para = false;
                    }
                    list_stack.pop();
                }
                (false, "li") => {
                    if in_para {
                        let target = if in_cell { &mut cell_xml } else { &mut body };
                        flush_para(&mut cur_runs, &mut cur_p_style, &mut cur_num, in_quote, target);
                    }
                    let ordered = list_stack.last().copied().unwrap_or(false);
                    let ilvl = list_stack.len().saturating_sub(1);
                    cur_num = Some((if ordered { 2 } else { 1 }, ilvl));
                    in_para = true;
                }
                (true, "li") => {
                    if in_para {
                        let target = if in_cell { &mut cell_xml } else { &mut body };
                        flush_para(&mut cur_runs, &mut cur_p_style, &mut cur_num, in_quote, target);
                        in_para = false;
                    }
                }
                (false, "table") => {
                    if in_para {
                        let target = if in_cell { &mut cell_xml } else { &mut body };
                        flush_para(&mut cur_runs, &mut cur_p_style, &mut cur_num, in_quote, target);
                        in_para = false;
                    }
                    if in_cell {
                        // The nested table belongs to this cell, not the document body.
                        outer_cells.push((
                            std::mem::replace(&mut body, std::mem::take(&mut cell_xml)),
                            std::mem::take(&mut row_xml),
                            row_is_header,
                            cell_is_header,
                        ));
                        in_row = false;
                        in_cell = false;
                    }
                    in_table = true;
                    body.push_str("<w:tbl><w:tblPr><w:tblBorders><w:top w:val=\"single\" w:sz=\"4\" w:color=\"CBD5E1\"/><w:left w:val=\"single\" w:sz=\"4\" w:color=\"CBD5E1\"/><w:bottom w:val=\"single\" w:sz=\"4\" w:color=\"CBD5E1\"/><w:right w:val=\"single\" w:sz=\"4\" w:color=\"CBD5E1\"/><w:insideH w:val=\"single\" w:sz=\"4\" w:color=\"CBD5E1\"/><w:insideV w:val=\"single\" w:sz=\"4\" w:color=\"CBD5E1\"/></w:tblBorders></w:tblPr>");
                }
                (true, "table") => {
                    if in_table {
                        body.push_str("</w:tbl>");
                        if let Some((outer, row, header, cell_header)) = outer_cells.pop() {
                            cell_xml = std::mem::replace(&mut body, outer);
                            row_xml = row;
                            row_is_header = header;
                            cell_is_header = cell_header;
                            in_row = true;
                            in_cell = true;
                            // Word requires a paragraph after a table at the end of a cell.
                            in_para = true;
                        } else {
                            in_table = false;
                        }
                    }
                }
                (false, "tr") if in_table => {
                    in_row = true;
                    row_is_header = false;
                    row_xml.clear();
                }
                (true, "tr") if in_row => {
                    in_row = false;
                    if row_is_header {
                        body.push_str(&format!("<w:tr><w:trPr><w:tblHeader/></w:trPr>{row_xml}</w:tr>"));
                    } else {
                        body.push_str(&format!("<w:tr>{row_xml}</w:tr>"));
                    }
                    row_xml.clear();
                }
                (false, "th" | "td") if in_row => {
                    in_cell = true;
                    cell_is_header = tag_name == "th";
                    if cell_is_header {
                        row_is_header = true;
                        run_style.bold += 1;
                    }
                    cell_xml.clear();
                    in_para = true;
                }
                (true, "th" | "td") if in_cell => {
                    if in_para {
                        flush_para(&mut cur_runs, &mut cur_p_style, &mut cur_num, false, &mut cell_xml);
                        in_para = false;
                    }
                    if cell_is_header {
                        run_style.bold = run_style.bold.saturating_sub(1);
                        cell_is_header = false;
                    }
                    if cell_xml.is_empty() {
                        cell_xml.push_str("<w:p/>");
                    }
                    row_xml.push_str(&format!("<w:tc>{cell_xml}</w:tc>"));
                    cell_xml.clear();
                    in_cell = false;
                }
                (false, "strong" | "b") => run_style.bold += 1,
                (true, "strong" | "b") => run_style.bold = run_style.bold.saturating_sub(1),
                (false, "em" | "i") => run_style.italic += 1,
                (true, "em" | "i") => run_style.italic = run_style.italic.saturating_sub(1),
                (false, "u") => run_style.underline += 1,
                (true, "u") => run_style.underline = run_style.underline.saturating_sub(1),
                (false, "s" | "del" | "strike") => run_style.strike += 1,
                (true, "s" | "del" | "strike") => run_style.strike = run_style.strike.saturating_sub(1),
                (false, "code" | "pre") => {
                    if tag_name == "pre" && !in_para {
                        in_para = true;
                    }
                    run_style.code += 1;
                }
                (true, "code" | "pre") => {
                    run_style.code = run_style.code.saturating_sub(1);
                    if tag_name == "pre" && in_para {
                        let target = if in_cell { &mut cell_xml } else { &mut body };
                        flush_para(&mut cur_runs, &mut cur_p_style, &mut cur_num, in_quote, target);
                        in_para = false;
                    }
                }
                (false, "br") => {
                    cur_runs.push_str("<w:r><w:br/></w:r>");
                }
                _ => {}
            }
        } else {
            let next_lt = html[pos..].find('<').map(|i| pos + i).unwrap_or(bytes.len());
            let chunk = &html[pos..next_lt];
            pos = next_lt;
            if skip_depth > 0 {
                continue;
            }
            if !in_para && chunk.trim().is_empty() {
                continue;
            }
            if !in_para {
                in_para = true;
            }
            push_run_text(chunk, &run_style, &mut cur_runs);
        }
    }

    if in_para && !cur_runs.is_empty() {
        flush_para(&mut cur_runs, &mut cur_p_style, &mut cur_num, in_quote, &mut body);
    }
    if in_table {
        body.push_str("</w:tbl>");
    }
    if body.is_empty() {
        body.push_str("<w:p/>");
    }

    format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>{body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body>
</w:document>"#
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn render(xml: &str) -> (String, Vec<HeadingItem>) {
        render_document_xml(
            xml.as_bytes(),
            &HashMap::new(),
            &NumberingMap::default(),
            &HashMap::new(),
        )
        .unwrap()
    }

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

    #[test]
    fn renders_nested_ordered_and_bulleted_lists() {
        let numbering_xml = r#"
            <w:numbering>
              <w:abstractNum w:abstractNumId="10">
                <w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl>
                <w:lvl w:ilvl="1"><w:numFmt w:val="lowerLetter"/></w:lvl>
              </w:abstractNum>
              <w:abstractNum w:abstractNumId="20">
                <w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl>
                <w:lvl w:ilvl="1"><w:numFmt w:val="bullet"/></w:lvl>
              </w:abstractNum>
              <w:num w:numId="1"><w:abstractNumId w:val="10"/></w:num>
              <w:num w:numId="2"><w:abstractNumId w:val="20"/></w:num>
              <w:num w:numId="3"><w:abstractNumId w:val="10"/></w:num>
            </w:numbering>
        "#;
        let numbering = parse_numbering_xml(numbering_xml.as_bytes());
        let doc = r#"
            <w:document><w:body>
              <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>First</w:t></w:r></w:p>
              <w:p><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>First-a</w:t></w:r></w:p>
              <w:p><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>First-b</w:t></w:r></w:p>
              <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Second</w:t></w:r></w:p>
              <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr></w:pPr><w:r><w:t>Bullet</w:t></w:r></w:p>
              <w:p><w:r><w:t>Paragraph</w:t></w:r></w:p>
              <w:p><w:pPr><w:numPr/></w:pPr><w:r><w:t>Not a list</w:t></w:r></w:p>
              <w:p><w:pPr><w:numPr><w:numId w:val="0"/></w:numPr></w:pPr><w:r><w:t>Disabled</w:t></w:r></w:p>
              <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="3"/></w:numPr></w:pPr><w:r><w:t>Restart</w:t></w:r></w:p>
            </w:body></w:document>
        "#;
        let (html, _) = render_document_xml(doc.as_bytes(), &HashMap::new(), &numbering, &HashMap::new()).unwrap();
        assert_eq!(
            html,
            "<ol><li>First<ol><li>First-a</li><li>First-b</li></ol></li><li>Second</li></ol><ul><li>Bullet</li></ul><p>Paragraph</p><p>Not a list</p><p>Disabled</p><ol><li>Restart</li></ol>"
        );
    }

    #[test]
    fn honors_explicit_off_flags_and_underline_strike() {
        let doc = r#"
            <w:document><w:body>
              <w:p>
                <w:r><w:rPr><w:b w:val="0"/><w:i w:val="false"/><w:u w:val="none"/><w:strike w:val="off"/></w:rPr><w:t>plain</w:t></w:r>
                <w:r><w:rPr><w:b w:val="1"/><w:i/><w:u w:val="single"/><w:strike/></w:rPr><w:t>all</w:t></w:r>
                <w:r><w:rPr><w:b><w:b/></w:b><w:i w:val="off"></w:i></w:rPr><w:t>check</w:t></w:r>
                <w:r><w:rPr><w:b w:val="true"/><w:strike w:val="0"/></w:rPr><w:t>boldonly</w:t></w:r>
              </w:p>
            </w:body></w:document>
        "#;
        let (html, _) = render(doc);
        assert!(html.contains("<p>plain"), "unexpected html: {html}");
        assert!(html.contains("<s><u><strong><em>all</em></strong></u></s>"), "unexpected html: {html}");
        assert!(html.contains("<strong>check</strong>"), "unexpected html: {html}");
        assert!(html.contains("<strong>boldonly</strong>"), "unexpected html: {html}");
    }

    #[test]
    fn renders_tracked_insertions_and_deletions_without_empty_markers() {
        let doc = r#"
            <w:document><w:body>
              <w:p>
                <w:pPr><w:rPr><w:ins w:id="1"/><w:del w:id="2"/></w:rPr></w:pPr>
                <w:r><w:t>Keep </w:t></w:r>
                <w:del w:id="3"><w:r><w:delText>old</w:delText></w:r></w:del>
                <w:ins w:id="4"><w:r><w:t>new</w:t></w:r></w:ins>
              </w:p>
            </w:body></w:document>
        "#;
        let (html, _) = render(doc);
        assert_eq!(
            html,
            "<p>Keep <del class=\"docx-del\">old</del><ins class=\"docx-ins\">new</ins></p>"
        );
    }

    #[test]
    fn renders_nested_tables_and_merged_cells() {
        let doc = r#"
            <w:document><w:body>
              <w:tbl>
                <w:tr>
                  <w:tc>
                    <w:tcPr><w:vMerge w:val="restart"/></w:tcPr>
                    <w:p><w:r><w:t>SpanRow</w:t></w:r></w:p>
                  </w:tc>
                  <w:tc>
                    <w:tcPr><w:gridSpan w:val="2"/></w:tcPr>
                    <w:tbl>
                      <w:tr><w:tc><w:p><w:r><w:t>Inner</w:t></w:r></w:p></w:tc></w:tr>
                    </w:tbl>
                  </w:tc>
                </w:tr>
                <w:tr>
                  <w:tc>
                    <w:tcPr><w:vMerge/></w:tcPr>
                    <w:p/>
                  </w:tc>
                  <w:tc><w:p><w:r><w:t>B</w:t></w:r></w:p></w:tc>
                  <w:tc><w:p><w:r><w:t>C</w:t></w:r></w:p></w:tc>
                </w:tr>
              </w:tbl>
            </w:body></w:document>
        "#;
        let (html, _) = render(doc);
        assert_eq!(
            html,
            "<table><tbody><tr><td rowspan=\"2\"><p>SpanRow</p></td><td colspan=\"2\"><table><tbody><tr><td><p>Inner</p></td></tr></tbody></table></td></tr><tr><td><p>B</p></td><td><p>C</p></td></tr></tbody></table>"
        );
    }

    #[test]
    fn renders_safe_hyperlinks_and_unwraps_unsafe_schemes() {
        let mut rels = HashMap::new();
        rels.insert("rId1".into(), "https://example.com/docs".into());
        rels.insert("rId2".into(), "mailto:test@example.com".into());
        rels.insert("rId3".into(), "javascript:alert(1)".into());
        rels.insert("rId4".into(), "data:text/html,<script>alert(1)</script>".into());

        let doc = r#"
            <w:document><w:body>
              <w:p>
                <w:hyperlink r:id="rId1"><w:r><w:t>Docs</w:t></w:r></w:hyperlink>
                <w:hyperlink r:id="rId2"><w:r><w:t>Mail</w:t></w:r></w:hyperlink>
                <w:hyperlink w:anchor="sec-1"><w:r><w:t>Jump</w:t></w:r></w:hyperlink>
                <w:hyperlink r:id="rId3"><w:r><w:t>BadJS</w:t></w:r></w:hyperlink>
                <w:hyperlink r:id="rId4"><w:r><w:t>BadData</w:t></w:r></w:hyperlink>
              </w:p>
            </w:body></w:document>
        "#;
        let (html, _) = render_document_xml(doc.as_bytes(), &HashMap::new(), &NumberingMap::default(), &rels).unwrap();
        assert!(html.contains("<a href=\"https://example.com/docs\" target=\"_blank\" rel=\"noopener noreferrer\">Docs</a>"), "{html}");
        assert!(html.contains("<a href=\"mailto:test@example.com\" target=\"_blank\" rel=\"noopener noreferrer\">Mail</a>"), "{html}");
        assert!(html.contains("<a href=\"#sec-1\" target=\"_blank\" rel=\"noopener noreferrer\">Jump</a>"), "{html}");
        assert!(!html.contains("javascript:"), "{html}");
        assert!(!html.contains("data:text/html"), "{html}");
        assert!(html.contains("BadJS"), "{html}");
        assert!(html.contains("BadData"), "{html}");
    }

    #[test]
    fn handles_deeply_nested_tables_iteratively() {
        let depth = 500;
        let mut doc = String::from("<w:document><w:body>");
        for i in 0..depth {
            doc.push_str(&format!(
                "<w:tbl><w:tr><w:tc><w:p><w:r><w:t>L{i}</w:t></w:r></w:p>"
            ));
        }
        for _ in 0..depth {
            doc.push_str("</w:tc></w:tr></w:tbl>");
        }
        doc.push_str("</w:body></w:document>");
        let (html, _) = render(&doc);
        assert_eq!(html.matches("<table>").count(), depth);
        assert_eq!(html.matches("</table>").count(), depth);
        assert!(html.contains(&format!("L{}", depth - 1)));
    }

    #[test]
    fn renders_run_colors_highlights_sizes_and_table_headers() {
        let doc = r#"
            <w:document><w:body>
              <w:p>
                <w:pPr><w:jc w:val="center"/><w:spacing w:before="120" w:after="240"/></w:pPr>
                <w:r><w:rPr><w:color w:val="FF3300"/><w:highlight w:val="yellow"/><w:sz w:val="28"/></w:rPr><w:t>Styled</w:t></w:r>
              </w:p>
              <w:tbl>
                <w:tblPr><w:tblBorders><w:top w:val="single"/></w:tblBorders></w:tblPr>
                <w:tr><w:trPr><w:tblHeader/></w:trPr><w:tc><w:p><w:r><w:t>Col</w:t></w:r></w:p></w:tc></w:tr>
                <w:tr><w:tc><w:p><w:r><w:t>Val</w:t></w:r></w:p></w:tc></w:tr>
              </w:tbl>
            </w:body></w:document>
        "#;
        let (html, _) = render(doc);
        assert!(html.contains("text-align:center;"), "{html}");
        assert!(html.contains("color:#FF3300;"), "{html}");
        assert!(html.contains("background-color:#FEF08A;"), "{html}");
        assert!(html.contains("font-size:14.0pt;"), "{html}");
        assert!(html.contains("<thead><tr><th><p>Col</p></th></tr></thead>"), "{html}");
        assert!(html.contains("class=\"docx-bordered\""), "{html}");
    }

    #[test]
    fn rejects_encrypted_ole2_docx_and_corrupt_zip() {
        let dir = std::env::temp_dir().join(format!("folio-docx-err-{}", std::process::id()));
        let _ = std::fs::create_dir_all(&dir);

        let enc = dir.join("encrypted.docx");
        std::fs::write(&enc, OLE2_MAGIC).unwrap();
        let err = parse_docx_file(&enc).err().expect("must fail");
        assert!(err.to_string().to_lowercase().contains("encrypted"), "{err}");

        let corrupt = dir.join("corrupt.docx");
        std::fs::write(&corrupt, b"not a zip").unwrap();
        let err2 = parse_docx_file(&corrupt).err().expect("must fail");
        assert!(matches!(err2, ViewerError::Parse(_)), "{err2}");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn saving_nested_tables_preserves_outer_cells_and_reopens() {
        let xml = html_to_document_xml(concat!(
            "<table><tr><td>first</td><td>before",
            "<table><tr><td>inside</td></tr></table>",
            "after</td><td>last</td></tr></table><p>end</p>"
        ));
        let (html, _) = render(&xml);
        let mut rest = html.as_str();
        for text in ["first", "before", "inside", "after", "last", "end"] {
            rest = rest.split_once(text).expect("missing or reordered text").1;
        }
        assert_eq!(html.matches("<table").count(), 2);
    }

    #[test]
    fn round_trips_html_to_valid_docx_and_preserves_entries() {
        let dir = std::env::temp_dir().join(format!("folio-docx-rt-{}", std::process::id()));
        let _ = std::fs::create_dir_all(&dir);
        let fresh = dir.join("fresh.docx");
        let patched = dir.join("patched.docx");

        let html = "<h1>Quarterly Update</h1><p>Status is <strong>green</strong> and <em>on track</em> with <u>underline</u> and <s>old</s>.</p><ul><li>Item A</li><li>Item B</li></ul><blockquote>Key quote</blockquote><table><tr><th>Name</th><th>Score</th></tr><tr><td>Alpha</td><td>99</td></tr></table>";
        write_docx_from_html(None, &fresh, html).unwrap();

        let parsed = parse_docx_file(&fresh).unwrap();
        assert!(parsed.html.contains("docx-page"), "{}", parsed.html);
        assert!(parsed.html.contains("Quarterly Update"), "{}", parsed.html);
        assert!(parsed.html.contains("<strong>green</strong>"), "{}", parsed.html);
        assert!(parsed.html.contains("<em>on track</em>"), "{}", parsed.html);
        assert!(parsed.html.contains("Item A"), "{}", parsed.html);
        assert!(parsed.html.contains("Key quote"), "{}", parsed.html);
        assert!(parsed.html.contains("Alpha"), "{}", parsed.html);

        // Round-trip over existing fixture to verify untouched entries stay intact.
        let fixture = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/fixtures/sample.docx");
        write_docx_from_html(Some(&fixture), &patched, "<h1>Patched Title</h1><p>Edited body</p>").unwrap();
        let parsed2 = parse_docx_file(&patched).unwrap();
        assert!(parsed2.html.contains("Patched Title"), "{}", parsed2.html);
        assert!(parsed2.html.contains("Edited body"), "{}", parsed2.html);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
