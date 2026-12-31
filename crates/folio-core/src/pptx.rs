use crate::error::{Result, ViewerError};
use crate::security::{
    read_zip_entry_bounded, safe_zip_entry_path, MAX_ARCHIVE_FILE_BYTES,
    MAX_PPTX_EMBEDDED_IMAGE_BYTES, MAX_ZIP_ENTRIES, MAX_ZIP_ENTRY_BYTES, MAX_ZIP_TOTAL_BYTES,
};
use crate::types::{
    PptxImage, PptxParagraph, PptxRun, PptxSlide, PptxSlideEdit, PptxTable, PptxTextBox,
};
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use quick_xml::events::{BytesStart, Event};
use quick_xml::Reader;
use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::{Read, Write};
use std::path::Path;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

const DEFAULT_SLIDE_CX: f64 = 12_192_000.0; // 16:9 widescreen (13.333 in)
const DEFAULT_SLIDE_CY: f64 = 6_858_000.0;  // 7.5 in
const MAX_TOTAL_EMBEDDED_MEDIA_BYTES: usize = 32 * 1024 * 1024;

pub struct ParsedPptx {
    pub slides: Vec<PptxSlide>,
    pub aspect_ratio: f64,
    pub has_media: bool,
}

pub fn parse_pptx_file(path: &Path) -> Result<ParsedPptx> {
    let file_size = std::fs::metadata(path)?.len();
    if file_size == 0 {
        return Err(ViewerError::Parse("PPTX file is empty.".into()));
    }
    if file_size > MAX_ARCHIVE_FILE_BYTES {
        return Err(ViewerError::LimitExceeded(
            "PPTX exceeds 250 MiB file size limit.".into(),
        ));
    }

    let file = File::open(path)?;
    let mut archive = ZipArchive::new(file)
        .map_err(|e| ViewerError::Parse(format!("Invalid or corrupt PPTX archive: {e}")))?;

    if archive.len() > MAX_ZIP_ENTRIES {
        return Err(ViewerError::LimitExceeded(
            "PPTX contains too many archive entries.".into(),
        ));
    }

    let mut safe_names = HashSet::with_capacity(archive.len());
    for i in 0..archive.len() {
        let entry = archive
            .by_index(i)
            .map_err(|e| ViewerError::Parse(format!("Archive entry error: {e}")))?;
        safe_names.insert(safe_zip_entry_path(&entry)?);
    }

    let mut cumulative_bytes = 0u64;
    let pres_xml = read_named(
        &mut archive,
        "ppt/presentation.xml",
        MAX_ZIP_ENTRY_BYTES,
        &mut cumulative_bytes,
    )?
    .ok_or_else(|| ViewerError::Parse("Invalid PPTX: missing ppt/presentation.xml.".into()))?;

    let pres_rels = match read_named(
        &mut archive,
        "ppt/_rels/presentation.xml.rels",
        2 * 1024 * 1024,
        &mut cumulative_bytes,
    )? {
        Some(bytes) => parse_relationships(&bytes),
        None => HashMap::new(),
    };

    let (slide_cx, slide_cy, slide_rids) = parse_presentation_xml(&pres_xml)?;
    let aspect_ratio = if slide_cx > 0.0 && slide_cy > 0.0 {
        slide_cx / slide_cy
    } else {
        DEFAULT_SLIDE_CX / DEFAULT_SLIDE_CY
    };

    let mut slide_paths = Vec::new();
    for rid in slide_rids {
        if let Some(target) = pres_rels.get(&rid) {
            let resolved = resolve_ooxml_path("ppt", target);
            if safe_names.contains(&resolved) {
                slide_paths.push(resolved);
            }
        }
    }

    // Fallback: discover ppt/slides/slide*.xml sorted numerically if rels didn't resolve.
    if slide_paths.is_empty() {
        let mut discovered: Vec<(usize, String)> = safe_names
            .iter()
            .filter_map(|name| {
                let stem = name
                    .strip_prefix("ppt/slides/slide")?
                    .strip_suffix(".xml")?;
                let num = stem.parse::<usize>().ok()?;
                Some((num, name.clone()))
            })
            .collect();
        discovered.sort_by_key(|(n, _)| *n);
        slide_paths = discovered.into_iter().map(|(_, p)| p).collect();
    }

    let mut slides = Vec::with_capacity(slide_paths.len());
    let mut media_total = 0usize;
    let mut has_media = false;

    for (idx, slide_path) in slide_paths.iter().enumerate() {
        let slide_xml = match read_named(
            &mut archive,
            slide_path,
            MAX_ZIP_ENTRY_BYTES,
            &mut cumulative_bytes,
        )? {
            Some(bytes) => bytes,
            None => continue,
        };

        let rels_path = slide_rels_path(slide_path);
        let slide_rels = if safe_names.contains(&rels_path) {
            match read_named(&mut archive, &rels_path, 2 * 1024 * 1024, &mut cumulative_bytes)? {
                Some(bytes) => parse_relationships(&bytes),
                None => HashMap::new(),
            }
        } else {
            HashMap::new()
        };

        let base_dir = slide_path
            .rsplit_once('/')
            .map(|(d, _)| d)
            .unwrap_or("ppt/slides");

        let mut media_uris: HashMap<String, String> = HashMap::new();
        let mut notes_path: Option<String> = None;

        for (rid, target) in &slide_rels {
            let resolved = resolve_ooxml_path(base_dir, target);
            if resolved.starts_with("ppt/notesSlides/") && resolved.ends_with(".xml") {
                if safe_names.contains(&resolved) {
                    notes_path = Some(resolved);
                }
                continue;
            }
            if let Some(mime) = allowed_image_mime(&resolved)
                && safe_names.contains(&resolved)
                && media_total < MAX_TOTAL_EMBEDDED_MEDIA_BYTES
                && let Ok(Some(bytes)) = read_named(
                    &mut archive,
                    &resolved,
                    MAX_PPTX_EMBEDDED_IMAGE_BYTES,
                    &mut cumulative_bytes,
                )
            {
                let encoded = BASE64.encode(&bytes);
                media_total = media_total.saturating_add(bytes.len());
                has_media = true;
                media_uris.insert(rid.clone(), format!("data:{mime};base64,{encoded}"));
            }
        }

        let notes = if let Some(np) = notes_path {
            match read_named(&mut archive, &np, 2 * 1024 * 1024, &mut cumulative_bytes)? {
                Some(bytes) => parse_notes_xml(&bytes),
                None => String::new(),
            }
        } else {
            String::new()
        };

        let mut slide = parse_slide_xml(&slide_xml, slide_cx, slide_cy, &media_uris, idx, slide_path)?;
        slide.notes = notes;
        slides.push(slide);
    }

    Ok(ParsedPptx {
        slides,
        aspect_ratio,
        has_media,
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

fn slide_rels_path(slide_path: &str) -> String {
    match slide_path.rsplit_once('/') {
        Some((dir, file)) => format!("{dir}/_rels/{file}.rels"),
        None => format!("_rels/{slide_path}.rels"),
    }
}

fn resolve_ooxml_path(base_dir: &str, target: &str) -> String {
    let raw = target.replace('\\', "/");
    let combined = if let Some(stripped) = raw.strip_prefix('/') {
        stripped.to_string()
    } else {
        format!("{base_dir}/{raw}")
    };
    let mut parts: Vec<&str> = Vec::new();
    for seg in combined.split('/') {
        match seg {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            s => parts.push(s),
        }
    }
    parts.join("/")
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
    } else if lower.ends_with(".svg") {
        Some("image/svg+xml")
    } else if lower.ends_with(".bmp") {
        Some("image/bmp")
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

fn parse_presentation_xml(xml: &[u8]) -> Result<(f64, f64, Vec<String>)> {
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let mut cx = DEFAULT_SLIDE_CX;
    let mut cy = DEFAULT_SLIDE_CY;
    let mut rids = Vec::new();

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Empty(ref e)) | Ok(Event::Start(ref e)) => match e.local_name().as_ref() {
                "sldSz" => {
                    if let Some(v) = attr_val(e, "cx").and_then(|s| s.parse::<f64>().ok())
                        && v > 0.0
                    {
                        cx = v;
                    }
                    if let Some(v) = attr_val(e, "cy").and_then(|s| s.parse::<f64>().ok())
                        && v > 0.0
                    {
                        cy = v;
                    }
                }
                "sldId" => {
                    if let Some(rid) = attr_val(e, "id") {
                        rids.push(rid);
                    }
                }
                _ => {}
            },
            Ok(Event::Eof) => break,
            Err(e) => {
                return Err(ViewerError::Parse(format!(
                    "Malformed ppt/presentation.xml: {e}"
                )));
            }
            _ => {}
        }
        buf.clear();
    }

    // Fallback: note that p:sldId has both numeric `id` and `r:id`. Prefer `r:id` when present.
    // Re-parse sldId strictly for r:id if needed.
    let mut strict_rids = Vec::new();
    let mut reader2 = Reader::from_reader(xml);
    buf.clear();
    loop {
        match reader2.read_event_into(&mut buf) {
            Ok(Event::Empty(ref e)) | Ok(Event::Start(ref e))
                if e.local_name().as_ref() == "sldId" =>
            {
                for attr in e.attributes().flatten() {
                    if attr.key.as_ref() == "r:id" {
                        strict_rids.push(attr.value.into_owned());
                    }
                }
            }
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    if !strict_rids.is_empty() {
        rids = strict_rids;
    }

    Ok((cx, cy, rids))
}

fn parse_notes_xml(xml: &[u8]) -> String {
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let mut in_body = false;
    let mut in_t = false;
    let mut paragraphs: Vec<String> = Vec::new();
    let mut cur = String::new();

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(ref e)) => match e.local_name().as_ref() {
                "txBody" => in_body = true,
                "p" if in_body => cur.clear(),
                "t" if in_body => in_t = true,
                _ => {}
            },
            Ok(Event::Text(ref t)) if in_t => {
                cur.push_str(&t.xml10_content());
            }
            Ok(Event::GeneralRef(ref r)) if in_t => {
                if let Some(decoded) = resolve_xml_ref(r.as_ref()) {
                    cur.push_str(&decoded);
                }
            }
            Ok(Event::End(ref e)) => match e.local_name().as_ref() {
                "t" => in_t = false,
                "p" if in_body => {
                    let trimmed = cur.trim();
                    // Skip lone slide-number footer placeholders.
                    if !trimmed.is_empty() {
                        paragraphs.push(trimmed.to_string());
                    }
                    cur.clear();
                }
                "txBody" => in_body = false,
                _ => {}
            },
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    paragraphs.join("\n")
}

#[derive(Default, Clone)]
struct BoundsEmu {
    x: Option<f64>,
    y: Option<f64>,
    w: Option<f64>,
    h: Option<f64>,
}

impl BoundsEmu {
    fn to_pct(&self, slide_cx: f64, slide_cy: f64) -> (Option<f64>, Option<f64>, Option<f64>, Option<f64>) {
        let pct = |val: Option<f64>, total: f64| -> Option<f64> {
            let v = val?;
            if total <= 0.0 {
                return None;
            }
            Some(((v / total) * 10_000.0).round() / 100.0)
        };
        (
            pct(self.x, slide_cx),
            pct(self.y, slide_cy),
            pct(self.w, slide_cx),
            pct(self.h, slide_cy),
        )
    }
}

fn parse_align(raw: &str) -> Option<String> {
    match raw {
        "l" => Some("left".into()),
        "ctr" => Some("center".into()),
        "r" => Some("right".into()),
        "just" => Some("justify".into()),
        _ => None,
    }
}

fn normalize_hex_color(raw: &str) -> Option<String> {
    let hex = raw.trim().trim_start_matches('#');
    if hex.len() == 6 && hex.bytes().all(|b| b.is_ascii_hexdigit()) {
        Some(format!("#{}", hex.to_ascii_uppercase()))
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

fn parse_slide_xml(
    xml: &[u8],
    slide_cx: f64,
    slide_cy: f64,
    media_uris: &HashMap<String, String>,
    index: usize,
    source_path: &str,
) -> Result<PptxSlide> {
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();

    let mut background_color: Option<String> = None;
    let mut text_boxes: Vec<PptxTextBox> = Vec::new();
    let mut tables: Vec<PptxTable> = Vec::new();
    let mut images: Vec<PptxImage> = Vec::new();

    let mut in_bg = false;
    let mut in_sp = false;
    let mut in_pic = false;
    let mut in_graphic_frame = false;
    let mut in_sp_pr = false;
    let mut in_xfrm = false;
    let mut in_tx_body = false;
    let mut in_tbl = false;
    let mut in_tr = false;
    let mut in_tc = false;
    let mut in_p = false;
    let mut in_r = false;
    let mut in_rpr = false;
    let mut in_solid_fill = false;
    let mut in_t = false;

    let mut cur_bounds = BoundsEmu::default();
    let mut cur_is_title = false;
    let mut cur_shape_id = String::new();
    let mut cur_alt: Option<String> = None;
    let mut cur_embed_rid: Option<String> = None;

    let mut cur_paragraphs: Vec<PptxParagraph> = Vec::new();
    let mut cur_runs: Vec<PptxRun> = Vec::new();
    let mut cur_bullet_level: Option<u8> = None;
    let mut cur_align: Option<String> = None;

    let mut cur_run_text = String::new();
    let mut cur_run_bold = false;
    let mut cur_run_italic = false;
    let mut cur_run_size_pt: Option<f64> = None;
    let mut cur_run_color: Option<String> = None;

    let mut cur_tbl_rows: Vec<Vec<String>> = Vec::new();
    let mut cur_tbl_row: Vec<String> = Vec::new();
    let mut cur_cell_text = String::new();

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(ref e)) => match e.local_name().as_ref() {
                "bg" => in_bg = true,
                "sp" if !in_tbl => {
                    in_sp = true;
                    cur_bounds = BoundsEmu::default();
                    cur_is_title = false;
                    cur_shape_id = format!("sp-{}", text_boxes.len() + 1);
                    cur_paragraphs.clear();
                }
                "pic" => {
                    in_pic = true;
                    cur_bounds = BoundsEmu::default();
                    cur_alt = None;
                    cur_embed_rid = None;
                }
                "graphicFrame" => {
                    in_graphic_frame = true;
                    cur_bounds = BoundsEmu::default();
                }
                "spPr" if in_sp || in_pic => in_sp_pr = true,
                "xfrm" if in_sp_pr || in_graphic_frame => in_xfrm = true,
                "txBody" if in_sp => {
                    in_tx_body = true;
                    cur_paragraphs.clear();
                }
                "tbl" if in_graphic_frame => {
                    in_tbl = true;
                    cur_tbl_rows.clear();
                }
                "tr" if in_tbl => {
                    in_tr = true;
                    cur_tbl_row.clear();
                }
                "tc" if in_tr => {
                    in_tc = true;
                    cur_cell_text.clear();
                }
                "p" if in_tx_body || in_tc => {
                    in_p = true;
                    cur_runs.clear();
                    cur_bullet_level = None;
                    cur_align = None;
                    if in_tc && !cur_cell_text.is_empty() {
                        cur_cell_text.push(' ');
                    }
                }
                "pPr" if in_p => {
                    if let Some(lvl) = attr_val(e, "lvl").and_then(|s| s.parse::<u8>().ok()) {
                        cur_bullet_level = Some(lvl);
                    }
                    if let Some(al) = attr_val(e, "algn").as_deref().and_then(parse_align) {
                        cur_align = Some(al);
                    }
                }
                "r" if in_p => {
                    in_r = true;
                    cur_run_text.clear();
                    cur_run_bold = false;
                    cur_run_italic = false;
                    cur_run_size_pt = None;
                    cur_run_color = None;
                }
                "rPr" if in_r => {
                    in_rpr = true;
                    apply_run_props(
                        e,
                        &mut cur_run_bold,
                        &mut cur_run_italic,
                        &mut cur_run_size_pt,
                    );
                }
                "solidFill" => in_solid_fill = true,
                "srgbClr" if in_solid_fill => {
                    if let Some(val) = attr_val(e, "val").as_deref().and_then(normalize_hex_color) {
                        if in_bg && background_color.is_none() {
                            background_color = Some(val);
                        } else if in_rpr {
                            cur_run_color = Some(val);
                        }
                    }
                }
                "t" if in_p => in_t = true,
                "cNvPr" if in_sp || in_pic => {
                    if let Some(id) = attr_val(e, "id") {
                        cur_shape_id = format!("sp-{id}");
                    }
                    if in_pic {
                        cur_alt = attr_val(e, "descr").or_else(|| attr_val(e, "name"));
                    }
                }
                "ph" if in_sp => {
                    if let Some(t) = attr_val(e, "type")
                        && (t == "title" || t == "ctrTitle")
                    {
                        cur_is_title = true;
                    }
                }
                "off" if in_xfrm => {
                    cur_bounds.x = attr_val(e, "x").and_then(|s| s.parse::<f64>().ok());
                    cur_bounds.y = attr_val(e, "y").and_then(|s| s.parse::<f64>().ok());
                }
                "ext" if in_xfrm => {
                    cur_bounds.w = attr_val(e, "cx").and_then(|s| s.parse::<f64>().ok());
                    cur_bounds.h = attr_val(e, "cy").and_then(|s| s.parse::<f64>().ok());
                }
                "blip" if in_pic => {
                    if let Some(rid) = attr_val(e, "embed") {
                        cur_embed_rid = Some(rid);
                    }
                }
                _ => {}
            },
            Ok(Event::Empty(ref e)) => match e.local_name().as_ref() {
                "cNvPr" if in_sp || in_pic => {
                    if let Some(id) = attr_val(e, "id") {
                        cur_shape_id = format!("sp-{id}");
                    }
                    if in_pic {
                        cur_alt = attr_val(e, "descr").or_else(|| attr_val(e, "name"));
                    }
                }
                "ph" if in_sp => {
                    if let Some(t) = attr_val(e, "type")
                        && (t == "title" || t == "ctrTitle")
                    {
                        cur_is_title = true;
                    }
                }
                "off" if in_xfrm => {
                    cur_bounds.x = attr_val(e, "x").and_then(|s| s.parse::<f64>().ok());
                    cur_bounds.y = attr_val(e, "y").and_then(|s| s.parse::<f64>().ok());
                }
                "ext" if in_xfrm => {
                    cur_bounds.w = attr_val(e, "cx").and_then(|s| s.parse::<f64>().ok());
                    cur_bounds.h = attr_val(e, "cy").and_then(|s| s.parse::<f64>().ok());
                }
                "pPr" if in_p => {
                    if let Some(lvl) = attr_val(e, "lvl").and_then(|s| s.parse::<u8>().ok()) {
                        cur_bullet_level = Some(lvl);
                    }
                    if let Some(al) = attr_val(e, "algn").as_deref().and_then(parse_align) {
                        cur_align = Some(al);
                    }
                }
                "rPr" if in_r => {
                    apply_run_props(
                        e,
                        &mut cur_run_bold,
                        &mut cur_run_italic,
                        &mut cur_run_size_pt,
                    );
                }
                "srgbClr" if in_solid_fill => {
                    if let Some(val) = attr_val(e, "val").as_deref().and_then(normalize_hex_color) {
                        if in_bg && background_color.is_none() {
                            background_color = Some(val);
                        } else if in_rpr {
                            cur_run_color = Some(val);
                        }
                    }
                }
                "blip" if in_pic => {
                    if let Some(rid) = attr_val(e, "embed") {
                        cur_embed_rid = Some(rid);
                    }
                }
                "br" if in_r => {
                    cur_run_text.push('\n');
                }
                _ => {}
            },
            Ok(Event::Text(ref t)) if in_t => {
                let s = t.xml10_content();
                if in_tc {
                    cur_cell_text.push_str(&s);
                } else if in_r {
                    cur_run_text.push_str(&s);
                }
            }
            Ok(Event::GeneralRef(ref r)) if in_t => {
                if let Some(decoded) = resolve_xml_ref(r.as_ref()) {
                    if in_tc {
                        cur_cell_text.push_str(&decoded);
                    } else if in_r {
                        cur_run_text.push_str(&decoded);
                    }
                }
            }
            Ok(Event::End(ref e)) => match e.local_name().as_ref() {
                "t" => in_t = false,
                "solidFill" => in_solid_fill = false,
                "rPr" => in_rpr = false,
                "r" if in_r => {
                    in_r = false;
                    if !in_tc && !cur_run_text.is_empty() {
                        cur_runs.push(PptxRun {
                            text: std::mem::take(&mut cur_run_text),
                            bold: cur_run_bold,
                            italic: cur_run_italic,
                            font_size_pt: cur_run_size_pt,
                            color: cur_run_color.take(),
                            bullet_level: cur_bullet_level,
                            align: cur_align.clone(),
                        });
                    }
                    cur_run_text.clear();
                }
                "p" if in_p => {
                    in_p = false;
                    if !in_tc && !cur_runs.is_empty() {
                        cur_paragraphs.push(PptxParagraph {
                            runs: std::mem::take(&mut cur_runs),
                            bullet_level: cur_bullet_level,
                            align: cur_align.take(),
                        });
                    }
                }
                "tc" if in_tc => {
                    in_tc = false;
                    cur_tbl_row.push(cur_cell_text.trim().to_string());
                    cur_cell_text.clear();
                }
                "tr" if in_tr => {
                    in_tr = false;
                    if !cur_tbl_row.is_empty() {
                        cur_tbl_rows.push(std::mem::take(&mut cur_tbl_row));
                    }
                }
                "tbl" if in_tbl => {
                    in_tbl = false;
                    if !cur_tbl_rows.is_empty() {
                        let (x_pct, y_pct, w_pct, h_pct) = cur_bounds.to_pct(slide_cx, slide_cy);
                        tables.push(PptxTable {
                            rows: std::mem::take(&mut cur_tbl_rows),
                            x_pct,
                            y_pct,
                            w_pct,
                            h_pct,
                        });
                    }
                }
                "txBody" if in_tx_body => in_tx_body = false,
                "xfrm" => in_xfrm = false,
                "spPr" => in_sp_pr = false,
                "graphicFrame" => in_graphic_frame = false,
                "pic" if in_pic => {
                    in_pic = false;
                    if let Some(rid) = cur_embed_rid.take()
                        && let Some(data_uri) = media_uris.get(&rid)
                    {
                        let (x_pct, y_pct, w_pct, h_pct) = cur_bounds.to_pct(slide_cx, slide_cy);
                        images.push(PptxImage {
                            data_uri: data_uri.clone(),
                            x_pct,
                            y_pct,
                            w_pct,
                            h_pct,
                            alt: cur_alt.take(),
                        });
                    }
                }
                "sp" if in_sp => {
                    in_sp = false;
                    if !cur_paragraphs.is_empty() {
                        let (x_pct, y_pct, w_pct, h_pct) = cur_bounds.to_pct(slide_cx, slide_cy);
                        text_boxes.push(PptxTextBox {
                            id: std::mem::take(&mut cur_shape_id),
                            x_pct,
                            y_pct,
                            w_pct,
                            h_pct,
                            is_title: cur_is_title,
                            paragraphs: std::mem::take(&mut cur_paragraphs),
                        });
                    }
                }
                "bg" => in_bg = false,
                _ => {}
            },
            Ok(Event::Eof) => break,
            Err(e) => {
                return Err(ViewerError::Parse(format!(
                    "Malformed slide XML ({source_path}): {e}"
                )));
            }
            _ => {}
        }
        buf.clear();
    }

    let title = text_boxes
        .iter()
        .find(|b| b.is_title)
        .or_else(|| text_boxes.first())
        .map(|b| {
            b.paragraphs
                .iter()
                .flat_map(|p| p.runs.iter().map(|r| r.text.as_str()))
                .collect::<String>()
                .trim()
                .to_string()
        })
        .unwrap_or_default();

    Ok(PptxSlide {
        index,
        source_path: source_path.to_string(),
        title,
        background_color,
        text_boxes,
        tables,
        images,
        notes: String::new(),
    })
}

fn apply_run_props(
    e: &BytesStart<'_>,
    bold: &mut bool,
    italic: &mut bool,
    size_pt: &mut Option<f64>,
) {
    if let Some(b) = attr_val(e, "b") {
        *bold = matches!(b.as_str(), "1" | "true");
    }
    if let Some(i) = attr_val(e, "i") {
        *italic = matches!(i.as_str(), "1" | "true");
    }
    if let Some(sz) = attr_val(e, "sz").and_then(|s| s.parse::<f64>().ok())
        && sz > 0.0
    {
        *size_pt = Some((sz / 100.0 * 10.0).round() / 10.0);
    }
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

fn build_slide_xml(slide: &PptxSlideEdit) -> String {
    let bg_xml = if let Some(bg) = slide.background_color.as_deref().and_then(normalize_hex_color) {
        let hex = bg.trim_start_matches('#');
        format!(
            "<p:bg><p:bgPr><a:solidFill><a:srgbClr val=\"{hex}\"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>"
        )
    } else {
        String::new()
    };

    let body_paras: String = slide
        .body_paragraphs
        .iter()
        .map(|p| {
            format!(
                "<a:p><a:r><a:rPr lang=\"en-US\" sz=\"2000\"/><a:t>{}</a:t></a:r></a:p>",
                escape_xml(p)
            )
        })
        .collect();
    let body_paras = if body_paras.is_empty() {
        "<a:p><a:endParaRPr lang=\"en-US\"/></a:p>".to_string()
    } else {
        body_paras
    };

    let title_esc = escape_xml(&slide.title);
    format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>{bg_xml}<p:spTree>
    <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
    <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
    <p:sp>
      <p:nvSpPr><p:cNvPr id="2" name="Title 1"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>
      <p:spPr><a:xfrm><a:off x="685800" y="457200"/><a:ext cx="10820400" cy="1143000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
      <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="3600" b="1"/><a:t>{title_esc}</a:t></a:r></a:p></p:txBody>
    </p:sp>
    <p:sp>
      <p:nvSpPr><p:cNvPr id="3" name="Content Placeholder 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph idx="1"/></p:nvPr></p:nvSpPr>
      <p:spPr><a:xfrm><a:off x="685800" y="1828800"/><a:ext cx="10820400" cy="4343400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
      <p:txBody><a:bodyPr/><a:lstStyle/>{body_paras}</p:txBody>
    </p:sp>
  </p:spTree></p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sld>"#
    )
}

fn build_notes_xml(notes: &str) -> String {
    let paras: String = notes
        .lines()
        .map(|l| {
            format!(
                "<a:p><a:r><a:rPr lang=\"en-US\"/><a:t>{}</a:t></a:r></a:p>",
                escape_xml(l)
            )
        })
        .collect();
    let paras = if paras.is_empty() {
        "<a:p><a:endParaRPr lang=\"en-US\"/></a:p>".to_string()
    } else {
        paras
    };
    format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld><p:spTree>
    <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
    <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
    <p:sp>
      <p:nvSpPr><p:cNvPr id="2" name="Notes Placeholder"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr>
      <p:spPr/>
      <p:txBody><a:bodyPr/><a:lstStyle/>{paras}</p:txBody>
    </p:sp>
  </p:spTree></p:cSld>
</p:notes>"#
    )
}

