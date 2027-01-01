// The macOS app menu's Close (spec #642): Cmd+W closes the tab shown, else the
// Window, as the menu's Close Window did. Vitest: `npm run test:unit`.
import { describe, expect, it, vi } from "vitest";
import { appMenuHoldsKeys, keyedInWindow, menuClose } from "@/lib/appMenu";
import type { Command } from "@/lib/commands";

const command = (id: string, run = vi.fn()): Command => ({ id, title: id, group: "navigate", run });

describe("the app menu's Close", () => {
  it("closes the tab shown when there is one to close", () => {
    const closeTab = command("tab.close");
    const closeWindow = vi.fn();
    menuClose([command("tab.new"), closeTab], closeWindow);
    expect(closeTab.run).toHaveBeenCalledOnce();
    expect(closeWindow).not.toHaveBeenCalled();
  });

  it("closes the Window with one tab left", () => {
    const closeWindow = vi.fn();
    menuClose([command("tab.new")], closeWindow);
    expect(closeWindow).toHaveBeenCalledOnce();
  });
});

describe("who takes a menu's shortcut", () => {
  const close = { ...command("tab.close"), shortcut: "Mod+W", inAppMenu: true };

  it("the menu, in the desktop app on macOS", () => {
    expect(appMenuHoldsKeys({ mac: true, desktop: true })).toBe(true);
    expect(keyedInWindow(close, true)).toBe(false);
  });

  it("the window's keydown everywhere else, and for every other Command", () => {
    expect(appMenuHoldsKeys({ mac: true, desktop: false })).toBe(false);
    expect(appMenuHoldsKeys({ mac: false, desktop: true })).toBe(false);
    expect(keyedInWindow(close, false)).toBe(true);
    expect(keyedInWindow({ ...command("tab.new"), shortcut: "Mod+T" }, true)).toBe(true);
  });
});
