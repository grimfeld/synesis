// A Place's card on the Map (PLAN §45, CONTEXT.md: Map): a click on a pin, or
// on a region's name, opens it without leaving the Map. What it holds is
// worked out here, from what the Vault records and from the bundled heights;
// `MapPinCard` draws it, and the Map decides where.
//
// The app shows what the user recorded and looks up what they ask for, and
// never more: the height is read from the terrain bundled with the app
// (`readHeight`), never written anywhere, and says "about" since the data is
// approximate.
import type { DatedProperty, DocSummary } from "./api";
import type { KindDef } from "./map";

/** A height as the card says it: whole metres, above or below the sea. */
export interface HeightLine {
  metres: number;
  side: "above" | "below";
}

/**
 * How the card says a height read from the bundle (metres, or null where it
 * has none): to the nearest ten metres, or the metre on low ground, where ten
 * would be most of it. Nothing where there is no terrain: past the bundle,
 * and on its sea, which is flat at 0.
 */
export function heightLine(h: number | null): HeightLine | null {
  if (h == null) return null;
  const a = Math.abs(h);
  const metres = a >= 100 ? Math.round(a / 10) * 10 : Math.round(a);
  if (metres === 0) return null;
  return { metres, side: h > 0 ? "above" : "below" };
}

/** One of the Place's own Dates, as written: `start` and "997 BCE". */
export interface CardDate {
  name: string;
  text: string;
}

/** What a Place's card says about it. */
export interface PinCard {
  id: string;
  title: string;
  kind: KindDef | null;
  dates: CardDate[];
  /** Whether a height belongs on it: never on a region, an area rather than a point. */
  height: boolean;
}

export interface PinCardInput {
  doc: DocSummary;
  /** Its kind as the Map draws it (`kindOf`). */
  kind: KindDef | null;
  /** Every Date the Vault holds (`api.timeline()`); the Place's own are kept. */
  rows: DatedProperty[];
}

/** The card of one Place, opened from its pin or its region's name. */
export function pinCard({ doc, kind, rows }: PinCardInput): PinCard {
  const located = doc.lat != null && doc.lon != null;
  return {
    id: doc.id,
    title: doc.title,
    kind,
    dates: rows.filter((r) => r.doc.id === doc.id && r.text).map((r) => ({ name: r.name, text: r.text })),
    height: located && kind?.name !== "region",
  };
}

/** A width and a height, in pixels. */
export interface Size {
  w: number;
  h: number;
}

/** How far the card stands from its pin, and from the Map's edges. */
export const CARD_GAP = 16;
export const CARD_MARGIN = 8;

/**
 * Where a card of `size` stands on a Map of `box` (left and top, in pixels),
 * for its pin at `pin`: centred on it, below it in the Map's top half and
 * above it in the bottom half, so it never covers the pin, and always inside
 * the Map, even once the Map has moved the pin away.
 */
export function cardPlace(pin: { x: number; y: number }, box: Size, size: Size): { left: number; top: number } {
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));
  const top = pin.y < box.h / 2 ? pin.y + CARD_GAP : pin.y - CARD_GAP - size.h;
  return {
    left: clamp(pin.x - size.w / 2, CARD_MARGIN, box.w - size.w - CARD_MARGIN),
    top: clamp(top, CARD_MARGIN, box.h - size.h - CARD_MARGIN),
  };
}