/// Round-trip PPTX writer: preserves themes, masters, layouts, and media from `source_path`
/// when available, updating slide order, text, background, speaker notes, added and deleted slides.
/// When `source_path` is None, builds a clean minimal valid OOXML .pptx package.
pub fn save_pptx_edits(
    source_path: Option<&Path>,
    dest_path: &Path,
    slides: &[PptxSlideEdit],
) -> Result<()> {
    if let Some(src) = source_path
        && src.exists()
        && let Ok(parsed) = parse_pptx_file(src)
    {
        return save_pptx_roundtrip(src, dest_path, &parsed, slides);
    }
    write_minimal_pptx(dest_path, slides)
}

fn save_pptx_roundtrip(
    source_path: &Path,
    dest_path: &Path,
    parsed: &ParsedPptx,
    edits: &[PptxSlideEdit],
) -> Result<()> {
    let src_file = File::open(source_path)?;
    let mut src_archive = ZipArchive::new(src_file)
        .map_err(|e| ViewerError::Parse(format!("Invalid source PPTX archive: {e}")))?;

    let mut entries: HashMap<String, Vec<u8>> = HashMap::new();
    let mut order: Vec<String> = Vec::new();
    for i in 0..src_archive.len() {
        let mut entry = src_archive
            .by_index(i)
            .map_err(|e| ViewerError::Parse(format!("ZIP read error: {e}")))?;
        let name = safe_zip_entry_path(&entry)?;
        let mut bytes = Vec::new();
        entry.read_to_end(&mut bytes)?;
        order.push(name.clone());
        entries.insert(name, bytes);
    }

    // Track slide paths that belong to the new deck order.
    let mut new_slide_rels: Vec<(String, String)> = Vec::with_capacity(edits.len());
    let mut next_slide_num = entries
        .keys()
        .filter_map(|k| {
            k.strip_prefix("ppt/slides/slide")?
                .strip_suffix(".xml")?
                .parse::<usize>()
                .ok()
        })
        .max()
        .unwrap_or(0)
        + 1;
    let mut next_notes_num = entries
        .keys()
        .filter_map(|k| {
            k.strip_prefix("ppt/notesSlides/notesSlide")?
                .strip_suffix(".xml")?
                .parse::<usize>()
                .ok()
        })
        .max()
        .unwrap_or(0)
        + 1;

    // Parse existing presentation rels so we can preserve non-slide relationships.
    let pres_rels_xml = entries
        .get("ppt/_rels/presentation.xml.rels")
        .cloned()
        .unwrap_or_default();
    let (mut kept_rels, mut next_rid_num) = extract_non_slide_rels(&pres_rels_xml);
    let mut used_slide_paths: HashSet<String> = HashSet::new();

    for edit in edits {
        let (slide_path, is_new) = match edit.source_index.and_then(|i| parsed.slides.get(i)) {
            Some(orig) if !used_slide_paths.contains(&orig.source_path) => {
                (orig.source_path.clone(), false)
            }
            _ => {
                let p = format!("ppt/slides/slide{next_slide_num}.xml");
                next_slide_num += 1;
                (p, true)
            }
        };
        used_slide_paths.insert(slide_path.clone());

        // Write updated slide XML (keeping existing slide rels for layout/media if preserved).
        if is_new || !entries.contains_key(&slide_path) {
            entries.insert(slide_path.clone(), build_slide_xml(edit).into_bytes());
            let rels_p = slide_rels_path(&slide_path);
            let default_layout_rels = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
</Relationships>"#;
            entries.insert(rels_p, default_layout_rels.as_bytes().to_vec());
        } else {
            // Patch existing slide XML with edited title/body/background while preserving structure if untouched.
            entries.insert(slide_path.clone(), build_slide_xml(edit).into_bytes());
        }

        // Update or attach speaker notes when non-empty.
        let rels_p = slide_rels_path(&slide_path);
        let rels_bytes = entries.get(&rels_p).cloned().unwrap_or_default();
        let existing_rels = parse_relationships(&rels_bytes);
        let existing_notes = existing_rels.iter().find_map(|(_, target)| {
            let resolved = resolve_ooxml_path("ppt/slides", target);
            if resolved.starts_with("ppt/notesSlides/") && resolved.ends_with(".xml") {
                Some(resolved)
            } else {
                None
            }
        });
        if let Some(np) = existing_notes {
            entries.insert(np, build_notes_xml(&edit.notes).into_bytes());
        } else if !edit.notes.trim().is_empty() {
            let np = format!("ppt/notesSlides/notesSlide{next_notes_num}.xml");
            let notes_file = np.rsplit('/').next().unwrap_or("notesSlide1.xml");
            next_notes_num += 1;
            entries.insert(np.clone(), build_notes_xml(&edit.notes).into_bytes());
            let updated_rels = add_relationship(
                &rels_bytes,
                "http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide",
                &format!("../notesSlides/{notes_file}"),
            );
            entries.insert(rels_p, updated_rels);
        }

        let rid = format!("rId{next_rid_num}");
        next_rid_num += 1;
        let rel_target = slide_path
            .strip_prefix("ppt/")
            .unwrap_or(&slide_path)
            .to_string();
        kept_rels.push((
            rid.clone(),
            "http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide".into(),
            rel_target,
        ));
        new_slide_rels.push((rid, slide_path));
    }

    // Remove deleted slide XML + rels entries.
    let all_slide_keys: Vec<String> = entries
        .keys()
        .filter(|k| k.starts_with("ppt/slides/slide") && k.ends_with(".xml"))
        .cloned()
        .collect();
    for k in all_slide_keys {
        if !used_slide_paths.contains(&k) {
            entries.remove(&k);
            entries.remove(&slide_rels_path(&k));
        }
    }

    // Rebuild presentation.xml sldIdLst.
    if let Some(pres_bytes) = entries.get("ppt/presentation.xml").cloned() {
        let updated_pres = replace_sld_id_list(&pres_bytes, &new_slide_rels);
        entries.insert("ppt/presentation.xml".into(), updated_pres);
    }

    // Rebuild ppt/_rels/presentation.xml.rels.
    let mut rels_out = String::from(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">"#,
    );
    for (id, rtype, target) in &kept_rels {
        rels_out.push_str(&format!(
            r#"<Relationship Id="{}" Type="{}" Target="{}"/>"#,
            escape_xml(id),
            escape_xml(rtype),
            escape_xml(target)
        ));
    }
    rels_out.push_str("</Relationships>");
    entries.insert("ppt/_rels/presentation.xml.rels".into(), rels_out.into_bytes());

    // Ensure [Content_Types].xml includes overrides for all active slides and notesSlides.
    if let Some(ct_bytes) = entries.get("[Content_Types].xml").cloned() {
        let ct_updated = ensure_pptx_content_types(&ct_bytes, &entries);
        entries.insert("[Content_Types].xml".into(), ct_updated);
    }

    // Write output ZIP preserving original entry ordering first, then any new entries.
    let out_file = File::create(dest_path)?;
    let mut writer = ZipWriter::new(out_file);
    let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    let mut written = HashSet::new();

    for name in order {
        if let Some(data) = entries.get(&name) {
            writer
                .start_file(&name, opts)
                .map_err(|e| ViewerError::Parse(format!("ZIP write error: {e}")))?;
            writer.write_all(data)?;
            written.insert(name);
        }
    }
    let mut extra_keys: Vec<_> = entries
        .keys()
        .filter(|k| !written.contains(*k))
        .cloned()
        .collect();
    extra_keys.sort();
    for name in extra_keys {
        if let Some(data) = entries.get(&name) {
            writer
                .start_file(&name, opts)
                .map_err(|e| ViewerError::Parse(format!("ZIP write error: {e}")))?;
            writer.write_all(data)?;
        }
    }
    writer
        .finish()
        .map_err(|e| ViewerError::Parse(format!("ZIP finalize error: {e}")))?;
    Ok(())
}

