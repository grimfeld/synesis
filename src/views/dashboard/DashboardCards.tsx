// A Dashboard's cards on the page (spec #615): a CSS grid of whole cells,
// each card a bordered box with its title in a header row. Outside Edit a card
// only shows what its kind shows. In Edit its border is dashed, its title is a
// text box, and it gets tools: a grip to drag it elsewhere, a corner to drag
// it bigger or smaller (both snap to cells, `src/lib/dashboardGrid.ts`), Set
// up and Remove. What each kind shows and asks is in `cardKinds.tsx`.
//
// On a phone, and where the grid is too narrow (a narrow Pane, measured, not
// the window), the cards stack in one column in the grid's reading order, and
// Edit gives each buttons instead of the grip and the corner: up, down,
// shorter, taller (none for a card as tall as its content). On a computer the grip and the corner take the arrow keys
// too, and a live region says where the card went.
//
// One card can be pinned in Edit (spec #636, `src/lib/dashboardPin.ts`). In
// the one column of a phone held either way or a tablet held upright
// (`HANDHELD_QUERY`, kept while a box in the grid has the focus, as the
// keyboard shrinks the window), it is drawn first and sticks to the top of the page's
// scrolling box while the others scroll under it, no taller than
// `pinnedMaxPx`, its content scrolling inside it; the others move up and
// down among themselves, stepping over it (`moveInColumn`). In the grid, and
// in a narrow Pane's column on a computer, it changes nothing. When the layout switches (a tablet turned), the card at
// the top of the page stays where it was.
//
// Stuck, the pinned card folds to its title with its chevron, and opens with
// it again; that is not kept, so it is open when the Dashboard opens. It folds
// by itself while a box in another card has the focus, and opens after unless
// the person had folded it (after the press that took the focus away, if one
// did, so the press lands where it was aimed). Its height limit follows what a phone's keyboard
// leaves of the page (`visualViewport`), all of it while a box in the card
// itself is typed in, and the box typed in, what the
// keyboard focused in another card, or the control a move kept the focus on,
// is scrolled out from under it.
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, FoldVertical, GripVertical, Pin, Plus, Settings2, Trash2, UnfoldVertical } from "lucide-react";
import { cn } from "cn";
import type { DashboardCard } from "@/lib/api";
import { GRID_COLUMNS, GRID_ROW_PX, HANDHELD_QUERY, MAX_CARD_ROWS, clampToGrid, isOneColumn, resizeInGrid } from "@/lib/dashboardGrid";
import { columnOrder, pinnedMaxPx } from "@/lib/dashboardPin";
import { useStore } from "@/lib/store";
import { useT } from "@/i18n";
import type { Dict } from "@/i18n/en";
import { useIsMobile } from "@/hooks/use-mobile";
import { IconButton } from "@/components/IconButton";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { CARD_KINDS, cardKind } from "./cardKinds";
import { usePageScroller } from "./pageScroller";
import { MapCardDataProvider } from "./mapCardData";

/** Space between cells, in pixels. */
const GAP_PX = 12;
/** The height of `h` of the grid's rows and the gaps between them, in pixels. */
const rowsPx = (h: number) => h * GRID_ROW_PX + (h - 1) * GAP_PX;

type Box = Pick<DashboardCard, "x" | "y" | "w" | "h">;

