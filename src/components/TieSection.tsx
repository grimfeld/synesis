// A Hub's tie sections (spec #362): an Event's Place, picked, changed and
// cleared on its Hub, and its Characters, added and removed; a Translation's
// Made from (spec #686), with the entries it leaves out above its list, and
// its Translators (spec #687), links to People or plain text. Each
// has its own picker, `TypePicker` for one type. The list editing is
// `src/lib/tieList.ts`, the write `editFrontmatter`: typing in the page's own
// Pane is saved first and kept.
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { CircleAlert, Plus, Type, X } from "lucide-react";
import { toast } from "sonner";
import { api, type DocSummary, type DocType, type DocumentPayload, type GazetteerHit } from "@/lib/api";
import type { FrontmatterEdit } from "@/lib/editFrontmatter";
import { splitFrontmatter } from "@/lib/frontmatter";
import { linkWords } from "@/lib/linkText";
import { lookupChoices, pickedPlace, type BiblePlaceChoice } from "@/lib/map";
import { pickTie, pickedTies, unpickTie, type PickedTie } from "@/lib/docTypes";
import {
  addTie,
  readTies,
  removeTie,
  replaceTie,
  tieEntry,
  tieRows,
  type TieProblem,
  type TieProperty,
  type TieRow,
} from "@/lib/tieList";
import { useNames } from "@/lib/useNames";
import { useQuery } from "@/lib/useQuery";
import { useStore } from "@/lib/store";
import { useTieWrite } from "@/lib/useTieWrite";
import { propertyLabel, useLang, useT } from "@/i18n";
import { DocPicker, type PickerExtra } from "@/components/Dialogs";
import { TypeDot } from "@/components/DocLink";
import { PanelTitle } from "@/components/Field";
import { IconButton, REMOVE_BUTTON } from "@/components/IconButton";
import { PickerShell } from "@/components/PickerShell";
import { usePlaceQuestion } from "@/components/PlaceQuestion";
import { Button } from "@/components/ui/button";

/** A page tied, as a chip that opens it. */
export const TIE_CHIP =
  "inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-full border bg-background px-2.5 py-0.5 text-left text-sm transition-colors hover:bg-accent hover:text-accent-foreground";

/** What a section's picker is handed: the pages already tied, and where a pick goes. */
export interface TiePickerProps {
  exclude: Set<string>;
  onPick: (d: DocSummary) => void;
  /** The page the picker is on, whose Passages put the Bible places they name first. */
  page?: string;
  /** Where words go that are kept as typed, not as a link: on a section taking plain text. */
  onText?: (text: string) => void;
}

/**
 * A written entry a section leaves out of its list (a Translation's Made
 * from naming the page itself), shown above the list with why and its own ×.
 * `kind` says which reason (`data-kind`), `words` says it.
 */
export interface LeftOutTie {
  row: TieRow & { doc: DocSummary };
  kind: string;
  words: string;
}

/** A section's button words. */
interface TieWords {
  /** The button with nothing tied yet, and the picker's title. */
  add: string;
  /** The button once a page is tied, on a single-valued Property. */
  change?: string;
}

/**
 * An entry naming a page of another type: listed with the hint `wrongType`,
 * or taken out by `leftOut` (the entries to leave out of the list, each with
 * why, shown above it), which then says why itself.
 */
type WrongTypeEntries =
  | { words: TieWords & { wrongType: string }; leftOut?: never }
  | { words: TieWords & { wrongType?: never }; leftOut: (rows: TieRow[]) => LeftOutTie[] };

/**
 * Where the focus goes once a write lands: after a ×, to the `at`-th × of the
 * same group (the next entry's, now in the removed one's place), else to the
 * button; after a pick, to the entry added, else to the button. `before` is
 * the saved text the write started from: the write has landed once the text
 * differs, which two identical entries cannot hide. `null` when nothing is
 * awaited (the file already said so, or the write failed).
 */
type PendingFocus =
  | { kind: "remove"; group: "row" | "left-out"; at: number; before: string | null }
  | { kind: "add"; entry: string; before: string | null };

