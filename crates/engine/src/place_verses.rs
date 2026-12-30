//! The verses that name a Place, for its page (spec #502): read from the
//! bundled list of Bible places through the Place's `bible_place` ID, and
//! never copied into the Vault. They are not Mentions: nothing here enters
//! the index, so Coverage, the Graph, Backlinks and Candidates know nothing
//! of them.

use crate::vault::Vault;
use serde::Serialize;

/// The verses of one Book that name a Place, canonical order.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct BookVerses {
    pub book: u8,
    pub verses: Vec<PlaceVerse>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct PlaceVerse {
    pub chapter: u16,
    pub verse: u16,
    /// A document of the Vault cites it, as Coverage counts it: a Passage
    /// that takes it in counts, a whole Chapter too.
    pub cited: bool,
}

/// The verses naming the place `id` leads to in the list (its own ID, or that
/// of a row merged into it), by Book in canonical order. Empty for an ID no
/// entry has, and for an entry with no verses.
pub fn place_verses(v: &Vault, id: &str) -> crate::Result<Vec<BookVerses>> {
    let named = crate::gazetteer::verses_of(id);
    if named.is_empty() {
        return Ok(vec![]);
    }
    let cited = v.cited_among(named)?;
    Ok(named
        .chunk_by(|a, b| a.book() == b.book())
        .map(|verses| BookVerses {
            book: verses[0].book(),
            verses: verses
                .iter()
                .map(|n| PlaceVerse {
                    chapter: n.chapter(),
                    verse: n.verse(),
                    cited: cited.contains(n),
                })
                .collect(),
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::index::GraphLevel;
    use crate::query::{Answer, Query};
    use crate::scripture::Lang;
    use std::fs;

    const CORINTH: &str = "a6f437a";
    const JERUSALEM: &str = "a15257a";

    /// A Vault with Corinth's page (`corinth`) and a Note per `(id, body)`.
    fn vault(notes: &[(&str, &str)]) -> (tempfile::TempDir, Vault) {
        let dir = tempfile::tempdir().unwrap();
        let write = |id: &str, text: String| {
            fs::write(dir.path().join(format!("{id}.md")), text).unwrap();
        };
        write(
            "Corinth",
            format!("---\nid: corinth\ntype: place\nbible_place: {CORINTH}\n---\nA port.\n"),
        );
        for (id, body) in notes {
            write(id, format!("---\nid: {id}\n---\n{body}\n"));
        }
        let data = dir.path().join(".data");
        let v = Vault::open(dir.path().join("."), &data, Lang::En).unwrap();
        (dir, v)
    }

    /// `(book, chapter, verse)` of each verse, in the order answered.
    fn verses(v: &Vault, id: &str, cited_only: bool) -> Vec<(u8, u16, u16)> {
        place_verses(v, id)
            .unwrap()
            .iter()
            .flat_map(|b| b.verses.iter().map(move |x| (b.book, x)))
            .filter(|(_, x)| x.cited || !cited_only)
            .map(|(b, x)| (b, x.chapter, x.verse))
            .collect()
    }

    #[test]
    fn a_place_s_verses_come_by_book_in_canonical_order() {
        let (_dir, v) = vault(&[]);
        let books = place_verses(&v, CORINTH).unwrap();
        let counts: Vec<_> = books.iter().map(|b| (b.book, b.verses.len())).collect();
        assert_eq!(counts, [(44, 6), (46, 1), (47, 3), (55, 1)]);
        assert_eq!(
            verses(&v, CORINTH, false)[..8],
            [
                (44, 18, 1),
                (44, 18, 8),
                (44, 18, 11),
                (44, 18, 12),
                (44, 18, 18),
                (44, 19, 1),
                (46, 1, 2),
                (47, 1, 1),
            ]
        );
        let jerusalem = verses(&v, JERUSALEM, false);
        assert_eq!(jerusalem.len(), 955);
        assert!(jerusalem.is_sorted());
    }

    #[test]
    fn the_id_of_a_merged_row_gives_its_place_s_verses() {
        // Bethlehem 3 is offered as Bethlehem 2.
        let (_dir, v) = vault(&[]);
        let all = [(6, 19, 15), (7, 12, 8), (7, 12, 10)];
        assert_eq!(verses(&v, "a308715", false), all);
        assert_eq!(verses(&v, "ab1a343", false), all);
    }

    #[test]
    fn no_verses_without_an_entry_or_for_one_that_has_none() {
        let (_dir, v) = vault(&[]);
        for id in ["", "nope", "synesis-israel", "synesis-judah"] {
            assert_eq!(place_verses(&v, id).unwrap(), [], "{id:?}");
        }
    }

    #[test]
    fn a_verse_a_document_cites_is_marked_as_coverage_counts_it() {
        let (_dir, v) = vault(&[
            (
                "one",
                "Crispus believes in Acts 18:8, and Acts 18:9 comes next.",
            ),
            (
                "two",
                "A whole chapter: 2 Corinthians 10. And Acts 18:10-12.",
            ),
        ]);
        let cited = verses(&v, CORINTH, true);
        assert_eq!(
            cited,
            [(44, 18, 8), (44, 18, 11), (44, 18, 12), (47, 10, 14)]
        );
        // Each verse is marked when, and only when, Coverage counts it.
        for (b, c, n) in verses(&v, CORINTH, false) {
            let counted = v.verse_coverage(b, c).unwrap().iter().any(|(x, _)| *x == n);
            assert_eq!(cited.contains(&(b, c, n)), counted, "{b} {c}:{n}");
        }
    }

    #[test]
    fn the_verses_are_not_mentions() {
        // The Note cites a verse naming Corinth, and nothing else ties the two.
        let (_dir, v) = vault(&[("one", "Crispus believes in Acts 18:8.")]);
        assert_eq!(verses(&v, CORINTH, false).len(), 11);

        let Answer::Coverage(cells) = v.query(Query::Coverage).unwrap() else {
            panic!()
        };
        let cells: Vec<_> = cells.iter().map(|c| (c.book, c.chapter, c.count)).collect();
        assert_eq!(cells, [(44, 18, 1)]);

        let level = GraphLevel::Verse;
        let Answer::Graph(g) = v.query(Query::Graph { level }).unwrap() else {
            panic!()
        };
        let edges: Vec<_> = g.edges.iter().map(|e| (&*e.source, &*e.target)).collect();
        assert_eq!(edges, [("one", "s:44:18:8")]);

        let id = || "corinth".to_string();
        let Answer::Backlinks(b) = v.query(Query::Backlinks { id: id() }).unwrap() else {
            panic!()
        };
        assert!(b.is_empty());
        let (id, limit) = (id(), 50);
        let Answer::Candidates(c) = v.query(Query::Candidates { id, limit }).unwrap() else {
            panic!()
        };
        assert_eq!(c.total, 0);
        assert_eq!(v.cited_verses("corinth").unwrap(), []);
    }
}
