//! Linking the Vault's Places to the Bible places list (PLAN §50): the
//! matches for every Place without an ID, for the user to review; the write
//! that adds only what each one is missing; and its Undo.

use crate::document::{self, DocType};
use crate::gazetteer::GazetteerHit;
use crate::vault::Vault;
use crate::Result;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

/// A Place without an ID and the Bible places it may be.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PlaceLink {
    /// The Place's document ID.
    pub id: String,
    pub title: String,
    /// The Bible places of its name it may be, the most-mentioned first,
    /// each with its verses.
    pub choices: Vec<GazetteerHit>,
    /// The ID of the one its name and position say it is, ticked in the
    /// review; `None` when the name is shared or there is no position.
    pub ticked: Option<String>,
}

/// The Bible place the user picked for one of their Places.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PlacePick {
    /// The Place's document ID.
    pub id: String,
    /// The picked Bible place's ID.
    pub bible_place: String,
}

/// A Place the link wrote, with its text before and after, for Undo.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct LinkedPlace {
    pub id: String,
    pub title: String,
    pub before: String,
    pub after: String,
}

/// A Place by ID and title, as a result names it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct NamedPlace {
    pub id: String,
    pub title: String,
}

/// What linking wrote, and the Places it left alone: gone, no longer a
/// Place, given an ID since the review, or a write that failed.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct PlaceLinkResult {
    pub linked: Vec<LinkedPlace>,
    pub skipped: Vec<NamedPlace>,
    /// Linked Places whose Aliases it did not add: their list is written in
    /// a shape (a single name, a list over several lines) it cannot add to
    /// without rewriting what the user wrote.
    pub no_alias: Vec<NamedPlace>,
}

/// What Undo put back, and the Places it left alone because they changed
/// since the link (or could not be written).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct PlaceUndoResult {
    pub restored: Vec<String>,
    pub kept: Vec<NamedPlace>,
}

impl Vault {
    /// The Places without an ID that the Bible places list has a match for,
    /// by title; only those in `only` when given. Read-only.
    pub fn place_links(&self, only: Option<&[String]>) -> Result<Vec<PlaceLink>> {
        let mut out = Vec::new();
        for p in self.vault_places()? {
            if only.is_some_and(|ids| !ids.contains(&p.doc)) {
                continue;
            }
            let Some((choices, sure)) = crate::gazetteer::link_choices(&p) else {
                continue;
            };
            let Some(doc) = self.get(&p.doc)? else {
                continue;
            };
            out.push(PlaceLink {
                ticked: sure.then(|| choices[0].id.clone()),
                id: doc.id,
                title: doc.title,
                choices,
            });
        }
        out.sort_by(|a, b| {
            let key = |l: &PlaceLink| crate::names::normalize(&l.title);
            key(a).cmp(&key(b)).then_with(|| a.id.cmp(&b.id))
        });
        Ok(out)
    }

    /// Write the picks the user confirmed. Adds `bible_place` and, only where
    /// missing, the position, modern name, kind and the place's names as
    /// Aliases; never changes a title, the text, or a value already there.
    pub fn link_places(&mut self, picks: &[PlacePick]) -> PlaceLinkResult {
        let mut result = PlaceLinkResult::default();
        for pick in picks {
            match self.link_place(pick) {
                Some((done, alias_added)) => {
                    if !alias_added {
                        result.no_alias.push(NamedPlace {
                            id: done.id.clone(),
                            title: done.title.clone(),
                        });
                    }
                    result.linked.push(done);
                }
                None => result.skipped.push(NamedPlace {
                    id: pick.id.clone(),
                    title: self
                        .get(&pick.id)
                        .ok()
                        .flatten()
                        .map_or_else(|| pick.id.clone(), |d| d.title),
                }),
            }
        }
        result
    }

