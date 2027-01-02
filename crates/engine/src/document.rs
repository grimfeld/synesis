//! Parsing one markdown file: frontmatter, type, aliases, wikilinks, tags and
//! Scripture references. Obsidian conventions throughout (ADR 0003).

use crate::parser::{self, Detected};
use once_cell::sync::Lazy;
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum DocType {
    #[default]
    Note,
    Clipping,
    Composition,
    Source,
    Book,
    Chapter,
    Verse,
    Place,
    Character,
    Concept,
    Event,
    Journey,
    Translation,
    Artifact,
    Dashboard,
    Other,
}

impl DocType {
    pub const ALL: [DocType; 15] = [
        DocType::Note,
        DocType::Clipping,
        DocType::Composition,
        DocType::Source,
        DocType::Book,
        DocType::Chapter,
        DocType::Verse,
        DocType::Place,
        DocType::Character,
        DocType::Concept,
        DocType::Event,
        DocType::Journey,
        DocType::Translation,
        DocType::Artifact,
        DocType::Dashboard,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            DocType::Note => "note",
            DocType::Clipping => "clipping",
            DocType::Composition => "composition",
            DocType::Source => "source",
            DocType::Book => "book",
            DocType::Chapter => "chapter",
            DocType::Verse => "verse",
            DocType::Place => "place",
            DocType::Character => "character",
            DocType::Concept => "concept",
            DocType::Event => "event",
            DocType::Journey => "journey",
            DocType::Translation => "translation",
            DocType::Artifact => "artifact",
            DocType::Dashboard => "dashboard",
            DocType::Other => "other",
        }
    }

    pub fn parse(s: &str) -> Option<DocType> {
        Some(match s.trim().to_ascii_lowercase().as_str() {
            "note" => DocType::Note,
            "clipping" => DocType::Clipping,
            "composition" => DocType::Composition,
            "source" => DocType::Source,
            "book" => DocType::Book,
            "chapter" => DocType::Chapter,
            "verse" => DocType::Verse,
            "place" => DocType::Place,
            "character" => DocType::Character,
            "concept" => DocType::Concept,
            "event" => DocType::Event,
            "journey" => DocType::Journey,
            "translation" => DocType::Translation,
            "artifact" => DocType::Artifact,
            "dashboard" => DocType::Dashboard,
            _ => return None,
        })
    }

    /// Default folder for new documents of this type (plan §4).
    pub fn default_folder(self) -> &'static str {
        match self {
            DocType::Note => "Notes",
            DocType::Clipping => "Clippings",
            DocType::Composition => "Compositions",
            DocType::Source => "Sources",
            DocType::Book | DocType::Chapter | DocType::Verse => "Scripture",
            DocType::Place => "Places",
            DocType::Character => "Characters",
            DocType::Concept => "Concepts",
            DocType::Event => "Events",
            DocType::Journey => "Journeys",
            DocType::Translation => "Translations",
            DocType::Artifact => "Artifacts",
            DocType::Dashboard => "Dashboards",
            DocType::Other => "",
        }
    }

    fn from_folder(folder: &str) -> Option<DocType> {
        Some(match folder {
            "Notes" => DocType::Note,
            "Clippings" => DocType::Clipping,
            "Compositions" => DocType::Composition,
            "Sources" => DocType::Source,
            "Places" => DocType::Place,
            "Characters" => DocType::Character,
            "Concepts" => DocType::Concept,
            "Events" => DocType::Event,
            "Journeys" => DocType::Journey,
            "Translations" => DocType::Translation,
            "Artifacts" => DocType::Artifact,
            "Dashboards" => DocType::Dashboard,
            _ => return None,
        })
    }

    pub fn is_scripture(self) -> bool {
        matches!(self, DocType::Book | DocType::Chapter | DocType::Verse)
    }

    pub fn is_subject(self) -> bool {
        self.is_scripture()
            || matches!(
                self,
                DocType::Place
                    | DocType::Character
                    | DocType::Concept
                    | DocType::Event
                    | DocType::Journey
                    | DocType::Translation
                    | DocType::Artifact
            )
    }

    /// Whether this type's name may be matched in prose: the Topical Subjects
    /// and Sources (ADR 0011).
    ///
    /// One rule read in two directions. These are the documents that gather
    /// Unlinked mentions on their Hub, and exactly the documents that can turn
    /// up as a Linkable while writing. Scripture is absent on purpose: a
    /// Passage is already a Mention, and the Book "John" shares its name with
    /// a Character.
    pub fn is_linkable_target(self) -> bool {
        self.is_subject() && !self.is_scripture() || self == DocType::Source
    }

    /// Whether the page's body is the point, so it opens in the editor: a
    /// Note, a Clipping or a Composition (CONTEXT.md, "Writing").
    pub fn is_writing(self) -> bool {
        matches!(
            self,
            DocType::Note | DocType::Clipping | DocType::Composition
        )
    }

    /// Whether the page gathers what points at it, so it opens as a view: a
    /// Source or any Subject (CONTEXT.md, "Hub").
    pub fn is_hub(self) -> bool {
        self.is_subject() || self == DocType::Source
    }

    /// Whether the user can make one.
    ///
    /// Scripture is absent: a Book, Chapter or Verse page comes into being the
    /// first time it is Mentioned, never from the New dialog (ADR 0003). A
    /// Dashboard is made too, though it is neither a Writing nor a Hub.
    pub fn is_creatable(self) -> bool {
        self.is_writing() || self.is_linkable_target() || self == DocType::Dashboard
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Link {
    /// Raw target as written, e.g. "Paul", "Notes/Foo", "John 3:16".
    pub target: String,
    pub alias: Option<String>,
    pub embed: bool,
    pub start: usize,
    pub end: usize,
    /// Frontmatter key this link was found under, if any (e.g. "source", "parent").
    pub property: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TagRef {
    pub name: String,
    pub start: usize,
    pub end: usize,
    pub in_frontmatter: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ParsedDoc {
    pub id: Option<String>,
    pub doc_type: DocType,
    pub title: String,
    pub aliases: Vec<String>,
    pub frontmatter: Map<String, Value>,
    /// Byte offset where the body starts (after the frontmatter block).
    pub body_offset: usize,
    pub links: Vec<Link>,
    pub tags: Vec<TagRef>,
    pub references: Vec<Detected>,
}

static WIKILINK_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(!?)\[\[([^\[\]\|#]+?)(?:#[^\[\]\|]*)?(?:\|([^\[\]]*))?\]\]").unwrap()
});
static TAG_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"(?:^|[^\p{L}\p{N}_/#&])#([\p{L}\p{N}_/\-]+)").unwrap());
static SKIP_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(&format!(
        r"(?s)```.*?(?:```|\z)|`[^`\n]*`|https?://[^\s)>\]]+|{}",
        crate::attachments::PICTURE_SYNTAX
    ))
    .unwrap()
});
/// A top-level front-matter key: any plain YAML key at the margin, up to its
/// first `:` (spaces and any letters kept, trailing blanks dropped), as a
/// Property name is the user's own words (ADR 0026). A line that opens with a
/// YAML indicator is no plain key: `- ` and `? ` items, `#` comments, quoted
/// or flow keys, anchors, tags and block scalars.
static FM_KEY_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r#"(?m)^((?:[^\s#:\-?"'\[\]{},&*!|>%@`]|[\-?][^\s:])[^:\r\n]*?)[ \t]*:"#).unwrap()
});

