//! Synesis engine: versification, Passage parsing, document parsing,
//! the SQLite index and the Vault itself. Everything that is not UI lives here
//! (see docs/adr/0004-rust-engine-react-ui.md).

pub mod announce;
pub mod api;
pub mod attachments;
pub mod border;
pub mod canvas;
pub mod cloud;
pub mod config;
pub mod dates;
pub mod device_id;
pub mod document;
pub mod excerpt;
pub mod gazetteer;
pub mod index;
pub mod kinship;
pub mod merge_queue;
pub mod merge_text;
pub mod meta;
pub mod names;
#[cfg(feature = "p2p")]
pub mod p2p;
pub mod parser;
pub mod place_kinds;
pub mod properties;
pub mod query;
pub mod scripture;
pub mod skin;
pub mod sync;
#[cfg(feature = "p2p")]
pub mod sync_progress;
#[cfg(feature = "p2p")]
pub mod sync_state;
pub mod templates;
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
}

pub type Result<T> = std::result::Result<T, Error>;
