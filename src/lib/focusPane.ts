// Where the keyboard focus goes when what held it is gone and nothing better
// is left (CLAUDE.md, Keyboard focus): into the Pane it belonged to, else the
// Pane in use. The Pane itself is not focusable: a click in its text would
// focus it, and the keys that scroll (PageDown, the arrows, Space) would then
// start from the Pane rather than from the view's own scroller. So the focus
// goes to that scroller, focusable only while it holds the focus and never a
// Tab stop: the keys scroll the view, and the next Tab goes on into it.

/** Marks the element `focusPane` made focusable, until it loses the focus. */
const MARK = "data-pane-focus";

/** The view's scroller in `pane`: the first that scrolls, else the first that could, else the Pane. */
function scrollerIn(pane: HTMLElement): HTMLElement {
  let could: HTMLElement | null = null;
  const walk = document.createTreeWalker(pane, NodeFilter.SHOW_ELEMENT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = n as HTMLElement;
    const y = getComputedStyle(el).overflowY;
    if (y !== "auto" && y !== "scroll") continue;
    if (el.scrollHeight > el.clientHeight) return el;
    could ??= el;
  }
  return could ?? pane;
}

/** Focus the view in `pane` (or the Pane holding it), else in the Pane in use; false when there is none. */
export function focusPane(within?: Element | null): boolean {
  const pane =
    within?.closest<HTMLElement>("[data-testid=pane]") ??
    document.querySelector<HTMLElement>("[data-testid=pane][data-last-used=true]") ??
    document.querySelector<HTMLElement>("[data-testid=pane]");
  if (!pane) return false;
  const target = scrollerIn(pane);
  const made = !target.hasAttribute("tabindex");
  const unmake = () => {
    target.removeAttribute("tabindex");
    target.removeAttribute(MARK);
  };
  if (made) {
    target.setAttribute("tabindex", "-1");
    target.setAttribute(MARK, "");
    target.addEventListener("blur", unmake, { once: true });
  }
  target.focus({ preventScroll: true });
  const focused = document.activeElement === target;
  if (made && !focused) {
    target.removeEventListener("blur", unmake);
    unmake();
  }
  return focused;
}

/**
 * After opening a view in the other Pane, by its button or its Command: that
 * Pane is now the one in use, so the focus goes into it, unless the view
 * there has taken it already (CLAUDE.md, Keyboard focus). `from` is what held
 * the focus when it was asked; the focus is moved only from it, or from nothing.
 */
export function focusOpenedPane(from: Element | null = document.activeElement) {
  requestAnimationFrame(() => {
    const held = document.activeElement;
    if (!held || held === document.body || held === from) focusPane();
  });
}

/**
 * After closing a tab (spec #642): the focus lands in the tab shown now. On
 * its tab in the row when the close came from the row (its × or the keys on
 * a tab) and the row is still there; else into its last-used Pane, unless
 * what is there has taken the focus already.
 */
export function focusShownTab(fromRow: boolean) {
  requestAnimationFrame(() => {
    const tab = fromRow
      ? document.querySelector<HTMLElement>("[data-testid=tab-row] [role=tab][aria-selected=true]")
      : null;
    if (tab) tab.focus();
    else if (!document.activeElement || document.activeElement === document.body) focusPane();
  });
}

/**
 * Before the tab shown changes from the keyboard (spec #642): what holds the
 * focus lets it go first, so a title or a date being typed commits on its
 * blur rather than being unmounted with its tab, which loses what was typed.
 * Returns what held the focus.
 */
export function leaveFocus(): Element | null {
  const held = document.activeElement;
  if (held instanceof HTMLElement && held !== document.body) held.blur();
  return held;
}
