// The Dashboards list (spec #614): every Dashboard of the Vault, the last used
// on this Device first, with New Dashboard. With none, it says so and offers
// New Dashboard there. Which was used when is this Device's own
// (`src/lib/dashboards.ts`); opening a Dashboard marks it (`DashboardView`).
import { useEffect, useMemo, useState, type MouseEvent } from "react";
import { LayoutDashboard, Plus } from "lucide-react";
import { DASHBOARD_USED, loadUsed, orderDashboards } from "@/lib/dashboards";
import { useStore } from "@/lib/store";
import type { DocSummary } from "@/lib/api";
import { useT } from "@/i18n";
import { TypeDot } from "@/components/DocLink";
import { focusOpenedTitle } from "@/components/KnownPlaceNotice";
import { ViewHeader } from "@/components/ViewHeader";
import { Button } from "@/components/ui/button";

export function DashboardsView() {
  const s = useStore();
  const t = useT();
  const vault = s.info?.root ?? "";

  // Read again when a Dashboard is opened, in this Pane or the other.
  const [used, setUsed] = useState(() => loadUsed(vault));
  useEffect(() => {
    setUsed(loadUsed(vault));
    const reread = () => setUsed(loadUsed(vault));
    window.addEventListener(DASHBOARD_USED, reread);
    return () => window.removeEventListener(DASHBOARD_USED, reread);
  }, [vault]);

  const dashboards = useMemo(
    () => orderDashboards(s.docs.filter((d) => d.type === "dashboard"), used),
    [s.docs, used],
  );
  // What New Dashboard does as a Command (`create.dashboard`).
  // Closed without making one, the window hands the focus back to the button.
  const newDashboard = (e: MouseEvent<HTMLButtonElement>) =>
    s.setDialog({ kind: "new", type: "dashboard", returnFocus: e.currentTarget });
  // Opened in this Pane, the row goes with the list: the focus goes to the
  // opened page's title rather than to `<body>`.
  // A wheel click opens it in a new tab behind (spec #643): the focus stays.
  const open = (d: DocSummary) =>
    s.clicks((where) => {
      s.openDoc(d.id, where);
      if (where === "here") focusOpenedTitle(d.title, "[data-testid=dashboard-page]");
    });
  const newButton = (
    <Button
      size="sm"
      variant="outline"
      data-testid="dashboards-new"
      className="h-auto min-h-8 justify-start self-start whitespace-normal"
      onClick={newDashboard}
    >
      <Plus />
      <span className="min-w-0">{t.new_type.dashboard}</span>
    </Button>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ViewHeader title={t.views.dashboards} icon={<LayoutDashboard />} tutorials={{ kind: "dashboards" }} />
      <div data-testid="dashboards" className="thin-scroll min-h-0 flex-1 overflow-y-auto p-6">
        <div className="mx-auto flex max-w-2xl min-w-0 flex-col gap-4">
          {dashboards.length === 0 ? (
            <p data-testid="dashboards-empty" className="min-w-0 text-sm break-words text-muted-foreground">
              {t.dashboard.list_empty}
            </p>
          ) : (
            <ul aria-label={t.dashboard.list_label} className="-mx-2 grid min-w-0 gap-0.5">
              {dashboards.map((d) => (
                <li key={d.id} className="min-w-0">
                  <button
                    type="button"
                    data-testid="dashboards-row"
                    data-id={d.id}
                    {...open(d)}
                    className="flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  >
                    <TypeDot type="dashboard" className="shrink-0" />
                    <span className="min-w-0 flex-1 break-words">{d.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {newButton}
        </div>
      </div>
    </div>
  );
}
