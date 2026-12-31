// Clusters on the Map (PLAN §48, CONTEXT.md: Cluster): pins that would
// overlap at the current zoom are drawn as one, named after its most-mentioned
// Place with the count of the others ("Jerusalem +3"). As on the Timeline
// (`placeMarks` in `timeline.ts`), the nearest marks join, and zooming or
// opening the Cluster reveals them.
//
// Pure: the layout depends on the zoom alone (Web Mercator scales the world
// evenly, so panning never regroups), and on nothing in the page.
import { MAX_SEGMENTS, PIN_SIZE, worldPoint, type LatLon, type PinPaint, type Point } from "./map";

/** One pin, as grouping sees it. */
export interface ClusterPin {
  id: string;
  title: string;
  at: LatLon;
  /** How many documents mention the Place: the most-mentioned leads a Cluster. */
  weight: number;
  /**
   * Never joins a Cluster: a drawn Journey's Stop, the Place whose card is
   * open, a region's name (which hides on collision instead).
   */
  apart?: boolean;
}

/** One mark on the Map: a pin alone, or a Cluster of several. */
export interface Cluster {
  /** The pin's own id when alone, else `cluster:` and its lead's id. */
  key: string;
  /** Where it is drawn: at its lead, the Place it is named after. */
  at: LatLon;
  /** The pins it stands for, the lead first, then in order of mentions. */
  members: ClusterPin[];
}

/** Pins whose centres are closer than this overlap: a pin's diameter. */
export const CLUSTER_PX = PIN_SIZE;

/** Most-mentioned first, then by title and id, so the answer never depends on order. */
function byRank(a: ClusterPin, b: ClusterPin): number {
  return b.weight - a.weight || a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * The marks to draw at `zoom`. Taken most-mentioned first, each pin joins the
 * nearest Cluster whose lead it would overlap, else leads one of its own; so
 * no two leads overlap, and the most-mentioned Place names its Cluster. A pin
 * kept `apart` stands alone. In order of their leads.
 */
export function clustersAt(pins: ClusterPin[], zoom: number): Cluster[] {
  const groups: { lead: ClusterPin; p: Point; members: ClusterPin[] }[] = [];
  // Leads by grid cell a pin wide: only the nine cells around a pin can hold one it overlaps.
  const grid = new Map<string, number[]>();
  const cell = (n: number) => Math.floor(n / CLUSTER_PX);
  for (const pin of [...pins].sort(byRank)) {
    const p = worldPoint(pin.at, zoom);
    if (!pin.apart) {
      let best = -1;
      let near = CLUSTER_PX;
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++)
          for (const g of grid.get(`${cell(p.x) + dx}:${cell(p.y) + dy}`) ?? []) {
            const d = distance(p, groups[g].p);
            if (d < near) {
              near = d;
              best = g;
            }
          }
      if (best >= 0) {
        groups[best].members.push(pin);
        continue;
      }
      const at = `${cell(p.x)}:${cell(p.y)}`;
      grid.set(at, [...(grid.get(at) ?? []), groups.length]);
    }
    groups.push({ lead: pin, p, members: [pin] });
  }
  return groups.map((g) => ({
    key: g.members.length === 1 ? g.lead.id : `cluster:${g.lead.id}`,
    at: g.lead.at,
    members: g.members,
  }));
}

/**
 * Where a click on a Cluster laid out at `from` zooms: where no two of its
 * pins that can part still overlap, no closer than `maxZoom`, the closest the
 * Map goes. Null when the Map is there already, or when no zoom up to it
 * splits the Cluster (its Places all on one spot, or metres apart): it lists
 * them instead. Pins on one spot (Zion on Jerusalem) never part, so they keep
 * the others from neither the zoom nor the list: at the zoom, the Cluster that
 * is left lists them.
 */
export function clusterZoom(pins: ClusterPin[], from: number, maxZoom: number): number | null {
  if (from >= maxZoom || pins.length < 2) return null;
  // Taken most-mentioned first, every pin joins its lead's Cluster while the
  // lead overlaps them all: the Cluster splits once the farthest stands clear,
  // and stays split closer in, since the world scales evenly.
  if (clustersAt(pins, maxZoom).length < 2) return null;
  const at = pins.map((p) => worldPoint(p.at, 0));
  let closest = Infinity;
  for (let i = 0; i < at.length; i++)
    for (let j = i + 1; j < at.length; j++) {
      const d = distance(at[i], at[j]);
      if (d > 0 && d < closest) closest = d;
    }
  // A little past the zoom where the closest two that can part touch, so they stand clear.
  return Math.min(maxZoom, Math.log2(CLUSTER_PX / closest) + 0.05);
}

/**
 * What a Cluster wears, from its Places' paints in rank order (the lead's
 * first): their colours, each once, split as a pin in two colours is, up to
 * `MAX_SEGMENTS`, then "+". A muted Place adds no colour; a Cluster of muted
 * Places alone is muted (PLAN §48).
 */
export function clusterPaint(paints: PinPaint[]): PinPaint {
  const lit = paints.filter((p) => !p.muted);
  if (lit.length === 0) return paints[0] ?? { tokens: ["--c-place-muted"], more: false, muted: true };
  const tokens = [...new Set(lit.flatMap((p) => p.tokens))];
  return {
    tokens: tokens.slice(0, MAX_SEGMENTS),
    more: tokens.length > MAX_SEGMENTS || lit.some((p) => p.more),
    muted: false,
  };
}

/**
 * The Events a Cluster's one mark stands for, in a Period (PLAN §48): each
 * Event mark of its Places, its lead's first, then in rank order; an Event of
 * two of its Places is there once for each, with its Place.
 */
export function clusterEvents<M extends { place: string }>(members: ClusterPin[], marks: M[]): M[] {
  const rank = new Map(members.map((m, i) => [m.id, i]));
  return marks
    .map((m, i) => ({ m, i, r: rank.get(m.place) }))
    .filter((x): x is { m: M; i: number; r: number } => x.r != null)
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.m);
}
