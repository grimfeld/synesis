//! Tauri shell: exposes the engine through a small, document-shaped command set
//! (ADR 0004), keeps the vault open in app state, watches the folder for
//! external edits and forwards changes to the UI as events.

use engine::announce::Announcer;
use engine::api::{
    self, BookMeta, DetectedRange, DocumentPayload, LinkResult, MentionRef, NameEntry,
};
use engine::canvas::Canvas;
use engine::dashboard::Dashboard;
use engine::document::DocType;
use engine::index::{DocSummary, GraphLevel, Linkable};
use engine::merge_queue::MergeQueue;
use engine::place_duplicates::{self, PlacePair};
use engine::place_kinds::{self, CustomKind};
use engine::place_links::{LinkedPlace, PlaceLinkResult, PlacePick, PlaceUndoResult};
use engine::properties::{PropertySchema, PropertyType};
use engine::query::{Answer, Query};
use engine::scripture::Lang;
use engine::skin::{self, Appearance, Skin};
use engine::sync::{HistoryPoint, Version};
use engine::turns::FairLock;
use engine::vault::{FillResult, KindSuggestion};
use engine::vault::{MergeChoices, MergeOutcome, MergePreview, MergeUndo, MergeUndone};
use engine::vault::{VaultInfo, HIDDEN_DIR};
use engine::Vault;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};

#[cfg(debug_assertions)]
mod devbridge;
mod icloud;
// The app menu is macOS's alone; its test runs everywhere.
#[cfg(any(target_os = "macos", test))]
mod menu;
mod pairing;
mod remote;
mod storage;
mod system_bars;
mod watch;
mod windows;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct Settings {
    pub vault_path: Option<String>,
    #[serde(default)]
    pub lang: Lang,
    #[serde(default)]
    pub recent: Vec<String>,
    /// The Vaults this Device holds (ADR 0014): what they are, what to call
    /// them, and where they sit here. Added when one is made or joined and
    /// removed deliberately — unlike `recent`, which is a history and can push
    /// a Vault you own off the end when you open others.
    #[serde(default)]
    pub vaults: Vec<KnownVault>,
    #[serde(default)]
    pub graph_level: Option<GraphLevel>,
    /// How this Device keeps the vault folder in sync: "icloud", "syncthing", "provider", "none".
    #[serde(default)]
    pub sync_method: Option<String>,
    /// Custom Iroh relay URL for Pairing; None = Iroh's public relays.
    #[serde(default)]
    pub relay_url: Option<String>,
    /// Desktop: keep syncing from the tray when the window is closed.
    #[serde(default = "default_true")]
    pub background_sync: bool,
    /// Desktop: look for a new release quietly when the app starts.
    #[serde(default = "default_true")]
    pub check_updates: bool,
    /// Timeline: Subject types hidden from the Lanes (PLAN §16).
    #[serde(default)]
    pub timeline_hidden_types: Vec<String>,
    /// Timeline: draw only the Lanes the current zoom covers.
    #[serde(default = "default_true")]
    pub timeline_in_view: bool,
    /// Timeline: draw every Event's line through the rows, not only the one
    /// pointed at or picked (spec #384). Off until chosen; it replaces
    /// `timeline_event_lines`, which could not tell a choice from its default
    /// (on) and is no longer read.
    #[serde(default)]
    pub timeline_all_event_lines: bool,
    /// Timeline: the Subjects whose Lane is hidden, by document id, for each
    /// Vault id (PLAN §16.5). Ids, so a renamed Subject stays hidden.
    #[serde(default)]
    pub timeline_hidden_lanes: api::HiddenLanes,
    /// Timeline: the hint on how to zoom, shown at the first plain wheel on
    /// this Device, was seen. Missing means not seen.
    #[serde(default)]
    pub timeline_wheel_hint_seen: bool,
    /// Timeline: the kinds whose section is folded to its title (spec #384).
    /// Missing means none folded.
    #[serde(default)]
    pub timeline_folded_sections: Vec<String>,
    /// Map: Book numbers a Place must be mentioned in (PLAN §19.13).
    #[serde(default)]
    pub map_books: Vec<u8>,
    /// Map: hide Places nothing mentions.
    #[serde(default)]
    pub map_mentioned_only: bool,
    /// Map: what a pin's colour answers, "kind", "tag", "book" or "none"
    /// (PLAN §27.5). None until chosen, which the UI reads as "kind".
    #[serde(default)]
    pub map_color_by: Option<String>,
    /// Map: how the Map is drawn, Atlas (the default) or Topographic (ADR 0030).
    #[serde(default, deserialize_with = "api::map_type_or_atlas")]
    pub map_type: api::MapType,
    /// Map: what distances are counted in, kilometres (the default) or miles (spec #544).
    #[serde(default, deserialize_with = "api::distance_unit_or_kilometres")]
    pub distance_unit: api::DistanceUnit,
    /// Which side of the Vault's Skin this Device shows (PLAN §24.5).
    #[serde(default)]
    pub appearance_mode: AppearanceMode,
    /// This Device's Text scale, 1 = the Skin's own sizes (PLAN §24.5).
    #[serde(default = "default_text_scale")]
    pub text_scale: f64,
}

impl Settings {
    /// Every field that holds a Vault path: the open one, the recent ones and
    /// the Known Vaults'. Whatever moves a Vault walks these.
    pub fn vault_paths_mut(&mut self) -> impl Iterator<Item = &mut String> {
        self.vault_path
            .iter_mut()
            .chain(self.recent.iter_mut())
            .chain(self.vaults.iter_mut().map(|v| &mut v.path))
    }
}

fn default_true() -> bool {
    true
}

fn default_text_scale() -> f64 {
    1.0
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum AppearanceMode {
    Light,
    Dark,
    #[default]
    System,
}

/// A Vault this Device holds (ADR 0014).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct KnownVault {
    pub id: String,
    pub name: String,
    pub path: String,
}

pub struct AppState {
    /// The open Vault. A fair lock (`engine::turns`), so a command waiting
    /// for it gets it between two merge steps.
    vault: FairLock<Option<Vault>>,
    /// The one merge queue (`engine::merge_queue`): Pairing, the watcher and
    /// the iCloud arrival check hand it what arrived; `merge_worker` merges.
    merges: MergeQueue,
    /// What merges and the watcher change, announced at most once a second,
    /// the documents open in a Window at once (`engine::announce`).
    announcer: Mutex<Announcer<DocSummary>>,
    settings: Mutex<Settings>,
    settings_path: PathBuf,
    watcher: Mutex<Option<watch::Watcher>>,
    p2p: Mutex<Option<std::sync::Arc<engine::p2p::Node>>>,
    quitting: std::sync::atomic::AtomicBool,
}

type CmdResult<T> = Result<T, String>;

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

impl AppState {
    fn with_vault<T>(&self, f: impl FnOnce(&Vault) -> engine::Result<T>) -> CmdResult<T> {
        let guard = self.vault.lock().map_err(err)?;
        let v = guard.as_ref().ok_or("no vault open")?;
        f(v).map_err(err)
    }
    fn with_vault_mut<T>(&self, f: impl FnOnce(&mut Vault) -> engine::Result<T>) -> CmdResult<T> {
        let mut guard = self.vault.lock().map_err(err)?;
        let v = guard.as_mut().ok_or("no vault open")?;
        f(v).map_err(err)
    }
    /// Written to a temporary file and renamed over the old one (#66), so a
    /// crash or a full disk leaves the old settings, never a torn file that
    /// would forget every Known Vault.
    fn save_settings(&self) -> CmdResult<()> {
        let s = self.settings.lock().map_err(err)?;
        let json = serde_json::to_string_pretty(&*s).map_err(err)?;
        write_replacing(&self.settings_path, json.as_bytes()).map_err(err)
    }
}

/// The one merge worker: batch after batch from `AppState::merges`, merged in
/// short steps, each step's documents announced as `vault:changed` through
/// `announce_changed`. Runs for the life of the app; a batch of a Vault that
/// was closed meanwhile stops at its next step.
fn start_merge_worker(app: AppHandle) {
    let worker = {
        let app = app.clone();
        move || {
            let state = app.state::<AppState>();
            state.merges.run(
                &state.vault,
                |v| v.as_mut(),
                |_, changed| announce_changed(&app, changed),
            );
        }
    };
    std::thread::Builder::new()
        .name("vault-merge".into())
        .spawn(worker)
        .expect("the merge worker starts");
    std::thread::Builder::new()
        .name("vault-announce".into())
        .spawn(move || loop {
            // What waits goes out once due, whether or not a merge step follows.
            let state = app.state::<AppState>();
            let wait = match state.announcer.lock() {
                Ok(a) => a.next_due(),
                Err(_) => return,
            }
            .map_or(ANNOUNCE_IDLE, |due| {
                due.saturating_duration_since(Instant::now())
            });
            std::thread::sleep(wait.min(ANNOUNCE_IDLE));
            let due = match state.announcer.lock() {
                Ok(mut a) => a.due(Instant::now()),
                Err(_) => return,
            };
            announce_merged(&app, due);
        })
        .expect("the merge announcer starts");
}

/// Documents a merge step or the watcher changed: those open in a Window
/// are announced at once, the rest at most once a second (the announcer
/// thread sends what waits once it is due).
pub(crate) fn announce_changed(app: &AppHandle, changed: Vec<DocSummary>) {
    let state = app.state::<AppState>();
    let now = match state.announcer.lock() {
        Ok(mut a) => a.changed(changed, |id| windows::is_open(app, id), Instant::now()),
        Err(_) => return,
    };
    announce_merged(app, now);
}