/** Add card: a button that opens the list of kinds. */
export function AddCardMenu({
  onAdd,
  testId,
  className,
  buttonRef,
  align = "end",
}: {
  onAdd: (kind: string) => void;
  align?: "start" | "end";
  testId: string;
  className?: string;
  buttonRef?: React.Ref<HTMLButtonElement>;
}) {
  const t = useT();
  // A kind picked hands the focus to the new card: the menu gives none back,
  // and traps none while it fades out (not modal).
  const picked = useRef(false);
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button ref={buttonRef} type="button" size="sm" className={cn("min-h-8", className)} data-testid={testId}>
          <Plus />
          {t.dashboard.add_card}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={align}
        className="w-auto"
        onCloseAutoFocus={(e) => {
          if (picked.current) e.preventDefault();
          picked.current = false;
        }}
      >
        {CARD_KINDS.map((k) => (
          <DropdownMenuItem
            key={k.id}
            data-testid={`dashboard-add-kind-${k.id}`}
            onSelect={() => {
              picked.current = true;
              onAdd(k.id);
            }}
          >
            <k.icon />
            {k.label(t)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * A card's control that keeps the focus after it acted (`data-testid`), for
 * the page to put it back there once the cards are drawn again.
 */
export type CardControl = "card-move" | "card-resize" | "card-move-up" | "card-move-down" | "card-shorter" | "card-taller" | "card-pin";

export interface CardActions {
  /** `control`: the one that did it, from the keyboard or a button. */
  place: (id: string, box: Box, control?: CardControl) => void;
  /** One step up or down in one column; `overPinned`: the pinned card stands first there and stays. */
  move: (id: string, step: -1 | 1, control: CardControl, overPinned: boolean) => void;
  /** Shorter or taller in one column, `h` rows. */
  resizeRows: (id: string, h: number, control: CardControl) => void;
  update: (id: string, patch: Partial<DashboardCard>) => void;
  /** `overPinned`: the pinned card stands first in one column and stays; the focus skips it. */
  remove: (id: string, overPinned: boolean) => void;
  /** Pin this card, unpinning any other, or pin none (null). */
  pin: (id: string | null, control: CardControl) => void;
}

/** What the live region says about the card last arranged from the keyboard or its buttons. */
type Said = "place" | "size" | "position" | "height";

function saying(t: Dict, said: { id: string; what: Said } | null, cards: DashboardCard[], stuck: string | null): string {
  const c = said && cards.find((k) => k.id === said.id);
  if (!said || !c) return "";
  const b = clampToGrid(c, GRID_COLUMNS);
  if (said.what === "place") return t.dashboard.card_place(b.x + 1, b.y + 1);
  if (said.what === "size") return t.dashboard.card_size(b.w, b.h);
  if (said.what === "height") return t.dashboard.card_height(b.h);
  // Only one column has positions: counted as shown there, a stuck card first.
  return t.dashboard.card_position(columnOrder(cards, stuck).indexOf(c) + 1, cards.length);
}

/** The grid's own width, as laid out: null until measured. */
function useWidth(el: React.RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    const node = el.current;
    if (!node) return;
    setWidth(node.getBoundingClientRect().width);
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(node);
    return () => ro.disconnect();
  }, [el]);
  return width;
}

/** Whether the media query matches, following it as it changes. */
function useMedia(query: string) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, [query]);
  return matches;
}

/** The inner size of `el`, as laid out: null until measured, or without it. */
function useBoxSize(el: HTMLElement | null) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    if (!el) return setSize(null);
    const measure = () => setSize((was) => (was?.width === el.clientWidth && was.height === el.clientHeight ? was : { width: el.clientWidth, height: el.clientHeight }));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return size;
}

/**
 * How much of `el` is seen from its top down, when a phone's keyboard covers
 * the bottom of the page but only shrinks the visual viewport (iOS): null
 * without it.
 */
function useSeenHeight(el: HTMLElement | null) {
  const [height, setHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    const vv = window.visualViewport;
    if (!el || !vv) return setHeight(null);
    const measure = () => setHeight(Math.max(0, Math.round(vv.offsetTop + vv.height - el.getBoundingClientRect().top)));
    measure();
    vv.addEventListener("resize", measure);
    vv.addEventListener("scroll", measure);
    return () => {
      vv.removeEventListener("resize", measure);
      vv.removeEventListener("scroll", measure);
    };
  }, [el]);
  return height;
}

const NOT_TYPED = "[type=button],[type=checkbox],[type=radio],[type=submit],[type=reset],[type=range],[type=color],[type=file],[type=image],[type=hidden]";

