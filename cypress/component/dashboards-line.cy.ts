// The Dashboards line on a Source's and a Subject's page (spec #634, ticket
// #637): every Dashboard with a card about the page, each opening it. With
// none, the line still stands and offers New Dashboard alone; with many, it
// scrolls in place rather than push the page's own content down. New
// Dashboard (#638), from the line or the Commands, makes one named after the
// page with a single List card of its Notes and Clippings, and opens it.
import { VAULT } from "../support/engine";
import { dashboardAbout, dashboardWith } from "../support/dashboards";

type Doc = { id: string; path: string; title: string; type: string };
type Card = { kind: string; choices: Record<string, unknown> };

const dashboardsTitled = (title: string) =>
  cy.query<Doc[]>({ kind: "list", docType: "dashboard" }).then((docs) => docs.filter((d) => d.title === title));
const cardsOf = (d: Doc) =>
  cy
    .task<string>("file:read", `${VAULT}/${d.path.replace(/\.md$/, ".dashboard.json")}`)
    .then((t) => (JSON.parse(t) as { page: string; cards: Card[] }));
/** The new Dashboard is open, its title focused. */
const openedDashboard = (title: string) => {
  cy.get("[data-testid=dashboard-page]").should("be.visible");
  cy.get("[data-testid=dashboard-page] [data-testid=doc-title]").should("have.value", title).and("have.focus");
};

const SOURCE = "Jesus, the Way";
const SUBJECT = "Endurance";

/** Open the page of a Book, a Chapter or a Verse through Open a Passage. */
function openPassage(passage: string) {
  cy.runCommand("Open a Passage");
  cy.get("[data-testid=goto-passage] input").type(`${passage}{enter}`);
  cy.hubTitle(passage);
}

const paneAt = (i: number) => `[data-testid=pane][data-pane=${i}]`;
const line = () => cy.get("[data-testid=hub-dashboards]");
const titles = (expected: string[]) =>
  cy
    .get("[data-testid=hub-dashboard]")
    .should(($r) => expect([...$r].map((r) => r.textContent?.trim())).to.deep.equal(expected));