/// How long the announcer sleeps when nothing waits.
const ANNOUNCE_IDLE: Duration = Duration::from_millis(200);

/// Tell the interface the documents a merge changed.
fn announce_merged(app: &AppHandle, changed: Vec<DocSummary>) {
    if !changed.is_empty() {
        let _ = app.emit(
            "vault:changed",
            watch::ChangedPayload {
                changed,
                removed: vec![],
                boards: vec![],
                dashboards: vec![],
                folders: vec![],
            },
        );
    }
}

// ---- commands ---------------------------------------------------------------

#[tauri::command]
fn get_settings(state: State<AppState>) -> CmdResult<Settings> {
    Ok(state.settings.lock().map_err(err)?.clone())
}

#[tauri::command]
fn set_language(state: State<AppState>, lang: Lang) -> CmdResult<()> {
    state.settings.lock().map_err(err)?.lang = lang;
    if let Some(v) = state.vault.lock().map_err(err)?.as_mut() {
        v.set_lang(lang);
    }
    state.save_settings()
}

/// Appearance mode and Text scale: this Device's, not the Vault's (ADR 0017).
#[tauri::command]
fn set_device_appearance(
    state: State<AppState>,
    mode: AppearanceMode,
    text_scale: f64,
) -> CmdResult<()> {
    {
        let mut s = state.settings.lock().map_err(err)?;
        s.appearance_mode = mode;
        s.text_scale = text_scale.clamp(0.75, 2.0);
    }
    state.save_settings()
}

#[tauri::command]
fn set_graph_level(state: State<AppState>, level: GraphLevel) -> CmdResult<()> {
    state.settings.lock().map_err(err)?.graph_level = Some(level);
    state.save_settings()
}

/// The Timeline filters that outlive a session (PLAN §16.5): the Tag, Property
/// and search filters stay in memory, since a Tag renamed in the Vault would
/// otherwise hide every Lane with nothing on screen to say why.
#[tauri::command]
fn set_timeline_filters(
    state: State<AppState>,
    hidden_types: Vec<String>,
    in_view: bool,
    event_lines: bool,
) -> CmdResult<()> {
    {
        let mut st = state.settings.lock().map_err(err)?;
        st.timeline_hidden_types = hidden_types;
        st.timeline_in_view = in_view;
        st.timeline_all_event_lines = event_lines;
    }
    state.save_settings()
}

/// One Vault's hidden Timeline Lanes (PLAN §16.5). A command of its own rather
/// than more `set_timeline_filters` arguments: the list belongs to a Vault, not
/// to the Device, and changes alone, one Lane at a time.
#[tauri::command]
fn set_timeline_hidden_lanes(
    state: State<AppState>,
    vault_id: String,
    ids: Vec<String>,
) -> CmdResult<()> {
    api::set_hidden_lanes(
        &mut state.settings.lock().map_err(err)?.timeline_hidden_lanes,
        &vault_id,
        ids,
    );
    state.save_settings()
}

/// Whether the Timeline's hint on how to zoom was seen on this Device (#382).
/// The app only ever sets it; a spec puts it back to show the hint again.
#[tauri::command]
fn set_timeline_wheel_hint_seen(state: State<AppState>, seen: bool) -> CmdResult<()> {
    state.settings.lock().map_err(err)?.timeline_wheel_hint_seen = seen;
    state.save_settings()
}

/// The Timeline's folded sections on this Device (spec #384), by kind: the
/// whole list, replaced at each fold or unfold.
#[tauri::command]
fn set_timeline_folded_sections(state: State<AppState>, kinds: Vec<String>) -> CmdResult<()> {
    state.settings.lock().map_err(err)?.timeline_folded_sections = kinds;
    state.save_settings()
}

/// The Map filters that persist (PLAN §19.13). Tag chips and the search stay
/// session-only: a Tag renamed in the Vault would otherwise silently hide
/// everything with no way to see why.
#[tauri::command]
fn set_map_filters(
    state: State<AppState>,
    books: Vec<u8>,
    mentioned_only: bool,
    color_by: Option<String>,
) -> CmdResult<()> {
    {
        let mut st = state.settings.lock().map_err(err)?;
        st.map_books = books;
        st.map_mentioned_only = mentioned_only;
        st.map_color_by = color_by;
    }
    state.save_settings()
}

/// The Map's map type on this Device (ADR 0030); the app applies it at once.
#[tauri::command]
fn set_map_type(state: State<AppState>, map_type: api::MapType) -> CmdResult<()> {
    state.settings.lock().map_err(err)?.map_type = map_type;
    state.save_settings()
}

/// What the Map counts distances in on this Device (spec #544).
#[tauri::command]
fn set_distance_unit(state: State<AppState>, unit: api::DistanceUnit) -> CmdResult<()> {
    state.settings.lock().map_err(err)?.distance_unit = unit;
    state.save_settings()
}

/// Open (or create) the vault folder at `path`, or the last one from settings.
pub(crate) fn do_open_vault(
    app: AppHandle,
    state: &AppState,
    path: Option<String>,
) -> CmdResult<VaultInfo> {
    let lang = state.settings.lock().map_err(err)?.lang;
    let path = match path.or_else(|| {
        state
            .settings
            .lock()
            .ok()
            .and_then(|s| s.vault_path.clone())
    }) {
        Some(p) => p,
        None => return Err("no vault path".into()),
    };
    let root = PathBuf::from(&path);
    // Stop watching the previous vault before touching files.
    *state.watcher.lock().map_err(err)? = None;
    // A Vault in iCloud may have been evicted, its identity file included.
    icloud::prepare(&root);
    api::prepare_vault_folder(&root).map_err(err)?;
    let data_dir = app.path().app_data_dir().map_err(err)?;
    let vault = Vault::open(&root, &data_dir, lang).map_err(err)?;
    let info = vault.info().map_err(err)?;
    // A batch belongs to its Vault: what waits for the last one is dropped.
    state.merges.clear();
    *state.vault.lock().map_err(err)? = Some(vault);
    windows::vault_changed(&app);
    {
        let mut s = state.settings.lock().map_err(err)?;
        s.vault_path = Some(path.clone());
        s.recent.retain(|p| p != &path);
        s.recent.insert(0, path.clone());
        s.recent.truncate(8);
        // Remember the Vault itself, not just that this path was opened. Keyed
        // by id, so moving a Vault updates its entry rather than adding one.
        let known = KnownVault {
            id: info.meta.id.clone(),
            name: info.meta.name.clone(),
            path: path.clone(),
        };
        match s.vaults.iter_mut().find(|v| v.id == known.id) {
            Some(v) => *v = known,
            None => s.vaults.push(known),
        }
    }
    state.save_settings()?;
    *state.watcher.lock().map_err(err)? = watch::Watcher::start(app.clone(), root).ok();
    app.emit("vault:opened", &info).ok();
    Ok(info)
}

#[tauri::command]
fn open_vault(
    app: AppHandle,
    state: State<AppState>,
    path: Option<String>,
) -> CmdResult<VaultInfo> {
    tauri::async_runtime::block_on(pairing::stop(&state));
    let info = do_open_vault(app.clone(), &state, path)?;
    pairing::autostart(app);
    Ok(info)
}

#[tauri::command]
fn set_sync_method(state: State<AppState>, method: Option<String>) -> CmdResult<()> {
    state.settings.lock().map_err(err)?.sync_method = method;
    state.save_settings()
}

/// Devices that have published into the open vault's sync folder.
#[tauri::command]
fn sync_status(state: State<AppState>) -> CmdResult<Vec<engine::sync::DeviceInfo>> {
    state.with_vault(|v| Ok(v.devices()))
}

#[derive(Serialize)]
pub struct SyncLocation {
    /// "icloud", "syncthing", "onedrive", "gdrive", "dropbox".
    pub method: String,
    /// The folder the sync tool keeps in sync, when it exists on this Device.
    pub root: String,
    pub exists: bool,
    /// Where the wizard proposes to create the vault.
    pub suggested: String,
    /// Vaults sit directly in `root`, each named after itself, rather than in
    /// a `Synesis` folder of their own: true of Synesis's iCloud container,
    /// which iCloud Drive already shows as "Synesis".
    pub holds_vaults: bool,
}

#[derive(Serialize)]
pub struct SyncLocations {
    pub platform: String,
    /// Where new vaults go by default: `<Documents>/Synesis` everywhere, which
    /// on Android is the shared folder the Files app browses when the user has
    /// granted all-files access, and the app's private storage when they have
    /// not (ADR 0015).
    pub home: String,
    /// Desktop only: mobile has no folder picker, and the app chooses the path.
    pub can_pick_folder: bool,
    /// Mobile: the path is derived from the Vault's name, never typed.
    pub app_decides_path: bool,
    /// Whether this Device may write where the user can find the Vault.
    pub storage: storage::StorageAccess,
    pub locations: Vec<SyncLocation>,
    /// Vaults already present in those folders (synced from another Device).
    pub found: Vec<engine::sync::FoundVault>,
}

/// An empty path is "nowhere", not the current directory.
fn is_folder(p: &Path) -> bool {
    !p.as_os_str().is_empty() && p.is_dir()
}

