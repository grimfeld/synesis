// The macOS app menu's Close (spec #642): Cmd+W closes the tab shown, else the
// Window, as the menu's Close Window did. Vitest: `npm run test:unit`.
import { act, createElement, type RefObject } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The desktop app on macOS, where the menu holds Cmd+W.
vi.mock("@/lib/keys", () => ({ IS_MAC: true }));
vi.mock("@/lib/windows", () => ({ windowsOffered: () => true }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
vi.mock("@tauri-apps/api/webviewWindow", () => ({ getCurrentWebviewWindow: vi.fn() }));

import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { appMenuHoldsKeys, keyedInWindow, menuClose, MENU_CLOSE_EVENT, useAppMenu } from "@/lib/appMenu";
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

describe("the menu's Close reaching a Window", () => {
  let root: Root;
  let menu: RefObject<Command[]>;
  let sent: (() => void) | undefined;
  const windowListen = vi.fn(async (_event: string, handler: () => void) => {
    sent = handler;
    return () => {};
  });
  const Probe = () => {
    menu = useAppMenu();
    return null;
  };

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    sent = undefined;
    windowListen.mockClear();
    vi.mocked(invoke).mockClear();
    vi.mocked(listen).mockClear();
    vi.mocked(getCurrentWebviewWindow).mockReturnValue({ label: "w2", listen: windowListen } as never);
    root = createRoot(document.createElement("div"));
    act(() => root.render(createElement(Probe)));
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  });

  it("listens on its own Window only, so one Cmd+W closes in one Window", () => {
    expect(windowListen).toHaveBeenCalledWith(MENU_CLOSE_EVENT, expect.any(Function));
    expect(listen).not.toHaveBeenCalled();
  });

  // The shell closes the calling Window (`windows::close_window`), so the page
  // needs no permission to close a Window itself.
  it("closes the Window before any Commands are there (no Vault open yet)", () => {
    sent?.();
    expect(invoke).toHaveBeenCalledOnce();
    expect(invoke).toHaveBeenCalledWith("close_window");
  });

  it("runs the Commands it is given once a Vault is open", () => {
    const closeTab = command("tab.close");
    menu.current = [closeTab];
    sent?.();
    expect(closeTab.run).toHaveBeenCalledOnce();
    expect(invoke).not.toHaveBeenCalled();
  });
});
