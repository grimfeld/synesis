// Measuring on the Map (spec #562): from a Place's card, Measure from here
// draws a straight line to the next pin or point chosen and says how far it
// is and how much higher or lower. A straight line over the Earth (the great
// circle), never a road or a walk, which would be a guess. Kept pure so it is
// tested once (`test:unit`); `useMapMeasure` reads the heights and draws.
import { distanceKm, heightDifference, inUnit, type DistanceUnit, type HeightDifference } from "./mapFollow";
import type { LatLon } from "./map";

/** What the measure says: how far, in the unit chosen, and the height. */
export interface MeasureResult {
  /** The distance in `unit`: to a tenth under 10, else whole. */
  amount: number;
  unit: DistanceUnit;
  /** Null when the height of either point is not known. */
  /** How much higher or lower the second point stands than the first. */
  height: HeightDifference | null;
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
  const n = inUnit(distanceKm(from, to), unit);
  const amount = n < 10 ? Math.round(n * 10) / 10 : Math.round(n);
  const [a, b] = heights;
  return { amount, unit, height: heightDifference(a != null && b != null ? b - a : null) };
}