/// Where the free sync tools keep their folders on this Device, and any vault already in them.
#[tauri::command]
fn sync_locations(app: AppHandle, state: State<AppState>) -> CmdResult<SyncLocations> {
    let platform = std::env::consts::OS.to_string();
    let mobile = matches!(platform.as_str(), "android" | "ios");
    // Where new Vaults go. Desktop still scans the sync tools' folders below
    // and may propose one of those instead (PLAN §21.3).
    let vaults_home = storage::vaults_parent(&app)?;
    // The sync tools keep their folders under the real home, which on mobile
    // is not a place the app can look.
    let home = if mobile {
        vaults_home.clone()
    } else {
        app.path().home_dir().map_err(err)?
    };
    let env_dir = |k: &str| std::env::var(k).ok().map(PathBuf::from);
    // (method, folder, whether Vaults sit directly in it)
    let mut candidates: Vec<(&str, PathBuf, bool)> = Vec::new();
    // Synesis's own iCloud container comes first wherever it can exist: it is
    // the one folder an iPhone shares with a Mac (PLAN §14, amended).
    let container = icloud::container(&home);
    match platform.as_str() {
        "windows" => {
            if let Some(c) = container {
                candidates.push(("icloud", c, true));
            }
            candidates.push(("icloud", home.join("iCloudDrive"), false));
            candidates.push((
                "onedrive",
                env_dir("OneDrive").unwrap_or_else(|| home.join("OneDrive")),
                false,
            ));
            candidates.push(("gdrive", home.join("My Drive"), false));
            candidates.push(("gdrive", PathBuf::from("G:\\My Drive"), false));
            candidates.push(("dropbox", home.join("Dropbox"), false));
            candidates.push(("syncthing", home.join("Sync"), false));
        }
        "macos" => {
            if let Some(c) = container {
                candidates.push(("icloud", c, true));
            }
            candidates.push((
                "icloud",
                home.join("Library/Mobile Documents/com~apple~CloudDocs"),
                false,
            ));
            let cloud = home.join("Library/CloudStorage");
            if let Ok(entries) = std::fs::read_dir(&cloud) {
                for e in entries.flatten() {
                    let n = e.file_name().to_string_lossy().to_string();
                    let m = if n.starts_with("OneDrive") {
                        "onedrive"
                    } else if n.starts_with("GoogleDrive") {
                        "gdrive"
                    } else if n.starts_with("Dropbox") {
                        "dropbox"
                    } else {
                        continue;
                    };
                    candidates.push((m, e.path(), false));
                }
            }
            candidates.push(("dropbox", home.join("Dropbox"), false));
            candidates.push(("syncthing", home.join("Sync"), false));
        }
        "android" => {
            candidates.push((
                "syncthing",
                PathBuf::from("/storage/emulated/0/Sync"),
                false,
            ));
        }
        "ios" => {
            // The ubiquity container, or an empty path that does not exist
            // when iCloud is unavailable: the wizard says so and the Vault
            // stays on this iPhone.
            candidates.push(("icloud", container.unwrap_or_default(), true));
        }
        _ => {
            candidates.push(("syncthing", home.join("Sync"), false));
            candidates.push(("dropbox", home.join("Dropbox"), false));
            candidates.push(("onedrive", home.join("OneDrive"), false));
            candidates.push(("gdrive", home.join("GoogleDrive"), false));
        }
    }
    let self_id = state
        .with_vault(|v| Ok(v.device_id().map(str::to_string)))
        .ok()
        .flatten();
    let roots: Vec<PathBuf> = candidates
        .iter()
        .filter(|(_, p, _)| is_folder(p))
        .map(|(_, p, _)| p.clone())
        .collect();
    let found = engine::sync::find_vaults(&roots, self_id.as_deref());
    let locations = candidates
        .into_iter()
        .map(|(method, root, holds_vaults)| SyncLocation {
            method: method.into(),
            exists: is_folder(&root),
            suggested: root.join("Synesis").to_string_lossy().to_string(),
            root: root.to_string_lossy().to_string(),
            holds_vaults,
        })
        .collect();
    let storage = storage::access(&app);
    Ok(SyncLocations {
        platform,
        home: vaults_home.to_string_lossy().to_string(),
        can_pick_folder: !mobile,
        app_decides_path: storage::app_decides_path(),
        storage,
        locations,
        found,
    })
}

/// Stop listing a Vault on this Device. The folder and its documents stay;
/// only this Device forgets where it was (ADR 0014), recent paths included.
#[tauri::command]
fn forget_vault(state: State<AppState>, id: String) -> CmdResult<Vec<KnownVault>> {
    {
        let mut s = state.settings.lock().map_err(err)?;
        let paths: Vec<String> = s
            .vaults
            .iter()
            .filter(|v| v.id == id)
            .map(|v| v.path.clone())
            .collect();
        s.vaults.retain(|v| v.id != id);
        s.recent.retain(|p| !paths.contains(p));
        api::set_hidden_lanes(&mut s.timeline_hidden_lanes, &id, vec![]);
    }
    state.save_settings()?;
    Ok(state.settings.lock().map_err(err)?.vaults.clone())
}

/// Take this Device out of a Vault: withdraw its snapshots so the other
/// Devices stop mirroring them, drop this Device's index and history, and stop
/// listing it (ADR 0014).
///
/// `delete_documents` also removes what the Vault owns (`Vault::leave`), which
/// is not recoverable and is the user's call; without it the folder is left as plain markdown that
/// Obsidian still opens (ADR 0003).
///
/// Only the open Vault can be left: leaving runs the engine, and the engine
/// only holds the Vault that is open. The UI opens it first.
#[tauri::command]
fn leave_vault(
    app: AppHandle,
    state: State<AppState>,
    id: String,
    delete_documents: bool,
) -> CmdResult<Vec<KnownVault>> {
    let known = {
        let s = state.settings.lock().map_err(err)?;
        s.vaults
            .iter()
            .find(|v| v.id == id)
            .cloned()
            .ok_or("no such vault")?
    };
    let open_path = state.settings.lock().map_err(err)?.vault_path.clone();
    if open_path.as_deref() != Some(known.path.as_str()) {
        return Err("open the Vault before leaving it".into());
    }
    // Pairing holds the node for this Vault, and the watcher holds its folder.
    // Both must let go before the engine can remove anything.
    tauri::async_runtime::block_on(pairing::stop(&state));
    *state.watcher.lock().map_err(err)? = None;
    state.merges.clear();
    let vault = state
        .vault
        .lock()
        .map_err(err)?
        .take()
        .ok_or("no vault open")?;
    windows::vault_changed(&app);
    vault.leave(delete_documents).map_err(err)?;
    {
        let mut s = state.settings.lock().map_err(err)?;
        s.vaults.retain(|v| v.id != id);
        s.recent.retain(|p| p != &known.path);
        s.vault_path = None;
    }
    state.save_settings()?;
    Ok(state.settings.lock().map_err(err)?.vaults.clone())
}

/// Stop holding a Device's snapshots in the open Vault, and remove it from the
/// pairing roster so it is not trusted again if its folder comes back.
///
/// The Vault's documents are untouched: a Device leaving takes its history,
/// not the work (ADR 0001). Those only it had published are published by this
/// Device afterwards, in the background, and pushed.
///
/// `async`: Tauri runs a plain command on the window's thread, which would
/// wait here for the Vault. Deleting the Device's folder is still one hold of
/// the Vault.
#[tauri::command(async)]
fn forget_device<R: tauri::Runtime>(
    app: AppHandle<R>,
    state: State<AppState>,
    device: String,
) -> CmdResult<Vec<engine::sync::DeviceInfo>> {
    // Only a Device id names a Device's folder (#82): anything else is refused
    // before a roster or a folder is touched.
    let id = engine::device_id::DeviceId::parse(&device)
        .ok_or_else(|| format!("not a device id: {device:?}"))?;
    // The roster first: it is what stops the folder being trusted, and it must
    // outlive a crash between the two steps. `pairing_remove` covers a Device
    // that is still a member; this also reaches one that never was, which is
    // how a Device retired before removals were recorded looks. Both in one
    // hold of the Vault: opening another stops the node before it swaps the
    // Vault, so the node here is this Vault's.
    let devices = state.with_vault_mut(|v| {
        let node = state.p2p.lock().ok().and_then(|n| n.clone());
        if let Some(node) = node {
            node.forget_device(&id);
        }
        v.forget_device(&device)?;
        Ok(v.devices())
    })?;
    pairing::republish_after_removal(app);
    Ok(devices)
}

/// The Vaults this Device holds that sit somewhere their owner cannot browse
/// (ADR 0015), by id. Asked rather than worked out in the UI, so the rule for
/// what counts as hidden lives in one place.
#[tauri::command]
fn hidden_vaults(app: AppHandle, state: State<AppState>) -> CmdResult<Vec<String>> {
    let vaults = state.settings.lock().map_err(err)?.vaults.clone();
    Ok(vaults
        .into_iter()
        .filter(|v| storage::is_hidden_path(&app, &v.path))
        .map(|v| v.id)
        .collect())
}

/// Move a Vault to the folder this Device would choose for it today, for the
/// Vaults made before the app chose (ADR 0015). Copies, then deletes: a phone
/// that sleeps half way through leaves the original where it was.
///
/// The Vault is closed first — a folder moving under a live CRDT and a running
/// watcher is not worth the cleverness — and reopened at its new path.
#[tauri::command]
fn move_vault(app: AppHandle, state: State<AppState>, id: String) -> CmdResult<VaultInfo> {
    let known = {
        let s = state.settings.lock().map_err(err)?;
        s.vaults
            .iter()
            .find(|v| v.id == id)
            .cloned()
            .ok_or("no such vault")?
    };
    let from = PathBuf::from(&known.path);
    if !from.is_dir() {
        return Err("the vault folder is gone".into());
    }
    // Compared against the parent, not against `vault_path`: that one appends
    // a numeric suffix when the name is taken, and the name is taken by this
    // very Vault when it already sits there — which would move it beside
    // itself as `<name> 2`.
    if from.parent() == Some(storage::vaults_parent(&app)?.as_path()) {
        return Err("the vault is already there".into());
    }
    let to = storage::vault_path(&app, &known.name)?;
    let was_open =
        state.settings.lock().map_err(err)?.vault_path.as_deref() == Some(known.path.as_str());
    if was_open {
        close_vault(app.clone(), state.clone())?;
    }
    storage::copy_tree(&from, &to).map_err(err)?;
    std::fs::remove_dir_all(&from).map_err(err)?;
    {
        let mut s = state.settings.lock().map_err(err)?;
        if let Some(k) = s.vaults.iter_mut().find(|k| k.id == id) {
            k.path = to.to_string_lossy().to_string();
        }
        s.recent.retain(|p| p != &known.path);
    }
    state.save_settings()?;
    open_vault(app, state, Some(to.to_string_lossy().to_string()))
}

