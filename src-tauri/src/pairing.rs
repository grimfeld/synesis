//! Pairing (ADR 0008): runs the engine's peer-to-peer node for the open vault,
//! forwards its events to the UI as `pairing:event`, and keeps the desktop
//! app alive in the tray so a closed window still syncs.
use crate::{err, AppState, CmdResult};
use engine::p2p::{Event, Invite, Landed, Member, Node, NodeId, Status};
use engine::sync_state::{PairingStatus, Phase};
use serde::Serialize;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tokio::sync::mpsc;

fn parse_node(hex_id: &str) -> CmdResult<NodeId> {
    let bytes = hex::decode(hex_id).map_err(err)?;
    <[u8; 32]>::try_from(bytes).map_err(|_| "bad node id".to_string())
}

/// Start the node for the open vault (no-op when already running). The
/// sync state says "starting" meanwhile, then "running"; when it fails, it
/// says "damaged" for a Device already paired for the Vault (its Pairing
/// data could not be used) and "not paired" otherwise.
pub async fn ensure_started(app: &AppHandle, state: &AppState) -> CmdResult<Arc<Node>> {
    if let Some(n) = state.p2p.lock().map_err(err)?.clone() {
        return Ok(n);
    }
    state.sync.set_phase(Phase::Starting);
    match start(app, state).await {
        Ok(node) => {
            state.sync.set_phase(Phase::Running);
            Ok(node)
        }
        Err(message) => {
            state.sync.set_phase(if is_paired(app, state) {
                Phase::Damaged {
                    message: message.clone(),
                }
            } else {
                Phase::NotPaired
            });
            Err(message)
        }
    }
}

/// Whether this Device is paired for the open Vault: it keeps a roster.
fn is_paired<R: Runtime>(app: &AppHandle<R>, state: &AppState) -> bool {
    (|| -> CmdResult<bool> {
        let root = state.with_vault(|v| Ok(v.root().to_path_buf()))?;
        let data_dir = app.path().app_data_dir().map_err(err)?;
        let local = engine::vault::local_dir_for(&data_dir, &root);
        Ok(local.join("pairing.json").exists())
    })()
    .unwrap_or(false)
}

async fn start(app: &AppHandle, state: &AppState) -> CmdResult<Arc<Node>> {
    // Every document needs a snapshot before another Device can receive it.
    publish_missing(state)?;
    let (root, device_id) =
        state.with_vault(|v| Ok((v.root().to_path_buf(), v.device_id().map(str::to_string))))?;
    let device_id = device_id
        .and_then(|d| engine::device_id::DeviceId::parse(&d))
        .ok_or("this Vault has no Device id to pair with")?;
    let data_dir = app.path().app_data_dir().map_err(err)?;
    let local_dir = engine::vault::local_dir_for(&data_dir, &root);
    let (name, platform) = engine::sync::this_device();
    let me = Member {
        node: [0; 32],
        device_id,
        name,
        platform,
    };
    let relay = state.settings.lock().map_err(err)?.relay_url.clone();
    let (tx, mut rx) = mpsc::channel::<Event>(256);
    let forward = app.clone();
    tauri::async_runtime::spawn(async move {
        while let Some(ev) = rx.recv().await {
            // A snapshot file that just landed: the merge queue takes it in
            // with the others arriving now (rather than waiting for the file
            // watcher, which mobile may not deliver). For the queue only, so
            // a first sync does not send the UI one event per file.
            if let Event::Arrived { device, name } = &ev {
                if let Some(file) = engine::sync::Arrived::of_file(device, name) {
                    forward.state::<AppState>().merges.push([file]);
                }
                continue;
            }
            // The round is over: once what it brought is merged, the
            // Scripture pages its documents cite are created (the peer's own
            // pages have arrived by then). For the queue only.
            if let Event::RoundEnded = &ev {
                forward.state::<AppState>().merges.push_round_end();
                continue;
            }
            // Border files that just arrived (ADR 0023): which Places lie
            // inside each region is recomputed now, not at the next scan.
            if let Event::Borders { .. } = &ev {
                let state = forward.state::<AppState>();
                if let Ok(changed) = state.with_vault_mut(|v| v.border_file_changed()) {
                    if !changed.is_empty() {
                        let _ = forward.emit(
                            "vault:changed",
                            crate::watch::ChangedPayload {
                                changed,
                                removed: vec![],
                                boards: vec![],
                                folders: vec![],
                            },
                        );
                    }
                }
            }
            // Config files that just arrived (ADR 0016): the schema is held in
            // memory, the rest is read by the UI on demand.
            if let Event::Config { names } = &ev {
                let state = forward.state::<AppState>();
                if names.iter().any(|n| n == engine::properties::FILE_NAME) {
                    let _ = state.with_vault_mut(|v| v.reload_property_schema());
                }
                let _ = forward.emit("config:changed", names);
            }
            // A Device online or gone, the members changed: the sync
            // state says so, at most 4 times a second (`Event::SyncState`).
            if engine::sync_state::changes_state(&ev) {
                forward.state::<AppState>().sync.changed();
            }
            // A Round ended, the counts moved, files arrived: the sync
            // state carries it, the event itself is for nobody (one per
            // file sent here would have the UI read the status each time).
            if let Event::RoundOver { .. } | Event::Progress | Event::Synced { .. } = &ev {
                continue;
            }
            let _ = forward.emit("pairing:event", &ev);
        }
    });
    let node = Node::start(&root, &data_dir.join("device"), &local_dir, me, relay, tx)
        .await
        .map_err(err)?;
    *state.p2p.lock().map_err(err)? = Some(node.clone());
    Ok(node)
}