    /// One pick, re-read from disk and checked again: `None` when it is not
    /// written; else what was written, and whether its Aliases were added.
    fn link_place(&mut self, pick: &PlacePick) -> Option<(LinkedPlace, bool)> {
        let hit = crate::gazetteer::by_id(&pick.bible_place)?;
        let view = self.read(&pick.id).ok()?;
        let fm = &view.frontmatter;
        if view.summary.doc_type != DocType::Place || !missing(fm, "bible_place") {
            return None;
        }
        let mut text = view.text.clone();
        let mut add = |key: &str, yaml: String| {
            if missing(fm, key) {
                text = document::set_frontmatter_yaml(&text, key, Some(&yaml));
            }
        };
        add("bible_place", document::yaml_str(&hit.id));
        if missing(fm, "lat") && missing(fm, "lon") {
            add("lat", hit.lat.to_string());
            add("lon", hit.lon.to_string());
        }
        if !hit.modern_name.trim().is_empty() {
            add("modern_name", document::yaml_str(&hit.modern_name));
        }
        if let Some(kind) = &hit.kind {
            add("kind", document::yaml_str(kind));
        }
        // Its names in both languages that the Place is not called by yet,
        // case aside (accents count), as a new Place's Aliases are (PLAN §43).
        let mut have = document::string_list(fm.get("aliases"));
        have.extend(document::string_list(fm.get("alias")));
        have.push(view.summary.title.clone());
        let plain = crate::gazetteer::plain_name(&hit.name);
        let wanted = std::iter::once(plain)
            .chain(hit.name_fr.as_deref())
            .map(String::from);
        let names = document::new_names(&have, wanted);
        // A list it cannot add to without rewriting is left as it is, and said.
        let alias_added = match document::append_to_list(&text, "aliases", &names) {
            Some(next) => {
                text = next;
                true
            }
            None => false,
        };
        self.write(&pick.id, &text).ok()?;
        Some((
            LinkedPlace {
                id: view.summary.id,
                title: view.summary.title,
                before: view.text,
                after: text,
            },
            alias_added,
        ))
    }

    /// Undo a link: put back each Place's text from before it, unless the
    /// file changed since, which is left alone and named.
    pub fn undo_link_places(&mut self, linked: &[LinkedPlace]) -> PlaceUndoResult {
        let mut result = PlaceUndoResult::default();
        for l in linked {
            let unchanged = self.read(&l.id).is_ok_and(|v| v.text == l.after);
            if unchanged && self.write(&l.id, &l.before).is_ok() {
                result.restored.push(l.id.clone());
            } else {
                result.kept.push(NamedPlace {
                    id: l.id.clone(),
                    title: l.title.clone(),
                });
            }
        }
        result
    }
}

