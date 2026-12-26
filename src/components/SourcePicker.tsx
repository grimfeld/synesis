// The Source picker (spec #324): one way to choose a Source, wherever a
// Source is chosen. Each row shows the Source's title and, under it, its kind
// and where it sits, so two chapters called "Introduction" can be told apart.
// What a place may change is its `SourcePlace` (src/lib/sourcePicker.ts);
// the search and Enter's choice are pure and tested there. The box, its list
// and its keys are the combobox `DocPicker` uses too (`useCombobox`).
//
// "Create '<name>'" opens the create panel in place (#330): the nine kinds,
// the place's default chosen, a Part of for a chapter or an issue where the
// place asks, and a Create button. Nothing is written until it is pressed, or
// until the dialog's own Create asks the picker to (`SourcePickerHandle`).
import {
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type ReactNode,
  type Ref,
} from "react";
import { Plus, X } from "lucide-react";
import { cn } from "cn";
import { api, type DocSummary, type LibraryEntry } from "@/lib/api";
import { SOURCE_KINDS, type SourceKind } from "@/lib/library";
import {
  holderFor,
  holderPlace,
  libraryIndex,
  newSourceFields,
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
import { hold, useCombobox } from "@/lib/useCombobox";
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
  /** Put the focus in the box: a Property row's Remove, whose button goes. */
  focus(): void;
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

/**
 * Write the Source a Source picker's create panel describes, without leaving
 * the page for it: its kind and, for a chapter or an issue, its Part of. The
 * `onCreate` of the New dialog's pickers and of a `source` Property's.
 */
export async function createSource(s: ReturnType<typeof useStore>, draft: SourceDraft): Promise<DocSummary> {
  const created = await s.createDoc("source", draft.title, newSourceFields(draft, s.docs), "", false);
  return created.summary;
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
  ariaLabel,
  inlineList,
  autoFocus,
  restoreOnLeave,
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
  /** The box's name when its caption is not a <label> of its own (a Property row's menu). */
  ariaLabel?: string;
  /**
   * The Sources below the box in the flow, not floating over what follows:
   * in a dialog that scrolls, which would clip a floating list.
   */
  inlineList?: boolean;
  /** Focus the box on mount: a popover that opens on the picker. */
  autoFocus?: boolean;
  /**
   * The box shows `value` whenever it is not being typed in: a new value,
   * an empty one included, starts it afresh, and focus leaving the picker
   * with nothing picked or created and no create panel open puts it back.
   * For a place where typing writes nothing (a `source` Property row), so
   * the box never shows a name the file does not hold.
   */
  restoreOnLeave?: boolean;
}) {
  const s = useStore();
  const t = useT();
  const library = useLibrary();
  // Built once per answer of the Library query: every row's line and every
  // keystroke's search by parent read it.
  const index = useMemo(() => libraryIndex(library), [library]);
  const names = useNames().entries;
  const words: SourceLineWords = useMemo(() => ({ kinds: t.kinds, within: t.source_within }), [t]);

  const box = useCombobox(value);
  const { draft, setDraft, q } = box;
  const allowed = useMemo(() => placeAllows(place, library), [place, library]);
  const found = useMemo(
    () => searchSources(s.docs, q, { allowed, entries: names, library: index }),
    [s.docs, q, allowed, names, index],
  );
  const create = sourceCreate(found, q, !!onCreate);
  const matches = found.matches;
  // The options: the matches, then the Create row.
  const count = matches.length + (create ? 1 : 0);
  const inputId = useId();
  // The create panel, open from "Create '<name>'" until its Create or Back.
  // Its name is what the box says, so it can still be corrected.
  const [panel, setPanel] = useState<{ kind: SourceKind; parent: DocSummary | null } | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [panelBusy, setPanelBusy] = useState(false);
  // A Source picked from outside (a Fetch that finds it) shows in the box and
  // closes the panel. A choice taken back keeps what is typed: it is what
  // took it back. Where typing takes nothing back (`restoreOnLeave`), an
  // empty value is a Remove, and empties the box too.
  useEffect(() => {
    if (!value && !restoreOnLeave) return;
    setDraft(value);
    setPanel(null);
  }, [value, setDraft, restoreOnLeave]);
  const panelOpen = !!panel && q !== "" && !!onCreate;
  const inputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  // Focus that leaves the picker (not for its own list, panel or buttons)
  // with only typing done puts the stored Source back in the box.
  const leave = (e: FocusEvent<HTMLDivElement>) => {
    if (!restoreOnLeave || panelOpen) return;
    // Another window took the focus, and the box keeps it for the return.
    if (document.activeElement instanceof Node && e.currentTarget.contains(document.activeElement)) return;
    if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
    setDraft(value);
  };

  // A place that repeats (Add Source) empties the box for the next pick and
  // keeps its focus there; the others show the Source chosen.
  const afterChoice = (d: DocSummary) => {
    if (!place.repeats) return void setDraft(d.title);
    setDraft("");
    inputRef.current?.focus();
  };
  const pick = (d: DocSummary) => {
    afterChoice(d);
    if (!place.repeats) box.close();
    onChange(d);
  };
  // The create panel, freshly open on the place's default kind.
  const showPanel = () => {
    box.close();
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
  // Back from the panel's own button or Escape: the button goes with the
  // panel, so the focus returns to the box, and leaving it later restores it.
  const backToBox = () => {
    backOut();
    inputRef.current?.focus();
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
    // Read before the Create button is disabled, which drops its focus.
    const panelEl = rootRef.current?.querySelector(`[${PANEL}]`);
    const focusWasInPanel = !!panelEl?.contains(document.activeElement);
    const run = async (): Promise<DocSummary | null> => {
      setPanelBusy(true);
      setPanelError(null);
      try {
        const created = await onCreate({ title: q, kind: panel.kind, parent: holder ? panel.parent : null });
        // The panel's Create button goes with it: the focus stays in the
        // picker, unless the user has since moved it elsewhere.
        const now = document.activeElement;
        if (focusWasInPanel && (!now || now === document.body || panelEl?.contains(now))) inputRef.current?.focus();
        setPanel(null);
        afterChoice(created);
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
    focus: () => inputRef.current?.focus(),
  }));
  const { open, inputProps, listProps, optionProps } = box.bind({
    value,
    count,
    listed: count > 0 || !!found.excluded,
    shown: !panelOpen,
    // The dialog has let this Escape through (`closePickerList`).
    escapeClosesList: true,
    onType: (text) => {
      if (!text.trim()) backOut();
      // Typing takes the choice back: the value is only ever a Source the
      // user picked, never the characters they left behind.
      if (value) onChange(null);
    },
    // With the panel open, Enter confirms it and Escape backs out of it; the
    // list is hidden then, so neither is the list's.
    onKey: (e) => {
      if (!panelOpen) return false;
      if (e.key === "Escape") {
        backOut();
        // A Part of inside a panel backs out of its own panel alone.
        e.stopPropagation();
        return true;
      }
      if (e.key !== "Enter") return false;
      e.preventDefault();
      void confirm();
      return true;
    },
    onEnter: (active) => {
      const choice = sourceEnter(found, create, active);
      if (choice?.kind === "doc") pick(choice.doc);
      else if (choice?.kind === "create") openPanel();
    },
  });
  const { active } = box;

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
    <div ref={rootRef} className="relative min-w-0" onBlur={leave}>
      <div className="flex min-w-0 items-center gap-1">
        <Input
          {...inputProps}
          ref={inputRef}
          id={inputId}
          aria-label={ariaLabel}
          placeholder={placeholder}
          disabled={disabled}
          autoFocus={autoFocus}
          data-testid={testId}
          {...{ [MARK]: "" }}
          data-panel-open={panelOpen ? "" : undefined}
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
          {...listProps}
          className={cn(
            "mt-1 max-h-60 w-full min-w-0 overflow-auto rounded-lg border bg-popover p-1 text-popover-foreground",
            !inlineList && "absolute z-20 shadow-md",
          )}
        >
          {matches.map(({ doc: d, alias }, i) => (
            <li
              key={d.id}
              {...optionProps(i)}
              data-testid="picker-option"
              data-id={d.id}
              className={cn(row, "hover:bg-accent", active === i && "bg-accent text-accent-foreground")}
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
              {...optionProps(matches.length)}
              data-testid="picker-create"
              data-create={create}
              className={cn(
                row,
                "hover:bg-accent",
                active === matches.length && "bg-accent text-accent-foreground",
              )}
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
            // An Escape from a portal opened in the panel (the date's
            // calendar) bubbles here through React, but it is that popup's:
            // it closes it, and the panel stays as it was.
            if (!e.currentTarget.contains(e.target as Node)) return;
            e.stopPropagation();
            backToBox();
          }}
        >
          <p className="min-w-0 break-words text-sm font-medium">
            {createLabel}
          </p>
          <div className="grid min-w-0 gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">{t.kind}</span>
            {/* Three columns, fewer where a kind's name would break ("Périodique" beside a Property's label). */}
            <div
              role="radiogroup"
              aria-label={t.kind}
              className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(max(4.8rem,30%),1fr))] gap-1"
            >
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
            <Button type="button" variant="outline" size="sm" className="h-auto min-h-8" data-testid={`${testId}-back`} onClick={backToBox}>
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
