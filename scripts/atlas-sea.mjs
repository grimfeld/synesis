// The atlas's land made ready for the Map's sea (scripts/atlas.mjs, #427):
// computed once, when the atlas is built, so the app only wraps what
// `public/atlas/atlas.json` holds (`src/lib/atlasStyle.ts`).
//
// The Map draws the sea over the relief as the world with the land cut out.
// A hole MapLibre cuts must neither cross itself nor another hole, nor lie in
// one, or the sea tears; Natural Earth's simplified coasts have a few such
// kinks and overlaps. So each land ring is undone of its kinks (`unkink`) and
// sorted (`landForSea`): the rings that can be holes first, then the rest,
// islands, drawn over the sea instead.

/** Twice a ring's signed area, positive when it runs counter-clockwise. */
export function windingOf(ring) {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const [p, q] = [ring[i], ring[(i + 1) % ring.length]];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a;
}

/** Where segment a–b crosses c–d, strictly inside both; null if it does not. */
function crossing(a, b, c, d) {
  const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
  if (den === 0) return null;
  const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den;
  const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
  if (t <= 0 || t >= 1 || u <= 0 || u >= 1) return null;
  return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
}

/** A ring's west, south, east and north. */
function boxOf(r) {
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of r) [w, s, e, n] = [Math.min(w, x), Math.min(s, y), Math.max(e, x), Math.max(n, y)];
  return [w, s, e, n];
}

/** Whether box `b` lies within box `a`. */
const boxIn = (b, a) => b[0] >= a[0] && b[2] <= a[2] && b[1] >= a[1] && b[3] <= a[3];

/** Segments bucketed in square cells of `size` degrees, so crossings are only sought nearby. */
class SegmentGrid {
  constructor(size) {
    this.size = size;
    this.cells = new Map();
  }
  *keys(a, b) {
    const c = (v) => Math.floor(v / this.size);
    for (let x = c(Math.min(a[0], b[0])); x <= c(Math.max(a[0], b[0])); x++)
      for (let y = c(Math.min(a[1], b[1])); y <= c(Math.max(a[1], b[1])); y++) yield (x + 4096) * 8192 + (y + 4096);
  }
  add(a, b, tag) {
    for (const k of this.keys(a, b)) {
      const list = this.cells.get(k);
      if (list) list.push([a, b, tag]);
      else this.cells.set(k, [[a, b, tag]]);
    }
  }
  /** Each crossing of a–b with a segment in the grid, with that segment's tag. */
  *crossings(a, b) {
    for (const k of this.keys(a, b))
      for (const [c, d, tag] of this.cells.get(k) ?? []) {
        const at = crossing(a, b, c, d);
        if (at) yield [tag, at];
      }
  }
}

/** A cell size for a ring's grid: a few of its average segments long. */
function cellFor(r) {
  let len = 0;
  for (let i = 0; i + 1 < r.length; i++) len += Math.abs(r[i + 1][0] - r[i][0]) + Math.abs(r[i + 1][1] - r[i][1]);
  return Math.max(1e-6, (len / Math.max(1, r.length - 1)) * 4);
}

/** Every pair of a closed ring's segments that cross, the first segment first. */
function kinksOf(r) {
  const n = r.length - 1;
  const grid = new SegmentGrid(cellFor(r));
  const found = new Map();
  for (let j = 0; j < n; j++) {
    for (const [i, at] of grid.crossings(r[j], r[j + 1]))
      // Neighbours share a corner, and so do the last and the first.
      if (j - i >= 2 && !(i === 0 && j === n - 1)) found.set(`${i}/${j}`, { i, j, at });
    grid.add(r[j], r[j + 1], j);
  }
  return [...found.values()];
}

/**
 * A closed ring with its self-crossings undone: each crossing cuts off a
 * loop, and the smaller side goes. A fill draws a kinked ring, but as a hole
 * in the sea it would tear it.
 */
export function unkink(ring) {
  let r = ring;
  for (let round = 0; round < 50; round++) {
    const kinks = kinksOf(r).sort((p, q) => p.j - p.i - (q.j - q.i));
    if (!kinks.length) return r;
    const whole = Math.abs(windingOf(r));
    // Cut the small loops this round; ones that overlap a cut wait for the next.
    const cut = new Uint8Array(r.length);
    const cuts = [];
    let flip = null;
    for (const k of kinks) {
      let free = true;
      for (let x = k.i; x <= k.j + 1 && free; x++) free = !cut[x];
      if (!free) continue;
      const loop = [k.at, ...r.slice(k.i + 1, k.j + 1), k.at];
      if (Math.abs(windingOf(loop)) > whole / 2) {
        // The loop is the bigger side: keep only it.
        if (!cuts.length) flip = loop;
        break;
      }
      for (let x = k.i; x <= k.j + 1; x++) cut[x] = 1;
      cuts.push(k);
    }
    if (flip) {
      r = flip;
      continue;
    }
    cuts.sort((p, q) => p.i - q.i);
    const next = [];
    let from = 0;
    for (const k of cuts) {
      next.push(...r.slice(from, k.i + 1), k.at);
      from = k.j + 1;
    }
    next.push(...r.slice(from));
    r = next;
  }
  return r;
}

/** Whether a point lies inside a ring. */
export function inside(p, r) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if (r[i][1] > p[1] !== r[j][1] > p[1] && p[0] < ((r[j][0] - r[i][0]) * (p[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0])
      c = !c;
  return c;
}

/** A ring running clockwise, as MapLibre wants a hole. */
const clockwise = (r) => (windingOf(r) > 0 ? [...r].reverse() : r);

/**
 * The land split for the sea drawn over the relief, every ring unkinked and
 * running clockwise: `holes`, rings that neither cross nor hold one another,
 * which the sea leaves open; and `islands`, land that overlaps them (an islet
 * whose simplified coast crosses the mainland's, an island of the Caspian),
 * drawn on top instead. Each in order of size, the biggest first.
 */
export function landForSea(land) {
  const rings = land
    .map(unkink)
    .filter((r) => r.length >= 4)
    .map((r) => ({ r: clockwise(r), box: boxOf(r), area: Math.abs(windingOf(r)) }))
    .sort((p, q) => q.area - p.area);
  const holes = [];
  const islands = [];
  const grid = new SegmentGrid(0.5);
  for (const ring of rings) {
    const { r, box } = ring;
    let clear = true;
    for (let i = 0; clear && i + 1 < r.length; i++) for (const _ of grid.crossings(r[i], r[i + 1])) { clear = false; break; }
    // Bigger rings come first, so only they can hold this one.
    if (clear) clear = !holes.some((h) => boxIn(box, h.box) && inside(r[0], h.r));
    if (!clear) {
      islands.push(r);
      continue;
    }
    for (let i = 0; i + 1 < r.length; i++) grid.add(r[i], r[i + 1], holes.length);
    holes.push({ r, box });
  }
  return { holes: holes.map((h) => h.r), islands };
}

/**
 * Lakes as polygons, each its shore running counter-clockwise and, as
 * clockwise holes, the land rings wholly inside it (an island of the
 * Caspian), so the lake's water leaves them open.
 */
export function lakesWithIslands(lakes, land) {
  const boxes = land.map(boxOf);
  return lakes.map((lake) => {
    const shore = windingOf(lake) < 0 ? [...lake].reverse() : lake;
    const box = boxOf(shore);
    const islands = land.filter((r, i) => boxIn(boxes[i], box) && r.every((p) => inside(p, shore))).map(clockwise);
    return [shore, ...islands];
  });
}
