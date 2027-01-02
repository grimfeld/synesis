//! The Vault: a folder of markdown files plus the index that describes it.
//! All file access in the app goes through here (ADR 0004).

use crate::canvas::{self, Canvas};
use crate::cloud;
use crate::dashboard::{self, Dashboard};
use crate::document::{self, DocType, Link, ParsedDoc, TagRef};
use crate::index::{
    self, Backlink, CandidateList, CoverageCell, DocSummary, Graph, GraphLevel, Index, Linkable,
    SearchHit, UnlinkedMentions, UnresolvedLink,
};
use crate::meta::VaultMeta;
use crate::parser::Detected;
use crate::properties::{PropertySchema, PropertyType};
use crate::query::{Answer, Query};
use crate::scripture::{Lang, Passage, VerseId};
use crate::sync::{Arrived, HistoryPoint, Interrupt, MergeBatch, RemoteChange, Sync, Version};
use crate::templates;
use crate::unlinked;
use crate::vault_path::VaultPath;
use crate::{Error, Result};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::fs;
use std::ops::ControlFlow;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, UNIX_EPOCH};

mod dashboards;
mod place_merge;
pub use place_merge::{
    MergeChange, MergeChoices, MergeConflict, MergeDone, MergeFile, MergeOutcome, MergePreview,
    MergeSide, MergeUndo, MergeUndone, WrittenFile,
};

pub const HIDDEN_DIR: &str = ".bible-study";

/// Whether a vault-relative path names a document `scan` would index: a
/// `.md` file reached through plain, visible folder names. Rejects anything
/// that could resolve outside the vault (`..`, an absolute path, a Windows
/// drive or stream `:`, a backslash) or into hidden folders such as
/// `.bible-study`.
pub fn is_document_path(rel: &str) -> bool {
    rel.ends_with(".md")
        && !rel.contains('\\')
        && !rel.contains(':')
        && rel
            .split('/')
            .all(|seg| !seg.is_empty() && !seg.starts_with('.'))
}

/// What [`Vault::write_from`] wrote.
#[derive(Debug, Clone)]
pub struct Saved {
    pub view: DocumentView,
    /// The file had changed since the editor's base: the save was merged with it.
    pub outside: Option<OutsideEdit>,
}

/// An edit the file held that the editor had not seen: the file went from
/// `base` to `file` while the user typed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OutsideEdit {
    pub base: String,
    pub file: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DocumentView {
    pub summary: DocSummary,
    pub text: String,
    pub frontmatter: Map<String, Value>,
    pub body_offset: usize,
    pub links: Vec<Link>,
    pub tags: Vec<TagRef>,
    pub references: Vec<Detected>,
}

/// A Place with no kind that the gazetteer can give one (PLAN §27.13).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct KindSuggestion {
    pub id: String,
    pub title: String,
    pub kind: String,
}

/// What "Fill in kinds" wrote, and which Places it left alone because they
/// gained a kind (or vanished) between the suggestion and the write.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct FillResult {
    pub filled: Vec<String>,
    pub skipped: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultInfo {
    pub root: String,
    pub documents: u32,
    /// What this Vault is and what to call it (ADR 0014).
    pub meta: VaultMeta,
    /// What each document type is, so the UI asks rather than restates.
    pub doc_types: Vec<DocTypeInfo>,
}

/// What the engine knows about one document type.
///
/// The UI used to keep six arrays of its own saying which types are Subjects,
/// which open in the editor, which may be created and so on — facts the engine
/// already computes, mirrored by hand and drifting quietly. It sends them
/// instead. The table is the same for every vault, so it rides along with
/// `VaultInfo` and is in the store before the first view renders.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DocTypeInfo {
    #[serde(rename = "type")]
    pub doc_type: DocType,
    pub is_scripture: bool,
    pub is_subject: bool,
    pub is_hub: bool,
    pub is_writing: bool,
    pub is_creatable: bool,
    pub is_linkable_target: bool,
    pub folder: String,
}

impl DocTypeInfo {
    fn of(t: DocType) -> Self {
        DocTypeInfo {
            doc_type: t,
            is_scripture: t.is_scripture(),
            is_subject: t.is_subject(),
            is_hub: t.is_hub(),
            is_writing: t.is_writing(),
            is_creatable: t.is_creatable(),
            is_linkable_target: t.is_linkable_target(),
            folder: t.default_folder().to_string(),
        }
    }

    /// Every type the app knows, in the order the UI offers them.
    pub fn all() -> Vec<DocTypeInfo> {
        DocType::ALL.iter().copied().map(DocTypeInfo::of).collect()
    }
}

/// The documents missing a snapshot, published a few at a time by
/// [`Vault::publish_step`].
#[derive(Debug, Default)]
pub struct PublishBatch {
    docs: std::collections::VecDeque<(String, String)>,
}

impl PublishBatch {
    pub fn len(&self) -> usize {
        self.docs.len()
    }

    pub fn is_empty(&self) -> bool {
        self.docs.is_empty()
    }
}

pub struct Vault {
    root: PathBuf,
    /// Where this Device's state for this Vault lives (`local_dir_for`). Held
    /// so leaving cannot be pointed at another Vault's state by a caller that
    /// derived the path a second time.
    local_dir: PathBuf,
    meta: VaultMeta,
    index: Index,
    lang: Lang,
    sync: Option<Sync>,
    schema: PropertySchema,
    /// Scripture pages cited by documents a merge wrote, or saved while a
    /// round is open, not created yet: the other Device's own page may still be
    /// on its way. Created when the round ends or pauses
    /// ([`Vault::materialise_pending`]), or at the next opening; kept in
    /// [`PENDING_PAGES_FILE`] meanwhile.
    pending_pages: std::collections::BTreeSet<Page>,
    pending_dirty: bool,
    /// A merge is writing documents: the pages they cite wait.
    merging: bool,
    /// A merge wrote a document since the round last ended or paused: more
    /// may be on its way, so the pages a save cites wait too.
    round_open: bool,
}

/// A Scripture page: Book, Chapter (none for a Book), Verse (none for a
/// Book or Chapter).
type Page = (u8, Option<u16>, Option<u16>);

/// The Scripture pages waiting for a round's end, in this Vault's local
/// folder, so a round cut short leaves them to the next opening.
const PENDING_PAGES_FILE: &str = "scripture-pending.json";

/// Where per-device state for a vault lives: `<data_dir>/vaults/<hash of root>/`.
pub fn local_dir_for(data_dir: &Path, root: &Path) -> PathBuf {
    use sha2::{Digest, Sha256};
    let h = Sha256::digest(root.to_string_lossy().as_bytes());
    data_dir.join("vaults").join(hex::encode(&h[..8]))
}

fn new_id() -> String {
    ulid::Ulid::new().to_string()
}

/// Whether the scan walks into `e`. Hidden entries are skipped, iCloud's
/// placeholders among them: an evicted document stays indexed because
/// `forget_vanished` asks the disk (see `cloud`), not because it was walked.
fn is_walked(e: &walkdir::DirEntry) -> bool {
    e.depth() == 0 || !e.file_name().to_string_lossy().starts_with('.')
}

fn is_markdown(p: &Path) -> bool {
    p.extension().is_some_and(|x| x == "md")
}

/// A stable id for a file the engine must not write an `id` into: the same
/// path gives the same id on every launch and every Device.
fn path_id(rel: &str) -> String {
    use sha2::{Digest, Sha256};
    let digest = Sha256::digest(rel.as_bytes());
    format!("path-{}", &hex::encode(digest)[..26])
}

/// What the file at a path is to a document that was last seen there. The
/// index can be behind the files: a rename made while the app was closed, or
/// one whose commit a power cut lost (`synchronous=NORMAL`), and then another
/// file under the old name. So the file is asked, and only [`FileIs::This`]
/// may be written over or deleted on another Device's word.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum FileIs {
    /// No file there: deleted, renamed, or evicted by iCloud.
    Gone,
    /// The document's own file: it holds its id, or the document is one known
    /// by its path (`path_id`) because its file cannot take an id.
    This,
    /// A file with another id, or one that has yet to be given its first.
    Another,
    /// A file that cannot say: YAML that does not parse, an `id` holding
    /// nothing usable, bytes that are not UTF-8.
    Unidentified,
    /// A file that cannot be read for now: a lock, permissions.
    Unreadable,
}

fn file_is(root: &Path, id: &str, path: &str) -> FileIs {
    let Ok(abs) = VaultPath::parse(path).and_then(|p| p.under(root)) else {
        return FileIs::Gone;
    };
    let bytes = match fs::read(abs) {
        Ok(b) => b,
        // Nothing is ever there under a name the disk cannot hold.
        Err(e)
            if matches!(
                e.kind(),
                std::io::ErrorKind::NotFound | std::io::ErrorKind::InvalidFilename
            ) =>
        {
            return FileIs::Gone
        }
        Err(_) => return FileIs::Unreadable,
    };
    let Ok(text) = String::from_utf8(bytes) else {
        return FileIs::Unidentified;
    };
    match document::id_of(&text) {
        Some(found) if found == id => FileIs::This,
        Some(_) => FileIs::Another,
        None if document::can_add_field(&text, "id") => FileIs::Another,
        None if path_id(path) == id => FileIs::This,
        None => FileIs::Unidentified,
    }
}

/// Where this Device last knew a document to be, and what is there now.
struct LastKnown {
    path: String,
    /// The index still has the document there.
    indexed: Option<DocSummary>,
    file: FileIs,
}

impl LastKnown {
    /// By the index, else by the path the CRDT recorded. That one may come
    /// from another Device: it counts only where `scan` would index a file.
    fn find(index: &Index, root: &Path, id: &str, recorded: Option<&str>) -> Result<Option<Self>> {
        let indexed = index.get(id)?;
        let path = match &indexed {
            Some(d) => d.path.clone(),
            None => match recorded.filter(|p| is_document_path(p)) {
                Some(p) => p.to_string(),
                None => return Ok(None),
            },
        };
        let file = file_is(root, id, &path);
        Ok(Some(LastKnown {
            path,
            indexed,
            file,
        }))
    }

    /// Whether another Device's change has to wait: the file cannot say what
    /// it is, or it is another one and the index, which still has the document
    /// there, is behind the files: the walk may find it under a new name.
    fn must_wait(&self) -> bool {
        match self.file {
            FileIs::Unidentified | FileIs::Unreadable => true,
            FileIs::Another => self.indexed.is_some(),
            FileIs::This | FileIs::Gone => false,
        }
    }
}

/// What became of the files of one change another Device made.
enum Landing {
    /// Nothing more to do: deleted, or refused for good.
    Done,
    /// The file is as merged: the CRDT and the index follow.
    Landed(Landed),
    /// The file cannot be told or used for now, and is as it was, or already
    /// at its new path.
    Wait,
}

/// Whether another Device's change of `id` has to wait, by what is now at
/// the path this Device last knew it at (`recorded`, else the index's).
fn change_must_wait(index: &Index, root: &Path, id: &str, recorded: Option<&str>) -> bool {
    match LastKnown::find(index, root, id, recorded) {
        Ok(known) => known.is_some_and(|k| k.must_wait()),
        // Imported now, the change would have nowhere to land.
        Err(_) => true,
    }
}

/// What `Vault::apply_remote` returns when a change failed. The others landed
/// all the same, and whoever shows documents has to hear of them: an open Note
/// left with its old text would be saved back over the new words.
#[derive(Debug)]
pub struct PartlyApplied {
    pub changed: Vec<DocSummary>,
    /// The first failure.
    pub error: Error,
}

/// What a merge tells of each [`Interrupt`] point of a document: the
/// point, the document's id, and how many changes were imported (after
/// merging) or files written (after writing). `Break` stops the merge dead
/// there, as a killed app would; the tests act between the import and the
/// landing through it.
type Seam<'a> = dyn FnMut(&mut Vault, Interrupt, &str, usize) -> ControlFlow<()> + 'a;

struct Landed {
    id: String,
    from: String,
    to: String,
    /// The user's own later words in the file, to fold into the merge.
    newer: Option<String>,
}

fn mtime_of(p: &Path) -> i64 {
    fs::metadata(p)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Make a title safe as a file name on every platform, and as a wikilink
/// target: `#`, `^`, `[` and `]` would make `[[Title]]` point at a heading, a
/// block or nothing, in Synesis and in Obsidian alike.
pub fn sanitize_title(title: &str) -> String {
    let cleaned: String = title
        .chars()
        .map(|c| match c {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => ' ',
            '#' | '^' | '[' | ']' => ' ',
            c if c.is_control() => ' ',
            c => c,
        })
        .collect();
    let cleaned = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let cleaned = cleaned.trim_start_matches('.').trim().to_string();
    if cleaned.is_empty() {
        "Untitled".into()
    } else {
        cleaned
    }
}

/// Remove `files` and `.bible-study/` from the Vault at `root`, then each
/// folder that is left empty, up to and including `root`. A folder that still
/// holds something is the user's and stays.
fn remove_owned(root: &Path, files: &[PathBuf]) -> Result<()> {
    let mut dirs = std::collections::BTreeSet::new();
    for f in files {
        // Removing a link removes the link, never its target; but a folder on
        // the way that links out of the Vault is not walked through.
        if !f
            .parent()
            .is_some_and(|p| crate::vault_path::confined(root, p))
        {
            continue;
        }
        match fs::remove_file(f) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(e.into()),
        }
        let mut dir = f.parent();
        while let Some(d) = dir.filter(|d| d.starts_with(root) && *d != root) {
            dirs.insert(d.to_path_buf());
            dir = d.parent();
        }
    }
    let hidden = root.join(HIDDEN_DIR);
    if hidden.is_dir() && !crate::vault_path::is_link(&hidden) {
        fs::remove_dir_all(&hidden)?;
    }
    // Deepest first, so a parent is tried once its children are gone.
    for d in dirs.iter().rev() {
        let _ = fs::remove_dir(d);
    }
    let _ = fs::remove_dir(root);
    Ok(())
}

/// Where a move of a document was decided, for [`Vault::relocate`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Origin {
    /// By this Device: a rename, or a move into a Folder.
    Here,
    /// By another Device, arriving through Pairing.
    Remote,
}

/// Whether two paths name one file on disk: both exist and are the same
/// file, as two spellings differing only in case are on a case-insensitive
/// disk. Decided by the file's identity, never by comparing the strings, so
/// `Foo.md` and `foo.md` stay two files where the disk says they are.
fn same_file(a: &Path, b: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        match (fs::metadata(a), fs::metadata(b)) {
            (Ok(x), Ok(y)) => x.dev() == y.dev() && x.ino() == y.ino(),
            _ => false,
        }
    }
    #[cfg(not(unix))]
    {
        match (a.canonicalize(), b.canonicalize()) {
            (Ok(x), Ok(y)) => x == y,
            _ => false,
        }
    }
}

/// Move a file, making the folder it goes into.
fn move_file(from: &Path, to: &Path) -> Result<()> {
    if let Some(parent) = to.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::rename(from, to)?;
    Ok(())
}

/// The file that belongs to a document of `doc_type` at `path` and goes
/// wherever it goes: a Composition's Board (ADR 0009), a Dashboard's cards
/// file (ADR 0035). `None` for any other type.
fn companion_path(doc_type: DocType, path: &str) -> Option<String> {
    match doc_type {
        DocType::Composition => Some(canvas::board_path(path)),
        DocType::Dashboard => Some(dashboard::cards_path(path)),
        _ => None,
    }
}

/// Files an operating system leaves in a folder by itself. They never make a
/// Folder count as holding something, and are removed with it.
const OS_CLUTTER: [&str; 2] = [".DS_Store", "Thumbs.db"];

/// A Folder name as typed, checked: not empty, not starting with a dot, and
/// free of what a file name cannot hold on some system (`/ \ : * ? " < > |`,
/// control characters) and of what breaks a `[[link]]` through its path, as
/// `sanitize_title` drops for a title (`# ^ [ ]`). Spaces around it are
/// dropped and runs of spaces inside become one; its case is kept.
pub fn check_folder_name(name: &str) -> Result<String> {
    let name = name.split_whitespace().collect::<Vec<_>>().join(" ");
    let name = name.as_str();
    if name.is_empty() {
        return Err(Error::Invalid("a Folder needs a name".into()));
    }
    if name.starts_with('.') {
        return Err(Error::Invalid(
            "a Folder name cannot start with a dot".into(),
        ));
    }
    if let Some(c) = name
        .chars()
        .find(|c| "/\\:*?\"<>|#^[]".contains(*c) || c.is_control())
    {
        return Err(Error::Invalid(format!("a Folder name cannot hold “{c}”")));
    }
    Ok(name.to_string())
}

/// The entry in `dir` whose name is `name` ignoring case, if any.
fn sibling_named(dir: &Path, name: &str) -> Option<String> {
    let want = name.to_lowercase();
    fs::read_dir(dir)
        .ok()?
        .filter_map(|e| e.ok())
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .find(|n| n.to_lowercase() == want)
}

/// Point every link to the document at `old_path` by its path
/// (`[[Places/troas]]`, `[[Places/troas.md#Harbour|the port]]`) at `new_path`
/// instead, keeping the `.md` and the anchor as written. `words` gives the
/// words after the `|` from the ones written there, `None` for none.
///
/// The one rewrite of path links: renaming and merging two Places (ADR 0032)
/// both go through it. A document at the Vault root has no path link: there
/// `[[Name]]` is a plain link, and nothing is rewritten.
pub(crate) fn rewrite_path_links<'t>(
    text: &'t str,
    old_path: &str,
    new_path: &str,
    words: impl Fn(Option<&str>) -> Option<String>,
) -> std::borrow::Cow<'t, str> {
    if !old_path.contains('/') {
        return std::borrow::Cow::Borrowed(text);
    }
    rewrite_links_named(text, old_path, new_path, words)
}

/// Point every link written as `name` (a path or a file name, with or
/// without `.md`, an anchor and `|words`) at `new_path`, as
/// [`rewrite_path_links`] does.
pub(crate) fn rewrite_links_named<'t>(
    text: &'t str,
    name: &str,
    new_path: &str,
    words: impl Fn(Option<&str>) -> Option<String>,
) -> std::borrow::Cow<'t, str> {
    let old_bare = regex::escape(name.trim_end_matches(".md"));
    let path_re = Regex::new(&format!(
        r"(?i)\[\[\s*{old_bare}(?P<ext>\.md)?\s*(?P<anchor>#[^\]\|]*)?(?:\|(?P<words>[^\]]*))?\]\]"
    ))
    .unwrap();
    let new_bare = new_path.trim_end_matches(".md");
    path_re.replace_all(text, |c: &regex::Captures| {
        format!(
            "[[{new_bare}{}{}{}]]",
            c.name("ext").map_or("", |m| m.as_str()),
            c.name("anchor").map_or("", |m| m.as_str()),
            words(c.name("words").map(|w| w.as_str()))
                .map(|w| format!("|{w}"))
                .unwrap_or_default()
        )
    })
}

/// Writes a test has refused, as a full disk would: asked with each path
/// [`write_atomic`] is about to write.
#[cfg(test)]
pub(crate) mod refused_writes {
    use std::cell::RefCell;
    use std::path::Path;

    type Refuses = Box<dyn FnMut(&Path) -> bool>;
    thread_local! {
        static REFUSES: RefCell<Option<Refuses>> = const { RefCell::new(None) };
    }

    /// Writes are refused until this is dropped.
    pub(crate) struct Refusing;

    impl Drop for Refusing {
        fn drop(&mut self) {
            REFUSES.with(|r| *r.borrow_mut() = None);
        }
    }

    /// Refuse, on this thread, every write `refuses` answers `true` for.
    #[must_use]
    pub(crate) fn when(refuses: impl FnMut(&Path) -> bool + 'static) -> Refusing {
        REFUSES.with(|r| *r.borrow_mut() = Some(Box::new(refuses)));
        Refusing
    }

    pub(super) fn check(path: &Path) -> std::io::Result<()> {
        match REFUSES.with(|r| r.borrow_mut().as_mut().is_some_and(|f| f(path))) {
            true => Err(std::io::Error::other("the disk is full")),
            false => Ok(()),
        }
    }
}

fn write_atomic(path: &Path, text: &str) -> Result<()> {
    #[cfg(test)]
    refused_writes::check(path)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    // Only the start of the name: whole, with this ending, a long one that the
    // disk can hold would not fit.
    let name = path.file_stem().unwrap_or_default().to_string_lossy();
    let start: String = name.chars().take(40).collect();
    let tmp = path.with_file_name(format!("{start}.md.tmp-{}", ulid::Ulid::new()));
    crate::sync::replace_with(&tmp, path, text.as_bytes())
}

/// What a `record_*` returned, or `None` when the disk refused the history (an
/// `id` Windows takes in no file name, a full disk): the document itself is
/// fine and is used without it, until a later scan can save it
/// (`Sync::flush_unsaved`).
fn or_unsaved<T>(rel: &str, recorded: Result<T>) -> Result<Option<T>> {
    match recorded {
        Ok(done) => Ok(Some(done)),
        Err(Error::Io(e)) => {
            eprintln!("could not save the history of {rel}: {e}");
            Ok(None)
        }
        Err(e) => Err(e),
    }
}

/// The name a Citation shows for a wikilink: `[[Title]]` → `Title`, and a
/// path link `[[Sources/introduction 2|Introduction]]` → `Introduction`
/// (#323). A path link without words shows its last part, never its folders.
pub(crate) fn link_words(link: &str) -> &str {
    let inner = link.trim().trim_start_matches("[[").trim_end_matches("]]");
    let (target, words) = inner.split_once('|').unwrap_or((inner, ""));
    match target.rsplit_once('/') {
        Some(_) if !words.trim().is_empty() => words.trim(),
        Some((_, last)) => last.trim(),
        None => target.trim(),
    }
}

impl Vault {
    /// Open a vault. `data_dir` is the app's per-device data directory: the
    /// index and CRDT state live there, never inside the synced folder.
    pub fn open(root: impl Into<PathBuf>, data_dir: &Path, lang: Lang) -> Result<Vault> {
        let root: PathBuf = root.into();
        if !root.is_dir() {
            return Err(Error::Invalid(format!("not a folder: {}", root.display())));
        }
        fs::create_dir_all(root.join(HIDDEN_DIR))?;
        // Give the folder an identity before anything reads it, so a Vault
        // that predates ids has one from here on (ADR 0014).
        let meta = VaultMeta::adopt(&root)?;
        let local = local_dir_for(data_dir, &root);
        fs::create_dir_all(&local)?;
        let index = Index::open(&local.join("index.sqlite"))?;
        let sync = Sync::open(&root, data_dir, &local)?;
        let schema = PropertySchema::load(&root.join(HIDDEN_DIR));
        let mut v = Vault {
            root,
            local_dir: local,
            meta,
            index,
            lang,
            sync: Some(sync),
            schema,
            pending_pages: Default::default(),
            pending_dirty: false,
            merging: false,
            round_open: false,
        };
        // A round cut short left these: created now, after the merges
        // opening makes, so a page that arrived meanwhile is not doubled.
        v.pending_pages = fs::read_to_string(v.local_dir.join(PENDING_PAGES_FILE))
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        v.catch_up()?;
        if let Err(e) = v.materialise_pending() {
            eprintln!("could not create a Scripture page: {}", e.error);
        }
        Ok(v)
    }

    /// Bring the index up to date on open. An index written by an older
    /// parser is re-parsed in full, once: its unchanged files would otherwise
    /// keep the old rows forever.
    fn catch_up(&mut self) -> Result<()> {
        let stale = self.index.parser_stale()?;
        // An older build took any `id`; the walk indexes these files again.
        for id in self.index.all_ids()? {
            if !document::is_usable_id(&id) {
                self.index.remove_id(&id)?;
            }
        }
        self.scan_files(stale, true)?;
        if stale {
            self.index.set_parser_version(index::PARSER_VERSION)?;
        }
        Ok(())
    }

    /// What this Vault is and what to call it (ADR 0014).
    pub fn meta(&self) -> &VaultMeta {
        &self.meta
    }

    /// Rename the Vault. The name travels with it, so every Device that holds
    /// it sees the new one; the folder is untouched.
    pub fn set_name(&mut self, name: &str) -> Result<VaultMeta> {
        let name = name.trim();
        if name.is_empty() {
            return Err(Error::Invalid("a Vault needs a name".into()));
        }
        self.meta.name = name.to_string();
        self.meta.write(&self.root)?;
        Ok(self.meta.clone())
    }

    /// Take on the identity of the Vault being joined (ADR 0014).
    ///
    /// The folder was free, so whatever id it adopted on open was a local
    /// invention; from here it is the Vault the Invite named, on every Device.
    pub fn adopt_identity(&mut self, id: &str, name: &str) -> Result<()> {
        self.meta = VaultMeta {
            id: id.to_string(),
            name: name.trim().to_string(),
        };
        self.meta.write(&self.root)
    }

    /// The vault's Property schema: built-ins plus what `.bible-study/properties.json` declares.
    pub fn property_schema(&self) -> &PropertySchema {
        &self.schema
    }

    /// Declare or change a Property name's type and persist the schema. When
    /// the change touches the Date type the whole vault is re-indexed, since
    /// which values are Dates has changed.
    pub fn set_property_type(&mut self, name: &str, t: PropertyType) -> Result<PropertySchema> {
        let before = self.schema.type_of(name);
        self.schema.set(name, t)?;
        self.schema.save(&self.root.join(HIDDEN_DIR))?;
        if before != t && (before == PropertyType::Date || t == PropertyType::Date) {
            self.reindex_all()?;
        }
        Ok(self.schema.clone())
    }

    /// Re-read the Property schema after another Device's copy arrived
    /// (ADR 0016). Re-indexes when the set of Date names moved.
    pub fn reload_property_schema(&mut self) -> Result<()> {
        let fresh = PropertySchema::load(&self.root.join(HIDDEN_DIR));
        let dates_moved = fresh.date_names() != self.schema.date_names();
        self.schema = fresh;
        if dates_moved {
            self.reindex_all()?;
        }
        Ok(())
    }

    /// Re-parse every file regardless of mtime.
    pub fn reindex_all(&mut self) -> Result<()> {
        for path in self.index.all_paths()? {
            self.index_file(&path)?;
        }
        Ok(())
    }

    fn sync_mut(&mut self) -> Result<&mut Sync> {
        self.sync
            .as_mut()
            .ok_or_else(|| Error::Invalid("sync unavailable".into()))
    }

    /// Named Versions of a document (ADR 0007), newest first.
    pub fn versions(&mut self, id: &str) -> Result<Vec<Version>> {
        Ok(self.sync_mut()?.versions(id))
    }

    /// Label the document's current state as a Version. Unsaved text should be
    /// written first; the caller saves before calling.
    pub fn save_version(&mut self, id: &str, label: &str) -> Result<Version> {
        self.sync_mut()?.save_version(id, label)
    }

    pub fn delete_version(&mut self, id: &str, key: &str) -> Result<()> {
        self.sync_mut()?.delete_version(id, key)
    }

    /// The Board at a Version's or history point's frontier, so a Version
    /// covers the talk and its Board as one moment (PLAN §17.17).
    pub fn board_at(&mut self, id: &str, frontier: &str) -> Result<Option<Canvas>> {
        self.sync_mut()?.canvas_at(id, frontier)
    }

    /// The document's full text at a Version's or history point's frontier.
    pub fn text_at(&mut self, id: &str, frontier: &str) -> Result<String> {
        self.sync_mut()?.text_at(id, frontier)
    }

    /// Every change in the document's history, newest first.
    pub fn history(&mut self, id: &str) -> Result<Vec<HistoryPoint>> {
        self.sync_mut()?.history(id)
    }

    /// Publish a snapshot for every document missing one (no trusted
    /// Device's folder holds one), so a Device that pairs (or a cloud folder
    /// that starts syncing) receives the whole vault and not only what was
    /// edited since sync began. All at once; the app goes through
    /// [`Vault::start_publish_missing`] and [`Vault::publish_step`].
    pub fn publish_missing(&mut self) -> Result<usize> {
        let mut batch = self.start_publish_missing()?;
        self.publish_step(&mut batch, Duration::MAX)
    }

    /// The documents missing a snapshot, for [`Vault::publish_step`]: every
    /// indexed document no trusted Device's folder holds a snapshot of.
    /// Each Device folder is read once. Nothing is published yet, but what
    /// the disk refused before is written again first (`flush_unsaved`).
    pub fn start_publish_missing(&mut self) -> Result<PublishBatch> {
        let Some(sync) = self.sync.as_mut() else {
            return Ok(PublishBatch::default());
        };
        sync.flush_unsaved();
        let published = sync.published_somewhere();
        let docs = self.index.list(None)?;
        Ok(PublishBatch {
            docs: docs
                .into_iter()
                .filter(|d| !published.contains(&d.id))
                .map(|d| (d.id, d.path))
                .collect(),
        })
    }

