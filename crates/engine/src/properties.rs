//! Property schema (ADR 0006): one type per property name, vault-wide, kept
//! in `.bible-study/properties.json` so it travels with the folder. Built-in
//! names are pre-declared; unknown names are text.

use crate::Result;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

pub const FILE_NAME: &str = "properties.json";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PropertyType {
    /// Free text.
    Text,
    /// A number (latitude, a count).
    Number,
    /// A Date in the Bible's chronology, written as a reader would say it (ADR 0005).
    Date,
    /// A date in today's calendar, ISO 8601.
    Calendar,
    /// A `[[wikilink]]` to another document.
    Link,
    /// A list of texts or links.
    List,
    /// true / false.
    Checkbox,
}

impl PropertyType {
    pub const ALL: [PropertyType; 7] = [
        PropertyType::Text,
        PropertyType::Number,
        PropertyType::Date,
        PropertyType::Calendar,
        PropertyType::Link,
        PropertyType::List,
        PropertyType::Checkbox,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            PropertyType::Text => "text",
            PropertyType::Number => "number",
            PropertyType::Date => "date",
            PropertyType::Calendar => "calendar",
            PropertyType::Link => "link",
            PropertyType::List => "list",
            PropertyType::Checkbox => "checkbox",
        }
    }

    pub fn parse(s: &str) -> Option<PropertyType> {
        PropertyType::ALL.iter().copied().find(|t| t.as_str() == s)
    }
}

/// Names every vault knows, whether or not the schema file mentions them.
pub const BUILTIN: &[(&str, PropertyType)] = &[
    ("aliases", PropertyType::List),
    // Kinship (ADR 0027): the Characters this one descends from, the
    // generations between unknown. Stored on the descendant only.
    ("ancestors", PropertyType::List),
    // A Place's entry in the Bible places list, by its ID (ADR 0029). Ignored
    // on other types and when no entry has it; the Properties panel leaves it out.
    ("bible_place", PropertyType::Text),
    // A region Place's Border: the `.geojson` file beside it (ADR 0023).
    ("border", PropertyType::Link),
    ("born", PropertyType::Date),
    // Where a Character was born or died: a Tie at that Date (CONTEXT.md).
    ("born_place", PropertyType::Link),
    ("characters", PropertyType::List),
    // A URL, a vault-relative path, or empty for a Cover the app draws
    // (ADR 0012). Text either way: the path is a reference, not a Link.
    ("cover", PropertyType::Text),
    ("created", PropertyType::Calendar),
    ("date", PropertyType::Calendar),
    ("died", PropertyType::Date),
    ("died_place", PropertyType::Link),
    // A Composition's length in minutes, which the Delivery view counts down
    // from (PLAN §23.10).
    ("duration", PropertyType::Number),
    ("end", PropertyType::Date),
    // Kinship (ADR 0024): stored once, on the child or on either spouse.
    ("father", PropertyType::Link),
    // An Artifact's find (ADR 0038): the year, as text, so it never reaches
    // the Timeline; `found_at` is the Place.
    ("found", PropertyType::Text),
    ("found_at", PropertyType::Link),
    // The Passages an Artifact Holds, as the user typed them (CONTEXT.md,
    // Holds). Read as Passages for its page, never as Mentions.
    ("holds", PropertyType::List),
    // Where an Artifact is kept now, in the user's words: a museum, a library.
    ("kept_at", PropertyType::Text),
    ("kind", PropertyType::Text),
    // A Translation's language, in the user's own words: "Latin", "Hebrew
    // and Aramaic" (ADR 0037). No list to pick from.
    ("language", PropertyType::Text),
    ("lat", PropertyType::Number),
    ("locator", PropertyType::Text),
    ("lon", PropertyType::Number),
    // When and where an Artifact was made (ADR 0038): the dating the user
    // goes with, which may be a range, and the Place.
    ("made", PropertyType::Date),
    ("made_at", PropertyType::Link),
    // Descent (CONTEXT.md): the Translations this one was made from, stored
    // on the later one only; those made from it are read from the other side.
    ("made_from", PropertyType::List),
    ("modern_name", PropertyType::Text),
    ("mother", PropertyType::Link),
    ("occasion", PropertyType::Text),
    // An Event's overrule of where it shows (ADR 0028): on everyone's Timeline
    // or only on its Characters'. Written only when it differs from the count.
    ("on_all_timelines", PropertyType::Checkbox),
    // A Translation that is a text in the original languages, such as the
    // Masoretic Text (CONTEXT.md, Translation).
    ("original_text", PropertyType::Checkbox),
    ("parent", PropertyType::Link),
    ("place", PropertyType::Link),
    ("places", PropertyType::List),
    // A Place's possible sites of the user's own (ADR 0033), each written
    // `Har Karkom (30.28, 34.73)`; the list's are never copied here.
    ("possible_sites", PropertyType::List),
    // How sure the user is of its main site, where they overrule the list:
    // `well established`, `likely` or `uncertain`, in every language.
    ("site_certainty", PropertyType::Text),
    ("source", PropertyType::Link),
    // The Sources a Composition is drawing on (spec #205): wiki links whose
    // reading trails widen its Candidates.
    ("sources", PropertyType::List),
    ("spouses", PropertyType::List),
    ("start", PropertyType::Date),
    // Who made a Translation (CONTEXT.md, Translation): links to People, or
    // plain text such as "72 translators, by tradition". Searched, and read
    // from the other side for a Person's Translations.
    ("translators", PropertyType::List),
    ("url", PropertyType::Text),
];