/** `el`, when it is inside a card other than the stuck one. */
function inOtherCard(el: EventTarget | null): el is HTMLElement {
  return el instanceof HTMLElement && !!el.closest("[data-testid=dashboard-card]") && !el.closest("[data-stuck=true]");
}

/** Whether `el` is a box to type in, which brings up a phone's or a tablet's keyboard. */
function isTypedIn(el: EventTarget | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  const field = el instanceof HTMLInputElement ? !el.matches(NOT_TYPED) : el instanceof HTMLTextAreaElement;
  return field && !(el as HTMLInputElement).readOnly && !(el as HTMLInputElement).disabled;
}

/** The box being typed in, when `el` is one inside a card other than the stuck one. */
function typedIn(el: EventTarget | null): HTMLElement | null {
  return inOtherCard(el) && isTypedIn(el) ? el : null;
}

/** The box being typed in, when `el` is one inside the stuck card. */
function typedInStuck(el: EventTarget | null): HTMLElement | null {
  return isTypedIn(el) && !!el.closest("[data-stuck=true]") ? el : null;
}

/**
 * `now`, except that it keeps what it was while `held`: a tablet's keyboard
 * shrinks the window, which can then read as sideways (`orientation` follows
 * the window, not the screen), and the cards would switch to the grid under
 * the box typed in.
 */
function useKeptWhile(now: boolean, held: boolean) {
  const kept = useRef(now);
  if (!held) kept.current = now;
  return kept.current;
}

/** How long after a press is let go its click may still come (a tap's, on a touch screen). */
const CLICK_AFTER_RELEASE_MS = 400;

/**
 * Follows the box typed in (`setTyping`), except that a typing ended by a
 * press (a tap on another card's button) ends only once the press is over,
 * after its click: the pinned card opening at once would move the button away
 * before the press lands. A mouse takes the focus on the way down, a finger
 * after it is lifted, before the click. A focus moved from the keyboard ends
 * it at once.
 */
function useTypingEndsAfterPress(setTyping: (el: HTMLElement | null) => void) {
  // Between a press going down and its click (or CLICK_AFTER_RELEASE_MS after it is let go).
  const inPress = useRef(false);
  const ended = useRef(false);
  const set = useRef(setTyping);
  set.current = setTyping;
  useEffect(() => {
    let timer: number | undefined;
    const end = () => {
      window.clearTimeout(timer);
      window.removeEventListener("click", end);
      inPress.current = false;
      if (!ended.current) return;
      ended.current = false;
      set.current(null);
    };
    const down = () => {
      end();
      inPress.current = true;
    };
    const up = () => {
      if (!inPress.current) return;
      window.clearTimeout(timer);
      window.addEventListener("click", end);
      timer = window.setTimeout(end, CLICK_AFTER_RELEASE_MS);
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", end, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("click", end);
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", end, true);
    };
  }, []);
  return (el: HTMLElement | null) => {
    if (el === null && inPress.current) return void (ended.current = true);
    ended.current = false;
    setTyping(el);
  };
}

/**
 * Keeps the card at the top of the page's scrolling box where it was when
 * `layout` switches (a tablet turned from upright to sideways): the card
 * first in view, under a pinned one, is noted as the page scrolls, and
 * brought back to the same distance from the box's top after the switch.
 */
