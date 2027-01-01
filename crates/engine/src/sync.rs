//! Conflict-free sync over any folder (ADR 0001).
//!
//! Every document is a Loro CRDT holding the full file text and a small
//! metadata map (path, deleted, merged, plain). Each device publishes a snapshot of every
//! document it has changed into `<vault>/.bible-study/sync/<device>/<id>.loro`
//! and never writes into another device's folder, so the cloud provider that
//! syncs the vault never sees a conflict. Importing another device's snapshot
//! merges its history; the merged text is then materialised back to the
//! markdown file, which restores edits the provider's last-writer-wins file
//! sync would otherwise have lost.
//!
//! Per-device state (device id, local snapshots, import manifest) lives in the
//! app data directory, never inside the vault.

mod cards;

use crate::canvas::{self, Canvas};
use crate::device_id::DeviceId;
use crate::document::is_usable_id;
use crate::Result;
use loro::{ExportMode, Frontiers, LoroDoc, LoroValue, UpdateOptions, ValueOrContainer, ID};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeSet, HashMap, HashSet};
use std::fs;
use std::ops::ControlFlow;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

pub const SYNC_DIR: &str = "sync";
const DEVICE_FILE: &str = "device.json";
/// Written by `p2p` beside the Vault's CRDT state; read here for the roster.
const ROSTER_FILE: &str = "pairing.json";
/// Which snapshot files this Device has imported, beside its CRDT state.
const IMPORTED_FILE: &str = "imported.json";

/// What a Device writes about itself into its sync folder, so other Devices
/// can name it ("synced from Paul's MacBook").
#[derive(Debug, Clone, Serialize, Deserialize)]
struct DeviceCard {
    name: String,
    platform: String,
}

/// A Device seen in the vault's sync folder.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DeviceInfo {
    pub id: String,
    pub name: String,
    pub platform: String,
    /// Newest snapshot in milliseconds since the epoch; 0 when none yet.
    pub last_snapshot: i64,
    pub is_self: bool,
}

/// A vault folder found while looking for one synced from another Device.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FoundVault {
    pub path: String,
    pub devices: Vec<DeviceInfo>,
}

/// This Device as other Devices see it: (name, platform).
pub fn this_device() -> (String, String) {
    let c = this_device_card();
    (c.name, c.platform)
}

fn this_device_card() -> DeviceCard {
    let os = std::env::consts::OS;
    #[cfg(not(target_os = "wasi"))]
    let host = hostname::get().ok().and_then(|h| h.into_string().ok());
    #[cfg(target_os = "wasi")]
    let host = None;
    DeviceCard {
        name: device_name(host, product_name(), os),
        platform: os.to_string(),
    }
}

/// A human name for this Device. Phones report a hostname of `localhost`, so
/// the product name (Android's `ro.product.*`) wins over the hostname, and a
/// meaningless hostname falls back to the platform.
pub fn device_name(hostname: Option<String>, product: Option<String>, os: &str) -> String {
    let clean = |s: Option<String>| {
        s.map(|s| s.trim().to_string()).filter(|s| {
            !s.is_empty()
                && !matches!(
                    s.to_ascii_lowercase().as_str(),
                    "localhost" | "unknown" | "android" | "device"
                )
        })
    };
    if let Some(p) = clean(product) {
        return p;
    }
    if let Some(h) = clean(hostname) {
        return h;
    }
    match os {
        "android" => "Android device",
        "ios" => "iPhone",
        "macos" => "Mac",
        "windows" => "Windows PC",
        "linux" => "Linux PC",
        _ => "device",
    }
    .to_string()
}

/// Android: the marketing name when the vendor sets one, else "<Manufacturer> <Model>".
#[cfg(target_os = "android")]
fn product_name() -> Option<String> {
    fn prop(key: &str) -> Option<String> {
        let out = std::process::Command::new("getprop")
            .arg(key)
            .output()
            .ok()?;
        let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
        (!s.is_empty()).then_some(s)
    }
    prop("ro.product.marketname")
        .or_else(|| prop("ro.product.vendor.marketname"))
        .or_else(|| {
            let model = prop("ro.product.model")?;
            Some(match prop("ro.product.manufacturer") {
                Some(m)
                    if !model
                        .to_ascii_lowercase()
                        .starts_with(&m.to_ascii_lowercase()) =>
                {
                    let mut c = m.chars();
                    let m = c
                        .next()
                        .map(|f| f.to_uppercase().collect::<String>() + c.as_str())
                        .unwrap_or(m);
                    format!("{m} {model}")
                }
                _ => model,
            })
        })
}

#[cfg(not(target_os = "android"))]
fn product_name() -> Option<String> {
    None
}

fn mtime_ms_of(p: &Path) -> i64 {
    fs::metadata(p)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Devices that have published into `<vault>/.bible-study/sync/`.
pub fn devices_in(vault_root: &Path, self_id: Option<&str>) -> Vec<DeviceInfo> {
    let dir = vault_root.join(crate::vault::HIDDEN_DIR).join(SYNC_DIR);
    let mut out = Vec::new();
    let Ok(entries) = fs::read_dir(&dir) else {
        return out;
    };
    for e in entries.flatten() {
        if !e.path().is_dir() {
            continue;
        }
        // Only a folder named by a Device id is a Device (#90).
        let Some(id) = DeviceId::parse(&e.file_name().to_string_lossy()) else {
            continue;
        };
        let id = String::from(id);
        let card: Option<DeviceCard> = fs::read_to_string(e.path().join(DEVICE_FILE))
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok());
        let mut last = 0;
        if let Ok(files) = fs::read_dir(e.path()) {
            for f in files.flatten() {
                if f.path().extension().is_some_and(|x| x == "loro") {
                    last = last.max(mtime_ms_of(&f.path()));
                }
            }
        }
        if last == 0 {
            last = mtime_ms_of(&e.path().join(DEVICE_FILE));
        }
        out.push(DeviceInfo {
            is_self: self_id == Some(id.as_str()),
            id,
            name: card.as_ref().map(|c| c.name.clone()).unwrap_or_default(),
            platform: card.map(|c| c.platform).unwrap_or_default(),
            last_snapshot: last,
        });
    }
    out.sort_by_key(|d| std::cmp::Reverse(d.last_snapshot));
    out
}

/// Vault folders under each of `roots`: the root itself and its direct
/// children. A folder is a vault when it contains `.bible-study/`.
pub fn find_vaults(roots: &[PathBuf], self_id: Option<&str>) -> Vec<FoundVault> {
    let mut out: Vec<FoundVault> = Vec::new();
    let mut consider = |p: PathBuf| {
        if p.join(crate::vault::HIDDEN_DIR).is_dir()
            && !out.iter().any(|v| v.path == p.to_string_lossy())
        {
            out.push(FoundVault {
                path: p.to_string_lossy().to_string(),
                devices: devices_in(&p, self_id),
            });
        }
    };
    for root in roots {
        if !root.is_dir() {
            continue;
        }
        consider(root.clone());
        if let Ok(entries) = fs::read_dir(root) {
            for e in entries.flatten() {
                if e.path().is_dir() {
                    consider(e.path());
                }
            }
        }
    }
    out
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RemoteChange {
    pub id: String,
    pub text: String,
    /// The text this Device's CRDT held before the import. A file equal to it
    /// holds nothing the merge has not already seen.
    pub before: String,
    /// The path this Device had recorded before the import.
    pub path_before: Option<String>,
    pub path: Option<String>,
    pub deleted: bool,
}

/// A named moment in a document's history (ADR 0007). Lives in the Loro
/// document itself, so it syncs with it.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Version {
    pub key: String,
    pub label: String,
    /// Unix milliseconds.
    pub created: i64,
    /// Hex-encoded Loro frontier.
    pub frontier: String,
}

/// One change in a document's history, for browsing unnamed history.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct HistoryPoint {
    pub frontier: String,
    /// Unix seconds, 0 when the change carries no timestamp.
    pub timestamp: i64,
    pub lamport: u32,
    pub peer: String,
    pub ops: usize,
}

const VERSIONS: &str = "versions";

/// The Composition's Board (ADR 0009), a map keyed by node and edge id so two
/// Devices moving two different nodes both win. Edge keys are prefixed to keep
/// them from colliding with node ids, which the spec does not forbid sharing.
const CANVAS: &str = "canvas";
const EDGE_PREFIX: &str = "e:";
/// The order nodes were read in, which is their z-index. Held as one key
/// because reordering is a whole-Board act, not a per-node one.
const CANVAS_ORDER: &str = "#order";
/// Root-level keys of the canvas file that the spec does not define.
const CANVAS_EXTRA: &str = "#extra";

