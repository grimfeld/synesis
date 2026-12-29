// Sources (PLAN §28): a kind picker of nine, Properties out of the header, the
// page in the order a sitting uses it, and the sidebar's Shelf folders.
import { openIntroduction, pathLink, twoIntroductions, type Introductions } from "../support/sameTitled";
import { vaultFile } from "../support/vault";

// Two "Introduction" chapters, in "Cy Book A" and "Cy Book B": made once,
// before the app loads, so its list of Sources has them (the Vault is the
// spec's, so a second pair would make "Cy Book B" name two books).
let intros: Introductions;
before(() => twoIntroductions().then((x) => (intros = x)));

describe("Sources", () => {
  beforeEach(() => cy.openApp());

  /** The vertical position of a section, to check the page's order. */
  const top = (testId: string) =>
    cy.get(`[data-testid=${testId}]`).then(($el) => $el[0].getBoundingClientRect().top);

  it("files Sources in Shelf folders, parts folded under their parent", () => {
    cy.get("[data-testid=group-source]").click();
    // A folder per Shelf with anything on it; none for chapters or issues.
    cy.get("[data-testid=source-folder][data-shelf=book]").should("contain", "Books");
    cy.get("[data-testid=source-folder][data-shelf=periodical]").should("contain", "Periodicals");
    cy.get("[data-testid=source-folder][data-shelf=video]").should("exist");
    cy.get("[data-testid=source-folder][data-shelf=chapter]").should("not.exist");
    cy.get("[data-testid=source-folder][data-shelf=issue]").should("not.exist");
    cy.get("[data-testid=source-folder][data-shelf=podcast]").should("not.exist");
    // Folded until opened: a folder, then a parent.
    cy.get("[data-testid=doc-item]").contains("The Watchtower 2024-03").should("not.exist");
    cy.get("[data-testid=source-folder][data-shelf=periodical]").click();
    cy.get("[data-testid=doc-item]").contains("The Watchtower 2024-03").should("not.exist");
    cy.contains("[data-testid=doc-item]", /^The Watchtower$/)
      .parent()
      .find("[data-testid=source-node-toggle]")
      .click();
    cy.get("[data-testid=doc-item]").contains("The Watchtower 2024-03").should("be.visible");
    // The parent's own row opens it; only its chevron folds it.
    cy.contains("[data-testid=doc-item]", /^The Watchtower$/).click();
    cy.hubTitle("The Watchtower");
  });

  it("unfolds the sidebar to a Source opened from elsewhere", () => {
    cy.openDoc("Keep Enduring with Joy");
    cy.get("[data-testid=doc-item][data-active=true]")
      .should("contain", "Keep Enduring with Joy")
      .and("be.visible");
  });

  it("shows where a part sits, and each step opens its page", () => {
    cy.openDoc("Keep Enduring with Joy");
    cy.get("[data-testid=hub-breadcrumb] [data-testid=breadcrumb-step]").then(($s) => {
      expect([...$s].map((e) => e.textContent)).to.deep.equal(["The Watchtower", "The Watchtower 2024-03"]);
    });
    cy.get("[data-testid=hub-source-date]").should("contain", "2024-03");
    cy.get("[data-testid=breadcrumb-step]").first().click();
    cy.hubTitle("The Watchtower");
    // A Source that stands alone has no breadcrumb; its Part of is with the
    // other Properties instead.
    cy.get("[data-testid=hub-breadcrumb]").should("not.exist");
    cy.get("[data-testid=hub-properties] [data-testid=hub-part-of]").should("exist");
  });

  it("moves a part to another parent from its breadcrumb", () => {
    cy.openDoc("Insight: Ephesus");
    cy.get("[data-testid=part-of-edit]").click();
    // The box is named for a screen reader by the caption beside it.
    cy.get("[data-testid=part-of-popover] [data-testid=part-of-picker]").should("have.attr", "aria-label", "Part of");
    // Never inside itself.
    cy.get("[data-testid=part-of-popover] [data-testid=part-of-picker]").clear().type("Insight");
    cy.get("[data-testid=part-of-popover] [data-testid=picker-option]").should("not.contain", "Insight: Ephesus");
    // Named exactly, it shows greyed, never as a row to pick.
    cy.get("[data-testid=part-of-popover] [data-testid=part-of-picker]").clear().type("Insight: Ephesus");
    cy.get("[data-testid=part-of-popover] [data-testid=picker-excluded]").should("contain", "Insight: Ephesus");
    cy.get("[data-testid=part-of-popover] [data-testid=part-of-picker]").clear().type("Jesus");
    cy.contains("[data-testid=part-of-popover] [data-testid=picker-option]", "Jesus, the Way").click();
    cy.get("[data-testid=hub-breadcrumb]").should("contain", "Jesus, the Way");
    cy.get("[data-testid=part-of-edit]").click();
    cy.get("[data-testid=part-of-clear]").click();
    cy.get("[data-testid=hub-breadcrumb]").should("not.exist");
  });

  /** Open a new chapter of "Insight on the Scriptures": the demo's own is moved by the test above. */
  const openChapter = (title: string) => {
    const fields = { kind: "chapter", parent: "[[Insight on the Scriptures]]" };
    cy.bridge("create_document", { docType: "source", title, fields, body: "" });
    cy.openApp();
    cy.openDoc(title);
    cy.get("[data-testid=hub-breadcrumb]").should("contain", "Insight on the Scriptures");
  };

  // Spec #325: "Create '<name>'" on the breadcrumb starts a book, and its
  // panel asks no Part of of its own.
  it("creates a book as a part's new parent from its breadcrumb", () => {
    openChapter("Cy Moved Chapter");
    cy.get("[data-testid=part-of-edit]").click();
    cy.get("[data-testid=part-of-popover] [data-testid=part-of-picker]").clear().type("Cy Fresh Volume");
    cy.get("[data-testid=part-of-popover] [data-testid=picker-create]").click();
    cy.get("[data-testid=part-of-picker-panel]").should("be.visible");
    cy.get("[data-testid=part-of-picker-kind-book]").should("have.attr", "aria-checked", "true");
    cy.get("[data-testid=part-of-picker-part-of]").should("not.exist");
    // Even for a chapter: what it is part of is not asked here.
    cy.get("[data-testid=part-of-picker-kind-chapter]").click();
    cy.get("[data-testid=part-of-picker-part-of]").should("not.exist");
    cy.get("[data-testid=part-of-picker-kind-book]").click();
    cy.get("[data-testid=part-of-picker-confirm]").click();
    cy.get("[data-testid=part-of-popover]").should("not.exist");
    cy.get("[data-testid=hub-breadcrumb]").should("contain", "Cy Fresh Volume");
    cy.docByTitle<{ type: string }>("Cy Fresh Volume").its("type").should("equal", "source");
  });

  it("backs out of the create panel without writing a Source or a parent", () => {
    openChapter("Cy Kept Chapter");
    cy.get("[data-testid=part-of-edit]").click();
    cy.get("[data-testid=part-of-popover] [data-testid=part-of-picker]").clear().type("Cy Never Made");
    cy.get("[data-testid=part-of-popover] [data-testid=picker-create]").click();
    // Escape backs out of the panel alone; the popover stays.
    cy.get("[data-testid=part-of-picker]").type("{esc}");
    cy.get("[data-testid=part-of-picker-panel]").should("not.exist");
    cy.get("[data-testid=part-of-popover]").should("be.visible");
    cy.get("body").type("{esc}");
    cy.get("[data-testid=part-of-popover]").should("not.exist");
    cy.get("[data-testid=hub-breadcrumb]").should("contain", "Insight on the Scriptures");
    cy.query<{ title: string }[]>({ kind: "list", docType: null }).then((docs) =>
      expect(docs.map((d) => d.title)).not.to.include("Cy Never Made"),
    );
  });

  it("picks the kind from the nine, and keeps a hand-written one as written", () => {
    cy.openDoc("Morning Worship 2024-05-14");
    cy.get("[data-testid=hub-source-kind]").should("contain", "Video").click();
    cy.get("[role=option]").should("have.length", 9);
    cy.get("[data-testid=kind-option-talk]").click();
    cy.get("[data-testid=hub-source-kind]").should("contain", "Talk");
    cy.runCommand("Go to Library");
    cy.get("[data-testid=shelf-talk]").should("contain", "Morning Worship 2024-05-14");

    // ADR 0003: a kind nobody picked from the list is shown, never rewritten.
    cy.bridge("create_document", { docType: "source", title: "A Sermon", fields: { kind: "sermon" }, body: "" });
    cy.openApp();
    cy.openDoc("A Sermon");
    cy.get("[data-testid=hub-source-kind]").should("contain", "sermon");
    cy.get("[data-testid=hub-kind-unknown]").should("contain", "Unshelved");
  });

  /** Close the Part of question: its box opens on its list, so Escape closes the list, then the question (#325). */
  const closeQuestion = () => {
    cy.get("[data-testid=part-of-ask] [data-testid=picker-option]").should("exist");
    cy.get("body").type("{esc}");
    cy.get("[data-testid=part-of-ask] [data-testid=picker-option]").should("not.exist");
    cy.get("[data-testid=part-of-ask]").should("be.visible");
    cy.get("body").type("{esc}");
    cy.get("[data-testid=part-of-ask]").should("not.exist");
  };

  it("asks what holds a chapter named on a Source that sits in nothing", () => {
    cy.bridge("create_document", { docType: "source", title: "Loose Pages", fields: { kind: "article" }, body: "" });
    cy.openApp();
    cy.openDoc("Loose Pages");
    cy.get("[data-testid=hub-source-kind]").click();
    cy.get("[data-testid=kind-option-chapter]").click();
    // Narrowed to books: a chapter's holder.
    cy.get("[data-testid=part-of-ask]").should("be.visible");
    cy.get("[data-testid=part-of-ask] [data-testid=part-of-picker]").should("be.focused");
    cy.get("[data-testid=part-of-ask]").should("contain", "Insight on the Scriptures").and("not.contain", "The Watchtower");
    cy.contains("[data-testid=part-of-ask] [data-testid=picker-option]", "Insight on the Scriptures").click();
    cy.get("[data-testid=hub-breadcrumb]").should("contain", "Insight on the Scriptures");

    // Dismissed, the kind stays and the Source waits on Unshelved.
    cy.bridge("create_document", { docType: "source", title: "Stray Issue", fields: { kind: "article" }, body: "" });
    cy.openApp();
    cy.openDoc("Stray Issue");
    cy.get("[data-testid=hub-source-kind]").click();
    cy.get("[data-testid=kind-option-issue]").click();
    cy.get("[data-testid=part-of-ask]").should("be.visible");
    closeQuestion();
    cy.get("[data-testid=hub-source-kind]").should("contain", "Issue");
    cy.runCommand("Go to Library");
    cy.get("[data-testid=shelf-unshelved]").should("contain", "Stray Issue");
  });

  // Spec #325: the question narrowed to periodicals creates a periodical.
  it("creates the holder's kind from the question asked after picking issue", () => {
    cy.bridge("create_document", { docType: "source", title: "Cy Loose Issue", fields: { kind: "article" }, body: "" });
    cy.openApp();
    cy.openDoc("Cy Loose Issue");
    cy.get("[data-testid=hub-source-kind]").click();
    cy.get("[data-testid=kind-option-issue]").click();
    cy.get("[data-testid=part-of-ask]").should("be.visible");
    cy.get("[data-testid=part-of-ask] [data-testid=picker-option]")
      .should("contain", "The Watchtower")
      .and("not.contain", "Insight on the Scriptures");
    cy.get("[data-testid=part-of-ask] [data-testid=part-of-picker]").type("Cy New Periodical");
    cy.get("[data-testid=part-of-ask] [data-testid=picker-create]").click();
    cy.get("[data-testid=part-of-picker-kind-periodical]").should("have.attr", "aria-checked", "true");
    cy.get("[data-testid=part-of-picker-part-of]").should("not.exist");
    cy.get("[data-testid=part-of-picker-confirm]").click();
    cy.get("[data-testid=part-of-ask]").should("not.exist");
    cy.get("[data-testid=hub-breadcrumb]").should("contain", "Cy New Periodical");
    cy.runCommand("Go to Library");
    cy.get("[data-testid=shelf-periodical]").should("contain", "Cy New Periodical");
  });

  it("asks what holds a chapter chosen by typing on the closed kind button", () => {
    cy.bridge("create_document", { docType: "source", title: "Typed Pages", fields: { kind: "article" }, body: "" });
    cy.openApp();
    cy.openDoc("Typed Pages");
    cy.get("[data-testid=hub-source-kind]").focus();
    // A real key, whose letter would land in whatever has the focus by then.
    cy.press("c");
    cy.get("[data-testid=hub-source-kind]").should("contain", "Chapter");
    cy.get("[data-testid=part-of-ask] [data-testid=part-of-picker]").should("be.focused").and("have.value", "");
    closeQuestion();
    // Asked once: opening the menu and leaving it asks nothing.
    cy.get("[data-testid=hub-source-kind]").click();
    cy.get("[data-testid=kind-option-chapter]").should("be.visible");
    cy.get("body").type("{esc}");
    cy.get("[data-testid=kind-option-chapter]").should("not.exist");
    cy.wait(500);
    cy.get("[data-testid=part-of-ask]").should("not.exist");
  });

  describe("on a slow machine", () => {
    const slowdown = (rate: number) =>
      cy.then(() =>
        Cypress.automation("remote:debugger:protocol", { command: "Emulation.setCPUThrottlingRate", params: { rate } }),
      );
    afterEach(() => slowdown(1));

    // The menu of kinds hands the focus back as it goes; asked sooner than
    // that, the question was dismissed by it before anyone could answer.
    it("still asks what holds a chapter", () => {
      cy.bridge("create_document", { docType: "source", title: "Slow Pages", fields: { kind: "article" }, body: "" });
      cy.openApp();
      cy.openDoc("Slow Pages");
      cy.get("[data-testid=hub-source-kind]").click();
      slowdown(8);
      cy.get("[data-testid=kind-option-chapter]").click();
      cy.get("[data-testid=hub-source-kind]").should("contain", "Chapter");
      cy.get("[data-testid=kind-option-chapter]").should("not.exist");
      // Long enough for a focus still on its way to have dismissed it.
      cy.wait(1000);
      cy.get("[data-testid=part-of-ask] [data-testid=part-of-picker]").should("be.focused");
    });
  });

  it("keeps Properties out of the header, at the foot above About", () => {
    cy.openDoc("The Watchtower");
    cy.get("[data-testid=hub-header] [data-testid=properties]").should("not.exist");
    cy.get("[data-testid=hub-properties] [data-testid=properties]").should("exist");
    // Owned by the header's own controls, so never offered twice.
    cy.get("[data-testid=hub-properties] [data-testid=property-kind]").should("not.exist");
    cy.get("[data-testid=hub-properties] [data-testid=property-cover]").should("not.exist");
    cy.get("[data-testid=hub-properties] [data-testid=property-parent]").should("not.exist");
    top("hub-properties").then((props) => top("hub-about").should("be.greaterThan", props));
    top("backlinks").then((back) => top("hub-properties").should("be.greaterThan", back));
    // The same on a Subject: a Place's header has no Properties grid either.
    cy.openDoc("Ephesus");
    cy.get("[data-testid=hub-header] [data-testid=properties]").should("not.exist");
    cy.get("[data-testid=hub-properties] [data-testid=property-lat]").should("exist");
  });

  // #323: a part added on the second of two "Introduction" chapters names
  // that one as its parent, not the first.
  it("adds a part under the Source whose page it was added on, when another shares its title", () => {
    cy.wrap(intros).then(({ second }) => {
      // A chapter shows Contains once it holds a part.
      cy.bridge("create_document", { docType: "source", title: "Cy Part 1", fields: { parent: pathLink(second) }, body: "" });
      // Made through the bridge: the page lists them once it is loaded again.
      cy.openApp();
      openIntroduction("Cy Book B");
      cy.get("[data-testid=hub-contains]").should("contain", "Cy Part 1");
      cy.get("[data-testid=add-child-input]").type("Cy Part 2{enter}");
      cy.get("[data-testid=hub-contains]").should("contain", "Cy Part 2");
      cy.docByTitle<{ path: string }>("Cy Part 2").then((d) =>
        cy.task<string>("file:read", vaultFile(d.path)).should("contain", `parent: "${pathLink(second)}"`),
      );
      openIntroduction("Cy Book A");
      cy.get("[data-testid=hub-contains]").should("not.exist");
    });
  });

  // #323: a part of the second "Introduction" names it by a path link; its
  // Part-of box shows the Source's title, never that path.
  it("shows a part's parent by its title when the parent is named by a path link", () => {
    cy.wrap(intros).then(({ second }) => {
      cy.bridge("create_document", { docType: "source", title: "Cy Path Part", fields: { parent: pathLink(second) }, body: "" });
      cy.openApp();
      cy.openDoc("Cy Path Part");
      cy.get("[data-testid=hub-breadcrumb]").should("contain", "Introduction");
      cy.get("[data-testid=part-of-edit]").click();
      cy.get("[data-testid=part-of-popover] [data-testid=part-of-picker]")
        .should("have.value", "Introduction")
        .invoke("val")
        .should("not.contain", "/");
      // Enter on the untouched box keeps the parent: picking by the shown
      // title could move the part under the first "Introduction".
      cy.get("[data-testid=part-of-popover] [data-testid=part-of-picker]").focus().type("{enter}");
      // Long enough for a wrong write to be saved.
      cy.wait(2000);
      cy.docByTitle<{ path: string }>("Cy Path Part").then((d) =>
        cy.task<string>("file:read", vaultFile(d.path)).should("contain", `parent: "${pathLink(second)}"`),
      );
    });
  });

  it("puts capture, Contains and Clippings first", () => {
    cy.openDoc("The Watchtower");
    top("hub-capture").then((capture) => top("hub-contains").should("be.greaterThan", capture));
    top("hub-contains").then((contains) => top("hub-clippings").should("be.greaterThan", contains));
    top("hub-clippings").then((clippings) => top("hub-trail").should("be.greaterThan", clippings));
    // A video has no parts to add, so it offers no Contains until it holds one.
    cy.openDoc("Morning Worship 2024-05-14");
    cy.get("[data-testid=hub-contains]").should("not.exist");
  });
});

