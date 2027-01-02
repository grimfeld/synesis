// Hub page: a Source or a Subject. The page gathers what points at it; the
// markdown body is an optional "About" at the bottom.
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import {
  ArrowUp,
  CalendarPlus,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleAlert,
  ExternalLink,
  FilePlus,
  ImagePlus,
  MapPin,
  Merge,
  NotebookPen,
  PenLine,
  Pencil,
  Plus,
  Trash2,
  Upload,
  X,
  Waypoints,
} from "lucide-react";
import { cn } from "cn";
import {
  api,
  fmString,
  type Backlink,
  type DocSummary,
  type DocType,
  type DocumentPayload,
  type EventCharacters,
  type Journey,
  type GazetteerHit,
  type Frontmatter,
  type LibraryEntry,
  type TrailEntry,
  type UnlinkedMentions as UnlinkedMentionsData,
  type VerseCount,
  LINKABLE_TARGET_TYPES,
} from "@/lib/api";
import {
  dateAdds,
  dateRows,
  HAS_DATES_SECTION,
  SPAN,
  propertiesLeftOut,
  type AddedDates,
  type SectionProps,
} from "@/lib/docTypes";
import { splitFrontmatter } from "@/lib/frontmatter";
import { canTurnIntoEvent, dateEventForm, removeDate, turnDateIntoEvent } from "@/lib/dateToEvent";
import { editFrontmatter } from "@/lib/editFrontmatter";
import type { EventForm } from "@/lib/hubEvents";
import { live } from "@/lib/live";
import { checkNewProperty, nameProblem } from "@/lib/propertyName";
import { useBoxText } from "@/lib/useBoxText";
import { useOnce } from "@/lib/useOnce";
import { useQuery } from "@/lib/useQuery";
import { listsDashboards, offersNewDashboard } from "@/lib/newDashboard";
import { DashboardsLine } from "./dashboard/DashboardsLine";
import { placesOfScripture } from "@/lib/placesOf";
import { onAllTimelinesLeftOut } from "@/lib/eventShows";
import { HUB_TIES, tieEntry, tiesLeftOut } from "@/lib/tieList";
import { lifePlaceDates, lifePlacesInProperties, type LifeDate } from "@/lib/ties";
import { useNames } from "@/lib/useNames";
import { sitesInProperties } from "@/lib/placeSites";
import { usePlaceSites } from "@/lib/usePlaceSites";
import { shortcut } from "@/lib/keys";
import {
  ancestorsOf,
  childKindFor,
  holderKindFor,
  isContainerKind,
  isSourceKind,
  partOfName,
  SOURCE_KINDS,
  type SourceKind,
} from "@/lib/library";
import { quoteBody } from "@/lib/clippingBody";
import { removeField, setField } from "@/lib/frontmatter";
import { spanText } from "@/lib/events";
import { useSiteEdit } from "@/lib/useSiteEdit";
import { kindCatalogue, kindOf, pickedPlace, stopChoices, type KindDef, type StopChoice } from "@/lib/map";
import { SmallMapCannotDraw, placePinHtml, useSmallMap } from "@/components/SmallMap";
import { usePlaceQuestion } from "@/components/PlaceQuestion";
import { pinIconSvg } from "@/lib/pinIcons";
import { useStore, usePane } from "@/lib/store";
import { deliverLatest } from "@/lib/latest";
import { editableCorners, isRegion } from "@/lib/border";
import { useBorders, useDeleteBorder, useDrawBorder, useImportBorder } from "@/lib/useBorders";
import { useRoughBorderIds } from "@/lib/roughBorders";
import { RoughBorderButton } from "@/components/RoughBorderButton";
import { takeHubFocus } from "@/lib/hubFocus";
import { useDocument } from "@/lib/useDocument";
import { MERGE_BUTTON } from "@/components/MergePlaces";
import { sourceLink } from "@/lib/docPicker";
import { findStudyNote, openStudyNote } from "@/lib/openStudyNote";
import { toast } from "sonner";
import type { LiveBody } from "@/lib/liveDocument";
import { propertyLabel, useLang, useT } from "@/i18n";
import { Editor } from "@/editor/Editor";
import { attachPictures } from "@/editor/pictures";
import type { EditorEnv } from "@/editor/decorations";
import { useEditorEnv } from "@/editor/useEditorEnv";
import { stamp } from "@/components/Dialogs";
import { SourcePicker, closePickerList, createSource } from "@/components/SourcePicker";
import { partOfLink, sourcePagePartOf } from "@/lib/sourcePicker";
import { ChipsRow, TagsRow, TitleEditor } from "@/components/DocHeader";
import { KindPicker } from "@/components/KindPicker";
import { EventDate, TypeDot } from "@/components/DocLink";
import { PlaceRowText } from "@/components/PlaceRowText";
import { SectionEntries } from "@/components/SectionEntries";
import { groupBacklinks, viaSummary } from "@/lib/backlinks";
import { sectionEntries, wholeExcerpt } from "@/lib/sections";
import { HoverCard, type HoverState } from "@/components/HoverCard";
import { FamilySection, FamilyTreeButton } from "@/components/FamilySection";
import { MadeFromItSection, MadeFromSection } from "@/components/DescentSection";
import { withoutDescent } from "@/lib/descent";
import { useDescent } from "@/lib/useDescent";
import { RelationsSection } from "@/components/RelationsSection";
import { EventShowsSection } from "@/components/EventShowsSection";
import { EventFormView, HubEventsSection } from "@/components/HubEventsSection";
import { CharacterPicker, PlacePicker, TieSection } from "@/components/TieSection";
import { ARTIFACT_OWNED, ArtifactFacts, ArtifactKindLine } from "@/components/ArtifactFacts";
import { HubTiesSection } from "@/components/HubTiesSection";
import { LifePlaceField } from "@/components/LifePlaceField";
import { PlaceLinkSection } from "@/components/PlaceLinkSection";
import { PlaceVerses } from "@/components/PlaceVerses";
import { PossibleSites } from "@/components/PossibleSites";
import { IconButton } from "@/components/IconButton";
import { HistoryButtons } from "@/components/HistoryButtons";
import { FieldError, PanelTitle } from "@/components/Field";
import {
  Backlinks,
  Properties,
  Section,
  UnlinkedMentions,
} from "@/components/RightPanel";
import { Cover } from "@/components/Cover";
import { DocLink } from "@/components/DocLink";
import { Input } from "@/components/ui/input";
import { MiniTimeline } from "@/components/MiniTimeline";
import { DatePreview } from "@/components/DatePreview";
import { PropertyMenu } from "@/components/PropertyMenu";
import { DatePicker } from "@/components/DatePicker";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { TutorialButton } from "@/components/TutorialPanel";
import { PaneButtons } from "@/components/Panes";
import { Skeleton } from "@/components/ui/skeleton";
import { Kbd } from "@/components/ui/kbd";
import { CaptureBox } from "@/components/CaptureBox";
import { captureRest } from "@/lib/captureRest";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export function HubView({ id }: { id: string }) {
  const s = useStore();
  const t = useT();
  const d = useDocument(id);
  const page = useCallback((el: HTMLDivElement | null) => takeHubFocus(id, el), [id]);
  const { edit: editSites } = useSiteEdit();
  const [hover, setHover] = useState<HoverState | null>(null);
  // Above both the Dates and the Properties sections: either may name a Date.
  const added = useAddedDates(id, d.doc?.frontmatter);
  const doc = d.doc;
  const mtime = doc?.summary.mtime;

  // Anything written anywhere may point at this Hub, and saving the Hub itself
  // changes what these lists say, so they follow both.
  const { data: backlinksData, refetch: refetchBacklinks } = useQuery<
    Backlink[]
  >({
    key: [id, mtime],
    deps: { any: true },
    fetch: () => api.backlinks(id),
  });
  const { data: unlinkedData, refetch: refetchUnlinked } =
    useQuery<UnlinkedMentionsData>({
      key: [id, mtime],
      deps: { any: true },
      fetch: () => api.unlinkedMentions(id),
    });
  // Material placed on a Board is visible from the document's side too, so
  // twelve Notes on a Board are not a one-way mirror (PLAN §17.6).
  const { data: boardsData } = useQuery<DocSummary[]>({
    key: [id, mtime],
    deps: { types: ["composition"] },
    fetch: () => api.boardsReferencing(id),
  });
  // A Translation's Descent sections list the pages on either side of it:
  // they are not listed again among its backlinks (spec #686). Asked once,
  // here, for both.
  const isTranslation = doc?.summary.type === "translation";
  const { data: answer } = useDescent(id, mtime ?? 0, isTranslation);
  // Only a Translation has one: a page that stopped being one keeps no answer.
  const descent = (isTranslation && answer) || undefined;
  const backlinks = useMemo(() => withoutDescent(backlinksData ?? [], descent), [backlinksData, descent]);
  const unlinked = useMemo<UnlinkedMentionsData>(
    () => unlinkedData ?? { items: [], total: 0 },
    [unlinkedData],
  );
  const boards = useMemo(() => boardsData ?? [], [boardsData]);
  // A Source's place among the others: the breadcrumb of what it sits
  // inside, and what its "Part of" picker may offer (§28.3). The Library's
  // own query, so a parent resolves exactly as it does on a Shelf.
  const isSource = doc?.summary.type === "source";
  const { data: libraryData } = useQuery<LibraryEntry[]>({
    key: [id, mtime],
    deps: { types: ["source"] },
    fetch: () => api.library(),
    enabled: isSource,
  });
  const library = useMemo(() => libraryData ?? [], [libraryData]);
  // An Event's Character count, for where it shows and its switch (ADR 0028).
  // Naming, creating or renaming a Character elsewhere changes the count.
  const isEvent = doc?.summary.type === "event";
  const { data: eventCharactersData } = useQuery<EventCharacters[]>({
    key: [id, mtime],
    deps: { types: ["character", "event"] },
    fetch: () => api.eventCharacters(),
    enabled: isEvent,
  });
  const eventCharacters = useMemo(
    () => (isEvent ? eventCharactersData?.find((e) => e.event === id) : undefined),
    [isEvent, eventCharactersData, id],
  );
  // Where a Source sits is read by the sidebar, the Library and this page's
  // breadcrumb, none of which a page's own save reaches: the engine announces
  // only changes made outside the app. So a saved change of parent or kind is
  // announced here, once it is on disk.
  const placeKey = isSource
    ? JSON.stringify([id, fmString(doc!.frontmatter.parent), fmString(doc!.frontmatter.kind)])
    : null;
  const lastPlace = useRef<string | null>(null);
  useEffect(() => {
    const prev = lastPlace.current;
    lastPlace.current = placeKey;
    if (!prev || !placeKey || prev === placeKey) return;
    if (JSON.parse(prev)[0] !== id) return;
    s.announceChanged([id]).catch(console.error);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeKey]);

  // Linking rewrites another document, so both lists are refetched together:
  // what leaves one joins the other (ADR 0011).
  const reload = useCallback(() => {
    refetchBacklinks();
    refetchUnlinked();
  }, [refetchBacklinks, refetchUnlinked]);

  const env = useEditorEnv(d.names, setHover);

  if (!doc)
    return (
      <div className="flex h-full flex-col">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3">
          <SidebarTrigger className="-ml-1" />
          <Skeleton className="h-4 w-48" />
        </header>
        <div className="mx-auto w-full max-w-[860px] space-y-3 px-8 py-8">
          <Skeleton className="h-8 w-1/2" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      </div>
    );

  const sum = doc.summary;
  const type = sum.type;
  const isScripture = type === "book" || type === "chapter" || type === "verse";
  const book = sum.book
    ? s.books.find((b) => b.number === sum.book)
    : undefined;
  const title = book
    ? type === "book"
      ? book.name
      : type === "chapter"
        ? `${book.name} ${sum.chapter}`
        : `${book.name} ${sum.chapter}:${sum.verse}`
    : sum.title;
  const url = fmString(doc.frontmatter.url).trim();

  const neighbours = (() => {
    if (!book || !sum.chapter) return null;
    if (type === "verse" && sum.verse) {
      const max = book.chapters[sum.chapter - 1];
      return {
        prev:
          sum.verse > 1
            ? () => s.openScripture(book.number, sum.chapter!, sum.verse! - 1)
            : undefined,
        next:
          sum.verse < max
            ? () => s.openScripture(book.number, sum.chapter!, sum.verse! + 1)
            : undefined,
        up: () => s.openScripture(book.number, sum.chapter!),
      };
    }
    if (type === "chapter") {
      return {
        prev:
          sum.chapter > 1
            ? () => s.openScripture(book.number, sum.chapter! - 1)
            : undefined,
        next:
          sum.chapter < book.chapters.length
            ? () => s.openScripture(book.number, sum.chapter! + 1)
            : undefined,
        up: () => s.openScripture(book.number),
      };
    }
    return null;
  })();

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-1 border-b bg-background px-3">
        <SidebarTrigger className="-ml-1" />
        {/* Not on a phone, as on a document's page: a Source's header needs
            the room for its own actions. */}
        <Separator
          orientation="vertical"
          className="mx-1 data-vertical:h-4 data-vertical:self-center max-md:hidden"
        />
        <HistoryButtons testid="hub" />
        <TypeDot type={type} className="mx-1.5 max-md:hidden" />
        <span
          className="min-w-0 flex-1 truncate text-sm text-muted-foreground"
          title={sum.path}
          data-testid="hub-type"
        >
          {typeLabel(doc, t)}
        </span>
        {neighbours && (
          <div className="flex items-center gap-0.5 rounded-lg border bg-muted/40 p-0.5">
            <IconButton label={t.up} size="icon-xs" onClick={neighbours.up}>
              <ArrowUp />
            </IconButton>
            <IconButton
              label={t.previous}
              size="icon-xs"
              disabled={!neighbours.prev}
              onClick={neighbours.prev}
            >
              <ChevronLeft />
            </IconButton>
            <IconButton
              label={t.next}
              size="icon-xs"
              disabled={!neighbours.next}
              onClick={neighbours.next}
            >
              <ChevronRight />
            </IconButton>
          </div>
        )}
        <span
          className={cn(
            "mx-2 text-xs text-muted-foreground transition-opacity",
            d.status === "idle" && "opacity-0",
          )}
          aria-live="polite"
        >
          {d.status === "saving" ? (
            t.saving
          ) : d.status === "saved" ? (
            t.saved
          ) : d.status === "error" ? (
            <CircleAlert className="inline size-3.5 text-destructive" />
          ) : (
            ""
          )}
        </span>
        <PaneButtons />
        <TutorialButton place={{ kind: "hub", type }} />
        {/* Show Places on map (#564), at every width: a Chapter's or a
            Book's header has room for it on a phone. */}
        {(type === "chapter" || type === "book") && <ScripturePlacesButton sum={sum} />}
        {/* A Character's place in the Family tree (#155), at every width:
            a Character's header has room for it on a phone. */}
        {type === "character" && <FamilyTreeButton id={sum.id} mtime={sum.mtime} />}
        {/* Not on a phone, where a Source's header is full already: the
            "Open local graph" Command reaches it there. */}
        <IconButton
          label={t.local_graph}
          data-testid="open-local-graph"
          className="hidden md:inline-flex"
          {...s.openViewClicks({ kind: "graph", focus: sum.id })}
        >
          <Waypoints />
        </IconButton>
        {type === "source" && url && (
          <IconButton
            label={t.open_url}
            onClick={() => openUrl(url).catch(console.error)}
          >
            <ExternalLink />
          </IconButton>
        )}
        {type === "source" && (
          <IconButton
            label={t.add_child_to(sum.title)}
            data-testid="hub-add-child"
            onClick={() =>
              s.setDialog({
                kind: "new",
                type: "source",
                // The parent is settled by standing on its page, so the
                // dialog opens with it filled and the kind it usually holds.
                fields: {
                  parent: sum.title,
                  parent_id: sum.id,
                  kind: childKindFor(fmString(doc.frontmatter.kind)),
                },
              })
            }
          >
            <Plus />
          </IconButton>
        )}
        {type === "source" && (
          <IconButton
            label={t.new_clipping_from}
            onClick={() =>
              s.setDialog({
                kind: "new",
                type: "clipping",
                fields: { source: sum.title, source_id: sum.id, url },
              })
            }
          >
            <PenLine />
          </IconButton>
        )}
        {type === "source" && (
          <IconButton
            label={t.new_note_from}
            onClick={() =>
              s.setDialog({
                kind: "new",
                type: "note",
                fields: { source: sum.title, source_id: sum.id },
              })
            }
          >
            <FilePlus />
          </IconButton>
        )}
        {type === "source" && <StudyNoteButton source={sum} />}
        {type === "place" && (
          <IconButton
            label={t.set_location}
            data-testid="set-location-open"
            onClick={() =>
              s.setDialog({
                kind: "set-location",
                id,
                onPick: (lat, lon, modern_name) =>
                  void editSites(id, { kind: "move", lat, lon, modern_name }),
              })
            }
          >
            <MapPin />
          </IconButton>
        )}
        {type === "place" && (
          <IconButton
            label={t.merge.action}
            data-testid={MERGE_BUTTON}
            onClick={() => s.setDialog({ kind: "merge-places", id })}
          >
            <Merge />
          </IconButton>
        )}
        {!isScripture && (
          <IconButton
            label={t.delete}
            className="text-muted-foreground hover:text-destructive"
            onClick={() => s.setDialog({ kind: "delete", id })}
          >
            <Trash2 />
          </IconButton>
        )}
      </header>
      <div ref={page} role="region" aria-label={title} data-testid="hub-page" className="thin-scroll min-h-0 flex-1 overflow-y-auto outline-none">
        <div className="mx-auto w-full max-w-[860px] px-8 pt-8 pb-24">
          <HubHeader
            doc={doc}
            title={title}
            readOnlyTitle={isScripture}
            onRename={d.rename}
            fm={d.fm}
            onFmChange={d.onFmChange}
            library={library}
          />
          {listsDashboards(type) && <DashboardsLine page={id} offersNew={offersNewDashboard(type)} />}
          <div className="mt-8 space-y-8">
            <TypeSection
              doc={doc}
              book={book}
              title={title}
              fm={d.fm}
              onFmChange={d.onFmChange}
              added={added}
              status={d.status}
              eventCharacters={eventCharacters}
              descent={descent}
            />
            {boards.length > 0 && (
              <Section
                title={t.boards}
                count={boards.length}
                hint={t.boards_hint}
              >
                <ul className="space-y-0.5" data-testid="hub-boards">
                  {boards.map((b) => (
                    <li key={b.id}>
                      <button
                        type="button"
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-accent"
                        onClick={() => {
                          s.setDocTab("board");
                          s.openDoc(b.id);
                        }}
                      >
                        <TypeDot type={b.type} />
                        <span className="min-w-0 flex-1 truncate">
                          {b.title}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </Section>
            )}
            <Backlinks items={backlinks} subject={type !== "source"} inline />
            {/* Adjacent to Backlinks: the same question asked the other way
                round, and the two lists never hold the same document. */}
            {doc && LINKABLE_TARGET_TYPES.includes(type) && (
              <UnlinkedMentions
                target={doc.summary}
                data={unlinked}
                onChanged={reload}
                inline
              />
            )}
            {/* Last but About: the file's own values, out of the header so
                they never read as the page's content (§28.2). */}
            {!isScripture && (
              <HubProperties
                doc={doc}
                fm={d.fm}
                onFmChange={d.onFmChange}
                library={library}
                eventCharacters={eventCharacters}
                onAddDate={
                  HAS_DATES_SECTION.includes(type)
                    ? (name) => added.add([name])
                    : undefined
                }
              />
            )}
            <About
              doc={doc}
              body={d.body}
              revision={d.revision}
              live={d.live}
              onBodyChange={d.setBodyText}
              env={env}
              names={d.names}
              title={title}
            />
          </div>
        </div>
      </div>
      {hover && (
        <HoverCard
          state={hover}
          excludeId={id}
          onClose={() => setHover(null)}
        />
      )}
    </div>
  );
}

/**
 * The Source's Cover on its own Hub, and the place to change it (ADR 0012).
 *
 * Copying happens here and now rather than being staged, because the Source
 * already exists: its title is settled, so the picture can be named after it
 * straight away. Only the New dialog has to wait.
 */
function SourceCover({
  doc,
  fm,
  onFmChange,
}: {
  doc: DocumentPayload;
  fm: string;
  onFmChange: (fm: string) => void;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const cover = fmString(doc.frontmatter.cover);

  const choose = async () => {
    const picked = await openFileDialog({
      multiple: false,
      filters: [
        { name: "Image", extensions: ["jpg", "jpeg", "png", "gif", "webp"] },
      ],
    });
    if (typeof picked !== "string") return;
    setBusy(true);
    try {
      const rel = await api.attachImage(doc.summary.title, picked);
      onFmChange(setField(fm, "cover", rel));
    } catch (e) {
      console.error(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    // Beside the title from tablet width up; on a phone that column would
    // break the title mid-word, so it sits under it, small (§28.3).
    <div data-testid="hub-cover" className="flex items-end gap-3 md:block md:w-24">
      <button
        type="button"
        data-testid="hub-cover-choose"
        className="group relative block w-20 shrink-0 rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:w-full"
        aria-label={t.cover_choose}
        title={t.cover_choose}
        disabled={busy}
        onClick={choose}
      >
        <Cover
          entry={{
            id: doc.summary.id,
            title: doc.summary.title,
            kind: fmString(doc.frontmatter.kind),
            cover,
            date: fmString(doc.frontmatter.date),
            parent_id: null,
            child_count: 0,
          }}
        />
        <span className="absolute inset-0 flex items-center justify-center rounded-md bg-black/50 opacity-0 transition-opacity group-hover:opacity-100">
          <ImagePlus className="size-5 text-white" />
        </span>
      </button>
      {/^https?:\/\//i.test(cover) && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-auto min-h-8 text-xs whitespace-normal md:mt-2 md:w-full"
          data-testid="hub-cover-save-copy"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const rel = await api.saveRemoteCover(doc.summary.title, cover);
              onFmChange(setField(fm, "cover", rel));
            } catch (e) {
              console.error(e);
            } finally {
              setBusy(false);
            }
          }}
        >
          {t.cover_save_copy}
        </Button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- header card

function HubHeader({
  doc,
  title,
  readOnlyTitle,
  onRename,
  fm,
  onFmChange,
  library,
}: {
  doc: DocumentPayload;
  title: string;
  readOnlyTitle: boolean;
  onRename: (t: string) => Promise<void>;
  fm: string;
  onFmChange: (fm: string) => void;
  library: LibraryEntry[];
}) {
  const s = useStore();
  const t = useT();
  const type = doc.summary.type;
  const hasAliases = HAS_ALIASES.includes(type);
  const kindText = typeof doc.frontmatter.kind === "string" ? doc.frontmatter.kind : "";
  const placeKind = useMemo(() => kindOf(kindText, kindCatalogue(s.placeKinds)), [kindText, s.placeKinds]);
  const isPlace =
    type === "place" && doc.summary.lat != null && doc.summary.lon != null;
  const aliasSuggestions = useMemo(() => [] as { value: string }[], []);
  // Only what says what this page is (§28.2): its type, title and Tags, and
  // the values a type edits with a control of its own. Every other Property
  // is at the foot of the page.
  return (
    <div
      data-testid="hub-header"
      className={cn(
        "grid gap-4 rounded-2xl border bg-card p-6 shadow-xs md:grid-cols-[1fr_auto]",
      )}
    >
      <div className="min-w-0">
        {type === "source" && (
          <SourceBreadcrumb doc={doc} fm={fm} onFmChange={onFmChange} library={library} />
        )}
        <div className="mb-1 flex items-center gap-2 text-xs font-medium text-muted-foreground uppercase">
          <TypeDot type={type} />
          <span data-testid="hub-type-line" className="min-w-0 break-words">
            {typeLabel(doc, t)}
          </span>
        </div>
        <TitleEditor
          title={title}
          readOnly={readOnlyTitle}
          onRename={onRename}
        />
        {type === "translation" && <TranslationLine doc={doc} />}
        {type === "source" && (
          <SourceKindLine doc={doc} fm={fm} onFmChange={onFmChange} library={library} />
        )}
        {type === "artifact" && <ArtifactKindLine doc={doc} fm={fm} onFmChange={onFmChange} />}
        <TagsRow doc={doc} fm={fm} onFmChange={onFmChange} />
        {hasAliases && (
          <div className="mt-2 flex items-start gap-2">
            <span className="mt-1 w-14 shrink-0 text-xs text-muted-foreground">
              {t.aliases}
            </span>
            <ChipsRow
              doc={doc}
              fm={fm}
              onFmChange={onFmChange}
              field="aliases"
              addLabel={t.add_alias}
              suggestions={aliasSuggestions}
            />
          </div>
        )}
        {type === "place" && (
          <div className="mt-2 flex items-center gap-2" data-testid="hub-kind">
            <span className="w-14 shrink-0 text-xs text-muted-foreground">{t.kind}</span>
            <KindPicker
              value={kindText}
              onChange={(k) => onFmChange(setField(fm, "kind", k))}
            />
          </div>
        )}
      </div>
      {type === "source" && (
        // The same slot a Place uses for its mini-map: a Source's Cover is
        // what identifies it at a glance, in the Library and here (ADR 0012).
        <SourceCover doc={doc} fm={fm} onFmChange={onFmChange} />
      )}
      {isPlace && (
        <button
          data-testid="hub-map"
          type="button"
          className="group relative h-40 w-full overflow-hidden rounded-xl border md:w-56"
          {...s.openViewClicks({ kind: "map", show: { place: doc.summary.id } })}
          title={t.show_on_map}
        >
          <MiniMap lat={doc.summary.lat!} lon={doc.summary.lon!} kind={placeKind} />
          <span className="absolute right-2 bottom-2 flex items-center gap-1 rounded-md bg-popover/90 px-1.5 py-0.5 text-[11px] text-popover-foreground opacity-0 transition-opacity group-hover:opacity-100">
            <MapPin className="size-3" />
            {t.show_on_map}
          </span>
        </button>
      )}
    </div>
  );
}

// A Character's Kinship as written in its front matter (ADR 0024, 0027).
const KINSHIP_PROPERTIES = ["father", "mother", "spouses", "ancestors"];

// Every Topical Subject may go by other names. Scripture generates its own,
// and a Source's other names are not something it links by.
const HAS_ALIASES: readonly DocType[] = ["place", "character", "concept", "event", "journey", "translation", "artifact"];

/** Whether a Translation is marked as an original-language text (spec #685). */
function isOriginalText(doc: DocumentPayload): boolean {
  const v = doc.frontmatter.original_text;
  return v === true || fmString(v).trim().toLowerCase() === "true";
}

/**
 * What a page's type line says: its type, or for a Translation marked as an
 * original-language text, that instead of "Translation" (spec #685).
 */
function typeLabel(doc: DocumentPayload, t: ReturnType<typeof useT>): string {
  const type = doc.summary.type;
  if (type === "translation" && isOriginalText(doc)) return t.translation.original_text;
  return t.types[type];
}

/**
 * A Translation's Dates and Language under its title, as written (ADR 0005):
 * "382 CE – c. 405 CE · Latin". Nothing at all when both are empty.
 */
function TranslationLine({ doc }: { doc: DocumentPayload }) {
  const dates = spanText(fmString(doc.frontmatter.start), fmString(doc.frontmatter.end));
  const language = fmString(doc.frontmatter.language).trim();
  if (!dates && !language) return null;
  return (
    <p
      data-testid="hub-translation-line"
      className="mt-1 flex min-w-0 flex-wrap gap-x-2 text-sm break-words text-muted-foreground"
    >
      {dates && (
        <span data-testid="hub-translation-dates" className="min-w-0 break-words">
          {dates}
        </span>
      )}
      {dates && language && <span aria-hidden="true">·</span>}
      {language && (
        <span data-testid="hub-translation-language" className="min-w-0 break-words">
          {language}
        </span>
      )}
    </p>
  );
}

/**
 * A Translation's Language, in the user's own words, and its original-language
 * mark (spec #685). The Language is written when the field is left or on
 * Enter; the mark at once, and the focus stays on it.
 */
function TranslationSection({
  doc,
  fm,
  onFmChange,
}: {
  doc: DocumentPayload;
  fm: string;
  onFmChange: (fm: string) => void;
}) {
  const t = useT();
  const language = fmString(doc.frontmatter.language);
  const entered = useRef<string | null>(null);
  const hint = useId();
  const field = useRef<HTMLInputElement>(null);
  // Keyed by the page alone, so a write made here never remounts the field
  // and takes the focus from it; a change from elsewhere (the file edited in
  // Obsidian) shows once the field is not being typed in.
  useEffect(() => {
    const el = field.current;
    if (el && document.activeElement !== el) el.value = language;
  }, [language]);
  const commit = (value: string) => {
    const next = value.trim();
    if (next !== language.trim()) onFmChange(setField(fm, "language", next));
  };
  return (
    <section data-testid="hub-translation" className="space-y-3">
      <PanelTitle>{t.translation.language}</PanelTitle>
      <Input
        key={doc.summary.id}
        ref={field}
        data-testid="hub-translation-language-input"
        className="h-8 min-w-0 text-sm"
        defaultValue={language}
        aria-label={t.translation.language}
        placeholder={t.translation.language_placeholder}
        onFocus={(e) => {
          entered.current = e.target.value;
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            entered.current = e.currentTarget.value;
            commit(e.currentTarget.value);
          }
        }}
        onBlur={(e) => {
          if (e.target.value !== entered.current) commit(e.target.value);
        }}
      />
      <label className="flex min-w-0 items-start gap-2 text-sm">
        <input
          type="checkbox"
          data-testid="hub-translation-original"
          className="mt-0.5 size-4 shrink-0"
          checked={isOriginalText(doc)}
          aria-describedby={hint}
          onChange={(e) => onFmChange(setField(fm, "original_text", e.target.checked))}
        />
        <span className="min-w-0 break-words">
          {t.translation.original_text}
          <span
            id={hint}
            className="block text-xs break-words text-muted-foreground"
          >
            {t.translation.original_text_hint}
          </span>
        </span>
      </label>
    </section>
  );
}

/**
 * Properties this page edits with a control of their own, so neither the
 * Properties section nor the Dates section offers the same value a second
 * time. The Dates are not here: what the Dates section shows is decided per
 * page (`propertiesLeftOut`).
 */
function ownedProperties(type: DocType): string[] {
  return [
    ...(HAS_ALIASES.includes(type) ? ["aliases"] : []),
    // A Place's kind has its own picker (PLAN §27.12), and so has a
    // Source's (§28.1), with its Cover and its "Part of" (§28.3).
    ...(type === "place" ? ["kind", "border"] : []),
    ...(type === "source" ? ["kind", "cover", "parent"] : []),
    // A Translation's Language and its original-language mark have their
    // own controls on its page (spec #685).
    ...(type === "translation" ? ["language", "original_text"] : []),
    // An Artifact's kind and facts are edited on its page (spec #667).
    ...(type === "artifact" ? ARTIFACT_OWNED : []),
    // A Character's Kinship is edited in the Family section (PLAN §32), never
    // as raw front matter rows.
    ...(type === "character" ? KINSHIP_PROPERTIES : []),
  ];
}

/**
 * The file's own values, at the foot of a Hub (§28.2): out of the header,
 * where a grid of fields read as what the page was about.
 */
function HubProperties({
  doc,
  fm,
  onFmChange,
  library,
  onAddDate,
  eventCharacters,
}: {
  doc: DocumentPayload;
  fm: string;
  onFmChange: (fm: string) => void;
  library: LibraryEntry[];
  /** An Event's count: a yes or no its switch shows is not offered again here. */
  eventCharacters?: EventCharacters;
  /** Where a Date named in "Add property" goes, on a Hub with a Dates section. */
  onAddDate?: (name: string) => void;
}) {
  const s = useStore();
  const t = useT();
  const names = useNames();
  const type = doc.summary.type;
  // A Character's birth and death Places: beside their Dates when each is a
  // link to a Place, else here as written, saying why.
  const lifePlaces = useMemo(
    () =>
      type === "character"
        ? lifePlacesInProperties(fm, splitFrontmatter(doc.text).fm, s.docs, names)
        : { leftOut: [], hinted: [] },
    [type, fm, doc.text, s.docs, names],
  );
  // A Place's own sites and the user's word on its main one: in the Possible
  // sites section while they can be read and it shows them.
  const placeSites = usePlaceSites(doc.summary.id, fm, type === "place");
  const sites = useMemo(() => sitesInProperties(doc.frontmatter, fm, placeSites), [doc.frontmatter, fm, placeSites]);
  const hints = useMemo(
    () => ({
      ...Object.fromEntries(lifePlaces.hinted.map((k) => [k, t.ties_edit.life_place_unread])),
      ...Object.fromEntries(
        sites.hinted.map((k) => [k, k === "site_certainty" ? t.sites.certainty_unread : t.sites.unread]),
      ),
    }),
    [lifePlaces, sites, t],
  );
  // Exactly what the Dates section shows, and what the page's own controls
  // edit: never offered twice, never offered nowhere.
  const leftOut = useMemo(
    () =>
      propertiesLeftOut({
        type,
        frontmatter: doc.frontmatter,
        types: s.schema.types,
        owned: [
          ...ownedProperties(type),
          ...(type === "event" ? onAllTimelinesLeftOut(eventCharacters, doc.frontmatter) : []),
          // An Event's Place and Characters, where their own sections can
          // show them: read back in the live front matter and the saved text.
          ...tiesLeftOut(type, fm, splitFrontmatter(doc.text).fm),
          ...lifePlaces.leftOut,
          ...sites.leftOut,
        ],
      }),
    [type, doc.frontmatter, doc.text, s.schema.types, eventCharacters, fm, lifePlaces, sites],
  );
  // A Source inside another changes that from its breadcrumb; one that
  // stands alone has no breadcrumb, so its "Part of" is here (§28.3).
  const own = library.find((e) => e.id === doc.summary.id);
  const standsAlone = type === "source" && !!own && !own.parent_id;
  return (
    <section data-testid="hub-properties">
      <PanelTitle className="mb-3">{t.properties}</PanelTitle>
      {standsAlone && (
        <div className="mb-1.5 flex items-start gap-2 text-sm" data-testid="hub-part-of">
          {/* Beside the box, not mid-way down the list opened under it. */}
          <span className="w-24 shrink-0 truncate pt-2 text-xs text-muted-foreground">
            {t.parent_source}
          </span>
          <div className="min-w-0 flex-1">
            <PartOfPicker doc={doc} fm={fm} onFmChange={onFmChange} library={library} />
          </div>
        </div>
      )}
      {/* Whatever the rest of this page already edits: every Date in the Dates
          section, the Aliases in their own row. Offering the same value twice
          is how one of them comes to disagree. */}
      <Properties
        doc={doc}
        fm={fm}
        onFmChange={onFmChange}
        hide={leftOut}
        hints={hints}
        onAddDate={onAddDate}
        inline
      />
    </section>
  );
}

/**
 * Choose the Source this one sits inside (§20.11) with the Source picker
 * (spec #325): an existing Source, told apart by its kind and parents, or
 * "Create '<name>'". Never itself or one of its own parts, which would make a
 * loop. `holder` narrows it to the kind that holds this one, when a chapter
 * or an issue was just named (§28.7), and a Source created here starts as
 * that kind, else as a book (`sourcePagePartOf`).
 */
function PartOfPicker({
  doc,
  fm,
  onFmChange,
  library,
  holder,
  onDone,
  autoFocus,
}: {
  doc: DocumentPayload;
  fm: string;
  onFmChange: (fm: string) => void;
  library: LibraryEntry[];
  holder?: SourceKind | null;
  onDone?: () => void;
  autoFocus?: boolean;
}) {
  const s = useStore();
  const t = useT();
  const id = doc.summary.id;
  const own = library.find((e) => e.id === id);
  const current = partOfName(library, id, fmString(doc.frontmatter.parent)) ?? "";
  const place = useMemo(() => sourcePagePartOf(library, id, holder ?? null), [library, id, holder]);
  return (
    <SourcePicker
      place={place}
      testId="part-of-picker"
      ariaLabel={t.parent_source}
      value={current}
      valueId={own?.parent_id ?? undefined}
      inlineList
      autoFocus={autoFocus}
      // Only a pick writes: typing over the box takes nothing from the file;
      // "Not part of anything" is what empties it.
      onChange={(d) => {
        if (!d) return;
        onFmChange(setField(fm, "parent", partOfLink(d, s.docs)));
        onDone?.();
      }}
      // Its panel asks no Part of: a chapter made here waits on Unshelved.
      onCreate={(draft) => createSource(s, draft)}
    />
  );
}

/**
 * Where a Source sits (§28.3): each Source it is inside, outermost first,
 * each opening its own page, then the way to change it. Nothing for a Source
 * that stands alone.
 */
function SourceBreadcrumb({
  doc,
  fm,
  onFmChange,
  library,
}: {
  doc: DocumentPayload;
  fm: string;
  onFmChange: (fm: string) => void;
  library: LibraryEntry[];
}) {
  const s = useStore();
  const t = useT();
  const [open, setOpen] = useState(false);
  const chain = useMemo(() => ancestorsOf(library, doc.summary.id), [library, doc.summary.id]);
  if (chain.length === 0) return null;
  return (
    <nav
      data-testid="hub-breadcrumb"
      aria-label={t.parent_source}
      className="mb-2 flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5 text-sm text-muted-foreground"
    >
      {chain.map((a) => (
        <span key={a.id} className="flex min-w-0 items-center gap-1">
          <button
            type="button"
            data-testid="breadcrumb-step"
            className="min-w-0 truncate underline-offset-4 hover:text-foreground hover:underline"
            {...s.openDocClicks(a.id)}
          >
            {a.title}
          </button>
          <ChevronRight className="size-3.5 shrink-0" />
        </span>
      ))}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <IconButton label={t.part_of_change} size="icon-xs" data-testid="part-of-edit">
            <Pencil />
          </IconButton>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="max-h-(--radix-popover-content-available-height) w-72 max-w-[calc(100vw-1rem)] space-y-2 overflow-y-auto"
          data-testid="part-of-popover"
          // Escape closes the picker's list or backs out of its panel first.
          onEscapeKeyDown={(e) => {
            if (closePickerList(e)) e.preventDefault();
          }}
        >
          {/* Above the picker, where its list of names cannot cover it. */}
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <span className="text-xs font-medium text-muted-foreground">{t.parent_source}</span>
            <Button
              size="sm"
              variant="ghost"
              className="h-auto min-h-7 px-2 text-xs whitespace-normal"
              data-testid="part-of-clear"
              onClick={() => {
                onFmChange(removeField(fm, "parent"));
                setOpen(false);
              }}
            >
              <X />
              {t.part_of_clear}
            </Button>
          </div>
          <PartOfPicker
            doc={doc}
            fm={fm}
            onFmChange={onFmChange}
            library={library}
            onDone={() => setOpen(false)}
            autoFocus
          />
        </PopoverContent>
      </Popover>
    </nav>
  );
}

/**
 * A Source's kind, as a picker of the nine (§28.1), and its date beside it:
 * "Book · 2019". Naming a chapter or an issue on a Source that sits inside
 * nothing asks at once what holds it (§28.7); dismissing that keeps the kind,
 * and the Source waits on Unshelved.
 */
function SourceKindLine({
  doc,
  fm,
  onFmChange,
  library,
}: {
  doc: DocumentPayload;
  fm: string;
  onFmChange: (fm: string) => void;
  library: LibraryEntry[];
}) {
  const t = useT();
  const [ask, setAsk] = useState<SourceKind | null>(null);
  /** What to ask for once the menu of kinds has gone. */
  const toAsk = useRef<SourceKind | null>(null);
  const kindButton = useRef<HTMLButtonElement>(null);
  const kindsOpen = useRef(false);
  const raw = fmString(doc.frontmatter.kind).trim();
  const kind = raw.toLowerCase();
  const known = isSourceKind(kind);
  const date = fmString(doc.frontmatter.date).trim();
  const own = library.find((e) => e.id === doc.summary.id);
  const hasParent = own ? !!own.parent_id : !!linkTarget(fmString(doc.frontmatter.parent));
  const kinds = t.kinds as Record<SourceKind, string>;
  return (
    <>
      <Popover open={ask !== null} onOpenChange={(o) => !o && setAsk(null)}>
        <PopoverAnchor asChild>
          <div className="mt-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1" data-testid="hub-kind-line">
            <Select
              value={known ? kind : raw}
              onOpenChange={(o) => {
                kindsOpen.current = o;
              }}
              onValueChange={(k) => {
                onFmChange(setField(fm, "kind", k));
                const holder = hasParent ? null : holderKindFor(k);
                // Typing on the closed button picks a kind too, with no menu to wait
                // for, only the key: asked sooner, its letter lands in the question.
                if (kindsOpen.current) toAsk.current = holder;
                else setTimeout(() => setAsk(holder), 0);
              }}
            >
              <SelectTrigger
                size="sm"
                aria-label={t.kind}
                ref={kindButton}
                data-testid="hub-source-kind"
                className="h-auto min-h-7 max-w-full text-xs whitespace-normal"
              >
                <SelectValue placeholder={t.kind} />
              </SelectTrigger>
              <SelectContent
                onCloseAutoFocus={(e) => {
                  if (!toAsk.current) return;
                  // The menu hands the focus back to its button only now, and
                  // that move would dismiss a question asked any sooner.
                  e.preventDefault();
                  kindButton.current?.focus({ preventScroll: true });
                  setAsk(toAsk.current);
                  toAsk.current = null;
                }}
              >
                {/* A hand-written kind is shown as written, never rewritten
                    until the user picks one of the nine (ADR 0003). */}
                {raw && !known && (
                  <SelectItem value={raw} disabled>
                    {raw}
                  </SelectItem>
                )}
                {SOURCE_KINDS.map((k) => (
                  <SelectItem key={k} value={k} data-testid={`kind-option-${k}`}>
                    {kinds[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {date && (
              <span className="min-w-0 text-sm text-muted-foreground" data-testid="hub-source-date">
                · {date}
              </span>
            )}
          </div>
        </PopoverAnchor>
        <PopoverContent
          align="start"
          className="max-h-(--radix-popover-content-available-height) w-72 max-w-[calc(100vw-1rem)] space-y-2 overflow-y-auto"
          data-testid="part-of-ask"
          onEscapeKeyDown={(e) => {
            if (closePickerList(e)) e.preventDefault();
          }}
        >
          <div className="text-sm font-medium">{t.part_of_ask}</div>
          <p className="text-xs text-muted-foreground">{t.part_of_ask_hint}</p>
          <PartOfPicker
            doc={doc}
            fm={fm}
            onFmChange={onFmChange}
            library={library}
            holder={ask}
            onDone={() => setAsk(null)}
            autoFocus
          />
        </PopoverContent>
      </Popover>
      {raw && !known && (
        <p className="mt-1 text-xs text-muted-foreground" data-testid="hub-kind-unknown">
          {t.kind_unknown(raw)}
        </p>
      )}
    </>
  );
}

/**
 * A Place's small map (#431): the Map's base map in the chosen map type, still,
 * with the Place's badge. Where it cannot be drawn it says why in its place.
 */
function MiniMap({ lat, lon, kind }: { lat: number; lon: number; kind: KindDef | null }) {
  const t = useT();
  const small = useSmallMap({
    center: [lat, lon],
    zoom: 6,
    still: true,
    pinHtml: placePinHtml(kind?.token ?? null, kind ? pinIconSvg(kind.icon, 13) : null),
    pinTestId: "hub-map-pin",
  });
  const { map, pin } = small;
  useEffect(() => {
    map.current?.map.jumpTo({ center: [lon, lat] });
    pin.current?.setLngLat([lon, lat]);
  }, [lat, lon, map, pin]);
  if (small.cannotDraw) return <SmallMapCannotDraw testId="hub-map-cannot-draw" text={t.small_map_cannot_draw} />;
  return <div ref={small.ref} data-testid="hub-map-view" className="pointer-events-none h-full w-full" />;
}

// -------------------------------------------------------------- type section

/**
 * Which sections each type's Hub shows around its Dates section. Whether there
 * is a Dates section, between `before` and `after`, is `HAS_DATES_SECTION`'s
 * to say: the Properties section reads the same list to leave those Dates out.
 *
 * A total map rather than a switch with a `default: return null`: a type added
 * to `DocType` without an entry here is a compile error naming the missing
 * key, where before it rendered an empty Hub in silence.
 *
 * `null` is a type that shows no type-specific section but the Dates one, if
 * it has that, said out loud.
 */
const HUB_SECTIONS: Record<
  DocType,
  {
    before?: (p: SectionProps) => ReactNode;
    after?: (p: SectionProps) => ReactNode;
  } | null
> = {
  source: { before: ({ doc }) => <SourceSection doc={doc} /> },
  book: {
    before: ({ doc, book, title }) =>
      book ? <ScriptureSection doc={doc} book={book} title={title} /> : null,
  },
  chapter: {
    before: ({ doc, book, title }) =>
      book ? <ScriptureSection doc={doc} book={book} title={title} /> : null,
  },
  verse: {
    before: ({ doc, book, title }) =>
      book ? <ScriptureSection doc={doc} book={book} title={title} /> : null,
  },
  journey: {
    before: ({ doc, fm, onFmChange }) => (
      <JourneySection doc={doc} fm={fm} onFmChange={onFmChange} />
    ),
    // The Events naming it, read-only: no Add on a Journey's Hub (spec #363).
    after: ({ doc }) => <HubEventsSection doc={doc} />,
  },
  translation: {
    before: ({ doc, fm, onFmChange }) => (
      <TranslationSection doc={doc} fm={fm} onFmChange={onFmChange} />
    ),
    // Its Descent (spec #686), one list under the other at every width.
    after: ({ doc, fm, descent }) => (
      <>
        <MadeFromSection doc={doc} fm={fm} />
        <MadeFromItSection doc={doc} descent={descent} />
      </>
    ),
  },
  event: {
    after: (p) => (
      <>
        <EventShowsSection
          doc={p.doc}
          fm={p.fm}
          onFmChange={p.onFmChange}
          status={p.status}
          entry={p.eventCharacters}
        />
        <EventPlace doc={p.doc} fm={p.fm} />
        <EventCharacters doc={p.doc} fm={p.fm} />
      </>
    ),
  },
  character: {
    after: ({ doc, fm, onFmChange }) => (
      <>
        <HubEventsSection doc={doc} side="character" />
        <FamilySection doc={doc} fm={fm} onFmChange={onFmChange} />
        <RelationsSection doc={doc} />
        <HubTiesSection doc={doc} fm={fm} />
      </>
    ),
  },
  place: {
    before: ({ doc, fm }) => (
      <>
        <PlaceLinkSection doc={doc} />
        <PossibleSites key={doc.summary.id} doc={doc} fm={fm} />
        <BorderSection doc={doc} />
      </>
    ),
    after: ({ doc, fm }) => (
      <>
        <HubEventsSection doc={doc} side="place" />
        <HubTiesSection doc={doc} fm={fm} />
        <PlaceVerses key={doc.summary.id} doc={doc} />
      </>
    ),
  },
  // The Events naming it, read-only: no Add on a Concept's Hub (spec #363).
  concept: { after: ({ doc }) => <HubEventsSection doc={doc} /> },
  // Its facts: Made, Made at, Found, Found at, Kept at, Holds, web address (spec #667).
  artifact: {
    before: ({ doc, fm, onFmChange }) => <ArtifactFacts doc={doc} fm={fm} onFmChange={onFmChange} />,
  },
  // Writings open in the editor and have no Hub of their own (CONTEXT.md).
  note: null,
  clipping: null,
  composition: null,
  dashboard: null,
  other: null,
};

/**
 * An Event's Place (spec #362): picked, changed and cleared on its Hub; Show
 * on map goes to it, when it has a position or a Border to go to (#441).
 */
function EventPlace({ doc, fm }: { doc: DocumentPayload; fm: string }) {
  const t = useT();
  const tie = HUB_TIES.event!.find((x) => x.key === "place")!;
  return (
    <TieSection
      doc={doc}
      fm={fm}
      tie={tie}
      testId="hub-event-place"
      words={{ add: t.ties_edit.add_place, change: t.ties_edit.change_place, wrongType: t.ties_edit.not_a_place }}
      picker={(p) => <PlacePicker {...p} />}
      action={(tied) => {
        const located = tied.find((p) => p.lat != null && p.lon != null);
        if (located) return <ShowOnMapButton place={located.id} />;
        return tied.length > 0 && <ShowBorderedOnMap places={tied} />;
      }}
    />
  );
}

function ShowOnMapButton({ place }: { place: string }) {
  const t = useT();
  const s = useStore();
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      data-testid="event-show-on-map"
      className="h-auto min-h-7 max-w-full text-left whitespace-normal"
      {...s.openViewClicks({ kind: "map", show: { place } })}
    >
      <MapPin />
      {t.show_on_map}
    </Button>
  );
}

/**
 * Show Places on map on a Chapter's or a Book's page (#564): the Map on the
 * Places linked to by the documents citing it. Off, kept focusable so its
 * tooltip says why, when nothing citing it links to a Place.
 */
function ScripturePlacesButton({ sum }: { sum: DocSummary }) {
  const s = useStore();
  const t = useT();
  const book = sum.book ?? 0;
  const chapter = sum.type === "chapter" ? (sum.chapter ?? undefined) : undefined;
  // What cites the page is anything in the Vault, so any write may move it.
  const { data } = useQuery<string[]>({
    key: [book, chapter],
    deps: { any: true },
    fetch: () => api.placesCiting(book, chapter),
  });
  const places = placesOfScripture(sum, s.books, data ?? []);
  return (
    <IconButton
      label={places || !data ? t.places_on_map : t.places_on_map_none_cited}
      data-testid="hub-places-map"
      aria-disabled={!places}
      className={cn(!places && "opacity-50")}
      {...s.clicks((where) => {
        if (places) s.openIn({ kind: "map", places }, where);
      })}
    >
      <MapPin />
    </IconButton>
  );
}

/** For Places with no position: the Borders, read only then, say whether one is on the Map. */
function ShowBorderedOnMap({ places }: { places: DocSummary[] }) {
  const { borders } = useBorders();
  const place = places.find((p) => borders.some((b) => b.doc === p.id && b.status === "ok"));
  return place ? <ShowOnMapButton place={place.id} /> : null;
}

/** An Event's Characters (spec #362): added and removed on its Hub, many wrapping. */
function EventCharacters({ doc, fm }: { doc: DocumentPayload; fm: string }) {
  const t = useT();
  const tie = HUB_TIES.event!.find((x) => x.key === "characters")!;
  return (
    <TieSection
      doc={doc}
      fm={fm}
      tie={tie}
      testId="hub-event-characters"
      words={{ add: t.ties_edit.add_character, wrongType: t.ties_edit.not_a_character }}
      picker={(p) => <CharacterPicker {...p} />}
    />
  );
}

function TypeSection(p: SectionProps) {
  const type = p.doc.summary.type;
  const sections = HUB_SECTIONS[type];
  return (
    <>
      {sections?.before?.(p)}
      {HAS_DATES_SECTION.includes(type) && (
        <DatesSection
          doc={p.doc}
          fm={p.fm}
          onFmChange={p.onFmChange}
          added={p.added}
        />
      )}
      {sections?.after?.(p)}
    </>
  );
}

/** The list a `places` Property holds, whatever shape YAML gave it. */
function stopList(v: unknown): string[] {
  if (Array.isArray(v)) return v.map((x) => String(x));
  if (typeof v === "string" && v.trim()) return [v];
  return [];
}

/** The document a `[[wikilink]]` names, or the text itself when it is bare. */
function linkTarget(raw: string): string {
  const m = raw.match(/^\s*\[\[([^\]|]+)(?:\|[^\]]*)?\]\]\s*$/);
  return (m ? m[1] : raw).trim();
}

/**
 * A Journey's Stops in travel order (PLAN §19.11): reorder, remove, and add
 * from the Vault's Places. The order of this list is the route, so it is
 * edited here rather than through the plain `list` widget, which cannot
 * reorder — and getting the order wrong on a first pass is certain.
 */
function JourneySection({
  doc,
  fm,
  onFmChange,
}: {
  doc: DocumentPayload;
  fm: string;
  onFmChange: (fm: string) => void;
}) {
  const s = useStore();
  const t = useT();
  const [journey, setJourney] = useState<Journey | null>(null);
  const id = doc.summary.id;

  useEffect(
    () =>
      deliverLatest(api.journeys(), (js) =>
        setJourney(js.find((j) => j.doc.id === id) ?? null),
      ),
    [id, s.changeTick, doc.summary.mtime],
  );

  const stops = journey?.stops ?? [];
  const cannot = stops.filter((x) => x.status !== "ok").length;

  // Written the way every other list Property is (ChipsRow): through the
  // frontmatter text, so one edit path serves the app and Obsidian alike.
  // The list as last written, until the saved document catches up: two quick
  // clicks on the arrows must each start from the order the previous one left.
  const written = useRef<{ from: unknown; places: string[] } | null>(null);
  const places = () =>
    written.current && written.current.from === doc.frontmatter.places
      ? written.current.places
      : stopList(doc.frontmatter.places);
  const write = (next: string[]) => {
    written.current = { from: doc.frontmatter.places, places: next };
    onFmChange(setField(fm, "places", next.length ? next : null));
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= stops.length) return;
    const raw = places();
    const next = [...raw];
    const [x] = next.splice(from, 1);
    next.splice(to, 0, x);
    write(next);
  };
  const remove = (i: number) => {
    const next = places().filter((_, n) => n !== i);
    write(next);
  };

  const why = (status: string) =>
    status === "no_coords"
      ? t.journey_stop_no_coords
      : status === "unresolved"
        ? t.journey_stop_unresolved
        : status === "not_a_place"
          ? t.journey_stop_not_a_place
          : "";

  return (
    <section
      data-testid="journey-stops"
      className="rounded-2xl border bg-card p-6 shadow-xs"
    >
      <h2 className="mb-1 text-sm font-semibold">{t.journey_stops}</h2>
      <p className="mb-3 text-xs text-muted-foreground">
        {t.journey_stops_hint}
      </p>
      {cannot > 0 && (
        <p
          data-testid="journey-undrawable"
          className="mb-3 text-xs text-muted-foreground"
        >
          {t.journey_undrawable(cannot)}
        </p>
      )}
      {stops.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t.no_journey_stops}</p>
      ) : (
        <ol className="flex flex-col gap-1">
          {stops.map((stop, i) => (
            <li
              key={`${stop.target}-${i}`}
              data-testid="journey-stop"
              data-status={stop.status}
              className="flex min-w-0 items-center gap-2 rounded-lg border px-2 py-1.5"
            >
              <span className="w-6 shrink-0 text-xs tabular-nums text-muted-foreground">
                {i + 1}
              </span>
              {/* Why a Stop cannot be drawn goes under its name, not beside
                  it: « Pas encore de coordonnées » beside a name on a phone
                  left no room for the name. */}
              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  className="block max-w-full truncate text-left text-sm hover:underline underline-offset-2"
                  {...s.openLinkClicks(linkTarget(stop.target))}
                >
                  {stop.doc?.title ?? linkTarget(stop.target)}
                </button>
                {stop.status !== "ok" && (
                  <span className="block text-[11px] text-muted-foreground">
                    {why(stop.status)}
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t.journey_move_up}
                  disabled={i === 0}
                  onClick={() => move(i, i - 1)}
                >
                  <ChevronUp />
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t.journey_move_down}
                  disabled={i === stops.length - 1}
                  onClick={() => move(i, i + 1)}
                >
                  <ChevronDown />
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t.journey_remove_stop}
                  onClick={() => remove(i)}
                >
                  <X />
                </Button>
              </div>
            </li>
          ))}
        </ol>
      )}
      <StopPicker
        page={id}
        // A path link to that very page when its title is shared (PLAN §43).
        onAdd={(place) => write([...places(), tieEntry(place, s.docs)])}
      />
      <Button
        size="sm"
        variant="outline"
        className="mt-3"
        data-testid="journey-show-on-map"
        // The Map follows it (spec #544): draws and fits the route, and opens
        // the panel; closing that puts the Map's filters back as they were.
        {...s.openViewClicks({ kind: "map", show: { journey: id } })}
      >
        <MapPin />
        {t.show_on_map}
      </Button>
    </section>
  );
}

/**
 * "Add a Stop" (PLAN §19.11): search the Vault's Places first and the bundled
 * Bible places second; picking a Bible place makes the Place, coordinates and
 * all, so a twelve-Stop Journey is twelve picks rather than twelve trips to
 * the New Place dialog. It stays open after a pick, because Stops come in
 * runs, and appends: the move buttons put a Stop where it belongs. `page` is
 * the Journey's: the Bible places its Passages name come first (§40).
 */
function StopPicker({ page, onAdd }: { page: string; onAdd: (place: DocSummary) => void }) {
  const s = useStore();
  const t = useT();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const { data: hits } = useQuery<GazetteerHit[]>({
    key: [q.trim(), page],
    // The list ships with the app, but which of its places the Vault holds
    // (PLAN §43) and the Journey's Passages, which order it (§40), change
    // with any page: a Place added elsewhere is never offered as new.
    deps: { any: true },
    enabled: open && q.trim() !== "",
    fetch: () => api.gazetteer(q, 8, page),
  });
  const places = useMemo(() => s.docs.filter((d) => d.type === "place"), [s.docs]);
  const lang = useLang();
  const choices = useMemo(
    () => stopChoices(q, places, q.trim() ? (hits ?? []) : [], s.books, lang),
    [q, places, hits, s.books, lang],
  );
  useEffect(() => setActive(0), [q]);

  // Adds the choice as a Stop, making the Place first for a Bible place.
  const add = async (c: StopChoice) => {
    if (busy) return;
    setBusy(true);
    try {
      if (c.kind === "place") onAdd(c.doc);
      else {
        // The names a pick gives (PLAN §43): its title, Aliases and `bible_place`.
        const p = pickedPlace(c.hit, lang, places);
        const d = await s.createDoc("place", p.title, p.fields, undefined, false);
        onAdd(d.summary);
      }
      setQ("");
      input.current?.focus();
    } finally {
      setBusy(false);
    }
  };
  // A Bible place picked while the Vault's Place of its name may be it or
  // another one near it: asked before anything is added (PLAN §43).
  const { ask, question } = usePlaceQuestion(q, s.books, {
    refocus: () => input.current?.focus(),
    onLink: (doc) => void add({ kind: "place", doc }),
    onCreate: (c) => void add(c),
  });
  const pick = (c: StopChoice) => {
    if (busy) return;
    if (c.kind === "gazetteer" && c.ask) ask({ ...c, ask: c.ask });
    else void add(c);
  };

  if (!open)
    return (
      <Button size="sm" variant="outline" className="mt-3 mr-2" data-testid="journey-add-stop" onClick={() => setOpen(true)}>
        <Plus />
        {t.journey_add_stop}
      </Button>
    );
  return (
    <div className="mt-3 grid gap-1.5" data-testid="journey-stop-picker">
      <div className="flex min-w-0 items-center gap-2">
        <Input
          ref={input}
          autoFocus
          value={q}
          placeholder={t.journey_stop_search}
          aria-label={t.journey_add_stop}
          data-testid="journey-stop-input"
          className="min-w-0 flex-1"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((i) => Math.min(i + 1, choices.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((i) => Math.max(i - 1, 0));
            } else if (e.key === "Enter" && choices[active]) {
              e.preventDefault();
              pick(choices[active]);
            } else if (e.key === "Escape") {
              setOpen(false);
              setQ("");
            }
          }}
        />
        <Button size="sm" variant="ghost" className="h-auto min-h-8 shrink-0" data-testid="journey-stop-close" onClick={() => { setOpen(false); setQ(""); }}>
          {t.journey_stop_done}
        </Button>
      </div>
      {question ?? (q.trim() !== "" && (
        <ul className="grid gap-0.5 rounded-lg border bg-popover p-1 text-popover-foreground" role="listbox">
          {choices.length === 0 ? (
            <li className="px-2 py-1.5 text-xs text-muted-foreground">{t.journey_stop_nothing}</li>
          ) : (
            choices.map((c, i) => (
              <li key={c.kind === "place" ? c.doc.id : c.hit.id} role="option" aria-selected={i === active}>
                <button
                  type="button"
                  data-testid="journey-stop-option"
                  data-kind={c.kind}
                  data-id={c.kind === "place" ? c.doc.id : c.hit.id}
                  data-recognized={c.kind === "place" && c.row ? "" : undefined}
                  disabled={busy}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => pick(c)}
                  className={cn(
                    "flex w-full min-w-0 gap-2 rounded-md px-2 py-1.5 text-left text-sm",
                    c.kind === "place" && !c.row ? "items-center" : "items-start",
                    i === active && "bg-accent",
                  )}
                >
                  <TypeDot type="place" className={c.kind === "gazetteer" || c.row ? "mt-1.5" : undefined} />
                  {c.kind === "place" ? (
                    c.row ? (
                      // Recognized as a Bible place: the user's own, with what the list knows of it.
                      <PlaceRowText row={c.row} tag={t.place_in_vault} />
                    ) : (
                      <span className="min-w-0 flex-1 truncate">{c.doc.title}</span>
                    )
                  ) : (
                    <PlaceRowText row={c.row} tag={t.journey_stop_new} />
                  )}
                </button>
              </li>
            ))
          )}
        </ul>
      ))}
      <p className="text-[11px] text-muted-foreground">{t.gazetteer_hint}</p>
    </div>
  );
}

