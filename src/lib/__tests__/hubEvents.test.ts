// A Character's or a Place's Events on its Hub (spec #363): the rows, what
// their × writes, what Add writes, and the in-place form's front matter.
import { describe, expect, it } from "vitest";
import type { DocSummary, DocType, EventLink } from "../api";
import { pickedTies } from "../docTypes";
import { eventFormFields, eventRows, joinEvent, leaveEvent, newEventForm, otherPlace } from "../hubEvents";
import { titleNames } from "../names";

const doc = (id: string, title: string, type: DocType, path = `${title}.md`): DocSummary =>
  ({ id, title, label: title, type, path, start: null, end: null }) as DocSummary;
const jerusalem = doc("jeru", "Jerusalem", "place");
const jeremiah = doc("jer", "Jeremiah", "character", "Characters/Jeremiah.md");
const josiah = doc("jos", "Josiah", "character");
const hilkiah = doc("hil", "Hilkiah", "character");
const discovery = doc("disc", "Discovery of the book of the law", "event");
const docs = [jerusalem, jeremiah, josiah, hilkiah, discovery];
const byId = new Map(docs.map((d) => [d.id, d]));

describe("eventRows", () => {
  const links: EventLink[] = [
    { event: "disc", subject: "jeru", tie: "place" },
    { event: "disc", subject: "jos", tie: "character" },
    { event: "disc", subject: "jer", tie: "character" },
    { event: "disc", subject: "hil", tie: "character" },
  ];

  it("names each Event's Place and its other Characters, in the file's order", () => {
    expect(eventRows([discovery], links, byId, "jer")).toEqual([
      { event: discovery, place: jerusalem, characters: [josiah, hilkiah] },
    ]);
  });

  it("leaves out this Place on its own Hub, and a page of another type", () => {
    const odd: EventLink[] = [...links, { event: "disc", subject: "jeru", tie: "character" }];
    expect(eventRows([discovery], odd, byId, "jeru")).toEqual([
      { event: discovery, place: null, characters: [josiah, jeremiah, hilkiah] },
    ]);
  });

  it("names nothing for an Event with no Place and no other Character", () => {
    expect(eventRows([discovery], [{ event: "disc", subject: "jer", tie: "character" }], byId, "jer")).toEqual([
      { event: discovery, place: null, characters: [] },
    ]);
  });
});

const fm = (...lines: string[]) => `---\n${lines.join("\n")}\n---\n`;
const names = titleNames(docs);

describe("joinEvent", () => {
  it("adds this Character to the Event's Characters, after the others", () => {
    expect(joinEvent("character", jeremiah, docs)(fm("type: event", 'characters: ["[[Josiah]]"]'))).toBe(
      fm("type: event", 'characters: ["[[Josiah]]", "[[Jeremiah]]"]'),
    );
  });

  it("writes a list of one on an Event that names no Character", () => {
    expect(joinEvent("character", jeremiah, docs)(fm("type: event"))).toBe(
      fm("type: event", 'characters: ["[[Jeremiah]]"]'),
    );
  });

  it("writes a path link when another page carries the title", () => {
    const twin = doc("twin", "Jeremiah", "character", "Characters/Jeremiah (2).md");
    expect(joinEvent("character", jeremiah, [...docs, twin])(fm("type: event"))).toBe(
      fm("type: event", 'characters: ["[[Characters/Jeremiah|Jeremiah]]"]'),
    );
  });
});

describe("joinEvent on a Place's Hub", () => {
  it("sets the Place of an Event that names none", () => {
    expect(joinEvent("place", jerusalem, docs)(fm("type: event"))).toBe(fm("type: event", 'place: "[[Jerusalem]]"'));
  });

  it("sets the Place of an Event whose Place is left empty, as the demo's are", () => {
    expect(joinEvent("place", jerusalem, docs)(fm("type: event", 'place: ""', "characters: []"))).toBe(
      fm("type: event", 'place: "[[Jerusalem]]"', "characters: []"),
    );
  });

  it("never replaces another Place", () => {
    expect(joinEvent("place", jerusalem, docs)(fm("type: event", 'place: "[[Babylon]]"'))).toBeNull();
  });
});