/// Split a file into its YAML frontmatter (raw) and the byte offset of the body.
pub fn split_frontmatter(text: &str) -> (Option<&str>, usize) {
    let t = text.strip_prefix('\u{feff}').unwrap_or(text);
    let bom = text.len() - t.len();
    if !(t.starts_with("---\n") || t.starts_with("---\r\n")) {
        return (None, 0);
    }
    let first_nl = t.find('\n').unwrap();
    let rest = &t[first_nl + 1..];
    // The closing fence is a line that is exactly "---" (or "...").
    let mut offset = 0;
    for line in rest.split_inclusive('\n') {
        let trimmed = line.trim_end_matches(['\r', '\n']);
        if trimmed == "---" || trimmed == "..." {
            let yaml_end = first_nl + 1 + offset;
            let body_start = yaml_end + line.len();
            return (Some(&t[first_nl + 1..yaml_end]), bom + body_start);
        }
        offset += line.len();
    }
    (None, 0)
}

fn yaml_to_json(v: serde_yaml::Value) -> Value {
    match v {
        serde_yaml::Value::Null => Value::Null,
        serde_yaml::Value::Bool(b) => Value::Bool(b),
        serde_yaml::Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                Value::from(i)
            } else if let Some(f) = n.as_f64() {
                Value::from(f)
            } else {
                Value::Null
            }
        }
        serde_yaml::Value::String(s) => Value::String(s),
        serde_yaml::Value::Sequence(seq) => {
            Value::Array(seq.into_iter().map(yaml_to_json).collect())
        }
        serde_yaml::Value::Mapping(m) => Value::Object(
            m.into_iter()
                .map(|(k, v)| {
                    let key = match k {
                        serde_yaml::Value::String(s) => s,
                        other => serde_yaml::to_string(&other)
                            .unwrap_or_default()
                            .trim()
                            .to_string(),
                    };
                    (key, yaml_to_json(v))
                })
                .collect(),
        ),
        serde_yaml::Value::Tagged(t) => yaml_to_json(t.value),
    }
}

/// Whether `with_frontmatter_fields` can add `key` without breaking or
/// duplicating anything: there is no frontmatter yet, or it parses as YAML
/// (empty, or a mapping) and does not already hold `key`.
pub fn can_add_field(text: &str, key: &str) -> bool {
    match split_frontmatter(text).0 {
        None => true,
        Some(yaml) => match serde_yaml::from_str::<serde_yaml::Value>(yaml) {
            Ok(serde_yaml::Value::Null) => true,
            Ok(serde_yaml::Value::Mapping(m)) => !m.contains_key(key),
            _ => false,
        },
    }
}

pub fn parse_frontmatter(yaml: &str) -> Map<String, Value> {
    match serde_yaml::from_str::<serde_yaml::Value>(yaml) {
        Ok(v) => match yaml_to_json(v) {
            Value::Object(m) => m,
            _ => Map::new(),
        },
        Err(_) => Map::new(),
    }
}

fn id_in(frontmatter: &Map<String, Value>) -> Option<String> {
    let id = match frontmatter.get("id")? {
        Value::String(s) => s.clone(),
        Value::Number(n) => n.to_string(),
        _ => return None,
    };
    // An empty id would also make every such file the same document.
    is_usable_id(&id).then_some(id)
}

/// The id a file gives itself, as [`parse`] reads it, without parsing the rest.
pub fn id_of(text: &str) -> Option<String> {
    id_in(&parse_frontmatter(split_frontmatter(text).0?))
}

/// Whether an `id` can name the files that hold a document's history: no path,
/// no Windows drive (`c:x`), nothing no disk takes. The length leaves room for
/// what is added to it. Anything else is let through: other tools write ids of
/// their own (`2024-01-01T10:00`), and a document whose id is no longer used is
/// cut off from its history.
///
/// So an id can still hold what Windows takes in no file name (`?`, `*`, `:`).
/// There its document is listed without a saved history, and Pairing sends its
/// snapshot nowhere (`p2p::Node::safe`).
pub fn is_usable_id(id: &str) -> bool {
    let b = id.as_bytes();
    let drive = b.len() > 1 && b[0].is_ascii_alphabetic() && b[1] == b':';
    !id.trim().is_empty()
        && b.len() <= 200
        && !drive
        && !id.chars().any(|c| c == '/' || c == '\\' || c.is_control())
}

pub(crate) fn string_list(v: Option<&Value>) -> Vec<String> {
    match v {
        Some(Value::String(s)) => vec![s.trim().to_string()],
        Some(Value::Array(a)) => a
            .iter()
            .filter_map(|x| match x {
                Value::String(s) => Some(s.trim().to_string()),
                Value::Number(n) => Some(n.to_string()),
                _ => None,
            })
            .collect(),
        _ => vec![],
    }
}

/// Title from a vault-relative path: the file stem.
pub fn title_from_path(path: &str) -> String {
    let name = path.rsplit('/').next().unwrap_or(path);
    name.strip_suffix(".md").unwrap_or(name).to_string()
}

/// A title as shown in the app: the first letter capitalised, the rest as written.
/// File names are lowercase; this recovers a presentable title from a stem.
pub fn display_title(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut done = false;
    for c in s.chars() {
        if !done && c.is_alphabetic() {
            out.extend(c.to_uppercase());
            done = true;
        } else {
            out.push(c);
        }
    }
    out
}

/// Set (or remove, with `None`) one scalar property in the frontmatter. Every
/// other line and the body stay byte-for-byte untouched.
pub fn set_frontmatter_field(text: &str, key: &str, value: Option<&str>) -> String {
    set_frontmatter_yaml(text, key, value.map(yaml_str).as_deref())
}

/// [`set_frontmatter_field`] with the value already written as YAML (a
/// number stays a number).
pub fn set_frontmatter_yaml(text: &str, key: &str, value: Option<&str>) -> String {
    let rendered = value.map(|v| format!("{key}: {v}"));
    set_frontmatter_lines(text, key, rendered.as_deref())
}

/// The lines a key takes in the frontmatter, its continuation lines (a block
/// list, a nested map) included, as written. `None` when it has none.
pub fn frontmatter_lines(text: &str, key: &str) -> Option<String> {
    let yaml = split_frontmatter(text).0?;
    let lines: Vec<&str> = yaml.lines().collect();
    let i = lines.iter().position(|l| key_line(key).is_match(l))?;
    Some(lines[i..block_end(i, &lines)].join("\n"))
}

fn key_line(key: &str) -> Regex {
    Regex::new(&format!(r"^{}\s*:", regex::escape(key))).unwrap()
}

/// Where the lines of the key on line `i` end: continuation lines (block
/// lists, nested maps) belong to the key above them, and so does every line
/// up to the one closing a bracket list or map the key's value opens, even
/// at the start of a line (`]`).
fn block_end(i: usize, lines: &[&str]) -> usize {
    let mut e = i + 1;
    let value = lines[i].split_once(':').map_or("", |(_, v)| v).trim_start();
    if value.starts_with(['[', '{']) {
        let mut depth = Brackets::default();
        let closed = (i..lines.len()).find(|&l| {
            depth.read(if l == i { value } else { lines[l] });
            depth.closed()
        });
        // A bracket never closed is left to the rule below.
        if let Some(c) = closed {
            e = c + 1;
        }
    }
    let carries_on = |l: &str| l.starts_with(' ') || l.starts_with("- ") || l.trim_end() == "-";
    loop {
        while e < lines.len() && carries_on(lines[e]) {
            e += 1;
        }
        // A blank line or a comment does not end a value that goes on after
        // it; one before the next key belongs to neither.
        let next = lines[e..]
            .iter()
            .position(|l| !l.trim().is_empty() && !l.starts_with('#'));
        match next {
            Some(n) if n > 0 && carries_on(lines[e + n]) => e += n,
            _ => return e,
        }
    }
}

