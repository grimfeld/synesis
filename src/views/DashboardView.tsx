// A Dashboard's own page (spec #614): its title and Edit toggle, its Tags, its
// introduction, then its cards. The introduction is written in Edit with the
// app's editor; outside Edit it reads as text, and an empty one shows nothing
// in its place. The cards (spec #615) are added, titled, moved, resized and
// removed in Edit (`dashboard/DashboardCards.tsx`), and saved in their file
// (`dashboard/useDashboardCards.ts`); a file that cannot be read is said so,
// and never written. Edit works in Reading mode too: it locks texts, not the
// arrangement.
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, CircleAlert, Pencil, Trash2 } from "lucide-react";
import { cn } from "cn";
import { DASHBOARD_USED, markUsed } from "@/lib/dashboards";
import { formatShortcut } from "@/lib/keys";
import { useKeptScroll } from "@/lib/keptScroll";
import { usePane, useStore } from "@/lib/store";
import { useDocument } from "@/lib/useDocument";
import { useT } from "@/i18n";
import { Editor } from "@/editor/Editor";
import { useEditorEnv } from "@/editor/useEditorEnv";
import { TagsRow, TitleEditor } from "@/components/DocHeader";
import { HoverCard, type HoverState } from "@/components/HoverCard";
import { IconButton } from "@/components/IconButton";
import { TypeDot } from "@/components/DocLink";
import { PaneButtons } from "@/components/Panes";
import { TutorialButton } from "@/components/TutorialPanel";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { useIsMobile } from "@/hooks/use-mobile";
import { AddCardMenu, CardGrid, type CardControl } from "./dashboard/DashboardCards";
import { PageScroller } from "./dashboard/pageScroller";
import { useDashboardCards } from "./dashboard/useDashboardCards";

/** Of two buttons, the one that takes the focus when the other turns off. */
const PAIRED: Record<CardControl, CardControl> = {
  "card-move-up": "card-move-down",
  "card-move-down": "card-move-up",
  "card-shorter": "card-taller",
  "card-taller": "card-shorter",
  "card-move": "card-move",
  "card-resize": "card-resize",
  "card-pin": "card-pin",
};

