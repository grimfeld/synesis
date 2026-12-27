//! Folder watcher: external edits (Obsidian, a text editor, the sync folder)
//! are re-indexed and announced to the UI as `vault:changed`. Markdown files
//! are documents; a `.canvas` beside a Composition is its Board (ADR 0009).

use crate::AppState;
use engine::turns::{each_in_steps, MERGE_STEP};
use engine::vault::HIDDEN_DIR;
use engine::Vault;
use notify::event::{AccessKind, AccessMode};
use notify::{EventKind, RecursiveMode, Watcher as _};
use serde::Serialize;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

/// What notices changes. iOS has no FSEvents, and notify's kqueue backend
/// holds an open file for every file and folder it watches; a joined Vault's
/// Notes and their sync snapshots run past iOS's 256 open files, after which
/// the index and every read fail with "Too many open files" and the app
/// crashes. Polling holds nothing open.
#[cfg(target_os = "ios")]
type Backend = notify::PollWatcher;
#[cfg(not(target_os = "ios"))]
type Backend = notify::RecommendedWatcher;

/// How often iOS looks for changes. Only a polling backend reads it.
const POLL_EVERY: Duration = Duration::from_secs(2);

/// A batch is handled once the folder has been quiet this long...
const QUIET: Duration = Duration::from_millis(400);
/// ...or once it has been gathering this long, so a long run of arrivals
/// (a first Pairing) is still taken in as it comes.
const MAX_WAIT: Duration = Duration::from_secs(2);

pub struct Watcher {
    // Dropping the backend drops the sender, which ends the batching thread:
    // at once, except on iOS, where the polling thread keeps the sender until
    // it next wakes (`POLL_EVERY`). `closed` covers that wait.
    _watcher: Backend,
    closed: Arc<AtomicBool>,
}

/// A batch gathered in one Vault must never be applied to the next: its paths
/// are relative to the closed one. See `unless_closed`.
impl Drop for Watcher {
    fn drop(&mut self) {
        self.closed.store(true, Ordering::SeqCst);
    }
}

/// Whether an event can mean the file changed. On Linux and Android, notify
/// reports every open and every close of a file read (inotify's `IN_OPEN`,
/// `IN_CLOSE_NOWRITE`), and handling an event reads files: taken as changes,
/// the handler's own reads woke it again, forever, re-reading every sync
/// snapshot several times a second and holding the Vault lock while it did.
/// A file closed after writing is still a change.
fn is_change(kind: &EventKind) -> bool {
    match kind {
        EventKind::Access(AccessKind::Close(AccessMode::Write)) => true,
        EventKind::Access(_) => false,
        _ => true,
    }
}

#[derive(Serialize, Clone)]
pub struct ChangedPayload {
    pub changed: Vec<engine::index::DocSummary>,
    pub removed: Vec<String>,
    /// Compositions whose Board was edited outside the app (PLAN §17.14). A
    /// Board is not a document, so it is not in `changed`: naming the
    /// Composition there would read as an edit to its text.
    pub boards: Vec<String>,
    /// Folders inside `Notes/` or `Compositions/` that appeared, were
    /// renamed or went away outside the app (PLAN §31), so the sidebar's
    /// Folder tree asks again even when no document changed (an empty one).
    pub folders: Vec<String>,
}

/// What a path under `Notes/` or `Compositions/` is to the Folder tree.
#[derive(Debug, PartialEq, Eq)]
enum FolderEvent {
    /// Not a Folder: a document, a Board, or this app's own temporary file.
    No,
    /// A Folder that exists, or a gone path with no extension: a Folder for sure.
    Folder,
    /// A gone path with an extension that is no document's (`Acts 2.1`): a
    /// Folder only if documents were indexed under it.
    Maybe,
}

/// Classify a watcher event's path, from its name and whether it is there.
/// The engine writes every file through a `<name>.md.tmp-<ulid>` it renames
/// away (`write_atomic`), so a gone path holding `.tmp-` is never a Folder:
/// otherwise every save would be announced as one.
fn folder_event(rel: &str, is_dir: bool, exists: bool) -> FolderEvent {
    let under = rel.starts_with("Notes/") || rel.starts_with("Compositions/");
    let name = rel.rsplit('/').next().unwrap_or_default();
    if !under || name.starts_with('.') || name.contains(".tmp-") {
        return FolderEvent::No;
    }
    if is_dir {
        return FolderEvent::Folder;
    }
    if exists {
        return FolderEvent::No;
    }
    match std::path::Path::new(name)
        .extension()
        .and_then(|x| x.to_str())
    {
        None => FolderEvent::Folder,
        Some(ext) if ext == "md" || ext == "canvas" || ext == engine::border::EXT => {
            FolderEvent::No
        }
        Some(_) => FolderEvent::Maybe,
    }
}