/// How deep in brackets a flow value is, read line by line; brackets in
/// quoted strings do not count. As YAML reads it, a quote opens a quoted item
/// only at the start of an item (after `[`, `{`, a comma or a map's `: `,
/// spaces and line breaks allowed); anywhere else, as in `[Jacob's Well]`, an
/// apostrophe or a quote mark is an ordinary character.
#[derive(Default)]
struct Brackets {
    depth: usize,
    quote: Option<char>,
    item_start: bool,
}

impl Brackets {
    fn read(&mut self, line: &str) {
        let mut chars = line.chars().peekable();
        let mut after_space = true;
        while let Some(c) = chars.next() {
            let space_before = std::mem::replace(&mut after_space, c.is_whitespace());
            let item_start = std::mem::replace(&mut self.item_start, false);
            match (self.quote, c) {
                (Some('"'), '\\') => {
                    chars.next();
                }
                (Some(q), c) if c == q => {
                    // `''` inside single quotes is one quote.
                    if q == '\'' && chars.peek() == Some(&'\'') {
                        chars.next();
                    } else {
                        self.quote = None;
                    }
                }
                (Some(_), _) => {}
                (None, '"' | '\'') if item_start => self.quote = Some(c),
                (None, '[' | '{') => {
                    self.depth += 1;
                    self.item_start = true;
                }
                (None, ']' | '}') => self.depth = self.depth.saturating_sub(1),
                (None, ',') => self.item_start = true,
                (None, ':') if chars.peek().is_none_or(|n| n.is_whitespace()) => {
                    self.item_start = true
                }
                (None, c) if c.is_whitespace() => self.item_start = item_start,
                // A comment, which `#` only opens after a space.
                (None, '#') if space_before => break,
                _ => {}
            }
        }
    }

    fn closed(&self) -> bool {
        self.depth == 0 && self.quote.is_none()
    }
}

/// Replace the lines of one key in the frontmatter with `lines`, already
/// rendered (`key: value`, a block list under it), or remove them with
/// `None`. A missing key is added at the end. Every other line and the body
/// stay byte-for-byte untouched.
pub fn set_frontmatter_lines(text: &str, key: &str, rendered: Option<&str>) -> String {
    let (yaml, body_offset) = split_frontmatter(text);
    let Some(yaml) = yaml else {
        return match rendered {
            Some(r) => {
                let value = r
                    .strip_prefix(key)
                    .and_then(|r| r.trim_start().strip_prefix(':'))
                    .unwrap_or(r)
                    .trim_start();
                with_frontmatter_fields(text, &[(key, value)])
            }
            None => text.to_string(),
        };
    };
    let re = key_line(key);
    let mut lines: Vec<&str> = yaml.lines().collect();
    let idx = lines.iter().position(|l| re.is_match(l));
    match (idx, rendered) {
        (Some(i), Some(r)) => {
            let e = block_end(i, &lines);
            lines.splice(i..e, r.lines());
        }
        (Some(i), None) => {
            let e = block_end(i, &lines);
            lines.drain(i..e);
        }
        (None, Some(r)) => lines.extend(r.lines()),
        (None, None) => return text.to_string(),
    }
    let bom = if text.starts_with('\u{feff}') {
        "\u{feff}"
    } else {
        ""
    };
    let nl = if yaml.contains("\r\n") { "\r\n" } else { "\n" };
    format!(
        "{bom}---{nl}{}{nl}---{nl}{}",
        lines.join(nl),
        &text[body_offset..]
    )
}

/// Byte ranges that no match may touch: code fences, inline code and URLs.
pub fn zones(text: &str) -> Vec<(usize, usize)> {
    SKIP_RE
        .find_iter(text)
        .map(|m| (m.start(), m.end()))
        .collect()
}

/// Whether `start..end` overlaps any of `zones`.
pub fn in_zone(zones: &[(usize, usize)], start: usize, end: usize) -> bool {
    zones.iter().any(|&(a, b)| start < b && end > a)
}

/// `(level, text)` when `line` is an ATX heading, the one rule every part of
/// the engine uses (CommonMark): up to three spaces of indent, one to six `#`,
/// then a space, a tab or the end of the line. `#tag` is a Tag, and four
/// spaces of indent make an indented code block, so neither is a heading.
/// `text` is what follows the hashes, trimmed.
pub fn atx_heading(line: &str) -> Option<(usize, &str)> {
    let indent = line.len() - line.trim_start_matches(' ').len();
    if indent > 3 {
        return None;
    }
    let t = &line[indent..];
    let level = t.len() - t.trim_start_matches('#').len();
    if !(1..=6).contains(&level) {
        return None;
    }
    let rest = &t[level..];
    match rest.chars().next() {
        None | Some(' ' | '\t' | '\n' | '\r') => Some((level, rest.trim())),
        Some(_) => None,
    }
}

/// One ATX heading line of a body: `start..end` covers the whole line,
/// newline included.
#[derive(Debug, Clone, PartialEq)]
pub struct HeadingLine<'a> {
    pub start: usize,
    pub end: usize,
    pub level: usize,
    pub text: &'a str,
}

/// Every ATX heading line of `body` that does not start inside one of
/// `zones` (code), in order.
pub fn headings<'a>(body: &'a str, zones: &[(usize, usize)]) -> Vec<HeadingLine<'a>> {
    let mut out = Vec::new();
    let mut at = 0;
    for line in body.split_inclusive('\n') {
        if let Some((level, text)) = atx_heading(line) {
            if !in_zone(zones, at, at + 1) {
                out.push(HeadingLine {
                    start: at,
                    end: at + line.len(),
                    level,
                    text,
                });
            }
        }
        at += line.len();
    }
    out
}

/// The Sections of one Writing, for saying which one an offset falls in
/// (PLAN §35.2). Built once per document from the stored file text and its
/// body offset, then asked once per Mention.
#[derive(Debug, Clone, Default)]
pub struct Sections {
    body_offset: usize,
    /// `(start in the body, level, text)` of each heading, in order.
    heads: Vec<(usize, usize, String)>,
}

impl Sections {
    /// The Sections of `text` (the whole file), whose body starts at
    /// `body_offset`. Headings come from the one ATX rule, so a heading in a
    /// code fence or a `#tag` line is not a Section; nor is the Writing's
    /// title heading, the only `#` heading when it opens the body (nothing
    /// but blank lines before it). Pass `0` for a text that
    /// is already the body.
    pub fn new(text: &str, body_offset: usize) -> Self {
        let body_offset = body_offset.min(text.len());
        let body = &text[body_offset..];
        let mut heads: Vec<(usize, usize, String)> = headings(body, &zones(body))
            .into_iter()
            .map(|h| (h.start, h.level, h.text.to_string()))
            .collect();
        // A lone `# Title` opening the body names the Writing, as most Notes
        // begin: it is no Section, or every label would start with it.
        let lone_title = heads
            .first()
            .is_some_and(|&(start, level, _)| level == 1 && body[..start].trim().is_empty())
            && heads.iter().filter(|h| h.1 == 1).count() == 1;
        if lone_title {
            heads.remove(0);
        }
        Sections { body_offset, heads }
    }

