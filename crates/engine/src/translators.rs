//! A Translation's translators (CONTEXT.md, Translation; spec #687): the
//! built-in List Property `translators`, whose items are links to People or
//! plain text. Search reads them as it reads an Artifact's Kept at, apart
//! from the page's text; a Person's Translations are the links read from the
//! other side (`Index::translations_by`). The file is never rewritten.

use crate::document::string_list;
use serde_json::{Map, Value};

/// The Property that names a Translation's translators.
pub const TRANSLATORS: &str = "translators";

/// The translators as search reads them: each item as a reader sees it (a
/// link's shown text, plain text as typed), joined by commas.
pub fn searched(fm: &Map<String, Value>) -> String {
    string_list(fm.get(TRANSLATORS))
        .iter()
        .map(|t| crate::excerpt::inline(t))
        .filter(|t| !t.is_empty())
        .collect::<Vec<_>>()
        .join(", ")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fm(v: Value) -> Map<String, Value> {
        let mut m = Map::new();
        m.insert(TRANSLATORS.into(), v);
        m
    }

    #[test]
    fn links_show_their_text_and_plain_text_stays_as_typed() {
        let list = serde_json::json!([
            "[[Jerome]]",
            "[[Jerome|Hieronymus]]",
            "",
            "72 translators, by tradition"
        ]);
        assert_eq!(
            searched(&fm(list)),
            "Jerome, Hieronymus, 72 translators, by tradition"
        );
        assert_eq!(searched(&fm("[[Tyndale]]".into())), "Tyndale");
        assert_eq!(searched(&Map::new()), "");
    }
}
