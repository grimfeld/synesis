// New Dashboard from a Source's or a Subject's page (spec #634, ticket #638):
// a Dashboard named after the page, holding a single List card of the page's
// Notes and Clippings, and nothing else. Its name is the page's own, so a
// second one gets its file named by the engine as two pages with one name
// already are (`Vault::unique_path`).
import { api, type Dashboard, type DocSummary, type DocType } from "./api";
import { NEW_CARD_SIZE, newCardId } from "./dashboardGrid";
import { LIST_SUBJECT_TYPES } from "./listCard";
import type { useStore } from "./store";
import { focusOpenedTitle } from "@/components/KnownPlaceNotice";

/** Whether a page of this type offers New Dashboard: a Source, or a List card's Subject. */
export const offersNewDashboard = (type: DocType): boolean => type === "source" || LIST_SUBJECT_TYPES.includes(type);

/**
 * Whether a page of this type has a Dashboards line: a Source or any Subject,
 * a Book, Chapter or Verse too. Those take no List card, so they offer no New
 * Dashboard, but a Document card can be set to their page.
 */
export const listsDashboards = (type: DocType): boolean =>
  offersNewDashboard(type) || type === "book" || type === "chapter" || type === "verse";

/** The cards file of the new Dashboard `dashboard` about `page`: one List card, at the grid's top left. */
export function cardsAbout(page: Pick<DocSummary, "id" | "title" | "type">, dashboard: string): Dashboard {
  const chosen =
    page.type === "source" ? { source: page.id, sourceTitle: page.title } : { subject: page.id, subjectTitle: page.title };
  return {
    page: dashboard,
    cards: [
      {
        id: newCardId([]),
        kind: "list",
        title: "",
        x: 0,
        y: 0,
        ...NEW_CARD_SIZE,
        choices: { ...chosen, kinds: ["note", "clipping"] },
      },
    ],
  };
}

/**
 * Makes the Dashboard about `page`, then opens it here, the focus on its
 * title. Its card is written before the Dashboard is announced, so a page's
 * Dashboards line that refetches finds it about the page.
 */
export async function newDashboardAbout(
  s: Pick<ReturnType<typeof useStore>, "createDoc" | "announceChanged" | "openDoc">,
  page: Pick<DocSummary, "id" | "title" | "type">,
): Promise<void> {
  const d = await s.createDoc("dashboard", page.title, undefined, undefined, false);
  const id = d.summary.id;
  await api.saveDashboard(id, cardsAbout(page, id));
  await s.announceChanged([id]);
  s.openDoc(id);
  focusOpenedTitle(d.summary.title, "[data-testid=dashboard-page]");
}