/// Rename the open Vault. The name travels with it, so every Device that holds
/// this Vault sees the new one; the folder is untouched.
#[tauri::command]
fn rename_vault(state: State<AppState>, name: String) -> CmdResult<VaultInfo> {
    let info = state.with_vault_mut(|v| {
        v.set_name(&name)?;
        v.info()
    })?;
    {
        let mut s = state.settings.lock().map_err(err)?;
        if let Some(k) = s.vaults.iter_mut().find(|k| k.id == info.meta.id) {
            k.name = info.meta.name.clone();
        }
    }
    state.save_settings()?;
    Ok(info)
}

/// Where a Vault called `name` could go on this Device, without disturbing
/// anything already there. What the mobile join offers instead of one fixed
/// folder for every Vault (ADR 0014), and what the whole mobile wizard uses
/// now that the app chooses the folder rather than asking (ADR 0015).
#[tauri::command]
fn suggest_vault_path(app: AppHandle, name: String, method: Option<String>) -> CmdResult<String> {
    // On iOS a Vault meant for iCloud goes in Synesis's container, which
    // iCloud Drive shows as "Synesis"; the Vault is a folder named after
    // itself there. Without iCloud it falls back to this iPhone's Documents.
    if method.as_deref() == Some("icloud") && storage::app_decides_path() {
        let home = app.path().home_dir().unwrap_or_default();
        if let Some(parent) = icloud::container(&home) {
            return Ok(engine::meta::free_path(&parent, &name)
                .display()
                .to_string());
        }
    }
    Ok(storage::vault_path(&app, &name)?.display().to_string())
}

/// What an Invite is for, before accepting it: which Vault, and whether the
/// folder offered can receive it.
#[tauri::command]
fn inspect_invite(code: String, path: String) -> CmdResult<InviteInfo> {
    let invite = engine::p2p::Invite::decode(&code).ok_or("not a pairing code")?;
    let check = engine::meta::check_join(std::path::Path::new(&path), &invite.vault_id);
    Ok(InviteInfo {
        vault_name: invite.vault_name,
        vault_id: invite.vault_id,
        check,
    })
}

#[derive(Debug, Clone, Serialize)]
pub struct InviteInfo {
    pub vault_name: String,
    pub vault_id: String,
    pub check: engine::meta::JoinCheck,
}

#[tauri::command]
fn close_vault(app: AppHandle, state: State<AppState>) -> CmdResult<()> {
    tauri::async_runtime::block_on(pairing::stop(&state));
    *state.watcher.lock().map_err(err)? = None;
    state.merges.clear();
    *state.vault.lock().map_err(err)? = None;
    windows::vault_changed(&app);
    state.settings.lock().map_err(err)?.vault_path = None;
    state.save_settings()
}

#[tauri::command]
fn vault_info(state: State<AppState>) -> CmdResult<VaultInfo> {
    state.with_vault(|v| v.info())
}

#[tauri::command]
fn rescan(state: State<AppState>) -> CmdResult<Vec<DocSummary>> {
    // Snapshots that arrived are merged by the merge queue, in steps,
    // never by the scan in one hold of the Vault.
    let changed = state.with_vault_mut(|v| v.scan_without_merging())?;
    state.merges.push_full();
    Ok(changed)
}

/// Every read the index can answer, as one command (`engine::query`).
///
/// A read used to be written out in four places — a forward on `Vault`, a
/// command here, an arm in the debug bridge, and a method in `api.ts` naming
/// the command as a string — of which three carried nothing but the name.
/// Now the question is a value and only the last of those remains.
#[tauri::command]
fn query(state: State<AppState>, query: Query) -> CmdResult<Answer> {
    state.with_vault(|v| v.query(query))
}

#[tauri::command]
fn get_document(state: State<AppState>, id: String) -> CmdResult<DocumentPayload> {
    state.with_vault(|v| Ok(api::payload(v, v.read(&id)?)))
}

/// Make a Folder inside Notes or Compositions (PLAN §31).
#[tauri::command]
fn create_folder(
    state: State<AppState>,
    doc_type: DocType,
    parent: String,
    name: String,
) -> CmdResult<String> {
    state.with_vault_mut(|v| v.create_folder(doc_type, &parent, &name))
}

/// Delete an empty Folder; returns what stopped it, empty once it is gone.
#[tauri::command]
fn delete_folder(
    state: State<AppState>,
    doc_type: DocType,
    path: String,
) -> CmdResult<Vec<String>> {
    state.with_vault_mut(|v| v.delete_folder(doc_type, &path))
}

/// Move a Note or Composition into a Folder of its type (PLAN §31).
#[tauri::command]
fn move_document(state: State<AppState>, id: String, into: String) -> CmdResult<DocumentPayload> {
    let r = state.with_vault_mut(|v| {
        let view = v.move_document(&id, &into)?;
        Ok(api::payload(v, view))
    });
    if r.is_ok() {
        pairing::after_write(&state);
    }
    r
}

/// Rename a Folder; returns its new path.
#[tauri::command]
fn rename_folder(
    state: State<AppState>,
    doc_type: DocType,
    path: String,
    name: String,
) -> CmdResult<String> {
    let r = state.with_vault_mut(|v| v.rename_folder(doc_type, &path, &name));
    if r.is_ok() {
        pairing::after_write(&state);
    }
    r
}

/// Move a Folder into another (`""` for the top); returns its new path.
#[tauri::command]
fn move_folder(
    state: State<AppState>,
    doc_type: DocType,
    path: String,
    into: String,
) -> CmdResult<String> {
    let r = state.with_vault_mut(|v| v.move_folder(doc_type, &path, &into));
    if r.is_ok() {
        pairing::after_write(&state);
    }
    r
}

/// The Folders inside Notes or Compositions (PLAN §31), for the sidebar.
#[tauri::command]
fn list_folders(state: State<AppState>, doc_type: DocType) -> CmdResult<Vec<String>> {
    state.with_vault(|v| v.folders(doc_type))
}

/// Save a document typed from `base`, the text the editor last read or
/// wrote (#316). A file that changed since is merged with the save, not
/// written over (`Vault::write_from`).
#[tauri::command]
fn save_document(
    app: AppHandle,
    state: State<AppState>,
    windows: State<windows::WindowState>,
    id: String,
    text: String,
    base: Option<String>,
) -> CmdResult<DocumentPayload> {
    let r = state.with_vault_mut(|v| {
        // The Windows' session knows what the file held when any of them last
        // saved it, which one Window's base may not: a save another Window
        // made of this Window's typing would otherwise read as an outside edit.
        let base = windows::disk_text(&windows, &id).or(base);
        let saved = v.write_from(&id, &text, base.as_deref())?;
        let p = api::payload(v, saved.view);
        // Told while the Vault is still held, so the next save starts from it.
        match &saved.outside {
            Some(edit) => windows::merged(&app, &windows, &id, edit, &p.text),
            // The other Windows showing it will see this save on disk: it is theirs too.
            None => windows::saved(&windows, &id, &p.text),
        }
        Ok(p)
    });
    if r.is_ok() {
        pairing::after_write(&state);
    }
    r
}

#[tauri::command]
fn create_document(
    state: State<AppState>,
    doc_type: DocType,
    title: String,
    fields: Option<Map<String, Value>>,
    body: Option<String>,
    folder: Option<String>,
) -> CmdResult<DocumentPayload> {
    let r = state.with_vault_mut(|v| {
        let view = v.create_in(
            doc_type,
            folder.as_deref(),
            &title,
            &fields.unwrap_or_default(),
            body.as_deref().unwrap_or(""),
        )?;
        Ok(api::payload(v, view))
    });
    if r.is_ok() {
        pairing::after_write(&state);
    }
    r
}

#[tauri::command]
fn rename_document(
    state: State<AppState>,
    id: String,
    title: String,
) -> CmdResult<DocumentPayload> {
    let r = state.with_vault_mut(|v| {
        let view = v.rename(&id, &title)?;
        Ok(api::payload(v, view))
    });
    if r.is_ok() {
        pairing::after_write(&state);
    }
    r
}

/// "Duplicate as new Composition" (PLAN §14.8): a fork of the talk and its
/// Board under a new id, for a new occasion.
#[tauri::command]
fn duplicate_composition(
    state: State<AppState>,
    id: String,
    title: String,
) -> CmdResult<DocumentPayload> {
    let r = state.with_vault_mut(|v| {
        let view = v.duplicate(&id, &title)?;
        Ok(api::payload(v, view))
    });
    if r.is_ok() {
        pairing::after_write(&state);
    }
    r
}

#[tauri::command]
fn delete_document(state: State<AppState>, id: String) -> CmdResult<()> {
    let r = state.with_vault_mut(|v| v.delete(&id));
    if r.is_ok() {
        pairing::after_write(&state);
    }
    r
}

