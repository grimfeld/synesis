// Events (a Topical Subject) and Dates (ADR 0005) on Hub pages.
import { expectConsoleErrors } from "../support/consoleErrors";
import { freshVaultEachTest, vaultFile } from "../support/vault";
import { until } from "../support/until";
import { mapSettled } from "../support/map";
import { eventCard, laneOf, pickLane, plot, view } from "../support/timeline";

describe("Events and Dates", () => {
  beforeEach(() => cy.openApp());

  it("Event hub: dates as written, its Place and Characters in their own sections", () => {
    cy.openDoc("Paul in Ephesus");
    cy.get("[data-testid=right-panel]").should("not.exist");
    cy.get("[data-testid=hub-header]").should("contain", "Event");
    // The Span a type suggests is editable in place, so its value is the
    // field's, not the row's text.
    cy.get("[data-testid=hub-dates] [data-testid=date-start]").should(
      "have.attr",
      "data-valid",
      "true",
    );
    cy.get("[data-testid=date-input-start]").should("have.value", "c. 52 CE");
    cy.get("[data-testid=date-input-end]").should("have.value", "c. 55 CE");
    // The Place has its own section (spec #362), so Properties leaves it out.
    cy.get("[data-testid=hub-event-place-row]").should("have.length", 1).and("contain", "Ephesus");
    cy.get("[data-testid=property-place]").should("not.exist");
    // So have its Characters.
    cy.get("[data-testid=hub-event-characters-row]").should("have.length", 2);
    cy.get("[data-testid=property-characters]").should("not.exist");
    // Ac 19:8-10 in the body is a Mention like anywhere else.
    cy.get("[data-testid=hub-about]").should("contain", "Tyrannus");
  });

  it("Character hub: open-ended Date properties and the Events naming it", () => {
    cy.openDoc("David");
    cy.get("[data-testid=date-input-born]").should("have.value", "c. 1107 BCE");
    cy.get("[data-testid=date-input-died]").should("have.value", "1037 BCE");
    // "anointed" is a user-declared Date in .bible-study/properties.json. It is
    // not part of the Span a Character suggests, yet it is edited in place as
    // Born is, after the Span. Having no label of the app's, its name is
    // humanized, and the front-matter key is a hover away.
    cy.get("[data-testid=hub-dates] [data-testid=date-anointed]")
      .should("have.attr", "data-valid", "true")
      .and("contain", "Anointed")
      .find("span[title=anointed]")
      .should("have.text", "Anointed");
    cy.get("[data-testid=hub-dates] li[data-testid^=date-]").then(($rows) =>
      expect([...$rows].map((r) => r.dataset.testid)).to.deep.equal([
        "date-born",
        "date-died",
        "date-anointed",
      ]),
    );
    cy.get("[data-testid=date-input-anointed]").should("have.value", "c. 1077 BCE");
    cy.get("[data-testid=hub-date-picker-anointed-open]").should("exist");
    cy.get("[data-testid=date-preview-anointed]").should("contain", "c. 1077 BCE · year");
    // The mini Timeline's mark carries the same label (a cluster's title
    // lists each of its marks the same way), and names the stored key.
    cy.get("[data-testid=hub-minitimeline] [data-lane=own] title").should(($t) =>
      expect($t.text()).to.match(/Anointed · [^\n]* \(anointed\)/),
    );
    cy.get("[data-testid=hub-events]").should("contain", "David anointed king");
    cy.openDoc("Bethlehem");
    cy.get("[data-testid=hub-events]").should("contain", "David anointed king");
  });

  it("a Date the app cannot read is kept, flagged, and off the Timeline", () => {
    cy.openDoc("The Flood");
    // An Event's `end` is half its Span, so the Dates section owns it and the
    // Properties panel does not offer it a second time.
    cy.get("[data-testid=property-end]").should("not.exist");
    cy.get("[data-testid=date-input-end]").clear().type("whenever").blur();
    cy.get("[data-testid=hub-dates] [data-testid=date-end]").should(
      "have.attr",
      "data-valid",
      "false",
    );
    cy.get("[data-testid=date-input-end]").should("have.value", "whenever");
    cy.get("[data-testid=hub-dates] [data-testid=date-start]").should(
      "have.attr",
      "data-valid",
      "true",
    );
    cy.docByTitle("The Flood").then((d) => {
      cy.query<{ doc: { id: string }; name: string }[]>({ kind: "timeline" }).then(
        (rows) => {
          const mine = rows.filter((r) => r.doc.id === d.id).map((r) => r.name);
          expect(mine).to.deep.equal(["start"]);
        },
      );
    });
  });

  it("New Event lands in Events/ with its template", () => {
    cy.runCommand("New Event");
    cy.get("[data-testid=new-doc-form]").should("contain", "Event");
    cy.get("[data-testid=new-doc-form] input").first().type("Pentecost 33");
    cy.get("[data-testid=new-start]").type("Sivan 33 CE");
    cy.get("[data-testid=new-doc-form]").contains("button", "Create").click();
    cy.get("[data-testid=hub-header]").should("contain", "Event");
    cy.get("[data-testid=date-input-start]").should(
      "have.value",
      "Sivan 33 CE",
    );
    cy.docByTitle("Pentecost 33").then((d) => {
      expect(d.path).to.match(/^Events\//);
    });
    cy.get("[data-sidebar=content]").should("contain", "Events");
  });

  describe("New Event at a Place whose title is shared", () => {
    freshVaultEachTest();
    beforeEach(() => cy.openApp());

    it("links the very Place picked (spec #455)", () => {
      cy.bridge("create_document", { docType: "place", title: "Ephesus", fields: {}, body: "" });
      cy.openApp();
      cy.runCommand("New Event");
      cy.get("[data-testid=new-doc-form] input").first().type("The riot");
      cy.get("[data-testid=event-place]").type("Ephesus");
      // One of the two: whichever is picked, its own path is linked.
      cy.docByTitle("Ephesus").then((picked) => {
        cy.get(`[data-testid=picker-option][data-id=${picked.id}]`).click();
        cy.get("[data-testid=new-doc-form]").contains("button", "Create").click();
        cy.hubTitle("The riot");
        const link = `[[${picked.path.replace(/\.md$/, "")}|Ephesus]]`;
        cy.docByTitle("The riot").then((d) => cy.task<string>("file:read", vaultFile(d.path)).should("contain", link));
      });
    });
  });

  it("shows a mini-timeline on a dated Subject's Hub, and opens the Timeline from it", () => {
    cy.openDoc("Abraham");
    cy.get("[data-testid=hub-minitimeline]").should("be.visible");
    // Two rows: the Subject's own Dates, then the Events naming it.
    cy.get("[data-testid=mini-lane][data-lane=own]").should("exist");
    cy.get("[data-testid=mini-lane][data-lane=events]").should("exist");
    // The text lists stay: they carry the Dates a timeline cannot draw.
    cy.get("[data-testid=hub-dates] [data-testid=date-born]").should("exist");
    // A mark opens the document it stands for.
    cy.get("[data-testid=mini-lane][data-lane=events] [data-testid=mini-mark]")
      .first()
      .click({ force: true });
    cy.get("[data-testid=hub-header]").should("contain", "Event");
  });

  // A pick is a view of one thing, not a filter (CONTEXT.md, Pick; PLAN §42).
  it("Open in Timeline picks the Subject and moves to its years, with its kind off and its Lane hidden", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.docByTitle("Abraham").then((abraham) => {
      cy.get(`${laneOf(abraham.id)} [data-testid=tl-lane-hide]`).click({ force: true });
      cy.get(laneOf(abraham.id)).should("not.exist");
      cy.get("[data-testid=tl-filter]").click();
      cy.get("[data-testid=tl-filter-kinds] [data-value=character]").click();
      cy.closePopover();
      cy.get("[data-testid=tl-lane][data-type=character]").should("not.exist");
      cy.get("[data-testid=tl-filter]").invoke("attr", "data-active").then((active) => {
        cy.openDoc("Abraham");
        cy.get("[data-testid=tl-open-full]").click();
        cy.get("h1").should("contain", "Timeline");
        cy.get(pickLane).should("have.attr", "data-lane", abraham.id);
        // The search is not filled in, and the filters are as they were.
        cy.get("[data-testid=tl-search]").should("have.value", "");
        cy.get("[data-testid=tl-filter]").should("have.attr", "data-active", active);
        cy.get("[data-testid=tl-lane][data-type=character]").should("not.exist");
        // Born 2018 BCE, died 1843 BCE (astronomical -2017, -1842): all on screen, and close.
        cy.get(plot).should(($svg) => {
          const v = view($svg);
          expect(v.from).to.be.at.most(-2017);
          expect(v.to).to.be.at.least(-1842);
          expect(v.span).to.be.below(400);
        });
      });
    });
  });

  it("Open in Timeline picks the Event and moves to it, though a filter leaves it out", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.get("[data-testid=tl-search]").type("Ruth");
    cy.get("[data-testid=tl-filter]").click();
    cy.get("[data-testid=tl-filter-kinds] [data-value=event]").click();
    cy.closePopover();
    cy.docByTitle("The Exodus").then((ev) => {
      cy.get(`[data-testid=tl-mark][data-doc=${ev.id}]`).should("not.exist");
      cy.get("[data-testid=tl-filter]").invoke("attr", "data-active").then((active) => {
        cy.openDoc("The Exodus");
        cy.get("[data-testid=tl-open-full]").click();
        cy.get("h1").should("contain", "Timeline");
        // Picked: its card and its moment, no Hub, the filters and the search as they were.
        cy.get(eventCard).should("have.attr", "data-event", ev.id);
        cy.get("[data-testid=tl-event-title]").should("have.text", "The Exodus");
        cy.get("[data-testid=tl-pick-moment]").should("exist");
        cy.get("[data-testid=tl-search]").should("have.value", "Ruth");
        cy.get("[data-testid=tl-filter]").should("have.attr", "data-active", active);
        // 1513 BCE (astronomical -1512), on screen and close.
        cy.get(plot).should(($svg) => {
          const v = view($svg);
          expect(v.from).to.be.below(-1512);
          expect(v.to).to.be.above(-1512);
          expect(v.span).to.be.below(50);
        });
      });
    });
  });

  it("an Event's own Hub shows its Date alone, with no Events row", () => {
    cy.openDoc("The Flood");
    cy.get("[data-testid=hub-minitimeline]").should("be.visible");
    cy.get("[data-testid=mini-lane]").should("have.length", 1);
    cy.get("[data-testid=mini-lane][data-lane=events]").should("not.exist");
  });
});

