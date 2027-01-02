//! The browser test build: the engine behind one `invoke(command, args)`
//! export, answering the same commands as the Tauri shell so the React app
//! runs unchanged in a plain browser (`src/lib/webengine.ts`).
//!
//! The page gives this module an in-memory filesystem holding the demo vault
//! at `VAULT` and a scratch `/data` for the index. Nothing persists past a
//! reload. Pairing, native dialogs and the network have no counterpart here;
//! those commands answer with an error or an empty value.

use engine::api;
use engine::scripture::Lang;
use engine::Vault;
use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::{json, Map, Value};
use std::cell::RefCell;
use std::path::Path;

/// Where the page mounts the demo vault; its last component names the Vault.
pub const VAULT: &str = "/Demo vault";
const DATA: &str = "/data";

struct State {
    vault: Option<Vault>,
    /// The shell's `Settings`, kept as JSON: the UI reads it whole and the
    /// web build has nowhere to save it.
    settings: Map<String, Value>,
}

thread_local! {
    static STATE: RefCell<State> = RefCell::new(State {
        vault: None,
        settings: default_settings(),
    });
}

fn default_settings() -> Map<String, Value> {
    let v = json!({
        "vault_path": VAULT,
        "lang": "en",
        "recent": [VAULT],
        "vaults": [],
        "graph_level": null,
        "sync_method": "none",
        "relay_url": null,
        "background_sync": false,
        "check_updates": false,
        "timeline_hidden_types": [],
        "timeline_in_view": true,
        "timeline_hidden_lanes": {},
        "map_books": [],
        "map_mentioned_only": false,
        "map_color_by": null,
        "map_type": "atlas",
        "distance_unit": "kilometres",
        "appearance_mode": "system",
        "text_scale": 1.0,
    });
    match v {
        Value::Object(m) => m,
        _ => unreachable!(),
    }
}

type Res = Result<Value, String>;

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn arg<T: DeserializeOwned>(args: &Value, key: &str) -> Result<T, String> {
    serde_json::from_value(args.get(key).cloned().unwrap_or(Value::Null))
        .map_err(|e| format!("bad argument {key}: {e}"))
}

fn ok<T: Serialize>(v: T) -> Res {
    serde_json::to_value(v).map_err(err)
}

fn unavailable(cmd: &str) -> Res {
    Err(format!("{cmd} is not available in the web test build"))
}

impl State {
    fn vault(&self) -> Result<&Vault, String> {
        self.vault.as_ref().ok_or_else(|| "no vault open".into())
    }
    fn vault_mut(&mut self) -> Result<&mut Vault, String> {
        self.vault.as_mut().ok_or_else(|| "no vault open".into())
    }
    fn lang(&self) -> Lang {
        self.settings
            .get("lang")
            .cloned()
            .and_then(|l| serde_json::from_value(l).ok())
            .unwrap_or_default()
    }
    fn set(&mut self, key: &str, value: Value) {
        self.settings.insert(key.into(), value);
    }

    fn open(&mut self, path: Option<String>) -> Res {
        let path = path.unwrap_or_else(|| VAULT.into());
        self.vault = None;
        api::prepare_vault_folder(Path::new(&path)).map_err(err)?;
        let vault = Vault::open(&path, Path::new(DATA), self.lang()).map_err(err)?;
        let info = vault.info().map_err(err)?;
        self.vault = Some(vault);
        self.set("vault_path", json!(path));
        self.set(
            "vaults",
            json!([{ "id": info.meta.id, "name": info.meta.name, "path": path }]),
        );
        ok(info)
    }

