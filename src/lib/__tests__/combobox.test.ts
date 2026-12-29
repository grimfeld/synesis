import { describe, expect, it } from "vitest";
import { activeOption, comboboxKey, comboboxOpen, enterPick, type ComboboxState } from "../combobox";

const state = (o: Partial<ComboboxState> = {}): ComboboxState => ({
  open: true,
  active: null,
  count: 3,
  draft: "Ja",
  value: "",
  escapeClosesList: false,
  ...o,
});

describe("comboboxKey", () => {
  it("moves the active option with the arrows, wrapping at both ends", () => {
    expect(comboboxKey("ArrowDown", state())).toEqual({ do: "move", active: 0 });
    expect(comboboxKey("ArrowUp", state())).toEqual({ do: "move", active: 2 });
    expect(comboboxKey("ArrowDown", state({ active: 2 }))).toEqual({ do: "move", active: 0 });
    expect(comboboxKey("ArrowUp", state({ active: 0 }))).toEqual({ do: "move", active: 2 });
    // A closed list opens on the arrows too: the move does not ask `open`.
    expect(comboboxKey("ArrowDown", state({ open: false }))).toEqual({ do: "move", active: 0 });
  });

  it("moves to nothing when there is nothing to move to", () => {
    expect(comboboxKey("ArrowDown", state({ count: 0 }))).toEqual({ do: "move", active: null });
  });

  it("keeps a prefilled value nobody touched on Enter", () => {
    expect(comboboxKey("Enter", state({ draft: "Isaac", value: "Isaac" }))).toEqual({ do: "close" });
    // An option the arrows moved to is a deliberate pick.
    expect(comboboxKey("Enter", state({ draft: "Isaac", value: "Isaac", active: 1 }))).toEqual({ do: "enter" });
    // Typed over: the picker resolves it.
    expect(comboboxKey("Enter", state({ draft: "Isa", value: "Isaac" }))).toEqual({ do: "enter" });
    expect(comboboxKey("Enter", state())).toEqual({ do: "enter" });
  });

  it("closes an open list on Escape only where the picker asks", () => {
    expect(comboboxKey("Escape", state({ escapeClosesList: true }))).toEqual({ do: "close" });
    // A closed list leaves Escape to the picker or the dialog.
    expect(comboboxKey("Escape", state({ escapeClosesList: true, open: false }))).toEqual({ do: "pass" });
    // The document picker never took Escape: its dialog hears it.
    expect(comboboxKey("Escape", state())).toEqual({ do: "pass" });
  });

  it("leaves every other key to the box", () => {
    for (const k of ["a", "Tab", "Home", " "]) expect(comboboxKey(k, state())).toEqual({ do: "pass" });
  });
});

describe("comboboxOpen", () => {
  it("shows the list only focused, allowed and with a row", () => {
    expect(comboboxOpen(true, true, true)).toBe(true);
    expect(comboboxOpen(false, true, true)).toBe(false);
    expect(comboboxOpen(true, false, true)).toBe(false);
    expect(comboboxOpen(true, true, false)).toBe(false);
  });
});

describe("activeOption", () => {
  it("names the active option only while the list shows it", () => {
    expect(activeOption(true, 1, 3)).toBe(1);
    expect(activeOption(false, 1, 3)).toBeNull();
    expect(activeOption(true, null, 3)).toBeNull();
    // The options shrank under it: nothing is named.
    expect(activeOption(true, 3, 3)).toBeNull();
  });
});

describe("enterPick", () => {
  it("picks the option the arrows moved to", () => {
    expect(enterPick(1, 3)).toBe(1);
    expect(enterPick(0, 1)).toBe(0);
  });

  it("picks the only option when none is pointed at, and nothing among several", () => {
    expect(enterPick(null, 1)).toBe(0);
    expect(enterPick(null, 3)).toBeNull();
    expect(enterPick(null, 0)).toBeNull();
  });

  it("picks nothing past the end of a list that shrank", () => {
    expect(enterPick(4, 2)).toBeNull();
  });
});
