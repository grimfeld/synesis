// What a picker's box does with a key, shared by `DocPicker`
// (src/components/Dialogs.tsx) and `SourcePicker` through `useCombobox`.
// Pure, so the keys are tested without React.
import { keepsValue, moveActive } from "./docPicker";

/** What the box knows when a key is pressed. */
export interface ComboboxState {
  /** The list is showing. */
  open: boolean;
  /** The option the arrows moved to, `null` until one is pressed. */
  active: number | null;
  /** The options the arrows go through: the matches, then a Create row. */
  count: number;
  /** What the box says. */
  draft: string;
  /** The value picked, "" for none. */
  value: string;
  /**
   * Escape closes the list and goes no further (the Source picker, whose
   * dialog lets it through, `closePickerList`). Off, Escape is not the box's.
   */
  escapeClosesList: boolean;
}

/**
 * - `move`: an arrow moved the active option to `active`, and opens the list.
 * - `close`: the list closes, nothing is chosen (Escape on an open list, or
 *   Enter on a prefilled box nobody touched, `keepsValue`).
 * - `enter`: Enter, for the picker to resolve against its options.
 * - `pass`: not the box's key; it goes on as if the box had not heard it.
 */
export type ComboboxKey =
  | { do: "move"; active: number | null }
  | { do: "close" }
  | { do: "enter" }
  | { do: "pass" };

export function comboboxKey(key: string, s: ComboboxState): ComboboxKey {
  if (key === "ArrowDown" || key === "ArrowUp") {
    return { do: "move", active: moveActive(s.active, s.count, key === "ArrowDown" ? 1 : -1) };
  }
  if (key === "Escape") return s.escapeClosesList && s.open ? { do: "close" } : { do: "pass" };
  if (key !== "Enter") return { do: "pass" };
  return keepsValue(s.draft, s.value, s.active) ? { do: "close" } : { do: "enter" };
}

/**
 * The list shows while the box has the focus, the picker lets it (`shown`:
 * not behind the Source picker's create panel), and it has a row to show
 * (`listed`: an option, or the row of a document left out by the filter).
 */
export function comboboxOpen(focus: boolean, shown: boolean, listed: boolean): boolean {
  return focus && shown && listed;
}

/** The option `aria-activedescendant` names: the active one, while the list shows it. */
export function activeOption(open: boolean, active: number | null, count: number): number | null {
  return open && active !== null && active < count ? active : null;
}

/**
 * The option Enter picks in a list with no Create row (the Bible-place
 * lookup): the one the arrows moved to, else the only one; among several
 * with none pointed at, nothing.
 */
export function enterPick(active: number | null, count: number): number | null {
  if (active !== null) return active < count ? active : null;
  return count === 1 ? 0 : null;
}
