/**
 * Whether the element a picker stands beside (a sidebar row, spec #200) has
 * left the sidebar, so the picker should close rather than float beside
 * nothing or jump elsewhere: taken out of the document (sync removed it, its
 * Folder or group folded), laid out at no size (hidden), or no longer wholly
 * inside the window's width (the collapsed sidebar slides off the left edge;
 * caught as soon as it starts to). A row scrolled up or down still counts:
 * the picker follows it, as any Popover follows its anchor.
 */
export function anchorGone(el: Element, window: { width: number }): boolean {
  if (!el.isConnected) return true;
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return true;
  return r.left < 0 || r.right > window.width;
}