/// Which Devices a paired Vault still trusts to publish into it.
///
/// A Device used to be trusted because a folder bearing its id sat in
/// `sync/`, which is how a retired phone kept its hold: its snapshots stayed
/// on every Device, and a later pairing round mirrored them onward, so
/// `apply_remote` materialised documents the Vault no longer had and
/// `publish_missing` republished them under the phone's new id. A folder is
/// not a claim; the pairing roster is (ADR 0014).
///
/// Read from the roster `p2p` keeps beside this Vault's CRDT state, so the
/// two cannot drift and no caller has to carry it. A Vault synced through a
/// plain folder (Syncthing, iCloud) has no roster at all, and `None` means
/// what it has always meant: trust every folder.
#[derive(Debug, Clone, Default)]
pub struct Roster {
    /// Device ids removed from the roster. Never forgotten, so a Device that
    /// returns is not trusted again by virtue of reappearing.
    ///
    /// Only removals are held. Trust is not a whitelist: a folder the roster
    /// has never heard of is how a folder-synced Vault looks, and how a Device
    /// paired while this one was offline looks before the memberships meet.
    /// Listing members here and trusting only them would stop both.
    removed: Vec<DeviceId>,
}

/// The part of `p2p::Membership` this module reads. Everything else in that
/// file is the pairing transport's business.
#[derive(Deserialize)]
struct RosterFile {
    /// Removed peers are recorded by node id too, and a node id is not a
    /// device id, so a removal has to name the device to reach its folder.
    #[serde(default, deserialize_with = "crate::device_id::lenient_list")]
    removed_devices: Vec<DeviceId>,
}

/// What this Device knows about whom it trusts in a Vault.
#[derive(Debug, Clone, Default)]
enum Trust {
    /// No roster: the Vault is not paired, and every folder is trusted.
    #[default]
    Unpaired,
    Paired(Roster),
    /// `pairing.json` is there but cannot be read (#66). A torn write would
    /// otherwise read as "not paired" and trust every folder again, retired
    /// ones included, so nothing from another Device is trusted until this
    /// Device is paired again.
    Damaged,
}

/// Why a paired Vault's sync is paused, as the user is told.
pub const ROSTER_DAMAGED: &str =
    "This Vault's pairing data (pairing.json) is damaged, so sync from other Devices is paused. Pair this Device again to resume.";

impl Roster {
    /// The roster beside a Vault's CRDT state.
    fn beside(crdt_dir: &Path) -> Trust {
        let Some(path) = crdt_dir.parent().map(|p| p.join(ROSTER_FILE)) else {
            return Trust::Unpaired;
        };
        let text = match fs::read_to_string(&path) {
            Ok(t) => t,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Trust::Unpaired,
            Err(_) => return Trust::Damaged,
        };
        match serde_json::from_str::<RosterFile>(&text) {
            Ok(f) => Trust::Paired(Roster {
                removed: f.removed_devices,
            }),
            Err(_) => Trust::Damaged,
        }
    }

    /// Record a Device as removed in the roster beside `crdt_dir`, creating
    /// the roster if the Vault has never paired.
    ///
    /// Eviction has to stick whether or not the pairing node happens to be
    /// running: the roster is what stops a folder being trusted, and a Vault
    /// whose sync is off is exactly where a stale folder sits unnoticed. When
    /// the node is running it raises the membership version itself, and a
    /// version this write does not touch is right — `merge` takes removals
    /// from either side regardless of version.
    fn retire(crdt_dir: &Path, device: &DeviceId) -> Result<()> {
        let Some(dir) = crdt_dir.parent() else {
            return Ok(());
        };
        let path = dir.join(ROSTER_FILE);
        // A roster that is there but unreadable is not overwritten: it holds
        // removals this Device can no longer see (#66).
        let doc: serde_json::Value = match fs::read_to_string(&path) {
            Ok(s) => serde_json::from_str(&s)
                .map_err(|_| crate::Error::Invalid(ROSTER_DAMAGED.into()))?,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => serde_json::json!({}),
            Err(e) => return Err(e.into()),
        };
        let mut doc = doc;
        if !doc.is_object() {
            return Err(crate::Error::Invalid(ROSTER_DAMAGED.into()));
        }
        let list = doc
            .as_object_mut()
            .expect("an object")
            .entry("removed_devices")
            .or_insert_with(|| serde_json::json!([]));
        let Some(arr) = list.as_array_mut() else {
            return Err(crate::Error::Invalid(
                "the pairing roster is malformed".into(),
            ));
        };
        if arr.iter().any(|d| d.as_str().is_some_and(|d| *device == d)) {
            return Ok(());
        }
        arr.push(serde_json::Value::String(device.to_string()));
        write_durable(&path, serde_json::to_string_pretty(&doc)?.as_bytes())?;
        Ok(())
    }

    /// Whether `device` may publish into this Vault.
    ///
    /// A removed Device never may. A Device the roster does not name is left
    /// alone rather than trusted or deleted: it is how a folder-synced Vault
    /// looks, and how a Device that paired while this one was offline looks
    /// before the memberships meet.
    fn trusts(&self, device: &DeviceId) -> bool {
        !self.removed.contains(device)
    }
}

/// The folder of `Sync::unsaved`, in the Vault's local state: one empty file
/// for each document, so noting one costs the same however many there are.
const UNSAVED: &str = "unsaved";

#[derive(Default, Serialize, Deserialize)]
struct Manifest {
    /// `snapshot_key` -> the stamp of the snapshot last imported.
    imported: HashMap<String, Stamp>,
    /// Documents with a snapshot `import_document` left to wait, or an import
    /// `put_back` undid. Kept across restarts: a file mended while the app was
    /// closed has to be recorded before the change that waited for it is
    /// imported.
    #[serde(default)]
    waiting: HashSet<String>,
}

/// What tells one state of a snapshot file from the next: mtime (ms) and length.
type Stamp = (i64, u64);

fn stamp_of(snapshot: &Path) -> std::io::Result<Stamp> {
    let meta = fs::metadata(snapshot)?;
    Ok((mtime_ms(snapshot), meta.len()))
}

/// A Device's snapshot of a document, as `Manifest::imported` names it.
fn snapshot_key(device: &DeviceId, id: &str) -> String {
    format!("{device}/{id}.loro")
}

pub struct Sync {
    device_id: DeviceId,
    peer: u64,
    vault_sync_dir: PathBuf,
    local_dir: PathBuf,
    docs: HashMap<String, LoroDoc>,
    manifest: Manifest,
    /// Which Devices this Vault trusts, when it is paired. Re-read on each
    /// import: `p2p` rewrites the roster whenever a peer is removed, and this
    /// Sync outlives that.
    roster: Trust,
    /// Documents whose published snapshot iCloud has evicted. Writing over a
    /// placeholder makes iCloud keep both files as a conflict, so the publish
    /// waits until the old snapshot is back (`flush_deferred`). The local
    /// snapshot is written, so nothing is lost meanwhile. Each of them is in
    /// `unsaved` too, which a restart keeps.
    deferred: HashSet<String>,
    /// Documents with a snapshot, local or published, that could not be
    /// written since their last change. Tried again by `flush_unsaved`, and by
    /// the next `record_local` or `record_canvas` even when nothing changed.
    /// Kept on disk (`UNSAVED`): after a restart the local snapshot may hold
    /// what the published one still lacks, with nothing else to tell.
    unsaved: BTreeSet<String>,
    /// Each document imported since the last `commit_imported`, in memory only,
    /// with `Manifest::imported` as it was for each snapshot.
    uncommitted: HashMap<String, Vec<(String, Option<Stamp>)>>,
    /// Those of them in `unsaved`, as they were before the import: what the
    /// disk refused is nowhere else for `put_back` to read.
    unsaved_before: HashMap<String, LoroDoc>,
    /// The import list changed since it was last written: a merge writes it
    /// once per batch (`end_merge`).
    manifest_dirty: bool,
    /// `Manifest::waiting` changed since the import list was last written: a
    /// merge step writes it at once, so a restart still knows what waits.
    waiting_dirty: bool,
    /// How many documents were checked for a missing snapshot, one by one,
    /// since this Sync opened: what a test counts to see that a save checks
    /// only the documents it wrote.
    snapshot_checks: usize,
}

