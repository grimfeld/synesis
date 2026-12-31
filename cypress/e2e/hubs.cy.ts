import { expectConsoleErrors } from "../support/consoleErrors";
import { openIntroduction, pathLink, twoIntroductions, type Introductions } from "../support/sameTitled";
import { until } from "../support/until";
import { freshVaultEachTest, vaultFile } from "../support/vault";
import { liveWebGL2AtMost, mapSettled, trackWebGL2 } from "../support/map";

describe("Hub pages", () => {
  // Two "Introduction" chapters, in "Cy Book A" and "Cy Book B": made once,
  // for the spec's Vault: a second pair would make "Cy Book B" name two books.
  let intros: Introductions;
  before(() => twoIntroductions().then((x) => (intros = x)));
  beforeEach(() => cy.openApp());

  it("Source hub: header actions, reading trail grouped by child Source, no right panel", () => {
    cy.openDoc("The Watchtower");
    cy.get("[data-testid=right-panel]").should("not.exist");
    cy.hubTitle("The Watchtower");
    cy.get("[data-testid=hub-header]").should("contain", "Source");
    // Kind is a picker of the nine, not a text field (PLAN §28.1).
    cy.get("[data-testid=hub-source-kind]").should("contain", "Periodical");
    cy.get("button[aria-label='Open link']").should("exist");
    // A Clipping has its own section, showing its words rather than a title
    // it does not have (ADR 0013).
    cy.get("[data-testid=hub-clippings]").within(() => {
      cy.contains("Endurance is not merely putting up");
      cy.contains("par. 12");
    });
    // Its parts are a section of their own, above the Clippings (§28.4).
    cy.get("[data-testid=hub-contains]").should("contain", "The Watchtower 2024-03");
    cy.get("[data-testid=hub-trail]").should("not.contain", "Contains");
    // This Source has an About body, so the editor is open with its text.
    cy.get("[data-testid=hub-about] .cm-content").should(
      "contain",
      "Study edition",
    );
    cy.openDoc("Insight: Ephesus");
    cy.get("[data-testid=hub-about]").should(
      "contain",
      "Add a note about this work",
    );
  });

  it("Source hub: New Clipping from this Source pre-fills the dialog", () => {
    cy.openDoc("Jesus, the Way");
    cy.get("button[aria-label='New Clipping from this Source']").click();
    cy.get("[data-testid=new-doc-form]").should("contain", "Clipping");
    cy.get("[data-testid=new-doc-form] input[value='Jesus, the Way']").should(
      "exist",
    );
    cy.get("body").type("{esc}");
  });

  it("Book hub: chapter strip shaded by mentions", () => {
    cy.runCommand("Open a Passage");
    cy.get("[data-testid=goto-passage] input").type("Romans 8");
    cy.get("[data-testid=goto-passage]").contains("button", "Open").click();
    cy.get("button[aria-label='Up one level']").click();
    cy.hubTitle("Romans");
    cy.get("[data-testid=hub-header]").should("contain", "Book");
    cy.get("[data-testid=hub-strip] button").should("have.length", 16);
    cy.get("[data-testid=hub-strip] button").contains(/^5$/).click();
    cy.hubTitle("Romans 5");
    cy.get("[data-testid=hub-mentions]").should(
      "contain",
      "Endurance in trials",
    );
  });

  it("Chapter hub: verse strip, whole-chapter mentions, prev/next", () => {
    cy.runCommand("Open a Passage");
    cy.get("[data-testid=goto-passage] input").type("Romans 8");
    cy.get("[data-testid=goto-passage]").contains("button", "Open").click();
    cy.get("[data-testid=hub-strip] button").should("have.length", 39);
    cy.get("[data-testid=hub-mentions]").should("contain", "Reading plan");
    cy.get("button[aria-label=Next]").click();
    cy.hubTitle("Romans 9");
    cy.get("button[aria-label=Previous]").click();
    cy.hubTitle("Romans 8");
    cy.get("[data-testid=hub-strip] button").contains(/^28$/).click();
    cy.hubTitle("Romans 8:28");
    cy.get("[data-testid=hub-header]").should("contain", "Verse");
    cy.get("[data-testid=hub-mentions]").should("contain", "Reading plan");
  });

  it("Character hub: aliases as chips, backlinks grouped in Bible order", () => {
    cy.openDoc("Paul");
    cy.get("[data-testid=chips-aliases] [data-testid=chip]")
      .should("have.length", 3)
      .and("contain", "Saul of Tarsus");
    cy.get("[data-testid=backlinks]")
      .should("contain", "Paul in Ephesus")
      .and("contain", "In Bible order");
    // Aliases resolve links: [[Saul]] is Paul.
    cy.bridge<{ title: string } | null>("resolve_link", { target: "Saul" })
      .its("title")
      .should("equal", "Paul");
  });

  it("Place, Event and Journey hubs: aliases as chips, and an alias links", () => {
    cy.openDoc("Antioch");
    cy.hubTitle("Antioch");
    cy.get("[data-testid=chips-aliases] [data-testid=chip-add]").click();
    cy.get("[data-testid=chips-aliases] input").type("Syrian Antioch{enter}");
    cy.get("[data-testid=chips-aliases] [data-testid=chip]").should(
      "contain",
      "Syrian Antioch",
    );
    // The chips own the value, so the Properties grid does not offer it twice.
    cy.get("[data-testid=property-aliases]").should("not.exist");
    cy.wait(1000);
    cy.bridge<{ title: string } | null>("resolve_link", { target: "Syrian Antioch" })
      .its("title")
      .should("equal", "Antioch");
    cy.openDoc("Paul in Ephesus");
    cy.get("[data-testid=chips-aliases] [data-testid=chip-add]").should("exist");
    cy.openDoc("Paul's second missionary journey");
    cy.get("[data-testid=chips-aliases] [data-testid=chip-add]").should("exist");
  });

  it("Place hub: a document that Mentions it twice is one row, expandable", () => {
    // "Paul's second missionary journey" lists [[Antioch]] twice in its
    // `places` property — out and back. That is one Backlink, not two, and the
    // occurrences are still reachable behind the chevron.
    cy.openDoc("Antioch");
    cy.get("[data-testid=backlinks] [data-testid=backlink-row]")
      .filter(':contains("second missionary journey")')
      .should("have.length", 1)
      .as("row");
    cy.get("@row")
      .find("[data-testid=backlink-count]")
      .should("contain", "2 mentions");
    cy.get("@row").find("[data-testid=backlink-occurrences]").should("not.exist");
    cy.get("@row").find("[data-testid=backlink-expand]").click();
    cy.get("@row")
      .find("[data-testid=backlink-occurrences] li")
      .should("have.length", 2);
  });

  it("Place and Character hubs: ties from `places` and from Events, with when", () => {
    // David names Bethlehem in his `places`, and "David anointed king" names
    // both: one row, holding for his whole life and for the Event's time.
    cy.openDoc("Bethlehem");
    // The row's own link, not an Event under another row naming them.
    cy.contains("[data-testid=hub-ties] [data-testid=hub-tie] > button", /^David$/)
      .parent()
      .should("have.attr", "data-lifelong", "true")
      .find("[data-testid=hub-tie-event]")
      .should("contain", "David anointed king")
      .and("contain", "c. 1077 BCE");
    // Paul is in Ephesus only through "Paul in Ephesus", for its time.
    cy.openDoc("Ephesus");
    cy.contains("[data-testid=hub-ties] [data-testid=hub-tie] > button", /^Paul$/)
      .parent()
      .should("have.attr", "data-lifelong", "false")
      .find("[data-testid=hub-tie-event]")
      .should("contain", "Paul in Ephesus")
      .and("contain", "c. 52 CE");
    // The other way round: David's Places, from both sources.
    cy.openDoc("David");
    cy.get("[data-testid=hub-ties] [data-testid=hub-tie]")
      .should("contain", "Bethlehem")
      .and("contain", "Jerusalem");
    cy.contains("[data-testid=hub-ties] [data-testid=hub-tie] > button", /^Jerusalem$/)
      .parent()
      .find("[data-testid=hub-tie-lifelong]")
      .should("exist");
  });

  it("Concept hub: tag and link backlinks", () => {
    cy.openDoc("Endurance");
    cy.hubTitle("Endurance");
    cy.get("[data-testid=hub-header]")
      .should("contain", "Concept")
      .and("contain", "perseverance");
    cy.get("[data-testid=backlinks]")
      .should("contain", "Talk on endurance")
      .and("contain", "Endurance is not merely putting up");
  });

  it("Place hub: mini-map and jump to the Map view", () => {
    cy.bridge("set_map_type", { mapType: "topographic" });
    cy.openApp();
    cy.openDoc("Ephesus");
    // The Map's base map, in the chosen map type, drawn.
    cy.get("[data-testid=hub-map-view]")
      .should("have.attr", "data-map-type", "topographic")
      .and("have.attr", "data-ready", "true")
      .find(".maplibregl-canvas")
      .should("exist");
    cy.get("[data-testid=hub-map-pin]").should("exist");
    cy.get("[data-testid=hub-map-cannot-draw]").should("not.exist");
    cy.bridge("set_map_type", { mapType: "atlas" });
    cy.hubTitle("Ephesus");
    cy.get("[data-testid=hub-properties] input[value*=Selçuk]").should("exist");
    // Show on map: the Map at Ephesus, its card open.
    cy.get("[data-testid=hub-map]").click();
    cy.get("h1").should("contain", "Map");
    mapSettled();
    cy.get("[data-testid=map]").should(($m) => {
      const [lat, lon] = $m.attr("data-center")!.split(",").map(Number);
      expect(lat, "Ephesus's latitude").to.be.closeTo(37.94, 0.05);
      expect(lon, "Ephesus's longitude").to.be.closeTo(27.34, 0.05);
    });
    cy.docByTitle("Ephesus").then((p) => cy.get("[data-testid=map-pin-card]").should("have.attr", "data-id", p.id));
  });

  // A browser keeps only a few WebGL contexts: a small map that kept its own
  // after its page closed would, past that, leave a later one blank.
  it("Place hub: reopening Places' pages many times never leaves the mini-map blank", () => {
    trackWebGL2();
    for (let i = 0; i < 20; i++) {
      cy.openDoc(i % 2 ? "Corinth" : "Ephesus");
      cy.hubTitle(i % 2 ? "Corinth" : "Ephesus");
      cy.get("[data-testid=hub-map-view]").should("have.attr", "data-ready", "true");
    }
    liveWebGL2AtMost(1);
  });

  it("About: collapsed prompt expands into the editor and saves", () => {
    cy.openDoc("Timothy");
    cy.get("[data-testid=hub-about] button")
      .contains("Add a note about Timothy")
      .click();
    // Below Timothy's dates and Backlinks: in the pane's scroll, not on screen.
    cy.get("[data-testid=hub-about] .cm-content")
      .scrollIntoView()
      .should("be.visible")
      .type("Left in Ephesus, 1Ti 1:3.");
    cy.get("[data-testid=hub-about] .cm-passage").should("contain", "1Ti 1:3");
    cy.wait(1000);
    cy.docByTitle("Timothy").then((d) => {
      cy.task<string>("file:read", vaultFile(d.path)).then(
        (text) => expect(text).to.contain("Left in Ephesus"),
      );
    });
  });

  it("Scripture titles are read-only; Writing titles are editable", () => {
    cy.runCommand("Open a Passage");
    cy.get("[data-testid=goto-passage] input").type("John 3:16");
    cy.get("[data-testid=goto-passage]").contains("button", "Open").click();
    cy.hubTitle("John 3:16");
    cy.get("[data-testid=hub-header] [data-testid=doc-title]").should(
      "not.exist",
    );
    cy.get("button[aria-label=Delete]").should("not.exist");
  });

  // Spec #325: Part of in the Properties of a Source that stands alone uses
  // the Source picker, whose rows tell two "Introduction" chapters apart.
  it("Source hub: Part of picks the second of two same-named Sources by its path", () => {
    cy.wrap(intros).then(({ second }) => {
      cy.bridge("create_document", { docType: "source", title: "Cy Loose Part", fields: { kind: "chapter" }, body: "" });
      cy.openApp();
      cy.openDoc("Cy Loose Part");
      cy.get("[data-testid=hub-part-of] [data-testid=part-of-picker]")
        .should("have.attr", "aria-label", "Part of")
        .type("Introduction");
      cy.get("[data-testid=hub-part-of] [data-testid=picker-option]").should("have.length.at.least", 2);
      cy.contains("[data-testid=hub-part-of] [data-testid=picker-option]", "Cy Book B").click();
      cy.get("[data-testid=hub-breadcrumb]").should("contain", "Cy Book B").and("contain", "Introduction");
      cy.docByTitle<{ path: string }>("Cy Loose Part").then((d) =>
        cy.task<string>("file:read", vaultFile(d.path)).should("contain", `parent: "${pathLink(second)}"`),
      );
      // The breadcrumb's first step is the book the picked chapter sits in.
      cy.get("[data-testid=breadcrumb-step]").first().click();
      cy.hubTitle("Cy Book B");
    });
  });

  it("Source hub: Part of creates a book, and a chapter made there waits on Unshelved", () => {
    cy.bridge("create_document", { docType: "source", title: "Cy Standalone", fields: { kind: "article" }, body: "" });
    cy.openApp();
    cy.openDoc("Cy Standalone");
    // Never itself.
    cy.get("[data-testid=hub-part-of] [data-testid=part-of-picker]").type("Cy Standalone");
    cy.get("[data-testid=hub-part-of] [data-testid=picker-excluded]").should("contain", "Cy Standalone");
    cy.get("[data-testid=hub-part-of] [data-testid=part-of-picker]").clear().type("Cy Holder Chapter");
    cy.get("[data-testid=hub-part-of] [data-testid=picker-create]").click();
    cy.get("[data-testid=part-of-picker-kind-book]").should("have.attr", "aria-checked", "true");
    cy.get("[data-testid=part-of-picker-kind-chapter]").click();
    cy.get("[data-testid=part-of-picker-part-of]").should("not.exist");
    cy.get("[data-testid=part-of-picker-confirm]").click();
    cy.get("[data-testid=hub-breadcrumb]").should("contain", "Cy Holder Chapter");
    cy.runCommand("Go to Library");
    cy.get("[data-testid=shelf-unshelved]").should("contain", "Cy Holder Chapter");
  });

  // #323: a Note naming the second of two "Introduction" chapters by a path
  // link is in that one's reading trail and Backlinks, not the first one's.
  it("Source hub: a path link counts for the Source it opens, not one sharing its title", () => {
    cy.wrap(intros).then(({ second }) => {
      cy.bridge("create_document", {
        docType: "note",
        title: "Cy on the second introduction",
        fields: { source: pathLink(second) },
        body: "",
      });
      cy.bridge("create_document", {
        docType: "note",
        title: "Cy reading the second introduction",
        fields: {},
        body: `As ${pathLink(second)} puts it.\n`,
      });
      cy.openApp();
      openIntroduction("Cy Book B");
      cy.get("[data-testid=hub-trail]").should("contain", "Cy on the second introduction");
      cy.get("[data-testid=backlinks]").should("contain", "Cy reading the second introduction");
      openIntroduction("Cy Book A");
      cy.get("[data-testid=hub-trail]").should("not.contain", "Cy on the second introduction");
      cy.get("[data-testid=backlinks]").should("not.contain", "Cy reading the second introduction");
    });
  });

  describe("Section entries among a Passage's mentions (PLAN §35.2)", () => {
    const filler = (n: number) =>
      Array.from({ length: n }, (_, i) => `Filler paragraph ${i + 1}, long enough to take its own line.`).join("\n\n");
    // A long Note, its title heading on top (no Section), one Mention above
    // the first Section, two in `## par. 12` (one under `### Hope`), two in
    // `## par. 14`, and a fenced `# comment` that is no heading.
    const article = (title: string) =>
      cy
        .bridge("create_document", {
          docType: "note",
          title,
          fields: {},
          body: [
            `# ${title}`,
            "John 3:16 above every Section.",
            filler(20),
            "## par. 12",
            "John 3:16 in twelve.",
            filler(20),
            "### Hope",
            "John 3:16 under hope.",
            filler(20),
            "## par. 14",
            "```\n# comment\n```",
            "John 3:16 in fourteen.",
            "John 3:16 again in fourteen.",
            filler(20),
          ].join("\n\n") + "\n",
        })
        .then(() => cy.openApp());
    const openVerse = () => {
      cy.runCommand("Open a Passage");
      cy.get("[data-testid=goto-passage] input").type("John 3:16");
      cy.get("[data-testid=goto-passage]").contains("button", "Open").click();
      cy.hubTitle("John 3:16");
    };
    const row = (title: string) =>
      cy.get("[data-testid=hub-mentions] [data-testid=mention-row]").filter(`:contains("${title}")`);
    const atTop = (heading: string) =>
      cy.get("[data-testid=talk]").should(($talk) => {
        const talk = $talk[0];
        expect(talk.scrollTop, "scrolled down").to.be.greaterThan(0);
        const line = [...talk.querySelectorAll(".cm-line")].find(
          (l) => l.textContent?.trim().replace(/^#+\s*/, "") === heading,
        );
        expect(line, `the ${heading} heading is drawn`).to.exist;
        const gap = line!.getBoundingClientRect().top - talk.getBoundingClientRect().top;
        expect(Math.abs(gap), "the heading is at the top").to.be.lessThan(40);
      });

    it("lists a Note once, with one entry per Section it Mentions the Verse in", () => {
      article("Cy sectioned article");
      openVerse();
      row("Cy sectioned article").should("have.length", 1).as("row");
      // The row itself shows the Mention above every Section.
      cy.get("@row").find("> button").should("contain", "John 3:16 above every Section.");
      cy.get("@row")
        .find("[data-testid=section-entry]")
        .should("have.length", 3)
        .then(($e) => {
          const labels = [...$e].map((e) => e.querySelector("[data-testid=section-label]")!.textContent);
          const excerpts = [...$e].map((e) => e.querySelector("[data-testid=section-excerpt]")!.textContent);
          expect(labels).to.deep.equal(["par. 12", "par. 12 › Hope", "par. 14"]);
          // Each with the excerpt around its own (first) Mention.
          expect(excerpts).to.deep.equal([
            "John 3:16 in twelve.",
            "John 3:16 under hope.",
            "John 3:16 in fourteen.",
          ]);
        });
    });

    it("opens the Note at the Section from an entry, and at the top from its row", () => {
      article("Cy opened article");
      openVerse();
      row("Cy opened article").find("[data-testid=section-entry]").contains("Hope").click();
      cy.get("[data-testid=talk] .cm-content", { timeout: 10000 }).should("contain", "Filler paragraph 1,");
      atTop("Hope");

      openVerse();
      row("Cy opened article").find("> button").click();
      cy.get("[data-testid=talk] .cm-content", { timeout: 10000 }).should("contain", "Filler paragraph 1,");
      cy.wait(300); // a scroll, if any, would have landed by now
      cy.get("[data-testid=talk]").should(($talk) => expect($talk[0].scrollTop).to.equal(0));
    });

    it("opens a Section entry in the other Pane with Cmd/Ctrl, at the Section", () => {
      cy.viewport(1400, 900);
      article("Cy other-pane article");
      openVerse();
      row("Cy other-pane article")
        .find("[data-testid=section-entry]")
        .contains("par. 14")
        .click({ ctrlKey: true });
      cy.get("[data-testid=panes]").should("have.attr", "data-count", "2");
      cy.get("[data-testid=pane][data-pane=1] [data-testid=talk] .cm-content", { timeout: 10000 }).should(
        "contain",
        "Filler paragraph 1,",
      );
      cy.get("[data-testid=pane][data-pane=1]").within(() => atTop("par. 14"));
      // The layout is kept per Device: leave one Pane for the next test.
      cy.get("[data-testid=pane-close]").last().click();
      cy.get("[data-testid=panes]").should("have.attr", "data-count", "1");
    });

    it("shows the demo Study note's nested Section on Romans 5:3", () => {
      cy.runCommand("Open a Passage");
      cy.get("[data-testid=goto-passage] input").type("Romans 5:3");
      cy.get("[data-testid=goto-passage]").contains("button", "Open").click();
      row("Notes — Keep Enduring with Joy")
        .find("[data-testid=section-label]")
        .should("have.text", "par. 12 › Hope");
      row("Endurance in trials").find("[data-testid=section-label]").should("have.text", "Cross-references");
    });
  });

  describe("Section entries in Backlinks (PLAN §35.2)", () => {
    const filler = (n: number) =>
      Array.from({ length: n }, (_, i) => `Filler paragraph ${i + 1}, long enough to take its own line.`).join("\n\n");
    const backlinkRow = (title: string) =>
      cy.get("[data-testid=backlinks] [data-testid=backlink-row]").filter(`:contains("${title}")`);
    const labels = ($e: JQuery<HTMLElement>) =>
      [...$e].map((e) => e.querySelector("[data-testid=section-label]")!.textContent);

    it("gives a link or inline Tag inside a Section its entry; front matter stays whole-Note", () => {
      // A front-matter Tag and a link Property name Corinth for the whole
      // Note; a link above the first Section shows on the row; a link and an
      // inline Tag inside Sections each get an entry.
      cy.bridge("create_document", {
        docType: "note",
        title: "Cy backlinked article",
        fields: { tags: ["corinth"], visited: "[[Corinth]]" },
        body: [
          "# Cy backlinked article",
          "[[Corinth]] above every Section.",
          filler(20),
          "## Letters",
          "Paul wrote to [[Corinth]] twice.",
          filler(20),
          "### The second",
          "#corinth again, in tears.",
          filler(20),
        ].join("\n\n") + "\n",
      }).then(() => cy.openApp());
      cy.openDoc("Corinth");
      cy.hubTitle("Corinth");
      // One row: counts are per document, however many places name the Hub.
      backlinkRow("Cy backlinked article").should("have.length", 1).as("row");
      cy.get("@row").find("button").first().should("contain", "[[Corinth]] above every Section.");
      cy.get("@row")
        .find("[data-testid=section-entry]")
        .should("have.length", 2)
        .then(($e) => {
          expect(labels($e)).to.deep.equal(["Letters", "Letters › The second"]);
          const excerpts = [...$e].map((e) => e.querySelector("[data-testid=section-excerpt]")!.textContent);
          expect(excerpts).to.deep.equal(["Paul wrote to [[Corinth]] twice.", "#corinth again, in tears."]);
        });

      // An entry opens the Note at its Section; the row at the top.
      cy.get("@row").find("[data-testid=section-entry]").contains("The second").click();
      cy.get("[data-testid=talk] .cm-content", { timeout: 10000 }).should("contain", "Filler paragraph 1,");
      cy.get("[data-testid=talk]").should(($talk) => {
        const talk = $talk[0];
        expect(talk.scrollTop, "scrolled down").to.be.greaterThan(0);
        const line = [...talk.querySelectorAll(".cm-line")].find(
          (l) => l.textContent?.trim().replace(/^#+\s*/, "") === "The second",
        );
        expect(line, "the heading is drawn").to.exist;
        const gap = line!.getBoundingClientRect().top - talk.getBoundingClientRect().top;
        expect(Math.abs(gap), "the heading is at the top").to.be.lessThan(40);
      });
    });

    it("gives a Note that names the Hub only in front matter no entries", () => {
      cy.bridge("create_document", {
        docType: "note",
        title: "Cy front-matter only",
        fields: { tags: ["corinth"], visited: "[[Corinth]]" },
        body: "# Cy front-matter only\n\n## Letters\n\nNothing named here.\n",
      }).then(() => cy.openApp());
      cy.openDoc("Corinth");
      backlinkRow("Cy front-matter only").should("have.length", 1).find("[data-testid=section-entries]").should("not.exist");
    });

    it("labels a Composition's Section as on any Writing", () => {
      cy.bridge("create_document", {
        docType: "composition",
        title: "Cy talk",
        fields: {},
        body: "## Introduction\n\nWhen [[Corinth]] heard the letter.\n\n## Close\n\nAmen.\n",
      }).then(() => cy.openApp());
      cy.openDoc("Corinth");
      backlinkRow("Cy talk")
        .should("contain", "Cy talk")
        .find("[data-testid=section-label]")
        .should("have.text", "Introduction");
    });

    it("shows the demo Sections in Paul's Backlinks, grouped by Book, and in the side panel", () => {
      cy.openDoc("Paul");
      cy.hubTitle("Paul");
      backlinkRow("Endurance in trials").should("have.length", 1).find("[data-testid=section-label]").should("have.text", "Cross-references");
      backlinkRow("Talk on endurance").find("[data-testid=section-label]").should("have.text", "Body");
      backlinkRow("Notes — Keep Enduring with Joy").find("[data-testid=section-label]").should("have.text", "par. 15");

      // The side panel's Backlinks share the list: "Endurance in trials"
      // links this Note from its `## To do`.
      cy.openDoc("Undeserved kindness in Romans");
      cy.get("[data-testid=right-panel] [data-testid=backlink-row]")
        .filter(':contains("Endurance in trials")')
        .find("[data-testid=section-label]")
        .should("have.text", "To do");
    });
  });
});

// The Book of Jeremiah carries the same title, so a tie to the Character is
// written as a path link (PLAN §37, "The link").
const jeremiahLink = "[[Characters/jeremiah|Jeremiah]]";

// A Character's Events on its Hub (spec #363): Add Event picks an Event or,
// for a name that matches nothing, opens a short form in place; each row's ×
// takes the Character out of that Event, never the Event itself.
describe("Adding an Event from a Character's Hub", () => {
  freshVaultEachTest();
  beforeEach(() => cy.openApp());

  const section = "[data-testid=hub-events]";
  const row = "[data-testid=hub-event-row]";
  const add = "[data-testid=hub-events-add]";
  const picker = "[data-testid=hub-events-picker]";
  const search = "[data-testid=tie-picker-input]";
  const form = "[data-testid=hub-event-form]";
  const discovery = "Discovery of the book of the law";
  const fileOf = (title: string) => cy.docByTitle(title).then((d) => vaultFile(d.path));
  const fileSays = (title: string, what: string, ok: (text: string) => boolean) =>
    fileOf(title).then((path) => until(what, () => cy.task<string>("file:read", path), ok));

  /** Open the form for `title` from Add Event on the open Hub. */
  const openForm = (title: string) => {
    cy.get(add).click();
    cy.get(search).type(title);
    cy.get(`${picker} [data-testid=picker-create]`).should("contain", "New Event").click();
    cy.get(picker).should("not.exist");
    cy.get("[data-testid=hub-event-form-title]").should("have.value", title);
  };

  it("Jeremiah adds Discovery of the book of the law, in Jerusalem, and stays on his Hub", () => {
    cy.openDoc("Jeremiah");
    // No Event names him yet: the heading and its Add button, no rows.
    cy.get(section).should("contain", "Events");
    cy.get(row).should("not.exist");
    openForm(discovery);
    // He is already among its Characters.
    cy.docByTitle("Jeremiah").then((jeremiah) =>
      cy.get(`${form} [data-testid=hub-event-form-characters-row]`).should("have.length", 1).and("have.attr", "data-id", jeremiah.id),
    );
    cy.get("[data-testid=hub-event-form-start]").type("622 BCE");
    cy.get("[data-testid=hub-event-form-place-add]").click();
    cy.get("[data-testid=hub-event-form-place-picker]").within(() => {
      cy.get(search).type("Jerusalem");
      cy.contains("[data-testid=picker-option]", "Jerusalem").click();
    });
    cy.get("[data-testid=hub-event-form-place-row]").should("contain", "Jerusalem");
    cy.get("[data-testid=hub-event-form-create]").click();
    cy.get(form).should("not.exist");
    cy.hubTitle("Jeremiah");
    cy.get(row).should("have.length", 1).and("contain", discovery);
    cy.get(`${row} [data-testid=event-date]`).should("have.text", "622 BCE");
    cy.get(`${row} [data-testid=hub-event-row-place]`).should("contain", "Jerusalem");
    // His own name is not repeated in his own row.
    cy.get(`${row} [data-testid=hub-event-row-character]`).should("not.exist");
    fileSays(
      discovery,
      "the new Event's front matter",
      (text) =>
        /^type: event$/m.test(text) &&
        /^start: "?622 BCE"?$/m.test(text) &&
        /^place: "\[\[Jerusalem\]\]"$/m.test(text) &&
        text.includes(`\ncharacters: ["${jeremiahLink}"]\n`),
    );
    // Jerusalem's Hub lists it too.
    cy.openDoc("Jerusalem");
    cy.contains(row, discovery).find("[data-testid=hub-event-row-character]").should("contain", "Jeremiah");
  });

  it("backing out of the form writes nothing", () => {
    cy.openDoc("Jeremiah");
    openForm("A day in Anathoth");
    cy.get("[data-testid=hub-event-form-cancel]").click();
    cy.get(form).should("not.exist");
    cy.get(add).should("exist");
    cy.get(row).should("not.exist");
    cy.query<{ title: string }[]>({ kind: "list", docType: null }).then((docs) =>
      expect(docs.map((d) => d.title)).not.to.include("A day in Anathoth"),
    );
  });

  it("keeps what was typed and shows the message when the form's write fails", () => {
    cy.intercept("POST", "**/invoke/create_document", { statusCode: 500, body: { error: "disk full" } });
    expectConsoleErrors("disk full");
    cy.openDoc("Jeremiah");
    openForm(discovery);
    cy.get("[data-testid=hub-event-form-start]").type("622 BCE");
    cy.get("[data-testid=hub-event-form-create]").click();
    cy.get("[data-testid=hub-event-form-error]").should("contain", "Could not create this Event");
    cy.get("[data-testid=hub-event-form-title]").should("have.value", discovery);
    cy.get("[data-testid=hub-event-form-start]").should("have.value", "622 BCE");
    cy.get(`${form} [data-testid=hub-event-form-characters-row]`).should("have.length", 1);
    cy.get(row).should("not.exist");
  });

  it("picks an existing Event, then takes him out of it with its ×, keeping the Event", () => {
    cy.openDoc("Jeremiah");
    cy.get(add).click();
    cy.get(picker).should("have.attr", "data-shell", "popover");
    cy.get(search).type("Destruction of Jerusalem by Bab");
    cy.contains(`${picker} [data-testid=picker-option]`, "Destruction of Jerusalem by Babylon").click();
    cy.get(picker).should("not.exist");
    cy.hubTitle("Jeremiah");
    cy.get(row).should("have.length", 1).and("contain", "Destruction of Jerusalem by Babylon");
    cy.get(`${row} [data-testid=event-date]`).should("have.text", "607 BCE");
    fileSays("Destruction of Jerusalem by Babylon", "Jeremiah added", (text) =>
      text.includes(`\ncharacters: ["${jeremiahLink}"]\n`) && /^place: "\[\[Jerusalem\]\]"$/m.test(text),
    );
    cy.get(`${row} [data-testid=hub-event-remove]`).click();
    cy.get(row).should("not.exist");
    cy.get(add).should("exist");
    fileSays("Destruction of Jerusalem by Babylon", "Jeremiah taken out", (text) =>
      !/^characters:/m.test(text) && !text.includes("|Jeremiah]]") && /^place: "\[\[Jerusalem\]\]"$/m.test(text),
    );
    cy.docByTitle("Destruction of Jerusalem by Babylon").its("type").should("equal", "event");
  });

  it("says why, naming the Event and its Characters, when they cannot be read back, and writes nothing", () => {
    cy.bridge("create_document", {
      docType: "event",
      title: "Cy commented",
      fields: { characters: ["[[Jeremiah]]"] },
      body: "",
    });
    fileOf("Cy commented").then((path) =>
      cy.task<string>("file:read", path).then((text) => {
        const commented = text.replace(/^(characters:.*)$/m, "$1 # who was there");
        expect(commented, "the comment is written").not.to.equal(text);
        cy.task("file:write", { path, text: commented });
      }),
    );
    cy.openApp();
    cy.openDoc("Jeremiah");
    cy.contains(row, "Cy commented").find("[data-testid=hub-event-remove]").click();
    cy.contains("[data-sonner-toast]", "cannot change Characters in Cy commented").should("be.visible");
    cy.contains(row, "Cy commented").should("exist");
    fileSays("Cy commented", "the comment kept", (text) => text.includes("# who was there") && text.includes("[[Jeremiah]]"));
  });

  it("opens the pickers as a bottom Sheet on a phone", () => {
    cy.viewport(390, 844);
    cy.openApp();
    cy.openDoc("Jeremiah");
    cy.get(add).scrollIntoView().click();
    cy.get(picker).should("have.attr", "data-shell", "sheet");
    cy.get(search).type(discovery);
    cy.get(`${picker} [data-testid=picker-create]`).click();
    cy.get("[data-testid=hub-event-form-place-add]").scrollIntoView().click();
    cy.get("[data-testid=hub-event-form-place-picker]").should("have.attr", "data-shell", "sheet");
  });
});

describe("Adding an Event from a Place's Hub", () => {
  freshVaultEachTest();
  beforeEach(() => cy.openApp());

  const row = "[data-testid=hub-event-row]";
  const add = "[data-testid=hub-events-add]";
  const picker = "[data-testid=hub-events-picker]";
  const search = "[data-testid=tie-picker-input]";
  const form = "[data-testid=hub-event-form]";
  const unavailable = "[data-testid=picker-unavailable]";
  const discovery = "Discovery of the book of the law";
  const fileOf = (title: string) => cy.docByTitle(title).then((d) => vaultFile(d.path));
  const fileSays = (title: string, what: string, ok: (text: string) => boolean) =>
    fileOf(title).then((path) => until(what, () => cy.task<string>("file:read", path), ok));

  it("Jerusalem adds Discovery of the book of the law, with Jeremiah, and stays on its Hub", () => {
    cy.openDoc("Jerusalem");
    cy.contains(row, discovery).should("not.exist");
    cy.get(add).click();
    cy.get(search).type(discovery);
    cy.get(`${picker} [data-testid=picker-create]`).should("contain", "New Event").click();
    cy.get("[data-testid=hub-event-form-title]").should("have.value", discovery);
    // This Place is already filled in; nobody among its Characters yet.
    cy.docByTitle("Jerusalem").then((jerusalem) =>
      cy.get("[data-testid=hub-event-form-place-row]").should("have.attr", "data-id", jerusalem.id),
    );
    cy.get(`${form} [data-testid=hub-event-form-characters-row]`).should("not.exist");
    cy.get("[data-testid=hub-event-form-start]").type("622 BCE");
    cy.get("[data-testid=hub-event-form-characters-add]").click();
    cy.get("[data-testid=hub-event-form-characters-picker]").within(() => {
      cy.get(search).type("Jeremiah");
      cy.contains("[data-testid=picker-option]", "Jeremiah").click();
    });
    cy.get(`${form} [data-testid=hub-event-form-characters-row]`).should("have.length", 1).and("contain", "Jeremiah");
    cy.get("[data-testid=hub-event-form-create]").click();
    cy.get(form).should("not.exist");
    cy.hubTitle("Jerusalem");
    cy.contains(row, discovery).within(() => {
      cy.get("[data-testid=event-date]").should("have.text", "622 BCE");
      cy.get("[data-testid=hub-event-row-character]").should("have.length", 1).and("contain", "Jeremiah");
      // This Place is not repeated in its own row.
      cy.get("[data-testid=hub-event-row-place]").should("not.exist");
    });
    fileSays(
      discovery,
      "the new Event's front matter",
      (text) =>
        /^type: event$/m.test(text) &&
        /^start: "?622 BCE"?$/m.test(text) &&
        /^place: "\[\[Jerusalem\]\]"$/m.test(text) &&
        text.includes(`\ncharacters: ["${jeremiahLink}"]\n`),
    );
    // Jeremiah's Hub lists it, in Jerusalem.
    cy.openDoc("Jeremiah");
    cy.contains(row, discovery).find("[data-testid=hub-event-row-place]").should("contain", "Jerusalem");
  });

  it("sets the Place of an Event that has none, then clears only that with its ×", () => {
    const entry = "Entry into the Promised Land";
    cy.openDoc("Jerusalem");
    cy.get(add).click();
    cy.get(picker).should("have.attr", "data-shell", "popover");
    cy.get(search).type("Entry into the Prom");
    cy.contains(`${picker} [data-testid=picker-option]`, entry).click();
    cy.get(picker).should("not.exist");
    cy.hubTitle("Jerusalem");
    cy.contains(row, entry).should("exist");
    fileSays(entry, "its Place set to Jerusalem", (text) => /^place: "\[\[Jerusalem\]\]"$/m.test(text));
    cy.contains(row, entry).find("[data-testid=hub-event-remove]").click();
    cy.contains(row, entry).should("not.exist");
    fileSays(
      entry,
      "its Place cleared, the rest kept",
      (text) => !text.includes("[[Jerusalem]]") && /^start: "?1473 BCE"?$/m.test(text) && /^characters: \[\]$/m.test(text),
    );
    cy.docByTitle(entry).its("type").should("equal", "event");
    // The other Events in Jerusalem are still listed.
    cy.contains(row, "Return from exile").should("exist");
  });

  it("shows an Event in another Place as not available, with that Place, and never moves it", () => {
    cy.openDoc("Jerusalem");
    cy.get(add).click();
    cy.get(search).type("Paul in");
    cy.contains(`${picker} ${unavailable}`, "Paul in Ephesus").should("contain", "Not available: in Ephesus");
    cy.contains(`${picker} ${unavailable}`, "Paul in Rome").should("contain", "Not available: in Rome");
    cy.get(`${picker} [data-testid=picker-option]`).should("not.exist");
    // Its exact title offers no second Event of that name either.
    cy.get(search).clear().type("Paul in Ephesus");
    cy.get(`${picker} [data-testid=picker-create]`).should("not.exist");
    cy.contains(`${picker} ${unavailable}`, "Paul in Ephesus").click();
    cy.get(search).type("{enter}");
    cy.get(picker).should("exist");
    // Reached by the arrows, read out as not available; Enter chooses nothing.
    cy.get(search).type("{downarrow}");
    cy.get(`${picker} ${unavailable}`)
      .first()
      .should("have.attr", "aria-selected", "true")
      .and("have.attr", "aria-disabled", "true")
      .invoke("attr", "id")
      .then((id) => cy.get(search).should("have.attr", "aria-activedescendant", id));
    cy.get(search).type("{enter}");
    cy.get(picker).should("exist");
    cy.contains(row, "Paul in Ephesus").should("not.exist");
    fileOf("Paul in Ephesus").then((path) =>
      cy.task<string>("file:read", path).should("match", /^place: "\[\[Ephesus\]\]"$/m),
    );
  });

  it("keeps the lists as they were when the write fails", () => {
    cy.intercept("POST", "**/invoke/save_document", { statusCode: 500, body: { error: "disk full" } });
    expectConsoleErrors("disk full", "could not save");
    cy.openDoc("Jerusalem");
    cy.get(row).its("length").then((before) => {
      cy.get(add).click();
      cy.get(search).type("Entry into the Prom");
      cy.contains(`${picker} [data-testid=picker-option]`, "Entry into the Promised Land").click();
      cy.contains("Could not save this change").should("be.visible");
      cy.get(row).should("have.length", before);
      cy.contains(row, "Entry into the Promised Land").should("not.exist");
    });
  });

  it("opens the picker as a bottom Sheet on a phone, not-available rows included", () => {
    cy.viewport(390, 844);
    cy.openApp();
    cy.openDoc("Jerusalem");
    cy.get(add).scrollIntoView().click();
    cy.get(picker).should("have.attr", "data-shell", "sheet");
    cy.get(search).type("Paul in Ephesus");
    cy.get(`${picker} ${unavailable}`).should("be.visible").and("contain", "Ephesus");
  });
});

describe("Events on a Concept's or a Journey's Hub", () => {
  freshVaultEachTest();
  beforeEach(() => cy.openApp());

  it("lists the Events naming the page, read-only", () => {
    cy.bridge("create_document", {
      docType: "event",
      title: "Cy endurance tested",
      fields: { characters: ["[[Endurance]]"] },
      body: "",
    }).then(() => cy.openApp());
    cy.openDoc("Endurance");
    cy.hubTitle("Endurance");
    cy.contains("[data-testid=hub-events] [data-testid=hub-event-row]", "Cy endurance tested").should("exist");
    cy.get("[data-testid=hub-events-add]").should("not.exist");
    cy.get("[data-testid=hub-event-remove]").should("not.exist");
  });
});

describe("Places on a Character's Hub, Characters here on a Place's (spec #363)", () => {
  freshVaultEachTest();
  beforeEach(() => cy.openApp());

  const section = "[data-testid=hub-ties]";
  const row = "[data-testid=hub-tie]";
  const remove = "[data-testid=hub-tie-remove]";
  const add = "[data-testid=hub-ties-add]";
  const picker = "[data-testid=hub-ties-picker]";
  const search = "[data-testid=tie-picker-input]";
  const fileOf = (title: string) => cy.docByTitle(title).then((d) => vaultFile(d.path));
  const fileSays = (title: string, what: string, ok: (text: string) => boolean) =>
    fileOf(title).then((path) => until(what, () => cy.task<string>("file:read", path), ok));
  const rowOf = (title: string) => cy.contains(`${section} ${row} > button`, new RegExp(`^${title}$`)).parent();

  it("adds a Place to Jeremiah's `places` and takes one out, never the page", () => {
    cy.openDoc("Jeremiah");
    rowOf("Jerusalem").should("have.attr", "data-lifelong", "true").find(remove).should("be.visible");
    cy.get(add).should("contain", "Add Place").click();
    cy.get(picker).should("have.attr", "data-shell", "popover");
    // Already named in `places`: not offered again.
    cy.get(search).type("Jerusalem");
    cy.get(`${picker} [data-testid=picker-excluded]`).should("exist");
    cy.get(search).clear().type("Babyl");
    cy.get(`${picker} [data-testid=picker-option]`).contains("Babylon").click();
    cy.get(picker).should("not.exist");
    rowOf("Babylon").should("have.attr", "data-lifelong", "true");
    fileSays("Jeremiah", "Babylon added", (text) =>
      text.includes('places: ["[[Anathoth]]", "[[Jerusalem]]", "[[Babylon]]"]'),
    );
    rowOf("Anathoth").find(remove).click();
    cy.contains(`${section} ${row} > button`, /^Anathoth$/).should("not.exist");
    fileSays("Jeremiah", "Anathoth taken out", (text) => text.includes('places: ["[[Jerusalem]]", "[[Babylon]]"]'));
    cy.docByTitle("Anathoth").its("type").should("equal", "place");
  });

  it("creates a missing Place, or one from the Bible places with its position", () => {
    cy.openDoc("Jeremiah");
    cy.get(add).click();
    cy.get(search).type("Miletus");
    cy.get(`${picker} [data-testid=picker-extra]`).first().should("contain", "Miletus").click();
    rowOf("Miletus").should("exist");
    cy.docByTitle("Miletus").then((d) =>
      cy.task<string>("file:read", vaultFile(d.path)).should("match", /lat: 37\./),
    );
    cy.get(add).click();
    cy.get(search).type("Zzyzx Springs");
    cy.get(`${picker} [data-testid=picker-create]`).should("contain", "Create Place").click();
    rowOf("Zzyzx Springs").should("exist");
    cy.docByTitle("Zzyzx Springs").its("type").should("equal", "place");
    fileSays("Jeremiah", "both written", (text) =>
      text.includes('places: ["[[Anathoth]]", "[[Jerusalem]]", "[[Miletus]]", "[[Zzyzx Springs]]"]'),
    );
  });

  it("adds a Character here from Jerusalem's Hub, in that Character's `places`, and takes Jeremiah out", () => {
    cy.openDoc("Jerusalem");
    cy.get(add).should("contain", "Add Character").click();
    cy.get(search).type("Timoth");
    cy.get(`${picker} [data-testid=picker-option]`).contains("Timothy").click();
    rowOf("Timothy").should("have.attr", "data-lifelong", "true");
    fileSays("Timothy", "Jerusalem in Timothy's places", (text) => /^places: \["\[\[Jerusalem\]\]"\]$/m.test(text));
    rowOf("Jeremiah").find(remove).click();
    cy.contains(`${section} ${row} > button`, /^Jeremiah$/).should("not.exist");
    fileSays("Jeremiah", "Jerusalem taken out, Anathoth kept", (text) => text.includes('places: ["[[Anathoth]]"]'));
    cy.docByTitle("Jerusalem").its("type").should("equal", "place");
  });

  it("creates a missing Character from a Place's Hub", () => {
    cy.openDoc("Jerusalem");
    cy.get(add).click();
    cy.get(search).type("Baruch son of Neriah");
    cy.get(`${picker} [data-testid=picker-create]`).should("contain", "Create Character").click();
    rowOf("Baruch son of Neriah").should("exist");
    cy.docByTitle("Baruch son of Neriah").its("type").should("equal", "character");
    fileSays("Baruch son of Neriah", "Jerusalem written", (text) => text.includes('places: ["[[Jerusalem]]"]'));
  });

  it("gives no × to a tie that holds only through Events, and names those Events", () => {
    cy.openDoc("Ephesus");
    rowOf("Paul").should("have.attr", "data-lifelong", "false").within(() => {
      cy.get(remove).should("not.exist");
      cy.get("[data-testid=hub-tie-event]").should("contain", "Paul in Ephesus");
    });
    cy.openDoc("Paul");
    rowOf("Ephesus").find(remove).should("not.exist");
  });

  it("says where Jesus was born and died on both sides, with the Date as written and no ×", () => {
    // Jesus: `born_place: "[[Bethlehem]]"`, `died_place: "[[Jerusalem]]"`,
    // and "Death of Jesus" in Jerusalem: one row that says each way.
    cy.openDoc("Jesus");
    rowOf("Bethlehem").within(() => {
      cy.get(remove).should("not.exist");
      cy.get("[data-testid=hub-tie-life][data-kind=born] [data-testid=hub-tie-life-date]").should(
        "have.text",
        "2 BCE",
      );
    });
    rowOf("Jerusalem").within(() => {
      cy.get(remove).should("not.exist");
      cy.get("[data-testid=hub-tie-life][data-kind=died] [data-testid=hub-tie-life-date]").should(
        "have.text",
        "14 Nisan 33 CE",
      );
      cy.get("[data-testid=hub-tie-event]").should("contain", "Death of Jesus");
    });
    // Shown beside the Date, never also as raw Properties or as a Relation.
    cy.get("[data-testid=hub-properties] [data-testid=property-born_place]").should("not.exist");
    cy.get("[data-testid=hub-properties] [data-testid=property-died_place]").should("not.exist");
    cy.openDoc("Bethlehem");
    rowOf("Jesus").within(() => {
      cy.get(remove).should("not.exist");
      cy.get("[data-testid=hub-tie-life][data-kind=born]").should("contain", "2 BCE");
    });
    // Two Events of his with a Place of their own (spec #545): Egypt and Emmaus.
    cy.openDoc("Jesus");
    rowOf("Egypt").find("[data-testid=hub-tie-event]").should("contain", "Flight into Egypt");
    rowOf("Emmaus").find("[data-testid=hub-tie-event]").should("contain", "Jesus on the road to Emmaus");
    cy.get(`${section} ${row}`).should("have.length", 4);
    cy.openDoc("Jerusalem");
    rowOf("Jesus").find("[data-testid=hub-tie-life][data-kind=died]").should("contain", "14 Nisan 33 CE");
  });

  // Show on map from a Character (spec #545): the follow panel on the Places
  // of his life in date order, the undated last, no line drawn between them.
  it("follows Jesus on the Map from his page, Bethlehem to Emmaus, and comes back", () => {
    cy.openDoc("Jesus");
    cy.get("[data-testid=character-show-on-map]").scrollIntoView().should("contain", "Show on map").click();
    cy.get("h1").should("contain", "Map");
    mapSettled();
    cy.get("[data-testid=map-follow]").should("be.visible").and("have.attr", "data-layout", "panel");
    cy.get("[data-testid=map-follow-title]").should("have.text", "Jesus");
    cy.get("[data-testid=map-follow-dates]").should("have.text", "2 BCE – 14 Nisan 33 CE");
    cy.get("[data-testid=map-follow-stop-title]").then(($t) =>
      expect([...$t].map((el) => el.textContent)).to.deep.equal(["Bethlehem", "Egypt", "Jerusalem", "Emmaus"]),
    );
    cy.get("[data-testid=map-follow-stop][data-n=1] [data-testid=map-follow-tie]").should("have.text", "Born here · 2 BCE");
    cy.get("[data-testid=map-follow-stop][data-n=4]")
      .should("have.attr", "data-mark", "undated")
      .find("[data-testid=map-follow-undated]")
      .should("have.text", "Undated");
    cy.get("[data-testid=map] .map-route").should("not.exist");
    cy.docByTitle("Bethlehem").then((p) =>
      cy.get("[data-testid=map] [data-testid=map-pin][data-current=true]").should("have.attr", "data-id", p.id),
    );
    // Next goes to Egypt, the Map on it.
    cy.get("[data-testid=map-follow-next]").click();
    cy.get("[data-testid=map-follow-status]").should("have.text", "Place 2 of 4: Egypt");
    mapSettled();
    cy.get("[data-testid=map]").should(($m) => {
      const [lat, lon] = $m.attr("data-center")!.split(",").map(Number);
      expect(lat, "Egypt's latitude").to.be.closeTo(30.13, 0.5);
      expect(lon, "Egypt's longitude").to.be.closeTo(31.31, 0.5);
    });
    // Open their page comes back to his Hub; Show on map starts again.
    cy.get("[data-testid=map-follow-edit]").should("contain", "Open their page").click();
    cy.hubTitle("Jesus");
    cy.get("[data-testid=character-show-on-map]").scrollIntoView().click();
    mapSettled();
    cy.get("[data-testid=map-follow-status]").should("have.text", "Place 1 of 4: Bethlehem");
    cy.get("[data-testid=map-follow-close]").click();
    cy.get("[data-testid=map-follow]").should("not.exist");
  });

  // The Dates rows' Place (spec #355): set, changed and cleared beside Born
  // and Died; the Date's text is never touched, and both Hubs follow.
  it("clears, sets and changes Jesus's birth and death Places from the Dates rows, seen from Bethlehem too", () => {
    cy.openDoc("Jesus");
    cy.get("[data-testid=life-place-born-row]").should("have.attr", "data-id").then((beth) => {
      cy.docByTitle("Bethlehem").its("id").should("equal", beth);
    });
    cy.get("[data-testid=life-place-died-row]").should("contain", "Jerusalem");
    cy.get("[data-testid=life-place-born-add]").should("contain", "Change Place");
    // No Turn into an Event on Born and Died.
    cy.get("[data-testid=date-to-event-born]").should("not.exist");
    cy.get("[data-testid=life-place-born-remove]").click();
    cy.get("[data-testid=life-place-born-row]").should("not.exist");
    cy.get("[data-testid=life-place-born-add]").should("contain", "Add Place");
    fileSays(
      "Jesus",
      "born_place removed, born kept",
      (text) => !text.includes("born_place") && text.includes('born: "2 BCE"') && text.includes("died_place"),
    );
    cy.contains(`${section} ${row} > button`, /^Bethlehem$/).should("not.exist");
    cy.openDoc("Bethlehem");
    cy.contains(`${section} ${row} > button`, /^Jesus$/).should("not.exist");
    cy.openDoc("Jesus");
    cy.get("[data-testid=life-place-born-add]").click();
    cy.get("[data-testid=life-place-born-picker]").should("have.attr", "data-shell", "popover");
    cy.get(search).type("Bethle");
    cy.get("[data-testid=life-place-born-picker] [data-testid=picker-option]").contains("Bethlehem").click();
    cy.get("[data-testid=life-place-born-row]").should("contain", "Bethlehem");
    fileSays("Jesus", "born_place written again", (text) =>
      text.includes('born_place: "[[Bethlehem]]"') && text.includes('born: "2 BCE"'),
    );
    rowOf("Bethlehem").find("[data-testid=hub-tie-life][data-kind=born]").should("contain", "2 BCE");
    cy.get("[data-testid=date-input-born]").should("have.value", "2 BCE");
    // Changed: Jerusalem keeps Jesus through "Death of Jesus" only.
    cy.get("[data-testid=life-place-died-add]").should("contain", "Change Place").click();
    cy.get(search).type("Gethse");
    cy.get("[data-testid=life-place-died-picker] [data-testid=picker-option]").contains("Gethsemane").click();
    cy.get("[data-testid=life-place-died-row]").should("contain", "Gethsemane");
    fileSays("Jesus", "died_place changed, died kept", (text) =>
      text.includes('died_place: "[[Gethsemane]]"') && text.includes('died: "14 Nisan 33 CE"'),
    );
    rowOf("Jerusalem").within(() => {
      cy.get("[data-testid=hub-tie-life]").should("not.exist");
      cy.get("[data-testid=hub-tie-event]").should("contain", "Death of Jesus");
    });
    rowOf("Gethsemane").find("[data-testid=hub-tie-life][data-kind=died]").should("contain", "14 Nisan 33 CE");
    cy.openDoc("Bethlehem");
    rowOf("Jesus").find("[data-testid=hub-tie-life][data-kind=born]").should("contain", "2 BCE");
  });

  it("shows a Born row with an empty Date when only its Place is set, made from the Bible places", () => {
    cy.openDoc("Peter");
    cy.get("[data-testid=date-born]").should("not.exist");
    // Peter has a Died and no Born: "Add Date" offers the missing half.
    cy.get("[data-testid=hub-dates] [data-testid=add-date]").click();
    cy.get("[data-testid=add-date-half]").click();
    cy.get("[data-testid=life-place-born-add]").should("contain", "Add Place").click();
    cy.get(search).type("Miletus");
    cy.get("[data-testid=life-place-born-picker] [data-testid=picker-extra]").first().should("contain", "Miletus").click();
    fileSays("Peter", "born_place without born", (text) =>
      text.includes('born_place: "[[Miletus]]"') && !/^born:/m.test(text),
    );
    cy.docByTitle("Miletus").then((d) => cy.task<string>("file:read", vaultFile(d.path)).should("match", /lat: 37\./));
    // Still there once the page is opened afresh, with no Date.
    cy.openApp();
    cy.openDoc("Peter");
    cy.get("[data-testid=date-input-born]").should("have.value", "");
    cy.get("[data-testid=life-place-born-row]").should("contain", "Miletus");
    cy.get("[data-testid=date-input-died]").should("have.value", "c. 64 CE");
    rowOf("Miletus").within(() => {
      cy.get("[data-testid=hub-tie-life][data-kind=born]").should("exist");
      cy.get("[data-testid=hub-tie-life-date]").should("not.exist");
    });
  });

  it("opens a Born Place picker as a bottom Sheet on a phone", () => {
    cy.viewport(390, 844);
    cy.openApp();
    cy.openDoc("Jesus");
    cy.get("[data-testid=life-place-born-remove]").scrollIntoView().should("be.visible");
    cy.get("[data-testid=life-place-born-add]").click();
    cy.get("[data-testid=life-place-born-picker]").should("have.attr", "data-shell", "sheet");
    cy.get(search).type("Egyp");
    cy.get("[data-testid=life-place-born-picker] [data-testid=picker-option]").contains("Egypt").click();
    cy.get("[data-testid=life-place-born-row]").should("contain", "Egypt");
  });

  it("keeps a birth Place that is not a link to a Place in Properties, with a hint", () => {
    cy.openDoc("Jesus");
    cy.docByTitle("Jesus").then((d) =>
      cy.task<string>("file:read", vaultFile(d.path)).then((text) =>
        cy.task("file:write", {
          path: vaultFile(d.path),
          text: text.replace('born_place: "[[Bethlehem]]"', "born_place: Bethlehem of Judea"),
        }),
      ),
    );
    // The watcher's event does not reach the dev bridge: open the page afresh.
    cy.openApp();
    cy.openDoc("Jesus");
    cy.get("[data-testid=hub-properties] [data-testid=property-born_place]", { timeout: 10000 })
      .should("exist")
      .find("input")
      .should("have.value", "Bethlehem of Judea");
    cy.get("[data-testid=property-hint-born_place]").should("be.visible");
    cy.contains(`${section} ${row} > button`, /^Bethlehem$/).should("not.exist");
  });

  it("keeps the typing in the Character's own Pane", () => {
    cy.openDoc("Jeremiah");
    cy.get("[data-testid=hub-about] .cm-content").type(" He bought a field.");
    cy.get(add).click();
    cy.get(search).type("Egyp");
    cy.get(`${picker} [data-testid=picker-option]`).contains("Egypt").click();
    fileSays(
      "Jeremiah",
      "the Place and the typing",
      (text) => text.includes('"[[Egypt]]"]') && text.includes("He bought a field."),
    );
    cy.get("[data-testid=hub-about] .cm-content").should("contain", "He bought a field.");
  });

  it("opens the picker as a bottom Sheet on a phone, with the × visible", () => {
    cy.viewport(390, 844);
    cy.openApp();
    cy.openDoc("Jeremiah");
    rowOf("Anathoth").find(remove).scrollIntoView().should("be.visible");
    cy.get(add).scrollIntoView().click();
    cy.get(picker).should("have.attr", "data-shell", "sheet");
    cy.get(search).type("Rom");
    cy.get(`${picker} [data-testid=picker-option]`).contains("Rome").click();
    rowOf("Rome").should("exist");
  });

  it("says so when the write fails, and the lists stay as they were", () => {
    cy.intercept("POST", "**/invoke/save_document", { statusCode: 500, body: { error: "disk full" } });
    expectConsoleErrors("disk full", "could not save");
    cy.openDoc("Jerusalem");
    cy.get(add).click();
    cy.get(search).type("Timoth");
    cy.get(`${picker} [data-testid=picker-option]`).contains("Timothy").click();
    cy.contains("[data-sonner-toast]", "Could not save this change").should("be.visible");
    cy.contains(`${section} ${row} > button`, /^Timothy$/).should("not.exist");
    rowOf("Jeremiah").find(remove).click();
    rowOf("Jeremiah").should("exist");
    fileOf("Jeremiah").then((path) =>
      cy.task<string>("file:read", path).should("contain", 'places: ["[[Anathoth]]", "[[Jerusalem]]"]'),
    );
  });
});