#[tauri::command]
fn resolve_link(state: State<AppState>, target: String) -> CmdResult<Option<DocSummary>> {
    state.with_vault(|v| v.resolve(&target))
}

/// Every title and alias in the vault, for client-side link resolution and autocomplete.
#[tauri::command]
fn names(state: State<AppState>) -> CmdResult<Vec<NameEntry>> {
    state.with_vault(api::names)
}

#[tauri::command]
fn resolve_many(
    state: State<AppState>,
    targets: Vec<String>,
) -> CmdResult<Vec<Option<DocSummary>>> {
    state.with_vault(|v| targets.iter().map(|t| v.resolve(t)).collect())
}

/// Names in the text being written that could become Mentions (`api::linkables`).
#[tauri::command]
fn linkables(state: State<AppState>, id: String, text: String) -> CmdResult<Vec<Linkable>> {
    state.with_vault(|v| api::linkables(v, &id, &text))
}

/// Bible places the text being written names that the Vault does not hold
/// (`api::named_places`).
#[tauri::command]
fn named_places(state: State<AppState>, text: String) -> CmdResult<api::NamedPlaces> {
    state.with_vault(|v| api::named_places(v, &text))
}

/// Hide a Bible place from every document's suggestions, on every Device
/// (`api::hide_named_place`).
#[tauri::command]
fn hide_named_place(state: State<AppState>, name: String) -> CmdResult<()> {
    state.with_vault(|v| api::hide_named_place(v, &name))?;
    pairing::notify(&state);
    Ok(())
}

/// Offer a hidden Bible place again (`api::show_named_place`).
#[tauri::command]
fn show_named_place(state: State<AppState>, name: String) -> CmdResult<()> {
    state.with_vault(|v| api::show_named_place(v, &name))?;
    pairing::notify(&state);
    Ok(())
}

/// Link some Unlinked mentions of `target_id`.
///
/// One call whether the user clicked a single row or "Link all": a batch that
/// hits a stale offset skips that document and carries on rather than aborting
/// half-done, and reports what it skipped (ADR 0011).
#[tauri::command]
fn link_mentions(
    state: State<AppState>,
    target_id: String,
    mentions: Vec<MentionRef>,
) -> CmdResult<LinkResult> {
    let r = state.with_vault_mut(|v| Ok(api::link_mentions(v, &target_id, &mentions)));
    if r.is_ok() {
        pairing::after_write(&state);
    }
    r
}

/// Write a region's Border drawn on the Map (ADR 0023): a `.geojson` file
/// beside the Place, named in its `border` Property.
#[tauri::command]
fn save_border(
    state: State<AppState>,
    id: String,
    corners: Vec<[f64; 2]>,
) -> CmdResult<DocumentPayload> {
    let r = state.with_vault_mut(|v| api::save_border(v, &id, &corners));
    if r.is_ok() {
        pairing::after_write(&state);
    }
    r
}

/// Import a `.geojson` file picked from disk as a region's Border (ADR 0023):
/// copied whole beside the Place, named in its `border` Property.
#[tauri::command]
fn import_border(
    state: State<AppState>,
    id: String,
    file_name: String,
    text: String,
) -> CmdResult<DocumentPayload> {
    let r = state.with_vault_mut(|v| api::import_border(v, &id, &file_name, &text));
    if r.is_ok() {
        pairing::after_write(&state);
    }
    r
}

/// Give a region the rough Border that comes with the app (PLAN §46).
#[tauri::command]
fn use_rough_border(state: State<AppState>, id: String) -> CmdResult<DocumentPayload> {
    let r = state.with_vault_mut(|v| api::use_rough_border(v, &id));
    if r.is_ok() {
        pairing::after_write(&state);
    }
    r
}

/// Remove a region's Border: its file and its `border` Property.
#[tauri::command]
fn delete_border(state: State<AppState>, id: String) -> CmdResult<DocumentPayload> {
    let r = state.with_vault_mut(|v| api::delete_border(v, &id));
    if r.is_ok() {
        pairing::after_write(&state);
    }
    r
}

/// Write the Place kinds the user confirmed from the gazetteer (PLAN §27.13).
#[tauri::command]
fn fill_kinds(state: State<AppState>, fills: Vec<KindSuggestion>) -> CmdResult<FillResult> {
    let r = state.with_vault_mut(|v| Ok(v.fill_kinds(&fills)));
    if r.is_ok() {
        pairing::after_write(&state);
    }
    r
}

/// Link the Places the user confirmed to the Bible places list (PLAN §50).
/// Async, so hundreds of writes run off the main thread.
#[tauri::command(async)]
fn link_places(state: State<AppState>, picks: Vec<PlacePick>) -> CmdResult<PlaceLinkResult> {
    let r = state.with_vault_mut(|v| Ok(v.link_places(&picks)));
    if r.is_ok() {
        pairing::after_write(&state);
    }
    r
}

/// Undo a link to the Bible places list, leaving a file changed since alone.
#[tauri::command(async)]
fn undo_link_places(
    state: State<AppState>,
    linked: Vec<LinkedPlace>,
) -> CmdResult<PlaceUndoResult> {
    let r = state.with_vault_mut(|v| Ok(v.undo_link_places(&linked)));
    if r.is_ok() {
        pairing::after_write(&state);
    }
    r
}

/// What merging the Place `other` into `keep` would change (ADR 0032).
/// Reads only. `choices` are the user's so far: which Border file goes
/// depends on them.
#[tauri::command]
fn merge_preview(
    state: State<AppState>,
    keep: String,
    other: String,
    choices: Option<MergeChoices>,
) -> CmdResult<MergePreview> {
    state.with_vault(|v| v.merge_preview_with(&keep, &other, &choices.unwrap_or_default()))
}

/// Merge the Place `other` into `keep`, as the user confirmed it.
#[tauri::command]
fn merge_places(
    state: State<AppState>,
    keep: String,
    other: String,
    choices: MergeChoices,
) -> CmdResult<MergeOutcome> {
    let r = state.with_vault_mut(|v| v.merge_places_outcome(&keep, &other, &choices));
    if r.is_ok() {
        pairing::after_write(&state);
    }
    r
}

/// Undo a Merge, leaving alone the files changed since.
#[tauri::command]
fn undo_merge(state: State<AppState>, undo: MergeUndo) -> CmdResult<MergeUndone> {
    let r = state.with_vault_mut(|v| v.undo_merge(&undo));
    if r.is_ok() {
        pairing::after_write(&state);
    }
    r
}

/// Put back the text of documents a batch of links rewrote.
#[tauri::command]
fn undo_link_mentions(state: State<AppState>, texts: Vec<(String, String)>) -> CmdResult<()> {
    let r = state.with_vault_mut(|v| v.restore_texts(&texts));
    if r.is_ok() {
        pairing::after_write(&state);
    }
    r
}

/// Materialise (and return) the page for a Scripture unit, e.g. when the user
/// clicks a detected Passage that has not been written on yet.
#[tauri::command]
fn ensure_scripture_page(
    state: State<AppState>,
    book: u8,
    chapter: Option<u16>,
    verse: Option<u16>,
) -> CmdResult<DocSummary> {
    state.with_vault_mut(|v| api::ensure_scripture_page(v, book, chapter, verse))
}

#[tauri::command]
fn property_schema(state: State<AppState>) -> CmdResult<PropertySchema> {
    state.with_vault(|v| Ok(v.property_schema().clone()))
}

#[tauri::command]
fn set_property_type(
    state: State<AppState>,
    name: String,
    prop_type: PropertyType,
) -> CmdResult<PropertySchema> {
    let schema = state.with_vault_mut(|v| v.set_property_type(&name, prop_type))?;
    pairing::notify(&state);
    Ok(schema)
}

// ------------------------------------------------------------------ Skins
// PLAN §24. Skins and the active one live in the Vault (ADR 0017), and every
// write pushes to Paired Devices (ADR 0016).

#[tauri::command]
fn skins(state: State<AppState>) -> CmdResult<Vec<Skin>> {
    state.with_vault(|v| Ok(skin::list(v.root())))
}

#[tauri::command]
fn save_skin(state: State<AppState>, skin: Skin) -> CmdResult<Skin> {
    let saved = state.with_vault(|v| skin::save(v.root(), skin))?;
    pairing::notify(&state);
    Ok(saved)
}

#[tauri::command]
fn delete_skin(state: State<AppState>, id: String) -> CmdResult<()> {
    state.with_vault(|v| skin::delete(v.root(), &id))?;
    pairing::notify(&state);
    Ok(())
}

#[tauri::command]
fn read_skin_file(path: String) -> CmdResult<Skin> {
    skin::read_file(Path::new(&path)).map_err(err)
}

#[tauri::command]
fn export_skin(skin: Skin, path: String) -> CmdResult<()> {
    skin::write_file(&skin, Path::new(&path)).map_err(err)
}

/// The Skin gallery (PLAN §26): community Skins merged into the repo's
/// `skins/` folder, fetched from `main` only when the gallery is opened.
const SKIN_GALLERY: &str = "https://raw.githubusercontent.com/grimfeld/synesis/main/skins/";

async fn fetch_gallery_file(file: &str) -> CmdResult<String> {
    let client = reqwest::Client::builder()
        .user_agent("Synesis/0.1 (+https://github.com/grimfeld/synesis)")
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .map_err(err)?;
    client
        .get(format!("{SKIN_GALLERY}{file}"))
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(err)?
        .text()
        .await
        .map_err(err)
}

/// The gallery's `index.json`, as published. The UI reads what it knows of it.
#[tauri::command]
async fn skin_gallery() -> CmdResult<Value> {
    serde_json::from_str(&fetch_gallery_file("index.json").await?).map_err(err)
}

