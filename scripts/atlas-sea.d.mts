// Types for scripts/atlas-sea.mjs, imported by scripts/atlas.mjs and its unit test.
type Ring = [number, number][];
export function windingOf(ring: Ring): number;
export function unkink(ring: Ring): Ring;
export function inside(p: [number, number], ring: Ring): boolean;
export function landForSea(land: Ring[]): { holes: Ring[]; islands: Ring[] };
export function lakesWithIslands(lakes: Ring[], land: Ring[]): Ring[][];
