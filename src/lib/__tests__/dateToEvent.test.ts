// Turn a Character's Date into an Event (spec #355, ticket #359): where the
// action shows, the form's starting values, removing that one Date, and the
// order of the two writes.
import { describe, expect, it, vi } from "vitest";
import type { DocSummary, DocType } from "../api";
import { en } from "@/i18n/en";
import { fr } from "@/i18n/fr";
import { pickedTies } from "../docTypes";
import { canTurnIntoEvent, dateEventForm, removeDate, turnDateIntoEvent } from "../dateToEvent";

const doc = (id: string, title: string, type: DocType, path = `${title}.md`): DocSummary =>
  ({ id, title, label: title, type, path, start: null, end: null }) as DocSummary;
const david = doc("dav", "David", "character", "Characters/david.md");
const docs = [david, doc("jeru", "Jerusalem", "place")];

describe("canTurnIntoEvent", () => {
  it("is offered on a Character's Date the user named", () => {
    expect(canTurnIntoEvent("character", "anointed")).toBe(true);
    expect(canTurnIntoEvent("character", "reign_start")).toBe(true);
  });

  it("is not offered on Born and Died", () => {
    expect(canTurnIntoEvent("character", "born")).toBe(false);
    expect(canTurnIntoEvent("character", "died")).toBe(false);
  });

  it("is not offered on the Dates of anything but a Character", () => {
    for (const type of ["event", "place", "journey", "concept"] as DocType[]) {
      expect(canTurnIntoEvent(type, "anointed")).toBe(false);
    }
  });
});

describe("dateEventForm", () => {
  it("starts with this Character, the Date as written and the title “David: Anointed”", () => {
    const form = dateEventForm(david, "anointed", "c. 1077 BCE (at Hebron)", docs, en);
    expect(form).toMatchObject({ title: "David: Anointed", start: "c. 1077 BCE (at Hebron)", end: "", place: null });
    expect(pickedTies(form.characters)).toEqual([{ id: "dav", title: "David", entry: "[[David]]" }]);
  });

  it("carries an unreadable Date as written", () => {
    expect(dateEventForm(david, "anointed", "when Samuel came", docs, en).start).toBe("when Samuel came");
  });

  it("names the Date as the Hub labels it", () => {
    expect(dateEventForm(david, "reign_start", "1010 BCE", docs, fr).title).toBe("David: Reign start");
  });
});

describe("removeDate", () => {
  const david = [
    "---",
    "id: 01M26CD0AEQK1YAK1NCZNDS34V",
    "type: character",
    'title: "David"',
    "aliases: [\"King David\"]",
    'born: "c. 1107 BCE"',
    "anointed: 'c. 1077 BCE (at Hebron)'   # 2Sa 2:4",
    "died:   1037 BCE",
    "places:",
    '  - "[[Bethlehem]]"',
    "  - '[[Jerusalem]]'",
    "---",
    "",
  ].join("\n");

  it("takes out that one Date and leaves every other line byte for byte", () => {
    expect(removeDate("anointed")(david)).toBe(david.replace("anointed: 'c. 1077 BCE (at Hebron)'   # 2Sa 2:4\n", ""));
  });

  it("writes nothing when the Date's value cannot be taken out whole", () => {
    const split = "---\ntype: character\nanointed: >\n\n  c. 1077 BCE\n---\n";
    expect(removeDate("anointed")(split)).toBeNull();
  });
});

describe("turnDateIntoEvent", () => {
  it("writes the Event first, then removes the Date", async () => {
    const calls: string[] = [];
    const outcome = await turnDateIntoEvent({
      createEvent: async () => void calls.push("event"),
      removeDate: async () => (calls.push("date"), "written"),
    });
    expect(calls).toEqual(["event", "date"]);
    expect(outcome).toBe("done");
  });

  it("keeps the Date when the Event cannot be written, and says why", async () => {
    const removeDate = vi.fn();
    await expect(
      turnDateIntoEvent({
        createEvent: () => Promise.reject(new Error("disk full")),
        removeDate,
      }),
    ).rejects.toThrow("disk full");
    expect(removeDate).not.toHaveBeenCalled();
  });

  it("says the Date is still there when it cannot be removed", async () => {
    const createEvent = async () => {};
    expect(await turnDateIntoEvent({ createEvent, removeDate: async () => "unreadable" })).toBe("date-kept");
    expect(await turnDateIntoEvent({ createEvent, removeDate: () => Promise.reject(new Error("locked")) })).toBe(
      "date-kept",
    );
  });

  it("is done when the Date was already gone", async () => {
    expect(await turnDateIntoEvent({ createEvent: async () => {}, removeDate: async () => "unchanged" })).toBe("done");
  });
});