/// One Skin from the gallery, by its file name in the index. Its id is kept,
/// so installing it follows Import's rules.
#[tauri::command]
async fn gallery_skin(file: String) -> CmdResult<Skin> {
    // Lower-case words joined by hyphens, as the gallery's gate requires: never a path.
    let stem = file.strip_suffix(".json").unwrap_or("");
    if stem.is_empty()
        || !stem
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
    {
        return Err(format!("not a Skin gallery file: {file}"));
    }
    skin::parse(&fetch_gallery_file(&file).await?).map_err(err)
}

/// Pairs of Places that look like one, those marked Not the same left out
/// (spec #486). Reads only.
#[tauri::command]
fn place_duplicates(state: State<AppState>) -> CmdResult<Vec<PlacePair>> {
    state.with_vault(|v| v.place_duplicates())
}

/// Mark two Places as Not the same, on every Device (a synced config file).
#[tauri::command]
fn mark_not_same_places(state: State<AppState>, a: String, b: String) -> CmdResult<()> {
    state.with_vault(|v| place_duplicates::mark_not_same(v.root(), &a, &b))?;
    pairing::notify(&state);
    Ok(())
}

/// The Vault's custom Place kinds (PLAN §27.4).
#[tauri::command]
fn place_kinds(state: State<AppState>) -> CmdResult<Vec<CustomKind>> {
    state.with_vault(|v| Ok(place_kinds::list(v.root())))
}

#[tauri::command]
fn set_place_kinds(state: State<AppState>, kinds: Vec<CustomKind>) -> CmdResult<()> {
    state.with_vault(|v| place_kinds::save(v.root(), &kinds))?;
    pairing::notify(&state);
    Ok(())
}

#[tauri::command]
fn appearance(state: State<AppState>) -> CmdResult<Appearance> {
    state.with_vault(|v| Ok(skin::appearance(v.root())))
}

#[tauri::command]
fn set_appearance(state: State<AppState>, appearance: Appearance) -> CmdResult<()> {
    state.with_vault(|v| skin::set_appearance(v.root(), &appearance))?;
    pairing::notify(&state);
    Ok(())
}

#[tauri::command]
fn versions(state: State<AppState>, id: String) -> CmdResult<Vec<Version>> {
    state.with_vault_mut(|v| v.versions(&id))
}

#[tauri::command]
fn save_version(state: State<AppState>, id: String, label: String) -> CmdResult<Version> {
    state.with_vault_mut(|v| v.save_version(&id, &label))
}

#[tauri::command]
fn delete_version(state: State<AppState>, id: String, key: String) -> CmdResult<()> {
    state.with_vault_mut(|v| v.delete_version(&id, &key))
}

#[tauri::command]
fn text_at(state: State<AppState>, id: String, frontier: String) -> CmdResult<String> {
    state.with_vault_mut(|v| v.text_at(&id, &frontier))
}

#[tauri::command]
fn history(state: State<AppState>, id: String) -> CmdResult<Vec<HistoryPoint>> {
    state.with_vault_mut(|v| v.history(&id))
}

/// Bible places by name; those the Passages of `page` name first (PLAN §40).
#[tauri::command]
fn gazetteer(
    state: State<AppState>,
    query: String,
    limit: Option<usize>,
    page: Option<String>,
) -> CmdResult<Vec<engine::gazetteer::GazetteerHit>> {
    state.with_vault(|v| api::gazetteer(v, &query, limit.unwrap_or(8), page.as_deref()))
}

/// The verses that name the Place with this `bible_place` ID, by Book (spec #502).
#[tauri::command]
fn place_verses(
    state: State<AppState>,
    id: String,
) -> CmdResult<Vec<engine::place_verses::BookVerses>> {
    state.with_vault(|v| api::place_verses(v, &id))
}

/// The sites of the Place with this front matter (ADR 0033).
#[tauri::command]
fn place_sites(fm: String) -> engine::sites::PlaceSites {
    api::place_sites(&fm)
}

/// The Property changes an edit of its sites makes in this front matter (ADR 0033).
#[tauri::command]
fn edit_place_sites(
    fm: String,
    edit: engine::sites::SiteEdit,
) -> Vec<engine::sites::PropertyChange> {
    api::edit_place_sites(&fm, &edit)
}

/// What the Artifact with this front matter is and Holds, its Passages named
/// in the app language (ADR 0038).
#[tauri::command]
fn artifact_facts(state: State<AppState>, fm: String) -> CmdResult<api::ArtifactFacts> {
    let lang = state.settings.lock().map_err(err)?.lang;
    Ok(api::artifact_facts(&fm, lang))
}

/// A Composition's Board, or null when it has none yet (ADR 0009).
#[tauri::command]
fn get_board(state: State<AppState>, id: String) -> CmdResult<Option<Canvas>> {
    state.with_vault_mut(|v| v.read_board(&id))
}

#[tauri::command]
fn save_board(state: State<AppState>, id: String, board: Canvas) -> CmdResult<()> {
    let r = state.with_vault_mut(|v| v.write_board(&id, &board));
    if r.is_ok() {
        pairing::after_write(&state);
    }
    r
}

/// A Dashboard's cards, from the file beside its page (ADR 0035). An error
/// when that file cannot be read; it is then never written over.
#[tauri::command]
fn get_dashboard(state: State<AppState>, id: String) -> CmdResult<Dashboard> {
    state.with_vault_mut(|v| v.read_dashboard(&id))
}

#[tauri::command]
fn save_dashboard(state: State<AppState>, id: String, dashboard: Dashboard) -> CmdResult<()> {
    let r = state.with_vault_mut(|v| v.write_dashboard(&id, &dashboard));
    if r.is_ok() {
        pairing::after_write(&state);
    }
    r
}

/// The text each Board card shows for its document (PLAN §17.12).
///
/// One call per Board rather than one per card: a Board is read as a whole,
/// and forty cards must not mean forty round trips.
/// A Composition's Board as it stood at a Version's frontier.
#[tauri::command]
fn board_at(state: State<AppState>, id: String, frontier: String) -> CmdResult<Option<Canvas>> {
    state.with_vault_mut(|v| v.board_at(&id, &frontier))
}

/// Write an exported Board to a path the user picked.
///
/// The UI renders the SVG and rasterises the PNG, since it owns the styling;
/// the engine only puts bytes on disk, because the UI never touches files
/// (ADR 0004). `data` is base64 for PNG and plain text for SVG.
#[tauri::command]
fn export_board(path: String, data: String, base64: bool) -> CmdResult<()> {
    use base64::Engine as _;
    let bytes = if base64 {
        base64::engine::general_purpose::STANDARD
            .decode(data.as_bytes())
            .map_err(|e| e.to_string())?
    } else {
        data.into_bytes()
    };
    std::fs::write(&path, bytes).map_err(|e| e.to_string())
}

/// Copy a picture into `Attachments/`, downscaled, and return its
/// vault-relative path for the page's `cover` property: a Source's Cover, or
/// an Artifact's main picture, kept larger (`doc_type`, spec #668; absent
/// means a Source).
///
/// Copied rather than linked: a vault that points outside itself breaks on
/// sync and breaks in Obsidian (ADR 0012).
#[tauri::command]
fn attach_image(
    state: State<AppState>,
    title: String,
    path: String,
    doc_type: Option<DocType>,
) -> CmdResult<String> {
    let doc_type = doc_type.unwrap_or(DocType::Source);
    let ext = std::path::Path::new(&path)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    // Checked before the file is read: the title is what names the picture,
    // so without one there is nothing to write (ADR 0012).
    engine::attachments::require_title(doc_type, &title).map_err(err)?;
    if !engine::attachments::is_supported(&path) {
        return Err(format!("not a picture we can store: {path}"));
    }
    let bytes = std::fs::read(&path).map_err(err)?;
    // Shrunk before the Vault's lock is taken: only the write holds it.
    let (bytes, ext) =
        engine::attachments::shrink_cover(doc_type, &title, &ext, &bytes).map_err(err)?;
    state.with_vault(|v| engine::attachments::write_cover(v.root(), &title, &ext, &bytes))
}

/// Download a remote Cover, or an Artifact's picture, into `Attachments/` and
/// return its vault-relative path, so a picture that would rot when the site
/// reorganises becomes one the vault owns. Always the user's explicit choice,
/// never a side effect of fetching metadata (ADR 0012).
#[tauri::command]
async fn save_remote_cover(
    app: tauri::AppHandle,
    title: String,
    url: String,
    doc_type: Option<DocType>,
) -> CmdResult<String> {
    let doc_type = doc_type.unwrap_or(DocType::Source);
    engine::attachments::require_title(doc_type, &title).map_err(err)?;
    let client = remote::client(std::time::Duration::from_secs(20))?;
    let res = remote::get(&client, &url).await?;
    let ext = engine::attachments::web_picture_type(content_type(&res), res.url().as_str())
        .ok_or_else(|| format!("not a picture: {url}"))?
        .to_string();
    let bytes = remote::body(res, remote::COVER_LIMIT).await?;
    // Shrunk before the Vault's lock is taken: only the write holds it.
    let (bytes, ext) =
        engine::attachments::shrink_cover(doc_type, &title, &ext, &bytes).map_err(err)?;
    let state = app.state::<AppState>();
    state.with_vault(|v| engine::attachments::write_cover(v.root(), &title, &ext, &bytes))
}

/// The `Content-Type` a response was sent with, if it is readable.
fn content_type(res: &reqwest::Response) -> Option<&str> {
    res.headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
}