    /// The heading path (outermost first) of the deepest heading whose
    /// Section holds the file offset `at`: a Section runs to the next heading
    /// of the same or a higher level. Empty above the first heading (and in
    /// the front matter): that text belongs to the whole Writing.
    pub fn at(&self, at: usize) -> Vec<String> {
        let Some(at) = at.checked_sub(self.body_offset) else {
            return Vec::new();
        };
        let mut path: Vec<(usize, &str)> = Vec::new();
        for (start, level, text) in &self.heads {
            if *start > at {
                break;
            }
            while path.last().is_some_and(|&(l, _)| l >= *level) {
                path.pop();
            }
            path.push((*level, text));
        }
        path.into_iter().map(|(_, t)| t.to_string()).collect()
    }
}

/// Parse one document. `path` is vault-relative with forward slashes.
pub fn parse(path: &str, text: &str) -> ParsedDoc {
    let (yaml, body_offset) = split_frontmatter(text);
    let frontmatter = yaml.map(parse_frontmatter).unwrap_or_default();
    // Display title: an explicit `title` property, else the (lowercase) file stem capitalised.
    let title = frontmatter
        .get("title")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| display_title(&title_from_path(path)));
    let id = id_in(&frontmatter);
    let folder = path
        .split('/')
        .next()
        .filter(|_| path.contains('/'))
        .unwrap_or("");
    let doc_type = frontmatter
        .get("type")
        .and_then(Value::as_str)
        .and_then(DocType::parse)
        .or_else(|| DocType::from_folder(folder))
        .unwrap_or(DocType::Note);
    let mut aliases = string_list(frontmatter.get("aliases"));
    aliases.extend(string_list(frontmatter.get("alias")));

    let mut links = Vec::new();
    let mut tags = Vec::new();

    // Links and tags declared in frontmatter properties.
    if let Some(yaml) = yaml {
        let yaml_start = text.len() - text.trim_start_matches('\u{feff}').len() + 4; // after "---\n"
                                                                                     // Map each byte of yaml to the property key it belongs to.
        let mut keys: Vec<(usize, String)> = FM_KEY_RE
            .captures_iter(yaml)
            .map(|c| (c.get(1).unwrap().start(), c[1].to_string()))
            .collect();
        keys.sort();
        let key_at = |pos: usize| {
            keys.iter()
                .rev()
                .find(|(s, _)| *s <= pos)
                .map(|(_, k)| k.clone())
        };
        for caps in WIKILINK_RE.captures_iter(yaml) {
            let m = caps.get(0).unwrap();
            links.push(Link {
                target: caps[2].trim().to_string(),
                alias: caps.get(3).map(|a| a.as_str().trim().to_string()),
                embed: false,
                start: yaml_start + m.start(),
                end: yaml_start + m.end(),
                property: key_at(m.start()),
            });
        }
        for t in string_list(frontmatter.get("tags"))
            .into_iter()
            .chain(string_list(frontmatter.get("tag")))
        {
            let name = t.trim_start_matches('#').to_string();
            if !name.is_empty() {
                tags.push(TagRef {
                    name,
                    start: 0,
                    end: 0,
                    in_frontmatter: true,
                });
            }
        }
    }

    let body = &text[body_offset..];
    let z = zones(body);
    for caps in WIKILINK_RE.captures_iter(body) {
        let m = caps.get(0).unwrap();
        if in_zone(&z, m.start(), m.end()) {
            continue;
        }
        links.push(Link {
            target: caps[2].trim().to_string(),
            alias: caps.get(3).map(|a| a.as_str().trim().to_string()),
            embed: &caps[1] == "!",
            start: body_offset + m.start(),
            end: body_offset + m.end(),
            property: None,
        });
    }
    for caps in TAG_RE.captures_iter(body) {
        let m = caps.get(1).unwrap();
        let name = m.as_str().trim_end_matches(['/', '-']);
        // Obsidian: a tag needs at least one non-numeric character.
        if name.is_empty()
            || name.chars().all(|c| c.is_ascii_digit())
            || in_zone(&z, m.start(), m.end())
        {
            continue;
        }
        tags.push(TagRef {
            name: name.to_string(),
            start: body_offset + m.start() - 1,
            end: body_offset + m.start() + name.len(),
            in_frontmatter: false,
        });
    }

    let mut references = parser::detect(body);
    for r in &mut references {
        r.start += body_offset;
        r.end += body_offset;
    }

    ParsedDoc {
        id,
        doc_type,
        title,
        aliases,
        frontmatter,
        body_offset,
        links,
        tags,
        references,
    }
}

/// Return `text` with `key: value` lines inserted into the frontmatter for every
/// key that is missing, creating a frontmatter block if needed. Existing lines
/// and the body are left byte-for-byte untouched.
pub fn with_frontmatter_fields(text: &str, fields: &[(&str, &str)]) -> String {
    let (yaml, body_offset) = split_frontmatter(text);
    match yaml {
        Some(yaml) => {
            let existing = parse_frontmatter(yaml);
            let missing: Vec<String> = fields
                .iter()
                .filter(|(k, _)| !existing.contains_key(*k))
                .map(|(k, v)| format!("{k}: {v}\n"))
                .collect();
            if missing.is_empty() {
                return text.to_string();
            }
            let head_len = text.find('\n').map(|i| i + 1).unwrap_or(0);
            let mut out = String::with_capacity(text.len() + 64);
            out.push_str(&text[..head_len]);
            for m in missing {
                out.push_str(&m);
            }
            out.push_str(&text[head_len..]);
            let _ = body_offset;
            out
        }
        None => {
            let mut out = String::from("---\n");
            for (k, v) in fields {
                out.push_str(&format!("{k}: {v}\n"));
            }
            out.push_str("---\n");
            out.push_str(text);
            out
        }
    }
}

/// The names in `wanted` that `have` does not hold yet, compared without
/// case (accents count), each once.
pub(crate) fn new_names(have: &[String], wanted: impl Iterator<Item = String>) -> Vec<String> {
    let mut seen: Vec<String> = have.iter().map(|h| h.to_lowercase()).collect();
    let mut out = Vec::new();
    for w in wanted {
        if !seen.contains(&w.to_lowercase()) {
            seen.push(w.to_lowercase());
            out.push(w);
        }
    }
    out
}

/// How a list Property is written, decided in one place: a key with no value
/// followed only by `- ` lines is a block list, a bracket list on the key's
/// own line is a flow list, a key with no value (or `~`, `null`) and nothing
/// under it is empty, and anything else (a bracket list over several lines,
/// a single value, an entry over several lines) is a shape an item cannot
/// be added to without writing the list again.
enum ListShape {
    Missing,
    Empty,
    /// The key's lines and the prefix of its last entry (`  - `).
    Block(String, String),
    /// What is between the brackets.
    Flow(String),
    Other,
}

