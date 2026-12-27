import { vaultFile } from "../support/vault";

// #316: an edit that lands in the file of the Note being typed in (a paired
// Device's, merged in; one made in Obsidian) survives the next save, and so
// does what was typed. Events do not reach a plain browser, so the editor
// never hears of the edit here: the save itself, made from the text the
// editor last read, is what the engine merges with the file.
describe("An outside edit while typing (#316)", () => {
  const TITLE = "Psalm 23 reflections";
  const OUTSIDE = "Added on the phone while this was being typed.";
  const TYPED = " Typed here meanwhile.";

  beforeEach(() => {
    cy.openApp();
    cy.openDoc(TITLE);
    cy.get(".cm-content").should("contain", "day with the shepherd");
  });

  it("keeps the edit and the typing, in the file and on screen", () => {
    cy.docByTitle(TITLE).then((d) => {
      const file = vaultFile(d.path);
      // An edit lands in the file, at its top, after the editor read it...
      cy.task<string>("file:read", file).then((text) => {
        const edited = text.replace(
          "# Psalm 23 reflections\n",
          `# Psalm 23 reflections\n\n${OUTSIDE}\n`,
        );
        expect(edited, "the edit applies").to.not.equal(text);
        cy.task("file:write", { path: file, text: edited });
      });
      // ...and the user, who has not seen it, types at the end.
      cy.get(".cm-content").type("{ctrl}{end}");
      cy.get(".cm-content").type(TYPED);
      // The save merges the two.
      cy.get(".cm-content").should("contain", OUTSIDE).and("contain", TYPED.trim());
      cy.task<string>("file:read", file).then((text) => {
        expect(text.split(OUTSIDE).length - 1, "the edit, once").to.equal(1);
        expect(text.split(TYPED.trim()).length - 1, "the typing, once").to.equal(1);
        expect(text).to.contain("Compare John 10:11-15");
      });
    });
  });

  it("keeps typing on after the merge, and saves it", () => {
    // The Vault copy is the spec's, so this edit is told from the first test's.
    const LATER = "Another edit, at the end.";
    cy.docByTitle(TITLE).then((d) => {
      const file = vaultFile(d.path);
      cy.task<string>("file:read", file).then((text) => {
        cy.task("file:write", { path: file, text: `${text.trimEnd()}\n\n${LATER}\n` });
      });
      cy.get(".cm-content").type("{ctrl}{home}");
      cy.get(".cm-content").type("A first line. ");
      cy.get(".cm-content").should("contain", LATER);
      cy.get(".cm-content").type("{ctrl}{end}");
      cy.get(".cm-content").type(" And then more.");
      cy.get(".cm-content").should("contain", "And then more.");
      cy.wait(1500);
      cy.task<string>("file:read", file).then((text) => {
        expect(text.split(LATER).length - 1, "the edit, once").to.equal(1);
        expect(text).to.contain("A first line.");
        expect(text.trimEnd()).to.match(/And then more\.$/);
      });
    });
  });
});
