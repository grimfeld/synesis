//! The links by path that follow a Merge, rewritten without breaking what
//! they are written in: a Property's quoted value, a table's cell.

use super::super::{rewrite_links_named, rewrite_path_links};
use super::frontmatter;
use crate::document;
use crate::index::norm;
use regex::{Captures, Regex};
use serde_json::Value;
use std::sync::LazyLock;

/// A plain link, by a name and not a path.
static PLAIN_LINK: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"\[\[\s*(?P<name>[^\[\]|#/\n]+?)\s*(?P<anchor>#[^\]|]*)?(?:\|(?P<words>[^\]]*))?\]\]",
    )
    .unwrap()
});

/// Where links to the removed page go.
pub(super) struct Follow<'a> {
    pub old_path: &'a str,
    /// The removed page's file name, when links by it lose their page too.
    pub stem: Option<&'a str>,
    /// Its title and Aliases that would open some other page once it is gone,
    /// normalised: plain links by them follow by path.
    pub names: Vec<String>,
    pub new_path: &'a str,
    /// The words a link that has none of its own showed.
    pub title: &'a str,
}

/// How the path and the title are written inside a value: as they are, in
/// single quotes, in double quotes.
const WRITTEN: [fn(&str) -> String; 3] = [
    |s| s.to_string(),
    |s| s.replace('\'', "''"),
    |s| s.replace('\\', "\\\\").replace('"', "\\\""),
];

impl Follow<'_> {
    /// `text` with its links to the removed page pointing at the kept one. A
    /// link keeps the words it showed: its own, else the title is added, but
    /// where that would break it (a table's cell, which `|` ends). `Err` is
    /// the Property whose links cannot follow with every value still reading
    /// as it did.
    pub fn follow(&self, text: &str) -> Result<String, String> {
        let offset = document::split_frontmatter(text).1;
        let (head, body) = text.split_at(offset);
        Ok(self.in_frontmatter(head)? + &self.in_body(body))
    }

    fn rewrite(&self, text: &str, written: fn(&str) -> String, title: bool) -> String {
        let to = written(self.new_path);
        let title = title.then(|| written(self.title));
        let words = |w: Option<&str>| w.map(str::to_string).or_else(|| title.clone());
        // The names first: what the others write is by path already.
        let text = self.rewrite_names(text, &to, title.is_some());
        let text = rewrite_path_links(&text, self.old_path, &to, words);
        match self.stem {
            Some(stem) => rewrite_links_named(&text, stem, &to, words).into_owned(),
            None => text.into_owned(),
        }
    }

    /// Plain links by one of `names`, pointed at `to`. One with no words of
    /// its own showed the name as written there, so that is what it keeps.
    fn rewrite_names(&self, text: &str, to: &str, add_words: bool) -> String {
        if self.names.is_empty() {
            return text.to_string();
        }
        let to = to.trim_end_matches(".md");
        PLAIN_LINK
            .replace_all(text, |c: &Captures| {
                let name = &c["name"];
                // As it reads, in quotes or not.
                let ours = [
                    name.to_string(),
                    name.replace("''", "'"),
                    name.replace("\\\"", "\"").replace("\\\\", "\\"),
                ]
                .iter()
                .any(|n| self.names.contains(&norm(n)));
                if !ours {
                    return c[0].to_string();
                }
                let anchor = c.name("anchor").map_or("", |m| m.as_str());
                match c.name("words").map(|m| m.as_str()) {
                    Some(words) => format!("[[{to}{anchor}|{words}]]"),
                    None if add_words => format!("[[{to}{anchor}|{name}]]"),
                    None => format!("[[{to}{anchor}]]"),
                }
            })
            .into_owned()
    }

    /// Whether the title can be a link's words: a bracket would end the link.
    fn title_fits(&self) -> bool {
        !self.title.contains(['[', ']', '\n'])
    }

    fn in_body(&self, body: &str) -> String {
        if self.rewrite(body, WRITTEN[0], false) == body {
            return body.to_string();
        }
        // Tables and what is between them, in turn.
        let mut out = String::with_capacity(body.len());
        let mut rest = String::new();
        let mut block = String::new();
        let mut flush = |block: &mut String, rest: &mut String, end: bool| {
            let table = block.lines().any(is_table_rule);
            if !table {
                rest.push_str(block);
            }
            if table || end {
                out.push_str(&self.rewrite(rest, WRITTEN[0], self.title_fits()));
                rest.clear();
            }
            if table {
                out.push_str(&self.rewrite(block, WRITTEN[0], false));
            }
            block.clear();
        };
        for line in body.split_inclusive('\n') {
            block.push_str(line);
            if line.trim().is_empty() {
                flush(&mut block, &mut rest, false);
            }
        }
        flush(&mut block, &mut rest, true);
        out
    }

    /// Line by line, each written the first way every Property still reads as
    /// it did but for the links: with the title as words, else without.
    fn in_frontmatter(&self, head: &str) -> Result<String, String> {
        let before = Value::Object(frontmatter(head));
        let as_is = |s: &str| self.rewrite(s, WRITTEN[0], self.title_fits());
        if before.as_object().is_none_or(|m| m.is_empty()) {
            // Nothing reads there to begin with.
            return Ok(as_is(head));
        }
        let with_title = |v: &Value| map_links(v, &as_is);
        let without_words = |v: &Value| {
            map_links(v, &|s| {
                let s = self.rewrite(s, WRITTEN[0], false);
                rewrite_links_named(&s, self.new_path, self.new_path, |_| None).into_owned()
            })
        };
        let (titled, bare) = (with_title(&before), without_words(&before));
        let mut lines: Vec<String> = head.split_inclusive('\n').map(str::to_string).collect();
        for i in 0..lines.len() {
            let line = lines[i].clone();
            if !line.contains("[[") || self.rewrite(&line, WRITTEN[0], false) == line {
                continue;
            }
            let fits = [true, false]
                .into_iter()
                .filter(|title| !title || self.title_fits())
                .flat_map(|title| WRITTEN.map(|w| (w, title)))
                .any(|(written, title)| {
                    lines[i] = self.rewrite(&line, written, title);
                    let now = Value::Object(frontmatter(&lines.concat()));
                    if title {
                        with_title(&now) == titled
                    } else {
                        without_words(&now) == bare
                    }
                });
            if !fits {
                lines[i] = line;
                return Err(key_of(&lines, i));
            }
        }
        Ok(lines.concat())
    }
}