fn list_shape(text: &str, key: &str) -> ListShape {
    let Some(raw) = frontmatter_lines(text, key) else {
        return ListShape::Missing;
    };
    let mut lines = raw.lines();
    let head = lines.next().unwrap_or_default();
    let value = head.split_once(':').map_or("", |(_, v)| v).trim();
    let rest: Vec<&str> = lines.collect();
    if rest.is_empty() {
        if matches!(value, "" | "~" | "null") {
            return ListShape::Empty;
        }
        return match value.strip_prefix('[').and_then(|v| v.strip_suffix(']')) {
            Some(inner) => ListShape::Flow(inner.trim().to_string()),
            None => ListShape::Other,
        };
    }
    if value.is_empty() && rest.iter().all(|l| l.trim_start().starts_with("- ")) {
        let last = rest[rest.len() - 1];
        let i = last.find("- ").unwrap_or(0);
        return ListShape::Block(raw.clone(), last[..i + 2].to_string());
    }
    ListShape::Other
}

/// The Properties a text's frontmatter reads as.
fn frontmatter_of(text: &str) -> Map<String, Value> {
    split_frontmatter(text)
        .0
        .map(parse_frontmatter)
        .unwrap_or_default()
}

/// `text` with `items` added to the list Property `key`, written the way the
/// list already is (see [`ListShape`]); a missing or empty key becomes a
/// flow list. Every entry already there and every other line stay as they
/// were, and every other Property reads the same. `None` for a shape it
/// cannot add to without writing the list again ([`ListShape::Other`]), or
/// an edit that would not read back as the list and the added names.
pub(crate) fn append_to_list(text: &str, key: &str, items: &[String]) -> Option<String> {
    if items.is_empty() {
        return Some(text.to_string());
    }
    let rendered = match list_shape(text, key) {
        ListShape::Missing | ListShape::Empty => format!("{key}: [{}]", flow_items(items)),
        ListShape::Block(lines, prefix) => {
            let mut out = lines;
            for i in items {
                out.push_str(&format!("\n{prefix}{}", yaml_str(i)));
            }
            out
        }
        ListShape::Flow(inner) => {
            let sep = if inner.is_empty() { "" } else { ", " };
            format!("{key}: [{inner}{sep}{}]", flow_items(items))
        }
        ListShape::Other => return None,
    };
    Some(set_frontmatter_lines(text, key, Some(&rendered)))
        .filter(|t| list_reads(text, t, key, items))
}

/// Whether `after` reads as `before` with `items` added to the list `key`,
/// every other Property the same.
fn list_reads(before: &str, after: &str, key: &str, items: &[String]) -> bool {
    let before = frontmatter_of(before);
    let mut all = string_list(before.get(key));
    all.retain(|s| !s.is_empty());
    all.extend(items.iter().cloned());
    let mut after = frontmatter_of(after);
    let list = after.remove(key);
    let mut rest = before;
    rest.remove(key);
    after == rest && string_list(list.as_ref()) == all
}

/// [`append_to_list`], else, for a list it cannot add to as written, the
/// list written again as one flow list, when that reads back the same but
/// for the added names and loses nothing (a comment, an entry not read as a
/// name). `None` when even that does not.
pub(crate) fn add_to_list(text: &str, key: &str, items: &[String]) -> Option<String> {
    if let Some(as_written) = append_to_list(text, key, items) {
        return Some(as_written);
    }
    // Written again, a comment or an entry not read as a name would go.
    let before = frontmatter_of(text);
    let lines = frontmatter_lines(text, key).unwrap_or_default();
    if !is_names(before.get(key)) || has_comment(&lines) {
        return None;
    }
    let mut all = string_list(before.get(key));
    all.retain(|s| !s.is_empty());
    all.extend(items.iter().cloned());
    let flow = format!("{key}: [{}]", flow_items(&all));
    Some(set_frontmatter_lines(text, key, Some(&flow))).filter(|t| list_reads(text, t, key, items))
}

/// Whether every entry of a list Property reads as a name
/// ([`string_list`] leaves out any other), a missing one included.
/// A decimal does not: written again, `1.10` would be `1.1`.
pub(crate) fn is_names(v: Option<&Value>) -> bool {
    match v {
        None | Some(Value::Null | Value::String(_)) => true,
        Some(Value::Array(a)) => a.iter().all(|x| match x {
            Value::Number(n) => n.is_i64(),
            x => matches!(x, Value::Null | Value::String(_)),
        }),
        Some(_) => false,
    }
}

/// Whether a Property's lines may hold a YAML comment. A `#` inside quotes
/// after a space counts too: that only refuses more.
fn has_comment(lines: &str) -> bool {
    lines
        .lines()
        .any(|l| l.starts_with('#') || l.contains(" #") || l.contains("\t#"))
}

/// Names as the inside of a flow list.
fn flow_items(items: &[String]) -> String {
    items
        .iter()
        .map(|i| yaml_str(i))
        .collect::<Vec<_>>()
        .join(", ")
}

