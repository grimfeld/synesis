// A Character's or a Place's Events on its Hub (spec #363): the rows, what
// Add and a row's × write in the Event's file, and the front matter of the
// short form that makes a missing Event in place. Pure, so it is tested
// without a Vault; the writes go through `editFrontmatter` and `createDoc`.
import { propertyLabel } from "@/i18n";
import type { Dict } from "@/i18n/en";
import type { DocSummary, EventLink, Frontmatter } from "./api";
import { FRONTMATTER, pickTie, type PickedTie } from "./docTypes";
import { TAKEN, type EditOutcome, type FrontmatterEdit } from "./editFrontmatter";
import type { NameIndex } from "./names";
import { HUB_TIES, addTie, readTies, removeTiesTo, replaceTie, tieEntry, type TieProperty } from "./tieList";

/** One Event on a Hub: its Place and the Characters it names besides this page. */
export interface HubEventRow {
  event: DocSummary;
  /** The Event's first `place` that is a Place, unless it is this page. */
  place: DocSummary | null;
  /** The Characters in its `characters`, in the file's order, without this page. */
  characters: DocSummary[];
}

/** The engine's resolved Event links, grouped by Event once, so each Event's are looked up, not searched for. */
export type LinksByEvent = Map<string, EventLink[]>;

/** `links` grouped by Event, each Event's in the engine's order. */
export function linksByEvent(links: EventLink[]): LinksByEvent {
  const out: LinksByEvent = new Map();
  for (const l of links) {
    const mine = out.get(l.event);
    if (mine) mine.push(l);
    else out.set(l.event, [l]);
  }
  return out;
}

/**
 * Each of `events` (in the order given: the engine's date order, undated
 * last) with what its row names, from the engine's resolved `links`. A link
 * to a page of another type, or to no page, is not shown.
 */
export function eventRows(
  events: DocSummary[],
  links: LinksByEvent,
  docsById: Map<string, DocSummary>,
  hubId: string,
): HubEventRow[] {
  return events.map((event) => {
    let place: DocSummary | null = null;
    const characters: DocSummary[] = [];
    for (const l of links.get(event.id) ?? []) {
      if (l.subject === hubId) continue;
      const d = docsById.get(l.subject);
      if (!d) continue;
      if (l.tie === "place" && d.type === "place") place ??= d;
      else if (l.tie === "character" && d.type === "character") characters.push(d);
    }
    return { event, place, characters };
  });
}

/**
 * The page another than `placeId` that an Event's `place` already names, from
 * the engine's resolved `links`; `null` when it names none or only this one.
 * On a Place's Hub such an Event is shown as not available, with that page's
 * name: `joinEvent` never replaces an Event's Place. A link to a page of
 * another type counts too, since setting this Place would replace it.
 */
export function otherPlace(
  eventId: string,
  links: LinksByEvent,
  docsById: Map<string, DocSummary>,
  placeId: string,
): DocSummary | null {
  for (const l of links.get(eventId) ?? []) {
    if (l.tie !== "place" || l.subject === placeId) continue;
    const d = docsById.get(l.subject);
    if (d) return d;
  }
  return null;
}

/** Which Hub the Events are listed on: a Character's or a Place's. */
export type HubSide = "character" | "place";

/** The Event's Property naming a page of each side, as an Event's Hub edits it (`HUB_TIES.event`). */
export const EVENT_TIE: Record<HubSide, TieProperty> = {
  character: HUB_TIES.event!.find((t) => t.key === "characters")!,
  place: HUB_TIES.event!.find((t) => t.key === "place")!,
};

/**
 * Whether a row's × shows (spec #363): only when this side's own Property of
 * the Event (its `characters` on a Character's Hub, its `place` on a
 * Place's) names this page. An Event reached through the other Property (a
 * Character written as its Place) has no ×: `leaveEvent` would write nothing.
 */