/// After a vault opens: start the node when this Device is already paired for it.
pub fn autostart(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let state = app.state::<AppState>();
        if is_paired(&app, &state) {
            // Damaged pairing data leaves sync paused (#66); say so rather
            // than failing quietly. The sync state says "damaged" too, for
            // a Window that opens later.
            if let Err(message) = ensure_started(&app, &state).await {
                let _ = app.emit("pairing:event", &Event::Error { message });
            }
        }
    });
}

pub async fn stop(state: &AppState) {
    let node = state.p2p.lock().ok().and_then(|mut g| g.take());
    if let Some(n) = node {
        n.shutdown().await;
    }
    state.sync.set_phase(Phase::NotPaired);
}

/// The whole sync state, with the running node's status.
fn sync_status(state: &AppState) -> CmdResult<PairingStatus> {
    let node = state.p2p.lock().map_err(err)?.clone();
    Ok(state.sync.status(node.map(|n| n.status())))
}

/// Publish a snapshot of every document no trusted Device has published,
/// in the short steps merges take, so commands get the Vault in between.
/// What they publish goes with the next Round, which lists it first, not
/// with the next save's send at once.
fn publish_missing(state: &AppState) -> CmdResult<usize> {
    let published = engine::turns::publish_in_steps(
        &state.vault,
        engine::turns::MERGE_STEP,
        |v| v.as_mut(),
        |_| {},
    )
    .map_err(err);
    let _ = state.with_vault_mut(|v| Ok(v.take_published()));
    published
}

/// After a Device was removed (`pairing_remove`, `forget_device`): publish,
/// in steps, the documents only it had published, then push. That can be the
/// whole Vault, so it runs on a thread of its own and the command answers at
/// once (F69). The removal itself stands whatever this meets, so a failure is
/// logged. What an app that closes, or another Vault opened meanwhile, leaves
/// unpublished is published when Pairing next starts for this Vault, as it
/// does at every opening: a removal always leaves a `pairing.json`.
pub fn republish_after_removal<R: Runtime>(app: AppHandle<R>) {
    std::thread::spawn(move || {
        let state = app.state::<AppState>();
        if let Err(e) =
            engine::api::republish_after_removal(&state.vault, |v| v.as_mut(), || notify(&state))
        {
            eprintln!("the removed Device's documents could not be published: {e}");
        }
    });
}