    fn dispatch(&mut self, cmd: &str, a: Value) -> Res {
        match cmd {
            "get_settings" => ok(&self.settings),
            "set_language" => {
                let lang: Lang = arg(&a, "lang")?;
                self.set("lang", ok(lang)?);
                if let Some(v) = self.vault.as_mut() {
                    v.set_lang(lang);
                }
                ok(())
            }
            "set_device_appearance" => {
                self.set("appearance_mode", arg(&a, "mode")?);
                let scale: f64 = arg(&a, "textScale")?;
                self.set("text_scale", json!(scale.clamp(0.75, 2.0)));
                ok(())
            }
            "set_graph_level" => {
                self.set(
                    "graph_level",
                    a.get("level").cloned().unwrap_or(Value::Null),
                );
                ok(())
            }
            "set_timeline_filters" => {
                self.set("timeline_hidden_types", arg(&a, "hiddenTypes")?);
                self.set("timeline_in_view", arg(&a, "inView")?);
                self.set("timeline_all_event_lines", arg(&a, "eventLines")?);
                ok(())
            }
            "set_timeline_hidden_lanes" => {
                let mut all: api::HiddenLanes = self
                    .settings
                    .get("timeline_hidden_lanes")
                    .cloned()
                    .and_then(|v| serde_json::from_value(v).ok())
                    .unwrap_or_default();
                let vault_id: String = arg(&a, "vaultId")?;
                api::set_hidden_lanes(&mut all, &vault_id, arg(&a, "ids")?);
                self.set("timeline_hidden_lanes", ok(all)?);
                ok(())
            }
            // The wheel hint is shown once per Device (#382); missing = not seen.
            "set_timeline_wheel_hint_seen" => {
                let seen: bool = arg(&a, "seen")?;
                self.set("timeline_wheel_hint_seen", json!(seen));
                ok(())
            }
            // The folded Timeline sections, by kind (spec #384); missing = none.
            "set_timeline_folded_sections" => {
                let kinds: Vec<String> = arg(&a, "kinds")?;
                self.set("timeline_folded_sections", json!(kinds));
                ok(())
            }
            "set_map_filters" => {
                self.set("map_books", arg(&a, "books")?);
                self.set("map_mentioned_only", arg(&a, "mentionedOnly")?);
                self.set(
                    "map_color_by",
                    a.get("colorBy").cloned().unwrap_or(Value::Null),
                );
                ok(())
            }
            "set_map_type" => {
                let map_type: api::MapType = arg(&a, "mapType")?;
                self.set("map_type", ok(map_type)?);
                ok(())
            }
            "set_distance_unit" => {
                let unit: api::DistanceUnit = arg(&a, "unit")?;
                self.set("distance_unit", ok(unit)?);
                ok(())
            }
            "set_sync_method" => {
                self.set(
                    "sync_method",
                    a.get("method").cloned().unwrap_or(Value::Null),
                );
                ok(())
            }
            "set_background_sync" => ok(()),
            "set_check_updates" => ok(()),
            "pairing_status" => ok(Value::Null),
            "sync_status" => ok(self.vault()?.devices()),
            "sync_locations" => ok(json!({
                "platform": "web",
                "home": "/",
                "can_pick_folder": false,
                "app_decides_path": true,
                "storage": { "needed": false, "granted": true },
                "locations": [],
                "found": [],
            })),
            "storage_access" | "request_storage_access" => {
                ok(json!({ "needed": false, "granted": true }))
            }
            "hidden_vaults" => ok(Vec::<String>::new()),
            "suggest_vault_path" => {
                let name: String = arg(&a, "name")?;
                ok(format!("/{}", name.trim()))
            }
            "open_vault" => self.open(arg(&a, "path")?),
            "close_vault" => {
                self.vault = None;
                self.set("vault_path", Value::Null);
                ok(())
            }
            "forget_vault" => {
                self.set("vaults", json!([]));
                ok(Vec::<Value>::new())
            }
            "rename_vault" => {
                let name: String = arg(&a, "name")?;
                let v = self.vault_mut()?;
                v.set_name(&name).map_err(err)?;
                let info = v.info().map_err(err)?;
                self.set(
                    "vaults",
                    json!([{ "id": info.meta.id, "name": info.meta.name, "path": VAULT }]),
                );
                ok(info)
            }
            "forget_device" => {
                let device: String = arg(&a, "device")?;
                let v = self.vault_mut()?;
                v.forget_device(&device).map_err(err)?;
                ok(v.devices())
            }
            "vault_info" => ok(self.vault()?.info().map_err(err)?),
            "rescan" => ok(self.vault_mut()?.scan().map_err(err)?),
            "query" => ok(self.vault()?.query(arg(&a, "query")?).map_err(err)?),
            "list_folders" => ok(self.vault()?.folders(arg(&a, "docType")?).map_err(err)?),
            "create_folder" => {
                let (doc_type, parent, name): (engine::document::DocType, String, String) =
                    (arg(&a, "docType")?, arg(&a, "parent")?, arg(&a, "name")?);
                ok(self
                    .vault_mut()?
                    .create_folder(doc_type, &parent, &name)
                    .map_err(err)?)
            }
            "move_document" => {
                let (id, into): (String, String) = (arg(&a, "id")?, arg(&a, "into")?);
                let v = self.vault_mut()?;
                let view = v.move_document(&id, &into).map_err(err)?;
                ok(api::payload(v, view))
            }
            "rename_folder" => {
                let (doc_type, path, name): (engine::document::DocType, String, String) =
                    (arg(&a, "docType")?, arg(&a, "path")?, arg(&a, "name")?);
                ok(self
                    .vault_mut()?
                    .rename_folder(doc_type, &path, &name)
                    .map_err(err)?)
            }
            "move_folder" => {
                let (doc_type, path, into): (engine::document::DocType, String, String) =
                    (arg(&a, "docType")?, arg(&a, "path")?, arg(&a, "into")?);
                ok(self
                    .vault_mut()?
                    .move_folder(doc_type, &path, &into)
                    .map_err(err)?)
            }
            "delete_folder" => {
                let (doc_type, path): (engine::document::DocType, String) =
                    (arg(&a, "docType")?, arg(&a, "path")?);
                ok(self
                    .vault_mut()?
                    .delete_folder(doc_type, &path)
                    .map_err(err)?)
            }
            "get_document" => {
                let v = self.vault()?;
                let view = v.read(&arg::<String>(&a, "id")?).map_err(err)?;
                ok(api::payload(v, view))
            }
            "save_document" => {
                let (id, text): (String, String) = (arg(&a, "id")?, arg(&a, "text")?);
                let base: Option<String> = arg(&a, "base")?;
                let v = self.vault_mut()?;
                let saved = v.write_from(&id, &text, base.as_deref()).map_err(err)?;
                ok(api::payload(v, saved.view))
            }
            "create_document" => {
                let fields: Option<Map<String, Value>> = arg(&a, "fields")?;
                let body: Option<String> = arg(&a, "body")?;
                let folder: Option<String> = arg(&a, "folder")?;
                let (doc_type, title): (engine::document::DocType, String) =
                    (arg(&a, "docType")?, arg(&a, "title")?);
                let v = self.vault_mut()?;
                let view = v
                    .create_in(
                        doc_type,
                        folder.as_deref(),
                        &title,
                        &fields.unwrap_or_default(),
                        body.as_deref().unwrap_or(""),
                    )
                    .map_err(err)?;
                ok(api::payload(v, view))
            }
            "rename_document" => {
                let (id, title): (String, String) = (arg(&a, "id")?, arg(&a, "title")?);
                let v = self.vault_mut()?;
                let view = v.rename(&id, &title).map_err(err)?;
                ok(api::payload(v, view))
            }
            "duplicate_composition" => {
                let (id, title): (String, String) = (arg(&a, "id")?, arg(&a, "title")?);
                let v = self.vault_mut()?;
                let view = v.duplicate(&id, &title).map_err(err)?;
                ok(api::payload(v, view))
            }
            "delete_document" => ok(self
                .vault_mut()?
                .delete(&arg::<String>(&a, "id")?)
                .map_err(err)?),
            "resolve_link" => ok(self
                .vault()?
                .resolve(&arg::<String>(&a, "target")?)
                .map_err(err)?),
            "resolve_many" => {
                let targets: Vec<String> = arg(&a, "targets")?;
                let v = self.vault()?;
                let out: engine::Result<Vec<_>> = targets.iter().map(|t| v.resolve(t)).collect();
                ok(out.map_err(err)?)
            }
            "names" => ok(api::names(self.vault()?).map_err(err)?),
            "linkables" => {
                let (id, text): (String, String) = (arg(&a, "id")?, arg(&a, "text")?);
                ok(api::linkables(self.vault()?, &id, &text).map_err(err)?)
            }
            "named_places" => {
                let text: String = arg(&a, "text")?;
                ok(api::named_places(self.vault()?, &text).map_err(err)?)
            }
            "hide_named_place" => {
                let name: String = arg(&a, "name")?;
                ok(api::hide_named_place(self.vault()?, &name).map_err(err)?)
            }
            "show_named_place" => {
                let name: String = arg(&a, "name")?;
                ok(api::show_named_place(self.vault()?, &name).map_err(err)?)
            }
            "link_mentions" => {
                let target: String = arg(&a, "targetId")?;
                let mentions: Vec<api::MentionRef> = arg(&a, "mentions")?;
                ok(api::link_mentions(self.vault_mut()?, &target, &mentions))
            }
            "save_border" => {
                let (id, corners): (String, Vec<[f64; 2]>) = (arg(&a, "id")?, arg(&a, "corners")?);
                ok(api::save_border(self.vault_mut()?, &id, &corners).map_err(err)?)
            }
            "import_border" => {
                let (id, name, text): (String, String, String) =
                    (arg(&a, "id")?, arg(&a, "fileName")?, arg(&a, "text")?);
                ok(api::import_border(self.vault_mut()?, &id, &name, &text).map_err(err)?)
            }
            "use_rough_border" => {
                let id: String = arg(&a, "id")?;
                ok(api::use_rough_border(self.vault_mut()?, &id).map_err(err)?)
            }
            "delete_border" => {
                let id: String = arg(&a, "id")?;
                ok(api::delete_border(self.vault_mut()?, &id).map_err(err)?)
            }
            "fill_kinds" => {
                let fills: Vec<engine::vault::KindSuggestion> = arg(&a, "fills")?;
                ok(self.vault_mut()?.fill_kinds(&fills))
            }
            "link_places" => {
                let picks: Vec<engine::place_links::PlacePick> = arg(&a, "picks")?;
                ok(self.vault_mut()?.link_places(&picks))
            }
            "undo_link_places" => {
                let linked: Vec<engine::place_links::LinkedPlace> = arg(&a, "linked")?;
                ok(self.vault_mut()?.undo_link_places(&linked))
            }
            "undo_link_mentions" => {
                let texts: Vec<(String, String)> = arg(&a, "texts")?;
                ok(self.vault_mut()?.restore_texts(&texts).map_err(err)?)
            }
            "merge_preview" => {
                let (keep, other): (String, String) = (arg(&a, "keep")?, arg(&a, "other")?);
                let choices: Option<engine::vault::MergeChoices> = arg(&a, "choices")?;
                ok(self
                    .vault()?
                    .merge_preview_with(&keep, &other, &choices.unwrap_or_default())
                    .map_err(err)?)
            }
            "merge_places" => {
                let (keep, other): (String, String) = (arg(&a, "keep")?, arg(&a, "other")?);
                let choices: engine::vault::MergeChoices = arg(&a, "choices")?;
                ok(self
                    .vault_mut()?
                    .merge_places_outcome(&keep, &other, &choices)
                    .map_err(err)?)
            }
            "undo_merge" => {
                let undo: engine::vault::MergeUndo = arg(&a, "undo")?;
                ok(self.vault_mut()?.undo_merge(&undo).map_err(err)?)
            }
            "ensure_scripture_page" => {
                let v = self.vault_mut()?;
                ok(api::ensure_scripture_page(
                    v,
                    arg(&a, "book")?,
                    arg(&a, "chapter")?,
                    arg(&a, "verse")?,
                )
                .map_err(err)?)
            }
            "property_schema" => ok(self.vault()?.property_schema()),
            "set_property_type" => {
                let (name, t): (String, engine::properties::PropertyType) =
                    (arg(&a, "name")?, arg(&a, "propType")?);
                ok(self.vault_mut()?.set_property_type(&name, t).map_err(err)?)
            }
            "skins" => ok(engine::skin::list(self.vault()?.root())),
            "save_skin" => {
                let skin: engine::skin::Skin = arg(&a, "skin")?;
                ok(engine::skin::save(self.vault()?.root(), skin).map_err(err)?)
            }
            "delete_skin" => {
                let id: String = arg(&a, "id")?;
                ok(engine::skin::delete(self.vault()?.root(), &id).map_err(err)?)
            }
            "appearance" => ok(engine::skin::appearance(self.vault()?.root())),
            "place_kinds" => ok(engine::place_kinds::list(self.vault()?.root())),
            "place_duplicates" => ok(self.vault()?.place_duplicates().map_err(err)?),
            "mark_not_same_places" => {
                let (x, y): (String, String) = (arg(&a, "a")?, arg(&a, "b")?);
                let root = self.vault()?.root().to_path_buf();
                ok(engine::place_duplicates::mark_not_same(&root, &x, &y).map_err(err)?)
            }
            "set_place_kinds" => {
                let kinds: Vec<engine::place_kinds::CustomKind> = arg(&a, "kinds")?;
                ok(engine::place_kinds::save(self.vault()?.root(), &kinds).map_err(err)?)
            }
            "set_appearance" => {
                let ap: engine::skin::Appearance = arg(&a, "appearance")?;
                ok(engine::skin::set_appearance(self.vault()?.root(), &ap).map_err(err)?)
            }
            "gazetteer" => {
                let (q, limit, page): (String, Option<usize>, Option<String>) =
                    (arg(&a, "query")?, arg(&a, "limit")?, arg(&a, "page")?);
                ok(
                    engine::api::gazetteer(self.vault()?, &q, limit.unwrap_or(8), page.as_deref())
                        .map_err(err)?,
                )
            }
            "place_verses" => ok(engine::api::place_verses(
                self.vault()?,
                &arg::<String>(&a, "id")?,
            )
            .map_err(err)?),
            "place_sites" => ok(engine::api::place_sites(&arg::<String>(&a, "fm")?)),
            "edit_place_sites" => ok(engine::api::edit_place_sites(
                &arg::<String>(&a, "fm")?,
                &arg(&a, "edit")?,
            )),
            "artifact_facts" => ok(engine::api::artifact_facts(
                &arg::<String>(&a, "fm")?,
                self.lang(),
            )),
            "versions" => ok(self
                .vault_mut()?
                .versions(&arg::<String>(&a, "id")?)
                .map_err(err)?),
            "save_version" => {
                let (id, label): (String, String) = (arg(&a, "id")?, arg(&a, "label")?);
                ok(self.vault_mut()?.save_version(&id, &label).map_err(err)?)
            }
            "delete_version" => {
                let (id, key): (String, String) = (arg(&a, "id")?, arg(&a, "key")?);
                ok(self.vault_mut()?.delete_version(&id, &key).map_err(err)?)
            }
            "text_at" => {
                let (id, f): (String, String) = (arg(&a, "id")?, arg(&a, "frontier")?);
                ok(self.vault_mut()?.text_at(&id, &f).map_err(err)?)
            }
            "history" => ok(self
                .vault_mut()?
                .history(&arg::<String>(&a, "id")?)
                .map_err(err)?),
            "get_board" => ok(self
                .vault_mut()?
                .read_board(&arg::<String>(&a, "id")?)
                .map_err(err)?),
            "save_board" => {
                let (id, board): (String, engine::canvas::Canvas) =
                    (arg(&a, "id")?, arg(&a, "board")?);
                ok(self.vault_mut()?.write_board(&id, &board).map_err(err)?)
            }
            "get_dashboard" => ok(self
                .vault_mut()?
                .read_dashboard(&arg::<String>(&a, "id")?)
                .map_err(err)?),
            "save_dashboard" => {
                let (id, dashboard): (String, engine::dashboard::Dashboard) =
                    (arg(&a, "id")?, arg(&a, "dashboard")?);
                ok(self
                    .vault_mut()?
                    .write_dashboard(&id, &dashboard)
                    .map_err(err)?)
            }
            "board_at" => {
                let (id, f): (String, String) = (arg(&a, "id")?, arg(&a, "frontier")?);
                ok(self.vault_mut()?.board_at(&id, &f).map_err(err)?)
            }
            "read_attachment" => {
                use base64::Engine as _;
                let path: String = arg(&a, "path")?;
                let media = engine::attachments::media_type(&path)
                    .ok_or_else(|| format!("not an image: {path}"))?;
                let abs =
                    engine::attachments::safe_relative(self.vault()?.root(), &path).map_err(err)?;
                let bytes = std::fs::read(abs).map_err(err)?;
                let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
                ok(format!("data:{media};base64,{b64}"))
            }
            "attach_picture" => {
                let (title, name, data): (String, String, String) =
                    (arg(&a, "title")?, arg(&a, "name")?, arg(&a, "data")?);
                ok(api::attach_picture(self.vault()?.root(), &title, &name, &data).map_err(err)?)
            }
            "read_picture" => ok(api::read_picture(
                self.vault()?.root(),
                &arg::<String>(&a, "target")?,
            )
            .map_err(err)?),
            "find_source_by_url" => ok(self
                .vault()?
                .find_by_url(&arg::<String>(&a, "url")?)
                .map_err(err)?),
            "detect_passages" => ok(api::detect_passages(
                &arg::<String>(&a, "text")?,
                self.lang(),
            )),
            "read_date" => ok(api::read_date(
                &arg::<String>(&a, "text")?,
                arg(&a, "language")?,
            )),
            "date_words" => ok(api::date_words(arg(&a, "language")?)),
            "write_date" => ok(api::write_date(
                &arg(&a, "pick")?,
                arg(&a, "language")?,
                &arg::<String>(&a, "previousText")?,
            )),
            "books" => ok(api::books(self.lang())),
            "hidden_dir" => ok(engine::vault::HIDDEN_DIR),
            "ui_log" => ok(()),
            other => unavailable(other),
        }
    }
}

