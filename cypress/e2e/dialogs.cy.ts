import { showAll } from "../support/map";
import { pathLink, twoIntroductions, type Introductions } from "../support/sameTitled";
import { vaultFile } from "../support/vault";

const noteFile = (title: string) =>
  cy.docByTitle<{ path: string }>(title).then((d) => cy.task<string>("file:read", vaultFile(d.path)));
const sourceTitles = () =>
  cy.query<{ title: string }[]>({ kind: "list", docType: "source" }).then((xs) => xs.map((x) => x.title));
// A picker's box is named by a caption of its own: a <label for> it, never a
// <label> around the whole picker, whose text would all become its name.
const labelledBy = (testId: string, name: string) =>
  cy.get(`[data-testid=${testId}]`).should(($input) => {
    const input = $input[0] as HTMLInputElement;
    expect($input.closest("label"), "label around the box").to.have.length(0);
    expect(Array.from(input.labels ?? [], (l) => [l.htmlFor, l.textContent])).to.deep.equal([[input.id, name]]);
  });
const inFlow = () => cy.get("[data-testid=new-doc-form] [role=listbox]").should("have.css", "position", "static");

describe("Dialogs", () => {
  // Two "Introduction" chapters, in "Cy Book A" and "Cy Book B": made once,
  // before the app loads, so its list of Sources has them (the Vault is the
  // spec's, so a second pair would be "Cy Book A 2").
  let intros: Introductions;
  before(() => twoIntroductions().then((x) => (intros = x)));
  beforeEach(() => cy.openApp());

  it("creates and deletes a Note", () => {
    cy.get("[data-testid=sidebar-new]").click();
    cy.get("[data-testid=new-doc-title]").type("Cypress note");
    cy.get("[data-testid=new-doc-form]").contains("button", "Create").click();
    cy.get("[data-testid=doc-title]").should("have.value", "Cypress note");
    cy.docByTitle("Cypress note")
      .its("path")
      .should("equal", "Notes/cypress note.md");
    cy.get("button[aria-label=Delete]").click();
    cy.get("[data-testid=confirm-delete]").click();
    cy.get("h1").should("contain", "Home");
    cy.query<{ title: string }[]>({ kind: "list", docType: "note" }).then(
      (notes) => {
        expect(notes.map((n) => n.title)).to.not.include("Cypress note");
      },
    );
  });

  it("creates a Place with coordinates and shows it on the map", () => {
    cy.get("body").type("{ctrl}n");
    cy.get("[data-testid=new-doc-form]").contains("button", "Place").click();
    cy.get("[data-testid=new-doc-title]").type("Antioch");
    cy.get("[data-testid=new-doc-form] input[placeholder='31.7683']").type(
      "36.2",
    );
    cy.get("[data-testid=new-doc-form] input[placeholder='35.2137']").type(
      "36.16",
    );
    cy.get("[data-testid=new-doc-form]").contains("button", "Create").click();
    cy.hubTitle("Antioch");
    cy.get("[data-testid=hub-map]").should("exist");
    cy.get("[data-testid=nav-map]").click();
    showAll(); // Antioch lies north of the view the Map first opens on
    cy.get("[data-testid=map] .map-name").should("contain", "Antioch");
  });

  // Spec #324 (B): a Clipping's Source is the Source picker; its create
  // panel also holds date and Cover, and nothing is written before Create.
  const newClipping = (words: string) => {
    cy.runCommand("New Clipping");
    cy.get("[data-testid=clipping-text] .cm-content").type(words);
  };

  it("creates a Clipping with a new Source from the picker's panel, with its date and Cover", () => {
    newClipping("A line worth keeping (Ps 119:105).");
    cy.get("[data-testid=source-picker]").type("Brand new source");
    // The Source does not exist yet, so creating it is an explicit choice
    // rather than a consequence of typing (ADR 0012).
    cy.get("[data-testid=picker-create]").click();
    cy.get("[data-testid=source-picker-panel]").within(() => {
      cy.get("[data-testid=source-picker-kind-article]").should("have.attr", "aria-checked", "true");
      cy.get("[data-testid=new-doc-date]").type("2026-03-01");
      cy.get("[data-testid=cover-input]").type("https://example.org/cover.jpg");
    });
    sourceTitles().should("not.include", "Brand new source");
    cy.get("[data-testid=new-doc-form] input[placeholder^='par. 12']").type("p. 3");
    // The panel is still open: the dialog's Create confirms it first.
    cy.get("[data-testid=submit-doc]").click();
    // A Clipping has no title: no field to fill in the dialog, none to edit on
    // the page, and its Citation in place of the heading (ADR 0013).
    cy.get("[data-testid=doc-title]").should("not.exist");
    cy.get("[data-testid=doc-citation]").should("contain", "Brand new source").and("contain", "p. 3");
    cy.get("[data-testid=right-panel] [data-testid=property-source-picker]").should("have.value", "Brand new source");
    cy.get("[data-testid=right-panel] input[value='p. 3']").should("exist");
    noteFile("Brand new source")
      .should("contain", "kind: article")
      .and("contain", "2026-03-01")
      .and("contain", "https://example.org/cover.jpg");
  });

  it("closes the create panel's date calendar on Escape and keeps the panel", () => {
    newClipping("A line kept with a dated Source.");
    cy.get("[data-testid=source-picker]").type("Cy dated source");
    cy.get("[data-testid=picker-create]").click();
    cy.get("[data-testid=source-picker-kind-book]").click();
    cy.get("[data-testid=new-doc-date-picker-open]").click();
    cy.get("[data-testid=new-doc-date-picker]").should("be.visible");
    // The calendar sits in a portal: its Escape closes it, not the panel.
    cy.focused().type("{esc}");
    cy.get("[data-testid=new-doc-date-picker]").should("not.exist");
    cy.get("[data-testid=source-picker-panel]").should("be.visible");
    cy.get("[data-testid=source-picker-kind-book]").should("have.attr", "aria-checked", "true");
    // Escape in the panel itself still backs out of it, not out of the dialog.
    cy.get("[data-testid=source-picker-kind-book]").type("{esc}");
    cy.get("[data-testid=source-picker-panel]").should("not.exist");
    cy.get("[data-testid=new-doc-form]").should("exist");
  });

  it("names the one picked of two same-titled Sources in a new Clipping, by its path", () => {
    cy.wrap(intros).then(({ second }) => {
      cy.query<{ id: string }[]>({ kind: "list", docType: "clipping" }).as("clippingsBefore");
      newClipping("Kept from the second introduction.");
      cy.get("[data-testid=source-picker]").type("Introduction");
      cy.get(`[data-testid=picker-option][data-id="${second.id}"]`).click();
      cy.get("[data-testid=source-picker-line]").should("contain", "Cy Book B");
      cy.get("[data-testid=submit-doc]").click();
      cy.get("[data-testid=doc-citation]").should("contain", "Introduction");
      cy.get("[data-testid=right-panel] [data-testid=property-source-picker]").should("have.value", "Introduction");
      cy.get("[data-testid=right-panel] [data-testid=property-source-picker-line]").should("contain", "Cy Book B");
      // The file names the Source picked, by its path since the title is shared.
      cy.get<{ id: string }[]>("@clippingsBefore").then((before) => {
        cy.query<{ id: string; path: string }[]>({ kind: "list", docType: "clipping" }).then((docs) => {
          const made = docs.filter((d) => !before.some((b) => b.id === d.id));
          expect(made, "one new Clipping").to.have.length(1);
          cy.task<string>("file:read", vaultFile(made[0].path)).should("contain", `source: "${pathLink(second)}"`);
        });
      });
    });
  });

  it("opens the create panel filled from a page that is not a Source yet", () => {
    cy.intercept("POST", "**/invoke/find_source_by_url", { body: "null" });
    cy.intercept("POST", "**/invoke/fetch_url_metadata", {
      body: {
        url: "https://example.org/cy-fetched",
        title: "Cy fetched page",
        image: "https://example.org/cy-fetched.jpg",
        site: null,
        date: "2025-11-20",
        description: null,
      },
    });
    newClipping("Words from a fetched page.");
    cy.get("[data-testid=new-doc-form] input[placeholder='https://']").type("https://example.org/cy-fetched");
    cy.get("[data-testid=fetch-metadata]").click();
    cy.get("[data-testid=source-picker]").should("have.value", "Cy fetched page");
    cy.get("[data-testid=source-picker-panel]").within(() => {
      cy.get("[data-testid=new-doc-date]").should("have.value", "2025-11-20");
      cy.get("[data-testid=cover-input]").should("have.value", "https://example.org/cy-fetched.jpg");
    });
    sourceTitles().should("not.include", "Cy fetched page");
    cy.get("[data-testid=source-picker-confirm]").click();
    cy.get("[data-testid=source-picker-panel]").should("not.exist");
    cy.get("[data-testid=source-picker-line]").should("contain", "Article");
    cy.get("[data-testid=submit-doc]").click();
    cy.get("[data-testid=doc-citation]").should("contain", "Cy fetched page");
    noteFile("Cy fetched page")
      .should("contain", "https://example.org/cy-fetched")
      .and("contain", "2025-11-20")
      .and("contain", "https://example.org/cy-fetched.jpg");
  });

  it("writes no Source and no link for a Clipping's Source typed and neither picked nor created", () => {
    newClipping("Words kept without a Source.");
    cy.get("[data-testid=source-picker]").type("Cy never made{esc}");
    cy.get("[data-testid=picker-create]").should("not.exist");
    cy.get("[data-testid=submit-doc]").click();
    cy.get("[data-testid=new-doc-form]").should("not.exist");
    cy.get(".cm-content").should("contain", "Words kept without a Source.");
    sourceTitles().should("not.include", "Cy never made");
    cy.get("[data-testid=right-panel] input[value*='Cy never made']").should("not.exist");
  });

  // Spec #324: the Source picker tells two "Introduction" chapters apart, and
  // the Note names the one picked, by a path link since the title is shared.
  it("tells two same-titled Sources apart in a Note's Source picker and links the one picked", () => {
    cy.wrap(intros).then(({ first, second }) => {
      cy.get("[data-testid=sidebar-new]").click();
      cy.get("[data-testid=new-doc-title]").type("Cy note on an Introduction");
      cy.get("[data-testid=source-picker]").type("Introduction");
      cy.get(`[data-testid=picker-option][data-id="${first.id}"] [data-testid=source-line]`).should(
        "contain",
        "Cy Book A",
      );
      cy.get(`[data-testid=picker-option][data-id="${second.id}"] [data-testid=source-line]`)
        .should("contain", "Chapter")
        .and("contain", "Cy Book B");
      // The title is taken: a second one is a deliberate last row.
      cy.get("[data-testid=picker-create]").should("contain", "Create another “Introduction”");
      // Two Sources with the very title typed: Enter chooses neither.
      cy.get("[data-testid=source-picker]").type("{enter}");
      cy.get("[data-testid=source-picker-line]").should("not.exist");
      cy.get(`[data-testid=picker-option][data-id="${second.id}"]`).click();
      cy.get("[data-testid=source-picker]").should("have.value", "Introduction");
      cy.get("[data-testid=source-picker-line]").should("contain", "Cy Book B");
      cy.get("[data-testid=submit-doc]").click();
      cy.get("[data-testid=doc-title]").should("have.value", "Cy note on an Introduction");
      noteFile("Cy note on an Introduction").should("contain", `source: "${pathLink(second)}"`);
    });
  });

  it("lists a book's chapters after the Sources its title matches", () => {
    cy.wrap(intros).then(({ first }) => {
      cy.get("[data-testid=sidebar-new]").click();
      cy.get("[data-testid=source-picker]").type("cy book a");
      cy.get("[data-testid=picker-option]").eq(0).should("contain", "Cy Book A");
      cy.get("[data-testid=picker-option]").eq(1).should("have.attr", "data-id", first.id);
      // Several matches, one with the very title typed, none pointed at:
      // Enter chooses nothing.
      cy.get("[data-testid=source-picker]").type("{enter}");
      cy.get("[data-testid=source-picker-line]").should("not.exist");
      cy.get("[data-testid=source-picker]").should("have.value", "cy book a");
      // Arrows and Enter pick without a mouse.
      cy.get("[data-testid=source-picker]").type("{downarrow}{downarrow}{enter}");
      cy.get("[data-testid=source-picker]").should("have.value", "Introduction");
      cy.get("[data-testid=source-picker-line]").should("contain", "Cy Book A");
      // Escape closes the list, not the dialog.
      cy.get("[data-testid=source-picker]").clear().type("cy book");
      cy.get("[data-testid=picker-option]").should("exist");
      cy.get("[data-testid=source-picker]").type("{esc}");
      cy.get("[data-testid=picker-option]").should("not.exist");
      cy.get("[data-testid=new-doc-form]").should("exist");
    });
  });

  it("writes no source for a Source name typed and not picked", () => {
    cy.wrap(intros).then(() => {
      cy.get("[data-testid=sidebar-new]").click();
      cy.get("[data-testid=new-doc-title]").type("Cy note without a Source");
      // The list closes (it covers the dialog's buttons); nothing is picked.
      cy.get("[data-testid=source-picker]").type("Introduction{esc}");
      cy.get("[data-testid=picker-option]").should("not.exist");
      cy.get("[data-testid=submit-doc]").click();
      cy.get("[data-testid=doc-title]").should("have.value", "Cy note without a Source");
      // The Note template's empty `source: ""` stays empty: no link.
      noteFile("Cy note without a Source").should("not.contain", "source: \"[[");
    });
  });

  // Spec #324, #330: "Create '<name>'" opens a panel in place; nothing is
  // written until its Create.
  it("creates a Note's Source from the picker's panel, and writes nothing when backed out of", () => {
    cy.get("[data-testid=sidebar-new]").click();
    cy.get("[data-testid=new-doc-title]").type("Cy note on a new article");
    cy.get("[data-testid=source-picker]").type("Cy new article");
    cy.get("[data-testid=picker-create]").click();
    cy.get("[data-testid=source-picker-panel]").should("be.visible");
    cy.get("[data-testid=source-picker-kind-article]").should("have.attr", "aria-checked", "true");
    cy.get("[data-testid^=source-picker-kind-]").should("have.length", 9);
    // Escape backs out of the panel, not out of the dialog.
    cy.get("[data-testid=source-picker]").type("{esc}");
    cy.get("[data-testid=source-picker-panel]").should("not.exist");
    cy.get("[data-testid=new-doc-form]").should("exist");
    // The arrows open the list again, on its one row.
    cy.get("[data-testid=source-picker]").type("{downarrow}{enter}");
    cy.get("[data-testid=source-picker-panel]").should("be.visible");
    cy.get("[data-testid=source-picker-back]").click();
    cy.get("[data-testid=source-picker-panel]").should("not.exist");
    sourceTitles().should("not.include", "Cy new article");
    cy.get("[data-testid=source-picker]").focus();
    cy.get("[data-testid=picker-create]").click();
    cy.get("[data-testid=source-picker-confirm]").click();
    cy.get("[data-testid=source-picker-panel]").should("not.exist");
    cy.get("[data-testid=source-picker]").should("have.value", "Cy new article");
    cy.get("[data-testid=source-picker-line]").should("contain", "Article");
    cy.get("[data-testid=submit-doc]").click();
    cy.get("[data-testid=doc-title]").should("have.value", "Cy note on a new article");
    noteFile("Cy note on a new article").should("contain", "source: \"[[Cy new article]]\"");
    noteFile("Cy new article").should("contain", "kind: article");
  });

  it("creates the panel's Source once when it is confirmed twice quickly", () => {
    // Each Create answers late, so the second confirm lands while the first runs.
    cy.intercept("POST", "**/invoke/create_document", (req) => req.on("response", (res) => void res.setDelay(600)));
    cy.get("[data-testid=sidebar-new]").click();
    cy.get("[data-testid=new-doc-title]").type("Cy note on a twice-confirmed Source");
    cy.get("[data-testid=source-picker]").type("Cy twice confirmed");
    cy.get("[data-testid=picker-create]").click();
    cy.get("[data-testid=source-picker]").type("{enter}");
    cy.get("[data-testid=source-picker]").type("{enter}");
    cy.get("[data-testid=submit-doc]").click();
    cy.get("[data-testid=doc-title]").should("have.value", "Cy note on a twice-confirmed Source");
    sourceTitles().then((titles) => {
      expect(titles.filter((x) => x.startsWith("Cy twice confirmed"))).to.deep.equal(["Cy twice confirmed"]);
    });
    noteFile("Cy note on a twice-confirmed Source").should("contain", "source: \"[[Cy twice confirmed]]\"");
  });

  it("puts a new chapter inside the book picked as Part of, on the dialog's own Create", () => {
    cy.wrap(intros).then(() => {
      cy.get("[data-testid=sidebar-new]").click();
      cy.get("[data-testid=new-doc-title]").type("Cy note on a new chapter");
      cy.get("[data-testid=source-picker]").type("Cy new chapter");
      cy.get("[data-testid=picker-create]").click();
      cy.get("[data-testid=source-picker-part-of]").should("not.exist");
      cy.get("[data-testid=source-picker-kind-chapter]").click();
      // Part of offers books only: the chapters inside them are not offered.
      cy.get("[data-testid=source-picker-part-of]").type("Cy Book");
      cy.get("[data-testid=picker-option]").should("have.length", 2).each(($li) => {
        expect($li.text()).to.match(/^Cy Book [AB]/);
      });
      cy.get("[data-testid=picker-create]").should("not.exist");
      cy.get("[data-testid=picker-option]").contains("Cy Book B").click();
      cy.get("[data-testid=source-picker-part-of]").should("have.value", "Cy Book B");
      // The panel is still open: the dialog's Create confirms it first.
      cy.get("[data-testid=submit-doc]").click();
      cy.get("[data-testid=doc-title]").should("have.value", "Cy note on a new chapter");
      noteFile("Cy note on a new chapter").should("contain", "source: \"[[Cy new chapter]]\"");
      noteFile("Cy new chapter").should("contain", "kind: chapter").and("contain", "parent: \"[[Cy Book B]]\"");
    });
  });

  it("leaves a new issue with no Part of on Unshelved", () => {
    cy.get("[data-testid=sidebar-new]").click();
    cy.get("[data-testid=new-doc-title]").type("Cy note on a new issue");
    cy.get("[data-testid=source-picker]").type("Cy new issue");
    cy.get("[data-testid=picker-create]").click();
    cy.get("[data-testid=source-picker-kind-issue]").click();
    cy.get("[data-testid=source-picker-part-of]").should("be.visible");
    cy.get("[data-testid=source-picker-confirm]").click();
    cy.get("[data-testid=submit-doc]").click();
    cy.get("[data-testid=doc-title]").should("have.value", "Cy note on a new issue");
    // The engine writes the empty field a Source's template has: no link.
    noteFile("Cy new issue").should("contain", "kind: issue").and("not.contain", "parent: \"[[");
  });

  it("shows a failed Create in the panel and keeps what was entered", () => {
    // Longer than a file name may be.
    const long = "Cy " + "long ".repeat(60);
    cy.get("[data-testid=sidebar-new]").click();
    cy.get("[data-testid=source-picker]").type(long, { delay: 0 });
    cy.get("[data-testid=picker-create]").click();
    cy.get("[data-testid=source-picker-kind-video]").click();
    cy.get("[data-testid=source-picker-confirm]").click();
    cy.get("[data-testid=source-picker-error]").should("be.visible").and("not.be.empty");
    cy.get("[data-testid=source-picker-panel]").should("be.visible");
    cy.get("[data-testid=source-picker-kind-video]").should("have.attr", "aria-checked", "true");
    cy.get("[data-testid=source-picker]").should("have.value", long);
    // The dialog's own Create stops there too, and makes no Note.
    cy.get("[data-testid=submit-doc]").click();
    cy.get("[data-testid=new-doc-form]").should("exist");
    cy.get("[data-testid=source-picker-error]").should("be.visible");
  });

  it("creates a new Source's Part of from the picker, a book by default", () => {
    cy.get("[data-testid=sidebar-new]").click();
    cy.get("[data-testid=new-doc-type-source]").click();
    cy.get("[data-testid=new-doc-title]").type("Cy part");
    cy.get("[data-testid=parent-picker]").type("Cy new book");
    cy.get("[data-testid=picker-create]").click();
    cy.get("[data-testid=parent-picker-kind-book]").should("have.attr", "aria-checked", "true");
    // Part of a new Source is asked here once, not again for the parent.
    cy.get("[data-testid=parent-picker-kind-chapter]").click();
    cy.get("[data-testid=parent-picker-part-of]").should("not.exist");
    cy.get("[data-testid=parent-picker-kind-book]").click();
    cy.get("[data-testid=parent-picker-confirm]").click();
    cy.get("[data-testid=parent-picker]").should("have.value", "Cy new book");
    cy.get("[data-testid=submit-doc]").click();
    cy.hubTitle("Cy part");
    noteFile("Cy part").should("contain", "parent: \"[[Cy new book]]\"");
    noteFile("Cy new book").should("contain", "kind: book");
  });

  it("names a picked Part of whose title is shared by its path", () => {
    cy.wrap(intros).then(({ second }) => {
      cy.get("[data-testid=sidebar-new]").click();
      cy.get("[data-testid=new-doc-type-source]").click();
      cy.get("[data-testid=new-doc-title]").type("Cy section");
      cy.get("[data-testid=parent-picker]").type("Introduction");
      cy.get(`[data-testid=picker-option][data-id="${second.id}"]`).click();
      cy.get("[data-testid=submit-doc]").click();
      cy.hubTitle("Cy section");
      noteFile("Cy section").should("contain", `parent: "${pathLink(second)}"`);
    });
  });

  it("keeps the parent of a New Source opened from a Source's page filled in and locked", () => {
    cy.wrap(intros).then(() => {
      cy.openDoc("Cy Book A");
      cy.get("[data-testid=hub-add-child]").click();
      cy.get("[data-testid=parent-picker]").should("have.value", "Cy Book A").and("be.disabled");
      cy.get("[data-testid=parent-picker-clear]").should("not.exist");
      cy.get("[data-testid=new-doc-title]").type("Cy child");
      cy.get("[data-testid=submit-doc]").click();
      cy.hubTitle("Cy child");
      noteFile("Cy child").should("contain", "parent: \"[[Cy Book A]]\"");
    });
  });

  it("names each Source picker's box by its caption alone, the panel outside any label", () => {
    cy.get("[data-testid=sidebar-new]").click();
    labelledBy("source-picker", "Source");
    cy.get("[data-testid=source-picker]").type("Cy labelled chapter");
    cy.get("[data-testid=picker-create]").click();
    cy.get("[data-testid=source-picker-panel]").should(($panel) => {
      expect($panel.closest("label"), "label around the panel").to.have.length(0);
    });
    cy.get("[data-testid=source-picker-kind-chapter]").click();
    labelledBy("source-picker-part-of", "Part of");
    cy.get("[data-testid=new-doc-type-source]").click();
    labelledBy("parent-picker", "Part of");
    cy.get("[data-testid=new-doc-type-clipping]").click();
    labelledBy("source-picker", "Source");
  });

  // The dialog scrolls, so a floating list would be clipped at its edge.
  it("lists a picker's options in the flow of the New dialog", () => {
    cy.wrap(intros).then(() => {
      cy.get("[data-testid=sidebar-new]").click();
      cy.get("[data-testid=source-picker]").type("Cy Book");
      inFlow();
      cy.get("[data-testid=source-picker]").clear().type("Cy inline chapter");
      cy.get("[data-testid=picker-create]").click();
      cy.get("[data-testid=source-picker-kind-chapter]").click();
      cy.get("[data-testid=source-picker-part-of]").type("Cy Book");
      inFlow();
      cy.get("[data-testid=new-doc-type-source]").click();
      cy.get("[data-testid=parent-picker]").type("Cy Book");
      inFlow();
      cy.get("[data-testid=new-doc-type-clipping]").click();
      cy.get("[data-testid=source-picker]").type("Cy Book");
      inFlow();
      cy.get("[data-testid=new-doc-type-event]").click();
      cy.get("[data-testid=event-place]").focus();
      inFlow();
    });
  });

  it("creates an Event with several Characters, one of them made from the picker (spec #362)", () => {
    const field = "[data-testid=new-characters]";
    const row = "[data-testid=new-characters-row]";
    const add = "[data-testid=new-characters-add]";
    const picker = "[data-testid=new-characters-picker]";
    const search = "[data-testid=tie-picker-input]";
    cy.runCommand("New Event");
    cy.get("[data-testid=new-doc-title]").type("Elders at Miletus");
    // Empty: the label and its Add button, no names.
    cy.get(field).should("be.visible");
    cy.get(row).should("not.exist");
    cy.get(add).should("contain", "Add Character").click();
    cy.get(picker).should("have.attr", "data-shell", "popover");
    cy.get(search).type("Pau");
    cy.get(`${picker} [data-testid=picker-option]`).contains("Paul").click();
    cy.get(picker).should("not.exist");
    cy.get(row).should("have.length", 1).and("contain", "Paul");
    // A Character already chosen is not offered twice.
    cy.get(add).click();
    cy.get(search).type("Pau");
    cy.get(`${picker} [data-testid=picker-option]`).should("not.exist");
    cy.get(search).clear().type("Tim");
    cy.get(`${picker} [data-testid=picker-option]`).contains("Timothy").click();
    cy.get(picker).should("not.exist");
    // One the Vault lacks is made from the picker and chosen at once.
    cy.get(add).click();
    cy.get(search).type("Sopater of Beroea");
    cy.get(`${picker} [data-testid=picker-create]`).click();
    cy.get(row).should("have.length", 3).last().should("contain", "Sopater of Beroea");
    cy.docByTitle("Sopater of Beroea").its("type").should("equal", "character");
    // × takes a name off the list before anything is written, never a page.
    cy.get(`${row}:contains("Timothy") [data-testid=new-characters-remove]`).click();
    cy.get(row).should("have.length", 2);
    cy.docByTitle("Timothy").its("type").should("equal", "character");
    cy.get("[data-testid=submit-doc]").click();
    cy.hubTitle("Elders at Miletus");
    // Written as a list of links, in the order chosen, and shown on the Hub.
    cy.docByTitle("Elders at Miletus").then((d) =>
      cy
        .task<string>("file:read", vaultFile(d.path))
        .should("contain", 'characters: ["[[Paul]]", "[[Sopater of Beroea]]"]'),
    );
    cy.get("[data-testid=hub-event-characters-row]").should("have.length", 2);
  });

  it("creates a page for an unresolved link", () => {
    cy.get("[data-testid=group-unresolved]").click();
    cy.get("[data-testid=unresolved-item]").contains("Priscilla").click();
    cy.get("[data-testid=create-link]").should("exist");
    cy.get("[role=dialog]").contains("button", "Character").click();
    cy.get("[role=dialog]").contains("button", "Create").click();
    cy.hubTitle("Priscilla");
    cy.get("[data-testid=hub-header]").should("contain", "Character");
    cy.get("[data-testid=backlinks]").should("contain", "Paul in Ephesus");
  });

  it("quick capture dialog creates and opens a Note", () => {
    cy.get("body").type("{ctrl}{shift}n");
    cy.get("[data-testid=quick-capture-box] .cm-content").type(
      "From the quick capture dialog{ctrl}{enter}",
    );
    cy.get("[role=dialog]").should("not.exist");
    cy.get(".cm-content").should("contain", "From the quick capture dialog");
  });

  it("quick capture creates one Note, however often the key is pressed", () => {
    // A slow save, so the second press comes while the first is running.
    cy.intercept("POST", "**/invoke/create_document", (req) =>
      req.continue((res) => {
        res.setDelay(500);
      }),
    ).as("create");
    cy.get("body").type("{ctrl}{shift}n");
    cy.get("[data-testid=quick-capture-box] .cm-content").type("Pressed twice{ctrl}{enter}{enter}");
    cy.get("[role=dialog]").should("not.exist");
    cy.get(".cm-content").should("contain", "Pressed twice");
    cy.get("@create.all").should("have.length", 1);
  });

  it("changing the type property moves the document between groups", () => {
    cy.openDoc("2026-09-01 10.30");
    cy.get("[data-testid=right-panel] [data-slot=select-trigger]").click();
    cy.get("[role=option]").contains("Concept").click();
    cy.get("[data-testid=hub-header]").should("contain", "Concept");
    cy.docByTitle("2026-09-01 10.30").its("type").should("equal", "concept");
  });
});
