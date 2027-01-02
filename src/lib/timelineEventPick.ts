// Picking an Event on the Timeline (CONTEXT.md, Pick; spec #445): the pure
// maths behind its card. Who was alive at its moment, their ages then, and
// how an Event pick sits beside a picked Subject's Lane. Shows what the user
// recorded and concludes nothing: an age is Dates subtracted, "about" when
// the Dates cannot settle it.
import type { BibleDate, DatedProperty, DocSummary, EventLink } from "./api";
import { clampView, markEnd, yearOf, type Lane, type Mark, type View } from "./timeline";
import type { TimelinePick } from "./timelinePick";

/** An age in whole years, and whether the Dates leave it uncertain. */
export interface Age {
  age: number;
  /** Either Date is approximate or a guess, or they cannot tell the birthday. */
  about: boolean;
}

/**
 * Which of two Dates comes first, as far as both tell: by year, then by
 * month and day where both have them. 0 when they cannot be told apart.
 */
function order(a: BibleDate, b: BibleDate): { cmp: number; settled: boolean } {
  if (a.year !== b.year) return { cmp: Math.sign(a.year - b.year), settled: true };
  if (a.month == null || b.month == null) return { cmp: 0, settled: false };
  if (a.month !== b.month) return { cmp: Math.sign(a.month - b.month), settled: true };
  if (a.day == null || b.day == null) return { cmp: 0, settled: false };
  return { cmp: Math.sign(a.day - b.day), settled: true };
}

/**
 * `born`'s age at `at`, in whole years. The years are astronomical (1 BCE is
 * 0), so the era change needs no correction. A year less until the birthday
 * comes round; "about" when either Date is approximate or a guess, or the
 * Dates cannot tell whether the birthday has come (one known only to the
 * year, or the same month with a day missing).
 */
export function ageAt(born: BibleDate, at: BibleDate): Age {
  const sure = born.certainty === "exact" && at.certainty === "exact";
  const day = order({ ...at, year: 0 }, { ...born, year: 0 });
  const age = at.year - born.year - (day.settled && day.cmp < 0 ? 1 : 0);
  return { age, about: !sure || !day.settled };
}

/**
 * A Character alive at an Event's moment, with their age then. `age` is the
 * lowest age the Dates allow and `oldest` the highest: the same number unless
 * a range (ADR 0036) in Born or the Event's Date spreads it.
 */
export interface AliveThen extends Age {
  doc: DocSummary;
  born: BibleDate;
  died: BibleDate;
  oldest: number;
  /** Alive under some of the years its ranges allow, not all (#659). */
  perhaps: boolean;
}

/** A Date's first moment: itself, or a range's first year. */
const first = (d: BibleDate): BibleDate => d;
/** A Date's last moment: itself, or a range's last year (ADR 0036). */
const last = (d: BibleDate): BibleDate =>
  d.last_year == null ? d : { ...d, year: d.last_year, month: null, day: null };

/**
 * The Characters alive at `at`: those whose birth-to-death Span holds it,
 * whatever the certainty of either Date (ADR 0025), its ends included when
 * the Dates cannot tell them apart from it. A Character with one Date, or
 * one that does not read, is not counted: there is no Span to hold it.
 * Eldest first, each with their age at `at` (`ageAt`).
 *
 * A Date that is a range (ADR 0036) may be any year in it (#659): someone
 * alive whichever years are taken is listed; someone alive under some but
 * not all is listed as `perhaps`. When Born or the Event's Date is a range,
 * the age runs from the lowest to the highest those years allow, in whole
 * years and never "about": the range already says the doubt.
 */
export function aliveAt(rows: DatedProperty[], at: BibleDate): AliveThen[] {
  const lives = new Map<string, { doc: DocSummary; born?: BibleDate; died?: BibleDate }>();
  for (const r of rows) {
    if (r.doc.type !== "character" || !r.date || (r.name !== "born" && r.name !== "died")) continue;
    const life = lives.get(r.doc.id) ?? { doc: r.doc };
    life[r.name] = r.date;
    lives.set(r.doc.id, life);
  }
  const out: AliveThen[] = [];
  for (const { doc, born, died } of lives.values()) {
    if (!born || !died) continue;
    // Alive under some years: born by the moment's last, dead no sooner than its first.
    if (order(first(born), last(at)).cmp > 0 || order(first(at), last(died)).cmp > 0) continue;
    if (order(first(born), last(died)).cmp > 0) continue;
    // Alive under all: born by its first, dead no sooner than its last.
    const perhaps = order(last(born), first(at)).cmp > 0 || order(last(at), first(died)).cmp > 0;
    if (born.last_year == null && at.last_year == null) {
      const age = ageAt(born, at);
      out.push({ doc, born, died, ...age, oldest: age.age, perhaps });
      continue;
    }
    // The youngest: born as late as may be, at the moment's first year.
    const age = Math.max(0, ageAt(last(born), first(at)).age);
    // The oldest: born as early as may be, at the moment's last year, or death if sooner.
    const end = order(last(died), last(at)).cmp < 0 ? last(died) : last(at);
    const oldest = Math.max(age, ageAt(first(born), end).age);
    out.push({ doc, born, died, age, oldest, about: false, perhaps });
  }
  return out.sort((a, b) => yearOf(a.born) - yearOf(b.born) || a.doc.title.localeCompare(b.doc.title));
}

