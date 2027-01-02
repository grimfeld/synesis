// Opening a Dashboard from a button that goes with the page it is on (the
// Dashboards list, a page's Dashboards line, New Dashboard): opened in this
// Pane, the focus goes to the Dashboard's title rather than to `<body>`
// (CLAUDE.md, Keyboard focus). The title is found by the Dashboard's id, so
// one of the same name open in the other Pane never takes it. Opened in the
// other Pane or in a new tab behind, the focus stays.
import type { OpenIn } from "./panes";
import type { useStore } from "./store";
import { focusOpenedTitle } from "@/components/KnownPlaceNotice";

/** Opens the Dashboard `id` in `where`; here, with the focus on its title. */
export function openDashboard(s: Pick<ReturnType<typeof useStore>, "openDoc">, id: string, where: OpenIn = "here") {
  s.openDoc(id, where);
  if (where === "here") focusOpenedTitle(null, `[data-testid=dashboard-page][data-id="${CSS.escape(id)}"]`);
}