/// Fetch a web picture to show, an Artifact's picture from a web address, as
/// a data URL (spec #668). The webview's policy loads no picture from the web
/// (`img-src 'self' data:`), so the engine's client fetches it, with its
/// checks: public addresses only, on every redirect, and no more than a
/// Cover may weigh. Nothing is written.
#[tauri::command]
async fn load_web_picture(url: String) -> CmdResult<String> {
    let client = remote::client(std::time::Duration::from_secs(20))?;
    let res = remote::get(&client, &url).await?;
    if !res.status().is_success() {
        return Err(format!("{url}: {}", res.status()));
    }
    let kind = content_type(&res).map(str::to_string);
    let landed = res.url().to_string();
    let bytes = remote::body(res, remote::COVER_LIMIT).await?;
    engine::attachments::web_picture_data_url(kind.as_deref(), &landed, &bytes).map_err(err)
}

/// Read a stored picture back as a data URL.
///
/// The UI never touches files (ADR 0004), and Tauri's asset protocol does not
/// exist on the development bridge where every Cypress spec runs, so a Cover
/// that only rendered through it would be one no test ever sees (ADR 0012).
#[tauri::command]
fn read_attachment(state: State<AppState>, path: String) -> CmdResult<String> {
    let media =
        engine::attachments::media_type(&path).ok_or_else(|| format!("not an image: {path}"))?;
    let bytes = state.with_vault(|v| {
        let abs = engine::attachments::safe_relative(v.root(), &path)?;
        Ok(std::fs::read(abs)?)
    })?;
    Ok(engine::attachments::data_url(media, &bytes))
}

/// Copy a dropped or pasted Picture into `Attachments/`, named after the
/// document it goes into, and return the path to write in `![[…]]`
/// (ADR 0019). The bytes come from the webview as base64: a drop hands the
/// page a `File`, not a path.
#[tauri::command]
fn attach_picture(
    state: State<AppState>,
    title: String,
    name: String,
    data: String,
) -> CmdResult<String> {
    state.with_vault(|v| api::attach_picture(v.root(), &title, &name, &data))
}

/// A Picture's file as a data URL, or `None` when the vault does not hold it.
#[tauri::command]
fn read_picture(state: State<AppState>, target: String) -> CmdResult<Option<String>> {
    state.with_vault(|v| api::read_picture(v.root(), &target))
}

#[tauri::command]
fn find_source_by_url(state: State<AppState>, url: String) -> CmdResult<Option<DocSummary>> {
    state.with_vault(|v| v.find_by_url(&url))
}

/// Live detection for the editor: runs on the text as typed.
#[tauri::command]
fn detect_passages(state: State<AppState>, text: String) -> CmdResult<Vec<DetectedRange>> {
    let lang = state.settings.lock().map_err(err)?.lang;
    Ok(api::detect_passages(&text, lang))
}

/// The live preview under a Date field: how the engine reads what is typed,
/// worded in `language`.
#[tauri::command]
fn read_date(text: String, language: Lang) -> api::DatePreview {
    api::read_date(&text, language)
}

/// Every word the Date picker labels a segment with, named in `language`.
#[tauri::command]
fn date_words(language: Lang) -> api::DateWords {
    api::date_words(language)
}

/// The text a Date picker writes into a Date field.
#[tauri::command]
fn write_date(pick: engine::dates::DatePick, language: Lang, previous_text: String) -> String {
    api::write_date(&pick, language, &previous_text)
}

#[tauri::command]
fn books(state: State<AppState>) -> CmdResult<Vec<BookMeta>> {
    let lang = state.settings.lock().map_err(err)?.lang;
    Ok(api::books(lang))
}

#[derive(Serialize, Default)]
pub struct UrlMeta {
    pub url: String,
    pub title: Option<String>,
    /// `og:image`, offered as a remote Cover (ADR 0012). Often a site logo
    /// rather than real cover art, so it is a suggestion, not an answer.
    pub image: Option<String>,
    pub site: Option<String>,
    pub date: Option<String>,
    pub description: Option<String>,
}

fn meta_content(html: &str, key: &str) -> Option<String> {
    // <meta property="og:title" content="..."> in either attribute order.
    let re1 = regex::Regex::new(&format!(
        r#"(?is)<meta[^>]+(?:property|name)\s*=\s*["']{}["'][^>]*content\s*=\s*["']([^"']*)["']"#,
        regex::escape(key)
    ))
    .ok()?;
    let re2 = regex::Regex::new(&format!(
        r#"(?is)<meta[^>]+content\s*=\s*["']([^"']*)["'][^>]*(?:property|name)\s*=\s*["']{}["']"#,
        regex::escape(key)
    ))
    .ok()?;
    re1.captures(html)
        .or_else(|| re2.captures(html))
        .map(|c| html_unescape(c[1].trim()))
}

fn html_unescape(s: &str) -> String {
    s.replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&nbsp;", " ")
}

#[tauri::command]
async fn fetch_url_metadata(url: String) -> CmdResult<UrlMeta> {
    let client = remote::client(std::time::Duration::from_secs(12))?;
    let res = remote::get(&client, &url).await?;
    let html = String::from_utf8_lossy(&remote::body(res, remote::PAGE_LIMIT).await?).into_owned();
    let title_tag = regex::Regex::new(r"(?is)<title[^>]*>(.*?)</title>")
        .ok()
        .and_then(|re| re.captures(&html).map(|c| html_unescape(c[1].trim())));
    let title = meta_content(&html, "og:title").or(title_tag);
    let image = meta_content(&html, "og:image").or_else(|| meta_content(&html, "twitter:image"));
    let site = meta_content(&html, "og:site_name").or_else(|| {
        url.split('/')
            .nth(2)
            .map(|h| h.trim_start_matches("www.").to_string())
    });
    let date = meta_content(&html, "article:published_time")
        .or_else(|| meta_content(&html, "datePublished"))
        .or_else(|| meta_content(&html, "date"))
        .map(|d| d.chars().take(10).collect());
    let description =
        meta_content(&html, "og:description").or_else(|| meta_content(&html, "description"));
    Ok(UrlMeta {
        url,
        title,
        image,
        site,
        date,
        description,
    })
}

/// Whether the desktop app looks for a new release when it starts.
#[tauri::command]
fn set_check_updates(state: State<'_, AppState>, enabled: bool) -> CmdResult<()> {
    state.settings.lock().map_err(err)?.check_updates = enabled;
    state.save_settings()
}

/// Webview errors, forwarded to the terminal in development.
#[tauri::command]
fn ui_log(level: String, message: String) {
    eprintln!("[ui:{level}] {message}");
}

#[tauri::command]
fn hidden_dir() -> String {
    HIDDEN_DIR.into()
}

fn settings_path(app: &AppHandle) -> PathBuf {
    app.path()
        .app_config_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
        .join("settings.json")
}

/// Replace `path` with `bytes` through a temporary file beside it, flushed
/// before the rename.
fn write_replacing(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write as _;
    if let Some(p) = path.parent() {
        std::fs::create_dir_all(p)?;
    }
    let tmp = path.with_extension("json.tmp");
    let written = (|| {
        let mut f = std::fs::File::create(&tmp)?;
        f.write_all(bytes)?;
        f.sync_all()?;
        std::fs::rename(&tmp, path)
    })();
    if written.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    written
}

