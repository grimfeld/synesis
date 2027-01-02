// What a Map card draws (spec #627): its filters' match (`dashboardMapMatch`),
// read by the card itself, so it is known whether or not its Map is made. The
// card hands it to the Map, says from it that nothing matches or that a
// Person has no Place that can be drawn, over its still picture and its live
// map alike, and keys its picture on its `signature`: the picture is drawn
// again when what it shows changes (a Place moved or renamed, a mention
// added, a Tag or a Border changed), never for a Note typed in that changes
// none of it.
import { useMemo } from "react";
import { api, type Border, type DatedProperty, type DocSummary, type EventLink, type Journey, type PlaceFact, type PlaceTie, type RegionMember } from "@/lib/api";
import { dashboardMapMatch, type DashboardMapFilters, type DashboardMapMatch } from "@/lib/dashboardMap";
import type { PlaceFacts } from "@/lib/map";
import { useStore } from "@/lib/store";
import { useBorders } from "@/lib/useBorders";
import { useQuery } from "@/lib/useQuery";
import { useTagsByDoc } from "@/lib/useTagsByDoc";

export interface MapCardMatch {
  /** Null until everything it is worked out from is read. */
  match: DashboardMapMatch | null;
  /** What the card draws, as one string: the same while its picture would be the same. */
  signature: string;
}

/** A Border's shape as a number: changes when the Border is drawn again. */
function borderSum(b: Border): number {
  let sum = b.polygons.length + (b.rough ? 0.5 : 0);
  let i = 1;
  for (const piece of b.polygons) for (const ring of piece) for (const [lat, lon] of ring) sum += (lat * 31 + lon * 17) * (i++ % 97);
  return Math.round(sum * 1000) / 1000;
}

export function useMapCardMatch(filters: DashboardMapFilters): MapCardMatch {
  const s = useStore();
  const { data: places } = useQuery<DocSummary[]>({ key: [], deps: { types: ["place"] }, fetch: () => api.places() });
  const { data: rawFacts } = useQuery<PlaceFact[]>({ key: [], deps: { any: true }, fetch: () => api.placeFacts() });
  const { data: journeys } = useQuery<Journey[]>({ key: [], deps: { types: ["journey"] }, fetch: () => api.journeys() });
  const { data: dated } = useQuery<{ rows: DatedProperty[]; links: EventLink[]; ties: PlaceTie[]; members: RegionMember[] }>({
    key: [],
    deps: { any: true },
    fetch: async () => {
      const [rows, links, ties, members] = await Promise.all([api.timeline(), api.eventLinks(), api.placeTies(), api.regions()]);
      return { rows, links, ties, members };
    },
  });
  const { borders, settled } = useBorders();
  const tagsByDoc = useTagsByDoc(filters.tags);

  const match = useMemo(() => {
    if (!places || !rawFacts || !journeys || !dated || !settled) return null;
    const facts: PlaceFacts = { tags: new Map(), books: new Map(), mentions: new Map() };
    for (const r of rawFacts) {
      facts.tags.set(r.doc, r.tags);
      facts.books.set(r.doc, r.books);
      facts.mentions.set(r.doc, r.mentions);
    }
    const located = new Set(places.map((p) => p.id));
    const regions = borders
      .filter((b) => b.status === "ok" && !located.has(b.doc))
      .map((b) => s.docsById.get(b.doc))
      .filter((d): d is DocSummary => !!d);
    return dashboardMapMatch({
      filters,
      places,
      regions,
      journeys,
      facts,
      events: s.docs.filter((d) => d.type === "event"),
      characters: s.docs.filter((d) => d.type === "character"),
      rows: dated.rows,
      eventLinks: dated.links,
      placeTies: dated.ties,
      regionMembers: dated.members,
      tagsByDoc,
    });
  }, [filters, places, rawFacts, journeys, dated, settled, borders, s.docs, s.docsById, tagsByDoc]);

  const signature = useMemo(() => {
    if (!match) return "";
    const fact = new Map((rawFacts ?? []).map((f) => [f.doc, f]));
    const border = new Map(borders.map((b) => [b.doc, b]));
    return JSON.stringify([
      match.places.map((p) => [p.id, p.title, p.lat, p.lon, fact.get(p.id) ?? null, border.has(p.id) ? borderSum(border.get(p.id)!) : null]),
      match.journeys.map((j) => [j.doc.id, j.doc.title, j.stops.map((st) => [st.doc?.id ?? null, st.doc?.lat ?? null, st.doc?.lon ?? null])]),
      match.regions.map((r) => [r.id, r.title, fact.get(r.id) ?? null, border.has(r.id) ? borderSum(border.get(r.id)!) : null]),
      match.events.map((m) => [m.event.id, m.event.title, m.place]),
    ]);
  }, [match, rawFacts, borders]);

  return { match, signature };
}
