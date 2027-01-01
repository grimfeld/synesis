// What the card holds (#437): only what the Vault records, each part left out
// when it has nothing in it; a long part shows a few and "Show more"; every
// Event, Character and Journey named opens its page.
import { card, openMap, pin } from "../support/mapPage";

describe("Map: what a Place's card holds", () => {
  beforeEach(() => cy.openApp());

  const part = (name: string) => card().find(`[data-testid=map-pin-card-${name}]`);
  const titlesOf = (sel: string) =>
    card()
      .find(sel)
      .then(($rows) => [...$rows].map((r) => r.querySelector("button")!.textContent));

  it("lists Jerusalem's Events in date order, a few and Show more, and the card scrolls", () => {
    openMap();
    pin("Jerusalem").click({ force: true });
    // Its page has no prose: no first lines.
    card().find("[data-testid=map-pin-card-excerpt]").should("not.exist");
    titlesOf("[data-testid=map-pin-card-event]").should("deep.equal", [
      "David king over all Israel",
      "Solomon's temple built",
      "Destruction of Jerusalem by Babylon",
      "Return from exile",
      "Death of Jesus",
    ]);
    part("events").find("[data-testid=map-pin-card-event-when]").first().should("have.text", "1070 BCE");
    part("events").find("[data-testid=map-pin-card-event-when]").eq(1).should("have.text", "1034 BCE – 1027 BCE");
    // Every button is at least 24px tall, a finger's or a pointer's target.
    part("events").find("button").each(($b) => expect($b[0].getBoundingClientRect().height).to.be.at.least(24));
    part("events").find("[data-testid=map-pin-card-more]").should("have.text", "Show 2 more").click();
    part("events").find("[data-testid=map-pin-card-more]").should("not.exist");
    titlesOf("[data-testid=map-pin-card-event]").should("have.length", 7);
    // The focus on the first Event it showed, never on <body>.
    card().find("[data-testid=map-pin-card-event]").eq(5).find("button").should("have.focus").and("have.text", "Pentecost 33");
    // Longer than the Map leaves it: it scrolls.
    card().should(($c) => expect($c[0].scrollHeight).to.be.greaterThan($c[0].clientHeight));
  });

  it("lists every Character tied to it with how and when, without a Period", () => {
    openMap();
    pin("Jerusalem").click({ force: true });
    const ways = (title: string) =>
      cy.docByTitle(title).then((c) => card().find(`[data-testid=map-pin-card-character][data-id="${c.id}"] [data-testid=map-pin-card-tie]`));
    ways("Isaiah").should("have.length", 1).and("have.attr", "data-kind", "lived").and("have.text", "Lived here");
    ways("Jesus").first().should("have.attr", "data-kind", "died").and("have.text", "Died here · 14 Nisan 33 CE");
    cy.docByTitle("Death of Jesus").then((e) =>
      ways("Jesus").find(`[data-testid=map-pin-card-tie-event][data-id="${e.id}"]`).should("have.text", "Death of Jesus"),
    );
    // Brought there by an Event alone.
    ways("Solomon").should("have.attr", "data-kind", "event");
  });

  it("limits the Events and Characters to the Period's years", () => {
    openMap();
    cy.get("[data-testid=period]").click();
    cy.get("[data-testid=period-from]").type("1100");
    cy.get("[data-testid=period-to]").type("1000");
    cy.closePopover();
    pin("Jerusalem").click({ force: true });
    titlesOf("[data-testid=map-pin-card-event]").should("deep.equal", ["David king over all Israel", "Solomon's temple built"]);
    titlesOf("[data-testid=map-pin-card-character]").should("deep.equal", ["David", "Solomon"]);
  });

  it("counts the documents that mention it, names their Books and the Journeys that stop there", () => {
    openMap();
    pin("Jerusalem").click({ force: true });
    card().find("[data-testid=map-pin-card-mention-count]").invoke("text").should("match", /^Mentioned in \d+ documents$/);
    card().find("[data-testid=map-pin-card-book]").should("have.length.greaterThan", 0);
    titlesOf("[data-testid=map-pin-card-journey]").should("deep.equal", ["Paul's second missionary journey", "The Exodus route"]);
  });

  it("shows the first lines of the page, and leaves out the parts with nothing in them", () => {
    openMap();
    // A region, so its name opens it.
    cy.contains("[data-testid=map] [data-testid=map-pin]", "Patmos").find(".map-name").click({ force: true });
    card().find("[data-testid=map-pin-card-title]").should("have.text", "Patmos");
    card().find("[data-testid=map-pin-card-excerpt]").should("contain", "Island of John's exile");
    // No Journey stops there.
    card().find("[data-testid=map-pin-card-journeys]").should("not.exist");
  });

  it("never shows the previous Place's first lines on the next card", () => {
    openMap();
    cy.contains("[data-testid=map] [data-testid=map-pin]", "Patmos").find(".map-name").click({ force: true });
    card().find("[data-testid=map-pin-card-excerpt]").should("contain", "Island of John's exile");
    // Everything put into the page from now on, however briefly.
    const added: string[] = [];
    cy.document().then((doc) =>
      new doc.defaultView!.MutationObserver((records) => {
        for (const r of records) for (const n of r.addedNodes) added.push(n.textContent ?? "");
      }).observe(doc.body, { childList: true, subtree: true }),
    );
    pin("Jerusalem").click({ force: true });
    cy.docByTitle("Jerusalem").then((p) => card().should("have.attr", "data-id", p.id));
    part("events").should("exist");
    cy.wrap(added).should((texts) => expect(texts.join(" ")).not.to.contain("Island of John's exile"));
  });

  it("on a region's card, takes in the Places inside its Border", () => {
    openMap();
    cy.contains("[data-testid=map] [data-testid=map-pin]", "Judah").find(".map-name").click({ force: true });
    card().find("[data-testid=map-pin-card-title]").should("have.text", "Judah");
    // Isaiah names Jerusalem, inside Judah's Border.
    cy.docByTitle("Isaiah").then((c) =>
      card().find(`[data-testid=map-pin-card-character][data-id="${c.id}"] [data-testid=map-pin-card-tie]`).should("have.text", "Lived in Jerusalem"),
    );
    part("events").find("[data-testid=map-pin-card-event]").should("have.length.greaterThan", 0);
  });

  it("opens the page of an Event, a Character and a Journey named on it", () => {
    for (const [sel, title] of [
      ["map-pin-card-event", "Return from exile"],
      ["map-pin-card-character", "Isaiah"],
      ["map-pin-card-journey", "The Exodus route"],
    ]) {
      openMap();
      pin("Jerusalem").click({ force: true });
      card().find(`[data-testid=${sel}] button`).contains(title).click();
      card().should("not.exist");
      cy.hubTitle(title);
    }
  });
});
