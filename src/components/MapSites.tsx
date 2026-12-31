// A Place's other possible sites on the Map (ADR 0033, #417): while its card
// is open, the sites its page lists outside Show more (`mapSites`) show as
// small hollow marks with their names, in a layer of their own, so no Cluster,
// filter or legend kind ever counts them. A click names one on the card and
// offers the Place's page, where the main site is chosen: nothing is written
// from the Map. The Map never moves to them; the card says how many are off
// screen.
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { FileText } from "lucide-react";
import { api, type PlaceSite } from "@/lib/api";
import { splitFrontmatter } from "@/lib/frontmatter";
import { onScreen } from "@/lib/map";
import type { MlMap } from "@/lib/maplibre";
import type { MarkerLayer, MarkerSpec } from "@/lib/mapMarkers";
import { viewMarkOf, viewportOf } from "@/lib/mapOverlay";
import { mapSites } from "@/lib/placeSites";
import { useQuery } from "@/lib/useQuery";
import { esc } from "@/lib/utils";
import { useFormat, useT } from "@/i18n";
import { Button } from "@/components/ui/button";

/** The site a mark stands for, named as the page names it. */
export interface PickedSite {
  name: string;
  /** Chosen from the keyboard: the card's Open page takes the focus. */
  focus: boolean;
}

/**
 * Draw the other possible sites of the Place whose card is open (`place`,
 * null when none is) on `layer`, and take them away once it closes. Returns
 * how many of them are off screen, the one last clicked, if any, and, once its
 * sites are counted, `<place id> <zoom> <center>` of the view they were counted for.
 */
export function useMapSites({
  map,
  layer,
  ready,
  place,
}: {
  map: RefObject<MlMap | null>;
  layer: RefObject<MarkerLayer | null>;
  ready: boolean;
  place: { id: string; title: string } | null;
}): { away: number; picked: PickedSite | null; counted: string | null } {
  const t = useT();
  const id = place?.id ?? null;
  // Read from its file as its page reads it, so the Map draws what the page lists.
  const { data } = useQuery<{ id: string; sites: PlaceSite[] }>({
    key: [id],
    deps: id ? { ids: [id] } : { none: true },
    enabled: !!id,
    quiet: true,
    fetch: async () => {
      const doc = await api.getDocument(id!);
      return { id: id!, sites: mapSites(await api.placeSites(splitFrontmatter(doc.text).fm)) };
    },
  });
  const sites = id && data?.id === id ? data.sites : NONE;
  const [picked, setPicked] = useState<(PickedSite & { place: string }) | null>(null);
  const title = place?.title ?? "";
  // Forgotten once the card closes or shows another Place: reopened, it names none.
  useEffect(() => setPicked(null), [id]);

  useEffect(() => {
    const l = layer.current;
    if (!ready || !l) return;
    const specs: MarkerSpec[] = sites.map((s) => {
      const name = s.name ?? t.sites.position;
      const key = `site:${id}:${name}@${s.lat},${s.lon}`;
      return {
        key,
        at: [s.lat, s.lon],
        className: "map-site-icon",
        html:
          `<div class="map-site" data-testid="map-site" data-place="${esc(id ?? "")}" data-name="${esc(name)}">` +
          `<span class="map-site-ring"></span><span class="map-name">${esc(name)}</span></div>`,
        // Under every Place's pin but a muted one: they are only where it might have been.
        z: 1,
        title: t.map_site_label(name, title),
        onOpen: (by) => id && setPicked({ place: id, name, focus: by === "keyboard" }),
        // Names that collide hide; the marks themselves stay.
        label: { id: key, title: name, weight: 0, pin: true },
      };
    });
    l.set(specs);
  }, [ready, layer, sites, id, title, t]);

  // How many are off screen, again whenever the Map comes to rest, and the
  // view they were counted for: only while a card is open, with sites or none.
  const [counted, setCounted] = useState<{ away: number; sites: PlaceSite[]; at: string }>({ away: 0, sites: NONE, at: "" });
  useEffect(() => {
    const m = map.current;
    if (!ready || !m || !id) return;
    const count = () => {
      const v = viewportOf(m);
      const at = viewMarkOf(m);
      setCounted({ away: sites.filter((s) => !onScreen([s.lat, s.lon], v, 0)).length, sites, at: `${at.zoom} ${at.center}` });
    };
    count();
    m.on("moveend", count);
    m.on("resize", count);
    return () => {
      m.off("moveend", count);
      m.off("resize", count);
    };
  }, [ready, map, sites, id]);

  const loaded = !!id && data?.id === id && counted.sites === sites;
  return {
    away: id && counted.sites === sites ? counted.away : 0,
    picked: picked && picked.place === id ? picked : null,
    counted: loaded ? `${id} ${counted.at}` : null,
  };
}

const NONE: PlaceSite[] = [];

/**
 * The card's lines about the other sites: how many are off screen, and the
 * one clicked, named, with Open page. Nothing when neither applies.
 */
export function MapCardSites({ away, picked, onOpenPage }: { away: number; picked: PickedSite | null; onOpenPage: () => void }) {
  const t = useT();
  const fmt = useFormat();
  const open = useRef<HTMLButtonElement>(null);
  // Open page is described by the sentence naming the site, for whoever lands on it.
  const said = useId();
  // Chosen from the keyboard, the focus goes to what the choice offers.
  useEffect(() => {
    if (picked?.focus) open.current?.focus({ preventScroll: true });
  }, [picked]);
  if (!away && !picked) return null;
  return (
    <>
      {away > 0 && (
        <p data-testid="map-pin-card-sites-away" data-count={away} className="min-w-0 break-words text-muted-foreground">
          {t.map_card_sites_away(away, fmt.number(away))}
        </p>
      )}
      {picked && (
        <div data-testid="map-pin-card-site" data-name={picked.name} className="flex min-w-0 flex-col items-start gap-1">
          <p id={said} className="min-w-0 break-words">
            {t.map_card_site(picked.name)}
          </p>
          <Button
            ref={open}
            size="sm"
            variant="outline"
            data-testid="map-pin-card-site-open"
            aria-describedby={said}
            className="h-auto min-h-8 min-w-0 max-w-full whitespace-normal text-xs"
            onClick={onOpenPage}
          >
            <FileText />
            {t.map_card_open_hub}
          </Button>
        </div>
      )}
    </>
  );
}
