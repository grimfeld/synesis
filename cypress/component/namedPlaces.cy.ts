import { expectConsoleErrors } from "../support/consoleErrors";
import { until } from "../support/until";

// Bible places named in the text (PLAN §51): below Linkable names, the
// bundled places a document names that the Vault does not hold, each with a
// verse that names it; five, then Show more. Which names count is tested in
// the engine (`api::named_places_tests`); the layout at phone width in
// locales.ts.
const group = () => cy.get("[data-testid=named-places]");
const rows = () => cy.get("[data-testid=named-place]");
const more = () => cy.get("[data-testid=named-places-more]");
const names = (expected: string[]) =>
  cy
    .get("[data-testid=named-place-name]")
    .should(($n) => expect([...$n].map((n) => n.textContent)).to.deep.equal(expected));

/** A new Note holding `body`, open in the editor once it shows `seen`. */
function write(title: string, body: string, seen = body.trim()) {
  cy.bridge("create_document", { docType: "note", title, fields: {}, body });
  cy.openApp();
  cy.openDoc(title);
  cy.get(".cm-content").should("contain", seen);
}

describe("Bible places named in the text", () => {
  it("offers Philippes when the Vault holds Troas, with a verse that names it", () => {
    write("Paul en Macédoine", "Paul quitta Troas pour Philippes.\n");
    group().should("contain", "Bible places");
    names(["Philippes"]);
    rows().first().should("contain", "Acts 16:12");
    // Troas is the Vault's: a Linkable, not a Bible place to make.
    cy.get("[data-testid=linkable-link][data-target='Troas']").should("exist");
  });

  it("selects the words when a row is clicked", () => {
    write("Paul en Macédoine", "Paul quitta Troas pour Philippes.\n");
    rows().first().find("button").first().click();
    cy.window().then((win) => {
      expect(String(win.getSelection())).to.equal("Philippes");
    });
  });

  it("shows five names in the order written, the total in the title, then Show more", () => {
    write(
      "The second journey",
      "Derbe, Lystra and Iconium, then Philippi, Thessalonica, Berea and Athens.\n",
    );
    group().find("[data-testid=named-places-count]").should("have.text", "7");
    names(["Derbe", "Lystra", "Iconium", "Philippi", "Thessalonica"]);
    more().should("have.attr", "aria-expanded", "false").and("contain", "Show 2 more").click();
    names(["Derbe", "Lystra", "Iconium", "Philippi", "Thessalonica", "Berea", "Athens"]);
    more().should("have.attr", "aria-expanded", "true").and("have.focus").and("contain", "Show fewer").click();
    rows().should("have.length", 5);
    more().should("have.focus");
  });

  it("is not shown when nothing is left to suggest", () => {
    // A heading, a link, a lower-case name and a Passage: none of them is prose naming a place.
    write("Nothing to suggest", "# Philippi\n\n[[Lystra]] and derbe, in Dan 1:1.\n", "and derbe, in Dan 1:1.");
    cy.get("[data-testid=linkables]").should("exist");
    group().should("not.exist");
  });

  it("is absent in Reading mode", () => {
    write("Paul en Macédoine", "Paul quitta Troas pour Philippes.\n");
    names(["Philippes"]);
    cy.get("[data-testid=reading-toggle]").click();
    group().should("not.exist");
    cy.get("[data-testid=reading-toggle]").click();
    names(["Philippes"]);
  });
});

// ---- the click: make the Place and link the word (PLAN §51)

const link = (name: string) => cy.get(`[data-testid=named-place-link][data-target='${name}']`);
const pick = (id: string) => cy.get(`[data-testid=named-place-pick][data-id='${id}']`);
const file = (title: string) =>
  cy.docByTitle(title).then((d) => cy.bridge<{ text: string }>("get_document", { id: d.id }).its("text"));
/** The saved text of `title`, once `ok` holds for it. */
const saved = (title: string, ok: (text: string) => boolean) =>
  until(`"${title}" saved`, () => file(title), ok);
const undoKey = Cypress.platform === "darwin" ? "{cmd}z" : "{ctrl}z";

