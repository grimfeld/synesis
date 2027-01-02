// The desktop app's menu on macOS (spec #642; `src-tauri/src/menu.rs`). The
// menu takes its shortcuts before the page does, so its Close, on Cmd+W, no
// longer closes the Window itself: it tells the Window in front, which closes
// its tab shown when it has one to close, else itself, as Close Window did.
// Each Window listens for it on itself only: a listener on every target would
// hear the Close sent to another Window too.
//
// A Command the menu holds (`inAppMenu`) runs from the menu there, and the
// window's keydown leaves its key alone, so one Cmd+W never closes twice.
// Elsewhere (Windows, Linux, the web build) there is no such menu and the
// keydown runs it as any other shortcut.
import { useEffect, useRef, type RefObject } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { IS_MAC } from "@/lib/keys";
import { windowsOffered } from "@/lib/windows";
import type { Command } from "@/lib/commands";

/** What the menu's Close sends the Window in front. Also `menu::CLOSE_EVENT`. */
export const MENU_CLOSE_EVENT = "menu:close";

/** Whether the app menu holds its Commands' shortcuts: the desktop app on macOS. */
export function appMenuHoldsKeys(o = { mac: IS_MAC, desktop: windowsOffered() }): boolean {
  return o.mac && o.desktop;
}

/** Whether the window's keydown runs `c` from its shortcut. */
export function keyedInWindow(c: Command, menuHoldsKeys = appMenuHoldsKeys()): boolean {
  return !(c.inAppMenu && menuHoldsKeys);
}

/** The menu's Close: the tab shown when there is one to close, else the Window. */
export function menuClose(commands: Command[], closeWindow: () => void): void {
  const closeTab = commands.find((c) => c.id === "tab.close");
  if (closeTab) closeTab.run();
  else closeWindow();
}

/**
 * Listen to the menu's Close, in the desktop app on macOS, from the moment the
 * Window starts: before a Vault is open too, when Close closes the Window.
 * The returned ref holds the Commands it runs, filled once a Vault is open
 * (`Shortcuts` in `App.tsx`) and empty until then or during a Delivery.
 * Closing the Window goes the way the window's close button does: the main
 * Window hides or quits in the shell, a secondary one saves first (`windows.ts`).
 * The shell closes it (`close_window`), so the page needs no permission to
 * close a Window itself (`src-tauri/capabilities/` stays as it was).
 */
export function useAppMenu(): RefObject<Command[]> {
  const commands = useRef<Command[]>([]);
  useEffect(() => {
    if (!appMenuHoldsKeys()) return;
    // The shell sends it to the Window in front by label (`emit_to`): heard
    // here only when listening on this Window, not on every target.
    const unlisten = getCurrentWebviewWindow().listen(MENU_CLOSE_EVENT, () =>
      menuClose(commands.current, () => void invoke("close_window").catch(console.error)),
    );
    return () => void unlisten.then((f) => f()).catch(console.error);
  }, []);
  return commands;
}