/// Quote a string for a YAML scalar when needed.
pub fn yaml_str(s: &str) -> String {
    let needs = s.is_empty()
        || s.contains(|c: char| {
            matches!(
                c,
                ':' | '#'
                    | '['
                    | ']'
                    | '{'
                    | '}'
                    | ','
                    | '&'
                    | '*'
                    | '!'
                    | '|'
                    | '>'
                    | '\''
                    | '"'
                    | '%'
                    | '@'
                    | '`'
            )
        })
        || s.starts_with(|c: char| c == '-' || c == '?' || c.is_whitespace())
        || s.ends_with(char::is_whitespace)
        || matches!(
            s.to_ascii_lowercase().as_str(),
            "true" | "false" | "null" | "yes" | "no" | "~"
        )
        || s.parse::<f64>().is_ok();
    if needs {
        format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\""))
    } else {
        s.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frontmatter_and_body() {
        let text = "---\nid: abc\ntype: clipping\nsource: \"[[The Watchtower 2024-03]]\"\ntags: [faith, hope]\naliases:\n  - Alt\n---\nBody with [[Paul]] and #endurance and John 3:16.\n";
        let d = parse("Clippings/Foo.md", text);
        assert_eq!(d.id.as_deref(), Some("abc"));
        assert_eq!(d.doc_type, DocType::Clipping);
        assert_eq!(d.title, "Foo");
        assert_eq!(d.aliases, vec!["Alt"]);
        assert_eq!(d.links.len(), 2);
        assert_eq!(d.links[0].target, "The Watchtower 2024-03");
        assert_eq!(d.links[0].property.as_deref(), Some("source"));
        assert_eq!(d.links[1].target, "Paul");
        assert_eq!(&text[d.links[1].start..d.links[1].end], "[[Paul]]");
        let names: Vec<_> = d.tags.iter().map(|t| t.name.as_str()).collect();
        assert_eq!(names, vec!["faith", "hope", "endurance"]);
        assert_eq!(&text[d.tags[2].start..d.tags[2].end], "#endurance");
        assert_eq!(d.references.len(), 1);
        assert_eq!(
            &text[d.references[0].start..d.references[0].end],
            "John 3:16"
        );
    }

    #[test]
    fn a_frontmatter_link_belongs_to_its_key_with_spaces_or_accents() {
        // Keys are the user's own words (ADR 0026): a link under `anointed by:`
        // or `entrée à Jérusalem:` is that key's, not the key above's.
        let text = "---\ntype: character\nmentor: \"[[Elijah]]\"\nanointed by: \"[[Samuel]]\"\nentrée à Jérusalem: \"[[Jerusalem]]\"\nAnointed King :\n  - \"[[Saul]]\"\nreign_start: c. 1010 BCE\nfather-in-law: \"[[Saul]]\"\n---\n";
        let d = parse("Characters/David.md", text);
        let props: Vec<_> = d
            .links
            .iter()
            .map(|l| (l.target.as_str(), l.property.as_deref()))
            .collect();
        assert_eq!(
            props,
            vec![
                ("Elijah", Some("mentor")),
                ("Samuel", Some("anointed by")),
                ("Jerusalem", Some("entrée à Jérusalem")),
                ("Saul", Some("Anointed King")),
                ("Saul", Some("father-in-law")),
            ]
        );
    }

    #[test]
    fn list_items_and_comments_at_the_margin_are_not_keys() {
        // A block list may sit at column 0 under its key; a comment is no key.
        let text = "---\nplaces:\n- \"[[Ur]]\"\n# note: aside\n- \"[[Haran]]\"\n---\n";
        let d = parse("Characters/Abraham.md", text);
        let props: Vec<_> = d.links.iter().map(|l| l.property.as_deref()).collect();
        assert_eq!(props, vec![Some("places"), Some("places")]);
        // A flow list may run on at the margin, its items quoted even when
        // they hold a colon, and may hold a `? ` pair: none of those is a key.
        let text = "---\ncharacters: [\"[[David]]\",\n\"[[Saul]]: rival\",\n? note: \"[[Jonathan]]\"]\n---\n";
        let d = parse("Characters/Samuel.md", text);
        let props: Vec<_> = d.links.iter().map(|l| l.property.as_deref()).collect();
        assert_eq!(
            props,
            vec![Some("characters"), Some("characters"), Some("characters")]
        );
    }

    #[test]
    fn a_bracket_list_over_several_lines_belongs_to_its_key() {
        let text = "---\naliases: [Troy, \"a ]\",\n  Troad\n]\nkind: city\n---\nBody\n";
        assert_eq!(
            frontmatter_lines(text, "aliases").as_deref(),
            Some("aliases: [Troy, \"a ]\",\n  Troad\n]")
        );
        assert_eq!(
            set_frontmatter_field(text, "aliases", None),
            "---\nkind: city\n---\nBody\n"
        );
        // A bracket never closed leaves the lines below to their own keys.
        let open = "---\naliases: [Troy,\nkind: city\n---\n";
        assert_eq!(
            frontmatter_lines(open, "aliases").as_deref(),
            Some("aliases: [Troy,")
        );
    }

    #[test]
    fn a_blank_line_or_a_comment_inside_a_value_does_not_end_it() {
        for top in [
            "aliases:\n  - Troy\n\n  - Troad",
            "aliases:\n- Troy\n# the old name\n- Troad",
            "aliases: |\n  para one\n\n  para two",
            "aliases:\n  - Troy\n-",
        ] {
            assert_edits_keep_the_other_keys(top);
        }
        // What stands between two Properties belongs to neither.
        let text = "---\naliases:\n  - Troy\n\n# where\nkind: city\n---\n";
        assert_eq!(
            set_frontmatter_field(text, "aliases", None),
            "---\n\n# where\nkind: city\n---\n"
        );
    }

    /// Every shared Property edit (set, replace, remove) of the key on top,
    /// and the lines of every other key as they were.
    fn assert_edits_keep_the_other_keys(top: &str) {
        let below = "tags: [Terre d'Israel]\nkind: well";
        let text = format!("---\nid: X\n{top}\n{below}\n---\nBody\n");
        assert_eq!(
            frontmatter_lines(&text, "aliases").as_deref(),
            Some(top),
            "{top}"
        );
        assert_eq!(
            set_frontmatter_field(&text, "aliases", None),
            format!("---\nid: X\n{below}\n---\nBody\n"),
            "remove {top}"
        );
        assert_eq!(
            set_frontmatter_field(&text, "aliases", Some("Sychar")),
            format!("---\nid: X\naliases: Sychar\n{below}\n---\nBody\n"),
            "set {top}"
        );
        assert_eq!(
            set_frontmatter_lines(&text, "aliases", Some("aliases:\n  - Sychar")),
            format!("---\nid: X\naliases:\n  - Sychar\n{below}\n---\nBody\n"),
            "replace {top}"
        );
        assert_eq!(
            frontmatter_lines(&text, "tags").as_deref(),
            Some("tags: [Terre d'Israel]")
        );
    }

    #[test]
    fn an_apostrophe_inside_a_plain_name_is_an_ordinary_character() {
        for top in [
            "aliases: [Jacob's Well]",
            "aliases: [\"Jacob's Well\", Sychar]",
            "aliases: ['It''s', b]",
            "aliases: [\"a, b\", \"c]d\"]",
            "aliases: [ 'a]' ,  \"b, c\" , Jacob's]",
            "aliases: {name: 'a}', other: Jacob's}",
            "aliases: [Jacob's Well,\n  \"c]d\",\n  'It''s'\n]",
            "aliases: [Jacob's\n  Well, Sychar]",
        ] {
            assert_edits_keep_the_other_keys(top);
        }
    }

    /// A tiny seeded generator, so the property test needs no dependency.
    struct Seeded(u64);
    impl Seeded {
        fn next(&mut self) -> u64 {
            self.0 ^= self.0 << 13;
            self.0 ^= self.0 >> 7;
            self.0 ^= self.0 << 17;
            self.0
        }
        fn pick<'a>(&mut self, of: &[&'a str]) -> &'a str {
            of[(self.next() % of.len() as u64) as usize]
        }
    }

    #[test]
    fn editing_one_key_never_changes_the_lines_of_another() {
        let items = [
            "Troy",
            "Jacob's Well",
            "d'Israel",
            "\"a, b\"",
            "\"c]d\"",
            "'It''s'",
            "'x, ]'",
            "\"q \\\" ]\"",
            "\"Jacob's\"",
            "a#b",
            "it's: here",
        ];
        let seps = [", ", ",", " , ", ",\n  ", ",\n"];
        let mut rng = Seeded(0x5eed_0485);
        let mut checked = 0;
        for _ in 0..300 {
            let mut flow = String::from("[");
            let n = rng.next() % 4;
            for k in 0..n {
                if k > 0 {
                    flow.push_str(rng.pick(&seps));
                }
                flow.push_str(rng.pick(&items));
            }
            flow.push_str(rng.pick(&["]", "\n]", "\n  ]"]));
            let top = format!("aliases: {flow}");
            // Only lists YAML reads as a list of the key's own.
            let yaml = format!("{top}\ntags: [Terre d'Israel]\nkind: well\n");
            let Ok(serde_yaml::Value::Mapping(m)) = serde_yaml::from_str(&yaml) else {
                continue;
            };
            if m.len() != 3 {
                continue;
            }
            assert_edits_keep_the_other_keys(&top);
            checked += 1;
        }
        assert!(
            checked > 100,
            "only {checked} generated lists were YAML lists"
        );
    }

    #[test]
    fn a_key_with_spaces_and_accents_round_trips_through_set_frontmatter_field() {
        let text = "---\nid: X\ntype: character\n---\nbody\n";
        let with = set_frontmatter_field(text, "entrée à Jérusalem", Some("c. 30 CE"));
        assert_eq!(
            with,
            "---\nid: X\ntype: character\nentrée à Jérusalem: c. 30 CE\n---\nbody\n"
        );
        assert_eq!(
            parse("Characters/Jesus.md", &with).frontmatter["entrée à Jérusalem"],
            "c. 30 CE"
        );
        let replaced = set_frontmatter_field(&with, "entrée à Jérusalem", Some("c. 33 CE"));
        assert!(replaced.contains("\nentrée à Jérusalem: c. 33 CE\n"));
        assert_eq!(
            set_frontmatter_field(&replaced, "entrée à Jérusalem", None),
            text
        );
    }

    #[test]
    fn display_titles_and_title_property() {
        assert_eq!(display_title("paul of tarsus"), "Paul of tarsus");
        assert_eq!(display_title("1 samuel 2"), "1 Samuel 2");
        assert_eq!(display_title("2026-09-10 17.07"), "2026-09-10 17.07");
        assert_eq!(display_title("éclair"), "Éclair");
        let text = "---
id: X
type: note
---
body
";
        let with = set_frontmatter_field(text, "title", Some("Paul of Tarsus"));
        assert_eq!(
            with,
            "---
id: X
type: note
title: Paul of Tarsus
---
body
"
        );
        assert_eq!(
            parse("Characters/paul of tarsus.md", &with).title,
            "Paul of Tarsus"
        );
        assert_eq!(
            parse("Characters/paul of tarsus.md", text).title,
            "Paul of tarsus"
        );
        let replaced = set_frontmatter_field(&with, "title", Some("Other: one"));
        assert!(replaced.contains(
            "title: \"Other: one\"
"
        ));
        assert_eq!(set_frontmatter_field(&with, "title", None), text);
        assert_eq!(
            set_frontmatter_field(
                "no frontmatter
",
                "title",
                Some("T")
            ),
            "---
title: T
---
no frontmatter
"
        );
    }

    #[test]
    fn type_from_folder_and_default() {
        assert_eq!(parse("Sources/X.md", "hello").doc_type, DocType::Source);
        assert_eq!(parse("Random/X.md", "hello").doc_type, DocType::Note);
        assert_eq!(parse("X.md", "hello").doc_type, DocType::Note);
        assert_eq!(
            parse("Dashboards/X.md", "hello").doc_type,
            DocType::parse("dashboard").unwrap()
        );
        assert_eq!(
            parse("Notes/X.md", "---\ntype: concept\n---\n").doc_type,
            DocType::Concept
        );
    }

    #[test]
    fn tags_rules() {
        let d = parse(
            "N.md",
            "# Heading\nA #tag/sub and #123 and x#no and `#code` and #fin.",
        );
        let names: Vec<_> = d.tags.iter().map(|t| t.name.as_str()).collect();
        assert_eq!(names, vec!["tag/sub", "fin"]);
    }

    #[test]
    fn embeds_and_aliases() {
        let d = parse(
            "N.md",
            "![[Clip one]] and [[Paul|the apostle]] and [[Notes/Deep#Heading|x]]",
        );
        assert!(d.links[0].embed);
        assert_eq!(d.links[1].alias.as_deref(), Some("the apostle"));
        assert_eq!(d.links[2].target, "Notes/Deep");
    }

    #[test]
    fn a_picture_is_not_a_link() {
        // No backlink, no Mention, never "unresolved" (ADR 0019).
        let d = parse(
            "N.md",
            "![[Attachments/athens.png]]\n![[athens.JPG|300]]\n![map](Attachments/a%20b.webp)\n![[Clip one]] #tag",
        );
        let targets: Vec<_> = d.links.iter().map(|l| l.target.as_str()).collect();
        assert_eq!(targets, vec!["Clip one"]);
        assert_eq!(d.tags.len(), 1);
    }

    #[test]
    fn add_fields() {
        let t = with_frontmatter_fields(
            "---\ntype: note\n---\nbody",
            &[("id", "X"), ("type", "note")],
        );
        assert_eq!(t, "---\nid: X\ntype: note\n---\nbody");
        let t = with_frontmatter_fields("body only", &[("id", "X")]);
        assert_eq!(t, "---\nid: X\n---\nbody only");
        let t = with_frontmatter_fields("---\nid: Y\n---\nb", &[("id", "X")]);
        assert_eq!(t, "---\nid: Y\n---\nb");
    }

    #[test]
    fn yaml_quoting() {
        assert_eq!(yaml_str("Paul"), "Paul");
        assert_eq!(yaml_str("[[Paul]]"), "\"[[Paul]]\"");
        assert_eq!(yaml_str("John 3:16"), "\"John 3:16\"");
        assert_eq!(yaml_str("2024"), "\"2024\"");
    }
}

