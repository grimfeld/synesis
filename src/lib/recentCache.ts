// A cache of the latest few reads by key, shared by every caller of a key
// while it is kept: the Map's decoded height tiles (`maplibre.ts`), which two
// sources and their neighbours read alike.

/**
 * `load` behind a cache of the `kept` keys read most recently. A read that
 * fails, or finds nothing, comes back as null and is not kept, so the next
 * call reads again: a passing failure must not leave a tile flat for good.
 */
export function recentCache<V>(kept: number, load: (key: string) => Promise<V | null>): (key: string) => Promise<V | null> {
  const got = new Map<string, Promise<V | null>>();
  return (key) => {
    let p = got.get(key);
    if (p) {
      // Most recently used goes last.
      got.delete(key);
      got.set(key, p);
      return p;
    }
    const read = load(key).catch(() => null);
    got.set(key, read);
    void read.then((v) => {
      if (v === null && got.get(key) === read) got.delete(key);
    });
    p = read;
    while (got.size > kept) got.delete(got.keys().next().value!);
    return p;
  };
}