fn mtime_ms(p: &Path) -> i64 {
    fs::metadata(p)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// A received snapshot's mtime, or when it reached this Device if that is
/// earlier. Pairing stamps a snapshot with the sender's clock, which may run
/// up to a day ahead (`config::clamp_stamp`); a file the user edits after the
/// snapshot arrived must still count as newer than it. The arrival is the
/// inode change time (set by the write and by setting the mtime), or the
/// creation time where there is none.
fn arrived_ms(p: &Path) -> i64 {
    let Ok(meta) = fs::metadata(p) else { return 0 };
    let since_epoch = |t: std::time::SystemTime| {
        t.duration_since(UNIX_EPOCH)
            .ok()
            .map(|d| d.as_millis() as i64)
    };
    let modified = meta.modified().ok().and_then(since_epoch).unwrap_or(0);
    #[cfg(unix)]
    let arrived = {
        use std::os::unix::fs::MetadataExt;
        Some(
            meta.ctime()
                .saturating_mul(1000)
                .saturating_add(meta.ctime_nsec() / 1_000_000),
        )
    };
    #[cfg(not(unix))]
    let arrived = meta.created().ok().and_then(since_epoch);
    arrived
        .filter(|&a| a > 0)
        .map_or(modified, |a| modified.min(a))
}

fn write_atomic(path: &Path, bytes: &[u8]) -> Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = path.with_extension(format!("tmp-{}", ulid::Ulid::new()));
    replace_with(&tmp, path, bytes)
}

/// Write `bytes` to `tmp` and move it over `path`. A write that fails leaves
/// no `tmp` behind: it may be tried again at every scan, on a disk that is full.
pub(crate) fn replace_with(tmp: &Path, path: &Path, bytes: &[u8]) -> Result<()> {
    let written = fs::write(tmp, bytes).and_then(|()| fs::rename(tmp, path));
    if written.is_err() {
        let _ = fs::remove_file(tmp);
    }
    Ok(written?)
}

/// [`write_atomic`], with the bytes flushed to disk before the rename, for the
/// small files whose loss costs more than the flush (#66): the pairing roster,
/// the node key, peer addresses, the device id. A crash or a power cut then
/// leaves the old file or the new one, never a torn one.
pub(crate) fn write_durable(path: &Path, bytes: &[u8]) -> Result<()> {
    use std::io::Write as _;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = path.with_extension(format!("tmp-{}", ulid::Ulid::new()));
    let written = (|| -> std::io::Result<()> {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(bytes)?;
        f.sync_all()?;
        fs::rename(&tmp, path)
    })();
    if written.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    Ok(written?)
}

fn map_string(doc: &LoroDoc, key: &str) -> Option<String> {
    match doc.get_map("meta").get(key) {
        Some(ValueOrContainer::Value(LoroValue::String(s))) => Some(s.to_string()),
        _ => None,
    }
}

/// The meta key a Merge leaves beside `deleted`: the digest of the text the
/// removed page had then. Older app versions never read it.
const MERGED: &str = "merged";

/// The meta key an ordinary deletion leaves beside `deleted`, so it still wins
/// where it meets the mark of a Merge made at the same time on another Device
/// (it cannot clear a mark it has not seen). Older app versions neither write
/// nor read it.
const PLAIN: &str = "plain";

fn text_digest(text: &str) -> String {
    hex::encode(Sha256::digest(text.as_bytes()))
}

/// Whether the document is gone. An ordinary deletion is one whatever else
/// reaches the document. A page only a Merge removed comes back once its
/// text is no longer the one the Merge removed: another Device's edit, made
/// before it saw the Merge, has reached it. Worked out the same on every
/// Device from the merged state, so nothing needs writing for it.
fn is_deleted(doc: &LoroDoc) -> bool {
    map_bool(doc, "deleted")
        && match map_string(doc, MERGED) {
            Some(digest) if !map_bool(doc, PLAIN) => {
                digest == text_digest(&doc.get_text("body").to_string())
            }
            _ => true,
        }
}

fn map_bool(doc: &LoroDoc, key: &str) -> bool {
    matches!(
        doc.get_map("meta").get(key),
        Some(ValueOrContainer::Value(LoroValue::Bool(true)))
    )
}

