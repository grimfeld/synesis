// The Events Lane's titles and the Event lines (spec #384): each Event shows
// its title under its mark, on up to three lines; two or three close Events
// list their titles together, more show a count that opens as a Cluster. An
// Event's line crosses the rows only while it is pointed at or picked, unless
// Event lines (in Filter) draws them all; that starts off and is remembered.
import { eventCard, eventsLane, plot } from "../support/timeline";

const title = `${eventsLane} [data-testid=tl-events-title]`;
const count = `${eventsLane} [data-testid=tl-event-count]`;
const line = "[data-testid=tl-event-line]";

describe("Timeline Events Lane", () => {
  beforeEach(() => {
    cy.openApp();
    cy.get("[data-testid=nav-timeline]").click();
    cy.get(`${eventsLane} [data-testid=tl-mark]`).should("have.length.greaterThan", 1);
  });
  // Event lines is a Device setting, which outlives a test.
  afterEach(() => {
    cy.bridge("set_timeline_filters", { hiddenTypes: [], inView: true, eventLines: false });
  });

  it("shows each Event's title under the Events Lane, on up to three lines", () => {
    cy.get(title).should("have.length.greaterThan", 1);
    cy.get(title).each(($t) => {
      const lines = $t.find("[data-testid=tl-events-title-line]");
      expect(lines.length, "one to three lines").to.be.within(1, 3);
      expect($t.text().trim(), "a title").not.to.equal("");
    });
    // An Event alone keeps its whole title, wrapped rather than cut.
    cy.get(`${eventsLane} [data-testid=tl-event-titles][data-together=1] [data-testid=tl-events-title]`)
      .first()
      .then(($t) => {
        const id = $t.attr("data-doc");
        // The mark says the title, then its Date.
        const said = Cypress.$(`${eventsLane} [data-testid=tl-mark][data-doc=${id}]`).attr("aria-label") ?? "";
        const words = $t.find("[data-testid=tl-events-title-line]").map((_, l) => l.textContent).get().join(" ");
        if (words.endsWith("…")) expect(said.startsWith(words.slice(0, -1).trimEnd())).to.equal(true);
        else expect(said.startsWith(`${words}, `), `${said} starts with ${words}`).to.equal(true);
      });
    // A title picks its Event.
    cy.get(title)
      .first()
      .invoke("attr", "data-doc")
      .then((id) => {
        cy.get(title).first().click({ force: true });
        cy.get(eventCard).should("have.attr", "data-event", id);
        cy.get("[data-testid=tl-event-close]").click();
      });
  });

  it("shows a count, such as \"8 Events\", for more than three close Events, which opens as a Cluster", () => {
    // Zoomed out to the whole Vault, the Events crowd.
    cy.get("[data-testid=tl-zoom-out]").click().click().click();
    cy.get(count)
      .should("have.length.greaterThan", 0)
      .first()
      .then(($c) => {
        const n = Number($c.attr("data-count"));
        expect(n, "more than three").to.be.greaterThan(3);
        expect($c.text().trim()).to.equal(`${n} Events`);
        // A screen reader hears what it shows first, then the Events' names.
        expect($c.attr("aria-label")).to.match(new RegExp(`^${n} Events: .+`));
        // Its Events' titles are not drawn too.
        for (const id of ($c.attr("data-docs") ?? "").split(" "))
          expect(Cypress.$(`${title}[data-doc=${id}]`).length, `no title for ${id}`).to.equal(0);
      });
    cy.get(plot).then(($svg) => {
      const before = $svg.attr("data-from");
      cy.get(count).first().click({ force: true });
      // As a Cluster does: zoomed apart, or listed when no zoom can.
      cy.get(plot).should(($after) => {
        const listed = Cypress.$("[data-testid=tl-cluster-card]").length > 0;
        expect(listed || $after.attr("data-from") !== before, "zoomed or listed").to.equal(true);
      });
    });
  });

  it("moves the keyboard focus to the Timeline when moving the years takes the focused count away", () => {
    cy.get("[data-testid=tl-zoom-out]").click();
    // Half the widest view: crowded enough for a count, with room to move.
    cy.get("[data-testid=tl-zoom-in]").click();
    cy.get(count).first().then(($c) => {
      const el = $c[0];
      cy.wrap(Cypress.$(el)).focus().should("have.focus");
      // On through the years until that count is drawn no more.
      const onUntilGone = (left: number): void => {
        if (!el.isConnected) return;
        expect(left, "the count gone at last").to.be.greaterThan(0);
        cy.wrap(Cypress.$(el)).should("have.focus").type("{rightarrow}");
        cy.then(() => onUntilGone(left - 1));
      };
      onUntilGone(80);
      cy.get("[data-testid=timeline]").should("have.focus");
    });
  });

  it("draws an Event's line only while it is pointed at or picked, all with Event lines on, and remembers it", () => {
    cy.get(line).should("not.exist");
    // An Event with a mark of its own and a title.
    cy.get(title)
      .then(($t) => {
        const id = [...$t]
          .map((el) => el.getAttribute("data-doc"))
          .find((d) => Cypress.$(`${eventsLane} [data-testid=tl-mark][data-doc=${d}]`).length > 0);
        expect(id, "an Event alone with its title").to.be.a("string");
        cy.get(`${eventsLane} [data-testid=tl-mark][data-doc=${id}]`).as("mark");
        return cy.wrap(id as string);
      })
      .then((id) => {
        // Pointed at with a mouse: that Event's line, and only it.
        cy.get("@mark").trigger("pointerover", { force: true, pointerType: "mouse" });
        cy.get(line).should("have.length", 1).and("have.attr", "data-doc", id);
        cy.get("@mark").trigger("pointerout", { force: true, pointerType: "mouse" });
        cy.get(line).should("not.exist");
        // Its title points at it too.
        cy.get(`${title}[data-doc=${id}]`).trigger("pointerover", { force: true, pointerType: "mouse" });
        cy.get(line).should("have.length", 1).and("have.attr", "data-doc", id);
        cy.get(`${title}[data-doc=${id}]`).trigger("pointerout", { force: true, pointerType: "mouse" });
        cy.get(line).should("not.exist");
        // Picked: its line stays while the card is open.
        cy.get("@mark").click({ force: true });
        cy.get(eventCard).should("have.attr", "data-event", id);
        cy.get(line).should("have.length", 1).and("have.attr", "data-doc", id);
        cy.get("[data-testid=tl-event-close]").click();
        cy.get(line).should("not.exist");
      });
    // Event lines draws them all, and stays on across a restart.
    cy.get("[data-testid=tl-display]").click();
    cy.get("[data-testid=tl-event-lines-toggle]").should("not.be.checked").check();
    cy.get(line).should("have.length.greaterThan", 1);
    cy.openApp();
    cy.get("[data-testid=nav-timeline]").click();
    cy.get(line).should("have.length.greaterThan", 1);
    cy.get("[data-testid=tl-display]").click();
    cy.get("[data-testid=tl-event-lines-toggle]").should("be.checked").uncheck();
    cy.get(line).should("not.exist");
  });
});