/// Names the app owns; never offered for retyping.
pub const RESERVED: &[&str] = &["id", "type", "title", "tags"];

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct PropertySchema {
    /// Every known name and its type, built-ins included.
    pub types: BTreeMap<String, PropertyType>,
}

impl PropertySchema {
    pub fn builtin() -> PropertySchema {
        PropertySchema {
            types: BUILTIN.iter().map(|(k, t)| (k.to_string(), *t)).collect(),
        }
    }

    fn file(hidden_dir: &Path) -> PathBuf {
        hidden_dir.join(FILE_NAME)
    }

    /// Built-ins overlaid with whatever the schema file declares. A missing or
    /// unreadable file yields the built-ins.
    pub fn load(hidden_dir: &Path) -> PropertySchema {
        let mut schema = PropertySchema::builtin();
        if let Ok(text) = fs::read_to_string(Self::file(hidden_dir)) {
            if let Ok(stored) = serde_json::from_str::<PropertySchema>(&text) {
                for (k, t) in stored.types {
                    if !RESERVED.contains(&k.as_str()) {
                        schema.types.insert(k, t);
                    }
                }
            }
        }
        schema
    }

    /// Write only what differs from the built-ins, so the file stays small and
    /// built-in changes in later versions are picked up.
    pub fn save(&self, hidden_dir: &Path) -> Result<()> {
        let builtin = PropertySchema::builtin();
        let custom: BTreeMap<&String, &PropertyType> = self
            .types
            .iter()
            .filter(|(k, t)| builtin.types.get(*k) != Some(*t))
            .collect();
        // Stamped, so Pairing can tell the newest copy (ADR 0016).
        crate::config::write(
            hidden_dir,
            FILE_NAME,
            serde_json::json!({ "types": custom }),
        )
    }

    pub fn type_of(&self, name: &str) -> PropertyType {
        self.types.get(name).copied().unwrap_or(PropertyType::Text)
    }

    /// Declare or change a name's type. Reserved names are refused.
    pub fn set(&mut self, name: &str, t: PropertyType) -> Result<()> {
        let name = name.trim();
        if name.is_empty() || RESERVED.contains(&name) {
            return Err(crate::Error::Invalid(format!(
                "property name not allowed: {name:?}"
            )));
        }
        self.types.insert(name.to_string(), t);
        Ok(())
    }

    /// Names typed as a Date, for the index and the Timeline.
    pub fn date_names(&self) -> Vec<&str> {
        self.types
            .iter()
            .filter(|(_, t)| **t == PropertyType::Date)
            .map(|(k, _)| k.as_str())
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builtins_are_known_and_unknown_is_text() {
        let s = PropertySchema::builtin();
        assert_eq!(s.type_of("lat"), PropertyType::Number);
        assert_eq!(s.type_of("born"), PropertyType::Date);
        assert_eq!(s.type_of("source"), PropertyType::Link);
        assert_eq!(s.type_of("sources"), PropertyType::List);
        assert_eq!(s.type_of("duration"), PropertyType::Number);
        assert_eq!(s.type_of("on_all_timelines"), PropertyType::Checkbox);
        assert_eq!(s.type_of("born_place"), PropertyType::Link);
        assert_eq!(s.type_of("died_place"), PropertyType::Link);
        assert_eq!(s.type_of("whatever"), PropertyType::Text);
    }

    #[test]
    fn a_picked_place_names_its_bible_place_in_a_built_in_text_property() {
        // ADR 0029: `bible_place: ephesus`, plain text in every language.
        let s = PropertySchema::builtin();
        assert_eq!(s.types.get("bible_place"), Some(&PropertyType::Text));
    }

    #[test]
    fn the_users_sites_and_their_word_on_the_main_one_are_built_in() {
        // ADR 0033: a list of `Har Karkom (30.28, 34.73)`, and one of three words.
        let s = PropertySchema::builtin();
        assert_eq!(s.types.get("possible_sites"), Some(&PropertyType::List));
        assert_eq!(s.types.get("site_certainty"), Some(&PropertyType::Text));
    }

    #[test]
    fn save_writes_only_custom_names_and_load_overlays_them() {
        let dir = tempfile::tempdir().unwrap();
        let mut s = PropertySchema::builtin();
        s.set("anointed", PropertyType::Date).unwrap();
        s.set("modern_name", PropertyType::Text).unwrap(); // same as built-in: not written
        s.save(dir.path()).unwrap();
        let text = fs::read_to_string(dir.path().join(FILE_NAME)).unwrap();
        assert!(text.contains("\"anointed\": \"date\""), "{text}");
        assert!(!text.contains("modern_name"), "{text}");
        let loaded = PropertySchema::load(dir.path());
        assert_eq!(loaded.type_of("anointed"), PropertyType::Date);
        assert_eq!(loaded.type_of("lat"), PropertyType::Number);
        assert!(loaded.date_names().contains(&"anointed"));
    }

    #[test]
    fn reserved_names_and_bad_file_are_ignored() {
        let dir = tempfile::tempdir().unwrap();
        let mut s = PropertySchema::builtin();
        assert!(s.set("type", PropertyType::Number).is_err());
        assert!(s.set("  ", PropertyType::Number).is_err());
        fs::write(dir.path().join(FILE_NAME), "{not json").unwrap();
        assert_eq!(PropertySchema::load(dir.path()), PropertySchema::builtin());
        fs::write(
            dir.path().join(FILE_NAME),
            r#"{"types":{"tags":"number","x":"checkbox"}}"#,
        )
        .unwrap();
        let loaded = PropertySchema::load(dir.path());
        assert_eq!(loaded.type_of("tags"), PropertyType::Text);
        assert_eq!(loaded.type_of("x"), PropertyType::Checkbox);
    }
}
