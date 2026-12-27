//! Pairing (ADR 0008): runs the engine's peer-to-peer node for the open vault,
//! forwards its events to the UI as `pairing:event`, and keeps the desktop
//! app alive in the tray so a closed window still syncs.
use crate::{err, AppState, CmdResult};
use engine::p2p::{Event, Invite, Member, Node, NodeId, Status};
use serde::Serialize;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::mpsc;

fn parse_node(hex_id: &str) -> CmdResult<NodeId> {
    let bytes = hex::decode(hex_id).map_err(err)?;
    <[u8; 32]>::try_from(bytes).map_err(|_| "bad node id".to_string())
}

/// Start the node for the open vault (no-op when already running).
pub async fn ensure_started(app: &AppHandle, state: &AppState) -> CmdResult<Arc<Node>> {
    if let Some(n) = state.p2p.lock().map_err(err)?.clone() {
        return Ok(n);
    }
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
        let paired = (|| -> CmdResult<bool> {
            let root = state.with_vault(|v| Ok(v.root().to_path_buf()))?;
            let data_dir = app.path().app_data_dir().map_err(err)?;
            let local = engine::vault::local_dir_for(&data_dir, &root);
            Ok(local.join("pairing.json").exists())
        })()
        .unwrap_or(false);
        if paired {
            // Damaged pairing data leaves sync paused (#66); say so rather
            // than failing quietly.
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
}

/// Publish a snapshot of every document no trusted Device has published,
/// in the short steps merges take, so commands get the Vault in between.
fn publish_missing(state: &AppState) -> CmdResult<usize> {
    engine::turns::publish_in_steps(
        &state.vault,
        engine::turns::MERGE_STEP,
        |v| v.as_mut(),
        |_| {},
    )
    .map_err(err)
}

/// After a Device was removed (`pairing_remove`, `forget_device`): publish,
/// in steps, the documents only it had published, then push. The removal
/// itself stands whatever this meets, so a failure is logged, not returned.
pub fn republish_after_removal(state: &AppState) {
    if let Err(e) =
        engine::api::republish_after_removal(&state.vault, |v| v.as_mut(), || notify(state))
    {
        eprintln!("the removed Device's documents could not be published: {e}");
    }
}

/// After a document was written: push. The save itself published the
/// snapshot of what it wrote, and checked only that (`Vault::write`).
pub fn after_write(state: &AppState) {
    notify(state);
}

#[tauri::command]
pub async fn pairing_sync_now(state: tauri::State<'_, AppState>) -> CmdResult<Option<Status>> {
    let _ = publish_missing(&state);
    let n = state.p2p.lock().map_err(err)?.clone();
    Ok(n.map(|n| {
        n.notify_changed();
        n.status()
    }))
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
pub async fn pairing_status(state: tauri::State<'_, AppState>) -> CmdResult<Option<Status>> {
    Ok(state.p2p.lock().map_err(err)?.as_ref().map(|n| n.status()))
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
pub async fn pairing_remove(state: tauri::State<'_, AppState>, node: String) -> CmdResult<()> {
    let id = parse_node(&node)?;
    let n = state
        .p2p
        .lock()
        .map_err(err)?
        .clone()
        .ok_or("pairing not running")?;
    n.remove(&id);
    republish_after_removal(&state);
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