/**
 * One tie Property of the page `doc` as a list on its Hub: each entry, the
 * page it ties or, as written, why it ties none, with its own ×; and the
 * button opening `picker` (a Popover, a bottom Sheet on a phone), shown even
 * when the list is empty. With a single-valued Property (`tie.shape.list`
 * unset) the button changes the page tied, keeping any entry that ties none.
 * A value that cannot be read back is left as it is: the button is off and
 * says why, and it stays in Properties (`tiesLeftOut`).
 *
 * Test ids: `${testId}` the section, `${testId}-row` each entry (`data-id`,
 * `data-problem`), `${testId}-remove` its ×, `${testId}-add` the button,
 * `${testId}-unreadable` the reason, `${testId}-picker` the open picker,
 * `${testId}-empty` the words for none; `${testId}-left-out` each entry
 * `leftOut` takes out (`data-kind`, `data-id`), with its
 * `${testId}-left-out-remove`.
 *
 * Add and each × are off while a write runs. Once a × has removed its entry,
 * the focus goes to the next entry's ×, else to the button; once a pick is
 * written, to the entry added, else to the button.
 */
export function TieSection({
  doc,
  fm,
  tie,
  testId,
  words,
  picker,
  action,
  leftOut,
  empty,
  plainText,
}: {
  doc: DocumentPayload;
  /** The page's live front matter: what is written to. */
  fm: string;
  tie: TieProperty;
  testId: string;
  picker: (p: TiePickerProps) => ReactNode;
  /** Beside the picker's button: a way on from the pages tied (an Event's Show on map). */
  action?: (tied: DocSummary[]) => ReactNode;
  /** The words in place of the list when it is empty; none shows nothing. */
  empty?: string;
  /**
   * An entry that is not a link is an entry all the same (a Translation's
   * Translators: "72 translators, by tradition"): listed as written with no
   * hint, and the picker may add the words typed as they are (`onText`).
   */
  plainText?: boolean;
} & WrongTypeEntries) {
  const t = useT();
  const s = useStore();
  const names = useNames();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<PendingFocus | null>(null);
  const { busy, write: writeTie } = useTieWrite();
  const box = useRef<HTMLElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const id = doc.summary.id;
  // The rows follow the saved file, so a write that fails leaves them as they were.
  const saved = useMemo(() => readTies(splitFrontmatter(doc.text).fm, tie.key), [doc.text, tie.key]);
  const all = useMemo(
    () => (saved.readable ? tieRows(saved.entries, tie.type, s.docs, names) : []),
    [saved, tie.type, s.docs, names],
  );
  const { rows, left } = useMemo(() => {
    const left = leftOut?.(all) ?? [];
    const out = new Set(left.map((l) => l.row.index));
    return { rows: all.filter((r) => !out.has(r.index)), left };
  }, [all, leftOut]);
  const readable = saved.readable && readTies(fm, tie.key).readable;
  const tied = rows.filter((r) => !r.problem);
  const current = tie.shape.list ? null : (tied[0] ?? null);
  // The page itself is never offered: nothing is tied to itself.
  const exclude = useMemo(() => new Set([id, ...tied.map((r) => r.doc!.id)]), [id, tied]);

  // Once the write has landed (the saved text moved on), the focus goes on.
  useEffect(() => {
    if (!pending || (pending.before !== null && pending.before === doc.text)) return;
    setPending(null);
    const list = box.current;
    let to: HTMLElement | null | undefined;
    if (pending.kind === "remove") {
      const testid = pending.group === "row" ? `${testId}-remove` : `${testId}-left-out-remove`;
      to = list?.querySelectorAll<HTMLElement>(`[data-testid="${testid}"]`)[pending.at];
    } else {
      to = [...(list?.querySelectorAll<HTMLElement>("[data-focus-entry]") ?? [])].find(
        (b) => b.dataset.focusEntry === pending.entry,
      );
    }
    (to ?? addButton.current)?.focus();
  }, [pending, doc.text, testId]);

  /**
   * Edit this page's Property, saying so when it cannot be read back (it
   * changed since it was shown), then send the focus on: once the text has
   * moved on when written, at once when not.
   */
  const write = (edit: FrontmatterEdit, focus: (before: string | null) => PendingFocus) => {
    const before = doc.text;
    void writeTie(id, edit).then((outcome) => {
      if (outcome === "unreadable") {
        toast.error(t.ties_edit.unreadable(propertyLabel(tie.key, t)), { id: "tie-save-failed" });
      }
      setPending(focus(outcome === "written" ? before : null));
    });
  };

  const pick = (d: DocSummary) => {
    setOpen(false);
    const entry = tieEntry(d, s.docs);
    write(
      (f) =>
        current
          ? replaceTie(f, tie.key, current.index, current.entry, entry, tie.shape)
          : addTie(f, tie.key, entry, tie.shape),
      (before) => ({ kind: "add", entry, before }),
    );
  };
  const addText = (text: string) => {
    setOpen(false);
    const entry = text.trim();
    if (!entry) return;
    write(
      (f) => addTie(f, tie.key, entry, tie.shape),
      (before) => ({ kind: "add", entry, before }),
    );
  };
  const remove = (r: Pick<TieRow, "index" | "entry">, group: "row" | "left-out", at: number) => {
    write(
      (f) => removeTie(f, tie.key, r.index, r.entry, tie.shape),
      (before) => ({ kind: "remove", group, at, before }),
    );
  };

  const label = current && words.change ? words.change : words.add;
  const hint = (p: TieProblem) =>
    p === "wrong_type" ? words.wrongType : p === "no_page" ? t.ties_edit.no_page : t.ties_edit.not_a_link;

  return (
    <section ref={box} data-testid={testId} className="min-w-0">
      <PanelTitle className="mb-3">{propertyLabel(tie.key, t)}</PanelTitle>
      {left.length > 0 && (
        <ul className="mb-3 space-y-1">
          {left.map((l, at) => (
            <li
              key={`${l.row.index}-${l.row.entry}`}
              data-testid={`${testId}-left-out`}
              data-kind={l.kind}
              data-id={l.row.doc.id}
              className="flex min-w-0 items-start gap-1.5 text-sm text-destructive"
            >
              <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span className="min-w-0 flex-1 break-words">{l.words}</span>
              {readable && (
                <IconButton
                  label={t.ties_edit.remove(linkWords(l.row.entry))}
                  size="icon-xs"
                  data-testid={`${testId}-left-out-remove`}
                  className={REMOVE_BUTTON}
                  disabled={busy}
                  onClick={() => remove(l.row, "left-out", at)}
                >
                  <X />
                </IconButton>
              )}
            </li>
          ))}
        </ul>
      )}
      {rows.length === 0 && empty && (
        <p data-testid={`${testId}-empty`} className="mb-2 min-w-0 text-sm break-words text-muted-foreground">
          {empty}
        </p>
      )}
      {rows.length > 0 && (
        <ul className="mb-2 flex min-w-0 flex-wrap items-start gap-1.5">
          {rows.map((r, at) => {
            const text = plainText && r.problem === "not_a_link";
            const problem = text ? null : r.problem;
            const name = r.problem ? r.entry : r.doc!.label;
            return (
              <li
                key={`${r.index}-${r.entry}`}
                data-testid={`${testId}-row`}
                data-id={r.problem ? undefined : r.doc!.id}
                data-problem={problem ?? undefined}
                data-text={text ? "" : undefined}
                className="inline-flex max-w-full min-w-0 items-center"
              >
                {text ? (
                  <span className="inline-flex max-w-full min-w-0 items-center rounded-full border bg-background px-2.5 py-0.5 text-sm">
                    <span className="min-w-0 break-words">{r.entry}</span>
                  </span>
                ) : problem ? (
                  <span className="inline-flex max-w-full min-w-0 flex-col rounded-2xl border border-dashed px-2.5 py-0.5 text-sm">
                    <span className="min-w-0 break-words">{r.entry}</span>
                    <span className="min-w-0 text-xs break-words text-muted-foreground">{hint(problem)}</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    {...s.openDocClicks(r.doc!.id)}
                    title={r.doc!.path}
                    data-focus-entry={r.entry}
                    className={TIE_CHIP}
                  >
                    <TypeDot type={r.doc!.type} />
                    <span className="min-w-0 break-words">{name}</span>
                  </button>
                )}
                {readable && (
                  <IconButton
                    label={t.ties_edit.remove(r.problem ? linkWords(r.entry) : name)}
                    size="icon-xs"
                    data-testid={`${testId}-remove`}
                    data-focus-entry={r.problem ? r.entry : undefined}
                    className={REMOVE_BUTTON}
                    disabled={busy}
                    onClick={() => remove(r, "row", at)}
                  >
                    <X />
                  </IconButton>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!readable && (
        <p
          data-testid={`${testId}-unreadable`}
          className="mb-2 flex min-w-0 items-start gap-1.5 text-sm text-muted-foreground"
        >
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0 break-words">{t.ties_edit.unreadable(propertyLabel(tie.key, t))}</span>
        </p>
      )}
      <div className="flex min-w-0 flex-wrap items-start gap-2">
        <PickerShell
          label={label}
          testId={`${testId}-picker`}
          open={open}
          onOpenChange={setOpen}
          disabled={!readable || busy}
          trigger={
            <Button
              ref={addButton}
              type="button"
              variant="outline"
              size="sm"
              data-testid={`${testId}-add`}
              disabled={!readable || busy}
              className="h-auto min-h-7 max-w-full text-left whitespace-normal"
            >
              <Plus />
              {label}
            </Button>
          }
        >
          <div className="grid min-w-0 gap-2">
            {picker({ exclude, onPick: pick, page: doc.summary.id, onText: plainText ? addText : undefined })}
          </div>
        </PickerShell>
        {action?.(tied.map((r) => r.doc!))}
      </div>
    </section>
  );
}

const PLACE: DocSummary["type"][] = ["place"];

/**
 * The Place picker (PLAN §43): the Vault's Places by title or Alias, a
 * recognized Bible place marked "In your Vault" with what the list knows of
 * it; then the Places the search found by ID or a Passage; then the bundled
 * Bible places the engine did not recognize in the Vault (picking one makes
 * the Place, titled by `pickedPlace`, as adding a Stop to a Journey does, or
 * first asks which place the user's of that name is when it lies near two);
 * then "Create Place “X”".
 */
export function PlacePicker({ exclude, onPick, page }: TiePickerProps) {
  const s = useStore();
  const t = useT();
  const lang = useLang();
  const [q, setQ] = useState("");
  const { data: hits } = useQuery<GazetteerHit[]>({
    key: [q, page ?? null],
    // The list ships with the app, but which of its places the Vault holds
    // (PLAN §43) and the page's Passages, which order it (§40), change with
    // any page: a Place added elsewhere is never offered as new.
    deps: { any: true },
    enabled: q !== "",
    fetch: () => api.gazetteer(q, 8, page ?? null),
  });
  const places = useMemo(() => s.docs.filter((d) => d.type === "place"), [s.docs]);
  const filter = useCallback((d: DocSummary) => !exclude.has(d.id), [exclude]);
  const make = useCallback(
    async (title: string, fields?: Parameters<typeof s.createDoc>[2]) => {
      try {
        const created = await s.createDoc("place", title, fields, undefined, false);
        onPick(created.summary);
      } catch (e) {
        toast.error(String(e));
      }
    },
    [s, onPick],
  );
  const create = useCallback(
    (c: BiblePlaceChoice) => {
      // The names a pick gives (PLAN §43): its title, Aliases and `bible_place`.
      const p = pickedPlace(c.hit, lang, places);
      void make(p.title, p.fields);
    },
    [lang, places, make],
  );
  const box = useRef<HTMLDivElement>(null);
  const refocus = () => box.current?.querySelector<HTMLInputElement>("[data-testid=tie-picker-input]")?.focus();
  // A Bible place picked while the Vault's Place of its name may be it or
  // another one near it: asked before anything is written (PLAN §43).
  const { ask, question } = usePlaceQuestion(q, s.books, { refocus, onLink: onPick, onCreate: create });
  const extras = useMemo<PickerExtra[]>(
    () =>
      q && hits
        ? lookupChoices(q, places, hits, s.books, lang).flatMap((c): PickerExtra[] => {
            if (c.kind === "place")
              // A Place the Vault holds that the search found by ID or a
              // Passage. One recognized as a Bible place carries its row,
              // which also marks it among the picker's own matches.
              return exclude.has(c.doc.id)
                ? []
                : [
                    {
                      key: c.doc.id,
                      doc: c.doc.id,
                      label: c.doc.label,
                      type: "place",
                      ...(c.row ? { place: c.row, detail: t.place_in_vault } : {}),
                      onPick: () => onPick(c.doc),
                    },
                  ];
            return [
              {
                key: c.hit.id,
                label: c.title,
                detail: t.journey_stop_new,
                place: c.row,
                type: "place",
                onPick: () => (c.ask ? ask({ ...c, ask: c.ask }) : create(c)),
              },
            ];
          })
        : [],
    [q, hits, places, s.books, t, create, lang, exclude, onPick, ask],
  );
  return (
    <div ref={box} className="grid min-w-0 gap-2">
      <DocPicker
        types={PLACE}
        value=""
        testId="tie-picker-input"
        placeholder={t.ties_edit.search_places}
        filter={filter}
        aliases
        inlineList
        autoFocus
        createLabel={t.ties_edit.create_place}
        extras={extras}
        onQuery={setQ}
        // Only a pick writes: typing writes nothing.
        onChange={(_, d) => d && onPick(d)}
        onCreate={(name) => void make(name)}
      />
      {question}
    </div>
  );
}

/**
 * The Place field of a form that makes an Event (the New dialog, a Hub's
 * short form): the Place picked with its ×, and the button opening the
 * `PlacePicker` (a Popover, a bottom Sheet on a phone) to add or change it.
 * Nothing is written but a Place made in the picker; `onChange` gets the
 * Place, or null when it is taken off, and the focus then goes to the button.
 *
 * Test ids: `${testId}` the field, `${testId}-row` the Place (`data-id`),
 * `${testId}-remove` its ×, `${testId}-add` the button, `${testId}-picker`
 * the open picker.
 */
export function PlaceField({
  value,
  onChange,
  testId,
  page,
}: {
  value: PickedTie | null;
  onChange: (place: DocSummary | null) => void;
  testId: string;
  /** The page the form is on, whose Passages put the Bible places they name first. */
  page?: string;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const label = useId();
  const button = useRef<HTMLButtonElement>(null);
  const words = value ? t.ties_edit.change_place : t.ties_edit.add_place;
  return (
    // A group, not a <label>: a click on the picked name must not reach its ×.
    <div role="group" aria-labelledby={label} className="grid min-w-0 gap-1.5">
      <span id={label} className="text-xs font-medium text-muted-foreground">
        {t.types.place}
      </span>
      <div data-testid={testId} className="flex min-w-0 flex-wrap items-center gap-1.5">
        {value && (
          <span data-testid={`${testId}-row`} data-id={value.id} className="inline-flex max-w-full min-w-0 items-center">
            <span
              title={value.entry}
              className="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-full border bg-background px-2.5 py-0.5 text-sm"
            >
              <TypeDot type="place" />
              <span className="min-w-0 break-words">{value.title}</span>
            </span>
            <IconButton
              label={t.ties_edit.remove(value.title)}
              size="icon-xs"
              data-testid={`${testId}-remove`}
              className={REMOVE_BUTTON}
              onClick={() => {
                onChange(null);
                button.current?.focus();
              }}
            >
              <X />
            </IconButton>
          </span>
        )}
        <PickerShell
          label={words}
          testId={`${testId}-picker`}
          open={open}
          onOpenChange={setOpen}
          trigger={
            <Button
              ref={button}
              type="button"
              variant="outline"
              size="sm"
              data-testid={`${testId}-add`}
              className="h-auto min-h-7 max-w-full text-left whitespace-normal"
            >
              <Plus />
              {words}
            </Button>
          }
        >
          <div className="grid min-w-0 gap-2">
            <PlacePicker
              page={page}
              exclude={new Set(value ? [value.id] : [])}
              onPick={(d) => {
                setOpen(false);
                onChange(d);
              }}
            />
          </div>
        </PickerShell>
      </div>
    </div>
  );
}

/**
 * The picker of one type of page: the Vault's pages of `type` by title or
 * Alias, leaving out those in `exclude`, then "Create … “X”", which makes
 * one. Each pick is one page; to choose several, open it again (`exclude`
 * grows). `testId` names its input. With `onText` and `textLabel`, the words
 * typed are also offered as they are, not as a link, before Create
 * (`data-kind="text"`).
 */
export function TypePicker({
  type,
  testId,
  placeholder,
  createLabel,
  exclude,
  onPick,
  onText,
  textLabel,
}: TiePickerProps & {
  type: DocType;
  testId: string;
  placeholder: string;
  createLabel: (name: string) => string;
  /** The words of the row keeping what is typed as text. */
  textLabel?: (words: string) => string;
}) {
  const s = useStore();
  const [q, setQ] = useState("");
  const types = useMemo(() => [type], [type]);
  const filter = useCallback((d: DocSummary) => !exclude.has(d.id), [exclude]);
  const extras = useMemo<PickerExtra[]>(
    () =>
      q && onText && textLabel
        ? [{ key: "text", kind: "text", label: textLabel(q), icon: <Type className="size-3.5 shrink-0" />, onPick: () => onText(q) }]
        : [],
    [q, onText, textLabel],
  );
  return (
    <DocPicker
      types={types}
      value=""
      testId={testId}
      placeholder={placeholder}
      filter={filter}
      aliases
      inlineList
      autoFocus
      createLabel={createLabel}
      extras={extras}
      onQuery={setQ}
      // Only a pick writes: typing writes nothing.
      onChange={(_, d) => d && onPick(d)}
      onCreate={async (name) => {
        try {
          const created = await s.createDoc(type, name, undefined, undefined, false);
          onPick(created.summary);
        } catch (e) {
          toast.error(String(e));
        }
      }}
    />
  );
}

/** The Character picker (`TypePicker`): the Vault's Characters, then "Create Character “X”". */
export function CharacterPicker(p: TiePickerProps) {
  const t = useT();
  return (
    <TypePicker
      {...p}
      type="character"
      testId="tie-picker-input"
      placeholder={t.ties_edit.search_characters}
      createLabel={t.ties_edit.create_character}
    />
  );
}

/**
 * The translator picker of a Translation (spec #687): the Vault's People,
 * then the words typed kept as text ("72 translators, by tradition"), then
 * "Create Person “X”".
 */
export function TranslatorPicker(p: TiePickerProps) {
  const t = useT();
  return (
    <TypePicker
      {...p}
      type="character"
      testId="tie-picker-input"
      placeholder={t.translation.search_translators}
      createLabel={t.ties_edit.create_character}
      textLabel={t.translation.translator_as_text}
    />
  );
}

/**
 * A list field of the New dialog (an Event's Characters): the pages picked so
 * far, each with its own ×, and the button opening `picker` (a Popover, a
 * bottom Sheet on a phone) to add one more. Nothing is written until the
 * dialog is sent; `value` is the field as `pickedTies` reads it, links made
 * with `tieEntry` as each page is picked.
 *
 * Test ids: `${testId}` the field, `${testId}-row` each page (`data-id`),
 * `${testId}-remove` its ×, `${testId}-add` the button, `${testId}-picker`
 * the open picker.
 */
export function TieListField({
  value,
  onChange,
  testId,
  add,
  picker,
}: {
  value: string | undefined;
  onChange: (value: string) => void;
  testId: string;
  /** The button and the picker's title. */
  add: string;
  picker: (p: TiePickerProps) => ReactNode;
}) {
  const t = useT();
  const s = useStore();
  const [open, setOpen] = useState(false);
  const picked = useMemo(() => pickedTies(value), [value]);
  const exclude = useMemo(() => new Set(picked.map((p) => p.id)), [picked]);
  const pick = (d: DocSummary) => {
    setOpen(false);
    onChange(pickTie(value, { id: d.id, title: d.title, entry: tieEntry(d, s.docs) }));
  };
  return (
    <div data-testid={testId} className="grid min-w-0 gap-2">
      {picked.length > 0 && (
        <ul className="flex min-w-0 flex-wrap items-start gap-1.5">
          {picked.map((p) => (
            <li
              key={p.id}
              data-testid={`${testId}-row`}
              data-id={p.id}
              className="inline-flex max-w-full min-w-0 items-center"
            >
              <span
                title={p.entry}
                className="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-full border bg-background px-2.5 py-0.5 text-sm"
              >
                <TypeDot type="character" />
                <span className="min-w-0 break-words">{p.title}</span>
              </span>
              <IconButton
                label={t.ties_edit.remove(p.title)}
                size="icon-xs"
                data-testid={`${testId}-remove`}
                className={REMOVE_BUTTON}
                onClick={() => onChange(unpickTie(value, p.id))}
              >
                <X />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      <PickerShell
        label={add}
        testId={`${testId}-picker`}
        open={open}
        onOpenChange={setOpen}
        trigger={
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid={`${testId}-add`}
            className="h-auto min-h-7 max-w-full justify-self-start text-left whitespace-normal"
          >
            <Plus />
            {add}
          </Button>
        }
      >
        <div className="grid min-w-0 gap-2">{picker({ exclude, onPick: pick })}</div>
      </PickerShell>
    </div>
  );
}