function useKeptPlace(grid: React.RefObject<HTMLElement | null>, scroller: HTMLElement | null, layout: string) {
  const anchor = useRef<{ id: string; top: number } | null>(null);
  const note = () => {
    const g = grid.current;
    if (!scroller || !g) return;
    const top = scroller.getBoundingClientRect().top;
    const stuck = g.querySelector<HTMLElement>("[data-stuck=true]")?.getBoundingClientRect().bottom ?? top;
    for (const el of g.querySelectorAll<HTMLElement>("[data-card-id]:not([data-stuck=true])")) {
      const r = el.getBoundingClientRect();
      if (r.bottom > stuck) return void (anchor.current = { id: el.dataset.cardId!, top: r.top - top });
    }
    anchor.current = null;
  };
  const noteRef = useRef(note);
  noteRef.current = note;
  useEffect(() => {
    if (!scroller) return;
    const onScroll = () => noteRef.current();
    onScroll();
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onScroll);
  }, [scroller]);
  const was = useRef(layout);
  useLayoutEffect(() => {
    if (was.current === layout) return;
    was.current = layout;
    const a = anchor.current;
    const el = a && grid.current?.querySelector<HTMLElement>(`[data-card-id="${CSS.escape(a.id)}"]`);
    if (scroller && a && el) scroller.scrollTop += el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - a.top;
    noteRef.current();
  }, [layout, grid, scroller]);
}