#[cfg(test)]
mod heading_tests {
    use super::{atx_heading, headings, zones};

    #[test]
    fn an_atx_heading_follows_commonmark() {
        assert_eq!(atx_heading("# Title"), Some((1, "Title")));
        assert_eq!(atx_heading("###### Six\n"), Some((6, "Six")));
        assert_eq!(
            atx_heading("   ## Indented three\r\n"),
            Some((2, "Indented three"))
        );
        // A tab separates the hashes as well as a space does.
        assert_eq!(atx_heading("#\tx"), Some((1, "x")));
        // A bare run of hashes is an empty heading.
        assert_eq!(atx_heading("#"), Some((1, "")));
        assert_eq!(atx_heading("##\n"), Some((2, "")));
    }

    #[test]
    fn what_is_not_a_heading() {
        // Four spaces of indent make an indented code block.
        assert_eq!(atx_heading("    # x"), None);
        // `#tag` is a Tag.
        assert_eq!(atx_heading("#faith"), None);
        // Seven hashes are text.
        assert_eq!(atx_heading("####### x"), None);
        assert_eq!(atx_heading("text # x"), None);
    }

    #[test]
    fn headings_inside_code_are_skipped() {
        let body = "# One\n\n```\n# comment\n```\n\n## Two\n";
        let got: Vec<_> = headings(body, &zones(body))
            .into_iter()
            .map(|h| (h.level, h.text, &body[h.start..h.end]))
            .collect();
        assert_eq!(got, vec![(1, "One", "# One\n"), (2, "Two", "## Two\n")]);
    }
}

#[cfg(test)]
mod section_tests {
    use super::Sections;

    fn at(text: &str, body_offset: usize, needle: &str, nth: usize) -> Vec<String> {
        let off = text.match_indices(needle).nth(nth).unwrap().0;
        Sections::new(text, body_offset).at(off)
    }

    #[test]
    fn a_mention_belongs_to_the_deepest_heading_with_its_parents() {
        let text =
            "Intro.\n\n# Talk\n\n## par. 12\n\n### Hope\n\nJn 3:16 here.\n\n## par. 14\n\nJn 3:16 again.\n";
        assert_eq!(at(text, 0, "Jn 3:16", 0), ["Talk", "par. 12", "Hope"]);
        // `## par. 14` closes both `### Hope` and `## par. 12`.
        assert_eq!(at(text, 0, "Jn 3:16", 1), ["Talk", "par. 14"]);
    }

    #[test]
    fn a_mention_above_the_first_heading_belongs_to_the_whole_writing() {
        let text = "Jn 3:16 first.\n\n## par. 12\n";
        assert!(at(text, 0, "Jn 3:16", 0).is_empty());
    }