/** A new document of `docType` holding `body`, open in the editor; yields its ID. */
function writeAs(docType: string, title: string, body: string, fields: Record<string, unknown> = {}) {
  return cy
    .bridge<{ summary: { id: string; label: string } }>("create_document", { docType, title, fields, body })
    .then(({ summary }) => {
      cy.openApp();
      // A Clipping has no title (ADR 0013): it goes by its Citation.
      cy.openDoc(summary.label);
      cy.get(".cm-content").should("contain", "Philippes");
      return cy.wrap(summary.id);
    });
}
/** The saved text of the document `id`, once `ok` holds for it. */
const savedById = (id: string, ok: (text: string) => boolean) =>
  until(
    `${id} saved`,
    () => cy.bridge<{ text: string }>("get_document", { id }).its("text"),
    ok,
  );

describe("Making a Bible place named in the text", () => {
  it("makes the Place as the New Place list does and links the word, the sentence reading the same; one undo takes the link out", () => {
    write("Paul en Macédoine", "Paul quitta Troas pour Philippes et Thessalonique.\n");
    names(["Philippes", "Thessalonique"]);
    link("Philippes").click();
    // Named in the app's language, the text's spelling an Alias, where the list puts it.
    cy.query<{ id: string; title: string; type: string }[]>({ kind: "list", docType: "place" }).should((ps) =>
      expect(ps.map((p) => p.title)).to.include("Philippi"),
    );
    file("Philippi")
      .should("contain", "bible_place:")
      .and("contain", "lat: 41.0")
      .and("contain", "Philippes");
    saved("Paul en Macédoine", (t) => t.includes("Paul quitta Troas pour [[Philippi|Philippes]] et Thessalonique."));
    // The Place is the Vault's now: its row goes, the focus on the next one.
    names(["Thessalonique"]);
    link("Thessalonique").should("have.focus");
    cy.get(".cm-content").type(undoKey);
    saved("Paul en Macédoine", (t) => t.includes("Paul quitta Troas pour Philippes et Thessalonique."));
  });

  it("puts the focus on the Linkable names when the last row goes", () => {
    write("Paul en Macédoine", "Paul quitta Troas pour Philippes.\n");
    link("Philippes").click();
    group().should("not.exist");
    // The Section header the Bible places sit under, now gone.
    cy.get("[data-testid=linkables]").parent().prev().should("have.focus");
  });

  it("puts the focus on the Linkable names when one Place takes every row", () => {
    // Philippi and Philippes are one place: once it is the Vault's, both rows go.
    write("Two spellings", "Paul went to Philippi; Luc écrit Philippes.\n");
    names(["Philippi", "Philippes"]);
    link("Philippi").click();
    group().should("not.exist");
    cy.get("[data-testid=linkables]").parent().prev().should("have.focus");
  });

  it("makes one Place when a row is clicked again before it goes", () => {
    write("Paul en Macédoine", "Paul quitta Troas pour Philippes.\n");
    names(["Philippes"]);
    // The Vault's answer is held, so the row stays after its Place is made.
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    let made = 0;
    cy.answer("named_places", (_args, real) => gate.then(real));
    cy.answer("create_document", (_args, real) => {
      made += 1;
      return real();
    });
    link("Philippes").click();
    saved("Paul en Macédoine", (t) => t.includes("[[Philippi|Philippes]]"));
    link("Philippes").click();
    cy.then(() => {
      expect(made).to.equal(1);
      release();
    });
    group().should("not.exist");
    cy.query<{ title: string }[]>({ kind: "list", docType: "place" }).should((ps) =>
      expect(ps.map((p) => p.title).filter((t) => t.startsWith("Philippi"))).to.deep.equal(["Philippi"]),
    );
    cy.then(() => expect(made).to.equal(1));
  });

  it("asks which place a shared name means, the place a cited verse names first", () => {
    // 1 Kings 20:26 names Aphek in Aram, not the most-mentioned Aphek in Sharon.
    write("Ben-hadad", "Ben-hadad went up to Aphek (1 Kings 20:26).\n");
    names(["Aphek"]);
    link("Aphek").should("have.attr", "data-shared");
    link("Aphek").click();
    cy.get("[data-testid=named-place-pick]").should("have.length", 5).first().should("contain", "in Aram");
    cy.get("[data-testid=named-place-pick]").eq(1).should("contain", "in Sharon");
    pick("a6fc60d").click();
    saved("Ben-hadad", (t) => t.includes("went up to [[Aphek (of Aram)|Aphek]] (1 Kings"));
    file("Aphek (of Aram)").should("contain", "bible_place: a6fc60d");
    group().should("not.exist");
    cy.get("[data-testid=linkables]").parent().prev().should("have.focus");
  });

  it("links around the word in a Clipping, the quoted words as they are", () => {
    writeAs("clipping", "", "> Paul quitta Troas pour Philippes.\n", {
      source: "[[Insight: Ephesus]]",
      locator: "p. 1",
    }).then((id) => {
      link("Philippes").click();
      savedById(id, (t) => t.includes("> Paul quitta Troas pour [[Philippi|Philippes]]."));
    });
  });

  it("links in a Composition", () => {
    writeAs("composition", "A talk on Macedonia", "Paul quitta Troas pour Philippes.\n").then((id) => {
      link("Philippes").click();
      savedById(id, (t) => t.includes("pour [[Philippi|Philippes]]."));
    });
  });

  it("says so when the Place cannot be made, and changes no text", () => {
    write("Paul en Macédoine", "Paul quitta Troas pour Philippes.\n");
    expectConsoleErrors("disk full");
    cy.answer("create_document", () => Promise.reject("disk full"));
    link("Philippes").click();
    cy.contains("[data-sonner-toast]", "disk full").should("be.visible");
    names(["Philippes"]);
    link("Philippes").should("have.focus");
    cy.get(".cm-content").should("contain", "Paul quitta Troas pour Philippes.");
    file("Paul en Macédoine").should("contain", "Paul quitta Troas pour Philippes.").and("not.contain", "[[");
  });
});

