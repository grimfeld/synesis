// New Dashboard from a Source's or a Subject's page (spec #634, ticket #638):
// a single List card of the page's Notes and Clippings, nothing else.
import { describe, expect, it } from "vitest";
import type { DocType } from "../api";
import { cardsAbout, listsDashboards, offersNewDashboard } from "../newDashboard";

const page = (type: DocType, id = "p1", title = "Jesus, the Way") => ({ id, title, type });

describe("a new Dashboard about a page", () => {
  it("holds one List card of a Source's Notes and Clippings", () => {
    const d = cardsAbout(page("source"), "d1");
    expect(d.page).toBe("d1");
    expect(d.cards).toHaveLength(1);
    expect(d.cards[0]).toMatchObject({
      kind: "list",
      title: "",
      x: 0,
      y: 0,
      w: 2,
      h: 2,
      choices: { source: "p1", sourceTitle: "Jesus, the Way", kinds: ["note", "clipping"] },
    });
    expect(d.cards[0].choices).not.toHaveProperty("subject");
    expect(d.cards[0].id).not.toBe("");
  });

  it("holds one List card of a Subject's Notes and Clippings", () => {
    const d = cardsAbout(page("concept", "c9", "Endurance"), "d2");
    expect(d.cards).toHaveLength(1);
    expect(d.cards[0].choices).toEqual({ subject: "c9", subjectTitle: "Endurance", kinds: ["note", "clipping"] });
  });

  it("is offered on a Source's and a Subject's page only", () => {
    for (const t of ["source", "place", "character", "concept", "event", "journey", "translation"] as const)
      expect(offersNewDashboard(t), t).toBe(true);
    for (const t of ["note", "clipping", "composition", "dashboard", "book", "chapter", "verse", "other"] as const)
      expect(offersNewDashboard(t), t).toBe(false);
  });

  it("lists the Dashboards about a Source's, a Subject's and a Book's, Chapter's or Verse's page", () => {
    for (const t of ["source", "place", "character", "concept", "event", "journey", "translation", "book", "chapter", "verse"] as const)
      expect(listsDashboards(t), t).toBe(true);
    for (const t of ["note", "clipping", "composition", "dashboard", "other"] as const)
      expect(listsDashboards(t), t).toBe(false);
  });
});