    #[test]
    fn a_lone_title_heading_opening_the_writing_is_not_a_section() {
        // `# Title` on the first line names the Writing: what follows it
        // belongs to the whole Writing, and its `##` are the top Sections.
        let text = "\n# Notes\n\nJn 3:16 intro.\n\n## par. 12\n\n### Hope\n\nJn 3:16\n";
        assert!(at(text, 0, "Jn 3:16", 0).is_empty());
        assert_eq!(at(text, 0, "Jn 3:16", 1), ["par. 12", "Hope"]);
        // Several `#` headings are the Writing's top Sections, the first too.
        let text = "# Part one\nJn 3:16\n# Part two\nJn 3:16\n";
        assert_eq!(at(text, 0, "Jn 3:16", 0), ["Part one"]);
        assert_eq!(at(text, 0, "Jn 3:16", 1), ["Part two"]);
        // A `#` heading after some text is a Section like any other.
        let text = "Intro.\n# Later\nJn 3:16\n";
        assert_eq!(at(text, 0, "Jn 3:16", 0), ["Later"]);
    }

    #[test]
    fn a_heading_in_a_fence_or_a_tag_line_is_not_a_section() {
        let text = "## par. 12\n\n```\n# comment\n```\n\n#faith\n\nJn 3:16\n";
        assert_eq!(at(text, 0, "Jn 3:16", 0), ["par. 12"]);
    }

    #[test]
    fn offsets_are_file_offsets_shifted_by_the_body_offset() {
        // The front matter is not part of the body, yet the Mention offsets
        // count from the top of the file.
        let text = "---\ntitle: x\n---\n## not front\nJn 3:16\n";
        let body = text.find("## not").unwrap();
        assert_eq!(at(text, body, "Jn 3:16", 0), ["not front"]);
        // An offset inside the front matter belongs to the whole Note.
        assert!(Sections::new(text, body).at(4).is_empty());
    }

    #[test]
    fn a_crlf_body_gives_the_same_sections() {
        let text = "intro\r\n## par. 12\r\n### Hope\r\nJn 3:16\r\n## par. 14\r\nJn 3:16\r\n";
        assert_eq!(at(text, 0, "Jn 3:16", 0), ["par. 12", "Hope"]);
        assert_eq!(at(text, 0, "Jn 3:16", 1), ["par. 14"]);
    }
}

#[cfg(test)]
mod doctype_tests {
    use super::{add_to_list, append_to_list, DocType};

    #[test]
    fn a_writing_opens_in_the_editor_and_a_hub_does_not() {
        assert!(DocType::Note.is_writing());
        assert!(DocType::Clipping.is_writing());
        assert!(DocType::Composition.is_writing());
        assert!(!DocType::Source.is_writing());
        assert!(!DocType::Place.is_writing());
    }

    #[test]
    fn every_subject_and_the_source_gathers_what_points_at_it() {
        for t in [
            DocType::Source,
            DocType::Book,
            DocType::Chapter,
            DocType::Verse,
            DocType::Place,
            DocType::Character,
            DocType::Concept,
            DocType::Event,
            DocType::Journey,
            DocType::Translation,
            DocType::Artifact,
        ] {
            assert!(t.is_hub(), "{t:?} should be a Hub");
        }
        for t in [DocType::Note, DocType::Clipping, DocType::Composition] {
            assert!(!t.is_hub(), "{t:?} should not be a Hub");
        }
    }

    #[test]
    fn scripture_comes_into_being_by_mention_never_from_the_new_dialog() {
        for t in [DocType::Book, DocType::Chapter, DocType::Verse] {
            assert!(!t.is_creatable(), "{t:?} must not be creatable");
        }
        // The eleven the New dialog offers.
        let creatable: Vec<_> = DocType::ALL.iter().filter(|t| t.is_creatable()).collect();
        assert_eq!(creatable.len(), 11);
    }

    #[test]
    fn a_dashboard_is_made_in_its_folder_and_is_neither_a_writing_nor_a_hub() {
        let t = DocType::parse("dashboard").unwrap();
        assert_eq!(t.as_str(), "dashboard");
        assert_eq!(t.default_folder(), "Dashboards");
        assert!(t.is_creatable());
        assert!(!t.is_writing() && !t.is_hub() && !t.is_linkable_target());
        assert!(DocType::ALL.contains(&t));
    }

    #[test]
    fn a_hub_is_either_a_writing_or_a_hub_never_both() {
        for t in DocType::ALL {
            assert!(!(t.is_writing() && t.is_hub()), "{t:?} is both");
        }
    }

    #[test]
    fn list_items_are_appended_without_changing_the_entries_there() {
        let items = ["Jérusalem".to_string(), "Zion: the city".to_string()];
        let add = |text: &str| append_to_list(text, "aliases", &items);
        let body = "Body [[Paul]].\n";
        // Missing: a new list, after the rest.
        assert_eq!(
            add(&format!("---\ntitle: J\n---\n{body}")).unwrap(),
            format!("---\ntitle: J\naliases: [Jérusalem, \"Zion: the city\"]\n---\n{body}")
        );
        // Empty, as the templates write it, and null.
        for empty in ["aliases: []", "aliases:", "aliases: ~", "aliases: null"] {
            assert_eq!(
                add(&format!("---\n{empty}\nkind: town\n---\n{body}")).unwrap(),
                format!("---\naliases: [Jérusalem, \"Zion: the city\"]\nkind: town\n---\n{body}"),
                "{empty}"
            );
        }
        // Inline: each entry stays as written.
        assert_eq!(
            add("---\naliases: [ 'Salem',Ariel ]\nkind: town\n---\n").unwrap(),
            "---\naliases: ['Salem',Ariel, Jérusalem, \"Zion: the city\"]\nkind: town\n---\n"
        );
        // Block, at its own indent, Windows line ends kept.
        assert_eq!(
            add("---\r\naliases:\r\n    - Salem\r\n    - \"Ariel\"\r\nkind: town\r\n---\r\n").unwrap(),
            "---\r\naliases:\r\n    - Salem\r\n    - \"Ariel\"\r\n    - Jérusalem\r\n    - \"Zion: the city\"\r\nkind: town\r\n---\r\n"
        );
        assert_eq!(
            add("---\naliases:\n- Salem\n---\n").unwrap(),
            "---\naliases:\n- Salem\n- Jérusalem\n- \"Zion: the city\"\n---\n"
        );
        // A shape it cannot add to without rewriting it: nothing.
        assert_eq!(add("---\naliases: Salem\n---\n"), None);
        assert_eq!(add("---\naliases: [Salem, # what\n  Ariel]\n---\n"), None);
        assert_eq!(add("---\naliases: [Salem,\n  Ariel]\n---\n"), None);
        assert_eq!(add("---\naliases: [Salem] # hers\n---\n"), None);
        // Which Merge writes again as one flow list, unless a comment would go.
        let merge = |text: &str| add_to_list(text, "aliases", &items);
        assert_eq!(
            merge("---\naliases: Salem\n---\n").unwrap(),
            "---\naliases: [Salem, Jérusalem, \"Zion: the city\"]\n---\n"
        );
        assert_eq!(
            merge("---\naliases: [Salem,\n  Ariel]\n---\n").unwrap(),
            "---\naliases: [Salem, Ariel, Jérusalem, \"Zion: the city\"]\n---\n"
        );
        assert_eq!(merge("---\naliases: [Salem] # hers\n---\n"), None);
        // No frontmatter: one is made.
        assert_eq!(
            add(body).unwrap(),
            format!("---\naliases: [Jérusalem, \"Zion: the city\"]\n---\n{body}")
        );
    }
}
