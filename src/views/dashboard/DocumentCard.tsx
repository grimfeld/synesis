// The Document card (spec #615, ticket #622): one page, named by its id in
// `choices.page`, so a rename keeps it. It shows what the page's own view
// shows of it, its Cover for a Source, its Properties (Dates among them) and
// its text in the app's editor, locked, and none of a Hub's lists. Its title
// and the links in its text and its Properties open their pages. Showing a page is not a
// Mention: nothing here is written into any document or indexed. A page
// deleted since leaves the card, which names it by the title it had when it
// was chosen (`choices.title`).
import { useLayoutEffect, useRef, useState, type UIEvent } from "react";
import type { EditorView } from "@codemirror/view";
import { CircleAlert } from "lucide-react";
import { cn } from "cn";
import { api, fmString, type DashboardCard, type DocSummary, type DocType, type DocumentPayload } from "@/lib/api";
import { splitFrontmatter } from "@/lib/frontmatter";
import { useKeptScroll } from "@/lib/keptScroll";
import { useStore } from "@/lib/store";
import { useNames } from "@/lib/useNames";
import { useQuery } from "@/lib/useQuery";
import { useT } from "@/i18n";
import { Editor } from "@/editor/Editor";
import { useEditorEnv } from "@/editor/useEditorEnv";
import { Cover } from "@/components/Cover";
import { HoverCard, type HoverState } from "@/components/HoverCard";
import { Properties } from "@/components/RightPanel";
import { DocPicker } from "@/components/Dialogs";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import type { CardSetupProps, CardViewProps } from "./cardKinds";

/** The id of the page a card shows, or "" for none. */
export const pageOf = (card: DashboardCard): string => {
  const page = card.choices?.page;
  return typeof page === "string" ? page : "";
};

/** The title the page had when it was chosen, for when it is gone. */
const titleWhenChosen = (card: DashboardCard): string => {
  const title = card.choices?.title;
  return typeof title === "string" ? title : "";
};

/**
 * What a Document card can show: a page with words of its own. Not a
 * Dashboard (its page is its cards), nor the Bible's Books, Chapters and
 * Verses, whose pages are lists.
 */
const PAGE_TYPES: DocType[] = [
  "note",
  "clipping",
  "composition",
  "source",
  "place",
  "character",
  "concept",
  "event",
  "journey",
  "other",
];

/** The card's name when it has no title of its own: its page's title, else the one it had. */
export function documentCardName(card: DashboardCard, docsById: Map<string, DocSummary>): string {
  return docsById.get(pageOf(card))?.title ?? titleWhenChosen(card);
}

/** The card's title outside Edit: a button opening the page while it exists. */
export function DocumentCardHeading({ card, name }: { card: DashboardCard; name: string }) {
  const s = useStore();
  const page = s.docsById.get(pageOf(card));
  const className = "min-w-0 flex-1 truncate px-1 text-left text-sm font-medium";
  if (!page)
    return (
      <h2 data-testid="card-title" className={cn(className, "text-muted-foreground")}>
        {name}
      </h2>
    );
  return (
    <h2 className="flex min-w-0 flex-1">
      <button
        type="button"
        data-testid="card-title"
        className={cn(className, "rounded-sm outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50")}
        {...s.openDocClicks(page.id)}
      >
        {name}
      </button>
    </h2>
  );
}

/** A card that is set up: the page, or what is missing. */
export function DocumentCardView({ card }: CardViewProps) {
  const t = useT();
  const s = useStore();
  const id = pageOf(card);
  const exists = s.docsById.has(id);
  const { data: doc } = useQuery<DocumentPayload>({
    key: [id],
    deps: { ids: [id] },
    enabled: exists,
    fetch: () => api.getDocument(id),
  });
  if (!exists) {
    const name = titleWhenChosen(card);
    return (
      <p data-testid="document-card-missing" className="flex min-w-0 items-start gap-2 text-muted-foreground">
        <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
        <span className="min-w-0 break-words">
          {name ? t.dashboard.document_missing(name) : t.dashboard.document_missing_unnamed}
        </span>
      </p>
    );
  }
  return <Page card={card} doc={doc} />;
}