/// Whether a vault-relative path is a picture Pairing carries (ADR 0020):
/// one directly in `Attachments/` (the Pairing transport's own rule), so a
/// picture put there outside the app wakes a Round (#306).
fn is_picture(rel: &str) -> bool {
    let Some(name) = rel
        .strip_prefix(engine::attachments::FOLDER)
        .and_then(|r| r.strip_prefix('/'))
    else {
        return false;
    };
    !name.contains('/') && !name.starts_with('.') && engine::attachments::is_supported(name)
}

/// What a path under `sync/` asks of the merge queue.
#[derive(Debug, PartialEq, Eq)]
enum SyncEvent {
    /// Nothing: this Device's own snapshot, or a file on its way in (a
    /// `.part` Pairing renames, a `.tmp-` the engine renames), whose rename
    /// raises its own event.
    Nothing,
    /// Another Device's snapshot arrived: merge that file only.
    Snapshot(engine::sync::Arrived),
    /// Something that names no snapshot (a Device's folder appeared or
    /// went): the full comparison with every snapshot.
    Full,
}

/// Classify a path relative to the Vault's `sync/` folder, for this Device
/// (`own`, its folder's name there).
fn sync_event(rel: &str, own: Option<&str>) -> SyncEvent {
    let mut parts = rel.split('/').filter(|s| !s.is_empty());
    let (device, name) = (parts.next(), parts.next());
    let is_own = device.is_some_and(|d| own.is_some_and(|o| o.eq_ignore_ascii_case(d)));
    if is_own {
        return SyncEvent::Nothing;
    }
    let (Some(device), Some(name), None) = (device, name, parts.next()) else {
        return SyncEvent::Full;
    };
    if name.ends_with(".part") || name.contains(".tmp-") {
        return SyncEvent::Nothing;
    }
    match engine::sync::Arrived::of_file(device, name) {
        Some(a) => SyncEvent::Snapshot(a),
        None => SyncEvent::Full,
    }
}

impl Watcher {
    pub fn start(app: AppHandle, root: PathBuf) -> Result<Watcher, String> {
        let folder = root.clone();
        Watcher::watch(&folder, move |paths, closed| {
            handle(&app, &root, closed, paths)
        })
    }

    /// Watch `root` and pass each batch of changes to `on_batch`, on a thread
    /// of its own, with whether the watcher has been closed since.
    fn watch(
        root: &Path,
        on_batch: impl Fn(Vec<PathBuf>, &AtomicBool) + Send + 'static,
    ) -> Result<Watcher, String> {
        let (tx, rx) = mpsc::channel::<PathBuf>();
        let mut watcher = Backend::new(
            move |res| forward(res, &tx),
            notify::Config::default().with_poll_interval(POLL_EVERY),
        )
        .map_err(|e| e.to_string())?;
        watcher
            .watch(root, RecursiveMode::Recursive)
            .map_err(|e| e.to_string())?;
        let closed = Arc::new(AtomicBool::new(false));
        let closed_for_thread = closed.clone();
        std::thread::Builder::new()
            .name("vault-watch".into())
            .spawn(move || {
                while let Some(paths) = next_batch(&rx, QUIET, MAX_WAIT) {
                    on_batch(paths, &closed_for_thread);
                }
            })
            .map_err(|e| e.to_string())?;
        Ok(Watcher {
            _watcher: watcher,
            closed,
        })
    }
}

/// The engine's own temporary file, `<name>.md.tmp-<ulid>`: renamed over the
/// file it is for, whose own event says what changed, or removed again.
fn is_temporary(path: &Path) -> bool {
    path.extension()
        .is_some_and(|x| x.to_string_lossy().starts_with("tmp-"))
}

/// Queue the paths of an event that can mean a change; drop every other one.
/// A write that failed is tried again on every batch while its change waits
/// (`handle`), so its temporary file must not start the next batch.
fn forward(res: notify::Result<notify::Event>, tx: &mpsc::Sender<PathBuf>) {
    let Ok(ev) = res else { return };
    if !is_change(&ev.kind) {
        return;
    }
    for p in ev.paths.into_iter().filter(|p| !is_temporary(p)) {
        let _ = tx.send(p);
    }
}

