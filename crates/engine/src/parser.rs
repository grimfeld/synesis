//! Scripture reference detection (ADR 0002). Finds Passages in free text.
//!
//! Rules (docs/PLAN.md §5):
//! - a reference needs a book name followed by a chapter number ("Ro 8:38", "Acts 20");
//!   bare book names are never detected;
//! - the book name must start with an uppercase letter or a digit ("Job 3" yes, "my job 3" no);
//! - contextual "v. 17" / "verses 3, 4" resolve against the last explicit
//!   reference in the same section (since the last heading, across blank
//!   lines) and are flagged `inferred`;
//! - nothing is detected inside code spans, fenced code blocks or URLs;
//! - every Passage is validated against the versification; invalid chapters or
//!   verses are dropped rather than clamped.
//!
//! Offsets are byte offsets into the input.

// Code, URLs and pictures are skipped by the same rule the document parser
// and the matcher use, so a heading found inside code is never a section break.
use crate::document::{in_zone, zones};
use crate::names;
use crate::scripture::{is_single_chapter, Passage};
use once_cell::sync::Lazy;
use regex::Regex;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Detected {
    pub start: usize,
    pub end: usize,
    pub passages: Vec<Passage>,
    pub inferred: bool,
}

static BOOK_ALT: Lazy<String> = Lazy::new(|| {
    let mut variants: Vec<String> = names::all_variants()
        .into_iter()
        .map(|(v, _)| regex::escape(&v).replace(' ', r"\s?"))
        .collect();
    variants.sort_by(|a, b| b.len().cmp(&a.len()).then(a.cmp(b)));
    variants.dedup();
    variants.join("|")
});

static BOOK_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(&format!(
        r"(?i)(?:^|[^\p{{L}}\p{{N}}])(?P<book>{})\.?[ \t]*(?P<num>\d{{1,3}})",
        *BOOK_ALT
    ))
    .expect("book regex")
});

/// Anchored form: does a book reference start exactly here?
static BOOK_AT_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(&format!(r"\A(?i)(?:{})\.?[ \t]*\d", *BOOK_ALT)).expect("book-at regex")
});

static CONTEXT_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)(?:^|[^\p{L}\p{N}])(?P<kw>versets|verset|verses|verse|vv|vs|v)\.?[ \t]*(?P<num>\d{1,3})").expect("context regex")
});

fn is_dash(c: char) -> bool {
    matches!(c, '-' | '–' | '—')
}

struct Cursor<'a> {
    s: &'a str,
    pos: usize,
}

impl<'a> Cursor<'a> {
    fn peek(&self) -> Option<char> {
        self.s[self.pos..].chars().next()
    }
    fn peek_at(&self, offset: usize) -> Option<char> {
        self.s[self.pos..].chars().nth(offset)
    }
    fn skip_spaces(&mut self) {
        while let Some(c) = self.peek() {
            if c == ' ' || c == '\t' {
                self.pos += c.len_utf8();
            } else {
                break;
            }
        }
    }
    fn eat(&mut self, pred: impl Fn(char) -> bool) -> bool {
        match self.peek() {
            Some(c) if pred(c) => {
                self.pos += c.len_utf8();
                true
            }
            _ => false,
        }
    }
    /// Reads a 1-3 digit number at the current position without skipping spaces.
    fn number(&mut self) -> Option<u16> {
        let rest = &self.s[self.pos..];
        let len = rest.chars().take_while(|c| c.is_ascii_digit()).count();
        if len == 0 || len > 3 {
            return None;
        }
        let n: u16 = rest[..len].parse().ok()?;
        self.pos += len;
        Some(n)
    }
    /// True when a book reference starts at byte `at`, e.g. the "2" of
    /// "..., 2 Corinthians 5:17" that would otherwise read as a verse number.
    fn book_starts_at(&self, at: usize) -> bool {
        BOOK_AT_RE.is_match(&self.s[at..])
    }
}

