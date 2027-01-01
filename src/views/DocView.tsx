// Writing page: Note, Clipping, Composition. Title and tags above the editor,
// properties and backlinks in the right panel.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  ArrowLeft,
  ArrowRight,
  CircleAlert,
  Code,
  CircleHelp,
  Ellipsis,
  Lock,
  LockOpen,
  MapPin,
  PanelRight,
  Presentation,
  Trash2,
  Waypoints,
} from "lucide-react";
import { cn } from "cn";
import type { DetectedRange } from "@/lib/api";
import { formatShortcut } from "@/lib/keys";
import { useStore } from "@/lib/store";
import { useDocument } from "@/lib/useDocument";
import { useT } from "@/i18n";
import type { EditorView } from "@codemirror/view";
import { Editor } from "@/editor/Editor";
import { scrollHeadingToTop, scrollToSection } from "@/editor/scrollToHeading";
import { BoardView } from "@/views/BoardView";
import { useEditorEnv } from "@/editor/useEditorEnv";
import { DocHeader } from "@/components/DocHeader";
import { HoverCard, type HoverState } from "@/components/HoverCard";
import { IconButton } from "@/components/IconButton";
import { RightPanel } from "@/components/RightPanel";
import { clippingCitation, clippingSourceName } from "@/lib/linkText";
import { placesOfDocument } from "@/lib/placesOf";
import type { ModifierClick } from "@/lib/panes";
import { TutorialButton } from "@/components/TutorialPanel";
import { tutorial, tutorialsFor, type TutorialPlace } from "@/lib/tutorials";
import { useTutorials } from "@/lib/tutorialState";
import { TypeDot } from "@/components/DocLink";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SplitPanes } from "@/components/SplitPanes";
import { PaneButtons, PanelSlot } from "@/components/Panes";
import { usePane, type DocTab, type View } from "@/lib/store";
import { splitFits } from "@/lib/split";
import { toast } from "sonner";