/// The next batch of changed paths, each once, in arrival order: everything
/// that arrives until the folder is quiet for `quiet`, at most `max_wait`.
/// `None` once the watcher is gone, whatever was still waiting: opening a
/// Vault scans it.
fn next_batch(
    rx: &mpsc::Receiver<PathBuf>,
    quiet: Duration,
    max_wait: Duration,
) -> Option<Vec<PathBuf>> {
    let first = rx.recv().ok()?;
    let started = Instant::now();
    let mut seen = HashSet::from([first.clone()]);
    let mut paths = vec![first];
    loop {
        let left = max_wait.saturating_sub(started.elapsed());
        match rx.recv_timeout(quiet.min(left)) {
            Ok(p) => {
                if seen.insert(p.clone()) {
                    paths.push(p);
                }
            }
            Err(mpsc::RecvTimeoutError::Timeout) => return Some(paths),
            Err(mpsc::RecvTimeoutError::Disconnected) => return None,
        }
    }
}

/// The Vault behind the lock, held, or `None` if its watcher has been
/// closed. The mark is read once the Vault is held, at each step: a Vault is
/// replaced only after its watcher is dropped, so a batch that waited for the
/// lock sees the mark before it can reach the next Vault.
fn unless_closed<'a, T>(held: &'a mut Option<T>, closed: &AtomicBool) -> Option<&'a mut T> {
    if closed.load(Ordering::SeqCst) {
        return None;
    }
    held.as_mut()
}

/// What a batch found, to announce and to hand the merge queue.
#[derive(Default)]
struct Found {
    changed: Vec<engine::index::DocSummary>,
    removed: Vec<String>,
    boards: Vec<String>,
    folders: Vec<String>,
    /// Other Devices' snapshots that arrived.
    arrived: Vec<engine::sync::Arrived>,
    /// Something in `sync/` that names no snapshot.
    full: bool,
    /// A Border or a picture changed here: Pairing carries it in a Round.
    for_pairing: bool,
}

/// Re-index what changed, in the short steps merges take ([`MERGE_STEP`]),
/// so typing, opening and searching get the Vault between two; then hand
/// arrived snapshots to the merge queue and tell the UI, changed documents
/// through the same once-a-second announcer as merges.
fn handle(app: &AppHandle, root: &Path, closed: &AtomicBool, paths: Vec<PathBuf>) {
    let state = app.state::<AppState>();
    let mut found = Found::default();
    let mut pages_wait = false;
    let mut changes_waiting = false;
    let _ = each_in_steps(
        &state.vault,
        paths,
        MERGE_STEP,
        |held| unless_closed(held, closed),
        |vault, p| take_in(vault, root, &p, &mut found),
        // A merged document's file: the pages it cites wait for the round's
        // end, as the merge's own do.
        |vault| {
            pages_wait |= vault.has_pending_pages();
            changes_waiting |= vault.changes_waiting();
        },
    );
    // Snapshots arrived (folder sync, or Pairing's own arrivals on desktop):
    // the merge queue merges those files, in steps, and a file Pairing
    // already handed it only once. Only an event that names no snapshot
    // asks for the full comparison with every snapshot.
    if !found.arrived.is_empty() {
        state.merges.push(found.arrived);
    }
    // A change that waited for one of these files may land now (the user
    // mended or moved it): the full comparison meets it again.
    if found.full || changes_waiting {
        state.merges.push_full();
    }
    if pages_wait {
        state.merges.pages_wait();
    }
    // An outside edit taken in was published: it goes to the paired Devices
    // at once, and a Border or a picture wakes a Round (#306).
    crate::pairing::after_outside_change(&state, found.for_pairing);
    crate::announce_changed(app, found.changed);
    if !found.removed.is_empty() || !found.boards.is_empty() || !found.folders.is_empty() {
        let _ = app.emit(
            "vault:changed",
            ChangedPayload {
                changed: vec![],
                removed: found.removed,
                boards: found.boards,
                folders: found.folders,
            },
        );
    }
}