/// After a document was written (a save, a Version, a new Scripture
/// page): the snapshots it published go to every connected Device at once,
/// without waiting for the Round under way, and every Round is woken for
/// the rest (`Node::send_now`, #306). The save itself published the
/// snapshot of what it wrote, and checked only that (`Vault::write`).
pub fn after_write(state: &AppState) {
    let published = state
        .with_vault_mut(|v| Ok(v.take_published()))
        .unwrap_or_default();
    send_now(state, &published);
}

/// After the watcher took a batch in: what it published (an outside edit)
/// goes at once, as a save's does; with nothing published, a Round is woken
/// only for a change Pairing carries (`wake`: a Border, a picture), not for
/// this app's own writes coming back.
pub fn after_outside_change(state: &AppState, wake: bool) {
    let published = state
        .with_vault_mut(|v| Ok(v.take_published()))
        .unwrap_or_default();
    if wake || !published.is_empty() {
        send_now(state, &published);
    }
}

/// After a merge step, the Vault held: the Scripture pages a round's end
/// created, the one thing a merge publishes, go at once (#306).
pub fn after_merge(state: &AppState, vault: &mut engine::Vault) {
    let published = vault.take_published();
    if !published.is_empty() {
        send_now(state, &published);
    }
}

/// The documents Pairing fetched that are still to merge, as the merge queue
/// takes a batch.
pub fn landed(state: &AppState) -> Landed {
    let node = state.p2p.lock().ok().and_then(|g| g.clone());
    node.map(|n| n.landed()).unwrap_or_default()
}

/// After a batch of the merge queue: the documents Pairing fetched among
/// `files` (or all, after a full comparison) that were in `landed` are done
/// (#310), and the sync state says it changed.
pub fn merged(state: &AppState, landed: &Landed, files: &[engine::sync::Arrived], full: bool) {
    let node = state.p2p.lock().ok().and_then(|g| g.clone());
    if let Some(n) = node {
        n.merged(landed, files, full);
        state.sync.changed();
    }
}

/// Send `published` at once and wake every Round, when Pairing runs.
fn send_now(state: &AppState, published: &[String]) {
    let node = state.p2p.lock().ok().and_then(|g| g.clone());
    if let Some(n) = node {
        n.send_now(published);
    }
}

#[tauri::command]
pub async fn pairing_sync_now(state: tauri::State<'_, AppState>) -> CmdResult<PairingStatus> {
    let _ = publish_missing(&state);
    let n = state.p2p.lock().map_err(err)?.clone();
    // The status as it was at the press, then a Round with every Device
    // online: the UI waits until one past `round_started` ends with each.
    Ok(state.sync.status(n.map(|n| n.sync_now())))
}

/// Something local changed: push it to connected peers now.
pub fn notify(state: &AppState) {
    if let Ok(g) = state.p2p.lock() {
        if let Some(n) = g.as_ref() {
            n.notify_changed();
        }
    }
}

// ------------------------------------------------------------------ commands

#[derive(Serialize)]
pub struct InvitePayload {
    pub code: String,
    /// How long the code stays open (#89); the panel hides it after.
    pub expires_in_ms: u64,
}

impl InvitePayload {
    fn of(node: &Node) -> InvitePayload {
        let (invite, left) = node.invite();
        InvitePayload {
            code: invite.encode(),
            expires_in_ms: left.as_millis() as u64,
        }
    }
}

#[tauri::command]
pub async fn pairing_status(state: tauri::State<'_, AppState>) -> CmdResult<PairingStatus> {
    sync_status(&state)
}

#[tauri::command]
pub async fn pairing_invite(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
) -> CmdResult<InvitePayload> {
    let node = ensure_started(&app, &state).await?;
    Ok(InvitePayload::of(&node))
}

#[tauri::command]
pub async fn pairing_revoke_invite(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
) -> CmdResult<InvitePayload> {
    let node = ensure_started(&app, &state).await?;
    node.revoke_invite();
    Ok(InvitePayload::of(&node))
}

