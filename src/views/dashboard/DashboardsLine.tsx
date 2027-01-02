// The Dashboards line on a Source's or a Subject's page (spec #634): every
// Dashboard with a card about the page (a List card's Source or Subject, a
// Document card's page), by title, each opening it. The engine answers which
// (`api.dashboardsAbout`); cards hold ids, so a rename of the page or of a
// Dashboard changes nothing here. New Dashboard (#638) closes the line where
// the page offers it (`offersNewDashboard`), alone when there is none. A
// Book's, Chapter's or Verse's page offers none: the line shows there only
// when it lists a Dashboard. With many, the list scrolls within a few rows
// rather than push the page down.
import { useId } from "react";
import { LayoutDashboard, Plus } from "lucide-react";
import { api, type DocSummary } from "@/lib/api";
import { runNewDashboard } from "@/lib/newDashboard";
import { useStore } from "@/lib/store";
import { useOnce } from "@/lib/useOnce";
import { openDashboard } from "@/lib/openDashboard";
import { useQuery } from "@/lib/useQuery";
import { useT } from "@/i18n";

export function DashboardsLine({ page, offersNew }: { page: string; offersNew: boolean }) {
  const s = useStore();
  const t = useT();
  // A second press while the first is still making its Dashboard does
  // nothing, rather than make a second one. The button stays enabled, so the
  // focus never drops to `<body>`.
  const { once } = useOnce();
  // A Dashboard made, renamed or deleted, or its cards changed, is a change
  // of a `dashboard` page; a rename of this page keeps its id.
  const { data } = useQuery<DocSummary[]>({
    key: [page],
    deps: { types: ["dashboard"] },
    fetch: () => api.dashboardsAbout(page),
  });
  const dashboards = data ?? [];
  // Two Panes on one page show two lines: each heading has its own id.
  const labelId = useId();
  // Opened in this Pane, the line goes with the page (`openDashboard`). A
  // wheel click opens it in a new tab behind, and the focus stays.
  const open = (d: DocSummary) => s.clicks((where) => openDashboard(s, d.id, where));
  if (!offersNew && dashboards.length === 0) return null;
  return (
    <section
      data-testid="hub-dashboards"
      aria-labelledby={labelId}
      className="mt-4 flex min-w-0 flex-wrap items-start gap-x-2 gap-y-1 text-sm"
    >
      <h2 id={labelId} className="shrink-0 py-1 text-muted-foreground" aria-label={t.dashboard.about_label}>
        {t.dashboard.about_title}
      </h2>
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
                title={d.title}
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
      {offersNew && (
        <button
          type="button"
          data-testid="hub-dashboard-new"
          className="m-[3px] flex min-h-7 min-w-0 max-w-full items-center gap-1.5 whitespace-normal rounded-md px-2 py-0.5 text-left text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
          onClick={() => {
            const doc = s.docsById.get(page);
            if (doc) void once(() => runNewDashboard(s, doc));
          }}
        >
          <Plus aria-hidden className="size-3.5 shrink-0" />
          <span className="min-w-0">{t.new_type.dashboard}</span>
        </button>
      )}
    </section>
  );
}
