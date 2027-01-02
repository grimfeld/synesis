// The List card (spec #616, ticket #626): the Notes, Clippings and other pages
// that match a Source, Tags, a Subject and kinds of page, chosen in Set up and
// kept in the card's `choices` (`src/lib/listCard.ts`). The engine finds and
// orders them (`api.listCard`); each Note (and each Clipping, known by its
// words) shows its full text in the app's editor, locked. Only the rows near
// what the card shows are drawn (what the page shows, where the card takes its
// content's height in one column): the others keep their place at the height
// they last had, so the card, or the page, scrolls as if all were there. It asks again at every change in the Vault, so a new Note
// that matches appears. Showing a page is not a Mention, and a card's choices
// are its own: nothing here reads or changes the main views' filters.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type UIEvent } from "react";
import type { EditorView } from "@codemirror/view";
import { CircleAlert } from "lucide-react";
import { cn } from "cn";
import { api, type DashboardCard, type DocSummary, type DocType, type DocumentPayload, type ListCard, type ListItem } from "@/lib/api";
import { splitFrontmatter } from "@/lib/frontmatter";
import { useKeptScroll } from "@/lib/keptScroll";
import { LIST_KINDS, LIST_SUBJECT_TYPES, listCardState, listChoices, listHasQuickBox, listIsSetUp } from "@/lib/listCard";
import { useStore } from "@/lib/store";
import { useNames } from "@/lib/useNames";
import { useQuery } from "@/lib/useQuery";
import { useT } from "@/i18n";
import { Editor } from "@/editor/Editor";
import type { EditorEnv } from "@/editor/decorations";
import { useEditorEnv } from "@/editor/useEditorEnv";
import { HoverCard, type HoverState } from "@/components/HoverCard";
import { SourceCapture } from "@/components/SourceCapture";
import { DocPicker } from "@/components/Dialogs";
import { Chips } from "@/components/FilterChips";
import { Button } from "@/components/ui/button";
import type { CardSetupProps, CardViewProps } from "./cardKinds";
import { usePageScroller } from "./pageScroller";

/** Whether a List card's choices name anything to show. */
export const listCardIsSetUp = (card: DashboardCard): boolean => listIsSetUp(listChoices(card.choices));

/**
 * The card's name when it has no title of its own: the Source it lists from,
 * else its Subject (their titles now, else the ones they had), else its Tags.
 */
export function listCardName(card: DashboardCard, docsById: Map<string, DocSummary>): string {
  const c = listChoices(card.choices);
  if (c.source) return docsById.get(c.source)?.title ?? c.sourceTitle;
  if (c.subject) return docsById.get(c.subject)?.title ?? c.subjectTitle;
  return c.tags.map((t) => `#${t}`).join(", ");
}

/** A row's height before it was ever drawn, in pixels. */
const ROW_GUESS_PX = 160;
/** How far past what the card, or the page, shows rows are drawn ahead, in pixels. */
const DRAW_AHEAD = "400px 0px";
/**
 * The height each row had when last drawn, by card and page: a row drawn
 * again (Back to the Dashboard) keeps the height it had, so the card's kept
 * scroll lands on the same row.
 */
const rowHeights = new Map<string, number>();
/**
 * The pages a row shows the text of: a Note, and a Clipping, known by its own
 * words. Other pages show their title, kind and Locator.
 */
const showsText = (d: DocSummary) => d.type === "note" || d.type === "clipping";

/** A card that is set up: what matches, or why nothing is shown. */
export function ListCardView({ card, grows }: CardViewProps) {
  const t = useT();
  const { docsById } = useStore();
  const choices = listChoices(card.choices);
  const { data } = useQuery<ListCard>({
    key: [JSON.stringify(choices)],
    // Any page made, changed or removed may start or stop matching.
    deps: { any: true },
    fetch: () => api.listCard(choices),
  });
  const state = listCardState(choices, data);
  if (state.kind === "loading" || state.kind === "not-set-up") return null;
  if (state.kind === "missing")
    return (
      <div data-testid="list-card-missing" className="flex min-w-0 flex-col gap-1 text-muted-foreground">
        {state.source !== null && (
          <Notice>{state.source ? t.dashboard.list_missing_source(state.source) : t.dashboard.list_missing_source_unnamed}</Notice>
        )}
        {state.subject !== null && (
          <Notice>{state.subject ? t.dashboard.list_missing_subject(state.subject) : t.dashboard.list_missing_subject_unnamed}</Notice>
        )}
      </div>
    );
  // Set to one Source alone, the card has the Source page's quick box, so a
  // Note is written from here, the first one too (spec #635).
  const source = listHasQuickBox(choices) ? docsById.get(choices.source) : undefined;
  const capture = source && <SourceCapture source={source} testId="list-card-capture" className="mb-3" />;
  // One place for the box whether anything matches or not: writing the first
  // Note must not make it anew.
  return <Rows card={card} items={state.kind === "items" ? state.items : []} grows={grows} capture={capture} />;
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <p className="flex min-w-0 items-start gap-2">
      <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}