/// Join a vault from an Invite: create the vault folder at `path`, open it, and ask to join.
#[tauri::command]
pub async fn pairing_join(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    code: String,
    path: String,
) -> CmdResult<Status> {
    let invite = Invite::decode(&code).ok_or("not a pairing code")?;
    // Refuse a folder that already holds another Vault (ADR 0014). Merging two
    // Vaults is permanent and is never what anyone meant; this is the check
    // whose absence merged a phone's demo vault into the user's own.
    let root = std::path::PathBuf::from(&path);
    if let engine::meta::JoinCheck::Occupied { name, .. } =
        engine::meta::check_join(&root, &invite.vault_id)
    {
        return Err(format!(
            "{} already holds the Vault \"{}\". Joining here would merge the two permanently. Choose another folder.",
            root.display(),
            name
        ));
    }
    stop(&state).await;
    crate::do_open_vault(app.clone(), &state, Some(path))?;
    // The folder is this Vault from here on, whatever it was called locally.
    if let Some(v) = state.vault.lock().map_err(err)?.as_mut() {
        v.adopt_identity(&invite.vault_id, &invite.vault_name)
            .map_err(err)?;
    }
    let node = ensure_started(&app, &state).await?;
    node.join(invite);
    Ok(node.status())
}

#[tauri::command]
pub async fn pairing_approve(
    state: tauri::State<'_, AppState>,
    node: String,
    allow: bool,
) -> CmdResult<bool> {
    let id = parse_node(&node)?;
    let n = state
        .p2p
        .lock()
        .map_err(err)?
        .clone()
        .ok_or("pairing not running")?;
    Ok(n.approve(&id, allow))
}

#[tauri::command]
pub async fn pairing_remove<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    node: String,
) -> CmdResult<()> {
    let id = parse_node(&node)?;
    let n = state
        .p2p
        .lock()
        .map_err(err)?
        .clone()
        .ok_or("pairing not running")?;
    n.remove(&id);
    republish_after_removal(app);
    Ok(())
}

#[tauri::command]
pub async fn pairing_stop(state: tauri::State<'_, AppState>) -> CmdResult<()> {
    stop(&state).await;
    Ok(())
}

#[tauri::command]
pub async fn set_relay(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    url: Option<String>,
) -> CmdResult<()> {
    let url = url.map(|u| u.trim().to_string()).filter(|u| !u.is_empty());
    state.settings.lock().map_err(err)?.relay_url = url;
    state.save_settings()?;
    // Restart with the new relay when running.
    let running = state.p2p.lock().map_err(err)?.is_some();
    if running {
        stop(&state).await;
        ensure_started(&app, &state).await?;
    }
    Ok(())
}

#[tauri::command]
pub fn set_background_sync(state: tauri::State<'_, AppState>, enabled: bool) -> CmdResult<()> {
    state.settings.lock().map_err(err)?.background_sync = enabled;
    state.save_settings()
}

// ---------------------------------------------------------------------- tray

