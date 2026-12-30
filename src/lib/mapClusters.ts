// Clusters on the Map (PLAN §48, CONTEXT.md: Cluster): pins that would
// overlap at the current zoom are drawn as one, named after its most-mentioned
// Place with the count of the others ("Jerusalem +3"). As on the Timeline
// (`placeMarks` in `timeline.ts`), the nearest marks join, and zooming or
// opening the Cluster reveals them.
//
// Pure: the layout depends on the zoom alone (Web Mercator scales the world
// evenly, so panning never regroups), and on nothing in the page.
import { PIN_SIZE, worldPoint, type LatLon, type Point } from "./map";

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
 * Where a click on a Cluster zooms: the zoom at which no two of its pins
 * overlap, or null when some still would at `maxZoom`, the closest the Map
 * goes, and the Cluster lists them instead.
 */
export function separateZoom(pins: ClusterPin[], maxZoom: number): number | null {
  const at = pins.map((p) => worldPoint(p.at, 0));
  let closest = Infinity;
  for (let i = 0; i < at.length; i++)
    for (let j = i + 1; j < at.length; j++) closest = Math.min(closest, distance(at[i], at[j]));
  if (!Number.isFinite(closest) || closest === 0) return null;
  // A little past the zoom where the closest two touch, so they stand clear.
  const zoom = Math.log2(CLUSTER_PX / closest) + 0.05;
  return zoom <= maxZoom ? zoom : null;
}