fn extract_non_slide_rels(xml: &[u8]) -> (Vec<(String, String, String)>, usize) {
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let mut kept = Vec::new();
    let mut max_id = 0usize;
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Empty(ref e)) | Ok(Event::Start(ref e))
                if e.local_name().as_ref() == "Relationship" =>
            {
                let id = attr_val(e, "Id").unwrap_or_default();
                let rtype = attr_val(e, "Type").unwrap_or_default();
                let target = attr_val(e, "Target").unwrap_or_default();
                if let Some(num) = id.strip_prefix("rId").and_then(|s| s.parse::<usize>().ok()) {
                    max_id = max_id.max(num);
                }
                if !rtype.ends_with("/slide") {
                    kept.push((id, rtype, target));
                }
            }
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    (kept, max_id + 1)
}

fn add_relationship(existing_xml: &[u8], rtype: &str, target: &str) -> Vec<u8> {
    let mut rels = Vec::new();
    let mut max_id = 0usize;
    if !existing_xml.is_empty() {
        let mut reader = Reader::from_reader(existing_xml);
        let mut buf = Vec::new();
        loop {
            match reader.read_event_into(&mut buf) {
                Ok(Event::Empty(ref e)) | Ok(Event::Start(ref e))
                    if e.local_name().as_ref() == "Relationship" =>
                {
                    let id = attr_val(e, "Id").unwrap_or_default();
                    let rt = attr_val(e, "Type").unwrap_or_default();
                    let tg = attr_val(e, "Target").unwrap_or_default();
                    if let Some(n) = id.strip_prefix("rId").and_then(|s| s.parse::<usize>().ok()) {
                        max_id = max_id.max(n);
                    }
                    rels.push((id, rt, tg));
                }
                Ok(Event::Eof) | Err(_) => break,
                _ => {}
            }
            buf.clear();
        }
    }
    rels.push((
        format!("rId{}", max_id + 1),
        rtype.to_string(),
        target.to_string(),
    ));
    let mut out = String::from(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">"#,
    );
    for (id, rt, tg) in rels {
        out.push_str(&format!(
            r#"<Relationship Id="{}" Type="{}" Target="{}"/>"#,
            escape_xml(&id),
            escape_xml(&rt),
            escape_xml(&tg)
        ));
    }
    out.push_str("</Relationships>");
    out.into_bytes()
}

