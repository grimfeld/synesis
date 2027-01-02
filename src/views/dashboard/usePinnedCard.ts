// The pinned card stuck at the top of a Dashboard's one column (spec #636),
// as `CardGrid` draws it: how tall it may be, whether it is folded, and the
// focus it follows to fold and open by itself.
//
// Stuck, the pinned card folds to its title with its chevron, and opens with
// it again; that is not kept, so it is open when the Dashboard opens. It folds
// by itself while a box in another card has the focus, and opens after unless
// the person had folded it (after the press that took the focus away, if one
// did, so the press lands where it was aimed). Its height limit follows what a
// phone's keyboard leaves of the page (`visualViewport`), all of it while a box
// in the card itself is typed in, and the box typed in, what the keyboard
// focused in another card, or the control a move kept the focus on, is
// scrolled out from under it.
import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent } from "react";
import { pinnedMaxPx } from "@/lib/dashboardPin";
import { useBoxSize } from "@/hooks/use-box-size";

const NOT_TYPED = "[type=button],[type=checkbox],[type=radio],[type=submit],[type=reset],[type=range],[type=color],[type=file],[type=image],[type=hidden]";

/** `el`, when it is inside a card other than the stuck one. */
function inOtherCard(el: EventTarget | null): el is HTMLElement {
  return el instanceof HTMLElement && !!el.closest("[data-testid=dashboard-card]") && !el.closest("[data-stuck=true]");
}

/** Whether `el` is a box to type in, which brings up a phone's or a tablet's keyboard. */
export function isTypedIn(el: EventTarget | null): el is HTMLElement {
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

export interface PinnedCard {
  /** Stuck at the top, the pinned card is no taller than this; 0 while the page is measured, null when no card is stuck. */
  stuckPx: number | null;
  /** The stuck card is folded to its title. */
  folded: boolean;
  /** Fold the pinned card (true) or open it, by hand. */
  onFold: (fold: boolean) => void;
  /** For the grid's focus events. */
  onFocus: (e: FocusEvent) => void;
  onBlur: (e: FocusEvent) => void;
}

/**
 * The pinned card `pinned`, stuck at the top as `stuckId` when the layout
 * says so, in `grid`, on the page's scrolling box `scroller`; `order`, the
 * cards' ids as shown, tells it a card moved. `gap`: the space kept between
 * the stuck card and what comes out from under it.
 */
export function usePinnedCard({
  pinned,
  stuckId,
  order,
  grid,
  scroller,
  gap,
}: {
  pinned: string | null;
  stuckId: string | null;
  order: string;
  grid: React.RefObject<HTMLElement | null>;
  scroller: HTMLElement | null;
  gap: number;
}): PinnedCard {
  const box = useBoxSize(scroller);
  const seen = useSeenHeight(scroller);
  const view = box && { width: box.width, height: seen === null ? box.height : Math.min(box.height, seen) };
  // A box in the stuck card itself typed in: the card may take all that is
  // seen (what a phone's keyboard leaves) until the focus leaves it.
  const [typingInStuck, setTypingInStuck] = useState<HTMLElement | null>(null);
  const followStuckFocus = useTypingEndsAfterPress(setTypingInStuck);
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
    const under = over.getBoundingClientRect().bottom + gap - el.getBoundingClientRect().top;
    if (under > 0) scroller.scrollTop -= under;
  };
  const clearOutRef = useRef(clearOut);
  clearOutRef.current = clearOut;
  useLayoutEffect(() => clearOutRef.current(clear), [clear, folded, stuckPx, scroller]);
  // A move keeps the focus on the control pressed, by keyboard or pointer, or
  // the page hands it to its pair (in its own effect, after this one): that
  // control comes out from under the stuck card too, wherever the move took it.
  const lastOrder = useRef(order);
  useEffect(() => {
    if (lastOrder.current === order) return;
    lastOrder.current = order;
    queueMicrotask(() => clearOutRef.current(document.activeElement));
  }, [order]);
  return {
    stuckPx,
    folded,
    onFold: (fold) => setFoldedByHand(fold ? pinned : null),
    onFocus: (e) => {
      followFocus(typedIn(e.target));
      followStuckFocus(typedInStuck(e.target));
      setKeyFocus(inOtherCard(e.target) && e.target.matches(":focus-visible") ? e.target : null);
    },
    onBlur: (e) => {
      followFocus(typedIn(e.relatedTarget));
      followStuckFocus(typedInStuck(e.relatedTarget));
      if (!grid.current?.contains(e.relatedTarget as Node | null)) setKeyFocus(null);
    },
  };
}
