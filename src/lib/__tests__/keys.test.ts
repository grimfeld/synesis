// Where a shortcut's key is going (issue #62), Vitest: `npm run test:unit`.
import { afterEach, describe, expect, it, vi } from "vitest";
import { typingInField } from "../keys";

function el(html: string): HTMLElement {
  const host = document.createElement("div");
  host.innerHTML = html;
  document.body.append(host);
  return host.querySelector<HTMLElement>("[data-x]")!;
}

/** jsdom does not compute isContentEditable. */
function editable(e: HTMLElement): HTMLElement {
  Object.defineProperty(e, "isContentEditable", { value: true });
  return e;
}

describe("typingInField", () => {
  it("is true in a title, a Property, a select or a text area", () => {
    expect(typingInField(el(`<input data-x>`))).toBe(true);
    expect(typingInField(el(`<textarea data-x></textarea>`))).toBe(true);
    expect(typingInField(el(`<select data-x></select>`))).toBe(true);
  });

  it("is true in an editable element that is not the editor", () => {
    expect(typingInField(editable(el(`<div contenteditable="true" data-x></div>`)))).toBe(true);
  });

  it("is false in the note's editor, on the page and with no target", () => {
    const content = editable(
      el(`<div class="cm-editor"><div class="cm-content" contenteditable="true" data-x></div></div>`),
    );
    expect(typingInField(content)).toBe(false);
    expect(typingInField(document.body)).toBe(false);
    expect(typingInField(null)).toBe(false);
  });
});

/** keys.ts reads the system once, on load: load it afresh as on macOS or elsewhere. */
async function keysOn(platform: "MacIntel" | "Win32") {
  vi.resetModules();
  vi.spyOn(navigator, "platform", "get").mockReturnValue(platform);
  return import("../keys");
}

const key = (init: KeyboardEventInit) => new KeyboardEvent("keydown", init);

describe("a Ctrl shortcut (Ctrl+Tab)", () => {
  afterEach(() => vi.restoreAllMocks());

  it("is the Ctrl key on macOS, not ⌘", async () => {
    const { matchShortcut, formatShortcut } = await keysOn("MacIntel");
    expect(matchShortcut(key({ key: "Tab", ctrlKey: true }), "Ctrl+Tab")).toBe(true);
    expect(matchShortcut(key({ key: "Tab", metaKey: true }), "Ctrl+Tab")).toBe(false);
    expect(matchShortcut(key({ key: "Tab", ctrlKey: true, metaKey: true }), "Ctrl+Tab")).toBe(false);
    expect(matchShortcut(key({ key: "Tab", ctrlKey: true, shiftKey: true }), "Ctrl+Shift+Tab")).toBe(true);
    expect(matchShortcut(key({ key: "Tab", ctrlKey: true, shiftKey: true }), "Ctrl+Tab")).toBe(false);
    // Mod is still ⌘ there.
    expect(matchShortcut(key({ key: "t", metaKey: true }), "Mod+T")).toBe(true);
    expect(matchShortcut(key({ key: "t", ctrlKey: true }), "Mod+T")).toBe(false);
    expect(formatShortcut("Ctrl+Shift+Tab")).toEqual(["⌃", "⇧", "Tab"]);
  });

  it("is the Ctrl key on Windows and Linux", async () => {
    const { matchShortcut, formatShortcut } = await keysOn("Win32");
    expect(matchShortcut(key({ key: "Tab", ctrlKey: true }), "Ctrl+Tab")).toBe(true);
    expect(matchShortcut(key({ key: "Tab", metaKey: true }), "Ctrl+Tab")).toBe(false);
    expect(matchShortcut(key({ key: "Tab", ctrlKey: true, shiftKey: true }), "Ctrl+Shift+Tab")).toBe(true);
    expect(matchShortcut(key({ key: "Tab" }), "Ctrl+Tab")).toBe(false);
    expect(formatShortcut("Ctrl+Tab")).toEqual(["Ctrl", "Tab"]);
  });
});