export function eventLeavable(eventId: string, links: LinksByEvent, hubId: string, side: HubSide): boolean {
  return (links.get(eventId) ?? []).some((l) => l.subject === hubId && l.tie === side);
}

/**
 * The edit that ties the Hub's page `hub` to an Event, for `editFrontmatter`
 * on the Event's file: a Character is added after the Characters already
 * there (always a list); a Place is set only on an Event that names none, so
 * an Event's Place is never replaced from another Place's Hub: one naming
 * another page, or a name with no page, answers `TAKEN`. `null` when the
 * value cannot be read back safely. The link is `tieEntry`'s: a path link
 * when the title is shared.
 */
export function joinEvent(side: HubSide, hub: DocSummary, docs: DocSummary[]): FrontmatterEdit {
  const tie = EVENT_TIE[side];
  const entry = tieEntry(hub, docs);
  return (fm) => {
    if (side === "place") {
      const read = readTies(fm, tie.key);
      if (!read.readable) return null;
      const named = read.entries.filter((e) => e.trim() !== "");
      if (named.length > 0) return named.includes(entry) ? fm : TAKEN;
      // `place: ""`, left empty (as the demo's Events are): filled in, not added beside it.
      if (read.entries.length > 0) return replaceTie(fm, tie.key, 0, read.entries[0], entry, tie.shape);
    }
    return addTie(fm, tie.key, entry, tie.shape);
  };
}

/**
 * The edit that takes the Hub's page `hubId` out of an Event: every entry of
 * its Property naming that page (by title, Alias or path) goes, every other
 * entry stays as written (`removeTiesTo`). `null` when the value cannot be
 * read back safely.
 */
export function leaveEvent(side: HubSide, hubId: string, docs: DocSummary[], names?: NameIndex): FrontmatterEdit {
  const tie = EVENT_TIE[side];
  return (fm) => removeTiesTo(fm, tie, hubId, docs, names);
}

/**
 * Why Add Event or a row's × wrote nothing to Event `event`, as a toast says
 * it, or `null` when there is nothing to say: its Property on this `side`
 * cannot be read back safely (named, with the Event), or, on a Place's Hub,
 * its Place already names another page.
 */
export function eventWriteError(outcome: EditOutcome, side: HubSide, event: string, t: Dict): string | null {
  if (outcome === "unreadable") return t.ties_edit.event_unreadable(event, propertyLabel(EVENT_TIE[side].key, t));
  if (outcome === "taken") return t.ties_edit.event_has_place;
  return null;
}

/**
 * The short form that makes a missing Event from a Hub, as typed so far.
 * `characters` is a list field as `pickedTies` reads it (the New dialog's
 * `TieListField`); `place` the Place picked, its link made when picked.
 */
export interface EventForm {
  title: string;
  start: string;
  end: string;
  place: PickedTie | null;
  characters: string;
}

/** The form for an Event named `title`, with the Hub's page already filled in. */
export function newEventForm(side: HubSide, title: string, hub: DocSummary, docs: DocSummary[]): EventForm {
  const tie: PickedTie = { id: hub.id, title: hub.title, entry: tieEntry(hub, docs) };
  return {
    title: title.trim(),
    start: "",
    end: "",
    place: side === "place" ? tie : null,
    characters: side === "character" ? pickTie(undefined, tie) : JSON.stringify([]),
  };
}

/**
 * The front matter the form writes: the Span halves filled in, as typed; the
 * Place as one link; the Characters always a list. The shapes an Event made
 * in the New dialog has (`FRONTMATTER.event`), with every link `tieEntry`'s.
 */
export function eventFormFields(form: EventForm): Frontmatter {
  const { characters, ...out } = FRONTMATTER.event!({
    start: form.start,
    end: form.end,
    characters: form.characters,
  });
  // In the New dialog's order: the Span, the Place, then the Characters.
  if (form.place) out.place = form.place.entry;
  if (characters) out.characters = characters;
  return out;
}