/**
 * One Date of a Hub's Dates section, editable in place: a half of the Span or
 * a Date the user named.
 *
 * Local state with a commit on blur, like `TitleEditor`: the saved value comes
 * back through the document and would fight the cursor on every keystroke.
 *
 * Emptying the field removes the Property rather than writing `born: ""` — a
 * blank Date is not a Date, and a key with nothing after it would be parsed
 * back as an invalid one and flagged.
 */
function DateField({
  name,
  value,
  invalid,
  onWrite,
  autoFocus,
  action,
}: {
  name: string;
  value: string;
  invalid: boolean;
  /** Beside the field, wrapping under it when the row is narrow (Turn into an Event, a Born or Died Place). */
  action?: ReactNode;
  /** Write the value typed, or `null` to remove the Property. */
  onWrite: (value: string | null) => void;
  /** Just added through "Add Date": the user means to type it now. */
  autoFocus?: boolean;
}) {
  const t = useT();
  const [text, setText] = useState(value);
  const previewId = useId();
  useEffect(() => setText(value), [value]);
  const commit = () => {
    const next = text.trim();
    if (next === value.trim()) return;
    onWrite(next === "" ? null : next);
  };
  // The preview under the field reads the text as typed, so it also says why a
  // saved value is not a Date; the red border marks what is saved.
  return (
    <div className="min-w-0 flex-1 space-y-0.5">
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") setText(value);
          }}
          placeholder={t.date_placeholder}
          aria-label={propertyLabel(name, t)}
          data-testid={`date-input-${name}`}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? previewId : undefined}
          autoFocus={autoFocus}
          className={cn(
            "h-7 max-w-52 min-w-0 text-sm tabular-nums",
            invalid && "border-destructive text-destructive",
          )}
        />
        {/* A pick is written at once, as the right panel's is. */}
        <DatePicker
          text={text}
          testId={`hub-date-picker-${name}`}
          onPick={(picked) => {
            setText(picked);
            if (picked.trim() !== value.trim()) onWrite(picked.trim() || null);
          }}
        />
        {action}
      </div>
      <DatePreview id={previewId} text={text} testId={`date-preview-${name}`} />
    </div>
  );
}

