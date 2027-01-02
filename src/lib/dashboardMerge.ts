// A Dashboard's cards when the file, read again, changed both here and there
// (spec #615): a card another Device added, changed or removed since the last
// read must not be lost to a change made here meanwhile, nor that change to
// it. Card by card, by id, and key by key within a card changed on both
// sides; pure, so the rules are unit-tested.

/** Whether two cards hold the same keys and values. */
const equal = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

type Keyed = Record<string, unknown>;

const isObject = (v: unknown): v is Keyed => typeof v === "object" && v !== null && !Array.isArray(v);

const PLACE = new Set(["x", "y", "w", "h"]);

/** Whether `c` differs from `was` in more than its place in the grid. */
function contentChanged(was: Keyed, c: Keyed): boolean {
  return [...Object.keys(was), ...Object.keys(c)].some((k) => !PLACE.has(k) && !equal(was[k], c[k]));
}

/**
 * One card changed both here and there: each key changed here (from `base`)
 * as it is here, every other key as `disk` has it. `choices`, or any value
 * that is an object on every side, is merged the same way one level down.
 */
function mergeKeys(base: Keyed, local: Keyed, disk: Keyed, nested = false): Keyed {
  const out: Keyed = {};
  for (const k of new Set([...Object.keys(disk), ...Object.keys(local), ...Object.keys(base)])) {
    const was = base[k];
    const here = local[k];
    let v: unknown;
    if (equal(was, here)) v = disk[k];
    else if (!nested && isObject(was) && isObject(here) && isObject(disk[k])) v = mergeKeys(was, here, disk[k] as Keyed, true);
    else v = here;
    // A key removed on the side it comes from stays removed.
    if (v !== undefined || (equal(was, here) ? k in disk : k in local)) out[k] = v;
  }
  return out;
}

/**
 * The cards once `disk` (the file as read now) and `local` (the cards here)
 * are merged, both changed since `base` (the file as last read or written).
 * A card added here is kept; a card removed here stays removed; a card
 * changed here and removed there is kept as it is here, unless it was only
 * moved or resized (or pushed aside): it stays removed, as in the sync
 * (`sync/cards.rs`). A card changed here
 * and still in `disk` takes the keys changed here from here and the rest
 * from `disk` (`mergeKeys`), so a card only pushed aside here keeps a title
 * changed there, and here wins a key changed on both sides. Every other card
 * is as `disk` has it: added, changed or removed there. In `disk`'s order,
 * then the cards added here in theirs.
 */
export function mergeCards<C extends { id: string }>(base: readonly C[], local: readonly C[], disk: readonly C[]): C[] {
  const was = new Map(base.map((c) => [c.id, c]));
  const here = new Map(local.map((c) => [c.id, c]));
  const changedHere = (c: C) => !equal(was.get(c.id), c);
  const out: C[] = [];
  const kept = new Set<string>();
  for (const d of disk) {
    const l = here.get(d.id);
    if (!l) {
      // Removed here, or added there since.
      if (!was.has(d.id)) {
        out.push(d);
        kept.add(d.id);
      }
      continue;
    }
    const w = was.get(d.id);
    out.push(!changedHere(l) ? d : w ? (mergeKeys(w as Keyed, l as Keyed, d as Keyed) as unknown as C) : l);
    kept.add(d.id);
  }
  // Added here, or removed there after its content was changed here.
  for (const l of local) {
    const w = was.get(l.id);
    if (!kept.has(l.id) && (!w || contentChanged(w as Keyed, l as Keyed))) out.push(l);
  }
  return out;
}

/**
 * The cards file's own keys, beside its cards (the pinned card, spec #636),
 * when both sides changed since `base`: each key changed here as it is here,
 * every other as `disk` has it (`mergeKeys`). The cards are merged apart
 * (`mergeCards`).
 */
export function mergeTop(base: Keyed, local: Keyed, disk: Keyed): Keyed {
  return mergeKeys(base, local, disk);
}