/// Run one command. `args` is the JSON object the UI passed to `invoke`.
pub fn invoke(cmd: &str, args: &str) -> Result<String, String> {
    let args: Value = serde_json::from_str(args).unwrap_or(json!({}));
    STATE
        .with(|s| s.borrow_mut().dispatch(cmd, args))
        .map(|v| v.to_string())
}

// ---- the ABI `wasmEngine.ts` calls ---------------------------------------------
//
// Strings cross as (pointer, length) pairs in this module's memory. The page
// allocates the command and its arguments with `web_alloc`; `web_invoke`
// answers with a pointer to a buffer laid out as [status u8][len u32 LE][json],
// status 0 for success and 1 for an error, which the page frees with
// `web_free`.

fn layout(len: usize) -> std::alloc::Layout {
    // Never zero-sized: `alloc` must not be asked for nothing.
    std::alloc::Layout::array::<u8>(len.max(1)).expect("buffer too large")
}

#[no_mangle]
pub extern "C" fn web_alloc(len: usize) -> *mut u8 {
    unsafe { std::alloc::alloc(layout(len)) }
}

/// # Safety
/// `ptr` and `len` must come from `web_alloc`, or from `web_invoke` with
/// `len` the 5 header bytes plus the JSON length.
#[no_mangle]
pub unsafe extern "C" fn web_free(ptr: *mut u8, len: usize) {
    std::alloc::dealloc(ptr, layout(len));
}