/// Take in one changed path.
fn take_in(vault: &mut Vault, root: &Path, p: &Path, found: &mut Found) {
    let rel = match p.strip_prefix(root) {
        Ok(r) => r.to_string_lossy().replace('\\', "/"),
        Err(_) => return,
    };
    // iCloud evicted something, or is bringing it back: ask
    // for it. The real file's own event follows on arrival.
    if engine::cloud::is_placeholder(p) {
        if p.is_file() {
            if let Some(orig) = engine::cloud::original_of(p) {
                crate::icloud::download(&[orig]);
            }
        }
        return;
    }
    if let Some(in_sync) = rel.strip_prefix(&format!("{HIDDEN_DIR}/sync/")) {
        match sync_event(in_sync, vault.device_id()) {
            SyncEvent::Nothing => {}
            SyncEvent::Snapshot(a) => found.arrived.push(a),
            SyncEvent::Full => found.full = true,
        }
        return;
    }
    // A Folder made, renamed or removed in Finder or Obsidian:
    // its own event is often all there is, so the documents
    // under it are found again, each keeping its id.
    let kind = folder_event(&rel, p.is_dir(), p.exists());
    if kind != FolderEvent::No {
        if rel.split('/').any(|seg| seg.starts_with('.')) || engine::vault_path::is_link(p) {
            return;
        }
        let mut forgot = false;
        if let Ok((c, r)) = vault.folder_changed(&rel) {
            forgot = !r.is_empty();
            found.changed.extend(c);
            found.removed.extend(r);
        }
        if kind == FolderEvent::Folder || forgot {
            found.folders.push(rel);
        }
        return;
    }
    let ext = p.extension().and_then(|x| x.to_str()).unwrap_or_default();
    // A region's Border edited, arrived or removed (ADR 0023):
    // the Places inside it are recomputed, and the regions
    // whose containment changed are announced.
    if ext == engine::border::EXT {
        if engine::border::is_synced(&rel) {
            found.for_pairing = true;
            if let Ok(regions) = vault.border_file_changed() {
                found.changed.extend(regions);
            }
        }
        return;
    }
    if is_picture(&rel) {
        found.for_pairing = true;
        return;
    }
    if ext != "md" && ext != "canvas" {
        return;
    }
    if rel.starts_with(HIDDEN_DIR) || rel.split('/').any(|seg| seg.starts_with('.')) {
        return;
    }
    // A Board edited in Obsidian (ADR 0009): folded in node by
    // node, and announced only when it really changed, so this
    // app's own Board saves do not echo back. A deleted canvas
    // is left to the CRDT, which still holds the Board.
    if ext == "canvas" {
        if p.is_file() {
            if let Ok(Some(comp)) = vault.fold_board_file(&rel) {
                found.boards.push(comp.id);
            }
        }
        return;
    }
    // `is_file` follows a link; the engine refuses one, and
    // leaving it out here keeps it from looking vanished.
    if engine::vault_path::is_link(p) {
        return;
    }
    if p.is_file() {
        // A file the index already holds as it is (a merge's or a save's
        // own write) is not indexed again, but still announced: a save
        // emits nothing itself.
        if let Ok(Some(d)) = vault.file_changed(&rel) {
            found.changed.push(d);
        }
    } else if vault.vanished(&rel).unwrap_or(false) {
        // Only a file that is really gone; an evicted one
        // stays listed (engine::cloud).
        found.removed.push(rel);
    }
}

#[cfg(test)]
mod tests {
    use super::{
        folder_event, forward, is_change, is_picture, next_batch, sync_event, unless_closed,
        FolderEvent, SyncEvent, Watcher,
    };
    use engine::sync::Arrived;
    use engine::turns::FairLock;
    use notify::event::{AccessKind, AccessMode, CreateKind, ModifyKind, RemoveKind};
    use notify::{Event, EventKind};
    use std::path::PathBuf;
    use std::sync::atomic::AtomicBool;
    use std::sync::{mpsc, Arc};
    use std::time::{Duration, Instant};

    const SHORT: Duration = Duration::from_millis(50);
    const LONG: Duration = Duration::from_secs(20);

    #[test]
    fn reading_a_file_is_not_a_change() {
        // What the handler's own reads raise on Linux and Android.
        for kind in [
            AccessKind::Open(AccessMode::Any),
            AccessKind::Close(AccessMode::Read),
            AccessKind::Read,
            AccessKind::Any,
        ] {
            assert!(!is_change(&EventKind::Access(kind)), "{kind:?}");
        }
        assert!(is_change(&EventKind::Access(AccessKind::Close(
            AccessMode::Write
        ))));
        assert!(is_change(&EventKind::Create(CreateKind::File)));
        assert!(is_change(&EventKind::Modify(ModifyKind::Any)));
        assert!(is_change(&EventKind::Remove(RemoveKind::File)));
    }

