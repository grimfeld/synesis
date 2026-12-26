// The Source picker (spec #324): one way to choose a Source, wherever a
// Source is chosen. Each row shows the Source's title and, under it, its kind
// and where it sits, so two chapters called "Introduction" can be told apart.
// What a place may change is its `SourcePlace` (src/lib/sourcePicker.ts);
// the search and the keys are pure and tested there.
//
// "Create '<name>'" opens the create panel in place (#330): the nine kinds,
// the place's default chosen, a Part of for a chapter or an issue where the
// place asks, and a Create button. Nothing is written until it is pressed, or
// until the dialog's own Create asks the picker to (`SourcePickerHandle`).
import { useEffect, useId, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { Plus, X } from "lucide-react";
import { cn } from "cn";
import { api, type DocSummary, type LibraryEntry } from "@/lib/api";
import { keepsValue, moveActive } from "@/lib/docPicker";
import { SOURCE_KINDS, type SourceKind } from "@/lib/library";
import {
  holderFor,
  holderPlace,
  libraryIndex,
  placeAllows,
  searchSources,
  sourceCreate,
  sourceEnter,
  sourceLine,
  type SourceDraft,
  type SourceLineWords,
  type SourcePlace,
} from "@/lib/sourcePicker";
import { useNames } from "@/lib/useNames";
import { useStore } from "@/lib/store";
import { useQuery } from "@/lib/useQuery";
import { useT } from "@/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * What a dialog asks of its Source picker before it saves: an open create
 * panel counts as confirmed, so a page is never saved without the Source the
 * user was making.
 */
export interface SourcePickerHandle {
  /**
   * Confirm the create panel if it is open. `undefined`: no panel was open.
   * `null`: the Create failed, and the panel shows why. Otherwise the Source
   * created, which is also handed to `onChange`.
   */
  confirm(): Promise<DocSummary | null | undefined>;
  /**
   * Open the create panel for a Source named `title`, as "Create '<title>'"
   * does: a Clipping's "Fetch" on a page that is not a Source yet (#331).
   * Nothing is written until the panel is confirmed.
   */
  openPanel(title: string): void;
}

/**
 * A combobox that marks itself so the dialog's Escape closes only its list
 * (`closePickerList`), as a capture box's popup does.
 */
const MARK = "data-source-picker";

/** The create panel marks itself so the dialog's Escape backs out of it alone. */
const PANEL = "data-source-panel";

/**
 * A dialog's Escape with a Source picker's list or create panel open: the
 * picker closes its list or backs out of the panel, and the dialog stays
 * open. A Radix dialog hears Escape before the box does, so it asks here first.
 */
export function closePickerList(e: KeyboardEvent): boolean {
  const el = e.target instanceof Element ? e.target : null;
  return !!el && (el.matches(`[${MARK}][aria-expanded=true], [${MARK}][data-panel-open]`) || !!el.closest(`[${PANEL}]`));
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
  handle,
  panelExtra,
  placeholder,
  disabled,
  testId = "source-picker",
  label,
  inlineList,
}: {
  /** What this place hides, creates and allows (`SourcePlace`). */
  place: SourcePlace;
  /** The chosen Source's title, "" for none. */
  value: string;
  /** The chosen Source's id, for its second line. */
  valueId?: string;
  /** A Source picked, or `null` when the choice is taken back or typed over. */
  onChange: (doc: DocSummary | null) => void;
  /**
   * Writes the Source the create panel describes, and yields it; it is then
   * picked. Offered as the last row once something is typed; absent, nothing
   * is created here. A rejection shows its message in the panel.
   */
  onCreate?: (draft: SourceDraft) => Promise<DocSummary>;
  /** For the dialog's own Create to confirm an open panel. */
  handle?: Ref<SourcePickerHandle>;
  /**
   * More fields for the create panel, under the kinds, given the name typed:
   * a Clipping's Source adds its date and Cover. The place keeps their values
   * and writes them in `onCreate`.
   */
  panelExtra?: (title: string) => ReactNode;
  placeholder?: string;
  disabled?: boolean;
  testId?: string;
  /**
   * The picker's caption, a <label> for its box alone: a <label> around the
   * whole picker would name the box with the list's and the panel's words.
   */
  label?: string;
  /**
   * The Sources below the box in the flow, not floating over what follows:
   * in a dialog that scrolls, which would clip a floating list.
   */
  inlineList?: boolean;
}) {
  const s = useStore();
  const t = useT();
  const library = useLibrary();
  // Built once per answer of the Library query: every row's line and every
  // keystroke's search by parent read it.
  const index = useMemo(() => libraryIndex(library), [library]);
  const names = useNames().entries;
  const words: SourceLineWords = useMemo(() => ({ kinds: t.kinds, within: t.source_within }), [t]);

  // What the user is typing, kept apart from the chosen Source: the box may
  // show a half-typed name that is not yet any Source's title.
  const [draft, setDraft] = useState(value);
  const [focus, setFocus] = useState(false);
  // A blur closes the list a moment later, so a click on a row lands first;
  // focusing again within that moment keeps it open.
  const blurTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const q = draft.trim();
  const allowed = useMemo(() => placeAllows(place, library), [place, library]);
  const found = useMemo(
    () => searchSources(s.docs, q, { allowed, entries: names, library: index }),
    [s.docs, q, allowed, names, index],
  );
  const create = sourceCreate(found, q, !!onCreate);
  const matches = found.matches;
  // The option the arrow keys moved to: the matches, then the Create row.
  // `null` until an arrow is pressed, and again whenever the text changes.
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => setActive(null), [q]);
  const count = matches.length + (create ? 1 : 0);
  const listId = useId();
  const inputId = useId();
  const optionId = (i: number) => `${listId}-${i}`;
  // The create panel, open from "Create '<name>'" until its Create or Back.
  // Its name is what the box says, so it can still be corrected.
  const [panel, setPanel] = useState<{ kind: SourceKind; parent: DocSummary | null } | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [panelBusy, setPanelBusy] = useState(false);
  // A Source picked from outside (a Fetch that finds it) shows in the box and
  // closes the panel. A choice taken back keeps what is typed: it is what
  // took it back.
  useEffect(() => {
    if (!value) return;
    setDraft(value);
    setPanel(null);
  }, [value]);
  const panelOpen = !!panel && q !== "" && !!onCreate;
  const open = focus && !panelOpen && (count > 0 || !!found.excluded);
  useEffect(() => {
    if (active !== null) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, listId]);

  const pick = (d: DocSummary) => {
    setDraft(d.title);
    setFocus(false);
    onChange(d);
  };
  // The create panel, freshly open on the place's default kind.
  const showPanel = () => {
    setFocus(false);
    setPanelError(null);
    setPanel({ kind: place.defaultKind, parent: null });
  };
  const openPanel = () => {
    if (create) showPanel();
  };
  const backOut = () => {
    setPanel(null);
    setPanelError(null);
  };
  const holder = panel ? holderFor(place, panel.kind) : null;
  const partOf = useMemo(() => (holder ? holderPlace(holder) : null), [holder]);
  // The Create under way, if any: Enter in the box, the panel's Create and
  // the dialog's own Create all wait on it rather than writing a second
  // "<name> 2" while the first is still being written.
  const inFlight = useRef<Promise<DocSummary | null> | null>(null);
  const confirm = (): Promise<DocSummary | null | undefined> => {
    if (inFlight.current) return inFlight.current;
    if (!panelOpen || !panel || !onCreate) return Promise.resolve(undefined);
    const run = async (): Promise<DocSummary | null> => {
      setPanelBusy(true);
      setPanelError(null);
      try {
        const created = await onCreate({ title: q, kind: panel.kind, parent: holder ? panel.parent : null });
        setPanel(null);
        setDraft(created.title);
        onChange(created);
        return created;
      } catch (err) {
        // The panel keeps what was entered, so the name can be corrected.
        setPanelError(err instanceof Error ? err.message : String(err));
        return null;
      } finally {
        setPanelBusy(false);
      }
    };
    const running = run();
    inFlight.current = running;
    void running.finally(() => {
      if (inFlight.current === running) inFlight.current = null;
    });
    return running;
  };
  useImperativeHandle(handle, () => ({
    confirm,
    openPanel: (title: string) => {
      if (!onCreate || !title.trim()) return;
      setDraft(title);
      showPanel();
      if (value) onChange(null);
    },
  }));
  // The box keeps the focus while an option is clicked.
  const hold = (e: React.MouseEvent) => e.preventDefault();

  const createLabel = (create === "another" ? t.create_another_named : t.create_named)(q);
  const chosenLine = valueId && draft === value ? sourceLine(index, valueId, words) : null;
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

  const picker = (
    <div className="relative min-w-0">
      <div className="flex min-w-0 items-center gap-1">
        <Input
          id={inputId}
          value={draft}
          placeholder={placeholder}
          disabled={disabled}
          data-testid={testId}
          {...{ [MARK]: "" }}
          data-panel-open={panelOpen ? "" : undefined}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open && active !== null && active < count ? optionId(active) : undefined}
          onChange={(e) => {
            setDraft(e.target.value);
            setFocus(true);
            if (!e.target.value.trim()) backOut();
            // Typing takes the choice back: the value is only ever a Source
            // the user picked, never the characters they left behind.
            if (value) onChange(null);
          }}
          onFocus={() => {
            clearTimeout(blurTimer.current);
            setFocus(true);
          }}
          onBlur={() => {
            blurTimer.current = setTimeout(() => setFocus(false), 150);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              // The dialog has let this one through (`closePickerList`).
              if (open) setFocus(false);
              else if (panelOpen) backOut();
              else return;
              // A Part of inside a panel closes its own list, not the panel.
              e.stopPropagation();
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
            if (panelOpen) return void confirm();
            if (keepsValue(draft, value, active)) return setFocus(false);
            const choice = sourceEnter(found, create, active);
            if (choice?.kind === "doc") pick(choice.doc);
            else if (choice?.kind === "create") openPanel();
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
          className={cn(
            "mt-1 max-h-60 w-full min-w-0 overflow-auto rounded-lg border bg-popover p-1 text-popover-foreground",
            !inlineList && "absolute z-20 shadow-md",
          )}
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
              {twoLines(d.label, sourceLine(index, d.id, words), alias)}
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
              {twoLines(found.excluded.label, sourceLine(index, found.excluded.id, words), t.picker_excluded)}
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
              onClick={openPanel}
            >
              <Plus className="mt-0.5 size-3.5 shrink-0" />
              <span className="min-w-0 break-words">
                {createLabel}
              </span>
            </li>
          )}
        </ul>
      )}
      {panelOpen && panel && (
        <div
          data-testid={`${testId}-panel`}
          {...{ [PANEL]: "" }}
          className="mt-2 grid w-full min-w-0 gap-3 rounded-lg border bg-muted/40 p-3"
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.stopPropagation();
            backOut();
          }}
        >
          <p className="min-w-0 break-words text-sm font-medium">
            {createLabel}
          </p>
          <div className="grid min-w-0 gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">{t.kind}</span>
            <div role="radiogroup" aria-label={t.kind} className="grid min-w-0 grid-cols-3 gap-1">
              {SOURCE_KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={panel.kind === k}
                  data-testid={`${testId}-kind-${k}`}
                  className={cn(
                    "min-h-8 min-w-0 rounded-md border px-2 py-1 text-xs break-words",
                    panel.kind === k ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-accent",
                  )}
                  // A book picked for a chapter is no periodical for an issue.
                  onClick={() => setPanel({ kind: k, parent: holderFor(place, k) === holder ? panel.parent : null })}
                >
                  {t.kinds[k]}
                </button>
              ))}
            </div>
          </div>
          {/* Existing books or periodicals only: no Create of its own. */}
          {partOf && (
            <SourcePicker
              label={t.parent_source}
              inlineList={inlineList}
              place={partOf}
              value={panel.parent?.title ?? ""}
              valueId={panel.parent?.id}
              onChange={(d) => setPanel((p) => (p ? { ...p, parent: d } : p))}
              testId={`${testId}-part-of`}
            />
          )}
          {panelExtra?.(q)}
          {panelError && (
            <p data-testid={`${testId}-error`} role="alert" className="min-w-0 break-words text-sm text-destructive">
              {panelError}
            </p>
          )}
          <div className="flex min-w-0 flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" size="sm" className="h-auto min-h-8" data-testid={`${testId}-back`} onClick={backOut}>
              {t.back}
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-auto min-h-8"
              data-testid={`${testId}-confirm`}
              disabled={panelBusy}
              onClick={() => void confirm()}
            >
              {t.create}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
  if (!label) return picker;
  return (
    <div className="grid min-w-0 gap-1.5">
      <label htmlFor={inputId} className="text-xs font-medium text-muted-foreground">
        {label}
      </label>
      {picker}
    </div>
  );
}