/// # Safety
/// Both pairs must point at UTF-8 written into buffers from `web_alloc`.
#[no_mangle]
pub unsafe extern "C" fn web_invoke(
    cmd_ptr: *const u8,
    cmd_len: usize,
    args_ptr: *const u8,
    args_len: usize,
) -> *mut u8 {
    let text = |p, n| String::from_utf8_lossy(std::slice::from_raw_parts(p, n)).into_owned();
    let (cmd, args) = (text(cmd_ptr, cmd_len), text(args_ptr, args_len));
    let (status, body) = match invoke(&cmd, &args) {
        Ok(json) => (0u8, json),
        Err(e) => (1u8, Value::String(e).to_string()),
    };
    let len = 5 + body.len();
    let ptr = web_alloc(len);
    let out = std::slice::from_raw_parts_mut(ptr, len);
    out[0] = status;
    out[1..5].copy_from_slice(&(body.len() as u32).to_le_bytes());
    out[5..].copy_from_slice(body.as_bytes());
    ptr
}

#[cfg(test)]
mod tests {
    use super::*;

    fn state() -> State {
        State {
            vault: None,
            settings: default_settings(),
        }
    }

    #[test]
    fn hidden_lanes_are_kept_for_the_session_per_vault() {
        let mut s = state();
        assert_eq!(s.settings["timeline_hidden_lanes"], json!({}));
        s.dispatch(
            "set_timeline_hidden_lanes",
            json!({ "vaultId": "a", "ids": ["paul", "moses"] }),
        )
        .unwrap();
        s.dispatch(
            "set_timeline_hidden_lanes",
            json!({ "vaultId": "b", "ids": ["ruth"] }),
        )
        .unwrap();
        let st = s.dispatch("get_settings", Value::Null).unwrap();
        assert_eq!(
            st["timeline_hidden_lanes"],
            json!({ "a": ["paul", "moses"], "b": ["ruth"] })
        );
        s.dispatch(
            "set_timeline_hidden_lanes",
            json!({ "vaultId": "a", "ids": [] }),
        )
        .unwrap();
        let st = s.dispatch("get_settings", Value::Null).unwrap();
        assert_eq!(st["timeline_hidden_lanes"], json!({ "b": ["ruth"] }));
    }