fn load_settings(p: &Path) -> Settings {
    std::fs::read_to_string(p)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        // Through serde rather than `Default`, so a first run gets the same
        // field defaults (`text_scale` 1, `background_sync` on) as an old file.
        .unwrap_or_else(|| serde_json::from_str("{}").expect("every Settings field has a default"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(storage::plugin());
    #[cfg(mobile)]
    let builder = builder.plugin(tauri_plugin_barcode_scanner::init());
    // The auto-updater (desktop only; phones update through their stores).
    // The endpoint and public key are in tauri.conf.json `plugins.updater`.
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init());
    // Cmd+W closes the tab shown before the Window (spec #642, `menu.rs`).
    #[cfg(target_os = "macos")]
    let builder = builder.menu(menu::app_menu).on_menu_event(menu::on_event);
    builder
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::Destroyed = event {
                windows::closed(window.app_handle(), window.label());
                // The main Window closed for real (not hidden to the tray):
                // the app quits, taking any secondary Window with it.
                #[cfg(desktop)]
                if window.label() == engine::windows::MAIN {
                    window.app_handle().exit(0);
                }
            }
            // Only the main Window stays behind in the tray. Closing it
            // otherwise quits, once every Window has saved its typing. A
            // secondary Window (issue #51) saves and closes in the UI.
            #[cfg(desktop)]
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == engine::windows::MAIN {
                    api.prevent_close();
                    let state = window.state::<AppState>();
                    if pairing::keep_in_background(&state) {
                        let _ = window.hide();
                    } else {
                        windows::flush_all_then(window.app_handle(), |app| app.exit(0));
                    }
                }
            }
        })
        .setup(|app| {
            let sp = settings_path(app.handle());
            let mut settings = load_settings(&sp);
            // iOS moves the app to a new folder on every update; saved Vault
            // paths still name the old one until they follow it.
            let followed = match (
                storage::app_container(app.handle()),
                app.path().app_data_dir(),
            ) {
                (Some(c), Ok(d)) => storage::follow_moved_container(&mut settings, &c, &d),
                _ => false,
            };
            app.manage(AppState {
                vault: FairLock::new(None),
                merges: MergeQueue::new(),
                announcer: Mutex::new(Announcer::new(|d: &DocSummary| d.id.as_str())),
                settings: Mutex::new(settings),
                settings_path: sp,
                watcher: Mutex::new(None),
                p2p: Mutex::new(None),
                quitting: std::sync::atomic::AtomicBool::new(false),
            });
            if followed {
                if let Err(e) = app.state::<AppState>().save_settings() {
                    eprintln!("could not save the Vault paths that followed the update: {e}");
                }
            }
            app.manage(windows::WindowState::default());
            #[cfg(desktop)]
            pairing::setup_tray(app.handle())?;
            pairing::autostart(app.handle().clone());
            icloud::start(app.handle().clone());
            start_merge_worker(app.handle().clone());
            #[cfg(debug_assertions)]
            devbridge::start(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_settings,
            set_language,
            set_graph_level,
            set_timeline_filters,
            set_timeline_hidden_lanes,
            set_timeline_wheel_hint_seen,
            set_timeline_folded_sections,
            set_sync_method,
            pairing::pairing_status,
            pairing::pairing_invite,
            pairing::pairing_revoke_invite,
            pairing::pairing_join,
            pairing::pairing_approve,
            pairing::pairing_remove,
            pairing::pairing_stop,
            pairing::pairing_sync_now,
            pairing::set_relay,
            pairing::set_background_sync,
            set_check_updates,
            sync_status,
            sync_locations,
            storage::storage_access,
            storage::request_storage_access,
            system_bars::set_system_bars,
            open_vault,
            close_vault,
            inspect_invite,
            suggest_vault_path,
            rename_vault,
            forget_vault,
            leave_vault,
            forget_device,
            move_vault,
            hidden_vaults,
            vault_info,
            rescan,
            query,
            get_document,
            list_folders,
            create_folder,
            delete_folder,
            move_document,
            rename_folder,
            move_folder,
            save_document,
            create_document,
            rename_document,
            duplicate_composition,
            delete_document,
            resolve_link,
            resolve_many,
            names,
            linkables,
            named_places,
            hide_named_place,
            show_named_place,
            link_mentions,
            undo_link_mentions,
            merge_preview,
            merge_places,
            undo_merge,
            fill_kinds,
            link_places,
            undo_link_places,
            ensure_scripture_page,
            set_map_filters,
            set_map_type,
            set_distance_unit,
            property_schema,
            set_property_type,
            set_device_appearance,
            skins,
            save_skin,
            delete_skin,
            read_skin_file,
            export_skin,
            appearance,
            set_appearance,
            place_kinds,
            set_place_kinds,
            place_duplicates,
            mark_not_same_places,
            gazetteer,
            place_verses,
            place_sites,
            edit_place_sites,
            artifact_facts,
            versions,
            save_version,
            delete_version,
            text_at,
            history,
            get_board,
            save_board,
            get_dashboard,
            save_dashboard,
            save_border,
            import_border,
            use_rough_border,
            delete_border,
            board_at,
            export_board,
            attach_image,
            save_remote_cover,
            load_web_picture,
            read_attachment,
            attach_picture,
            read_picture,
            find_source_by_url,
            detect_passages,
            read_date,
            date_words,
            write_date,
            books,
            fetch_url_metadata,
            skin_gallery,
            gallery_skin,
            hidden_dir,
            ui_log,
            windows::open_window,
            windows::window_start,
            windows::doc_join,
            windows::doc_sync,
            windows::doc_leave,
            windows::close_window,
            windows::close_other_windows,
            windows::window_flushed,
            windows::flush_all_windows
        ])
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(|app, event| {
            // Cmd+Q and the app menu's Quit come here without a Window
            // closing: every Window saves its typing first (spec #35).
            if let tauri::RunEvent::ExitRequested { code, api, .. } = event {
                windows::exit_requested(app, code, || api.prevent_exit());
            }
        });
}

/// The pure parts of this layer: reading a page's own description of itself.
/// Shrinking pictures is tested where it lives, in `engine::attachments`.
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_meta_tag_is_read_in_either_attribute_order() {
        let a = r#"<meta property="og:title" content="Keep Enduring">"#;
        let b = r#"<meta content="Keep Enduring" property="og:title">"#;
        assert_eq!(
            meta_content(a, "og:title").as_deref(),
            Some("Keep Enduring")
        );
        assert_eq!(
            meta_content(b, "og:title").as_deref(),
            Some("Keep Enduring")
        );
    }

    #[test]
    fn settings_yield_every_saved_vault_path() {
        let vault = |path: &str| KnownVault {
            id: path.into(),
            name: path.into(),
            path: path.into(),
        };
        let mut settings = Settings {
            vault_path: Some("/open".into()),
            recent: vec!["/recent-a".into(), "/recent-b".into()],
            vaults: vec![vault("/known-a"), vault("/known-b")],
            ..Settings::default()
        };
        let paths: Vec<String> = settings.vault_paths_mut().map(|p| p.clone()).collect();
        assert_eq!(
            paths,
            ["/open", "/recent-a", "/recent-b", "/known-a", "/known-b"]
        );
    }

    #[test]
    fn a_meta_tag_that_is_not_there_is_not_invented() {
        assert_eq!(meta_content("<html></html>", "og:title"), None);
    }

    #[test]
    fn event_lines_start_off_even_when_the_old_setting_was_saved_on() {
        // The old value cannot tell a choice from the default, so it is not read.
        let old = r#"{"vault_path":null,"timeline_hidden_types":["place"],"timeline_in_view":false,"timeline_event_lines":true}"#;
        let st: Settings = serde_json::from_str(old).unwrap();
        assert!(!st.timeline_all_event_lines);
        assert_eq!(st.timeline_hidden_types, vec!["place".to_string()]);
        let saved = serde_json::to_string(&st).unwrap();
        assert!(!saved.contains("\"timeline_event_lines\""));
        let mut on = st.clone();
        on.timeline_all_event_lines = true;
        let back: Settings = serde_json::from_str(&serde_json::to_string(&on).unwrap()).unwrap();
        assert!(back.timeline_all_event_lines);
    }

    #[test]
    fn a_settings_file_from_before_the_wheel_hint_loads_with_it_unseen() {
        let old = r#"{"vault_path":null,"timeline_in_view":false}"#;
        let st: Settings = serde_json::from_str(old).unwrap();
        assert!(!st.timeline_wheel_hint_seen);
        let mut seen = st.clone();
        seen.timeline_wheel_hint_seen = true;
        let back: Settings = serde_json::from_str(&serde_json::to_string(&seen).unwrap()).unwrap();
        assert!(back.timeline_wheel_hint_seen);
    }

    #[test]
    fn a_settings_file_from_before_folded_sections_loads_with_none_folded() {
        let old = r#"{"vault_path":null,"timeline_in_view":false}"#;
        let st: Settings = serde_json::from_str(old).unwrap();
        assert!(st.timeline_folded_sections.is_empty());
        let mut folded = st.clone();
        folded.timeline_folded_sections = vec!["place".into(), "concept".into()];
        let back: Settings =
            serde_json::from_str(&serde_json::to_string(&folded).unwrap()).unwrap();
        assert_eq!(
            back.timeline_folded_sections,
            vec!["place".to_string(), "concept".to_string()]
        );
    }

    #[test]
    fn a_settings_file_from_before_the_map_type_loads_with_atlas() {
        let old = r#"{"vault_path":null,"map_books":[3]}"#;
        let st: Settings = serde_json::from_str(old).unwrap();
        assert_eq!(st.map_type, api::MapType::Atlas);
        assert_eq!(st.map_books, vec![3]);
        // A type from a later version does not lose the rest of the file.
        let later = r#"{"vault_path":null,"map_books":[3],"map_type":"satellite"}"#;
        let st: Settings = serde_json::from_str(later).unwrap();
        assert_eq!(st.map_type, api::MapType::Atlas);
        assert_eq!(st.map_books, vec![3]);
    }

    #[test]
    fn a_settings_file_from_before_the_distance_unit_loads_with_kilometres() {
        let old = r#"{"vault_path":null,"map_books":[3]}"#;
        let st: Settings = serde_json::from_str(old).unwrap();
        assert_eq!(st.distance_unit, api::DistanceUnit::Kilometres);
        let later = r#"{"vault_path":null,"map_books":[3],"distance_unit":"leagues"}"#;
        let st: Settings = serde_json::from_str(later).unwrap();
        assert_eq!(st.distance_unit, api::DistanceUnit::Kilometres);
        assert_eq!(st.map_books, vec![3]);
    }

    #[test]
    fn a_settings_file_from_before_hidden_lanes_loads_with_nothing_hidden() {
        let old = r#"{"vault_path":null,"timeline_hidden_types":["place"]}"#;
        let st: Settings = serde_json::from_str(old).unwrap();
        assert!(st.timeline_hidden_lanes.is_empty());
    }

    #[test]
    fn hidden_lanes_round_trip_through_the_settings_file_per_vault() {
        let mut st = Settings::default();
        api::set_hidden_lanes(
            &mut st.timeline_hidden_lanes,
            "vault-a",
            vec!["paul".into()],
        );
        api::set_hidden_lanes(
            &mut st.timeline_hidden_lanes,
            "vault-b",
            vec!["ruth".into()],
        );
        let back: Settings = serde_json::from_str(&serde_json::to_string(&st).unwrap()).unwrap();
        assert_eq!(
            back.timeline_hidden_lanes["vault-a"],
            vec!["paul".to_string()]
        );
        assert_eq!(
            back.timeline_hidden_lanes["vault-b"],
            vec!["ruth".to_string()]
        );
    }

    #[test]
    fn entities_are_read_as_the_characters_they_stand_for() {
        let html = r#"<meta name="description" content="Faith &amp; works &#39;now&#39;">"#;
        assert_eq!(
            meta_content(html, "description").as_deref(),
            Some("Faith & works 'now'"),
        );
    }
}