/// Parses "v(-v | -c:v)?" items separated by ',' or ';' starting at the
/// cursor (the cursor is just before the first verse number). Returns the
/// passages found and advances the cursor to the end of the last valid item.
fn parse_verse_list(cur: &mut Cursor, book: u8, mut chapter: u16) -> Vec<Passage> {
    let mut out = Vec::new();
    loop {
        let item_start = cur.pos;
        let v = match cur.number() {
            Some(v) => v,
            None => {
                cur.pos = item_start;
                break;
            }
        };
        if !out.is_empty() && cur.book_starts_at(item_start) {
            cur.pos = item_start;
            break;
        }
        // "c:v" inside a list moves to another chapter.
        let mut sv = v;
        let mut probe = Cursor {
            s: cur.s,
            pos: cur.pos,
        };
        if probe.eat(|c| c == ':') {
            if let Some(v2) = probe.number() {
                chapter = v;
                sv = v2;
                cur.pos = probe.pos;
            }
        }
        let mut passage = Passage::verse(book, chapter, sv);
        // range?
        let mut probe = Cursor {
            s: cur.s,
            pos: cur.pos,
        };
        probe.skip_spaces();
        if probe.eat(is_dash) {
            probe.skip_spaces();
            if let Some(n) = probe.number() {
                let mut probe2 = Cursor {
                    s: cur.s,
                    pos: probe.pos,
                };
                if probe2.eat(|c| c == ':') {
                    if let Some(ev) = probe2.number() {
                        passage = Passage {
                            book,
                            start_chapter: chapter,
                            start_verse: Some(sv),
                            end_chapter: n,
                            end_verse: Some(ev),
                        };
                        probe.pos = probe2.pos;
                        chapter = n;
                    }
                } else {
                    passage = Passage::verses_in(book, chapter, sv, n);
                }
                if passage.is_valid() {
                    cur.pos = probe.pos;
                }
            }
        }
        if !passage.is_valid() {
            cur.pos = item_start;
            break;
        }
        out.push(passage);
        // separator?
        let mut probe = Cursor {
            s: cur.s,
            pos: cur.pos,
        };
        let sep_pos = probe.pos;
        if probe.eat(|c| c == ',' || c == ';') {
            probe.skip_spaces();
            if probe.peek().is_some_and(|c| c.is_ascii_digit()) {
                cur.pos = probe.pos;
                continue;
            }
        }
        cur.pos = sep_pos;
        break;
    }
    out
}

/// Parses everything after a book name. `cur` sits at the first digit.
fn parse_tail(cur: &mut Cursor, book: u8) -> Vec<Passage> {
    let start = cur.pos;
    let n = match cur.number() {
        Some(n) => n,
        None => return vec![],
    };
    let single = is_single_chapter(book);
    let next = cur.peek();
    let comma_then_digit = next == Some(',') && cur.peek_at(1).is_some_and(|c| c.is_ascii_digit());
    if next == Some(':') || comma_then_digit {
        cur.pos += 1;
        // "John 3:99" or a dangling "John 3:" yield nothing: invalid
        // references are dropped, never clamped.
        return parse_verse_list(cur, book, n);
    }
    if single {
        // "Jude 4" means verse 4; "Jude 4-6" a range.
        cur.pos = start;
        let list = parse_verse_list(cur, book, 1);
        return list;
    }
    // Chapter, or chapter range "Acts 1-2" / "Acts 1-2:5".
    let mut probe = Cursor {
        s: cur.s,
        pos: cur.pos,
    };
    probe.skip_spaces();
    if probe.eat(is_dash) {
        probe.skip_spaces();
        let range_num_start = probe.pos;
        if let Some(m) = probe.number() {
            let mut p = Passage::chapters(book, n, m);
            let mut probe2 = Cursor {
                s: cur.s,
                pos: probe.pos,
            };
            if probe2.eat(|c| c == ':') {
                if let Some(ev) = probe2.number() {
                    p.end_verse = Some(ev);
                    probe.pos = probe2.pos;
                }
            }
            if p.is_valid() && !probe.book_starts_at(range_num_start) {
                cur.pos = probe.pos;
                return vec![p];
            }
        }
    }
    let p = Passage::chapter(book, n);
    if p.is_valid() {
        vec![p]
    } else {
        vec![]
    }
}

/// Byte offsets at which a new section begins: the start of every ATX heading
/// line outside code. A bare verse only resolves within its section.
fn section_breaks(text: &str, zones: &[(usize, usize)]) -> Vec<usize> {
    crate::document::headings(text, zones)
        .into_iter()
        .map(|h| h.start)
        .collect()
}

fn section_of(breaks: &[usize], pos: usize) -> usize {
    breaks.partition_point(|&b| b <= pos)
}