    #[test]
    fn the_wheel_hint_starts_unseen_and_stays_seen_for_the_session() {
        let mut s = state();
        // Missing means not seen, as in an older settings file.
        let st = s.dispatch("get_settings", Value::Null).unwrap();
        assert_eq!(st.get("timeline_wheel_hint_seen"), None);
        s.dispatch("set_timeline_wheel_hint_seen", json!({ "seen": true }))
            .unwrap();
        let st = s.dispatch("get_settings", Value::Null).unwrap();
        assert_eq!(st["timeline_wheel_hint_seen"], json!(true));
    }

    #[test]
    fn no_section_starts_folded_and_the_folded_ones_stay_for_the_session() {
        let mut s = state();
        // Missing means none folded, as in an older settings file.
        let st = s.dispatch("get_settings", Value::Null).unwrap();
        assert_eq!(st.get("timeline_folded_sections"), None);
        s.dispatch(
            "set_timeline_folded_sections",
            json!({ "kinds": ["place", "concept"] }),
        )
        .unwrap();
        let st = s.dispatch("get_settings", Value::Null).unwrap();
        assert_eq!(st["timeline_folded_sections"], json!(["place", "concept"]));
    }

    #[test]
    fn event_lines_start_off_and_stay_on_once_turned_on() {
        let mut s = state();
        // Missing means off, as in a settings file from before spec #384.
        let st = s.dispatch("get_settings", Value::Null).unwrap();
        assert_eq!(st.get("timeline_all_event_lines"), None);
        assert_eq!(st.get("timeline_event_lines"), None);
        s.dispatch(
            "set_timeline_filters",
            json!({ "hiddenTypes": [], "inView": true, "eventLines": true }),
        )
        .unwrap();
        let st = s.dispatch("get_settings", Value::Null).unwrap();
        assert_eq!(st["timeline_all_event_lines"], json!(true));
    }

