//! Synesis engine: versification, Passage parsing, document parsing,
//! the SQLite index and the Vault itself. Everything that is not UI lives here
//! (see docs/adr/0004-rust-engine-react-ui.md).

pub mod announce;
pub mod api;
pub mod artifact;
pub mod attachments;
pub mod border;
pub mod canvas;
pub mod cloud;
pub mod config;
pub mod dashboard;
pub mod dates;
pub mod descent;
pub mod device_id;
pub mod document;
pub mod excerpt;
pub mod gazetteer;
pub mod hidden_places;
pub mod index;
pub mod kinship;
pub mod list_card;
pub mod merge_queue;
pub mod merge_text;
pub mod meta;
pub mod names;
#[cfg(feature = "p2p")]
pub mod p2p;
pub mod parser;
pub mod place_duplicates;
pub mod place_kinds;
pub mod place_links;
pub mod place_verses;
pub mod properties;
pub mod query;
pub mod rough_border;
pub mod scripture;
pub mod sites;
pub mod skin;
pub mod sync;
pub mod templates;
pub mod translators;
pub mod turns;
pub mod unlinked;
pub mod vault;
pub mod vault_path;
pub mod versification;
pub mod windows;

pub use scripture::{Lang, Passage, Unit, VerseId};
pub use vault::Vault;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("io: {0}")]
    Io(#[from] std::io::Error),
    #[error("sqlite: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("yaml: {0}")]
    Yaml(#[from] serde_yaml::Error),
    #[error("json: {0}")]
    Json(#[from] serde_json::Error),
    #[error("not found: {0}")]
    NotFound(String),
    #[error("invalid: {0}")]
    Invalid(String),
    /// A Merge failed, and `left` could not be put back as they were.
    #[error("{error}. Not put back: {}", left.iter().map(|f| f.path.as_str()).collect::<Vec<_>>().join(", "))]
    NotPutBack {
        error: String,
        left: Vec<vault::MergeFile>,
    },
}

pub type Result<T> = std::result::Result<T, Error>;