/** The grid. Its cards carry `data-card-id`, for the page to move the focus to. */
export function CardGrid({
  cards,
  pinned,
  editing,
  actions,
}: {
  cards: DashboardCard[];
  /** The pinned card's id, if any. */
  pinned: string | null;
  editing: boolean;
  actions: CardActions;
}) {
  const t = useT();
  const grid = useRef<HTMLDivElement>(null);
  // A box in the grid has the focus, the keyboard may be up.
  const [boxFocused, setBoxFocused] = useState(false);
  const handheld = useKeptWhile(useMedia(HANDHELD_QUERY), boxFocused);
  const phone = useIsMobile();
  const column = isOneColumn({ phone, handheld, width: useWidth(grid) });
  // The pinned card, when it sticks at the top: in a phone's or a handheld
  // screen's column, not in a narrow Pane's on a computer.
  const stuckId = column && (phone || handheld) ? pinned : null;
  const scroller = usePageScroller();
  const box = useBoxSize(scroller);
  const seen = useSeenHeight(scroller);
  const view = box && { width: box.width, height: seen === null ? box.height : Math.min(box.height, seen) };
  useKeptPlace(grid, scroller, column ? "column" : "grid");
  // The place a card is being dragged to, drawn until it is let go.
  const [drag, setDrag] = useState<{ id: string; box: Box } | null>(null);
  const [said, setSaid] = useState<{ id: string; what: Said } | null>(null);
  const shown = column ? columnOrder(cards, stuckId) : cards;
  // In one column the cards under the stuck one are arranged among themselves.
  const arranged = shown.filter((c) => c.id !== stuckId);
  // A box in the stuck card itself typed in: the card may take all that is
  // seen (what a phone's keyboard leaves) until the focus leaves it.
  const [typingInStuck, setTypingInStuck] = useState<HTMLElement | null>(null);
  const followStuckFocus = useTypingEndsAfterPress(setTypingInStuck);
  // Stuck at the top, the pinned card is no taller than this.
  const stuckPx = stuckId !== null ? (view ? (typingInStuck ? view.height : pinnedMaxPx(view)) : 0) : null;
  // The pinned card folded by hand (its id), and the box typed in elsewhere.
  const [foldedByHand, setFoldedByHand] = useState<string | null>(null);
  const [typing, setTyping] = useState<HTMLElement | null>(null);
  // A fold by hand is forgotten once the card is unpinned: pinned again, it is open.
  const [foldedPin, setFoldedPin] = useState(pinned);
  if (foldedPin !== pinned) {
    setFoldedPin(pinned);
    setFoldedByHand(null);
  }
  const folded = stuckPx !== null && (foldedByHand === pinned || typing !== null);
  const followFocus = useTypingEndsAfterPress(setTyping);
  // What the keyboard focused in another card (`:focus-visible`), a button reached with Tab.
  const [keyFocus, setKeyFocus] = useState<HTMLElement | null>(null);
  // The box typed in, or what the keyboard focused, comes out from under the
  // stuck card, once it has folded or opened (WCAG 2.4.11, Focus Not Obscured).
  const clear = typing ?? keyFocus;
  const clearOut = (el: Element | null) => {
    const over = grid.current?.querySelector<HTMLElement>("[data-stuck=true]");
    if (!scroller || !over || !inOtherCard(el) || !el.isConnected) return;
    const under = over.getBoundingClientRect().bottom + GAP_PX - el.getBoundingClientRect().top;
    if (under > 0) scroller.scrollTop -= under;
  };
  const clearOutRef = useRef(clearOut);
  clearOutRef.current = clearOut;
  useLayoutEffect(() => clearOutRef.current(clear), [clear, folded, stuckPx, scroller]);
  // A move keeps the focus on the control pressed, by keyboard or pointer, or
  // the page hands it to its pair (in its own effect, after this one): that
  // control comes out from under the stuck card too, wherever the move took it.
  const order = shown.map((c) => c.id).join();
  const lastOrder = useRef(order);
  useEffect(() => {
    if (lastOrder.current === order) return;
    lastOrder.current = order;
    queueMicrotask(() => clearOutRef.current(document.activeElement));
  }, [order]);
  return (
    <MapCardDataProvider on={cards.some((c) => c.kind === "map")}>
      <div
        ref={grid}
        data-testid="dashboard-grid"
        data-layout={column ? "column" : "grid"}
        data-columns={column ? 1 : GRID_COLUMNS}
        data-row-px={GRID_ROW_PX + GAP_PX}
        className="grid min-w-0"
        onFocus={(e) => {
          followFocus(typedIn(e.target));
          followStuckFocus(typedInStuck(e.target));
          setBoxFocused(isTypedIn(e.target));
          setKeyFocus(inOtherCard(e.target) && e.target.matches(":focus-visible") ? e.target : null);
        }}
        onBlur={(e) => {
          followFocus(typedIn(e.relatedTarget));
          followStuckFocus(typedInStuck(e.relatedTarget));
          setBoxFocused(!!grid.current?.contains(e.relatedTarget as Node | null) && isTypedIn(e.relatedTarget));
          if (!grid.current?.contains(e.relatedTarget as Node | null)) setKeyFocus(null);
        }}
        style={{
          gridTemplateColumns: column ? "minmax(0, 1fr)" : `repeat(${GRID_COLUMNS}, minmax(0, 1fr))`,
          // In one column each card is a row of its own, as tall as its
          // rows say (`rowsPx`) or, for a kind that grows, as its content.
          gridAutoRows: column ? "auto" : `${GRID_ROW_PX}px`,
          gap: `${GAP_PX}px`,
        }}
      >
        {shown.map((c) => (
          <CardBox
            key={c.id}
            card={c}
            box={drag?.id === c.id ? drag.box : clampToGrid(c, GRID_COLUMNS)}
            pinned={c.id === pinned}
            stuckPx={c.id === stuckId ? stuckPx : null}
            folded={c.id === pinned && folded}
            onFold={(fold) => setFoldedByHand(fold ? c.id : null)}
            editing={editing}
            column={column ? { first: arranged[0] === c, last: arranged[arranged.length - 1] === c, overPinned: stuckId !== null } : null}
            actions={actions}
            grid={grid}
            onDrag={(box) => setDrag(box && { id: c.id, box })}
            onSaid={(what) => setSaid({ id: c.id, what })}
          />
        ))}
      </div>
      <p data-testid="dashboard-announce" aria-live="polite" className="sr-only">
        {editing ? saying(t, said, cards, stuckId) : ""}
      </p>
    </MapCardDataProvider>
  );
}

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

