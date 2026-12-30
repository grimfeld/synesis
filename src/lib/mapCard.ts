// A Place's card on the Map (PLAN §45, CONTEXT.md: Map): a click on a pin, or
// on a region's name, opens it without leaving the Map. What it holds is
// worked out here, from what the Vault records and from the bundled heights;
// `MapPinCard` draws it, and the Map decides where.
//
// The app shows what the user recorded and looks up what they ask for, and
// never more: the height is read from the terrain bundled with the app
// (`readHeight`), never written anywhere, and says "about" since the data is
// approximate.
import type { DatedProperty, DocSummary, EventLink, Journey, PlaceFact, PlaceTie, RegionMember } from "./api";
import { eventDateText } from "./events";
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
 * How far apart a pin's Event marks stack, one above the other (`.map-event`
 * in `src/index.css`): a card above its pin leaves this much more room for
 * each, so none of them is under it.
 */
export const EVENT_MARK_STEP = 11;

/**
 * Where a card of `size` stands on a Map of `box` (left and top, in pixels),
 * for its pin at `pin` with `marks` Event marks stacked above it: centred on
 * it, below it in the Map's top half and above it in the bottom half, clear
 * of the whole stack of marks, so it never covers the pin or a mark, and
 * always inside the Map, even once the Map has moved the pin away. Below it
 * too when the marks leave less room above than the card takes and than
 * there is below. `maxHeight` is the room on the pin's side: a long card
 * (Jerusalem's) scrolls rather than cover it.
 */
export function cardPlace(
  pin: { x: number; y: number },
  box: Size,
  size: Size,
  marks = 0,
): { left: number; top: number; maxHeight: number } {
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));
  const above = CARD_GAP + marks * EVENT_MARK_STEP;
  const roomBelow = box.h - CARD_MARGIN - Math.max(pin.y + CARD_GAP, CARD_MARGIN);
  const roomAbove = Math.min(pin.y - above, box.h - CARD_MARGIN) - CARD_MARGIN;
  const below = pin.y < box.h / 2 || (roomAbove < size.h && roomAbove < roomBelow);
  const maxHeight = Math.max(0, below ? roomBelow : roomAbove);
  const h = Math.min(size.h, maxHeight);
  const top = below ? pin.y + CARD_GAP : pin.y - above - h;
  return {
    left: clamp(pin.x - size.w / 2, CARD_MARGIN, box.w - size.w - CARD_MARGIN),
    top: clamp(top, CARD_MARGIN, box.h - h - CARD_MARGIN),
    maxHeight,
  };
}

/**
 * The card's scroll that shows a row (#438, an Event mark's click): `view` is
 * the card's scroll offset and visible height, `row` the row's offset and
 * height in the card's content. Unchanged when the row is in view; else just
 * far enough, and a row taller than the view shows its top.
 */
export function scrollToShow(view: { top: number; height: number }, row: { top: number; height: number }): number {
  if (row.top < view.top || row.height > view.height) return row.top;
  if (row.top + row.height > view.top + view.height) return row.top + row.height - view.height;
  return view.top;
}

// ---- What the card holds (ticket #437) -------------------------------------

/**
 * One way a Character is tied to the card's Place, as the Vault records it:
 * named in their own `places` (lived there), born or died there with the
 * Date as written, or an Event naming both. `at` is the Place inside a
 * region's Border the tie is at, null when it is the card's own Place.
 */
export type TieWay =
  | { kind: "lived"; at: DocSummary | null }
  | { kind: "born" | "died"; date: string | null; at: DocSummary | null }
  | { kind: "event"; event: DocSummary; at: DocSummary | null };

/** A Character on the card, with every way they are tied to it. */
export interface CardCharacter {
  doc: DocSummary;
  ways: TieWay[];
}

/** An Event at the Place, its Dates as written (`eventDateText`), and where inside a region. */
export interface CardEvent {
  doc: DocSummary;
  when: string | null;
  at: DocSummary | null;
}

/** The card's parts after the height; an empty one is left out. */
export interface CardContents {
  /** In date order, the undated last. */
  events: CardEvent[];
  /** By name. */
  characters: CardCharacter[];
  /** How many documents link to the Place (`PlaceFact.mentions`). */
  mentions: number;
  /** The Books those documents are in, by number. */
  books: number[];
  /** The Journeys with a Stop there, once each, in the order given. */
  journeys: DocSummary[];
}

export interface CardContentsInput {
  /** The card's Place. */
  id: string;
  /** The Places inside each region's Border; those inside this one are taken in. */
  members?: RegionMember[];
  ties: PlaceTie[];
  links: EventLink[];
  /** Every document by id: the Events, and the Places inside a region. */
  docs: Map<string, DocSummary>;
  /** The Timeline's Date rows: an Event's `start` (else `end`) orders it. */
  rows: DatedProperty[];
  journeys: Journey[];
  fact?: PlaceFact;
  /**
   * With a Period set: the Events and Characters it keeps, and the Events whose
   * own Dates lie in its years, whatever the Tags (`mapInPeriod`).
   */
  period?: { events: Set<string>; inYears: Set<string>; characters: Set<string> } | null;
}