function Rows({ card, items, grows, capture }: { card: DashboardCard; items: ListItem[]; grows: boolean; capture: ReactNode }) {
  const t = useT();
  const { docsById } = useStore();
  const names = useNames();
  const [hover, setHover] = useState<HoverState | null>(null);
  const env = useEditorEnv(names, setHover);
  // Back from a link opened here comes back to the same row: the card's own
  // scroll, or, where the card grows, the page's (rows keep their heights).
  const scroll = useKeptScroll<HTMLDivElement>(`card:${card.id}`, !grows);
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  // The same function at every render, so the rows keep watching the same box.
  const setRef = useCallback(
    (el: HTMLDivElement | null) => {
      scroll.ref.current = el;
      setBox(el);
    },
    [scroll.ref],
  );
  const page = usePageScroller();
  // Each drawn editor draws only its lines in sight: a scroll asks them to
  // measure (as the Document card does).
  const editors = useRef(new Set<EditorView>());
  const onScroll = (e: UIEvent<HTMLDivElement>) => {
    scroll.onScroll(e);
    for (const v of editors.current) v.requestMeasure();
  };
  return (
    <div
      ref={setRef}
      onScroll={grows ? undefined : onScroll}
      data-testid="list-card"
      // A long list scrolls inside the card on a computer. In one column (a
      // phone, a narrow Pane) the card is as tall as the list and the page
      // scrolls through it: a swipe on a phone never scrolls a card.
      data-scrolls={grows ? "page" : "card"}
      className={cn("min-w-0", !grows && "-m-3 h-[calc(100%+1.5rem)] thin-scroll overflow-y-auto p-3")}
    >
      {capture}
      {items.length === 0 ? (
        <p data-testid="list-card-nothing" className="min-w-0 text-muted-foreground">
          {t.dashboard.list_nothing}
        </p>
      ) : (
        <ul
          aria-label={t.dashboard.list_items(card.title || listCardName(card, docsById) || t.dashboard.kinds.list)}
          className="flex min-w-0 flex-col gap-3"
        >
          {items.map((i) => (
            <Row key={i.doc.id} cardId={card.id} doc={i.doc} locator={i.locator} root={grows ? page : box} env={env} editors={editors.current} />
          ))}
        </ul>
      )}
      {hover && <HoverCard state={hover} onClose={() => setHover(null)} />}
    </div>
  );
}

/** Whether `el` is within `DRAW_AHEAD` of what `root` (the card's box, or the page's) shows. */
function useNear(el: HTMLElement | null, root: HTMLElement | null): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!el || !root) return;
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { root, rootMargin: DRAW_AHEAD });
    io.observe(el);
    return () => io.disconnect();
  }, [el, root]);
  return near;
}

function Row({
  cardId,
  doc,
  locator,
  root,
  env,
  editors,
}: {
  cardId: string;
  doc: DocSummary;
  locator: string | null;
  root: HTMLElement | null;
  env: EditorEnv;
  editors: Set<EditorView>;
}) {
  const t = useT();
  const s = useStore();
  const [el, setEl] = useState<HTMLLIElement | null>(null);
  const drawn = useNear(el, root);
  const key = `${cardId}:${doc.id}`;
  // A row with a text is whole once its text came; until then it keeps the room it
  // had, so the rows after it do not slide up into view and back.
  const [loaded, setLoaded] = useState(false);
  if (!drawn && loaded) setLoaded(false);
  const whole = drawn && (!showsText(doc) || loaded);
  // Measured while whole, kept for when it is not drawn.
  useLayoutEffect(() => {
    if (!whole || !el) return;
    const ro = new ResizeObserver(() => rowHeights.set(key, el.getBoundingClientRect().height));
    ro.observe(el);
    return () => ro.disconnect();
  }, [whole, el, key]);
  const room = rowHeights.get(key) ?? ROW_GUESS_PX;
  return (
    <li
      ref={setEl}
      data-testid="list-card-item"
      data-id={doc.id}
      data-type={doc.type}
      // Drawn, drawn while its text is on its way, or only holding its place.
      data-drawn={whole ? "true" : drawn ? "loading" : "false"}
      className="min-w-0 border-b pb-3 last:border-b-0"
      style={!drawn ? { height: room } : whole ? undefined : { minHeight: room }}
    >
      {drawn && (
        <>
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
            <button
              type="button"
              data-testid="list-card-open"
              className="min-w-0 rounded-sm text-left font-medium break-words outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
              {...s.openDocClicks(doc.id)}
            >
              {doc.title}
            </button>
            <span className="text-xs text-muted-foreground">{t.types[doc.type]}</span>
            {locator && (
              <span data-testid="list-card-locator" className="min-w-0 text-xs break-words text-muted-foreground">
                {locator}
              </span>
            )}
          </div>
          {showsText(doc) && <NoteText doc={doc} env={env} editors={editors} onLoaded={() => setLoaded(true)} />}
        </>
      )}
    </li>
  );
}