    /// #306: a picture put in `Attachments/` outside the app wakes a Round,
    /// as Pairing carries it; nothing else there does.
    #[test]
    fn a_picture_in_attachments_is_one_pairing_carries() {
        assert!(is_picture("Attachments/Map of Paul.jpg"));
        assert!(is_picture("Attachments/cover.PNG"));
        assert!(!is_picture("Attachments/notes.txt"));
        assert!(!is_picture("Attachments/.hidden.png"));
        assert!(!is_picture("Attachments/sub/inside.png"));
        assert!(!is_picture("Notes/inline.png"));
    }

    #[test]
    fn a_batch_holds_each_path_once_in_arrival_order() {
        let (tx, rx) = mpsc::channel();
        for p in ["a.md", "b.md", "a.md"] {
            tx.send(PathBuf::from(p)).unwrap();
        }
        assert_eq!(
            next_batch(&rx, SHORT, LONG),
            Some(vec![PathBuf::from("a.md"), PathBuf::from("b.md")])
        );
    }

    #[test]
    fn a_closed_watcher_hands_over_nothing() {
        let (tx, rx) = mpsc::channel();
        tx.send(PathBuf::from("a.md")).unwrap();
        drop(tx);
        assert_eq!(next_batch(&rx, SHORT, LONG), None);
    }

