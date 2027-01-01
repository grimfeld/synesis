// The desktop app's menu on macOS (spec #642; `src-tauri/src/menu.rs`). The
// menu takes its shortcuts before the page does, so its Close, on Cmd+W, no
// longer closes the Window itself: it tells the Window in front, which closes
// its tab shown when it has one to close, else itself, as Close Window did.
//
// A Command the menu holds (`inAppMenu`) runs from the menu there, and the
// window's keydown leaves its key alone, so one Cmd+W never closes twice.
// Elsewhere (Windows, Linux, the web build) there is no such menu and the
// keydown runs it as any other shortcut.
import { useEffect, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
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
 * Run the menu's Commands when the menu asks, in the desktop app on macOS.
 * Closing the Window goes the way the window's close button does: the main
 * Window hides or quits in the shell, a secondary one saves first (`windows.ts`).
 */
export function useAppMenuCommands(commands: Command[]): void {
  const latest = useRef(commands);
  latest.current = commands;
  useEffect(() => {
    if (!appMenuHoldsKeys()) return;
    const unlisten = listen(MENU_CLOSE_EVENT, () =>
      menuClose(latest.current, () => void getCurrentWindow().close().catch(console.error)),
    );
    return () => void unlisten.then((f) => f()).catch(console.error);
  }, []);
}
