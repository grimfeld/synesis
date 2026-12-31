// Measuring on the Map (spec #562): from a Place's card, Measure from here
// draws a straight line to the next pin or point chosen and says how far it
// is and how much higher or lower. A straight line over the Earth (the great
// circle), never a road or a walk, which would be a guess. Kept pure so it is
// tested once (`test:unit`); `useMapMeasure` reads the heights and draws.
import { heightLine } from "./mapCard";
import { distanceKm, inUnit, type DistanceUnit } from "./mapFollow";
import type { LatLon } from "./map";

/** How much higher or lower the second point stands than the first. */
export interface MeasureHeight {
  way: "higher" | "lower" | "level";
  /** Whole metres, rounded as the card rounds a height; 0 when level. */
  metres: number;
}

/** What the measure says: how far, in the unit chosen, and the height. */
export interface MeasureResult {
  km: number;
  /** The distance in `unit`: to a tenth under 10, else whole. */
  amount: number;
  unit: DistanceUnit;
  /** Null when the height of either point is not known. */
  height: MeasureHeight | null;
}

/**
 * The straight-line distance from `from` to `to` and the difference in
 * height between them; `heights` are theirs in metres, null where not known.
 */
export function measureBetween(
  from: LatLon,
  to: LatLon,
  heights: [number | null, number | null],
  unit: DistanceUnit,
): MeasureResult {
  const km = distanceKm(from, to);
  const n = inUnit(km, unit);
  const amount = n < 10 ? Math.round(n * 10) / 10 : Math.round(n);
  const [a, b] = heights;
  let height: MeasureHeight | null = null;
  if (a != null && b != null) {
    const diff = Math.round(b - a);
    // Rounded as the card rounds a height: to ten metres, to the metre on low ground.
    const metres = heightLine(diff)?.metres ?? 0;
    height = { way: metres === 0 ? "level" : diff > 0 ? "higher" : "lower", metres };
  }
  return { km, amount, unit, height };
}