export function DocView({ id }: { id: string }) {
  const s = useStore();
  const t = useT();
  const pane = usePane();
  const d = useDocument(id);
  const isMobile = useIsMobile();
  const tut = useTutorials();
  const [hover, setHover] = useState<HoverState | null>(null);
  const [detected, setDetected] = useState<DetectedRange[]>([]);
  // Set once by the editor, so a panel row can put the cursor on what it lists.
  const selectRange = useRef<((from: number, to: number) => void) | null>(null);
  const onEditorReady = useCallback(
    (fn: (from: number, to: number) => void) => {
      selectRange.current = fn;
    },
    [],
  );

  // Opened at a Section (PLAN §35.2): scroll its heading to the top once per
  // opening, so typing never scrolls back, while opening the same Section
  // again, or reaching it through Back and Forward, does (each is a new View).
  // A heading renamed or removed since the link was drawn leaves the Writing
  // at the top, silently. The view arrives with the text already in it.
  const [editorView, setEditorView] = useState<EditorView | null>(null);
  const shown = s.view.kind === "doc" && s.view.id === id ? s.view : null;
  const scrolledFor = useRef<View | null>(null);
  useEffect(() => {
    if (!editorView || !shown || scrolledFor.current === shown) return;
    scrolledFor.current = shown;
    if (shown.section) scrollToSection(editorView, shown.section);
  }, [editorView, shown]);

  // The Outline (PLAN §35.3) reads the editor's top visible line from the
  // talk, the element that scrolls the editor, and jumps with the same step.
  const [talkEl, setTalkEl] = useState<HTMLDivElement | null>(null);
  const jumpToHeading = useCallback(
    (pos: number) => {
      if (editorView) scrollHeadingToTop(editorView, pos);
    },
    [editorView],
  );
  // On a phone the Outline sits in the panel's sheet, which covers the
  // editor: a choice closes the sheet and scrolls once it is gone. Radix
  // hands focus back to the panel toggle in the header as the sheet unmounts,
  // and focusing it would scroll the talk back up, so the jump takes that
  // moment's place (and the keyboard stays down).
  const sheetJump = useRef<number | null>(null);
  const { setPanelOpen } = s;
  const jumpFromSheet = useCallback(
    (pos: number) => {
      sheetJump.current = pos;
      setPanelOpen(false);
    },
    [setPanelOpen],
  );
  const landSheetJump = useCallback(
    (e: Event) => {
      const pos = sheetJump.current;
      if (pos == null) return;
      sheetJump.current = null;
      e.preventDefault();
      jumpToHeading(pos);
    },
    [jumpToHeading],
  );

  // A Board belongs to the Composition it is paired with, so moving to another
  // document — including through back and forward — starts on the text. A
  // split already shows the text, so it stays: Back from a card opened in
  // reading mode returns to the talk and Board side by side (PLAN §22.7).
  useEffect(() => {
    if (s.docTab === "board") s.setDocTab("talk");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // Whether the talk and the Board both fit side by side (PLAN §22.5). The
  // column is measured rather than the window, since the sidebar and the
  // side panel both take from it.
  const columnRef = useRef<HTMLDivElement>(null);
  const [columnWidth, setColumnWidth] = useState(0);
  useLayoutEffect(() => {
    const el = columnRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setColumnWidth(e.contentRect.width));
    ro.observe(el);
    setColumnWidth(el.getBoundingClientRect().width);
    return () => ro.disconnect();
  }, [!!d.doc]);

  // Reading mode: a keystroke into a locked page says why nothing happens,
  // since the lock outlives the session and is easy to forget (PLAN §23.4).
  // Only printable keys with no field focused: shortcuts and typing into the
  // palette or a dialog are not attempts to edit the page.
  const locked = s.readingMode;
  useEffect(() => {
    if (!locked || s.delivery) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.key.length !== 1) return;
      const el = document.activeElement;
      if (
        el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement ||
        el instanceof HTMLSelectElement ||
        (el instanceof HTMLElement && el.isContentEditable) ||
        document.querySelector("[role=dialog]")
      ) {
        return;
      }
      toast(t.reading_locked, { id: "reading-locked" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [locked, s.delivery, t]);

  // A phone has no room for a column beside the editor: the panel is a sheet
  // there, and it starts closed so the toggle is the only way in and out.
  useEffect(() => {
    if (isMobile) s.setPanelOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMobile]);

  const env = useEditorEnv(d.names, setHover);

  const doc = d.doc;
  if (!doc)
    return (
      <div className="flex h-full flex-col">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3">
          <SidebarTrigger className="-ml-1" />
          <Skeleton className="h-4 w-48" />
        </header>
        <div className="mx-auto w-full max-w-(--prose-width) space-y-3 px-8 py-8">
          <Skeleton className="h-8 w-1/2" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      </div>
    );
  const sum = doc.summary;
  // Only a Composition has a Board, so a stale tab from a previous document
  // can never hide a Note's text.
  const hasBoard = sum.type === "composition";
  // Split is offered only where both sides fit; a split that no longer fits
  // shows the talk, the deliverable, and comes back when there is room
  // (PLAN §22.5). The stored tab is left as it is.
  const canSplit = splitFits(columnWidth);
  const split = hasBoard && s.docTab === "split" && canSplit;
  const showBoard = hasBoard && s.docTab === "board";
  // The editor's Tutorials, or the Board's while the Board is all that shows
  // (PLAN §25.1). On a phone they sit in the header's More menu.
  const tutorialPlace: TutorialPlace = showBoard ? { kind: "board" } : { kind: "editor", type: sum.type };
  const tutorialIdsHere = tutorialsFor(tutorialPlace);
  const openTutorials = tutorialIdsHere.length
    ? () => tut.showList(tutorialIdsHere, (i) => tutorial(i, s.lang)?.steps.length ?? 1)
    : null;
  const tabs: DocTab[] = canSplit ? ["talk", "split", "board"] : ["talk", "board"];
  // The tab to mark as current: a split too narrow to draw reads as the talk.
  const activeTab: DocTab = s.docTab === "split" && !canSplit ? "talk" : s.docTab;
  // A Clipping has no title, so its header is its Citation (ADR 0013): the
  // Source it names and where within it, read the way it would be said aloud.
  const sourceName = clippingSourceName(doc.frontmatter);
  const citation =
    sum.type === "clipping" ? clippingCitation(doc.frontmatter) : undefined;
  // Show Places on map (#563): the Places its text links to; off when there are none.
  const placesOf = placesOfDocument(doc);
  const placesLabel = placesOf ? t.places_on_map : t.places_on_map_none;
  // Cmd/Ctrl-click opens the Map beside the page (#604); a menu entry opens it in place.
  const showPlaces = (e: ModifierClick = { metaKey: false, ctrlKey: false }) => {
    if (placesOf) s.openViewOnClick({ kind: "map", places: placesOf })(e);
  };

  // The talk: title, Properties and the editor, scrolling as one. Shared by
  // the Talk tab and the left side of a split.
  const talk = (
    <div ref={setTalkEl} data-testid="talk" className="thin-scroll min-h-0 flex-1 overflow-y-auto">
      <DocHeader
        doc={doc}
        title={sum.title}
        readOnlyTitle={false}
        citation={citation}
        onRename={d.rename}
        fm={d.fm}
        onFmChange={d.onFmChange}
        locked={locked}
      />
      <div>
        <Editor
          value={d.body}
          revision={d.revision}
          onChange={d.onBodyChange}
          live={d.live}
          onDetected={setDetected}
          onReady={onEditorReady}
          onView={setEditorView}
          env={env}
          names={d.names}
          tags={s.tags}
          placeholder={t.empty_doc}
          // Not while locked: focus on a read-only editor does nothing but
          // put a caret where no text can go. Only in the last-used Pane, so
          // a Pane drawn beside it does not take the keys (spec #35).
          autofocus={!locked && pane.active}
          register={pane.active}
          sourceMode={s.sourceMode}
          readOnly={locked}
          // A Clipping has no title, so its Pictures take its Source's (ADR 0019).
          pictureTitle={sum.type === "clipping" ? sourceName : sum.title}
          // Material dragged from this Composition's Candidates lands here only.
          dropOwner={sum.type === "composition" ? sum.id : undefined}
        />
      </div>
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-1">
      <div ref={columnRef} className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center gap-1 border-b bg-background px-3">
          <SidebarTrigger className="-ml-1" />
          {!isMobile && (
            <Separator
              orientation="vertical"
              className="mx-1 data-vertical:h-4 data-vertical:self-center"
            />
          )}
          <IconButton
            label={t.back}
            data-testid="doc-back"
            shortcut={formatShortcut("Alt+ArrowLeft").join(" ")}
            disabled={!s.canBack}
            onClick={s.back}
          >
            <ArrowLeft />
          </IconButton>
          <IconButton
            label={t.forward}
            shortcut={formatShortcut("Alt+ArrowRight").join(" ")}
            disabled={!s.canForward}
            onClick={s.forward}
          >
            <ArrowRight />
          </IconButton>
          {!isMobile && <TypeDot type={sum.type} className="mx-1.5" />}
          <span
            className="min-w-0 flex-1 truncate text-sm text-muted-foreground"
            title={sum.path}
          >
            {t.types[sum.type]}
          </span>
          <span
            className={cn(
              "mx-2 text-xs text-muted-foreground transition-opacity",
              d.status === "idle" && "opacity-0",
            )}
            aria-live="polite"
            data-testid="save-status"
            data-status={d.status}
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
          {hasBoard && (
            <div
              className="mr-1 flex items-center rounded-md border p-0.5"
              role="tablist"
              aria-label={t.board}
            >
              {tabs.map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab}
                  data-testid={`tab-${tab}`}
                  className={cn(
                    "rounded px-2 py-0.5 text-xs transition-colors",
                    activeTab === tab
                      ? "bg-accent text-accent-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                  onClick={() => s.setDocTab(tab)}
                >
                  {tab === "talk"
                    ? t.board_tab_talk
                    : tab === "split"
                      ? t.board_tab_split
                      : t.board_tab_board}
                </button>
              ))}
            </div>
          )}
          {hasBoard && (
            <IconButton
              label={t.deliver}
              data-testid="deliver"
              onClick={() => s.openDelivery(id)}
            >
              <Presentation />
            </IconButton>
          )}
          {!isMobile && (
            <IconButton
              label={t.local_graph}
              data-testid="open-local-graph"
              onClick={s.openViewOnClick({ kind: "graph", focus: id })}
            >
              <Waypoints />
            </IconButton>
          )}
          {!isMobile && (
            // Kept focusable when off, so its tooltip still says why.
            <IconButton
              label={placesLabel}
              data-testid="doc-places-map"
              aria-disabled={!placesOf}
              className={cn(!placesOf && "opacity-50")}
              onClick={(e) => showPlaces(e)}
            >
              <MapPin />
            </IconButton>
          )}
          {/* The Device's lock on every Writing (PLAN §23). Its state is always
              on show, since it outlives the session. */}
          <IconButton
            label={locked ? t.reading_unlock : t.reading_mode}
            data-testid="reading-toggle"
            aria-pressed={locked}
            className={cn(locked && "bg-accent text-accent-foreground")}
            onClick={() => s.setReadingMode(!locked)}
          >
            {locked ? <Lock /> : <LockOpen />}
          </IconButton>
          {/* Both act on the editor, which the Board tab replaces; beside the
              Board it is still there, so they stay (PLAN §22.2). */}
          {!showBoard && (
            <>
              {!isMobile && (
                <IconButton
                  label={s.sourceMode ? t.live_preview : t.source_mode}
                  shortcut={formatShortcut("Mod+E").join("")}
                  aria-pressed={s.sourceMode}
                  className={cn(s.sourceMode && "bg-accent text-accent-foreground")}
                  onClick={() => s.setSourceMode(!s.sourceMode)}
                >
                  <Code />
                </IconButton>
              )}
              <IconButton
                label={t.toggle_panel}
                data-testid="toggle-panel"
                aria-pressed={s.panelOpen}
                className={cn(s.panelOpen && "bg-accent text-accent-foreground")}
                onClick={() => s.setPanelOpen(!s.panelOpen)}
              >
                <PanelRight />
              </IconButton>
            </>
          )}
          {isMobile ? (
            // A phone's header cannot hold every control once a Composition
            // adds its tabs, Deliver and the lock (PLAN §23): the two used
            // least while reading move behind one button.
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t.more}
                  data-testid="doc-more"
                >
                  <Ellipsis />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {!showBoard && (
                  <DropdownMenuItem onSelect={() => s.setSourceMode(!s.sourceMode)}>
                    <Code />
                    {s.sourceMode ? t.live_preview : t.source_mode}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  data-testid="open-local-graph"
                  onSelect={() => s.navigate({ kind: "graph", focus: id })}
                >
                  <Waypoints />
                  {t.local_graph}
                </DropdownMenuItem>
                <DropdownMenuItem
                  data-testid="doc-places-map"
                  disabled={!placesOf}
                  onSelect={() => showPlaces()}
                >
                  <MapPin />
                  {placesLabel}
                </DropdownMenuItem>
                {openTutorials && (
                  <DropdownMenuItem onSelect={openTutorials} data-testid="tutorial-menu-item">
                    <CircleHelp />
                    {t.tutorials.open}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() => s.setDialog({ kind: "delete", id })}
                >
                  <Trash2 />
                  {t.delete}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <>
            <PaneButtons />
            <TutorialButton place={tutorialPlace} />
            <IconButton
              label={t.delete}
              className="text-muted-foreground hover:text-destructive"
              onClick={() => s.setDialog({ kind: "delete", id })}
            >
              <Trash2 />
            </IconButton>
            </>
          )}
        </header>
        {showBoard ? (
          <BoardView id={id} docs={s.docs} />
        ) : (
          <SplitPanes
            ratio={s.splitRatio}
            onRatio={s.setSplitRatio}
            width={columnWidth}
            talk={talk}
            board={split ? <BoardView id={id} docs={s.docs} beside /> : null}
          />
        )}
      </div>
      {showBoard ? null : isMobile ? (
        <Sheet open={s.panelOpen} onOpenChange={s.setPanelOpen}>
          <SheetContent
            side="right"
            // pt leaves the close button its own row above the first section,
            // below the safe area's top inset (the other edges: index.css).
            className="w-[86vw] gap-0 pt-[calc(var(--safe-top)+2.5rem)] sm:max-w-sm"
            onCloseAutoFocus={landSheetJump}
          >
            <SheetHeader className="sr-only">
              <SheetTitle>{t.toggle_panel}</SheetTitle>
              <SheetDescription>{t.toggle_panel}</SheetDescription>
            </SheetHeader>
            <RightPanel
              doc={doc}
              inSheet
              fm={d.fm}
              onFmChange={d.onFmChange}
              detected={detected}
              body={d.body}
              onBodyChange={d.setBodyText}
              onReveal={(from, to) => selectRange.current?.(from, to)}
              onRestore={d.replaceText}
              flush={d.flush}
              locked={locked}
              editorView={editorView}
              scroller={talkEl}
              onJump={jumpFromSheet}
            />
          </SheetContent>
        </Sheet>
      ) : (
        // Beside both Panes, for the last-used one (spec #35).
        s.panelOpen && (
          <PanelSlot>
            <RightPanel
              doc={doc}
              fm={d.fm}
              onFmChange={d.onFmChange}
              detected={detected}
              body={d.body}
              onBodyChange={d.setBodyText}
              onReveal={(from, to) => selectRange.current?.(from, to)}
              onRestore={d.replaceText}
              flush={d.flush}
              locked={locked}
              editorView={editorView}
              scroller={talkEl}
              onJump={jumpToHeading}
            />
          </PanelSlot>
        )
      )}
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
