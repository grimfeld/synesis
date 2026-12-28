//! Pairing: a peer-to-peer transport over Iroh (ADR 0008).
//!
//! Paired Devices mirror each other's `<vault>/.bible-study/sync/<device>/`
//! folders. Nothing else changes: the folder-sync importer (sync.rs) picks
//! the received snapshots up exactly as if a cloud folder had delivered them.
//!
//! One vault = one membership (members, removed nodes, vault key, invite
//! secret), kept per Device in the vault's local data directory. Between
//! peers the members and removals merge as sets: members grow, removals grow,
//! and a removal always wins (#65, #85). `version` orders only a member's name
//! and platform. The vault key and the invite secret are this Device's own and
//! never travel in a merge.
//!
//! Joining: the newcomer connects to the node named in the Invite, sends the
//! invite secret, and polls until a paired Device approves it and hands over
//! the membership. An Invite is single use and lasts `INVITE_TTL` (#89).
//!
//! Protocol (ALPN `synesis/sync/1`): one bidirectional stream per request,
//! postcard-encoded `Request` then `Response`. A Round between two peers
//! exchanges memberships, then asks for all four lists (documents, settings
//! files, Borders, pictures) before any file moves, so what it has to carry
//! is known from the start. The files then move both ways in this order:
//! settings files first (a new Property schema re-reads the whole Vault,
//! cheap while it is still empty), then documents, Borders and pictures. A
//! peer on an older version cannot answer the newer lists; the Round still
//! carries what it can.
//!
//! Files move several at a time, each request on its own stream of the one
//! connection (#303): up to 8 files and 64 MB of their contents in flight
//! with one Device at once, both ways, its Round's and the edits sent to it
//! at once together (`InFlight`, one per connected Device). A fetch's reply
//! is read only up to the size its file was let in with. A file over 64 MB is left
//! out and the rest of the Round still syncs. A received file is written
//! under a temporary name of its own, then renamed into place, so two Devices
//! sending the same file at once cannot mix their bytes.
//!
//! No snapshot travels twice without need (#304), worked out from what each
//! Device sees on its own connection with the other (`Ledger`), nothing new
//! said between them. When both run a Round at once, the document list the
//! other Device sends shows what its Round will fetch; this Device's Round
//! does not also send it. And a version the other Device has answered for
//! (fetched, sent, or been sent) is neither offered nor asked for again on
//! that connection, so a Device whose clock runs fast, whose copies are
//! stamped back to a day ahead, does not look busy for ever. A newer save is
//! another version and always travels. Settings files and Borders are kept
//! the same way by name and stamp, pictures by content hash. With a Device
//! on v0.0.29 a file may still travel twice.
//!
//! Every paired Device has its own Round, run by its own loop
//! (`device_loop`), so a Device that is slow or gone holds up no other. A
//! loop runs a Round when it starts, on every wake (a local change, a
//! connection, "Sync now": `notify_changed` reaches every loop), and every
//! 30 seconds. A Device that owes an answer and sends no byte for 30 seconds
//! (`SILENCE`) counts as gone offline: its connection is closed, the Round
//! stops without an error and without a retry of its own, and what arrived
//! is kept. A slow transfer that still moves is not silence. When the Device
//! is back, its next Round carries on from what is already there.
//!
//! A saved edit does not wait for a Round: `send_now` puts the snapshots a
//! save published to every connected Device at once, on streams of their
//! own beside the Round under way (#306), then wakes every Round for the
//! rest of the change. They count within that Device's 8 files and 64 MB,
//! let in ahead of the Round's files still waiting, and each is read just
//! before it is sent.
//!
//! Two versions of one snapshot are never on their way to one Device at the
//! same time (`Lanes`): each travels on a stream of its own, so after a gap
//! in the network they would land in any order, and an older one could
//! replace a newer one that already counts as answered for. The next version
//! goes once the one before is answered, and saves made meanwhile go as one:
//! the file as it is by then. A version that lands late all the same (sent by
//! a third Device, or over an earlier connection) is refused when the
//! snapshot here already holds everything in it (`supersedes`), which the
//! snapshots themselves say, not their times.
//!
//! A Device on v0.0.29 asks one request at a time, the lists one after
//! another, runs a single Round for all its Devices and remembers nothing of
//! what was offered. The bytes are the same (`wire_bytes`), so it still syncs
//! everything both ways with this version, joining or joined; with it a file
//! may still travel twice. `tests::StandIn::old` behaves like it.
//!
//! A Round also carries the Vault's config files whole (ADR 0016) and every
//! picture in `Attachments/` (ADR 0020). An attachment is immutable once
//! written, so it is matched by content hash and fetched when missing; nothing
//! is ever deleted or overwritten. Region Borders (`.geojson` files beside
//! their Places, ADR 0023) travel whole too, newest stamp wins, like config,
//! and a deleted one travels as a tombstone.
//!
//! One connection per peer is kept open and reused by both sides' rounds, so a
//! peer is online for as long as it is reachable, not just during a round. An
//! unreachable peer is retried soon (1s, doubling up to 30s), each dial is
//! bounded, and peers are dialled in parallel so one gone Device cannot hold
//! up the others. Each peer's own address (home relay, direct addresses) is
//! remembered in `peers.json`, so the next dial goes straight to it instead
//! of waiting on address lookup.

use crate::border::BorderEntry;
use crate::config::{self, ConfigEntry};
use crate::device_id::DeviceId;
use crate::sync::{write_durable, Arrived, ROSTER_DAMAGED, SYNC_DIR};
pub use crate::sync_progress::Landed;
use crate::sync_progress::{Change, List, Progress, SyncProgress};
use crate::vault::HIDDEN_DIR;
use crate::vault_path::Landing;
use base64::Engine as _;
use iroh::endpoint::{Connection, RecvStream, SendStream};
use iroh::{Endpoint, EndpointAddr, EndpointId, RelayMode, RelayUrl, SecretKey};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::future::Future;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, UNIX_EPOCH};
use tokio::sync::{mpsc, watch};

pub const ALPN: &[u8] = b"synesis/sync/1";
const MEMBERSHIP_FILE: &str = "pairing.json";
const KEY_FILE: &str = "pairing.key";
const MAX_FILE: usize = 64 * 1024 * 1024;
/// The most a node that is not a member may send in one request (#70): a
/// `Join` or a `Membership` with capped strings, never a file.
const MAX_STRANGER_REQUEST: usize = 16 * 1024;
/// How long a non-member's connection may stay open for its one request.
const STRANGER_TIMEOUT: Duration = Duration::from_secs(10);
/// How long an Invite opens the door after it is shown (#89).
pub const INVITE_TTL: Duration = Duration::from_secs(15 * 60);
/// Join requests waiting for an answer at once; the oldest goes first (#89).
const MAX_PENDING: usize = 8;
/// The longest Device name or platform a peer may claim, in characters.
const MAX_LABEL: usize = 64;
/// How far a peer's membership version may run ahead of this one's and still
/// order a member's name and platform (#85). A peer claiming more is not
/// believed about them; its members and removals still merge.
const MAX_VERSION_LEAD: u64 = 1_000;
const PEERS_FILE: &str = "peers.json";
const ROUND_EVERY: Duration = Duration::from_secs(30);
const JOIN_POLL: Duration = Duration::from_secs(2);
/// A dial that has not connected by then counts as unreachable for this pass.
const DIAL_TIMEOUT: Duration = Duration::from_secs(10);
/// How long the first pass waits for a home relay before dialling anyway.
const ONLINE_TIMEOUT: Duration = Duration::from_secs(10);
/// First retry after a peer could not be reached; doubles up to `ROUND_EVERY`.
const RETRY_FIRST: Duration = Duration::from_secs(1);
/// How long a Device that owes an answer may send no byte before it counts
/// as gone offline (#302). A slow transfer that still moves is not silence.
const SILENCE: Duration = Duration::from_secs(30);
/// How many bytes of a request are written, or of a reply read, at a time:
/// each piece restarts the silence window.
const PIECE: usize = 64 * 1024;
/// How often the members are looked at for a Device that joined or left,
/// besides on every wake.
const MEMBERS_EVERY: Duration = Duration::from_secs(1);
/// The most snapshots a save sends at once (#306); more go with a Round.
const SEND_AT_ONCE: usize = 16;
/// How long after a Device has fetched a snapshot another version of it is
/// held back: a Device up to v0.0.30 writes what it fetched after taking it
/// in, and two versions written at once share a temporary file there.
const SETTLE: Duration = Duration::from_millis(250);
/// How long a file still on its way over a connection that a newer one has
/// replaced may hold up the next version before that connection is closed.
const REPLACED_AFTER: Duration = Duration::from_secs(5);

pub type NodeId = [u8; 32];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Member {
    pub node: NodeId,
    /// The Device's sync folder name (`sync/<device>/`). A peer cannot name a
    /// folder that is not a Device id (#90).
    pub device_id: DeviceId,
    pub name: String,
    pub platform: String,
}

impl Member {
    /// The card with its labels cut to `MAX_LABEL` characters, as a peer's
    /// claim is kept (#89).
    fn capped(mut self) -> Member {
        for s in [&mut self.name, &mut self.platform] {
            if let Some((i, _)) = s.char_indices().nth(MAX_LABEL) {
                s.truncate(i);
            }
        }
        self
    }
}

/// Everything a Device knows about who shares this vault.
#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
pub struct Membership {
    /// Orders a member's name and platform between peers, nothing else.
    pub version: u64,
    /// This Device's own; set from the approval that admitted it and never
    /// taken from a merge (#85).
    pub vault_key: Option<[u8; 32]>,
    /// This Device's own Invite secret. Never sent to a peer: each Device's
    /// Invite carries its own (#85, #89).
    pub invite_secret: Option<[u8; 32]>,
    pub members: Vec<Member>,
    pub removed: Vec<NodeId>,
    /// The sync folder of every Device ever removed, so a removal can reach
    /// the folder as well as the peer: a node id names a peer, and the
    /// snapshots live under a device id. Never forgotten, for the same reason
    /// `removed` is not — a retired Device that reappears is not trusted again
    /// by virtue of reappearing. Read by `sync::Roster`.
    #[serde(default, deserialize_with = "crate::device_id::lenient_list")]
    pub removed_devices: Vec<DeviceId>,
}

impl Membership {
    /// The membership saved for this Vault; empty when there is none. A file
    /// that is there but unreadable is an error, never an empty membership
    /// (#66): that would forget every removal, and the next save would make
    /// the loss permanent.
    fn load(dir: &Path) -> crate::Result<Membership> {
        match fs::read_to_string(dir.join(MEMBERSHIP_FILE)) {
            Ok(s) => {
                serde_json::from_str(&s).map_err(|_| crate::Error::Invalid(ROSTER_DAMAGED.into()))
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Membership::default()),
            Err(_) => Err(crate::Error::Invalid(ROSTER_DAMAGED.into())),
        }
    }
    fn save(&self, dir: &Path) -> crate::Result<()> {
        write_durable(
            &dir.join(MEMBERSHIP_FILE),
            serde_json::to_string_pretty(self)?.as_bytes(),
        )
    }
    pub fn is_member(&self, node: &NodeId) -> bool {
        !self.removed.contains(node) && self.members.iter().any(|m| &m.node == node)
    }
    fn bump(&mut self) {
        self.version = self.version.saturating_add(1);
    }
    /// What a member is told: everything but this Device's secrets.
    fn public(&self) -> Membership {
        Membership {
            vault_key: None,
            invite_secret: None,
            ..self.clone()
        }
    }
    /// What a newcomer is told when approved: the members and the vault key.
    fn for_joiner(&self) -> Membership {
        Membership {
            vault_key: self.vault_key,
            ..self.public()
        }
    }
    /// What a removed Device is told: that it, and who else, was removed (#89).
    fn for_removed(&self) -> Membership {
        Membership {
            version: self.version,
            removed: self.removed.clone(),
            removed_devices: self.removed_devices.clone(),
            ..Default::default()
        }
    }
    /// Why `m` may not become a member, if it may not: it was removed, its
    /// folder was retired, or another member already holds that folder.
    /// Re-pairing a retired Device means a fresh id (#89).
    fn refuses(&self, m: &Member) -> Option<&'static str> {
        if self.removed.contains(&m.node) {
            Some("this Device was removed from the Vault")
        } else if self.removed_devices.contains(&m.device_id) {
            Some("this Device's id was retired from the Vault")
        } else if self
            .members
            .iter()
            .any(|x| x.device_id == m.device_id && x.node != m.node)
        {
            Some("another Device already uses this Device's id")
        } else {
            None
        }
    }
    /// Merge a peer's membership. Members and removals are sets that only
    /// grow, and a removal wins over any member it names, so two Devices
    /// that each approve a newcomer while apart both keep both (#65), and no
    /// version number can drop a member or a removal (#85). A higher version,
    /// within `MAX_VERSION_LEAD`, updates a member's name and platform.
    /// Secrets are never taken. Returns whether anything changed.
    fn merge(&mut self, other: &Membership) -> bool {
        let before = self.clone();
        for r in &other.removed {
            if !self.removed.contains(r) {
                self.removed.push(*r);
            }
        }
        for d in &other.removed_devices {
            if !self.removed_devices.contains(d) {
                self.removed_devices.push(d.clone());
            }
        }
        let believed = other.version <= self.version.saturating_add(MAX_VERSION_LEAD);
        let newer = believed && other.version > self.version;
        for m in &other.members {
            let m = m.clone().capped();
            match self.members.iter_mut().find(|x| x.node == m.node) {
                // A member's folder is its own for good: only the card moves.
                Some(x) => {
                    if newer {
                        x.name = m.name;
                        x.platform = m.platform;
                    }
                }
                None => {
                    if self.refuses(&m).is_none() {
                        self.members.push(m);
                    }
                }
            }
        }
        let (removed, retired) = (&self.removed, &self.removed_devices);
        self.members
            .retain(|m| !removed.contains(&m.node) && !retired.contains(&m.device_id));
        if newer {
            self.version = other.version;
        }
        *self != before
    }
}

/// Compare two secrets in time that does not depend on where they differ.
fn same_secret(a: &[u8; 32], b: &[u8; 32]) -> bool {
    let diff = a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y));
    std::hint::black_box(diff) == 0
}

/// What a QR code / pairing code carries.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Invite {
    pub host: NodeId,
    pub relay: Option<String>,
    pub secret: [u8; 32],
    /// Which Vault this Invite is for (ADR 0014), so the joining Device can
    /// refuse a folder that already holds a different one, and can say what it
    /// is about to join before accepting.
    pub vault_id: String,
    pub vault_name: String,
}

impl Invite {
    pub fn encode(&self) -> String {
        let bytes = postcard::to_allocvec(self).expect("invite serialises");
        format!(
            "synesis:{}",
            base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
        )
    }
    pub fn decode(code: &str) -> Option<Invite> {
        let b = code.trim().strip_prefix("synesis:")?;
        let bytes = base64::engine::general_purpose::URL_SAFE_NO_PAD
            .decode(b)
            .ok()?;
        postcard::from_bytes(&bytes).ok()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Entry {
    pub device: String,
    pub name: String,
    pub size: u64,
    pub mtime_ms: i64,
}

#[derive(Debug, Serialize, Deserialize)]
enum Request {
    /// Newcomer with the invite secret; polled until approved.
    Join {
        secret: [u8; 32],
        member: Member,
    },
    /// Membership exchange; the reply carries the responder's membership.
    Membership(Membership),
    Manifest(Vec<Entry>),
    GetFile {
        device: String,
        name: String,
    },
    PutFile {
        entry: Entry,
        bytes: Vec<u8>,
    },
    /// The dialler's own address; the reply carries the responder's. Last in
    /// the enum so older peers still decode every other request.
    Hello(EndpointAddr),
    /// The Vault's config files (ADR 0016), after `Hello` for the same reason:
    /// an older peer fails only this request and the snapshot round stands.
    ConfigManifest(Vec<ConfigEntry>),
    GetConfig(String),
    PutConfig {
        name: String,
        bytes: Vec<u8>,
    },
    /// Pictures in `Attachments/` (ADR 0020), last again: an older peer fails
    /// only these and the rest of the round stands.
    AttachmentManifest(Vec<AttachmentEntry>),
    GetAttachment(String),
    PutAttachment {
        entry: AttachmentEntry,
        bytes: Vec<u8>,
    },
    /// Region Borders (ADR 0023), vault-relative `.geojson` paths. Last, so
    /// an older peer fails only these. A manifest entry may be a tombstone,
    /// which `DeleteBorder` passes on.
    BorderManifest(Vec<BorderEntry>),
    GetBorder(String),
    PutBorder {
        entry: BorderEntry,
        bytes: Vec<u8>,
    },
    DeleteBorder(BorderEntry),
}

#[derive(Debug, Serialize, Deserialize)]
enum Response {
    Pending,
    Approved(Membership),
    Denied,
    Membership(Membership),
    Manifest(Vec<Entry>),
    File(Option<Vec<u8>>),
    Ok,
    Hello(EndpointAddr),
    ConfigManifest(Vec<ConfigEntry>),
    AttachmentManifest(Vec<AttachmentEntry>),
    BorderManifest(Vec<BorderEntry>),
    /// The Invite a newcomer used has expired, been used or been replaced
    /// (#89). Last, so an older peer fails only this reply.
    Expired,
}

/// One picture in `Attachments/`, as a peer advertises it (ADR 0020).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AttachmentEntry {
    /// The file name, directly inside `Attachments/`.
    pub name: String,
    pub size: u64,
    /// SHA-256 of the bytes: what makes two files the same picture.
    pub hash: [u8; 32],
}

/// What the UI hears from the node.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Event {
    JoinRequest {
        node: String,
        member: Member,
    },
    Approved,
    Denied,
    Peer {
        node: String,
        connected: bool,
    },
    Synced {
        files: usize,
    },
    Membership,
    Error {
        message: String,
    },
    /// Config files a peer delivered (ADR 0016), named relative to `.bible-study/`.
    Config {
        names: Vec<String>,
    },
    /// Pictures a peer delivered (ADR 0020), vault-relative paths.
    Attachments {
        names: Vec<String>,
    },
    /// Border files a peer delivered (ADR 0023), vault-relative paths.
    Borders {
        names: Vec<String>,
    },
    /// The Invite this Device is joining through has expired or was already
    /// used (#89): a new one is needed.
    InviteExpired,
    /// One snapshot file a peer delivered into `sync/<device>/<name>`, as
    /// it lands, so the merge queue takes it in while the rest is still
    /// arriving. For the merge queue, not the UI: the shell hands it to
    /// `MergeQueue::push` and does not forward it.
    Arrived {
        device: String,
        name: String,
    },
    /// A round that pulled files is over: every file the peer had newer
    /// when it began has landed. For the merge queue, not the UI: the shell
    /// hands it to `MergeQueue::push_round_end`, so the Scripture pages the
    /// round's documents cite are created once the peer's own have arrived.
    RoundEnded,
    /// A Round with this Device ended (#312), whether it carried everything,
    /// failed or was cut: `Status::round_ended` moved. For the sync state,
    /// not the UI: the shell announces a change of the sync state instead.
    RoundOver {
        node: String,
    },
    /// The sync's counts moved (#310): `Status::progress`. For the sync
    /// state, not the UI, as `RoundOver`.
    Progress,
    /// The sync state changed (`sync_state::SyncState`): ask the Pairing
    /// status for it. Sent by the shell, at most 4 times a second, never by
    /// the node.
    SyncState,
}

#[derive(Debug, Clone, Serialize)]
pub struct Status {
    pub node: String,
    pub relay: Option<String>,
    pub connected: Vec<String>,
    pub pending: Vec<Member>,
    pub members: Vec<Member>,
    pub joining: bool,
    /// The number of the last Round this Device started, with any Device
    /// (#312). Rounds are numbered from 1 in the order they start.
    pub round_started: u64,
    /// For each Device (node id) a Round has ended with, the number of the
    /// last one, whether it carried everything, failed or was cut when the
    /// Device went offline. "Sync now" is done with a Device once this is
    /// past the `round_started` it answered with.
    pub round_ended: BTreeMap<String, u64>,
    /// How far the sync has got (#310), summed over every Device; `None`
    /// while there is nothing to sync.
    pub progress: Option<SyncProgress>,
    /// The members (node ids) that went offline with changes still to sync
    /// (#313), the latest last: "Sync paused".
    pub paused: Vec<String>,
}

struct State {
    membership: Membership,
    /// Join requests waiting for an answer, oldest first, at most `MAX_PENDING`.
    pending: Vec<Member>,
    /// When this Device's current Invite secret was first shown. Kept in
    /// memory only, so a restart closes every Invite shown before it.
    invite_issued: Option<Instant>,
    /// The live connection to each member, whoever dialled it.
    conns: HashMap<NodeId, Connection>,
    /// Members a dial is in flight to, so a pass never starts a second one.
    dialing: HashSet<NodeId>,
    /// Each peer's last self-reported address (`peers.json`).
    addrs: HashMap<NodeId, EndpointAddr>,
    joining: Option<Invite>,
    /// What this Device saw of each connected member's snapshots (#304),
    /// forgotten when the connection in use with it closes.
    ledgers: HashMap<NodeId, Ledger>,
    /// What this Device has in flight with each connected member, its
    /// Round and the edits sent at once together (#303), forgotten when the
    /// connection in use with it closes.
    limits: HashMap<NodeId, Arc<InFlight>>,
    /// The number of the last Round started, with any Device (#312).
    round_started: u64,
    /// The number of the last Round that ended with each Device.
    round_ended: HashMap<NodeId, u64>,
    /// How far the sync has got (#310, #311): what Rounds with this Device
    /// carry, either way.
    progress: Progress,
    /// Devices that went offline owing this Device changes (#313), the
    /// latest last. One leaves once a Round with it completes or it is
    /// removed; the list goes with the node when the Vault is closed.
    paused: Vec<NodeId>,
    /// Devices one of whose connections closed with changes still to
    /// cross while another stayed open: paused if that one goes too (#313).
    owed_on_close: HashSet<NodeId>,
    /// The connection each Device's own Round runs on, by its stable id: the
    /// one its last list came on. Only its closing ends that Round.
    their_round_on: HashMap<NodeId, usize>,
}

/// One snapshot file and the Device it goes to: the Device, then the file's
/// Device folder and name.
type LaneKey = (NodeId, String, String);

/// Which snapshots are on their way to which Device, one version of each at
/// a time. Kept apart from the `Ledger`, which is forgotten with a
/// connection: what an earlier connection still carries counts too.
#[derive(Default)]
struct Lanes {
    lanes: Mutex<HashMap<LaneKey, Arc<Lane>>>,
    /// Edits sent at once that have yet to read their file: a save made
    /// meanwhile goes with them.
    edits: Mutex<HashSet<LaneKey>>,
}

/// The way of one snapshot to one Device.
#[derive(Default)]
struct Lane {
    turn: Arc<tokio::sync::Mutex<()>>,
    /// The connection the version now on its way uses.
    on: Mutex<Option<Connection>>,
}

/// A snapshot's turn on its lane, given back when dropped.
struct OnItsWay {
    lanes: Arc<Lanes>,
    key: LaneKey,
    lane: Arc<Lane>,
    turn: Option<tokio::sync::OwnedMutexGuard<()>>,
}

impl OnItsWay {
    /// Say which connection it goes over, now that it has its turn.
    fn uses(&self, conn: &Connection) {
        *self.lane.on.lock().unwrap() = Some(conn.clone());
    }
}

impl Drop for OnItsWay {
    fn drop(&mut self) {
        if self.turn.is_some() {
            *self.lane.on.lock().unwrap() = None;
        }
        self.turn = None;
        let mut lanes = self.lanes.lanes.lock().unwrap();
        // Only the map and this one hold it: nobody else waits.
        if Arc::strong_count(&self.lane) == 2 {
            lanes.remove(&self.key);
        }
    }
}

/// An edit waiting to read its file, counted until dropped.
struct EditQueued {
    lanes: Arc<Lanes>,
    key: LaneKey,
}

impl Drop for EditQueued {
    fn drop(&mut self) {
        self.lanes.edits.lock().unwrap().remove(&self.key);
    }
}

impl Lanes {
    /// Queue an edit of `key`, unless one already waits: that one reads the
    /// file later than now, so it carries this save too.
    fn queue_edit(self: &Arc<Self>, key: &LaneKey) -> Option<EditQueued> {
        let new = self.edits.lock().unwrap().insert(key.clone());
        new.then(|| EditQueued {
            lanes: self.clone(),
            key: key.clone(),
        })
    }

    /// A place in the line of `key`, its turn yet to come.
    fn join(self: &Arc<Self>, key: LaneKey) -> OnItsWay {
        let lane = self
            .lanes
            .lock()
            .unwrap()
            .entry(key.clone())
            .or_default()
            .clone();
        OnItsWay {
            lanes: self.clone(),
            key,
            lane,
            turn: None,
        }
    }
}

/// One snapshot version: its Device folder, name, modification time and
/// size, as a document list gives them. A newer save is another version.
type Version = (String, String, i64, u64);

fn version(e: &Entry) -> Version {
    (e.device.clone(), e.name.clone(), e.mtime_ms, e.size)
}

/// A snapshot version as a change to sync (#310).
fn doc_change(e: &Entry) -> Change {
    Change::Doc(e.device.clone(), e.name.clone(), e.mtime_ms, e.size)
}

/// What this Device saw of one member's snapshots on its connection with
/// it (#304), so that no file travels twice without need. Worked out from
/// the requests alone: nothing is said between Devices for it.
#[derive(Default)]
struct Ledger {
    /// Versions the member has answered for: fetched from this Device, sent
    /// to it, fetched from it or sent by it. Neither offered nor asked for
    /// again: with a clock running fast, the copy kept here or there is
    /// stamped back to a day ahead and would look older every Round.
    answered: HashSet<Version>,
    /// Versions the member's last document list showed it lacks: its own
    /// Round is fetching them, so this Device's Round does not send them.
    pulling: HashSet<Version>,
    /// Versions the member sent or offered that this Device refused, as it
    /// holds a newer one. Not answered for: they are not asked for again,
    /// and the member is sent the newer one, whatever the times say.
    refused: HashSet<Version>,
    /// The same for settings files and Borders, by name and stamp, and
    /// for pictures, by content hash.
    configs: Seen<ConfigKey>,
    borders: Seen<BorderKey>,
    pictures: Seen<[u8; 32]>,
}

/// A settings file's version: its name and stamp.
type ConfigKey = (String, i64);
/// A Border's version: its name, stamp and whether it is a tombstone.
type BorderKey = (String, i64, bool);

fn config_key(e: &ConfigEntry) -> ConfigKey {
    (e.name.clone(), e.stamp)
}

fn border_key(e: &BorderEntry) -> BorderKey {
    (e.name.clone(), e.stamp, e.deleted)
}

/// What one member answered for, or is fetching in its own Round, of one
/// kind of file other than snapshots, as `Ledger` keeps it for those.
struct Seen<K> {
    answered: HashSet<K>,
    pulling: HashSet<K>,
    /// Listed by the member, but not handed out when it was asked for: every
    /// Round asks again, but the sync does not wait for it, so it is not
    /// counted (#299). Once it comes, it is answered for.
    unserved: HashSet<K>,
}

impl<K> Default for Seen<K> {
    fn default() -> Self {
        Seen {
            answered: HashSet::new(),
            pulling: HashSet::new(),
            unserved: HashSet::new(),
        }
    }
}

impl<K: std::hash::Hash + Eq> Seen<K> {
    /// Whether this Device's Round may still send `k`.
    fn needs(&self, k: &K) -> bool {
        !self.answered.contains(k) && !self.pulling.contains(k)
    }
}

impl Ledger {
    /// Whether this Device's Round may still fetch `e`.
    fn wants(&self, e: &Entry) -> bool {
        let v = version(e);
        !self.answered.contains(&v) && !self.refused.contains(&v)
    }

    /// Whether this Device's Round may still send `e`.
    fn needs(&self, e: &Entry) -> bool {
        let v = version(e);
        !self.answered.contains(&v) && !self.pulling.contains(&v)
    }
}

impl State {
    /// `node` went offline owing changes: the sync is paused with it, the
    /// latest last (#313).
    fn pause(&mut self, node: NodeId) {
        self.paused.retain(|n| *n != node);
        self.paused.push(node);
    }

    /// Whether a connection with `node` is open now.
    fn online(&self, node: &NodeId) -> bool {
        self.conns
            .get(node)
            .is_some_and(|c| c.close_reason().is_none())
    }

    /// `node` was removed: its counts go with it, whatever still runs.
    fn forget_counts(&mut self, node: &NodeId) {
        self.owed_on_close.remove(node);
        self.their_round_on.remove(node);
        self.progress.forget(node);
    }

    /// A connection with `node` closed. Gone still owing changes, its own
    /// Round's or this Device's: the sync is paused with it (#313). Two
    /// Devices often hold two connections, and the first to close settles
    /// what its Round did not carry: what was owed then is judged when the
    /// last one goes.
    fn connection_closed(&mut self, node: &NodeId) {
        let owed_then = self.owed_on_close.remove(node);
        let owed = self.progress.owes(node) || owed_then;
        if !owed || !self.membership.is_member(node) {
            return;
        }
        if self.online(node) {
            self.owed_on_close.insert(*node);
        } else {
            self.pause(*node);
        }
    }

    /// Whether `secret` opens this Device's Invite now.
    fn invite_open(&self, secret: &[u8; 32]) -> bool {
        self.membership
            .invite_secret
            .is_some_and(|s| same_secret(&s, secret))
            && self.invite_issued.is_some_and(|t| t.elapsed() < INVITE_TTL)
    }
    /// Hold a join request for an answer, dropping the oldest beyond
    /// `MAX_PENDING` so a stream of strangers cannot grow the list (#89).
    fn add_pending(&mut self, m: Member) {
        if self.pending.len() >= MAX_PENDING {
            self.pending.remove(0);
        }
        self.pending.push(m);
    }
    /// Close the current Invite: the next one shown has a new secret.
    fn rotate_invite(&mut self) {
        self.membership.invite_secret = Some(rand::random());
        self.invite_issued = None;
    }
    /// After a removal: a removed Device may have seen the vault key and an
    /// Invite, so both are replaced (#89).
    fn rotate_secrets(&mut self) {
        if self.membership.vault_key.is_some() {
            self.membership.vault_key = Some(rand::random());
        }
        self.rotate_invite();
    }
    /// Merge a peer's membership, replacing this Device's secrets when the
    /// merge brought a removal. Returns whether anything changed.
    fn merge(&mut self, theirs: &Membership) -> bool {
        let removals = (
            self.membership.removed.len(),
            self.membership.removed_devices.len(),
        );
        let changed = self.membership.merge(theirs);
        if (
            self.membership.removed.len(),
            self.membership.removed_devices.len(),
        ) != removals
        {
            self.rotate_secrets();
        }
        changed
    }
}

pub struct Node {
    endpoint: Endpoint,
    /// Which Vault this node is pairing for, so an Invite can name it.
    vault: crate::meta::VaultMeta,
    sync_dir: PathBuf,
    /// `.bible-study/`, where the config files live.
    hidden_dir: PathBuf,
    local_dir: PathBuf,
    me: Member,
    state: Arc<Mutex<State>>,
    lanes: Arc<Lanes>,
    /// Held while a received snapshot is compared with the one here and
    /// written, so of two landing at once the newer stays.
    landing: Mutex<()>,
    events: mpsc::Sender<Event>,
    /// Bumped by every wake (a local change, a connection, "Sync now"):
    /// each Device's loop watches it, so a wake reaches every one, and one
    /// that comes mid-Round is kept for when that Round ends.
    wake: watch::Sender<u64>,
    /// `SILENCE`, in milliseconds; shortened by tests.
    silence_ms: AtomicU64,
    relay: Option<RelayUrl>,
    /// False when relays are disabled (tests): there is no home relay to wait for.
    relays: bool,
    /// `Attachments/`, whose pictures travel whole (ADR 0020).
    attachments_dir: PathBuf,
    /// The Vault itself, where Border files sit beside their Places (ADR 0023).
    vault_root: PathBuf,
    /// Each attachment's hash, keyed by name and kept while its size and
    /// modification time stand, so a round every 30 seconds does not reread
    /// every picture in the Vault.
    hashes: Mutex<HashMap<String, KnownHash>>,
    /// The runtime the node started on, so `send_now` can be called from a
    /// thread outside it (a shell command).
    runtime: tokio::runtime::Handle,
    /// Snapshot files that crossed to or from this node as a server: each
    /// `GetFile` it answered with bytes and each `PutFile` it took. Every
    /// file that crosses between two nodes is counted once, by the side
    /// that served it.
    #[cfg(test)]
    crossed: std::sync::atomic::AtomicUsize,
    /// The same for settings files, pictures and Borders (a deletion
    /// counts as one), in that order.
    #[cfg(test)]
    crossed_other: [std::sync::atomic::AtomicUsize; 3],
}

/// An attachment's size, modification time and hash.
type KnownHash = (u64, i64, [u8; 32]);

pub fn node_id_hex(id: &NodeId) -> String {
    hex::encode(id)
}

fn mtime_ms(p: &Path) -> i64 {
    fs::metadata(p)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Load or create this Device's long-lived node key (one per app data dir).
///
/// A key file that is there but unreadable is an error, not a reason to make
/// a new key (#66): a new key is a new identity, and every peer would stop
/// recognising this Device.
fn node_secret(device_dir: &Path) -> crate::Result<SecretKey> {
    let p = device_dir.join(KEY_FILE);
    match fs::read_to_string(&p) {
        Ok(s) => {
            let arr = hex::decode(s.trim())
                .ok()
                .and_then(|b| <[u8; 32]>::try_from(b).ok())
                .ok_or_else(|| {
                    crate::Error::Invalid(format!(
                        "this Device's pairing key ({}) is damaged",
                        p.display()
                    ))
                })?;
            Ok(SecretKey::from_bytes(&arr))
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            let k = SecretKey::generate();
            write_durable(&p, hex::encode(k.to_bytes()).as_bytes())?;
            Ok(k)
        }
        Err(e) => Err(e.into()),
    }
}

fn load_addrs(dir: &Path) -> HashMap<NodeId, EndpointAddr> {
    let saved: HashMap<String, EndpointAddr> = fs::read_to_string(dir.join(PEERS_FILE))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    saved
        .into_iter()
        .filter_map(|(k, v)| Some((hex::decode(k).ok()?.try_into().ok()?, v)))
        .collect()
}

fn save_addrs(dir: &Path, addrs: &HashMap<NodeId, EndpointAddr>) {
    let by_hex: HashMap<String, &EndpointAddr> =
        addrs.iter().map(|(k, v)| (node_id_hex(k), v)).collect();
    // Only a hint for the next dial: losing it costs an address lookup.
    if let Ok(json) = serde_json::to_string_pretty(&by_hex) {
        let _ = write_durable(&dir.join(PEERS_FILE), json.as_bytes());
    }
}

fn endpoint_addr(id: &NodeId, relay: Option<&str>) -> Option<EndpointAddr> {
    let id = EndpointId::from_bytes(id).ok()?;
    let mut addr = EndpointAddr::new(id);
    if let Some(r) = relay.and_then(|r| r.parse::<RelayUrl>().ok()) {
        addr = addr.with_relay_url(r);
    }
    Some(addr)
}

impl Node {
    /// Start the node. `device_dir` holds the node key (shared by every vault
    /// on this Device); `local_dir` is the vault's per-Device data folder.
    /// `relay`: custom relay URL, `None` for Iroh's public relays,
    /// `Some("")` to disable relays (tests).
    pub async fn start(
        vault_root: &Path,
        device_dir: &Path,
        local_dir: &Path,
        me: Member,
        relay: Option<String>,
        events: mpsc::Sender<Event>,
    ) -> crate::Result<Arc<Node>> {
        let secret = node_secret(device_dir)?;
        // Damaged pairing data pauses pairing rather than starting it afresh (#66).
        let mut membership = Membership::load(local_dir)?;
        let mut builder = Endpoint::builder(iroh::endpoint::presets::N0)
            .secret_key(secret)
            .alpns(vec![ALPN.to_vec()]);
        let mut relay_url = None;
        match relay.as_deref() {
            Some("") => builder = builder.relay_mode(RelayMode::Disabled),
            Some(url) => {
                let parsed: RelayUrl = url
                    .parse()
                    .map_err(|e| crate::Error::Invalid(format!("relay url: {e}")))?;
                builder = builder.relay_mode(RelayMode::Custom(iroh::RelayMap::from_iter([
                    parsed.clone(),
                ])));
                relay_url = Some(parsed);
            }
            None => {}
        }
        let endpoint = builder
            .bind()
            .await
            .map_err(|e| crate::Error::Invalid(format!("p2p bind: {e}")))?;
        // This Device's card may have changed since it was recorded (a better
        // name, an OS upgrade): refresh it so every peer shows the new one.
        let my_id = *endpoint.id().as_bytes();
        if let Some(mine) = membership.members.iter_mut().find(|m| m.node == my_id) {
            if mine.name != me.name || mine.platform != me.platform {
                mine.name = me.name.clone();
                mine.platform = me.platform.clone();
                membership.bump();
                membership.save(local_dir)?;
            }
        }
        let sync_dir = vault_root.join(HIDDEN_DIR).join(SYNC_DIR);
        clear_half_written(&sync_dir);
        config::clear_half_written(&vault_root.join(HIDDEN_DIR));
        crate::border::clear_half_written(vault_root, local_dir);
        let node = Arc::new(Node {
            endpoint,
            vault: crate::meta::VaultMeta::adopt(vault_root)?,
            sync_dir,
            hidden_dir: vault_root.join(HIDDEN_DIR),
            local_dir: local_dir.to_path_buf(),
            me,
            state: Arc::new(Mutex::new(State {
                membership,
                pending: Vec::new(),
                invite_issued: None,
                conns: HashMap::new(),
                dialing: HashSet::new(),
                addrs: load_addrs(local_dir),
                joining: None,
                round_started: 0,
                round_ended: HashMap::new(),
                progress: Progress::default(),
                paused: Vec::new(),
                owed_on_close: HashSet::new(),
                their_round_on: HashMap::new(),
                ledgers: HashMap::new(),
                limits: HashMap::new(),
            })),
            lanes: Arc::default(),
            landing: Mutex::new(()),
            events,
            wake: watch::Sender::new(0),
            silence_ms: AtomicU64::new(SILENCE.as_millis() as u64),
            relay: relay_url,
            relays: relay.as_deref() != Some(""),
            attachments_dir: vault_root.join(crate::attachments::FOLDER),
            vault_root: vault_root.to_path_buf(),
            hashes: Mutex::new(HashMap::new()),
            runtime: tokio::runtime::Handle::current(),
            #[cfg(test)]
            crossed: std::sync::atomic::AtomicUsize::new(0),
            #[cfg(test)]
            crossed_other: Default::default(),
        });
        tokio::spawn(Node::accept_loop(node.clone()));
        tokio::spawn(Node::dial_loop(node.clone()));
        Ok(node)
    }

    pub fn id(&self) -> NodeId {
        *self.endpoint.id().as_bytes()
    }
    pub fn addr(&self) -> EndpointAddr {
        self.endpoint.addr()
    }
    pub fn membership(&self) -> Membership {
        self.state.lock().unwrap().membership.clone()
    }
    /// Wake every Device's loop: something local changed, push it now. The
    /// wake is kept by a loop that is mid-Round, so a change made then is
    /// not lost.
    pub fn notify_changed(&self) {
        self.wake.send_modify(|n| *n = n.wrapping_add(1));
    }

    /// After a save: send the snapshots of `ids`, documents this Device
    /// just published, to every connected Device at once, outside the
    /// Rounds, so an edit does not wait for the Round under way (#306).
    /// Then wake every Round, which carries whatever else the change made
    /// and retries what could not be sent. More than `SEND_AT_ONCE` (a
    /// whole Vault published) go with the Round alone, which lists them
    /// first. Returns at once; the sending runs on the node's runtime.
    pub fn send_now(self: &Arc<Self>, ids: &[String]) {
        if !ids.is_empty() && ids.len() <= SEND_AT_ONCE {
            let node = self.clone();
            let ids = ids.to_vec();
            self.runtime
                .spawn(async move { node.send_snapshots(ids).await });
        }
        self.notify_changed();
    }

    /// This Device's own snapshots of `ids`, as they are now, put to every
    /// connected member, one task per Device so a slow one holds up no
    /// other. Each goes within the limit this Device has with that one,
    /// ahead of the Round's files still waiting (#303), and is read just
    /// before its put, so no more is held than is in flight. A Device that
    /// fails one stops there: its Round carries the rest.
    async fn send_snapshots(self: Arc<Self>, ids: Vec<String>) {
        let names: Vec<String> = ids
            .iter()
            .map(|id| format!("{id}.loro"))
            .filter(|name| Self::safe(name))
            .collect();
        if names.is_empty() {
            return;
        }
        let peers: Vec<NodeId> = {
            let st = self.state.lock().unwrap();
            st.conns
                .keys()
                .filter(|n| st.membership.is_member(n))
                .copied()
                .collect()
        };
        let names = Arc::new(names);
        for peer in peers {
            let (node, names) = (self.clone(), names.clone());
            tokio::spawn(async move {
                for name in names.iter() {
                    if node.send_one(&peer, name).await.is_err() {
                        break;
                    }
                }
            });
        }
    }

    /// Put this Device's own snapshot `name` to `peer`, within the limit
    /// this Device has with it, ahead of the Round's files. Whether it went:
    /// not when an earlier save's is still waiting to, as that one carries
    /// this save. It goes over the connection in use once its turn comes, so
    /// one queued before the Device came back on a new connection still goes
    /// at once, with the saves that joined it.
    async fn send_one(self: &Arc<Self>, peer: &NodeId, name: &str) -> Result<bool, String> {
        let device = String::from(self.me.device_id.clone());
        let Some(queued) = self.lanes.queue_edit(&(*peer, device.clone(), name.into())) else {
            return Ok(false);
        };
        let path = self.sync_dir.join(&self.me.device_id).join(name);
        let (lane, conn, _room) = loop {
            let Ok(size) = fs::metadata(&path).map(|m| m.len()) else {
                return Ok(false);
            };
            let limit = self.in_flight(peer);
            let Some(room) = limit.admit_first(size).await else {
                return Ok(false);
            };
            let lane = self.turn(peer, None, &device, name).await;
            let Some(conn) = self.current(peer) else {
                // Gone: its next connection starts with a Round.
                return Ok(false);
            };
            // Room taken before the Device went and came back is not room
            // with the connection it is on now.
            if Arc::ptr_eq(&limit, &self.in_flight(peer)) {
                lane.uses(&conn);
                break (lane, conn, room);
            }
        };
        // From here a new save queues an edit of its own: this one reads
        // the file next.
        drop(queued);
        // Their Round may be fetching it: an edit does not count on that.
        self.put_snapshot(&conn, lane, device, name.to_string(), |l, e| {
            !l.answered.contains(&version(e))
        })
        .await
    }

    /// The connection in use with `peer`, if there is one.
    fn current(&self, peer: &NodeId) -> Option<Connection> {
        self.state.lock().unwrap().conns.get(peer).cloned()
    }

    /// Wait for the turn of the snapshot `name` in `device`'s folder on its
    /// way to the Device at `conn`, and take it for that connection.
    async fn lane(&self, conn: &Connection, device: &str, name: &str) -> OnItsWay {
        let place = self
            .turn(conn.remote_id().as_bytes(), Some(conn), device, name)
            .await;
        place.uses(conn);
        place
    }

    /// Wait until no other version of the snapshot `name` in `device`'s
    /// folder is on its way to `peer`, and take the turn: for `over`, or for
    /// whichever connection is in use by then.
    ///
    /// Only the network is waited for: whoever has the turn holds its room
    /// already, so two Devices never wait for each other here. One still on
    /// its way over a connection the current one replaced (the Device
    /// restarted, and never said the old one was over) is given up once
    /// nothing moved on that connection for `REPLACED_AFTER`: it is closed,
    /// and nothing it carried can land any more. One that still moves is
    /// waited for: two Devices that dialled each other at once each keep the
    /// other's connection, so it can be the one the other Device uses.
    async fn turn(
        &self,
        peer: &NodeId,
        over: Option<&Connection>,
        device: &str,
        name: &str,
    ) -> OnItsWay {
        let mut place = self
            .lanes
            .join((*peer, device.to_string(), name.to_string()));
        let turn = place.lane.turn.clone().lock_owned();
        tokio::pin!(turn);
        let turn = loop {
            let ahead = place.lane.on.lock().unwrap().clone();
            let before = ahead.as_ref().map(Traffic::of);
            if let Ok(turn) = tokio::time::timeout(REPLACED_AFTER, &mut turn).await {
                break turn;
            }
            let (Some(old), Some(before)) = (ahead, before) else {
                continue;
            };
            // Another one may have had its turn meanwhile.
            let now = place.lane.on.lock().unwrap().clone();
            if now.map(|c| c.stable_id()) != Some(old.stable_id())
                || Traffic::of(&old).since(before).moved()
            {
                continue;
            }
            let Some(current) = self.current(peer).map(|c| c.stable_id()) else {
                continue;
            };
            let waits_on_it = over.is_none_or(|c| c.stable_id() == current);
            if waits_on_it && old.stable_id() != current {
                old.close(iroh::endpoint::VarInt::from_u32(0), b"replaced");
            }
        };
        place.turn = Some(turn);
        place
    }

    /// Put the snapshot `name` in `device`'s folder, as it is now, to the
    /// Device at `conn`, on its turn (`lane`), if `due` says from what was
    /// seen of that Device that it still has to go. Whether it went.
    async fn put_snapshot(
        self: &Arc<Self>,
        conn: &Connection,
        lane: OnItsWay,
        device: String,
        name: String,
        due: impl Fn(&Ledger, &Entry) -> bool,
    ) -> Result<bool, String> {
        // Its time first: a save landing in between leaves an older time on
        // newer bytes, which the next Round sends again.
        let mtime_ms = mtime_ms(&self.sync_dir.join(&device).join(&name));
        let Some(bytes) = self.read_file(&device, &name) else {
            return Ok(false);
        };
        let entry = Entry {
            device,
            name,
            size: bytes.len() as u64,
            mtime_ms,
        };
        let peer: NodeId = *conn.remote_id().as_bytes();
        if !self.ledger(&peer, |l| due(l, &entry)) {
            // Gone there already, and any version it replaced with it.
            if self.answered_for(&peer, &entry) {
                self.count_done(&peer, doc_change(&entry), 0).await;
            }
            return Ok(false);
        }
        // On a task of its own, so that a Round that stops part-way does not
        // give the turn back while this is still on its way.
        let (node, conn) = (self.clone(), conn.clone());
        let put = tokio::spawn(async move {
            let _lane = lane;
            let req = Request::PutFile {
                entry: entry.clone(),
                bytes,
            };
            let taken = node.give(&conn, &req).await?;
            if taken {
                node.answer(&peer, &entry);
                node.count_done(&peer, doc_change(&entry), 0).await;
            }
            Ok(taken)
        });
        put.await.map_err(|e| e.to_string())?
    }

    /// Send a file with `req`, a `Put*` request or a deletion. Whether the
    /// Device took it: one that does not know this Device as a member (yet)
    /// says no, and has not answered for it.
    async fn give(&self, conn: &Connection, req: &Request) -> Result<bool, String> {
        Ok(matches!(self.ask(conn, req).await?, Response::Ok))
    }

    /// What this Device has in flight with `peer`: one limit per connected
    /// Device, shared by its Round and the edits sent to it at once.
    fn in_flight(&self, peer: &NodeId) -> Arc<InFlight> {
        let mut st = self.state.lock().unwrap();
        st.limits.entry(*peer).or_insert_with(InFlight::new).clone()
    }

    /// How long a Device that owes an answer may stay silent.
    fn silence(&self) -> Duration {
        Duration::from_millis(self.silence_ms.load(Ordering::Relaxed))
    }
    #[cfg(test)]
    fn set_silence(&self, d: Duration) {
        self.silence_ms
            .store(d.as_millis() as u64, Ordering::Relaxed);
    }

    /// Send `req` to the Device at the other end of `conn` and read its
    /// reply, within the silence rule.
    async fn ask(&self, conn: &Connection, req: &Request) -> Result<Response, String> {
        request(conn, req, self.silence()).await
    }

    /// Fetch one file with `req`, a `Get*` request, whose list gave it
    /// `size` bytes: the size it was let in with (`InFlight`). A reply
    /// larger than that, give or take its framing, is refused: the 64 MB
    /// limit does not trust what a paired Device claims. `None` when the
    /// Device has no such file or sent more.
    async fn fetch(
        &self,
        conn: &Connection,
        req: &Request,
        size: u64,
    ) -> Result<Option<Vec<u8>>, String> {
        let limit = usize::try_from(size).unwrap_or(usize::MAX).min(MAX_FILE) + FRAMING;
        Ok(
            match request_within(conn, req, self.silence(), limit).await? {
                Reply::Answer(Response::File(Some(bytes))) => Some(bytes),
                _ => None,
            },
        )
    }

    fn relay_hint(&self) -> Option<String> {
        self.relay.as_ref().map(|r| r.to_string()).or_else(|| {
            self.endpoint
                .addr()
                .relay_urls()
                .next()
                .map(|r| r.to_string())
        })
    }

    /// Save the membership; a failure is told to the UI rather than lost.
    fn persist(&self, m: &Membership) {
        if let Err(e) = m.save(&self.local_dir) {
            let _ = self.events.try_send(Event::Error {
                message: format!("saving the pairing data: {e}"),
            });
        }
    }

    /// The Invite for this vault, and how long it stays open. Creates the
    /// vault key on first use. The secret is kept while the Invite is open,
    /// so showing the code twice shows the same code; once it has expired or
    /// admitted a Device (#89), a new one is made.
    pub fn invite(&self) -> (Invite, Duration) {
        let mut st = self.state.lock().unwrap();
        let open = st
            .invite_issued
            .filter(|t| t.elapsed() < INVITE_TTL)
            .filter(|_| st.membership.invite_secret.is_some());
        let issued = match open {
            Some(t) => t,
            None => {
                st.membership.invite_secret = Some(rand::random());
                *st.invite_issued.insert(Instant::now())
            }
        };
        let m = &mut st.membership;
        if m.vault_key.is_none() {
            m.vault_key = Some(rand::random());
        }
        if !m.members.iter().any(|x| x.node == self.id()) {
            let mut me = self.me.clone();
            me.node = self.id();
            m.members.push(me);
            m.bump();
        }
        let invite = Invite {
            host: self.id(),
            relay: self.relay_hint(),
            secret: m.invite_secret.expect("set above"),
            vault_id: self.vault.id.clone(),
            vault_name: self.vault.name.clone(),
        };
        self.persist(&st.membership);
        (invite, INVITE_TTL.saturating_sub(issued.elapsed()))
    }

    /// Replace the invite secret; old codes stop working.
    pub fn revoke_invite(&self) {
        let mut st = self.state.lock().unwrap();
        st.rotate_invite();
        self.persist(&st.membership);
    }

    pub fn status(&self) -> Status {
        let st = self.state.lock().unwrap();
        Status {
            node: node_id_hex(&self.id()),
            relay: self.relay_hint(),
            connected: st
                .conns
                .iter()
                .filter(|(_, c)| c.close_reason().is_none())
                .map(|(n, _)| node_id_hex(n))
                .collect(),
            pending: st.pending.clone(),
            members: st.membership.members.clone(),
            joining: st.joining.is_some(),
            round_started: st.round_started,
            round_ended: st
                .round_ended
                .iter()
                .map(|(n, r)| (node_id_hex(n), *r))
                .collect(),
            progress: st.progress.summary(),
            paused: st
                .paused
                .iter()
                .filter(|n| st.membership.members.iter().any(|m| m.node == **n))
                .map(node_id_hex)
                .collect(),
        }
    }

    /// Change the sync's counts (#310).
    fn progress<R>(&self, f: impl FnOnce(&mut Progress) -> R) -> R {
        f(&mut self.state.lock().unwrap().progress)
    }

    /// Count something with `peer`, unless it was removed: what still runs
    /// with it then must not bring back the counts that went with it.
    fn count_with(&self, peer: &NodeId, f: impl FnOnce(&mut Progress)) {
        let mut st = self.state.lock().unwrap();
        if st.membership.is_member(peer) {
            f(&mut st.progress);
        }
    }

    /// Count `change` done with `peer`, and say the counts moved.
    async fn count_done(&self, peer: &NodeId, change: Change, bytes: u64) {
        self.count_with(peer, |p| p.done(peer, change, bytes));
        self.emit(Event::Progress).await;
    }

    /// The documents that landed and are still to merge, as the merge queue
    /// takes a batch: what [`Node::merged`] may count once it is over.
    pub fn landed(&self) -> Landed {
        self.progress(|p| p.landed_so_far())
    }

    /// The merge queue took in `files` (`everything`: a full comparison,
    /// which takes in every file that arrived): the documents among them
    /// this Device fetched are done (#310), if they were in `landed`. The
    /// caller announces the change.
    pub fn merged(&self, landed: &Landed, files: &[Arrived], everything: bool) {
        self.progress(|p| {
            p.merged(
                landed,
                files.iter().map(|f| (f.device.as_str(), f.id.as_str())),
                everything,
            )
        });
    }

    /// "Sync now": wake every Device's loop, so each Device online starts a
    /// Round, and return the status as it was just before. A Round that
    /// ends with a number past its `round_started` started after the press;
    /// one under way at the press ends with a number at most that.
    pub fn sync_now(&self) -> Status {
        let before = self.status();
        self.notify_changed();
        before
    }

    /// Approve or deny a pending join. Either answer uses up the Invite
    /// (#89). Approval adds the member, unless it was removed, its id was
    /// retired, or another member holds that id: a removed Device stays
    /// removed, and a wiped one comes back with a fresh id. Returns whether
    /// the Device was admitted, or for a denial whether it was pending.
    pub fn approve(&self, node: &NodeId, allow: bool) -> bool {
        let mut st = self.state.lock().unwrap();
        let Some(i) = st.pending.iter().position(|m| &m.node == node) else {
            return false;
        };
        let member = st.pending.remove(i);
        st.rotate_invite();
        let admitted = allow && st.membership.refuses(&member).is_none();
        if admitted {
            st.membership.members.push(member);
            st.membership.bump();
        }
        self.persist(&st.membership);
        drop(st);
        self.notify_changed();
        admitted || !allow
    }

    /// Remove a Device from the vault; every peer will refuse it from now on.
    /// Retire a Device by its sync folder name, whether or not it is still a
    /// member.
    ///
    /// `remove` needs a node id, which only a Device that paired through this
    /// roster has. A Device retired before removals were recorded — or one
    /// whose folder arrived from a peer that had it — is known by its folder
    /// alone, and that is exactly the Device whose snapshots must stop being
    /// trusted.
    pub fn forget_device(&self, device: &DeviceId) {
        let mut st = self.state.lock().unwrap();
        let m = &mut st.membership;
        if m.removed_devices.contains(device) {
            return;
        }
        m.removed_devices.push(device.clone());
        // A member holding that folder goes too, so it is not re-admitted on
        // the next round.
        if let Some(node) = m
            .members
            .iter()
            .find(|x| x.device_id == *device)
            .map(|x| x.node)
        {
            m.members.retain(|x| x.node != node);
            if !m.removed.contains(&node) {
                m.removed.push(node);
            }
            if let Some(c) = st.conns.remove(&node) {
                c.close(iroh::endpoint::VarInt::from_u32(0), b"removed");
            }
            st.paused.retain(|n| *n != node);
            st.forget_counts(&node);
        }
        st.membership.bump();
        st.rotate_secrets();
        self.persist(&st.membership);
        drop(st);
        self.notify_changed();
    }

    pub fn remove(&self, node: &NodeId) {
        let mut st = self.state.lock().unwrap();
        let m = &mut st.membership;
        // Take the device id before dropping the Member: the folder to stop
        // trusting is named by the device, not by the node.
        let device = m
            .members
            .iter()
            .find(|x| &x.node == node)
            .map(|x| x.device_id.clone());
        m.members.retain(|x| &x.node != node);
        if !m.removed.contains(node) {
            m.removed.push(*node);
        }
        if let Some(d) = device {
            if !m.removed_devices.contains(&d) {
                m.removed_devices.push(d);
            }
        }
        m.bump();
        st.rotate_secrets();
        self.persist(&st.membership);
        if let Some(c) = st.conns.remove(node) {
            c.close(iroh::endpoint::VarInt::from_u32(0), b"removed");
        }
        st.paused.retain(|n| n != node);
        st.forget_counts(node);
        drop(st);
        self.notify_changed();
    }

    /// Start joining through an Invite: keeps asking the host until approved.
    pub fn join(self: &Arc<Self>, invite: Invite) {
        self.state.lock().unwrap().joining = Some(invite.clone());
        let node = self.clone();
        tokio::spawn(async move {
            loop {
                let still = node.state.lock().unwrap().joining.clone();
                let Some(inv) = still else { return };
                let Some(addr) = endpoint_addr(&inv.host, inv.relay.as_deref()) else {
                    node.emit(Event::Error {
                        message: "bad invite".into(),
                    })
                    .await;
                    return;
                };
                let mut me = node.me.clone();
                me.node = node.id();
                let connected =
                    match tokio::time::timeout(DIAL_TIMEOUT, node.endpoint.connect(addr, ALPN))
                        .await
                    {
                        Ok(r) => r.map_err(|e| format!("connect: {e}")),
                        Err(_) => Err("connect: timed out".to_string()),
                    };
                match connected {
                    Ok(conn) => match node
                        .ask(
                            &conn,
                            &Request::Join {
                                secret: inv.secret,
                                member: me,
                            },
                        )
                        .await
                    {
                        Ok(Response::Approved(m)) => {
                            {
                                let mut st = node.state.lock().unwrap();
                                // The host's secret is its own (#85): this
                                // Device makes its own when it shows an Invite.
                                st.membership = Membership {
                                    invite_secret: None,
                                    ..m
                                };
                                st.invite_issued = None;
                                node.persist(&st.membership);
                                st.joining = None;
                            }
                            node.emit(Event::Approved).await;
                            node.notify_changed();
                            return;
                        }
                        Ok(Response::Denied) => {
                            node.state.lock().unwrap().joining = None;
                            node.emit(Event::Denied).await;
                            return;
                        }
                        Ok(Response::Expired) => {
                            node.state.lock().unwrap().joining = None;
                            node.emit(Event::InviteExpired).await;
                            return;
                        }
                        Ok(_) => {}
                        Err(e) => node.emit(Event::Error { message: e }).await,
                    },
                    Err(message) => node.emit(Event::Error { message }).await,
                }
                tokio::time::sleep(JOIN_POLL).await;
            }
        });
    }

    async fn emit(&self, e: Event) {
        let _ = self.events.send(e).await;
    }

    /// A snapshot file landed: tell the merge queue now, not at the end of
    /// the round.
    async fn arrived(&self, e: &Entry) {
        self.emit(Event::Arrived {
            device: e.device.clone(),
            name: e.name.clone(),
        })
        .await;
    }

    // ---------------------------------------------------------------- server

    async fn serve(
        &self,
        conn: &Connection,
        mut send: SendStream,
        mut recv: RecvStream,
    ) -> Result<(), String> {
        let remote: NodeId = *conn.remote_id().as_bytes();
        // A snapshot this answer hands out, and its turn on its lane.
        let mut handed_out: Option<(OnItsWay, Entry)> = None;
        // Who is asking decides how much is read (#70): a stranger is never
        // buffered more than a join request's worth.
        let is_member = self.state.lock().unwrap().membership.is_member(&remote);
        let limit = if is_member {
            MAX_FILE + 4096
        } else {
            MAX_STRANGER_REQUEST
        };
        let bytes = recv.read_to_end(limit).await.map_err(|e| e.to_string())?;
        let req: Request = postcard::from_bytes(&bytes).map_err(|e| e.to_string())?;
        let resp = match req {
            Request::Join { secret, member } => {
                // Decide under the lock, announce after it (guards must not live across awaits).
                let (resp, announce) = {
                    let mut st = self.state.lock().unwrap();
                    let member = Member {
                        node: remote,
                        ..member
                    }
                    .capped();
                    if st.membership.removed.contains(&remote) {
                        (Response::Denied, None)
                    } else if st.membership.is_member(&remote) {
                        (Response::Approved(st.membership.for_joiner()), None)
                    } else if st.pending.iter().any(|m| m.node == remote) {
                        // Its Invite was checked when it first asked.
                        (Response::Pending, None)
                    } else if !st.invite_open(&secret) {
                        (Response::Expired, None)
                    } else if st.membership.refuses(&member).is_some() {
                        (Response::Denied, None)
                    } else {
                        st.add_pending(member.clone());
                        (Response::Pending, Some(member))
                    }
                };
                if let Some(member) = announce {
                    self.emit(Event::JoinRequest {
                        node: node_id_hex(&remote),
                        member,
                    })
                    .await;
                }
                resp
            }
            // A removed Device may still ask for the membership: that is how
            // it learns it was removed. It learns nothing else (#89).
            Request::Membership(theirs) => {
                let (resp, changed) = {
                    let mut st = self.state.lock().unwrap();
                    if is_member {
                        let changed = st.merge(&theirs);
                        if changed {
                            self.persist(&st.membership);
                        }
                        (Response::Membership(st.membership.public()), changed)
                    } else if st.membership.removed.contains(&remote) {
                        (Response::Membership(st.membership.for_removed()), false)
                    } else {
                        (Response::Denied, false)
                    }
                };
                if changed {
                    self.emit(Event::Membership).await;
                }
                resp
            }
            _ if !is_member => Response::Denied,
            Request::Hello(addr) => {
                self.learn_addr(remote, addr);
                Response::Hello(self.endpoint.addr())
            }
            Request::Manifest(theirs) => {
                // Their Round fetches what this list shows they lack: this
                // Device's Round leaves it to them (#304).
                let mine = self.manifest();
                let their_device = self.device_of(&remote);
                let pulling = newer(&mine, &theirs, their_device.as_ref().map(|d| d.as_str()))
                    .into_iter()
                    .map(version)
                    .collect();
                self.state
                    .lock()
                    .unwrap()
                    .ledgers
                    .entry(remote)
                    .or_default()
                    .pulling = pulling;
                // The first list of every Round, on every version: their
                // last Round is over, and this one carries what this list
                // shows, either way (#311).
                let changes = self.doc_changes(&remote, &mine, &theirs);
                self.expect_theirs(conn, List::Docs, changes).await;
                Response::Manifest(mine)
            }
            Request::GetFile { device, name } => {
                // Another version of it on its way there lands first (#298).
                let lane = self.lane(conn, &device, &name).await;
                let path = self.sync_dir.join(&device).join(&name);
                let mtime = mtime_ms(&path);
                let bytes = self.read_file(&device, &name);
                if let Some(b) = &bytes {
                    #[cfg(test)]
                    self.crossed.fetch_add(1, Ordering::SeqCst);
                    let e = Entry {
                        device,
                        name,
                        size: b.len() as u64,
                        mtime_ms: mtime,
                    };
                    handed_out = Some((lane, e));
                }
                Response::File(bytes)
            }
            Request::PutFile { entry, bytes } => {
                #[cfg(test)]
                self.crossed.fetch_add(1, Ordering::SeqCst);
                let landing = self.write_file(&entry, &bytes);
                self.record_landing(&remote, &entry, landing).await;
                if landing == Landing::Landed {
                    self.arrived(&entry).await;
                }
                self.emit(Event::Synced { files: 1 }).await;
                Response::Ok
            }
            Request::ConfigManifest(theirs) => {
                // Their Round fetches what this list has newer: this
                // Device's Round leaves it to them.
                let mine = config::manifest(&self.hidden_dir);
                let theirs_by: HashMap<_, _> =
                    theirs.iter().map(|e| (e.name.as_str(), e)).collect();
                let pulling = mine
                    .iter()
                    .filter(|e| config::is_newer(e, theirs_by.get(e.name.as_str()).copied()))
                    .map(config_key)
                    .collect();
                self.ledger(&remote, |l| l.configs.pulling = pulling);
                let changes = self.config_changes(&remote, &mine, &theirs);
                self.expect_theirs(conn, List::Configs, changes).await;
                Response::ConfigManifest(mine)
            }
            Request::GetConfig(name) => {
                let bytes = config::read(&self.hidden_dir, &name);
                if let Some(b) = &bytes {
                    #[cfg(test)]
                    self.crossed_other[0].fetch_add(1, Ordering::SeqCst);
                    let k = (name.clone(), config::stamp_in(&self.hidden_dir, &name, b));
                    let change = Change::Config(k.0.clone(), k.1);
                    self.ledger(&remote, |l| l.configs.answered.insert(k));
                    self.count_done(&remote, change, 0).await;
                }
                Response::File(bytes)
            }
            Request::PutConfig { name, bytes } => {
                #[cfg(test)]
                self.crossed_other[0].fetch_add(1, Ordering::SeqCst);
                // Answered for unless it failed to save, under the stamp
                // their list gave it, when the file carries one.
                let landing = config::take(&self.hidden_dir, &name, &bytes);
                if let Some(stamp) = config::stamp_of(&bytes) {
                    if landing != Landing::Failed {
                        let k = (name.clone(), stamp);
                        self.ledger(&remote, |l| l.configs.answered.insert(k));
                        self.count_done(&remote, Change::Config(name.clone(), stamp), 0)
                            .await;
                    }
                }
                if landing == Landing::Landed {
                    self.emit(Event::Config { names: vec![name] }).await;
                }
                Response::Ok
            }
            Request::AttachmentManifest(theirs) => {
                // Their Round fetches the pictures this list has and theirs
                // lacks: this Device's Round leaves them to them.
                let mine = self.attachment_manifest();
                let their_hashes: HashSet<[u8; 32]> = theirs.iter().map(|e| e.hash).collect();
                let pulling = mine
                    .iter()
                    .map(|e| e.hash)
                    .filter(|h| !their_hashes.contains(h))
                    .collect();
                self.ledger(&remote, |l| l.pictures.pulling = pulling);
                let changes = self.picture_changes(&remote, &mine, &theirs);
                self.expect_theirs(conn, List::Pictures, changes).await;
                Response::AttachmentManifest(mine)
            }
            Request::GetAttachment(name) => {
                let bytes = self.read_attachment(&name);
                if let Some(b) = &bytes {
                    #[cfg(test)]
                    self.crossed_other[1].fetch_add(1, Ordering::SeqCst);
                    let hash = sha256(b);
                    self.ledger(&remote, |l| l.pictures.answered.insert(hash));
                    let size = b.len() as u64;
                    self.count_done(&remote, Change::Picture(hash), size).await;
                }
                Response::File(bytes)
            }
            Request::PutAttachment { entry, bytes } => {
                #[cfg(test)]
                self.crossed_other[1].fetch_add(1, Ordering::SeqCst);
                let taken = self.accept_attachment(&entry, &bytes);
                // Answered for unless it failed to save.
                if taken.is_ok() {
                    self.ledger(&remote, |l| l.pictures.answered.insert(entry.hash));
                    let change = Change::Picture(entry.hash);
                    self.count_done(&remote, change, bytes.len() as u64).await;
                }
                if let Ok(Some(name)) = taken {
                    self.emit(Event::Attachments { names: vec![name] }).await;
                }
                Response::Ok
            }
            Request::BorderManifest(theirs) => {
                // Their Round takes what this list has newer: this Device's
                // Round leaves it to them.
                let mine = crate::border::manifest(&self.vault_root, &self.local_dir);
                let pulling = crate::border::exchange(&mine, &theirs)
                    .1
                    .into_iter()
                    .map(border_key)
                    .collect();
                self.ledger(&remote, |l| l.borders.pulling = pulling);
                let changes = self.border_changes(&remote, &mine, &theirs);
                self.expect_theirs(conn, List::Borders, changes).await;
                Response::BorderManifest(mine)
            }
            Request::GetBorder(name) => {
                let bytes = crate::border::offered(&self.vault_root, &self.local_dir, &name);
                if let Some(b) = &bytes {
                    #[cfg(test)]
                    self.crossed_other[2].fetch_add(1, Ordering::SeqCst);
                    let stamp = crate::border::stamp_in(&self.vault_root, &name, b);
                    let k = (name.clone(), stamp, false);
                    self.ledger(&remote, |l| l.borders.answered.insert(k));
                    let change = Change::Border(name.clone(), stamp, false);
                    self.count_done(&remote, change, 0).await;
                }
                Response::File(bytes)
            }
            Request::PutBorder { entry, bytes } => {
                #[cfg(test)]
                self.crossed_other[2].fetch_add(1, Ordering::SeqCst);
                let k = (entry.name.clone(), entry.stamp, false);
                let landing = crate::border::take(
                    &self.vault_root,
                    &self.local_dir,
                    &entry.name,
                    &bytes,
                    entry.stamp,
                );
                // Answered for unless it failed to save.
                if landing != Landing::Failed {
                    let change = Change::Border(k.0.clone(), k.1, k.2);
                    self.ledger(&remote, |l| l.borders.answered.insert(k));
                    self.count_done(&remote, change, 0).await;
                }
                if landing == Landing::Landed {
                    self.emit(Event::Borders {
                        names: vec![entry.name],
                    })
                    .await;
                }
                Response::Ok
            }
            Request::DeleteBorder(entry) => {
                #[cfg(test)]
                self.crossed_other[2].fetch_add(1, Ordering::SeqCst);
                let k = border_key(&entry);
                let landing = if entry.deleted {
                    crate::border::take_deletion(
                        &self.vault_root,
                        &self.local_dir,
                        &entry.name,
                        entry.stamp,
                    )
                } else {
                    Landing::Kept
                };
                // Answered for unless the file could not be removed.
                if landing != Landing::Failed {
                    let change = Change::Border(k.0.clone(), k.1, k.2);
                    self.ledger(&remote, |l| l.borders.answered.insert(k));
                    self.count_done(&remote, change, 0).await;
                }
                if landing == Landing::Landed {
                    self.emit(Event::Borders {
                        names: vec![entry.name],
                    })
                    .await;
                }
                Response::Ok
            }
        };
        let out = postcard::to_allocvec(&resp).map_err(|e| e.to_string())?;
        send.write_all(&out).await.map_err(|e| e.to_string())?;
        send.finish().map_err(|e| e.to_string())?;
        let all_read = matches!(send.stopped().await, Ok(None));
        if let Some((_lane, e)) = handed_out {
            // Answered for once all of it is there: a reply lost with its
            // connection, or cut short by the other Device, is still to go.
            if all_read {
                self.answer(&remote, &e);
                self.count_done(&remote, doc_change(&e), 0).await;
                tokio::time::sleep(SETTLE).await;
            }
        }
        Ok(())
    }

    async fn accept_loop(node: Arc<Node>) {
        while let Some(incoming) = node.endpoint.accept().await {
            let node = node.clone();
            tokio::spawn(async move {
                let Ok(conn) = incoming.await else { return };
                let remote_id: NodeId = *conn.remote_id().as_bytes();
                let member = node.state.lock().unwrap().membership.is_member(&remote_id);
                if member {
                    node.adopt(conn);
                    // A member reached us: run our half of the round now
                    // rather than on our next timer.
                    node.notify_changed();
                } else {
                    // A joining or removed Device, or a member this one has
                    // not heard of yet: answered, never kept (#70).
                    node.serve_stranger(&conn).await;
                }
            });
        }
    }

    /// Keep `conn` as the connection to its member and serve the peer's
    /// requests on it until it closes. Either side's rounds use it.
    fn adopt(self: &Arc<Self>, conn: Connection) {
        let remote: NodeId = *conn.remote_id().as_bytes();
        let fresh = {
            let mut st = self.state.lock().unwrap();
            let live = st
                .conns
                .get(&remote)
                .is_some_and(|c| c.close_reason().is_none());
            st.conns.insert(remote, conn.clone());
            if !live {
                st.ledgers.remove(&remote);
                st.limits.remove(&remote);
            }
            !live
        };
        let node = self.clone();
        tokio::spawn(async move {
            if fresh {
                node.emit(Event::Peer {
                    node: node_id_hex(&remote),
                    connected: true,
                })
                .await;
            }
            node.serve_conn(&conn).await;
            // Only the connection still on record speaks for the peer: an
            // older one closing after a newer replaced it changes nothing.
            let gone = {
                let mut st = node.state.lock().unwrap();
                let current = st
                    .conns
                    .get(&remote)
                    .is_some_and(|c| c.stable_id() == conn.stable_id());
                if current {
                    st.conns.remove(&remote);
                    // What was seen of the peer, and its limit, go with it:
                    // the files in flight on a newer connection still count.
                    st.ledgers.remove(&remote);
                    st.limits.remove(&remote);
                }
                st.connection_closed(&remote);
                let online = st.online(&remote);
                if !online {
                    // Gone, or removed: its next connection starts with a
                    // Round, which lists again what was refused from it.
                    st.progress.forget_owed(&remote);
                }
                // Its Round, if it ran on this connection, is over (#311).
                if !online || st.their_round_on.get(&remote) == Some(&conn.stable_id()) {
                    st.their_round_on.remove(&remote);
                    st.progress.their_round(&remote);
                }
                current
            };
            if gone {
                node.emit(Event::Peer {
                    node: node_id_hex(&remote),
                    connected: false,
                })
                .await;
                // Redial now: the peer may only have changed networks.
                node.notify_changed();
            }
        });
    }

    /// Serve a node that is not a member: one request at a time, each read
    /// capped by `serve` and bounded in time, and the connection closed once
    /// it falls idle. A stranger can then hold at most one small request in
    /// memory per connection, however many streams it opens (#70).
    async fn serve_stranger(&self, conn: &Connection) {
        while let Ok(Ok((send, recv))) =
            tokio::time::timeout(STRANGER_TIMEOUT, conn.accept_bi()).await
        {
            if tokio::time::timeout(STRANGER_TIMEOUT, self.serve(conn, send, recv))
                .await
                .is_err()
            {
                break;
            }
        }
        conn.close(iroh::endpoint::VarInt::from_u32(0), b"not a member");
    }

    async fn serve_conn(self: &Arc<Self>, conn: &Connection) {
        while let Ok((send, recv)) = conn.accept_bi().await {
            let (node, conn) = (self.clone(), conn.clone());
            tokio::spawn(async move {
                let _ = node.serve(&conn, send, recv).await;
            });
        }
    }

    fn learn_addr(&self, node: NodeId, addr: EndpointAddr) {
        if addr.id.as_bytes() != &node {
            return;
        }
        let mut st = self.state.lock().unwrap();
        if st.addrs.get(&node) != Some(&addr) {
            st.addrs.insert(node, addr);
            save_addrs(&self.local_dir, &st.addrs);
        }
    }

    /// Where to dial a member: its own last reported address, else a relay hint.
    fn dial_addr(&self, node: &NodeId) -> Option<EndpointAddr> {
        let st = self.state.lock().unwrap();
        let hint = st
            .joining
            .as_ref()
            .and_then(|i| i.relay.clone())
            .or_else(|| self.relay_hint());
        match st.addrs.get(node) {
            Some(known) if known.relay_urls().next().is_some() => Some(known.clone()),
            Some(known) => {
                let mut addr = known.clone();
                if let Some(r) = hint.and_then(|r| r.parse::<RelayUrl>().ok()) {
                    addr = addr.with_relay_url(r);
                }
                Some(addr)
            }
            None => endpoint_addr(node, hint.as_deref()),
        }
    }

    /// Swap addresses with a peer just dialled. A peer too old to know the
    /// request fails it, which is fine: it is then found as before.
    async fn hello(&self, conn: &Connection) {
        let remote: NodeId = *conn.remote_id().as_bytes();
        if let Ok(Response::Hello(addr)) =
            self.ask(conn, &Request::Hello(self.endpoint.addr())).await
        {
            self.learn_addr(remote, addr);
        }
    }

    // ---------------------------------------------------------------- client

    /// Keep one loop per paired Device (`device_loop`), so a Device that is
    /// slow or gone holds up no other: start one for a member that has none,
    /// end the one of a member that left.
    async fn dial_loop(node: Arc<Node>) {
        // Dialling before this Device has a home relay mostly fails, and a
        // failed first Round is what used to cost a whole ROUND_EVERY.
        if node.relays {
            let _ = tokio::time::timeout(ONLINE_TIMEOUT, node.endpoint.online()).await;
        }
        let mut wake = node.wake.subscribe();
        let mut loops: HashMap<NodeId, tokio::task::JoinHandle<()>> = HashMap::new();
        loop {
            let members: HashSet<NodeId> = node.others().into_iter().map(|m| m.node).collect();
            loops.retain(|id, task| {
                let keep = members.contains(id) && !task.is_finished();
                if !keep {
                    task.abort();
                }
                // Removed, maybe by another Device, with a Round running.
                if !members.contains(id) {
                    node.state.lock().unwrap().forget_counts(id);
                }
                keep
            });
            for id in members {
                loops
                    .entry(id)
                    .or_insert_with(|| tokio::spawn(Node::device_loop(node.clone(), id)));
            }
            tokio::select! {
                r = wake.changed() => if r.is_err() { return },
                _ = tokio::time::sleep(MEMBERS_EVERY) => {}
            }
        }
    }

    /// The other members, as this Device knows them now.
    fn others(&self) -> Vec<Member> {
        let me = self.id();
        let st = self.state.lock().unwrap();
        st.membership
            .members
            .iter()
            .filter(|m| m.node != me)
            .cloned()
            .collect()
    }

    /// One Device's Rounds, one after another: on start, on every wake, and
    /// every ROUND_EVERY. A Device not reached is retried sooner (1 s,
    /// doubling up to ROUND_EVERY).
    async fn device_loop(node: Arc<Node>, id: NodeId) {
        let mut wake = node.wake.subscribe();
        let mut retry = RETRY_FIRST;
        loop {
            let Some(m) = node.others().into_iter().find(|m| m.node == id) else {
                return;
            };
            let wait = if node.sync_with(m).await {
                retry = RETRY_FIRST;
                ROUND_EVERY
            } else {
                let w = retry;
                retry = (retry * 2).min(ROUND_EVERY);
                w
            };
            tokio::select! {
                r = wake.changed() => if r.is_err() { return },
                _ = tokio::time::sleep(wait) => {}
            }
        }
    }

    /// One round with one member over its live connection. Without one,
    /// start a dial and return false: the dial runs on its own, so an
    /// unreachable member never holds up the round with a reachable one.
    async fn sync_with(self: &Arc<Self>, m: Member) -> bool {
        let live = self
            .state
            .lock()
            .unwrap()
            .conns
            .get(&m.node)
            .filter(|c| c.close_reason().is_none())
            .cloned();
        let Some(conn) = live else {
            self.dial(m.node);
            return false;
        };
        let number = {
            let mut st = self.state.lock().unwrap();
            st.round_started += 1;
            // It sends what refusals so far left owed (#299).
            st.progress.start(&m.node);
            st.round_started
        };
        let result = self.round(&conn).await;
        {
            let mut st = self.state.lock().unwrap();
            let ended = st.round_ended.entry(m.node).or_default();
            *ended = (*ended).max(number);
            // Gone offline still owing changes: the sync is paused with it
            // (#313). A Round carried through with it ends that. A Round
            // may carry on past a fetch the closed connection failed, so
            // the connection says whether it went offline, not the result.
            if conn.close_reason().is_some() {
                st.connection_closed(&m.node);
            } else if result.is_ok() {
                st.paused.retain(|n| *n != m.node);
                st.owed_on_close.remove(&m.node);
            }
            // What the Round expected and did not carry is settled now.
            st.progress.end(&m.node);
        }
        self.emit(Event::RoundOver {
            node: node_id_hex(&m.node),
        })
        .await;
        if let Err(e) = result {
            // A connection that closed mid-round is the peer going away, not
            // an error: its closing already woke the loop to redial.
            if conn.close_reason().is_none() {
                self.emit(Event::Error {
                    message: format!("{}: {e}", m.name),
                })
                .await;
            }
        }
        true
    }

    /// Dial a member in the background; on success, wake the loop for a round.
    fn dial(self: &Arc<Self>, node: NodeId) {
        if !self.state.lock().unwrap().dialing.insert(node) {
            return;
        }
        let me = self.clone();
        tokio::spawn(async move {
            let conn = match me.dial_addr(&node) {
                Some(addr) => tokio::time::timeout(DIAL_TIMEOUT, me.endpoint.connect(addr, ALPN))
                    .await
                    .ok()
                    .and_then(|r| r.ok()),
                None => None,
            };
            if let Some(conn) = &conn {
                me.adopt(conn.clone());
                me.hello(conn).await;
            }
            me.state.lock().unwrap().dialing.remove(&node);
            if conn.is_some() {
                me.notify_changed();
            }
        });
    }

    /// One Round with a peer: memberships, then all four lists, then the
    /// files both ways, settings files first, then documents, Borders and
    /// pictures. Asking every list before a file moves means what the Round
    /// has to carry is known from the start. A peer on an older version
    /// cannot answer the newer lists; what it can answer still syncs.
    async fn round(self: &Arc<Self>, conn: &Connection) -> Result<(), String> {
        let mine_m = self.membership();
        if let Response::Membership(theirs) = self
            .ask(conn, &Request::Membership(mine_m.public()))
            .await?
        {
            let changed = {
                let mut st = self.state.lock().unwrap();
                let c = st.merge(&theirs);
                if c {
                    self.persist(&st.membership);
                }
                c
            };
            if changed {
                self.emit(Event::Membership).await;
            }
        }
        // The lists: documents, settings files, Borders, pictures.
        let docs = self.manifest();
        let their_docs = match self.ask(conn, &Request::Manifest(docs.clone())).await? {
            Response::Manifest(t) => t,
            _ => return Err("bad manifest reply".into()),
        };
        let configs = config::manifest(&self.hidden_dir);
        let their_configs = match self
            .ask(conn, &Request::ConfigManifest(configs.clone()))
            .await
        {
            Ok(Response::ConfigManifest(t)) => Some(t),
            _ => None,
        };
        let borders = crate::border::manifest(&self.vault_root, &self.local_dir);
        let their_borders = match self
            .ask(conn, &Request::BorderManifest(borders.clone()))
            .await
        {
            Ok(Response::BorderManifest(t)) => Some(t),
            _ => None,
        };
        let pictures = self.attachment_manifest();
        let their_pictures = match self
            .ask(conn, &Request::AttachmentManifest(pictures.clone()))
            .await
        {
            Ok(Response::AttachmentManifest(t)) => Some(t),
            _ => None,
        };
        // What the Round is to carry, counted before a file moves (#310).
        self.expect_changes(
            conn,
            (&docs, &their_docs),
            their_configs.as_deref().map(|t| (&configs[..], t)),
            their_borders.as_deref().map(|t| (&borders[..], t)),
            their_pictures.as_deref().map(|t| (&pictures[..], t)),
        )
        .await;
        // Then the files, several at a time within the one limit this Device
        // has with the other, which edits sent at once share. Settings first: a new Property schema re-reads the whole
        // Vault, cheap while it is still empty.
        let limit = self.in_flight(conn.remote_id().as_bytes());
        if let Some(theirs) = their_configs {
            let _ = self.config_round(conn, &limit, &configs, &theirs).await;
        }
        self.snapshot_round(conn, &limit, &docs, &their_docs)
            .await?;
        if let Some(theirs) = their_borders {
            let _ = self.border_round(conn, &limit, &borders, &theirs).await;
        }
        if let Some(theirs) = their_pictures {
            let _ = self
                .attachment_round(conn, &limit, &pictures, &theirs)
                .await;
        }
        Ok(())
    }

    /// Run `work` for every job, several at a time within `limit` (#303):
    /// a job waits until there is room for its size, and one over
    /// `MAX_FILE` never travels. Returns what the jobs that did something
    /// returned; the first error stops the rest.
    async fn transfers<T, R, Fut>(
        self: &Arc<Self>,
        conn: &Connection,
        limit: &Arc<InFlight>,
        jobs: Vec<(u64, T)>,
        work: impl Fn(Arc<Node>, Connection, T) -> Fut,
    ) -> Result<Vec<R>, String>
    where
        T: Send + 'static,
        R: Send + 'static,
        Fut: Future<Output = Result<Option<R>, String>> + Send + 'static,
    {
        type Done<R> = Result<Result<Option<R>, String>, tokio::task::JoinError>;
        fn reap<R>(out: &mut Vec<R>, r: Done<R>) -> Result<(), String> {
            out.extend(r.map_err(|e| e.to_string())??);
            Ok(())
        }
        let mut running = tokio::task::JoinSet::new();
        let mut out = Vec::new();
        for (size, job) in jobs {
            let Some(room) = limit.admit(size).await else {
                continue;
            };
            while let Some(r) = running.try_join_next() {
                reap(&mut out, r)?;
            }
            let job = work(self.clone(), conn.clone(), job);
            running.spawn(async move {
                let _room = room;
                job.await
            });
        }
        while let Some(r) = running.join_next().await {
            reap(&mut out, r)?;
        }
        Ok(out)
    }

    /// Snapshot files both ways: pull what the peer has newer, push what
    /// this Device has newer, each side's own folder excepted. A version
    /// the peer has already answered for is neither fetched nor sent again,
    /// and one its own Round is fetching is not sent (#304). One it holds
    /// that was refused here, being older than this Device's, is not fetched
    /// again either, and the newer one is sent whatever their times say.
    async fn snapshot_round(
        self: &Arc<Self>,
        conn: &Connection,
        limit: &Arc<InFlight>,
        mine: &[Entry],
        theirs: &[Entry],
    ) -> Result<(), String> {
        let peer: NodeId = *conn.remote_id().as_bytes();
        // Pull what they have newer, except my own device folder.
        let pulls = self
            .doc_pulls(&peer, mine, theirs)
            .into_iter()
            .map(|e| (e.size, e))
            .collect::<Vec<_>>();
        let pulled = self
            .transfers(conn, limit, pulls, move |me, conn, e: Entry| async move {
                // They may have sent it meanwhile, in their own Round.
                if !me.ledger(&peer, |l| l.wants(&e)) {
                    if me.answered_for(&peer, &e) {
                        me.count_done(&peer, doc_change(&e), 0).await;
                    }
                    return Ok(None);
                }
                let req = Request::GetFile {
                    device: e.device.clone(),
                    name: e.name.clone(),
                };
                let Some(bytes) = me.fetch(&conn, &req, e.size).await? else {
                    return Ok(None);
                };
                let landing = me.write_file(&e, &bytes);
                me.record_landing(&peer, &e, landing).await;
                if landing == Landing::Landed {
                    me.arrived(&e).await;
                }
                Ok(Some(()))
            })
            .await?
            .len();
        // Push what I have newer, except their own device folder.
        let pushes = self
            .doc_gives(&peer, mine, theirs)
            .into_iter()
            .filter(|e| self.sends(&peer, e))
            .map(|e| (e.size, e.clone()))
            .collect::<Vec<_>>();
        self.transfers(conn, limit, pushes, move |me, conn, e: Entry| async move {
            // Their Round may have fetched it, or begun to, meanwhile: done
            // once it answered for it, which serving it counts (#311).
            if !me.sends(&peer, &e) {
                if me.answered_for(&peer, &e) {
                    me.count_done(&peer, doc_change(&e), 0).await;
                }
                return Ok(None);
            }
            // On its turn, and as it is by then: an edit sent at once may
            // have carried this version there, or a newer one.
            let lane = me.lane(&conn, &e.device, &e.name).await;
            let sent = me
                .put_snapshot(&conn, lane, e.device, e.name, Ledger::needs)
                .await?;
            Ok(sent.then_some(()))
        })
        .await?;
        if pulled > 0 {
            self.emit(Event::RoundEnded).await;
            self.emit(Event::Synced { files: pulled }).await;
        }
        Ok(())
    }

    /// The snapshots this Device's Round fetches from `peer`: what it has
    /// newer, except this Device's own folder, what it answered for and what
    /// was refused here.
    fn doc_pulls(&self, peer: &NodeId, mine: &[Entry], theirs: &[Entry]) -> Vec<Entry> {
        let st = self.state.lock().unwrap();
        let ledger = st.ledgers.get(peer);
        newer(theirs, mine, Some(self.me.device_id.as_str()))
            .into_iter()
            .filter(|e| Self::travels(e) && ledger.is_none_or(|l| l.wants(e)))
            .cloned()
            .collect()
    }

    /// The snapshots this Device's Round sends `peer`, before it leaves out
    /// what `peer`'s own Round is fetching: what it has newer, except
    /// `peer`'s own folder and what `peer` answered for. A version refused
    /// here looks newer by its time alone, so `peer` counts as lacking it.
    fn doc_gives<'a>(&self, peer: &NodeId, mine: &'a [Entry], theirs: &[Entry]) -> Vec<&'a Entry> {
        let their_device = self.device_of(peer);
        let st = self.state.lock().unwrap();
        let ledger = st.ledgers.get(peer);
        let kept = theirs
            .iter()
            .filter(|e| ledger.is_none_or(|l| !l.refused.contains(&version(e))))
            .cloned()
            .collect::<Vec<_>>();
        newer(mine, &kept, their_device.as_ref().map(|d| d.as_str()))
            .into_iter()
            .filter(|e| {
                Self::travels(e) && ledger.is_none_or(|l| !l.answered.contains(&version(e)))
            })
            .collect()
    }

    /// The settings files this Device's Round sends `peer`, the same way.
    fn config_gives<'a>(
        &self,
        peer: &NodeId,
        mine: &'a [ConfigEntry],
        theirs: &[ConfigEntry],
    ) -> Vec<&'a ConfigEntry> {
        let theirs_by: HashMap<_, _> = theirs.iter().map(|e| (e.name.as_str(), e)).collect();
        mine.iter()
            .filter(|e| {
                config::is_newer(e, theirs_by.get(e.name.as_str()).copied())
                    && !self.ledger(peer, |l| l.configs.answered.contains(&config_key(e)))
            })
            .collect()
    }

    /// The Borders, and deletions of Borders, this Device's Round gives
    /// `peer`, the same way; none it would not hand out (`border::travels`).
    fn border_gives<'a>(
        &self,
        peer: &NodeId,
        mine: &'a [BorderEntry],
        theirs: &'a [BorderEntry],
    ) -> Vec<&'a BorderEntry> {
        crate::border::exchange(mine, theirs)
            .1
            .into_iter()
            .filter(|e| !self.ledger(peer, |l| l.borders.answered.contains(&border_key(e))))
            .filter(|e| e.deleted || crate::border::travels(&self.vault_root, &e.name))
            .collect()
    }

    /// The pictures this Device's Round sends `peer`, each once, the same way.
    fn picture_gives<'a>(
        &self,
        peer: &NodeId,
        mine: &'a [AttachmentEntry],
        theirs: &[AttachmentEntry],
    ) -> Vec<&'a AttachmentEntry> {
        let their_hashes: HashSet<[u8; 32]> = theirs.iter().map(|e| e.hash).collect();
        let mut seen = HashSet::new();
        // `read_attachment` hands out none of a folder that is a link out of
        // the Vault. They stay listed, so that nobody sends them back here.
        if !crate::vault_path::confined(&self.vault_root, &self.attachments_dir) {
            return Vec::new();
        }
        mine.iter()
            .filter(|e| {
                !their_hashes.contains(&e.hash)
                    && seen.insert(e.hash)
                    && !self.ledger(peer, |l| l.pictures.answered.contains(&e.hash))
            })
            .collect()
    }

    /// The settings files this Device's Round fetches from `peer`.
    fn config_takes(
        &self,
        peer: &NodeId,
        mine: &[ConfigEntry],
        theirs: &[ConfigEntry],
    ) -> Vec<ConfigEntry> {
        let mine_by: HashMap<_, _> = mine.iter().map(|e| (e.name.as_str(), e)).collect();
        theirs
            .iter()
            .filter(|e| {
                // One only a later version of the app syncs is left to it.
                config::is_synced(&e.name)
                    && config::is_newer(e, mine_by.get(e.name.as_str()).copied())
                    && !self.ledger(peer, |l| l.configs.answered.contains(&config_key(e)))
            })
            .cloned()
            .collect()
    }

    /// The Borders, and deletions of Borders, this Device's Round takes
    /// from `peer`.
    fn border_takes(
        &self,
        peer: &NodeId,
        mine: &[BorderEntry],
        theirs: &[BorderEntry],
    ) -> Vec<BorderEntry> {
        crate::border::exchange(mine, theirs)
            .0
            .into_iter()
            .filter(|e| !self.ledger(peer, |l| l.borders.answered.contains(&border_key(e))))
            .cloned()
            .collect()
    }

    /// The pictures this Device's Round fetches from `peer`, each once.
    fn picture_takes(
        &self,
        peer: &NodeId,
        mine: &[AttachmentEntry],
        theirs: &[AttachmentEntry],
    ) -> Vec<AttachmentEntry> {
        let my_hashes: HashSet<[u8; 32]> = mine.iter().map(|e| e.hash).collect();
        let mut seen = HashSet::new();
        theirs
            .iter()
            .filter(|e| {
                !my_hashes.contains(&e.hash)
                    && seen.insert(e.hash)
                    && Self::attachment_name_ok(&e.name)
                    && e.size <= MAX_FILE as u64
                    && !self.ledger(peer, |l| l.pictures.answered.contains(&e.hash))
            })
            .cloned()
            .collect()
    }

    /// The snapshots that cross between this Device and `peer` in a sync,
    /// either way, from both sides' lists, as changes (#310, #311). Each
    /// side's Round moves them by the same rules, so this Device's lists or
    /// the ones `peer` sends give the same changes.
    fn doc_changes(&self, peer: &NodeId, mine: &[Entry], theirs: &[Entry]) -> Vec<(Change, u64)> {
        let takes = self.doc_pulls(peer, mine, theirs);
        let gives = self.doc_gives(peer, mine, theirs);
        let both = takes.iter().chain(gives);
        both.map(|e| (doc_change(e), 0)).collect()
    }

    /// The same for settings files.
    fn config_changes(
        &self,
        peer: &NodeId,
        mine: &[ConfigEntry],
        theirs: &[ConfigEntry],
    ) -> Vec<(Change, u64)> {
        let takes = self.config_takes(peer, mine, theirs);
        let gives = self.config_gives(peer, mine, theirs);
        let both = takes.iter().chain(gives);
        both.filter(|e| e.size <= MAX_FILE as u64)
            .map(|e| (Change::Config(e.name.clone(), e.stamp), 0))
            .collect()
    }

    /// The same for Borders.
    fn border_changes(
        &self,
        peer: &NodeId,
        mine: &[BorderEntry],
        theirs: &[BorderEntry],
    ) -> Vec<(Change, u64)> {
        let mut takes = self.border_takes(peer, mine, theirs);
        self.ledger(peer, |l| {
            takes.retain(|e| !l.borders.unserved.contains(&border_key(e)))
        });
        let gives = self.border_gives(peer, mine, theirs);
        let both = takes.iter().chain(gives);
        both.filter(|e| e.size <= MAX_FILE as u64)
            .map(|e| (Change::Border(e.name.clone(), e.stamp, e.deleted), 0))
            .collect()
    }

    /// The same for pictures, with their bytes.
    fn picture_changes(
        &self,
        peer: &NodeId,
        mine: &[AttachmentEntry],
        theirs: &[AttachmentEntry],
    ) -> Vec<(Change, u64)> {
        let mut takes = self.picture_takes(peer, mine, theirs);
        self.ledger(peer, |l| {
            takes.retain(|e| !l.pictures.unserved.contains(&e.hash))
        });
        let gives = self.picture_gives(peer, mine, theirs);
        let both = takes.iter().chain(gives);
        // A size from their list counts at most `MAX_FILE`, the most a
        // picture that travels can be.
        both.map(|e| (Change::Picture(e.hash), e.size.min(MAX_FILE as u64)))
            .collect()
    }

    /// Count what a Round is to carry with the other Device, both ways,
    /// from both sides' lists (#310, #311). A list the other Device could
    /// not give counts nothing.
    async fn expect_changes(
        &self,
        conn: &Connection,
        docs: (&[Entry], &[Entry]),
        configs: Option<(&[ConfigEntry], &[ConfigEntry])>,
        borders: Option<(&[BorderEntry], &[BorderEntry])>,
        pictures: Option<(&[AttachmentEntry], &[AttachmentEntry])>,
    ) {
        let peer: NodeId = *conn.remote_id().as_bytes();
        let mut changes = self.doc_changes(&peer, docs.0, docs.1);
        if let Some((mine, theirs)) = configs {
            changes.extend(self.config_changes(&peer, mine, theirs));
        }
        if let Some((mine, theirs)) = borders {
            changes.extend(self.border_changes(&peer, mine, theirs));
        }
        if let Some((mine, theirs)) = pictures {
            changes.extend(self.picture_changes(&peer, mine, theirs));
        }
        if changes.is_empty() {
            return;
        }
        self.count_with(&peer, |p| {
            for (c, bytes) in changes {
                p.expect(&peer, c, bytes);
            }
        });
        self.emit(Event::Progress).await;
    }

    /// Count what `peer`'s own Round is to carry with this Device, worked
    /// out from its list of `list` (#311): a Device on v0.0.29 sends them
    /// one after another, each just before its files, so the total may
    /// grow, and the sync lasts until its last list came.
    async fn expect_theirs(&self, conn: &Connection, list: List, changes: Vec<(Change, u64)>) {
        let peer: NodeId = *conn.remote_id().as_bytes();
        {
            // Closed while its list was compared: what it lists is not to
            // come. Checked under the lock its closing takes to settle its
            // Round, so a list is either settled there or never counted.
            // Nor is one from a Device with no connection kept (`adopt`):
            // removed, or learnt of since it connected.
            let mut st = self.state.lock().unwrap();
            if conn.close_reason().is_some() || !st.online(&peer) || !st.membership.is_member(&peer)
            {
                return;
            }
            st.their_round_on.insert(peer, conn.stable_id());
            st.progress.their_list(&peer, list, changes);
        }
        self.emit(Event::Progress).await;
    }

    /// The Device id of the member at `node`, if it is one.
    fn device_of(&self, node: &NodeId) -> Option<DeviceId> {
        self.state
            .lock()
            .unwrap()
            .membership
            .members
            .iter()
            .find(|m| m.node == *node)
            .map(|m| m.device_id.clone())
    }

    /// Record that `peer` has answered for this version of a snapshot (#304).
    fn answer(&self, peer: &NodeId, e: &Entry) {
        let mut st = self.state.lock().unwrap();
        st.ledgers
            .entry(*peer)
            .or_default()
            .answered
            .insert(version(e));
    }

    /// Look at or change what this Device saw of `peer` (#304).
    fn ledger<R>(&self, peer: &NodeId, f: impl FnOnce(&mut Ledger) -> R) -> R {
        let mut st = self.state.lock().unwrap();
        f(st.ledgers.entry(*peer).or_default())
    }

    /// Record what became of a snapshot `peer` delivered: answered for once
    /// it is on disk. One that failed to save is still to come. An older one
    /// refused is not answered for (`Ledger::refused`), and nor is any other
    /// version any more: the newer one may have been replaced over there.
    ///
    /// The sync counts it the same way (#299). A document that landed is
    /// done once the merge queue has taken it in (`merged`), any other file
    /// at once. A refused one is not to come any more; the newer one is
    /// owed back in its place, so the sync is not over before it went.
    async fn record_landing(&self, peer: &NodeId, e: &Entry, landing: Landing) {
        let change = doc_change(e);
        match landing {
            Landing::Landed if Arrived::of_file(&e.device, &e.name).is_some() => {
                self.answer(peer, e);
                self.count_with(peer, |p| p.landed(peer, change));
                self.emit(Event::Progress).await;
            }
            Landing::Landed | Landing::Kept => {
                self.answer(peer, e);
                self.count_done(peer, change, 0).await;
            }
            Landing::Older => {
                self.ledger(peer, |l| {
                    l.answered.retain(|v| v.0 != e.device || v.1 != e.name);
                    l.refused.insert(version(e));
                });
                let newer = self.owed_for(peer, e).map(|e| doc_change(&e));
                {
                    // Owed only while it is connected, under the lock its
                    // connection closing takes to forget what it is owed.
                    let mut st = self.state.lock().unwrap();
                    let newer = newer.filter(|_| st.conns.contains_key(peer));
                    st.progress.refused(peer, change, newer);
                }
                self.emit(Event::Progress).await;
            }
            Landing::Failed => {}
        }
    }

    /// The version this Device's next Round sends `peer` for `e`, an older
    /// one it was refused; none in `peer`'s own folder, which only it writes.
    fn owed_for(&self, peer: &NodeId, e: &Entry) -> Option<Entry> {
        if self.device_of(peer).is_some_and(|d| d.as_str() == e.device) {
            return None;
        }
        let path = self.sync_dir.join(&e.device).join(&e.name);
        let size = fs::metadata(&path).ok()?.len();
        Some(Entry {
            size,
            mtime_ms: mtime_ms(&path),
            ..e.clone()
        })
        .filter(Self::travels)
    }

    /// Whether `peer` has answered for this version of a snapshot.
    fn answered_for(&self, peer: &NodeId, e: &Entry) -> bool {
        self.ledger(peer, |l| l.answered.contains(&version(e)))
    }

    /// Whether this version of a snapshot is still to be sent to `peer`:
    /// it has not answered for it, and its own Round is not fetching it.
    fn sends(&self, peer: &NodeId, e: &Entry) -> bool {
        let st = self.state.lock().unwrap();
        st.ledgers.get(peer).is_none_or(|l| l.needs(e))
    }

    /// Border files both ways, whole, newest stamp wins (ADR 0023): a Border
    /// is edited in place, so it travels like a config file, not a picture,
    /// and a deletion travels as a tombstone. `accept` and `forget` compare
    /// with what is on disk here, so a stale manifest never does harm. A
    /// version the peer has answered for is neither fetched nor sent again,
    /// and one its own Round is taking is not sent.
    async fn border_round(
        self: &Arc<Self>,
        conn: &Connection,
        limit: &Arc<InFlight>,
        mine: &[BorderEntry],
        theirs: &[BorderEntry],
    ) -> Result<(), String> {
        let peer: NodeId = *conn.remote_id().as_bytes();
        let give = self.border_gives(&peer, mine, theirs);
        let take = self
            .border_takes(&peer, mine, theirs)
            .into_iter()
            .map(|e| (e.size, e))
            .collect::<Vec<_>>();
        let got = self
            .transfers(conn, limit, take, |me, conn, e: BorderEntry| async move {
                Ok(me.take_border(&conn, &e).await?.then_some(e.name))
            })
            .await?;
        let give = give
            .into_iter()
            .filter(|e| self.ledger(&peer, |l| l.borders.needs(&border_key(e))))
            .map(|e| (e.size, e.clone()))
            .collect::<Vec<_>>();
        self.transfers(conn, limit, give, |me, conn, e: BorderEntry| async move {
            me.give_border(&conn, &e).await.map(Some)
        })
        .await?;
        if !got.is_empty() {
            self.emit(Event::Borders { names: got }).await;
        }
        Ok(())
    }

    /// Take a peer's newer Border, or its deletion. Returns whether anything
    /// changed here.
    async fn take_border(&self, conn: &Connection, e: &BorderEntry) -> Result<bool, String> {
        let (root, local) = (&self.vault_root, &self.local_dir);
        let (peer, k) = (*conn.remote_id().as_bytes(), border_key(e));
        let change = || Change::Border(k.0.clone(), k.1, k.2);
        if e.deleted {
            // Done unless the file could not be removed: still to take.
            let landing = crate::border::take_deletion(root, local, &e.name, e.stamp);
            if landing != Landing::Failed {
                self.count_done(&peer, change(), 0).await;
            }
            return Ok(landing == Landing::Landed);
        }
        // They may have sent it meanwhile, in their own Round.
        if self.ledger(&peer, |l| l.borders.answered.contains(&k)) {
            self.count_done(&peer, change(), 0).await;
            return Ok(false);
        }
        let get = Request::GetBorder(e.name.clone());
        let Some(bytes) = self.fetch(conn, &get, e.size).await? else {
            self.ledger(&peer, |l| l.borders.unserved.insert(k));
            return Ok(false);
        };
        let landing = crate::border::take(root, local, &e.name, &bytes, e.stamp);
        // Answered for unless it failed to save.
        if landing != Landing::Failed {
            self.ledger(&peer, |l| l.borders.answered.insert(k.clone()));
            self.count_done(&peer, change(), 0).await;
        }
        Ok(landing == Landing::Landed)
    }

    /// Give a peer this Device's newer Border, or its deletion.
    async fn give_border(&self, conn: &Connection, e: &BorderEntry) -> Result<(), String> {
        let (peer, k) = (*conn.remote_id().as_bytes(), border_key(e));
        let change = Change::Border(k.0.clone(), k.1, k.2);
        // Their Round may have taken it, or begun to, meanwhile.
        if !self.ledger(&peer, |l| l.borders.needs(&k)) {
            if self.ledger(&peer, |l| l.borders.answered.contains(&k)) {
                self.count_done(&peer, change, 0).await;
            }
            return Ok(());
        }
        let req = if e.deleted {
            Some(Request::DeleteBorder(e.clone()))
        } else {
            crate::border::read_file(&self.vault_root, &e.name).map(|bytes| Request::PutBorder {
                entry: e.clone(),
                bytes,
            })
        };
        if let Some(req) = req {
            if self.give(conn, &req).await? {
                self.ledger(&peer, |l| l.borders.answered.insert(k));
                self.count_done(&peer, change, 0).await;
            }
        }
        Ok(())
    }

    /// Pictures both ways, matched by content hash (ADR 0020). A picture
    /// the peer has answered for is neither fetched nor sent again, and one
    /// its own Round is fetching is not sent.
    async fn attachment_round(
        self: &Arc<Self>,
        conn: &Connection,
        limit: &Arc<InFlight>,
        mine: &[AttachmentEntry],
        theirs: &[AttachmentEntry],
    ) -> Result<(), String> {
        let peer: NodeId = *conn.remote_id().as_bytes();
        let take = self.picture_takes(&peer, mine, theirs);
        let take = take.into_iter().map(|e| (e.size, e)).collect::<Vec<_>>();
        let got = self
            .transfers(
                conn,
                limit,
                take,
                move |me, conn, e: AttachmentEntry| async move {
                    // They may have sent it meanwhile, in their own Round.
                    if me.ledger(&peer, |l| l.pictures.answered.contains(&e.hash)) {
                        // `picture_takes` let in no size over `MAX_FILE`.
                        me.count_done(&peer, Change::Picture(e.hash), e.size).await;
                        return Ok(None);
                    }
                    let req = Request::GetAttachment(e.name.clone());
                    let Some(bytes) = me.fetch(&conn, &req, e.size).await? else {
                        me.ledger(&peer, |l| l.pictures.unserved.insert(e.hash));
                        return Ok(None);
                    };
                    let taken = me.accept_attachment(&e, &bytes);
                    // Answered for unless it failed to save.
                    if taken.is_ok() {
                        me.ledger(&peer, |l| l.pictures.answered.insert(e.hash));
                        let size = bytes.len() as u64;
                        me.count_done(&peer, Change::Picture(e.hash), size).await;
                    }
                    Ok(taken.ok().flatten())
                },
            )
            .await?;
        let give = self.picture_gives(&peer, mine, theirs).into_iter();
        let give = give.filter(|e| self.ledger(&peer, |l| l.pictures.needs(&e.hash)));
        let give = give.map(|e| (e.size, e.clone())).collect::<Vec<_>>();
        self.transfers(
            conn,
            limit,
            give,
            move |me, conn, e: AttachmentEntry| async move {
                let (hash, size) = (e.hash, e.size);
                // Their Round may have fetched it, or begun to, meanwhile.
                if !me.ledger(&peer, |l| l.pictures.needs(&hash)) {
                    if me.ledger(&peer, |l| l.pictures.answered.contains(&hash)) {
                        me.count_done(&peer, Change::Picture(hash), size).await;
                    }
                    return Ok(None);
                }
                let Some(bytes) = me.read_attachment(&e.name) else {
                    return Ok(None);
                };
                let req = Request::PutAttachment { entry: e, bytes };
                if me.give(&conn, &req).await? {
                    me.ledger(&peer, |l| l.pictures.answered.insert(hash));
                    me.count_done(&peer, Change::Picture(hash), size).await;
                }
                Ok(Some(()))
            },
        )
        .await?;
        if !got.is_empty() {
            self.emit(Event::Attachments { names: got }).await;
        }
        Ok(())
    }

    /// Config files both ways, whole, newest stamp wins (ADR 0016). A
    /// version the peer has answered for is neither fetched nor sent again,
    /// and one its own Round is fetching is not sent.
    async fn config_round(
        self: &Arc<Self>,
        conn: &Connection,
        limit: &Arc<InFlight>,
        mine: &[ConfigEntry],
        theirs: &[ConfigEntry],
    ) -> Result<(), String> {
        let peer: NodeId = *conn.remote_id().as_bytes();
        let take = self.config_takes(&peer, mine, theirs);
        let take = take.into_iter().map(|e| (e.size, e)).collect::<Vec<_>>();
        let got = self
            .transfers(
                conn,
                limit,
                take,
                move |me, conn, e: ConfigEntry| async move {
                    let k = config_key(&e);
                    let change = Change::Config(k.0.clone(), k.1);
                    // They may have sent it meanwhile, in their own Round.
                    if me.ledger(&peer, |l| l.configs.answered.contains(&k)) {
                        me.count_done(&peer, change, 0).await;
                        return Ok(None);
                    }
                    let req = Request::GetConfig(e.name.clone());
                    let Some(bytes) = me.fetch(&conn, &req, e.size).await? else {
                        return Ok(None);
                    };
                    let landing = config::take(&me.hidden_dir, &e.name, &bytes);
                    // Answered for unless it failed to save.
                    if landing != Landing::Failed {
                        me.ledger(&peer, |l| l.configs.answered.insert(k));
                        me.count_done(&peer, change, 0).await;
                    }
                    Ok((landing == Landing::Landed).then_some(e.name))
                },
            )
            .await?;
        let give = self.config_gives(&peer, mine, theirs).into_iter();
        let give = give.filter(|e| self.ledger(&peer, |l| l.configs.needs(&config_key(e))));
        let give = give.map(|e| (e.size, e.clone())).collect::<Vec<_>>();
        self.transfers(
            conn,
            limit,
            give,
            move |me, conn, e: ConfigEntry| async move {
                let k = config_key(&e);
                let change = Change::Config(k.0.clone(), k.1);
                // Their Round may have fetched it, or begun to, meanwhile.
                if !me.ledger(&peer, |l| l.configs.needs(&k)) {
                    if me.ledger(&peer, |l| l.configs.answered.contains(&k)) {
                        me.count_done(&peer, change, 0).await;
                    }
                    return Ok(None);
                }
                let Some(bytes) = config::read(&me.hidden_dir, &e.name) else {
                    return Ok(None);
                };
                let req = Request::PutConfig {
                    name: e.name,
                    bytes,
                };
                if me.give(&conn, &req).await? {
                    me.ledger(&peer, |l| l.configs.answered.insert(k));
                    me.count_done(&peer, change, 0).await;
                }
                Ok(Some(()))
            },
        )
        .await?;
        if !got.is_empty() {
            self.emit(Event::Config { names: got }).await;
        }
        Ok(())
    }

    // ---------------------------------------------------------------- files

    fn manifest(&self) -> Vec<Entry> {
        let mut out = Vec::new();
        let Ok(devices) = fs::read_dir(&self.sync_dir) else {
            return out;
        };
        let removed = self
            .state
            .lock()
            .unwrap()
            .membership
            .removed_devices
            .clone();
        for d in devices.flatten() {
            if !d.path().is_dir() {
                continue;
            }
            // Only a folder named by a Device id is a Device's (#90).
            let Some(device) = DeviceId::parse(&d.file_name().to_string_lossy()) else {
                continue;
            };
            // A retired Device's folder is not advertised, so a peer that
            // still holds it does not learn of it from here and mirroring
            // stops spreading it.
            if removed.contains(&device) {
                continue;
            }
            let device = String::from(device);
            if let Ok(files) = fs::read_dir(d.path()) {
                for f in files.flatten() {
                    let p = f.path();
                    if !p.is_file() {
                        continue;
                    }
                    let name = f.file_name().to_string_lossy().to_string();
                    if !(name.ends_with(".loro") || name == "device.json") {
                        continue;
                    }
                    let size = fs::metadata(&p).map(|m| m.len()).unwrap_or(0);
                    out.push(Entry {
                        device: device.clone(),
                        name,
                        size,
                        mtime_ms: mtime_ms(&p),
                    });
                }
            }
        }
        out
    }

    /// A name a peer sent is used as one path component on this Device, so it
    /// must stay one on every platform. On Windows `c:x` joins as a
    /// drive-relative path, `x:y` names an alternate data stream, and `CON` or
    /// a trailing dot is not the file it says; none of them is a name this app
    /// ever makes, except from an `id` the user or another tool wrote
    /// (`document::is_usable_id`): such a snapshot does not travel.
    fn safe(name: &str) -> bool {
        const RESERVED: [&str; 4] = ["CON", "PRN", "AUX", "NUL"];
        let stem = name.split('.').next().unwrap_or("").to_ascii_uppercase();
        let numbered = (stem.starts_with("COM") || stem.starts_with("LPT"))
            && stem.len() == 4
            && stem.as_bytes()[3].is_ascii_digit();
        !name.is_empty()
            && name != "."
            && name != ".."
            && !name.ends_with(['.', ' '])
            && !name
                .chars()
                .any(|c| c.is_control() || "/\\:<>\"|?*".contains(c))
            && !RESERVED.contains(&stem.as_str())
            && !numbered
    }

    /// Whether a snapshot a list names is one Pairing moves: a name that is
    /// a file name on every platform, and no more than `MAX_FILE`. The rest
    /// is neither asked for, sent nor counted (#299).
    fn travels(e: &Entry) -> bool {
        DeviceId::parse(&e.device).is_some() && Self::safe(&e.name) && e.size <= MAX_FILE as u64
    }

    fn read_file(&self, device: &str, name: &str) -> Option<Vec<u8>> {
        let device = DeviceId::parse(device)?;
        if !Self::safe(name) {
            return None;
        }
        // One over the limit never travels (#303): a peer could not take it.
        fs::read(self.sync_dir.join(&device).join(name))
            .ok()
            .filter(|b| b.len() <= MAX_FILE)
    }

    /// Store a snapshot a peer sent into its Device's folder. The folder is
    /// named by a Device id, compared case-blind with this Device's own and
    /// the retired ones, since the disk may not tell `01abc` from `01ABC`
    /// (#90). `Landed` when new bytes landed; an unchanged or refused file
    /// is `Kept`, not news; one the snapshot here supersedes is `Older` and
    /// changes nothing; a write that failed is `Failed`, and the file is
    /// still to fetch.
    fn write_file(&self, e: &Entry, bytes: &[u8]) -> Landing {
        let Some(device) = DeviceId::parse(&e.device) else {
            return Landing::Kept;
        };
        if !Self::safe(&e.name) || device == self.me.device_id {
            return Landing::Kept;
        }
        // A peer that has not yet merged the removal will still offer the
        // retired Device's snapshots; refusing them here is what keeps the
        // folder from coming back.
        if self
            .state
            .lock()
            .unwrap()
            .membership
            .removed_devices
            .contains(&device)
        {
            return Landing::Kept;
        }
        let dir = self.sync_dir.join(&device);
        let _ = fs::create_dir_all(&dir);
        let path = dir.join(&e.name);
        // The file keeps the peer's time so every Device agrees on which copy
        // is newer, but a clock far ahead is pulled back to a day past this
        // one: a time near `i64::MAX` would win every round and does not fit
        // in a file time everywhere.
        let mtime = config::clamp_stamp(e.mtime_ms);
        let _one_at_a_time = self.landing.lock().unwrap_or_else(|p| p.into_inner());
        let mine = fs::read(&path).ok();
        if mine.as_deref() == Some(bytes) {
            // Nothing new. A fast clock offers the same file every round;
            // touching it would make it look freshly arrived each time.
            if config::plausible(e.mtime_ms) && e.mtime_ms > mtime_ms(&path) {
                Self::set_mtime(&path, mtime);
            }
            return Landing::Kept;
        }
        if mine.is_some_and(|mine| supersedes(&mine, bytes)) {
            return Landing::Older;
        }
        // Under a temporary name of its own, so two Devices sending the same
        // file at once cannot mix their bytes (#303).
        if crate::vault_path::write_whole(&path, bytes).is_ok() {
            Self::set_mtime(&path, mtime);
            return Landing::Landed;
        }
        Landing::Failed
    }

    fn set_mtime(path: &Path, ms: i64) {
        if let Some(t) = config::file_time(ms) {
            let _ = fs::File::options()
                .write(true)
                .open(path)
                .and_then(|f| f.set_modified(t));
        }
    }

    // ---------------------------------------------------------- attachments

    /// A plain picture name directly inside `Attachments/`: no separators, no
    /// dot-dot, not hidden, and a type we serve (ADR 0012).
    fn attachment_name_ok(name: &str) -> bool {
        Self::safe(name)
            && !name.starts_with('.')
            && !name.contains("..")
            && crate::attachments::is_supported(name)
    }

    fn attachment_manifest(&self) -> Vec<AttachmentEntry> {
        let mut out = Vec::new();
        let Ok(files) = fs::read_dir(&self.attachments_dir) else {
            return out;
        };
        let mut cache = self.hashes.lock().unwrap();
        let mut present = HashSet::new();
        for f in files.flatten() {
            let p = f.path();
            let name = f.file_name().to_string_lossy().to_string();
            if !Self::attachment_name_ok(&name) {
                continue;
            }
            // A link is never served: it may point anywhere on the disk (#86).
            let Ok(meta) = fs::symlink_metadata(&p) else {
                continue;
            };
            if !meta.is_file() || meta.len() as usize > MAX_FILE {
                continue;
            }
            let (size, mtime) = (meta.len(), mtime_ms(&p));
            let hash = match cache.get(&name) {
                Some(&(s, m, h)) if s == size && m == mtime => h,
                _ => {
                    let Ok(bytes) = fs::read(&p) else { continue };
                    let h = sha256(&bytes);
                    cache.insert(name.clone(), (size, mtime, h));
                    h
                }
            };
            present.insert(name.clone());
            out.push(AttachmentEntry { name, size, hash });
        }
        cache.retain(|n, _| present.contains(n));
        out
    }

    fn read_attachment(&self, name: &str) -> Option<Vec<u8>> {
        if !Self::attachment_name_ok(name) {
            return None;
        }
        let p = self.attachments_dir.join(name);
        if crate::vault_path::is_link(&p) || !crate::vault_path::confined(&self.vault_root, &p) {
            return None;
        }
        fs::read(p).ok().filter(|b| b.len() <= MAX_FILE)
    }

    /// Store a picture a peer sent, and return the vault-relative path it was
    /// stored under, or `None` when nothing was written.
    ///
    /// Never overwrites: a name this Device already uses for other bytes keeps
    /// them, and the incoming picture takes the next free name, `name 2.ext`
    /// (ADR 0020). Bytes that do not match the advertised hash are refused.
    fn accept_attachment(&self, e: &AttachmentEntry, bytes: &[u8]) -> Result<Option<String>, ()> {
        if !Self::attachment_name_ok(&e.name) || bytes.len() > MAX_FILE || sha256(bytes) != e.hash {
            return Ok(None);
        }
        let _ = fs::create_dir_all(&self.attachments_dir);
        // Two peers can deliver different bytes under one name at once. Picking
        // the name and renaming into it is not atomic, so without this both
        // would pick `name 2.ext` and the second rename would replace the first.
        static ACCEPTING: std::sync::Mutex<()> = std::sync::Mutex::new(());
        let _one_at_a_time = ACCEPTING.lock().unwrap_or_else(|p| p.into_inner());
        let Some(name) = free_attachment_name(&self.attachments_dir, &e.name, &e.hash) else {
            return Ok(None);
        };
        let dest = self.attachments_dir.join(&name);
        if dest.exists() {
            // Already here under that name, byte for byte.
            return Ok(None);
        }
        // Hidden and not a picture type, so a half-written file is never
        // advertised or shown.
        let tmp = self.attachments_dir.join(format!(".{name}.part"));
        if fs::write(&tmp, bytes).is_err() || fs::rename(&tmp, &dest).is_err() {
            let _ = fs::remove_file(&tmp);
            return Err(());
        }
        Ok(Some(format!("{}/{name}", crate::attachments::FOLDER)))
    }

    pub async fn shutdown(&self) {
        self.endpoint.close().await;
    }
}

/// Files in flight with one Device at once (#303).
const IN_FLIGHT_FILES: usize = 8;
/// File contents in flight with one Device at once, in KiB: `MAX_FILE`.
const IN_FLIGHT_KIB: usize = MAX_FILE / 1024;

/// What this Device has in flight with one other Device (#303): at most
/// `IN_FLIGHT_FILES` files and `MAX_FILE` bytes of their contents at once,
/// both ways, the Round's transfers and the edits sent at once together.
/// One per connected Device (`State::limits`), forgotten with its
/// connection. A file holds its room from before its request until its
/// bytes are written (fetched) or answered for (sent). An edit sent at once
/// is let in ahead of the Round's files still waiting (`admit_first`).
struct InFlight {
    used: Mutex<Used>,
    /// Told every time room is given back or an edit stops waiting.
    freed: tokio::sync::Notify,
}

/// What is in flight now, and how many edits wait to go first.
#[derive(Default)]
struct Used {
    files: usize,
    kib: usize,
    edits_waiting: usize,
}

/// Room for one file, given back when dropped.
struct Room {
    limit: Arc<InFlight>,
    kib: usize,
}

impl Drop for Room {
    fn drop(&mut self) {
        {
            let mut used = self.limit.used.lock().unwrap();
            used.files -= 1;
            used.kib -= self.kib;
        }
        self.limit.freed.notify_waiters();
    }
}

/// An edit waiting for room, counted while it waits.
struct EditWaiting<'a>(&'a InFlight);

impl<'a> EditWaiting<'a> {
    fn new(limit: &'a InFlight) -> EditWaiting<'a> {
        limit.used.lock().unwrap().edits_waiting += 1;
        EditWaiting(limit)
    }
}

impl Drop for EditWaiting<'_> {
    fn drop(&mut self) {
        self.0.used.lock().unwrap().edits_waiting -= 1;
        self.0.freed.notify_waiters();
    }
}

impl InFlight {
    fn new() -> Arc<InFlight> {
        Arc::new(InFlight {
            used: Mutex::default(),
            freed: tokio::sync::Notify::new(),
        })
    }

    /// Wait for room for one of the Round's files, of `size` bytes, after
    /// every edit waiting to go first. `None` for a file over `MAX_FILE`:
    /// it is left out of the Round, which carries on without it.
    async fn admit(self: &Arc<Self>, size: u64) -> Option<Room> {
        self.room(size, false).await
    }

    /// Wait for room for an edit sent at once, of `size` bytes, ahead of
    /// the Round's files still waiting. `None` for one over `MAX_FILE`.
    async fn admit_first(self: &Arc<Self>, size: u64) -> Option<Room> {
        self.room(size, true).await
    }

    async fn room(self: &Arc<Self>, size: u64, edit: bool) -> Option<Room> {
        if size > MAX_FILE as u64 {
            return None;
        }
        let kib = usize::try_from(size.div_ceil(1024)).ok()?;
        let _waiting = edit.then(|| EditWaiting::new(self));
        loop {
            let freed = self.freed.notified();
            tokio::pin!(freed);
            // Listening before looking, so room given back in between wakes it.
            freed.as_mut().enable();
            {
                let mut used = self.used.lock().unwrap();
                let turn = edit || used.edits_waiting == 0;
                if turn && used.files < IN_FLIGHT_FILES && used.kib + kib <= IN_FLIGHT_KIB {
                    used.files += 1;
                    used.kib += kib;
                    return Some(Room {
                        limit: self.clone(),
                        kib,
                    });
                }
            }
            freed.await;
        }
    }
}

/// Whether the snapshot `mine` already holds every change in `other`, and
/// more: `other` is an older version of it. The snapshots say so themselves
/// (Loro's version vectors), so the files' times have no part in it:
/// v0.0.29 can leave an older version under a later time.
///
/// Not when `other` ends with a later change all the same: a Device that lost
/// its own copy counts its changes from the start again. That one is news.
/// The changes carry the time of the clock they were made under, so one more
/// than a day ahead in `mine` alone says nothing: a Device whose clock ran
/// fast once would be refused until that day.
///
/// Nor when either cannot be read: then nothing is known. `mine` is checked
/// whole, as a damaged one that no Device can open must not keep a good one
/// out; `other` is not, so a damaged older one is still refused.
fn supersedes(mine: &[u8], other: &[u8]) -> bool {
    let read = loro::LoroDoc::decode_import_blob_meta;
    let (Ok(mine), Ok(other)) = (read(mine, true), read(other, false)) else {
        return false;
    };
    let likely = |seconds: i64| config::plausible(seconds.saturating_mul(1000));
    let ends_later = mine.end_timestamp < other.end_timestamp
        || (!likely(mine.end_timestamp) && likely(other.end_timestamp));
    mine.partial_end_vv > other.partial_end_vv && !ends_later
}

/// The entries of `mine` that `theirs` lacks or holds older, outside the
/// folder of the Device `except`: what one side of a Round fetches from the
/// other, or sends it.
fn newer<'a>(mine: &'a [Entry], theirs: &[Entry], except: Option<&str>) -> Vec<&'a Entry> {
    let theirs: HashMap<(&str, &str), &Entry> = theirs
        .iter()
        .map(|e| ((e.device.as_str(), e.name.as_str()), e))
        .collect();
    // One per file, as a list that names one twice still moves it once.
    let mine: HashMap<(&str, &str), &'a Entry> = mine
        .iter()
        .map(|e| ((e.device.as_str(), e.name.as_str()), e))
        .collect();
    mine.into_values()
        .filter(|e| except != Some(e.device.as_str()))
        .filter(|e| {
            theirs
                .get(&(e.device.as_str(), e.name.as_str()))
                .is_none_or(|t| {
                    e.mtime_ms > t.mtime_ms || (e.mtime_ms == t.mtime_ms && e.size != t.size)
                })
        })
        .collect()
}

/// Delete the half-written files a crash left in the Device folders under
/// `sync_dir`: a received snapshot is written under a `.part` name of its
/// own (`vault_path::temp_name`), which nothing else ever picks up. Versions
/// up to v0.0.30 wrote `<name>.part`. Only a real folder named by a Device id
/// is looked in, and any other file stays.
fn clear_half_written(sync_dir: &Path) {
    let Ok(devices) = fs::read_dir(sync_dir) else {
        return;
    };
    for d in devices.flatten() {
        let named = DeviceId::parse(&d.file_name().to_string_lossy()).is_some();
        // The entry's own type: a link to a folder is not one.
        if !named || !d.file_type().is_ok_and(|t| t.is_dir()) {
            continue;
        }
        let ours = |name: &str| name.ends_with(".loro") || name == crate::sync::DEVICE_FILE;
        crate::vault_path::clear_temps(&d.path(), ours);
        let Ok(files) = fs::read_dir(d.path()) else {
            continue;
        };
        for f in files.flatten() {
            let file = f.file_name().to_string_lossy().to_string();
            let old = file.strip_suffix(".part").is_some_and(ours);
            if old && f.file_type().is_ok_and(|t| t.is_file()) {
                let _ = fs::remove_file(f.path());
            }
        }
    }
}

fn sha256(bytes: &[u8]) -> [u8; 32] {
    use sha2::Digest as _;
    sha2::Sha256::digest(bytes).into()
}

/// The name an incoming picture is stored under: its own when free or already
/// holding the same bytes, else the first `stem N.ext` that is (ADR 0020).
fn free_attachment_name(dir: &Path, name: &str, hash: &[u8; 32]) -> Option<String> {
    let (stem, ext) = match name.rsplit_once('.') {
        Some((s, e)) if !s.is_empty() => (s, e),
        _ => return None,
    };
    for n in 1..10_000 {
        let candidate = if n == 1 {
            name.to_string()
        } else {
            format!("{stem} {n}.{ext}")
        };
        match fs::read(dir.join(&candidate)) {
            Err(_) => return Some(candidate),
            Ok(existing) if &sha256(&existing) == hash => return Some(candidate),
            Ok(_) => continue,
        }
    }
    None
}

/// Send `req` on a stream of its own and read the reply. A Device that owes
/// a step (taking the request, answering it) while nothing moves on its
/// connection for `silence` counts as gone offline: the connection is
/// closed, which is what tells the rest of this Device so (#302). Each piece
/// of this request or its reply that moves restarts the window, and so does
/// anything else the connection still carries (`Pulse`): a request that
/// waits its turn on a slow link shared with others is never cut.
async fn request(conn: &Connection, req: &Request, silence: Duration) -> Result<Response, String> {
    match request_within(conn, req, silence, MAX_FILE + FRAMING).await? {
        Reply::Answer(r) => Ok(r),
        Reply::TooLarge => Err("reply too large".into()),
    }
}

/// Room in a reply for what wraps a file's bytes.
const FRAMING: usize = 4096;

/// A reply read within a limit.
enum Reply {
    Answer(Response),
    /// The reply ran past the limit and was not read further.
    TooLarge,
}

/// `request`, its reply read only up to `limit` bytes.
async fn request_within(
    conn: &Connection,
    req: &Request,
    silence: Duration,
    limit: usize,
) -> Result<Reply, String> {
    let mut pulse = Pulse::new(conn, silence);
    let (mut send, mut recv) = pulse
        .within(conn.open_bi())
        .await?
        .map_err(|e| e.to_string())?;
    let bytes = postcard::to_allocvec(req).map_err(|e| e.to_string())?;
    for piece in bytes.chunks(PIECE) {
        pulse
            .within(send.write_all(piece))
            .await?
            .map_err(|e| e.to_string())?;
    }
    send.finish().map_err(|e| e.to_string())?;
    let mut reply = Vec::new();
    while let Some(piece) = pulse
        .within(recv.read_chunk(PIECE))
        .await?
        .map_err(|e| e.to_string())?
    {
        if reply.len() + piece.len() > limit {
            return Ok(Reply::TooLarge);
        }
        reply.extend_from_slice(&piece);
    }
    postcard::from_bytes(&reply)
        .map(Reply::Answer)
        .map_err(|e| e.to_string())
}

/// The silence rule for one request (#302): whether anything moved on its
/// connection in the last window, read from the connection's own counters
/// (`Connection::stats`, `Traffic`): see `Traffic::moved`. A Device whose
/// app has stopped answering sends none of what counts, a slow link that
/// still carries bytes does.
struct Pulse<'a> {
    conn: &'a Connection,
    silence: Duration,
    last: Traffic,
}

/// What a connection's counters say it carried, summed over all its paths.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
struct Traffic {
    /// Frames the other Device sent carrying data or room for more: stream
    /// data, and the flow-control room it grants as it reads (`MAX_DATA`,
    /// `MAX_STREAM_DATA`).
    data_in: u64,
    /// Stream frames this Device sent: its own requests and replies on the
    /// way, never its keep-alives.
    data_out: u64,
    /// Acknowledgements the other Device sent, of anything.
    acks: u64,
}

impl Traffic {
    fn of(conn: &Connection) -> Traffic {
        let stats = conn.stats();
        let (rx, tx) = (stats.frame_rx, stats.frame_tx);
        Traffic {
            data_in: rx.stream + rx.max_data + rx.max_stream_data,
            data_out: tx.stream,
            acks: rx.acks + rx.path_acks,
        }
    }

    /// What moved between `before` and `self`.
    fn since(self, before: Traffic) -> Traffic {
        Traffic {
            data_in: self.data_in.saturating_sub(before.data_in),
            data_out: self.data_out.saturating_sub(before.data_out),
            acks: self.acks.saturating_sub(before.acks),
        }
    }

    /// Whether this much traffic in one window is movement. The other
    /// Device sending data, or room for this Device's, is. So is this
    /// Device's own data going out while the other Device acknowledges
    /// something: an upload on a slow link. Acknowledgements alone are not:
    /// Iroh pings every path of a connection every few seconds (a relay and
    /// direct paths, up to 8), and each ping is acknowledged, so a Device
    /// gone quiet with its connection open acknowledges without end. Nor is
    /// data going out with no acknowledgement at all: resent to a Device
    /// that no longer answers.
    fn moved(self) -> bool {
        self.data_in > 0 || (self.data_out > 0 && self.acks > 0)
    }
}

impl<'a> Pulse<'a> {
    fn new(conn: &'a Connection, silence: Duration) -> Pulse<'a> {
        Pulse {
            conn,
            silence,
            last: Traffic::of(conn),
        }
    }

    /// Start a new window from now.
    fn restart(&mut self) {
        self.last = Traffic::of(self.conn);
    }

    /// Whether the connection moved since the window began; starts the next.
    fn moved(&mut self) -> bool {
        let moved = Traffic::of(self.conn).since(self.last).moved();
        self.restart();
        moved
    }

    /// Wait for `step`, for as long as the connection keeps moving. When a
    /// whole window passes with nothing, the Device counts as gone offline:
    /// its connection is closed.
    async fn within<T>(&mut self, step: impl Future<Output = T>) -> Result<T, String> {
        tokio::pin!(step);
        loop {
            match tokio::time::timeout(self.silence, &mut step).await {
                Ok(out) => {
                    self.restart();
                    return Ok(out);
                }
                Err(_) if self.moved() => continue,
                Err(_) => {
                    self.conn
                        .close(iroh::endpoint::VarInt::from_u32(0), b"silent");
                    return Err(format!("no answer for {} s", self.silence.as_secs()));
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// #298 review: Iroh pings each path of a connection every 5 s, up to 8
    /// paths, both ways, and every ping is acknowledged. A Device gone quiet
    /// with its connection open sends nothing else, and is silence however
    /// many paths it acknowledges on; an upload it acknowledges, or data
    /// and room it sends, is not.
    #[test]
    fn acknowledgements_of_pings_on_every_path_are_not_movement() {
        // One 30 s window: 6 pings per path each way, 8 paths, each acked.
        let pings = 6 * 8 * 2;
        let quiet = Traffic {
            acks: pings,
            ..Traffic::default()
        };
        assert!(!quiet.moved(), "pings on 8 paths kept a silent Device");
        assert!(!Traffic::default().moved());
        let resent = Traffic {
            data_out: 40,
            ..Traffic::default()
        };
        assert!(!resent.moved(), "data resent to a Device that never acks");
        let upload = Traffic {
            data_out: 3,
            acks: 1,
            ..Traffic::default()
        };
        assert!(upload.moved(), "an acknowledged upload is silence");
        for data_in in [1, pings] {
            let answer = Traffic {
                data_in,
                ..Traffic::default()
            };
            assert!(answer.moved(), "the other Device's data is silence");
        }
        let (before, after) = (
            Traffic {
                data_in: 7,
                data_out: 9,
                acks: 100,
            },
            Traffic {
                data_in: 7,
                data_out: 9,
                acks: 100 + pings,
            },
        );
        assert!(!after.since(before).moved());
    }

    #[test]
    fn a_peer_name_stays_one_path_component() {
        for ok in ["01ABC.loro", "device.json", "01JDEVICE", "athens 2.png"] {
            assert!(Node::safe(ok), "{ok}");
        }
        for bad in [
            "",
            ".",
            "..",
            "a/b",
            "a\\b",
            "c:map.png",
            "x:y.png",
            "CON",
            "nul.png",
            "com1.loro",
            "lpt9",
            "trailing.",
            "trailing ",
            "a|b",
            "a?b",
            "a*b",
            "a<b",
            "a\"b",
            "tab\there",
        ] {
            assert!(!Node::safe(bad), "{bad:?}");
        }
    }

    fn member(device: &DeviceId, name: &str) -> Member {
        Member {
            node: [0; 32],
            device_id: device.clone(),
            name: name.into(),
            platform: "test".into(),
        }
    }

    fn id() -> DeviceId {
        DeviceId::generate()
    }

    fn with_node(node: u8, device: &DeviceId, name: &str) -> Member {
        Member {
            node: [node; 32],
            ..member(device, name)
        }
    }

    async fn start(dir: &Path, me: Member) -> Arc<Node> {
        let (tx, _rx) = mpsc::channel(64);
        Node::start(
            dir,
            &dir.join("device"),
            &dir.join("local"),
            me,
            Some(String::new()),
            tx,
        )
        .await
        .unwrap()
    }

    #[test]
    fn invite_roundtrip_and_membership_merge() {
        let inv = Invite {
            host: [7; 32],
            relay: Some("https://relay.example".into()),
            secret: [9; 32],
            vault_id: "01VAULT".into(),
            vault_name: "main".into(),
        };
        let code = inv.encode();
        assert!(code.starts_with("synesis:"));
        assert_eq!(Invite::decode(&code), Some(inv));
        assert_eq!(Invite::decode("nope"), None);

        let (da, db) = (id(), id());
        let mut a = Membership {
            version: 1,
            members: vec![with_node(1, &da, "A")],
            ..Default::default()
        };
        let b = Membership {
            version: 2,
            members: vec![with_node(1, &da, "A"), with_node(2, &db, "B")],
            removed: vec![[3; 32]],
            ..Default::default()
        };
        assert!(a.merge(&b));
        assert_eq!(a.version, 2);
        assert_eq!(a.members.len(), 2);
        let older = Membership {
            version: 1,
            removed: vec![[4; 32]],
            ..Default::default()
        };
        assert!(a.merge(&older));
        assert!(a.removed.contains(&[4; 32]) && a.removed.contains(&[3; 32]));
    }

    /// #65: two Devices each approve a different newcomer while apart. When
    /// they meet, both keep both, whatever their versions.
    #[test]
    fn members_approved_apart_are_both_kept() {
        let (dx, dy, dp, dq) = (id(), id(), id(), id());
        let base = vec![with_node(1, &dx, "X"), with_node(2, &dy, "Y")];
        let mut x = Membership {
            version: 5,
            members: [base.clone(), vec![with_node(3, &dp, "Phone")]].concat(),
            ..Default::default()
        };
        let mut y = Membership {
            version: 5,
            members: [base.clone(), vec![with_node(4, &dq, "Tablet")]].concat(),
            ..Default::default()
        };
        let (x0, y0) = (x.clone(), y.clone());
        assert!(x.merge(&y0));
        assert!(y.merge(&x0));
        for m in [&x, &y] {
            assert!(
                m.is_member(&[3; 32]) && m.is_member(&[4; 32]),
                "an approved Device was dropped: {m:?}"
            );
        }
        // And with one side ahead: the higher version no longer replaces the list.
        let mut behind = Membership {
            version: 1,
            members: [base.clone(), vec![with_node(3, &dp, "Phone")]].concat(),
            ..Default::default()
        };
        let ahead = Membership {
            version: 9,
            members: base,
            ..Default::default()
        };
        behind.merge(&ahead);
        assert!(
            behind.is_member(&[3; 32]),
            "a newer membership dropped a member"
        );
    }

    /// #65: a removal and an approval of the same Device made apart: the
    /// removal wins, on both sides.
    #[test]
    fn a_removal_wins_over_an_approval_made_apart() {
        let dp = id();
        let mut approving = Membership {
            version: 7,
            members: vec![with_node(3, &dp, "Phone")],
            ..Default::default()
        };
        let mut removing = Membership {
            version: 2,
            removed: vec![[3; 32]],
            removed_devices: vec![dp.clone()],
            ..Default::default()
        };
        let (a0, r0) = (approving.clone(), removing.clone());
        approving.merge(&r0);
        removing.merge(&a0);
        assert!(!approving.is_member(&[3; 32]) && !removing.is_member(&[3; 32]));
        assert!(approving.members.is_empty() && removing.members.is_empty());
    }

    /// #85: a peer claiming a huge version neither takes the list over nor
    /// stops this Device from changing anything afterwards, and the secrets
    /// never move in a merge.
    #[test]
    fn a_huge_version_takes_nothing_over() {
        let (dx, dm) = (id(), id());
        let mut mine = Membership {
            version: 3,
            vault_key: Some([1; 32]),
            invite_secret: Some([2; 32]),
            members: vec![with_node(1, &dx, "X")],
            ..Default::default()
        };
        let hostile = Membership {
            version: u64::MAX,
            vault_key: Some([9; 32]),
            invite_secret: Some([9; 32]),
            members: vec![with_node(1, &dx, "Renamed"), with_node(8, &dm, "Mallory")],
            ..Default::default()
        };
        mine.merge(&hostile);
        assert_eq!(
            mine.vault_key,
            Some([1; 32]),
            "the vault key came from a merge"
        );
        assert_eq!(
            mine.invite_secret,
            Some([2; 32]),
            "the invite secret came from a merge"
        );
        assert_eq!(mine.version, 3, "an absurd version was adopted");
        assert_eq!(
            mine.members[0].name, "X",
            "an absurd version renamed a member"
        );
        assert!(mine.is_member(&[1; 32]));
        // Mallory is a member now (a member admitted it), and can be removed for good.
        mine.removed.push([8; 32]);
        mine.bump();
        mine.merge(&hostile);
        assert!(
            !mine.is_member(&[8; 32]),
            "a removal was undone by a huge version"
        );
        // Bumping at the top saturates rather than panicking under the lock.
        let mut top = Membership {
            version: u64::MAX,
            ..Default::default()
        };
        top.bump();
        assert_eq!(top.version, u64::MAX);
    }

    /// A member another Device sends cannot claim a retired id, or a folder
    /// a member already holds, and keeps its labels short (#89, #90).
    #[test]
    fn a_merged_member_cannot_claim_a_folder() {
        let (dx, retired) = (id(), id());
        let mut mine = Membership {
            members: vec![with_node(1, &dx, "X")],
            removed_devices: vec![retired.clone()],
            ..Default::default()
        };
        let long = "n".repeat(10_000);
        let theirs = Membership {
            members: vec![
                with_node(2, &dx, "Thief"),
                with_node(3, &retired, "Ghost"),
                with_node(4, &id(), &long),
            ],
            ..Default::default()
        };
        mine.merge(&theirs);
        assert!(
            !mine.is_member(&[2; 32]),
            "a second node took a member's folder"
        );
        assert!(
            !mine.is_member(&[3; 32]),
            "a retired id came back through a merge"
        );
        let kept = mine.members.iter().find(|m| m.node == [4; 32]).unwrap();
        assert_eq!(kept.name.chars().count(), MAX_LABEL);
    }

    /// #89: what each kind of peer is told about the membership.
    #[test]
    fn secrets_stay_on_this_device() {
        let m = Membership {
            version: 4,
            vault_key: Some([1; 32]),
            invite_secret: Some([2; 32]),
            members: vec![with_node(1, &id(), "X")],
            removed: vec![[5; 32]],
            removed_devices: vec![id()],
        };
        let public = m.public();
        assert!(public.vault_key.is_none() && public.invite_secret.is_none());
        assert_eq!(public.members, m.members);
        let joiner = m.for_joiner();
        assert_eq!(joiner.vault_key, m.vault_key);
        assert!(joiner.invite_secret.is_none());
        let removed = m.for_removed();
        assert!(
            removed.vault_key.is_none()
                && removed.invite_secret.is_none()
                && removed.members.is_empty()
        );
        assert_eq!(
            (removed.version, &removed.removed, &removed.removed_devices),
            (4, &m.removed, &m.removed_devices)
        );
    }

    /// A retired Device's folder is named by its device id, and that travels
    /// between peers the way the node removal does: a newer membership never
    /// drops what this one already knew, so the folder cannot come back by
    /// meeting a peer that has not heard of the removal yet.
    #[test]
    fn a_removed_device_is_never_forgotten_by_a_merge() {
        let (phone, tablet, laptop) = (id(), id(), id());
        let mut a = Membership {
            version: 1,
            removed_devices: vec![phone.clone()],
            ..Default::default()
        };
        let newer = Membership {
            version: 9,
            removed_devices: vec![tablet.clone()],
            ..Default::default()
        };
        assert!(a.merge(&newer));
        assert!(
            a.removed_devices.contains(&phone),
            "a newer membership dropped a removal"
        );
        assert!(a.removed_devices.contains(&tablet));

        // An older peer's removal is still taken, and taken only once.
        let older = Membership {
            version: 1,
            removed_devices: vec![laptop.clone(), phone.clone()],
            ..Default::default()
        };
        assert!(a.merge(&older));
        assert_eq!(a.removed_devices.iter().filter(|d| **d == phone).count(), 1);
        assert!(a.removed_devices.contains(&laptop));

        // Nothing new to learn.
        assert!(!a.merge(&older));
    }

    /// Retiring a Device by its folder name reaches one that is still a member
    /// and one that never was — a Device retired before removals were recorded
    /// is known by its folder alone, and that is the Device to stop trusting.
    #[tokio::test]
    async fn a_device_can_be_retired_by_its_folder_alone() {
        let dir = tempfile::tempdir().unwrap();
        let node = start(dir.path(), member(&id(), "Self")).await;

        // A Device that is still a member: the folder and the peer both go.
        let paired = [7u8; 32];
        let tablet = id();
        {
            let mut st = node.state.lock().unwrap();
            st.membership.members.push(Member {
                node: paired,
                ..member(&tablet, "Tablet")
            });
        }
        node.forget_device(&tablet);
        let m = node.membership();
        assert!(m.removed_devices.contains(&tablet));
        assert!(
            !m.is_member(&paired),
            "the retired Device is still a member"
        );

        // A Device that never paired through this roster, which is how the
        // phone whose folder outlived it looks. No node id to go by.
        let ghost = id();
        node.forget_device(&ghost);
        let m = node.membership();
        assert!(
            m.removed_devices.contains(&ghost),
            "a folder-only Device could not be retired"
        );

        // Idempotent, and it persists for the next Sync to read.
        let before = node.membership().version;
        node.forget_device(&ghost);
        assert_eq!(
            node.membership().version,
            before,
            "retiring twice bumped the version"
        );
        let saved = fs::read_to_string(dir.path().join("local").join(MEMBERSHIP_FILE)).unwrap();
        assert!(
            saved.contains(ghost.as_str()),
            "the retirement was not written for sync to read"
        );
        node.shutdown().await;
    }

    /// Removing a paired Device (`pairing_remove`) stops its folder being
    /// counted: what follows it publishes, in steps, the documents only it
    /// had published, and tells the peers.
    #[tokio::test]
    async fn removing_a_device_republishes_what_only_it_had_published() {
        use crate::document::DocType;
        use crate::turns::FairLock;
        use crate::Vault;
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("vault");
        fs::create_dir_all(&root).unwrap();
        let open = |d: &str| Vault::open(&root, &tmp.path().join(d), crate::Lang::En).unwrap();

        let mut b = open("devB");
        let id = b
            .create(
                DocType::Note,
                "From B",
                &serde_json::Map::new(),
                "B's words.",
            )
            .unwrap()
            .summary
            .id;
        let tablet = DeviceId::parse(b.device_id().unwrap()).unwrap();
        drop(b);

        let mut a = open("devA");
        let me = DeviceId::parse(a.device_id().unwrap()).unwrap();
        let (tx, _rx) = mpsc::channel(64);
        let node = Node::start(
            &root,
            &tmp.path().join("devA").join("device"),
            a.local_dir(),
            member(&me, "Self"),
            Some(String::new()),
            tx,
        )
        .await
        .unwrap();
        let paired = [7u8; 32];
        node.state
            .lock()
            .unwrap()
            .membership
            .members
            .push(with_node(7, &tablet, "Tablet"));
        assert_eq!(a.publish_missing().unwrap(), 0, "B already published it");

        node.remove(&paired);
        let lock = FairLock::new(a);
        let mut notified = 0;
        let n = crate::api::republish_after_removal(&lock, |v| Some(v), || notified += 1).unwrap();
        assert_eq!(n, 1, "only the removed Device had published it");
        assert_eq!(notified, 1, "the peers were not told");
        let a = lock.into_inner().unwrap();
        let mine = root
            .join(HIDDEN_DIR)
            .join(SYNC_DIR)
            .join(me.as_str())
            .join(format!("{id}.loro"));
        assert!(mine.is_file(), "this Device did not publish it");
        assert!(a.read(&id).unwrap().text.contains("B's words."));
        node.shutdown().await;
    }

    /// #89: a retired id is never re-admitted, even by approval: a removal
    /// that one Device lifted would come back from every peer that still has
    /// it, and the retired folder's old snapshots with it. A wiped Device comes
    /// back with a fresh id, and that one is admitted.
    #[tokio::test]
    async fn approving_a_retired_device_id_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let node = start(dir.path(), member(&id(), "Self")).await;

        let phone = id();
        let their_node = [42u8; 32];
        node.forget_device(&phone);

        node.state.lock().unwrap().pending.push(Member {
            node: their_node,
            ..member(&phone, "Phone")
        });
        assert!(
            !node.approve(&their_node, true),
            "a retired id was admitted"
        );
        let m = node.membership();
        assert!(
            m.removed_devices.contains(&phone),
            "approval lifted a retirement"
        );
        assert!(!m.is_member(&their_node));

        // A lowercase spelling of the same id is the same id (#90).
        let sneaky = DeviceId::parse(&phone.as_str().to_lowercase()).unwrap();
        node.state.lock().unwrap().pending.push(Member {
            node: their_node,
            ..member(&sneaky, "Phone")
        });
        assert!(
            !node.approve(&their_node, true),
            "a lowercased retired id was admitted"
        );

        // Wiped and paired again under a fresh id: admitted.
        node.state.lock().unwrap().pending.push(Member {
            node: their_node,
            ..member(&id(), "Phone")
        });
        assert!(node.approve(&their_node, true));
        assert!(node.membership().is_member(&their_node));

        // A removed node stays removed whatever id it brings.
        node.remove(&their_node);
        node.state.lock().unwrap().pending.push(Member {
            node: their_node,
            ..member(&id(), "Phone")
        });
        assert!(
            !node.approve(&their_node, true),
            "a removed node was admitted again"
        );
        node.shutdown().await;
    }

    /// #89: an Invite is single use and expires; removing a Device replaces
    /// the vault key and the Invite.
    #[tokio::test]
    async fn an_invite_is_single_use_and_expires() {
        let dir = tempfile::tempdir().unwrap();
        let node = start(dir.path(), member(&id(), "Self")).await;

        let (first, left) = node.invite();
        assert!(left <= INVITE_TTL && left > INVITE_TTL - Duration::from_secs(5));
        assert_eq!(
            node.invite().0.secret,
            first.secret,
            "showing the code again changed it"
        );
        assert!(node.state.lock().unwrap().invite_open(&first.secret));
        assert!(!node.state.lock().unwrap().invite_open(&[0; 32]));

        // Used: an approval closes it.
        node.state.lock().unwrap().pending.push(Member {
            node: [5; 32],
            ..member(&id(), "Phone")
        });
        assert!(node.approve(&[5; 32], true));
        assert!(
            !node.state.lock().unwrap().invite_open(&first.secret),
            "an Invite admitted a second Device"
        );
        let (second, _) = node.invite();
        assert_ne!(second.secret, first.secret);

        // Expired: the window has passed.
        node.state.lock().unwrap().invite_issued = Some(Instant::now() - INVITE_TTL);
        assert!(
            !node.state.lock().unwrap().invite_open(&second.secret),
            "an expired Invite still opened"
        );
        let (third, _) = node.invite();
        assert_ne!(
            third.secret, second.secret,
            "an expired Invite was shown again"
        );

        // Removing a Device replaces the key and closes the Invite.
        let key = node.membership().vault_key;
        node.remove(&[5; 32]);
        assert_ne!(
            node.membership().vault_key,
            key,
            "the vault key survived a removal"
        );
        assert!(
            !node.state.lock().unwrap().invite_open(&third.secret),
            "an Invite survived a removal"
        );

        // A removal learnt from a peer does the same.
        let (fourth, _) = node.invite();
        let key = node.membership().vault_key;
        let theirs = Membership {
            removed: vec![[6; 32]],
            ..Default::default()
        };
        assert!(node.state.lock().unwrap().merge(&theirs));
        assert_ne!(node.membership().vault_key, key);
        assert!(!node.state.lock().unwrap().invite_open(&fourth.secret));
        node.shutdown().await;
    }

    /// #66: damaged pairing data is an error, not a fresh start: an empty
    /// membership would forget every removal, a new key a new identity.
    #[tokio::test]
    async fn damaged_pairing_data_does_not_start_afresh() {
        let dir = tempfile::tempdir().unwrap();
        let local = dir.path().join("local");
        fs::create_dir_all(&local).unwrap();
        fs::write(
            local.join(MEMBERSHIP_FILE),
            "{\"version\": 3, \"removed_dev",
        )
        .unwrap();
        let (tx, _rx) = mpsc::channel(4);
        let err = Node::start(
            dir.path(),
            &dir.path().join("device"),
            &local,
            member(&id(), "Self"),
            Some(String::new()),
            tx,
        )
        .await
        .err()
        .expect("a torn pairing.json was read as empty");
        assert!(err.to_string().contains("damaged"), "{err}");
        assert!(
            fs::read_to_string(local.join(MEMBERSHIP_FILE))
                .unwrap()
                .contains("removed_dev"),
            "the damaged file was overwritten"
        );

        let other = tempfile::tempdir().unwrap();
        fs::create_dir_all(other.path().join("device")).unwrap();
        fs::write(other.path().join("device").join(KEY_FILE), "abc").unwrap();
        assert!(
            node_secret(&other.path().join("device")).is_err(),
            "a torn node key was replaced"
        );

        // A good save is whole, with no temporary file left beside it.
        let m = Membership {
            version: 2,
            removed_devices: vec![id()],
            ..Default::default()
        };
        let fresh = other.path().join("fresh");
        m.save(&fresh).unwrap();
        assert_eq!(Membership::load(&fresh).unwrap(), m);
        assert_eq!(fs::read_dir(&fresh).unwrap().count(), 1);
    }

    /// #89, #70: a stranger with a used, expired or wrong Invite is told so;
    /// a removed Device gets no secrets; join requests are capped.
    #[tokio::test]
    async fn strangers_get_little() {
        let dir = tempfile::tempdir().unwrap();
        let vault_a = dir.path().join("a");
        let vault_s = dir.path().join("s");
        let a = start(&vault_a, member(&id(), "A")).await;
        let s = start(&vault_s, member(&id(), "Stranger")).await;
        let addr = a.addr();
        let ask = |req: Request| {
            let (s, addr) = (s.clone(), addr.clone());
            async move {
                let conn = s.endpoint.connect(addr, ALPN).await.unwrap();
                request(&conn, &req, SILENCE).await
            }
        };
        let me = Member {
            node: [0; 32],
            ..member(&id(), "Stranger")
        };

        // A wrong secret, and then a stale one.
        let (invite, _) = a.invite();
        assert!(matches!(
            ask(Request::Join {
                secret: [0; 32],
                member: me.clone()
            })
            .await,
            Ok(Response::Expired)
        ));
        a.revoke_invite();
        assert!(matches!(
            ask(Request::Join {
                secret: invite.secret,
                member: me.clone()
            })
            .await,
            Ok(Response::Expired)
        ));

        // A good one: pending, with its labels capped.
        let (invite, _) = a.invite();
        let long = Member {
            name: "x".repeat(5_000),
            ..me.clone()
        };
        assert!(matches!(
            ask(Request::Join {
                secret: invite.secret,
                member: long
            })
            .await,
            Ok(Response::Pending)
        ));
        assert_eq!(a.status().pending[0].name.chars().count(), MAX_LABEL);

        // A request bigger than a join is refused before it is read whole.
        let big = Request::PutFile {
            entry: Entry {
                device: id().into(),
                name: "x.loro".into(),
                size: 0,
                mtime_ms: 0,
            },
            bytes: vec![0; 64 * 1024],
        };
        assert!(
            ask(big).await.is_err(),
            "a stranger's large request was read"
        );

        // A removed Device learns of its removal and nothing else.
        let node_s = s.id();
        {
            let mut st = a.state.lock().unwrap();
            st.pending.clear();
            st.membership.members.push(Member {
                node: node_s,
                ..member(&id(), "Stranger")
            });
        }
        a.remove(&node_s);
        match ask(Request::Membership(Membership::default())).await {
            Ok(Response::Membership(m)) => {
                assert!(m.removed.contains(&node_s));
                assert!(
                    m.vault_key.is_none() && m.invite_secret.is_none() && m.members.is_empty(),
                    "a removed Device was told the secrets: {m:?}"
                );
            }
            other => panic!("{other:?}"),
        }
        assert!(matches!(
            ask(Request::Join {
                secret: a.invite().0.secret,
                member: me.clone()
            })
            .await,
            Ok(Response::Denied)
        ));

        // At most MAX_PENDING requests wait; the oldest goes.
        for i in 0..(MAX_PENDING as u8 + 3) {
            a.state.lock().unwrap().add_pending(Member {
                node: [100 + i; 32],
                ..member(&id(), "N")
            });
        }
        let pending = a.status().pending;
        assert_eq!(pending.len(), MAX_PENDING);
        assert_eq!(
            pending[0].node, [103; 32],
            "the oldest requests were not the ones dropped"
        );
        a.shutdown().await;
        s.shutdown().await;
    }

    /// #90: a peer cannot write into this Device's own folder or a retired
    /// one by spelling its id in lower case, nor anywhere that is not a
    /// Device id.
    #[tokio::test]
    async fn a_peer_cannot_spell_a_folder_differently() {
        let dir = tempfile::tempdir().unwrap();
        let mine = id();
        let node = start(dir.path(), member(&mine, "Self")).await;
        let retired = id();
        node.forget_device(&retired);
        let entry = |device: String| Entry {
            device,
            name: "DOC.loro".into(),
            size: 3,
            mtime_ms: 0,
        };
        for device in [
            mine.as_str().to_lowercase(),
            retired.as_str().to_lowercase(),
            "..".into(),
            "phone".into(),
        ] {
            node.write_file(&entry(device.clone()), b"bad");
            assert!(
                node.read_file(&device, "DOC.loro").is_none(),
                "{device} was written"
            );
        }
        let sync = dir.path().join(HIDDEN_DIR).join(SYNC_DIR);
        assert!(
            !sync.exists() || fs::read_dir(&sync).unwrap().count() == 0,
            "a folder was made"
        );
        // A good id in lower case lands in its canonical folder.
        let other = id();
        node.write_file(&entry(other.as_str().to_lowercase()), b"ok!");
        assert_eq!(
            fs::read(sync.join(other.as_str()).join("DOC.loro")).unwrap(),
            b"ok!"
        );
        node.shutdown().await;
    }

    /// Two nodes on one machine, relays disabled: invite, join, approve, then
    /// a snapshot written on A shows up in B's sync folder — in seconds, even
    /// with a member A can never reach, and both sides see each other online.
    #[tokio::test]
    async fn pair_and_mirror_locally() {
        let dir = tempfile::tempdir().unwrap();
        let vault_a = dir.path().join("a");
        let vault_b = dir.path().join("b");
        for v in [&vault_a, &vault_b] {
            fs::create_dir_all(v.join(HIDDEN_DIR).join(SYNC_DIR)).unwrap();
        }
        let (tx_a, mut rx_a) = mpsc::channel(64);
        let (tx_b, mut rx_b) = mpsc::channel(64);
        let dev_a = id();
        let a = Node::start(
            &vault_a,
            &dir.path().join("dev-a"),
            &dir.path().join("local-a"),
            member(&dev_a, "A"),
            Some(String::new()),
            tx_a,
        )
        .await
        .unwrap();
        let b = Node::start(
            &vault_b,
            &dir.path().join("dev-b"),
            &dir.path().join("local-b"),
            member(&id(), "B"),
            Some(String::new()),
            tx_b,
        )
        .await
        .unwrap();

        // Without relays the invite carries no address; give B A's direct addresses.
        let mut invite = a.invite().0;
        invite.relay = None;
        let addr = a.addr();
        // Seed B's address book by connecting once through the explicit addr.
        b.endpoint.connect(addr.clone(), ALPN).await.ok();
        b.join(invite);

        let join = tokio::time::timeout(Duration::from_secs(20), async {
            loop {
                if let Some(Event::JoinRequest { node, .. }) = rx_a.recv().await {
                    return node;
                }
            }
        })
        .await
        .expect("A hears the join request");
        let node_b: NodeId = hex::decode(join).unwrap().try_into().unwrap();
        // A member that is never online: dialling it must not hold up B.
        {
            let gone = *SecretKey::generate().public().as_bytes();
            let mut st = a.state.lock().unwrap();
            st.membership.members.push(Member {
                node: gone,
                ..member(&id(), "Gone")
            });
        }
        assert!(a.approve(&node_b, true));
        tokio::time::timeout(Duration::from_secs(20), async {
            loop {
                if let Some(Event::Approved) = rx_b.recv().await {
                    return;
                }
            }
        })
        .await
        .expect("B is approved");
        assert!(b.membership().is_member(&a.id()));
        // The joiner has the vault key, and not the host's Invite secret.
        assert_eq!(b.membership().vault_key, a.membership().vault_key);
        assert!(
            b.membership().invite_secret.is_none(),
            "the host's Invite secret travelled"
        );

        // One connection, online on both sides, not only the side that accepted it.
        let (hex_a, hex_b) = (node_id_hex(&a.id()), node_id_hex(&node_b));
        tokio::time::timeout(Duration::from_secs(5), async {
            while !(a.status().connected.contains(&hex_b) && b.status().connected.contains(&hex_a))
            {
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
        })
        .await
        .expect("A and B both see the other online");

        // A publishes a snapshot; B receives it in A's device folder.
        let snap = vault_a.join(HIDDEN_DIR).join(SYNC_DIR).join(&dev_a);
        fs::create_dir_all(&snap).unwrap();
        fs::write(snap.join("DOC1.loro"), b"snapshot bytes").unwrap();
        a.notify_changed();
        let target = vault_b
            .join(HIDDEN_DIR)
            .join(SYNC_DIR)
            .join(&dev_a)
            .join("DOC1.loro");
        tokio::time::timeout(Duration::from_secs(3), async {
            while fs::read(&target).ok().as_deref() != Some(b"snapshot bytes") {
                tokio::time::sleep(Duration::from_millis(200)).await;
            }
        })
        .await
        .expect("B mirrors A's snapshot");

        // Config files travel too (ADR 0016): a Skin written on B reaches A.
        config::write(
            &vault_b.join(HIDDEN_DIR),
            "skins/sepia.json",
            serde_json::json!({ "name": "Sepia" }),
        )
        .unwrap();
        b.notify_changed();
        let skin = vault_a.join(HIDDEN_DIR).join("skins").join("sepia.json");
        tokio::time::timeout(Duration::from_secs(3), async {
            while !fs::read_to_string(&skin)
                .unwrap_or_default()
                .contains("Sepia")
            {
                tokio::time::sleep(Duration::from_millis(200)).await;
            }
        })
        .await
        .expect("A receives B's Skin");

        // Pictures travel too (ADR 0020): A's reaches B; B's own picture of
        // the same name is kept and A's lands beside it; a non-picture stays.
        let att_a = vault_a.join(crate::attachments::FOLDER);
        let att_b = vault_b.join(crate::attachments::FOLDER);
        fs::create_dir_all(&att_a).unwrap();
        fs::create_dir_all(&att_b).unwrap();
        fs::write(att_b.join("athens.png"), b"B's athens").unwrap();
        fs::write(att_a.join("athens.png"), b"A's athens").unwrap();
        fs::write(att_a.join("paul.jpg"), b"paul bytes").unwrap();
        fs::write(att_a.join("page.html"), b"<html>").unwrap();
        a.notify_changed();
        tokio::time::timeout(Duration::from_secs(5), async {
            while !(att_b.join("paul.jpg").exists() && att_b.join("athens 2.png").exists()) {
                tokio::time::sleep(Duration::from_millis(200)).await;
            }
        })
        .await
        .expect("B receives A's pictures");
        assert_eq!(fs::read(att_b.join("paul.jpg")).unwrap(), b"paul bytes");
        assert_eq!(
            fs::read(att_b.join("athens.png")).unwrap(),
            b"B's athens",
            "B's own picture is never overwritten"
        );
        assert_eq!(fs::read(att_b.join("athens 2.png")).unwrap(), b"A's athens");
        assert!(!att_b.join("page.html").exists(), "only pictures travel");
        // The next rounds settle: nothing is fetched again under yet another name.
        a.notify_changed();
        b.notify_changed();
        tokio::time::sleep(Duration::from_secs(1)).await;
        assert!(!att_b.join("athens 3.png").exists());
        assert!(!att_a.join("athens 3.png").exists());
        assert_eq!(fs::read(att_a.join("athens.png")).unwrap(), b"A's athens");

        // Borders travel too (ADR 0023): drawn on A, then edited on B. Only
        // the files a region names: another GeoJSON file stays where it is.
        let rel = "Places/Judah.geojson";
        let (local_a, local_b) = (dir.path().join("local-a"), dir.path().join("local-b"));
        crate::border::write(&vault_a, rel, &[[31.0, 35.0], [31.0, 36.0], [32.0, 36.0]]).unwrap();
        crate::border::write(
            &vault_a,
            "Maps/roads.geojson",
            &[[31.0, 35.0], [31.0, 36.0], [32.0, 36.0]],
        )
        .unwrap();
        crate::border::set_named(&local_a, [rel.to_string()]).unwrap();
        a.notify_changed();
        tokio::time::timeout(Duration::from_secs(5), async {
            while !vault_b.join(rel).exists() {
                tokio::time::sleep(Duration::from_millis(200)).await;
            }
        })
        .await
        .expect("B receives A's Border");
        assert!(
            !vault_b.join("Maps/roads.geojson").exists(),
            "a file no region names travelled"
        );
        crate::border::set_named(&local_b, [rel.to_string()]).unwrap();
        std::thread::sleep(Duration::from_millis(5));
        crate::border::write(&vault_b, rel, &[[30.0, 35.0], [31.0, 36.0], [32.0, 36.0]]).unwrap();
        b.notify_changed();
        let edited = fs::read(vault_b.join(rel)).unwrap();
        tokio::time::timeout(Duration::from_secs(5), async {
            while fs::read(vault_a.join(rel)).ok().as_ref() != Some(&edited) {
                tokio::time::sleep(Duration::from_millis(200)).await;
            }
        })
        .await
        .expect("A receives B's edit of the Border");
        // Deleted on A: B drops its copy rather than pushing it back.
        crate::border::remove(&vault_a, &local_a, rel).unwrap();
        crate::border::set_named(&local_a, Vec::<String>::new()).unwrap();
        a.notify_changed();
        tokio::time::timeout(Duration::from_secs(5), async {
            while vault_b.join(rel).exists() {
                tokio::time::sleep(Duration::from_millis(200)).await;
            }
        })
        .await
        .expect("B deletes the Border A deleted");
        b.notify_changed();
        tokio::time::sleep(Duration::from_secs(1)).await;
        assert!(!vault_a.join(rel).exists(), "a deleted Border came back");

        // Each remembers the other's own address for the next dial.
        for (local, peer) in [("local-a", &hex_b), ("local-b", &hex_a)] {
            let saved =
                fs::read_to_string(dir.path().join(local).join(PEERS_FILE)).unwrap_or_default();
            assert!(
                saved.contains(peer.as_str()),
                "{local} did not remember its peer's address"
            );
        }

        // Removal propagates: A removes B, B learns it on the next round.
        a.remove(&node_b);
        tokio::time::timeout(Duration::from_secs(5), async {
            while b.membership().is_member(&node_b) {
                tokio::time::sleep(Duration::from_millis(200)).await;
            }
        })
        .await
        .expect("B sees its removal");
        a.shutdown().await;
        b.shutdown().await;
    }

    /// A snapshot stamped near `i64::MAX` by a peer is kept, but its time is
    /// pulled back to a day past this clock, so it neither wins every round
    /// nor overflows a file time (#83). Offered again unchanged, it is left
    /// alone rather than touched as if freshly arrived.
    #[tokio::test]
    async fn a_far_future_snapshot_time_is_pulled_back() {
        let dir = tempfile::tempdir().unwrap();
        let (tx, _rx) = mpsc::channel(16);
        let node = Node::start(
            dir.path(),
            &dir.path().join("device"),
            &dir.path().join("local"),
            member(&id(), "Self"),
            Some(String::new()),
            tx,
        )
        .await
        .unwrap();
        let phone = id();
        let entry = Entry {
            device: phone.as_str().into(),
            name: "DOC.loro".into(),
            size: 3,
            mtime_ms: i64::MAX,
        };
        node.write_file(&entry, b"abc");
        let path = node.sync_dir.join(phone.as_str()).join("DOC.loro");
        assert_eq!(fs::read(&path).unwrap(), b"abc");
        let stamped = mtime_ms(&path);
        assert!(
            stamped > config::now_ms() && stamped <= config::now_ms() + config::MAX_SKEW_MS,
            "{stamped}"
        );

        std::thread::sleep(Duration::from_millis(20));
        node.write_file(&entry, b"abc");
        assert_eq!(
            mtime_ms(&path),
            stamped,
            "an unchanged snapshot was touched again"
        );

        // A real update from that Device still lands.
        let update = Entry {
            size: 4,
            mtime_ms: config::now_ms(),
            ..entry
        };
        node.write_file(&update, b"abcd");
        assert_eq!(fs::read(&path).unwrap(), b"abcd");
        node.shutdown().await;
    }
    /// A Device as the app runs one: its Vault behind the lock, its node, and
    /// the merge worker the node's arrivals are handed to.
    struct Running {
        vault: Arc<crate::turns::FairLock<crate::Vault>>,
        queue: Arc<crate::merge_queue::MergeQueue>,
        node: Arc<Node>,
        worker: std::thread::JoinHandle<()>,
        /// Every snapshot file the node delivered so far.
        arrived: Arc<std::sync::atomic::AtomicUsize>,
        /// The node's other events.
        events: mpsc::Receiver<Event>,
    }

    type OnStep = Box<dyn FnMut(&mut crate::Vault, Vec<crate::index::DocSummary>, usize) + Send>;

    /// Start the node and the merge worker for the Vault `vault` opened at
    /// `root` with `data`, as the shell does. `on_step` runs after each
    /// merge step, the Vault held, with what the step changed and how many
    /// files had arrived by then.
    async fn run_device(
        vault: crate::Vault,
        root: &Path,
        data: &Path,
        name: &str,
        mut on_step: OnStep,
    ) -> Running {
        use std::sync::atomic::Ordering;
        let device = DeviceId::parse(vault.device_id().unwrap()).unwrap();
        let (tx, mut rx) = mpsc::channel(256);
        let node = Node::start(
            root,
            &data.join("device"),
            &crate::vault::local_dir_for(data, root),
            member(&device, name),
            Some(String::new()),
            tx,
        )
        .await
        .unwrap();
        let vault = Arc::new(crate::turns::FairLock::new(vault));
        let queue = Arc::new(crate::merge_queue::MergeQueue::new());
        let arrived = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        // The shell's Pairing event handler: arrivals go to the queue, the
        // rest on to the UI (here, the test).
        let (to_test, events) = mpsc::channel(256);
        let (q, n) = (queue.clone(), arrived.clone());
        tokio::spawn(async move {
            while let Some(ev) = rx.recv().await {
                match ev {
                    Event::Arrived { device, name } => {
                        if let Some(file) = crate::sync::Arrived::of_file(&device, &name) {
                            n.fetch_add(1, Ordering::SeqCst);
                            q.push([file]);
                        }
                    }
                    Event::RoundEnded => q.push_round_end(),
                    other => {
                        let _ = to_test.try_send(other);
                    }
                }
            }
        });
        let (q, lock, n, counts) = (queue.clone(), vault.clone(), arrived.clone(), node.clone());
        let worker = std::thread::spawn(move || {
            q.run(
                &lock,
                |v| Some(v),
                |v, changed| on_step(v, changed, n.load(Ordering::SeqCst)),
                || counts.landed(),
                |landed, files, full| counts.merged(&landed, files, full),
            );
        });
        Running {
            vault,
            queue,
            node,
            worker,
            arrived,
            events,
        }
    }

    async fn next_event(r: &mut Running, want: impl Fn(&Event) -> bool) -> Event {
        tokio::time::timeout(Duration::from_secs(20), async {
            loop {
                if let Some(e) = r.events.recv().await {
                    if want(&e) {
                        return e;
                    }
                }
            }
        })
        .await
        .expect("the event came")
    }

    /// The first sync of a joining Device (#314): two nodes in one process,
    /// relays off, each with a real Vault behind it. The host holds 1,000
    /// documents; the joiner ends up with every one, with the same text,
    /// merged in batches through the merge queue while files still arrive.
    /// One document is edited on both Devices during the sync: both edits
    /// end up on both. Some documents cite Verses (#315): every Scripture
    /// page ends up once on the joiner, with the host's id, and the joiner
    /// does not publish what it received again under its own name, so
    /// "Sync now" finds nothing to send.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_first_sync_merges_in_batches_while_files_arrive() {
        // Measured on the build machine (debug build, this test alone),
        // three runs with the cited Verses: 8.64 s, 9.11 s, 9.76 s; median
        // 9.11 s. The limit is three times the median.
        const LIMIT: Duration = Duration::from_millis(27_330);
        const DOCS: usize = 1_000;
        // One Note in 20 cites a Verse of Psalm 119: the host holds its
        // Book, Chapter and Verse pages, which the joiner must not make
        // again under ids of its own before the host's arrive.
        let cited = |i: usize| match i % 20 {
            0 => format!("Line {i}. See Psalm 119:{}.", i / 20 + 1),
            _ => format!("Line {i}."),
        };
        let started = Instant::now();
        let dir = tempfile::tempdir().unwrap();
        let (root_a, data_a) = (dir.path().join("host"), dir.path().join("host-data"));
        let (root_b, data_b) = (dir.path().join("joiner"), dir.path().join("joiner-data"));
        for r in [&root_a, &root_b] {
            fs::create_dir_all(r).unwrap();
        }
        let mut host_vault = crate::Vault::open(&root_a, &data_a, crate::Lang::En).unwrap();
        for i in 0..DOCS {
            host_vault
                .create(
                    crate::document::DocType::Note,
                    &format!("Note {i}"),
                    &serde_json::Map::new(),
                    &cited(i),
                )
                .unwrap();
        }
        let ids: Vec<String> = host_vault
            .list(None)
            .unwrap()
            .into_iter()
            .map(|d| d.id)
            .collect();
        assert!(ids.len() >= DOCS);
        let meta = host_vault.info().unwrap().meta;
        let mut joiner_vault = crate::Vault::open(&root_b, &data_b, crate::Lang::En).unwrap();
        // As `pairing_join` does: the folder is the host's Vault from here on.
        joiner_vault.adopt_identity(&meta.id, &meta.name).unwrap();

        // What the joiner's merge steps saw: how many files had arrived when
        // the first document became readable, and the document it edits.
        let first_readable = Arc::new(Mutex::new(None::<usize>));
        let shared = Arc::new(Mutex::new(None::<String>));
        let (seen, edit) = (first_readable.clone(), shared.clone());
        let on_joiner_step: OnStep = Box::new(move |v, changed, arrived| {
            let Some(d) = changed.first() else { return };
            assert!(v.read(&d.id).is_ok(), "a merged document reads back");
            seen.lock().unwrap().get_or_insert(arrived);
            let mut edit = edit.lock().unwrap();
            if edit.is_none() {
                let text = v.read(&d.id).unwrap().text;
                v.write(&d.id, &format!("{text}Joiner line.\n")).unwrap();
                *edit = Some(d.id.clone());
            }
        });
        let mut host =
            run_device(host_vault, &root_a, &data_a, "Host", Box::new(|_, _, _| {})).await;
        let mut joiner = run_device(joiner_vault, &root_b, &data_b, "Joiner", on_joiner_step).await;

        // Invite, join, approve, as `pair_and_mirror_locally` does.
        let mut invite = host.node.invite().0;
        invite.relay = None;
        joiner
            .node
            .endpoint
            .connect(host.node.addr(), ALPN)
            .await
            .ok();
        joiner.node.join(invite);
        let Event::JoinRequest { node, .. } =
            next_event(&mut host, |e| matches!(e, Event::JoinRequest { .. })).await
        else {
            unreachable!()
        };
        let node_b: NodeId = hex::decode(node).unwrap().try_into().unwrap();
        assert!(host.node.approve(&node_b, true));
        next_event(&mut joiner, |e| matches!(e, Event::Approved)).await;

        let text = |r: &Running, id: &str| r.vault.lock().unwrap().read(id).map(|d| d.text);
        let synced = tokio::time::timeout(LIMIT.saturating_sub(started.elapsed()), async {
            let mut host_edited = false;
            loop {
                let id = shared.lock().unwrap().clone();
                if let (Some(id), false) = (&id, host_edited) {
                    // The host edits the same document while the sync runs.
                    let mut v = host.vault.lock().unwrap();
                    let base = v.read(id).unwrap().text;
                    v.write(id, &format!("{base}Host line.\n")).unwrap();
                    host_edited = true;
                }
                if let (Some(id), true) = (&id, host_edited) {
                    let both = |t: Result<String, _>| {
                        t.is_ok_and(|t: String| {
                            t.contains("Joiner line.") && t.contains("Host line.")
                        })
                    };
                    if both(text(&host, id))
                        && both(text(&joiner, id))
                        && ids
                            .iter()
                            .all(|i| text(&joiner, i).ok() == text(&host, i).ok())
                    {
                        return;
                    }
                }
                // What the shell does after a save.
                host.node.notify_changed();
                joiner.node.notify_changed();
                tokio::time::sleep(Duration::from_millis(500)).await;
            }
        })
        .await;
        assert!(
            synced.is_ok(),
            "the first sync took longer than {LIMIT:?}: {:?}",
            started.elapsed()
        );

        let total = joiner.arrived.load(std::sync::atomic::Ordering::SeqCst);
        assert!(total >= DOCS, "{total} files arrived");
        // No file travels twice without need (#304): a snapshot the joiner
        // fetched in its own Round is not also sent to it by the host's.
        let crossed: usize = [&host, &joiner]
            .iter()
            .map(|r| r.node.crossed.load(std::sync::atomic::Ordering::SeqCst))
            .sum();
        assert!(
            crossed * 10 <= DOCS * 11,
            "{crossed} snapshot files crossed for {DOCS} documents"
        );
        let first = first_readable
            .lock()
            .unwrap()
            .expect("a document was merged");
        assert!(
            first < DOCS,
            "the first document was readable only once {first} of {total} files had arrived"
        );
        let batches = joiner.queue.batches();
        assert!(batches <= 30, "{batches} merge batches");
        assert!(batches > 1, "merged in one go, not while files arrived");

        // Every Scripture page once, with the host's id: none made again
        // on the joiner, even once the round has ended or paused.
        use crate::document::DocType;
        let pages = |r: &Running| {
            let mut out: Vec<(String, String)> = r
                .vault
                .lock()
                .unwrap()
                .list(None)
                .unwrap()
                .into_iter()
                .filter(|d| {
                    matches!(
                        d.doc_type,
                        DocType::Book | DocType::Chapter | DocType::Verse
                    )
                })
                .map(|d| (d.path, d.id))
                .collect();
            out.sort();
            out
        };
        let host_pages = pages(&host);
        assert_eq!(host_pages.len(), 52, "Psalms, Psalm 119 and 50 Verses");
        tokio::time::sleep(crate::merge_queue::ROUND_PAUSE * 2).await;
        assert_eq!(pages(&joiner), host_pages);

        // "Sync now" on the joiner finds nothing to send: what it received
        // is not published again under its own name. Only the document it
        // edited is in its own folder.
        let published = crate::turns::publish_in_steps(
            &joiner.vault,
            crate::turns::MERGE_STEP,
            |v| Some(v),
            |_| {},
        )
        .unwrap();
        assert_eq!(published, 0, "documents published again by the joiner");
        let joiner_device = joiner
            .vault
            .lock()
            .unwrap()
            .device_id()
            .unwrap()
            .to_string();
        let own: Vec<_> = fs::read_dir(root_b.join(HIDDEN_DIR).join("sync").join(&joiner_device))
            .unwrap()
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().ends_with(".loro"))
            .collect();
        assert_eq!(own.len(), 1, "the joiner published only what it edited");

        for r in [host, joiner] {
            r.queue.close();
            r.worker.join().unwrap();
            r.node.shutdown().await;
        }
    }

    // ------------------------------------------------ sent at once (#306)

    /// Two Devices with real Vaults, paired directly, relays off: the host
    /// holds `docs` Notes, the joiner holds the same Vault, empty. Neither
    /// has anything published left to hand over.
    async fn host_and_joiner(dir: &Path, docs: usize) -> (Running, Running, PathBuf) {
        let (root_a, data_a) = (dir.join("host"), dir.join("host-data"));
        let (root_b, data_b) = (dir.join("joiner"), dir.join("joiner-data"));
        for r in [&root_a, &root_b] {
            fs::create_dir_all(r).unwrap();
        }
        let mut host_vault = crate::Vault::open(&root_a, &data_a, crate::Lang::En).unwrap();
        for i in 0..docs {
            host_vault
                .create(
                    crate::document::DocType::Note,
                    &format!("Note {i}"),
                    &serde_json::Map::new(),
                    &format!("Line {i}."),
                )
                .unwrap();
        }
        let _ = host_vault.take_published();
        let meta = host_vault.info().unwrap().meta;
        let mut joiner_vault = crate::Vault::open(&root_b, &data_b, crate::Lang::En).unwrap();
        joiner_vault.adopt_identity(&meta.id, &meta.name).unwrap();
        let host = run_device(host_vault, &root_a, &data_a, "Host", Box::new(|_, _, _| {})).await;
        let joiner = run_device(
            joiner_vault,
            &root_b,
            &data_b,
            "Joiner",
            Box::new(|_, _, _| {}),
        )
        .await;
        pair(&host.node, &joiner.node);
        (host, joiner, root_b)
    }

    /// What the shell does after a save: hand what it published to Pairing.
    fn after_save(r: &Running) {
        let ids = r.vault.lock().unwrap().take_published();
        r.node.send_now(&ids);
    }

    /// The markdown file of the document titled `title` on `r`, if any.
    fn markdown_of(r: &Running, root: &Path, title: &str) -> Option<String> {
        let path = r
            .vault
            .lock()
            .unwrap()
            .list(None)
            .ok()?
            .into_iter()
            .find(|d| d.title == title)?
            .path;
        fs::read_to_string(root.join(path)).ok()
    }

    async fn stop(rs: impl IntoIterator<Item = Running>) {
        for r in rs {
            r.queue.close();
            r.worker.join().unwrap();
            r.node.shutdown().await;
        }
    }

    /// #306: with two Devices connected and nothing else to sync, an edit
    /// saved on one is in the other's markdown file within 2 seconds.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_saved_edit_is_in_the_other_markdown_file_within_two_seconds() {
        let dir = tempfile::tempdir().unwrap();
        let (host, joiner, root_b) = host_and_joiner(dir.path(), 3).await;
        let synced = until(Duration::from_secs(20), || {
            (0..3).all(|i| markdown_of(&joiner, &root_b, &format!("Note {i}")).is_some())
        })
        .await;
        assert!(synced, "the first sync did not end");
        // Nothing left to sync: every Round has ended.
        tokio::time::sleep(Duration::from_secs(1)).await;

        let id = {
            let mut v = host.vault.lock().unwrap();
            let id = v
                .list(None)
                .unwrap()
                .into_iter()
                .find(|d| d.title == "Note 1")
                .unwrap()
                .id;
            v.write(&id, "Line 1. An edit.").unwrap();
            id
        };
        after_save(&host);
        let landed = until(Duration::from_secs(2), || {
            markdown_of(&joiner, &root_b, "Note 1").is_some_and(|t| t.contains("An edit."))
        })
        .await;
        assert!(
            landed,
            "the edit to {id} was not in the markdown file within 2 seconds"
        );
        stop([host, joiner]).await;
    }

    /// #306: an edit saved while a first sync of 1,000 documents is still
    /// running reaches the other Device before that sync ends: it does not
    /// wait for the Round under way. The edit is a new Note, which no list
    /// of that Round holds, so only the send at once can carry it then.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn an_edit_saved_during_a_first_sync_arrives_before_it_ends() {
        const DOCS: usize = 1_000;
        let dir = tempfile::tempdir().unwrap();
        let (host, joiner, root_b) = host_and_joiner(dir.path(), DOCS).await;
        let arrived = || joiner.arrived.load(std::sync::atomic::Ordering::SeqCst);
        assert!(
            until(Duration::from_secs(20), || arrived() >= 50).await,
            "the first sync did not start"
        );
        let id = {
            let mut v = host.vault.lock().unwrap();
            let doc = v
                .create(
                    crate::document::DocType::Note,
                    "Saved meanwhile",
                    &serde_json::Map::new(),
                    "An edit.",
                )
                .unwrap();
            doc.summary.id
        };
        after_save(&host);
        let device_a = host.vault.lock().unwrap().device_id().unwrap().to_string();
        let file = root_b
            .join(HIDDEN_DIR)
            .join(SYNC_DIR)
            .join(&device_a)
            .join(format!("{id}.loro"));
        let mut when = None;
        assert!(
            until(Duration::from_secs(30), || {
                if file.exists() {
                    when = Some(arrived());
                }
                when.is_some()
            })
            .await,
            "the edit never arrived"
        );
        let when = when.unwrap();
        assert!(
            when < DOCS,
            "the edit arrived only once {when} of {DOCS} files had: after the sync"
        );
        assert!(
            until(Duration::from_secs(20), || markdown_of(
                &joiner,
                &root_b,
                "Saved meanwhile"
            )
            .is_some_and(|t| t.contains("An edit.")))
            .await,
            "the edit never reached the markdown file"
        );
        stop([host, joiner]).await;
    }

    // ------------------------------------------------ stand-in Device (#302)

    /// What a stand-in Device does with each request it is sent.
    #[derive(Clone, Copy, Debug, PartialEq)]
    enum Behaviour {
        /// Answer at once, as a Device on this version does.
        Answer,
        /// Read the request and never answer it, nor send a byte: a Device
        /// gone quiet with its connection still open.
        Silent,
        /// Answer `TRICKLE` bytes at a time with this pause after each: a
        /// slow link that still moves.
        Trickle(Duration),
        /// Wait this long, then answer at once: a link with some delay.
        Late(Duration),
        /// Answer every request at once but a `PutFile`, which it answers
        /// after this long: a file still on its way.
        LatePuts(Duration),
        /// Answer every request at once, but refuse every `PutFile`: a
        /// Device that does not know the sender as a member yet.
        DenyPuts,
        /// Read the requests one at a time, `TRICKLE_IN` bytes at a time
        /// with this pause after each, then answer at once: a slow link
        /// that several uploads share.
        Throttle(Duration),
        /// Answer every request at once but a file fetch (`Get*`), which
        /// it never answers: a Device gone quiet once its lists were sent.
        SilentOnFetches,
    }

    /// How many bytes of a request a throttled stand-in reads at a time.
    const TRICKLE_IN: usize = 64 * 1024;

    /// How many bytes of a reply a trickling stand-in sends at a time.
    const TRICKLE: usize = 256;

    /// What a stand-in Device holds and offers, one list per kind of file.
    #[derive(Default, Clone)]
    struct Holdings {
        docs: Vec<(Entry, Vec<u8>)>,
        configs: Vec<(ConfigEntry, Vec<u8>)>,
        borders: Vec<(BorderEntry, Vec<u8>)>,
        pictures: Vec<(AttachmentEntry, Vec<u8>)>,
    }

    impl Holdings {
        /// The reply a Device holding this gives to `req`. What it is sent
        /// is accepted and dropped; a Membership is echoed back, agreed.
        fn answer(&self, req: Request, addr: EndpointAddr) -> Response {
            fn find<E: Clone>(list: &[(E, Vec<u8>)], hit: impl Fn(&E) -> bool) -> Response {
                Response::File(list.iter().find(|(e, _)| hit(e)).map(|(_, b)| b.clone()))
            }
            fn entries<E: Clone>(list: &[(E, Vec<u8>)]) -> Vec<E> {
                list.iter().map(|(e, _)| e.clone()).collect()
            }
            match req {
                Request::Join { .. } => Response::Denied,
                Request::Hello(_) => Response::Hello(addr),
                Request::Membership(m) => Response::Membership(m),
                Request::Manifest(_) => Response::Manifest(entries(&self.docs)),
                Request::GetFile { device, name } => {
                    find(&self.docs, |e| e.device == device && e.name == name)
                }
                Request::ConfigManifest(_) => Response::ConfigManifest(entries(&self.configs)),
                Request::GetConfig(name) => find(&self.configs, |e| e.name == name),
                Request::BorderManifest(_) => Response::BorderManifest(entries(&self.borders)),
                Request::GetBorder(name) => find(&self.borders, |e| e.name == name),
                Request::AttachmentManifest(_) => {
                    Response::AttachmentManifest(entries(&self.pictures))
                }
                Request::GetAttachment(name) => find(&self.pictures, |e| e.name == name),
                Request::PutFile { .. }
                | Request::PutConfig { .. }
                | Request::PutAttachment { .. }
                | Request::PutBorder { .. }
                | Request::DeleteBorder(_) => Response::Ok,
            }
        }

        /// Keep what `req` delivers, as a Device that stores it does: a
        /// newer entry replaces the one of the same name, a picture is kept
        /// once per content. Other requests keep nothing.
        fn keep(&mut self, req: &Request) {
            fn put<E>(list: &mut Vec<(E, Vec<u8>)>, e: E, b: &[u8], same: impl Fn(&E) -> bool) {
                list.retain(|(x, _)| !same(x));
                list.push((e, b.to_vec()));
            }
            match req {
                Request::PutFile { entry, bytes } => {
                    put(&mut self.docs, entry.clone(), bytes, |e| {
                        e.device == entry.device && e.name == entry.name
                    })
                }
                Request::PutConfig { name, bytes } => {
                    let entry = ConfigEntry {
                        name: name.clone(),
                        stamp: config::stamp_of(bytes).unwrap_or_else(config::now_ms),
                        size: bytes.len() as u64,
                    };
                    put(&mut self.configs, entry, bytes, |e| e.name == *name)
                }
                Request::PutAttachment { entry, bytes } => {
                    if !self.pictures.iter().any(|(e, _)| e.hash == entry.hash) {
                        self.pictures.push((entry.clone(), bytes.clone()));
                    }
                }
                Request::PutBorder { entry, bytes } => {
                    put(&mut self.borders, entry.clone(), bytes, |e| {
                        e.name == entry.name
                    })
                }
                Request::DeleteBorder(entry) => put(&mut self.borders, entry.clone(), &[], |e| {
                    e.name == entry.name
                }),
                _ => {}
            }
        }
    }

    /// A stand-in Device (#302): an Iroh endpoint that speaks the Pairing
    /// requests directly, with no Vault or node behind it. It answers from
    /// its `Holdings`, records the name of every request it is asked, in
    /// order, counts the requests open at once, and can be told to go
    /// silent or to answer slowly (`behave`). Prior art: `strangers_get_little`.
    ///
    /// `StandIn::old` starts one that behaves like v0.0.29 (#307): it keeps
    /// what it is sent, keeps a membership, hosts or joins through an
    /// Invite, and runs that version's Rounds itself (`old_loop`).
    struct StandIn {
        endpoint: Endpoint,
        device: DeviceId,
        shared: Arc<Shared>,
    }

    /// What every connection of a stand-in reads and records.
    struct Shared {
        holdings: Mutex<Holdings>,
        /// Set on a stand-in that behaves like v0.0.29.
        old: Option<Mutex<Old>>,
        behaviour: Mutex<Behaviour>,
        asked: Mutex<Vec<&'static str>>,
        /// The file named by every `GetFile` and `PutFile` it was sent.
        files: Mutex<Vec<String>>,
        open: std::sync::atomic::AtomicUsize,
        most_open: std::sync::atomic::AtomicUsize,
        /// File contents on the requests open now, and the most at once.
        open_bytes: std::sync::atomic::AtomicUsize,
        most_bytes: std::sync::atomic::AtomicUsize,
        /// For each file it was sent: the `PutFile`s open now, and the most
        /// at once.
        puts: Mutex<HashMap<String, (usize, usize)>>,
        /// Held by a throttled stand-in while it reads one request.
        reading: tokio::sync::Mutex<()>,
    }

    /// What a stand-in behaving like v0.0.29 knows besides its holdings.
    #[derive(Default)]
    struct Old {
        membership: Membership,
        /// The secret of the Invite it shows, when it hosts.
        invite: Option<[u8; 32]>,
        /// Members' addresses, from their `Hello` or the Invite.
        addrs: HashMap<NodeId, EndpointAddr>,
        /// The connection it dialled to each member.
        conns: HashMap<NodeId, Connection>,
    }

    impl StandIn {
        /// Start one for Device `device`, holding `holdings`, answering.
        async fn start(device: DeviceId, holdings: Holdings) -> StandIn {
            Self::launch(device, holdings, false).await
        }

        /// Start one that behaves like a Device on v0.0.29 (#307): it asks
        /// one request at a time, the lists one after another, runs a
        /// single Round for all its Devices, and remembers nothing of what
        /// was offered before. It keeps what it is sent in its holdings.
        async fn old(device: DeviceId, holdings: Holdings) -> StandIn {
            let me = Self::launch(device, holdings, true).await;
            let old = me.shared.old.as_ref().unwrap();
            old.lock().unwrap().membership.members.push(me.member());
            tokio::spawn(old_loop(
                me.endpoint.clone(),
                me.member(),
                me.shared.clone(),
            ));
            me
        }

        async fn launch(device: DeviceId, holdings: Holdings, old: bool) -> StandIn {
            let endpoint = Endpoint::builder(iroh::endpoint::presets::N0)
                .secret_key(SecretKey::generate())
                .alpns(vec![ALPN.to_vec()])
                .relay_mode(RelayMode::Disabled)
                .bind()
                .await
                .unwrap();
            let shared = Arc::new(Shared {
                holdings: Mutex::new(holdings),
                old: old.then(Mutex::default),
                behaviour: Mutex::new(Behaviour::Answer),
                asked: Mutex::default(),
                files: Mutex::default(),
                open: Default::default(),
                most_open: Default::default(),
                open_bytes: Default::default(),
                most_bytes: Default::default(),
                puts: Default::default(),
                reading: Default::default(),
            });
            let me = StandIn {
                endpoint: endpoint.clone(),
                device,
                shared: shared.clone(),
            };
            tokio::spawn(async move {
                while let Some(incoming) = endpoint.accept().await {
                    let Ok(conn) = incoming.await else { continue };
                    tokio::spawn(serve_streams(endpoint.clone(), conn, shared.clone()));
                }
            });
            me
        }

        fn member(&self) -> Member {
            Member {
                node: *self.endpoint.id().as_bytes(),
                ..member(&self.device, "Stand-in")
            }
        }

        /// Make it a member of `node`'s Vault, reachable at its address.
        fn pair_with(&self, node: &Node) {
            {
                let mut st = node.state.lock().unwrap();
                st.membership.members.push(self.member());
                st.addrs.insert(self.member().node, self.endpoint.addr());
            }
            node.notify_changed();
        }

        /// An old stand-in hosts a Vault of its own and shows an Invite to
        /// it, which it approves as soon as it is used.
        fn host(&self) -> Invite {
            let secret = [9; 32];
            let mut old = self.shared.old.as_ref().unwrap().lock().unwrap();
            old.membership.vault_key = Some([7; 32]);
            old.invite = Some(secret);
            Invite {
                host: *self.endpoint.id().as_bytes(),
                relay: None,
                secret,
                vault_id: "stand-in-vault".into(),
                vault_name: "Stand-in".into(),
            }
        }

        /// An old stand-in joins the Vault `invite` is for, at `host`,
        /// asking as v0.0.29 does until it is approved.
        async fn join(&self, invite: &Invite, host: EndpointAddr) {
            let conn = self.endpoint.connect(host.clone(), ALPN).await.unwrap();
            let old = self.shared.old.as_ref().unwrap();
            loop {
                let ask = Request::Join {
                    secret: invite.secret,
                    member: self.member(),
                };
                match old_request(&conn, &ask).await {
                    Ok(Response::Approved(m)) => {
                        let mut o = old.lock().unwrap();
                        o.membership = Membership {
                            invite_secret: None,
                            ..m
                        };
                        o.addrs.insert(invite.host, host);
                        return;
                    }
                    Ok(Response::Pending) => {}
                    other => panic!("the stand-in was not let in: {other:?}"),
                }
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
        }

        /// What it holds now, including what it was sent.
        fn holdings(&self) -> std::sync::MutexGuard<'_, Holdings> {
            self.shared.holdings.lock().unwrap()
        }

        fn behave(&self, b: Behaviour) {
            *self.shared.behaviour.lock().unwrap() = b;
        }

        /// The name of every request it was asked so far, in order.
        fn asked(&self) -> Vec<&'static str> {
            self.shared.asked.lock().unwrap().clone()
        }

        fn hex(&self) -> String {
            node_id_hex(self.endpoint.id().as_bytes())
        }

        /// The file named by every `GetFile` and `PutFile` it was sent so far.
        fn files(&self) -> Vec<String> {
            self.shared.files.lock().unwrap().clone()
        }

        /// The most requests it has had open at once.
        fn most_open(&self) -> usize {
            self.shared.most_open.load(Ordering::SeqCst)
        }

        /// The files on their way to it now.
        fn open_puts(&self) -> usize {
            let puts = self.shared.puts.lock().unwrap();
            puts.values().map(|(now, _)| *now).sum()
        }

        /// The most versions of one file it has had on their way at once.
        fn most_puts_of_one(&self) -> usize {
            let puts = self.shared.puts.lock().unwrap();
            puts.values().map(|(_, most)| *most).max().unwrap_or(0)
        }

        /// The most file contents it has had on open requests at once.
        fn most_bytes(&self) -> usize {
            self.shared.most_bytes.load(Ordering::SeqCst)
        }
    }

    /// Serve every request a peer opens on `conn`, each on its own task, as
    /// every version does.
    async fn serve_streams(endpoint: Endpoint, conn: Connection, shared: Arc<Shared>) {
        let remote: NodeId = *conn.remote_id().as_bytes();
        while let Ok((mut send, mut recv)) = conn.accept_bi().await {
            let (shared, addr) = (shared.clone(), endpoint.addr());
            tokio::spawn(async move {
                use std::sync::atomic::Ordering::SeqCst;
                let (open, most_open) = (&shared.open, &shared.most_open);
                // Open from its first byte to its answer.
                most_open.fetch_max(open.fetch_add(1, SeqCst) + 1, SeqCst);
                let throttle = match *shared.behaviour.lock().unwrap() {
                    Behaviour::Throttle(pause) => Some(pause),
                    _ => None,
                };
                let read = match throttle {
                    None => recv.read_to_end(MAX_FILE + 4096).await.map_err(|_| ()),
                    Some(pause) => {
                        let _one = shared.reading.lock().await;
                        let (mut got, mut tick) = (Vec::new(), 0);
                        loop {
                            match recv.read_chunk(TRICKLE_IN - tick).await {
                                Ok(Some(piece)) => {
                                    got.extend_from_slice(&piece);
                                    tick += piece.len();
                                }
                                Ok(None) => break Ok(got),
                                Err(_) => break Err(()),
                            }
                            if tick == TRICKLE_IN {
                                tick = 0;
                                tokio::time::sleep(pause).await;
                            }
                        }
                    }
                };
                let req = read
                    .ok()
                    .and_then(|b| postcard::from_bytes::<Request>(&b).ok());
                let Some(req) = req else {
                    open.fetch_sub(1, SeqCst);
                    return;
                };
                shared
                    .asked
                    .lock()
                    .unwrap()
                    .push(super::wire_bytes::request_name(&req));
                match &req {
                    Request::GetFile { name, .. } => {
                        shared.files.lock().unwrap().push(name.clone())
                    }
                    Request::PutFile { entry, .. } => {
                        shared.files.lock().unwrap().push(entry.name.clone())
                    }
                    _ => {}
                }
                let mut behaviour = *shared.behaviour.lock().unwrap();
                if let Behaviour::LatePuts(wait) = behaviour {
                    behaviour = match req {
                        Request::PutFile { .. } => Behaviour::Late(wait),
                        _ => Behaviour::Answer,
                    };
                }
                if behaviour == Behaviour::SilentOnFetches {
                    behaviour = match req {
                        Request::GetFile { .. }
                        | Request::GetConfig(_)
                        | Request::GetBorder(_)
                        | Request::GetAttachment(_) => Behaviour::Silent,
                        _ => Behaviour::Answer,
                    };
                }
                let sent_in = match &req {
                    Request::PutFile { bytes, .. }
                    | Request::PutConfig { bytes, .. }
                    | Request::PutAttachment { bytes, .. }
                    | Request::PutBorder { bytes, .. } => bytes.len(),
                    _ => 0,
                };
                let denied =
                    behaviour == Behaviour::DenyPuts && matches!(req, Request::PutFile { .. });
                let putting = match &req {
                    Request::PutFile { entry, .. } => Some(entry.name.clone()),
                    _ => None,
                };
                if let Some(name) = &putting {
                    let mut puts = shared.puts.lock().unwrap();
                    let n = puts.entry(name.clone()).or_default();
                    n.0 += 1;
                    n.1 = n.1.max(n.0);
                }
                let reply = match &shared.old {
                    _ if denied => Response::Denied,
                    Some(old) => old_answer(&shared.holdings, old, remote, req, addr),
                    None => shared.holdings.lock().unwrap().answer(req, addr),
                };
                // File contents open on this request, sent or fetched.
                let carried = sent_in
                    + match &reply {
                        Response::File(Some(b)) => b.len(),
                        _ => 0,
                    };
                let (open_bytes, most_bytes) = (&shared.open_bytes, &shared.most_bytes);
                most_bytes.fetch_max(open_bytes.fetch_add(carried, SeqCst) + carried, SeqCst);
                let out = postcard::to_allocvec(&reply).unwrap();
                match behaviour {
                    // Owes the answer until the connection goes.
                    Behaviour::Silent => {
                        let _ = send.stopped().await;
                    }
                    Behaviour::Answer
                    | Behaviour::Throttle(_)
                    | Behaviour::LatePuts(_)
                    | Behaviour::DenyPuts
                    | Behaviour::SilentOnFetches => {
                        let _ = send.write_all(&out).await;
                    }
                    Behaviour::Late(wait) => {
                        tokio::time::sleep(wait).await;
                        let _ = send.write_all(&out).await;
                    }
                    Behaviour::Trickle(pause) => {
                        for chunk in out.chunks(TRICKLE) {
                            let _ = send.write_all(chunk).await;
                            tokio::time::sleep(pause).await;
                        }
                    }
                }
                if let Some(name) = &putting {
                    shared.puts.lock().unwrap().get_mut(name).unwrap().0 -= 1;
                }
                open.fetch_sub(1, SeqCst);
                open_bytes.fetch_sub(carried, SeqCst);
                let _ = send.finish();
                let _ = send.stopped().await;
            });
        }
    }

    /// The reply of a Device on v0.0.29 to `req` from `remote`: it admits
    /// whoever uses its Invite, learns addresses from `Hello`, merges
    /// memberships, and keeps every file it is sent.
    fn old_answer(
        holdings: &Mutex<Holdings>,
        old: &Mutex<Old>,
        remote: NodeId,
        req: Request,
        addr: EndpointAddr,
    ) -> Response {
        let mut o = old.lock().unwrap();
        match req {
            Request::Join { secret, member } => {
                if o.membership.vault_key.is_none() || o.invite != Some(secret) {
                    return Response::Denied;
                }
                if !o.membership.is_member(&remote) {
                    o.membership.members.push(Member {
                        node: remote,
                        ..member
                    });
                    o.membership.bump();
                }
                Response::Approved(o.membership.for_joiner())
            }
            Request::Hello(theirs) => {
                o.addrs.insert(remote, theirs);
                Response::Hello(addr)
            }
            Request::Membership(theirs) => {
                o.membership.merge(&theirs);
                Response::Membership(o.membership.public())
            }
            req => {
                drop(o);
                let mut h = holdings.lock().unwrap();
                h.keep(&req);
                h.answer(req, addr)
            }
        }
    }

    /// How long a v0.0.29 stand-in waits between passes. That version
    /// waited 30 s or for a new connection; tests cannot wait that long.
    const OLD_PASS: Duration = Duration::from_millis(500);

    /// v0.0.29's dial loop: one pass runs a Round with every member at
    /// once and waits for all of them before the next.
    async fn old_loop(endpoint: Endpoint, me: Member, shared: Arc<Shared>) {
        loop {
            let others: Vec<Member> = {
                let old = shared.old.as_ref().unwrap().lock().unwrap();
                let members = old.membership.members.iter();
                members.filter(|m| m.node != me.node).cloned().collect()
            };
            let mut pass = tokio::task::JoinSet::new();
            for m in others {
                let (endpoint, me, shared) = (endpoint.clone(), me.clone(), shared.clone());
                pass.spawn(async move {
                    if let Some(conn) = old_conn(&endpoint, &m, &shared).await {
                        let _ = old_round(&conn, &me, &m, &shared).await;
                    }
                });
            }
            while pass.join_next().await.is_some() {}
            tokio::time::sleep(OLD_PASS).await;
        }
    }

    /// The connection an old stand-in dialled to `m`, dialling it (and
    /// swapping addresses) when there is none.
    async fn old_conn(endpoint: &Endpoint, m: &Member, shared: &Arc<Shared>) -> Option<Connection> {
        let old = shared.old.as_ref().unwrap();
        let (live, addr) = {
            let o = old.lock().unwrap();
            let live = o.conns.get(&m.node).filter(|c| c.close_reason().is_none());
            (live.cloned(), o.addrs.get(&m.node).cloned())
        };
        if live.is_some() {
            return live;
        }
        let addr = addr.or_else(|| endpoint_addr(&m.node, None))?;
        let conn = tokio::time::timeout(DIAL_TIMEOUT, endpoint.connect(addr, ALPN))
            .await
            .ok()?
            .ok()?;
        // Its peer's Rounds may use this connection too.
        tokio::spawn(serve_streams(
            endpoint.clone(),
            conn.clone(),
            shared.clone(),
        ));
        if let Ok(Response::Hello(a)) = old_request(&conn, &Request::Hello(endpoint.addr())).await {
            old.lock().unwrap().addrs.insert(m.node, a);
        }
        old.lock().unwrap().conns.insert(m.node, conn.clone());
        Some(conn)
    }

    /// v0.0.29's request: the whole reply read at once, with no time limit.
    async fn old_request(conn: &Connection, req: &Request) -> Result<Response, String> {
        let (mut send, mut recv) = conn.open_bi().await.map_err(|e| e.to_string())?;
        let bytes = postcard::to_allocvec(req).map_err(|e| e.to_string())?;
        send.write_all(&bytes).await.map_err(|e| e.to_string())?;
        send.finish().map_err(|e| e.to_string())?;
        let out = recv
            .read_to_end(MAX_FILE + 4096)
            .await
            .map_err(|e| e.to_string())?;
        postcard::from_bytes(&out).map_err(|e| e.to_string())
    }

    /// v0.0.29's Round with `them`, one request at a time: memberships,
    /// the documents' list, documents fetched then sent, then settings
    /// files, pictures and Borders, each list asked just before its files.
    /// Whatever it offered in an earlier Round it offers again.
    async fn old_round(
        conn: &Connection,
        me: &Member,
        them: &Member,
        shared: &Shared,
    ) -> Result<(), String> {
        let old = shared.old.as_ref().unwrap();
        let mine_m = old.lock().unwrap().membership.public();
        if let Response::Membership(theirs) =
            old_request(conn, &Request::Membership(mine_m)).await?
        {
            old.lock().unwrap().membership.merge(&theirs);
        }
        let held = shared.holdings.lock().unwrap().clone();
        let keep = |req: Request| shared.holdings.lock().unwrap().keep(&req);
        let newer = |e: &Entry, other: &[(Entry, Vec<u8>)]| {
            other
                .iter()
                .find(|(o, _)| o.device == e.device && o.name == e.name)
                .is_none_or(|(o, _)| {
                    e.mtime_ms > o.mtime_ms || (e.mtime_ms == o.mtime_ms && e.size != o.size)
                })
        };
        let mine: Vec<Entry> = held.docs.iter().map(|(e, _)| e.clone()).collect();
        let theirs = match old_request(conn, &Request::Manifest(mine)).await? {
            Response::Manifest(t) => t,
            _ => return Err("bad manifest reply".into()),
        };
        for e in &theirs {
            if e.device != me.device_id.as_str() && newer(e, &held.docs) {
                let get = Request::GetFile {
                    device: e.device.clone(),
                    name: e.name.clone(),
                };
                if let Response::File(Some(bytes)) = old_request(conn, &get).await? {
                    keep(Request::PutFile {
                        entry: e.clone(),
                        bytes,
                    });
                }
            }
        }
        let theirs: Vec<(Entry, Vec<u8>)> = theirs.into_iter().map(|e| (e, Vec::new())).collect();
        for (e, bytes) in &held.docs {
            if e.device != them.device_id.as_str() && newer(e, &theirs) {
                let put = Request::PutFile {
                    entry: e.clone(),
                    bytes: bytes.clone(),
                };
                old_request(conn, &put).await?;
            }
        }
        // An error in one kind leaves the others, as v0.0.29 did.
        let _ = old_configs(conn, &held, &keep).await;
        let _ = old_pictures(conn, &held, &keep).await;
        let _ = old_borders(conn, &held, &keep).await;
        Ok(())
    }

    async fn old_configs(
        conn: &Connection,
        held: &Holdings,
        keep: &impl Fn(Request),
    ) -> Result<(), String> {
        let mine: Vec<ConfigEntry> = held.configs.iter().map(|(e, _)| e.clone()).collect();
        let theirs = match old_request(conn, &Request::ConfigManifest(mine.clone())).await? {
            Response::ConfigManifest(t) => t,
            _ => return Err("bad config manifest reply".into()),
        };
        for e in &theirs {
            if config::is_newer(e, mine.iter().find(|m| m.name == e.name)) {
                let get = Request::GetConfig(e.name.clone());
                if let Response::File(Some(bytes)) = old_request(conn, &get).await? {
                    keep(Request::PutConfig {
                        name: e.name.clone(),
                        bytes,
                    });
                }
            }
        }
        for (e, bytes) in &held.configs {
            if config::is_newer(e, theirs.iter().find(|t| t.name == e.name)) {
                let put = Request::PutConfig {
                    name: e.name.clone(),
                    bytes: bytes.clone(),
                };
                old_request(conn, &put).await?;
            }
        }
        Ok(())
    }

    async fn old_pictures(
        conn: &Connection,
        held: &Holdings,
        keep: &impl Fn(Request),
    ) -> Result<(), String> {
        let mine: Vec<AttachmentEntry> = held.pictures.iter().map(|(e, _)| e.clone()).collect();
        let theirs = match old_request(conn, &Request::AttachmentManifest(mine.clone())).await? {
            Response::AttachmentManifest(t) => t,
            _ => return Err("bad attachment manifest reply".into()),
        };
        for e in &theirs {
            if !mine.iter().any(|m| m.hash == e.hash) {
                let get = Request::GetAttachment(e.name.clone());
                if let Response::File(Some(bytes)) = old_request(conn, &get).await? {
                    keep(Request::PutAttachment {
                        entry: e.clone(),
                        bytes,
                    });
                }
            }
        }
        for (e, bytes) in &held.pictures {
            if !theirs.iter().any(|t| t.hash == e.hash) {
                let put = Request::PutAttachment {
                    entry: e.clone(),
                    bytes: bytes.clone(),
                };
                old_request(conn, &put).await?;
            }
        }
        Ok(())
    }

    async fn old_borders(
        conn: &Connection,
        held: &Holdings,
        keep: &impl Fn(Request),
    ) -> Result<(), String> {
        let mine: Vec<BorderEntry> = held.borders.iter().map(|(e, _)| e.clone()).collect();
        let theirs = match old_request(conn, &Request::BorderManifest(mine.clone())).await? {
            Response::BorderManifest(t) => t,
            _ => return Err("bad border manifest reply".into()),
        };
        let (take, give) = crate::border::exchange(&mine, &theirs);
        for e in take {
            if e.deleted {
                keep(Request::DeleteBorder(e.clone()));
            } else if let Response::File(Some(bytes)) =
                old_request(conn, &Request::GetBorder(e.name.clone())).await?
            {
                keep(Request::PutBorder {
                    entry: e.clone(),
                    bytes,
                });
            }
        }
        for e in give {
            let req = if e.deleted {
                Request::DeleteBorder(e.clone())
            } else {
                let bytes = held.borders.iter().find(|(b, _)| b.name == e.name);
                Request::PutBorder {
                    entry: e.clone(),
                    bytes: bytes.map(|(_, b)| b.clone()).unwrap_or_default(),
                }
            };
            old_request(conn, &req).await?;
        }
        Ok(())
    }

    /// Pair two nodes directly, without an Invite: each a member of the
    /// other's Vault, saved, and knowing the other's address.
    fn pair(a: &Node, b: &Node) {
        for (x, y) in [(a, b), (b, a)] {
            let mut st = x.state.lock().unwrap();
            for n in [x, y] {
                if !st.membership.members.iter().any(|m| m.node == n.id()) {
                    st.membership.members.push(Member {
                        node: n.id(),
                        ..n.me.clone()
                    });
                }
            }
            st.addrs.insert(y.id(), y.addr());
            x.persist(&st.membership);
            save_addrs(&x.local_dir, &st.addrs);
        }
        a.notify_changed();
        b.notify_changed();
    }

    /// Start a node for the Vault at `root`, its Device data under `data`.
    async fn start_at(
        root: &Path,
        data: &Path,
        device: &DeviceId,
        name: &str,
    ) -> (Arc<Node>, mpsc::Receiver<Event>) {
        let (tx, rx) = mpsc::channel(16_384);
        let node = Node::start(
            root,
            &data.join("device"),
            &data.join("local"),
            member(device, name),
            Some(String::new()),
            tx,
        )
        .await
        .unwrap();
        (node, rx)
    }

    /// Wait up to `within` for `done`, polling.
    async fn until(within: Duration, mut done: impl FnMut() -> bool) -> bool {
        tokio::time::timeout(within, async {
            while !done() {
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        })
        .await
        .is_ok()
    }

    /// Every event received so far, without waiting.
    fn drain(rx: &mut mpsc::Receiver<Event>) -> Vec<Event> {
        let mut out = Vec::new();
        while let Ok(e) = rx.try_recv() {
            out.push(e);
        }
        out
    }

    fn is_error(e: &Event) -> bool {
        matches!(e, Event::Error { .. })
    }

    fn went_offline(e: &Event, hex: &str) -> bool {
        matches!(e, Event::Peer { node, connected: false } if node == hex)
    }

    /// #302: a Round asks for all four lists before it moves any file, then
    /// moves settings files, documents, Borders and pictures, in that order.
    #[tokio::test]
    async fn a_round_asks_every_list_before_it_moves_a_file() {
        let dir = tempfile::tempdir().unwrap();
        let (a, _rx) = start_at(
            &dir.path().join("a"),
            &dir.path().join("a-data"),
            &id(),
            "A",
        )
        .await;
        let device = id();
        let now = config::now_ms();
        let json = |s: &str| s.as_bytes().to_vec();
        let (doc, skin) = (b"snapshot".to_vec(), json(r#"{"name":"Sepia"}"#));
        let border = json(r#"{"type":"FeatureCollection","features":[]}"#);
        let picture = b"paul bytes".to_vec();
        let holdings = Holdings {
            docs: vec![(
                Entry {
                    device: device.as_str().into(),
                    name: "DOC.loro".into(),
                    size: doc.len() as u64,
                    mtime_ms: now,
                },
                doc,
            )],
            configs: vec![(
                ConfigEntry {
                    name: "skins/sepia.json".into(),
                    stamp: now,
                    size: skin.len() as u64,
                },
                skin,
            )],
            borders: vec![(
                BorderEntry {
                    name: "Places/Judah.geojson".into(),
                    stamp: now,
                    size: border.len() as u64,
                    deleted: false,
                },
                border,
            )],
            pictures: vec![(
                AttachmentEntry {
                    name: "paul.jpg".into(),
                    size: picture.len() as u64,
                    hash: sha256(&picture),
                },
                picture,
            )],
        };
        let c = StandIn::start(device, holdings).await;
        c.pair_with(&a);
        assert!(
            until(Duration::from_secs(10), || c
                .asked()
                .contains(&"GetAttachment"))
            .await,
            "the Round never fetched the picture: {:?}",
            c.asked()
        );
        // The first Round alone: from its Membership to the next one.
        let asked = c.asked();
        let start = asked.iter().position(|r| *r == "Membership").unwrap();
        let round: Vec<_> = asked[start + 1..]
            .iter()
            .take_while(|r| **r != "Membership")
            .copied()
            .filter(|r| *r != "Hello")
            .collect();
        let lists = [
            "Manifest",
            "ConfigManifest",
            "BorderManifest",
            "AttachmentManifest",
        ];
        assert_eq!(round[..4], lists, "the lists first: {round:?}");
        let kind = |r: &str| match r {
            "GetConfig" | "PutConfig" => 0,
            "GetFile" | "PutFile" => 1,
            "GetBorder" | "PutBorder" | "DeleteBorder" => 2,
            "GetAttachment" | "PutAttachment" => 3,
            other => panic!("{other} after the lists: {round:?}"),
        };
        let kinds: Vec<_> = round[4..].iter().map(|r| kind(r)).collect();
        assert!(
            kinds.windows(2).all(|w| w[0] <= w[1]),
            "settings, documents, Borders, pictures: {round:?}"
        );
        for get in ["GetConfig", "GetFile", "GetBorder", "GetAttachment"] {
            assert!(round.contains(&get), "{get} missing: {round:?}");
        }
        a.shutdown().await;
    }

    /// #302: a Device that owes an answer and sends no byte for the silence
    /// window counts as gone offline, without an error shown.
    #[tokio::test]
    async fn a_device_that_owes_an_answer_and_sends_nothing_goes_offline() {
        let dir = tempfile::tempdir().unwrap();
        let (a, mut rx) = start_at(
            &dir.path().join("a"),
            &dir.path().join("a-data"),
            &id(),
            "A",
        )
        .await;
        a.set_silence(Duration::from_millis(300));
        let c = StandIn::start(id(), Holdings::default()).await;
        c.behave(Behaviour::Silent);
        c.pair_with(&a);
        let mut seen = Vec::new();
        let offline = until(Duration::from_secs(10), || {
            seen.extend(drain(&mut rx));
            seen.iter().any(|e| went_offline(e, &c.hex()))
        })
        .await;
        assert!(offline, "a silent Device stayed online: {seen:?}");
        assert!(!c.asked().is_empty(), "it was never asked anything");
        assert!(!seen.iter().any(is_error), "an error was shown: {seen:?}");
        a.shutdown().await;
    }

    /// #313: a Device that stops answering (the silence rule) while it still
    /// owes this Device files leaves the sync paused with its name; removing
    /// it clears that.
    #[tokio::test]
    async fn a_silent_device_owing_files_pauses_the_sync_until_it_is_removed() {
        let dir = tempfile::tempdir().unwrap();
        let (a, _rx) = start_at(
            &dir.path().join("a"),
            &dir.path().join("a-data"),
            &id(),
            "A",
        )
        .await;
        a.set_silence(Duration::from_millis(300));
        let device = id();
        let holdings = Holdings {
            docs: stand_in_docs(&device, 4, 1_000),
            ..Holdings::default()
        };
        let c = StandIn::start(device, holdings).await;
        // Its lists come, then it goes quiet before any file.
        c.behave(Behaviour::SilentOnFetches);
        c.pair_with(&a);
        let c_hex = c.hex();
        assert!(
            until(Duration::from_secs(10), || a.status().paused
                == [c_hex.clone()])
            .await,
            "the sync was not paused: {:?}",
            a.status()
        );
        a.remove(c.endpoint.id().as_bytes());
        assert!(a.status().paused.is_empty(), "removing C clears the pause");
        a.shutdown().await;
    }

    /// #313: a Device whose own Round was to carry changes with this one
    /// (here, one on v0.0.29 that only asks) and that goes offline before
    /// they crossed leaves the sync paused, though this Device's Round with
    /// it had already ended.
    #[tokio::test]
    async fn a_device_gone_while_its_own_round_owes_changes_pauses_the_sync() {
        let dir = tempfile::tempdir().unwrap();
        let (root, data, device) = (dir.path().join("b"), dir.path().join("b-data"), id());
        lay_out(&root, &data, &device, "New");
        let (b, _rx) = start_at(&root, &data, &device, "B").await;
        let old_device = id();
        let held = old_holdings(&old_device, "Old");
        // A member with no address, on the connection it opens.
        let c = StandIn::start(old_device, held.clone()).await;
        b.state.lock().unwrap().membership.members.push(c.member());
        let conn = c.endpoint.connect(b.addr(), ALPN).await.unwrap();
        // It answers this Device's requests on that connection.
        tokio::spawn(serve_streams(
            c.endpoint.clone(),
            conn.clone(),
            c.shared.clone(),
        ));
        let mine: Vec<Entry> = held.docs.iter().map(|(e, _)| e.clone()).collect();
        let Ok(Response::Manifest(_)) = old_request(&conn, &Request::Manifest(mine)).await else {
            panic!("no document list")
        };
        assert!(b.status().progress.is_some(), "its list was counted");
        // This Device's own Round with it, on that connection, ends first:
        // what its Round is to fetch from here is still to cross.
        let c_hex = c.hex();
        assert!(
            until(Duration::from_secs(10), || ended_with(&b, &c_hex) > 0).await,
            "this Device's Round never ended"
        );
        assert!(b.status().progress.is_some(), "its fetches are still owed");
        assert!(b.status().paused.is_empty(), "online: not paused");
        // It goes, every connection with it.
        c.endpoint.close().await;
        assert!(
            until(Duration::from_secs(10), || b.status().paused
                == [c_hex.clone()])
            .await,
            "the sync was not paused: {:?}",
            b.status()
        );
        b.shutdown().await;
    }

    /// #313: two Devices on this version, one fetching from the other. The
    /// other stops answering mid-sync: the sync is paused with its node,
    /// and stays so until it is back and a Round with it completes.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_device_gone_mid_sync_pauses_it_until_a_round_with_it_completes() {
        let dir = tempfile::tempdir().unwrap();
        let (root, data, device) = (dir.path().join("a"), dir.path().join("a-data"), id());
        let own = root.join(HIDDEN_DIR).join(SYNC_DIR).join(device.as_str());
        fs::create_dir_all(&own).unwrap();
        for i in 0..60 {
            fs::write(own.join(format!("DOC{i:03}.loro")), vec![b'x'; 2 * MIB]).unwrap();
        }
        let (a, _ra) = start_at(&root, &data, &device, "A").await;
        let (b, _rb) = start_at(
            &dir.path().join("b"),
            &dir.path().join("b-data"),
            &id(),
            "B",
        )
        .await;
        pair(&a, &b);
        // As soon as B's Round has counted what it is to fetch, A goes.
        let counted = tokio::time::timeout(Duration::from_secs(20), async {
            while b.status().progress.is_none() {
                tokio::time::sleep(Duration::from_millis(1)).await;
            }
        })
        .await;
        assert!(counted.is_ok(), "B never counted A's files");
        a.shutdown().await;
        let a_hex = node_id_hex(&a.id());
        assert!(
            until(Duration::from_secs(10), || b.status().paused
                == [a_hex.clone()])
            .await,
            "the sync was not paused: {:?}",
            b.status()
        );
        // A comes back, with the same node: B's next Round with it carries
        // the rest and clears the pause.
        let (back, _rback) = start_at(&root, &data, &device, "A").await;
        assert_eq!(back.id(), a.id());
        assert!(
            until(Duration::from_secs(30), || b.status().paused.is_empty()).await,
            "the pause never cleared: {:?}",
            b.status()
        );
        // Everything carried: going offline now owes nothing, pauses nothing.
        back.shutdown().await;
        assert!(
            until(Duration::from_secs(10), || !b
                .status()
                .connected
                .contains(&a_hex))
            .await
        );
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert!(b.status().paused.is_empty(), "{:?}", b.status());
        b.shutdown().await;
    }

    /// The number of the last Round that ended between `a` and `peer`, 0 for none.
    fn ended_with(a: &Node, peer: &str) -> u64 {
        a.status().round_ended.get(peer).copied().unwrap_or(0)
    }

    /// #312: "Sync now" starts a Round with every Device online, and the
    /// status shows when one started after the press has ended with each.
    #[tokio::test]
    async fn sync_now_plays_a_round_with_every_online_device() {
        let dir = tempfile::tempdir().unwrap();
        let (a, _ra) = start_at(
            &dir.path().join("a"),
            &dir.path().join("a-data"),
            &id(),
            "A",
        )
        .await;
        let (b, _rb) = start_at(
            &dir.path().join("b"),
            &dir.path().join("b-data"),
            &id(),
            "B",
        )
        .await;
        pair(&a, &b);
        let b_hex = node_id_hex(&b.id());
        assert!(
            until(Duration::from_secs(10), || ended_with(&a, &b_hex) > 0).await,
            "the first Round never ended: {:?}",
            a.status().round_ended
        );
        // Quiet now: the Rounds pairing woke have ended.
        assert!(
            until(Duration::from_secs(10), || ended_with(&a, &b_hex)
                == a.status().round_started)
            .await
        );
        let pressed = a.sync_now();
        assert!(
            pressed.connected.contains(&b_hex),
            "B is online at the press"
        );
        assert!(
            pressed.round_ended[&b_hex] <= pressed.round_started,
            "no Round started after the press has ended yet: {pressed:?}"
        );
        assert!(
            until(Duration::from_secs(10), || ended_with(&a, &b_hex)
                > pressed.round_started)
            .await,
            "no Round started after the press ended with B: {:?}",
            a.status()
        );
        a.shutdown().await;
        b.shutdown().await;
    }

    /// #312: a Round already under way when "Sync now" is pressed ends with a
    /// number the press has already counted, so it does not end the wait.
    #[tokio::test]
    async fn a_round_under_way_at_sync_now_does_not_count_for_it() {
        let dir = tempfile::tempdir().unwrap();
        let (a, _rx) = start_at(
            &dir.path().join("a"),
            &dir.path().join("a-data"),
            &id(),
            "A",
        )
        .await;
        let c = StandIn::start(id(), Holdings::default()).await;
        c.behave(Behaviour::Late(Duration::from_millis(400)));
        c.pair_with(&a);
        let c_hex = c.hex();
        // A Round with C under way: started, not ended.
        assert!(
            until(Duration::from_secs(10), || {
                let s = a.status();
                s.connected.contains(&c_hex)
                    && s.round_started > s.round_ended.get(&c_hex).copied().unwrap_or(0)
            })
            .await,
            "no Round with C got under way"
        );
        let pressed = a.sync_now();
        let under_way = pressed.round_started;
        let before = ended_with(&a, &c_hex);
        // The Round under way ends with a number at most the press's.
        assert!(until(Duration::from_secs(10), || ended_with(&a, &c_hex) > before).await);
        let first_end = ended_with(&a, &c_hex);
        assert!(
            first_end <= under_way,
            "the Round under way counted as started after the press: {first_end} > {under_way}"
        );
        // The press's own Round follows it.
        assert!(
            until(Duration::from_secs(15), || ended_with(&a, &c_hex)
                > under_way)
            .await,
            "no Round started after the press ended with C"
        );
        a.shutdown().await;
    }

    /// Every Pairing status `progress` seen while `f` runs, polled.
    struct Sampler {
        seen: Arc<Mutex<Vec<Option<SyncProgress>>>>,
        stop: Arc<std::sync::atomic::AtomicBool>,
    }

    impl Sampler {
        fn start(node: &Arc<Node>) -> Sampler {
            let seen = Arc::new(Mutex::new(Vec::new()));
            let stop = Arc::new(std::sync::atomic::AtomicBool::new(false));
            let (n, s, halt) = (node.clone(), seen.clone(), stop.clone());
            tokio::spawn(async move {
                while !halt.load(Ordering::SeqCst) {
                    s.lock().unwrap().push(n.status().progress);
                    tokio::time::sleep(Duration::from_millis(2)).await;
                }
            });
            Sampler { seen, stop }
        }

        /// What it saw, after checking what is done never went back within
        /// one sync and never showed more done than in all. (The total
        /// may shrink when a Round ends without a change it expected.)
        fn finish(self) -> Vec<SyncProgress> {
            self.stop.store(true, Ordering::SeqCst);
            let seen = self.seen.lock().unwrap().clone();
            for w in seen.windows(2) {
                if let (Some(a), Some(b)) = (w[0], w[1]) {
                    assert!(
                        b.done >= a.done && b.bytes_done >= a.bytes_done,
                        "went back: {a:?} -> {b:?}"
                    );
                }
            }
            for p in seen.iter().flatten() {
                assert!(p.done <= p.total && p.bytes_done <= p.bytes_total, "{p:?}");
                assert!(p.total > 0, "nothing to sync shows as nothing: {p:?}");
            }
            seen.into_iter().flatten().collect()
        }
    }

    /// The documents an old stand-in's holdings hold, as the merge queue names them.
    fn arrivals(h: &Holdings) -> Vec<crate::sync::Arrived> {
        h.docs
            .iter()
            .filter_map(|(e, _)| crate::sync::Arrived::of_file(&e.device, &e.name))
            .collect()
    }

    /// #310: a Round counts what it is to fetch from the lists, before a
    /// file moves: every document, settings file, Border and picture, the
    /// pictures' bytes too. A second Device's lists, arriving while the
    /// first Round runs, add to the total; nothing goes back. Documents are
    /// done once merged, so the sync lasts until the merge queue took them in.
    #[tokio::test]
    async fn the_sync_counts_what_rounds_fetch_and_a_later_device_adds_to_it() {
        let dir = tempfile::tempdir().unwrap();
        let (b, _rx) = start_at(
            &dir.path().join("b"),
            &dir.path().join("b-data"),
            &id(),
            "B",
        )
        .await;
        let (paul, anna) = (id(), id());
        let (paul_h, anna_h) = (old_holdings(&paul, "Paul"), old_holdings(&anna, "Anna"));
        let picture_bytes = |h: &Holdings| h.pictures[0].0.size;
        let bytes = picture_bytes(&paul_h) + picture_bytes(&anna_h);
        let first = StandIn::start(paul, paul_h.clone()).await;
        // Its Round takes a while: every answer comes late.
        first.behave(Behaviour::Late(Duration::from_millis(150)));
        let second = StandIn::start(anna, anna_h.clone()).await;
        let sampler = Sampler::start(&b);
        // Each: its documents, a Skin, a Border and a picture.
        let each = (OLD_DOCS + 3) as u64;
        first.pair_with(&b);
        assert!(
            until(Duration::from_secs(10), || b
                .status()
                .progress
                .is_some_and(|p| p.total == each))
            .await,
            "the first Round's lists were not counted: {:?}",
            b.status().progress
        );
        second.pair_with(&b);
        let (p_hex, a_hex) = (first.hex(), second.hex());
        assert!(
            until(Duration::from_secs(20), || ended_with(&b, &p_hex) > 0
                && ended_with(&b, &a_hex) > 0)
            .await,
            "the Rounds never ended"
        );
        // Over, but the documents wait for the merge queue.
        let left = b.status().progress.expect("documents still to merge");
        assert_eq!(left.total, 2 * each, "{left:?}");
        assert_eq!(
            left.done,
            2 * 3,
            "only the Skins, Borders and pictures: {left:?}"
        );
        assert_eq!((left.bytes_done, left.bytes_total), (bytes, bytes));
        let mut docs = arrivals(&paul_h);
        b.merged(&b.landed(), &docs, false);
        assert_eq!(b.status().progress.map(|p| p.done), Some(each + 3));
        docs = arrivals(&anna_h);
        b.merged(&b.landed(), &docs, false);
        assert_eq!(b.status().progress, None, "the sync is over");
        let seen = sampler.finish();
        assert!(
            seen.windows(2).all(|w| w[1].total >= w[0].total),
            "every change expected came, so the total never shrank: {seen:?}"
        );
        assert!(
            seen.iter().any(|p| p.total == each) && seen.iter().any(|p| p.total == 2 * each),
            "the total grew as the second Device's lists came: {seen:?}"
        );
        // Later Rounds fetch nothing, but send each stand-in what this
        // Device took from the other, which it forgets (it only answers):
        // what they send counts (#311), and that sync ends too.
        let sampler = Sampler::start(&b);
        b.sync_now();
        let (p_end, a_end) = (ended_with(&b, &p_hex), ended_with(&b, &a_hex));
        assert!(
            until(Duration::from_secs(10), || ended_with(&b, &p_hex) > p_end
                && ended_with(&b, &a_hex) > a_end
                && b.status().progress.is_none())
            .await,
            "the later sync never ended: {:?}",
            b.status().progress
        );
        let later = sampler.finish();
        assert!(
            later
                .iter()
                .all(|p| p.total <= 2 * each && p.bytes_total <= bytes),
            "only what one took from the other: {later:?}"
        );
        b.shutdown().await;
    }

    /// #310: two Devices on this version paired in one process, with the
    /// merge queue as the shell runs it: the joiner's counts never go back,
    /// and the sync ends, counts gone, once every document is merged.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_first_sync_counts_up_and_ends_once_merged() {
        let dir = tempfile::tempdir().unwrap();
        let (host, joiner, _) = host_and_joiner(dir.path(), 120).await;
        let sampler = Sampler::start(&joiner.node);
        let merged = |r: &Running| r.vault.lock().unwrap().list(None).map_or(0, |l| l.len());
        assert!(
            until(Duration::from_secs(30), || merged(&joiner) >= 120
                && joiner.node.status().progress.is_none())
            .await,
            "the sync never ended: {} merged, {:?}",
            merged(&joiner),
            joiner.node.status().progress
        );
        let seen = sampler.finish();
        let most = seen.iter().map(|p| p.total).max();
        assert!(
            most.is_some_and(|m| m >= 1),
            "the joiner's Round counted what it fetched: {seen:?}"
        );
        stop([host, joiner]).await;
    }

    /// #311: the Device that sends a first sync's files shows its progress
    /// too: what it sends counts from the joiner's lists and its own, each
    /// file once whichever Round carries it, done once the joiner answered
    /// for it. Nothing goes back, and the sync ends there, counts gone.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn the_device_sending_a_first_sync_counts_it_once_per_file() {
        let dir = tempfile::tempdir().unwrap();
        let (host, joiner, root_b) = host_and_joiner(dir.path(), 120).await;
        let sampler = Sampler::start(&host.node);
        let merged = |r: &Running| r.vault.lock().unwrap().list(None).map_or(0, |l| l.len());
        assert!(
            until(Duration::from_secs(30), || merged(&joiner) >= 120
                && host.node.status().progress.is_none()
                && joiner.node.status().progress.is_none())
            .await,
            "the sync never ended: {} merged, host {:?}, joiner {:?}",
            merged(&joiner),
            host.node.status().progress,
            joiner.node.status().progress
        );
        let seen = sampler.finish();
        // Every snapshot that crossed, either way, is now in both sync
        // folders; nothing else differs between two fresh Vaults.
        let sync = root_b.join(crate::vault::HIDDEN_DIR).join(SYNC_DIR);
        let crossed: usize = fs::read_dir(&sync)
            .unwrap()
            .flatten()
            .map(|d| fs::read_dir(d.path()).unwrap().count())
            .sum();
        assert!(crossed > 120, "{crossed}");
        let most = seen.iter().map(|p| p.total).max();
        assert_eq!(
            most,
            Some(crossed as u64),
            "each file counted once, sent or fetched: {seen:?}"
        );
        // Polled, the last counts before the sync ends may be missed.
        let most_done = seen.iter().map(|p| p.done).max().unwrap_or(0);
        assert!(
            most_done > crossed as u64 / 2,
            "what it sent was done once answered for: {seen:?}"
        );
        stop([host, joiner]).await;
    }

    /// #302: a slow transfer that still moves is not silence, even when it
    /// takes longer than the silence window.
    #[tokio::test]
    async fn a_slow_transfer_that_still_moves_stays_online() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("a");
        let (a, mut rx) = start_at(&root, &dir.path().join("a-data"), &id(), "A").await;
        a.set_silence(Duration::from_millis(300));
        let device = id();
        // 16 pieces, 100 ms apart: 1.6 s, five times the silence window.
        let doc: Vec<u8> = (0..TRICKLE * 16).map(|i| i as u8).collect();
        let holdings = Holdings {
            docs: vec![(
                Entry {
                    device: device.as_str().into(),
                    name: "BIG.loro".into(),
                    size: doc.len() as u64,
                    mtime_ms: config::now_ms(),
                },
                doc.clone(),
            )],
            ..Holdings::default()
        };
        let c = StandIn::start(device.clone(), holdings).await;
        c.behave(Behaviour::Trickle(Duration::from_millis(100)));
        c.pair_with(&a);
        let target = root
            .join(HIDDEN_DIR)
            .join(SYNC_DIR)
            .join(device.as_str())
            .join("BIG.loro");
        let mut seen = Vec::new();
        let arrived = until(Duration::from_secs(20), || {
            seen.extend(drain(&mut rx));
            fs::read(&target).ok().as_ref() == Some(&doc)
        })
        .await;
        assert!(arrived, "the slow file never arrived: {seen:?}");
        assert!(
            !seen.iter().any(|e| went_offline(e, &c.hex())),
            "a slow Device was counted offline: {seen:?}"
        );
        assert!(!seen.iter().any(is_error), "an error was shown: {seen:?}");
        a.shutdown().await;
    }

    /// #298 review: several uploads sharing a slow link wait their turn
    /// longer than the silence window, each with its bytes still on the
    /// way. While the connection still moves they are not silence.
    #[tokio::test]
    async fn uploads_waiting_on_a_slow_link_are_not_silence() {
        let dir = tempfile::tempdir().unwrap();
        // Each file takes about 2 s to be read, twice the silence window;
        // what is left of one once it is all sent (a stream's window,
        // 1.25 MB) takes 0.4 s.
        let (a, mut rx) = node_holding(dir.path(), 3, 6 * MIB).await;
        a.set_silence(Duration::from_secs(1));
        let c = StandIn::start(id(), Holdings::default()).await;
        c.behave(Behaviour::Throttle(Duration::from_millis(20)));
        c.pair_with(&a);
        let mut seen = Vec::new();
        let sent = until(Duration::from_secs(40), || {
            seen.extend(drain(&mut rx));
            c.files().len() >= 3 || seen.iter().any(|e| went_offline(e, &c.hex()))
        })
        .await;
        assert!(sent, "the uploads never ended: {:?}", c.files());
        assert!(
            !seen.iter().any(|e| went_offline(e, &c.hex())),
            "a slow link was counted offline: {:?}",
            c.files()
        );
        assert_eq!(c.files().len(), 3, "{:?}", c.files());
        assert!(!seen.iter().any(is_error), "an error was shown: {seen:?}");
        a.shutdown().await;
    }

    /// #302: every Device has its own Round. An edit reaches an online
    /// Device within 2 seconds while a third Device has stopped answering
    /// (at the real 30-second silence window, so its Rounds stay stuck).
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn an_edit_reaches_an_online_device_while_a_third_is_silent() {
        let dir = tempfile::tempdir().unwrap();
        let (root_a, root_b) = (dir.path().join("a"), dir.path().join("b"));
        let dev_a = id();
        let (a, _rx_a) = start_at(&root_a, &dir.path().join("a-data"), &dev_a, "A").await;
        let (b, _rx_b) = start_at(&root_b, &dir.path().join("b-data"), &id(), "B").await;
        pair(&a, &b);
        let c = StandIn::start(id(), Holdings::default()).await;
        c.behave(Behaviour::Silent);
        c.pair_with(&a);
        c.pair_with(&b);
        // Both A's and B's Rounds with the stand-in are stuck on it.
        let stuck = until(Duration::from_secs(10), || {
            c.asked().iter().filter(|r| **r == "Membership").count() >= 2
        })
        .await;
        assert!(stuck, "the stand-in was not asked by both: {:?}", c.asked());
        let (hex_a, hex_b) = (node_id_hex(&a.id()), node_id_hex(&b.id()));
        assert!(
            until(Duration::from_secs(5), || a
                .status()
                .connected
                .contains(&hex_b)
                && b.status().connected.contains(&hex_a))
            .await,
            "A and B never connected"
        );

        let snap = root_a.join(HIDDEN_DIR).join(SYNC_DIR).join(dev_a.as_str());
        fs::create_dir_all(&snap).unwrap();
        fs::write(snap.join("EDIT.loro"), b"an edit").unwrap();
        a.notify_changed();
        let target = root_b
            .join(HIDDEN_DIR)
            .join(SYNC_DIR)
            .join(dev_a.as_str())
            .join("EDIT.loro");
        assert!(
            until(Duration::from_secs(2), || fs::read(&target).ok().as_deref()
                == Some(b"an edit"))
            .await,
            "the edit did not reach B within 2 seconds"
        );
        a.shutdown().await;
        b.shutdown().await;
    }

    /// #302: a Device that goes offline partway through a Round. The Round
    /// stops without an error; once the Device is back the next one carries
    /// on from what had arrived, and nothing that arrived travels again.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_round_cut_partway_resumes_without_sending_again() {
        const FILES: usize = 1_000;
        let dir = tempfile::tempdir().unwrap();
        let (root_a, root_b) = (dir.path().join("a"), dir.path().join("b"));
        let (data_a, data_b) = (dir.path().join("a-data"), dir.path().join("b-data"));
        let (dev_a, dev_b) = (id(), id());
        let snap = root_a.join(HIDDEN_DIR).join(SYNC_DIR).join(dev_a.as_str());
        fs::create_dir_all(&snap).unwrap();
        let bytes = |i: usize| format!("snapshot {i} ").repeat(300).into_bytes();
        for i in 0..FILES {
            fs::write(snap.join(format!("DOC{i:04}.loro")), bytes(i)).unwrap();
        }
        let (a, mut rx_a) = start_at(&root_a, &data_a, &dev_a, "A").await;
        let (b, _rx_b) = start_at(&root_b, &data_b, &dev_b, "B").await;
        pair(&a, &b);

        let mirror = root_b.join(HIDDEN_DIR).join(SYNC_DIR).join(dev_a.as_str());
        let landed = || -> Vec<PathBuf> {
            fs::read_dir(&mirror)
                .map(|d| {
                    d.flatten()
                        .map(|e| e.path())
                        .filter(|p| p.extension().is_some_and(|x| x == "loro"))
                        .collect()
                })
                .unwrap_or_default()
        };
        assert!(
            until(Duration::from_secs(20), || landed().len() >= 50).await,
            "nothing arrived"
        );
        // B goes offline partway.
        b.shutdown().await;
        drop(b);
        let got = landed();
        assert!(
            got.len() < FILES,
            "the Round ended before the cut; nothing to resume"
        );
        // What arrived is kept. Mark it, same size and time, so a copy sent
        // again would show: it would overwrite the mark.
        for p in &got {
            let (len, time) = (fs::metadata(p).unwrap().len(), mtime_ms(p));
            fs::write(p, vec![b'#'; len as usize]).unwrap();
            Node::set_mtime(p, time);
        }
        tokio::time::sleep(Duration::from_millis(500)).await;

        // B is back, on the same Device: the Round resumes by itself.
        let (b, mut rx_b) = start_at(&root_b, &data_b, &dev_b, "B").await;
        assert!(
            until(Duration::from_secs(30), || landed().len() == FILES).await,
            "the Round did not resume: {} of {FILES}",
            landed().len()
        );
        // Settle, so a late copy would have landed too.
        a.notify_changed();
        b.notify_changed();
        tokio::time::sleep(Duration::from_secs(1)).await;
        for p in &got {
            assert!(
                fs::read(p).unwrap().iter().all(|c| *c == b'#'),
                "{} travelled again",
                p.display()
            );
        }
        for i in 0..FILES {
            let p = mirror.join(format!("DOC{i:04}.loro"));
            if !got.contains(&p) {
                assert_eq!(fs::read(&p).unwrap(), bytes(i), "{}", p.display());
            }
        }
        let errors: Vec<_> = drain(&mut rx_a)
            .into_iter()
            .chain(drain(&mut rx_b))
            .filter(is_error)
            .collect();
        assert!(errors.is_empty(), "an error was shown: {errors:?}");
        a.shutdown().await;
        b.shutdown().await;
    }
    // ------------------------------------------------ files in flight (#303)

    const MIB: usize = 1024 * 1024;

    /// `count` snapshots of `size` bytes each, from `device`, for a stand-in
    /// to hold.
    fn stand_in_docs(device: &DeviceId, count: usize, size: usize) -> Vec<(Entry, Vec<u8>)> {
        let now = config::now_ms();
        (0..count)
            .map(|i| {
                let bytes = vec![b'a' + (i % 26) as u8; size];
                let entry = Entry {
                    device: device.as_str().into(),
                    name: format!("DOC{i:03}.loro"),
                    size: size as u64,
                    mtime_ms: now,
                };
                (entry, bytes)
            })
            .collect()
    }

    /// A node whose own folder holds `count` snapshots of `size` bytes each.
    async fn node_holding(
        dir: &Path,
        count: usize,
        size: usize,
    ) -> (Arc<Node>, mpsc::Receiver<Event>) {
        let (root, device) = (dir.join("a"), id());
        let own = root.join(HIDDEN_DIR).join(SYNC_DIR).join(device.as_str());
        fs::create_dir_all(&own).unwrap();
        for i in 0..count {
            fs::write(own.join(format!("DOC{i:03}.loro")), vec![b'x'; size]).unwrap();
        }
        start_at(&root, &dir.join("a-data"), &device, "A").await
    }

    /// #303: with one Device, files are fetched 8 at a time, not one per
    /// request.
    #[tokio::test]
    async fn eight_files_are_fetched_at_a_time() {
        let dir = tempfile::tempdir().unwrap();
        let (a, mut rx) = start_at(
            &dir.path().join("a"),
            &dir.path().join("a-data"),
            &id(),
            "A",
        )
        .await;
        let device = id();
        let holdings = Holdings {
            docs: stand_in_docs(&device, 24, 1_000),
            ..Holdings::default()
        };
        let c = StandIn::start(device, holdings).await;
        c.behave(Behaviour::Late(Duration::from_millis(300)));
        c.pair_with(&a);
        assert!(
            until(Duration::from_secs(20), || c.files().len() >= 24).await,
            "the Round never fetched every file: {:?}",
            c.files()
        );
        assert_eq!(c.most_open(), 8, "8 files in flight at most, and 8 used");
        assert!(drain(&mut rx).iter().all(|e| !is_error(e)));
        a.shutdown().await;
    }

    /// #303: with one Device, files are sent 8 at a time, not one per
    /// request.
    #[tokio::test]
    async fn eight_files_are_sent_at_a_time() {
        let dir = tempfile::tempdir().unwrap();
        let (a, mut rx) = node_holding(dir.path(), 24, 1_000).await;
        let c = StandIn::start(id(), Holdings::default()).await;
        c.behave(Behaviour::Late(Duration::from_millis(300)));
        c.pair_with(&a);
        assert!(
            until(Duration::from_secs(20), || c.files().len() >= 24).await,
            "the Round never sent every file: {:?}",
            c.files()
        );
        assert_eq!(c.most_open(), 8, "8 files in flight at most, and 8 used");
        assert!(drain(&mut rx).iter().all(|e| !is_error(e)));
        a.shutdown().await;
    }

    /// #303: never more than 64 MB of file contents in flight while fetching:
    /// three 20 MB files fit, a fourth waits.
    #[tokio::test]
    async fn no_more_than_64_mb_is_fetched_at_a_time() {
        let dir = tempfile::tempdir().unwrap();
        let (a, mut rx) = start_at(
            &dir.path().join("a"),
            &dir.path().join("a-data"),
            &id(),
            "A",
        )
        .await;
        let device = id();
        let holdings = Holdings {
            docs: stand_in_docs(&device, 6, 20 * MIB),
            ..Holdings::default()
        };
        let c = StandIn::start(device, holdings).await;
        c.behave(Behaviour::Late(Duration::from_millis(500)));
        c.pair_with(&a);
        assert!(
            until(Duration::from_secs(30), || c.files().len() >= 6).await,
            "the Round never fetched every file: {:?}",
            c.files()
        );
        assert_eq!(c.most_open(), 3, "64 MB in flight at most, and used");
        assert!(drain(&mut rx).iter().all(|e| !is_error(e)));
        a.shutdown().await;
    }

    /// #303: never more than 64 MB of file contents in flight while sending.
    #[tokio::test]
    async fn no_more_than_64_mb_is_sent_at_a_time() {
        let dir = tempfile::tempdir().unwrap();
        let (a, mut rx) = node_holding(dir.path(), 6, 20 * MIB).await;
        let c = StandIn::start(id(), Holdings::default()).await;
        c.behave(Behaviour::Late(Duration::from_millis(500)));
        c.pair_with(&a);
        assert!(
            until(Duration::from_secs(30), || c.files().len() >= 6).await,
            "the Round never sent every file: {:?}",
            c.files()
        );
        assert_eq!(c.most_open(), 3, "64 MB in flight at most, and used");
        assert!(drain(&mut rx).iter().all(|e| !is_error(e)));
        a.shutdown().await;
    }

    /// Save `count` new snapshots of `size` bytes each, `EDIT0`…, in `a`'s
    /// own folder, and send them at once as the shell does after a save.
    fn save_edits(a: &Arc<Node>, root: &Path, count: usize, size: usize) -> Vec<String> {
        let own = root
            .join(HIDDEN_DIR)
            .join(SYNC_DIR)
            .join(a.me.device_id.as_str());
        let ids: Vec<String> = (0..count).map(|i| format!("EDIT{i}")).collect();
        for id in &ids {
            fs::write(own.join(format!("{id}.loro")), vec![b'e'; size]).unwrap();
        }
        a.send_now(&ids);
        ids
    }

    /// #298 review: edits sent at once share the Round's limit with that
    /// Device: never more than 8 files in flight together. And they go
    /// ahead of the Round's queued files: each arrives before the Round's
    /// last one.
    #[tokio::test]
    async fn edits_sent_at_once_stay_within_eight_files_and_go_first() {
        let dir = tempfile::tempdir().unwrap();
        let (a, mut rx) = node_holding(dir.path(), 48, 1_000).await;
        let c = StandIn::start(id(), Holdings::default()).await;
        c.behave(Behaviour::Late(Duration::from_millis(300)));
        c.pair_with(&a);
        assert!(
            until(Duration::from_secs(20), || c.most_open() >= 8).await,
            "the Round never filled its 8"
        );
        let edits = save_edits(&a, &dir.path().join("a"), 2, 1_000);
        assert!(
            until(Duration::from_secs(30), || c.files().len() >= 50).await,
            "not everything was sent: {:?}",
            c.files()
        );
        assert!(c.most_open() <= 8, "{} files in flight", c.most_open());
        let files = c.files();
        let last_doc = files.iter().rposition(|f| f.starts_with("DOC")).unwrap();
        for e in edits {
            let at = files.iter().position(|f| *f == format!("{e}.loro"));
            assert!(
                at.is_some_and(|at| at < last_doc),
                "{e} was not sent before the Round's last file: {files:?}"
            );
        }
        assert!(drain(&mut rx).iter().all(|e| !is_error(e)));
        a.shutdown().await;
    }

    /// #298 review: edits sent at once share the Round's limit with that
    /// Device: never more than 64 MB of file contents in flight together.
    #[tokio::test]
    async fn edits_sent_at_once_stay_within_64_mb() {
        let dir = tempfile::tempdir().unwrap();
        let (a, mut rx) = node_holding(dir.path(), 6, 20 * MIB).await;
        let c = StandIn::start(id(), Holdings::default()).await;
        // Long enough for a 20 MB edit to cross while the Round's are open.
        c.behave(Behaviour::Late(Duration::from_secs(3)));
        c.pair_with(&a);
        assert!(
            until(Duration::from_secs(20), || c.most_open() >= 3).await,
            "the Round never filled its 64 MB"
        );
        save_edits(&a, &dir.path().join("a"), 1, 20 * MIB);
        assert!(
            until(Duration::from_secs(30), || c.files().len() >= 7).await,
            "not everything was sent: {:?}",
            c.files()
        );
        assert!(
            c.most_bytes() <= MAX_FILE,
            "{} MB in flight",
            c.most_bytes() / MIB
        );
        assert!(drain(&mut rx).iter().all(|e| !is_error(e)));
        a.shutdown().await;
    }

    /// #303: a snapshot over 64 MB is left out, both ways, and everything
    /// else in the Round still syncs, without an error.
    #[tokio::test]
    async fn a_snapshot_over_64_mb_is_left_out_and_the_rest_syncs() {
        let dir = tempfile::tempdir().unwrap();
        let (a, mut rx) = node_holding(dir.path(), 4, 1_000).await;
        let own = dir.path().join("a").join(HIDDEN_DIR).join(SYNC_DIR);
        let own = fs::read_dir(&own).unwrap().next().unwrap().unwrap().path();
        let huge = MAX_FILE + 8192;
        fs::write(own.join("HUGE.loro"), vec![b'h'; huge]).unwrap();
        let device = id();
        let mut docs = stand_in_docs(&device, 4, 1_000);
        let mut big = stand_in_docs(&device, 1, huge).remove(0);
        big.0.name = "BIG.loro".into();
        docs.insert(0, big);
        let c = StandIn::start(
            device.clone(),
            Holdings {
                docs,
                ..Holdings::default()
            },
        )
        .await;
        c.pair_with(&a);
        let mirror = dir
            .path()
            .join("a")
            .join(HIDDEN_DIR)
            .join(SYNC_DIR)
            .join(device.as_str());
        let fetched = || (0..4).all(|i| mirror.join(format!("DOC{i:03}.loro")).exists());
        let sent = || (0..4).all(|i| c.files().contains(&format!("DOC{i:03}.loro")));
        assert!(
            until(Duration::from_secs(20), || fetched() && sent()).await,
            "the rest did not sync: {:?}",
            c.files()
        );
        // Another Round, to see that one is not held up either.
        a.notify_changed();
        tokio::time::sleep(Duration::from_secs(1)).await;
        let files = c.files();
        assert!(
            !files.contains(&"BIG.loro".to_string()),
            "fetched: {files:?}"
        );
        assert!(!files.contains(&"HUGE.loro".to_string()), "sent: {files:?}");
        assert!(!mirror.join("BIG.loro").exists());
        let errors: Vec<_> = drain(&mut rx).into_iter().filter(is_error).collect();
        assert!(errors.is_empty(), "an error was shown: {errors:?}");
        a.shutdown().await;
    }

    /// #303: two Devices delivering the same snapshot file at the same moment
    /// leave one whole, correct file, and no temporary file behind. Each
    /// delivery is written on a thread of its own, as two Devices' requests
    /// are served in the app, and both start together.
    #[tokio::test]
    async fn two_devices_delivering_one_snapshot_at_once_leave_one_whole_file() {
        let dir = tempfile::tempdir().unwrap();
        let (a, _rx) = start_at(
            &dir.path().join("a"),
            &dir.path().join("a-data"),
            &id(),
            "A",
        )
        .await;
        let device = id();
        let folder = dir
            .path()
            .join("a")
            .join(HIDDEN_DIR)
            .join(SYNC_DIR)
            .join(device.as_str());
        let path = folder.join("DOC.loro");
        let size = 8 * MIB;
        for turn in 0..40u8 {
            let entry = Entry {
                device: device.as_str().into(),
                name: "DOC.loro".into(),
                size: 0,
                mtime_ms: config::now_ms() + i64::from(turn),
            };
            // Two versions of the file, the second half as long: bytes of
            // one left in the other would show.
            let copies: Vec<Vec<u8>> = (0..2u8)
                .map(|s| vec![turn * 2 + s + 1; size >> s])
                .collect();
            let together = std::sync::Barrier::new(2);
            let landed: Vec<bool> = std::thread::scope(|s| {
                let writers: Vec<_> = copies
                    .iter()
                    .map(|bytes| {
                        let (a, entry, together) = (&a, &entry, &together);
                        s.spawn(move || {
                            together.wait();
                            a.write_file(entry, bytes) == Landing::Landed
                        })
                    })
                    .collect();
                writers.into_iter().map(|w| w.join().unwrap()).collect()
            });
            // Correct: the bytes of a delivery that says it landed.
            let got = fs::read(&path).unwrap();
            let whole = copies.iter().zip(&landed).any(|(c, l)| *l && *c == got);
            assert!(
                whole,
                "turn {turn}: {} bytes, not those of a delivery that landed ({landed:?})",
                got.len()
            );
            let left: Vec<_> = fs::read_dir(&folder)
                .unwrap()
                .flatten()
                .map(|e| e.file_name().to_string_lossy().to_string())
                .filter(|n| n != "DOC.loro")
                .collect();
            assert!(left.is_empty(), "turn {turn}: left behind {left:?}");
        }
        a.shutdown().await;
    }

    /// #298 review: the 64 MB limit does not trust the size a paired Device
    /// lists. A reply larger than the size its file was let in with is
    /// refused and that file skipped; the rest of the Round still syncs.
    #[tokio::test]
    async fn a_reply_larger_than_its_listed_size_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("a");
        let (a, mut rx) = start_at(&root, &dir.path().join("a-data"), &id(), "A").await;
        let device = id();
        let mut docs = stand_in_docs(&device, 2, 10_000);
        docs[0].0.size = 0;
        let c = StandIn::start(
            device.clone(),
            Holdings {
                docs,
                ..Holdings::default()
            },
        )
        .await;
        c.pair_with(&a);
        let mirror = root.join(HIDDEN_DIR).join(SYNC_DIR).join(device.as_str());
        assert!(
            until(Duration::from_secs(20), || mirror
                .join("DOC001.loro")
                .exists())
            .await,
            "the rest did not sync"
        );
        assert!(
            until(Duration::from_secs(5), || c
                .files()
                .contains(&"DOC000.loro".to_string()))
            .await,
            "the lying file was never asked for"
        );
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert!(
            !mirror.join("DOC000.loro").exists(),
            "a larger reply was taken"
        );
        assert!(drain(&mut rx).iter().all(|e| !is_error(e)));
        a.shutdown().await;
    }

    /// #298 review: a snapshot that could not be written (a folder in its
    /// way) has not been answered for: a later Round on the same connection
    /// fetches it again, and it lands.
    #[tokio::test]
    async fn a_file_that_failed_to_save_is_fetched_again_on_the_same_connection() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("a");
        let (a, mut rx) = start_at(&root, &dir.path().join("a-data"), &id(), "A").await;
        let device = id();
        let docs = stand_in_docs(&device, 1, 100);
        let (name, bytes) = (docs[0].0.name.clone(), docs[0].1.clone());
        let target = root
            .join(HIDDEN_DIR)
            .join(SYNC_DIR)
            .join(device.as_str())
            .join(&name);
        fs::create_dir_all(&target).unwrap();
        let c = StandIn::start(
            device,
            Holdings {
                docs,
                ..Holdings::default()
            },
        )
        .await;
        c.pair_with(&a);
        assert!(
            until(Duration::from_secs(20), || c.files().contains(&name)).await,
            "the first Round never fetched it"
        );
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert!(target.is_dir(), "the folder in the way went");
        fs::remove_dir(&target).unwrap();
        a.notify_changed();
        assert!(
            until(Duration::from_secs(20), || fs::read(&target).ok()
                == Some(bytes.clone()))
            .await,
            "never fetched again: {:?}",
            c.files()
        );
        assert_eq!(a.status().connected, [c.hex()], "on the same connection");
        assert!(drain(&mut rx).iter().all(|e| !is_error(e)));
        a.shutdown().await;
    }

    /// #298 review: a settings file that could not be written (a folder in
    /// its way) has not been answered for: a later Round on the same
    /// connection fetches it again, and it lands.
    #[tokio::test]
    async fn a_settings_file_that_failed_to_save_is_fetched_again_on_the_same_connection() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("a");
        let (a, mut rx) = start_at(&root, &dir.path().join("a-data"), &id(), "A").await;
        let (name, skin) = (skin_name("C"), skin_of("C", config::now_ms()));
        let target = root.join(HIDDEN_DIR).join(&name);
        fs::create_dir_all(&target).unwrap();
        let c = StandIn::start(
            id(),
            Holdings {
                configs: vec![(
                    ConfigEntry {
                        name: name.clone(),
                        stamp: config::stamp_of(&skin).unwrap(),
                        size: skin.len() as u64,
                    },
                    skin.clone(),
                )],
                ..Holdings::default()
            },
        )
        .await;
        c.pair_with(&a);
        assert!(
            until(Duration::from_secs(20), || c.asked().contains(&"GetConfig")).await,
            "the first Round never fetched it"
        );
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert!(target.is_dir(), "the folder in the way went");
        fs::remove_dir(&target).unwrap();
        a.notify_changed();
        assert!(
            until(Duration::from_secs(20), || fs::read(&target).ok()
                == Some(skin.clone()))
            .await,
            "never fetched again: {:?}",
            c.asked()
        );
        assert_eq!(a.status().connected, [c.hex()], "on the same connection");
        assert!(drain(&mut rx).iter().all(|e| !is_error(e)));
        a.shutdown().await;
    }

    /// #298 review: a Border that could not be written (a folder in its
    /// way) has not been answered for: a later Round on the same connection
    /// fetches it again, and it lands.
    #[tokio::test]
    async fn a_border_that_failed_to_save_is_fetched_again_on_the_same_connection() {
        let dir = tempfile::tempdir().unwrap();
        let (root, data) = (dir.path().join("a"), dir.path().join("a-data"));
        let (name, border) = (border_name("C"), border_of(config::now_ms()));
        let target = root.join(&name);
        fs::create_dir_all(&target).unwrap();
        // A region here names it, so Pairing may write it.
        crate::border::set_named(&data.join("local"), [name.clone()]).unwrap();
        let (a, mut rx) = start_at(&root, &data, &id(), "A").await;
        let c = StandIn::start(
            id(),
            Holdings {
                borders: vec![(
                    BorderEntry {
                        name: name.clone(),
                        stamp: config::now_ms(),
                        size: border.len() as u64,
                        deleted: false,
                    },
                    border.clone(),
                )],
                ..Holdings::default()
            },
        )
        .await;
        c.pair_with(&a);
        assert!(
            until(Duration::from_secs(20), || c.asked().contains(&"GetBorder")).await,
            "the first Round never fetched it"
        );
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert!(target.is_dir(), "the folder in the way went");
        fs::remove_dir(&target).unwrap();
        a.notify_changed();
        assert!(
            until(Duration::from_secs(20), || fs::read(&target).ok()
                == Some(border.clone()))
            .await,
            "never fetched again: {:?}",
            c.asked()
        );
        assert_eq!(a.status().connected, [c.hex()], "on the same connection");
        assert!(drain(&mut rx).iter().all(|e| !is_error(e)));
        a.shutdown().await;
    }

    /// #298 review: a half-written file left by a crash is deleted when the
    /// node starts; the snapshots beside it stay.
    #[tokio::test]
    async fn half_written_files_left_by_a_crash_are_deleted_on_start() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("a");
        let folder = root.join(HIDDEN_DIR).join(SYNC_DIR).join(id().as_str());
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join("DOC.loro"), b"whole").unwrap();
        fs::write(folder.join("DOC.loro.4242-7.part"), b"half").unwrap();
        fs::write(folder.join("device.json.4242-8.part"), b"half").unwrap();
        // As versions up to v0.0.30 named them.
        fs::write(folder.join("DOC.loro.part"), b"half").unwrap();
        fs::write(folder.join("device.json.part"), b"half").unwrap();
        // Not Pairing's: another `.part` file, and one in a folder that is
        // no Device's or is only a link to one elsewhere.
        fs::write(folder.join("film.mkv.part"), b"theirs").unwrap();
        let other = root.join(HIDDEN_DIR).join(SYNC_DIR).join("not a device");
        let elsewhere = dir.path().join("elsewhere");
        for d in [&other, &elsewhere] {
            fs::create_dir_all(d).unwrap();
            fs::write(d.join("DOC.loro.4242-9.part"), b"theirs").unwrap();
        }
        #[cfg(unix)]
        std::os::unix::fs::symlink(
            &elsewhere,
            root.join(HIDDEN_DIR).join(SYNC_DIR).join(id().as_str()),
        )
        .unwrap();
        let (a, _rx) = start_at(&root, &dir.path().join("a-data"), &id(), "A").await;
        let mut left: Vec<String> = fs::read_dir(&folder)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().to_string())
            .collect();
        left.sort();
        assert_eq!(left, ["DOC.loro", "film.mkv.part"]);
        assert!(other.join("DOC.loro.4242-9.part").exists());
        assert!(elsewhere.join("DOC.loro.4242-9.part").exists());
        a.shutdown().await;
    }

    /// #298 review: settings files and Borders a crash left half-written
    /// are deleted when the node starts too; every other file stays, other
    /// `.part` files among them.
    #[tokio::test]
    async fn half_written_settings_and_borders_are_deleted_on_start() {
        let dir = tempfile::tempdir().unwrap();
        let (root, data) = (dir.path().join("a"), dir.path().join("a-data"));
        let hidden = root.join(HIDDEN_DIR);
        let places = root.join("Places");
        for d in [hidden.join("skins"), places.clone()] {
            fs::create_dir_all(d).unwrap();
        }
        crate::border::set_named(&data.join("local"), ["Places/Judah.geojson".to_string()])
            .unwrap();
        let gone = [
            hidden.join("appearance.json.4242-1.part"),
            hidden.join("skins/sepia.json.4242-2.part"),
            places.join("Judah.geojson.4242-3.part"),
        ];
        let kept = [
            hidden.join("appearance.json"),
            hidden.join("appearance.json.part"),
            hidden.join("vault.json.4242-4.part"),
            hidden.join("skins/sepia.json"),
            hidden.join("skins/notes.txt.4242-5.part"),
            places.join("Judah.geojson"),
            places.join("Moab.geojson.4242-6.part"),
            places.join("draft.part"),
        ];
        for f in gone.iter().chain(&kept) {
            fs::write(f, b"{}").unwrap();
        }
        let (a, _rx) = start_at(&root, &data, &id(), "A").await;
        for f in &gone {
            assert!(!f.exists(), "{} stayed", f.display());
        }
        for f in &kept {
            assert!(f.exists(), "{} went", f.display());
        }
        a.shutdown().await;
    }

    // ------------------------------------------------ offered once (#304)

    /// #304 with #306: a saved edit sent at once has been answered for, so
    /// the Round that the same save wakes does not send it again.
    #[tokio::test]
    async fn an_edit_sent_at_once_is_not_sent_again_by_the_round() {
        let dir = tempfile::tempdir().unwrap();
        let (a, mut rx) = node_holding(dir.path(), 1, 100).await;
        let c = StandIn::start(id(), Holdings::default()).await;
        c.pair_with(&a);
        assert!(
            until(Duration::from_secs(20), || !c.files().is_empty()).await,
            "the first Round never sent the file"
        );
        let rounds = || {
            c.asked()
                .iter()
                .filter(|n| **n == "AttachmentManifest")
                .count()
        };
        tokio::time::sleep(Duration::from_millis(300)).await;
        let before = rounds();
        // The edit: new bytes, a later time.
        let own = dir
            .path()
            .join("a")
            .join(HIDDEN_DIR)
            .join(SYNC_DIR)
            .join(a.me.device_id.as_str());
        std::thread::sleep(Duration::from_millis(20));
        fs::write(own.join("DOC000.loro"), vec![b'y'; 120]).unwrap();
        a.send_now(&["DOC000".to_string()]);
        assert!(
            until(Duration::from_secs(20), || rounds() > before).await,
            "the save woke no Round"
        );
        tokio::time::sleep(Duration::from_millis(500)).await;
        assert_eq!(
            c.files(),
            ["DOC000.loro", "DOC000.loro"],
            "the edit was sent once"
        );
        assert!(drain(&mut rx).iter().all(|e| !is_error(e)));
        a.shutdown().await;
    }

    /// #298 review: saves that each sent the edit at once while it waited
    /// for room upload it once: the bytes are read after room is given,
    /// with their time, and a version already on its way or answered for
    /// is not sent again.
    #[tokio::test]
    async fn edits_that_waited_for_room_upload_one_snapshot_once() {
        let dir = tempfile::tempdir().unwrap();
        let (a, mut rx) = node_holding(dir.path(), 1, 100).await;
        let c = StandIn::start(id(), Holdings::default()).await;
        c.pair_with(&a);
        assert!(
            until(Duration::from_secs(20), || !c.files().is_empty()).await,
            "the first Round never sent the file"
        );
        tokio::time::sleep(Duration::from_millis(300)).await;
        // Every room taken, as by the Round's files on their way.
        let limit = a.in_flight(c.endpoint.id().as_bytes());
        let mut rooms = Vec::new();
        for _ in 0..IN_FLIGHT_FILES {
            rooms.push(limit.admit(1).await.unwrap());
        }
        let own = dir
            .path()
            .join("a")
            .join(HIDDEN_DIR)
            .join(SYNC_DIR)
            .join(a.me.device_id.as_str());
        // Three saves, each sending the edit at once (no Round woken).
        for (i, byte) in b"pqr".iter().copied().enumerate() {
            std::thread::sleep(Duration::from_millis(20));
            fs::write(own.join("DOC000.loro"), vec![byte; 120 + i]).unwrap();
            tokio::spawn(a.clone().send_snapshots(vec!["DOC000".to_string()]));
        }
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert_eq!(c.files(), ["DOC000.loro"], "sent before room was given");
        drop(rooms);
        assert!(
            until(Duration::from_secs(20), || c.files().len() > 1).await,
            "the edit never went"
        );
        tokio::time::sleep(Duration::from_millis(500)).await;
        assert_eq!(
            c.files(),
            ["DOC000.loro", "DOC000.loro"],
            "the edit was sent once"
        );
        assert!(drain(&mut rx).iter().all(|e| !is_error(e)));
        a.shutdown().await;
    }

    /// #298 review: a Round woken by a save does not send the edit that is
    /// still on its way, sent at once.
    #[tokio::test]
    async fn a_round_woken_by_a_save_leaves_the_edit_still_on_its_way() {
        let dir = tempfile::tempdir().unwrap();
        let (a, mut rx) = node_holding(dir.path(), 1, 100).await;
        let c = StandIn::start(id(), Holdings::default()).await;
        c.pair_with(&a);
        assert!(
            until(Duration::from_secs(20), || !c.files().is_empty()).await,
            "the first Round never sent the file"
        );
        let rounds = || {
            c.asked()
                .iter()
                .filter(|n| **n == "AttachmentManifest")
                .count()
        };
        tokio::time::sleep(Duration::from_millis(300)).await;
        let before = rounds();
        // The edit is answered for only after the Round it wakes is over.
        c.behave(Behaviour::LatePuts(Duration::from_millis(1_500)));
        let own = dir
            .path()
            .join("a")
            .join(HIDDEN_DIR)
            .join(SYNC_DIR)
            .join(a.me.device_id.as_str());
        std::thread::sleep(Duration::from_millis(20));
        fs::write(own.join("DOC000.loro"), vec![b'y'; 120]).unwrap();
        a.send_now(&["DOC000".to_string()]);
        assert!(
            until(Duration::from_secs(20), || rounds() > before).await,
            "the save woke no Round"
        );
        tokio::time::sleep(Duration::from_millis(2_000)).await;
        assert_eq!(
            c.files(),
            ["DOC000.loro", "DOC000.loro"],
            "the edit was sent once"
        );
        assert!(drain(&mut rx).iter().all(|e| !is_error(e)));
        a.shutdown().await;
    }

    /// #304: a file version the other Device has answered for is not
    /// offered again on the same connection. The stand-in's clock runs two
    /// days ahead, so the copies fetched from it are stamped a day back
    /// from theirs and look older here every Round; and it keeps listing
    /// none of what it was sent. A second Round carries nothing.
    #[tokio::test]
    async fn a_device_whose_clock_runs_ahead_is_offered_each_file_once() {
        let dir = tempfile::tempdir().unwrap();
        let (a, mut rx) = node_holding(dir.path(), 3, 100).await;
        let device = id();
        let ahead = config::now_ms() + 2 * config::MAX_SKEW_MS;
        let docs = stand_in_docs(&device, 3, 100)
            .into_iter()
            .map(|(e, b)| {
                let e = Entry {
                    mtime_ms: ahead,
                    ..e
                };
                (e, b)
            })
            .collect();
        let c = StandIn::start(
            device,
            Holdings {
                docs,
                ..Holdings::default()
            },
        )
        .await;
        c.pair_with(&a);
        let rounds = || {
            c.asked()
                .iter()
                .filter(|n| **n == "AttachmentManifest")
                .count()
        };
        assert!(
            until(Duration::from_secs(20), || c.files().len() >= 6).await,
            "the first Round never moved every file: {:?}",
            c.files()
        );
        // Settle: the first Round's files are all answered for.
        tokio::time::sleep(Duration::from_millis(300)).await;
        let first = c.files().len();
        assert_eq!(first, 6, "3 fetched and 3 sent: {:?}", c.files());
        let before = rounds();
        a.notify_changed();
        assert!(
            until(Duration::from_secs(20), || rounds() > before).await,
            "no second Round"
        );
        tokio::time::sleep(Duration::from_millis(500)).await;
        assert_eq!(
            c.files()[first..],
            [] as [String; 0],
            "the second Round carried files again"
        );
        assert!(drain(&mut rx).iter().all(|e| !is_error(e)));
        a.shutdown().await;
    }

    // ------------------------------------- one version at a time (#298)

    /// A document as this app publishes it, saved `saves` times: one
    /// snapshot per save, each holding everything the one before did, and
    /// each with its text.
    fn saved(saves: usize) -> Vec<Vec<u8>> {
        let doc = loro::LoroDoc::new();
        doc.set_peer_id(7).unwrap();
        doc.set_record_timestamp(true);
        doc.set_change_merge_interval(-1);
        (0..saves)
            .map(|i| {
                let body = doc.get_text("body");
                body.insert(body.len_unicode(), &format!("save {i}. "))
                    .unwrap();
                doc.commit();
                doc.export(loro::ExportMode::Snapshot).unwrap()
            })
            .collect()
    }

    /// The text of the snapshot `bytes`.
    fn text_in(bytes: &[u8]) -> String {
        let doc = loro::LoroDoc::new();
        doc.import(bytes).unwrap();
        doc.get_text("body").to_string()
    }

    /// A snapshot of `saves` changes by one Device, a second apart from
    /// `from` (Unix seconds).
    fn saved_from(saves: usize, from: i64) -> Vec<u8> {
        let doc = loro::LoroDoc::new();
        doc.set_peer_id(7).unwrap();
        doc.set_change_merge_interval(-1);
        for i in 0..saves {
            doc.set_next_commit_timestamp(from + i as i64);
            doc.get_text("body").insert(0, "word ").unwrap();
            doc.commit();
        }
        doc.export(loro::ExportMode::Snapshot).unwrap()
    }

    /// #298 review F43: which of two snapshots is older. One whose changes
    /// are all here is, unless it ends later: a Device that lost its own copy
    /// counts from the start again.
    #[test]
    fn a_snapshot_is_older_when_its_changes_are_all_here_and_it_ends_no_later() {
        let now = config::now_ms() / 1000;
        let long = saved_from(20, now - 5_000);
        assert!(supersedes(&long, &saved_from(3, now - 5_000)));
        assert!(!supersedes(&saved_from(3, now - 5_000), &long));
        assert!(!supersedes(&long, &long), "the same is not older");
        let again = saved_from(3, now);
        assert!(!supersedes(&long, &again), "counted from the start again");
        // #298 review F35: made under a clock a year ahead, since set right.
        let year = 365 * 24 * 60 * 60;
        let ahead = saved_from(20, now + year);
        assert!(!supersedes(&ahead, &again), "refused for a year");
        // While that clock still runs ahead, an older one is still older.
        assert!(supersedes(&ahead, &saved_from(3, now + year)));
    }

    /// #298 review F35: a damaged copy here, which no Device can open, does
    /// not keep a good one out, though it says it holds more changes. A good
    /// one here still refuses a damaged older one.
    #[test]
    fn a_damaged_snapshot_supersedes_nothing() {
        let versions = saved(8);
        let damage = |bytes: &[u8]| {
            let mut bytes = bytes.to_vec();
            let at = bytes.len() - 12;
            bytes[at] ^= 0xff;
            assert!(loro::LoroDoc::new().import(&bytes).is_err());
            bytes
        };
        assert!(supersedes(&versions[7], &versions[2]));
        assert!(!supersedes(&damage(&versions[7]), &versions[2]));
        assert!(supersedes(&versions[7], &damage(&versions[2])));
    }

    /// `node`'s own published snapshot `name`.
    fn own_file(root: &Path, node: &Node, name: &str) -> PathBuf {
        root.join(HIDDEN_DIR)
            .join(SYNC_DIR)
            .join(node.me.device_id.as_str())
            .join(name)
    }

    /// Ask `node` for one thing, as the member at the other end of `conn`.
    async fn ask_as_peer(conn: &Connection, req: Request) -> Response {
        old_request(conn, &req).await.unwrap()
    }

    /// The regression of #298: saves less than a second apart while the
    /// network is gone left several versions of one document on the way at
    /// once, which land in any order when it is back. Only one version of a
    /// document is on its way to a Device at a time, the saves made
    /// meanwhile go as one, and the last save always arrives.
    #[tokio::test]
    async fn one_version_of_a_document_is_on_its_way_at_a_time_and_the_last_arrives() {
        let dir = tempfile::tempdir().unwrap();
        let (a, mut rx) = node_holding(dir.path(), 1, 100).await;
        let c = StandIn::old(id(), Holdings::default()).await;
        c.pair_with(&a);
        assert!(until(Duration::from_secs(20), || !c.files().is_empty()).await);
        tokio::time::sleep(Duration::from_millis(300)).await;
        let before = c.files().len();
        c.behave(Behaviour::LatePuts(Duration::from_millis(1_000)));
        let own = own_file(&dir.path().join("a"), &a, "DOC000.loro");
        let versions = saved(8);
        for bytes in &versions {
            fs::write(&own, bytes).unwrap();
            a.send_now(&["DOC000".to_string()]);
            tokio::time::sleep(Duration::from_millis(60)).await;
        }
        let held = || {
            let h = c.holdings();
            let doc = h.docs.iter().find(|(e, _)| e.name == "DOC000.loro");
            doc.map(|(_, b)| b.clone())
        };
        assert!(
            until(Duration::from_secs(10), || held().as_ref()
                == versions.last())
            .await,
            "the last save never arrived"
        );
        tokio::time::sleep(Duration::from_millis(1_500)).await;
        assert_eq!(
            held().as_ref(),
            versions.last(),
            "an older save landed on it"
        );
        assert_eq!(
            c.most_puts_of_one(),
            1,
            "two versions of one document were on their way at once"
        );
        let sent = c.files().len() - before;
        assert!(sent <= 3, "{sent} files for 8 saves made while one was out");
        assert!(drain(&mut rx).iter().all(|e| !is_error(e)));
        a.shutdown().await;
    }

    /// Deliver every version of a document to a node, the last one first,
    /// as streams that were held up together may: the last one stays, and
    /// the older ones refused are not taken as answered for.
    #[tokio::test]
    async fn an_older_version_landing_late_is_refused_whatever_its_time() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("a");
        let (a, _rx) = start_at(&root, &dir.path().join("a-data"), &id(), "A").await;
        let device = id();
        let c = StandIn::start(device.clone(), Holdings::default()).await;
        c.pair_with(&a);
        let conn = c.endpoint.connect(a.addr(), ALPN).await.unwrap();
        let versions = saved(3);
        let now = config::now_ms();
        let path = root
            .join(HIDDEN_DIR)
            .join(SYNC_DIR)
            .join(device.as_str())
            .join("DOC.loro");
        // The last save, then the ones before it: one with an earlier time,
        // as a save has, one with a later time, as v0.0.29 can leave it.
        let mut older = Vec::new();
        for (i, at) in [(2, now), (0, now - 700), (1, now + 700)] {
            let entry = Entry {
                device: device.as_str().into(),
                name: "DOC.loro".into(),
                size: versions[i].len() as u64,
                mtime_ms: at,
            };
            if i != 2 {
                older.push(entry.clone());
            }
            let bytes = versions[i].clone();
            ask_as_peer(&conn, Request::PutFile { entry, bytes }).await;
            assert_eq!(
                text_in(&fs::read(&path).unwrap()),
                "save 0. save 1. save 2. ",
                "version {i} replaced a newer one"
            );
            assert_eq!(mtime_ms(&path), now, "the kept file's time moved");
        }
        for e in &older {
            assert!(
                !a.answered_for(c.endpoint.id().as_bytes(), e),
                "a refused version was taken as answered for"
            );
        }
        // One edited further still lands, though its time is behind: a
        // clock set back does not hold an edit up.
        let last = saved(4).pop().unwrap();
        let entry = Entry {
            device: device.as_str().into(),
            name: "DOC.loro".into(),
            size: last.len() as u64,
            mtime_ms: now - 60_000,
        };
        ask_as_peer(
            &conn,
            Request::PutFile {
                entry,
                bytes: last.clone(),
            },
        )
        .await;
        assert_eq!(fs::read(&path).unwrap(), last);
        a.shutdown().await;
    }

    /// A Device that holds an older version under a later time (v0.0.29
    /// can leave that) is asked for it once, keeps this one's from being
    /// replaced, and is sent the newer one.
    #[tokio::test]
    async fn a_device_holding_an_older_version_under_a_later_time_is_sent_the_newer() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("a");
        let third = id();
        let folder = root.join(HIDDEN_DIR).join(SYNC_DIR).join(third.as_str());
        fs::create_dir_all(&folder).unwrap();
        let versions = saved(3);
        fs::write(folder.join("DOC.loro"), &versions[2]).unwrap();
        let (a, mut rx) = start_at(&root, &dir.path().join("a-data"), &id(), "A").await;
        let entry = Entry {
            device: third.as_str().into(),
            name: "DOC.loro".into(),
            size: versions[0].len() as u64,
            mtime_ms: config::now_ms() + 60_000,
        };
        let c = StandIn::old(
            id(),
            Holdings {
                docs: vec![(entry, versions[0].clone())],
                ..Holdings::default()
            },
        )
        .await;
        c.pair_with(&a);
        let healed = until(Duration::from_secs(20), || {
            a.notify_changed();
            c.holdings().docs.iter().any(|(_, b)| *b == versions[2])
        })
        .await;
        assert!(healed, "the other Device kept the older version");
        // Again, once it has answered for the newer one: another older
        // version lands there over it.
        let entry = Entry {
            device: third.as_str().into(),
            name: "DOC.loro".into(),
            size: versions[1].len() as u64,
            mtime_ms: config::now_ms() + 90_000,
        };
        c.holdings().docs = vec![(entry, versions[1].clone())];
        let healed = until(Duration::from_secs(20), || {
            a.notify_changed();
            c.holdings().docs.iter().any(|(_, b)| *b == versions[2])
        })
        .await;
        assert!(
            healed,
            "the other Device kept the older version it was left"
        );
        assert_eq!(fs::read(folder.join("DOC.loro")).unwrap(), versions[2]);
        let files = c.files().len();
        a.notify_changed();
        tokio::time::sleep(Duration::from_millis(1_500)).await;
        assert_eq!(c.files().len(), files, "still busy with it");
        assert!(drain(&mut rx).iter().all(|e| !is_error(e)));
        a.shutdown().await;
    }

    /// #299 on #298's delivery rules: the other Device's lists show it lacks
    /// a version, and saves made while that one is on its way wait and go as
    /// one. The sync lasts until the last save was answered for, and is then
    /// over: the versions it replaced do not hold the count below the end.
    #[tokio::test]
    async fn a_version_replaced_while_it_waited_does_not_hold_the_sync() {
        let dir = tempfile::tempdir().unwrap();
        let (a, _rx) = node_holding(dir.path(), 1, 100).await;
        let c = StandIn::start(id(), Holdings::default()).await;
        c.pair_with(&a);
        let quiet = || !c.files().is_empty() && a.status().progress.is_none();
        assert!(until(Duration::from_secs(20), quiet).await);
        tokio::time::sleep(Duration::from_millis(300)).await;
        let peer = *c.endpoint.id().as_bytes();
        let conn = c.endpoint.connect(a.addr(), ALPN).await.unwrap();
        tokio::spawn(serve_streams(
            c.endpoint.clone(),
            conn.clone(),
            c.shared.clone(),
        ));
        tokio::time::sleep(Duration::from_millis(300)).await;
        c.behave(Behaviour::LatePuts(Duration::from_millis(500)));
        let own = own_file(&dir.path().join("a"), &a, "DOC000.loro");
        let versions = saved(4);
        let save = |i: usize| {
            fs::write(&own, &versions[i]).unwrap();
            Entry {
                device: a.me.device_id.as_str().into(),
                name: "DOC000.loro".into(),
                size: versions[i].len() as u64,
                mtime_ms: mtime_ms(&own),
            }
        };
        let send = || {
            let node = a.clone();
            tokio::spawn(async move { node.send_one(&peer, "DOC000.loro").await })
        };
        save(0);
        let first = send();
        tokio::time::sleep(Duration::from_millis(100)).await;
        // It waits for the first, and its Round lists it meanwhile.
        save(1);
        let edit = send();
        ask_as_peer(&conn, Request::Manifest(Vec::new())).await;
        ask_as_peer(&conn, Request::ConfigManifest(Vec::new())).await;
        ask_as_peer(&conn, Request::AttachmentManifest(Vec::new())).await;
        ask_as_peer(&conn, Request::BorderManifest(Vec::new())).await;
        save(2);
        let last = save(3);
        assert_eq!(first.await.unwrap(), Ok(true));
        let mut early = false;
        let over = until(Duration::from_secs(5), || {
            let over = a.status().progress.is_none();
            early |= over && !a.answered_for(&peer, &last);
            over
        });
        assert!(over.await, "stuck at {:?}", a.status().progress);
        assert!(!early, "over before the last save was answered for");
        assert_eq!(edit.await.unwrap(), Ok(true));
        a.shutdown().await;
    }

    /// A node that holds a third Device's document, a stand-in it sent it to,
    /// the connection in use between them, and the older version of that
    /// document for the stand-in to deliver late.
    async fn node_and_an_older_version(
        dir: &Path,
    ) -> (
        Arc<Node>,
        StandIn,
        Connection,
        Request,
        mpsc::Receiver<Event>,
    ) {
        let (root, third) = (dir.join("a"), id());
        let folder = root.join(HIDDEN_DIR).join(SYNC_DIR).join(third.as_str());
        fs::create_dir_all(&folder).unwrap();
        let versions = saved(3);
        fs::write(folder.join("DOC.loro"), &versions[2]).unwrap();
        let (a, rx) = start_at(&root, &dir.join("a-data"), &id(), "A").await;
        let c = StandIn::start(id(), Holdings::default()).await;
        c.pair_with(&a);
        let quiet = || !c.files().is_empty() && a.status().progress.is_none();
        assert!(until(Duration::from_secs(20), quiet).await);
        tokio::time::sleep(Duration::from_millis(300)).await;
        let conn = c.endpoint.connect(a.addr(), ALPN).await.unwrap();
        tokio::spawn(serve_streams(
            c.endpoint.clone(),
            conn.clone(),
            c.shared.clone(),
        ));
        // The Round a new connection wakes, over before what follows.
        tokio::time::sleep(Duration::from_millis(500)).await;
        let older = Request::PutFile {
            entry: Entry {
                device: third.as_str().into(),
                name: "DOC.loro".into(),
                size: versions[0].len() as u64,
                mtime_ms: config::now_ms() + 60_000,
            },
            bytes: versions[0].clone(),
        };
        (a, c, conn, older, rx)
    }

    /// The same for a version refused here as older than this Device's: it
    /// is not waited for, and the newer one counts as still to go until the
    /// next Round has sent it, though the other Device had it before.
    #[tokio::test]
    async fn a_refused_version_keeps_the_sync_open_until_the_newer_one_went() {
        let dir = tempfile::tempdir().unwrap();
        let (a, c, conn, older, _rx) = node_and_an_older_version(dir.path()).await;
        c.behave(Behaviour::LatePuts(Duration::from_millis(500)));
        let sent = c.files().len();
        ask_as_peer(&conn, older).await;
        let counts = || a.status().progress.map(|p| (p.done, p.total));
        assert_eq!(counts(), Some((0, 1)), "over while it holds the older");
        a.notify_changed();
        assert!(until(Duration::from_secs(5), || c.files().len() > sent).await);
        assert_eq!(counts(), Some((0, 1)), "over before it was answered for");
        let over = until(Duration::from_secs(5), || counts().is_none());
        assert!(over.await, "stuck at {:?}", counts());
        assert_eq!(c.files().len(), sent + 1);
        a.shutdown().await;
    }

    /// Nothing stays owed to a Device that was removed before the next Round
    /// could send it: no later sync would ever be over.
    #[tokio::test]
    async fn a_removed_device_is_owed_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let (a, c, conn, older, _rx) = node_and_an_older_version(dir.path()).await;
        ask_as_peer(&conn, older).await;
        assert!(a.status().progress.is_some(), "nothing owed to begin with");
        a.remove(c.endpoint.id().as_bytes());
        let over = until(Duration::from_secs(5), || a.status().progress.is_none());
        assert!(over.await, "stuck at {:?}", a.status().progress);
        a.shutdown().await;
    }

    /// Nor to one that went offline while its older version was compared
    /// with the one here: the refusal comes after its connection closed.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn a_version_refused_once_its_device_is_gone_is_owed_to_nobody() {
        let dir = tempfile::tempdir().unwrap();
        let (a, c, conn, older, _rx) = node_and_an_older_version(dir.path()).await;
        let (Request::PutFile { entry, .. }, peer) = (&older, *c.endpoint.id().as_bytes()) else {
            unreachable!()
        };
        let refused = version(entry);
        // Held on a thread of its own, as a lock is not kept over a wait.
        let (go, wait) = std::sync::mpsc::channel::<()>();
        let node = a.clone();
        let held = std::thread::spawn(move || {
            let _landing = node.landing.lock().unwrap();
            let _ = wait.recv();
        });
        tokio::time::sleep(Duration::from_millis(100)).await;
        let (mut send, _recv) = conn.open_bi().await.unwrap();
        send.write_all(&postcard::to_allocvec(&older).unwrap())
            .await
            .unwrap();
        send.finish().unwrap();
        tokio::time::sleep(Duration::from_millis(300)).await;
        c.endpoint.close().await;
        let gone = until(Duration::from_secs(5), || a.current(&peer).is_none());
        assert!(gone.await, "still connected");
        go.send(()).unwrap();
        held.join().unwrap();
        let seen = || a.ledger(&peer, |l| l.refused.contains(&refused));
        assert!(until(Duration::from_secs(5), seen).await, "never refused");
        tokio::time::sleep(Duration::from_millis(200)).await;
        assert_eq!(a.status().progress, None, "stuck while it is offline");
        a.shutdown().await;
    }

    /// Two more Rounds with each other, one after the other, by both.
    async fn more_rounds(a: &Node, b: &Node) {
        let (a_hex, b_hex) = (node_id_hex(&a.id()), node_id_hex(&b.id()));
        for _ in 0..2 {
            let (ra, rb) = (ended_with(a, &b_hex), ended_with(b, &a_hex));
            a.notify_changed();
            b.notify_changed();
            let again = || ended_with(a, &b_hex) > ra && ended_with(b, &a_hex) > rb;
            assert!(until(Duration::from_secs(20), again).await, "no Round");
        }
    }

    /// #299 review F1: a document whose id is no file name everywhere never
    /// travels (`Node::safe`), so neither Device counts it: it would keep
    /// the sync open for ever, and pause it once one of them left.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn a_document_that_never_travels_is_not_counted() {
        let dir = tempfile::tempdir().unwrap();
        let (root, data, device) = (dir.path().join("a"), dir.path().join("a-data"), id());
        let own = root.join(HIDDEN_DIR).join(SYNC_DIR).join(device.as_str());
        fs::create_dir_all(&own).unwrap();
        fs::write(own.join("DOC.loro"), &saved(1)[0]).unwrap();
        fs::write(own.join("2024-01-01T10:00.loro"), &saved(1)[0]).unwrap();
        // Over the limit, without its bytes on the disk.
        let big = fs::File::create(own.join("BIG.loro")).unwrap();
        big.set_len(MAX_FILE as u64 + 1).unwrap();
        let (a, _ra) = start_at(&root, &data, &device, "A").await;
        let (b, _rb) = start_at(
            &dir.path().join("b"),
            &dir.path().join("b-data"),
            &id(),
            "B",
        )
        .await;
        pair(&a, &b);
        let landed = dir.path().join("b").join(HIDDEN_DIR).join(SYNC_DIR);
        let landed = landed.join(device.as_str()).join("DOC.loro");
        assert!(until(Duration::from_secs(20), || landed.exists()).await);
        // Both sides' lists again, with nothing left that travels.
        more_rounds(&a, &b).await;
        let doc = [crate::sync::Arrived::new(device.as_str(), "DOC")];
        b.merged(&b.landed(), &doc, false);
        assert_eq!(a.status().progress, None, "A counts it");
        assert_eq!(b.status().progress, None, "B counts it");
        b.shutdown().await;
        tokio::time::sleep(Duration::from_millis(500)).await;
        assert!(a.status().paused.is_empty(), "paused with nothing to sync");
        a.shutdown().await;
    }

    /// The same for a picture and a Border in a folder that is a link out
    /// of the Vault: listed, never served (#86).
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn files_in_a_linked_folder_are_not_counted_for_ever() {
        let dir = tempfile::tempdir().unwrap();
        let (root, data) = (dir.path().join("a"), dir.path().join("a-data"));
        let outside = dir.path().join("outside");
        fs::create_dir_all(&root).unwrap();
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("athens.png"), b"picture").unwrap();
        fs::write(outside.join("Israel.geojson"), b"{}").unwrap();
        let link = |name: &str| std::os::unix::fs::symlink(&outside, root.join(name)).unwrap();
        link(crate::attachments::FOLDER);
        link("Borders");
        let (a, _ra) = start_at(&root, &data, &id(), "A").await;
        let border = "Borders/Israel.geojson".to_string();
        crate::border::set_named(&a.local_dir, [border]).unwrap();
        let (b, _rb) = start_at(
            &dir.path().join("b"),
            &dir.path().join("b-data"),
            &id(),
            "B",
        )
        .await;
        assert_eq!(a.attachment_manifest().len(), 1, "listed");
        let borders = crate::border::manifest(&a.vault_root, &a.local_dir);
        assert_eq!(borders.len(), 1, "listed");
        pair(&a, &b);
        more_rounds(&a, &b).await;
        let over = || a.status().progress.is_none() && b.status().progress.is_none();
        let (pa, pb) = (a.status().progress, b.status().progress);
        assert!(until(Duration::from_secs(3), over).await, "{pa:?} {pb:?}");
        // Not given up on: once handed out, they cross without reconnecting.
        for name in [crate::attachments::FOLDER, "Borders"] {
            fs::remove_file(root.join(name)).unwrap();
            fs::create_dir(root.join(name)).unwrap();
            for f in fs::read_dir(&outside).unwrap().flatten() {
                let to = root.join(name).join(f.file_name());
                fs::copy(f.path(), &to).unwrap();
                // The same version, as a Border's stamp is its file's time.
                Node::set_mtime(&to, mtime_ms(&f.path()));
            }
        }
        more_rounds(&a, &b).await;
        let there = dir.path().join("b");
        assert!(there.join("Attachments/athens.png").exists(), "no picture");
        assert!(there.join("Borders/Israel.geojson").exists(), "no Border");
        assert!(until(Duration::from_secs(3), over).await, "still counted");
        b.shutdown().await;
        tokio::time::sleep(Duration::from_millis(500)).await;
        assert!(a.status().paused.is_empty(), "paused with nothing to sync");
        a.shutdown().await;
    }

    /// The same for a settings file only a newer version of the app syncs.
    #[tokio::test]
    async fn a_settings_file_this_version_does_not_sync_is_not_taken() {
        let dir = tempfile::tempdir().unwrap();
        let (a, _ra) = start_at(
            &dir.path().join("a"),
            &dir.path().join("a-data"),
            &id(),
            "A",
        )
        .await;
        let theirs = [ConfigEntry {
            name: "from-a-later-version.json".into(),
            stamp: 1_000,
            size: 2,
        }];
        assert!(a.config_changes(&[7; 32], &[], &theirs).is_empty());
        a.shutdown().await;
    }

    /// #299 review F10: a Device removed while a Round with it runs, on a
    /// connection a newer one replaced: its counts go with it.
    #[tokio::test]
    async fn a_device_removed_during_a_round_leaves_no_counts() {
        let dir = tempfile::tempdir().unwrap();
        let (a, c, _conns, _list, _rx) =
            node_with_two_connections(dir.path(), 4, Behaviour::SilentOnFetches).await;
        assert!(a.status().progress.is_some(), "the Round counted nothing");
        a.remove(c.endpoint.id().as_bytes());
        assert_eq!(a.status().progress, None, "still counted once removed");
        tokio::time::sleep(Duration::from_millis(500)).await;
        assert_eq!(a.status().progress, None, "counted again");
        a.shutdown().await;
    }

    /// The same when another Device removed it: this one hears of it from
    /// the membership they share.
    #[tokio::test]
    async fn a_device_removed_elsewhere_during_a_round_leaves_no_counts() {
        let dir = tempfile::tempdir().unwrap();
        let (a, c, _conns, _list, _rx) =
            node_with_two_connections(dir.path(), 4, Behaviour::SilentOnFetches).await;
        assert!(a.status().progress.is_some(), "the Round counted nothing");
        {
            let mut st = a.state.lock().unwrap();
            let mut theirs = st.membership.clone();
            let node = *c.endpoint.id().as_bytes();
            theirs.members.retain(|m| m.node != node);
            theirs.removed.push(node);
            theirs.bump();
            assert!(st.merge(&theirs));
        }
        let over = || a.status().progress.is_none();
        assert!(until(Duration::from_secs(5), over).await, "still counted");
        a.shutdown().await;
    }

    /// A Device this one learns of while it is connected is served there,
    /// but nothing would settle what that connection's lists counted: only
    /// lists over a connection that is kept are counted.
    #[tokio::test]
    async fn a_list_over_a_connection_not_kept_is_not_counted() {
        let dir = tempfile::tempdir().unwrap();
        let (a, _ra) = start_at(
            &dir.path().join("a"),
            &dir.path().join("a-data"),
            &id(),
            "A",
        )
        .await;
        let device = id();
        let docs = stand_in_docs(&device, 3, 1_000);
        let list = docs.iter().map(|(e, _)| e.clone()).collect();
        let c = StandIn::start(device, Holdings::default()).await;
        let conn = c.endpoint.connect(a.addr(), ALPN).await.unwrap();
        tokio::time::sleep(Duration::from_millis(300)).await;
        a.state.lock().unwrap().membership.members.push(c.member());
        old_request(&conn, &Request::Manifest(list)).await.unwrap();
        assert_eq!(a.status().progress, None);
        a.shutdown().await;
    }

    /// A node with one document, a stand-in that is a member with no
    /// address, and two connections it opened to the node, the first one
    /// replaced by the second. The stand-in holds `docs` documents.
    async fn node_with_two_connections(
        dir: &Path,
        docs: usize,
        behaviour: Behaviour,
    ) -> (
        Arc<Node>,
        StandIn,
        [Connection; 2],
        Vec<Entry>,
        mpsc::Receiver<Event>,
    ) {
        let (a, rx) = start_at(&dir.join("a"), &dir.join("a-data"), &id(), "A").await;
        let device = id();
        let holdings = Holdings {
            docs: stand_in_docs(&device, docs, 1_000),
            ..Holdings::default()
        };
        let list = holdings.docs.iter().map(|(e, _)| e.clone()).collect();
        let c = StandIn::start(device, holdings).await;
        c.behave(behaviour);
        a.state.lock().unwrap().membership.members.push(c.member());
        let mut conns = Vec::new();
        for _ in 0..2 {
            let conn = c.endpoint.connect(a.addr(), ALPN).await.unwrap();
            tokio::spawn(serve_streams(
                c.endpoint.clone(),
                conn.clone(),
                c.shared.clone(),
            ));
            let used = conns.len() + 1;
            conns.push(conn);
            // The node takes each up, and starts a Round on the first.
            tokio::time::sleep(Duration::from_millis(400)).await;
            assert!(a.status().connected == [c.hex()], "connection {used}");
        }
        let conns = conns.try_into().unwrap();
        (a, c, conns, list, rx)
    }

    /// #299 review F9: the connection a Round uses closes while a newer one
    /// is open. The Device is still online, so the sync is not paused.
    #[tokio::test]
    async fn a_round_cut_on_a_replaced_connection_pauses_nothing() {
        let dir = tempfile::tempdir().unwrap();
        // Its files never come, so the Round is still on the first one.
        let (a, c, conns, _list, _rx) =
            node_with_two_connections(dir.path(), 4, Behaviour::SilentOnFetches).await;
        assert!(a.status().progress.is_some(), "the Round counted nothing");
        assert_eq!(ended_with(&a, &c.hex()), 0, "the Round is over");
        conns[0].close(0u32.into(), b"replaced");
        assert!(until(Duration::from_secs(5), || ended_with(&a, &c.hex()) > 0).await);
        assert_eq!(a.status().connected, [c.hex()]);
        assert!(a.status().paused.is_empty(), "paused while it is online");
        // Gone for good, still owing them: now it is.
        c.endpoint.close().await;
        let paused = || a.status().paused == [c.hex()];
        assert!(until(Duration::from_secs(5), paused).await);
        a.shutdown().await;
    }

    /// #299 review F11: an older connection closing says nothing of the
    /// other Device's Round on the one in use, which still counts. Closing
    /// the one its Round runs on ends that Round.
    #[tokio::test]
    async fn an_older_connection_closing_ends_no_round_on_the_other() {
        let dir = tempfile::tempdir().unwrap();
        let (a, c, conns, list, _rx) =
            node_with_two_connections(dir.path(), 4, Behaviour::Answer).await;
        // This Device's Rounds took its documents: nothing is left to sync.
        let taken = || {
            a.merged(&a.landed(), &[], true);
            a.status().progress.is_none()
        };
        assert!(until(Duration::from_secs(10), taken).await);
        // Its own Round, on the connection in use, lists newer versions.
        let newer = |by: i64| {
            let later = |e: &Entry| Entry {
                mtime_ms: e.mtime_ms + by,
                ..e.clone()
            };
            Request::Manifest(list.iter().map(later).collect())
        };
        let total = || a.status().progress.map_or(0, |p| p.total);
        old_request(&conns[1], &newer(60_000)).await.unwrap();
        assert_eq!(total(), 4, "its list was not counted");
        conns[0].close(0u32.into(), b"replaced");
        tokio::time::sleep(Duration::from_millis(400)).await;
        assert_eq!(total(), 4, "its Round was taken for over");
        // The other way round: its Round ran on the one that closes.
        let older = conns[1].clone();
        let third = c.endpoint.connect(a.addr(), ALPN).await.unwrap();
        tokio::spawn(serve_streams(c.endpoint.clone(), third, c.shared.clone()));
        tokio::time::sleep(Duration::from_millis(400)).await;
        older.close(0u32.into(), b"replaced");
        let over = until(Duration::from_secs(5), || a.status().progress.is_none());
        assert!(over.await, "stuck at {:?}", a.status().progress);
        a.shutdown().await;
    }

    /// #299 review F10: a list still being compared when its connection
    /// closed is not counted: nobody would ever settle it.
    #[tokio::test]
    async fn a_list_from_a_closed_connection_is_not_counted() {
        let dir = tempfile::tempdir().unwrap();
        let (a, c, _conns, list, _rx) =
            node_with_two_connections(dir.path(), 1, Behaviour::Answer).await;
        let peer = *c.endpoint.id().as_bytes();
        let conn = a.current(&peer).unwrap();
        a.merged(&a.landed(), &[], true);
        a.remove(&peer);
        tokio::time::sleep(Duration::from_millis(500)).await;
        assert_eq!(a.status().progress, None);
        let late = vec![(doc_change(&list[0]), 0)];
        a.expect_theirs(&conn, List::Docs, late).await;
        assert_eq!(a.status().progress, None, "counted for a Device removed");
        a.shutdown().await;
    }

    /// An acknowledgement that never comes: the connection goes with the
    /// edit unanswered. It does not count as answered for, and the last
    /// save goes over the next connection.
    #[tokio::test]
    async fn an_edit_whose_acknowledgement_is_lost_is_sent_again() {
        let dir = tempfile::tempdir().unwrap();
        let (a, _rx) = node_holding(dir.path(), 1, 100).await;
        a.set_silence(Duration::from_millis(700));
        let c = StandIn::start(id(), Holdings::default()).await;
        c.pair_with(&a);
        assert!(until(Duration::from_secs(20), || !c.files().is_empty()).await);
        tokio::time::sleep(Duration::from_millis(300)).await;
        let own = own_file(&dir.path().join("a"), &a, "DOC000.loro");
        let versions = saved(4);
        c.behave(Behaviour::Silent);
        for bytes in &versions {
            fs::write(&own, bytes).unwrap();
            a.send_now(&["DOC000".to_string()]);
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        let last = Entry {
            device: a.me.device_id.as_str().into(),
            name: "DOC000.loro".into(),
            size: versions[3].len() as u64,
            mtime_ms: mtime_ms(&own),
        };
        let peer: NodeId = *c.endpoint.id().as_bytes();
        assert!(!a.answered_for(&peer, &last), "taken as answered for");
        tokio::time::sleep(Duration::from_millis(800)).await;
        c.behave(Behaviour::Answer);
        assert!(
            until(Duration::from_secs(20), || a.answered_for(&peer, &last)).await,
            "the last save was never sent again"
        );
        a.shutdown().await;
    }

    /// A reply that refuses the file (the other Device does not know this
    /// one as a member yet) is not an answer for it.
    #[tokio::test]
    async fn an_edit_the_other_device_denies_is_not_answered_for() {
        let dir = tempfile::tempdir().unwrap();
        let (a, _rx) = node_holding(dir.path(), 1, 100).await;
        let c = StandIn::start(id(), Holdings::default()).await;
        c.behave(Behaviour::DenyPuts);
        c.pair_with(&a);
        let sent = || c.files().len();
        assert!(until(Duration::from_secs(20), || sent() == 1).await);
        tokio::time::sleep(Duration::from_millis(300)).await;
        c.behave(Behaviour::Answer);
        a.notify_changed();
        assert!(
            until(Duration::from_secs(20), || sent() == 2).await,
            "a denied file was never sent again"
        );
        a.shutdown().await;
    }

    /// A Device fetching a document in its own Round, as v0.0.29 does, is
    /// not sent a newer save of it until the fetched one is written there:
    /// that version writes both through one temporary file. And one already
    /// on its way is not also handed out.
    #[tokio::test]
    async fn a_fetch_and_an_edit_of_one_document_do_not_cross() {
        let dir = tempfile::tempdir().unwrap();
        let (a, _rx) = node_holding(dir.path(), 1, 100).await;
        let c = StandIn::start(id(), Holdings::default()).await;
        c.pair_with(&a);
        assert!(until(Duration::from_secs(20), || !c.files().is_empty()).await);
        tokio::time::sleep(Duration::from_millis(300)).await;
        let own = own_file(&dir.path().join("a"), &a, "DOC000.loro");
        let versions = saved(2);
        let conn = c.endpoint.connect(a.addr(), ALPN).await.unwrap();
        // This one is now the connection to it.
        tokio::spawn(serve_streams(
            c.endpoint.clone(),
            conn.clone(),
            c.shared.clone(),
        ));
        let get = || Request::GetFile {
            device: a.me.device_id.as_str().into(),
            name: "DOC000.loro".into(),
        };
        // An edit on its way: the fetch waits for its answer.
        c.behave(Behaviour::LatePuts(Duration::from_millis(800)));
        let before = c.files().len();
        fs::write(&own, &versions[0]).unwrap();
        a.send_now(&["DOC000".to_string()]);
        assert!(until(Duration::from_secs(5), || c.files().len() > before).await);
        let asked = Instant::now();
        ask_as_peer(&conn, get()).await;
        assert!(asked.elapsed() > Duration::from_millis(400), "they crossed");
        // A fetch just answered: the edit waits for it to be written.
        let before = c.files().len();
        fs::write(&own, &versions[1]).unwrap();
        a.send_now(&["DOC000".to_string()]);
        let fetched = Instant::now();
        assert!(until(Duration::from_secs(5), || c.files().len() > before).await);
        assert!(fetched.elapsed() > SETTLE / 2, "sent over the fetch");
        a.shutdown().await;
    }

    /// A Device that restarted without closing its connection comes back on
    /// a new one: a file still unanswered on the old one holds the edit up
    /// for `REPLACED_AFTER` at most, not until the silence rule ends it.
    #[tokio::test]
    async fn a_file_stuck_on_a_replaced_connection_holds_nothing_up_for_long() {
        let dir = tempfile::tempdir().unwrap();
        let (a, _rx) = node_holding(dir.path(), 1, 100).await;
        let c = StandIn::start(id(), Holdings::default()).await;
        c.pair_with(&a);
        assert!(until(Duration::from_secs(20), || !c.files().is_empty()).await);
        tokio::time::sleep(Duration::from_millis(300)).await;
        let own = own_file(&dir.path().join("a"), &a, "DOC000.loro");
        let versions = saved(2);
        c.behave(Behaviour::Silent);
        let before = c.files().len();
        fs::write(&own, &versions[0]).unwrap();
        a.send_now(&["DOC000".to_string()]);
        assert!(until(Duration::from_secs(5), || c.files().len() > before).await);
        c.behave(Behaviour::Answer);
        let conn = c.endpoint.connect(a.addr(), ALPN).await.unwrap();
        tokio::spawn(serve_streams(c.endpoint.clone(), conn, c.shared.clone()));
        tokio::time::sleep(Duration::from_millis(300)).await;
        let before = c.files().len();
        fs::write(&own, &versions[1]).unwrap();
        a.send_now(&["DOC000".to_string()]);
        assert!(
            until(REPLACED_AFTER + Duration::from_secs(5), || c.files().len()
                > before)
            .await,
            "the edit waited for the old connection"
        );
        a.shutdown().await;
    }

    /// #298 review F33: two Devices that dialled each other at once use a
    /// connection each. A slow fetch that still moves on the one this Device
    /// does not use is not cut by a save of the same document here, and the
    /// save goes once the fetch is over.
    #[tokio::test]
    async fn a_slow_fetch_on_the_other_connection_survives_a_save() {
        const SIZE: usize = 8 * MIB;
        let dir = tempfile::tempdir().unwrap();
        let (a, _rx) = node_holding(dir.path(), 1, SIZE).await;
        let c = StandIn::start(id(), Holdings::default()).await;
        c.pair_with(&a);
        assert!(until(Duration::from_secs(20), || !c.files().is_empty()).await);
        tokio::time::sleep(Duration::from_millis(300)).await;
        let mut conns = Vec::new();
        for _ in 0..2 {
            let conn = c.endpoint.connect(a.addr(), ALPN).await.unwrap();
            tokio::spawn(serve_streams(
                c.endpoint.clone(),
                conn.clone(),
                c.shared.clone(),
            ));
            conns.push(conn);
            tokio::time::sleep(Duration::from_millis(300)).await;
        }
        let get = Request::GetFile {
            device: a.me.device_id.as_str().into(),
            name: "DOC000.loro".into(),
        };
        let (mut send, mut recv) = conns[0].open_bi().await.unwrap();
        send.write_all(&postcard::to_allocvec(&get).unwrap())
            .await
            .unwrap();
        send.finish().unwrap();
        let (mut got, mut rested, mut saved_at) = (0, 0, None);
        let mut beside = None;
        let sent = c.files().len();
        while let Some(piece) = recv
            .read_chunk(64 * 1024)
            .await
            .unwrap_or_else(|e| panic!("the fetch was cut at {got} bytes: {e}"))
        {
            got += piece.len();
            if saved_at.is_none() {
                saved_at = Some(Instant::now());
                let own = own_file(&dir.path().join("a"), &a, "DOC000.loro");
                fs::write(own, b"saved meanwhile").unwrap();
                a.send_now(&["DOC000".to_string()]);
            }
            // Past the limit for one that stands still, with more to come than
            // the connection takes in ahead of the reader.
            let waited = saved_at.is_some_and(|t: Instant| t.elapsed() > REPLACED_AFTER);
            if waited && beside.is_none() {
                assert!(got < SIZE - 2 * MIB, "too quick: {got} bytes");
                beside = Some(c.files().len() - sent);
            }
            if got - rested > 128 * 1024 {
                rested = got;
                tokio::time::sleep(Duration::from_millis(200)).await;
            }
        }
        assert!(got > SIZE, "{got} bytes");
        assert_eq!(beside, Some(0), "sent beside the fetch");
        assert!(
            until(Duration::from_secs(5), || c.files().len() > sent).await,
            "the save never went"
        );
        a.shutdown().await;
    }

    /// #298 review F34: an older connection closing changes nothing for the
    /// one in use: the files in flight there still count, and what was
    /// answered for there is not sent again.
    #[tokio::test]
    async fn an_older_connection_closing_forgets_nothing_of_the_one_in_use() {
        const DOCS: usize = 24;
        let dir = tempfile::tempdir().unwrap();
        let (a, _rx) = node_holding(dir.path(), DOCS, 1000).await;
        let c = StandIn::start(id(), Holdings::default()).await;
        c.pair_with(&a);
        assert!(until(Duration::from_secs(20), || c.files().len() >= DOCS).await);
        tokio::time::sleep(Duration::from_millis(300)).await;
        let peer = *c.endpoint.id().as_bytes();
        let older = a.current(&peer).unwrap();
        let conn = c.endpoint.connect(a.addr(), ALPN).await.unwrap();
        tokio::spawn(serve_streams(c.endpoint.clone(), conn, c.shared.clone()));
        tokio::time::sleep(Duration::from_millis(500)).await;
        c.behave(Behaviour::LatePuts(Duration::from_secs(2)));
        let save = |i: usize| {
            let own = own_file(&dir.path().join("a"), &a, &format!("DOC{i:03}.loro"));
            fs::write(own, vec![b'y'; 2000]).unwrap();
            a.send_now(&[format!("DOC{i:03}")]);
        };
        (0..8).for_each(save);
        assert!(until(Duration::from_secs(1), || c.open_puts() == 8).await);
        older.close(0u32.into(), b"gone");
        tokio::time::sleep(Duration::from_millis(300)).await;
        (8..16).for_each(save);
        let mut most = 0;
        let all = until(Duration::from_secs(15), || {
            most = most.max(c.open_puts());
            c.files().len() >= DOCS + 16 && c.open_puts() == 0
        });
        assert!(all.await);
        tokio::time::sleep(Duration::from_millis(1_000)).await;
        assert_eq!(most, 8, "more in flight than the limit");
        assert_eq!(c.files().len(), DOCS + 16, "sent again");
        a.shutdown().await;
    }

    /// #298 review F36: an edit that waits its turn while the Device comes
    /// back on a new connection goes over that one, with the saves that
    /// joined it, rather than fail on the old one and wait for a Round.
    #[tokio::test]
    async fn an_edit_that_waited_goes_over_the_connection_in_use_by_then() {
        let dir = tempfile::tempdir().unwrap();
        let (a, _rx) = node_holding(dir.path(), 1, 100).await;
        let c = StandIn::start(id(), Holdings::default()).await;
        c.pair_with(&a);
        assert!(until(Duration::from_secs(20), || !c.files().is_empty()).await);
        tokio::time::sleep(Duration::from_millis(300)).await;
        let peer = *c.endpoint.id().as_bytes();
        let older = a.current(&peer).unwrap();
        // Another version is on its way over the first connection.
        let ahead = a.lane(&older, a.me.device_id.as_str(), "DOC000.loro").await;
        let own = own_file(&dir.path().join("a"), &a, "DOC000.loro");
        fs::write(&own, b"first save").unwrap();
        let node = a.clone();
        let edit = tokio::spawn(async move { node.send_one(&peer, "DOC000.loro").await });
        tokio::time::sleep(Duration::from_millis(200)).await;
        let conn = c.endpoint.connect(a.addr(), ALPN).await.unwrap();
        tokio::spawn(serve_streams(c.endpoint.clone(), conn, c.shared.clone()));
        tokio::time::sleep(Duration::from_millis(300)).await;
        older.close(0u32.into(), b"gone");
        tokio::time::sleep(Duration::from_millis(300)).await;
        fs::write(&own, b"the last save").unwrap();
        assert_eq!(a.send_one(&peer, "DOC000.loro").await, Ok(false), "joins");
        drop(ahead);
        assert_eq!(edit.await.unwrap(), Ok(true), "the edit did not go");
        let last = Entry {
            device: a.me.device_id.as_str().into(),
            name: "DOC000.loro".into(),
            size: b"the last save".len() as u64,
            mtime_ms: mtime_ms(&own),
        };
        assert!(a.answered_for(&peer, &last), "the last save did not go");
        a.shutdown().await;
    }

    /// The same between two real Vaults: saves 100 ms apart over a link that
    /// answers late all end up as the last one says in the other's markdown.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn the_last_of_many_quick_saves_is_in_the_other_markdown_file() {
        let dir = tempfile::tempdir().unwrap();
        let (host, joiner, root_b) = host_and_joiner(dir.path(), 1).await;
        let has = |t: &str| markdown_of(&joiner, &root_b, "Note 0").is_some_and(|m| m.contains(t));
        assert!(until(Duration::from_secs(20), || has("Line 0.")).await);
        let id = host.vault.lock().unwrap().list(None).unwrap()[0].id.clone();
        for i in 0..40 {
            let text = format!("Line 0. Save {i}.");
            host.vault.lock().unwrap().write(&id, &text).unwrap();
            after_save(&host);
            tokio::time::sleep(Duration::from_millis(15)).await;
        }
        assert!(
            until(Duration::from_secs(5), || has("Save 39.")).await,
            "the last save is missing: {:?}",
            markdown_of(&joiner, &root_b, "Note 0")
        );
        stop([host, joiner]).await;
    }

    /// #298 review: no settings file, picture or Border travels twice
    /// without need either. Two nodes on this version sync for the first
    /// time, each running its Round at once; no more than 1.1 of each kind
    /// cross per file, and later Rounds on the same connection carry none
    /// again, though the joiner does not list the Borders it received
    /// until its Vault names them.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn settings_files_pictures_and_borders_cross_once() {
        const EACH: usize = 20;
        let dir = tempfile::tempdir().unwrap();
        let (root_a, root_b) = (dir.path().join("a"), dir.path().join("b"));
        let (data_a, data_b) = (dir.path().join("a-data"), dir.path().join("b-data"));
        let now = config::now_ms();
        let skins = root_a.join(HIDDEN_DIR).join("skins");
        let pictures = root_a.join(crate::attachments::FOLDER);
        let places = root_a.join("Places");
        for d in [&skins, &pictures, &places] {
            fs::create_dir_all(d).unwrap();
        }
        let mut borders = Vec::new();
        for i in 0..EACH {
            let who = i.to_string();
            fs::write(skins.join(format!("skin{i}.json")), skin_of(&who, now)).unwrap();
            fs::write(pictures.join(format!("p{i}.png")), picture_of(&who)).unwrap();
            fs::write(places.join(format!("B{i}.geojson")), border_of(now)).unwrap();
            borders.push(format!("Places/B{i}.geojson"));
        }
        crate::border::set_named(&data_a.join("local"), borders).unwrap();
        let (a, mut rx_a) = start_at(&root_a, &data_a, &id(), "A").await;
        let (b, mut rx_b) = start_at(&root_b, &data_b, &id(), "B").await;
        pair(&a, &b);
        let count = |dir: PathBuf| fs::read_dir(dir).map(|d| d.count()).unwrap_or(0);
        let all_there = || {
            count(root_b.join(HIDDEN_DIR).join("skins")) == EACH
                && count(root_b.join(crate::attachments::FOLDER)) == EACH
                && count(root_b.join("Places")) == EACH
        };
        assert!(
            until(Duration::from_secs(30), all_there).await,
            "the first sync did not end"
        );
        // Later Rounds, on the same connection.
        for _ in 0..3 {
            a.notify_changed();
            b.notify_changed();
            tokio::time::sleep(Duration::from_millis(500)).await;
        }
        for (k, kind) in ["settings files", "pictures", "Borders"].iter().enumerate() {
            let crossed: usize = [&a, &b]
                .iter()
                .map(|n| n.crossed_other[k].load(Ordering::SeqCst))
                .sum();
            assert!(
                crossed * 10 <= EACH * 11,
                "{crossed} {kind} crossed for {EACH}"
            );
        }
        let errors: Vec<_> = drain(&mut rx_a)
            .into_iter()
            .chain(drain(&mut rx_b))
            .filter(is_error)
            .collect();
        assert!(errors.is_empty(), "an error was shown: {errors:?}");
        a.shutdown().await;
        b.shutdown().await;
    }

    // ------------------------------------------------ a Device on v0.0.29 (#307)

    /// Documents on each side of a sync with an old Device: enough that
    /// several travel at once on this version's side.
    const OLD_DOCS: usize = 20;

    /// The names `who` gives its files of each kind.
    fn doc_name(who: &str, i: usize) -> String {
        format!("{who}{i:02}.loro")
    }
    fn skin_name(who: &str) -> String {
        format!("skins/{}.json", who.to_lowercase())
    }
    fn picture_name(who: &str) -> String {
        format!("{}.png", who.to_lowercase())
    }
    fn border_name(who: &str) -> String {
        format!("Places/{who}.geojson")
    }
    fn picture_of(who: &str) -> Vec<u8> {
        format!("picture of {who}").into_bytes()
    }
    fn skin_of(who: &str, stamp: i64) -> Vec<u8> {
        format!(r#"{{"name":"{who}","updated":{stamp}}}"#).into_bytes()
    }
    fn border_of(stamp: i64) -> Vec<u8> {
        format!(r#"{{"type":"FeatureCollection","features":[],"updated":{stamp}}}"#).into_bytes()
    }

    /// An old stand-in's own documents, a Skin, a picture and a Border.
    fn old_holdings(device: &DeviceId, who: &str) -> Holdings {
        let now = config::now_ms();
        let (skin, border, picture) = (skin_of(who, now), border_of(now), picture_of(who));
        Holdings {
            docs: (0..OLD_DOCS)
                .map(|i| {
                    let bytes = format!("{who} document {i}").into_bytes();
                    let entry = Entry {
                        device: device.as_str().into(),
                        name: doc_name(who, i),
                        size: bytes.len() as u64,
                        mtime_ms: now,
                    };
                    (entry, bytes)
                })
                .collect(),
            configs: vec![(
                ConfigEntry {
                    name: skin_name(who),
                    stamp: now,
                    size: skin.len() as u64,
                },
                skin,
            )],
            borders: vec![(
                BorderEntry {
                    name: border_name(who),
                    stamp: now,
                    size: border.len() as u64,
                    deleted: false,
                },
                border,
            )],
            pictures: vec![(
                AttachmentEntry {
                    name: picture_name(who),
                    size: picture.len() as u64,
                    hash: sha256(&picture),
                },
                picture,
            )],
        }
    }

    /// The same in a Vault on this version, at `root` with its Device data
    /// under `data`, before its node starts.
    fn lay_out(root: &Path, data: &Path, device: &DeviceId, who: &str) {
        let now = config::now_ms();
        let own = root.join(HIDDEN_DIR).join(SYNC_DIR).join(device.as_str());
        fs::create_dir_all(&own).unwrap();
        for i in 0..OLD_DOCS {
            fs::write(own.join(doc_name(who, i)), format!("{who} document {i}")).unwrap();
        }
        let skins = root.join(HIDDEN_DIR).join("skins");
        fs::create_dir_all(&skins).unwrap();
        fs::write(
            root.join(HIDDEN_DIR).join(skin_name(who)),
            skin_of(who, now),
        )
        .unwrap();
        let pictures = root.join(crate::attachments::FOLDER);
        fs::create_dir_all(&pictures).unwrap();
        fs::write(pictures.join(picture_name(who)), picture_of(who)).unwrap();
        fs::create_dir_all(root.join("Places")).unwrap();
        fs::write(root.join(border_name(who)), border_of(now)).unwrap();
        crate::border::set_named(&data.join("local"), [border_name(who)]).unwrap();
    }

    /// What is still missing on either side for a sync between the Vault at
    /// `root` (Device `device`, files named after `mine`) and the old
    /// stand-in `c` (files named after `its`) to be complete. Empty once
    /// every document, settings file, picture and Border crossed both ways.
    fn missing(root: &Path, device: &DeviceId, mine: &str, c: &StandIn, its: &str) -> Vec<String> {
        let mut out = Vec::new();
        let theirs = root.join(HIDDEN_DIR).join(SYNC_DIR).join(c.device.as_str());
        for i in 0..OLD_DOCS {
            let (name, bytes) = (doc_name(its, i), format!("{its} document {i}"));
            if fs::read(theirs.join(&name)).ok() != Some(bytes.into_bytes()) {
                out.push(format!("here: {name}"));
            }
        }
        let here = [
            root.join(HIDDEN_DIR).join(skin_name(its)),
            root.join(crate::attachments::FOLDER)
                .join(picture_name(its)),
            root.join(border_name(its)),
        ];
        for p in here.iter().filter(|p| !p.is_file()) {
            out.push(format!("here: {}", p.display()));
        }
        let held = c.holdings();
        for i in 0..OLD_DOCS {
            let name = doc_name(mine, i);
            let has = held.docs.iter().any(|(e, b)| {
                e.device == device.as_str()
                    && e.name == name
                    && *b == format!("{mine} document {i}").into_bytes()
            });
            if !has {
                out.push(format!("there: {name}"));
            }
        }
        if !held.configs.iter().any(|(e, _)| e.name == skin_name(mine)) {
            out.push(format!("there: {}", skin_name(mine)));
        }
        if !held.pictures.iter().any(|(_, b)| *b == picture_of(mine)) {
            out.push(format!("there: {}", picture_name(mine)));
        }
        if !held
            .borders
            .iter()
            .any(|(e, b)| e.name == border_name(mine) && !b.is_empty())
        {
            out.push(format!("there: {}", border_name(mine)));
        }
        out
    }

    /// #311: the Device a v0.0.29 Device sends files to, and fetches
    /// files from, counts them from that Device's lists, which come one
    /// after another, each just before its files: the total grows with
    /// each list, a file it fetched from here is done once it took it, a
    /// file it sent is done once it is here (a document: once merged).
    /// This Device's own Round is left waiting on an answer that never
    /// comes, so only the other Device's Round moves files.
    #[tokio::test]
    async fn a_device_on_v0_0_29_sending_and_fetching_is_counted_here() {
        let dir = tempfile::tempdir().unwrap();
        let (root, data, device) = (dir.path().join("b"), dir.path().join("b-data"), id());
        lay_out(&root, &data, &device, "New");
        let (b, _rx) = start_at(&root, &data, &device, "B").await;
        b.set_silence(Duration::from_secs(120));
        let old_device = id();
        let held = old_holdings(&old_device, "Old");
        // A member with no address, which never answers on the connection
        // it opens: it only asks, the way its Round does.
        let c = StandIn::start(old_device.clone(), held.clone()).await;
        b.state.lock().unwrap().membership.members.push(c.member());
        let conn = c.endpoint.connect(b.addr(), ALPN).await.unwrap();
        let sampler = Sampler::start(&b);
        let counts = || b.status().progress.map(|p| (p.done, p.total));
        let docs = OLD_DOCS as u64;
        // Documents: its list, then what it fetches, then what it sends.
        let mine: Vec<Entry> = held.docs.iter().map(|(e, _)| e.clone()).collect();
        let Ok(Response::Manifest(theirs)) = old_request(&conn, &Request::Manifest(mine)).await
        else {
            panic!("no document list")
        };
        assert_eq!(
            counts(),
            Some((0, 2 * docs)),
            "its list counts what it sends and what it fetches"
        );
        let fetches: Vec<&Entry> = theirs
            .iter()
            .filter(|e| e.name.ends_with(".loro"))
            .collect();
        assert_eq!(fetches.len(), OLD_DOCS);
        for e in &fetches {
            let get = Request::GetFile {
                device: e.device.clone(),
                name: e.name.clone(),
            };
            assert!(matches!(
                old_request(&conn, &get).await,
                Ok(Response::File(Some(_)))
            ));
        }
        // Done once its connection says it read all of each: a moment later.
        let sent = || counts() == Some((docs, 2 * docs));
        let took = until(Duration::from_secs(2), sent).await;
        assert!(took, "sent once it took them: {:?}", counts());
        for (e, bytes) in &held.docs {
            let put = Request::PutFile {
                entry: e.clone(),
                bytes: bytes.clone(),
            };
            old_request(&conn, &put).await.unwrap();
        }
        assert_eq!(
            counts(),
            Some((docs, 2 * docs)),
            "its documents are here, waiting for the merge queue"
        );
        // Then settings files, pictures and Borders, each list just before
        // its files: the total grows by what each list adds.
        let keep = |_: Request| {};
        old_configs(&conn, &held, &keep).await.unwrap();
        assert_eq!(counts(), Some((docs + 2, 2 * docs + 2)));
        old_pictures(&conn, &held, &keep).await.unwrap();
        let p = b.status().progress.unwrap();
        let bytes = held.pictures[0].0.size + picture_of("New").len() as u64;
        assert_eq!((p.done, p.total), (docs + 4, 2 * docs + 4));
        assert_eq!((p.bytes_done, p.bytes_total), (bytes, bytes));
        old_borders(&conn, &held, &keep).await.unwrap();
        assert_eq!(counts(), Some((docs + 6, 2 * docs + 6)));
        b.merged(&b.landed(), &arrivals(&held), false);
        assert_eq!(b.status().progress, None, "the sync is over");
        let seen = sampler.finish();
        assert!(
            seen.windows(2).all(|w| w[1].total >= w[0].total),
            "every change expected came: {seen:?}"
        );
        b.shutdown().await;
    }

    /// F4: a Device on v0.0.29 that only fetches documents. Once it took
    /// them all, its Round still sends the other lists, one after another:
    /// the sync goes on until the last, it does not end and start again.
    #[tokio::test]
    async fn a_device_on_v0_0_29_that_only_fetches_is_one_sync_until_its_last_list() {
        let dir = tempfile::tempdir().unwrap();
        let (root, data, device) = (dir.path().join("b"), dir.path().join("b-data"), id());
        lay_out(&root, &data, &device, "New");
        let (b, _rx) = start_at(&root, &data, &device, "B").await;
        b.set_silence(Duration::from_secs(120));
        let old_device = id();
        // No document of its own to send.
        let held = Holdings {
            docs: Vec::new(),
            ..old_holdings(&old_device, "Old")
        };
        let c = StandIn::start(old_device.clone(), held.clone()).await;
        b.state.lock().unwrap().membership.members.push(c.member());
        let conn = c.endpoint.connect(b.addr(), ALPN).await.unwrap();
        let counts = || b.status().progress.map(|p| (p.done, p.total));
        let docs = OLD_DOCS as u64;
        let Ok(Response::Manifest(theirs)) =
            old_request(&conn, &Request::Manifest(Vec::new())).await
        else {
            panic!("no document list")
        };
        assert_eq!(counts(), Some((0, docs)));
        for e in &theirs {
            let get = Request::GetFile {
                device: e.device.clone(),
                name: e.name.clone(),
            };
            assert!(matches!(
                old_request(&conn, &get).await,
                Ok(Response::File(Some(_)))
            ));
        }
        // Done once its connection says it read all of each: a moment later.
        let sent = || counts() == Some((docs, docs));
        let took = until(Duration::from_secs(2), sent).await;
        assert!(took, "its next lists are still to come: {:?}", counts());
        let keep = |_: Request| {};
        old_configs(&conn, &held, &keep).await.unwrap();
        assert_eq!(counts(), Some((docs + 2, docs + 2)));
        old_pictures(&conn, &held, &keep).await.unwrap();
        assert_eq!(counts(), Some((docs + 4, docs + 4)));
        old_borders(&conn, &held, &keep).await.unwrap();
        assert_eq!(counts(), None, "its last list came: the sync is over");
        b.shutdown().await;
    }

    /// #307: a Device on v0.0.29 joins a Vault on this version through an
    /// Invite, and the first sync carries documents, settings files,
    /// pictures and Borders both ways.
    #[tokio::test]
    async fn a_device_on_v0_0_29_joins_and_syncs_both_ways() {
        let dir = tempfile::tempdir().unwrap();
        let (root, data, device) = (dir.path().join("a"), dir.path().join("a-data"), id());
        lay_out(&root, &data, &device, "New");
        let (a, mut rx) = start_at(&root, &data, &device, "A").await;
        let old_device = id();
        let c = StandIn::old(old_device.clone(), old_holdings(&old_device, "Old")).await;
        let mut invite = a.invite().0;
        invite.relay = None;
        let approve = async {
            loop {
                if let Some(Event::JoinRequest { node, .. }) = rx.recv().await {
                    let node: NodeId = hex::decode(node).unwrap().try_into().unwrap();
                    assert!(a.approve(&node, true));
                    return;
                }
            }
        };
        tokio::time::timeout(Duration::from_secs(20), async {
            tokio::join!(c.join(&invite, a.addr()), approve)
        })
        .await
        .expect("the stand-in was approved");
        let done = until(Duration::from_secs(30), || {
            missing(&root, &device, "New", &c, "Old").is_empty()
        })
        .await;
        assert!(
            done,
            "the first sync did not complete: {:?}",
            missing(&root, &device, "New", &c, "Old")
        );
        let errors: Vec<_> = drain(&mut rx).into_iter().filter(is_error).collect();
        assert!(errors.is_empty(), "errors shown: {errors:?}");
        a.shutdown().await;
    }

    /// #307: a Device on this version joins a Vault hosted by a Device on
    /// v0.0.29, and the first sync carries documents, settings files,
    /// pictures and Borders both ways.
    #[tokio::test]
    async fn a_device_joins_one_on_v0_0_29_and_syncs_both_ways() {
        let dir = tempfile::tempdir().unwrap();
        let (root, data, device) = (dir.path().join("a"), dir.path().join("a-data"), id());
        lay_out(&root, &data, &device, "New");
        let (a, mut rx) = start_at(&root, &data, &device, "A").await;
        let old_device = id();
        let c = StandIn::old(old_device.clone(), old_holdings(&old_device, "Old")).await;
        let invite = c.host();
        // Without relays an Invite carries no address: reach it once directly.
        a.endpoint.connect(c.endpoint.addr(), ALPN).await.ok();
        a.join(invite);
        tokio::time::timeout(Duration::from_secs(20), async {
            while !matches!(rx.recv().await, Some(Event::Approved)) {}
        })
        .await
        .expect("this Device was approved");
        let done = until(Duration::from_secs(30), || {
            missing(&root, &device, "New", &c, "Old").is_empty()
        })
        .await;
        assert!(
            done,
            "the first sync did not complete: {:?}",
            missing(&root, &device, "New", &c, "Old")
        );
        let errors: Vec<_> = drain(&mut rx).into_iter().filter(is_error).collect();
        assert!(errors.is_empty(), "errors shown: {errors:?}");
        a.shutdown().await;
    }
}

/// The bytes two Devices exchange, pinned as they were in v0.0.29 (#300).
/// A Device on this version must speak to one on v0.0.29 byte for byte, so
/// every `Request` and `Response` variant is encoded here and compared with
/// the bytes it had then, and those bytes must decode back to the same value.
/// A failure here means the wire format changed: older Devices would stop
/// syncing documents, settings files, Pictures or Borders. Never update a pin
/// to make it pass; add a new variant at the end of its enum instead.
#[cfg(test)]
mod wire_bytes {
    use super::*;
    use serde::de::DeserializeOwned;

    /// Every variant's name; no wildcard, so a new variant fails to compile
    /// here until it is pinned below.
    pub(super) fn request_name(r: &Request) -> &'static str {
        match r {
            Request::Join { .. } => "Join",
            Request::Membership(_) => "Membership",
            Request::Manifest(_) => "Manifest",
            Request::GetFile { .. } => "GetFile",
            Request::PutFile { .. } => "PutFile",
            Request::Hello(_) => "Hello",
            Request::ConfigManifest(_) => "ConfigManifest",
            Request::GetConfig(_) => "GetConfig",
            Request::PutConfig { .. } => "PutConfig",
            Request::AttachmentManifest(_) => "AttachmentManifest",
            Request::GetAttachment(_) => "GetAttachment",
            Request::PutAttachment { .. } => "PutAttachment",
            Request::BorderManifest(_) => "BorderManifest",
            Request::GetBorder(_) => "GetBorder",
            Request::PutBorder { .. } => "PutBorder",
            Request::DeleteBorder(_) => "DeleteBorder",
        }
    }
    const REQUESTS: usize = 16;

    fn response_name(r: &Response) -> &'static str {
        match r {
            Response::Pending => "Pending",
            Response::Approved(_) => "Approved",
            Response::Denied => "Denied",
            Response::Membership(_) => "Membership",
            Response::Manifest(_) => "Manifest",
            Response::File(_) => "File",
            Response::Ok => "Ok",
            Response::Hello(_) => "Hello",
            Response::ConfigManifest(_) => "ConfigManifest",
            Response::AttachmentManifest(_) => "AttachmentManifest",
            Response::BorderManifest(_) => "BorderManifest",
            Response::Expired => "Expired",
        }
    }
    const RESPONSES: usize = 12;

    fn device() -> DeviceId {
        DeviceId::parse("01JABCDEFGHJKMNPQRSTVWXYZ0").unwrap()
    }

    fn member() -> Member {
        Member {
            node: [3; 32],
            device_id: device(),
            name: "Ana's phone".into(),
            platform: "android".into(),
        }
    }

    fn membership() -> Membership {
        Membership {
            version: 300,
            vault_key: Some([5; 32]),
            invite_secret: None,
            members: vec![member()],
            removed: vec![[6; 32]],
            removed_devices: vec![DeviceId::parse("01JZZZZZZZZZZZZZZZZZZZZZZZ").unwrap()],
        }
    }

    fn entry() -> Entry {
        Entry {
            device: device().to_string(),
            name: "01JNOTE.loro".into(),
            size: 1234,
            mtime_ms: 1_700_000_000_123,
        }
    }

    fn addr() -> EndpointAddr {
        let id = SecretKey::from_bytes(&[1; 32]).public();
        EndpointAddr::new(id)
            .with_relay_url("https://relay.example/".parse().unwrap())
            .with_ip_addr("192.168.1.20:4433".parse().unwrap())
    }

    fn config() -> ConfigEntry {
        ConfigEntry {
            name: "skins/sepia.json".into(),
            stamp: 1_700_000_000_456,
            size: 42,
        }
    }

    fn attachment() -> AttachmentEntry {
        AttachmentEntry {
            name: "athens 2.png".into(),
            size: 4096,
            hash: [8; 32],
        }
    }

    fn border(deleted: bool) -> BorderEntry {
        BorderEntry {
            name: "Places/Judah.geojson".into(),
            stamp: 1_700_000_000_789,
            size: if deleted { 0 } else { 77 },
            deleted,
        }
    }

    fn requests() -> Vec<(Request, &'static str)> {
        vec![
            (Request::Join { secret: [9; 32], member: member() }, "00090909090909090909090909090909090909090909090909090909090909090903030303030303030303030303030303030303030303030303030303030303031a30314a41424344454647484a4b4d4e5051525354565758595a300b416e6127732070686f6e6507616e64726f6964"),
            (Request::Membership(membership()), "01ac02010505050505050505050505050505050505050505050505050505050505050505000103030303030303030303030303030303030303030303030303030303030303031a30314a41424344454647484a4b4d4e5051525354565758595a300b416e6127732070686f6e6507616e64726f6964010606060606060606060606060606060606060606060606060606060606060606011a30314a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a"),
            (Request::Manifest(vec![entry()]), "02011a30314a41424344454647484a4b4d4e5051525354565758595a300c30314a4e4f54452e6c6f726fd209f6a1abfef962"),
            (
                Request::GetFile {
                    device: device().to_string(),
                    name: "01JNOTE.loro".into(),
                },
                "031a30314a41424344454647484a4b4d4e5051525354565758595a300c30314a4e4f54452e6c6f726f",
            ),
            (Request::PutFile { entry: entry(), bytes: b"loro".to_vec() }, "041a30314a41424344454647484a4b4d4e5051525354565758595a300c30314a4e4f54452e6c6f726fd209f6a1abfef962046c6f726f"),
            (Request::Hello(addr()), "058a88e3dd7409f195fd52db2d3cba5d72ca6709bf1d94121bf3748801b40f6f5c02001668747470733a2f2f72656c61792e6578616d706c652f0100c0a80114d122"),
            (Request::ConfigManifest(vec![config()]), "060110736b696e732f73657069612e6a736f6e90a7abfef9622a"),
            (Request::GetConfig("skins/sepia.json".into()), "0710736b696e732f73657069612e6a736f6e"),
            (
                Request::PutConfig {
                    name: "skins/sepia.json".into(),
                    bytes: b"{}".to_vec(),
                },
                "0810736b696e732f73657069612e6a736f6e027b7d",
            ),
            (Request::AttachmentManifest(vec![attachment()]), "09010c617468656e7320322e706e6780200808080808080808080808080808080808080808080808080808080808080808"),
            (Request::GetAttachment("athens 2.png".into()), "0a0c617468656e7320322e706e67"),
            (
                Request::PutAttachment {
                    entry: attachment(),
                    bytes: b"\x89PNG".to_vec(),
                },
                "0b0c617468656e7320322e706e67802008080808080808080808080808080808080808080808080808080808080808080489504e47",
            ),
            (Request::BorderManifest(vec![border(false), border(true)]), "0c0214506c616365732f4a756461682e67656f6a736f6eaaacabfef9624d0014506c616365732f4a756461682e67656f6a736f6eaaacabfef9620001"),
            (Request::GetBorder("Places/Judah.geojson".into()), "0d14506c616365732f4a756461682e67656f6a736f6e"),
            (
                Request::PutBorder {
                    entry: border(false),
                    bytes: b"{\"type\":\"Polygon\"}".to_vec(),
                },
                "0e14506c616365732f4a756461682e67656f6a736f6eaaacabfef9624d00127b2274797065223a22506f6c79676f6e227d",
            ),
            (Request::DeleteBorder(border(true)), "0f14506c616365732f4a756461682e67656f6a736f6eaaacabfef9620001"),
        ]
    }

    fn responses() -> Vec<(Response, &'static str)> {
        vec![
            (Response::Pending, "00"),
            (Response::Approved(membership()), "01ac02010505050505050505050505050505050505050505050505050505050505050505000103030303030303030303030303030303030303030303030303030303030303031a30314a41424344454647484a4b4d4e5051525354565758595a300b416e6127732070686f6e6507616e64726f6964010606060606060606060606060606060606060606060606060606060606060606011a30314a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a"),
            (Response::Denied, "02"),
            (Response::Membership(membership()), "03ac02010505050505050505050505050505050505050505050505050505050505050505000103030303030303030303030303030303030303030303030303030303030303031a30314a41424344454647484a4b4d4e5051525354565758595a300b416e6127732070686f6e6507616e64726f6964010606060606060606060606060606060606060606060606060606060606060606011a30314a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a"),
            (Response::Manifest(vec![entry()]), "04011a30314a41424344454647484a4b4d4e5051525354565758595a300c30314a4e4f54452e6c6f726fd209f6a1abfef962"),
            (Response::File(Some(b"loro".to_vec())), "0501046c6f726f"),
            (Response::File(None), "0500"),
            (Response::Ok, "06"),
            (Response::Hello(addr()), "078a88e3dd7409f195fd52db2d3cba5d72ca6709bf1d94121bf3748801b40f6f5c02001668747470733a2f2f72656c61792e6578616d706c652f0100c0a80114d122"),
            (Response::ConfigManifest(vec![config()]), "080110736b696e732f73657069612e6a736f6e90a7abfef9622a"),
            (Response::AttachmentManifest(vec![attachment()]), "09010c617468656e7320322e706e6780200808080808080808080808080808080808080808080808080808080808080808"),
            (Response::BorderManifest(vec![border(false), border(true)]), "0a0214506c616365732f4a756461682e67656f6a736f6eaaacabfef9624d0014506c616365732f4a756461682e67656f6a736f6eaaacabfef9620001"),
            (Response::Expired, "0b"),
        ]
    }

    /// `value` encodes to `pinned`, and `pinned` decodes to a value that
    /// encodes to `pinned` again. Returns a mismatch line, if any.
    fn check<T: Serialize + DeserializeOwned>(
        name: &str,
        value: &T,
        pinned: &str,
    ) -> Option<String> {
        let bytes = postcard::to_allocvec(value).unwrap();
        let got = hex::encode(&bytes);
        if got != pinned {
            return Some(format!("{name}: encodes to {got}, pinned {pinned}"));
        }
        let back: T = match postcard::from_bytes(&hex::decode(pinned).unwrap()) {
            Ok(v) => v,
            Err(e) => return Some(format!("{name}: pinned bytes do not decode: {e}")),
        };
        let again = hex::encode(postcard::to_allocvec(&back).unwrap());
        (again != pinned).then(|| format!("{name}: decodes to a value that encodes to {again}"))
    }

    #[test]
    fn every_request_keeps_its_bytes() {
        let cases = requests();
        let names: HashSet<_> = cases.iter().map(|(r, _)| request_name(r)).collect();
        assert_eq!(names.len(), REQUESTS, "every Request variant is pinned");
        let bad: Vec<_> = cases
            .iter()
            .filter_map(|(r, hex)| check(request_name(r), r, hex))
            .collect();
        assert!(bad.is_empty(), "\n{}", bad.join("\n"));
    }

    #[test]
    fn every_reply_keeps_its_bytes() {
        let cases = responses();
        let names: HashSet<_> = cases.iter().map(|(r, _)| response_name(r)).collect();
        assert_eq!(names.len(), RESPONSES, "every Response variant is pinned");
        let bad: Vec<_> = cases
            .iter()
            .filter_map(|(r, hex)| check(response_name(r), r, hex))
            .collect();
        assert!(bad.is_empty(), "\n{}", bad.join("\n"));
    }

    #[test]
    fn an_invite_keeps_its_bytes() {
        let invite = Invite {
            host: [7; 32],
            relay: Some("https://relay.example".into()),
            secret: [9; 32],
            vault_id: "01JVAULT0000000000000000000".into(),
            vault_name: "Étude".into(),
        };
        if let Some(bad) = check("Invite", &invite, "0707070707070707070707070707070707070707070707070707070707070707011568747470733a2f2f72656c61792e6578616d706c6509090909090909090909090909090909090909090909090909090909090909091b30314a5641554c543030303030303030303030303030303030303006c38974756465") {
            panic!("{bad}");
        }
    }
}