// Wherever an Event is listed outside its own Hub, its Date follows its title
// (PLAN §18): as written, `start – end` for a span, and the Hub's Events list
// runs oldest first.
describe("Events listed elsewhere carry their Date", () => {
  beforeEach(() => cy.openApp());

  it("a Place hub lists its Events with their Dates, oldest first", () => {
    cy.openDoc("Jerusalem");
    cy.get("[data-testid=hub-events] [data-testid=hub-event-row]").first().should("contain", "David king over all Israel");
    cy.get("[data-testid=hub-events] [data-testid=hub-event-row]").first().find("[data-testid=event-date]").should("have.text", "1070 BCE");
    cy.get("[data-testid=hub-events] [data-testid=hub-event-row]").last().should("contain", "Destruction of Jerusalem by Rome");
    cy.get("[data-testid=hub-events] [data-testid=hub-event-row]").last().find("[data-testid=event-date]").should("have.text", "70 CE");
    // A span shows both ends, exactly as written.
    cy.get("[data-testid=hub-events]").contains("[data-testid=hub-event-row]", "Solomon's temple built").find("[data-testid=event-date]").should("have.text", "1034 BCE – 1027 BCE");
  });

  it("the palette shows an Event's Date next to its title", () => {
    cy.palette("Paul in Ephesus");
    cy.contains("[data-testid=palette] [data-testid=palette-doc]", "Paul in Ephesus")
      .find("[data-testid=event-date]")
      .should("have.text", "c. 52 CE – c. 55 CE");
  });

  it("a Character's own Dates never read as an Event Date", () => {
    cy.palette("David");
    cy.contains("[data-testid=palette] [data-testid=palette-doc]", "David")
      .find("[data-testid=event-date]")
      .should("not.exist");
  });

  it("offers a Character its Span even when it has no Dates at all", () => {
    // The complaint this exists for: a Character with nothing dated showed no
    // Dates section, so the way to record a lifespan was to know that a
    // Property called `born` existed and to add it in the Properties panel.
    cy.runCommand("New Character");
    cy.get("[data-testid=new-doc-form] input").first().type("Jael");
    cy.get("[data-testid=new-doc-form]").contains("button", "Create").click();
    cy.get("[data-testid=hub-header]").should("contain", "Character");
    // Nothing is written until asked for: Add lifespan adds the pair.
    cy.get("[data-testid=date-input-born]").should("not.exist");
    cy.get("[data-testid=hub-dates] [data-testid=add-date]").click();
    cy.get("[data-testid=add-date-pair]").click();
    cy.focused().should("have.attr", "data-testid", "date-input-born");
    cy.get("[data-testid=date-input-born]").should("have.value", "");
    cy.get("[data-testid=date-input-died]").should("have.value", "");
    // Labelled by what the Property means, not by its key.
    cy.get("[data-testid=hub-dates]").should("contain", "Born");
    cy.get("[data-testid=hub-dates]").should("contain", "Died");

    // Filling one writes it to the front matter under its real name.
    cy.get("[data-testid=date-input-born]").type("c. 1250 BCE").blur();
    cy.get("[data-testid=hub-dates] [data-testid=date-born]").should(
      "have.attr",
      "data-valid",
      "true",
    );
    cy.docByTitle("Jael").then((d) => {
      cy.query<{ name: string; text: string }[]>({
        kind: "datesOf",
        id: d.id,
      }).then((dates) => {
        expect(dates.map((x) => x.name)).to.deep.equal(["born"]);
        expect(dates[0].text).to.equal("c. 1250 BCE");
      });
    });

    // Emptying it takes the Property away rather than leaving `born:` blank.
    cy.get("[data-testid=date-input-born]").clear().blur();
    cy.docByTitle("Jael").then((d) => {
      cy.query<unknown[]>({ kind: "datesOf", id: d.id }).should("be.empty");
    });
  });

  it("does not offer a Span to a type with no date convention", () => {
    // A Concept has no lifetime the vault records: only a named Date.
    cy.bridge("create_document", { docType: "concept", title: "Grace", fields: {} });
    cy.openApp();
    cy.openDoc("Grace");
    cy.get("[data-testid=hub-dates] [data-testid=add-date]").click();
    cy.get("[data-testid=add-date-pair]").should("not.exist");
    cy.get("[data-testid=add-date-half]").should("not.exist");
    cy.get("[data-testid=add-date-named]").should("exist");
  });

  it("writes a Character's Span from the New dialog", () => {
    cy.runCommand("New Character");
    cy.get("[data-testid=new-doc-form] input").first().type("Deborah");
    cy.get("[data-testid=new-born]").type("c. 1280 BCE");
    cy.get("[data-testid=new-died]").type("c. 1200 BCE");
    cy.get("[data-testid=new-doc-form]").contains("button", "Create").click();
    cy.get("[data-testid=date-input-born]").should("have.value", "c. 1280 BCE");
    cy.get("[data-testid=date-input-died]").should("have.value", "c. 1200 BCE");
    // A pair of Dates is a Span, so the Hub draws one.
    cy.get("[data-testid=hub-minitimeline]").should("be.visible");
  });

  it("keeps every Date out of the Properties section, which Dates edits above", () => {
    cy.openDoc("David");
    cy.get("[data-testid=property-born]").should("not.exist");
    cy.get("[data-testid=property-died]").should("not.exist");
    // A Date the user named is the Dates section's too.
    cy.get("[data-testid=property-anointed]").should("not.exist");
    cy.get("[data-testid=hub-properties] [data-testid=property-places]").should("exist");
  });

  it("edits a named Date in place: typed, picked, or put back with Escape", () => {
    cy.openDoc("David");
    const title = "[data-testid=hub-minitimeline] [data-lane=own] title";
    cy.get(title).should(($t) => expect($t.text()).to.contain("Anointed · c. 1077 BCE"));
    cy.get("[data-testid=date-input-anointed]").clear().type("c. 1070 BCE").blur();
    cy.get(title).should(($t) => expect($t.text()).to.contain("Anointed · c. 1070 BCE"));
    cy.docByTitle("David").then((d) => {
      const path = vaultFile(d.path);
      cy.wait(800);
      cy.task<string>("file:read", path).should("match", /^anointed: "?c\. 1070 BCE"?$/m);
      // Escape puts the saved value back.
      cy.get("[data-testid=date-input-anointed]").clear().type("whenever{esc}");
      cy.get("[data-testid=date-input-anointed]").should("have.value", "c. 1070 BCE");
      // A pick is written at once.
      cy.get("[data-testid=hub-date-picker-anointed-open]").click();
      cy.get("[data-testid=hub-date-picker-anointed-year]").clear().type("1065{enter}");
      cy.get("body").type("{esc}");
      cy.get("[data-testid=date-input-anointed]").should("have.value", "c. 1065 BCE");
      cy.wait(800);
      cy.task<string>("file:read", path).should("match", /^anointed: "?c\. 1065 BCE"?$/m);
      cy.get(title).should(($t) => expect($t.text()).to.contain("Anointed · c. 1065 BCE"));
    });
  });
});

