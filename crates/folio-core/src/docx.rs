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

    let (html, headings) = render_document_xml(&doc_xml, &image_data_uris, &numbering, &rels_map)?;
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

#[derive(Clone, Copy, Default)]
struct RunStyle {
    bold: bool,
    italic: bool,
    underline: bool,
    strike: bool,
}

fn push_styled(
    p_plain: &mut String,
    p_buf: &mut String,
    text: &str,
    style: RunStyle,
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

struct TableData {
    rows: Vec<Vec<TableCell>>,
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
            && let Some(cell) = row.last_mut()
        {
            (&mut cell.parts, &mut cell.list_stack)
        } else {
            (&mut self.root_parts, &mut self.root_lists)
        }
    }

    fn current_cell_mut(&mut self) -> Option<&mut TableCell> {
        let &tid = self.table_stack.last()?;
        self.tables[tid].rows.last_mut()?.last_mut()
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
        self.tables.push(TableData { rows: Vec::new() });
        let (parts, _) = self.current_parts_and_lists();
        parts.push(CellPart::Table(tid));
        self.table_stack.push(tid);
    }

    fn start_row(&mut self) {
        if let Some(&tid) = self.table_stack.last() {
            self.tables[tid].rows.push(Vec::new());
        }
    }

    fn start_cell(&mut self) {
        if let Some(&tid) = self.table_stack.last()
            && let Some(row) = self.tables[tid].rows.last_mut()
        {
            row.push(TableCell {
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
            OpenTd { colspan: usize, rowspan: usize },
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
                EmitTask::OpenTd { colspan, rowspan } => {
                    out.push_str("<td");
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
                    stack.push(EmitTask::Raw("</tbody></table>"));
                    for (r_idx, row) in table.rows.iter().enumerate().rev() {
                        stack.push(EmitTask::Raw("</tr>"));
                        for (c_idx, cell) in row.iter().enumerate().rev() {
                            if skip[r_idx][c_idx] {
                                continue;
                            }
                            stack.push(EmitTask::Raw("</td>"));
                            for part in cell.parts.iter().rev() {
                                stack.push(EmitTask::Part(part));
                            }
                            stack.push(EmitTask::OpenTd {
                                colspan: cell.colspan,
                                rowspan: rowspans[r_idx][c_idx],
                            });
                        }
                        stack.push(EmitTask::Raw("<tr>"));
                    }
                    stack.push(EmitTask::Raw("<table><tbody>"));
                }
            }
        }

        out
    }
}

fn compute_table_spans(table: &TableData) -> (Vec<Vec<usize>>, Vec<Vec<bool>>) {
    let mut rowspans: Vec<Vec<usize>> = table.rows.iter().map(|r| vec![1; r.len()]).collect();
    let mut skip: Vec<Vec<bool>> = table.rows.iter().map(|r| vec![false; r.len()]).collect();
    let mut active: HashMap<usize, (usize, usize)> = HashMap::new();

    for (r_idx, row) in table.rows.iter().enumerate() {
        let mut col = 0usize;
        let mut incremented: Vec<(usize, usize)> = Vec::new();
        for (c_idx, cell) in row.iter().enumerate() {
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
    let mut p_heading_level: Option<u8> = None;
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
                "tr" => state.start_row(),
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
                    p_heading_level = None;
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
                "r" => style = RunStyle::default(),
                "t" if in_p => in_t = true,
                "delText" if in_p => in_del_text = true,
                _ => {}
            },
            Ok(Event::Empty(ref e)) => match e.local_name().as_ref() {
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
                push_styled(&mut p_plain, &mut p_buf, &text, style, !in_del_text);
            }
            Ok(Event::GeneralRef(ref r)) if in_t || in_del_text => {
                if let Some(decoded) = resolve_xml_ref(r.as_ref()) {
                    push_styled(&mut p_plain, &mut p_buf, &decoded, style, !in_del_text);
                }
            }
            Ok(Event::End(ref e)) => match e.local_name().as_ref() {
                "t" => in_t = false,
                "delText" => in_del_text = false,
                "rPr" => in_rpr = false,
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
                    in_num_pr = false;
                    if let Some(lvl) = p_heading_level {
                        state.close_all_lists();
                        let id = format!("docx-h-{}", headings.len() + 1);
                        headings.push(HeadingItem {
                            level: lvl,
                            text: p_plain.trim().to_string(),
                            id: id.clone(),
                        });
                        state.push_html(&format!("<h{lvl} id=\"{id}\">{p_buf}</h{lvl}>"));
                    } else if let Some(num_id) = p_num_id.as_deref().filter(|id| *id != "0") {
                        if !p_buf.is_empty() {
                            let ilvl = p_num_ilvl.unwrap_or(0);
                            let ordered = numbering.is_ordered(num_id, ilvl);
                            state.push_list_item(ilvl as usize, num_id, ordered, &p_buf);
                        }
                    } else if !p_buf.is_empty() {
                        state.close_all_lists();
                        state.push_html(&format!("<p>{p_buf}</p>"));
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
    lower
        .strip_prefix("heading")
        .and_then(|s| s.trim().parse::<u8>().ok())
        .filter(|lvl| (1..=6).contains(lvl))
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
}