describe("otherPlace: an Event not available on a Place's Hub", () => {
  const babylon = doc("bab", "Babylon", "place");
  const exile = doc("exile", "Exile", "event");
  const note = doc("note", "Somewhere", "note");
  const all = new Map([...byId, ["bab", babylon], ["exile", exile], ["note", note]]);

  it("names the other Place of an Event that has one", () => {
    const links: EventLink[] = [
      { event: "exile", subject: "jer", tie: "character" },
      { event: "exile", subject: "bab", tie: "place" },
    ];
    expect(otherPlace("exile", links, all, "jeru")).toBe(babylon);
  });

  it("is null for an Event with no Place, or with this Place", () => {
    expect(otherPlace("exile", [{ event: "exile", subject: "jer", tie: "character" }], all, "jeru")).toBeNull();
    expect(otherPlace("disc", [{ event: "disc", subject: "jeru", tie: "place" }], all, "jeru")).toBeNull();
  });

  it("looks only at that Event's Place", () => {
    const links: EventLink[] = [{ event: "disc", subject: "bab", tie: "place" }];
    expect(otherPlace("exile", links, all, "jeru")).toBeNull();
  });

  it("counts a Place link to a page of another type, which would be replaced too", () => {
    expect(otherPlace("exile", [{ event: "exile", subject: "note", tie: "place" }], all, "jeru")).toBe(note);
  });
});

describe("leaveEvent", () => {
  it("takes this Character out of the Event and keeps every other entry as written", () => {
    const written = fm("type: event", "characters:", "  - '[[Josiah]]'", "  - Huldah", '  - "[[Jeremiah]]"');
    expect(leaveEvent("character", "jer", docs, names)(written)).toBe(
      fm("type: event", "characters:", '  - "[[Josiah]]"', "  - Huldah"),
    );
  });

  it("takes out every entry naming this Character, by title or by path", () => {
    const written = fm("type: event", 'characters: ["[[Jeremiah]]", "[[Josiah]]", "[[Characters/Jeremiah|Jer]]"]');
    expect(leaveEvent("character", "jer", docs, names)(written)).toBe(
      fm("type: event", 'characters: ["[[Josiah]]"]'),
    );
  });

  it("clears the Place on a Place's Hub", () => {
    expect(leaveEvent("place", "jeru", docs, names)(fm("type: event", 'place: "[[Jerusalem]]"'))).toBe(
      fm("type: event"),
    );
  });

  it("writes nothing when the value cannot be read back safely", () => {
    const commented = fm("type: event", 'characters: ["[[Jeremiah]]"] # who was there');
    expect(leaveEvent("character", "jer", docs, names)(commented)).toBeNull();
  });
});

describe("the in-place form", () => {
  const hubTie = { id: "jer", title: "Jeremiah", entry: "[[Jeremiah]]" };

  it("starts with the typed title and this Character among its Characters", () => {
    const form = newEventForm("character", " Discovery of the book of the law ", jeremiah, docs);
    expect(form).toMatchObject({ title: "Discovery of the book of the law", start: "", end: "", place: null });
    expect(pickedTies(form.characters)).toEqual([hubTie]);
  });

  it("starts with this Place as its Place on a Place's Hub", () => {
    const form = newEventForm("place", "Siege", jerusalem, docs);
    expect(form.place).toEqual({ id: "jeru", title: "Jerusalem", entry: "[[Jerusalem]]" });
    expect(pickedTies(form.characters)).toEqual([]);
  });

  it("writes the Span as typed, the Place as one link and the Characters as a list", () => {
    expect(
      eventFormFields({
        title: "Discovery of the book of the law",
        start: " 622 BCE ",
        end: "",
        place: { id: "jeru", title: "Jerusalem", entry: "[[Jerusalem]]" },
        characters: JSON.stringify([hubTie, { id: "hil", title: "Hilkiah", entry: "[[Hilkiah]]" }]),
      }),
    ).toEqual({ start: "622 BCE", place: "[[Jerusalem]]", characters: ["[[Jeremiah]]", "[[Hilkiah]]"] });
  });

  it("writes only what was filled in", () => {
    expect(eventFormFields({ title: "Siege", start: "", end: "", place: null, characters: "[]" })).toEqual({});
  });
});