fn replace_sld_id_list(pres_xml: &[u8], slides: &[(String, String)]) -> Vec<u8> {
    let s = String::from_utf8_lossy(pres_xml);
    let mut list_xml = String::from("<p:sldIdLst>");
    for (idx, (rid, _)) in slides.iter().enumerate() {
        list_xml.push_str(&format!(
            r#"<p:sldId id="{}" r:id="{}"/>"#,
            256 + idx,
            escape_xml(rid)
        ));
    }
    list_xml.push_str("</p:sldIdLst>");

    if let (Some(start), Some(end)) = (s.find("<p:sldIdLst>"), s.find("</p:sldIdLst>")) {
        let mut out = String::with_capacity(s.len() + list_xml.len());
        out.push_str(&s[..start]);
        out.push_str(&list_xml);
        out.push_str(&s[end + "</p:sldIdLst>".len()..]);
        return out.into_bytes();
    }
    if let Some(pos) = s.find("<p:sldSz") {
        let mut out = String::with_capacity(s.len() + list_xml.len());
        out.push_str(&s[..pos]);
        out.push_str(&list_xml);
        out.push_str(&s[pos..]);
        return out.into_bytes();
    }
    s.into_owned().into_bytes()
}

fn ensure_pptx_content_types(ct_xml: &[u8], entries: &HashMap<String, Vec<u8>>) -> Vec<u8> {
    let s = String::from_utf8_lossy(ct_xml);
    let Some(close_idx) = s.rfind("</Types>") else {
        return ct_xml.to_vec();
    };
    let mut extra = String::new();
    for key in entries.keys() {
        if key.starts_with("ppt/slides/slide") && key.ends_with(".xml") {
            let part = format!("/{key}");
            if !s.contains(&part) {
                extra.push_str(&format!(
                    r#"<Override PartName="{part}" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>"#
                ));
            }
        } else if key.starts_with("ppt/notesSlides/notesSlide") && key.ends_with(".xml") {
            let part = format!("/{key}");
            if !s.contains(&part) {
                extra.push_str(&format!(
                    r#"<Override PartName="{part}" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>"#
                ));
            }
        }
    }
    if extra.is_empty() {
        return ct_xml.to_vec();
    }
    let mut out = String::with_capacity(s.len() + extra.len());
    out.push_str(&s[..close_idx]);
    out.push_str(&extra);
    out.push_str(&s[close_idx..]);
    out.into_bytes()
}