/// Detect every Scripture reference in `text`.
pub fn detect(text: &str) -> Vec<Detected> {
    let zones = zones(text);
    let mut out = explicit_references(text, &zones);
    let inferred = bare_verses(text, &zones, &out);
    out.extend(inferred);
    out.sort_by_key(|d| d.start);
    out
}

/// Every reference that names its Book, in order, none overlapping.
fn explicit_references(text: &str, zones: &[(usize, usize)]) -> Vec<Detected> {
    let mut out: Vec<Detected> = Vec::new();
    for caps in BOOK_RE.captures_iter(text) {
        let book_m = caps.name("book").unwrap();
        let num_m = caps.name("num").unwrap();
        // Uppercase-or-digit rule.
        let first = book_m.as_str().chars().next().unwrap();
        if !(first.is_uppercase() || first.is_ascii_digit()) {
            continue;
        }
        let Some(book) = names::lookup(book_m.as_str()) else {
            continue;
        };
        let mut cur = Cursor {
            s: text,
            pos: num_m.start(),
        };
        let passages = parse_tail(&mut cur, book);
        let (start, end) = (book_m.start(), cur.pos);
        if passages.is_empty()
            || in_zone(zones, start, end)
            || out.last().is_some_and(|d| d.end > start)
        {
            continue;
        }
        out.push(Detected {
            start,
            end,
            passages,
            inferred: false,
        });
    }
    out
}

/// Every contextual "v. 17" / "verses 3, 4", resolved against the last
/// explicit reference before it in the same section and flagged `inferred`.
fn bare_verses(text: &str, zones: &[(usize, usize)], explicit: &[Detected]) -> Vec<Detected> {
    let breaks = section_breaks(text, zones);
    let named = spans(explicit);
    let mut inferred = Vec::new();
    for caps in CONTEXT_RE.captures_iter(text) {
        let kw = caps.name("kw").unwrap();
        let num = caps.name("num").unwrap();
        let start = kw.start();
        if in_zone(zones, start, num.end()) || in_zone(&named, start, num.end()) {
            continue;
        }
        let Some(last) = context_at(explicit, &breaks, start) else {
            continue;
        };
        let mut cur = Cursor {
            s: text,
            pos: num.start(),
        };
        let passages = parse_verse_list(&mut cur, last.book, last.end_chapter);
        if passages.is_empty() {
            continue;
        }
        inferred.push(Detected {
            start,
            end: cur.pos,
            passages,
            inferred: true,
        });
    }
    inferred
}

/// Byte ranges of `detected`.
pub(crate) fn spans(detected: &[Detected]) -> Vec<(usize, usize)> {
    detected.iter().map(|d| (d.start, d.end)).collect()
}

/// The Passage a bare verse at `pos` continues: the last one of the last
/// explicit reference that ends before `pos` in the same section.
fn context_at<'a>(explicit: &'a [Detected], breaks: &[usize], pos: usize) -> Option<&'a Passage> {
    let section = section_of(breaks, pos);
    explicit
        .iter()
        .rfind(|d| d.end <= pos && section_of(breaks, d.start) == section)?
        .passages
        .last()
}

/// Convert byte offsets to UTF-16 code unit offsets (what the editor uses).
pub fn byte_to_utf16(text: &str, byte: usize) -> usize {
    text[..byte.min(text.len())].encode_utf16().count()
}

/// [`byte_to_utf16`] for many offsets of one text: each is counted from the
/// one asked before, not from the start, so offsets in order cost one pass.
pub struct Utf16Offsets<'a> {
    text: &'a str,
    byte: usize,
    units: usize,
}

impl<'a> Utf16Offsets<'a> {
    pub fn new(text: &'a str) -> Self {
        Utf16Offsets {
            text,
            byte: 0,
            units: 0,
        }
    }