/** A Note's or a Clipping's full text, read only, in the app's editor. */
function NoteText({
  doc,
  env,
  editors,
  onLoaded,
}: {
  doc: DocSummary;
  env: EditorEnv;
  editors: Set<EditorView>;
  onLoaded: () => void;
}) {
  const s = useStore();
  const { data } = useQuery<DocumentPayload>({
    key: [doc.id],
    deps: { ids: [doc.id] },
    fetch: () => api.getDocument(doc.id),
  });
  const view = useRef<EditorView | null>(null);
  const loaded = data !== null;
  useEffect(() => {
    if (loaded) onLoaded();
  }, [loaded, onLoaded]);
  if (!data) return null;
  const { body } = splitFrontmatter(data.text);
  return (
    <div className="mt-1 min-w-0">
      <Editor
        value={body}
        onChange={() => {}}
        env={env}
        names={env.names}
        tags={s.tags}
        ariaLabel={doc.title}
        readOnly
        checkboxes={false}
        register={false}
        compact
        onView={(v) => {
          if (view.current) editors.delete(view.current);
          view.current = v;
          if (v) editors.add(v);
        }}
      />
    </div>
  );
}

/** Set up: a Source, a Subject, Tags and kinds of page, each optional. */
export function ListCardSetup({ card, onChoose, onCancel }: CardSetupProps) {
  const t = useT();
  const s = useStore();
  const kept = listChoices(card.choices);
  const named = (id: string, title: string) => ({ id, title: id ? (s.docsById.get(id)?.title ?? title) : "" });
  const [source, setSource] = useState(named(kept.source, kept.sourceTitle));
  const [subject, setSubject] = useState(named(kept.subject, kept.subjectTitle));
  const [tags, setTags] = useState<string[]>(kept.tags);
  const [kinds, setKinds] = useState<string[]>(kept.kinds);
  // The Vault's Tags, and those chosen that nothing carries any more, so they
  // can still be let go.
  const tagValues = [...new Set([...s.tags.map((x) => x.tag.replace(/^#/, "")), ...kept.tags])].sort((a, b) => a.localeCompare(b));
  const save = () => {
    // The card's other keys stay; the List's own are replaced.
    const rest = { ...card.choices };
    for (const k of ["source", "sourceTitle", "subject", "subjectTitle", "tags", "kinds"]) delete rest[k];
    onChoose({
      ...rest,
      ...(source.id ? { source: source.id, sourceTitle: source.title } : {}),
      ...(subject.id ? { subject: subject.id, subjectTitle: subject.title } : {}),
      ...(tags.length ? { tags } : {}),
      ...(kinds.length ? { kinds: LIST_KINDS.filter((k) => kinds.includes(k)) } : {}),
    });
  };
  const picker = (
    label: string,
    value: { id: string; title: string },
    set: (v: { id: string; title: string }) => void,
    types: DocType[],
    placeholder: string,
    testId: string,
    autoFocus = false,
  ) => (
    <div role="group" aria-label={label} className="flex min-w-0 flex-col gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <DocPicker
        types={types}
        value={value.title}
        onChange={(_, d) => set(d ? { id: d.id, title: d.title } : { id: "", title: "" })}
        placeholder={placeholder}
        testId={testId}
        autoFocus={autoFocus}
        inlineList
        aliases
      />
    </div>
  );
  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="list-card-setup" role="group" aria-label={t.dashboard.list_setup}>
      <p className="min-w-0 text-xs text-muted-foreground">{t.dashboard.list_hint}</p>
      {picker(t.dashboard.list_source, source, setSource, ["source"], t.dashboard.list_source_pick, "list-card-source", true)}
      {picker(t.dashboard.list_subject, subject, setSubject, LIST_SUBJECT_TYPES, t.dashboard.list_subject_pick, "list-card-subject")}
      {tagValues.length > 0 ? (
        <Chips label={t.dashboard.list_tags} values={tagValues} selected={tags} onChange={setTags} name={(v) => `#${v}`} testid="list-card-tags" wrap />
      ) : (
        <div className="min-w-0">
          <span className="text-xs text-muted-foreground">{t.dashboard.list_tags}</span>
          <p className="min-w-0 text-xs text-muted-foreground">{t.dashboard.list_no_tags}</p>
        </div>
      )}
      <Chips
        label={t.dashboard.list_kinds}
        values={[...LIST_KINDS]}
        selected={kinds}
        onChange={setKinds}
        name={(v) => t.types_plural[v as DocType]}
        testid="list-card-kinds"
        wrap
      />
      <div className="flex min-w-0 flex-wrap gap-2">
        <Button type="button" size="sm" className="min-h-8" data-testid="list-card-save" onClick={save}>
          {t.dashboard.list_save}
        </Button>
        <Button type="button" variant="ghost" size="sm" className="min-h-8" data-testid="list-card-cancel" onClick={onCancel}>
          {t.cancel}
        </Button>
      </div>
    </div>
  );
}