/// Desktop: closing the window hides it while pairing runs; the tray icon brings it back.
#[cfg(desktop)]
pub fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem};
    use tauri::tray::TrayIconBuilder;
    let open = MenuItem::with_id(app, "open", "Open Synesis", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;
    let mut tray = TrayIconBuilder::with_id("main")
        .menu(&menu)
        .tooltip("Synesis")
        .on_menu_event(|app, e| match e.id().as_ref() {
            "open" => show_main(app),
            "quit" => {
                let state = app.state::<AppState>();
                state
                    .quitting
                    .store(true, std::sync::atomic::Ordering::SeqCst);
                // Every Window saves its typing first (spec #35).
                crate::windows::flush_all_then(app, |app| app.exit(0));
            }
            _ => {}
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

#[cfg(desktop)]
pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(engine::windows::MAIN) {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

/// True when the window should hide instead of closing.
#[cfg(desktop)]
pub fn keep_in_background(state: &AppState) -> bool {
    if state.quitting.load(std::sync::atomic::Ordering::SeqCst) {
        return false;
    }
    let bg = state
        .settings
        .lock()
        .map(|s| s.background_sync)
        .unwrap_or(true);
    let running = state.p2p.lock().map(|g| g.is_some()).unwrap_or(false);
    bg && running
}

#[cfg(test)]
mod tests {
    use super::*;
    use engine::document::DocType;
    use engine::turns::FairLock;
    use engine::Vault;
    use std::path::{Path, PathBuf};
    use std::sync::mpsc::{channel, Receiver};
    use std::time::{Duration, Instant};
    use tauri::ipc::{CallbackFn, InvokeBody, InvokeResponse};
    use tauri::test::{mock_builder, mock_context, noop_assets, MockRuntime, INVOKE_KEY};
    use tauri::webview::InvokeRequest;
    use tauri::{App, WebviewWindowBuilder};

    /// Long enough for a loaded CI machine; only a failing test waits it out.
    const PATIENCE: Duration = Duration::from_secs(20);

    /// This Device's Vault, holding `docs` Notes that only `other`, another
    /// Device of the same folder, has published.
    fn vault_published_by_another(dir: &Path, docs: usize) -> (Vault, String, Vec<PathBuf>) {
        let root = dir.join("vault");
        std::fs::create_dir_all(&root).unwrap();
        let open = |d: &str| Vault::open(&root, &dir.join(d), engine::Lang::En).unwrap();
        let mut b = open("other");
        let ids: Vec<String> = (0..docs)
            .map(|i| {
                b.create(
                    DocType::Note,
                    &format!("Note {i}"),
                    &serde_json::Map::new(),
                    "Words.",
                )
                .unwrap()
                .summary
                .id
            })
            .collect();
        let other = b.device_id().unwrap().to_string();
        drop(b);
        let mut a = open("this");
        assert_eq!(a.publish_missing().unwrap(), 0, "already published");
        let mine = root
            .join(engine::vault::HIDDEN_DIR)
            .join("sync")
            .join(a.device_id().unwrap());
        let snapshots = ids.iter().map(|i| mine.join(format!("{i}.loro"))).collect();
        (a, other, snapshots)
    }

    /// The commands a Device is removed with, on a window without a screen.
    fn app(dir: &Path, vault: Vault) -> App<MockRuntime> {
        let app = mock_builder()
            .manage(AppState {
                vault: FairLock::new(Some(vault)),
                merges: engine::merge_queue::MergeQueue::new(),
                announcer: std::sync::Mutex::new(engine::announce::Announcer::new(
                    |d: &engine::index::DocSummary| d.id.as_str(),
                )),
                settings: Default::default(),
                settings_path: dir.join("settings.json"),
                watcher: Default::default(),
                p2p: Default::default(),
                sync: engine::sync_state::SyncState::new(|| {}),
                quitting: Default::default(),
            })
            .invoke_handler(tauri::generate_handler![
                crate::forget_device,
                pairing_remove
            ])
            .build(mock_context(noop_assets()))
            .unwrap();
        WebviewWindowBuilder::new(&app, "main", Default::default())
            .build()
            .unwrap();
        app
    }

    /// Send a command as the interface does. The first receiver hears once
    /// the window's thread is free again, the second gets the answer.
    fn invoke(
        app: &App<MockRuntime>,
        cmd: &str,
        args: serde_json::Value,
    ) -> (Receiver<()>, Receiver<InvokeResponse>) {
        let window = app.get_webview_window("main").unwrap();
        let request = InvokeRequest {
            cmd: cmd.into(),
            callback: CallbackFn(0),
            error: CallbackFn(1),
            url: if cfg!(any(windows, target_os = "android")) {
                "http://tauri.localhost"
            } else {
                "tauri://localhost"
            }
            .parse()
            .unwrap(),
            body: InvokeBody::Json(args),
            headers: Default::default(),
            invoke_key: INVOKE_KEY.to_string(),
        };
        let (free, is_free) = channel();
        let (answer, answered) = channel();
        std::thread::spawn(move || {
            window.on_message(
                request,
                Box::new(move |_, _, response, _, _| {
                    let _ = answer.send(response);
                }),
            );
            let _ = free.send(());
        });
        (is_free, answered)
    }

    fn wait_until(what: &str, mut done: impl FnMut() -> bool) {
        let started = Instant::now();
        while !done() {
            assert!(started.elapsed() < PATIENCE, "never happened: {what}");
            std::thread::sleep(Duration::from_millis(5));
        }
    }

    /// F69: forgetting a Device holds up neither the window nor its own
    /// answer while the documents only that Device had published are
    /// published, however many they are; and they all are, afterwards.
    #[test]
    fn forgetting_a_device_never_holds_up_the_window() {
        let tmp = tempfile::tempdir().unwrap();
        let (vault, other, snapshots) = vault_published_by_another(tmp.path(), 3);
        let theirs = snapshots[0].parent().unwrap().with_file_name(&other);
        let app = app(tmp.path(), vault);
        let state = app.state::<AppState>();

        // The Vault is taken, by a merge step say, when the command comes.
        let held = state.vault.lock().unwrap();
        let (is_free, answered) = invoke(
            &app,
            "forget_device",
            serde_json::json!({ "device": other }),
        );
        is_free
            .recv_timeout(PATIENCE)
            .expect("the window waited for the Vault");
        wait_until("the command asks for the Vault", || {
            state.vault.waiting() == 1
        });

        // Another command asks next: it has the Vault from the moment the
        // Device is gone, so nothing can be published before the answer.
        let (release, released) = channel::<()>();
        let next = app.handle().clone();
        let next = std::thread::spawn(move || {
            let state = next.state::<AppState>();
            let _held = state.vault.lock().unwrap();
            let _ = released.recv();
        });
        wait_until("the next command waits", || state.vault.waiting() == 2);
        drop(held);
        let answer = answered
            .recv_timeout(PATIENCE)
            .expect("the answer waited for the documents to be published");
        assert!(matches!(answer, InvokeResponse::Ok(_)));
        assert!(!theirs.exists(), "the Device's folder is still there");
        assert!(snapshots.iter().all(|s| !s.exists()));

        release.send(()).unwrap();
        next.join().unwrap();
        wait_until("every document is published by this Device", || {
            snapshots.iter().all(|s| s.is_file())
        });
    }

    /// F69: `pairing_remove` answers without waiting for the documents
    /// either, and they are all published afterwards.
    #[test]
    fn removing_a_paired_device_answers_before_its_documents_are_published() {
        let tmp = tempfile::tempdir().unwrap();
        let (vault, other, snapshots) = vault_published_by_another(tmp.path(), 3);
        let (root, local) = (vault.root().to_path_buf(), vault.local_dir().to_path_buf());
        let me = Member {
            node: [0; 32],
            device_id: engine::device_id::DeviceId::parse(vault.device_id().unwrap()).unwrap(),
            name: "This".into(),
            platform: "linux".into(),
        };
        let paired = [7u8; 32];
        let membership = engine::p2p::Membership {
            members: vec![Member {
                node: paired,
                device_id: engine::device_id::DeviceId::parse(&other).unwrap(),
                name: "Other".into(),
                platform: "android".into(),
            }],
            ..Default::default()
        };
        std::fs::write(
            local.join("pairing.json"),
            serde_json::to_string(&membership).unwrap(),
        )
        .unwrap();
        let (tx, _rx) = mpsc::channel(64);
        let node = tauri::async_runtime::block_on(Node::start(
            &root,
            &tmp.path().join("device"),
            &local,
            me,
            Some(String::new()),
            tx,
        ))
        .unwrap();
        let app = app(tmp.path(), vault);
        let state = app.state::<AppState>();
        *state.p2p.lock().unwrap() = Some(node);

        let held = state.vault.lock().unwrap();
        let (_, answered) = invoke(
            &app,
            "pairing_remove",
            serde_json::json!({ "node": hex::encode(paired) }),
        );
        let answer = answered
            .recv_timeout(PATIENCE)
            .expect("the answer waited for the Vault");
        assert!(matches!(answer, InvokeResponse::Ok(_)));
        assert!(snapshots.iter().all(|s| !s.exists()));
        drop(held);
        wait_until("every document is published by this Device", || {
            snapshots.iter().all(|s| s.is_file())
        });
        tauri::async_runtime::block_on(stop(&state));
    }
}