    pub fn at(&mut self, byte: usize) -> usize {
        let byte = byte.min(self.text.len());
        let units = |from: usize, to: usize| self.text[from..to].encode_utf16().count();
        self.units = if byte >= self.byte {
            self.units + units(self.byte, byte)
        } else {
            self.units - units(byte, self.byte)
        };
        self.byte = byte;
        self.units
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scripture::Lang;

    fn refs(text: &str) -> Vec<String> {
        detect(text)
            .into_iter()
            .flat_map(|d| d.passages.into_iter().map(|p| p.display(Lang::En)))
            .collect()
    }

    #[test]
    fn basic_forms() {
        assert_eq!(refs("See John 3:16 today"), vec!["John 3:16"]);
        assert_eq!(
            refs("Ro 8:38, 39 is great"),
            vec!["Romans 8:38", "Romans 8:39"]
        );
        assert_eq!(refs("Read Acts 20 fully"), vec!["Acts 20"]);
        assert_eq!(refs("Ps 23:1-3."), vec!["Psalms 23:1-3"]);
        assert_eq!(refs("Rev. 21:4"), vec!["Revelation 21:4"]);
        assert_eq!(refs("1 Corinthians 13:4-8a"), vec!["1 Corinthians 13:4-8"]);
        assert_eq!(
            refs("(2 Timothy 3:16, 17)"),
            vec!["2 Timothy 3:16", "2 Timothy 3:17"]
        );
    }

    #[test]
    fn watchtower_and_french() {
        assert_eq!(
            refs("Joh 3:16; Mr 1:1; Lu 2:1; Php 4:6; Re 21:3"),
            vec![
                "John 3:16",
                "Mark 1:1",
                "Luke 2:1",
                "Philippians 4:6",
                "Revelation 21:3"
            ]
        );
        assert_eq!(
            refs("Jean 3:16 et Jn 3,16 et Éph 4:5"),
            vec!["John 3:16", "John 3:16", "Ephesians 4:5"]
        );
        assert_eq!(refs("1 Corinthiens 13:4"), vec!["1 Corinthians 13:4"]);
        assert_eq!(
            refs("Genèse 1:1 puis Genese 1:2"),
            vec!["Genesis 1:1", "Genesis 1:2"]
        );
    }

    #[test]
    fn ranges_and_lists() {
        assert_eq!(refs("Luke 9:51-10:12"), vec!["Luke 9:51-10:12"]);
        assert_eq!(refs("Luke 9:51–10:12"), vec!["Luke 9:51-10:12"]);
        assert_eq!(
            refs("Romans 8:1-4, 12"),
            vec!["Romans 8:1-4", "Romans 8:12"]
        );
        assert_eq!(refs("Gen 1:1; 2:4"), vec!["Genesis 1:1", "Genesis 2:4"]);
        assert_eq!(refs("Acts 1-2"), vec!["Acts 1-2"]);
        assert_eq!(
            refs("Matthew 24:3, 7-14"),
            vec!["Matthew 24:3", "Matthew 24:7-14"]
        );
    }

    #[test]
    fn single_chapter_books() {
        assert_eq!(refs("Jude 4"), vec!["Jude 1:4"]);
        assert_eq!(refs("Jude 4-6"), vec!["Jude 1:4-6"]);
        assert_eq!(refs("Philemon 1:10"), vec!["Philemon 1:10"]);
        assert_eq!(refs("2 John 9"), vec!["2 John 1:9"]);
    }

    /// #592: these were read as 1 Samuel, or not at all.
    #[test]
    fn isaiah_abbreviated() {
        for text in ["Isa 7:14", "Isa. 7:14", "Is 7:14", "Is. 7:14"] {
            assert_eq!(refs(text), vec!["Isaiah 7:14"], "{text}");
        }
        assert_eq!(refs("Isa 40:7"), vec!["Isaiah 40:7"]);
        assert_eq!(refs("És 6:3"), vec!["Isaiah 6:3"]);
        for text in ["1 Sam 7:14", "1 Sa 7:14", "I Sam 7:14", "I Sa 7:14"] {
            assert_eq!(refs(text), vec!["1 Samuel 7:14"], "{text}");
        }
    }

    #[test]
    fn no_false_positives() {
        assert!(refs("my job 3 years ago").is_empty());
        assert!(refs("I am 5 today").is_empty());
        assert!(refs("met at 3:16 pm").is_empty());
        assert!(refs("In Acts, Paul said").is_empty());
        assert!(refs("John 3:99").is_empty());
        assert!(refs("John 22").is_empty());
        assert!(refs("`John 3:16` in code").is_empty());
        assert!(refs("https://example.com/John 3:16").is_empty());
        assert!(refs("```\nJohn 3:16\n```").is_empty());
        // A bare verse inside code is code too, even with a reference before it.
        assert_eq!(refs("Romans 8:28, `v. 29`"), vec!["Romans 8:28"]);
        assert_eq!(refs("Romans 8:28.\n\n```\nv. 29\n```"), vec!["Romans 8:28"]);
    }

    #[test]
    fn list_does_not_swallow_next_book() {
        assert_eq!(
            refs("John 3:16, 2 Corinthians 5:17"),
            vec!["John 3:16", "2 Corinthians 5:17"]
        );
        assert_eq!(
            refs("Ro 8:38, 39 And then"),
            vec!["Romans 8:38", "Romans 8:39"]
        );
    }

    #[test]
    fn contextual_verses() {
        let d = detect("Read Romans 8:28 carefully. Then v. 29 and verses 31, 32 too.");
        let names: Vec<_> = d
            .iter()
            .flat_map(|x| x.passages.iter().map(|p| p.display(Lang::En)))
            .collect();
        assert_eq!(
            names,
            vec!["Romans 8:28", "Romans 8:29", "Romans 8:31", "Romans 8:32"]
        );
        assert!(d[1].inferred && d[2].inferred && !d[0].inferred);
        // New paragraph, same section: still in context.
        assert_eq!(
            refs("Romans 8:28.\n\nv. 29 alone"),
            vec!["Romans 8:28", "Romans 8:29"]
        );
        // No prior reference: nothing.
        assert!(refs("v. 29 alone").is_empty());
        // French keyword.
        assert_eq!(
            refs("Jean 3:16, puis verset 17"),
            vec!["John 3:16", "John 3:17"]
        );
    }

    #[test]
    fn a_section_starts_only_at_a_commonmark_heading() {
        // Four spaces of indent: code, not a heading, so the context holds.
        assert_eq!(
            refs("Romans 8:28.\n    # not a heading\nv. 29"),
            vec!["Romans 8:28", "Romans 8:29"]
        );
        // A tab after the hashes, or a bare "#", is a heading.
        assert_eq!(refs("Romans 8:28.\n#\tNext\nv. 29"), vec!["Romans 8:28"]);
        assert_eq!(refs("Romans 8:28.\n#\nv. 29"), vec!["Romans 8:28"]);
    }

    #[test]
    fn bare_verses_are_scoped_to_the_section() {
        // Blank lines between the reference and the bare verse keep the context.
        let d = detect("Read Romans 8:28.\n\nA thought.\n\nVerse 29 follows.");
        assert_eq!(d.len(), 2);
        assert!(d[1].inferred);
        assert_eq!(d[1].passages[0].display(Lang::En), "Romans 8:29");
        // A heading ends the context.
        assert_eq!(
            refs("Romans 8:28.\n\n## Next\n\nv. 3 alone"),
            vec!["Romans 8:28"]
        );
        assert_eq!(
            refs("Romans 8:28.\n# Next\nv. 3 alone"),
            vec!["Romans 8:28"]
        );
        // A reference in the heading itself belongs to the new section.
        assert_eq!(
            refs("Romans 8:28.\n\n## John 3\n\nv. 16"),
            vec!["Romans 8:28", "John 3", "John 3:16"]
        );
        // A later explicit reference takes over.
        assert_eq!(
            refs("Romans 8:28.\n\nThen John 3:16.\n\nv. 17"),
            vec!["Romans 8:28", "John 3:16", "John 3:17"]
        );
        // Inferred references never become the context for later ones.
        assert_eq!(
            refs("Romans 8:28, v. 29.\n\n## Next\n\nv. 30"),
            vec!["Romans 8:28", "Romans 8:29"]
        );
        // French keyword across a blank line.
        assert_eq!(
            refs("Jean 3:16\n\nverset 17"),
            vec!["John 3:16", "John 3:17"]
        );
        // A "#" line inside a code block is not a heading.
        assert_eq!(
            refs("Romans 8:28.\n\n```\n# comment\n```\n\nv. 29"),
            vec!["Romans 8:28", "Romans 8:29"]
        );
        // "#tag" is a Tag, not a heading.
        assert_eq!(
            refs("Romans 8:28.\n#faith\nv. 29"),
            vec!["Romans 8:28", "Romans 8:29"]
        );
    }

    #[test]
    fn spans_are_exact() {
        let text = "See John 3:16-18 now";
        let d = detect(text);
        assert_eq!(&text[d[0].start..d[0].end], "John 3:16-18");
        let text = "Voir Éph 4:5.";
        let d = detect(text);
        assert_eq!(&text[d[0].start..d[0].end], "Éph 4:5");
        assert_eq!(byte_to_utf16(text, d[0].start), 5);
    }

    #[test]
    fn offsets_counted_from_the_last_equal_those_counted_from_the_start() {
        // Two-, three- and four-byte characters; an emoji is two UTF-16 units.
        let text = "Éph 4:5 — 🙏 à v. 6 👨‍👩‍👧 fin";
        let bounds: Vec<usize> = (0..=text.len() + 2)
            .filter(|&b| b > text.len() || text.is_char_boundary(b))
            .collect();
        let mut forward = Utf16Offsets::new(text);
        for &b in &bounds {
            assert_eq!(forward.at(b), byte_to_utf16(text, b), "byte {b}");
        }
        // Back as well as forward.
        for &b in bounds.iter().rev().chain([&0, &text.len(), &0]) {
            assert_eq!(forward.at(b), byte_to_utf16(text, b), "byte {b}");
        }
    }

    #[test]
    fn bare_verses_among_accents_emoji_and_later_references() {
        let text = "Médité 🙏 Éph 4:5, puis v. 6 🙏 et versets 7, 8.\n\nJean 3:16 (v. 17) 🕊️ v. 18, Jean 4:1";
        let got: Vec<(&str, Vec<String>, bool)> = detect(text)
            .iter()
            .map(|d| {
                let names = d.passages.iter().map(|p| p.display(Lang::En)).collect();
                (&text[d.start..d.end], names, d.inferred)
            })
            .collect();
        let of = |written, names: &[&str], inferred| {
            let names = names.iter().map(|n| n.to_string()).collect();
            (written, names, inferred)
        };
        assert_eq!(
            got,
            vec![
                of("Éph 4:5", &["Ephesians 4:5"], false),
                of("v. 6", &["Ephesians 4:6"], true),
                of("versets 7, 8", &["Ephesians 4:7", "Ephesians 4:8"], true),
                of("Jean 3:16", &["John 3:16"], false),
                of("v. 17", &["John 3:17"], true),
                of("v. 18", &["John 3:18"], true),
                of("Jean 4:1", &["John 4:1"], false),
            ]
        );
    }

    #[test]
    fn inside_wikilink_still_detected() {
        assert_eq!(refs("[[John 3:16]]"), vec!["John 3:16"]);
    }

    #[test]
    fn a_picture_named_like_a_passage_is_not_one() {
        // Pictures are named after their document (ADR 0019), and "1 john 3"
        // passes the digit-first rule, so the file name must be stepped over.
        assert!(refs("![[Attachments/1 john 3 notes.png]]").is_empty());
        assert!(refs("![[Attachments/1 john 3 notes.png|300]]").is_empty());
        assert!(refs("![Map](Attachments/1 John 3.png)").is_empty());
        // The rest of the line is still read.
        assert_eq!(refs("![[1 john 3.jpg]] see John 3:16"), vec!["John 3:16"]);
        // A document named like a Passage is not a Picture.
        assert_eq!(refs("[[1 John 3]]"), vec!["1 John 3"]);
    }

    /// The last verse of six chapters was missing from the versification, so
    /// neither a Passage naming it nor a range up to it was detected.
    #[test]
    fn the_last_verse_of_chapters_that_were_one_short() {
        for (text, passage) in [
            ("Matthew 2:23", "Matthew 2:23"),
            ("Mt 22:46", "Matthew 22:46"),
            ("Matthieu 26:75", "Matthew 26:75"),
            ("Mark 4:41", "Mark 4:41"),
            ("Mr 7:37", "Mark 7:37"),
            ("Marc 8:38", "Mark 8:38"),
        ] {
            assert_eq!(refs(text), vec![passage], "{text}");
        }
        assert_eq!(refs("Matthew 26:69-75"), vec!["Matthew 26:69-75"]);
        assert_eq!(refs("Mark 4:35-41"), vec!["Mark 4:35-41"]);
        // The verse after the last one is still no Passage.
        assert!(refs("Matthew 2:24").is_empty());
        assert!(refs("Mark 8:39").is_empty());
    }

    /// Four chapters keep one verse more than the King James Version on
    /// purpose (see `versification.rs`): shortened, a Passage naming that
    /// verse would no longer be detected.
    #[test]
    fn the_extra_verses_the_versification_keeps() {
        for text in [
            "1 Samuel 20:43",
            "1 Kings 22:54",
            "3 John 1:15",
            "Revelation 12:18",
        ] {
            assert_eq!(refs(text).len(), 1, "{text}");
        }
        assert!(refs("Revelation 12:19").is_empty());
    }
}
