// Reading a Dashboard card's saved `choices` (Map cards, spec #627; Timeline
// cards, spec #628), whatever a newer app or a hand edit left in the cards
// file: what is not of the expected shape is left out, never an error.
import type { Period } from "./period";

/** The strings of a list; nothing when it is no list. */
export const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** A year, or null when it is no finite number. */
export const year = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** A Period with at least one year; null for anything else. */
export function periodOf(v: unknown): Period | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const p = v as Record<string, unknown>;
  const period = { from: year(p.from), to: year(p.to) };
  return period.from != null || period.to != null ? period : null;
}