    #[test]
    fn a_batch_waiting_for_the_vault_never_reaches_the_next_one() {
        let dir = std::env::temp_dir().join(format!("synesis-watch-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let vault = Arc::new(FairLock::new(Some("first")));
        let for_batch = vault.clone();
        let (started_tx, started) = mpsc::channel();
        let (got_tx, got) = mpsc::channel();
        // Like `handle`, with a name in place of the Vault.
        let watcher = Watcher::watch(&dir, move |_, closed: &AtomicBool| {
            let _ = started_tx.send(());
            let mut held = for_batch.lock().unwrap();
            let _ = got_tx.send(unless_closed(&mut *held, closed).copied());
        })
        .unwrap();

        let mut held = vault.lock().unwrap();
        std::fs::write(dir.join("a.md"), "text").unwrap();
        started.recv_timeout(LONG).unwrap();
        // Let the batch get as far as waiting for the Vault.
        std::thread::sleep(SHORT);
        // As `do_open_vault` does: close the watcher, then swap the Vault.
        drop(watcher);
        *held = Some("next");
        drop(held);
        assert_eq!(got.recv_timeout(LONG), Ok(None));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_batch_gets_the_vault_while_its_watcher_is_open() {
        let vault = FairLock::new(Some("first"));
        let mut held = vault.lock().unwrap();
        let got = unless_closed(&mut *held, &AtomicBool::new(false)).copied();
        assert_eq!(got, Some("first"));
    }

    #[test]
    fn a_batch_ends_once_the_folder_is_quiet() {
        let (tx, rx) = mpsc::channel();
        tx.send(PathBuf::from("a.md")).unwrap();
        let started = Instant::now();
        assert_eq!(
            next_batch(&rx, SHORT, LONG),
            Some(vec![PathBuf::from("a.md")])
        );
        let took = started.elapsed();
        assert!(took >= SHORT && took < LONG / 2, "{took:?}");
        // Still open: the batch did not end because the watcher went.
        drop(tx);
    }

    #[test]
    fn a_batch_is_cut_off_while_changes_keep_arriving() {
        let (tx, rx) = mpsc::channel();
        let sender = std::thread::spawn(move || {
            // Never quiet; ends when the receiver goes, or well after the cut.
            let started = Instant::now();
            for n in 0.. {
                let sent = tx.send(PathBuf::from(format!("{n}.md")));
                if sent.is_err() || started.elapsed() > LONG {
                    break;
                }
                std::thread::sleep(Duration::from_millis(5));
            }
        });
        let started = Instant::now();
        let batch = next_batch(&rx, LONG, Duration::from_millis(300)).unwrap();
        let took = started.elapsed();
        assert!(batch.len() > 1, "{batch:?}");
        assert!(took < LONG / 2, "{took:?}");
        drop(rx);
        sender.join().unwrap();
    }

    /// A write that fails is tried again when files change: the engine's own
    /// temporary file must not count as one, or each try would start the next.
    #[test]
    fn the_engines_temporary_files_are_not_queued() {
        let (tx, rx) = mpsc::channel();
        let tmp = PathBuf::from("Notes/a.md.tmp-01MAN36TBKW42253SYMKMPF2GJ");
        // The user's own file, whatever its name.
        let note = PathBuf::from("Notes/plan.tmp-1.md");
        for paths in [
            vec![tmp.clone()],
            vec![tmp, "Notes/a.md".into()],
            vec![note.clone()],
        ] {
            let mut event = Event::new(EventKind::Modify(ModifyKind::Any));
            event.paths = paths;
            forward(Ok(event), &tx);
        }
        drop(tx);
        assert_eq!(
            rx.iter().collect::<Vec<_>>(),
            vec![PathBuf::from("Notes/a.md"), note]
        );
    }

    #[test]
    fn only_changes_are_queued() {
        let (tx, rx) = mpsc::channel();
        let event = |kind| Ok(Event::new(kind).add_path(PathBuf::from("a.md")));
        forward(
            event(EventKind::Access(AccessKind::Open(AccessMode::Any))),
            &tx,
        );
        assert!(rx.try_recv().is_err());
        forward(event(EventKind::Modify(ModifyKind::Any)), &tx);
        assert_eq!(rx.try_recv(), Ok(PathBuf::from("a.md")));
    }

    #[test]
    fn a_save_is_not_a_folder_event() {
        // `write_atomic`'s temporary file, gone by the time the event lands.
        assert_eq!(
            folder_event("Notes/week 2.md.tmp-01JABC", false, false),
            FolderEvent::No
        );
        assert_eq!(
            folder_event("Notes/week 2.md", false, false),
            FolderEvent::No
        );
        assert_eq!(
            folder_event("Notes/week 2.md", false, true),
            FolderEvent::No
        );
        assert_eq!(
            folder_event("Compositions/talk.canvas", false, false),
            FolderEvent::No
        );
    }

    #[test]
    fn folders_made_or_gone_are_folder_events() {
        assert_eq!(
            folder_event("Notes/Sermons", true, true),
            FolderEvent::Folder
        );
        assert_eq!(
            folder_event("Notes/Sermons", false, false),
            FolderEvent::Folder
        );
        assert_eq!(
            folder_event("Notes/Acts 2.1", true, true),
            FolderEvent::Folder
        );
        assert_eq!(
            folder_event("Notes/Acts 2.1", false, false),
            FolderEvent::Maybe
        );
    }

    #[test]
    fn only_notes_and_compositions_have_folders() {
        assert_eq!(folder_event("Sources/Books", true, true), FolderEvent::No);
        assert_eq!(folder_event("Notes/.hidden", true, true), FolderEvent::No);
        assert_eq!(folder_event("Notes", true, true), FolderEvent::No);
    }

    const OWN: &str = "01OWNDEVICE0000000000000000";
    const OTHER: &str = "01OTHERDEVICE00000000000000";

    #[test]
    fn a_snapshot_from_another_device_is_merged_alone() {
        assert_eq!(
            sync_event(&format!("{OTHER}/01DOC.loro"), Some(OWN)),
            SyncEvent::Snapshot(Arrived::new(OTHER, "01DOC"))
        );
    }

    #[test]
    fn this_devices_own_snapshots_and_files_on_their_way_ask_nothing() {
        for rel in [
            format!("{OWN}/01DOC.loro"),
            OWN.to_lowercase() + "/01DOC.loro",
            OWN.to_string(),
            format!("{OTHER}/01DOC.loro.part"),
            format!("{OTHER}/01DOC.tmp-01JABC"),
        ] {
            assert_eq!(sync_event(&rel, Some(OWN)), SyncEvent::Nothing, "{rel}");
        }
    }

    #[test]
    fn only_what_names_no_snapshot_asks_for_the_full_comparison() {
        for rel in [
            OTHER.to_string(),
            format!("{OTHER}/notes.txt"),
            format!("{OTHER}/deep/01DOC.loro"),
            "roster.json".to_string(),
        ] {
            assert_eq!(sync_event(&rel, Some(OWN)), SyncEvent::Full, "{rel}");
        }
        // Not knowing its own folder, a Device cannot skip it.
        assert_eq!(
            sync_event(&format!("{OWN}/01DOC.loro"), None),
            SyncEvent::Snapshot(Arrived::new(OWN, "01DOC"))
        );
    }
}
