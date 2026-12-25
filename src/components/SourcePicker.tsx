// The Source picker (spec #324): one way to choose a Source, wherever a
// Source is chosen. Each row shows the Source's title and, under it, its kind
// and where it sits, so two chapters called "Introduction" can be told apart.
// What a place may change is its `SourcePlace` (src/lib/sourcePicker.ts);
// the search and the keys are pure and tested there.
import { useEffect, useId, useMemo, useState } from "react";
import { Plus, X } from "lucide-react";
import { cn } from "cn";
import { api, namesApi, type DocSummary, type LibraryEntry, type NameEntry } from "@/lib/api";
import { keepsValue, moveActive } from "@/lib/docPicker";
import type { SourceKind } from "@/lib/library";
import {
  searchSources,
  sourceCreate,
  sourceEnter,
  sourceLine,
  type SourceLineWords,
  type SourcePlace,
} from "@/lib/sourcePicker";
import { useStore } from "@/lib/store";
import { useQuery } from "@/lib/useQuery";
import { useT } from "@/i18n";
import { Input } from "@/components/ui/input";

/** A Source to create, as the picker hands it to its place. */
export interface SourceDraft {
  title: string;
  kind: SourceKind;
}

/**
 * A combobox that marks itself so the dialog's Escape closes only its list
 * (`closePickerList`), as a capture box's popup does.
 */
const MARK = "data-source-picker";

/**
 * A dialog's Escape with a Source picker's list open: the picker closes its
 * list, and the dialog stays open. A Radix dialog hears Escape before the
 * box does, so it asks here first.
 */
export function closePickerList(e: KeyboardEvent): boolean {
  const el = e.target instanceof Element ? e.target : null;
  return !!el?.matches(`[${MARK}][aria-expanded=true]`);
}

/** Every Source's kind and parent, from the Library query the sidebar uses. */
function useLibrary(): LibraryEntry[] | null {
  const { data } = useQuery<LibraryEntry[]>({
    key: ["source-picker-library"],
    deps: { types: ["source"] },
    fetch: () => api.library(),
    // Until it loads, or if it fails, the rows show their titles alone.
    quiet: true,
  });
  return data ?? null;
}