/// The row under a table's header: `| --- | :-: |`.
fn is_table_rule(line: &str) -> bool {
    line.contains('|')
        && line.contains('-')
        && line
            .chars()
            .all(|c| matches!(c, '|' | '-' | ':' | '>') || c.is_whitespace())
}

/// The Property line `i` of a frontmatter block belongs to.
fn key_of(lines: &[String], i: usize) -> String {
    lines[..=i]
        .iter()
        .rev()
        .filter(|l| !l.starts_with([' ', '\t', '-', '#', ']', '}']))
        .find_map(|l| l.split_once(':'))
        .map_or_else(String::new, |(k, _)| {
            k.trim().trim_matches(['"', '\'']).to_string()
        })
}

/// `v` with `f` applied to each text that holds a link. A link written bare,
/// `[[Troas]]`, is a list in a list to YAML and a link to the app.
fn map_links(v: &Value, f: &dyn Fn(&str) -> String) -> Value {
    if let Some(s) = bare_link(v) {
        let to = f(&format!("[[{s}]]"));
        let to = to.trim_start_matches("[[").trim_end_matches("]]");
        return serde_json::json!([[to]]);
    }
    match v {
        Value::String(s) if s.contains("[[") => Value::String(f(s)),
        Value::Array(a) => a.iter().map(|x| map_links(x, f)).collect(),
        Value::Object(m) => Value::Object(
            m.iter()
                .map(|(k, x)| (k.clone(), map_links(x, f)))
                .collect(),
        ),
        other => other.clone(),
    }
}

fn bare_link(v: &Value) -> Option<&str> {
    match v.as_array()?.as_slice() {
        [Value::Array(inner)] => match inner.as_slice() {
            [Value::String(s)] => Some(s),
            _ => None,
        },
        _ => None,
    }
}