export function DashboardView({ id }: { id: string }) {
  const s = useStore();
  const t = useT();
  const pane = usePane();
  const d = useDocument(id);
  const isMobile = useIsMobile();
  const [hover, setHover] = useState<HoverState | null>(null);
  const env = useEditorEnv(d.names, setHover);
  const [editing, setEditing] = useState(false);
  // Entering Edit by its button puts the caret in the introduction; entering
  // it by adding a card puts it in that card's title instead.
  const [focusIntro, setFocusIntro] = useState(true);
  const editButton = useRef<HTMLButtonElement>(null);

  // Each opening counts as a use on this Device: the Dashboards list puts
  // the last used first (spec #614).
  const vault = s.info?.root;
  useEffect(() => {
    if (!vault) return;
    markUsed(vault, id, Date.now());
    window.dispatchEvent(new Event(DASHBOARD_USED));
  }, [vault, id]);

  // Leaving Edit removes the editor that may hold the focus: it goes to the
  // Edit button, which stays where it was (CLAUDE.md, Keyboard focus), and
  // what was typed is saved now rather than after the usual pause.
  const leaveEdit = () => {
    setEditing(false);
    editButton.current?.focus();
    d.flush().catch(console.error);
  };

  const cardsBox = useRef<HTMLElement>(null);
  const cardsAlert = useRef<HTMLDivElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  // Where the focus goes once the cards change: into a new card's title, to
  // the card after a removed one, to a card put back, back to the control
  // that moved or resized a card (it may now stand elsewhere in one column),
  // else to Add card (CLAUDE.md, Keyboard focus).
  const focusNext = useRef<{ card: string; title?: boolean; control?: CardControl } | "add" | null>(null);
  const cards = useDashboardCards(id, {
    // Read at last: the message and its button go, and a focus they held goes
    // to where the cards are rather than to the page's body.
    onRead: () => {
      if (cardsAlert.current?.contains(document.activeElement)) cardsBox.current?.focus();
    },
    onRestored: (card) => (focusNext.current = { card }),
  });
  // After paint, not in layout: an Add card menu closing in the same render
  // still traps the focus until its own effects are cleaned up.
  useEffect(() => {
    const f = focusNext.current;
    if (!f) return;
    focusNext.current = null;
    if (f === "add") return addButton.current?.focus();
    const el = cardsBox.current?.querySelector<HTMLElement>(`[data-card-id="${CSS.escape(f.card)}"]`);
    const inCard = (testid: string) => el?.querySelector<HTMLButtonElement | HTMLInputElement>(`[data-testid=${testid}]`);
    if (f.title) return inCard("card-title-input")?.focus();
    if (f.control) {
      // A button the change turned off (Move up at the top, Shorter at one
      // row) hands the focus to its pair.
      const own = inCard(f.control);
      const pair = inCard(PAIRED[f.control]);
      return (own && !own.disabled ? own : pair && !pair.disabled ? pair : el)?.focus();
    }
    el?.focus();
  }, [cards.dashboard, editing]);
  const addCard = (kind: string) => {
    if (!editing) setFocusIntro(false);
    setEditing(true);
    focusNext.current = { card: cards.add(kind), title: true };
  };
  const placeCard = (card: string, box: { x: number; y: number; w: number; h: number }, control?: CardControl) => {
    if (cards.place(card, box) && control) focusNext.current = { card, control };
  };
  const moveCard = (card: string, step: -1 | 1, control: CardControl, overPinned: boolean) => {
    if (cards.move(card, step, overPinned)) focusNext.current = { card, control };
  };
  const resizeCardRows = (card: string, h: number, control: CardControl) => {
    if (cards.resizeRows(card, h)) focusNext.current = { card, control };
  };
  // The toggle keeps the focus, though the card moves to the top of one column and back.
  const pinCard = (card: string | null, control: CardControl) => {
    const at = card ?? cards.pinned;
    cards.pin(card);
    if (at) focusNext.current = { card: at, control };
  };
  const removeCard = (card: string, overPinned: boolean) => {
    const next = cards.remove(card, overPinned);
    focusNext.current = next ? { card: next } : "add";
  };

  // Back from a page a card opened comes back to the same spot (spec #615).
  // The cards' rows are fixed, so the page is as tall as it will be once they are read;
  // a List card in one column keeps the heights its rows had (`ListCard.tsx`).
  const scroll = useKeptScroll<HTMLDivElement>("page", d.doc !== null && (cards.dashboard !== null || cards.failed));
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  // The same function at every render: a new one is called with null, then the element, each time.
  const scrollRef = useCallback(
    (el: HTMLDivElement | null) => {
      scroll.ref.current = el;
      setScroller(el);
    },
    [scroll.ref],
  );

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
        </div>
      </div>
    );
  const sum = doc.summary;
  const showIntro = editing || d.body.trim() !== "";
  // A grid of cards gets the room a computer has; a message, the text's
  // width. The page's top takes the same width, so the title, the
  // introduction and the cards share one left edge; the introduction keeps
  // the text's width inside it.
  const width = cards.dashboard?.cards.length ? "max-w-6xl" : "max-w-(--prose-width)";

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col" data-testid="dashboard-page" data-id={sum.id}>
      <header className="flex h-12 shrink-0 items-center gap-1 border-b bg-background px-3">
        <SidebarTrigger className="-ml-1" />
        {!isMobile && (
          <Separator orientation="vertical" className="mx-1 data-vertical:h-4 data-vertical:self-center" />
        )}
        <IconButton
          label={t.back}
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
        <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground" title={sum.path}>
          {t.types[sum.type]}
        </span>
        <span
          className={cn("mx-2 text-xs text-muted-foreground transition-opacity", d.status === "idle" && "opacity-0")}
          aria-live="polite"
          data-testid="save-status"
          data-status={d.status}
        >
          {d.status === "saving" ? (
            t.saving
          ) : d.status === "saved" ? (
            t.saved
          ) : d.status === "error" ? (
            <>
              <CircleAlert className="inline size-3.5 text-destructive" aria-hidden="true" />
              <span className="sr-only">{t.dashboard.save_failed}</span>
            </>
          ) : (
            ""
          )}
        </span>
        <PaneButtons />
        <TutorialButton place={{ kind: "dashboard" }} />
        <IconButton
          label={t.delete}
          className="text-muted-foreground hover:text-destructive"
          onClick={() => s.setDialog({ kind: "delete", id })}
        >
          <Trash2 />
        </IconButton>
      </header>
      <div ref={scrollRef} onScroll={scroll.onScroll} data-testid="dashboard-scroll" className="thin-scroll min-h-0 flex-1 overflow-y-auto">
        <div className={cn("mx-auto w-full px-8 pt-8", width)}>
          {/* The page's top bar: its title on the left, Edit on the right. */}
          <div className="flex min-w-0 items-start gap-3">
            <div className="min-w-0 flex-1">
              <TitleEditor title={sum.title} readOnly={false} onRename={d.rename} />
            </div>
            {editing && cards.dashboard && (
              <AddCardMenu onAdd={addCard} testId="dashboard-add-card" buttonRef={addButton} className="mt-1 shrink-0" />
            )}
            <Button
              ref={editButton}
              type="button"
              variant={editing ? "default" : "outline"}
              size="sm"
              className="mt-1 min-h-8 shrink-0"
              aria-pressed={editing}
              data-testid="dashboard-edit"
              onClick={() => {
                if (editing) return leaveEdit();
                setFocusIntro(true);
                setEditing(true);
              }}
            >
              {editing ? <Check /> : <Pencil />}
              {editing ? t.dashboard.done : t.dashboard.edit}
            </Button>
          </div>
          <TagsRow doc={doc} fm={d.fm} onFmChange={d.onFmChange} />
          {showIntro && (
            <section
              aria-label={t.dashboard.intro}
              data-testid="dashboard-intro"
              data-editing={editing}
              // In Edit it is a box to write in; outside, the page's own text.
              className={cn("mt-4 max-w-(--prose-width)", editing && "rounded-xl border bg-card")}
            >
              <Editor
                // A new editor on each side of Edit, so entering it puts the caret in the text.
                key={editing ? "edit" : "read"}
                value={d.body}
                revision={d.revision}
                onChange={d.onBodyChange}
                live={d.live}
                env={env}
                names={d.names}
                tags={s.tags}
                placeholder={t.dashboard.intro_placeholder}
                ariaLabel={t.dashboard.intro}
                autofocus={editing && focusIntro && pane.active}
                register={editing && pane.active}
                readOnly={!editing}
                onEscape={editing ? () => leaveEdit() : undefined}
                pictureTitle={sum.title}
                compact
              />
            </section>
          )}
        </div>
        <section
          ref={cardsBox}
          tabIndex={-1}
          aria-label={t.dashboard.cards}
          data-testid="dashboard-cards"
          className={cn(
            "mx-auto w-full rounded-md px-8 pt-4 pb-8 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
            width,
          )}
        >
          {cards.dashboard &&
            (cards.dashboard.cards.length === 0 ? (
              <div
                data-testid="dashboard-cards-empty"
                className="flex min-w-0 flex-col items-start gap-3 rounded-xl border border-dashed p-4"
              >
                <p className="min-w-0 text-sm text-muted-foreground">{t.dashboard.cards_empty}</p>
                <AddCardMenu onAdd={addCard} testId="dashboard-add-card-empty" align="start" />
              </div>
            ) : (
              <PageScroller.Provider value={scroller}>
                <CardGrid
                  cards={cards.dashboard.cards}
                  pinned={cards.pinned}
                  editing={editing}
                  actions={{ place: placeCard, move: moveCard, resizeRows: resizeCardRows, update: cards.update, remove: removeCard, pin: pinCard }}
                />
              </PageScroller.Provider>
            ))}
          {cards.failed && (
            <div
              ref={cardsAlert}
              role="alert"
              data-testid="dashboard-cards-unreadable"
              className="flex min-w-0 flex-col items-start gap-2 rounded-md border border-destructive/40 p-3"
            >
              <p className="flex min-w-0 items-start gap-2 text-sm text-muted-foreground">
                <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
                <span className="min-w-0">{t.dashboard.cards_unreadable}</span>
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-8"
                data-testid="dashboard-cards-retry"
                onClick={cards.retry}
              >
                {t.dashboard.cards_retry}
              </Button>
            </div>
          )}
        </section>
      </div>
      {hover && <HoverCard state={hover} excludeId={id} onClose={() => setHover(null)} />}
    </div>
  );
}