const WAY_ORDER: Record<TieWay["kind"], number> = { lived: 0, born: 1, died: 2, event: 3 };

/** What the card of the Place `id` lists, from what the Vault records. */
export function cardContents(i: CardContentsInput): CardContents {
  const here = new Set([i.id, ...(i.members ?? []).filter((m) => m.region === i.id).map((m) => m.place)]);
  const atOf = (p: DocSummary) => (p.id === i.id ? null : p);
  const sortKey = eventKeys(i.rows);
  const byDate = (a: DocSummary, b: DocSummary) => {
    const ka = sortKey.get(a.id);
    const kb = sortKey.get(b.id);
    if (ka != null && kb != null && ka !== kb) return ka - kb;
    if (ka == null !== (kb == null)) return ka == null ? 1 : -1;
    return a.title.localeCompare(b.title);
  };

  // Events naming the Place, or one inside it: the card's own first.
  const found = new Map<string, CardEvent>();
  for (const l of i.links) {
    const doc = i.docs.get(l.event);
    if (l.tie !== "place" || doc?.type !== "event" || !here.has(l.subject)) continue;
    if (i.period && !i.period.events.has(doc.id)) continue;
    const inside = l.subject === i.id ? null : i.docs.get(l.subject);
    if (inside === undefined) continue;
    const at = inside;
    const had = found.get(doc.id);
    if (!had || (had.at && !at)) found.set(doc.id, { doc, when: eventDateText(doc), at });
  }
  const events = [...found.values()].sort((a, b) => byDate(a.doc, b.doc));

  // Characters, merged across their ties.
  const people = new Map<string, CardCharacter>();
  for (const t of i.ties) {
    if (!here.has(t.place.id)) continue;
    if (i.period && !i.period.characters.has(t.character.id)) continue;
    let row = people.get(t.character.id);
    if (!row) people.set(t.character.id, (row = { doc: t.character, ways: [] }));
    const at = atOf(t.place);
    const way: TieWay | null =
      t.kind === "places"
        ? { kind: "lived", at }
        : t.kind === "born" || t.kind === "died"
          ? { kind: t.kind, date: t.date, at }
          : t.event
            ? { kind: "event", event: t.event, at }
            : null;
    if (way && !row.ways.some((w) => sameWay(w, way))) row.ways.push(way);
  }
  const characters = [...people.values()]
    .map((c) => ({
      doc: c.doc,
      ways: inPeriodWays(c.ways, i.period?.inYears).sort(
        (a, b) =>
          WAY_ORDER[a.kind] - WAY_ORDER[b.kind] ||
          (a.kind === "event" && b.kind === "event" ? byDate(a.event, b.event) : 0),
      ),
    }))
    .sort((a, b) => a.doc.title.localeCompare(b.doc.title));

  const journeys = i.journeys.filter((j) => j.stops.some((s) => s.doc && here.has(s.doc.id))).map((j) => j.doc);
  return { events, characters, mentions: i.fact?.mentions ?? 0, books: i.fact?.books ?? [], journeys };
}

/**
 * In a Period, the ties by an Event in its years, whether or not the shared
 * Tags keep that Event, and the life ties; never one by an Event outside them.
 * A Character with none left is listed by name alone.
 */
function inPeriodWays(ways: TieWay[], inYears: Set<string> | undefined): TieWay[] {
  return ways.filter((w) => w.kind !== "event" || !inYears || inYears.has(w.event.id));
}

function sameWay(a: TieWay, b: TieWay): boolean {
  if (a.kind !== b.kind || a.at?.id !== b.at?.id) return false;
  if (a.kind === "event" && b.kind === "event") return a.event.id === b.event.id;
  return true;
}

/** Each Event's place in date order: its `start`, else its `end`. */
function eventKeys(rows: DatedProperty[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const name of ["end", "start"])
    for (const r of rows)
      if (r.doc.type === "event" && r.name === name && r.date)
        out.set(r.doc.id, r.date.year * 10000 + (r.date.month ?? 0) * 100 + (r.date.day ?? 0));
  return out;
}

/** How the card words a tie (`map_card_tie` in the UI strings). */
export interface TieWords {
  lived: (at: string | null) => string;
  born: (date: string | null, at: string | null) => string;
  died: (date: string | null, at: string | null) => string;
}

/** A tie that is not an Event, as the card says it: "Born in Bethlehem · 2 BCE". */
export function tieLine(way: Exclude<TieWay, { kind: "event" }>, w: TieWords): string {
  const at = way.at?.title ?? null;
  return way.kind === "lived" ? w.lived(at) : w[way.kind](way.date, at);
}
