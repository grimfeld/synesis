// A picker's combobox: the box, its list and its keys, shared by `DocPicker`
// (src/components/Dialogs.tsx: Places, Characters, Composition Sources, the
// Hub) and `SourcePicker`. What the keys do is pure (`comboboxKey`); here are
// the state and the props that wire it to an <input> and its <li>s. What
// Enter picks, what a row shows and what Create does stay each picker's own.
import { useEffect, useId, useRef, useState, type ChangeEvent, type KeyboardEvent, type MouseEvent } from "react";
import { activeOption, comboboxKey, comboboxOpen } from "./combobox";

/** What a picker tells its box each render, once it has searched `q`. */
export interface ComboboxOptions {
  /** The value picked, "" for none: Enter on it untouched keeps it. */
  value: string;
  /** The options the arrows go through: the matches, then a Create row. */
  count: number;
  /** The list has a row to show: an option, or one left out by the filter. */
  listed: boolean;
  /** `false` hides the list whatever else holds (the Source picker's panel). */
  shown?: boolean;
  /** Escape on an open list closes it and goes no further (`comboboxKey`). */
  escapeClosesList?: boolean;
  /** The box's text changed, typed by the user. */
  onType: (text: string) => void;
  /** Enter that is the picker's to resolve, given the option pointed at. */
  onEnter: (active: number | null) => void;
  /** The picker's own keys, heard first; `true`: handled, the box does nothing. */
  onKey?: (e: KeyboardEvent<HTMLInputElement>) => boolean;
}

/** An option's mouse-down: the box keeps the focus while a row is clicked. */
export const hold = (e: MouseEvent) => e.preventDefault();

/** How long a blur waits to close the list, so a click on a row lands first. */
const BLUR_CLOSE_MS = 150;

export function useCombobox(initial: string) {
  // What the user is typing, kept apart from the picked value: the box may
  // show a half-typed name that is not yet any document's title.
  const [draft, setDraft] = useState(initial);
  const [focus, setFocus] = useState(false);
  // A blur closes the list a moment later; focusing again within that moment
  // keeps it open.
  const blurTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(blurTimer.current), []);
  const q = draft.trim();
  // The option the arrow keys moved to: `null` until an arrow is pressed, and
  // again whenever the text changes.
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => setActive(null), [q]);
  const listId = useId();
  const optionId = (i: number) => `${listId}-${i}`;
  useEffect(() => {
    if (active !== null) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, listId]);
  const close = () => setFocus(false);

  /** The list's state and the props for the box, the list and each option. */
  const bind = (o: ComboboxOptions) => {
    const open = comboboxOpen(focus, o.shown ?? true, o.listed);
    const current = activeOption(open, active, o.count);
    return {
      open,
      inputProps: {
        value: draft,
        role: "combobox" as const,
        "aria-autocomplete": "list" as const,
        "aria-expanded": open,
        "aria-controls": listId,
        "aria-activedescendant": current === null ? undefined : optionId(current),
        onChange: (e: ChangeEvent<HTMLInputElement>) => {
          setDraft(e.target.value);
          setFocus(true);
          o.onType(e.target.value);
        },
        onFocus: () => {
          clearTimeout(blurTimer.current);
          setFocus(true);
        },
        onBlur: () => {
          blurTimer.current = setTimeout(close, BLUR_CLOSE_MS);
        },
        onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
          if (o.onKey?.(e)) return;
          const k = comboboxKey(e.key, {
            open,
            active,
            count: o.count,
            draft,
            value: o.value,
            escapeClosesList: !!o.escapeClosesList,
          });
          if (k.do === "pass") return;
          if (k.do === "move") {
            e.preventDefault();
            setFocus(true);
            setActive(k.active);
          } else if (e.key === "Escape") {
            close();
            // A picker inside a panel closes its own list, not the panel.
            e.stopPropagation();
          } else {
            e.preventDefault();
            if (k.do === "close") close();
            else o.onEnter(active);
          }
        },
      },
      listProps: { id: listId, role: "listbox" as const },
      /** Option `i`'s props: its id, selection, hold and hover. */
      optionProps: (i: number) => ({
        id: optionId(i),
        role: "option" as const,
        "aria-selected": active === i,
        onMouseDown: hold,
        onMouseEnter: () => setActive(i),
      }),
    };
  };

  return { draft, setDraft, q, active, close, bind };
}