impl Sync {
    /// `device_dir` holds the device id (shared by all vaults on this device);
    /// `vault_local_dir` holds this vault's local CRDT state.
    pub fn open(vault_root: &Path, device_dir: &Path, vault_local_dir: &Path) -> Result<Sync> {
        fs::create_dir_all(device_dir)?;
        let id_path = device_dir.join("device.id");
        let device_id = match fs::read_to_string(&id_path)
            .ok()
            .and_then(|s| DeviceId::parse(s.trim()))
        {
            Some(id) => id,
            None => {
                let id = DeviceId::generate();
                write_durable(&id_path, id.as_str().as_bytes())?;
                id
            }
        };
        let digest = Sha256::digest(device_id.as_str().as_bytes());
        let peer = u64::from_le_bytes(digest[..8].try_into().unwrap()) | 1;
        let local_dir = vault_local_dir.join("crdt");
        fs::create_dir_all(&local_dir)?;
        let unsaved = fs::read_dir(local_dir.join(UNSAVED))
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|e| {
                let name = e.file_name().to_string_lossy().to_string();
                name.strip_suffix(".unsaved").map(str::to_string)
            })
            .filter(|id| is_usable_id(id))
            .collect();
        let manifest = fs::read_to_string(local_dir.join(IMPORTED_FILE))
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        let vault_sync_dir = vault_root.join(crate::vault::HIDDEN_DIR).join(SYNC_DIR);
        // Announce this Device to the others (name + platform); harmless if it fails.
        let mine = vault_sync_dir.join(&device_id);
        if fs::create_dir_all(&mine).is_ok() {
            if let Ok(json) = serde_json::to_string_pretty(&this_device_card()) {
                let _ = fs::write(mine.join(DEVICE_FILE), json);
            }
        }
        let roster = Roster::beside(&local_dir);
        Ok(Sync {
            device_id,
            peer,
            vault_sync_dir,
            local_dir,
            docs: HashMap::new(),
            manifest,
            roster,
            deferred: Default::default(),
            uncommitted: HashMap::new(),
            unsaved_before: HashMap::new(),
            unsaved,
            manifest_dirty: false,
            waiting_dirty: false,
            snapshot_checks: 0,
        })
    }

    /// Every Device that has published into this vault, newest first.
    pub fn devices(&self) -> Vec<DeviceInfo> {
        let root = self
            .vault_sync_dir
            .parent()
            .and_then(|p| p.parent())
            .map(Path::to_path_buf)
            .unwrap_or_default();
        devices_in(&root, Some(self.device_id.as_str()))
    }

    pub fn device_id(&self) -> &str {
        self.device_id.as_str()
    }

    /// Whether a folder in `sync/` may be read from. Untrusted folders are
    /// left on disk untouched; removing them is a separate, deliberate act.
    fn trusts(&self, device: &DeviceId) -> bool {
        match &self.roster {
            Trust::Unpaired => true,
            Trust::Paired(r) => r.trusts(device),
            Trust::Damaged => false,
        }
    }

    /// Every other Device's folder in `sync/`, by id. A folder whose name is
    /// not a Device id is no Device's and is never read (#90); one whose name
    /// spells this Device's id in any case is this Device's own.
    fn other_device_dirs(&self) -> Vec<(DeviceId, PathBuf)> {
        let Ok(entries) = fs::read_dir(&self.vault_sync_dir) else {
            return Vec::new();
        };
        entries
            .flatten()
            .filter_map(|e| Some((DeviceId::parse(&e.file_name().to_string_lossy())?, e.path())))
            .filter(|(id, _)| *id != self.device_id)
            .collect()
    }

    fn local_snapshot_path(&self, id: &str) -> PathBuf {
        self.local_dir.join(format!("{id}.loro"))
    }

    fn published_path(&self, id: &str) -> PathBuf {
        self.vault_sync_dir
            .join(&self.device_id)
            .join(format!("{id}.loro"))
    }

    /// Make `doc` one this Device writes to.
    fn set_up(&self, doc: &LoroDoc) {
        let _ = doc.set_peer_id(self.peer);
        doc.set_record_timestamp(true);
        // Every save is its own change, so history can be browsed save by save.
        doc.set_change_merge_interval(-1);
    }

    fn doc(&mut self, id: &str) -> &LoroDoc {
        if !self.docs.contains_key(id) {
            let doc = LoroDoc::new();
            self.set_up(&doc);
            if let Ok(bytes) = fs::read(self.local_snapshot_path(id)) {
                let _ = doc.import(&bytes);
                let _ = doc.set_peer_id(self.peer);
            }
            self.docs.insert(id.to_string(), doc);
        }
        &self.docs[id]
    }

    fn persist(&mut self, id: &str, publish: bool) -> Result<()> {
        let done = self.write_snapshots(id, publish);
        match done {
            // Written here only: the others may still miss an earlier change.
            Ok(()) if !publish => {}
            Ok(()) => self.set_unsaved(id, self.deferred.contains(id)),
            Err(_) => {
                // The local snapshot may be what failed: not only waiting.
                self.deferred.remove(id);
                self.set_unsaved(id, true);
            }
        }
        done
    }

    fn set_unsaved(&mut self, id: &str, unsaved: bool) {
        let dir = self.local_dir.join(UNSAVED);
        let marker = dir.join(format!("{id}.unsaved"));
        if unsaved {
            self.unsaved.insert(id.to_string());
            // What the caller hears about is the write that failed, not this
            // one. It is tried at each failure: until the marker is there, the
            // retry lasts only until the app is closed.
            if is_usable_id(id) && !marker.exists() {
                let _ = fs::create_dir_all(&dir).and_then(|()| fs::write(marker, b""));
            }
        } else if self.unsaved.remove(id) {
            let _ = fs::remove_file(marker);
        }
    }

    /// Whether `id` is written here and only its publish is held back.
    fn waits_for_icloud(&self, id: &str) -> bool {
        self.deferred.contains(id) && crate::cloud::is_evicted(&self.published_path(id))
    }

    /// Whether writing `id` failed, and may work now.
    fn to_retry(&self, id: &str) -> bool {
        self.unsaved.contains(id) && !self.waits_for_icloud(id)
    }

    /// Write again the snapshots that could not be written, a deleted
    /// document's included: no file is left to lead a scan back to it.
    pub fn flush_unsaved(&mut self) {
        for id in self.unsaved.clone() {
            if self.waits_for_icloud(&id) {
                // Nothing to write but the marker, if the disk refused it.
                self.set_unsaved(&id, true);
                continue;
            }
            let held = self.docs.contains_key(&id);
            if map_string(self.doc(&id), "path").is_none() {
                // Nothing of it could be read here, so there is nothing to
                // write, least of all over a snapshot that cannot be read just
                // now. Its file, if it has one, is recorded by a scan.
                if !held {
                    self.docs.remove(&id);
                }
                if !self.known(&id) {
                    self.set_unsaved(&id, false);
                }
                continue;
            }
            if let Err(e) = self.persist(&id, true) {
                eprintln!("could not save the history of {id}: {e}");
            }
        }
    }

    fn write_snapshots(&mut self, id: &str, publish: bool) -> Result<()> {
        // `document::parse` gives out no such id; a last check before writing.
        if !is_usable_id(id) {
            return Err(crate::Error::Invalid(format!("not a usable id: {id:?}")));
        }
        let doc = &self.docs[id];
        doc.commit();
        let bytes = doc
            .export(ExportMode::Snapshot)
            .map_err(|e| crate::Error::Invalid(e.to_string()))?;
        write_atomic(&self.local_snapshot_path(id), &bytes)?;
        if publish {
            let published = self.published_path(id);
            if crate::cloud::is_evicted(&published) {
                self.deferred.insert(id.to_string());
            } else {
                write_atomic(&published, &bytes)?;
                self.deferred.remove(id);
            }
        }
        Ok(())
    }

    /// Publish what `persist` had to hold back, for each document whose
    /// evicted snapshot iCloud has since brought back. One that fails is left
    /// to `flush_unsaved`, and stops no other.
    fn flush_deferred(&mut self) {
        let ready: Vec<String> = self
            .deferred
            .iter()
            .filter(|id| !crate::cloud::is_evicted(&self.published_path(id)))
            .cloned()
            .collect();
        for id in &ready {
            self.doc(id);
            if let Err(e) = self.persist(id, true) {
                eprintln!("could not save the history of {id}: {e}");
            }
        }
    }

    /// The text this device's CRDT currently holds, if the document is known.
    pub fn text_of(&mut self, id: &str) -> Option<String> {
        if !self.docs.contains_key(id) && !self.local_snapshot_path(id).exists() {
            return None;
        }
        let doc = self.doc(id);
        let t = doc.get_text("body");
        if t.is_empty() && map_string(doc, "path").is_none() {
            return None;
        }
        Some(t.to_string())
    }

    /// Whether this Device has ever published a snapshot for `id`.
    pub fn is_published(&self, id: &str) -> bool {
        // An evicted snapshot is published; iCloud is holding it.
        crate::cloud::occupied(&self.published_path(id))
    }

    /// Whether `id` is missing a snapshot: no trusted Device's folder in the
    /// Vault holds one, this Device's included. A document another Device
    /// published is not published again under this Device's name; one only
    /// a removed Device had published is. Counted ([`Sync::snapshot_checks`]).
    pub fn is_missing(&mut self, id: &str) -> bool {
        self.snapshot_checks += 1;
        if self.is_published(id) {
            return false;
        }
        let name = format!("{id}.loro");
        !self
            .other_device_dirs()
            .into_iter()
            .any(|(dev, dir)| self.trusts(&dev) && crate::cloud::occupied(&dir.join(&name)))
    }

    /// Every document some trusted Device's folder holds a snapshot of,
    /// this Device's included, read once for the whole Vault. The roster is
    /// read again first: a removal may have landed since this Sync opened.
    pub fn published_somewhere(&mut self) -> std::collections::HashSet<String> {
        self.roster = Roster::beside(&self.local_dir);
        let mut dirs = vec![self.vault_sync_dir.join(&self.device_id)];
        dirs.extend(
            self.other_device_dirs()
                .into_iter()
                .filter(|(dev, _)| self.trusts(dev))
                .map(|(_, dir)| dir),
        );
        let mut out = std::collections::HashSet::new();
        for dir in dirs {
            let Ok(entries) = fs::read_dir(&dir) else {
                continue;
            };
            for e in entries.flatten() {
                let path = e.path();
                // An evicted snapshot is there; iCloud is holding it.
                let path = crate::cloud::original_of(&path).unwrap_or(path);
                if let Some(id) = path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .and_then(|n| n.strip_suffix(".loro"))
                {
                    out.insert(id.to_string());
                }
            }
        }
        out
    }

    /// How many documents [`Sync::is_missing`] has checked since this Sync
    /// opened.
    pub fn snapshot_checks(&self) -> usize {
        self.snapshot_checks
    }

    /// Record the text like `record_local`, then make sure the published
    /// snapshot exists even when nothing changed (a lost or never-written file).
    pub fn republish(&mut self, id: &str, text: &str, path: &str) -> Result<()> {
        if !self.record_local(id, text, path)? {
            self.persist(id, true)?;
        }
        Ok(())
    }

    /// Record the current file text and path as this device's state. No-op (and
    /// no publish) when nothing changed, unless an earlier write failed.
    pub fn record_local(&mut self, id: &str, text: &str, path: &str) -> Result<bool> {
        // Recorded as this Device's own, the same words would merge in twice.
        let already_said = self.waiting_says(id, text);
        let doc = self.doc(id);
        let body = doc.get_text("body");
        let meta = doc.get_map("meta");
        let mut changed = false;
        if !already_said && body.to_string() != text {
            body.update(text, UpdateOptions::default())
                .map_err(|e| crate::Error::Invalid(e.to_string()))?;
            changed = true;
        }
        if map_string(doc, "path").as_deref() != Some(path) {
            meta.insert("path", path)
                .map_err(|e| crate::Error::Invalid(e.to_string()))?;
            changed = true;
        }
        if map_bool(doc, "deleted") {
            meta.insert("deleted", false)
                .map_err(|e| crate::Error::Invalid(e.to_string()))?;
            changed = true;
        }
        for mark in [MERGED, PLAIN] {
            if meta.get(mark).is_some() {
                meta.delete(mark)
                    .map_err(|e| crate::Error::Invalid(e.to_string()))?;
                changed = true;
            }
        }
        if changed || self.to_retry(id) {
            self.persist(id, true)?;
        }
        Ok(changed)
    }

    fn known(&self, id: &str) -> bool {
        self.docs.contains_key(id) || self.local_snapshot_path(id).exists()
    }

    /// The Board this device's CRDT currently holds for a Composition.
    ///
    /// Stored as a map keyed by node and edge id rather than as text: two
    /// Devices dragging two different nodes touch two different keys and both
    /// win, where a text CRDT over JSON would interleave into an invalid file
    /// (ADR 0009). Two Devices dragging the *same* node fall to Loro's per-key
    /// last-writer-wins, which is the right answer for a coordinate.
    pub fn canvas_of(&mut self, id: &str) -> Option<Canvas> {
        if !self.known(id) {
            return None;
        }
        canvas_in(self.doc(id))
    }

    /// The Board at a frontier (a Version's or a history point's), so a
    /// Version covers the talk and its Board as one moment (PLAN §17.17).
    pub fn canvas_at(&mut self, id: &str, frontier_hex: &str) -> Result<Option<Canvas>> {
        if !self.known(id) {
            return Ok(None);
        }
        let bytes = hex::decode(frontier_hex).map_err(|e| crate::Error::Invalid(e.to_string()))?;
        let f = Frontiers::decode(&bytes).map_err(|e| crate::Error::Invalid(e.to_string()))?;
        let doc = self.doc(id);
        doc.commit();
        let old = doc
            .fork_at(&f)
            .map_err(|e| crate::Error::Invalid(e.to_string()))?;
        Ok(canvas_in(&old))
    }
}