describe("Dashboards line", () => {
  beforeEach(() => cy.openApp());

  it("offers New Dashboard alone on a Source's and a Subject's page with none", () => {
    for (const page of [SOURCE, SUBJECT]) {
      cy.openDoc(page);
      line().should("be.visible");
      cy.get("[data-testid=hub-dashboard-new]").should("be.visible").and("contain", "New Dashboard");
      cy.get("[data-testid=hub-dashboard]").should("not.exist");
    }
  });

  it("New Dashboard from a Source's page makes one named after it, with one List card of it, opens it, then lists it", () => {
    // Looked up before: the new Dashboard has the Source's title.
    cy.docByTitle<Doc>(SOURCE).as("source");
    cy.openDoc(SOURCE);
    cy.get("[data-testid=hub-dashboard-new]").click();
    openedDashboard(SOURCE);
    cy.get("[data-testid=dashboard-card]").should("have.length", 1);
    cy.get("[data-testid=list-card-item]").should("have.length.greaterThan", 0);
    cy.get<Doc>("@source").then((source) =>
      dashboardsTitled(SOURCE).then((found) => {
        expect(found, "Dashboards named after the Source").to.have.length(1);
        cardsOf(found[0]).then((f) => {
          expect(f.cards, "one card, nothing else").to.have.length(1);
          expect(f.cards[0].kind).to.equal("list");
          expect(f.cards[0].choices).to.include({ source: source.id, sourceTitle: SOURCE });
          expect(f.cards[0].choices.kinds).to.deep.equal(["note", "clipping"]);
          expect(f.cards[0].choices).not.to.have.property("subject");
        });
      }),
    );
    cy.runCommand("Back");
    cy.hubTitle(SOURCE);
    titles([SOURCE]);
    cy.get("[data-testid=hub-dashboard-new]").should("be.visible");
  });

  it("New Dashboard about this page is a Command on a Subject's page, set to that Subject", () => {
    cy.docByTitle<Doc>(SUBJECT).as("subject");
    cy.openDoc(SUBJECT);
    cy.runCommand("New Dashboard about this page");
    openedDashboard(SUBJECT);
    cy.get<Doc>("@subject").then((subject) =>
      dashboardsTitled(SUBJECT).then((found) => {
        expect(found).to.have.length(1);
        cardsOf(found[0]).then((f) => {
          expect(f.cards).to.have.length(1);
          expect(f.cards[0].kind).to.equal("list");
          expect(f.cards[0].choices).to.include({ subject: subject.id, subjectTitle: SUBJECT });
          expect(f.cards[0].choices.kinds).to.deep.equal(["note", "clipping"]);
        });
      }),
    );
  });

  it("is not a Command on a Note's page", () => {
    cy.openDoc("Gethsemane and prayer");
    cy.palette(">New Dashboard");
    cy.get("[data-testid=palette]").should("contain", "New Dashboard").and("not.contain", "New Dashboard about this page");
  });

  it("makes a second Dashboard with the same name in a file of its own", () => {
    cy.openDoc(SUBJECT);
    cy.get("[data-testid=hub-dashboard-new]").click();
    openedDashboard(SUBJECT);
    cy.runCommand("Back");
    cy.hubTitle(SUBJECT);
    cy.get("[data-testid=hub-dashboard-new]").click();
    openedDashboard(SUBJECT);
    dashboardsTitled(SUBJECT).then((found) => {
      expect(found).to.have.length(2);
      expect(found[0].path).not.to.equal(found[1].path);
    });
    cy.runCommand("Back");
    titles([SUBJECT, SUBJECT]);
  });

  it("makes one Dashboard however quickly New Dashboard is pressed twice", () => {
    cy.openDoc(SUBJECT);
    cy.get("[data-testid=hub-dashboard-new]").dblclick();
    openedDashboard(SUBJECT);
    cy.runCommand("Back");
    titles([SUBJECT]);
    dashboardsTitled(SUBJECT).should("have.length", 1);
  });

  it("leaves no Dashboard behind when its card cannot be saved, the focus staying on New Dashboard", () => {
    cy.answer("save_dashboard", () => Promise.reject("disk full"));
    cy.openDoc(SOURCE);
    cy.get("[data-testid=hub-dashboard-new]").click();
    cy.contains("[data-sonner-toast]", "disk full").should("be.visible");
    dashboardsTitled(SOURCE).should("have.length", 0);
    cy.hubTitle(SOURCE);
    cy.get("[data-testid=hub-dashboard]").should("not.exist");
    cy.get("[data-testid=hub-dashboard-new]").should("have.focus");
  });

  it("moves the focus to the new Dashboard, not to one of the same name open in the other Pane", () => {
    cy.openDoc(SUBJECT);
    cy.get("[data-testid=hub-dashboard-new]").click();
    openedDashboard(SUBJECT);
    cy.runCommand("Back");
    cy.hubTitle(SUBJECT);
    cy.get("[data-testid=hub-dashboard]").click({ metaKey: true });
    cy.get(`${paneAt(1)} [data-testid=dashboard-page] [data-testid=doc-title]`).should("have.value", SUBJECT);
    cy.get(`${paneAt(0)} [data-testid=hub-dashboard-new]`).click();
    cy.get(`${paneAt(0)} [data-testid=dashboard-page] [data-testid=doc-title]`)
      .should("have.value", SUBJECT)
      .and("have.focus");
  });

  it("lists every Dashboard with a card about the page, by title, and opens one", () => {
    dashboardAbout("Reading the Way", SOURCE);
    cy.docByTitle<Doc>(SOURCE).then((s) => dashboardWith("A page open", "document", { page: s.id }));
    // About another page, or only naming the Source's title: not listed.
    dashboardAbout("Elsewhere", SUBJECT);
    dashboardWith("Titled only", "list", { sourceTitle: SOURCE, tags: ["prayer"] });
    cy.openApp();
    cy.openDoc(SOURCE);
    titles(["A page open", "Reading the Way"]);
    cy.get("[data-testid=hub-dashboards-none]").should("not.exist");
    cy.contains("[data-testid=hub-dashboard]", "Reading the Way").click();
    cy.get("[data-testid=dashboard-page]").should("be.visible");
    // The line went with the Source's page: the focus lands on the Dashboard's title.
    cy.get("[data-testid=dashboard-page] [data-testid=doc-title]").should("have.value", "Reading the Way").and("have.focus");

    cy.openDoc(SUBJECT);
    titles(["Elsewhere"]);
  });

  it("lists the Dashboards about a Verse's page, with no New Dashboard there, and stays off a Chapter with none", () => {
    // A Verse is a Subject, but no List card takes it: a Document card set to its page does.
    cy.bridge<Doc>("ensure_scripture_page", { book: 43, chapter: 14, verse: 6 }).then((v) =>
      dashboardWith("The way, the truth", "document", { page: v.id }),
    );
    cy.openApp();
    openPassage("John 14:6");
    titles(["The way, the truth"]);
    cy.get("[data-testid=hub-dashboard-new]").should("not.exist");
    cy.palette(">New Dashboard");
    cy.get("[data-testid=palette]").should("not.contain", "New Dashboard about this page");
    cy.focused().type("{esc}");
    cy.get("[data-testid=palette]").should("not.exist");

    // With none about it, the line would only say "Dashboards": it is not shown.
    openPassage("John 14");
    cy.get("[data-testid=hub-page]").should("be.visible");
    cy.get("[data-testid=hub-dashboards]").should("not.exist");
  });

  it("is not on a Note's page", () => {
    cy.openDoc("Gethsemane and prayer");
    cy.get("[data-testid=hub-dashboards]").should("not.exist");
  });

  it("keeps many Dashboards in a short line that scrolls, the page's content right under it", () => {
    for (let i = 1; i <= 14; i++) dashboardAbout(`Study of endurance, part ${i}`, SUBJECT);
    cy.openApp();
    cy.viewport(390, 844);
    cy.openDoc(SUBJECT);
    cy.get("[data-testid=hub-dashboard]").should("have.length", 14);
    cy.get("[data-testid=hub-dashboards-list]").should(($l) => {
      const l = $l[0];
      expect(l.getBoundingClientRect().height, "the line's height").to.be.lessThan(120);
      expect(l.scrollHeight, "what it holds").to.be.greaterThan(l.clientHeight);
    });
  });
});
