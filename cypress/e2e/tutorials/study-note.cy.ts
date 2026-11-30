// Walks the Study note Tutorial (docs/tutorials/study-note.en.md) step by
// step, doing what each step says, so a change to the Study note button or
// command that outdates the Tutorial fails here (PLAN §25.13).
describe("Tutorial: Study note", () => {
  const pane = (i: 0 | 1) => `[data-testid=pane][data-pane=${i}]`;
  const ARTICLE = "Keep Enduring with Joy";
  const DEMO_STUDY_NOTE = "Notes — Keep Enduring with Joy";
  const DEMO_STUDY_FILE = "Notes/notes — keep enduring with joy.md";

  beforeEach(() => {
    // One Pane and unlocked to start: both are kept per Device.
    cy.on("window:before:load", (w) => {
      for (const k of Object.keys(w.localStorage)) if (k.startsWith("synesis.panes:")) w.localStorage.removeItem(k);
      w.localStorage.setItem("synesis.readingMode", "0");
    });
    cy.openApp();
    // "Endurance in trials" cites the article with no Locator too, and a test
    // copy gives every file about the same time: rewrite the demo Study note
    // so it is the one edited last, as sources.cy does.
    const path = `${Cypress.env("vault")}/${DEMO_STUDY_FILE}`;
    cy.task<string>("file:read", path).then((text) => cy.task("file:write", { path, text }));
    cy.reload();
    cy.get("[data-testid=home-recent]", { timeout: 15000 }).should("exist");
  });

  const fileOf = (title: string) =>
    cy.docByTitle(title).then((d) => cy.task<string>("file:read", `${Cypress.env("vault")}/${d.path}`));

  const titled = (title: string) =>
    cy
      .query<{ title: string }[]>({ kind: "list", docType: null })
      .then((docs) => docs.filter((d) => d.title === title));

  /** Type `words` on a new line at the end of the Note in Pane `i` and make it a `##` heading. */
  const writeSection = (i: 0 | 1, words: string) => {
    // Twice Enter: the demo Note ends in a list item, and an empty item ends the list.
    cy.get(`${pane(i)} .cm-content`).click().type("{ctrl}{end}").type(`{enter}{enter}${words}`);
    cy.tutorialCommand("editor.heading");
    cy.tutorialCommand("editor.heading");
    cy.get(`${pane(i)} .cm-content`).should("contain", words);
  };

  it("can be followed to the end", () => {
    cy.openDoc(ARTICLE, { exact: true });
    cy.hubTitle(ARTICLE);
    cy.openTutorial("study-note");

    // 1. The article from Search; its Study note opens beside it.
    cy.tutorialStep(0);
    cy.tutorialCommand("nav.search");
    cy.get("[data-testid=palette] input[cmdk-input]").type("keep enduring with joy");
    cy.get("[data-testid=palette] [data-testid=palette-doc-name]")
      .filter((_, el) => el.textContent?.trim() === ARTICLE)
      .first()
      .click();
    cy.get("[data-testid=palette]").should("not.exist");
    cy.hubTitle(ARTICLE);
    cy.get("[data-testid=study-note]").should("have.attr", "data-found", "true");
    cy.tutorialCommand("source.studyNote");
    cy.get("[data-testid=panes]").should("have.attr", "data-count", "2");
    cy.get(pane(0)).within(() => cy.hubTitle(ARTICLE));
    cy.get(`${pane(1)} [data-testid=doc-title]`).should("have.value", DEMO_STUDY_NOTE);
    cy.get(`${pane(1)} .cm-content`).should("contain", "par. 12").and("contain", "Hope");
    cy.tutorialNext();

    // 2. A Section per paragraph, under a heading made with Cycle heading.
    cy.tutorialStep(1);
    writeSection(1, "par. 18");
    cy.wait(1000);
    fileOf(DEMO_STUDY_NOTE).then((text) => {
      expect(text).to.match(/^## par\. 18$/m);
      // The Note's own Sections are left as they were.
      expect(text).to.match(/^## par\. 12$/m);
      expect(text).to.match(/^### Hope$/m);
    });
    cy.tutorialNext();

    // 3. Back on the article, the same Note opens again, never a second.
    cy.tutorialStep(2);
    // The title is the one place on the page a click changes nothing.
    cy.get(`${pane(0)} [data-testid=hub-header] [data-testid=doc-title]`).click();
    cy.tutorialCommand("source.studyNote");
    cy.get("[data-testid=panes]").should("have.attr", "data-count", "2");
    cy.get(`${pane(1)} [data-testid=doc-title]`).should("have.value", DEMO_STUDY_NOTE);
    cy.get(`${pane(1)} .cm-content`).should("contain", "par. 18");
    titled(DEMO_STUDY_NOTE).should("have.length", 1);
    titled(`Notes — ${ARTICLE}`).should("have.length", 1);
    cy.tutorialNext();

    // 4. Do it once: a new Source, its first Study note started, a first Section.
    // The Study note's Pane was used last, so the new Source opens there and
    // its Study note in the other Pane, beside it.
    cy.tutorialStep(3);
    cy.tutorialCommand("create.source");
    cy.get("[data-testid=new-doc-form] [data-testid=new-doc-title]").type("An Article I Am Studying");
    cy.get("[data-testid=submit-doc]").click();
    cy.get(pane(1)).within(() => cy.hubTitle("An Article I Am Studying"));
    cy.get(`${pane(1)} [data-testid=study-note]`).should("have.attr", "data-found", "false");
    cy.tutorialCommand("source.studyNote");
    cy.get(`${pane(0)} [data-testid=doc-title]`).should("have.value", "Notes — An Article I Am Studying");
    writeSection(0, "par. 1");
    cy.wait(1000);
    fileOf("Notes — An Article I Am Studying").then((text) => {
      expect(text).to.match(/\nsource: "?\[\[An Article I Am Studying\]\]"?\n/);
      expect(text).not.to.contain("locator");
      expect(text).to.match(/^## par\. 1$/m);
    });
    cy.tutorialDone();
  });
});