// Where an Event shows follows from how many Characters it names, and its
// Hub's switch overrules that (ADR 0028). Each test writes, so each has its
// own Vault.
describe("Where an Event shows: the Hub's line and switch", () => {
  freshVaultEachTest();
  beforeEach(() => cy.openApp());

  const where = "[data-testid=event-shows-where]";
  const toggle = "[data-testid=event-on-all-timelines]";
  const fileOf = (title: string) => cy.docByTitle(title).then((d) => vaultFile(d.path));

  it("overrules the count both ways, and removes the Property when back to it", () => {
    // One Character: on David's Timeline only.
    cy.openDoc("David anointed king");
    cy.get(where)
      .should("have.attr", "data-everyone", "false")
      .and("contain", "Shown on David's timeline only");
    cy.get(toggle).should("have.attr", "aria-checked", "false").click();
    cy.get(toggle).should("have.attr", "aria-checked", "true");
    cy.get(where)
      .should("have.attr", "data-everyone", "true")
      .and("contain", "Shown on everyone's timeline");
    fileOf("David anointed king").then((path) => {
      until(
        "on_all_timelines written",
        () => cy.task<string>("file:read", path),
        (text) => /^on_all_timelines: true$/m.test(text),
      );
      // The switch shows it: Properties does not offer it a second time.
      cy.get("[data-testid=property-on_all_timelines]").should("not.exist");
      // Back to what the count says: the Property leaves the file.
      cy.get(toggle).click();
      cy.get(toggle).should("have.attr", "aria-checked", "false");
      until(
        "on_all_timelines removed",
        () => cy.task<string>("file:read", path),
        (text) => !text.includes("on_all_timelines"),
      );
    });
    cy.get(where).should("contain", "Shown on David's timeline only");

    // Two Characters: everyone's by count, so off is the overrule.
    cy.openDoc("Paul in Ephesus");
    cy.get(where).should("have.attr", "data-everyone", "true");
    cy.get(toggle).should("have.attr", "aria-checked", "true").click();
    cy.get(where).should("contain", "Shown on the timelines of Paul and Timothy only");
    fileOf("Paul in Ephesus").then((path) => {
      until(
        "on_all_timelines: false written",
        () => cy.task<string>("file:read", path),
        (text) => /^on_all_timelines: false$/m.test(text),
      );
      cy.get(toggle).click();
      until(
        "on_all_timelines removed",
        () => cy.task<string>("file:read", path),
        (text) => !text.includes("on_all_timelines"),
      );
    });
  });

  it("has no switch on an Event naming no Character", () => {
    cy.openDoc("Return from exile");
    cy.get(where)
      .should("have.attr", "data-everyone", "true")
      .and("contain", "Shown on everyone's timeline");
    cy.get(toggle).should("not.exist");
  });

  it("says so when the write fails, and shows what the file says", () => {
    cy.intercept("POST", "**/invoke/save_document", {
      statusCode: 500,
      body: { error: "disk full" },
    });
    // The app logs the failed save, which the guard in e2e.ts fails a test for.
    // Here that one message is expected; any other still fails.
    cy.window().then((win) => {
      const guard = win.console.error;
      win.console.error = (...args: unknown[]) => {
        if (!args.map(String).join(" ").includes("disk full")) guard(...args);
      };
    });
    cy.openDoc("David anointed king");
    cy.get(toggle).should("have.attr", "aria-checked", "false").click();
    cy.contains("[data-sonner-toast]", "Could not save where this Event shows").should(
      "be.visible",
    );
    cy.get(toggle).should("have.attr", "aria-checked", "false");
    cy.get(where).should("contain", "Shown on David's timeline only");
    fileOf("David anointed king").then((path) =>
      cy.task<string>("file:read", path).should("not.contain", "on_all_timelines"),
    );
  });
});