function CardBox({
  card,
  box,
  pinned,
  stuckPx,
  folded,
  onFold,
  editing,
  column,
  actions,
  grid,
  onDrag,
  onSaid,
}: {
  card: DashboardCard;
  box: Box;
  /** The card is the pinned one. */
  pinned: boolean;
  /** Pinned, in one column: it sticks to the top, no taller than this; null otherwise. 0 while the page is measured. */
  stuckPx: number | null;
  /** Stuck and folded to its title. */
  folded: boolean;
  /** Fold it (true) or open it, by hand. */
  onFold: (fold: boolean) => void;
  editing: boolean;
  /** In one column, where the card stands, and whether a stuck pinned card stands first; null in the grid. */
  column: { first: boolean; last: boolean; overPinned: boolean } | null;
  actions: CardActions;
  grid: React.RefObject<HTMLDivElement | null>;
  onDrag: (box: Box | null) => void;
  onSaid: (what: Said) => void;
}) {
  const t = useT();
  const { docsById } = useStore();
  const kind = cardKind(card.kind);
  const chosenName = kind?.nameOf?.(card, docsById) || kind?.label(t) || card.kind;
  const name = card.title || chosenName;
  const setUp = kind?.isSetUp(card) ?? false;
  const [settingUp, setSettingUp] = useState(false);
  if (!editing && settingUp) setSettingUp(false);
  // Set up closing takes away the box that held the focus: choosing hands it
  // to the card, now showing what was chosen; cancelling, back to Set up.
  const article = useRef<HTMLElement>(null);
  const refocus = useRef<"card" | "setup" | null>(null);
  useEffect(() => {
    const f = refocus.current;
    if (!f) return;
    refocus.current = null;
    const el = article.current;
    (f === "card" ? el : el?.querySelector<HTMLElement>("[data-testid=card-setup]"))?.focus();
  });
  const [draft, setDraft] = useState(card.title);
  useEffect(() => setDraft(card.title), [card.title]);
  const commitTitle = () => {
    const title = draft.trim();
    if (title !== card.title) actions.update(card.id, { title });
  };

  // A drag on the grip moves the card, one on the corner resizes it: the
  // pointer's way in cells, from where it went down, rounded to whole cells.
  const start = useRef<{ px: number; py: number; box: Box; mode: "move" | "resize" } | null>(null);
  const pointerBox = (e: ReactPointerEvent) => {
    const s = start.current;
    const g = grid.current;
    if (!s || !g) return null;
    const col = (g.getBoundingClientRect().width + GAP_PX) / GRID_COLUMNS;
    const row = GRID_ROW_PX + GAP_PX;
    const dx = Math.round((e.clientX - s.px) / col);
    const dy = Math.round((e.clientY - s.py) / row);
    const b = s.box;
    const { x, y, w, h } =
      s.mode === "move"
        ? clampToGrid({ id: card.id, ...b, x: b.x + dx, y: b.y + dy }, GRID_COLUMNS)
        : resizeInGrid({ id: card.id, ...b, w: b.w + dx, h: b.h + dy }, GRID_COLUMNS);
    return { x, y, w, h };
  };
  const dragHandlers = (mode: "move" | "resize") => ({
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // A pointer the browser doesn't know (a test's): moves still reach the handle.
      }
      start.current = { px: e.clientX, py: e.clientY, box, mode };
    },
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
      const b = pointerBox(e);
      if (b) onDrag(b);
    },
    onPointerUp: (e: ReactPointerEvent<HTMLElement>) => {
      const b = pointerBox(e);
      start.current = null;
      onDrag(null);
      if (b) actions.place(card.id, b);
    },
    onPointerCancel: () => {
      start.current = null;
      onDrag(null);
    },
  });

  // The arrow keys on the grip move the card a cell, on the corner they resize it.
  const onArrow = (mode: "move" | "resize") => (e: ReactKeyboardEvent<HTMLElement>) => {
    const d = ARROWS[e.key];
    if (!d || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    const [dx, dy] = d;
    const { x, y, w, h } =
      mode === "move"
        ? clampToGrid({ id: card.id, ...box, x: box.x + dx, y: box.y + dy }, GRID_COLUMNS)
        : resizeInGrid({ id: card.id, ...box, w: box.w + dx, h: box.h + dy }, GRID_COLUMNS);
    actions.place(card.id, { x, y, w, h }, mode === "move" ? "card-move" : "card-resize");
    onSaid(mode === "move" ? "place" : "size");
  };
  const keys = "ArrowUp ArrowDown ArrowLeft ArrowRight";
  const heightBy = (dh: number, control: CardControl) => {
    actions.resizeRows(card.id, box.h + dh, control);
    onSaid("height");
  };
  const moveBy = (step: -1 | 1, control: CardControl) => {
    actions.move(card.id, step, control, column?.overPinned ?? false);
    onSaid("position");
  };

  const Setup = kind?.Setup;
  const View = kind?.View;
  const showsView = !(editing && settingUp && Setup) && setUp && !!View;
  // Stuck at the top, a card keeps its rows' height at most, its content
  // scrolling inside it, so the others keep their share of the page.
  const stuck = stuckPx !== null;
  const grows = column !== null && !stuck && showsView && !!kind?.growsInColumn;
  // Folded as the chevron was pressed: pressing it can end a typing that had
  // folded the card, and opens it before the click lands.
  const pressedFolded = useRef<boolean | null>(null);
  const bodyId = useId();
  return (
    <article
      ref={article}
      data-testid="dashboard-card"
      data-card-id={card.id}
      data-kind={card.kind}
      data-editing={editing}
      data-grows={grows}
      data-pinned={pinned}
      data-stuck={stuck}
      data-folded={folded}
      tabIndex={-1}
      aria-label={name}
      style={
        column
          ? {
              gridColumn: "1",
              ...(grows || folded ? {} : { height: rowsPx(box.h) }),
              ...(stuck && stuckPx > 0 && !folded ? { maxHeight: stuckPx } : {}),
            }
          : { gridColumn: `${box.x + 1} / span ${box.w}`, gridRow: `${box.y + 1} / span ${box.h}` }
      }
      className={cn(
        "flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border bg-card text-card-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
        editing && "border-dashed border-primary",
        stuck ? "sticky top-0 z-10 shadow-md" : "relative",
      )}
    >
      <header className={cn("flex min-h-10 min-w-0 shrink-0 items-center gap-1 px-2 py-1", !folded && "border-b")}>
        {stuck && (
          <IconButton
            label={t.dashboard.card_fold}
            className="shrink-0 text-muted-foreground"
            data-testid="card-fold"
            aria-expanded={!folded}
            aria-controls={bodyId}
            onPointerDown={() => (pressedFolded.current = folded)}
            onClick={() => {
              const was = pressedFolded.current ?? folded;
              pressedFolded.current = null;
              onFold(!was);
            }}
          >
            {folded ? <ChevronDown /> : <ChevronUp />}
          </IconButton>
        )}
        {editing && !column && (
          <IconButton
            label={t.dashboard.card_move}
            className="shrink-0 cursor-grab touch-none text-muted-foreground active:cursor-grabbing"
            data-testid="card-move"
            aria-keyshortcuts={keys}
            onKeyDown={onArrow("move")}
            {...dragHandlers("move")}
          >
            <GripVertical />
          </IconButton>
        )}
        {editing ? (
          <Input
            value={draft}
            placeholder={chosenName}
            aria-label={t.dashboard.card_title}
            data-testid="card-title-input"
            className="h-7 min-w-0 flex-1"
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitTitle();
            }}
          />
        ) : kind?.Heading ? (
          <kind.Heading card={card} name={name} />
        ) : (
          <h2
            data-testid="card-title"
            className={cn("min-w-0 flex-1 truncate px-1 text-sm font-medium", !card.title && "text-muted-foreground")}
          >
            {name}
          </h2>
        )}
        {editing && setUp && Setup && (
          <IconButton
            label={t.dashboard.card_setup}
            className="shrink-0 text-muted-foreground"
            data-testid="card-setup"
            aria-pressed={settingUp}
            onClick={() => {
              // Folded, the card opens to show its setup rather than hide it.
              if (folded) {
                onFold(false);
                setSettingUp(true);
              } else setSettingUp((v) => !v);
            }}
          >
            <Settings2 />
          </IconButton>
        )}
        {editing && (
          <IconButton
            label={t.dashboard.card_pin}
            className={cn("shrink-0", !pinned && "text-muted-foreground")}
            data-testid="card-pin"
            aria-pressed={pinned}
            onClick={() => actions.pin(pinned ? null : card.id, "card-pin")}
          >
            <Pin className={cn(pinned && "fill-current")} />
          </IconButton>
        )}
        {editing && (
          <IconButton
            label={t.dashboard.card_remove}
            className="shrink-0 text-muted-foreground hover:text-destructive"
            data-testid="card-remove"
            onClick={() => actions.remove(card.id, column?.overPinned ?? false)}
          >
            <Trash2 />
          </IconButton>
        )}
      </header>
      {editing && column && !folded && (
        <div
          role="group"
          aria-label={t.dashboard.card_arrange}
          data-testid="card-arrange"
          className="flex min-w-0 shrink-0 flex-wrap items-center gap-1 border-b px-2 py-1"
        >
          {/* The stuck card stays first: the others move among themselves. */}
          {!stuck && (
            <>
              <IconButton
                label={t.dashboard.card_move_up}
                size="icon"
                data-testid="card-move-up"
                disabled={column.first}
                onClick={() => moveBy(-1, "card-move-up")}
              >
                <ArrowUp />
              </IconButton>
              <IconButton
                label={t.dashboard.card_move_down}
                size="icon"
                data-testid="card-move-down"
                disabled={column.last}
                onClick={() => moveBy(1, "card-move-down")}
              >
                <ArrowDown />
              </IconButton>
            </>
          )}
          {/* A card as tall as its content has no height to change. */}
          {!grows && (
            <>
              <IconButton
                label={t.dashboard.card_shorter}
                size="icon"
                data-testid="card-shorter"
                disabled={box.h <= 1}
                onClick={() => heightBy(-1, "card-shorter")}
              >
                <FoldVertical />
              </IconButton>
              <IconButton
                label={t.dashboard.card_taller}
                size="icon"
                data-testid="card-taller"
                disabled={box.h >= MAX_CARD_ROWS}
                onClick={() => heightBy(1, "card-taller")}
              >
                <UnfoldVertical />
              </IconButton>
            </>
          )}
        </div>
      )}
      <div
        id={bodyId}
        data-testid="card-body"
        hidden={folded}
        className={cn("min-w-0 p-3 text-sm", grows ? "flex-none" : "thin-scroll min-h-0 flex-1 overflow-auto", folded && "hidden")}
      >
        {editing && settingUp && Setup ? (
          <Setup
            card={card}
            onChoose={(choices) => {
              actions.update(card.id, { choices });
              setSettingUp(false);
              refocus.current = "card";
            }}
            onCancel={() => {
              setSettingUp(false);
              refocus.current = "setup";
            }}
          />
        ) : setUp && View ? (
          <View
            card={card}
            grows={grows}
            editing={editing}
            onChoices={(choices) => actions.update(card.id, { choices })}
          />
        ) : (
          <div data-testid="card-not-set-up" className="flex min-w-0 flex-col items-start gap-2">
            <p className="min-w-0 text-muted-foreground">{t.dashboard.card_not_set_up}</p>
            {editing && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-8"
                data-testid="card-setup"
                disabled={!Setup}
                onClick={() => setSettingUp(true)}
              >
                {t.dashboard.card_setup}
              </Button>
            )}
          </div>
        )}
      </div>
      {editing && !column && (
        <button
          type="button"
          aria-label={t.dashboard.card_resize}
          aria-keyshortcuts={keys}
          onKeyDown={onArrow("resize")}
          title={t.dashboard.card_resize}
          data-testid="card-resize"
          className="absolute right-0 bottom-0 size-5 cursor-se-resize touch-none rounded-tl-md border-t border-l border-dashed border-primary bg-card outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          {...dragHandlers("resize")}
        />
      )}
    </article>
  );
}
