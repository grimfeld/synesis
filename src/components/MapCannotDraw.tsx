import { MapPin, Route } from "lucide-react";
import type { DocSummary, Journey } from "@/lib/api";
import { useT } from "@/i18n";

/**
 * The Map page where the map cannot be drawn (#424): no working WebGL2. It
 * says why, then lists the Vault's Places and Journeys by title, each opening
 * its Hub, so the Map's contents stay one click away.
 */
export function MapCannotDraw({
  places,
  journeys,
  onOpen,
}: {
  places: DocSummary[];
  journeys: Journey[];
  onOpen: (id: string) => void;
}) {
  const t = useT();
  const byTitle = (a: DocSummary, b: DocSummary) => a.label.localeCompare(b.label);
  const sections = [
    { key: "place", title: t.types_plural.place, icon: <MapPin />, docs: [...places].sort(byTitle) },
    { key: "journey", title: t.types_plural.journey, icon: <Route />, docs: journeys.map((j) => j.doc).sort(byTitle) },
  ];
  return (
    <div data-testid="map-cannot-draw" className="thin-scroll absolute inset-0 overflow-auto bg-background">
      <div className="mx-auto flex min-w-0 max-w-2xl flex-col gap-6 p-4 md:p-8">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="min-w-0 text-base font-semibold">{t.map_cannot_draw}</h2>
          <p data-testid="map-cannot-draw-why" className="min-w-0 text-sm text-muted-foreground">
            {t.map_cannot_draw_why}
          </p>
        </div>
        {sections.map((sec) => (
          <section key={sec.key} data-testid={`map-cannot-draw-${sec.key}s`} className="flex min-w-0 flex-col gap-1">
            <h3 className="flex min-w-0 items-center gap-1.5 text-sm font-medium [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground">
              {sec.icon}
              <span className="min-w-0">{sec.title}</span>
            </h3>
            {sec.docs.length === 0 ? (
              <p data-testid={`map-cannot-draw-${sec.key}s-none`} className="min-w-0 text-sm text-muted-foreground">
                {t.map_cannot_draw_none}
              </p>
            ) : (
              <ul className="flex min-w-0 flex-col">
                {sec.docs.map((d) => (
                  <li key={d.id} className="min-w-0">
                    <button
                      type="button"
                      data-testid={`map-cannot-draw-${sec.key}`}
                      data-id={d.id}
                      className="w-full min-w-0 rounded px-2 py-1 text-left text-sm break-words hover:bg-accent focus-visible:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => onOpen(d.id)}
                    >
                      {d.label}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