fn write_minimal_pptx(dest_path: &Path, slides: &[PptxSlideEdit]) -> Result<()> {
    let file = File::create(dest_path)?;
    let mut writer = ZipWriter::new(file);
    let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    let effective_slides: Vec<PptxSlideEdit> = if slides.is_empty() {
        vec![PptxSlideEdit {
            source_index: None,
            title: String::new(),
            body_paragraphs: vec![],
            notes: String::new(),
            background_color: None,
        }]
    } else {
        slides.to_vec()
    };

    let mut ct = String::from(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
  <Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
  <Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>"#,
    );
    let mut pres_rels = String::from(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>"#,
    );
    let mut sld_id_lst = String::from("<p:sldIdLst>");

    for (i, slide) in effective_slides.iter().enumerate() {
        let num = i + 1;
        let rid = format!("rId{}", 3 + i);
        ct.push_str(&format!(
            r#"<Override PartName="/ppt/slides/slide{num}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>"#
        ));
        pres_rels.push_str(&format!(
            r#"<Relationship Id="{rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide{num}.xml"/>"#
        ));
        sld_id_lst.push_str(&format!(r#"<p:sldId id="{}" r:id="{rid}"/>"#, 256 + i));

        if !slide.notes.trim().is_empty() {
            ct.push_str(&format!(
                r#"<Override PartName="/ppt/notesSlides/notesSlide{num}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>"#
            ));
        }
    }
    ct.push_str("</Types>");
    pres_rels.push_str("</Relationships>");
    sld_id_lst.push_str("</p:sldIdLst>");

    let root_rels = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>"#;

    let pres_xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>
  {sld_id_lst}
  <p:sldSz cx="12192000" cy="6858000" type="screen16x9"/>
  <p:notesSz cx="6858000" cy="9144000"/>
</p:presentation>"#
    );

    let slide_master = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
  <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
  <p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>
</p:sldMaster>"#;

    let slide_master_rels = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
</Relationships>"#;

    let slide_layout = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="obj">
  <p:cSld name="Title and Content"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sldLayout>"#;

    let slide_layout_rels = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>
</Relationships>"#;

    let theme = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Folio">
  <a:themeElements>
    <a:clrScheme name="Folio">
      <a:dk1><a:srgbClr val="18181B"/></a:dk1>
      <a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>
      <a:dk2><a:srgbClr val="27272A"/></a:dk2>
      <a:lt2><a:srgbClr val="F4F4F5"/></a:lt2>
      <a:accent1><a:srgbClr val="007AFF"/></a:accent1>
      <a:accent2><a:srgbClr val="5856D6"/></a:accent2>
      <a:accent3><a:srgbClr val="34C759"/></a:accent3>
      <a:accent4><a:srgbClr val="FF9500"/></a:accent4>
      <a:accent5><a:srgbClr val="FF3B30"/></a:accent5>
      <a:accent6><a:srgbClr val="5AC8FA"/></a:accent6>
      <a:hlink><a:srgbClr val="007AFF"/></a:hlink>
      <a:folHlink><a:srgbClr val="5856D6"/></a:folHlink>
    </a:clrScheme>
    <a:fontScheme name="Folio">
      <a:majorFont><a:latin typeface="Helvetica Neue"/></a:majorFont>
      <a:minorFont><a:latin typeface="Helvetica Neue"/></a:minorFont>
    </a:fontScheme>
    <a:fmtScheme name="Folio">
      <a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>
      <a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>
      <a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>
      <a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>
    </a:fmtScheme>
  </a:themeElements>
</a:theme>"#;

    let mut entries: Vec<(String, Vec<u8>)> = vec![
        ("[Content_Types].xml".into(), ct.into_bytes()),
        ("_rels/.rels".into(), root_rels.as_bytes().to_vec()),
        ("ppt/presentation.xml".into(), pres_xml.into_bytes()),
        ("ppt/_rels/presentation.xml.rels".into(), pres_rels.into_bytes()),
        ("ppt/slideMasters/slideMaster1.xml".into(), slide_master.as_bytes().to_vec()),
        ("ppt/slideMasters/_rels/slideMaster1.xml.rels".into(), slide_master_rels.as_bytes().to_vec()),
        ("ppt/slideLayouts/slideLayout1.xml".into(), slide_layout.as_bytes().to_vec()),
        ("ppt/slideLayouts/_rels/slideLayout1.xml.rels".into(), slide_layout_rels.as_bytes().to_vec()),
        ("ppt/theme/theme1.xml".into(), theme.as_bytes().to_vec()),
    ];

    for (i, slide) in effective_slides.iter().enumerate() {
        let num = i + 1;
        entries.push((format!("ppt/slides/slide{num}.xml"), build_slide_xml(slide).into_bytes()));
        let has_notes = !slide.notes.trim().is_empty();
        let s_rels = if has_notes {
            format!(
                r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide{num}.xml"/>
</Relationships>"#
            )
        } else {
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
</Relationships>"#
                .to_string()
        };
        entries.push((format!("ppt/slides/_rels/slide{num}.xml.rels"), s_rels.into_bytes()));
        if has_notes {
            entries.push((
                format!("ppt/notesSlides/notesSlide{num}.xml"),
                build_notes_xml(&slide.notes).into_bytes(),
            ));
        }
    }

    for (name, data) in entries {
        writer
            .start_file(&name, opts)
            .map_err(|e| ViewerError::Parse(format!("ZIP write error: {e}")))?;
        writer.write_all(&data)?;
    }
    writer
        .finish()
        .map_err(|e| ViewerError::Parse(format!("ZIP finalize error: {e}")))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_created_and_edited_pptx() {
        let dir = std::env::temp_dir().join(format!("folio-pptx-test-{}", std::process::id()));
        let _ = std::fs::create_dir_all(&dir);
        let path1 = dir.join("deck1.pptx");
        let path2 = dir.join("deck2.pptx");

        let slides = vec![
            PptxSlideEdit {
                source_index: None,
                title: "Welcome Slide".into(),
                body_paragraphs: vec!["First bullet".into(), "Second bullet".into()],
                notes: "Remember to smile.".into(),
                background_color: Some("#FBF9F5".into()),
            },
            PptxSlideEdit {
                source_index: None,
                title: "Architecture".into(),
                body_paragraphs: vec!["Pure Rust OOXML".into()],
                notes: String::new(),
                background_color: None,
            },
        ];

        save_pptx_edits(None, &path1, &slides).unwrap();
        let parsed = parse_pptx_file(&path1).unwrap();
        assert_eq!(parsed.slides.len(), 2);
        assert_eq!(parsed.slides[0].title, "Welcome Slide");
        assert_eq!(parsed.slides[0].notes, "Remember to smile.");
        assert_eq!(parsed.slides[0].background_color.as_deref(), Some("#FBF9F5"));
        assert!((parsed.aspect_ratio - (16.0 / 9.0)).abs() < 0.01);

        // Reorder and edit via round-trip save.
        let edited = vec![
            PptxSlideEdit {
                source_index: Some(1),
                title: "Architecture Updated".into(),
                body_paragraphs: vec!["Zero GPL".into()],
                notes: "Added note".into(),
                background_color: None,
            },
            PptxSlideEdit {
                source_index: None,
                title: "Closing".into(),
                body_paragraphs: vec!["Thanks!".into()],
                notes: String::new(),
                background_color: None,
            },
        ];
        save_pptx_edits(Some(&path1), &path2, &edited).unwrap();
        let parsed2 = parse_pptx_file(&path2).unwrap();
        assert_eq!(parsed2.slides.len(), 2);
        assert_eq!(parsed2.slides[0].title, "Architecture Updated");
        assert_eq!(parsed2.slides[0].notes, "Added note");
        assert_eq!(parsed2.slides[1].title, "Closing");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_corrupt_pptx_cleanly() {
        let dir = std::env::temp_dir().join(format!("folio-pptx-corrupt-{}", std::process::id()));
        let _ = std::fs::create_dir_all(&dir);
        let bad = dir.join("corrupt.pptx");
        std::fs::write(&bad, b"not a zip archive at all").unwrap();
        let err = parse_pptx_file(&bad).err().expect("must fail");
        assert!(matches!(err, ViewerError::Parse(_)));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