/// Read a Board out of a Loro document's `canvas` map.
///
/// Free-standing so it can read a fork as easily as the live document, which
/// is what makes a Board recoverable at a Version's frontier.
fn canvas_in(doc: &LoroDoc) -> Option<Canvas> {
    let m = match doc.get_map(CANVAS).get_value() {
        LoroValue::Map(m) => m,
        _ => return None,
    };
    if m.is_empty() {
        return None;
    }
    let str_at = |key: &str| match m.get(key) {
        Some(LoroValue::String(s)) => Some(s.to_string()),
        _ => None,
    };
    // The order key is the z-index; ids it does not name are appended in
    // map order so a node added by another Device is never dropped.
    let order: Vec<String> = str_at(CANVAS_ORDER)
        .and_then(|s| serde_json::from_str::<Vec<String>>(&s).ok())
        .unwrap_or_default();
    let mut nodes: Vec<canvas::Node> = Vec::new();
    let mut edges: Vec<canvas::Edge> = Vec::new();
    let mut seen: Vec<String> = Vec::new();
    let push = |key: &str, nodes: &mut Vec<canvas::Node>, edges: &mut Vec<canvas::Edge>| {
        let Some(raw) = (match m.get(key) {
            Some(LoroValue::String(s)) => Some(s.to_string()),
            _ => None,
        }) else {
            return;
        };
        if let Some(eid) = key.strip_prefix(EDGE_PREFIX) {
            if let Ok(mut e) = serde_json::from_str::<canvas::Edge>(&raw) {
                e.id = eid.to_string();
                edges.push(e);
            }
        } else if let Ok(mut n) = serde_json::from_str::<canvas::Node>(&raw) {
            n.id = key.to_string();
            nodes.push(n);
        }
    };
    for key in &order {
        if m.contains_key(key.as_str()) {
            push(key, &mut nodes, &mut edges);
            seen.push(key.clone());
        }
    }
    for key in m.keys() {
        if key == CANVAS_ORDER || key == CANVAS_EXTRA || seen.contains(key) {
            continue;
        }
        push(key, &mut nodes, &mut edges);
    }
    let extra: serde_json::Map<String, serde_json::Value> = str_at(CANVAS_EXTRA)
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    // Bookkeeping keys alone are not a Board: a Composition whose every
    // node was deleted has none, the same as one that never had one.
    if nodes.is_empty() && edges.is_empty() && extra.is_empty() {
        return None;
    }
    Some(Canvas {
        nodes,
        edges,
        extra,
    })
}

impl Sync {
    /// Fold a Board into the CRDT, node by node.
    ///
    /// This is the structural reconcile the plan requires for external edits
    /// (PLAN §17.14): whatever the source — this app's editor or Obsidian
    /// writing the `.canvas` file — the incoming Board is diffed against the
    /// map and only genuine differences are written, so an untouched node
    /// records no operation and a concurrent remote edit to it survives.
    /// Returns whether anything changed.
    pub fn record_canvas(&mut self, id: &str, canvas: &Canvas) -> Result<bool> {
        let doc = self.doc(id);
        let map = doc.get_map(CANVAS);
        let current = match map.get_value() {
            LoroValue::Map(m) => m,
            _ => Default::default(),
        };
        let at = |key: &str| match current.get(key) {
            Some(LoroValue::String(s)) => Some(s.to_string()),
            _ => None,
        };
        let mut changed = false;
        let mut wanted: Vec<String> = Vec::new();

        for n in &canvas.nodes {
            let key = n.id.clone();
            let json = serde_json::to_string(n)?;
            if at(&key).as_deref() != Some(json.as_str()) {
                map.insert(&key, json)
                    .map_err(|e| crate::Error::Invalid(e.to_string()))?;
                changed = true;
            }
            wanted.push(key);
        }
        for e in &canvas.edges {
            let key = format!("{EDGE_PREFIX}{}", e.id);
            let json = serde_json::to_string(e)?;
            if at(&key).as_deref() != Some(json.as_str()) {
                map.insert(&key, json)
                    .map_err(|e| crate::Error::Invalid(e.to_string()))?;
                changed = true;
            }
            wanted.push(key);
        }
        // A key the incoming Board no longer carries was deleted on this
        // Device. Deleting it here is what lets the deletion reach the others.
        for key in current.keys() {
            if key == CANVAS_ORDER || key == CANVAS_EXTRA || wanted.contains(key) {
                continue;
            }
            map.delete(key)
                .map_err(|e| crate::Error::Invalid(e.to_string()))?;
            changed = true;
        }

        let order = serde_json::to_string(
            &canvas
                .nodes
                .iter()
                .map(|n| n.id.clone())
                .collect::<Vec<_>>(),
        )?;
        // Recording an empty Board into a map that holds nothing must leave it
        // empty: a Composition whose Board tab was merely opened has no Board,
        // and writing the order key alone would make `canvas_of` claim one.
        let empty_noop = canvas.is_empty() && current.is_empty();
        if !empty_noop && at(CANVAS_ORDER).as_deref() != Some(order.as_str()) {
            map.insert(CANVAS_ORDER, order)
                .map_err(|e| crate::Error::Invalid(e.to_string()))?;
            changed = true;
        }
        let extra = serde_json::to_string(&canvas.extra)?;
        let extra_absent = canvas.extra.is_empty() && at(CANVAS_EXTRA).is_none();
        if !extra_absent && at(CANVAS_EXTRA).as_deref() != Some(extra.as_str()) {
            map.insert(CANVAS_EXTRA, extra)
                .map_err(|e| crate::Error::Invalid(e.to_string()))?;
            changed = true;
        }

        if changed || self.to_retry(id) {
            self.persist(id, true)?;
        }
        Ok(changed)
    }

    /// Named Versions of a document, newest first.
    pub fn versions(&mut self, id: &str) -> Vec<Version> {
        if !self.known(id) {
            return vec![];
        }
        let doc = self.doc(id);
        let mut out: Vec<Version> = match doc.get_map(VERSIONS).get_value() {
            LoroValue::Map(m) => m
                .values()
                .filter_map(|v| match v {
                    LoroValue::String(s) => serde_json::from_str::<Version>(s).ok(),
                    _ => None,
                })
                .collect(),
            _ => vec![],
        };
        out.sort_by(|a, b| b.created.cmp(&a.created).then(a.key.cmp(&b.key)));
        out
    }

    /// Label the document's current state as a Version.
    pub fn save_version(&mut self, id: &str, label: &str) -> Result<Version> {
        if !self.known(id) {
            return Err(crate::Error::Invalid(format!("no history for {id}")));
        }
        let doc = self.doc(id);
        doc.commit();
        let frontier = hex::encode(doc.oplog_frontiers().encode());
        let created = std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        let v = Version {
            key: ulid::Ulid::new().to_string(),
            label: label.trim().to_string(),
            created,
            frontier,
        };
        doc.get_map(VERSIONS)
            .insert(&v.key, serde_json::to_string(&v)?)
            .map_err(|e| crate::Error::Invalid(e.to_string()))?;
        self.persist(id, true)?;
        Ok(v)
    }