/// Whether a Property is missing: absent, null, or empty text.
fn missing(fm: &Map<String, Value>, key: &str) -> bool {
    match fm.get(key) {
        None | Some(Value::Null) => true,
        Some(Value::String(s)) => s.trim().is_empty(),
        Some(_) => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Lang;
    use std::fs;
    use std::path::Path;

    fn place(dir: &Path, name: &str, text: &str) {
        fs::create_dir_all(dir.join("Places")).unwrap();
        fs::write(dir.join("Places").join(name), text).unwrap();
    }

    fn open(dir: &Path) -> Vault {
        Vault::open(dir.join("."), &dir.join(".data"), Lang::En).unwrap()
    }

    fn choices(l: &PlaceLink) -> Vec<&str> {
        l.choices.iter().map(|h| h.id.as_str()).collect()
    }

    #[test]
    fn a_place_is_ticked_only_when_its_name_fits_and_its_position_is_close() {
        let dir = tempfile::tempdir().unwrap();
        let d = dir.path();
        // Name and position: Antioch in Pisidia, though two places share the name.
        place(
            d,
            "pisidia.md",
            "---\ntype: place\ntitle: Antioch\nlat: 38.30\nlon: 31.19\n---\n",
        );
        // A shared name and no position: both, nothing ticked.
        place(
            d,
            "antioch.md",
            "---\ntype: place\ntitle: Antiochia\naliases: [Antioch]\n---\n",
        );
        // Within 50 km of both Jerichos: both, nothing ticked.
        place(
            d,
            "jericho.md",
            "---\ntype: place\ntitle: Jericho\nlat: 31.86\nlon: 35.44\n---\n",
        );
        // Its own name, no position: the one choice, not ticked.
        place(d, "sinai.md", "---\ntype: place\ntitle: Mount Sinai\n---\n");
        // Already linked, or unknown to the list: not offered.
        place(
            d,
            "bethel.md",
            "---\ntype: place\ntitle: Bethel\nbible_place: a64f355\n---\n",
        );
        place(
            d,
            "atlantis.md",
            "---\ntype: place\ntitle: Atlantis\nlat: 1\nlon: 1\n---\n",
        );
        let v = open(d);

        let links = v.place_links(None).unwrap();
        let got: Vec<(&str, Vec<&str>, Option<&str>)> = links
            .iter()
            .map(|l| (l.title.as_str(), choices(l), l.ticked.as_deref()))
            .collect();
        assert_eq!(
            got,
            [
                ("Antioch", vec!["a6c704a"], Some("a6c704a")),
                ("Antiochia", vec!["ae41ab4", "a6c704a"], None),
                ("Jericho", vec!["a231f80", "aaf03fa"], None),
                ("Mount Sinai", vec!["abfba2a"], None),
            ]
        );
        // Each choice comes with its verses.
        assert!(links[1].choices.iter().all(|h| !h.first_verses.is_empty()));

        // Only the Places asked for.
        let sinai = links[3].id.clone();
        let one = v.place_links(Some(std::slice::from_ref(&sinai))).unwrap();
        assert_eq!(one.len(), 1);
        assert_eq!(one[0].id, sinai);
    }

    #[test]
    fn linking_adds_only_what_is_missing_and_undo_leaves_a_changed_file_alone() {
        let dir = tempfile::tempdir().unwrap();
        let d = dir.path();
        let antioch = "---\ntype: place\ntitle: Antioch\nkind: \"\"\nlat: 38.30\nlon: 31.19\nmodern_name: Yalvaç\naliases: []\n---\nWhere Paul spoke.\n";
        let sinai = "---\ntype: place\ntitle: Mount Sinai\naliases:\n  - Sinai\n---\nThe Law.\n";
        place(d, "antioch.md", antioch);
        place(d, "sinai.md", sinai);
        place(d, "jericho.md", "---\ntype: place\ntitle: Jericho\n---\n");
        place(d, "corinth.md", "---\ntype: place\ntitle: Corinth\n---\n");
        // Half a position: neither half is written.
        place(
            d,
            "bethel.md",
            "---\ntype: place\ntitle: Bethel\nlat: 31.93\n---\n",
        );
        // Its French name differs only by an accent: still an Alias, as a
        // new Place's would be.
        place(
            d,
            "hebron.md",
            "---\ntype: place\ntitle: Hebron\naliases: [HEBRON]\n---\n",
        );
        let mut v = open(d);
        let id = |v: &Vault, t: &str| v.resolve(t).unwrap().unwrap().id;
        let (a, s, j, c) = (
            id(&v, "Antioch"),
            id(&v, "Mount Sinai"),
            id(&v, "Jericho"),
            id(&v, "Corinth"),
        );
        let read = |f: &str| fs::read_to_string(d.join("Places").join(f)).unwrap();

        let (antioch, sinai, corinth) = (read("antioch.md"), read("sinai.md"), read("corinth.md"));
        // Jericho is given an ID by hand after the review.
        let jericho = read("jericho.md")
            .replace("title: Jericho\n", "title: Jericho\nbible_place: aaf03fa\n");
        v.write(&j, &jericho).unwrap();
        let pick = |id: &str, bp: &str| PlacePick {
            id: id.into(),
            bible_place: bp.into(),
        };
        let r = v.link_places(&[
            pick(&a, "a6c704a"),
            pick(&s, "abfba2a"),
            pick(&j, "a231f80"),
            // An ID the list does not have.
            pick(&c, "nowhere"),
            pick(&id(&v, "Hebron"), "a85151a"),
            pick(&id(&v, "Bethel"), "a64f355"),
        ]);
        assert_eq!(
            r.skipped
                .iter()
                .map(|p| p.title.as_str())
                .collect::<Vec<_>>(),
            ["Jericho", "Corinth"]
        );
        assert_eq!(r.linked.len(), 4);
        assert!(r.no_alias.is_empty());
        assert!(read("hebron.md").contains("aliases: [HEBRON, Hébron]\n"));
        let bethel = read("bethel.md");
        assert!(bethel.contains("bible_place: a64f355\n"));
        assert!(bethel.contains("lat: 31.93\n"));
        assert!(!bethel.contains("lon:"), "{bethel}");
        // The empty kind filled where it was; the rest kept as written.
        assert_eq!(
            read("antioch.md"),
            antioch
                .replace("kind: \"\"\n", "kind: settlement\n")
                .replace(
                    "aliases: []\n",
                    "aliases: [Antioche]\nbible_place: a6c704a\n"
                )
        );
        assert_eq!(
            read("sinai.md"),
            sinai.replace(
                "  - Sinai\n",
                "  - Sinai\n  - Mont Sinaï\nbible_place: abfba2a\nlat: 28.5397\nlon: 33.9733\nmodern_name: Jebel Musa\nkind: mountain\n"
            )
        );
        assert!(read("jericho.md").contains("bible_place: aaf03fa\n"));
        assert_eq!(read("corinth.md"), corinth);
        let linked = r.linked.clone();
        assert_eq!(linked[0].before, antioch);
        assert_eq!(
            v.place_links(None)
                .unwrap()
                .iter()
                .filter(|l| l.id == a || l.id == s)
                .count(),
            0
        );

        // Antioch is edited after the link: Undo leaves it and names it.
        let edited = read("antioch.md").replace("Where Paul spoke.", "Where Paul preached.");
        v.write(&a, &edited).unwrap();
        let u = v.undo_link_places(&linked);
        assert_eq!(u.restored.len(), 3);
        assert!(u.restored.contains(&s));
        assert_eq!(
            u.kept,
            [NamedPlace {
                id: a.clone(),
                title: "Antioch".into()
            }]
        );
        assert_eq!(read("sinai.md"), sinai);
        assert_eq!(read("antioch.md"), edited);
    }

    #[test]
    fn a_region_is_ticked_only_when_its_position_is_close() {
        let dir = tempfile::tempdir().unwrap();
        let d = dir.path();
        // Achaia is a region only one Bible place is called.
        place(
            d,
            "achaia.md",
            "---\ntype: place\ntitle: Achaia\nlat: 38.5\nlon: 22.4\n---\n",
        );
        // Abilene too, but this one is put in Jerusalem, far from it.
        place(
            d,
            "abilene.md",
            "---\ntype: place\ntitle: Abilene\nlat: 31.77\nlon: 35.23\n---\n",
        );
        let v = open(d);
        let links = v.place_links(None).unwrap();
        let got: Vec<(&str, Vec<&str>, Option<&str>)> = links
            .iter()
            .map(|l| (l.title.as_str(), choices(l), l.ticked.as_deref()))
            .collect();
        assert_eq!(
            got,
            [
                ("Abilene", vec!["a498faa"], None),
                ("Achaia", vec!["aef4242"], Some("aef4242")),
            ]
        );
    }

    #[test]
    fn an_alias_list_it_cannot_add_to_without_rewriting_is_kept_and_said() {
        let dir = tempfile::tempdir().unwrap();
        let d = dir.path();
        // A single name, and a list over several lines.
        let hebron = "---\ntype: place\ntitle: Hebron\naliases: Mamre\n---\n";
        let antioch = "---\ntype: place\ntitle: Antioch\naliases: [Antiochia,\n  Yalvaç]\n---\n";
        // A single name that is already its other name: nothing to add.
        let sinai = "---\ntype: place\ntitle: Mount Sinai\naliases: Mont Sinaï\n---\n";
        place(d, "hebron.md", hebron);
        place(d, "antioch.md", antioch);
        place(d, "sinai.md", sinai);
        let mut v = open(d);
        let id = |v: &Vault, t: &str| v.resolve(t).unwrap().unwrap().id;
        let (h, a, s) = (id(&v, "Hebron"), id(&v, "Antioch"), id(&v, "Mount Sinai"));
        let read = |f: &str| fs::read_to_string(d.join("Places").join(f)).unwrap();
        let pick = |id: &str, bp: &str| PlacePick {
            id: id.into(),
            bible_place: bp.into(),
        };
        let r = v.link_places(&[
            pick(&h, "a85151a"),
            pick(&a, "a6c704a"),
            pick(&s, "abfba2a"),
        ]);
        assert_eq!(r.linked.len(), 3);
        assert!(r.skipped.is_empty());
        assert_eq!(
            r.no_alias,
            [
                NamedPlace {
                    id: h.clone(),
                    title: "Hebron".into()
                },
                NamedPlace {
                    id: a.clone(),
                    title: "Antioch".into()
                },
            ]
        );
        // Linked, the Aliases as the user wrote them.
        let hebron_now = read("hebron.md");
        assert!(hebron_now.contains("bible_place: a85151a\n"));
        assert!(hebron_now.contains("aliases: Mamre\n"), "{hebron_now}");
        let antioch_now = read("antioch.md");
        assert!(antioch_now.contains("bible_place: a6c704a\n"));
        assert!(
            antioch_now.contains("aliases: [Antiochia,\n  Yalvaç]\n"),
            "{antioch_now}"
        );
        assert!(read("sinai.md").contains("aliases: Mont Sinaï\n"));
    }
}
