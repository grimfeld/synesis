//! The app menu on macOS (spec #642). Tauri's default menu there
//! (`Menu::default`) has Close Window on Cmd+W, which closes the Window before
//! the page hears the key. So this is that menu with a Close of its own in
//! Close Window's places: it tells the Window in front (`CLOSE_EVENT`), which
//! closes its tab shown when it has one to close, else itself, as Close Window
//! did (`src/lib/appMenu.ts`). Windows and Linux have no app menu: Ctrl+W
//! reaches the page there.

use tauri::menu::{AboutMetadata, Menu, MenuItem, PredefinedMenuItem, Submenu};
#[cfg(target_os = "macos")]
use tauri::{menu::MenuEvent, Emitter, Manager};
use tauri::{AppHandle, Runtime};

/// The menu's own Close.
pub const CLOSE_ID: &str = "app.close";
/// What Close sends the Window in front. Also `MENU_CLOSE_EVENT` in `src/lib/appMenu.ts`.
#[cfg(target_os = "macos")]
pub const CLOSE_EVENT: &str = "menu:close";

/// Tauri's default macOS menu, Close Window replaced by `CLOSE_ID`.
pub fn app_menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let pkg = app.package_info();
    let config = app.config();
    let about = AboutMetadata {
        name: Some(pkg.name.clone()),
        version: Some(pkg.version.to_string()),
        copyright: config.bundle.copyright.clone(),
        authors: config.bundle.publisher.clone().map(|p| vec![p]),
        ..Default::default()
    };
    let close = || MenuItem::with_id(app, CLOSE_ID, "Close", true, Some("CmdOrCtrl+W"));
    Menu::with_items(
        app,
        &[
            &Submenu::with_items(
                app,
                pkg.name.clone(),
                true,
                &[
                    &PredefinedMenuItem::about(app, None, Some(about))?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::services(app, None)?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::hide(app, None)?,
                    &PredefinedMenuItem::hide_others(app, None)?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::quit(app, None)?,
                ],
            )?,
            &Submenu::with_items(app, "File", true, &[&close()?])?,
            &Submenu::with_items(
                app,
                "Edit",
                true,
                &[
                    &PredefinedMenuItem::undo(app, None)?,
                    &PredefinedMenuItem::redo(app, None)?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::cut(app, None)?,
                    &PredefinedMenuItem::copy(app, None)?,
                    &PredefinedMenuItem::paste(app, None)?,
                    &PredefinedMenuItem::select_all(app, None)?,
                ],
            )?,
            &Submenu::with_items(
                app,
                "View",
                true,
                &[&PredefinedMenuItem::fullscreen(app, None)?],
            )?,
            &Submenu::with_id_and_items(
                app,
                tauri::menu::WINDOW_SUBMENU_ID,
                "Window",
                true,
                &[
                    &PredefinedMenuItem::minimize(app, None)?,
                    &PredefinedMenuItem::maximize(app, None)?,
                    &PredefinedMenuItem::separator(app)?,
                    &close()?,
                ],
            )?,
            &Submenu::with_id_and_items(app, tauri::menu::HELP_SUBMENU_ID, "Help", true, &[])?,
        ],
    )
}

/// The menu's Close: sent to the Window in front, none when no Window is.
#[cfg(target_os = "macos")]
pub fn on_event<R: Runtime>(app: &AppHandle<R>, e: MenuEvent) {
    if e.id().as_ref() != CLOSE_ID {
        return;
    }
    let front = app
        .webview_windows()
        .into_values()
        .find(|w| w.is_focused().unwrap_or(false));
    if let Some(w) = front {
        if let Err(err) = app.emit_to(w.label(), CLOSE_EVENT, ()) {
            eprintln!("could not ask the Window to close: {err}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::menu::MenuItemKind;

    /// Each submenu's title and its items' ids, Close by name, the rest as "-".
    fn shape<R: Runtime>(menu: &Menu<R>) -> Vec<(String, Vec<&'static str>)> {
        let id = |i: &MenuItemKind<R>| {
            if i.id().as_ref() == CLOSE_ID {
                CLOSE_ID
            } else {
                "-"
            }
        };
        menu.items()
            .unwrap()
            .into_iter()
            .filter_map(|m| {
                let sub = m.as_submenu()?;
                Some((
                    sub.text().unwrap(),
                    sub.items().unwrap().iter().map(id).collect(),
                ))
            })
            .collect()
    }

    #[test]
    fn close_takes_close_windows_places_in_the_default_macos_menu() {
        let app = tauri::test::mock_app();
        let name = app.package_info().name.clone();
        let c = CLOSE_ID;
        assert_eq!(
            shape(&app_menu(app.handle()).unwrap()),
            vec![
                (name, vec!["-"; 8]),
                ("File".into(), vec![c]),
                ("Edit".into(), vec!["-"; 7]),
                ("View".into(), vec!["-"]),
                ("Window".into(), vec!["-", "-", "-", c]),
                ("Help".into(), vec![]),
            ]
        );
    }
}