    /// Publish documents of `batch` until `budget` is spent, at least one,
    /// so the caller can give the Vault to others between two steps. Each
    /// is checked again first: a save or another Device may have published
    /// it since the batch was made. Returns how many this step published.
    pub fn publish_step(&mut self, batch: &mut PublishBatch, budget: Duration) -> Result<usize> {
        let started = Instant::now();
        let mut n = 0;
        while let Some((id, path)) = batch.docs.pop_front() {
            if self.publish_if_missing(&id, &path)? {
                n += 1;
            }
            if started.elapsed() >= budget {
                break;
            }
        }
        Ok(n)
    }

    /// Publish this document's snapshot when no trusted Device's folder
    /// holds one. Whether it did: not when the disk refused its history,
    /// which `flush_unsaved` tries again.
    fn publish_if_missing(&mut self, id: &str, path: &str) -> Result<bool> {
        let Some(sync) = self.sync.as_mut() else {
            return Ok(false);
        };
        if !sync.is_missing(id) {
            return Ok(false);
        }
        let Ok(abs) = self.abs(path) else {
            return Ok(false);
        };
        let Ok(text) = fs::read_to_string(abs) else {
            return Ok(false);
        };
        match self.sync.as_mut() {
            Some(sync) => Ok(or_unsaved(path, sync.republish(id, &text, path))?.is_some()),
            None => Ok(false),
        }
    }

    /// How many documents were checked for a missing snapshot one by one
    /// since this Vault opened: for the test that a save checks only what
    /// it wrote.
    #[doc(hidden)]
    pub fn snapshot_checks(&self) -> usize {
        self.sync.as_ref().map_or(0, |s| s.snapshot_checks())
    }

    pub fn device_id(&self) -> Option<&str> {
        self.sync.as_ref().map(|s| s.device_id())
    }

    /// Merge every new snapshot from other devices and materialise the result
    /// to disk. Returns the documents that changed, with the error too when
    /// one of the changes failed. The full comparison with every snapshot,
    /// all at once, as a scan makes it (opening a Vault); the merge queue
    /// merges in steps ([`Vault::start_full_merge`], [`Vault::start_merge`],
    /// [`Vault::merge_step`]).
    ///
    /// A change waits (`changes_waiting`) while the file where the document
    /// was cannot be told for that document's: it may be another one, and may
    /// equally be the document with its YAML broken by hand. It waits too when
    /// the file is plainly another one and the index still has the document
    /// there, and when its file could not be written, moved or deleted. It
    /// lands once the file is mended, read, gone or writable, or a scan finds
    /// the document elsewhere: every merge takes the waiting documents first.
    ///
    /// Nothing more arrives during it, so it ends as a round does: the
    /// Scripture pages merged documents cite are created at its end.
    pub fn apply_remote(&mut self) -> std::result::Result<Vec<DocSummary>, PartlyApplied> {
        let mut batch = self.start_full_merge().map_err(|error| PartlyApplied {
            changed: Vec::new(),
            error,
        })?;
        let (mut changed, mut first_err) = match self.merge_step(&mut batch, Duration::MAX) {
            Ok(changed) => (changed, None),
            Err(e) => (e.changed, Some(e.error)),
        };
        match self.materialise_pending() {
            Ok(created) => changed.extend(created),
            Err(e) => {
                changed.extend(e.changed);
                first_err.get_or_insert(e.error);
            }
        }
        match first_err {
            Some(error) => Err(PartlyApplied { changed, error }),
            None => Ok(changed),
        }
    }

    /// [`Vault::apply_remote`] for a caller with nobody to tell of a failure:
    /// what one change cannot do is logged, and leaves it waiting or in the
    /// history. Returns the documents that changed all the same.
    pub fn apply_remote_if_it_can(&mut self) -> Vec<DocSummary> {
        self.apply_remote().unwrap_or_else(|e| {
            eprintln!("another Device's change could not be applied: {}", e.error);
            e.changed
        })
    }

    /// Merge the snapshot files that arrived, and only those (plus every
    /// document whose change waits), and materialise the result to disk, as
    /// [`Vault::apply_remote`].
    pub fn merge_arrived(
        &mut self,
        files: &[Arrived],
    ) -> std::result::Result<Vec<DocSummary>, PartlyApplied> {
        let mut batch = self.start_merge(files).map_err(|error| PartlyApplied {
            changed: Vec::new(),
            error,
        })?;
        self.merge_step(&mut batch, Duration::MAX)
    }

    /// The batch that merges the snapshot files that arrived, plus every
    /// document whose change waits, for [`Vault::merge_step`]. Nothing is
    /// merged yet. Empty when this Vault does not sync.
    pub fn start_merge(&mut self, files: &[Arrived]) -> Result<MergeBatch> {
        let Some(sync) = self.sync.as_mut() else {
            return Ok(MergeBatch::default());
        };
        if !sync.begin_merge() {
            return Ok(MergeBatch::default());
        }
        Ok(MergeBatch::new(files, sync.waiting_ids()))
    }

    /// [`Vault::start_merge`] for every trusted Device's snapshot not
    /// imported yet: the full comparison of [`Vault::apply_remote`], in
    /// steps.
    pub fn start_full_merge(&mut self) -> Result<MergeBatch> {
        let Some(sync) = self.sync.as_mut() else {
            return Ok(MergeBatch::default());
        };
        if !sync.begin_merge() {
            return Ok(MergeBatch::default());
        }
        Ok(MergeBatch::new(&sync.unimported(), sync.waiting_ids()))
    }

    /// Merge documents of `batch` until `budget` is spent, at least one, so
    /// the caller can give the Vault to others between two steps. One
    /// document is never split over two steps: reading its file, merging
    /// and writing it happen in one, so a save made between two steps is
    /// merged with what arrives, not written over. A document that cannot
    /// land waits (`changes_waiting`) and the others go on. The import list
    /// is written by the step that empties the batch, or by any step that
    /// left a change to wait. Returns the documents that changed in this
    /// step, with the first error too when one failed.
    pub fn merge_step(
        &mut self,
        batch: &mut MergeBatch,
        budget: Duration,
    ) -> std::result::Result<Vec<DocSummary>, PartlyApplied> {
        self.merge_step_with(batch, budget, &mut |_, _, _, _| ControlFlow::Continue(()))
    }

    /// [`Vault::merge_step`], with `seam` told of each [`Interrupt`] point
    /// of each document. When it answers `Break`, the merge stops dead there,
    /// as a killed app would: nothing more is written, not even the import
    /// list.
    fn merge_step_with(
        &mut self,
        batch: &mut MergeBatch,
        budget: Duration,
        seam: &mut Seam,
    ) -> std::result::Result<Vec<DocSummary>, PartlyApplied> {
        let started = Instant::now();
        let mut changed: Vec<DocSummary> = Vec::new();
        let mut first_err = None;
        while let Some((id, files)) = batch.next() {
            let (docs, err) = match self.merge_one(&id, &files, seam) {
                ControlFlow::Continue(done) => done,
                ControlFlow::Break(()) => return Ok(changed),
            };
            for d in docs {
                if !changed.iter().any(|o| o.id == d.id) {
                    changed.push(d);
                }
            }
            first_err = first_err.or(err);
            if started.elapsed() >= budget {
                break;
            }
        }
        let done = batch.is_empty();
        if let Some(Err(e)) = self.sync.as_mut().map(|s| s.end_merge(done)) {
            first_err.get_or_insert(e);
        }
        if let Err(e) = self.save_pending_pages() {
            first_err.get_or_insert(e);
        }
        match first_err {
            Some(error) => Err(PartlyApplied { changed, error }),
            None => Ok(changed),
        }
    }

    /// [`Vault::merge_arrived`], stopped dead at `stop` in the first
    /// document that has something to land, as a killed app would stop: for
    /// the tests of what the next start makes of an interrupted merge.
    /// Nothing more is written.
    #[doc(hidden)]
    pub fn merge_arrived_until(
        &mut self,
        files: &[Arrived],
        stop: Option<Interrupt>,
    ) -> std::result::Result<Vec<DocSummary>, PartlyApplied> {
        let Some(stop) = stop else {
            return self.merge_arrived(files);
        };
        let mut batch = self.start_merge(files).map_err(|error| PartlyApplied {
            changed: Vec::new(),
            error,
        })?;
        self.merge_step_with(&mut batch, Duration::MAX, &mut |_, at, _, n| {
            if at == stop && n > 0 {
                ControlFlow::Break(())
            } else {
                ControlFlow::Continue(())
            }
        })
    }

    /// Merge one document: what the user did to its file while its change
    /// waited is recorded first, its snapshots are imported, its files
    /// written or moved, and only then is the import kept and the document
    /// indexed. A file that cannot be used now puts the import back to wait
    /// (`Sync::put_back`). All of it in this one call, so nothing can be
    /// saved in between, and nothing but this document is ever imported and
    /// not yet kept: indexing it may publish another document (a Board's
    /// card), which must never take an import back with it. `seam` is told
    /// of each [`Interrupt`] point, with how many changes were imported or
    /// files written. Returns the documents that changed, and the first
    /// error; `Break` when `seam` stopped it.
    fn merge_one(
        &mut self,
        id: &str,
        files: &[Arrived],
        seam: &mut Seam,
    ) -> ControlFlow<(), (Vec<DocSummary>, Option<Error>)> {
        let Some(sync) = self.sync.as_ref() else {
            return ControlFlow::Continue((Vec::new(), None));
        };
        let mut changed = Vec::new();
        let mut first_err = None;
        // What the user did to the file meanwhile is not recorded yet when
        // indexing it fails: the change waits on.
        let mut failed = false;
        if sync.is_waiting(id) {
            match self.index_awaited(id) {
                Ok(d) => changed.extend(d),
                Err(e) => {
                    failed = true;
                    first_err = Some(e);
                }
            }
        }
        let changes: Vec<RemoteChange> = self
            .import_document(id, files, failed)
            .into_iter()
            .collect();
        if seam(self, Interrupt::AfterMerging, id, changes.len()).is_break() {
            return ControlFlow::Break(());
        }
        // The pages the document cites wait for the round's end.
        self.merging = true;
        let (landed, err) = self.land_all_files(changes);
        self.round_open |= !landed.is_empty();
        first_err = first_err.or(err);
        if seam(self, Interrupt::AfterWriting, id, landed.len()).is_break() {
            self.merging = false;
            return ControlFlow::Break(());
        }
        if let Some(Err(e)) = self.sync.as_mut().map(Sync::commit_imported) {
            first_err.get_or_insert(e);
        }
        let (mut docs, err) = self.index_landed(landed);
        self.merging = false;
        // A Dashboard's cards ride in its page's document, changed or not by
        // the page's text (ADR 0035).
        match self.land_cards(id) {
            Ok(Some(page)) => docs.push(page),
            Ok(None) => {}
            Err(e) => {
                first_err.get_or_insert(e);
            }
        }
        for d in docs {
            if !changed.iter().any(|o: &DocSummary| o.id == d.id) {
                changed.push(d);
            }
        }
        ControlFlow::Continue((changed, first_err.or(err)))
    }

    /// Import the snapshots of one document that need not wait into the
    /// CRDT (`Sync::import_document`). One whose file `failed` to be indexed
    /// waits: what the user did to it is not recorded yet.
    fn import_document(
        &mut self,
        id: &str,
        files: &[Arrived],
        failed: bool,
    ) -> Option<RemoteChange> {
        let (index, root) = (&self.index, &self.root);
        let must_wait = |id: &str, recorded: Option<&str>| {
            failed || change_must_wait(index, root, id, recorded)
        };
        self.sync.as_mut()?.import_document(id, files, must_wait)
    }

    /// The files' half of each change ([`Vault::land_files`]). A change whose
    /// file cannot be used now is put back to wait, and the others go on.
    /// Returns what landed, and the first error.
    fn land_all_files(&mut self, changes: Vec<RemoteChange>) -> (Vec<Landed>, Option<Error>) {
        let mut first_err = None;
        let mut landed = Vec::new();
        for c in changes {
            match self.land_files(&c) {
                Ok(Landing::Done) => continue,
                Ok(Landing::Landed(l)) => {
                    landed.push(l);
                    continue;
                }
                Ok(Landing::Wait) => {}
                Err(e) => {
                    first_err.get_or_insert(e);
                }
            }
            if let Some(sync) = self.sync.as_mut() {
                sync.put_back(&c.id);
            }
        }
        (landed, first_err)
    }

    /// The CRDT and index half of what landed, once the import is kept: the
    /// user's own later words are folded in, and each document is indexed
    /// where it now is. Returns every document whose file was written, and
    /// the first error.
    fn index_landed(&mut self, landed: Vec<Landed>) -> (Vec<DocSummary>, Option<Error>) {
        let mut first_err = None;
        let mut moves = Vec::with_capacity(landed.len());
        for l in landed {
            if let (Some(sync), Some(text)) = (self.sync.as_mut(), &l.newer) {
                if let Err(e) = or_unsaved(&l.to, sync.record_local(&l.id, text, &l.to)) {
                    first_err.get_or_insert(e);
                }
            }
            moves.push((l.id, l.from, l.to));
        }
        let (indexed, failed) = self.reindex_moved(&moves, false);
        // A file that could not be indexed whole was written all the same.
        let changed = moves
            .iter()
            .zip(indexed)
            .filter_map(|((id, _, _), d)| d.or_else(|| self.index.get(id).ok().flatten()))
            .collect();
        (changed, first_err.or(failed))
    }

    /// The files' half of one change: nothing here writes to the CRDT.
    fn land_files(&mut self, c: &RemoteChange) -> Result<Landing> {
        // Not by a path another file has taken since: what is done to this
        // document must not be done to that one.
        let known = LastKnown::find(&self.index, &self.root, &c.id, c.path_before.as_deref())?;
        if known.as_ref().is_some_and(LastKnown::must_wait) {
            return Ok(Landing::Wait);
        }
        let current = known.and_then(|k| k.indexed);
        if c.deleted {
            if let Some(d) = current {
                // A Dashboard's cards file goes with its page, on every
                // Device (ADR 0035). A Composition's Board is left where it
                // is on a delete from another Device, as it always was:
                // changing that is outside the Dashboard's scope.
                let companion = companion_path(d.doc_type, &d.path)
                    .filter(|_| d.doc_type != DocType::Composition);
                if let Some(rel) = companion {
                    let abs = self.abs(&rel)?;
                    if abs.exists() && fs::remove_file(abs).is_err() {
                        return Ok(Landing::Wait);
                    }
                }
                let p = self.abs(&d.path)?;
                if p.exists() && fs::remove_file(p).is_err() {
                    return Ok(Landing::Wait);
                }
                self.index.remove_id(&c.id)?;
            }
            return Ok(Landing::Done);
        }
        let rel = match (c.path.clone(), current.as_ref()) {
            (Some(p), _) => p,
            (None, Some(d)) => d.path.clone(),
            (None, None) => return Ok(Landing::Done),
        };
        // The path comes from another Device's snapshot: write and move
        // only to a place `scan` would index itself, and never through a link
        // out of the Vault. Any other counts as held below.
        let rel_abs = self.abs(&rel).ok().filter(|_| is_document_path(&rel));
        // Never write over, or move, a file iCloud has evicted: the merged
        // text is in the CRDT, and `index_file` folds it in once the file
        // is back (a copy older than the snapshot is replaced there).
        let current_abs = current.as_ref().map(|d| self.abs(&d.path)).transpose()?;
        if rel_abs.as_deref().is_some_and(cloud::is_evicted)
            || current_abs.as_deref().is_some_and(cloud::is_evicted)
        {
            return Ok(Landing::Done);
        }
        // The file is read where it is, then moved with its companion (a
        // Board, a Dashboard's cards), then written: a move that fails
        // leaves everything as it was. Other Boards' cards for it follow
        // once it is indexed at the new path.
        //
        // A path another document holds here is never written over: the
        // text is merged where the document already is, or, with no file
        // of its own here, left in the CRDT; this Device's next save puts
        // its own path back.
        let moved_from = current
            .as_ref()
            .map(|d| d.path.clone())
            .filter(|p| *p != rel);
        let old_on_disk = moved_from
            .as_deref()
            .filter(|p| self.abs(p).is_ok_and(|a| a.exists()));
        // So is a path whose name the disk cannot hold, for the file or the
        // file that travels with it (a Board, a Dashboard's cards).
        let companion = current.as_ref().and_then(|d| {
            companion_path(d.doc_type, &d.path)
                .filter(|c| self.root.join(c).exists())
                .and_then(|_| companion_path(d.doc_type, &rel))
        });
        let held = rel_abs.is_none()
            || self.disk_refuses(&rel)
            || companion.is_some_and(|c| self.disk_refuses(&c))
            || self.held_by_other(&c.id, &rel)?;
        let here = match (old_on_disk, held) {
            (Some(old), _) => old.to_string(),
            (None, false) => rel.clone(),
            (None, true) => return Ok(Landing::Done),
        };
        let abs = self.abs(&here)?;
        let on_disk = match fs::read_to_string(&abs) {
            Ok(t) => t,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
            // Readable a moment ago: never written over unseen.
            Err(_) => return Ok(Landing::Wait),
        };
        // A file edited after the newest remote snapshot arrived (in
        // Obsidian, or while this device had never imported it) holds
        // the user's latest words: they are folded into the merged state as
        // a diff instead of being overwritten. Only a file older than the
        // snapshot is a stale copy the provider has not replaced yet.
        // A file equal to what this Device held before the import is
        // its own last save, however recent: folding that back in
        // would delete every remote edit the merge just brought.
        // So would folding in one that is a snapshot just imported, word for
        // word, when another Device's edit came with it.
        let file_newer = on_disk != c.text
            && abs.is_file()
            && !on_disk.is_empty()
            && on_disk != c.before
            && self
                .sync
                .as_ref()
                .and_then(|s| s.remote_mtime(&c.id))
                .is_some_and(|m| mtime_of(&abs) > m)
            && !self
                .sync
                .as_ref()
                .is_some_and(|s| s.just_imported(&c.id, &on_disk));
        // Where the document will be: `rel`, unless another document holds it
        // and this one stays put.
        let to = if held { here } else { rel };
        // Moved even when the provider already moved the file: the index and
        // other Boards' cards still name the old path.
        let from = moved_from.filter(|_| !held).unwrap_or_else(|| to.clone());
        let mut moved = false;
        if from != to {
            match self.move_files(&c.id, &from, &to, Origin::Remote) {
                Ok(m) => moved = m,
                Err(_) => return Ok(Landing::Wait),
            }
        }
        if !file_newer && on_disk != c.text && write_atomic(&self.abs(&to)?, &c.text).is_err() {
            return Ok(Landing::Wait);
        }
        if from != to {
            self.leave_path(&from, moved, Origin::Remote)?;
        }
        Ok(Landing::Landed(Landed {
            id: c.id.clone(),
            from,
            to,
            newer: file_newer.then_some(on_disk),
        }))
    }

    /// Whether this Device's disk cannot hold a file named `rel`: a name too
    /// long for it, or with a character it refuses. Each name is asked for by
    /// itself: in a folder yet to be made, the disk only says there is none.
    fn disk_refuses(&self, rel: &str) -> bool {
        rel.split('/').chain([rel]).any(|name| {
            fs::symlink_metadata(self.root.join(name))
                .is_err_and(|e| e.kind() == std::io::ErrorKind::InvalidFilename)
        })
    }

    /// Index the file of a change that waited, when it says which document
    /// it is by now, before that change is imported: what the user did to the
    /// file meanwhile is then this Device's own edit, and the two merge.
    fn index_awaited(&mut self, id: &str) -> Result<Option<DocSummary>> {
        let recorded = self.sync.as_mut().and_then(|s| s.recorded_path(id));
        match LastKnown::find(&self.index, &self.root, id, recorded.as_deref())? {
            Some(k) if k.file == FileIs::This => self.index_file(&k.path),
            _ => Ok(None),
        }
    }

    /// Whether another Device's change is waiting for its file (see
    /// `apply_remote`). `scan` and `apply_remote` try it again.
    pub fn changes_waiting(&self) -> bool {
        self.sync.as_ref().is_some_and(|s| s.changes_waiting())
    }

