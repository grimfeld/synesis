// Where the keyboard focus goes when what held it is gone and nothing better
// is left (CLAUDE.md, Keyboard focus): the Pane it belonged to, else the Pane
// in use. A Pane takes the focus without being a Tab stop (`Panes.tsx`), so
// the next Tab goes on into its view.

/** Focus `pane` (or the Pane holding it), else the Pane in use; false when there is none. */
export function focusPane(within?: Element | null): boolean {
  const pane =
    within?.closest<HTMLElement>("[data-testid=pane]") ??
    document.querySelector<HTMLElement>("[data-testid=pane][data-last-used=true]") ??
    document.querySelector<HTMLElement>("[data-testid=pane]");
  if (!pane) return false;
  pane.focus({ preventScroll: true });
  return document.activeElement === pane;
}
