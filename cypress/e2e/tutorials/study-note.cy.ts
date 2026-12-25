// Walks the Study note Tutorial (docs/tutorials/study-note.en.md) step by
// step, doing what each step says, so a change to the Study note button or
// command that outdates the Tutorial fails here (PLAN §25.13).
import { freshVaultEachTest, vaultFile } from "../../support/vault";

describe("Tutorial: Study note", () => {
  // Both walks write in the demo Study note.
  freshVaultEachTest();
  const pane = (i: 0 | 1) => `[data-testid=pane][data-pane=${i}]`;
  const ARTICLE = "Keep Enduring with Joy";
  const DEMO_STUDY_NOTE = "Notes — Keep Enduring with Joy";
  const DEMO_STUDY_FILE = "Notes/notes — keep enduring with joy.md";

  beforeEach(() => {
    // Room for the sidebar, two Panes of 320, the side panel and the Tutorial:
    // short of it, opening the panel for the Outline leaves one Pane.
    cy.viewport(1680, 900);
    // One Pane and unlocked to start: both are kept per Device.
    cy.on("window:before:load", (w) => {
      for (const k of Object.keys(w.localStorage)) if (k.startsWith("synesis.panes:")) w.localStorage.removeItem(k);
      w.localStorage.setItem("synesis.readingMode", "0");
    });
    cy.openApp();
    // "Endurance in trials" cites the article with no Locator too, and a test
    // copy gives every file about the same time: rewrite the demo Study note
    // so it is the one edited last, as sources.cy does.
    const path = vaultFile(DEMO_STUDY_FILE);
    cy.task<string>("file:read", path).then((text) => cy.task("file:write", { path, text }));
    cy.reload();
    cy.get("[data-testid=home-recent]", { timeout: 15000 }).should("exist");
  });

  const fileOf = (title: string) =>
    cy.docByTitle(title).then((d) => cy.task<string>("file:read", vaultFile(d.path)));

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

  const outlineEntries = "[data-testid=right-panel] [data-testid=outline] [data-testid=outline-entry]";

  /** Open the side panel if it is hidden, as outline.cy does; it shows the last-used Pane's Writing. */
  const openPanel = (i: 0 | 1) =>
    cy.get("body").then(($b) => {
      if (!$b.find("[data-testid=right-panel]:visible").length) cy.get(`${pane(i)} [data-testid=toggle-panel]`).click();
    });

  /** The heading line `heading` sits at the top of Pane `i`'s talk, which scrolls the editor (outline.cy). */
  const expectAtTop = (i: 0 | 1, heading: string) =>
    cy.get(`${pane(i)} [data-testid=talk]`).should(($talk) => {
      const talk = $talk[0];
      expect(talk.scrollTop, "scrolled down").to.be.greaterThan(0);
      const line = [...talk.querySelectorAll(".cm-line")].find(
        (l) => l.textContent?.trim().replace(/^#+\s*/, "") === heading,
      );
      expect(line, `the ${heading} heading is drawn`).to.exist;
      const gap = line!.getBoundingClientRect().top - talk.getBoundingClientRect().top;
      expect(Math.abs(gap), "the heading is at the top").to.be.lessThan(40);
    });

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

    // 3. The Outline lists the Sections, and a `par.` heading jumps to the top.
    cy.tutorialStep(2);
    // The demo Study note is shorter than the Pane, so nothing could scroll:
    // write some words under par. 18, as a reader would, so par. 12 can
    // reach the top. Typing scrolls down to them.
    cy.get(`${pane(1)} .cm-content`).click().type("{ctrl}{end}");
    cy.get(`${pane(1)} .cm-content`).type(
      Array.from({ length: 20 }, (_, n) => `{enter}{enter}A comment on par. 18, point ${n + 1}, long enough to take a line.`).join(""),
      { delay: 0 },
    );
    openPanel(1);
    cy.get(outlineEntries).then(($e) => {
      const words = [...$e].map((e) => e.textContent?.trim());
      expect(words).to.include.members(["par. 12", "Hope", "par. 15", "par. 18"]);
    });
    cy.get(outlineEntries).filter((_, e) => e.textContent?.trim() === "Hope").should("have.attr", "data-level", "3");
    cy.get(outlineEntries).filter((_, e) => e.textContent?.trim() === "par. 12").click();
    expectAtTop(1, "par. 12");
    cy.get(`${outlineEntries}[data-current=true]`).should("have.length", 1).and("contain", "par. 12");
    cy.tutorialNext();

    // 4. Back on the article, the same Note opens again, never a second.
    cy.tutorialStep(3);
    // The title is the one place on the page a click changes nothing.
    cy.get(`${pane(0)} [data-testid=hub-header] [data-testid=doc-title]`).click();
    cy.tutorialCommand("source.studyNote");
    cy.get("[data-testid=panes]").should("have.attr", "data-count", "2");
    cy.get(`${pane(1)} [data-testid=doc-title]`).should("have.value", DEMO_STUDY_NOTE);
    cy.get(`${pane(1)} .cm-content`).should("contain", "par. 18");
    titled(DEMO_STUDY_NOTE).should("have.length", 1);
    titled(`Notes — ${ARTICLE}`).should("have.length", 1);
    cy.tutorialNext();

    // 5. Do it once: a new Source, its first Study note started, a first Section.
    // The Study note's Pane was used last, so the new Source opens there and
    // its Study note in the other Pane, beside it.
    cy.tutorialStep(4);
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

  // The app opens at 1280x820 (tauri.conf.json). With the side panel open for
  // the Outline and the Tutorial beside it, only the last-used Pane shows.
  it("can be followed in the app's own window, where the Outline leaves one Pane", () => {
    cy.viewport(1280, 820);
    const shown = "[data-testid=pane]";
    const findArticle = () => {
      cy.tutorialCommand("nav.search");
      cy.get("[data-testid=palette] input[cmdk-input]").type("keep enduring with joy");
      cy.get("[data-testid=palette] [data-testid=palette-doc-name]")
        .filter((_, el) => el.textContent?.trim() === ARTICLE)
        .first()
        .click();
      cy.get("[data-testid=palette]").should("not.exist");
      cy.hubTitle(ARTICLE);
      cy.get("[data-testid=study-note]").should("have.attr", "data-found", "true");
    };
    cy.openDoc(ARTICLE, { exact: true });
    cy.hubTitle(ARTICLE);
    cy.openTutorial("study-note");

    // 1. The Study note opens.
    cy.tutorialStep(0);
    findArticle();
    cy.tutorialCommand("source.studyNote");
    cy.get(`${shown} [data-testid=doc-title]`).should("have.value", DEMO_STUDY_NOTE);
    cy.tutorialNext();

    // 2. A Section, in whichever Pane the Study note is.
    cy.tutorialStep(1);
    cy.get(`${shown} .cm-content`).last().click().type("{ctrl}{end}").type("{enter}{enter}par. 21");
    cy.tutorialCommand("editor.heading");
    cy.tutorialCommand("editor.heading");
    cy.wait(1000);
    fileOf(DEMO_STUDY_NOTE).should("match", /^## par\. 21$/m);
    cy.tutorialNext();

    // 3. The Outline, which leaves the Note alone on screen.
    cy.tutorialStep(2);
    cy.get("body").then(($b) => {
      if (!$b.find("[data-testid=right-panel]:visible").length) cy.get(`${shown} [data-testid=toggle-panel]`).last().click();
    });
    cy.get(outlineEntries).filter((_, e) => e.textContent?.trim() === "par. 21").click();
    cy.get(shown).should("have.length", 1);
    cy.get(`${shown} [data-testid=doc-title]`).should("have.value", DEMO_STUDY_NOTE);
    cy.tutorialNext();

    // 4. The article's page is not there to click: back to it with Search.
    cy.tutorialStep(3);
    findArticle();
    cy.tutorialCommand("source.studyNote");
    cy.get(`${shown} [data-testid=doc-title]`).should("have.value", DEMO_STUDY_NOTE);
    titled(DEMO_STUDY_NOTE).should("have.length", 1);
    cy.tutorialNext();

    // 5. Do it once.
    cy.tutorialStep(4);
    cy.tutorialCommand("create.source");
    cy.get("[data-testid=new-doc-form] [data-testid=new-doc-title]").type("Another Article I Am Studying");
    cy.get("[data-testid=submit-doc]").click();
    cy.hubTitle("Another Article I Am Studying");
    cy.tutorialCommand("source.studyNote");
    cy.get(`${shown} [data-testid=doc-title]`).should("have.value", "Notes — Another Article I Am Studying");
    cy.get(`${shown} .cm-content`).click().type("{ctrl}{end}").type("{enter}{enter}par. 1");
    cy.tutorialCommand("editor.heading");
    cy.tutorialCommand("editor.heading");
    cy.wait(1000);
    fileOf("Notes — Another Article I Am Studying").should("match", /^## par\. 1$/m);
    cy.tutorialDone();
  });
});