// The Study note (spec #244, PLAN §35.1): the one Note citing a whole Source,
// opened or started from the Source's page, beside it where two Panes fit.
describe("Study note", () => {
  const pane = (i: 0 | 1) => `[data-testid=pane][data-pane=${i}]`;
  const ARTICLE = "Keep Enduring with Joy";
  const DEMO_STUDY_NOTE = "Notes — Keep Enduring with Joy";
  const DEMO_STUDY_FILE = "Notes/notes — keep enduring with joy.md";

  /**
   * Every test starts on one Pane (the layout is kept per Device) and unlocked;
   * `locked` starts it in Reading mode instead.
   */
  const open = (locked = false) => {
    cy.on("window:before:load", (w) => {
      for (const k of Object.keys(w.localStorage)) if (k.startsWith("synesis.panes:")) w.localStorage.removeItem(k);
      w.localStorage.setItem("synesis.readingMode", locked ? "1" : "0");
    });
    cy.openApp();
  };

  /**
   * Make `rel` the most recently edited file, as home.cy does: a test copy of
   * the demo vault gives every file about the same time, so which of two
   * Study notes is newest is otherwise luck.
   */
  const touch = (rel: string) => {
    const path = vaultFile(rel);
    cy.task<string>("file:read", path).then((text) => cy.task("file:write", { path, text }));
    // Not cy.reload(): in Chrome the page then runs before `open`'s handler.
    cy.openApp();
  };

  const titled = (title: string) =>
    cy
      .query<{ title: string }[]>({ kind: "list", docType: null })
      .then((docs) => docs.filter((d) => d.title === title));

  it("starts one titled after the Source, citing it with no Locator, beside its page", () => {
    open();
    cy.bridge("create_document", { docType: "source", title: "A Study Source", fields: { kind: "article" }, body: "" });
    cy.openApp();
    cy.openDoc("A Study Source");
    cy.get("[data-testid=study-note]").should("have.attr", "data-found", "false");
    cy.runCommand("Study note");
    cy.get("[data-testid=panes]").should("have.attr", "data-count", "2");
    cy.get(pane(0)).within(() => cy.hubTitle("A Study Source"));
    cy.get(`${pane(1)} [data-testid=doc-title]`).should("have.value", "Notes — A Study Source");
    cy.docByTitle("Notes — A Study Source").then((d) => {
      expect(d.type).to.equal("note");
      cy.task<string>("file:read", vaultFile(d.path)).then((text) => {
        expect(text).to.match(/\nsource: "?\[\[A Study Source\]\]"?\n/);
        expect(text).not.to.contain("locator");
      });
    });

    // Pressed again, it opens the same Note rather than starting a second.
    cy.get(`${pane(0)} [data-testid=study-note]`).should("have.attr", "data-found", "true").click();
    cy.get(`${pane(1)} [data-testid=doc-title]`).should("have.value", "Notes — A Study Source");
    titled("Notes — A Study Source").should("have.length", 1);
  });

  it("reopens the most recently edited, never a Note with a Locator", () => {
    open();
    touch(DEMO_STUDY_FILE);
    // Newer still, but it cites a paragraph, not the whole Source.
    cy.bridge("create_document", {
      docType: "note",
      title: "On paragraph 3",
      fields: { source: `[[${ARTICLE}]]`, locator: "par. 3" },
      body: "",
    });
    cy.openDoc(ARTICLE);
    cy.get("[data-testid=study-note]").should("have.attr", "data-found", "true").click();
    cy.get("[data-testid=panes]").should("have.attr", "data-count", "2");
    cy.get(`${pane(1)} [data-testid=doc-title]`).should("have.value", DEMO_STUDY_NOTE);
    // Its own headings are its Sections.
    cy.get(`${pane(1)} .cm-content`).should("contain", "par. 12").and("contain", "Hope");

    // "Endurance in trials" cites the article with no Locator too: once it is
    // the one edited last, it is the one opened.
    touch("Notes/endurance in trials.md");
    cy.openDoc(ARTICLE);
    cy.get("[data-testid=study-note]").should("have.attr", "data-found", "true").click();
    cy.get(`${pane(1)} [data-testid=doc-title]`).should("have.value", "Endurance in trials");
    titled(DEMO_STUDY_NOTE).should("have.length", 1);
  });

  it("opens in the same Pane on a phone", () => {
    cy.viewport(390, 844);
    open();
    touch(DEMO_STUDY_FILE);
    cy.openDoc(ARTICLE);
    cy.get("[data-testid=study-note]").should("be.visible").and("have.attr", "data-found", "true").click();
    cy.get("[data-testid=panes]").should("have.attr", "data-count", "1");
    cy.get("[data-testid=doc-title]").should("have.value", DEMO_STUDY_NOTE);
  });

  it("in Reading mode only opens one, never starts one", () => {
    open(true);
    touch(DEMO_STUDY_FILE);
    cy.bridge("create_document", { docType: "source", title: "An Unread Source", fields: { kind: "article" }, body: "" });
    cy.openApp();
    cy.openDoc("An Unread Source");
    cy.get("[data-testid=study-note]")
      .should("have.attr", "data-found", "false")
      .and("have.attr", "aria-disabled", "true")
      .click();
    cy.get("[data-testid=panes]").should("have.attr", "data-count", "1");
    // The command says why rather than doing nothing.
    cy.runCommand("Study note");
    cy.contains("[data-sonner-toast]", "Turn off Reading mode").should("be.visible");
    titled("Notes — An Unread Source").should("have.length", 0);

    cy.openDoc(ARTICLE);
    cy.get("[data-testid=study-note]").should("have.attr", "data-found", "true").and("not.have.attr", "aria-disabled");
    cy.get("[data-testid=study-note]").click();
    // Read-only, so its title is a heading rather than a field.
    cy.get(`${pane(1)} [data-testid=doc-title-fixed]`).should("have.text", DEMO_STUDY_NOTE);
  });

  // #323: of two "Introduction" chapters, the button and the palette each
  // start and find the Study note of the page they are on.
  it("names the Source it was started on when another shares its title", () => {
    open();
    cy.wrap(intros).then(({ first, second }) => {
      openIntroduction("Cy Book B");
      cy.get("[data-testid=study-note]").should("have.attr", "data-found", "false").click();
      cy.get(`${pane(1)} [data-testid=doc-title]`).should("have.value", "Notes — Introduction");
      // Back to one Pane: the Study note's has the focus, and the next page would open there.
      cy.openApp();
      openIntroduction("Cy Book A");
      cy.get(`${pane(0)} [data-testid=study-note]`).should("have.attr", "data-found", "false");
      cy.runCommand("Study note");
      titled("Notes — Introduction").should("have.length", 2);
      // One cites each, by the path link that opens it; marked so the one
      // opened below can be told apart.
      cy.query<{ title: string; path: string }[]>({ kind: "list", docType: null }).then((docs) => {
        for (const n of docs.filter((d) => d.title === "Notes — Introduction")) {
          const path = vaultFile(n.path);
          cy.task<string>("file:read", path).then((text) => {
            const of = text.includes(pathLink(second)) ? "second" : text.includes(pathLink(first)) ? "first" : null;
            expect(of, `${n.path} cites one Introduction by its path`).not.to.equal(null);
            cy.task("file:write", { path, text: `${text}\nStudy of the ${of} introduction.\n` });
          });
        }
      });
      // Not cy.reload(): in Chrome the page then runs before `open`'s handler.
      cy.openApp();
      for (const [book, of] of [["Cy Book B", "second"], ["Cy Book A", "first"]] as const) {
        cy.openApp();
        openIntroduction(book);
        cy.get(`${pane(0)} [data-testid=study-note]`).should("have.attr", "data-found", "true").click();
        cy.get(`${pane(1)} .cm-content`).should("contain", `Study of the ${of} introduction.`);
      }
    });
  });
});