// ---- ✕: hide a name for the whole Vault, with Undo (spec #515)

const hide = (name: string) => cy.get(`[data-testid=named-place-hide][data-target='${name}']`);
const toastWith = (text: string) => cy.contains("[data-sonner-toast]", text);
const hiddenLine = () => cy.get("[data-testid=named-places-hidden-toggle]");

describe("Hiding a Bible place named in the text", () => {
  it("hides the name in this and every other document of the Vault, the focus on the next row", () => {
    write("Paul en Macédoine", "Paul quitta Troas pour Philippes et Thessalonique.\n");
    names(["Philippes", "Thessalonique"]);
    hide("Philippes").should("have.attr", "aria-label", "Hide Philippes in this Vault").click();
    names(["Thessalonique"]);
    hide("Thessalonique").should("have.focus");
    toastWith("Philippes hidden for this Vault").should("be.visible");
    hiddenLine().should("have.text", "Hidden names (1)");
    // Counted for the line that brings it back, not offered.
    cy.bridge<{ places: unknown[]; hidden: string[] }>("named_places", { text: "Luc écrit Philippes." }).should(
      (r) => {
        expect(r.places).to.have.length(0);
        expect(r.hidden).to.deep.equal(["Philippes"]);
      },
    );
    write("Luc à Philippes", "Luc écrit Philippes et Bérée.\n");
    names(["Bérée"]);
  });

  it("brings the name back with Undo, the focus on its row", () => {
    write("Paul en Macédoine", "Paul quitta Troas pour Philippes et Thessalonique.\n");
    hide("Philippes").click();
    names(["Thessalonique"]);
    toastWith("Philippes hidden for this Vault").find("button").contains("Undo").click();
    names(["Philippes", "Thessalonique"]);
    hide("Philippes").should("have.focus");
    cy.bridge<{ hidden: string[] }>("named_places", { text: "Luc écrit Philippes." })
      .its("hidden")
      .should("deep.equal", []);
  });

  it("brings the name back with Undo on a phone, the side panel staying open under the toast", () => {
    cy.viewport(390, 844);
    write("Paul en Macédoine", "Paul quitta Troas pour Philippes et Thessalonique.\n");
    cy.get("[data-testid=toggle-panel]").click();
    hide("Philippes").click();
    names(["Thessalonique"]);
    toastWith("Philippes hidden for this Vault").find("button").contains("Undo").click();
    names(["Philippes", "Thessalonique"]);
    hide("Philippes").should("have.focus");
    // Open, not merely on screen while it closes.
    cy.get("[data-testid=right-panel]").closest("[data-state]").should("have.attr", "data-state", "open");
  });

  it("brings the name back with Undo in the document opened since, which offers it again", () => {
    cy.bridge("create_document", {
      docType: "note",
      title: "Luc à Philippes",
      fields: {},
      body: "Luc écrit Philippes et Bérée.\n",
    });
    write("Paul en Macédoine", "Paul quitta Troas pour Philippes et Thessalonique.\n");
    hide("Philippes").click();
    names(["Thessalonique"]);
    // Held open while another document is opened.
    toastWith("Philippes hidden for this Vault").trigger("mousemove");
    cy.openDoc("Luc à Philippes");
    cy.get(".cm-content").should("contain", "Luc écrit Philippes et Bérée.");
    names(["Bérée"]);
    toastWith("Philippes hidden for this Vault").find("button").contains("Undo").click();
    names(["Philippes", "Bérée"]);
    hide("Philippes").should("have.focus");
  });

  it("puts the focus on the reading mode button when Undo comes in a document read, not written", () => {
    cy.bridge("create_document", {
      docType: "note",
      title: "Luc à Philippes",
      fields: {},
      body: "Luc écrit Philippes et Bérée.\n",
    });
    write("Paul en Macédoine", "Paul quitta Troas pour Philippes et Thessalonique.\n");
    hide("Philippes").click();
    names(["Thessalonique"]);
    toastWith("Philippes hidden for this Vault").trigger("mousemove");
    cy.openDoc("Luc à Philippes");
    cy.get(".cm-content").should("contain", "Luc écrit Philippes et Bérée.");
    cy.get("[data-testid=reading-toggle]").click();
    group().should("not.exist");
    // The focus left on the page, as a click on the text in reading mode leaves it.
    cy.focused().blur();
    toastWith("Philippes hidden for this Vault").find("button").contains("Undo").click();
    cy.bridge<{ hidden: string[] }>("named_places", { text: "Luc écrit Philippes." })
      .its("hidden")
      .should("deep.equal", []);
    cy.get("[data-testid=reading-toggle]").should("have.focus");
  });

  it("says so when Undo cannot show the name again, and keeps it hidden", () => {
    write("Paul en Macédoine", "Paul quitta Troas pour Philippes et Thessalonique.\n");
    hide("Philippes").click();
    names(["Thessalonique"]);
    expectConsoleErrors("disk full");
    cy.answer("show_named_place", () => Promise.reject("disk full"));
    toastWith("Philippes hidden for this Vault").find("button").contains("Undo").click();
    toastWith("Could not show Philippes again: disk full").should("be.visible");
    names(["Thessalonique"]);
    hiddenLine().should("have.text", "Hidden names (1)");
  });

  it("puts the focus on the previous row when the last one is hidden", () => {
    write("Paul en Macédoine", "Paul quitta Troas pour Philippes et Thessalonique.\n");
    hide("Thessalonique").click();
    names(["Philippes"]);
    hide("Philippes").should("have.focus");
  });

  it("puts the focus on the group's header when the only row is hidden, the group showing just the line", () => {
    write("Paul en Macédoine", "Paul quitta Troas pour Philippes.\n");
    hide("Philippes").click();
    rows().should("not.exist");
    hiddenLine().should("contain", "Hidden names (1)");
    group().find("button").first().should("have.focus");
  });

  it("says so when the name cannot be hidden, and keeps the row", () => {
    write("Paul en Macédoine", "Paul quitta Troas pour Philippes.\n");
    expectConsoleErrors("disk full");
    cy.answer("hide_named_place", () => Promise.reject("disk full"));
    hide("Philippes").click();
    toastWith("disk full").should("be.visible");
    names(["Philippes"]);
    hide("Philippes").should("have.focus");
  });
});

