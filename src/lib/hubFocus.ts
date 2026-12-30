// The focus handed to a Hub about to open, by a list that goes as it opens
// it (the Timeline's search): the Hub takes it once its page is there, so the
// focus goes to what was chosen, never to nowhere.
let wanted: string | null = null;

/** Call just before opening the Hub of `id`. */
export function focusHubOnOpen(id: string): void {
  wanted = id;
}

/** A Hub's page as it mounts: takes the focus when this Hub was asked to. */
export function takeHubFocus(id: string, page: HTMLElement | null): void {
  if (!page || wanted !== id) return;
  wanted = null;
  page.tabIndex = -1;
  page.focus({ preventScroll: true });
}