    pub fn delete_version(&mut self, id: &str, key: &str) -> Result<()> {
        if !self.known(id) {
            return Ok(());
        }
        let doc = self.doc(id);
        doc.get_map(VERSIONS)
            .delete(key)
            .map_err(|e| crate::Error::Invalid(e.to_string()))?;
        self.persist(id, true)
    }

    /// The document's text at a frontier (a Version's or a history point's).
    pub fn text_at(&mut self, id: &str, frontier_hex: &str) -> Result<String> {
        if !self.known(id) {
            return Err(crate::Error::Invalid(format!("no history for {id}")));
        }
        let bytes = hex::decode(frontier_hex).map_err(|e| crate::Error::Invalid(e.to_string()))?;
        let f = Frontiers::decode(&bytes).map_err(|e| crate::Error::Invalid(e.to_string()))?;
        let doc = self.doc(id);
        doc.commit();
        let old = doc
            .fork_at(&f)
            .map_err(|e| crate::Error::Invalid(e.to_string()))?;
        Ok(old.get_text("body").to_string())
    }

    /// Every change in the document's history, newest first.
    pub fn history(&mut self, id: &str) -> Result<Vec<HistoryPoint>> {
        if !self.known(id) {
            return Ok(vec![]);
        }
        let doc = self.doc(id);
        doc.commit();
        let ids: Vec<ID> = doc.oplog_frontiers().iter().collect();
        let mut out = Vec::new();
        doc.travel_change_ancestors(&ids, &mut |c| {
            let end = ID::new(c.id.peer, c.id.counter + c.len as i32 - 1);
            out.push(HistoryPoint {
                frontier: hex::encode(Frontiers::from_id(end).encode()),
                timestamp: c.timestamp,
                lamport: c.lamport,
                peer: c.id.peer.to_string(),
                ops: c.len,
            });
            ControlFlow::Continue(())
        })
        .map_err(|e| crate::Error::Invalid(format!("{e:?}")))?;
        out.sort_by(|a, b| {
            b.timestamp
                .cmp(&a.timestamp)
                .then(b.lamport.cmp(&a.lamport))
                .then(a.peer.cmp(&b.peer))
        });
        Ok(out)
    }

    /// An ordinary deletion: it wins over an edit another Device made
    /// meanwhile, and over a Merge that removed the page meanwhile. Of a page
    /// a Merge removed and an edit brought back too.
    pub fn record_delete(&mut self, id: &str) -> Result<()> {
        let doc = self.doc(id);
        let meta = doc.get_map("meta");
        // Gone by a Merge alone is not enough: an edit could undo that.
        if is_deleted(doc) && (map_bool(doc, PLAIN) || meta.get(MERGED).is_none()) {
            return Ok(());
        }
        meta.insert("deleted", true)
            .map_err(|e| crate::Error::Invalid(e.to_string()))?;
        meta.insert(PLAIN, true)
            .map_err(|e| crate::Error::Invalid(e.to_string()))?;
        if meta.get(MERGED).is_some() {
            meta.delete(MERGED)
                .map_err(|e| crate::Error::Invalid(e.to_string()))?;
        }
        self.persist(id, true)
    }

    /// A page a Merge removed (ADR 0032): deleted, unless another Device's
    /// edit made meanwhile reaches it, which brings the page back. Recorded
    /// as an ordinary deletion plus the text it removed (`MERGED`), so a
    /// Device that does not know the mark takes it for a deletion.
    pub fn record_merged(&mut self, id: &str) -> Result<()> {
        let doc = self.doc(id);
        if is_deleted(doc) {
            return Ok(());
        }
        let digest = text_digest(&doc.get_text("body").to_string());
        let meta = doc.get_map("meta");
        meta.insert("deleted", true)
            .map_err(|e| crate::Error::Invalid(e.to_string()))?;
        meta.insert(MERGED, digest)
            .map_err(|e| crate::Error::Invalid(e.to_string()))?;
        // Left over from a deletion taken back meanwhile.
        if meta.get(PLAIN).is_some() {
            meta.delete(PLAIN)
                .map_err(|e| crate::Error::Invalid(e.to_string()))?;
        }
        self.persist(id, true)
    }

    /// Newest time among other devices' published snapshots for `id`, for
    /// telling a stale copy of the file from one edited since: the snapshot's
    /// mtime, but never later than when it reached this Device. A snapshot
    /// that waits to be imported counts as the one imported before it: this
    /// Device's merged text holds nothing newer.
    pub fn remote_mtime(&self, id: &str) -> Option<i64> {
        let mut best = None;
        for (dev, dir) in self.other_device_dirs() {
            if !self.trusts(&dev) {
                continue;
            }
            let p = dir.join(format!("{id}.loro"));
            if p.is_file() {
                let mut m = arrived_ms(&p);
                if self.manifest.waiting.contains(id) {
                    match self.manifest.imported.get(&snapshot_key(&dev, id)) {
                        Some((imported, _)) => m = m.min(*imported),
                        None => continue,
                    }
                }
                best = Some(best.map_or(m, |b: i64| b.max(m)));
            }
        }
        best
    }

    /// This Device's own folder in the Vault, for leaving it.
    fn own_dir(&self) -> PathBuf {
        self.vault_sync_dir.join(&self.device_id)
    }

    /// Withdraw this Device from the Vault's sync folder: its published
    /// snapshots go, so no other Device keeps mirroring them.
    ///
    /// Only the shared folder is touched. The per-Device CRDT state is the
    /// Vault's to remove, after the roster has been written — a crash between
    /// the two should leave a Vault that still syncs, not a folder whose
    /// history is gone.
    pub fn withdraw(&mut self) -> Result<()> {
        let dir = self.own_dir();
        if dir.is_dir() {
            fs::remove_dir_all(&dir)?;
        }
        self.docs.clear();
        Ok(())
    }

    /// Stop holding a Device's snapshots in this Vault: record it as retired
    /// in the roster, delete its folder, and forget every file of its this
    /// Device had imported.
    ///
    /// The roster entry is what makes this stick. Deleting the folder alone
    /// would leave it to be restored by the next peer that has not heard of
    /// the removal, or by a cloud provider putting it back.
    ///
    /// Forgetting the import manifest entries matters as much as the delete.
    /// The manifest skips a file whose (mtime, len) it has already seen, so a
    /// folder that came back — a cloud provider restoring it, a peer that had
    /// not merged the removal yet — would be silently skipped rather than
    /// re-examined, and a Device could never be cleanly re-paired.
    ///
    /// Refuses to forget this Device: leaving a Vault is `Vault::leave`, which
    /// has its own order to keep.
    ///
    /// `device` must be a Device id (#82). The folder deleted is a direct
    /// child of `sync/` found by listing it, never a path built from the name,
    /// and a symlink there is unlinked rather than followed.
    pub fn forget_device(&mut self, device: &str) -> Result<bool> {
        let device = DeviceId::parse(device)
            .ok_or_else(|| crate::Error::Invalid(format!("not a device id: {device:?}")))?;
        if device == self.device_id {
            return Err(crate::Error::Invalid(
                "a Device cannot forget itself; leave the Vault instead".into(),
            ));
        }
        // The roster first: it is what keeps the folder from being trusted if
        // it comes back, and it must outlive a crash between the two steps.
        Roster::retire(&self.local_dir, &device)?;
        self.roster = Roster::beside(&self.local_dir);
        let mut existed = false;
        for (id, dir) in self.other_device_dirs() {
            if id != device {
                continue;
            }
            let Ok(meta) = fs::symlink_metadata(&dir) else {
                continue;
            };
            if meta.file_type().is_symlink() {
                fs::remove_file(&dir)?;
            } else if meta.is_dir() {
                fs::remove_dir_all(&dir)?;
                existed = true;
            }
        }
        let prefix = format!("{device}/");
        let before = self.manifest.imported.len();
        self.manifest
            .imported
            .retain(|k, _| !k.starts_with(&prefix));
        if self.manifest.imported.len() != before {
            self.write_manifest()?;
        }
        Ok(existed)
    }

    /// Whether a change of `id` waits for its file (`Manifest::waiting`).
    pub(crate) fn is_waiting(&self, id: &str) -> bool {
        self.manifest.waiting.contains(id)
    }

    /// The documents with a waiting snapshot.
    pub(crate) fn waiting_ids(&self) -> Vec<String> {
        self.manifest.waiting.iter().cloned().collect()
    }

    /// The path this Device last recorded for `id`.
    pub(crate) fn recorded_path(&mut self, id: &str) -> Option<String> {
        map_string(self.doc(id), "path")
    }