/**
 * A region's Border (ADR 0023): where its file is, whether it can be drawn,
 * and the way to the Map to draw, edit or delete it. Shown on every region,
 * and on any other Place that names a Border, so a warning is never hidden
 * because the kind changed.
 */
function BorderSection({ doc }: { doc: DocumentPayload }) {
  const t = useT();
  const s = useStore();
  const { borders } = useBorders();
  const confirmDelete = useDeleteBorder();
  const importBorder = useImportBorder();
  const drawBorder = useDrawBorder();
  const roughBorderIds = useRoughBorderIds();
  const drawButton = useRef<HTMLButtonElement>(null);
  const id = doc.summary.id;
  const border = borders.find((b) => b.doc === id);
  const region = isRegion({ type: doc.summary.type, kind: doc.frontmatter.kind });
  const located = doc.summary.lat != null && doc.summary.lon != null;
  if (!region && !border && doc.frontmatter.border == null) return null;
  const warning = !border
    ? null
    : border.status === "missing"
      ? t.border_missing(border.path)
      : border.status === "malformed"
        ? t.border_malformed(border.error ?? "")
        : border.status === "downloading"
          ? t.border_downloading
          : null;
  const draw = () => drawBorder(id);
  return (
    <section data-testid="hub-border" className="space-y-2">
      <PanelTitle>{t.border}</PanelTitle>
      {warning ? (
        <p
          data-testid="border-warning"
          data-status={border?.status}
          className="flex min-w-0 items-start gap-1.5 text-sm text-destructive"
        >
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0 break-words">{warning}</span>
        </p>
      ) : border ? (
        <p data-testid="border-file" className="min-w-0 break-words text-sm text-muted-foreground">
          {t.border_file(border.path)}
        </p>
      ) : !region ? (
        <p data-testid="border-not-region" className="text-sm text-muted-foreground">
          {t.border_not_region}
        </p>
      ) : (
        <p data-testid="border-none" className="text-sm text-muted-foreground">
          {t.border_none}
        </p>
      )}
      {border?.rough && (
        <p data-testid="border-rough" className="min-w-0 break-words text-xs text-muted-foreground">
          {t.border_rough_about}
        </p>
      )}
      {border?.status === "ok" && !editableCorners(border) && (
        <p className="text-xs text-muted-foreground">{t.border_pieces}</p>
      )}
      <div className="flex flex-wrap gap-2">
        {/* With no position there is no mini-map to go by: the Border is
            what the Map shows (#548). */}
        {border?.status === "ok" && !located && (
          <Button
            size="sm"
            variant="outline"
            className="h-auto min-h-8"
            data-testid="hub-border-show"
            {...s.openViewClicks({ kind: "map", show: { place: id } })}
          >
            <MapPin />
            {t.show_on_map}
          </Button>
        )}
        {/* Only a region takes a Border (ADR 0023); any Place may lose one. */}
        {region && (
          <>
            <Button
              ref={drawButton}
              size="sm"
              variant="outline"
              className="h-auto min-h-8"
              data-testid="hub-border-draw"
              onClick={draw}
            >
              <MapPin />
              {border && editableCorners(border) ? t.border_edit : t.border_draw}
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-auto min-h-8"
              data-testid="hub-border-import"
              onClick={() => importBorder(id)}
            >
              <Upload />
              {t.border_import}
            </Button>
            {roughBorderIds.has(id) && <RoughBorderButton key={id} id={id} next={drawButton} />}
          </>
        )}
        {border && (
          <Button
            size="sm"
            variant="ghost"
            className="h-auto min-h-8"
            data-testid="hub-border-delete"
            onClick={() => confirmDelete(id, border.path)}
          >
            <Trash2 />
            {t.border_delete}
          </Button>
        )}
      </div>
    </section>
  );
}

