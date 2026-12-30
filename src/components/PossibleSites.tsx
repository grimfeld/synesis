// A Place's possible sites on its page (ADR 0033): where it may have been,
// which site is the main one, and how sure that one is, in words.
import { useId, useState } from "react";
import { MapPin } from "lucide-react";
import type { DocumentPayload, PlaceSite, PlaceSites } from "@/lib/api";
import { formatCoordinates } from "@/lib/coordinates";
import { showsSection } from "@/lib/placeSites";
import { usePlaceSites } from "@/lib/usePlaceSites";
import { useLang, useT } from "@/i18n";
import { PanelTitle } from "@/components/Field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

/**
 * The section is there when the Place is not settled (`showsSection`). The
 * list's long shots are behind Show more, which a settled Place has alone,
 * and which opens the section. Give it the Place's ID as `key`.
 *
 * Test ids: `possible-sites` the section, `possible-site` a row (`data-origin`,
 * `data-main`), `site-certainty` how sure the main one is (`data-level`,
 * `data-by`), `possible-sites-more` Show more.
 */
export function PossibleSites({ doc, fm }: { doc: DocumentPayload; fm: string }) {
  const t = useT();
  const p = usePlaceSites(doc.summary.id, fm);
  const [more, setMore] = useState(false);
  const listId = useId();
  if (!p) return null;
  const hidden = p.sites.some((s) => s.low && !s.main);
  const open = showsSection(p) || (more && hidden);
  if (!open && !hidden) return null;
  const rows = p.sites.filter((s) => more || s.main || !s.low);
  // One wrapper in both states, so Show more keeps the focus when the section
  // opens above it.
  return (
    <div className="min-w-0 space-y-2">
      {open && (
        <section data-testid="possible-sites" className="min-w-0 space-y-2">
          <PanelTitle>{t.sites.title}</PanelTitle>
          <ul id={listId} className="min-w-0 space-y-2">
            {rows.map((s, i) => (
              <SiteRow key={`${s.origin}:${i}`} site={s} certainty={s.main ? p.certainty : null} />
            ))}
          </ul>
        </section>
      )}
      {hidden && (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="h-auto min-h-6 max-w-full text-left whitespace-normal text-muted-foreground"
          data-testid="possible-sites-more"
          aria-expanded={more}
          aria-controls={open ? listId : undefined}
          onClick={() => setMore(!more)}
        >
          {more ? t.sites.show_fewer : t.sites.show_more}
        </Button>
      )}
    </div>
  );
}

function SiteRow({ site, certainty }: { site: PlaceSite; certainty: PlaceSites["certainty"] }) {
  const t = useT();
  const lang = useLang();
  return (
    <li
      data-testid="possible-site"
      data-origin={site.origin}
      data-main={site.main || undefined}
      className="flex min-w-0 items-start gap-2 text-sm"
    >
      <MapPin className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          <span data-testid="possible-site-name" className="min-w-0 break-words">
            {site.name ?? t.sites.position}
          </span>
          {site.main && <Badge data-testid="possible-site-main">{t.sites.main}</Badge>}
          {site.origin === "own" && <Badge variant="outline">{t.sites.own}</Badge>}
          <span className="text-xs text-muted-foreground">{formatCoordinates(site.lat, site.lon, lang)}</span>
        </div>
        {certainty && (
          <p
            data-testid="site-certainty"
            data-level={certainty.level}
            data-by={certainty.by_user ? "user" : "list"}
            className="min-w-0 break-words text-xs text-muted-foreground"
          >
            {(certainty.by_user ? t.sites.by_user : t.sites.by_list)(t.sites.levels[certainty.level])}
          </p>
        )}
      </div>
    </li>
  );
}
