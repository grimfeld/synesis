// Turn a Date on a Character into an Event (spec #355): a Date the user named
// (`anointed`) becomes the Event it really is, through the Hub's short Add
// Event form, filled in from the Date. Pure, so it is tested without a Vault;
// the writes are `createDoc` and `editFrontmatter`, passed in.
import { propertyLabel } from "@/i18n";
import type { Dict } from "@/i18n/en";
import type { DocSummary, DocType } from "./api";
import { SPAN } from "./docTypes";
import type { EditOutcome, FrontmatterEdit } from "./editFrontmatter";
import { removeField, wholeField } from "./frontmatter";
import { newEventForm, type EventForm } from "./hubEvents";

/**
 * Whether Date `name` of a page of `type` has "Turn into an Event": only on a
 * Character, and never on Born and Died, which make the life bar and stay
 * Dates.
 */
export function canTurnIntoEvent(type: DocType, name: string): boolean {
  const span: readonly string[] = SPAN.character ?? [];
  return type === "character" && !span.includes(name);
}

/**
 * The short Add Event form for Date `name` of Character `character`, written
 * `value`: this Character among its Characters, the Date as written (an
 * unreadable one too, which the Event's Hub then flags) as its Start, and
 * the title "<Character>: <Date>", the Date named as the Hub labels it.
 */
export function dateEventForm(
  character: DocSummary,
  name: string,
  value: string,
  docs: DocSummary[],
  t: Dict,
): EventForm {
  const form = newEventForm("character", `${character.title}: ${propertyLabel(name, t)}`, character, docs);
  return { ...form, start: value.trim() };
}

/**
 * The edit that takes Date `name` out of the Character's front matter, every
 * other line left byte for byte; `null` when its value goes on past a line
 * `setField` stops at, so taking it out would leave part of it behind.
 */
export function removeDate(name: string): FrontmatterEdit {
  return (fm) => (wholeField(fm, name) ? removeField(fm, name) : null);
}

/**
 * Create, then: write the Event, and only once it exists remove the Date.
 * A failed Event write throws, and the Date is left alone; a Date that could
 * not be removed (a failed save, or a value that cannot be taken out whole)
 * answers `date-kept`, for the caller to say it is still there. A Date
 * already gone is `done`.
 */
export async function turnDateIntoEvent(steps: {
  createEvent: () => Promise<unknown>;
  removeDate: () => Promise<EditOutcome>;
}): Promise<"done" | "date-kept"> {
  await steps.createEvent();
  try {
    const outcome = await steps.removeDate();
    return outcome === "written" || outcome === "unchanged" ? "done" : "date-kept";
  } catch (e) {
    console.error(e);
    return "date-kept";
  }
}