describe("An Event's Place on its Hub", () => {
  freshVaultEachTest();
  beforeEach(() => cy.openApp());

  const section = "[data-testid=hub-event-place]";
  const row = "[data-testid=hub-event-place-row]";
  const add = "[data-testid=hub-event-place-add]";
  const picker = "[data-testid=hub-event-place-picker]";
  const search = "[data-testid=tie-picker-input]";
  const fileOf = (title: string) => cy.docByTitle(title).then((d) => vaultFile(d.path));
  const fileSays = (title: string, what: string, ok: (text: string) => boolean) =>
    fileOf(title).then((path) => until(what, () => cy.task<string>("file:read", path), ok));

  /** An Event whose file is exactly `frontmatter` and a line of body, opened on its Hub. */
  const eventWith = (title: string, frontmatter: string) => {
    cy.bridge("create_document", { docType: "event", title, fields: {} });
    fileOf(title).then((path) =>
      cy.task("file:write", { path, text: `---\ntype: event\ntitle: "${title}"\n${frontmatter}\n---\nWritten by hand.\n` }),
    );
    cy.openApp();
    cy.openDoc(title);
  };

  it("Show on map goes to the Event's Place, its card open; an Event with no Place has none", () => {
    cy.openDoc("Paul in Ephesus");
    cy.get("[data-testid=event-show-on-map]").click();
    cy.get("h1").should("contain", "Map");
    mapSettled();
    cy.get("[data-testid=map]").should(($m) => {
      const [lat, lon] = $m.attr("data-center")!.split(",").map(Number);
      expect(lat, "Ephesus's latitude").to.be.closeTo(37.94, 0.05);
      expect(lon, "Ephesus's longitude").to.be.closeTo(27.34, 0.05);
    });
    cy.docByTitle("Ephesus").then((p) => cy.get("[data-testid=map-pin-card]").should("have.attr", "data-id", p.id));
    cy.openDoc("Creation of Adam");
    cy.get(section).should("exist");
    cy.get("[data-testid=event-show-on-map]").should("not.exist");
  });

  it("changes and clears the Place, keeping the Characters and the Place's page", () => {
    cy.openDoc("Paul in Ephesus");
    cy.get(row).should("have.attr", "data-id");
    cy.get(add).should("contain", "Change Place").click();
    cy.get(picker).should("have.attr", "data-shell", "popover");
    cy.get(search).type("Corin");
    cy.get(`${picker} [data-testid=picker-option]`).contains("Corinth").click();
    cy.get(picker).should("not.exist");
    cy.get(row).should("have.length", 1).and("contain", "Corinth");
    fileSays("Paul in Ephesus", "place changed", (text) =>
      /^place: "\[\[Corinth\]\]"$/m.test(text) && text.includes('characters: ["[[Paul]]", "[[Timothy]]"]'),
    );
    // × removes the tie, never the page.
    cy.get("[data-testid=hub-event-place-remove]").click();
    cy.get(row).should("not.exist");
    // Empty: the heading and its Add button, no text.
    cy.get(add).should("contain", "Add Place");
    fileSays("Paul in Ephesus", "place removed", (text) => !/^place:/m.test(text));
    cy.docByTitle("Corinth").its("type").should("equal", "place");
  });

  it("offers a Place the Vault holds when a Passage names it, and ties that page (PLAN §40)", () => {
    cy.openDoc("Return from exile");
    cy.get("[data-testid=hub-event-place-remove]").click();
    cy.get(row).should("not.exist");
    cy.get(add).click();
    // Acts 13:1 names Antioch, which the demo Vault holds under that title alone.
    cy.get(search).type("Acts 13");
    cy.get(`${picker} [data-testid=picker-option]`).should("not.exist");
    // Recognized by its bible_place ID (PLAN §43): the user's own, marked, with the list's verses.
    const held = () => cy.get(`${picker} [data-testid=picker-extra]`).first();
    held().should("have.attr", "data-recognized");
    held().find("[data-testid=place-row-name]").should("have.text", "Antioch");
    held().find("[data-testid=place-row-tag]").should("have.text", "In your Vault");
    held().click();
    cy.docByTitle("Antioch").then((d) => cy.get(row).should("have.attr", "data-id", d.id));
    fileSays("Return from exile", "place tied", (text) => /^place: "\[\[Antioch\]\]"$/m.test(text));
  });

  it("creates a missing Place, or one from the Bible places with its position", () => {
    cy.openDoc("Return from exile");
    cy.get("[data-testid=hub-event-place-remove]").click();
    cy.get(row).should("not.exist");
    cy.get(add).click();
    cy.get(search).type("Miletus");
    cy.get(`${picker} [data-testid=picker-extra]`).first().should("contain", "Miletus").click();
    cy.get(row).should("contain", "Miletus").and("have.attr", "data-id");
    cy.docByTitle("Miletus").then((d) =>
      cy.task<string>("file:read", vaultFile(d.path)).then((text) => {
        expect(text).to.match(/lat: 37\./);
        expect(text).to.match(/lon: 27\./);
      }),
    );
    fileSays("Return from exile", "Miletus written", (text) => /^place: "\[\[Miletus\]\]"$/m.test(text));
    // Change to a Place nobody has yet: Create.
    cy.get(add).should("contain", "Change Place").click();
    cy.get(search).type("Zzyzx Springs");
    cy.get(`${picker} [data-testid=picker-create]`).should("contain", "Create Place").click();
    cy.get(row).should("have.length", 1).and("contain", "Zzyzx Springs");
    cy.docByTitle("Zzyzx Springs").its("type").should("equal", "place");
    fileSays("Return from exile", "new Place written", (text) => /^place: "\[\[Zzyzx Springs\]\]"$/m.test(text));
  });

  it("keeps the typing in the Event's own Pane", () => {
    cy.openDoc("Return from exile");
    cy.get("[data-testid=hub-about] .cm-content").type(" The altar is rebuilt.");
    // Straight away, before the typing's own save.
    cy.get(add).click();
    cy.get(search).type("Babyl");
    cy.get(`${picker} [data-testid=picker-option]`).contains("Babylon").click();
    fileSays(
      "Return from exile",
      "the Place and the typing",
      (text) => /^place: "\[\[Babylon\]\]"$/m.test(text) && text.includes("The altar is rebuilt."),
    );
    cy.get("[data-testid=hub-about] .cm-content").should("contain", "The altar is rebuilt.");
  });

  it("shows an entry naming no page or another type as written, each with its own ×", () => {
    eventWith("Council at Miletus", 'place: ["[[Nowhere Town]]", "[[Paul]]", "[[Ephesus]]"]');
    cy.get(row).should("have.length", 3);
    cy.get(`${row}[data-problem=no_page]`).should("contain", "[[Nowhere Town]]").and("contain", "No page by this name");
    cy.get(`${row}[data-problem=wrong_type]`).should("contain", "[[Paul]]").and("contain", "Not a Place");
    cy.get(`${row}:not([data-problem])`).should("contain", "Ephesus");
    cy.get(`${row}[data-problem=no_page] [data-testid=hub-event-place-remove]`).click();
    cy.get(row).should("have.length", 2);
    fileSays("Council at Miletus", "only the one entry removed", (text) =>
      /^place: \["\[\[Paul\]\]", "\[\[Ephesus\]\]"\]$/m.test(text),
    );
    cy.docByTitle("Paul").its("type").should("equal", "character");
  });

  it("leaves a value it cannot read back untouched, in Properties, and says why", () => {
    eventWith("Council at Assos", "place:\n  name: Assos\n  near: Troas");
    cy.get(`${section} [data-testid=hub-event-place-unreadable]`).should("contain", "Edit it under Properties");
    cy.get(add).should("be.disabled");
    cy.get("[data-testid=hub-properties] [data-testid=property-place]").should("exist");
    fileOf("Council at Assos").then((path) =>
      cy.task<string>("file:read", path).should("contain", "place:\n  name: Assos\n  near: Troas"),
    );
  });

  it("opens the picker as a bottom Sheet on a phone", () => {
    cy.viewport(390, 844);
    cy.openApp();
    cy.openDoc("Paul in Ephesus");
    cy.get(add).scrollIntoView().click();
    cy.get(picker).should("have.attr", "data-shell", "sheet");
    cy.get(search).type("Rom");
    cy.get(`${picker} [data-testid=picker-option]`).contains("Rome").click();
    cy.get(row).should("contain", "Rome");
  });

  it("says so when the write fails, and the Place stays as the file has it", () => {
    cy.intercept("POST", "**/invoke/save_document", { statusCode: 500, body: { error: "disk full" } });
    expectConsoleErrors("disk full", "could not save");
    cy.openDoc("Paul in Ephesus");
    cy.get(add).click();
    cy.get(search).type("Corin");
    cy.get(`${picker} [data-testid=picker-option]`).contains("Corinth").click();
    cy.contains("[data-sonner-toast]", "Could not save this change").should("be.visible");
    cy.get(row).should("have.length", 1).and("contain", "Ephesus");
    fileOf("Paul in Ephesus").then((path) =>
      cy.task<string>("file:read", path).should("contain", 'place: "[[Ephesus]]"'),
    );
  });
});