    fn set_waiting(&mut self, id: &str, waits: bool) {
        let changed = match waits {
            true => self.manifest.waiting.insert(id.to_string()),
            false => self.manifest.waiting.remove(id),
        };
        if changed {
            self.waiting_dirty = true;
            self.manifest_dirty = true;
        }
    }

    /// Whether a snapshot waiting for `id` holds exactly `text`: the provider
    /// brought the other Device's file, and importing says the rest. One
    /// imported before says nothing: the user went back to that text.
    fn waiting_says(&self, id: &str, text: &str) -> bool {
        self.manifest.waiting.contains(id)
            && self.other_device_dirs().iter().any(|(dev, dir)| {
                self.is_unread(dev, dir, id) && self.snapshot_says(dev, dir, id, text)
            })
    }

    /// Whether a snapshot imported since the last `commit_imported` holds exactly
    /// `text`. The merge has all of it, and maybe another Device's edit too.
    pub fn just_imported(&self, id: &str, text: &str) -> bool {
        self.uncommitted.get(id).is_some_and(|stamps| {
            self.other_device_dirs().iter().any(|(dev, dir)| {
                let key = snapshot_key(dev, id);
                stamps.iter().any(|(k, _)| *k == key) && self.snapshot_says(dev, dir, id, text)
            })
        })
    }

    fn snapshot_says(&self, dev: &DeviceId, dir: &Path, id: &str, text: &str) -> bool {
        let doc = LoroDoc::new();
        self.trusts(dev)
            && fs::read(dir.join(format!("{id}.loro"))).is_ok_and(|b| doc.import(&b).is_ok())
            && doc.get_text("body").to_string() == text
    }

    /// Whether a snapshot is waiting, left by `import_document` or `put_back`.
    pub fn changes_waiting(&self) -> bool {
        !self.manifest.waiting.is_empty()
    }

    /// Make ready for a merge: an import an earlier merge left unsaved is put
    /// back, a removal may have landed since this Sync opened, and an evicted
    /// snapshot iCloud has brought back can go out. False when there is no
    /// sync folder to merge from.
    pub(crate) fn begin_merge(&mut self) -> bool {
        for id in self.uncommitted.keys().cloned().collect::<Vec<_>>() {
            self.put_back(&id);
        }
        if !self.vault_sync_dir.is_dir() {
            return false;
        }
        self.roster = Roster::beside(&self.local_dir);
        self.flush_deferred();
        true
    }

    /// Every trusted Device's snapshot not imported as it is now: the full
    /// comparison, for opening a Vault and for folder sync.
    pub(crate) fn unimported(&self) -> Vec<Arrived> {
        let mut out = Vec::new();
        for (dev, dir) in self.other_device_dirs() {
            if !dir.is_dir() || !self.trusts(&dev) {
                continue;
            }
            // One that cannot be read holds back none of the others.
            let Ok(entries) = fs::read_dir(&dir) else {
                continue;
            };
            for f in entries.flatten() {
                let name = f.file_name().to_string_lossy().to_string();
                let Some(id) = name.strip_suffix(".loro").filter(|id| is_usable_id(id)) else {
                    continue;
                };
                let Ok(stamp) = stamp_of(&f.path()) else {
                    continue;
                };
                if self.manifest.imported.get(&snapshot_key(&dev, id)) != Some(&stamp) {
                    out.push(Arrived::new(dev.as_str(), id));
                }
            }
        }
        out
    }

    /// Whether a trusted Device's snapshot of `id` is here and not imported
    /// as it is now: the merge has yet to take it in, so this CRDT's text is
    /// not the document's latest.
    pub fn awaits_import(&self, id: &str) -> bool {
        self.snapshots_of(id).iter().any(|(key, path)| {
            stamp_of(path).is_ok_and(|stamp| self.manifest.imported.get(key) != Some(&stamp))
        })
    }

    /// Every trusted Device's snapshot file of `id` there is, by its key in
    /// `Manifest::imported`.
    fn snapshots_of(&self, id: &str) -> Vec<(String, PathBuf)> {
        self.other_device_dirs()
            .into_iter()
            .filter(|(dev, _)| self.trusts(dev))
            .map(|(dev, dir)| (snapshot_key(&dev, id), dir.join(format!("{id}.loro"))))
            .filter(|(_, p)| p.is_file())
            .collect()
    }

    /// Import into the CRDT of `id` every snapshot of it that `files` names
    /// and that is not imported as it is now; for a document whose change
    /// waits (`Manifest::waiting`), every trusted Device's, as any of them may
    /// be the one left to wait. Returns the change when the merged state
    /// differs from what this Device held.
    ///
    /// `must_wait` is asked, with the document's id and the path this Device
    /// last recorded for it, before a snapshot is imported. One that must wait
    /// is left where it is and met again by the next merge, after a restart
    /// too. Not importing it is what keeps it safe: this Device's state stays
    /// at what the user's file was based on, so an edit folded in meanwhile
    /// merges with the change instead of undoing it.
    ///
    /// Only in memory until `commit_imported`, once the files are written:
    /// the app may stop in between, and must then meet the change again.
    pub(crate) fn import_document(
        &mut self,
        id: &str,
        files: &[Arrived],
        must_wait: impl Fn(&str, Option<&str>) -> bool,
    ) -> Option<RemoteChange> {
        if !is_usable_id(id) {
            return None;
        }
        let waited = self.manifest.waiting.contains(id);
        let mut snapshots: Vec<(String, PathBuf)> = files
            .iter()
            .filter(|f| f.id == id)
            .filter_map(|f| {
                let dev = DeviceId::parse(&f.device)?;
                (dev != self.device_id && self.trusts(&dev)).then(|| {
                    let path = self
                        .vault_sync_dir
                        .join(dev.as_str())
                        .join(format!("{id}.loro"));
                    (snapshot_key(&dev, id), path)
                })
            })
            .collect();
        if waited {
            snapshots.extend(self.snapshots_of(id));
        }
        let mut unread: Vec<(String, PathBuf, Stamp)> = Vec::new();
        for (key, path) in snapshots {
            let Ok(stamp) = stamp_of(&path) else { continue };
            if self.manifest.imported.get(&key) != Some(&stamp)
                && !unread.iter().any(|(k, _, _)| *k == key)
            {
                unread.push((key, path, stamp));
            }
        }
        let change = if unread.is_empty() {
            None
        } else {
            let before = DocState::of(self.doc(id));
            if must_wait(id, before.path.as_deref()) {
                self.set_waiting(id, true);
                return None;
            }
            if self.unsaved.contains(id) && !self.uncommitted.contains_key(id) {
                let doc = self.docs[id].fork();
                self.set_up(&doc);
                self.unsaved_before.insert(id.to_string(), doc);
            }
            for (key, path, stamp) in unread {
                let Ok(bytes) = fs::read(&path) else { continue };
                if self.doc(id).import(&bytes).is_err() {
                    continue;
                }
                let replaced = self.manifest.imported.insert(key.clone(), stamp);
                self.uncommitted
                    .entry(id.to_string())
                    .or_default()
                    .push((key, replaced));
            }
            let after = DocState::of(self.doc(id));
            // Another Device's snapshot of the same document came with it:
            // the change carries the state after the last one, or the file
            // would be written with a text that lacks its edits.
            (after != before).then(|| RemoteChange {
                id: id.to_string(),
                text: after.text,
                before: before.text,
                path_before: before.path,
                path: after.path,
                deleted: after.deleted,
            })
        };
        // A snapshot that waited and could not be read this time (evicted by
        // iCloud, half delivered) waits on.
        if waited && !self.has_unread_snapshot(id) {
            self.set_waiting(id, false);
        }
        change
    }

    /// Whether a trusted Device's snapshot of `id` is there and not imported.
    fn has_unread_snapshot(&self, id: &str) -> bool {
        self.other_device_dirs()
            .iter()
            .any(|(dev, dir)| self.is_unread(dev, dir, id))
    }

