// What the Timeline draws from (PLAN §14): the Dates, what ties Events to
// Subjects, how many Characters each Event names, the Tags of what is dated,
// who is where, and the Places inside each region's Border. Reads that have
// to agree with each other, so they are one read and arrive together. The
// main Timeline reads it for itself; a Dashboard reads it once for all its
// Timeline cards (`timelineCardData`).
import { api, type DatedProperty, type DocTag, type EventCharacters, type EventLink, type PlaceTie, type RegionMember } from "./api";
import { onTimeline } from "./timelineFilters";

export interface TimelineData {
  rows: DatedProperty[];
  links: EventLink[];
  /** How many Characters each Event names: where it shows (ADR 0028). */
  characters: EventCharacters[];
  docTags: DocTag[];
  placeTies: PlaceTie[];
  /** The Places inside each region's Border (ADR 0023). */
  members: RegionMember[];
}

export async function fetchTimelineData(): Promise<TimelineData> {
  const [rows, links, characters, docTags, placeTies, members] = await Promise.all([
    api.timeline(),
    api.eventLinks(),
    api.eventCharacters(),
    api.timelineTags(),
    api.placeTies(),
    api.regions(),
  ]);
  return onTimeline({ rows, links, characters, docTags, placeTies, members });
}