/**
 * The Dates named on this Hub and not yet typed into (`AddedDates`), from
 * "Add Date" or from "Add property", and the one to focus. A name is forgotten
 * once the file holds it (not before, so its row never blinks), so that one
 * emptied or removed later leaves no row behind; all are when another page
 * opens.
 */
function useAddedDates(id: string, frontmatter?: Frontmatter): AddedDates {
  const [names, setNames] = useState<string[]>([]);
  const [focus, setFocus] = useState<string | null>(null);
  useEffect(() => {
    setNames([]);
    setFocus(null);
  }, [id]);
  const add = useCallback((more: readonly string[]) => {
    setNames((a) => [...a, ...more.filter((n) => !a.includes(n))]);
    setFocus(more[0] ?? null);
  }, []);
  const drop = useCallback((name: string) => {
    setNames((a) => a.filter((n) => n !== name));
  }, []);
  useEffect(() => {
    names.filter((n) => Object.hasOwn(frontmatter ?? {}, n)).forEach(drop);
  }, [names, frontmatter, drop]);
  return useMemo(() => ({ names, focus, add, drop }), [names, focus, add, drop]);
}

/**
 * Dates on a Subject (ADR 0005) and, for anything but an Event, the Events
 * naming it.
 *
 * An "Add Date" control offers what the page can still take (`dateAdds` in
 * lib/docTypes.tsx): the Span its type suggests in one click — "Add lifespan"
 * on a Character, "Add Span" on an Event, a Journey or a Place — or the half
 * of it that is missing, and a Date the user names. A Character with no Dates
 * used to show nothing at all, so recording a lifespan meant knowing that a
 * Property called `born` existed; the button names the convention instead.
 *
 * What is added is local until typed: a blank Date is not a Date, and
 * writing `born:` with nothing after it would be read back as an invalid one.
 * The row appears, focused, and the first value typed writes the Property.
 * A Date named in the Properties section's "Add property" arrives the same
 * way (`AddedDates`, held by the Hub above both sections).
 *
 * Every Date of the page is edited here, whether the app or the user named
 * it, so the Properties section leaves out exactly these
 * (`propertiesLeftOut`) rather than offer the same value twice.
 *
 * On a Character, each Date but Born and Died has "Turn into an Event"
 * (spec #355, `lib/dateToEvent.ts`): the Events section's short form
 * (`EventFormView`, test ids `date-event-form-*`) opens under that Date,
 * filled in from it; Create writes the Event, then removes the Date.
 * Test id `date-to-event-<name>` the button.
 *
 * Born and Died have a Place instead (spec #355, `LifePlaceField`): beside
 * the Date, under it when the row is narrow. It writes `born_place` /
 * `died_place`, never the Date, and a row with a Place shows even with no
 * Date. A value that is not one link to a Place stays in Properties, as
 * written, and the row offers no picker that would overwrite it.
 */