    fn is_unread(&self, dev: &DeviceId, dir: &Path, id: &str) -> bool {
        let path = dir.join(format!("{id}.loro"));
        self.trusts(dev)
            && match stamp_of(&path) {
                Ok(stamp) => self.manifest.imported.get(&snapshot_key(dev, id)) != Some(&stamp),
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                    crate::cloud::is_evicted(&path)
                }
                Err(_) => true,
            }
    }

    /// Undo the import of `id` and leave its snapshots to wait, as if
    /// `must_wait` had said so: for a file that could not be read, moved,
    /// written or deleted, or became another one, after the import. Left
    /// imported, the change would be undone by the next fold of the user's
    /// file. Only before `commit_imported`: the document is read from disk
    /// again, where it is as it was, unless the disk refused some of it.
    pub fn put_back(&mut self, id: &str) {
        let Some(stamps) = self.uncommitted.remove(id) else {
            return;
        };
        match self.unsaved_before.remove(id) {
            Some(doc) => self.docs.insert(id.to_string(), doc),
            None => self.docs.remove(id),
        };
        self.restore_stamps(stamps);
        self.set_waiting(id, true);
    }

    fn restore_stamps(&mut self, stamps: Vec<(String, Option<Stamp>)>) {
        // Latest first, so that the oldest of two for one snapshot stands.
        for (key, stamp) in stamps.into_iter().rev() {
            match stamp {
                Some(s) => self.manifest.imported.insert(key, s),
                None => self.manifest.imported.remove(&key),
            };
        }
    }

    /// Keep what was imported and not put back. A document that cannot be
    /// saved is imported again by the next merge. The import list is written
    /// once for the whole batch (`end_merge`): writing it after every document
    /// would cost a first sync the square of its size. Stopped before then,
    /// the app imports those snapshots again, with nothing left to change.
    pub(crate) fn commit_imported(&mut self) -> Result<()> {
        let mut first_err = None;
        self.unsaved_before.clear();
        for (id, stamps) in std::mem::take(&mut self.uncommitted) {
            self.manifest_dirty = true;
            if let Err(e) = self.persist(&id, false) {
                self.restore_stamps(stamps);
                first_err.get_or_insert(e);
            }
        }
        first_err.map_or(Ok(()), Err)
    }

    /// Write the import list once a merge step is over: when the batch is
    /// done, or at once when what waits has changed, so a restart still meets
    /// a change left to wait as one.
    pub(crate) fn end_merge(&mut self, batch_done: bool) -> Result<()> {
        if self.waiting_dirty || (batch_done && self.manifest_dirty) {
            self.write_manifest()?;
        }
        Ok(())
    }

    fn write_manifest(&mut self) -> Result<()> {
        write_atomic(
            &self.local_dir.join(IMPORTED_FILE),
            serde_json::to_string(&self.manifest)?.as_bytes(),
        )?;
        self.manifest_dirty = false;
        self.waiting_dirty = false;
        Ok(())
    }
}

/// A snapshot file another Device delivered into this Vault:
/// `sync/<device>/<id>.loro`.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct Arrived {
    /// The Device's folder name in `sync/`.
    pub device: String,
    /// The document id, the file name without `.loro`.
    pub id: String,
}

impl Arrived {
    pub fn new(device: &str, id: &str) -> Arrived {
        Arrived {
            device: device.to_string(),
            id: id.to_string(),
        }
    }

    /// The snapshot a file in `sync/<device>/` holds, by its file name:
    /// `None` for a file that is no snapshot (`<id>.loro`).
    pub fn of_file(device: &str, name: &str) -> Option<Arrived> {
        let id = name.strip_suffix(".loro")?;
        valid_doc_id(id).then(|| Arrived::new(device, id))
    }
}

/// The documents one merge takes, each with the snapshot files of it that
/// arrived, so several Devices' snapshots of one document are merged before
/// its file is written once. Documents whose change waits come first: they
/// have waited longest.
#[derive(Debug, Default)]
pub struct MergeBatch {
    docs: std::collections::VecDeque<(String, Vec<Arrived>)>,
}

impl MergeBatch {
    pub(crate) fn new(files: &[Arrived], waiting: Vec<String>) -> MergeBatch {
        let mut at: HashMap<String, usize> = HashMap::new();
        let mut docs: Vec<(String, Vec<Arrived>)> = Vec::new();
        let ids = waiting
            .into_iter()
            .map(|id| (id, None))
            .chain(files.iter().map(|f| (f.id.clone(), Some(f))));
        for (id, file) in ids {
            let i = *at.entry(id.clone()).or_insert_with(|| {
                docs.push((id, Vec::new()));
                docs.len() - 1
            });
            if let Some(f) = file {
                if !docs[i].1.contains(f) {
                    docs[i].1.push(f.clone());
                }
            }
        }
        MergeBatch { docs: docs.into() }
    }

    /// How many documents are left to merge.
    pub fn len(&self) -> usize {
        self.docs.len()
    }

    pub fn is_empty(&self) -> bool {
        self.docs.is_empty()
    }

    /// The next document to merge, with its arrived files.
    pub(crate) fn next(&mut self) -> Option<(String, Vec<Arrived>)> {
        self.docs.pop_front()
    }
}

/// The points of a document's merge where [`crate::Vault::merge_arrived_until`]
/// stops, as a killed app would, and where the engine's own tests act.
#[doc(hidden)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Interrupt {
    /// The snapshots are merged into the CRDT; the file is not written.
    AfterMerging,
    /// The file is written; nothing is recorded as imported yet.
    AfterWriting,
}

/// Whether `id` can name a snapshot file inside a Device's folder, and no
/// other file: an arriving name comes from the network.
fn valid_doc_id(id: &str) -> bool {
    is_usable_id(id) && !id.starts_with('.')
}

/// What a document's CRDT says the file should be.
#[derive(Debug, Clone, PartialEq, Eq)]
struct DocState {
    text: String,
    path: Option<String>,
    deleted: bool,
}

impl DocState {
    fn of(doc: &LoroDoc) -> DocState {
        DocState {
            text: doc.get_text("body").to_string(),
            path: map_string(doc, "path"),
            deleted: is_deleted(doc),
        }
    }
}

#[cfg(test)]
mod device_name_tests {
    use super::device_name;

    #[test]
    fn device_name_prefers_product_then_hostname_then_platform() {
        assert_eq!(
            device_name(Some("localhost".into()), Some("Pixel 8".into()), "android"),
            "Pixel 8"
        );
        assert_eq!(
            device_name(Some("localhost".into()), None, "android"),
            "Android device"
        );
        assert_eq!(device_name(Some("  ".into()), None, "ios"), "iPhone");
        assert_eq!(
            device_name(Some("DESKTOP-42".into()), None, "windows"),
            "DESKTOP-42"
        );
        assert_eq!(device_name(None, None, "linux"), "Linux PC");
    }
}

#[cfg(test)]
mod merged_tests {
    use super::{is_deleted, map_bool, Sync};
    use loro::UpdateOptions;

    const ID: &str = "01MB38RHHH9Y39V75DH2HAM16Y";

    /// #492: what an older app version reads of a page a Merge removed is a
    /// deletion: `deleted` is set as an ordinary deletion sets it, and the
    /// mark beside it is a key it never reads.
    #[test]
    fn a_merged_away_page_reads_as_deleted_to_an_older_device() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("vault");
        std::fs::create_dir_all(&root).unwrap();
        let mut sync =
            Sync::open(&root, &tmp.path().join("dev"), &tmp.path().join("local")).unwrap();
        sync.record_local(ID, "Base line.\n", "Places/troas.md")
            .unwrap();
        sync.record_merged(ID).unwrap();
        let doc = sync.doc(ID);
        assert!(
            map_bool(doc, "deleted"),
            "an older Device would keep the page"
        );
        assert!(is_deleted(doc));

        // Another Device's edit reaching it brings it back for this version,
        // and leaves the older version's reading a deletion.
        let edited = doc.fork();
        edited
            .get_text("body")
            .update("Base line.\nEdited.\n", UpdateOptions::default())
            .unwrap();
        assert!(map_bool(&edited, "deleted"));
        assert!(!is_deleted(&edited));
    }

    /// A snapshot an older version wrote for a deletion has no mark: it stays
    /// a deletion whatever edit reaches it.
    #[test]
    fn a_deletion_without_the_mark_stays_a_deletion() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("vault");
        std::fs::create_dir_all(&root).unwrap();
        let mut sync =
            Sync::open(&root, &tmp.path().join("dev"), &tmp.path().join("local")).unwrap();
        sync.record_local(ID, "Base line.\n", "Notes/doomed.md")
            .unwrap();
        sync.record_delete(ID).unwrap();
        let edited = sync.doc(ID).fork();
        edited
            .get_text("body")
            .update("Base line.\nEdited.\n", UpdateOptions::default())
            .unwrap();
        assert!(is_deleted(&edited));
    }
}
