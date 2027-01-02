// The Dashboards line on a Source's or a Subject's page (spec #634): every
// Dashboard with a card about the page (a List card's Source or Subject, a
// Document card's page), by title, each opening it. The engine answers which
// (`api.dashboardsAbout`); cards hold ids, so a rename of the page or of a
// Dashboard changes nothing here. With none, the line still stands and says
// so; `action` (New Dashboard, #638) closes the line in either case. With
// many, the list scrolls within a few rows rather than push the page down.
import type { ReactNode } from "react";
import { LayoutDashboard } from "lucide-react";
import { api, type DocSummary } from "@/lib/api";
import { useStore } from "@/lib/store";
import { focusOpenedTitle } from "@/components/KnownPlaceNotice";
import { useQuery } from "@/lib/useQuery";
import { useT } from "@/i18n";

export function DashboardsLine({ page, action }: { page: string; action?: ReactNode }) {
  const s = useStore();
  const t = useT();
  // A Dashboard made, renamed or deleted, or its cards changed, is a change
  // of a `dashboard` page; a rename of this page keeps its id.
  const { data } = useQuery<DocSummary[]>({
    key: [page],
    deps: { types: ["dashboard"] },
    fetch: () => api.dashboardsAbout(page),
  });
  const dashboards = data ?? [];
  const labelId = `hub-dashboards-label-${page}`;
  // Opened in this Pane, the line goes with the page: the focus goes to the
  // Dashboard's title rather than to `<body>`. A wheel click opens it in a
  // new tab behind, and the focus stays.
  const open = (d: DocSummary) =>
    s.clicks((where) => {
      s.openDoc(d.id, where);
      if (where === "here") focusOpenedTitle(d.title, "[data-testid=dashboard-page]");
    });
  return (
    <section
      data-testid="hub-dashboards"
      aria-labelledby={labelId}
      className="mt-4 flex min-w-0 flex-wrap items-start gap-x-2 gap-y-1 text-sm"
    >
      <h2 id={labelId} className="shrink-0 py-1 text-muted-foreground" aria-label={t.dashboard.about_label}>
        {t.dashboard.about_title}
      </h2>
      {data && dashboards.length === 0 && (
        <p data-testid="hub-dashboards-none" className="min-w-0 py-1 text-muted-foreground">
          {t.dashboard.about_none}
        </p>
      )}
      {dashboards.length > 0 && (
        <ul
          data-testid="hub-dashboards-list"
          aria-labelledby={labelId}
          className="thin-scroll flex max-h-[5rem] min-w-0 flex-1 basis-48 flex-wrap gap-1 overflow-y-auto p-[3px]"
        >
          {dashboards.map((d) => (
            <li key={d.id} className="min-w-0 max-w-full">
              <button
                type="button"
                data-testid="hub-dashboard"
                className="flex min-h-7 max-w-full items-center gap-1.5 rounded-md border px-2 py-0.5 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50"
                {...open(d)}
              >
                <LayoutDashboard aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 truncate">{d.title}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {action}
    </section>
  );
}
