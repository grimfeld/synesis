// Tabs (spec #642): how a tab is named. The tab state and its transitions
// live with the Panes' in `panes.ts`; the row that draws them is
// `src/components/Tabs.tsx`.
import type { PanesState, View } from "./panes";

/** A document's file name without its folder and extension, for a title not known yet. */
function fileName(id: string): string {
  const base = id.split("/").pop() ?? id;
  return base.replace(/\.md$/i, "");
}

/**
 * The titles a tab is named after, one per Pane in their order. `title`
 * names a view: a document's title, a whole-pane view's name; a document it
 * does not know goes by its file name.
 */
export function tabTitles(tab: PanesState, title: (v: View) => string | undefined): string[] {
  return tab.panes.map((p) => title(p.view) ?? (p.view.kind === "doc" ? fileName(p.view.id) : p.view.kind));
}

/** A tab's whole name, as a screen reader hears it: "David on the Run | Map". */
export function tabLabel(titles: string[]): string {
  return titles.join(" | ");
}