function DatesSection({
  doc,
  fm,
  onFmChange,
  added: { names: added, focus, add, drop },
}: {
  doc: DocumentPayload;
  fm: string;
  onFmChange: (fm: string) => void;
  added: AddedDates;
}) {
  const t = useT();
  const id = doc.summary.id;
  const isEvent = doc.summary.type === "event";
  const s = useStore();
  // The mini-timeline needs each Event's own Dates, which `eventsNaming` omits.
  // This document's own Dates, and — unless it is an Event itself — every
  // Event naming it, each with the Dates the mini-timeline needs. One answer,
  // so an Event can never appear without the Dates that place it.
  const { data } = useQuery({
    // A retype changes which of the page's values are Dates, not its mtime.
    key: [
      id,
      isEvent,
      doc.summary.mtime,
      Object.keys(doc.frontmatter).map((k) => s.schema.types[k]),
    ],
    deps: { types: ["event"] },
    fetch: async () => {
      const dates = await api.datesOf(id);
      if (isEvent) return { dates, eventDates: [] };
      const events = await api.eventsNaming(id);
      const eventDates = await Promise.all(
        events.map(async (e) => ({ doc: e, dates: await api.datesOf(e.id) })),
      );
      return { dates, eventDates };
    },
  });
  const dates = useMemo(() => data?.dates ?? [], [data]);
  const eventDates = useMemo(() => data?.eventDates ?? [], [data]);
  // A Character's birth and death Places (spec #355), beside Born and Died,
  // exactly when Properties leaves them out (`lifePlacesInProperties`).
  const names = useNames();
  const lifePlaces = useMemo(
    () =>
      lifePlaceDates(
        doc.summary.type === "character"
          ? lifePlacesInProperties(fm, splitFrontmatter(doc.text).fm, s.docs, names)
          : { leftOut: [], hinted: ["born_place", "died_place"] },
      ),
    [doc.summary.type, fm, doc.text, s.docs, names],
  );
  // The suggested pair first, then the page's other Dates in the file's
  // order, then a Date just named — each one a field (`dateRows`). Born or
  // Died with a Place shows even with no Date.
  const { present, rows } = dateRows({
    type: doc.summary.type,
    frontmatter: doc.frontmatter,
    types: s.schema.types,
    owned: ownedProperties(doc.summary.type),
    dates,
    added,
    placed: lifePlaces.placed,
  });
  const placeOf = (name: string) =>
    (lifePlaces.editable as readonly string[]).includes(name) ? (name as LifeDate) : null;
  // A name is typed Date for the whole Vault (ADR 0006) when its first value
  // is written, not when it is named: a Date named and left empty leaves no
  // trace.
  const write = async (name: string, value: string | null) => {
    if (value != null && !s.schema.types[name]) await s.setPropertyType(name, "date");
    onFmChange(setField(fm, name, value));
  };
  // Removing from the label menu: the key leaves the file, a name not yet
  // written leaves the page, and the Vault-wide type stays.
  const remove = (name: string) => {
    drop(name);
    const next = removeField(fm, name);
    if (next !== fm) onFmChange(next);
  };
  // Turn into an Event (spec #355): one Date's short Add Event form at a time.
  const [turning, setTurning] = useState<{ name: string; form: EventForm } | null>(null);
  useEffect(() => setTurning(null), [id]);
  const turnable = (name: string, value: string) =>
    canTurnIntoEvent(doc.summary.type, name) && value.trim() !== "" && Object.hasOwn(doc.frontmatter, name);
  // The Event is written first; only then does the Date leave the file, through
  // this page's live document, so typing in it is kept. A failed Event write
  // throws, which the form says; a Date that stays is said in a toast.
  const turnIntoEvent = (name: string) => async (title: string, fields: Frontmatter) => {
    const outcome = await turnDateIntoEvent({
      createEvent: () => s.createDoc("event", title, fields, undefined, false),
      removeDate: () =>
        editFrontmatter({ engine: api, live, announce: s.announceChanged }, id, removeDate(name)),
    });
    if (outcome === "date-kept") {
      toast.error(t.ties_edit.date_kept(propertyLabel(name, t), doc.summary.title), { id: "date-event-kept" });
    }
  };
  // Beside a Date's field: Born and Died's Place, or Turn into an Event.
  const rowAction = (name: string, value: string) => {
    const place = placeOf(name);
    if (place) return <LifePlaceField doc={doc} date={place} />;
    if (!turnable(name, value) || turning?.name === name) return null;
    return (
      <Button
        type="button"
        size="xs"
        variant="ghost"
        data-testid={`date-to-event-${name}`}
        aria-label={t.ties_edit.turn_into_event_label(propertyLabel(name, t))}
        onClick={() => setTurning({ name, form: dateEventForm(doc.summary, name, value, s.docs, t) })}
        className="h-auto min-h-6 max-w-full text-left whitespace-normal text-muted-foreground"
      >
        <CalendarPlus />
        {t.ties_edit.turn_into_event}
      </Button>
    );
  };
  // The type's Span halves are the page's own: no menu to retype or remove
  // them. Every other Date opens the Properties menu from its label, and a
  // retyped one moves to Properties at once, since both sections follow the
  // schema. Either way, hovering a label shows the stored name.
  const span: readonly string[] = SPAN[doc.summary.type] ?? [];
  const label = (name: string, className?: string) => (
    <span
      className={cn("w-24 shrink-0 truncate text-xs text-muted-foreground", className)}
      title={name}
    >
      {propertyLabel(name, t)}
    </span>
  );
  const anyParsed =
    dates.some((d) => d.date) ||
    eventDates.some((e) => e.dates.some((d) => d.date));
  return (
    <section data-testid="hub-dates" className="space-y-4">
      {anyParsed && (
        <MiniTimeline doc={doc.summary} dates={dates} events={eventDates} />
      )}
      <div>
        <div className="mb-3 flex min-w-0 flex-wrap items-center gap-2">
          <PanelTitle className="min-w-0">{t.dates}</PanelTitle>
          <AddDate type={doc.summary.type} present={present} onAdd={add} />
        </div>
        {rows.length > 0 && (
          <ul className="space-y-1">
            {rows.map(({ name, value, row }) => (
              <li
                key={name}
                className="min-w-0 space-y-2 text-sm"
                data-testid={`date-${name}`}
                data-valid={row?.date ? "true" : "false"}
              >
                <div className="flex min-w-0 items-start gap-3">
                  {span.includes(name) ? (
                    label(name, "pt-1.5")
                  ) : (
                    <PropertyMenu
                      name={name}
                      propType={s.schema.types[name] ?? "date"}
                      onRemove={() => remove(name)}
                      className="pt-1.5"
                    >
                      {label(name)}
                    </PropertyMenu>
                  )}
                  <DateField
                    name={name}
                    value={value}
                    invalid={value.trim() !== "" && row != null && !row.date}
                    onWrite={(v) => write(name, v).catch(console.error)}
                    autoFocus={focus === name}
                    action={rowAction(name, value)}
                  />
                </div>
                {turning?.name === name && (
                  <EventFormView
                    page={id}
                    form={turning.form}
                    onChange={(form) => setTurning({ name, form })}
                    onDone={() => setTurning(null)}
                    create={turnIntoEvent(name)}
                    prefix="date-event-form"
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/**
 * Run `f` once the menu that chose it has closed. While the menu is open it
 * traps focus, and a field mounted with `autoFocus` in the same render would
 * have its focus taken back by the closing menu, which then leaves it nowhere.
 */
function afterMenu(f: () => void) {
  setTimeout(f, 0);
}

/**
 * The Dates section's "Add Date" menu, and the name field its "Date…" opens.
 *
 * Naming follows the Properties panel's rule (`checkNewProperty`) with the
 * type fixed to Date: the name is kept as typed (ADR 0026), one YAML would
 * read as syntax is refused, `Born` is the built-in `born`, and a name the
 * Vault already types otherwise is refused,
 * since a name has one type everywhere (ADR 0006). A new name is typed Date
 * once its first value is written (`DatesSection`), not here.
 */
function AddDate({
  type,
  present,
  onAdd,
}: {
  type: DocType;
  present: readonly string[];
  onAdd: (names: readonly string[]) => void;
}) {
  const s = useStore();
  const t = useT();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();
  const offers = dateAdds(type, present);
  const close = () => {
    setNaming(false);
    setName("");
    setError(null);
  };
  const submit = () => {
    const check = checkNewProperty(name, s.schema.types, "date");
    if (!check.ok) {
      setError(nameProblem(check, t));
      return;
    }
    close();
    onAdd([check.name]);
  };
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="xs"
            variant="ghost"
            data-testid="add-date"
            className="h-auto text-muted-foreground"
          >
            <Plus />
            {t.add_date}
          </Button>
        </DropdownMenuTrigger>
        {/* Focus goes to the field just added, not back to this button. */}
        <DropdownMenuContent align="start" onCloseAutoFocus={(e) => e.preventDefault()}>
          {offers.map((o) =>
            o.kind === "pair" ? (
              <DropdownMenuItem
                key="pair"
                data-testid="add-date-pair"
                onSelect={() => afterMenu(() => onAdd(o.names))}
              >
                {o.label === "lifespan" ? t.add_lifespan : t.add_span}
              </DropdownMenuItem>
            ) : o.kind === "half" ? (
              <DropdownMenuItem
                key="half"
                data-testid="add-date-half"
                data-name={o.name}
                onSelect={() => afterMenu(() => onAdd([o.name]))}
              >
                {t.add_date_half(propertyLabel(o.name, t))}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem
                key="named"
                data-testid="add-date-named"
                onSelect={() => afterMenu(() => setNaming(true))}
              >
                {t.add_date_named}
              </DropdownMenuItem>
            ),
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {naming && (
        <form
          className="flex w-full min-w-0 flex-wrap items-center gap-2"
          data-testid="date-name-form"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <Input
            autoFocus
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") close();
            }}
            placeholder={t.date_name_placeholder}
            aria-label={t.add_date_named}
            data-testid="date-name-input"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            className="h-7 min-w-0 max-w-52 flex-1 text-sm"
          />
          <Button type="submit" size="sm" variant="outline" data-testid="date-name-submit">
            {t.date_name_add}
          </Button>
          <IconButton label={t.cancel} onClick={close}>
            <X />
          </IconButton>
          {error && (
            <FieldError id={errorId} testId="date-name-error">
              {error}
            </FieldError>
          )}
        </form>
      )}
    </>
  );
}

/**
 * Add parts to a Source without leaving its page (ADR 0012).
 *
 * Title only: the parent, and the kind a parent of this kind usually holds,
 * are inherited, so adding a dozen chapters is a dozen keystrokes and an
 * Enter each rather than a dozen trips through the dialog. The field keeps
 * focus between them.
 *
 * Pasting several lines creates them all, behind a confirm — a contents page
 * is usually something you can copy, and creating twelve files is not
 * something to do silently.
 */
function AddChildren({
  parent,
  parentKind,
}: {
  parent: DocSummary;
  parentKind: string;
}) {
  const s = useStore();
  const t = useT();
  const [value, setValue] = useState("");
  const [pending, setPending] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const kind = childKindFor(parentKind);

  // The confirm takes the field's place; when it goes, the focus comes back.
  const refocus = useRef(false);
  useEffect(() => {
    if (busy || pending || !refocus.current) return;
    refocus.current = false;
    input.current?.focus();
  }, [busy, pending]);

  const create = async (titles: string[]) => {
    if (busy) return;
    setBusy(true);
    try {
      for (const title of titles) {
        await s.createDoc(
          "source",
          title,
          { kind, parent: sourceLink(parent, s.docs) },
          "",
          // Stay on the parent: the point of the row is to add a dozen parts
          // without leaving the page, and opening each one defeats it.
          false,
        );
      }
      setValue("");
      setPending(null);
    } finally {
      refocus.current = true;
      setBusy(false);
    }
  };

  if (pending) {
    return (
      <div
        data-testid="add-children-confirm"
        className="flex flex-wrap items-center gap-2 rounded-md border border-dashed p-2 text-sm"
      >
        <span className="min-w-0 flex-1">
          {t.add_many_confirm(pending.length)}
        </span>
        <Button size="sm" disabled={busy} onClick={() => create(pending)}>
          {t.create}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setPending(null)}>
          {t.cancel}
        </Button>
      </div>
    );
  }

  return (
    <Input
      ref={input}
      data-testid="add-child-input"
      className="h-8 text-sm"
      value={value}
      // Not `disabled`, which drops the focus: keeping it is what makes a run
      // of a dozen parts one keystroke each.
      readOnly={busy}
      placeholder={t.add_child_placeholder}
      onChange={(e) => setValue(e.target.value)}
      onPaste={(e) => {
        if (busy) return;
        const lines = e.clipboardData
          .getData("text")
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        // One line is an ordinary paste; a list is a batch worth confirming.
        if (lines.length < 2) return;
        e.preventDefault();
        setPending(lines);
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        const title = value.trim();
        if (title) create([title]);
      }}
    />
  );
}

/**
 * Keep a Clipping or write a Note without leaving the Source.
 *
 * The Source is settled by standing on its page, so it is shown rather than
 * picked — the fast path should not re-ask a question navigating here already
 * answered. The full dialog in the header is where a Clipping goes to a
 * different Source, or carries a URL and a Cover.
 */
function SourceCapture({ source }: { source: DocSummary }) {
  const s = useStore();
  const t = useT();
  const [type, setType] = useState<"clipping" | "note">("clipping");
  const { text, textRef, change } = useBoxText();
  const [locator, setLocator] = useState("");
  // The Locator was left by the last Note, not typed since: only a Note takes
  // it, so switching to Clipping drops it (a quotation filed under the wrong
  // Locator is hard to notice later).
  const keptFromNote = useRef(false);
  const [title, setTitle] = useState("");
  const { busy, once } = useOnce();
  // Bumped to empty the box after a capture without losing its focus.
  const [revision, setRevision] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const clipping = type === "clipping";

  const save = async () => {
    const submitted = textRef.current;
    if (!submitted.trim()) return;
    try {
      const fields: Record<string, string> = {
        source: sourceLink(source, s.docs),
      };
      if (locator.trim()) fields.locator = locator.trim();
      await s.createDoc(
        type,
        // A Clipping has no title: the engine names the file from the
        // Citation in these fields (ADR 0013).
        clipping ? "" : title.trim() || stamp(),
        fields,
        // Typed bare, stored quoted on every line, markdown kept inside.
        clipping ? quoteBody(submitted) : submitted.trim() + "\n",
        // Stay on the Source: capturing five passages from one chapter is the
        // point, and opening each one defeats it.
        false,
      );
      // The box stays editable meanwhile: keep what was typed since.
      change(captureRest(submitted, textRef.current));
      setRevision((r) => r + 1);
      // A run of Notes on one paragraph keeps its Locator; a Clipping's empties.
      if (clipping) setLocator("");
      keptFromNote.current = !clipping && locator.trim() !== "";
      setTitle("");
    } catch (e) {
      // What was typed stays in the box, to try again.
      toast.error(t.capture_failed(String(e)));
    } finally {
      // Back to the box for the next one, also from the button or the
      // Locator's Enter. A failed create keeps the text there.
      requestAnimationFrame(() =>
        boxRef.current?.querySelector<HTMLElement>(".cm-content")?.focus(),
      );
    }
  };
  const submit = () => once(save);
  const submitOnEnter = (e: KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submit();
    }
  };

  return (
    <section
      data-testid="hub-capture"
      className={cn(
        "mb-6 min-w-0 rounded-lg border-l-2 bg-card p-3",
        clipping ? "border-l-type-clipping" : "border-l-type-note",
      )}
    >
      <div className="mb-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <div className="flex gap-1">
          {(["clipping", "note"] as const).map((k) => (
            <Button
              key={k}
              size="sm"
              variant={type === k ? "default" : "ghost"}
              className="h-auto min-h-7 px-2 text-xs whitespace-normal"
              data-testid={`capture-as-${k}`}
              aria-pressed={type === k}
              onClick={() => {
                if (k === "clipping" && keptFromNote.current) {
                  setLocator("");
                  keptFromNote.current = false;
                }
                setType(k);
              }}
            >
              <TypeDot type={k} />
              {t.types[k]}
            </Button>
          ))}
        </div>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {t.capture_from(source.title)}
        </span>
      </div>
      {/* The editor (spec #206). A Picture is named after the Source in
          either mode (ADR 0019). Keyed by mode so the placeholder follows. */}
      <div ref={boxRef} className="min-w-0">
        <CaptureBox
          key={type}
          data-testid="capture-text"
          value={text}
          revision={revision}
          onChange={change}
          onSubmit={submit}
          placeholder={
            clipping ? t.capture_clipping_placeholder : t.capture_note_placeholder
          }
          ariaLabel={clipping ? t.clipping_text : t.capture_note_text}
          minLines={3}
          maxLines={12}
          pictureTitle={source.title}
        />
      </div>
      {/* The Locator for either; a Note's optional title beside it. On a
          phone each field and Create take a row of their own. */}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Input
          data-testid="capture-locator"
          className="h-8 min-w-0 flex-1 basis-48 text-sm"
          placeholder={t.locator}
          aria-label={t.locator}
          value={locator}
          disabled={busy}
          onChange={(e) => {
            keptFromNote.current = false;
            setLocator(e.target.value);
          }}
          onKeyDown={submitOnEnter}
        />
        {!clipping && (
          <Input
            data-testid="capture-title"
            className="h-8 min-w-0 flex-1 basis-48 text-sm"
            placeholder={t.capture_note_title}
            aria-label={t.capture_note_title}
            value={title}
            disabled={busy}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={submitOnEnter}
          />
        )}
        <Button
          size="sm"
          data-testid="capture-submit"
          className="h-auto min-h-8 whitespace-normal"
          disabled={!text.trim() || busy}
          onClick={submit}
        >
          {t.create}
          <Kbd className="bg-primary-foreground/20 text-primary-foreground">
            {shortcut("↵")}
          </Kbd>
        </Button>
      </div>
    </section>
  );
}

/**
 * The header's Study note button (spec #244): opens the one Note written
 * alongside this whole Source, beside the page, or starts it. In Reading mode
 * it cannot start one, so with none it stays visible but inert and its
 * tooltip says why (a disabled button would show no tooltip at all).
 */
function StudyNoteButton({ source }: { source: DocSummary }) {
  const s = useStore();
  const t = useT();
  const { data: found } = useQuery<DocSummary | null>({
    key: [source.id, source.mtime],
    deps: { types: ["note"] },
    fetch: () => findStudyNote(source.id),
  });
  const locked = s.readingMode && found === null;
  return (
    <IconButton
      label={locked ? t.study_note_locked : t.study_note}
      data-testid="study-note"
      // Absent until known, so a test waits for the answer.
      data-found={found === undefined ? undefined : String(found !== null)}
      aria-disabled={locked || undefined}
      className={cn(locked && "opacity-50")}
      onClick={() => {
        if (locked) return;
        openStudyNote(s, t, source).catch((e) => toast.error(String(e)));
      }}
    >
      <NotebookPen />
    </IconButton>
  );
}

function SourceSection({ doc }: { doc: DocumentPayload }) {
  const s = useStore();
  const t = useT();
  const id = doc.summary.id;
  // The kind a new part defaults to depends on what this Source is: a book
  // holds chapters, a periodical issues.
  const sourceKind = String(doc.frontmatter.kind ?? "");
  // What was kept from this Source: its reading trail, its Clippings, and the
  // Sources sitting inside it. All three move with what cites this Source.
  const { data } = useQuery({
    key: [id, doc.summary.mtime],
    deps: { types: ["clipping", "note", "composition", "source"] },
    fetch: async () => {
      const [trail, clippings, children] = await Promise.all([
        api.sourceTrail(id),
        api.clippings(id),
        api.sourceChildren(id),
      ]);
      return { trail, clippings, children };
    },
  });
  const trail = useMemo(() => data?.trail ?? [], [data]);
  const clippings = useMemo(() => data?.clippings ?? [], [data]);
  const children = useMemo(() => data?.children ?? [], [data]);
  // Group under the child Source each entry came from; the parent's own
  // entries first. Clippings are left out: they have their own section above,
  // because a Clipping belongs to its Source in a way that a Note merely
  // citing it does not (ADR 0013).
  const groups = useMemo(() => {
    const m = new Map<string, { source: DocSummary; items: TrailEntry[] }>();
    for (const e of trail.filter((e) => e.doc.type !== "clipping")) {
      const g = m.get(e.source.id) ?? { source: e.source, items: [] };
      g.items.push(e);
      m.set(e.source.id, g);
    }
    const own = m.get(id);
    m.delete(id);
    return [...(own ? [own] : []), ...m.values()];
  }, [trail, id]);
  // Contains is offered up front by the kinds that have parts, and by any
  // Source that already holds some (§28.4).
  const showContains = children.length > 0 || isContainerKind(sourceKind.trim().toLowerCase());
  // What a sitting with a Source is for comes first: keeping something from
  // it, its parts, and what was kept (§28.4).
  return (
    <>
      <SourceCapture source={doc.summary} />
      {showContains && (
        <section data-testid="hub-contains" className="mb-6">
          <PanelTitle className="mb-3">
            {t.child_sources}
            {children.length > 0 && (
              <span className="ml-2 font-normal tabular-nums">{children.length}</span>
            )}
          </PanelTitle>
          {children.length > 0 && (
            <ul className="space-y-0.5">
              {children.map((c) => (
                <li key={c.id}>
                  <DocLink doc={c} />
                </li>
              ))}
            </ul>
          )}
          <div className="mt-2">
            <AddChildren parent={doc.summary} parentKind={sourceKind} />
          </div>
        </section>
      )}
      {clippings.length > 0 && (
        <section data-testid="hub-clippings" className="mb-6">
          <PanelTitle className="mb-3">{t.types_plural.clipping}</PanelTitle>
          <ul className="space-y-2">
            {clippings.map((e) => (
              <li key={e.doc.id}>
                <button
                  type="button"
                  data-testid="hub-clipping"
                  className="flex w-full min-w-0 gap-3 rounded-md border px-3 py-2 text-left transition-colors hover:bg-accent"
                  {...s.openDocClicks(e.doc.id)}
                >
                  <span
                    data-testid="hub-clipping-locator"
                    className="w-16 shrink-0 truncate pt-0.5 text-xs text-muted-foreground tabular-nums"
                  >
                    {e.locator ?? "—"}
                  </span>
                  {/* The quote is the point; a Clipping has no title. */}
                  <span className="min-w-0 flex-1 font-prose text-sm leading-relaxed break-words">
                    {e.doc.label}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section data-testid="hub-trail">
        <PanelTitle className="mb-3">{t.reading_trail}</PanelTitle>
        {groups.length === 0 && <Empty text={t.no_trail} />}
        <div className="space-y-4">
          {groups.map((g) => (
            <div key={g.source.id}>
              {g.source.id !== id && (
                <button
                  type="button"
                  className="mb-1 flex items-center gap-2 text-sm font-medium hover:underline underline-offset-4"
                  {...s.openDocClicks(g.source.id)}
                >
                  <TypeDot type="source" />
                  {g.source.title}
                </button>
              )}
              <ul className="space-y-0.5">
                {g.items.map((e, i) => (
                  <li key={i}>
                    <button
                      type="button"
                      data-testid="hub-trail-entry"
                      className="flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-accent"
                      {...s.openDocClicks(e.doc.id)}
                    >
                      <span
                        data-testid="hub-trail-locator"
                        className="w-16 shrink-0 truncate text-xs text-muted-foreground tabular-nums"
                      >
                        {e.locator ?? "—"}
                      </span>
                      <TypeDot type={e.doc.type} />
                      <span data-testid="hub-trail-title" className="min-w-0 flex-1 truncate">
                        {e.doc.label}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

function ScriptureSection({
  doc,
  book,
  title,
}: {
  doc: DocumentPayload;
  book: { number: number; name: string; chapters: number[] };
  title: string;
}) {
  const s = useStore();
  const t = useT();
  const sum = doc.summary;
  // How heavily each part of this Book or Chapter is Mentioned, and who
  // Mentions the unit itself. Both counted from every document, so both move
  // with the whole vault.
  const { data } = useQuery({
    key: [sum.type, sum.chapter ?? null, sum.verse ?? null, book.number],
    deps: { any: true },
    fetch: async () => {
      let cells: { n: number; count: number }[] = [];
      if (sum.type === "book") {
        const c = await api.coverage();
        const byCh = new Map(
          c.filter((x) => x.book === book.number).map((x) => [x.chapter, x.count]),
        );
        cells = book.chapters.map((_, i) => ({
          n: i + 1,
          count: byCh.get(i + 1) ?? 0,
        }));
      } else if (sum.type === "chapter" && sum.chapter) {
        const max = book.chapters[sum.chapter - 1];
        const v: VerseCount[] = await api.verseCoverage(book.number, sum.chapter);
        const byV = new Map(v.map((x) => [x.verse, x.count]));
        cells = Array.from({ length: max }, (_, i) => ({
          n: i + 1,
          count: byV.get(i + 1) ?? 0,
        }));
      }
      const mentions = await api.verseMentions(
        book.number,
        sum.type === "book" ? undefined : (sum.chapter ?? undefined),
        sum.type === "verse" ? (sum.verse ?? undefined) : undefined,
      );
      return { cells, mentions };
    },
  });
  const cells = useMemo(() => data?.cells ?? [], [data]);
  const mentions = data?.mentions ?? null;

  const max = Math.max(1, ...cells.map((c) => c.count));
  const shade = (n: number) =>
    n === 0
      ? "var(--muted)"
      : `color-mix(in srgb, var(--c-scripture) ${Math.round((0.25 + 0.75 * Math.min(1, n / max)) * 100)}%, var(--muted))`;
  const open = (n: number) =>
    sum.type === "book"
      ? s.openScripture(book.number, n)
      : s.openScripture(book.number, sum.chapter!, n);

  return (
    <>
      {sum.type !== "verse" && (
        <section data-testid="hub-strip">
          <PanelTitle className="mb-3">
            {sum.type === "book" ? t.chapters : t.verses}
          </PanelTitle>
          <div className="flex flex-wrap gap-1">
            {cells.map((c) => (
              <button
                key={c.n}
                type="button"
                className="flex h-7 min-w-7 items-center justify-center rounded-md px-1.5 text-xs tabular-nums transition-transform hover:scale-110 hover:ring-1 hover:ring-foreground/60"
                style={{ background: shade(c.count) }}
                title={`${sum.type === "book" ? book.name : title} ${sum.type === "book" ? c.n : ":" + c.n} · ${c.count}`}
                onClick={() => open(c.n)}
              >
                {c.n}
              </button>
            ))}
          </div>
        </section>
      )}
      <section data-testid="hub-mentions">
        <PanelTitle className="mb-3">
          {sum.type === "verse" ? t.mentions : t.whole_unit_mentions(title)}
        </PanelTitle>
        {mentions === null ? (
          <Skeleton className="h-4 w-1/2" />
        ) : mentions.length === 0 ? (
          <Empty text={t.no_mentions} />
        ) : (
          <MentionList items={mentions} />
        )}
      </section>
    </>
  );
}

/**
 * Who Mentions this Passage: one row per document (opening it at the top),
 * then one entry per Section the Mentions sit in (opening it there). The row
 * shows the excerpt of a Mention outside every Section, if any.
 */
function MentionList({ items }: { items: Backlink[] }) {
  const s = useStore();
  const t = useT();
  const groups = useMemo(() => groupBacklinks(items), [items]);
  return (
    <ul className="space-y-0.5">
      {groups.map((g) => {
        const { shown, more } = viaSummary(g.via);
        const excerpt = wholeExcerpt(g.items);
        return (
          <li key={g.first.doc.id} data-testid="mention-row">
            <button
              type="button"
              className="w-full rounded-md px-2 py-1.5 text-left transition-colors hover:bg-accent"
              {...s.openDocClicks(g.first.doc.id)}
            >
              <div className="flex items-center gap-2 text-sm">
                <TypeDot type={g.first.doc.type} />
                <span className="min-w-0 flex-1 truncate font-medium">
                  {g.first.doc.label}
                </span>
                <EventDate doc={g.first.doc} />
                {shown.length > 0 && (
                  <span className="min-w-0 shrink truncate text-xs text-muted-foreground">
                    {t.via} {shown.join(", ")}
                    {more > 0 ? ` ${t.via_more(more)}` : ""}
                    {g.inferred ? ` · ${t.inferred}` : ""}
                  </span>
                )}
              </div>
              {excerpt && (
                <div className="mt-0.5 line-clamp-2 pl-4 text-xs text-muted-foreground">
                  {excerpt}
                </div>
              )}
            </button>
            <SectionEntries
              docId={g.first.doc.id}
              entries={sectionEntries(g.items)}
            />
          </li>
        );
      })}
    </ul>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="text-sm text-muted-foreground">{text}</p>;
}

// --------------------------------------------------------------------- about

function About({
  doc,
  body,
  revision,
  live,
  onBodyChange,
  env,
  names,
  title,
}: {
  doc: DocumentPayload;
  body: string;
  revision: number;
  live: LiveBody;
  /** A write from outside the editor (a dropped Picture). */
  onBodyChange: (t: string) => void;
  env: EditorEnv;
  names: EditorEnv["names"];
  title: string;
}) {
  const s = useStore();
  const t = useT();
  const pane = usePane();
  const [open, setOpen] = useState(body.trim().length > 0);
  useEffect(() => {
    if (body.trim()) setOpen(true);
  }, [body]);
  const prompt =
    doc.summary.type === "source"
      ? t.about_prompt.source
      : t.about_prompt.subject(title);
  // The empty About takes a dropped Picture too, and opens with it as its
  // first line: the same writing as a Note, before a word is typed (ADR 0019).
  const [dragging, setDragging] = useState(false);
  const onDrop = async (e: React.DragEvent) => {
    setDragging(false);
    const files = [...e.dataTransfer.files];
    if (!files.length) return;
    e.preventDefault();
    const lines = await attachPictures(title, files, {
      missing: t.picture_missing,
      refused: t.picture_refused,
      failed: t.picture_failed,
    });
    if (!lines.length) return;
    onBodyChange(lines.join("\n") + "\n");
    setOpen(true);
  };
  return (
    <section data-testid="hub-about">
      <PanelTitle className="mb-3">{t.about}</PanelTitle>
      {open ? (
        <div className="rounded-xl border bg-card">
          <Editor
            value={body}
            revision={revision}
            live={live}
            onChange={onBodyChange}
            env={env}
            names={names}
            tags={s.tags}
            placeholder={prompt}
            autofocus={!body.trim() && pane.active}
            register={pane.active}
            sourceMode={s.sourceMode}
            compact
            pictureTitle={title}
          />
        </div>
      ) : (
        <button
          type="button"
          data-testid="hub-about-empty"
          className={cn(
            "w-full rounded-xl border border-dashed px-4 py-3 text-left text-sm text-muted-foreground transition-colors hover:border-solid hover:bg-accent hover:text-foreground",
            dragging && "border-solid border-primary bg-accent text-foreground",
          )}
          onClick={() => setOpen(true)}
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes("Files")) return;
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          {prompt}
        </button>
      )}
    </section>
  );
}
