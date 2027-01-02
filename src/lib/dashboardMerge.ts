// A Dashboard's cards when the file, read again, changed both here and there
// (spec #615): a card another Device added, changed or removed since the last
// read must not be lost to a change made here meanwhile, nor that change to
// it. Card by card, by id; pure, so the rules are unit-tested.

/** Whether two cards hold the same keys and values. */
const equal = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * The cards once `disk` (the file as read now) and `local` (the cards here)
 * are merged, both changed since `base` (the file as last read or written).
 * A card changed or added here is kept as it is here; a card removed here
 * stays removed. Every other card is as `disk` has it: added, changed or
 * removed there. In `disk`'s order, then the cards added here in theirs.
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
    out.push(changedHere(l) ? l : d);
    kept.add(d.id);
  }
  // Added here, or removed there after it was changed here.
  for (const l of local) if (!kept.has(l.id) && changedHere(l)) out.push(l);
  return out;
}
