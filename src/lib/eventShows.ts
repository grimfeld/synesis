// Where one Event shows, as its Hub says it, and what its switch writes
// (ADR 0028). The rule itself is `showsForEveryone` (lib/timeline); this reads
// it for one Event and keeps the file free of an overrule that agrees with the
// count: the count is derived, never stored.
import type { EventCharacters, Frontmatter } from "@/lib/api";
import { setField } from "@/lib/frontmatter";
import { showsForEveryone } from "@/lib/timeline";

export const ON_ALL_TIMELINES = "on_all_timelines";

export interface EventShowing {
  /** On the Events Lane and its lines, rather than only on Characters' Lanes. */
  everyone: boolean;
  /** Whether the Hub offers the switch: the Event names a Character with a page. */
  switchable: boolean;
  /** The Characters whose Lanes alone show it, in the file's order; empty when `everyone`. */
  only: string[];
}

/** The overrule as the file has it: a YAML yes or no, or none. */
function fileOverrule(frontmatter: Frontmatter): boolean | null {
  const v = frontmatter[ON_ALL_TIMELINES];
  return typeof v === "boolean" ? v : null;
}

/**
 * The switch changes nothing on an Event naming no Character, nor on one
 * whose named Characters have no page: both show for everyone whatever it says.
 */
function switchable(e: EventCharacters | undefined): e is EventCharacters {
  return !!e && e.count > 0 && e.characters.length > 0;
}

/**
 * Where the Event shows, from the engine's count and the file's own overrule.
 * The file is read rather than the engine's copy, which lags a save.
 */
export function eventShowing(
  e: EventCharacters | undefined,
  frontmatter: Frontmatter,
): EventShowing {
  const current = e && { ...e, on_all_timelines: fileOverrule(frontmatter) };
  const everyone = showsForEveryone(current);
  return {
    everyone,
    switchable: switchable(e),
    only: everyone || !e ? [] : e.characters,
  };
}

/**
 * The front matter once the switch says `everyone`: the overrule written only
 * where it goes against the count, and removed where it no longer does.
 */
export function overruleFm(fm: string, e: EventCharacters, everyone: boolean): string {
  const byCount = showsForEveryone({ ...e, on_all_timelines: null });
  return setField(fm, ON_ALL_TIMELINES, everyone === byCount ? null : everyone);
}

/**
 * What the Hub's Properties leave out because the switch shows it: a yes or
 * no, on an Event with a switch. Any other value stays in Properties, where it
 * can be seen and fixed.
 */
export function onAllTimelinesLeftOut(
  e: EventCharacters | undefined,
  frontmatter: Frontmatter,
): string[] {
  return switchable(e) && fileOverrule(frontmatter) != null ? [ON_ALL_TIMELINES] : [];
}