    #[test]
    fn the_map_type_starts_as_atlas_and_keeps_the_choice() {
        let mut s = state();
        let st = s.dispatch("get_settings", Value::Null).unwrap();
        assert_eq!(st["map_type"], json!("atlas"));
        s.dispatch("set_map_type", json!({ "mapType": "topographic" }))
            .unwrap();
        let st = s.dispatch("get_settings", Value::Null).unwrap();
        assert_eq!(st["map_type"], json!("topographic"));
        // A type the app does not know is refused and changes nothing.
        assert!(s
            .dispatch("set_map_type", json!({ "mapType": "street" }))
            .is_err());
        let st = s.dispatch("get_settings", Value::Null).unwrap();
        assert_eq!(st["map_type"], json!("topographic"));
    }

    #[test]
    fn distances_start_in_kilometres_and_keep_the_choice() {
        let mut s = state();
        let st = s.dispatch("get_settings", Value::Null).unwrap();
        assert_eq!(st["distance_unit"], json!("kilometres"));
        s.dispatch("set_distance_unit", json!({ "unit": "miles" }))
            .unwrap();
        let st = s.dispatch("get_settings", Value::Null).unwrap();
        assert_eq!(st["distance_unit"], json!("miles"));
        assert!(s
            .dispatch("set_distance_unit", json!({ "unit": "leagues" }))
            .is_err());
        let st = s.dispatch("get_settings", Value::Null).unwrap();
        assert_eq!(st["distance_unit"], json!("miles"));
    }
}