describe("An Event's Characters on its Hub", () => {
  freshVaultEachTest();
  beforeEach(() => cy.openApp());

  const section = "[data-testid=hub-event-characters]";
  const row = "[data-testid=hub-event-characters-row]";
  const remove = "[data-testid=hub-event-characters-remove]";
  const add = "[data-testid=hub-event-characters-add]";
  const picker = "[data-testid=hub-event-characters-picker]";
  const search = "[data-testid=tie-picker-input]";
  const fileOf = (title: string) => cy.docByTitle(title).then((d) => vaultFile(d.path));
  const fileSays = (title: string, what: string, ok: (text: string) => boolean) =>
    fileOf(title).then((path) => until(what, () => cy.task<string>("file:read", path), ok));

  it("adds and removes Characters, keeping the others, the Place and the pages", () => {
    cy.openDoc("Paul in Ephesus");
    cy.get(row).should("have.length", 2);
    // A list only adds: the button never says Change.
    cy.get(add).should("contain", "Add Character").click();
    cy.get(picker).should("have.attr", "data-shell", "popover");
    // Those already tied are not offered again.
    cy.get(search).type("Pau");
    cy.get(`${picker} [data-testid=picker-option]`).should("not.exist");
    cy.get(search).clear().type("Pet");
    cy.get(`${picker} [data-testid=picker-option]`).contains("Peter").click();
    cy.get(picker).should("not.exist");
    cy.get(row).should("have.length", 3).last().should("contain", "Peter");
    fileSays("Paul in Ephesus", "Peter added", (text) =>
      text.includes('characters: ["[[Paul]]", "[[Timothy]]", "[[Peter]]"]') && /^place: "\[\[Ephesus\]\]"$/m.test(text),
    );
    // × removes the tie, never the page.
    cy.get(`${row}:contains("Timothy") ${remove}`).click();
    cy.get(row).should("have.length", 2);
    fileSays("Paul in Ephesus", "Timothy removed", (text) =>
      text.includes('characters: ["[[Paul]]", "[[Peter]]"]'),
    );
    cy.docByTitle("Timothy").its("type").should("equal", "character");
  });

  it("starts from none with its Add button, and creates a missing Character", () => {
    cy.openDoc("Return from exile");
    // Empty: the heading and its Add button, no text.
    cy.get(section).should("exist");
    cy.get(row).should("not.exist");
    cy.get(add).click();
    cy.get(search).type("Zerubbabel");
    cy.get(`${picker} [data-testid=picker-create]`).should("contain", "Create Character").click();
    cy.get(row).should("have.length", 1).and("contain", "Zerubbabel").and("have.attr", "data-id");
    cy.docByTitle("Zerubbabel").its("type").should("equal", "character");
    fileSays("Return from exile", "Zerubbabel written", (text) => text.includes('characters: ["[[Zerubbabel]]"]'));
    // Several: open it again for the next.
    cy.get(add).click();
    cy.get(search).type("Jeshua son of Jozadak");
    cy.get(`${picker} [data-testid=picker-create]`).click();
    cy.get(row).should("have.length", 2);
    fileSays("Return from exile", "both written", (text) =>
      text.includes('characters: ["[[Zerubbabel]]", "[[Jeshua son of Jozadak]]"]'),
    );
  });

  for (const [shell, width, height] of [
    ["popover", 1400, 900],
    ["sheet", 390, 844],
  ] as const) {
    it(`starts the search afresh when the ${shell} is opened again while it still closes`, () => {
      cy.viewport(width, height);
      cy.openApp();
      cy.openDoc("Return from exile");
      cy.get(add).scrollIntoView().click();
      cy.get(picker).should("have.attr", "data-shell", shell);
      cy.get(search).type("Mos");
      cy.contains(`${picker} [data-testid=picker-option]`, "Moses").should("be.visible");
      // Close and open at once: between two of Cypress's own clicks the
      // picker may have gone, or not, with the machine's load.
      cy.get(add).then(async ($add) => {
        $add[0].click();
        await Promise.resolve();
        $add[0].click();
      });
      cy.get(search).should("have.length", 1).and("have.value", "").and("have.focus").type("Pet");
      cy.contains(`${picker} [data-testid=picker-option]`, "Peter").click();
      cy.get(row).should("have.length", 1).and("contain", "Peter");
    });
  }

  it("shows an entry naming no page or another type as written, each with its own ×", () => {
    cy.bridge("create_document", { docType: "event", title: "Council at Troas", fields: {} });
    fileOf("Council at Troas").then((path) =>
      cy.task("file:write", {
        path,
        text: '---\ntype: event\ntitle: "Council at Troas"\ncharacters:\n  - "[[Nobody Known]]"\n  - "[[Ephesus]]"\n  - Eutychus\n  - "[[Paul]]"\n---\nWritten by hand.\n',
      }),
    );
    cy.openApp();
    cy.openDoc("Council at Troas");
    cy.get(row).should("have.length", 4);
    cy.get(`${row}[data-problem=no_page]`).should("contain", "[[Nobody Known]]").and("contain", "No page by this name");
    cy.get(`${row}[data-problem=wrong_type]`).should("contain", "[[Ephesus]]").and("contain", "Not a Character");
    cy.get(`${row}[data-problem=not_a_link]`).should("contain", "Eutychus").and("contain", "Not a link to a page");
    cy.get(remove).should("have.length", 4);
    cy.get(`${row}[data-problem=no_page] ${remove}`).click();
    cy.get(row).should("have.length", 3);
    // The hand-written block list stays one, every other entry as written.
    fileSays("Council at Troas", "only the one entry removed", (text) =>
      text.includes('characters:\n  - "[[Ephesus]]"\n  - Eutychus\n  - "[[Paul]]"\n'),
    );
    cy.docByTitle("Ephesus").its("type").should("equal", "place");
  });

  it("leaves Characters it cannot read back untouched, in Properties, and says why", () => {
    cy.bridge("create_document", { docType: "event", title: "Council at Assos", fields: {} });
    fileOf("Council at Assos").then((path) =>
      cy.task("file:write", {
        path,
        text: '---\ntype: event\ntitle: "Council at Assos"\ncharacters:\n  - name: Paul\n    role: speaker\n---\nWritten by hand.\n',
      }),
    );
    cy.openApp();
    cy.openDoc("Council at Assos");
    cy.get(`${section} [data-testid=hub-event-characters-unreadable]`).should("contain", "Edit it under Properties");
    cy.get(add).should("be.disabled");
    cy.get("[data-testid=hub-properties] [data-testid=property-characters]").should("exist");
  });

  it("wraps many Characters at phone width, each × shown, the picker a bottom Sheet", () => {
    cy.viewport(390, 844);
    cy.openApp();
    cy.openDoc("Paul in Ephesus");
    cy.get(add).scrollIntoView().click();
    cy.get(picker).should("have.attr", "data-shell", "sheet");
    cy.get(search).type("Pet");
    cy.get(`${picker} [data-testid=picker-option]`).contains("Peter").click();
    cy.get(row).should("have.length", 3);
    cy.get(remove).should("have.length", 3).each(($x) => {
      cy.wrap($x).scrollIntoView().should("be.visible");
    });
  });
});