// ---- "Hidden names (n)": bring a hidden name back (spec #515)

const show = (name: string) => cy.get(`[data-testid=named-place-show][data-target='${name}']`);
const hiddenNames = (expected: string[]) =>
  cy
    .get("[data-testid=named-place-hidden-name]")
    .should(($n) => expect([...$n].map((n) => n.textContent)).to.deep.equal(expected));
/** Hide `names` for the Vault, as ✕ does, before the app opens. */
const hidden = (...names: string[]) => names.forEach((name) => cy.bridge("hide_named_place", { name }));

describe("Bringing back a hidden Bible place", () => {
  it("asks again when a Paired Device hides or shows a name, only while the group is shown", () => {
    write("Paul en Macédoine", "Paul quitta Troas pour Philippes et Athènes.\n");
    names(["Philippes", "Athènes"]);
    let asked = 0;
    cy.answer("named_places", (_args, real) => {
      asked += 1;
      return real();
    });
    cy.get("[data-testid=reading-toggle]").click();
    group().should("not.exist");
    cy.engineEvent("config:changed", ["hidden-places.json"]);
    cy.wait(400); // past the panel's 180 ms wait
    cy.then(() => expect(asked).to.equal(0));
    cy.get("[data-testid=reading-toggle]").click();
    names(["Philippes", "Athènes"]);
    // Hidden on the other Device, then announced here.
    cy.then(() => (asked = 0));
    hidden("Philippes");
    cy.engineEvent("config:changed", ["hidden-places.json"]);
    names(["Athènes"]);
    cy.then(() => expect(asked).to.be.greaterThan(0));
  });

  it("counts the document's hidden names in a line at the bottom that opens and closes their list", () => {
    hidden("Philippes", "Thessalonique", "Bérée");
    write("Paul en Macédoine", "Paul quitta Troas pour Philippes, Thessalonique, Bérée et Athènes.\n");
    names(["Athènes"]);
    hiddenLine().should("have.text", "Hidden names (3)").and("have.attr", "aria-expanded", "false");
    cy.get("[data-testid=named-place-hidden]").should("not.exist");
    hiddenLine().click();
    hiddenLine().should("have.attr", "aria-expanded", "true");
    hiddenNames(["Philippes", "Thessalonique", "Bérée"]);
    show("Bérée").should("contain", "Show again").and("have.attr", "aria-label", "Show again: Bérée");
    hiddenLine().click();
    cy.get("[data-testid=named-place-hidden]").should("not.exist");
    hiddenLine().should("have.focus");
  });

  it("puts a name back in the group with Show again, the focus on its row", () => {
    hidden("Philippes", "Thessalonique");
    write("Paul en Macédoine", "Paul quitta Troas pour Philippes, Thessalonique et Athènes.\n");
    hiddenLine().click();
    show("Thessalonique").click();
    names(["Thessalonique", "Athènes"]);
    hide("Thessalonique").should("have.focus");
    hiddenLine().should("have.text", "Hidden names (1)");
    hiddenNames(["Philippes"]);
    cy.bridge<{ hidden: string[] }>("named_places", { text: "Thessalonique." }).its("hidden").should("deep.equal", []);
  });

  it("takes the line away with the last hidden name, the focus still on the restored row", () => {
    hidden("Philippes");
    write("Paul en Macédoine", "Paul quitta Troas pour Philippes et Athènes.\n");
    hiddenLine().click();
    show("Philippes").click();
    names(["Philippes", "Athènes"]);
    hiddenLine().should("not.exist");
    hide("Philippes").should("have.focus");
  });

  it("shows just the line when every suggestion is hidden, and brings a name back from it", () => {
    hidden("Philippes", "Thessalonique");
    write("Paul en Macédoine", "Paul quitta Troas pour Philippes et Thessalonique.\n");
    group().should("contain", "Bible places");
    rows().should("not.exist");
    group().find("[data-testid=named-places-count]").should("not.exist");
    hiddenLine().should("have.text", "Hidden names (2)").click();
    show("Philippes").click();
    names(["Philippes"]);
    hide("Philippes").should("have.focus");
  });

  it("puts the focus on the group's header when the text no longer names the restored name, and leaves it there", () => {
    hidden("Philippes");
    write("Paul en Macédoine", "Paul quitta Troas pour Philippes et Athènes.\n");
    // The text moved on while the name was being shown: the answer after the show leaves it out.
    let without = true;
    type Answer = { places: { name: string }[]; hidden: string[] };
    cy.answer("named_places", (_args, real) => {
      const a = real() as Answer;
      return without ? { ...a, places: a.places.filter((p) => p.name !== "Philippes") } : a;
    });
    hiddenLine().click();
    show("Philippes").click();
    hiddenLine().should("not.exist");
    names(["Athènes"]);
    group().find("button").first().should("have.focus");
    // A later answer that offers it does not take the focus from the text.
    cy.then(() => (without = false));
    cy.get(".cm-content").click().type("{end} Amen.");
    names(["Philippes", "Athènes"]);
    cy.get(".cm-content").should("have.focus");
  });

  it("says so when the name cannot be shown again, and keeps it in the list", () => {
    hidden("Philippes");
    write("Paul en Macédoine", "Paul quitta Troas pour Philippes et Athènes.\n");
    expectConsoleErrors("disk full");
    cy.answer("show_named_place", () => Promise.reject("disk full"));
    hiddenLine().click();
    show("Philippes").click();
    toastWith("Could not show Philippes again: disk full").should("be.visible");
    names(["Athènes"]);
    hiddenNames(["Philippes"]);
    show("Philippes").should("have.focus");
  });
});