export function SourcePicker({
  place,
  value,
  valueId,
  onChange,
  onCreate,
  placeholder,
  disabled,
  testId = "source-picker",
  autoFocus,
}: {
  /** What this place hides, creates and allows (`SourcePlace`). */
  place: SourcePlace;
  /** The chosen Source's title, "" for none. */
  value: string;
  /** The chosen Source's id, for its second line. */
  valueId?: string;
  /** A Source picked, or `null` when the choice is taken back or typed over. */
  onChange: (doc: DocSummary | null) => void;
  /** Offered as the last row once something is typed; absent, nothing is created here. */
  onCreate?: (draft: SourceDraft) => void | Promise<void>;
  placeholder?: string;
  disabled?: boolean;
  testId?: string;
  autoFocus?: boolean;
}) {
  const s = useStore();
  const t = useT();
  const library = useLibrary();
  const [names, setNames] = useState<NameEntry[]>([]);
  useEffect(() => {
    namesApi.names().then(setNames).catch(console.error);
  }, [s.docs]);
  const words: SourceLineWords = useMemo(() => ({ kinds: t.kinds, within: t.source_within }), [t]);

  // What the user is typing, kept apart from the chosen Source: the box may
  // show a half-typed name that is not yet any Source's title.
  const [draft, setDraft] = useState(value);
  const [focus, setFocus] = useState(false);
  useEffect(() => setDraft(value), [value]);

  const q = draft.trim();
  const allowed = place.hide;
  const found = useMemo(
    () =>
      searchSources(s.docs, q, {
        allowed: allowed ? (d) => !allowed(d) : undefined,
        entries: names,
        library,
      }),
    [s.docs, q, allowed, names, library],
  );
  const create = sourceCreate(found, q, !!onCreate);
  const matches = found.matches;
  // The option the arrow keys moved to: the matches, then the Create row.
  // `null` until an arrow is pressed, and again whenever the text changes.
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => setActive(null), [q]);
  const count = matches.length + (create ? 1 : 0);
  const listId = useId();
  const optionId = (i: number) => `${listId}-${i}`;
  const open = focus && (count > 0 || !!found.excluded);
  useEffect(() => {
    if (active !== null) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, listId]);

  const pick = (d: DocSummary) => {
    setDraft(d.title);
    setFocus(false);
    onChange(d);
  };
  const createNow = () => {
    if (!create) return;
    setFocus(false);
    void onCreate!({ title: q, kind: place.defaultKind });
  };
  // The box keeps the focus while an option is clicked.
  const hold = (e: React.MouseEvent) => e.preventDefault();

  const chosenLine = valueId && draft === value ? sourceLine(library, valueId, words) : null;
  const row = "flex w-full min-w-0 cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm";
  const twoLines = (title: string, line: string | null, extra?: string | null) => (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="min-w-0 break-words">
        {title}
        {extra && <span className="ms-2 text-xs text-muted-foreground">{extra}</span>}
      </span>
      {line && (
        <span data-testid="source-line" className="min-w-0 break-words text-xs text-muted-foreground">
          {line}
        </span>
      )}
    </span>
  );

  return (
    <div className="relative min-w-0">
      <div className="flex min-w-0 items-center gap-1">
        <Input
          value={draft}
          placeholder={placeholder}
          disabled={disabled}
          data-testid={testId}
          {...{ [MARK]: "" }}
          autoFocus={autoFocus}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open && active !== null && active < count ? optionId(active) : undefined}
          onChange={(e) => {
            setDraft(e.target.value);
            setFocus(true);
            // Typing takes the choice back: the value is only ever a Source
            // the user picked, never the characters they left behind.
            if (value) onChange(null);
          }}
          onFocus={() => setFocus(true)}
          onBlur={() => setTimeout(() => setFocus(false), 150)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              // The dialog has let this one through (`closePickerList`).
              if (open) setFocus(false);
              return;
            }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setFocus(true);
              setActive((i) => moveActive(i, count, e.key === "ArrowDown" ? 1 : -1));
              return;
            }
            if (e.key !== "Enter") return;
            e.preventDefault();
            if (keepsValue(draft, value, active)) return setFocus(false);
            const choice = sourceEnter(found, create, active);
            if (choice?.kind === "doc") pick(choice.doc);
            else if (choice?.kind === "create") createNow();
          }}
        />
        {place.clearable && value && !disabled && (
          <button
            type="button"
            data-testid={`${testId}-clear`}
            aria-label={t.source_clear}
            title={t.source_clear}
            className="shrink-0 rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
            onClick={() => {
              setDraft("");
              onChange(null);
            }}
          >
            <X className="size-4" />
          </button>
        )}
      </div>
      {chosenLine && (
        <p data-testid={`${testId}-line`} className="mt-1 min-w-0 break-words text-xs text-muted-foreground">
          {chosenLine}
        </p>
      )}
      {open && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-20 mt-1 max-h-60 w-full min-w-0 overflow-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-md"
        >
          {matches.map(({ doc: d, alias }, i) => (
            <li
              key={d.id}
              id={optionId(i)}
              role="option"
              aria-selected={active === i}
              data-testid="picker-option"
              data-id={d.id}
              className={cn(row, "hover:bg-accent", active === i && "bg-accent text-accent-foreground")}
              onMouseDown={hold}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(d)}
            >
              {twoLines(d.label, sourceLine(library, d.id, words), alias)}
            </li>
          ))}
          {found.excluded && (
            <li
              role="option"
              aria-selected={false}
              aria-disabled
              data-testid="picker-excluded"
              data-id={found.excluded.id}
              className={cn(row, "cursor-default text-muted-foreground")}
              onMouseDown={hold}
            >
              {twoLines(found.excluded.label, sourceLine(library, found.excluded.id, words), t.picker_excluded)}
            </li>
          )}
          {create && (
            <li
              id={optionId(matches.length)}
              role="option"
              aria-selected={active === matches.length}
              data-testid="picker-create"
              data-create={create}
              className={cn(
                row,
                "hover:bg-accent",
                active === matches.length && "bg-accent text-accent-foreground",
              )}
              onMouseDown={hold}
              onMouseEnter={() => setActive(matches.length)}
              onClick={createNow}
            >
              <Plus className="mt-0.5 size-3.5 shrink-0" />
              <span className="min-w-0 break-words">
                {(create === "another" ? t.create_another_named : t.create_named)(q)}
              </span>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