describe("Turning a Character's Date into an Event (spec #355)", () => {
  freshVaultEachTest();
  beforeEach(() => cy.openApp());

  const form = "[data-testid=date-event-form]";
  const row = "[data-testid=hub-event-row]";
  const title = "David: Anointed";
  // The engine takes the colon out of a title: it is the file name too.
  const saved = "David Anointed";
  const fileOf = (t: string) => cy.docByTitle(t).then((d) => vaultFile(d.path));
  const davidSays = (what: string, ok: (text: string) => boolean) =>
    fileOf("David").then((path) => until(what, () => cy.task<string>("file:read", path), ok));
  const titles = () =>
    cy.query<{ title: string }[]>({ kind: "list", docType: null }).then((docs) => docs.map((d) => d.title));

  it("is offered on every Date but Born and Died, and on a Character's only", () => {
    cy.openDoc("David");
    cy.get("[data-testid=date-to-event-anointed]").should("contain", "Turn into an Event");
    cy.get("[data-testid=date-to-event-born]").should("not.exist");
    cy.get("[data-testid=date-to-event-died]").should("not.exist");
    cy.get("[data-testid^=date-to-event-]").should("have.length", 1);
    cy.openDoc("Paul in Ephesus");
    cy.get("[data-testid=hub-dates]").should("exist");
    cy.get("[data-testid^=date-to-event-]").should("not.exist");
  });

  it("turns David's Anointed into an Event: the Event is written, then the Date leaves the file", () => {
    cy.openDoc("David");
    cy.get("[data-testid=date-to-event-anointed]").click();
    cy.get(form).should("be.visible");
    // Filled in from the Date: the title, the Date as written, David.
    cy.get("[data-testid=date-event-form-title]").should("have.value", title);
    cy.get("[data-testid=date-event-form-start]").should("have.value", "c. 1077 BCE");
    cy.get("[data-testid=date-event-form-end]").should("have.value", "");
    cy.docByTitle("David").then((david) =>
      cy
        .get(`${form} [data-testid=date-event-form-characters-row]`)
        .should("have.length", 1)
        .and("have.attr", "data-id", david.id),
    );
    // A Place can be added, as in Add Event's form.
    cy.get("[data-testid=date-event-form-place-add]").click();
    cy.get("[data-testid=date-event-form-place-picker]").within(() => {
      cy.get("[data-testid=tie-picker-input]").type("Bethlehem");
      cy.contains("[data-testid=picker-option]", "Bethlehem").click();
    });
    cy.get("[data-testid=date-event-form-place-row]").should("contain", "Bethlehem");
    fileOf("David").then((path) =>
      cy.task<string>("file:read", path).then((before) => {
        cy.get("[data-testid=date-event-form-create]").click();
        cy.get(form).should("not.exist");
        cy.hubTitle("David");
        // The Date is gone from Dates, the Event is under Events.
        cy.get("[data-testid=date-anointed]").should("not.exist");
        cy.contains(row, saved).find("[data-testid=event-date]").should("have.text", "c. 1077 BCE");
        // Only that one line left the file.
        until(
          "anointed removed",
          () => cy.task<string>("file:read", path),
          (text) => text === before.replace(/^anointed: .*\n/m, ""),
        );
      }),
    );
    fileOf(saved).then((path) =>
      cy.task<string>("file:read", path).then((text) => {
        expect(text).to.match(/^type: event$/m);
        expect(text).to.match(/^start: "?c\. 1077 BCE"?$/m);
        expect(text).to.match(/^place: "\[\[Bethlehem\]\]"$/m);
        expect(text).to.include('\ncharacters: ["[[David]]"]\n');
      }),
    );
  });

  it("Cancel writes nothing", () => {
    cy.openDoc("David");
    fileOf("David").then((path) =>
      cy.task<string>("file:read", path).then((before) => {
        cy.get("[data-testid=date-to-event-anointed]").click();
        cy.get("[data-testid=date-event-form-cancel]").click();
        cy.get(form).should("not.exist");
        cy.get("[data-testid=date-input-anointed]").should("have.value", "c. 1077 BCE");
        cy.task<string>("file:read", path).should("equal", before);
      }),
    );
    titles().should("not.include", saved);
  });

  it("keeps the Date and says why when the Event cannot be written", () => {
    cy.intercept("POST", "**/invoke/create_document", { statusCode: 500, body: { error: "disk full" } });
    expectConsoleErrors("disk full");
    cy.openDoc("David");
    cy.get("[data-testid=date-to-event-anointed]").click();
    cy.get("[data-testid=date-event-form-create]").click();
    cy.get("[data-testid=date-event-form-error]").should("contain", "Could not create this Event");
    cy.get("[data-testid=date-event-form-title]").should("have.value", title);
    cy.get("[data-testid=date-input-anointed]").should("have.value", "c. 1077 BCE");
    davidSays("anointed kept", (text) => /^anointed: "c\. 1077 BCE"$/m.test(text));
  });

  it("says the Date is still there when the Event is written but the Date cannot be removed", () => {
    cy.intercept("POST", "**/invoke/save_document", { statusCode: 500, body: { error: "disk full" } });
    expectConsoleErrors("disk full", "could not save");
    cy.openDoc("David");
    cy.get("[data-testid=date-to-event-anointed]").click();
    cy.get("[data-testid=date-event-form-create]").click();
    cy.contains("[data-sonner-toast]", "the Date “Anointed” is still on David").should("be.visible");
    titles().should("include", saved);
    davidSays("anointed kept", (text) => /^anointed: "c\. 1077 BCE"$/m.test(text));
  });
});