function Page({ card, doc }: { card: DashboardCard; doc: DocumentPayload | null }) {
  const s = useStore();
  const names = useNames();
  const isMobile = useIsMobile();
  const [hover, setHover] = useState<HoverState | null>(null);
  const env = useEditorEnv(names, setHover);
  // Back from a link opened here comes back to the same line of the text.
  const scroll = useKeptScroll<HTMLDivElement>(`card:${card.id}`, doc !== null);
  // The editor draws only the lines in sight, and skips measuring on a scroll
  // until its IntersectionObserver has first reported: a card scrolled right
  // after its text came (Back restoring its spot, a quick reader) would stay
  // blank past its first lines. So each scroll of the card asks it to measure.
  const editor = useRef<EditorView | null>(null);
  const onScroll = (e: UIEvent<HTMLDivElement>) => {
    scroll.onScroll(e);
    editor.current?.requestMeasure();
  };
  // On a phone the last lines fade where the text is cut, and only there:
  // watched as the card or what it shows changes size.
  const content = useRef<HTMLDivElement>(null);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const box = scroll.ref.current;
    const inner = content.current;
    if (!isMobile || !box || !inner) return;
    const check = () => setCut(box.scrollHeight > box.clientHeight + 1);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(box);
    ro.observe(inner);
    return () => ro.disconnect();
  }, [isMobile, scroll.ref]);
  const parts = doc ? splitFrontmatter(doc.text) : null;
  return (
    <div
      ref={scroll.ref}
      onScroll={onScroll}
      data-testid="document-card"
      // A long text scrolls inside the card on a computer. On a phone a swipe
      // on the card scrolls the page, never the card: the text is cut, and its
      // title opens the whole page.
      data-scrolls={isMobile ? "page" : "card"}
      data-cut={isMobile ? cut : undefined}
      className={cn(
        "-m-3 h-[calc(100%+1.5rem)] min-w-0 p-3",
        isMobile
          ? cn("overflow-hidden", cut && "[mask-image:linear-gradient(to_bottom,black_75%,transparent)]")
          : "thin-scroll overflow-y-auto",
      )}
    >
      <div ref={content} className="min-w-0">
        {doc && parts && (
          <>
            {doc.summary.type === "source" && (
              <div data-testid="document-card-cover" className="mb-3 w-20">
                <Cover
                  entry={{
                    id: doc.summary.id,
                    title: doc.summary.title,
                    kind: fmString(doc.frontmatter.kind),
                    cover: fmString(doc.frontmatter.cover),
                    date: fmString(doc.frontmatter.date),
                    parent_id: null,
                    child_count: 0,
                  }}
                />
              </div>
            )}
            {/* Two columns only where the card is wide enough for them. */}
            <div className="@container min-w-0">
              <Properties doc={doc} fm={parts.fm} onFmChange={() => {}} inline locked columnsBy="container" />
            </div>
            <div className="mt-3 min-w-0">
              <Editor
                value={parts.body}
                onChange={() => {}}
                env={env}
                names={names}
                tags={s.tags}
                ariaLabel={doc.summary.title}
                readOnly
                checkboxes={false}
                register={false}
                compact
                onView={(v) => (editor.current = v)}
              />
            </div>
          </>
        )}
      </div>
      {hover && <HoverCard state={hover} excludeId={doc?.summary.id} onClose={() => setHover(null)} />}
    </div>
  );
}

/** Set up: pick the page, by its title. */
export function DocumentCardSetup({ card, onChoose, onCancel }: CardSetupProps) {
  const t = useT();
  const s = useStore();
  const chosen = s.docsById.get(pageOf(card));
  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="document-card-setup">
      <DocPicker
        types={PAGE_TYPES}
        value={chosen?.title ?? ""}
        onChange={(_, d) => {
          if (d) onChoose({ page: d.id, title: d.title });
        }}
        placeholder={t.dashboard.document_pick}
        testId="document-card-picker"
        autoFocus
        inlineList
        aliases
      />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="min-h-8 self-start"
        data-testid="document-card-cancel"
        onClick={onCancel}
      >
        {t.cancel}
      </Button>
    </div>
  );
}