/**
 * The Date an Event's moment is: its `start`, else its first Date that
 * reads. Null when none reads. Ages and who was alive are taken at it.
 */
export function eventStart(rows: DatedProperty[], id: string): BibleDate | null {
  const own = rows.filter((r) => r.doc.id === id && r.date);
  return (own.find((r) => r.name === "start") ?? own[0])?.date ?? null;
}

/** What an Event's card lists besides its Date: the Places and Characters it names. */
export interface EventDetails {
  places: DocSummary[];
  characters: DocSummary[];
}

/** The Places and Characters `id` names (`api.eventLinks`), in their order, those with a page. */
export function eventDetails(id: string, links: EventLink[], docs: DocSummary[]): EventDetails {
  const byId = new Map(docs.map((d) => [d.id, d]));
  const out: EventDetails = { places: [], characters: [] };
  for (const l of links) {
    const d = l.event === id ? byId.get(l.subject) : undefined;
    if (d) (l.tie === "place" ? out.places : out.characters).push(d);
  }
  return out;
}

/**
 * The picked Event's mark: on the Events Lane, else on a Subject's Lane (an
 * Event naming one Character sits on that Lane only, ADR 0028). Null when
 * it has none, its document deleted or its Dates removed: the pick closes.
 */
export function pickedEventMark(lanes: Lane[], id: string): Mark | null {
  let found: Mark | null = null;
  for (const l of lanes)
    for (const m of l.marks)
      if (m.type === "event" && m.doc.id === id) {
        if (l.doc == null) return m;
        found ??= m;
      }
  return found;
}

/**
 * Pick the Event `id`. A picked Subject's Lane (`lane`) stays open when the
 * Event is on it, so stepping can keep to that Subject's Events (#452);
 * otherwise it closes.
 */
export function pickEvent(pick: TimelinePick | null, id: string, lane: Lane | null): TimelinePick {
  const subject = pick?.kind === "subject" ? pick.id : pick?.subject;
  const onLane = subject != null && lane?.id === subject && lane.marks.some((m) => m.doc.id === id);
  return onLane ? { kind: "event", id, subject } : { kind: "event", id };
}

/** Close an Event's card: back to the Subject whose Lane was open, else nothing. */
export function closeEventPick(pick: TimelinePick): TimelinePick | null {
  if (pick.kind === "subject") return null;
  return pick.subject != null ? { kind: "subject", id: pick.subject } : null;
}

/** The Events either side of the picked one: null at an end, where its button is disabled. */
export interface EventNeighbours {
  previous: Mark | null;
  next: Mark | null;
}

/** Events by Date, those on one Date by title, then by id: the same order every time. */
function byDate(a: Pick<Mark, "from" | "doc">, b: Pick<Mark, "from" | "doc">): number {
  return (
    a.from - b.from ||
    a.doc.title.localeCompare(b.doc.title) ||
    (a.doc.id < b.doc.id ? -1 : a.doc.id > b.doc.id ? 1 : 0)
  );
}

/**
 * What Previous and Next on the Event's card go to (spec #445): the Events
 * among `marks` (the open Subject's Lane, else the filtered Events Lane)
 * before and after `current`, by Date (`byDate`), each Event once at its
 * first mark. An Event the list leaves out (filtered off it) steps from
 * where it would sit.
 */
export function eventNeighbours(marks: Mark[], current: Mark): EventNeighbours {
  const first = new Map<string, Mark>();
  for (const m of marks) {
    if (m.type !== "event" || m.doc.id === current.doc.id) continue;
    const seen = first.get(m.doc.id);
    if (!seen || byDate(m, seen) < 0) first.set(m.doc.id, m);
  }
  let previous: Mark | null = null;
  let next: Mark | null = null;
  for (const m of first.values()) {
    if (byDate(m, current) < 0) {
      if (!previous || byDate(m, previous) > 0) previous = m;
    } else if (!next || byDate(m, next) < 0) next = m;
  }
  return { previous, next };
}

/**
 * Where stepping to an Event moves the view: centred on its Date (a Span's
 * middle, or a range's), as wide as `view` is; a Span longer than that is
 * shown whole, with a tenth of it to spare on each side.
 */
export function viewOnEvent(m: Pick<Mark, "from" | "to" | "rangeEnd">, [from, to]: View): View {
  const end = markEnd(m);
  const long = end - m.from;
  const width = Math.max(to - from, long * 1.2);
  const mid = (m.from + end) / 2;
  return clampView([mid - width / 2, mid + width / 2]);
}
