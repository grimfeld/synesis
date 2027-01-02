// Walks the Dashboards Tutorial (docs/tutorials/dashboards.en.md) step by
// step, doing what each step says, so a change to Dashboards that outdates the
// Tutorial fails here (PLAN §25.13). It is also the spec's one e2e case
// (spec #614): make a Dashboard, leave its page, find it again from the sidebar;
// and, since spec #615, give it a Document card and arrange it; since spec
// #616, a List card, which shows a new matching Note by itself; since spec
// #627, a Map card set up on a Place; since spec #628, a Timeline card set
// up on a Person; since spec #635, a List card set to one
// Source, with a Note written in its quick box; since spec #634, one started
// from a Source's page; since spec #636, a pinned card, folded and opened on a
// phone.
import { drawnSelector, mapSettledAt } from "../../support/map";
import { until } from "../../support/until";
import { vaultFile } from "../../support/vault";

type CardsFile = { page: string; cards: { id: string; kind: string; x: number; y: number; w: number; h: number; choices: Record<string, unknown> }[] };

/** The Dashboard's cards file, read once it holds what `ok` asks for. */
function cardsSaved(path: string, what: string, ok: (f: CardsFile) => boolean) {
  const file = vaultFile(path.replace(/\.md$/, ".dashboard.json"));
  return until(
    what,
    () => cy.task<string | null>("file:read", file),
    (text) => {
      try {
        return !!text && ok(JSON.parse(text) as CardsFile);
      } catch {
        return false;
      }
    },
  ).then((text) => JSON.parse(text as string) as CardsFile);
}

const card = () => cy.get("[data-testid=dashboard-card]");
const docCard = () => cy.get("[data-testid=dashboard-card][data-kind=document]");
const mapCard = () => cy.get("[data-testid=dashboard-card][data-kind=map]");
const timelineCard = () => cy.get("[data-testid=dashboard-card][data-kind=timeline]");
const listCard = () => cy.get("[data-testid=dashboard-card][data-kind=list]");