    /// What the file at `path` is to the document `id` (see [`FileIs`]).
    fn file_is(&self, id: &str, path: &str) -> FileIs {
        file_is(&self.root, id, path)
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// The Vault's per-Device folder, outside the synced one.
    pub fn local_dir(&self) -> &Path {
        &self.local_dir
    }

    pub fn lang(&self) -> Lang {
        self.lang
    }

    pub fn set_lang(&mut self, lang: Lang) {
        self.lang = lang;
    }

    pub fn info(&self) -> Result<VaultInfo> {
        Ok(VaultInfo {
            root: self.root.display().to_string(),
            documents: self.index.document_count()?,
            meta: self.meta.clone(),
            doc_types: DocTypeInfo::all(),
        })
    }

    /// The file `rel` names, refused when it would lie outside the Vault
    /// (see [`VaultPath`]): every read and write of a document goes through here.
    fn abs(&self, rel: &str) -> Result<PathBuf> {
        VaultPath::parse(rel)?.under(&self.root)
    }

    fn rel(&self, abs: &Path) -> Option<String> {
        abs.strip_prefix(&self.root)
            .ok()
            .map(|p| p.to_string_lossy().replace('\\', "/"))
    }

    /// Walk the folder and bring the index up to date. Files whose mtime is
    /// unchanged are skipped; files that vanished are forgotten.
    pub fn scan(&mut self) -> Result<Vec<DocSummary>> {
        self.scan_files(false, true)
    }

    /// [`Vault::scan`] without merging what other Devices sent: their
    /// snapshots are left to the merge queue (`merge_queue`), which merges
    /// in short steps. For the app's rescans while a Vault is open.
    pub fn scan_without_merging(&mut self) -> Result<Vec<DocSummary>> {
        self.scan_files(false, false)
    }

    /// [`Vault::scan`], re-parsing every file when `all` is set rather than
    /// only those whose mtime moved, and merging every new snapshot first
    /// when `merge` is set.
    fn scan_files(&mut self, all: bool, merge: bool) -> Result<Vec<DocSummary>> {
        let mut changed = match merge {
            true => self.apply_remote_if_it_can(),
            false => Vec::new(),
        };
        let files = self.markdown_files();
        let walked: std::collections::HashSet<String> =
            files.iter().map(|(rel, _)| rel.clone()).collect();
        changed.extend(self.reindex(files, all)?);
        self.forget_vanished(&walked)?;
        // The walk may have found where a waiting change belongs. Without
        // merging, the merge queue meets it: the app asks for it after a
        // rescan while a change waits.
        if merge && self.changes_waiting() {
            changed.extend(self.apply_remote_if_it_can());
        }
        self.index_boards()?;
        self.pair_dashboards()?;
        if let Some(sync) = self.sync.as_mut() {
            sync.flush_unsaved();
        }
        // A Border file can change while the app is closed, with its Place
        // untouched (another tool, Pairing, iCloud): every one is read again.
        self.refresh_borders()?;
        self.save_pending_pages()?;
        Ok(changed)
    }

    /// Parse each of `files` whose mtime moved since it was indexed, or
    /// every one when `all` is set.
    fn reindex(&mut self, mut files: Vec<(String, i64)>, all: bool) -> Result<Vec<DocSummary>> {
        // Oldest first, and of two files as old the shorter path, so that of a
        // document and its copy ("a.md", "a copy.md", "a 2.md") the document
        // is met first and keeps the id they share (`ensure_id`). A copy made
        // in Finder keeps the original's mtime, hence the tie-break.
        files.sort_by(|(a, ma), (b, mb)| ma.cmp(mb).then(a.len().cmp(&b.len())).then(a.cmp(b)));
        let mut changed = Vec::new();
        for (rel, mtime) in files {
            if !all && self.is_current(&rel, mtime)? {
                continue;
            }
            // The Border names are noted once, after the walk.
            match self.index_file_as(&rel, false) {
                Ok(d) => changed.extend(d),
                // The index itself is failing, not this file.
                Err(e @ Error::Sqlite(_)) => return Err(e),
                // One file never keeps the Vault from opening. What the index
                // holds of it stays, and the next scan tries it again.
                Err(e) => {
                    eprintln!("could not index {rel}: {e}");
                    self.index.mark_stale(&rel, mtime)?;
                }
            }
        }
        Ok(changed)
    }

    /// Every markdown file of the Vault, with its mtime.
    fn markdown_files(&self) -> Vec<(String, i64)> {
        walkdir::WalkDir::new(&self.root)
            .follow_links(false)
            .into_iter()
            .filter_entry(is_walked)
            .filter_map(|e| e.ok())
            .filter(|e| e.file_type().is_file() && is_markdown(e.path()))
            .filter_map(|e| Some((self.rel(e.path())?, mtime_of(e.path()))))
            .collect()
    }

    /// Whether the index already holds `rel` as it was at `mtime`.
    fn is_current(&self, rel: &str, mtime: i64) -> Result<bool> {
        Ok(self.index.mtime_of(rel)? == Some(mtime))
    }

    /// Forget files that vanished. A file the walk just found is there; for
    /// the rest the disk decides: Scripture pages materialised during a scan
    /// were not walked, and a document iCloud has evicted is the user's still,
    /// kept until it really goes. Only those are looked up, not every file
    /// the index holds.
    fn forget_vanished(&mut self, walked: &std::collections::HashSet<String>) -> Result<()> {
        for path in self.index.all_paths()? {
            if walked.contains(&path) {
                continue;
            }
            // A path that now leads out of the Vault is not one of its files.
            let Ok(abs) = self.abs(&path) else {
                self.index.remove_path(&path)?;
                continue;
            };
            if !abs.is_file() && !cloud::is_evicted(&abs) {
                self.index.remove_path(&path)?;
            }
        }
        Ok(())
    }

    // ---- Containment (ADR 0023) ----------------------------------------------

    /// After a Place is indexed: its own Border, read and recorded (with the
    /// Places inside it recomputed when it changed), and the regions it lies
    /// inside, from its coordinates. Only a region has a Border.
    fn index_containment(&mut self, id: &str, rel: &str, fm: &Map<String, Value>) -> Result<()> {
        let border = fm
            .get(crate::border::PROPERTY)
            .filter(|_| crate::border::is_region(fm.get("kind")));
        self.record_border(id, rel, border)?;
        self.index.locate_place(id)
    }

    /// The ids of the region Places.
    fn region_ids(&self) -> Result<std::collections::HashSet<String>> {
        Ok(self
            .index
            .property_on(DocType::Place, "kind")?
            .into_iter()
            .filter(|(_, _, k)| crate::border::is_region(Some(k)))
            .map(|(id, _, _)| id)
            .collect())
    }

    /// `(id, path, border value)` for every region Place that sets `border`.
    /// A Place of another kind may carry the Property, written by hand; it is
    /// not a Border (ADR 0023).
    fn bordered_places(&self) -> Result<Vec<(String, String, Value)>> {
        let regions = self.region_ids()?;
        Ok(self
            .index
            .property_on(DocType::Place, crate::border::PROPERTY)?
            .into_iter()
            .filter(|(id, _, _)| regions.contains(id))
            .collect())
    }

    /// The region Places whose `border` names the file `rel`.
    pub fn places_naming_border(&self, rel: &str) -> Result<Vec<String>> {
        Ok(self
            .bordered_places()?
            .into_iter()
            .filter(|(_, path, value)| Self::border_path(path, value).as_deref() == Some(rel))
            .map(|(id, _, _)| id)
            .collect())
    }

    /// Tell Pairing which Border files the Vault's regions name: only those
    /// travel (ADR 0023).
    fn note_border_names(&self) -> Result<()> {
        let names = self
            .bordered_places()?
            .into_iter()
            .filter_map(|(_, path, value)| Self::border_path(&path, &value));
        crate::border::set_named(&self.local_dir, names)
    }

    /// Delete a Border file the Vault no longer wants, unless another region
    /// still names it, leaving a tombstone so a paired Device drops its copy
    /// rather than pushing it back. `except` is the Place letting it go.
    pub fn drop_border_file(&mut self, rel: &str, except: &str) -> Result<bool> {
        if self
            .places_naming_border(rel)?
            .iter()
            .any(|id| id != except)
        {
            return Ok(false);
        }
        crate::border::remove(&self.root, &self.local_dir, rel)?;
        Ok(true)
    }

    /// Read one region's Border file into the index. A file iCloud has not
    /// downloaded yet keeps what was recorded before; one that is missing or
    /// malformed contains nothing, as a region without a Border does.
    fn record_border(
        &mut self,
        id: &str,
        place_path: &str,
        border: Option<&Value>,
    ) -> Result<bool> {
        let Some(rel) = border.and_then(|b| Self::border_path(place_path, b)) else {
            return self.index.set_region_border(id, None);
        };
        let b = crate::border::read(&self.root, id, &rel);
        match b.status {
            crate::border::BorderStatus::Downloading => Ok(false),
            crate::border::BorderStatus::Ok => self.index.set_region_border(id, Some(&b.polygons)),
            _ => self.index.set_region_border(id, None),
        }
    }

    /// Read every region's Border file again and recompute containment where
    /// one changed. Returns the regions that changed.
    fn refresh_borders(&mut self) -> Result<Vec<String>> {
        let mut changed = Vec::new();
        let named = self.bordered_places()?;
        let seen: std::collections::HashSet<String> =
            named.iter().map(|(id, _, _)| id.clone()).collect();
        for (id, path, value) in named {
            if self.record_border(&id, &path, Some(&value))? {
                changed.push(id);
            }
        }
        changed.extend(self.forget_unnamed_borders(&seen)?);
        self.note_border_names()?;
        Ok(changed)
    }

    /// Forget each Border on record whose Place no longer names one. Returns
    /// those regions.
    fn forget_unnamed_borders(
        &mut self,
        named: &std::collections::HashSet<String>,
    ) -> Result<Vec<String>> {
        let mut gone = Vec::new();
        for id in self.index.bordered_regions()? {
            if !named.contains(&id) && self.index.set_region_border(&id, None)? {
                gone.push(id);
            }
        }
        Ok(gone)
    }

    /// A `.geojson` file changed on disk without its Place changing (an edit
    /// in another tool, a Border from a paired Device, a Border command): the
    /// Places inside each region are recomputed. Returns the regions whose
    /// containment changed, for the views to ask again.
    pub fn border_file_changed(&mut self) -> Result<Vec<DocSummary>> {
        // Every Border is read, not only the one that changed: a file can be
        // named by more than one Place, and there are few regions in any Vault.
        let mut out = Vec::new();
        for id in self.refresh_borders()? {
            if let Some(d) = self.index.get(&id)? {
                out.push(d);
            }
        }
        Ok(out)
    }

    /// Record the Board refs of every Composition that has a Board.
    ///
    /// Runs after the file walk rather than inside it: a `file` node names a
    /// path, and a path only resolves once the document it names has been
    /// indexed. Without this a Board's refs would appear only after the user
    /// happened to open it, so material sitting on a Board would show as
    /// untouched Candidate material until then.
    fn index_boards(&mut self) -> Result<()> {
        for comp in self.index.list(Some(DocType::Composition))? {
            let rel = canvas::board_path(&comp.path);
            let Ok(abs) = self.abs(&rel) else { continue };
            if !abs.exists() {
                continue;
            }
            let Ok(text) = fs::read_to_string(&abs) else {
                continue;
            };
            // A canvas this app cannot parse is left alone rather than
            // reported: it is the user's file, and the Board view will say so.
            let Ok(board) = Canvas::parse(&text) else {
                continue;
            };
            if let Some(sync) = self.sync.as_mut() {
                or_unsaved(&rel, sync.record_canvas(&comp.id, &board))?;
            }
            self.record_board_refs(&comp.id, &board)?;
        }
        Ok(())
    }

    /// Parse one file into the index, assigning an id if it has none and
    /// materialising any Scripture pages it mentions, or leaving them to the
    /// round's end while one is open.
    pub fn index_file(&mut self, rel: &str) -> Result<Option<DocSummary>> {
        let d = self.index_file_as(rel, false)?;
        if d.as_ref().is_some_and(|d| d.doc_type == DocType::Place) {
            self.note_border_names()?;
        }
        if !self.merging {
            self.save_pending_pages()?;
        }
        Ok(d)
    }

    /// A markdown file the folder watcher saw change: indexed, unless the
    /// index already holds it as it is on disk. Most of what the watcher
    /// sees is this app's own writes, a merge's or a save's, indexed as they
    /// were written; taking each in again would cost a first sync its every
    /// document twice. Such a file still gives its indexed summary, for the
    /// watcher to announce: a save announces nothing itself, and the other
    /// Panes and Windows refresh only on the announcement.
    pub fn file_changed(&mut self, rel: &str) -> Result<Option<DocSummary>> {
        let on_disk = self
            .abs(rel)
            .ok()
            .filter(|abs| !crate::vault_path::is_link(abs))
            .and_then(|abs| fs::read_to_string(abs).ok());
        if on_disk.is_some() && self.index.text_at(rel)? == on_disk {
            return self.index.get_by_path(rel);
        }
        self.index_file(rel)
    }

    /// Whether Scripture pages wait for a round's end
    /// ([`Vault::materialise_pending`]).
    pub fn has_pending_pages(&self) -> bool {
        !self.pending_pages.is_empty()
    }

    /// `index_file`, told whether the file was just written by this app from
    /// the user's own text. Such a file is never a stale copy, whatever the
    /// snapshots' mtimes say: those carry the sending Device's clock, and a
    /// clock that runs ahead would otherwise have the save replaced by the
    /// older merged text.
    fn index_file_as(&mut self, rel: &str, own_write: bool) -> Result<Option<DocSummary>> {
        // A link is not followed, as the walk does not follow one: read and
        // given an id, a link to a file outside the Vault would turn that file
        // into a Note and sync it to every Device (#86).
        let abs = match self.abs(rel) {
            Ok(abs) if !crate::vault_path::is_link(&abs) => abs,
            _ => {
                self.index.remove_path(rel)?;
                return Ok(None);
            }
        };
        let text = match fs::read_to_string(&abs) {
            Ok(t) => t,
            // Evicted, not deleted: keep what the index knows.
            Err(_) if cloud::is_evicted(&abs) => return Ok(None),
            Err(_) => {
                self.index.remove_path(rel)?;
                return Ok(None);
            }
        };
        let (mut text, mut parsed, id) = self.ensure_id(rel, text)?;
        let mut mtime = mtime_of(&abs);
        // The file holds what merging another Device's edits gave, and
        // nothing of this Device's since: the echo of a merge's write (the
        // folder watcher sees each one). Its pages wait like the merge's.
        let mut merged_echo = false;
        // Another Device's snapshot of this document waits for the merge (a
        // scan that does not merge met its file first), and the file is not
        // newer than that snapshot: it may hold that Device's edit, which
        // this CRDT has not seen. Neither rewritten nor recorded; the merge
        // settles both. A file edited after the snapshot arrived (Obsidian,
        // Finder) is the user's newest text and is recorded as usual, so the
        // merge folds the snapshot into it, and a snapshot that never
        // imports holds back nothing edited after it. Not the merge's own
        // write, indexed before its snapshots count as imported. Not a
        // change left to wait for its file either (`changes_waiting`): the
        // user's file is recorded first, then the change merges with it.
        let awaits_merge = !own_write
            && !self.merging
            && self.sync.as_ref().is_some_and(|s| {
                !s.is_waiting(&id)
                    && s.awaits_import(&id)
                    && s.remote_mtime(&id).is_some_and(|m| m >= mtime)
            });
        let mut saved = true;
        if let Some(sync) = self.sync.as_mut().filter(|_| !awaits_merge) {
            // A file older than another device's snapshot is a stale copy the
            // cloud has not finished replacing: prefer the merged CRDT text.
            if let Some(crdt) = sync.text_of(&id) {
                let remote = sync.remote_mtime(&id);
                let stale = !own_write && crdt != text && remote.is_some_and(|m| m > mtime);
                merged_echo = !own_write && remote.is_some() && (stale || crdt == text);
                if stale {
                    write_atomic(&abs, &crdt)?;
                    text = crdt;
                    parsed = document::parse(rel, &text);
                    mtime = mtime_of(&abs);
                }
            }
            let recorded = or_unsaved(rel, sync.record_local(&id, &text, rel))?;
            saved = recorded.is_some();
            // A save checks only the document it wrote for a missing
            // snapshot (a changed one was just published), never the whole
            // Vault: that is `publish_missing`'s, when Pairing starts and on
            // "Sync now".
            if own_write && recorded == Some(false) && sync.is_missing(&id) {
                saved = or_unsaved(rel, sync.republish(&id, &text, rel))?.is_some();
            }
        }
        let date_names = self.schema.date_names();
        self.index
            .upsert(&id, rel, mtime, &text, &parsed, &date_names)?;
        // While a round is open, the pages the user's own save cites wait as
        // the merge's do: the other Device's may be on their way.
        let pages_wait = self.merging || merged_echo || self.round_open;
        let mut done = self.index_rest(&id, rel, &parsed, pages_wait);
        // The user's own writes record what waits here; the other callers
        // once, after the files they index.
        if own_write {
            done = done.and_then(|()| self.save_pending_pages());
        }
        if !saved || done.is_err() {
            self.index.mark_stale(rel, mtime)?;
        }
        done?;
        self.index.get(&id)
    }

    /// What indexing a file does once its own row is written. The Scripture
    /// pages it cites wait for the round's end when `pages_wait`.
    fn index_rest(
        &mut self,
        id: &str,
        rel: &str,
        parsed: &ParsedDoc,
        pages_wait: bool,
    ) -> Result<()> {
        if parsed.doc_type == DocType::Place {
            self.index_containment(id, rel, &parsed.frontmatter)?;
        }
        let passages: Vec<Passage> = parsed
            .references
            .iter()
            .flat_map(|d| d.passages.iter().copied())
            .collect();
        if pages_wait {
            let before = self.pending_pages.len();
            self.pending_pages
                .extend(passages.iter().flat_map(templates::pages_for));
            self.pending_dirty |= self.pending_pages.len() != before;
        } else {
            self.materialise(&passages)?;
        }
        Ok(())
    }

    /// The document's id, giving the file one when it has none. A file whose
    /// frontmatter cannot take an `id` line safely (YAML that does not parse,
    /// or an `id` key holding nothing usable) is never written to: it is
    /// known by an id derived from its path until the user fixes it.
    ///
    /// A file whose id another file already holds is a copy (#63): duplicated
    /// in Finder or Obsidian, the `id:` line came along. Two files on one id
    /// would share one index row and one history, each save replacing the
    /// other, so the copy gets an id of its own. The file the index already
    /// knows is the original; a walk over a new index finds the original first
    /// (`reindex` orders its files for that).
    fn ensure_id(&self, rel: &str, text: String) -> Result<(String, ParsedDoc, String)> {
        let mut parsed = document::parse(rel, &text);
        if let Some(id) = parsed.id.clone() {
            if !self.held_elsewhere(&id, rel)? {
                return Ok((text, parsed, id));
            }
            let id = new_id();
            let text = document::set_frontmatter_field(&text, "id", Some(&id));
            write_atomic(&self.abs(rel)?, &text)?;
            let mut parsed = document::parse(rel, &text);
            parsed.id = Some(id.clone());
            return Ok((text, parsed, id));
        }
        if !document::can_add_field(&text, "id") {
            let id = path_id(rel);
            parsed.id = Some(id.clone());
            return Ok((text, parsed, id));
        }
        let id = new_id();
        let text = document::with_frontmatter_fields(&text, &[("id", &id)]);
        write_atomic(&self.abs(rel)?, &text)?;
        let mut parsed = document::parse(rel, &text);
        parsed.id = Some(id.clone());
        Ok((text, parsed, id))
    }

    /// Whether `id` belongs to a file other than `rel` that is still there.
    /// One that is gone was renamed or moved, and `rel` is where it went.
    /// Paths differing only in case are taken as one file: on a
    /// case-insensitive disk they are.
    fn held_elsewhere(&self, id: &str, rel: &str) -> Result<bool> {
        let Some(other) = self.index.get(id)? else {
            return Ok(false);
        };
        if other.path.to_lowercase() == rel.to_lowercase() {
            return Ok(false);
        }
        // A file there that is another, or cannot say, does not hold the id
        // against `rel`, which does say; one that cannot be read may.
        Ok(self.abs(&other.path).is_ok_and(|p| cloud::occupied(&p))
            && !matches!(
                self.file_is(id, &other.path),
                FileIs::Another | FileIs::Unidentified
            ))
    }

    /// Create the Book / Chapter / Verse pages a set of Passages implies.
    pub fn materialise(&mut self, passages: &[Passage]) -> Result<Vec<DocSummary>> {
        let mut wanted: Vec<Page> = passages.iter().flat_map(templates::pages_for).collect();
        wanted.sort();
        wanted.dedup();
        self.create_pages(wanted)
    }

    /// Create the Scripture pages that wait, cited by documents a merge
    /// wrote or saved while the round was open, those no page has arrived for
    /// meanwhile: when the round ends or pauses, so the other Device's own
    /// page arrives first and each page exists once. One that cannot be
    /// created is tried again the next time, and holds back no other.
    /// Returns the pages created, with the first error too when one failed.
    pub fn materialise_pending(&mut self) -> std::result::Result<Vec<DocSummary>, PartlyApplied> {
        self.round_open = false;
        let mut changed = Vec::new();
        let mut first_err = None;
        for page in std::mem::take(&mut self.pending_pages) {
            match self.create_pages([page]) {
                Ok(created) => changed.extend(created),
                Err(e) => {
                    self.pending_pages.insert(page);
                    first_err.get_or_insert(e);
                }
            }
        }
        let file = self.local_dir.join(PENDING_PAGES_FILE);
        let recorded = if self.pending_pages.is_empty() && file.exists() {
            fs::remove_file(file).map_err(Error::from)
        } else {
            self.pending_dirty = !self.pending_pages.is_empty();
            self.save_pending_pages()
        };
        match recorded {
            Ok(()) => self.pending_dirty = false,
            Err(e) => {
                first_err.get_or_insert(e);
            }
        }
        match first_err {
            Some(error) => Err(PartlyApplied { changed, error }),
            None => Ok(changed),
        }
    }

    /// Record the pages waiting for the round's end, when they changed.
    fn save_pending_pages(&mut self) -> Result<()> {
        if !self.pending_dirty {
            return Ok(());
        }
        write_atomic(
            &self.local_dir.join(PENDING_PAGES_FILE),
            &serde_json::to_string(&self.pending_pages)?,
        )?;
        self.pending_dirty = false;
        Ok(())
    }

    fn create_pages(&mut self, wanted: impl IntoIterator<Item = Page>) -> Result<Vec<DocSummary>> {
        let mut created = Vec::new();
        for (b, c, v) in wanted {
            let rel = templates::scripture_path(b, c, v);
            if self.index.has_path(&rel)? || cloud::occupied(&self.abs(&rel)?) {
                continue;
            }
            let id = new_id();
            write_atomic(&self.abs(&rel)?, &templates::scripture_page(&id, b, c, v))?;
            if let Some(d) = self.index_file(&rel)? {
                created.push(d);
            }
        }
        Ok(created)
    }

    pub fn forget(&mut self, rel: &str) -> Result<()> {
        self.index.remove_path(rel)?;
        self.note_border_names()
    }

    /// A file the watcher saw disappear. Forgotten if it is really gone;
    /// kept if iCloud only evicted it (see `cloud`). Returns whether it was
    /// forgotten.
    pub fn vanished(&mut self, rel: &str) -> Result<bool> {
        if self.abs(rel).is_ok_and(|abs| cloud::is_evicted(&abs)) {
            return Ok(false);
        }
        self.forget(rel)?;
        Ok(true)
    }

    /// The Folders inside a type's own folder (PLAN §31): every directory
    /// under `Notes/` or `Compositions/`, nested ones and empty ones
    /// included, as paths relative to that folder (`Sermons/2026`), sorted.
    ///
    /// Only Notes and Compositions have Folders. Hidden directories are
    /// skipped as the scan skips them, and a link is never followed, nor
    /// listed: a Folder that leads out of the Vault cannot be shown, so
    /// nothing can be created or moved into it (#87).
    pub fn folders(&self, doc_type: DocType) -> Result<Vec<String>> {
        let top = Self::folder_root(doc_type)?;
        let base = self.abs(top)?;
        if !base.is_dir() || crate::vault_path::is_link(&base) {
            return Ok(vec![]);
        }
        let mut out: Vec<String> = walkdir::WalkDir::new(&base)
            .follow_links(false)
            .min_depth(1)
            .into_iter()
            .filter_entry(is_walked)
            .filter_map(|e| e.ok())
            .filter(|e| e.file_type().is_dir())
            .filter_map(|e| {
                let rel = e.path().strip_prefix(&base).ok()?;
                let rel = rel.to_string_lossy().replace('\\', "/");
                // Checked as any path from the UI is: the shape, and no link
                // on the way out of the Vault.
                self.abs(&format!("{top}/{rel}")).ok()?;
                Some(rel)
            })
            .collect();
        out.sort();
        Ok(out)
    }

    /// The Vault-relative path of the Folder `path` (relative to the type's
    /// folder, `""` for the type's folder itself), checked: its shape, no
    /// hidden segment, and no link on the way out of the Vault (#87).
    fn folder_rel(&self, doc_type: DocType, path: &str) -> Result<String> {
        let top = Self::folder_root(doc_type)?;
        let path = path.trim_matches('/');
        if crate::vault_path::is_link(&self.root.join(top)) {
            return Err(Error::Invalid(format!("not a Folder: {top}")));
        }
        if path.is_empty() {
            self.abs(top)?;
            return Ok(top.to_string());
        }
        if path.split('/').any(|seg| seg.starts_with('.')) {
            return Err(Error::Invalid(format!("not a Folder: {path}")));
        }
        let rel = format!("{top}/{path}");
        self.abs(&rel)?;
        // A link anywhere on the way, even one leading elsewhere inside the
        // Vault (`Notes/Sync -> ../.bible-study`), is not a Folder: Folders
        // are real directories under the type's folder, as `folders` lists them.
        let mut at = self.root.join(top);
        if crate::vault_path::is_link(&at) {
            return Err(Error::Invalid(format!("not a Folder: {path}")));
        }
        for seg in path.split('/') {
            at = at.join(seg);
            if crate::vault_path::is_link(&at) {
                return Err(Error::Invalid(format!("not a Folder: {path}")));
            }
        }
        Ok(rel)
    }

    /// Make the Folder `name` inside `parent` (relative to the type's folder,
    /// `""` for the top), keeping the name's capitalisation: a Folder has no
    /// `title` to carry it. Refused, with nothing written, for a name that is
    /// empty, starts with a dot or holds a character a file name cannot
    /// (`/ \ : * ? " < > |`), or that a sibling already has, ignoring case.
    /// Returns the new Folder's path relative to the type's folder.
    pub fn create_folder(&mut self, doc_type: DocType, parent: &str, name: &str) -> Result<String> {
        let name = check_folder_name(name)?;
        let parent_rel = self.folder_rel(doc_type, parent)?;
        let parent_abs = self.abs(&parent_rel)?;
        if parent_abs.exists() && (!parent_abs.is_dir() || crate::vault_path::is_link(&parent_abs))
        {
            return Err(Error::Invalid(format!("not a Folder: {parent}")));
        }
        if !parent_abs.exists() && parent_rel != Self::folder_root(doc_type)? {
            return Err(Error::NotFound(parent.to_string()));
        }
        if let Some(clash) = sibling_named(&parent_abs, &name) {
            return Err(Error::Invalid(format!("“{clash}” is already there")));
        }
        let rel = format!("{parent_rel}/{name}");
        fs::create_dir_all(&parent_abs)?;
        // `create_dir`, not `create_dir_all`: a name the disk takes for an
        // existing Folder's (a trailing dot on Windows, another Unicode
        // spelling on macOS) is refused rather than reported as made.
        match fs::create_dir(self.abs(&rel)?) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                return Err(Error::Invalid(format!("“{name}” is already there")));
            }
            Err(e) => return Err(e.into()),
        }
        let top = Self::folder_root(doc_type)?;
        Ok(rel[top.len() + 1..].to_string())
    }

    /// Delete the Folder `path` (relative to the type's folder) if it holds no
    /// file: tidying never deletes documents. OS clutter (`.DS_Store`,
    /// `Thumbs.db`) does not count and goes with it, as do Folders inside it
    /// that are empty too. Returns what stopped it, as paths relative to the
    /// Folder (a document, a picture, a `.canvas`, a link, a file iCloud has
    /// evicted), and deletes nothing when that list is not empty; an empty
    /// list means the Folder is gone. The UI words the refusal in its own
    /// language from that list.
    pub fn delete_folder(&mut self, doc_type: DocType, path: &str) -> Result<Vec<String>> {
        if path.trim_matches('/').is_empty() {
            return Err(Error::Invalid("a type's own folder is not a Folder".into()));
        }
        let rel = self.folder_rel(doc_type, path)?;
        let abs = self.abs(&rel)?;
        if !abs.is_dir() || crate::vault_path::is_link(&abs) {
            return Err(Error::NotFound(path.to_string()));
        }
        let mut held = Vec::new();
        let mut clutter = Vec::new();
        let mut dirs = Vec::new();
        // Hidden entries are walked too: an evicted file's placeholder is one.
        for e in walkdir::WalkDir::new(&abs).follow_links(false).min_depth(1) {
            let e = e.map_err(|e| Error::Invalid(e.to_string()))?;
            let name = e.file_name().to_string_lossy();
            if e.file_type().is_dir() {
                dirs.push(e.path().to_path_buf());
            } else if e.file_type().is_file() && OS_CLUTTER.contains(&name.as_ref()) {
                clutter.push(e.path().to_path_buf());
            } else {
                let inner = e.path().strip_prefix(&abs).unwrap_or(e.path());
                held.push(inner.to_string_lossy().replace('\\', "/"));
            }
        }
        if !held.is_empty() {
            held.sort();
            return Ok(held);
        }
        for f in clutter {
            fs::remove_file(f)?;
        }
        // Deepest first; `remove_dir` never removes anything but an empty one.
        dirs.sort_by_key(|d| std::cmp::Reverse(d.components().count()));
        for d in dirs {
            fs::remove_dir(d)?;
        }
        fs::remove_dir(&abs)?;
        Ok(vec![])
    }

    /// Move the Note or Composition `id` into the Folder `into` (relative to
    /// its type's folder, `""` for the top), through [`Vault::relocate`], so
    /// a Composition's Board and other Boards' cards follow it (PLAN §31).
    ///
    /// A move never renames: a Folder already holding a file of the same
    /// name, ignoring case, refuses it with the clash named, rather than
    /// adding " 2". A move stays inside the document's own type's folder, so
    /// a Note never lands in `Compositions/` (its `type` would still say
    /// Note). A document stored outside its type's folder moves under it. A
    /// file still downloading from the cloud is refused, as `rename` refuses
    /// one. The Folder the document leaves is kept: the person arranged it.
    pub fn move_document(&mut self, id: &str, into: &str) -> Result<DocumentView> {
        let summary = self
            .index
            .get(id)?
            .ok_or_else(|| Error::NotFound(id.into()))?;
        let dest = self.folder_rel(summary.doc_type, into)?;
        let dest_abs = self.abs(&dest)?;
        let top = Self::folder_root(summary.doc_type)?;
        if dest != top && (!dest_abs.is_dir() || crate::vault_path::is_link(&dest_abs)) {
            return Err(Error::NotFound(into.to_string()));
        }
        let name = summary
            .path
            .rsplit('/')
            .next()
            .unwrap_or(&summary.path)
            .to_string();
        let to = format!("{dest}/{name}");
        if to == summary.path {
            return self.read(id);
        }
        let from_abs = self.abs(&summary.path)?;
        let board = self.abs(&canvas::board_path(&summary.path))?;
        if cloud::is_evicted(&from_abs) {
            return Err(cloud::downloading(&from_abs));
        }
        if summary.doc_type == DocType::Composition && cloud::is_evicted(&board) {
            return Err(cloud::downloading(&board));
        }
        let mut clash = sibling_named(&dest_abs, &name);
        if clash.is_none() && summary.doc_type == DocType::Composition && board.exists() {
            let board_name = canvas::board_path(&name);
            clash = sibling_named(&dest_abs, &board_name);
        }
        if let Some(clash) = clash {
            return Err(Error::Invalid(format!(
                "“{clash}” is already in {}",
                if into.trim_matches('/').is_empty() {
                    top
                } else {
                    into
                }
            )));
        }
        self.relocate(id, &summary.path, &to, false, Origin::Here)?;
        self.read(id)
    }

    /// Rename the Folder `path` (relative to the type's folder) to `name`,
    /// by [`Vault::move_folder_to`]: its documents stay inside it, with their
    /// titles and every `[[link]]` to them as they were (a link names a
    /// title, not a path). Refused for a bad name (#148's rules) and for a
    /// name a sibling already has, ignoring case: never merged. Returns the
    /// Folder's new path.
    pub fn rename_folder(&mut self, doc_type: DocType, path: &str, name: &str) -> Result<String> {
        let name = check_folder_name(name)?;
        let path = path.trim_matches('/');
        let parent = path.rsplit_once('/').map(|(p, _)| p).unwrap_or("");
        self.move_folder_to(doc_type, path, parent, &name)
    }

    /// Move the Folder `path` into the Folder `into` (both relative to the
    /// type's folder, `""` for the top), by [`Vault::move_folder_to`].
    /// Refused into itself or one of its own Folders. Returns its new path.
    pub fn move_folder(&mut self, doc_type: DocType, path: &str, into: &str) -> Result<String> {
        let path = path.trim_matches('/');
        let name = path.rsplit('/').next().unwrap_or(path).to_string();
        self.move_folder_to(doc_type, path, into.trim_matches('/'), &name)
    }

    /// Move the Folder `path` to `into/name`, everything in it included, and
    /// every document inside through [`Vault::relocate_all`], so Boards stay
    /// beside their Compositions and other Boards' cards follow (PLAN §31).
    /// Refused, with nothing moved, when the place is taken (ignoring case,
    /// unless it is the Folder itself: a rename that only changes case), when
    /// `into` is the Folder or inside it, or when a file inside is still
    /// downloading from the cloud.
    fn move_folder_to(
        &mut self,
        doc_type: DocType,
        path: &str,
        into: &str,
        name: &str,
    ) -> Result<String> {
        if path.is_empty() {
            return Err(Error::Invalid("a type's own folder is not a Folder".into()));
        }
        let from_rel = self.folder_rel(doc_type, path)?;
        let from_abs = self.abs(&from_rel)?;
        if !from_abs.is_dir() || crate::vault_path::is_link(&from_abs) {
            return Err(Error::NotFound(path.to_string()));
        }
        if into == path || into.starts_with(&format!("{path}/")) {
            return Err(Error::Invalid(format!("“{path}” cannot go inside itself")));
        }
        let into_rel = self.folder_rel(doc_type, into)?;
        let into_abs = self.abs(&into_rel)?;
        if !into_abs.is_dir() || crate::vault_path::is_link(&into_abs) {
            return Err(Error::NotFound(into.to_string()));
        }
        let to_path = if into.is_empty() {
            name.to_string()
        } else {
            format!("{into}/{name}")
        };
        if to_path == path {
            return Ok(to_path);
        }
        let own_parent = path.rsplit_once('/').map(|(p, _)| p).unwrap_or("");
        let own_name = path.rsplit('/').next().unwrap_or(path);
        if let Some(clash) = sibling_named(&into_abs, name) {
            if !(into == own_parent && clash == own_name) {
                return Err(Error::Invalid(format!("“{clash}” is already there")));
            }
        }
        let evicted = walkdir::WalkDir::new(&from_abs)
            .follow_links(false)
            .into_iter()
            .filter_map(|e| e.ok())
            .find(|e| cloud::is_placeholder(e.path()));
        if let Some(e) = evicted {
            let original = cloud::original_of(e.path()).unwrap_or_else(|| e.path().to_path_buf());
            return Err(cloud::downloading(&original));
        }
        let to_rel = format!("{}/{to_path}", Self::folder_root(doc_type)?);
        let to_abs = self.abs(&to_rel)?;
        let prefix = format!("{from_rel}/");
        let moves: Vec<(String, String, String)> = self
            .index
            .list(None)?
            .into_iter()
            .filter_map(|d| {
                let rest = d.path.strip_prefix(&prefix)?.to_string();
                Some((d.id, d.path, format!("{to_rel}/{rest}")))
            })
            .collect();
        fs::rename(&from_abs, &to_abs)?;
        // The files have moved, Boards beside their Compositions with them;
        // from here every step runs for every document even if one fails,
        // so an error never leaves the index half moved.
        for (_, from, _) in &moves {
            self.index.remove_path(from)?;
        }
        self.reindex_moved(&moves, false).1.map_or(Ok(()), Err)?;
        Ok(to_path)
    }

    /// The type's own folder, for a type that has Folders.
    fn folder_root(doc_type: DocType) -> Result<&'static str> {
        match doc_type {
            DocType::Note | DocType::Composition => Ok(doc_type.default_folder()),
            _ => Err(Error::Invalid(format!(
                "a {} has no Folders",
                doc_type.default_folder()
            ))),
        }
    }

    /// A folder appeared, was renamed or went away outside the app (Finder,
    /// Obsidian). A folder's own event is often all the watcher hears: the
    /// files moved with it raise none. So the documents indexed under `rel`
    /// that are gone are forgotten, and the documents now under it are
    /// indexed, each keeping its id, so a renamed Folder's documents move
    /// rather than appear twice. Returns what changed and the paths removed.
    pub fn folder_changed(&mut self, rel: &str) -> Result<(Vec<DocSummary>, Vec<String>)> {
        let abs = self.abs(rel)?;
        let prefix = format!("{rel}/");
        let mut removed = Vec::new();
        for d in self.index.list(None)? {
            if d.path.starts_with(&prefix)
                && !self.abs(&d.path).is_ok_and(|p| cloud::occupied(&p))
                && self.vanished(&d.path)?
            {
                removed.push(d.path);
            }
        }
        let mut changed = Vec::new();
        if abs.is_dir() && !crate::vault_path::is_link(&abs) {
            let files: Vec<String> = walkdir::WalkDir::new(&abs)
                .follow_links(false)
                .into_iter()
                .filter_entry(is_walked)
                .filter_map(|e| e.ok())
                .filter(|e| e.file_type().is_file() && is_markdown(e.path()))
                .filter_map(|e| self.rel(e.path()))
                .collect();
            for f in files {
                if let Some(d) = self.index_file(&f)? {
                    changed.push(d);
                }
            }
        }
        Ok((changed, removed))
    }

    /// Everything under the Vault that iCloud has evicted, by the path it
    /// will have once downloaded: documents, Boards, attachments and the sync
    /// snapshots alike. The shell asks iCloud for each.
    pub fn evicted(&self) -> Vec<PathBuf> {
        cloud::evicted_under(&self.root)
    }

    pub fn read(&self, id: &str) -> Result<DocumentView> {
        let summary = self
            .index
            .get(id)?
            .ok_or_else(|| Error::NotFound(id.into()))?;
        let abs = self.abs(&summary.path)?;
        if cloud::is_evicted(&abs) {
            return Err(cloud::downloading(&abs));
        }
        let text = fs::read_to_string(abs)?;
        let parsed = document::parse(&summary.path, &text);
        Ok(DocumentView {
            summary,
            text,
            frontmatter: parsed.frontmatter,
            body_offset: parsed.body_offset,
            links: parsed.links,
            tags: parsed.tags,
            references: parsed.references,
        })
    }

    /// Replace a document's full text (frontmatter included) and re-index it.
    pub fn write(&mut self, id: &str, text: &str) -> Result<DocumentView> {
        let summary = self
            .index
            .get(id)?
            .ok_or_else(|| Error::NotFound(id.into()))?;
        if cloud::is_evicted(&self.abs(&summary.path)?) {
            return Err(cloud::downloading(&self.abs(&summary.path)?));
        }
        // Never let a save drop the id.
        let text = document::with_frontmatter_fields(text, &[("id", id)]);
        write_atomic(&self.abs(&summary.path)?, &text)?;
        self.index_file_as(&summary.path, true)?;
        if summary.doc_type == DocType::Place {
            self.note_border_names()?;
        }
        self.read(id)
    }

    /// Save a document typed from `base`, the text the editor started from
    /// (#316). When the file has changed since (an arriving edit was merged
    /// in, or it was edited outside the app), the save is merged with it
    /// rather than written over it, so neither the edit nor the typing is
    /// lost. Without a base, the same as [`Vault::write`].
    pub fn write_from(&mut self, id: &str, text: &str, base: Option<&str>) -> Result<Saved> {
        let summary = self
            .index
            .get(id)?
            .ok_or_else(|| Error::NotFound(id.into()))?;
        let abs = self.abs(&summary.path)?;
        let lf = |s: &str| s.replace("\r\n", "\n");
        let file = match base {
            Some(_) if !cloud::is_evicted(&abs) => fs::read_to_string(&abs).ok(),
            _ => None,
        };
        let outside = match (base, file) {
            (Some(base), Some(file)) if lf(&file) != lf(base) && lf(&file) != lf(text) => {
                Some(OutsideEdit {
                    base: base.to_string(),
                    file,
                })
            }
            _ => None,
        };
        let view = match &outside {
            Some(o) => {
                // Merged with "\n" line breaks, then given the save's own.
                let merged = crate::merge_text::merge3(&lf(&o.base), &lf(&o.file), &lf(text));
                let merged = if text.contains("\r\n") {
                    merged.replace('\n', "\r\n")
                } else {
                    merged
                };
                self.write(id, &merged)?
            }
            None => self.write(id, text)?,
        };
        Ok(Saved { view, outside })
    }

    /// The Board of a Composition, or `None` when it has none yet.
    ///
    /// A Board has no id of its own: it is the `.canvas` beside the
    /// Composition's `.md` (ADR 0009). The file on disk wins over the CRDT the
    /// same way a document's text does — it may have been edited in Obsidian
    /// since this Device last looked — so reading folds the file in first.
    pub fn read_board(&mut self, id: &str) -> Result<Option<Canvas>> {
        let summary = self
            .index
            .get(id)?
            .ok_or_else(|| Error::NotFound(id.into()))?;
        let rel = canvas::board_path(&summary.path);
        let abs = self.abs(&rel)?;
        if !abs.exists() {
            // No file: the CRDT may still hold a Board another Device made,
            // not yet materialised here.
            return Ok(self.sync.as_mut().and_then(|s| s.canvas_of(id)));
        }
        let parsed = Canvas::parse(&fs::read_to_string(&abs)?)?;
        let board = if let Some(sync) = self.sync.as_mut() {
            // Structural reconcile (PLAN §17.14): diff the file against the
            // map node by node, so an untouched node records no operation and
            // a concurrent remote edit to it survives.
            or_unsaved(&rel, sync.record_canvas(id, &parsed))?;
            match sync.canvas_of(id) {
                Some(merged) => {
                    if merged != parsed {
                        write_atomic(&abs, &merged.to_json())?;
                    }
                    merged
                }
                None => parsed,
            }
        } else {
            parsed
        };
        // An edit made elsewhere — Obsidian, or another Device — changes what
        // the Board references, so the refs are recorded on read as well as on
        // write.
        self.record_board_refs(id, &board)?;
        Ok(Some(board))
    }

    /// Fold an outside edit to a `.canvas` file into its Composition's Board
    /// (PLAN §17.14, ADR 0009): the watcher's half of what `read_board` does
    /// on open, so a Board edited in Obsidian refreshes while it is on screen.
    ///
    /// Structural, like `read_board`: the file is diffed against the map node
    /// by node, so an untouched node records nothing. Returns the Composition
    /// when its Board actually changed, and `None` for a canvas that pairs
    /// with no Composition, one this app cannot parse, or the echo of this
    /// app's own `write_board` — which recorded the same Board already, so
    /// announcing it would only make the open Board reload what it just saved.
    pub fn fold_board_file(&mut self, rel: &str) -> Result<Option<DocSummary>> {
        let Some(md) = canvas::composition_path(rel) else {
            return Ok(None);
        };
        let Some(comp) = self.index.get_by_path(&md)? else {
            return Ok(None);
        };
        if comp.doc_type != DocType::Composition {
            return Ok(None);
        }
        let Ok(abs) = self.abs(rel) else {
            return Ok(None);
        };
        if crate::vault_path::is_link(&abs) {
            return Ok(None);
        }
        let Ok(text) = fs::read_to_string(&abs) else {
            return Ok(None);
        };
        let Ok(parsed) = Canvas::parse(&text) else {
            return Ok(None);
        };
        let (changed, board) = match self.sync.as_mut() {
            Some(sync) => {
                let before = sync.canvas_of(&comp.id);
                let recorded = sync.record_canvas(&comp.id, &parsed);
                let changed = or_unsaved(&comp.path, recorded)?
                    .unwrap_or_else(|| before.as_ref() != Some(&parsed));
                let merged = sync.canvas_of(&comp.id).unwrap_or_else(|| parsed.clone());
                if merged != parsed {
                    write_atomic(&abs, &merged.to_json())?;
                }
                (changed, merged)
            }
            None => (true, parsed),
        };
        if !changed {
            return Ok(None);
        }
        self.record_board_refs(&comp.id, &board)?;
        Ok(Some(comp))
    }

    /// Record which documents a Board references, so they show as on the Board
    /// rather than as untouched Candidates (PLAN §17.6).
    fn record_board_refs(&mut self, id: &str, board: &Canvas) -> Result<()> {
        let targets: Vec<String> = board.targets().into_iter().map(str::to_string).collect();
        self.index.set_board_refs(id, &targets)
    }

    /// Replace a Composition's Board, writing the `.canvas` file and folding
    /// it into the CRDT. An empty Board writes no file: a Composition that was
    /// only ever opened should not litter the vault with empty canvases.
    pub fn write_board(&mut self, id: &str, board: &Canvas) -> Result<()> {
        let summary = self
            .index
            .get(id)?
            .ok_or_else(|| Error::NotFound(id.into()))?;
        let rel = canvas::board_path(&summary.path);
        let abs = self.abs(&rel)?;
        if cloud::is_evicted(&abs) {
            return Err(cloud::downloading(&abs));
        }
        if let Some(sync) = self.sync.as_mut() {
            or_unsaved(&rel, sync.record_canvas(id, board))?;
        }
        self.record_board_refs(id, board)?;
        if board.is_empty() && !abs.exists() {
            return Ok(());
        }
        write_atomic(&abs, &board.to_json())?;
        Ok(())
    }

    /// The Board excerpt for each `(path, subpath)` a Board references.
    /// File name for a title: lowercase, filesystem-safe, unique within `folder`.
    /// `keep` is the document's own path, so renaming a file to a different
    /// casing of itself is not a clash (case-insensitive file systems would
    /// otherwise report it as existing and append " 2").
    fn unique_path(&self, folder: &str, title: &str, keep: Option<&str>) -> Result<String> {
        let base = sanitize_title(title).to_lowercase();
        let mut n = 1;
        loop {
            let name = if n == 1 {
                base.clone()
            } else {
                format!("{base} {n}")
            };
            let rel = if folder.is_empty() {
                format!("{name}.md")
            } else {
                format!("{folder}/{name}.md")
            };
            // Nor beside a cards file left by a page renamed elsewhere: it
            // would pair with the wrong page.
            if keep.is_some_and(|k| k.to_lowercase() == rel.to_lowercase())
                || !cloud::occupied(&self.abs(&rel)?)
                    && !cloud::occupied(&self.abs(&dashboard::cards_path(&rel))?)
            {
                return Ok(rel);
            }
            n += 1;
        }
    }

    /// Whether the display title needs a `title` property, i.e. it carries
    /// capitalisation the lowercase file stem cannot reproduce.
    fn needs_title_field(rel: &str, title: &str) -> bool {
        document::display_title(&document::title_from_path(rel)) != title
    }

    /// The moment a Clipping was kept, as a file name may spell it: dots
    /// rather than colons, which no Windows path may contain (and which
    /// `sanitize_title` would strip anyway).
    fn stamp_now() -> String {
        chrono::Local::now().format("%Y-%m-%d %H.%M").to_string()
    }

    /// A Clipping's file name: its Citation, plus the moment it was kept.
    ///
    /// A Clipping has no title (ADR 0013), so the Source and Locator it names
    /// are what identify it — the one label for an excerpt that is not
    /// invented. The timestamp is what makes it unique: two Clippings from one
    /// paragraph are ordinary, and `unique_path`'s " 2" would tell them apart
    /// by nothing a reader could use. It also unties the name from the
    /// Source's title, so renaming a Source cannot make two stems collide.
    fn citation_stem(fields: &Map<String, Value>, stamp: &str) -> String {
        let text = |k: &str| {
            fields
                .get(k)
                .and_then(Value::as_str)
                .map(str::trim)
                .unwrap_or_default()
        };
        // `source` arrives as a wikilink, since that is what is written to
        // frontmatter; the stem wants the Source's name alone.
        let source = link_words(text("source"));
        let parts = [source, text("locator"), stamp];
        parts
            .iter()
            .filter(|p| !p.is_empty())
            .cloned()
            .collect::<Vec<_>>()
            .join(" ")
    }

    /// Create a new document from its type's template.
    pub fn create(
        &mut self,
        doc_type: DocType,
        title: &str,
        fields: &Map<String, Value>,
        body: &str,
    ) -> Result<DocumentView> {
        self.create_in(doc_type, None, title, fields, body)
    }

    /// [`Vault::create`], inside the Folder `folder` (relative to the type's
    /// folder) when one is given: "New Note here" (PLAN §31). Only a Note or
    /// a Composition has Folders, and the Folder must already exist.
    pub fn create_in(
        &mut self,
        doc_type: DocType,
        folder: Option<&str>,
        title: &str,
        fields: &Map<String, Value>,
        body: &str,
    ) -> Result<DocumentView> {
        if doc_type.is_scripture() {
            return Err(Error::Invalid(
                "Scripture pages are created by mentioning them".into(),
            ));
        }
        // A new document goes in its type's folder, or in a Folder inside it
        // (checked by `folder_rel`, so it cannot name one outside the Vault,
        // #87). There is no field to name another: `folder` in `fields` is
        // written as an ordinary Property.
        let folder = match folder
            .map(|f| f.trim_matches('/'))
            .filter(|f| !f.is_empty())
        {
            Some(f) => {
                let rel = self.folder_rel(doc_type, f)?;
                let abs = self.abs(&rel)?;
                if !abs.is_dir() || crate::vault_path::is_link(&abs) {
                    return Err(Error::NotFound(f.to_string()));
                }
                rel
            }
            None => doc_type.default_folder().to_string(),
        };
        let folder = folder.as_str();
        let mut fields = fields.clone();
        // A Clipping is named by its Citation and never carries a title
        // (ADR 0013); the `title` argument is ignored for one, and a `title`
        // field a caller passed is dropped rather than written.
        let title = if doc_type == DocType::Clipping {
            fields.remove("title");
            Self::citation_stem(&fields, &Self::stamp_now())
        } else {
            document::display_title(&sanitize_title(title))
        };
        let rel = self.unique_path(folder, &title, None)?;
        if doc_type != DocType::Clipping
            && !fields.contains_key("title")
            && Self::needs_title_field(&rel, &title)
        {
            fields.insert("title".into(), Value::String(title.clone()));
        }
        let id = new_id();
        write_atomic(
            &self.abs(&rel)?,
            &templates::new_document(&id, doc_type, &fields, body),
        )?;
        self.index_file(&rel)?;
        // A Dashboard's cards file is made with it, holding its page's id
        // from the start (ADR 0035).
        if doc_type == DocType::Dashboard {
            self.write_dashboard(&id, &Dashboard::for_page(&id))?;
        }
        self.read(&id)
    }

    /// Copy a Composition into a new one titled `title` (PLAN §14.8, ADR 0007):
    /// the same body, Tags and Properties, a fresh id, and a copy of its Board.
    ///
    /// This is how a talk is adapted to a new occasion: a fork, not a Version,
    /// so the copy starts with no history and no Versions of its own. The
    /// Board comes along because a Version covers talk and Board together
    /// (ADR 0009) — the copy is of that moment, and a talk thought out on a
    /// Board would lose its outline otherwise. What belongs to the old
    /// occasion does not come along: `occasion` and `date` are emptied when
    /// present, and `created` is now.
    pub fn duplicate(&mut self, id: &str, title: &str) -> Result<DocumentView> {
        let summary = self
            .index
            .get(id)?
            .ok_or_else(|| Error::NotFound(id.into()))?;
        if summary.doc_type != DocType::Composition {
            return Err(Error::Invalid(
                "Only a Composition can be duplicated".into(),
            ));
        }
        let title = document::display_title(&sanitize_title(title));
        let folder = summary
            .path
            .rsplit_once('/')
            .map(|(f, _)| f.to_string())
            .unwrap_or_default();
        let rel = self.unique_path(&folder, &title, None)?;
        let new = new_id();
        let mut text = fs::read_to_string(self.abs(&summary.path)?)?;
        text = document::set_frontmatter_field(&text, "id", Some(&new));
        text = document::set_frontmatter_field(
            &text,
            "title",
            Self::needs_title_field(&rel, &title).then_some(title.as_str()),
        );
        let created = chrono::Local::now().format("%Y-%m-%dT%H:%M:%S").to_string();
        text = document::set_frontmatter_field(&text, "created", Some(&created));
        for key in ["occasion", "date"] {
            if document::parse(&rel, &text).frontmatter.contains_key(key) {
                text = document::set_frontmatter_field(&text, key, Some(""));
            }
        }
        write_atomic(&self.abs(&rel)?, &text)?;
        self.index_file_as(&rel, true)?;
        if let Some(board) = self.read_board(id)? {
            if !board.is_empty() {
                self.write_board(&new, &board)?;
            }
        }
        self.read(&new)
    }

    /// Rename a document and rewrite `[[Old]]` links across the vault.
    pub fn rename(&mut self, id: &str, new_title: &str) -> Result<DocumentView> {
        let summary = self
            .index
            .get(id)?
            .ok_or_else(|| Error::NotFound(id.into()))?;
        if summary.doc_type == DocType::Clipping {
            // A Clipping has no title to change (ADR 0013). Refusing beats
            // quietly writing one back: the caller has misunderstood what it
            // holds, and the file name is a Citation the app derives.
            return Err(Error::Invalid("A Clipping has no title".into()));
        }
        if cloud::is_evicted(&self.abs(&summary.path)?) {
            return Err(cloud::downloading(&self.abs(&summary.path)?));
        }
        let new_title = document::display_title(&sanitize_title(new_title));
        if new_title == summary.title {
            return self.read(id);
        }
        // Collect who links here before the title changes. A plain
        // `[[Title]]` is rewritten only when it opens this document: with a
        // shared title it may open another (#323).
        let backlinks = self.index.backlinks(id, self.lang)?;
        let plain_is_ours = self
            .index
            .resolve(&summary.title)?
            .is_some_and(|d| d.id == id);
        let folder = summary
            .path
            .rsplit_once('/')
            .map(|(f, _)| f.to_string())
            .unwrap_or_default();
        let new_rel = self.unique_path(&folder, &new_title, Some(&summary.path))?;
        // The file stem is lowercase; keep the typed capitalisation in `title`
        // when it differs. Written before the move, so `relocate` indexes the
        // file once, at its new path, with its new title.
        let p = self.abs(&summary.path)?;
        let text = fs::read_to_string(&p)?;
        let updated = document::set_frontmatter_field(
            &text,
            "title",
            Self::needs_title_field(&new_rel, &new_title).then_some(new_title.as_str()),
        );
        let written = updated != text;
        if written {
            write_atomic(&p, &updated)?;
        }
        self.relocate(id, &summary.path, &new_rel, written, Origin::Here)?;
        // Update links in every document that pointed at the old title, and
        // the path links to the old path (#323). Words after a path link's
        // `|` follow only when they were the old title.
        let old = regex::escape(&summary.title);
        let re = Regex::new(&format!(
            r"(?i)\[\[\s*{old}\s*(?P<rest>(?:#[^\]\|]*)?(?:\|[^\]]*)?)\]\]"
        ))
        .unwrap();
        let final_title = self
            .index
            .get(id)?
            .map(|d| d.title)
            .unwrap_or_else(|| new_title.clone());
        let words = |w: Option<&str>| {
            w.map(|w| {
                if w.trim() == summary.title {
                    final_title.clone()
                } else {
                    w.to_string()
                }
            })
        };
        for bl in backlinks {
            if bl.kind == index::BacklinkKind::Mention || bl.kind == index::BacklinkKind::Tag {
                continue;
            }
            let p = self.abs(&bl.doc.path)?;
            let text = fs::read_to_string(&p)?;
            // A file at the Vault root has no path link: `[[Name]]` is plain.
            let updated = rewrite_path_links(&text, &summary.path, &new_rel, words);
            let updated = if plain_is_ours {
                re.replace_all(&updated, |c: &regex::Captures| {
                    format!("[[{final_title}{}]]", &c["rest"])
                })
            } else {
                updated
            };
            if updated != text {
                write_atomic(&p, &updated)?;
                self.index_file_as(&bl.doc.path, true)?;
            }
        }
        self.read(id)
    }

    /// Move the document `id` from `from` to `to`, with everything keyed by
    /// its path, and index it there. Every change of a document's path goes
    /// through here: [`Vault::rename`] and [`Vault::apply_remote`] now, and
    /// moving a document into a Folder (#149) must too. `from` and `to` may
    /// be equal (a rename that only changes the title's capitalisation):
    /// then nothing moves.
    ///
    /// The path-keyed companions of a document:
    /// - the Board `.canvas` beside a Composition (ADR 0009). It is identified
    ///   by its pairing, so it moves with the `.md` or stops being that
    ///   Composition's Board;
    /// - the `file` nodes in other Boards, which store a path, not an id
    ///   (PLAN §17.13). They are rewritten once the document is indexed at
    ///   `to`: a Board's refs resolve by path, so before that the new path
    ///   would resolve to nothing;
    /// - a region Place's Border `.geojson`, which resolves relative to the
    ///   Place's path (ADR 0023). No caller moves a Place yet; one that does
    ///   must carry the Border here too.
    ///
    /// A source already gone is not an error: on a synced Vault the provider
    /// may have moved the file before this Device's snapshot arrived. A `to`
    /// that holds another document is refused, never written over.
    ///
    /// `own_write` is passed to the index as `index_file_as` takes it. A move
    /// from `Origin::Remote` keeps a Board the provider already put at `to`,
    /// and removes the folders it left empty, deepest first, but never a
    /// type's own folder or the Vault root: there the user did not choose to
    /// keep the old folder, and empty folders are not carried by Pairing. A
    /// folder that was already empty is never touched, because nothing left it.
    fn relocate(
        &mut self,
        id: &str,
        from: &str,
        to: &str,
        own_write: bool,
        origin: Origin,
    ) -> Result<Option<DocSummary>> {
        let mut out = self.relocate_all(
            &[(id.to_string(), from.to_string(), to.to_string())],
            own_write,
            origin,
        )?;
        Ok(out.pop().flatten())
    }

    /// [`Vault::relocate`] for several documents that move together, as a
    /// Folder's do. Each step runs for all of them before the next: the files
    /// move, then every document is indexed at its new path, then other
    /// Boards' cards are rewritten, then each moved Composition's own Board
    /// refs are recorded again. A Board's refs resolve by path, so rewriting
    /// one Board before all its targets are indexed would drop the cards
    /// pointing at the ones not indexed yet.
    fn relocate_all(
        &mut self,
        moves: &[(String, String, String)],
        own_write: bool,
        origin: Origin,
    ) -> Result<Vec<Option<DocSummary>>> {
        for (id, from, to) in moves {
            if from != to {
                self.relocate_files(id, from, to, origin)?;
            }
        }
        match self.reindex_moved(moves, own_write) {
            (_, Some(e)) => Err(e),
            (indexed, None) => Ok(indexed),
        }
    }

    /// The index half of [`Vault::relocate_all`], for documents whose files
    /// are already at `to` and whose `from` has left the index. Every step
    /// runs for every document; the first error is returned beside what was
    /// indexed, so one unreadable Board never leaves the others unindexed.
    fn reindex_moved(
        &mut self,
        moves: &[(String, String, String)],
        own_write: bool,
    ) -> (Vec<Option<DocSummary>>, Option<Error>) {
        let mut first_err = None;
        let mut keep = |r: Result<()>| {
            if let Err(e) = r {
                first_err.get_or_insert(e);
            }
        };
        let mut out = Vec::with_capacity(moves.len());
        let mut places = false;
        for (_, _, to) in moves {
            match self.index_file_as(to, own_write) {
                Ok(summary) => {
                    places |= summary
                        .as_ref()
                        .is_some_and(|d| d.doc_type == DocType::Place);
                    out.push(summary);
                }
                Err(e) => {
                    keep(Err(e));
                    out.push(None);
                }
            }
        }
        if places {
            keep(self.note_border_names());
        }
        // Other Boards' cards are rewritten only for a document indexed at
        // its new path: their refs resolve by path, so rewriting toward one
        // the index does not hold would drop them.
        for ((id, from, to), summary) in moves.iter().zip(&out) {
            if from != to && summary.is_some() {
                keep(self.rewrite_boards(id, from, to));
            }
        }
        // Indexing a document anew forgets what its own Board holds; reading
        // the Board at its new path records it again. By the id it has now:
        // one whose frontmatter takes no `id` is known by its path.
        for ((_, from, to), summary) in moves.iter().zip(&out) {
            if let Some(d) = summary
                .as_ref()
                .filter(|d| from != to && d.doc_type == DocType::Composition)
            {
                let id = d.id.clone();
                keep(self.read_board(&id).map(|_| ()));
            }
        }
        // A merge records what waits once per step.
        if !self.merging {
            keep(self.save_pending_pages());
        }
        (out, first_err)
    }

    /// The file half of a relocation: the files move, the old path leaves the
    /// index, and a move from another Device tidies the folders it emptied.
    fn relocate_files(&mut self, id: &str, from: &str, to: &str, origin: Origin) -> Result<()> {
        let moved = self.move_files(id, from, to, origin)?;
        self.leave_path(from, moved, origin)
    }

    /// Forget the path a document's files have left (`moved`: something was
    /// there to move).
    fn leave_path(&mut self, from: &str, moved: bool, origin: Origin) -> Result<()> {
        self.index.remove_path(from)?;
        if origin == Origin::Remote && moved {
            self.prune_emptied(&self.abs(from)?);
        }
        Ok(())
    }

    /// Move the `.md` and its companion (a Composition's Board, a
    /// Dashboard's cards file), each only if still at `from`: one that
    /// stopped halfway can be made again. Returns whether any moved.
    fn move_files(&self, id: &str, from: &str, to: &str, origin: Origin) -> Result<bool> {
        let (old_md, new_md) = (self.abs(from)?, self.abs(to)?);
        let doc_type = self.index.get(id)?.map(|d| d.doc_type);
        if self.held_by_other(id, to)? {
            return Err(Error::Invalid(format!(
                "{to} already holds another document"
            )));
        }
        let mut moved = false;
        if old_md.exists() {
            move_file(&old_md, &new_md)?;
            moved = true;
        }
        // Only a Composition has a Board (ADR 0009) and only a Dashboard a
        // cards file (ADR 0035): a `.canvas` beside a Note is the user's own
        // Obsidian canvas and stays where it is.
        let companions = doc_type.and_then(|t| companion_path(t, from).zip(companion_path(t, to)));
        if let Some((old, new)) = companions {
            let (old, new) = (self.abs(&old)?, self.abs(&new)?);
            // A rename that only changes case names one file twice on a
            // case-insensitive disk, so the companion "already there" is
            // itself. One already at `to` that came from elsewhere (another
            // Device's provider got there first) is kept; a move made here
            // carries it as `rename` always has.
            let free = origin == Origin::Here || same_file(&old, &new) || !new.exists();
            if old.exists() && free {
                move_file(&old, &new)?;
                moved = true;
            }
        }
        Ok(moved)
    }

    /// Whether `to` is a file other than the document `id`: indexed as
    /// another document, or a file that does not identify itself as this one.
    /// A file that is `id` itself (the provider delivered it first, or `to`
    /// differs from where `id` is only by case) is not other.
    fn held_by_other(&self, id: &str, to: &str) -> Result<bool> {
        let abs = self.abs(to)?;
        if !abs.exists() {
            return Ok(false);
        }
        if self.index.get_by_path(to)?.is_some_and(|d| d.id != id) {
            return Ok(true);
        }
        // A rename that only changes case: on a case-insensitive disk `to` is
        // the file at the path the index holds. One known by its path is
        // known by that one. Which file it is still has to be asked.
        let known_at = match self.index.get(id)? {
            Some(d) if same_file(&self.abs(&d.path)?, &abs) => d.path,
            _ => to.to_string(),
        };
        Ok(self.file_is(id, &known_at) != FileIs::This)
    }

    /// Remove the folder that held `file`, and each parent above it, while
    /// they are empty. Stops at the Vault root, at a type's own folder
    /// (`Notes/`, `Compositions/`, …) and at anything that is a link.
    fn prune_emptied(&self, file: &Path) {
        let tops: Vec<PathBuf> = DocType::ALL
            .iter()
            .map(|t| t.default_folder())
            .filter(|f| !f.is_empty())
            .map(|f| self.root.join(f))
            .collect();
        let mut dir = file.parent();
        while let Some(d) = dir {
            if d == self.root
                || !d.starts_with(&self.root)
                || tops.iter().any(|t| t == d)
                || crate::vault_path::is_link(d)
                || !crate::vault_path::confined(&self.root, d)
            {
                break;
            }
            let empty = fs::read_dir(d).is_ok_and(|mut e| e.next().is_none());
            if !empty || fs::remove_dir(d).is_err() {
                break;
            }
            dir = d.parent();
        }
    }

    /// Point every Board that referenced `from` at `to`.
    ///
    /// JSON Canvas stores a path, not an id, so a rename breaks a `file` node
    /// unless the paths are rewritten (PLAN §17.13). The document is named by
    /// id rather than by its old path, which no longer resolves once the
    /// rename has re-indexed it. Boards are found through the index rather
    /// than by scanning the vault, so this costs one query.
    fn rewrite_boards(&mut self, id: &str, from: &str, to: &str) -> Result<()> {
        for comp in self.index.boards_referencing(id)? {
            let Some(mut board) = self.read_board(&comp.id)? else {
                continue;
            };
            if board.rewrite_path(from, to) {
                self.write_board(&comp.id, &board)?;
            }
        }
        Ok(())
    }

    pub fn delete(&mut self, id: &str) -> Result<()> {
        self.remove(id, false)
    }

    /// Delete a page a Merge removed: told apart from an ordinary deletion
    /// in what syncs, so another Device's edit made meanwhile brings it back
    /// (ADR 0032).
    pub(crate) fn delete_merged(&mut self, id: &str) -> Result<()> {
        self.remove(id, true)
    }

    fn remove(&mut self, id: &str, merged: bool) -> Result<()> {
        let summary = self
            .index
            .get(id)?
            .ok_or_else(|| Error::NotFound(id.into()))?;
        let p = self.abs(&summary.path)?;
        // Deleting the placeholder would leave the cloud copy to come back;
        // deleting through it is iCloud's job, once the file is here.
        if cloud::is_evicted(&p) {
            return Err(cloud::downloading(&p));
        }
        // A region's Border goes with it, as a Composition's Board does,
        // unless another region names the file too (ADR 0023). Before the
        // Place itself: while the Place is there, a delete that stopped
        // halfway, or was refused for a Border still downloading, can be
        // made again.
        let border = self
            .bordered_places()?
            .into_iter()
            .find(|(place, _, _)| place == id)
            .and_then(|(_, path, value)| Self::border_path(&path, &value));
        if let Some(rel) = border {
            self.drop_border_file(&rel, id)?;
        }
        if p.exists() {
            fs::remove_file(p)?;
        }
        // The Board belongs to the Composition and the cards file to the
        // Dashboard, so each goes too. Nodes on *other* Boards that pointed
        // here are left alone and render as missing: never silently remove
        // what the user placed (PLAN §17.13). A `.canvas` beside any other
        // document is the user's own.
        if let Some(rel) = companion_path(summary.doc_type, &summary.path) {
            let companion = self.abs(&rel)?;
            if companion.exists() {
                fs::remove_file(companion)?;
            }
        }
        if let Some(sync) = self.sync.as_mut() {
            let recorded = if merged {
                sync.record_merged(id)
            } else {
                sync.record_delete(id)
            };
            or_unsaved(&summary.path, recorded)?;
        }
        self.index.remove_id(id)?;
        self.refresh_borders()?;
        Ok(())
    }

    // ---- read-only queries -------------------------------------------------

    /// Answer a question from the UI (`crate::query`).
    ///
    /// The whole read surface of the index behind one method, so a new
    /// question is a variant rather than a forward here, a command, a bridge
    /// arm and a method in `api.ts`. The Device's display language is filled
    /// in here: it is state this Vault holds, not part of the question.
    pub fn query(&self, q: Query) -> Result<Answer> {
        Ok(match q {
            Query::List { doc_type } => Answer::Docs(self.index.list(doc_type)?),
            Query::Places => Answer::Docs(self.index.places()?),
            Query::Library => Answer::Library(self.index.library()?),
            Query::Clippings { source_id } => {
                Answer::Entries(self.index.clippings(source_id.as_deref())?)
            }
            Query::Backlinks { id } => Answer::Backlinks(self.index.backlinks(&id, self.lang)?),
            Query::SourceTrail { id } => Answer::Entries(self.index.source_trail(&id)?),
            Query::SourceChildren { id } => Answer::Docs(self.index.source_descendants(&id)?),
            Query::TagsOf { ids } => Answer::TagsOf(self.index.tags_of(&ids)?),
            Query::UnresolvedLinks => Answer::UnresolvedLinks(self.index.unresolved()?),
            Query::BoardsReferencing { id } => Answer::Docs(self.index.boards_referencing(&id)?),
            Query::BoardExcerpts { refs } => {
                let pairs: Vec<(String, Option<String>)> =
                    refs.into_iter().map(|r| (r.path, r.subpath)).collect();
                Answer::BoardExcerpts(self.index.board_excerpts(&pairs)?)
            }
            Query::UnlinkedMentions { id, limit } => {
                Answer::UnlinkedMentions(self.index.unlinked_mentions(&id, limit)?)
            }
            Query::AmbiguousTitles => Answer::AmbiguousTitles(self.index.ambiguous_titles()?),
            Query::Candidates { id, limit } => {
                Answer::Candidates(self.index.candidates(&id, self.lang, limit)?)
            }
            Query::Graph { level } => Answer::Graph(self.index.graph(level, self.lang)?),
            Query::Search { text, types, limit } => {
                Answer::Search(self.index.search(&text, &types, limit)?)
            }
            Query::Suggest { prefix, limit } => Answer::Docs(self.index.suggest(&prefix, limit)?),
            Query::Tags => Answer::Tags(
                self.index
                    .tags()?
                    .into_iter()
                    .map(|(tag, count)| crate::query::TagCount { tag, count })
                    .collect(),
            ),
            Query::Tagged { tag } => Answer::Docs(self.index.tagged(&tag)?),
            Query::Coverage => Answer::Coverage(self.index.coverage()?),
            Query::VerseCoverage { book, chapter } => Answer::VerseCoverage(
                self.index
                    .verse_coverage(book, chapter)?
                    .into_iter()
                    .map(|(verse, count)| crate::query::VerseCount { verse, count })
                    .collect(),
            ),
            Query::VerseMentions {
                book,
                chapter,
                verse,
            } => Answer::Backlinks(
                self.index
                    .mentions_of(book, chapter, verse, self.lang, None)?,
            ),
            Query::ScripturePage {
                book,
                chapter,
                verse,
            } => Answer::Doc(self.index.scripture_doc(book, chapter, verse)?),
            Query::DatesOf { id } => Answer::Dates(self.index.dates_of(&id)?),
            Query::Timeline => Answer::Dates(self.index.timeline()?),
            Query::EventsNaming { id } => Answer::Docs(self.index.events_naming(&id)?),
            Query::EventLinks => Answer::EventLinks(self.index.event_links()?),
            Query::EventCharacters => Answer::EventCharacters(self.index.event_characters()?),
            Query::PlaceTies { id } => Answer::PlaceTies(self.index.place_ties(id.as_deref())?),
            Query::Kinship => Answer::Kinship(self.index.kinship()?),
            Query::Descent { id } => Answer::Descent(
                self.index
                    .descent(&id)?
                    .ok_or_else(|| crate::Error::NotFound(id.clone()))?,
            ),
            Query::TimelineTags => Answer::DocTags(self.index.timeline_tags()?),
            Query::DocTags => Answer::DocTags(self.index.doc_tags()?),
            Query::Journeys => Answer::Journeys(self.index.journeys()?),
            Query::PlaceFacts => Answer::PlaceFacts(self.index.place_facts()?),
            Query::PlacesCiting { book, chapter } => {
                Answer::Ids(self.index.places_citing(book, chapter)?)
            }
            Query::KindSuggestions => Answer::KindSuggestions(self.kind_suggestions()?),
            Query::PlaceLinks { ids } => Answer::PlaceLinks(self.place_links(ids.as_deref())?),
            Query::Borders => Answer::Borders(self.borders()?),
            Query::Regions => Answer::Regions(self.index.regions()?),
            Query::RoughBorders => Answer::Ids(self.rough_border_offers()?),
            Query::ListCard { choices } => Answer::ListCard(self.index.list_card(&choices)?),
            Query::DashboardsAbout { id } => Answer::Docs(self.dashboards_about(&id)?),
            Query::ArtifactsCarrying { id } => Answer::Docs(
                self.index
                    .artifacts_carrying(&id)?
                    .ok_or_else(|| crate::Error::NotFound(id.clone()))?,
            ),
        })
    }

    pub fn list(&self, doc_type: Option<DocType>) -> Result<Vec<DocSummary>> {
        self.index.list(doc_type)
    }

    /// Every region that names a Border, with the Border read from its file
    /// (ADR 0023). Read on every ask rather than indexed: the file can change
    /// under the Place (Pairing, iCloud, another tool) without the Place
    /// itself changing. A `border` that names anything but a `.geojson` file
    /// in the Vault is reported, never read.
    pub fn borders(&self) -> Result<Vec<crate::border::Border>> {
        let mut out = Vec::new();
        for (id, path, value) in self.bordered_places()? {
            match Self::border_path(&path, &value) {
                Some(rel) => out.push(crate::border::read(&self.root, &id, &rel)),
                None => {
                    let Some(target) = crate::border::link_target(&value) else {
                        continue;
                    };
                    out.push(crate::border::Border {
                        doc: id,
                        error: Some(crate::border::not_a_border(&target)),
                        path: target,
                        status: crate::border::BorderStatus::Malformed,
                        polygons: vec![],
                        rough: false,
                    });
                }
            }
        }
        Ok(out)
    }

    /// The regions a rough Border is offered for (PLAN §46): those the app has
    /// an outline of whose `border` names nothing.
    fn rough_border_offers(&self) -> Result<Vec<String>> {
        let mut regions = self.region_ids()?;
        for (id, _, value) in self.bordered_places()? {
            if crate::border::link_target(&value).is_some() {
                regions.remove(&id);
            }
        }
        Ok(self
            .vault_places()?
            .into_iter()
            .filter(|p| regions.contains(&p.doc))
            .filter(|p| crate::rough_border::outline_for(p).is_some())
            .map(|p| p.doc)
            .collect())
    }

    /// The vault-relative Border file a Place's `border` value names: a
    /// `.geojson` file inside the Vault, or nothing. A `border` naming a note
    /// or a path out of the Vault is never read, written or deleted.
    pub fn border_path(place_path: &str, value: &Value) -> Option<String> {
        let target = crate::border::link_target(value)?;
        crate::border::path_for(place_path, &target).filter(|rel| crate::border::is_synced(rel))
    }
    pub fn get(&self, id: &str) -> Result<Option<DocSummary>> {
        self.index.get(id)
    }
    pub fn get_by_path(&self, rel: &str) -> Result<Option<DocSummary>> {
        self.index.get_by_path(rel)
    }
    pub fn resolve(&self, target: &str) -> Result<Option<DocSummary>> {
        self.index.resolve(target)
    }
    pub fn aliases_of(&self, id: &str) -> Result<Vec<String>> {
        self.index.aliases_of(id)
    }
    pub fn backlinks(&self, id: &str) -> Result<Vec<Backlink>> {
        self.index.backlinks(id, self.lang)
    }
    pub fn scripture_doc(
        &self,
        book: u8,
        chapter: Option<u16>,
        verse: Option<u16>,
    ) -> Result<Option<DocSummary>> {
        self.index.scripture_doc(book, chapter, verse)
    }
    pub fn coverage(&self) -> Result<Vec<CoverageCell>> {
        self.index.coverage()
    }
    /// Every Place as recognition reads it (PLAN §43).
    pub fn vault_places(&self) -> Result<Vec<crate::gazetteer::VaultPlace>> {
        self.index.vault_places()
    }
    /// Every verse the document's Passages cite (PLAN §40).
    pub fn cited_verses(&self, id: &str) -> Result<Vec<VerseId>> {
        self.index.cited_verses(id)
    }
    /// Which of these verses a document cites (spec #502).
    pub fn cited_among(&self, verses: &[VerseId]) -> Result<std::collections::HashSet<VerseId>> {
        self.index.cited_among(verses)
    }
    pub fn verse_coverage(&self, book: u8, chapter: u16) -> Result<Vec<(u16, u32)>> {
        self.index.verse_coverage(book, chapter)
    }
    /// Devices seen in the sync folder (ADR 0001); empty when sync is off.
    pub fn devices(&self) -> Vec<crate::sync::DeviceInfo> {
        self.sync.as_ref().map(|s| s.devices()).unwrap_or_default()
    }
    /// Take this Device out of the Vault (ADR 0014).
    ///
    /// Consumes the Vault: the index and the CRDT are open files, and on
    /// Windows a directory holding one cannot be removed, so everything this
    /// Device knows has to be dropped before the folder that holds it.
    ///
    /// `delete_documents` is the user's call and is not recoverable: a Vault
    /// that syncs nowhere else, or that holds work no other Device has seen,
    /// goes with it. Without it the folder is left exactly as Obsidian would
    /// find it — plain markdown, sync stopped (ADR 0003).
    ///
    /// The order is deliberate. `withdraw` first, so the other Devices stop
    /// mirroring this one's snapshots; then this Device's own state; then, if
    /// asked, the documents. A crash part way through leaves a Vault that
    /// still syncs rather than a folder whose history is gone.
    ///
    /// Deleting removes what the Vault owns and nothing else (#91): every file
    /// the index knows, each Composition's Board and each Border a region
    /// names, the pictures in `Attachments/`, and `.bible-study/`; then every
    /// folder that leaves empty, the Vault's own included. Any other file stays
    /// where it was, with the folders that hold it. A Vault can be opened on any
    /// folder, a home folder by mistake among them, so removing the folder
    /// whole could take far more than the Vault.
    pub fn leave(mut self, delete_documents: bool) -> Result<()> {
        if let Some(sync) = self.sync.as_mut() {
            sync.withdraw()?;
        }
        let owned = if delete_documents {
            self.owned_files()?
        } else {
            vec![]
        };
        let root = self.root.clone();
        let local_dir = self.local_dir.clone();
        // Drop the index and the CRDT before removing what holds them.
        drop(self);
        if local_dir.is_dir() {
            fs::remove_dir_all(&local_dir)?;
        }
        if delete_documents && root.is_dir() {
            remove_owned(&root, &owned)?;
        }
        Ok(())
    }

    /// Every file under the Vault that the Vault itself accounts for, as the
    /// paths `leave` removes. `.bible-study/` is not listed: it is removed whole.
    fn owned_files(&self) -> Result<Vec<PathBuf>> {
        let mut rels = self.index.all_paths()?;
        rels.extend(
            self.index
                .list(None)?
                .into_iter()
                .filter_map(|d| companion_path(d.doc_type, &d.path)),
        );
        rels.extend(
            self.bordered_places()?
                .into_iter()
                .filter_map(|(_, path, value)| Self::border_path(&path, &value)),
        );
        let mut out = Vec::new();
        for rel in rels {
            let Ok(abs) = self.abs(&rel) else { continue };
            // An evicted file is its iCloud placeholder until it downloads.
            out.extend(cloud::placeholder_of(&abs));
            out.push(abs);
        }
        if let Ok(pictures) = fs::read_dir(self.root.join(crate::attachments::FOLDER)) {
            for f in pictures.flatten() {
                let name = f.file_name().to_string_lossy().to_string();
                let is_file = f.file_type().is_ok_and(|t| t.is_file());
                if is_file && crate::attachments::is_supported(&name) {
                    out.push(f.path());
                }
            }
        }
        Ok(out)
    }

    /// Stop holding another Device's snapshots in this Vault, and forget what
    /// this Device had imported from it. `true` when a folder was there.
    ///
    /// The Vault's own documents are untouched: a Device leaving takes its
    /// history with it, not the work. Whatever it had already merged into a
    /// document stays merged, because that is the document's history now.
    ///
    /// When a pairing node is running for this Vault, call
    /// `p2p::Node::forget_device` first and this second. The node holds the
    /// roster in memory and rewrites it on its next save, so a retirement
    /// written only here would be overwritten; told first, the node records it
    /// and the write here finds nothing left to do.
    pub fn forget_device(&mut self, device: &str) -> Result<bool> {
        self.sync_mut()?.forget_device(device)
    }
    /// Names in the document being written that match a Hub and are not yet
    /// Mentions (ADR 0011).
    ///
    /// Not a `Query`: the offsets are re-projected to UTF-16 for CodeMirror by
    /// the caller, which is a conversion for one consumer rather than a
    /// question the index answers.
    pub fn linkables(&self, id: &str, body: &str) -> Result<Vec<Linkable>> {
        self.index.linkables(id, body, crate::query::LINKABLE_LIMIT)
    }
    /// Which of `names` a page of the Vault carries as its title or an
    /// Alias, each as [`crate::index::norm`] writes it.
    pub fn held_names(&self, names: &[&str]) -> Result<std::collections::HashSet<String>> {
        self.index.held_names(names)
    }
    pub fn graph(&self, level: GraphLevel) -> Result<Graph> {
        self.index.graph(level, self.lang)
    }
    pub fn search(&self, q: &str, limit: usize) -> Result<Vec<SearchHit>> {
        self.index.search(q, &[], limit)
    }
    pub fn tags(&self) -> Result<Vec<(String, u32)>> {
        self.index.tags()
    }
    /// A Composition's Candidates, cut at the limit, with their totals.
    pub fn candidates(&self, id: &str) -> Result<CandidateList> {
        self.index
            .candidates(id, self.lang, crate::query::CANDIDATE_LIMIT)
    }
    /// Every Clipping with its Citation, or those of one Source (ADR 0013).
    /// The Tags on each of `ids`, for filtering a list the caller already has.
    pub fn unresolved(&self) -> Result<Vec<UnresolvedLink>> {
        self.index.unresolved()
    }
    pub fn unlinked_mentions(&self, id: &str) -> Result<UnlinkedMentions> {
        self.index.unlinked_mentions(id, 200)
    }

    /// Turn one Unlinked mention into a Mention, in the document that wrote it.
    ///
    /// `start`/`end` are offsets into `doc_id`'s **body**, as returned by
    /// [`Index::unlinked_mentions`]; the file on disk is re-read and the text
    /// at those offsets checked against `expect` before anything is written,
    /// because the index reflects the last save and Obsidian or a sync may
    /// have edited the file since (ADR 0011).
    ///
    /// Returns the document's text as it was *before* the edit, so a batch can
    /// be undone.
    pub fn link_mention(
        &mut self,
        doc_id: &str,
        start: usize,
        end: usize,
        expect: &str,
        target_id: &str,
    ) -> Result<String> {
        let view = self.read(doc_id)?;
        let target = self
            .index
            .get(target_id)?
            .ok_or_else(|| Error::NotFound(target_id.into()))?;
        // The target is known here — the user is standing on its Hub — so an
        // ambiguous title is qualified by path rather than left to resolve().
        let path = if self
            .index
            .ambiguous_titles()?
            .iter()
            .any(|a| a.docs.iter().any(|d| d.id == target_id))
        {
            Some(target.path.as_str())
        } else {
            None
        };
        let replacement = unlinked::link_text(&target.title, expect, path);
        let (s, e) = (view.body_offset + start, view.body_offset + end);
        let next = unlinked::splice(&view.text, s, e, expect, &replacement).ok_or_else(|| {
            Error::Invalid(format!(
                "{} changed since it was indexed; nothing was written",
                view.summary.path
            ))
        })?;
        let before = view.text.clone();
        self.write(doc_id, &next)?;
        Ok(before)
    }

    /// Places without a kind whose title the gazetteer knows, with the kind it
    /// gives them (PLAN §27.13). Read-only: nothing is written until the user
    /// confirms, through `fill_kinds`.
    pub fn kind_suggestions(&self) -> Result<Vec<KindSuggestion>> {
        let mut out = Vec::new();
        for fact in self.index.place_facts()? {
            if fact.kind.is_some() {
                continue;
            }
            let Some(doc) = self.index.get(&fact.doc)? else {
                continue;
            };
            if let Some(kind) = crate::gazetteer::kind_for(&doc.title, doc.lat.zip(doc.lon)) {
                out.push(KindSuggestion {
                    id: doc.id,
                    title: doc.title,
                    kind,
                });
            }
        }
        Ok(out)
    }

    /// Write the kinds the user confirmed. Only ever adds a missing Property:
    /// a Place that has a kind by now keeps it, and is reported as skipped,
    /// and every other line of the file stays as it was.
    pub fn fill_kinds(&mut self, fills: &[KindSuggestion]) -> FillResult {
        let mut result = FillResult::default();
        for f in fills {
            let current = self.read(&f.id).ok();
            let unset = current.as_ref().is_some_and(|v| {
                v.summary.doc_type == DocType::Place
                    && v.frontmatter
                        .get("kind")
                        .and_then(Value::as_str)
                        .is_none_or(|k| k.trim().is_empty())
            });
            let written = unset
                && current
                    .map(|v| document::set_frontmatter_field(&v.text, "kind", Some(&f.kind)))
                    .is_some_and(|next| self.write(&f.id, &next).is_ok());
            if written {
                result.filled.push(f.id.clone());
            } else {
                result.skipped.push(f.id.clone());
            }
        }
        result
    }

    /// Restore documents to the text they held before a batch of links.
    ///
    /// Used by Undo after "Link all": the batch keeps each document's previous
    /// text, and putting it back is an ordinary write, so it syncs and is
    /// itself undoable through history.
    pub fn restore_texts(&mut self, texts: &[(String, String)]) -> Result<()> {
        for (id, text) in texts {
            self.write(id, text)?;
        }
        Ok(())
    }
    /// Find a document by URL (Sources are deduplicated by URL).
    pub fn find_by_url(&self, url: &str) -> Result<Option<DocSummary>> {
        let url = url.trim().trim_end_matches('/');
        for d in self.index.list(Some(DocType::Source))? {
            if let Some((_, fm)) = self.index.text_of(&d.id)? {
                if let Ok(Value::Object(m)) = serde_json::from_str::<Value>(&fm) {
                    if m.get("url")
                        .and_then(Value::as_str)
                        .map(|u| u.trim().trim_end_matches('/'))
                        == Some(url)
                    {
                        return Ok(Some(d));
                    }
                }
            }
        }
        Ok(None)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The full comparison, merged as the app merges it ([`Vault::merge_step`]),
    /// with `seam` told of each [`Interrupt`] point of each document.
    fn merge_all(v: &mut Vault, seam: &mut Seam) -> (Vec<DocSummary>, Option<Error>) {
        let mut batch = v.start_full_merge().unwrap();
        merged(v.merge_step_with(&mut batch, Duration::MAX, seam))
    }

    fn merged(
        r: std::result::Result<Vec<DocSummary>, PartlyApplied>,
    ) -> (Vec<DocSummary>, Option<Error>) {
        match r {
            Ok(changed) => (changed, None),
            Err(e) => (e.changed, Some(e.error)),
        }
    }

    /// The file is locked, broken or replaced after a change was imported and
    /// before it is written: nothing is touched, and the change lands with
    /// this Device's own later edit once the file is itself again.
    #[test]
    fn a_change_waits_when_its_file_is_spoilt_after_the_import() {
        for spoilt in [
            &b"---\ntitle: [unclosed\n---\nAlpha's words.\n"[..],
            b"Alpha's words, in Latin-1: \xe9.\n",
            b"---\nid: 01OTHER\n---\nAnother Note.\n",
        ] {
            for delete in [false, true] {
                let case = format!("{}, delete: {delete}", String::from_utf8_lossy(spoilt));
                let tmp = tempfile::tempdir().unwrap();
                let root = tmp.path().join("vault");
                fs::create_dir_all(&root).unwrap();
                let open = |d: &str| Vault::open(&root, &tmp.path().join(d), Lang::En).unwrap();
                let mut a = open("devA");
                let doc = a
                    .create(DocType::Note, "Alpha", &Map::new(), "Alpha's words.")
                    .unwrap();
                let (id, file) = (doc.summary.id, root.join(&doc.summary.path));
                let mut b = open("devB");
                if delete {
                    b.delete(&id).unwrap();
                } else {
                    b.write(&id, &format!("{}B's line.\n", doc.text)).unwrap();
                }
                fs::write(&file, &doc.text).unwrap();

                let mut imported = 0;
                let (landed, failed) = merge_all(&mut a, &mut |_, at, _, n| {
                    if at == Interrupt::AfterMerging {
                        imported += n;
                        fs::write(&file, spoilt).unwrap();
                    }
                    ControlFlow::Continue(())
                });
                assert_eq!(imported, 1, "{case}");
                assert!(landed.is_empty() && failed.is_none(), "{case}");
                assert_eq!(fs::read(&file).unwrap(), spoilt, "{case}");
                assert!(a.changes_waiting(), "{case}");

                fs::write(&file, doc.text.replace("Alpha's", "A's own")).unwrap();
                // After a restart too: what was put back is on disk.
                drop(a);
                let a = open("devA");
                assert!(!a.changes_waiting(), "{case}");
                if delete {
                    assert!(!file.exists() && a.get(&id).unwrap().is_none(), "{case}");
                    continue;
                }
                let text = a.read(&id).unwrap().text;
                assert!(
                    text.contains("A's own words.") && text.contains("B's line."),
                    "{case}\n{text}"
                );
                // B hears of A's edit, and both hold the same.
                b.apply_remote().unwrap();
                assert_eq!(b.read(&id).unwrap().text, text, "{case}");
            }
        }
    }

    /// The app stops after an import, before or after the change's file was
    /// written: the change is met again on the next open, with nothing lost.
    #[test]
    fn a_change_survives_a_stop_before_it_has_landed() {
        for written in [false, true] {
            let tmp = tempfile::tempdir().unwrap();
            let root = tmp.path().join("vault");
            fs::create_dir_all(&root).unwrap();
            let open = |d: &str| Vault::open(&root, &tmp.path().join(d), Lang::En).unwrap();
            let mut a = open("devA");
            let doc = a
                .create(DocType::Note, "Alpha", &Map::new(), "Alpha's words.")
                .unwrap();
            let (id, file) = (doc.summary.id, root.join(&doc.summary.path));
            let mut b = open("devB");
            b.write(&id, &format!("{}B's line.\n", doc.text)).unwrap();
            fs::write(&file, &doc.text).unwrap();

            let stop = match written {
                true => Interrupt::AfterWriting,
                false => Interrupt::AfterMerging,
            };
            let mut landed = 0;
            merge_all(&mut a, &mut |_, at, _, n| {
                if at != stop {
                    return ControlFlow::Continue(());
                }
                landed = n;
                ControlFlow::Break(())
            });
            if written {
                assert_eq!(landed, 1);
            }
            drop(a);
            let text = open("devA").read(&id).unwrap().text;
            assert_eq!(text, format!("{}B's line.\n", doc.text), "{written}");
        }
    }

    /// Landing a renamed Note rewrites its card on a Composition's Board. When
    /// the Composition's own change has to be put back, nothing this Device
    /// published for it may be taken back with it, or the Devices diverge.
    #[test]
    fn a_change_put_back_never_takes_back_what_was_published() {
        use crate::canvas::{Node, NodeKind};
        let tmp = tempfile::tempdir().unwrap();
        let open = |d: &str| {
            let root = tmp.path().join(d);
            fs::create_dir_all(&root).unwrap();
            Vault::open(&root, &tmp.path().join(format!("data-{d}")), Lang::En).unwrap()
        };
        // Each Device has a folder of its own: only snapshots travel.
        let send = |from: &Vault, to: &Vault| {
            let dir = Path::new(HIDDEN_DIR)
                .join("sync")
                .join(from.device_id().unwrap());
            fs::create_dir_all(to.root().join(&dir)).unwrap();
            for f in fs::read_dir(from.root().join(&dir)).unwrap().flatten() {
                fs::copy(f.path(), to.root().join(&dir).join(f.file_name())).unwrap();
            }
        };
        let (mut a, mut b) = (open("a"), open("b"));
        let note = a
            .create(DocType::Note, "Card", &Map::new(), "A card.")
            .unwrap()
            .summary;
        let talk = a
            .create(DocType::Composition, "Talk", &Map::new(), "The words.")
            .unwrap();
        let id = talk.summary.id.clone();
        send(&a, &b);
        b.apply_remote().unwrap();
        let mut board = Canvas::default();
        let mut card = Node::new("n1", NodeKind::File, 0, 0, 300, 120);
        card.file = Some(note.path.clone());
        board.nodes.push(card);
        a.write_board(&id, &board).unwrap();

        b.rename(&note.id, "Renamed").unwrap();
        b.write(&id, &format!("{}B's line.\n", talk.text)).unwrap();
        send(&b, &a);
        let mut files = a.sync.as_ref().unwrap().unimported();
        files.sort_by_key(|f| f.id == id);
        let mut batch = a.start_merge(&files).unwrap();
        let file = a.root().join(&talk.summary.path);
        let mut imported = 0;
        let result = a.merge_step_with(&mut batch, Duration::MAX, &mut |_, at, doc, n| {
            if at == Interrupt::AfterMerging {
                imported += n;
                if doc == id {
                    fs::write(&file, "---\ntitle: [unclosed\n---\nThe words.\n").unwrap();
                }
            }
            ControlFlow::Continue(())
        });
        assert_eq!(imported, 2);
        assert!(merged(result).1.is_none());
        assert!(a.changes_waiting());
        // B hears from A while the change waits.
        send(&a, &b);
        b.apply_remote().unwrap();

        fs::write(
            &file,
            talk.text.replace("The words.", "The words, A's own."),
        )
        .unwrap();
        a.scan().unwrap();
        assert!(!a.changes_waiting());
        send(&a, &b);
        b.apply_remote().unwrap();
        let text = a.read(&id).unwrap().text;
        assert!(
            text.contains("The words, A's own.") && text.contains("B's line."),
            "{text}"
        );
        assert_eq!(b.read(&id).unwrap().text, text);
        for v in [&mut a, &mut b] {
            let board = v.read_board(&id).unwrap().unwrap();
            let on_card = board.nodes[0].file.clone().unwrap();
            assert_eq!(on_card, v.get(&note.id).unwrap().unwrap().path);
            assert_ne!(on_card, note.path);
        }
    }

    /// A write that fails at the last step leaves no copy beside the file.
    #[test]
    fn a_failed_write_leaves_no_temporary_file() {
        let tmp = tempfile::tempdir().unwrap();
        // A folder cannot be replaced by a file.
        let taken = tmp.path().join("alpha.md");
        fs::create_dir_all(taken.join("in it")).unwrap();
        assert!(write_atomic(&taken, "Alpha's words.").is_err());
        assert_eq!(fs::read_dir(tmp.path()).unwrap().count(), 1);
    }

    /// A document new to this Device has nothing to go back to: put back, it
    /// is unknown again, and still arrives whole.
    #[test]
    fn a_new_document_can_be_put_back_to_wait() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("vault");
        fs::create_dir_all(&root).unwrap();
        let open = |d: &str| Vault::open(&root, &tmp.path().join(d), Lang::En).unwrap();
        let (mut a, mut b) = (open("devA"), open("devB"));
        let doc = b
            .create(DocType::Note, "Alpha", &Map::new(), "Alpha's words.")
            .unwrap();
        fs::remove_file(root.join(&doc.summary.path)).unwrap();
        let id = doc.summary.id;
        let mut met = false;
        merge_all(&mut a, &mut |v, _, _, n| {
            assert_eq!(n, 1);
            let sync = v.sync.as_mut().unwrap();
            sync.put_back(&id);
            assert!(sync.changes_waiting());
            assert_eq!(sync.text_of(&id), None);
            met = true;
            ControlFlow::Break(())
        });
        assert!(met);
        a.apply_remote().unwrap();
        assert!(!a.changes_waiting());
        assert_eq!(a.read(&id).unwrap().text, doc.text);
    }

    /// A deletion the disk refused to record is in memory alone. An import
    /// put back leaves it there, and the other Devices still hear of it.
    #[test]
    fn a_change_put_back_keeps_what_could_not_be_saved() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("vault");
        fs::create_dir_all(&root).unwrap();
        let open = |d: &str| Vault::open(&root, &tmp.path().join(d), Lang::En).unwrap();
        let (mut a, mut b) = (open("devA"), open("devB"));
        let doc = a
            .create(DocType::Note, "Alpha", &Map::new(), "Alpha's words.")
            .unwrap();
        let id = doc.summary.id;
        b.scan().unwrap();
        b.write(&id, &format!("{}B's line.\n", doc.text)).unwrap();

        // A folder in its place: the history cannot be written.
        let local = a.local_dir().join("crdt").join(format!("{id}.loro"));
        let kept = fs::read(&local).unwrap();
        fs::remove_file(&local).unwrap();
        fs::create_dir(&local).unwrap();
        a.delete(&id).unwrap();
        fs::remove_dir(&local).unwrap();
        fs::write(&local, kept).unwrap();

        merge_all(&mut a, &mut |v, _, _, _| {
            v.sync.as_mut().unwrap().put_back(&id);
            ControlFlow::Break(())
        });
        a.scan().unwrap();
        assert!(a.get(&id).unwrap().is_none(), "the deletion was lost");
        b.scan().unwrap();
        assert!(b.get(&id).unwrap().is_none(), "B was not told");
        assert!(!root.join(&doc.summary.path).exists());
    }

    #[test]
    fn a_document_path_stays_inside_the_vault() {
        for ok in [
            "note.md",
            "Notes/First.md",
            "Characters/david.md",
            "a b/c d.md",
        ] {
            assert!(is_document_path(ok), "{ok}");
        }
        for bad in [
            "",
            "../escaped.md",
            "Notes/../../escaped.md",
            "/etc/x.md",
            "C:/Windows/x.md",
            "C:x.md",
            "Notes\\..\\..\\x.md",
            "note.md:stream.md",
            ".bible-study/vault.json",
            ".bible-study/x.md",
            "Notes/.hidden.md",
            "Notes//x.md",
            "./x.md",
            "Notes/evil.sh",
            "Notes",
        ] {
            assert!(!is_document_path(bad), "{bad}");
        }
    }

    #[test]
    fn a_new_document_cannot_be_written_outside_the_vault() {
        // #87: `create` once took its folder from a `folder` field, verbatim.
        let (dir, mut v) = vault();
        let outside = tempfile::tempdir().unwrap();
        let escape = outside.path().join("x").display().to_string();
        for folder in [escape.as_str(), "../escaped", "Notes/../../escaped"] {
            let mut fields = Map::new();
            fields.insert("folder".into(), Value::String(folder.into()));
            let doc = v.create(DocType::Note, "Escape", &fields, "").unwrap();
            assert!(
                doc.summary.path.starts_with("Notes/"),
                "{folder}: {}",
                doc.summary.path
            );
        }
        assert!(!dir.path().parent().unwrap().join("escaped").exists());
        assert_eq!(fs::read_dir(outside.path()).unwrap().count(), 0);
        // And no path the engine is handed reaches past the root.
        assert!(v.abs("../escaped.md").is_err());
        assert!(v.abs(&escape).is_err());
    }

    fn vault() -> (tempfile::TempDir, Vault) {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join("Notes")).unwrap();
        fs::write(
            dir.path().join("Notes/First.md"),
            "Meditation on Romans 8:28 with [[Paul]].\n",
        )
        .unwrap();
        let data = dir.path().join(".data");
        let v = Vault::open(dir.path().join("."), &data, Lang::En).unwrap();
        (dir, v)
    }

    #[test]
    fn a_father_the_schema_types_as_text_still_yields_its_edge() {
        // ADR 0006: the schema file wins over built-ins; ADR 0024: the Kinship
        // query reads the links in the value whatever the type.
        let (dir, mut v) = vault();
        fs::create_dir_all(dir.path().join("Characters")).unwrap();
        fs::write(
            dir.path().join("Characters/Isaac.md"),
            "---\ntype: character\n---\n",
        )
        .unwrap();
        fs::write(
            dir.path().join("Characters/Jacob.md"),
            "---\ntype: character\nfather: \"[[Isaac]]\"\n---\n",
        )
        .unwrap();
        v.set_property_type("father", PropertyType::Text).unwrap();
        v.scan().unwrap();
        assert_eq!(v.property_schema().type_of("father"), PropertyType::Text);
        let k = match v.query(Query::Kinship).unwrap() {
            Answer::Kinship(k) => k,
            other => panic!("{other:?}"),
        };
        let edges: Vec<_> = k
            .edges
            .iter()
            .map(|e| (e.character.title.as_str(), e.relation, e.kin.title.as_str()))
            .collect();
        assert_eq!(
            edges,
            vec![("Jacob", crate::kinship::Relation::Father, "Isaac")]
        );
        assert!(k.warnings.is_empty());
    }

    #[test]
    fn fill_kinds_adds_only_missing_kinds_from_the_gazetteer() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join("Places")).unwrap();
        let write =
            |name: &str, text: &str| fs::write(dir.path().join("Places").join(name), text).unwrap();
        write("sinai.md", "---\ntype: place\ntitle: \"Mount Sinai\"\nlat: 28.54\nlon: 33.97\n---\nWhere the Law was given.\n");
        // Already has a kind: never suggested, never touched.
        write(
            "jerusalem.md",
            "---\ntype: place\ntitle: Jerusalem\nkind: site\n---\n",
        );
        // A kind left empty by the template counts as missing.
        write(
            "egypt.md",
            "---\ntype: place\ntitle: Egypt\nkind: \"\"\n---\n",
        );
        write("atlantis.md", "---\ntype: place\ntitle: Atlantis\n---\n");
        let data = dir.path().join(".data");
        let mut v = Vault::open(dir.path().join("."), &data, Lang::En).unwrap();

        let mut s = v.kind_suggestions().unwrap();
        s.sort_by(|a, b| a.title.cmp(&b.title));
        let pairs: Vec<(&str, &str)> = s
            .iter()
            .map(|k| (k.title.as_str(), k.kind.as_str()))
            .collect();
        assert_eq!(pairs, [("Egypt", "region"), ("Mount Sinai", "mountain")]);

        // Egypt gains a kind by hand between the suggestion and the write.
        let egypt = s.iter().find(|k| k.title == "Egypt").unwrap().id.clone();
        let text = fs::read_to_string(dir.path().join("Places/egypt.md")).unwrap();
        v.write(&egypt, &text.replace("kind: \"\"", "kind: land"))
            .unwrap();

        let r = v.fill_kinds(&s);
        assert_eq!(r.filled.len(), 1);
        assert_eq!(r.skipped, vec![egypt]);
        let sinai = fs::read_to_string(dir.path().join("Places/sinai.md")).unwrap();
        assert!(sinai.contains("\nkind: mountain\n"), "{sinai}");
        assert!(
            sinai.contains("lat: 28.54\nlon: 33.97\n")
                && sinai.ends_with("Where the Law was given.\n"),
            "{sinai}"
        );
        assert!(fs::read_to_string(dir.path().join("Places/egypt.md"))
            .unwrap()
            .contains("kind: land"));
        assert!(v.kind_suggestions().unwrap().is_empty());
    }

    /// Frontmatter the engine cannot add an `id` to (broken YAML, or an `id`
    /// that is not a usable value) must neither stop the Vault opening nor be
    /// rewritten: the file is indexed under an id derived from its path.
    #[test]
    fn a_file_that_cannot_take_an_id_opens_untouched() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join("Notes")).unwrap();
        let files = [
            ("Notes/broken.md", "---\ntitle: [unclosed\n---\nbody\n"),
            (
                "Notes/templater.md",
                "---\ncreated: <% tp.date.now() %>\ntags: [a\n---\nbody\n",
            ),
            ("Notes/null.md", "---\nid:\ntype: note\n---\nbody\n"),
            ("Notes/list.md", "---\nid: [a]\n---\nbody\n"),
            ("Notes/empty.md", "---\nid: \"\"\n---\nbody\n"),
        ];
        for (rel, text) in files {
            fs::write(dir.path().join(rel), text).unwrap();
        }
        let data = dir.path().join(".data");
        for _ in 0..2 {
            let v = Vault::open(dir.path(), &data, Lang::En).unwrap();
            let listed = v.list(None).unwrap();
            for (rel, text) in files {
                assert_eq!(
                    fs::read_to_string(dir.path().join(rel)).unwrap(),
                    text,
                    "{rel} was rewritten"
                );
                assert!(listed.iter().any(|d| d.path == rel), "{rel} is not indexed");
            }
            let ids: std::collections::HashSet<_> = listed.iter().map(|d| d.id.clone()).collect();
            assert_eq!(ids.len(), listed.len(), "two documents share an id");
        }
    }

    #[test]
    fn a_place_made_from_the_template_is_offered_a_kind() {
        let (_dir, mut v) = vault();
        let mut fields = Map::new();
        fields.insert("lat".into(), Value::from(36.9165));
        fields.insert("lon".into(), Value::from(34.8951));
        let made = v.create(DocType::Place, "Tarsus", &fields, "").unwrap();
        let s = v.kind_suggestions().unwrap();
        assert_eq!(s.len(), 1, "{}\n{s:?}", made.text);
        assert_eq!(s[0].kind, "settlement");
    }

    #[test]
    fn linking_an_unlinked_mention_rewrites_only_the_brackets() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join("Notes")).unwrap();
        fs::create_dir_all(dir.path().join("Places")).unwrap();
        fs::write(
            dir.path().join("Places/antioch.md"),
            "---\ntype: place\ntitle: \"Antioch\"\n---\n",
        )
        .unwrap();
        fs::write(
            dir.path().join("Notes/brothers.md"),
            "# The brothers\n\nAntioch is where they met.\n",
        )
        .unwrap();
        let data = dir.path().join(".data");
        let mut v = Vault::open(dir.path().join("."), &data, Lang::En).unwrap();

        let place = v.resolve("Antioch").unwrap().unwrap();
        let u = v.unlinked_mentions(&place.id).unwrap();
        assert_eq!(u.total, 1, "the prose mention is found");
        let m = &u.items[0];
        assert_eq!(m.matched, "Antioch");

        let before = v
            .link_mention(&m.doc.id, m.start, m.end, &m.matched, &place.id)
            .unwrap();
        let after = fs::read_to_string(dir.path().join("Notes/brothers.md")).unwrap();
        assert!(
            after.contains("[[Antioch]] is where they met."),
            "spliced at the right offset: {after:?}"
        );
        // Everything else is untouched, frontmatter included.
        assert_eq!(after, before.replace("Antioch is", "[[Antioch]] is"));

        // It is a Backlink now, and no longer an Unlinked mention.
        assert_eq!(v.unlinked_mentions(&place.id).unwrap().total, 0);
        assert_eq!(v.backlinks(&place.id).unwrap().len(), 1);

        // Undo puts the words back.
        v.restore_texts(&[(m.doc.id.clone(), before)]).unwrap();
        assert_eq!(v.unlinked_mentions(&place.id).unwrap().total, 1);
    }

    #[test]
    fn linking_after_a_french_elision_keeps_the_elision_outside_the_link() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join("Notes")).unwrap();
        fs::create_dir_all(dir.path().join("Places")).unwrap();
        fs::write(
            dir.path().join("Places/israel.md"),
            "---\ntype: place\ntitle: \"Israël\"\n---\n",
        )
        .unwrap();
        fs::write(
            dir.path().join("Notes/fils.md"),
            "# Les fils\n\nLes fils d'Israël sortirent.\n",
        )
        .unwrap();
        let data = dir.path().join(".data");
        let mut v = Vault::open(dir.path().join("."), &data, Lang::Fr).unwrap();

        let place = v.resolve("Israël").unwrap().unwrap();
        let u = v.unlinked_mentions(&place.id).unwrap();
        assert_eq!(u.total, 1, "the elided name is an Unlinked mention");
        let m = &u.items[0];
        assert_eq!(m.matched, "Israël");

        v.link_mention(&m.doc.id, m.start, m.end, &m.matched, &place.id)
            .unwrap();
        let after = fs::read_to_string(dir.path().join("Notes/fils.md")).unwrap();
        assert!(
            after.contains("Les fils d'[[Israël]] sortirent."),
            "only the name is linked: {after:?}"
        );
    }

    #[test]
    fn a_new_parser_version_reindexes_unchanged_files_once() {
        // Files whose mtime has not moved are skipped on open, so a change to
        // the parser would never reach them. The index records which parser
        // wrote it; a different one re-parses everything once.
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join("Notes")).unwrap();
        let note = dir.path().join("Notes/a.md");
        fs::write(&note, "Romans 8:28.\n").unwrap();
        let data = dir.path().join(".data");
        let on_29 = |v: &Vault| {
            v.index
                .mentions_of(45, Some(8), Some(29), Lang::En, None)
                .unwrap()
                .len()
        };
        let v = Vault::open(dir.path().join("."), &data, Lang::En).unwrap();
        assert_eq!(on_29(&v), 0);
        drop(v);

        // Change the text behind the index's back, keeping the mtime: the
        // index only learns of it through a full re-index.
        let when = fs::metadata(&note).unwrap().modified().unwrap();
        fs::write(&note, "Romans 8:28.\n\nv. 29\n").unwrap();
        fs::File::options()
            .write(true)
            .open(&note)
            .unwrap()
            .set_modified(when)
            .unwrap();

        let v = Vault::open(dir.path().join("."), &data, Lang::En).unwrap();
        assert_eq!(on_29(&v), 0, "same parser, unchanged mtime: skipped");
        v.index
            .set_parser_version(index::PARSER_VERSION - 1)
            .unwrap();
        drop(v);

        let v = Vault::open(dir.path().join("."), &data, Lang::En).unwrap();
        assert_eq!(on_29(&v), 1, "an older parser's index is re-parsed");
        assert!(!v.index.parser_stale().unwrap());
    }

    /// Matthew 2:23 was no verse to the parser before version 4, and a whole
    /// "Matthew 2" stopped at verse 22. Opening that index re-reads the
    /// unchanged files, so both name the verse.
    #[test]
    fn a_verse_added_to_the_versification_is_found_on_open() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join("Notes")).unwrap();
        fs::write(dir.path().join("Notes/verse.md"), "Matthew 2:23.\n").unwrap();
        fs::write(dir.path().join("Notes/chapter.md"), "Matthew 2.\n").unwrap();
        let data = dir.path().join(".data");
        let mut v = Vault::open(dir.path().join("."), &data, Lang::En).unwrap();
        let local = v.local_dir.clone();
        // That build made no page for the verse either.
        let page = crate::templates::scripture_path(40, Some(2), Some(23));
        fs::remove_file(dir.path().join(&page)).unwrap();
        v.forget(&page).unwrap();
        let before: Vec<(String, String)> = v
            .markdown_files()
            .into_iter()
            .map(|(rel, _)| {
                let text = fs::read_to_string(dir.path().join(&rel)).unwrap();
                (rel, text)
            })
            .collect();
        drop(v);

        // The index as the build before parser version 4 left it.
        {
            let conn = rusqlite::Connection::open(local.join("index.sqlite")).unwrap();
            conn.execute_batch(
                "DELETE FROM mentions WHERE book = 40 AND chapter = 2 AND verse = 23;
                 PRAGMA user_version = 3;",
            )
            .unwrap();
        }

        let v = Vault::open(dir.path().join("."), &data, Lang::En).unwrap();
        let mut found: Vec<String> = v
            .index
            .mentions_of(40, Some(2), Some(23), Lang::En, None)
            .unwrap()
            .into_iter()
            .map(|m| m.doc.path)
            .filter(|p| p.starts_with("Notes/"))
            .collect();
        found.sort();
        assert_eq!(found, ["Notes/chapter.md", "Notes/verse.md"]);
        assert!(!v.index.parser_stale().unwrap());

        // The re-read adds the verse's page and edits no file there was.
        assert!(dir.path().join(&page).is_file());
        assert_eq!(v.markdown_files().len(), before.len() + 1);
        for (rel, text) in before {
            let now = fs::read_to_string(dir.path().join(&rel)).unwrap();
            assert_eq!(now, text, "{rel}");
        }
    }

    /// A "?" typed before a Date could be a guess was no Date to the old
    /// parser. Opening that index re-reads the file, unchanged, into a guess.
    #[test]
    fn a_guess_typed_before_the_upgrade_is_read_on_open() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join("Characters")).unwrap();
        fs::write(
            dir.path().join("Characters/job.md"),
            "---\ntype: character\nborn: 2000? BCE\n---\n",
        )
        .unwrap();
        let data = dir.path().join(".data");
        let v = Vault::open(dir.path().join("."), &data, Lang::En).unwrap();
        let local = v.local_dir.clone();
        drop(v);

        // The index as the build before parser version 2 left it: `approx`,
        // no `certainty`, and "2000? BCE" stored unread.
        {
            let conn = rusqlite::Connection::open(local.join("index.sqlite")).unwrap();
            conn.execute_batch(
                "DROP TABLE dates;
                 CREATE TABLE dates(doc_id TEXT NOT NULL, name TEXT NOT NULL, text TEXT NOT NULL,
                   year INTEGER, month INTEGER, day INTEGER, approx INTEGER, sort_key REAL);
                 INSERT INTO dates(doc_id, name, text) SELECT id, 'born', '2000? BCE' FROM documents;
                 PRAGMA user_version = 1;",
            )
            .unwrap();
        }

        let v = Vault::open(dir.path().join("."), &data, Lang::En).unwrap();
        let tl = v.index.timeline().unwrap();
        assert_eq!(tl.len(), 1, "the guess is read and on the Timeline");
        let born = tl[0].date.unwrap();
        assert_eq!(
            (born.year, born.certainty),
            (-1999, crate::dates::Certainty::Guess)
        );
        assert!(!v.index.parser_stale().unwrap());
    }

    /// A range typed before a Date could be one was no Date to the old
    /// parser. Opening that index re-reads the file, unchanged, into a range
    /// on the Timeline.
    #[test]
    fn a_range_typed_before_the_upgrade_is_read_on_open() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join("Characters")).unwrap();
        let file = dir.path().join("Characters/david.md");
        fs::write(&file, "---\ntype: character\nborn: 1107–1037 BCE\n---\n").unwrap();
        let data = dir.path().join(".data");
        let v = Vault::open(dir.path().join("."), &data, Lang::En).unwrap();
        let local = v.local_dir.clone();
        drop(v);
        // As the first open left it, its id given.
        let text = fs::read_to_string(&file).unwrap();

        // The index as the build before ranges (parser version 6) left it:
        // no `last_year`, and the range stored unread.
        {
            let conn = rusqlite::Connection::open(local.join("index.sqlite")).unwrap();
            conn.execute_batch(&format!(
                "DROP TABLE dates;
                 CREATE TABLE dates(doc_id TEXT NOT NULL, name TEXT NOT NULL, text TEXT NOT NULL,
                   year INTEGER, month INTEGER, day INTEGER, certainty TEXT, sort_key REAL);
                 INSERT INTO dates(doc_id, name, text) SELECT id, 'born', '1107–1037 BCE' FROM documents;
                 PRAGMA user_version = {};",
                index::PARSER_VERSION - 1
            ))
            .unwrap();
        }

        let v = Vault::open(dir.path().join("."), &data, Lang::En).unwrap();
        let tl = v.index.timeline().unwrap();
        assert_eq!(tl.len(), 1, "the range is read and on the Timeline");
        let born = tl[0].date.unwrap();
        assert_eq!((born.year, born.last_year), (-1106, Some(-1036)));
        assert_eq!(tl[0].text, "1107–1037 BCE");
        assert_eq!(
            fs::read_to_string(&file).unwrap(),
            text,
            "no file rewritten"
        );
        assert!(!v.index.parser_stale().unwrap());
    }

    #[test]
    fn linking_works_on_a_crlf_file() {
        // Windows-authored documents are CRLF throughout. The index measures
        // the file as it is on disk and the splice reads the same bytes back,
        // so the offsets agree and the prose keeps its line endings.
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join("Notes")).unwrap();
        fs::create_dir_all(dir.path().join("Places")).unwrap();
        fs::write(
            dir.path().join("Places/antioch.md"),
            "---
type: place
title: \"Antioch\"
---
",
        )
        .unwrap();
        fs::write(
            dir.path().join("Notes/brothers.md"),
            "# The brothers

One line.
Two line.

Antioch is where they met.
",
        )
        .unwrap();
        let data = dir.path().join(".data");
        let mut v = Vault::open(dir.path().join("."), &data, Lang::En).unwrap();

        let place = v.resolve("Antioch").unwrap().unwrap();
        let u = v.unlinked_mentions(&place.id).unwrap();
        assert_eq!(u.total, 1);
        let m = &u.items[0];
        v.link_mention(&m.doc.id, m.start, m.end, &m.matched, &place.id)
            .unwrap();
        let after = fs::read_to_string(dir.path().join("Notes/brothers.md")).unwrap();
        assert!(
            after.contains("[[Antioch]] is where they met."),
            "spliced at the right offset in a CRLF file: {after:?}"
        );
        assert!(
            after.contains(
                "One line.
"
            ),
            "line endings are untouched"
        );
    }

    #[test]
    fn open_assigns_ids_and_materialises_scripture() {
        let (dir, v) = vault();
        let text = fs::read_to_string(dir.path().join("Notes/First.md")).unwrap();
        assert!(text.starts_with("---\nid: "));
        assert!(text.ends_with("Meditation on Romans 8:28 with [[Paul]].\n"));
        assert!(dir.path().join("Scripture/Romans/romans.md").exists());
        assert!(dir
            .path()
            .join("Scripture/Romans/Romans 8/romans 8.md")
            .exists());
        assert!(dir
            .path()
            .join("Scripture/Romans/Romans 8/romans 8.28.md")
            .exists());
        let verse = v.resolve("Romans 8:28").unwrap().unwrap();
        assert_eq!(verse.doc_type, DocType::Verse);
        let bl = v.backlinks(&verse.id).unwrap();
        assert_eq!(bl.len(), 1);
        assert_eq!(bl[0].doc.title, "First");
        assert!(v.resolve("Paul").unwrap().is_none());
        assert_eq!(v.unresolved().unwrap()[0].target, "Paul");
    }

    /// ADR 0013: a Clipping is named by its Citation and carries no title.
    #[test]
    fn a_clipping_is_named_by_its_citation_and_has_no_title() {
        let (_dir, mut v) = vault();
        let mut fields = Map::new();
        fields.insert("source".into(), "[[Keep Enduring with Joy]]".into());
        fields.insert("locator".into(), "par. 12".into());
        let c = v
            .create(
                DocType::Clipping,
                // Ignored: a caller cannot name a Clipping.
                "Endurance is steadfastness",
                &fields,
                "> Endurance is remaining steadfast.",
            )
            .unwrap();

        assert!(
            c.summary
                .path
                .starts_with("Clippings/keep enduring with joy par. 12 "),
            "named by its Citation, got {}",
            c.summary.path
        );
        assert!(
            !c.text.contains("title:"),
            "a Clipping carries no title property, got:\n{}",
            c.text
        );
        assert!(
            !c.summary.path.contains("endurance is steadfastness"),
            "the title argument must not reach the file name"
        );
        // The label is the quote, with the `>` gone.
        assert_eq!(c.summary.label, "Endurance is remaining steadfast.");
        // Every other type's label is simply its title.
        let paul = v
            .create(DocType::Character, "Paul", &Map::new(), "The apostle.")
            .unwrap();
        assert_eq!(paul.summary.label, "Paul");

        // A Clipping has no title, so it cannot be renamed.
        assert!(v.rename(&c.summary.id, "Anything").is_err());
    }

    /// The timestamp, not `unique_path`'s " 2", is what tells two Clippings
    /// from one paragraph apart (ADR 0013).
    #[test]
    fn two_clippings_from_one_locator_get_distinct_names() {
        let (_dir, mut v) = vault();
        let mut fields = Map::new();
        fields.insert("source".into(), "[[The Watchtower]]".into());
        fields.insert("locator".into(), "par. 3".into());
        let a = v
            .create(DocType::Clipping, "", &fields, "> First half.")
            .unwrap();
        let b = v
            .create(DocType::Clipping, "", &fields, "> Second half.")
            .unwrap();
        assert_ne!(a.summary.path, b.summary.path);
        for c in [&a, &b] {
            assert!(c
                .summary
                .path
                .starts_with("Clippings/the watchtower par. 3 "));
        }
    }

    /// A Locator is optional, so the stem drops the empty part rather than
    /// leaving a double space.
    #[test]
    fn a_clipping_without_a_locator_is_named_by_source_and_time() {
        let (_dir, mut v) = vault();
        let mut fields = Map::new();
        fields.insert("source".into(), "[[Insight: Ephesus]]".into());
        let c = v
            .create(DocType::Clipping, "", &fields, "> The great theater.")
            .unwrap();
        // `sanitize_title` takes the colon out; the stem is still readable.
        assert!(
            c.summary.path.starts_with("Clippings/insight ephesus 20"),
            "got {}",
            c.summary.path
        );
        assert!(
            !c.summary.path.contains("  "),
            "no gap where the Locator was"
        );
    }

    /// A path link names a Source whose title another shares (#323): the
    /// file name takes the link's words, never its path.
    #[test]
    fn a_clipping_citing_a_path_link_is_named_by_its_words() {
        let (_dir, mut v) = vault();
        let mut fields = Map::new();
        fields.insert(
            "source".into(),
            "[[Sources/introduction 2|Introduction]]".into(),
        );
        fields.insert("locator".into(), "p. 4".into());
        let c = v
            .create(DocType::Clipping, "", &fields, "> Opening words.")
            .unwrap();
        assert!(
            c.summary.path.starts_with("Clippings/introduction p. 4 20"),
            "got {}",
            c.summary.path
        );
    }

    /// #323: renaming the second of two same-titled Sources rewrites the path
    /// links to it, and the words after `|` only where they were its title.
    /// Every view still finds what the path links tie to it.
    #[test]
    fn a_rename_rewrites_the_path_links_to_a_shared_title() {
        rename_rewrites_path_links("Introduction", "introduction");
        rename_rewrites_path_links("Insight: Ephesus", "insight ephesus");
    }

    fn rename_rewrites_path_links(title: &str, stem: &str) {
        let (dir, mut v) = vault();
        // Written by hand: `create` takes a colon out of a title, and the
        // demo Vault's "Insight: Ephesus" keeps it in its `title`.
        fs::create_dir_all(dir.path().join("Sources")).unwrap();
        let mut source = |path: String| {
            let text = format!("---\ntype: source\ntitle: \"{title}\"\n---\n");
            fs::write(dir.path().join(&path), text).unwrap();
            let d = v.index_file(&path).unwrap().unwrap();
            assert_eq!(d.title, title);
            d
        };
        let first = source(format!("Sources/{stem}.md"));
        let second = source(format!("Sources/{stem} 2.md"));
        let second_path = format!("Sources/{stem} 2");
        let to_second = format!("[[{second_path}|{title}]]");
        let mut fields = Map::new();
        fields.insert("source".into(), to_second.clone().into());
        let clip = v.create(DocType::Clipping, "", &fields, "> Kept.").unwrap();
        let note = v
            .create(
                DocType::Note,
                "Reading",
                &Map::new(),
                &format!("{to_second}, [[{second_path}#Start|the opening]] and [[{title}]]."),
            )
            .unwrap();
        let mut fields = Map::new();
        fields.insert("sources".into(), Value::Array(vec![to_second.into()]));
        let talk = v.create(DocType::Composition, "Talk", &fields, "").unwrap();

        let id = second.id.clone();
        v.rename(&id, "Opening").unwrap();
        let text = fs::read_to_string(dir.path().join(&note.summary.path)).unwrap();
        assert!(
            text.contains(&format!(
                "[[Sources/opening|Opening]], [[Sources/opening#Start|the opening]] and [[{title}]]."
            )),
            "got {text}"
        );
        let clip_text = fs::read_to_string(dir.path().join(&clip.summary.path)).unwrap();
        assert!(
            clip_text.contains("[[Sources/opening|Opening]]"),
            "got {clip_text}"
        );
        let talk_text = fs::read_to_string(dir.path().join(&talk.summary.path)).unwrap();
        assert!(
            talk_text.contains("[[Sources/opening|Opening]]"),
            "got {talk_text}"
        );
        // The plain link opened the first one and still does.
        assert_eq!(v.resolve(title).unwrap().unwrap().id, first.id);

        let clips: Vec<_> = v.index.clippings(Some(&id)).unwrap();
        assert_eq!(clips.len(), 1);
        assert_eq!(clips[0].doc.id, clip.summary.id);
        let trail: std::collections::HashSet<_> = v
            .index
            .source_trail(&id)
            .unwrap()
            .into_iter()
            .map(|e| e.doc.id)
            .collect();
        assert_eq!(
            trail,
            std::collections::HashSet::from([
                clip.summary.id.clone(),
                note.summary.id.clone(),
                talk.summary.id.clone()
            ])
        );
        let candidates: std::collections::HashSet<_> = v
            .candidates(&talk.summary.id)
            .unwrap()
            .items
            .into_iter()
            .map(|c| c.doc.id)
            .collect();
        assert_eq!(
            candidates,
            std::collections::HashSet::from([clip.summary.id.clone(), note.summary.id.clone()]),
            "the Composition attached by the path link still draws on its trail"
        );
        let back: std::collections::HashSet<_> = v
            .backlinks(&id)
            .unwrap()
            .into_iter()
            .map(|b| b.doc.id)
            .collect();
        assert_eq!(
            back,
            std::collections::HashSet::from([clip.summary.id, note.summary.id, talk.summary.id])
        );
    }

    #[test]
    fn create_write_rename_delete() {
        let (dir, mut v) = vault();
        let paul = v
            .create(DocType::Character, "Paul", &Map::new(), "The apostle.")
            .unwrap();
        assert_eq!(paul.summary.path, "Characters/paul.md");
        assert_eq!(paul.summary.title, "Paul");
        assert!(
            !paul.text.contains("title:"),
            "plain capitalisation needs no title property"
        );
        assert!(v.resolve("paul").unwrap().is_some());
        let first = v.get_by_path("Notes/First.md").unwrap().unwrap();
        assert_eq!(v.backlinks(&paul.summary.id).unwrap()[0].doc.id, first.id);

        let renamed = v.rename(&paul.summary.id, "Paul of Tarsus").unwrap();
        assert_eq!(renamed.summary.path, "Characters/paul of tarsus.md");
        assert_eq!(renamed.summary.title, "Paul of Tarsus");
        assert!(
            renamed.text.contains("title: Paul of Tarsus"),
            "inner capitals live in the title property"
        );
        let t = fs::read_to_string(dir.path().join("Notes/First.md")).unwrap();
        assert!(t.contains("[[Paul of Tarsus]]"));
        assert_eq!(
            v.resolve("paul of tarsus").unwrap().unwrap().id,
            paul.summary.id
        );

        // A case-only rename keeps the file and must not get a " 2" suffix.
        let shouted = v.rename(&paul.summary.id, "PAUL OF TARSUS").unwrap();
        assert_eq!(shouted.summary.path, "Characters/paul of tarsus.md");
        assert_eq!(shouted.summary.title, "PAUL OF TARSUS");
        // Back to the stem's own capitalisation: the property goes away.
        let plain = v.rename(&paul.summary.id, "paul of tarsus").unwrap();
        assert_eq!(plain.summary.title, "Paul of tarsus");
        assert!(!plain.text.contains("title:"));
        let renamed = v.rename(&paul.summary.id, "Paul of Tarsus").unwrap();

        let updated = v
            .write(&first.id, "no frontmatter at all, John 3:16")
            .unwrap();
        assert!(updated.text.starts_with("---\nid: "));
        assert_eq!(updated.references.len(), 1);
        assert!(dir
            .path()
            .join("Scripture/John/John 3/john 3.16.md")
            .exists());

        v.delete(&renamed.summary.id).unwrap();
        assert!(v.resolve("Paul of Tarsus").unwrap().is_none());
        assert!(!dir.path().join("Characters/paul of tarsus.md").exists());
    }

    /// The snapshot this Device published of a document, in `sync/`.
    fn snapshot_of(dir: &tempfile::TempDir, v: &Vault, id: &str) -> PathBuf {
        dir.path()
            .join(HIDDEN_DIR)
            .join("sync")
            .join(v.device_id().unwrap())
            .join(format!("{id}.loro"))
    }

    #[test]
    fn publish_missing_snapshots_every_document() {
        let (dir, mut v) = vault();
        // A file that arrived outside the app (Obsidian, a cloud folder) gets its snapshot at scan time;
        // a lost snapshot (older app data, wiped folder) is what publish_missing repairs,
        // when Pairing starts and on "Sync now", in steps.
        fs::write(
            dir.path().join("Notes/External.md"),
            "Written elsewhere.
",
        )
        .unwrap();
        v.scan().unwrap();
        let ext = v.get_by_path("Notes/External.md").unwrap().unwrap().id;
        let snap = snapshot_of(&dir, &v, &ext);
        assert!(snap.exists(), "scan snapshots new files");
        assert_eq!(
            v.publish_missing().unwrap(),
            0,
            "nothing missing after a scan"
        );
        fs::remove_file(&snap).unwrap();
        let mut batch = v.start_publish_missing().unwrap();
        assert_eq!(batch.len(), 1, "only the document missing one");
        assert_eq!(v.publish_step(&mut batch, Duration::ZERO).unwrap(), 1);
        assert!(batch.is_empty());
        assert!(snap.exists());
        assert_eq!(
            v.publish_missing().unwrap(),
            0,
            "second call publishes nothing new"
        );
    }

    /// A save checks only the document it wrote for a missing snapshot,
    /// never every document in the Vault, and publishes that one's when it
    /// was lost.
    #[test]
    fn a_save_checks_only_the_document_it_wrote_for_a_missing_snapshot() {
        let (dir, mut v) = vault();
        let ids: Vec<String> = (0..20)
            .map(|i| {
                v.create(DocType::Note, &format!("Note {i}"), &Map::new(), "Words.")
                    .unwrap()
                    .summary
                    .id
            })
            .collect();
        for id in &ids {
            fs::remove_file(snapshot_of(&dir, &v, id)).unwrap();
        }
        let before = v.snapshot_checks();
        let text = v.read(&ids[0]).unwrap().text;
        v.write(&ids[0], &text).unwrap();
        assert_eq!(v.snapshot_checks() - before, 1, "one document checked");
        assert!(
            snapshot_of(&dir, &v, &ids[0]).exists(),
            "the saved document's lost snapshot is published again"
        );
        assert!(
            ids[1..]
                .iter()
                .all(|id| !snapshot_of(&dir, &v, id).exists()),
            "the other documents were left for publish_missing"
        );
    }

    #[test]
    fn duplicate_titles_get_suffix_and_sanitised() {
        let (_dir, mut v) = vault();
        let a = v
            .create(DocType::Note, "Ro 8:28 / thoughts?", &Map::new(), "")
            .unwrap();
        assert_eq!(a.summary.path, "Notes/ro 8 28 thoughts.md");
        assert_eq!(a.summary.title, "Ro 8 28 thoughts");
        let b = v
            .create(DocType::Note, "Ro 8:28 / thoughts?", &Map::new(), "")
            .unwrap();
        assert_eq!(b.summary.path, "Notes/ro 8 28 thoughts 2.md");
    }

    #[test]
    fn a_title_loses_what_would_break_a_link_to_it() {
        assert_eq!(sanitize_title("Acts #2"), "Acts 2");
        assert_eq!(sanitize_title("[[x]]"), "x");
        assert_eq!(sanitize_title("a^b"), "a b");
        let (_dir, mut v) = vault();
        let a = v
            .create(DocType::Note, "Acts #2 [draft]", &Map::new(), "")
            .unwrap();
        assert_eq!(a.summary.title, "Acts 2 draft");
        assert_eq!(a.summary.path, "Notes/acts 2 draft.md");
        // The link Synesis writes to it reads back as a link to that title.
        let link = crate::unlinked::link_text(&a.summary.title, &a.summary.title, None);
        let parsed = document::parse("Notes/other.md", &format!("See {link}.\n"));
        assert_eq!(parsed.links.len(), 1);
        assert_eq!(parsed.links[0].target, "Acts 2 draft");
    }

    #[cfg(unix)]
    #[test]
    fn a_symlinked_folder_is_not_scanned() {
        // The Vault is the folder itself: a link to somewhere else would pull
        // outside files in, and a link back up would walk forever.
        let (dir, mut v) = vault();
        let outside = tempfile::tempdir().unwrap();
        fs::write(outside.path().join("Elsewhere.md"), "Not the vault's.\n").unwrap();
        std::os::unix::fs::symlink(outside.path(), dir.path().join("Linked")).unwrap();
        v.scan().unwrap();
        let paths: Vec<_> = v.list(None).unwrap().into_iter().map(|d| d.path).collect();
        assert!(paths.contains(&"Notes/First.md".to_string()), "{paths:?}");
        assert!(!paths.iter().any(|p| p.starts_with("Linked/")), "{paths:?}");
        assert_eq!(
            fs::read_to_string(outside.path().join("Elsewhere.md")).unwrap(),
            "Not the vault's.\n",
            "a file outside the Vault is never touched"
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_linked_note_is_never_read_or_rewritten() {
        // #86: the watcher hands over any path that changed. A link to a file
        // outside the Vault must not become a Note, get an id written into it,
        // or be published to the other Devices.
        let (dir, mut v) = vault();
        let outside = tempfile::tempdir().unwrap();
        let secret = outside.path().join("id_rsa");
        fs::write(&secret, "PRIVATE KEY\n").unwrap();
        let link = dir.path().join("Notes/key.md");
        std::os::unix::fs::symlink(&secret, &link).unwrap();
        // One inside the Vault is not followed either: it is the same Note twice.
        std::os::unix::fs::symlink(
            dir.path().join("Notes/First.md"),
            dir.path().join("Notes/again.md"),
        )
        .unwrap();

        assert!(v.index_file("Notes/key.md").unwrap().is_none());
        assert!(v.index_file("Notes/again.md").unwrap().is_none());
        v.scan().unwrap();
        let paths: Vec<_> = v.list(None).unwrap().into_iter().map(|d| d.path).collect();
        assert!(
            !paths
                .iter()
                .any(|p| p == "Notes/key.md" || p == "Notes/again.md"),
            "{paths:?}"
        );
        assert_eq!(fs::read_to_string(&secret).unwrap(), "PRIVATE KEY\n");
        assert!(fs::symlink_metadata(&link)
            .unwrap()
            .file_type()
            .is_symlink());
        let published = walkdir::WalkDir::new(dir.path().join(HIDDEN_DIR))
            .into_iter()
            .flatten()
            .filter(|e| e.file_type().is_file())
            .any(|e| {
                fs::read(e.path())
                    .unwrap()
                    .windows(11)
                    .any(|w| w == b"PRIVATE KEY")
            });
        assert!(!published, "the target's text reached the sync folder");
    }

    #[test]
    fn a_copied_note_gets_an_id_of_its_own() {
        // #63: a Note duplicated in Finder or Obsidian keeps its `id:` line.
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join("Notes")).unwrap();
        let text = "---\nid: X1\n---\nGrace.\n";
        // The copy sorts first by name, and has the same mtime as a Finder copy.
        fs::write(dir.path().join("Notes/grace copy.md"), text).unwrap();
        fs::write(dir.path().join("Notes/grace.md"), text).unwrap();
        let t = std::time::SystemTime::now() - std::time::Duration::from_secs(60);
        for f in ["Notes/grace.md", "Notes/grace copy.md"] {
            fs::File::options()
                .write(true)
                .open(dir.path().join(f))
                .unwrap()
                .set_modified(t)
                .unwrap();
        }
        let data = dir.path().join(".data");
        let mut v = Vault::open(dir.path().join("."), &data, Lang::En).unwrap();

        let ids = |v: &Vault| {
            let mut docs: Vec<(String, String)> = v
                .list(None)
                .unwrap()
                .into_iter()
                .map(|d| (d.path, d.id))
                .collect();
            docs.sort();
            docs
        };
        let first = ids(&v);
        assert_eq!(first.len(), 2, "{first:?}");
        assert_eq!(
            first[1],
            ("Notes/grace.md".into(), "X1".into()),
            "the original kept its id"
        );
        assert_ne!(first[0].1, "X1");
        let copy = fs::read_to_string(dir.path().join("Notes/grace copy.md")).unwrap();
        assert_eq!(
            copy,
            format!("---\nid: {}\n---\nGrace.\n", first[0].1),
            "only the id line changed"
        );

        v.scan().unwrap();
        assert_eq!(ids(&v), first, "a rescan moved an id");

        // A copy made while the Vault is open, as the watcher reports it.
        fs::write(dir.path().join("Notes/grace 2.md"), text).unwrap();
        let d = v.index_file("Notes/grace 2.md").unwrap().unwrap();
        assert_ne!(d.id, "X1");
        assert_eq!(v.get("X1").unwrap().unwrap().path, "Notes/grace.md");

        // A file moved outside the app is the same document, not a copy.
        fs::rename(
            dir.path().join("Notes/grace.md"),
            dir.path().join("Notes/moved.md"),
        )
        .unwrap();
        let d = v.index_file("Notes/moved.md").unwrap().unwrap();
        assert_eq!(d.id, "X1");
    }

    /// An index an older build wrote, with an id that is no longer used: the
    /// Note is indexed again under another one, though its file is unchanged.
    #[test]
    fn an_index_holding_an_unusable_id_is_put_right_on_open() {
        let dir = tempfile::tempdir().unwrap();
        let (root, data) = (dir.path().join("vault"), dir.path().join("data"));
        fs::create_dir_all(root.join("Notes")).unwrap();
        let file = root.join("Notes/odd.md");
        let text = "---\nid: ../../escaped\n---\nWords.\n";
        fs::write(&file, text).unwrap();
        let mut v = Vault::open(&root, &data, Lang::En).unwrap();
        let parsed = document::parse("Notes/odd.md", text);
        v.index.remove_path("Notes/odd.md").unwrap();
        v.index
            .upsert(
                "../../escaped",
                "Notes/odd.md",
                mtime_of(&file),
                text,
                &parsed,
                &v.schema.date_names(),
            )
            .unwrap();
        drop(v);

        let mut v = Vault::open(&root, &data, Lang::En).unwrap();
        assert!(v.get("../../escaped").unwrap().is_none());
        let docs = v.list(Some(DocType::Note)).unwrap();
        assert_eq!(docs.len(), 1);
        assert_eq!(docs[0].id, path_id("Notes/odd.md"));
        v.publish_missing().unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), text);
    }

    /// A file that fails while the whole Vault is read again (a new parser)
    /// keeps its row, and the next scan reads it though its mtime is the same.
    #[test]
    fn a_file_that_fails_in_a_full_reread_is_read_by_the_next_scan() {
        let dir = tempfile::tempdir().unwrap();
        let dir = dir.path().canonicalize().unwrap();
        let (root, data) = (dir.join("vault"), dir.join("data"));
        fs::create_dir_all(&root).unwrap();
        // In Folders so deep that the disk takes its path, and no longer one:
        // no room beside it for the temporary file that would give it an id.
        let fits = |rel: &str| {
            fs::symlink_metadata(root.join(rel))
                .map_or_else(|e| e.kind() == std::io::ErrorKind::NotFound, |_| true)
        };
        let mut folder = "Notes".to_string();
        while fits(&format!("{folder}/{0}/{0}.md", "x".repeat(40))) {
            folder = format!("{folder}/{}", "x".repeat(40));
            fs::create_dir_all(root.join(&folder)).unwrap();
        }
        let file = (1..=40)
            .rev()
            .map(|n| format!("{folder}/{}.md", "x".repeat(n)))
            .find(|rel| fits(rel))
            .map(|rel| root.join(rel))
            .unwrap();
        let at = std::time::UNIX_EPOCH + std::time::Duration::from_secs(1_700_000_000);
        let put = |text: &str| {
            fs::write(&file, text).unwrap();
            let f = fs::File::options().write(true).open(&file).unwrap();
            f.set_modified(at).unwrap();
        };
        put("---\nid: X1\ntitle: Old\n---\nWords.\n");
        let v = Vault::open(&root, &data, Lang::En).unwrap();
        assert_eq!(v.get("X1").unwrap().unwrap().title, "Old");
        v.index
            .set_parser_version(index::PARSER_VERSION - 1)
            .unwrap();
        drop(v);
        put("---\ntitle: New\n---\nWords.\n");

        let mut v = Vault::open(&root, &data, Lang::En).unwrap();
        assert_eq!(v.get("X1").unwrap().unwrap().title, "Old");
        put("---\nid: X1\ntitle: New\n---\nWords.\n");
        v.scan().unwrap();
        assert_eq!(v.get("X1").unwrap().unwrap().title, "New");
    }

    /// An index that cannot be written is no fault of one file: the scan stops
    /// and says so.
    #[test]
    fn a_failing_index_stops_the_scan() {
        let (dir, mut v) = vault();
        let db = rusqlite::Connection::open(v.local_dir().join("index.sqlite")).unwrap();
        db.execute_batch(
            "CREATE TRIGGER full BEFORE INSERT ON documents
             BEGIN SELECT RAISE(ABORT, 'full'); END",
        )
        .unwrap();
        fs::write(dir.path().join("Notes/a.md"), "Words.\n").unwrap();
        assert!(matches!(v.scan(), Err(Error::Sqlite(_))));
    }

    #[test]
    fn rescan_picks_up_external_changes() {
        let (dir, mut v) = vault();
        fs::write(
            dir.path().join("Notes/External.md"),
            "Made in Obsidian. #grace\n",
        )
        .unwrap();
        let changed = v.scan().unwrap();
        assert_eq!(changed.len(), 1);
        assert_eq!(changed[0].title, "External");
        assert!(fs::read_to_string(dir.path().join("Notes/External.md"))
            .unwrap()
            .starts_with("---\nid: "));
        fs::remove_file(dir.path().join("Notes/External.md")).unwrap();
        v.scan().unwrap();
        assert!(v.get_by_path("Notes/External.md").unwrap().is_none());
    }

    /// A Composition and a Note, with a Board pairing the talk to the Note.
    fn talk_vault() -> (tempfile::TempDir, Vault) {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join("Notes")).unwrap();
        fs::create_dir_all(dir.path().join("Compositions")).unwrap();
        fs::write(dir.path().join("Notes/joy.md"), "Joy in trials.\n").unwrap();
        fs::write(
            dir.path().join("Compositions/talk on endurance.md"),
            "---\ntype: composition\noccasion: Circuit assembly\ndate: 2026-03-01\ntags: [endurance]\nduration: 30\n---\n# Talk on endurance\n\nEndurance, James 1:2.\n",
        )
        .unwrap();
        fs::write(
            dir.path().join("Compositions/talk on endurance.canvas"),
            r#"{"nodes":[{"id":"a","type":"text","text":"Opening","x":0,"y":0,"width":200,"height":100},{"id":"b","type":"file","file":"Notes/joy.md","x":300,"y":0,"width":200,"height":140}],"edges":[{"id":"e","fromNode":"a","toNode":"b"}]}"#,
        )
        .unwrap();
        let data = dir.path().join(".data");
        let v = Vault::open(dir.path().join("."), &data, Lang::En).unwrap();
        (dir, v)
    }

    fn boards_holding(v: &Vault, id: &str) -> Vec<String> {
        match v.query(Query::BoardsReferencing { id: id.into() }).unwrap() {
            Answer::Docs(d) => {
                let mut ids: Vec<String> = d.into_iter().map(|d| d.id).collect();
                ids.sort();
                ids
            }
            _ => unreachable!(),
        }
    }

    /// PLAN §14.8: "Duplicate as new Composition" forks a talk for a new
    /// occasion — same words and Board, its own id, none of the old occasion.
    #[test]
    fn duplicating_a_composition_copies_its_body_and_board_under_a_new_id() {
        let (dir, mut v) = talk_vault();
        let talk = v.resolve("Talk on endurance").unwrap().unwrap();
        let joy = v.resolve("joy").unwrap().unwrap();
        let before =
            fs::read_to_string(dir.path().join("Compositions/talk on endurance.md")).unwrap();

        let copy = v.duplicate(&talk.id, "Talk on endurance (copy)").unwrap();
        assert_ne!(copy.summary.id, talk.id);
        assert_eq!(copy.summary.doc_type, DocType::Composition);
        assert_eq!(copy.summary.title, "Talk on endurance (copy)");
        assert_eq!(
            copy.summary.path,
            "Compositions/talk on endurance (copy).md"
        );
        // The same body, byte for byte.
        let original = v.read(&talk.id).unwrap();
        assert_eq!(
            &copy.text[copy.body_offset..],
            &original.text[original.body_offset..]
        );
        // Tags and Properties come along; the old occasion does not.
        assert_eq!(copy.frontmatter["duration"], Value::from(30));
        assert_eq!(copy.frontmatter["occasion"], Value::from(""));
        assert_eq!(copy.frontmatter["date"], Value::from(""));
        assert!(
            copy.tags.iter().any(|t| t.name == "endurance"),
            "{}",
            copy.text
        );
        assert_eq!(copy.frontmatter["id"], Value::from(copy.summary.id.clone()));
        // The original is untouched.
        assert_eq!(
            fs::read_to_string(dir.path().join("Compositions/talk on endurance.md")).unwrap(),
            before
        );

        // The Board is copied beside it, and the Note is on both Boards.
        let board = v
            .read_board(&copy.summary.id)
            .unwrap()
            .expect("board copied");
        assert_eq!(board.nodes.len(), 2);
        assert_eq!(board.edges.len(), 1);
        assert!(dir
            .path()
            .join("Compositions/talk on endurance (copy).canvas")
            .is_file());
        let mut both = vec![talk.id.clone(), copy.summary.id.clone()];
        both.sort();
        assert_eq!(boards_holding(&v, &joy.id), both);

        // A second copy with the same title does not overwrite the first.
        let again = v.duplicate(&talk.id, "Talk on endurance (copy)").unwrap();
        assert_eq!(
            again.summary.path,
            "Compositions/talk on endurance (copy) 2.md"
        );

        // Only a Composition is duplicated.
        assert!(v.duplicate(&joy.id, "Joy (copy)").is_err());
    }

    /// A Composition without a Board is copied without inventing one.
    #[test]
    fn duplicating_a_composition_without_a_board_writes_no_canvas() {
        let (dir, mut v) = vault();
        let made = v
            .create(DocType::Composition, "Short talk", &Map::new(), "Body.\n")
            .unwrap();
        let copy = v.duplicate(&made.summary.id, "Short talk (copy)").unwrap();
        assert!(v
            .read_board(&copy.summary.id)
            .unwrap()
            .is_none_or(|b| b.is_empty()));
        assert!(!dir
            .path()
            .join("Compositions/short talk (copy).canvas")
            .exists());
    }

    /// PLAN §17.14: a Board edited outside the app (Obsidian) is folded in
    /// when the watcher sees it, and the app's own save is not re-announced.
    #[test]
    fn an_outside_edit_to_a_canvas_is_folded_into_the_board() {
        let (dir, mut v) = talk_vault();
        let talk = v.resolve("Talk on endurance").unwrap().unwrap();
        let joy = v.resolve("joy").unwrap().unwrap();
        let rel = "Compositions/talk on endurance.canvas";
        // Opening reads the Board in; nothing has changed since.
        let board = v.read_board(&talk.id).unwrap().unwrap();
        assert!(
            v.fold_board_file(rel).unwrap().is_none(),
            "nothing new on disk"
        );

        // Obsidian removes the card for the Note and adds a bubble.
        fs::write(
            dir.path().join(rel),
            r#"{"nodes":[{"id":"a","type":"text","text":"Opening","x":0,"y":0,"width":200,"height":100},{"id":"c","type":"text","text":"Close","x":0,"y":200,"width":200,"height":100,"obsidianOnly":true}],"edges":[]}"#,
        )
        .unwrap();
        let folded = v.fold_board_file(rel).unwrap().expect("announced");
        assert_eq!(folded.id, talk.id);
        let now = v.read_board(&talk.id).unwrap().unwrap();
        let ids: Vec<&str> = now.nodes.iter().map(|n| n.id.as_str()).collect();
        assert_eq!(ids, ["a", "c"]);
        // An unknown field survives the round trip (PLAN §17.8).
        assert!(now.to_json().contains("obsidianOnly"));
        // The Note left the Board, so its Board ref is gone too.
        assert!(boards_holding(&v, &joy.id).is_empty());

        // The app's own save is an echo, not news.
        v.write_board(&talk.id, &board).unwrap();
        assert!(v.fold_board_file(rel).unwrap().is_none());
        assert_eq!(boards_holding(&v, &joy.id), std::slice::from_ref(&talk.id));

        // A canvas beside no Composition, or one that does not parse, is left alone.
        fs::write(
            dir.path().join("Notes/loose.canvas"),
            r#"{"nodes":[],"edges":[]}"#,
        )
        .unwrap();
        assert!(v.fold_board_file("Notes/loose.canvas").unwrap().is_none());
        fs::write(dir.path().join(rel), "not json").unwrap();
        assert!(v.fold_board_file(rel).unwrap().is_none());
    }

    #[test]
    fn folders_lists_nested_and_empty_folders() {
        let (dir, v) = vault();
        fs::create_dir_all(dir.path().join("Notes/Sermons/2026")).unwrap();
        fs::write(dir.path().join("Notes/Sermons/2026/week 2.md"), "x\n").unwrap();
        fs::create_dir_all(dir.path().join("Notes/Empty")).unwrap();
        fs::create_dir_all(dir.path().join("Notes/.hidden")).unwrap();
        fs::create_dir_all(dir.path().join("Compositions/Talks")).unwrap();
        assert_eq!(
            v.folders(DocType::Note).unwrap(),
            vec!["Empty", "Sermons", "Sermons/2026"]
        );
        assert_eq!(v.folders(DocType::Composition).unwrap(), vec!["Talks"]);
        // Only Notes and Compositions have Folders.
        assert!(v.folders(DocType::Source).is_err());
        // A type whose folder does not exist yet simply has none.
        fs::remove_dir_all(dir.path().join("Compositions")).unwrap();
        assert!(v.folders(DocType::Composition).unwrap().is_empty());
    }

    #[cfg(unix)]
    #[test]
    fn a_linked_folder_is_never_listed() {
        // #87: a Folder the UI could create or move into must be inside the Vault.
        let (dir, v) = vault();
        let outside = tempfile::tempdir().unwrap();
        fs::create_dir_all(outside.path().join("Private")).unwrap();
        std::os::unix::fs::symlink(outside.path(), dir.path().join("Notes/Linked")).unwrap();
        assert!(v.folders(DocType::Note).unwrap().is_empty());
        // A type folder that is itself a link out of the Vault is refused.
        std::os::unix::fs::symlink(outside.path(), dir.path().join("Compositions")).unwrap();
        assert!(v.folders(DocType::Composition).is_err());
    }

    #[test]
    fn a_folder_renamed_outside_the_app_moves_its_documents_once() {
        let (dir, mut v) = vault();
        fs::create_dir_all(dir.path().join("Notes/Old/Deep")).unwrap();
        fs::write(dir.path().join("Notes/Old/a.md"), "A\n").unwrap();
        fs::write(dir.path().join("Notes/Old/Deep/b.md"), "B\n").unwrap();
        v.scan().unwrap();
        let a = v.get_by_path("Notes/Old/a.md").unwrap().unwrap().id;
        let count = v.list(None).unwrap().len();
        fs::rename(dir.path().join("Notes/Old"), dir.path().join("Notes/New")).unwrap();
        // The watcher hears both names, in either order.
        let (_, removed) = v.folder_changed("Notes/Old").unwrap();
        let (changed, _) = v.folder_changed("Notes/New").unwrap();
        assert_eq!(removed.len(), 2);
        assert_eq!(changed.len(), 2);
        assert_eq!(v.get(&a).unwrap().unwrap().path, "Notes/New/a.md");
        assert_eq!(v.list(None).unwrap().len(), count);
        // And the other way round: the new name first.
        fs::rename(dir.path().join("Notes/New"), dir.path().join("Notes/Newer")).unwrap();
        v.folder_changed("Notes/Newer").unwrap();
        v.folder_changed("Notes/New").unwrap();
        assert_eq!(v.get(&a).unwrap().unwrap().path, "Notes/Newer/a.md");
        assert_eq!(v.list(None).unwrap().len(), count);
    }

    #[test]
    fn a_folder_is_created_with_its_typed_capitalisation() {
        let (dir, mut v) = vault();
        assert_eq!(
            v.create_folder(DocType::Note, "", "  Sermons 2026 ")
                .unwrap(),
            "Sermons 2026"
        );
        assert!(dir.path().join("Notes/Sermons 2026").is_dir());
        assert_eq!(
            v.create_folder(DocType::Note, "Sermons 2026", "Week 2")
                .unwrap(),
            "Sermons 2026/Week 2"
        );
        // Compositions has no folder yet: its first Folder makes it.
        v.create_folder(DocType::Composition, "", "Talks").unwrap();
        assert!(dir.path().join("Compositions/Talks").is_dir());
        // Only Notes and Compositions have Folders.
        assert!(v.create_folder(DocType::Source, "", "Shelf").is_err());
    }

    #[test]
    fn a_bad_folder_name_is_refused_and_nothing_is_written() {
        let (dir, mut v) = vault();
        v.create_folder(DocType::Note, "", "Sermons").unwrap();
        let before = fs::read_dir(dir.path().join("Notes")).unwrap().count();
        for bad in [
            "",
            "   ",
            ".hidden",
            "a/b",
            "a\\b",
            "a:b",
            "a*b",
            "a?b",
            "a\"b",
            "a<b",
            "a>b",
            "a|b",
            "a#b",
            "a^b",
            "a[b",
            "a]b",
            "SERMONS",
            "sermons",
            " Sermons ",
        ] {
            assert!(v.create_folder(DocType::Note, "", bad).is_err(), "{bad:?}");
        }
        assert_eq!(
            fs::read_dir(dir.path().join("Notes")).unwrap().count(),
            before
        );
        // A file with the name counts as a sibling too.
        assert!(v.create_folder(DocType::Note, "", "first.md").is_err());
        // A parent that is not there is refused, not made.
        assert!(v.create_folder(DocType::Note, "Missing", "X").is_err());
        assert!(!dir.path().join("Notes/Missing").exists());
    }

    #[cfg(unix)]
    #[test]
    fn a_folder_cannot_be_made_or_deleted_outside_the_vault() {
        // #87, for Folders: a parent given by the UI is checked like any path.
        let (dir, mut v) = vault();
        let outside = tempfile::tempdir().unwrap();
        std::os::unix::fs::symlink(outside.path(), dir.path().join("Notes/Linked")).unwrap();
        for parent in ["../..", "Linked", "Notes/../..", "/etc", ".bible-study"] {
            assert!(
                v.create_folder(DocType::Note, parent, "X").is_err(),
                "{parent}"
            );
            assert!(v.delete_folder(DocType::Note, parent).is_err(), "{parent}");
        }
        assert_eq!(fs::read_dir(outside.path()).unwrap().count(), 0);
        let mut fields = Map::new();
        fields.insert("x".into(), Value::Null);
        assert!(v
            .create_in(DocType::Note, Some("Linked"), "N", &fields, "")
            .is_err());
        assert!(v
            .create_in(DocType::Note, Some("../.."), "N", &fields, "")
            .is_err());
        assert_eq!(fs::read_dir(outside.path()).unwrap().count(), 0);
        // A link that stays inside the Vault is not a Folder either.
        fs::create_dir_all(dir.path().join(".bible-study")).unwrap();
        std::os::unix::fs::symlink(
            dir.path().join(".bible-study"),
            dir.path().join("Notes/Sync"),
        )
        .unwrap();
        assert!(v.create_folder(DocType::Note, "Sync", "sub").is_err());
        assert!(v
            .create_in(DocType::Note, Some("Sync"), "N", &Map::new(), "")
            .is_err());
        assert!(v.delete_folder(DocType::Note, "Sync").is_err());
        assert!(!dir.path().join(".bible-study/sub").exists());
    }

    #[test]
    fn only_an_empty_folder_is_deleted_and_os_clutter_goes_with_it() {
        let (dir, mut v) = vault();
        let notes = dir.path().join("Notes");
        fs::create_dir_all(notes.join("Tidy/Inner")).unwrap();
        fs::write(notes.join("Tidy/.DS_Store"), "x").unwrap();
        fs::write(notes.join("Tidy/Inner/Thumbs.db"), "x").unwrap();
        assert!(v.delete_folder(DocType::Note, "Tidy").unwrap().is_empty());
        assert!(!notes.join("Tidy").exists());

        fs::create_dir_all(notes.join("Full/Pics")).unwrap();
        fs::write(notes.join("Full/a.md"), "A\n").unwrap();
        fs::write(notes.join("Full/Pics/p.png"), "x").unwrap();
        fs::write(notes.join("Full/talk.canvas"), "{}").unwrap();
        fs::write(notes.join("Full/.DS_Store"), "x").unwrap();
        let held = v.delete_folder(DocType::Note, "Full").unwrap();
        assert_eq!(held, vec!["Pics/p.png", "a.md", "talk.canvas"]);
        assert!(notes.join("Full/a.md").exists());
        assert!(
            notes.join("Full/.DS_Store").exists(),
            "nothing deleted on a refusal"
        );
        // A file iCloud evicted is still a document: its hidden placeholder counts.
        fs::create_dir_all(notes.join("Evicted")).unwrap();
        fs::write(notes.join("Evicted/.week 3.md.icloud"), "x").unwrap();
        assert_eq!(
            v.delete_folder(DocType::Note, "Evicted").unwrap(),
            vec![".week 3.md.icloud"]
        );
        assert!(notes.join("Evicted").exists());
        // So does a link, which is never followed nor removed.
        #[cfg(unix)]
        {
            fs::create_dir_all(notes.join("Linking")).unwrap();
            std::os::unix::fs::symlink(notes.join("Full"), notes.join("Linking/to-full")).unwrap();
            assert_eq!(
                v.delete_folder(DocType::Note, "Linking").unwrap(),
                vec!["to-full"]
            );
            assert!(notes.join("Full/a.md").exists());
        }
        // The type's own folder is never a Folder to delete.
        assert!(v.delete_folder(DocType::Note, "").is_err());
        assert!(v.delete_folder(DocType::Note, "Nowhere").is_err());
    }

    #[test]
    fn a_new_note_goes_inside_a_folder_only_when_asked() {
        let (dir, mut v) = vault();
        v.create_folder(DocType::Note, "", "Sermons").unwrap();
        let inside = v
            .create_in(DocType::Note, Some("Sermons"), "Week 2", &Map::new(), "")
            .unwrap();
        assert_eq!(inside.summary.path, "Notes/Sermons/week 2.md");
        assert!(dir.path().join("Notes/Sermons/week 2.md").exists());
        let top = v.create(DocType::Note, "Week 3", &Map::new(), "").unwrap();
        assert_eq!(top.summary.path, "Notes/week 3.md");
        // A Folder that is not there is refused rather than made.
        assert!(v
            .create_in(DocType::Note, Some("Missing"), "X", &Map::new(), "")
            .is_err());
        assert!(!dir.path().join("Notes/Missing").exists());
        // A type without Folders refuses one.
        assert!(v
            .create_in(DocType::Source, Some("Sermons"), "X", &Map::new(), "")
            .is_err());
    }

    #[test]
    fn a_note_moves_into_a_folder_and_keeps_its_title() {
        let (dir, mut v) = vault();
        let id = v.get_by_path("Notes/First.md").unwrap().unwrap().id;
        v.create_folder(DocType::Note, "", "Sermons").unwrap();
        let moved = v.move_document(&id, "Sermons").unwrap();
        assert_eq!(moved.summary.path, "Notes/Sermons/First.md");
        assert_eq!(moved.summary.title, "First");
        assert!(!dir.path().join("Notes/First.md").exists());
        // The Folder it left stays: the person arranged it.
        assert!(dir.path().join("Notes").is_dir());
        // And back to the top.
        assert_eq!(
            v.move_document(&id, "").unwrap().summary.path,
            "Notes/First.md"
        );
        assert!(dir.path().join("Notes/Sermons").is_dir());
    }

    #[test]
    fn a_move_onto_a_same_named_file_is_refused_and_never_adds_a_number() {
        let (dir, mut v) = vault();
        let id = v.get_by_path("Notes/First.md").unwrap().unwrap().id;
        fs::create_dir_all(dir.path().join("Notes/Old")).unwrap();
        fs::write(dir.path().join("Notes/Old/FIRST.md"), "Another.\n").unwrap();
        let err = v.move_document(&id, "Old").unwrap_err().to_string();
        assert!(err.contains("FIRST.md"), "{err}");
        assert!(dir.path().join("Notes/First.md").exists());
        assert!(!dir.path().join("Notes/Old/First 2.md").exists());
    }

    #[test]
    fn a_move_stays_in_its_own_types_folder() {
        // `into` is inside the document's own type's folder: a Note cannot be
        // sent into Compositions/, nor anywhere outside the Vault (#87).
        let (dir, mut v) = vault();
        let id = v.get_by_path("Notes/First.md").unwrap().unwrap().id;
        fs::create_dir_all(dir.path().join("Compositions/Talks")).unwrap();
        for into in [
            "../Compositions/Talks",
            "/Compositions/Talks",
            "Talks",
            "..",
            ".hidden",
        ] {
            assert!(v.move_document(&id, into).is_err(), "{into}");
        }
        assert!(dir.path().join("Notes/First.md").exists());
        // A type without Folders has nothing to move into.
        let src = v
            .create(DocType::Source, "A Book", &Map::new(), "")
            .unwrap();
        assert!(v.move_document(&src.summary.id, "").is_err());
    }

    #[cfg(unix)]
    #[test]
    fn a_move_into_a_linked_folder_is_refused() {
        let (dir, mut v) = vault();
        let id = v.get_by_path("Notes/First.md").unwrap().unwrap().id;
        let outside = tempfile::tempdir().unwrap();
        std::os::unix::fs::symlink(outside.path(), dir.path().join("Notes/Linked")).unwrap();
        assert!(v.move_document(&id, "Linked").is_err());
        assert_eq!(fs::read_dir(outside.path()).unwrap().count(), 0);
    }

    #[test]
    fn a_file_still_downloading_is_not_moved() {
        let (dir, mut v) = vault();
        fs::write(dir.path().join("Notes/Gone.md"), "Here for now.\n").unwrap();
        v.scan().unwrap();
        let id = v.get_by_path("Notes/Gone.md").unwrap().unwrap().id;
        v.create_folder(DocType::Note, "", "Sermons").unwrap();
        // iCloud evicts it: the file goes, a placeholder takes its place.
        fs::remove_file(dir.path().join("Notes/Gone.md")).unwrap();
        fs::write(dir.path().join("Notes/.Gone.md.icloud"), "x").unwrap();
        assert!(v.move_document(&id, "Sermons").is_err());
        assert!(dir.path().join("Notes/.Gone.md.icloud").exists());
    }

    #[test]
    fn a_note_outside_its_folder_moves_under_it() {
        let (dir, mut v) = vault();
        fs::create_dir_all(dir.path().join("Study")).unwrap();
        fs::write(
            dir.path().join("Study/loose.md"),
            "---\ntype: note\n---\nLoose.\n",
        )
        .unwrap();
        v.scan().unwrap();
        let id = v.get_by_path("Study/loose.md").unwrap().unwrap().id;
        v.create_folder(DocType::Note, "", "Sermons").unwrap();
        assert_eq!(
            v.move_document(&id, "Sermons").unwrap().summary.path,
            "Notes/Sermons/loose.md"
        );
        assert!(!dir.path().join("Study/loose.md").exists());
    }

    #[test]
    fn a_moved_composition_takes_its_board_and_other_boards_follow() {
        use crate::canvas::{Node, NodeKind};
        let (dir, mut v) = vault();
        let talk = v
            .create(DocType::Composition, "Talk", &Map::new(), "Body.")
            .unwrap()
            .summary;
        let mut own = Canvas::default();
        own.nodes
            .push(Node::new("n1", NodeKind::Text, 0, 0, 300, 120));
        v.write_board(&talk.id, &own).unwrap();
        let series = v
            .create(DocType::Composition, "Series", &Map::new(), "")
            .unwrap()
            .summary;
        let mut board = Canvas::default();
        let mut card = Node::new("c1", NodeKind::File, 0, 0, 300, 120);
        card.file = Some(talk.path.clone());
        board.nodes.push(card);
        v.write_board(&series.id, &board).unwrap();
        v.create_folder(DocType::Composition, "", "Talks").unwrap();

        let moved = v.move_document(&talk.id, "Talks").unwrap().summary;
        assert_eq!(moved.path, "Compositions/Talks/talk.md");
        assert!(dir.path().join("Compositions/Talks/talk.canvas").exists());
        assert!(!dir.path().join("Compositions/talk.canvas").exists());
        assert_eq!(v.read_board(&talk.id).unwrap().unwrap().nodes.len(), 1);
        let after = v.read_board(&series.id).unwrap().unwrap();
        assert_eq!(
            after.node("c1").unwrap().file.as_deref(),
            Some("Compositions/Talks/talk.md")
        );
    }

    #[test]
    fn a_renamed_folder_keeps_its_documents_titles_and_links() {
        let (dir, mut v) = vault();
        fs::create_dir_all(dir.path().join("Notes/Sermons/2026")).unwrap();
        fs::write(
            dir.path().join("Notes/Sermons/2026/week 2.md"),
            "---\ntitle: Week 2\n---\nShepherd.\n",
        )
        .unwrap();
        fs::write(dir.path().join("Notes/Sermons/pic.png"), "png").unwrap();
        fs::write(dir.path().join("Notes/linker.md"), "See [[Week 2]].\n").unwrap();
        v.scan().unwrap();
        let week = v
            .get_by_path("Notes/Sermons/2026/week 2.md")
            .unwrap()
            .unwrap();
        let linker = v.get_by_path("Notes/linker.md").unwrap().unwrap();
        let count = v.list(None).unwrap().len();

        assert_eq!(
            v.rename_folder(DocType::Note, "Sermons", "Talks").unwrap(),
            "Talks"
        );
        let after = v.get(&week.id).unwrap().unwrap();
        assert_eq!(after.path, "Notes/Talks/2026/week 2.md");
        assert_eq!(after.title, "Week 2");
        assert!(
            dir.path().join("Notes/Talks/pic.png").exists(),
            "everything in it moves"
        );
        assert!(!dir.path().join("Notes/Sermons").exists());
        assert!(v
            .read(&linker.id)
            .unwrap()
            .text
            .ends_with("See [[Week 2]].\n"));
        assert_eq!(v.backlinks(&week.id).unwrap().len(), 1);
        assert_eq!(v.list(None).unwrap().len(), count);
        // A case-only rename is not a clash with itself.
        assert_eq!(
            v.rename_folder(DocType::Note, "Talks", "TALKS").unwrap(),
            "TALKS"
        );
        assert_eq!(
            v.get(&week.id).unwrap().unwrap().path,
            "Notes/TALKS/2026/week 2.md"
        );
    }

    #[test]
    fn a_folder_holding_a_document_that_takes_no_id_still_moves_whole() {
        // Frontmatter that is not a mapping cannot take an `id` line, so the
        // document's id comes from its path and the moved file does not say
        // it: the move must not take that for another document's file.
        let (dir, mut v) = vault();
        fs::create_dir_all(dir.path().join("Notes/Odd")).unwrap();
        fs::write(
            dir.path().join("Notes/Odd/list.md"),
            "---\n- a\n- b\n---\nBody.\n",
        )
        .unwrap();
        fs::write(dir.path().join("Notes/Odd/plain.md"), "Plain.\n").unwrap();
        fs::create_dir_all(dir.path().join("Notes/Elsewhere")).unwrap();
        // The same for a Composition, whose Board moves beside it.
        fs::create_dir_all(dir.path().join("Compositions/Odd")).unwrap();
        fs::create_dir_all(dir.path().join("Compositions/Given")).unwrap();
        fs::write(
            dir.path().join("Compositions/Odd/talk.md"),
            "---\n- a\n---\nTalk.\n",
        )
        .unwrap();
        fs::write(
            dir.path().join("Compositions/Odd/talk.canvas"),
            "{\"nodes\":[],\"edges\":[]}",
        )
        .unwrap();
        v.scan().unwrap();
        let count = v.list(None).unwrap().len();

        assert_eq!(
            v.move_folder(DocType::Note, "Odd", "Elsewhere").unwrap(),
            "Elsewhere/Odd"
        );
        assert!(v
            .get_by_path("Notes/Elsewhere/Odd/list.md")
            .unwrap()
            .is_some());
        assert!(v
            .get_by_path("Notes/Elsewhere/Odd/plain.md")
            .unwrap()
            .is_some());
        assert!(v.get_by_path("Notes/Odd/list.md").unwrap().is_none());
        assert_eq!(v.list(None).unwrap().len(), count);
        assert_eq!(
            v.rename_folder(DocType::Note, "Elsewhere/Odd", "Even")
                .unwrap(),
            "Elsewhere/Even"
        );
        assert!(v
            .get_by_path("Notes/Elsewhere/Even/list.md")
            .unwrap()
            .is_some());
        assert_eq!(v.list(None).unwrap().len(), count);
        assert_eq!(
            v.move_folder(DocType::Composition, "Odd", "Given").unwrap(),
            "Given/Odd"
        );
        let talk = v
            .get_by_path("Compositions/Given/Odd/talk.md")
            .unwrap()
            .unwrap();
        assert!(dir
            .path()
            .join("Compositions/Given/Odd/talk.canvas")
            .exists());
        v.read_board(&talk.id).unwrap();
        assert_eq!(v.list(None).unwrap().len(), count);
    }

    #[test]
    fn a_folder_is_never_renamed_onto_a_sibling_nor_moved_into_itself() {
        let (dir, mut v) = vault();
        for f in ["Notes/A/B/C", "Notes/D"] {
            fs::create_dir_all(dir.path().join(f)).unwrap();
        }
        fs::write(dir.path().join("Notes/A/x.md"), "X\n").unwrap();
        v.scan().unwrap();
        assert!(v.rename_folder(DocType::Note, "A", "d").is_err());
        assert!(v.rename_folder(DocType::Note, "A", ".hidden").is_err());
        assert!(v.rename_folder(DocType::Note, "A", "a/b").is_err());
        assert!(v.move_folder(DocType::Note, "A", "A").is_err());
        assert!(v.move_folder(DocType::Note, "A", "A/B").is_err());
        assert!(v.move_folder(DocType::Note, "A", "A/B/C").is_err());
        assert!(v.move_folder(DocType::Note, "", "D").is_err());
        assert!(dir.path().join("Notes/A/x.md").exists());
        // Into a sibling, and back to the top.
        assert_eq!(v.move_folder(DocType::Note, "A/B", "D").unwrap(), "D/B");
        assert!(dir.path().join("Notes/D/B/C").is_dir());
        assert_eq!(v.move_folder(DocType::Note, "D/B", "").unwrap(), "B");
        // A Folder of the same name already at the destination refuses it.
        fs::create_dir_all(dir.path().join("Notes/D/b")).unwrap();
        assert!(v.move_folder(DocType::Note, "B", "D").is_err());
        assert!(dir.path().join("Notes/B/C").is_dir());
    }

    #[test]
    fn a_composition_is_not_moved_onto_another_board() {
        use crate::canvas::{Node, NodeKind};
        let (dir, mut v) = vault();
        let talk = v
            .create(DocType::Composition, "Talk", &Map::new(), "Body.")
            .unwrap()
            .summary;
        let mut own = Canvas::default();
        own.nodes
            .push(Node::new("n1", NodeKind::Text, 0, 0, 300, 120));
        v.write_board(&talk.id, &own).unwrap();
        fs::create_dir_all(dir.path().join("Compositions/Talks")).unwrap();
        fs::write(
            dir.path().join("Compositions/Talks/TALK.canvas"),
            "{\"nodes\":[]}",
        )
        .unwrap();
        let err = v.move_document(&talk.id, "Talks").unwrap_err().to_string();
        assert!(err.contains("TALK.canvas"), "{err}");
        assert_eq!(
            fs::read_to_string(dir.path().join("Compositions/Talks/TALK.canvas")).unwrap(),
            "{\"nodes\":[]}"
        );
        assert!(dir.path().join("Compositions/talk.md").exists());
        assert!(dir.path().join("Compositions/talk.canvas").exists());
    }

    #[cfg(unix)]
    #[test]
    fn a_folder_is_not_renamed_or_moved_through_a_link() {
        let (dir, mut v) = vault();
        let outside = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join("Notes/A")).unwrap();
        std::os::unix::fs::symlink(outside.path(), dir.path().join("Notes/Linked")).unwrap();
        assert!(v.move_folder(DocType::Note, "A", "Linked").is_err());
        assert!(v.move_folder(DocType::Note, "Linked", "A").is_err());
        assert!(v.rename_folder(DocType::Note, "Linked", "X").is_err());
        assert!(v.move_folder(DocType::Note, "A", "../..").is_err());
        assert!(dir.path().join("Notes/A").is_dir());
        assert_eq!(fs::read_dir(outside.path()).unwrap().count(), 0);
    }

    #[test]
    fn a_folder_still_downloading_is_not_moved() {
        let (dir, mut v) = vault();
        fs::create_dir_all(dir.path().join("Notes/A")).unwrap();
        fs::write(dir.path().join("Notes/A/.away.md.icloud"), "x").unwrap();
        assert!(v.rename_folder(DocType::Note, "A", "B").is_err());
        assert!(dir.path().join("Notes/A").is_dir());
    }

    #[test]
    fn a_moved_folder_keeps_boards_beside_their_compositions_and_other_boards_follow() {
        use crate::canvas::{Node, NodeKind};
        let (dir, mut v) = vault();
        v.create_folder(DocType::Composition, "", "Old").unwrap();
        v.create_folder(DocType::Composition, "", "New").unwrap();
        let talk = v
            .create_in(
                DocType::Composition,
                Some("Old"),
                "Talk",
                &Map::new(),
                "Body.",
            )
            .unwrap()
            .summary;
        let note = v
            .create(DocType::Note, "Seed", &Map::new(), "A thought.")
            .unwrap()
            .summary;
        // The Talk's own Board holds a card for the Note.
        let mut own = Canvas::default();
        let mut card = Node::new("n1", NodeKind::File, 0, 0, 300, 120);
        card.file = Some(note.path.clone());
        own.nodes.push(card);
        v.write_board(&talk.id, &own).unwrap();
        // Another Board holds a card for the Talk.
        let series = v
            .create(DocType::Composition, "Series", &Map::new(), "")
            .unwrap()
            .summary;
        let mut board = Canvas::default();
        let mut c = Node::new("c1", NodeKind::File, 0, 0, 300, 120);
        c.file = Some(talk.path.clone());
        board.nodes.push(c);
        v.write_board(&series.id, &board).unwrap();

        assert_eq!(
            v.move_folder(DocType::Composition, "Old", "New").unwrap(),
            "New/Old"
        );
        let moved = v.get(&talk.id).unwrap().unwrap();
        assert_eq!(moved.path, "Compositions/New/Old/talk.md");
        assert!(dir.path().join("Compositions/New/Old/talk.canvas").exists());
        assert!(!dir.path().join("Compositions/Old").exists());
        let after = v.read_board(&series.id).unwrap().unwrap();
        assert_eq!(
            after.node("c1").unwrap().file.as_deref(),
            Some("Compositions/New/Old/talk.md")
        );
        // The Talk's own Board still counts the Note as on it.
        assert_eq!(v.read_board(&talk.id).unwrap().unwrap().nodes.len(), 1);
        let on_board: Vec<String> = v
            .query(Query::BoardsReferencing {
                id: note.id.clone(),
            })
            .map(|a| match a {
                Answer::Docs(d) => d.into_iter().map(|d| d.id).collect(),
                _ => vec![],
            })
            .unwrap();
        assert_eq!(on_board, vec![talk.id.clone()]);
        // Renaming it does the same.
        v.rename_folder(DocType::Composition, "New/Old", "Renamed")
            .unwrap();
        assert!(dir
            .path()
            .join("Compositions/New/Renamed/talk.canvas")
            .exists());
        let after = v.read_board(&series.id).unwrap().unwrap();
        assert_eq!(
            after.node("c1").unwrap().file.as_deref(),
            Some("Compositions/New/Renamed/talk.md")
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_linked_type_folder_takes_no_move() {
        let (dir, mut v) = vault();
        fs::create_dir_all(dir.path().join("Study")).unwrap();
        fs::write(
            dir.path().join("Study/loose.md"),
            "---\ntype: composition\n---\nX\n",
        )
        .unwrap();
        fs::create_dir_all(dir.path().join(".bible-study/elsewhere")).unwrap();
        std::os::unix::fs::symlink(
            dir.path().join(".bible-study/elsewhere"),
            dir.path().join("Compositions"),
        )
        .unwrap();
        v.scan().unwrap();
        let id = v.get_by_path("Study/loose.md").unwrap().unwrap().id;
        assert!(v.move_document(&id, "").is_err());
        assert!(dir.path().join("Study/loose.md").exists());
    }
}