describe("Tutorial: Dashboards", () => {
  beforeEach(() => cy.openApp());

  it("can be followed to the end: a Dashboard made, given a Document card, a Map card and a Timeline card, arranged, given two List cards, one written into, and found again from the sidebar", () => {
    // The Dashboards list lists this Tutorial.
    cy.get("[data-testid=nav-dashboards]").click();
    cy.get("[data-testid=dashboards]").should("be.visible");
    cy.openTutorial("dashboards");

    // 1. The list, then New Dashboard: it opens.
    cy.tutorialStep(0);
    cy.tutorialCommand("nav.dashboards");
    cy.get("[data-testid=dashboards-row]").should("contain", "The night in Gethsemane");
    cy.tutorialCommand("create.dashboard");
    cy.get("[data-testid=new-doc-form] [data-testid=new-doc-title]").type("The life of Moses");
    cy.get("[data-testid=submit-doc]").click();
    cy.get("[data-testid=dashboard-page]").should("be.visible");
    cy.get("[data-testid=doc-title]").should("have.value", "The life of Moses");
    cy.tutorialNext();

    // 2. The introduction, written in Edit; outside Edit it reads as text.
    cy.tutorialStep(1);
    cy.get("[data-testid=dashboard-intro]").should("not.exist");
    cy.get("[data-testid=dashboard-edit]").click();
    cy.get("[data-testid=dashboard-intro] .cm-content").click().type("From Egypt to Mount Nebo (Deuteronomy 34:1).");
    cy.get("[data-testid=dashboard-edit]").click().should("have.attr", "aria-pressed", "false");
    cy.get("[data-testid=dashboard-intro]").should("contain", "From Egypt to Mount Nebo");
    cy.tutorialNext();

    // 3. Add card, Document, Set up: pick a page; the card shows it, read only,
    // named after it, and outside Edit the name opens the page.
    cy.tutorialStep(2);
    cy.docByTitle("Gethsemane and prayer").then((note) => {
      cy.get("[data-testid=dashboard-edit]").click().should("have.attr", "aria-pressed", "true");
      cy.get("[data-testid=dashboard-add-card]").click();
      cy.get("[data-testid=dashboard-add-kind-document]").click();
      card().should("have.length", 1).find("[data-testid=card-not-set-up] [data-testid=card-setup]").click();
      card().find("[data-testid=document-card-picker]").should("have.focus").type("Gethsemane and");
      card().find(`[data-testid=picker-option][data-id="${note.id}"]`).click();
      card().find("[data-testid=document-card] .cm-content").should("contain", "prayed three times").and("have.attr", "contenteditable", "false");
    });
    cy.get("[data-testid=dashboard-edit]").click().should("have.attr", "aria-pressed", "false");
    card().find("[data-testid=card-title]").should("contain", "Gethsemane and prayer").click();
    cy.get("[data-testid=doc-title]").should("have.value", "Gethsemane and prayer");
    cy.tutorialCommand("nav.back");
    cy.get("[data-testid=dashboard-page] [data-testid=doc-title]").should("have.value", "The life of Moses");
    cy.tutorialNext();

    // 4. Add card, Map, Set up: a Place chosen and saved; the card shows it,
    // a picture until clicked, then a live map with its pin; Enlarge and back.
    cy.tutorialStep(3);
    cy.docByTitle("Gethsemane").then((garden) => {
      cy.get("[data-testid=dashboard-edit]").click().should("have.attr", "aria-pressed", "true");
      cy.get("[data-testid=dashboard-add-card]").click();
      cy.get("[data-testid=dashboard-add-kind-map]").click();
      card().should("have.length", 2);
      mapCard().find("[data-testid=card-not-set-up] [data-testid=card-setup]").click();
      mapCard().find("[data-testid=map-card-save]").should("be.disabled");
      mapCard().find("[data-testid=map-card-places-search]").type("Gethsemane");
      mapCard().find(`[data-testid=map-card-place-option][data-id="${garden.id}"]`).click();
      mapCard().find("[data-testid=map-card-save]").should("be.enabled").click();
      mapCard().find("[data-testid=map-card-chip]").should("have.length", 1).and("contain", "Gethsemane");
      cy.get("[data-testid=dashboard-edit]").click().should("have.attr", "aria-pressed", "false");
      mapCard().find("[data-testid=map-card-wake]").click();
      mapCard().find("[data-testid=map-card-map]").should("have.attr", "data-phase", "live");
      mapSettledAt("[data-testid=dashboard-card][data-kind=map] [data-testid=map]");
      cy.get(drawnSelector(garden.id, "[data-testid=dashboard-card][data-kind=map] [data-testid=map]")).should("exist");
      mapCard().find("[data-testid=map-card-enlarge]").click();
      cy.get("[data-testid=map-card-enlarged]").should("be.visible").find("[data-testid=map-card-enlarged-close]").click();
      cy.get("[data-testid=map-card-enlarged]").should("not.exist");
      mapCard().find("[data-testid=map-card-enlarge]").should("have.focus");
      cy.docByTitle("The life of Moses").then((d) =>
        cardsSaved(d.path, "the Map card set up", (f) => f.cards.some((c) => c.kind === "map" && (c.choices.places as string[] | undefined)?.[0] === garden.id)),
      );
    });
    cy.tutorialNext();

    // 5. Add card, Timeline, Set up: a Person chosen and saved; their row
    // alone, picked without Edit and opened from the pick, then Back; zoomed
    // from the keyboard; Enlarge and back.
    cy.tutorialStep(4);
    cy.docByTitle("Moses").then((moses) => {
      cy.get("[data-testid=dashboard-edit]").click().should("have.attr", "aria-pressed", "true");
      cy.get("[data-testid=dashboard-add-card]").click();
      cy.get("[data-testid=dashboard-add-kind-timeline]").click();
      card().should("have.length", 3);
      timelineCard().find("[data-testid=card-not-set-up] [data-testid=card-setup]").click();
      timelineCard().find("[data-testid=timeline-card-save]").should("be.disabled");
      timelineCard().find("[data-testid=timeline-card-characters-search]").type("Moses");
      timelineCard().find(`[data-testid=timeline-card-character-option][data-id="${moses.id}"]`).click();
      timelineCard().find("[data-testid=timeline-card-save]").should("be.enabled").click();
      timelineCard().find("[data-testid=timeline-card-chip]").should("have.length", 1).and("contain", "Moses");
      // Two rows taller, so his row shows under the years and the Events (step 6 says how).
      timelineCard().find("[data-testid=card-resize]").focus();
      cy.focused().type("{downarrow}{downarrow}");
      cy.get("[data-testid=dashboard-edit]").click().should("have.attr", "aria-pressed", "false");
      timelineCard().find("[data-testid=tl-subject]").should("have.length", 1).and("have.attr", "data-subject", moses.id);
      timelineCard().find(`[data-testid=tl-subject][data-subject="${moses.id}"] [data-testid=tl-subject-name]`).click();
      timelineCard().find("[data-testid=tl-pick-hub]").click();
      cy.hubTitle("Moses");
      cy.tutorialCommand("nav.back");
      cy.get("[data-testid=dashboard-page] [data-testid=doc-title]").should("have.value", "The life of Moses");
      timelineCard()
        .find("[data-testid=tl-body-plot]")
        .then(($p) => {
          const before = `${$p.attr("data-from")}..${$p.attr("data-to")}`;
          timelineCard().find("[data-testid=timeline]").focus();
          cy.focused().type("+");
          timelineCard().find("[data-testid=tl-body-plot]").should(($q) => expect(`${$q.attr("data-from")}..${$q.attr("data-to")}`).not.to.equal(before));
        });
      timelineCard().find("[data-testid=timeline-card-enlarge]").click();
      cy.get("[data-testid=timeline-card-enlarged]").should("be.visible").find("[data-testid=tl-subject]").should("have.attr", "data-subject", moses.id);
      cy.get("[data-testid=timeline-card-enlarged-close]").click();
      cy.get("[data-testid=timeline-card-enlarged]").should("not.exist");
      timelineCard().find("[data-testid=timeline-card-enlarge]").should("have.focus");
      cy.docByTitle("The life of Moses").then((d) =>
        cardsSaved(d.path, "the Timeline card set up", (f) =>
          f.cards.some((c) => c.kind === "timeline" && (c.choices.characters as string[] | undefined)?.[0] === moses.id),
        ),
      );
    });
    cy.tutorialNext();

    // 6. Arrange it in Edit: on a computer the grip and the corner take the
    // arrow keys (a drag does the same); removed, Undo puts it back whole.
    cy.tutorialStep(5);
    cy.get("[data-testid=dashboard-edit]").click();
    cy.get("[data-testid=dashboard-grid]").should("have.attr", "data-layout", "grid");
    docCard().find("[data-testid=card-move]").focus();
    cy.focused().type("{rightarrow}");
    docCard().find("[data-testid=card-resize]").focus();
    cy.focused().type("{downarrow}");
    cy.docByTitle("The life of Moses").then((d) => {
      const doc = (f: CardsFile) => f.cards.find((c) => c.kind === "document");
      cardsSaved(d.path, "the card moved and made taller", (f) => doc(f)?.x === 1 && doc(f)?.h === 3);
      docCard().find("[data-testid=card-remove]").click();
      docCard().should("not.exist");
      cy.get("[data-sonner-toast] [data-action]").click();
      docCard().should("have.length", 1).find("[data-testid=document-card]").should("contain", "prayed three times");
      cardsSaved(d.path, "the card back where it was", (f) => f.cards.length === 3 && doc(f)?.x === 1 && doc(f)?.h === 3);
    });
    cy.get("[data-testid=dashboard-edit]").click().should("have.attr", "aria-pressed", "false");
    cy.get("[data-testid=card-move]").should("not.exist");
    cy.tutorialNext();

    // 7. A List card, set up with a Tag and kinds of page: each Note with its
    // text, read only; a Note made afterwards that matches appears by itself.
    cy.tutorialStep(6);
    cy.get("[data-testid=dashboard-edit]").click();
    cy.get("[data-testid=dashboard-add-card]").click();
    cy.get("[data-testid=dashboard-add-kind-list]").click();
    listCard().find("[data-testid=card-not-set-up] [data-testid=card-setup]").click();
    listCard().find("[data-testid=list-card-tags] [data-value=prayer]").click();
    listCard().find("[data-testid=list-card-kinds] [data-value=note]").click();
    listCard().find("[data-testid=list-card-save]").click();
    listCard().should("have.focus");
    cy.get("[data-testid=dashboard-edit]").click().should("have.attr", "aria-pressed", "false");
    cy.docByTitle("Gethsemane and prayer").then((note) =>
      listCard()
        .find(`[data-testid=list-card-item][data-id="${note.id}"] .cm-content`)
        .should("contain", "prayed three times")
        .and("have.attr", "contenteditable", "false"),
    );
    cy.bridge<{ summary: { id: string } }>("create_document", {
      docType: "note",
      title: "Praying on the Mount of Olives",
      fields: { tags: ["prayer"] },
      body: "Keep on praying.\n",
    }).then(({ summary }) => {
      // A page on the dev bridge hears no `vault:changed`: play the one the app sends.
      cy.window().then((win) =>
        (win as unknown as { __devEmit: (e: string, p: unknown) => void }).__devEmit("vault:changed", { changed: [summary], removed: [] }),
      );
      listCard().find(`[data-testid=list-card-item][data-id="${summary.id}"]`).should("exist");
    });
    // A second List card, set to one Source alone, has that Source page's
    // quick box: a Note written there, with its Locator, without Edit, is
    // listed at its Locator (spec #635).
    const bySource = () => listCard().last();
    listCard().find("[data-testid=list-card-capture]").should("not.exist");
    cy.get("[data-testid=dashboard-edit]").click();
    cy.get("[data-testid=dashboard-add-card]").click();
    cy.get("[data-testid=dashboard-add-kind-list]").click();
    listCard().should("have.length", 2);
    cy.docByTitle("Keep Enduring with Joy").then((source) => {
      bySource().find("[data-testid=card-not-set-up] [data-testid=card-setup]").click();
      bySource().find("[data-testid=list-card-source]").should("have.focus").type("Keep Enduring");
      bySource().find(`[data-testid=picker-option][data-id="${source.id}"]`).click();
      bySource().find("[data-testid=list-card-save]").click();
    });
    cy.get("[data-testid=dashboard-edit]").click().should("have.attr", "aria-pressed", "false");
    bySource().find("[data-testid=list-card-capture] [data-testid=capture-as-note]").click();
    bySource().find("[data-testid=capture-text] .cm-content").type("Joy is a fruit of the spirit.");
    bySource().find("[data-testid=capture-title]").type("Joy that lasts");
    bySource().find("[data-testid=capture-locator]").type("par. 7");
    bySource().find("[data-testid=capture-submit]").click();
    bySource().contains("[data-testid=list-card-item]", "Joy that lasts").find("[data-testid=list-card-locator]").should("contain", "par. 7");
    cy.tutorialNext();

    // 8. Pin the first List card made (step 7's, of the Tag prayer) in Edit: on a
    // computer the grid is unchanged; on a phone it comes first, stuck at the
    // top, and its chevron folds it to its title and opens it again, the focus
    // staying on the chevron.
    cy.tutorialStep(7);
    const prayer = () => listCard().first();
    cy.get("[data-testid=dashboard-edit]").click();
    prayer().find("[data-testid=card-pin]").click().should("have.attr", "aria-pressed", "true").and("have.focus");
    cy.get("[data-testid=dashboard-edit]").click().should("have.attr", "aria-pressed", "false");
    cy.get("[data-testid=dashboard-grid]").should("have.attr", "data-layout", "grid");
    cy.get("[data-testid=card-fold]").should("not.exist");
    cy.docByTitle("The life of Moses").then((d) =>
      cardsSaved(d.path, "the List card pinned", (f) => (f as CardsFile & { pinned?: string }).pinned === f.cards.find((c) => c.kind === "list")?.id),
    );
    cy.viewport(390, 844);
    cy.get("[data-testid=dashboard-grid]").should("have.attr", "data-layout", "column");
    card().first().should("have.attr", "data-kind", "list").and("have.attr", "data-stuck", "true");
    prayer().find("[data-testid=card-fold]").should("have.attr", "aria-expanded", "true").click();
    prayer().should("have.attr", "data-folded", "true").find("[data-testid=card-fold]").should("have.focus").and("have.attr", "aria-expanded", "false").click();
    prayer().should("have.attr", "data-folded", "false");
    cy.viewport(1400, 900);
    cy.get("[data-testid=dashboard-grid]").should("have.attr", "data-layout", "grid");
    cy.tutorialNext();

    // 9. Start one from a Source's page: its Dashboards line offers New
    // Dashboard alone, which makes one named after the Source with a single
    // List card of it, and opens it; Back, and the line lists it.
    cy.tutorialStep(8);
    const source = "Jesus, the Way";
    cy.docByTitle(source).then((s) => {
      cy.openDoc(source);
      cy.hubTitle(source);
      cy.get("[data-testid=hub-dashboard]").should("not.exist");
      cy.get("[data-testid=hub-dashboard-new]").should("contain", "New Dashboard").click();
      cy.get("[data-testid=dashboard-page] [data-testid=doc-title]").should("have.value", source).and("have.focus");
      card().should("have.length", 1).and("have.attr", "data-kind", "list");
      cy.get("[data-testid=list-card-item]").should("have.length.greaterThan", 0);
      cy.query<{ id: string; path: string; title: string }[]>({ kind: "list", docType: "dashboard" }).then((all) => {
        const made = all.filter((d) => d.title === source);
        expect(made).to.have.length(1);
        cardsSaved(made[0].path, "one List card of the Source", (f) => f.cards.length === 1).then((f) => {
          expect(f.cards[0].kind).to.equal("list");
          expect(f.cards[0].choices).to.deep.include({ source: s.id, kinds: ["note", "clipping"] });
        });
      });
    });
    cy.tutorialCommand("nav.back");
    cy.hubTitle(source);
    cy.get("[data-testid=hub-dashboard]").should("have.length", 1).and("contain", source);
    cy.tutorialNext();

    // 10. Try it once: work on yours again, leave the page, open the list
    // again from the sidebar, and find it at the top, since it was used
    // last, with its cards.
    cy.tutorialStep(9);
    cy.get("[data-testid=nav-dashboards]").click();
    cy.contains("[data-testid=dashboards-row]", "The life of Moses").click();
    cy.get("[data-testid=dashboard-page] [data-testid=doc-title]").should("have.value", "The life of Moses");
    cy.tutorialCommand("nav.home");
    cy.get("[data-testid=dashboard-page]").should("not.exist");
    cy.get("[data-testid=nav-dashboards]").click();
    cy.get("[data-testid=dashboards-row]").first().should("have.text", "The life of Moses").click();
    cy.get("[data-testid=doc-title]").should("have.value", "The life of Moses");
    cy.get("[data-testid=dashboard-intro]").should("contain", "From Egypt to Mount Nebo");
    docCard().find("[data-testid=card-title]").should("contain", "Gethsemane and prayer");
    mapCard().find("[data-testid=map-card-chip]").should("contain", "Gethsemane");
    timelineCard().find("[data-testid=timeline-card-chip]").should("contain", "Moses");
    listCard().first().find("[data-testid=list-card-item]").should("have.length.greaterThan", 1);
    listCard().last().find("[data-testid=list-card-item]").should("contain", "Joy that lasts");
    cy.docByTitle("The life of Moses").then((d) => {
      expect(d.path).to.match(/^Dashboards\/.+\.md$/);
      until(
        "the introduction saved",
        () => cy.task<string | null>("file:read", vaultFile(d.path)),
        (got) => !!got?.includes("From Egypt to Mount Nebo"),
      );
      cy.docByTitle("Gethsemane and prayer").then((note) =>
        cardsSaved(d.path, "a Document card, a Map card, a Timeline card and two List cards", (f) => f.cards.length === 5).then((f) => {
          expect(f.page).to.equal(d.id);
          const doc = f.cards.find((c) => c.kind === "document");
          expect(doc).to.include({ x: 1, y: 0, w: 2, h: 3 });
          expect(doc?.choices).to.include({ page: note.id });
          expect(f.cards.filter((c) => c.kind === "map")).to.have.length(1);
          expect(f.cards.filter((c) => c.kind === "timeline")).to.have.length(1);
          const lists = f.cards.filter((c) => c.kind === "list").map((c) => c.choices);
          expect(lists[0]).to.deep.include({ tags: ["prayer"], kinds: ["note"] });
          expect(lists[1]).to.include({ sourceTitle: "Keep Enduring with Joy" });
        }),
      );
    });
    cy.tutorialDone();
  });
});
