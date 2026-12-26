// The Outline (PLAN §35.3): a Writing's headings in its right panel, to jump
// to a Section, the Section at the top of the editor highlighted. Each test
// makes its own long Note through the bridge, long enough to scroll.
describe("Outline", () => {
  const filler = (n: number, tag: string) =>
    Array.from(
      { length: n },
      (_, i) => `${tag} filler paragraph ${i + 1}, long enough to take its own line.`,
    ).join("\n\n");
  const body = [
    "Words above every heading.",
    "# Article",
    filler(30, "Article"),
    "## par. 12",
    filler(30, "Twelve"),
    "### Hope",
    filler(30, "Hope"),
    "## par. 13",
    filler(30, "Thirteen"),
    "",
  ].join("\n\n");

  const entries = "[data-testid=right-panel] [data-testid=outline] [data-testid=outline-entry]";
  const current = `${entries}[data-current=true]`;

  const openPanel = () =>
    cy.get("body").then(($b) => {
      if (!$b.find("[data-testid=right-panel]:visible").length)
        cy.get("[data-testid=toggle-panel]").click();
    });

  const openNote = (title: string, text = body) => {
    cy.bridge("create_document", { docType: "note", title, fields: {}, body: text });
    cy.openApp();
    cy.openDoc(title);
    cy.get("[data-testid=talk] .cm-content", { timeout: 10000 }).should("contain", "Words above");
    openPanel();
  };

  // The heading line's distance from the top of the talk, which scrolls the editor.
  const expectAtTop = (heading: string) =>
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

  beforeEach(() => {
    cy.viewport(1280, 800);
    cy.openApp();
    cy.window().then((w) => w.localStorage.removeItem("synesis.readingMode"));
  });

  it("lists every heading, indented by level, and none without headings", () => {
    openNote("Cy outline list");
    cy.get(entries).should("have.length", 4);
    cy.get(entries).then(($e) => {
      expect([...$e].map((e) => e.textContent)).to.deep.equal(["Article", "par. 12", "Hope", "par. 13"]);
      expect([...$e].map((e) => e.getAttribute("data-level"))).to.deep.equal(["1", "2", "3", "2"]);
      const left = [...$e].map((e) => e.getBoundingClientRect().left);
      expect(left[1], "level 2 sits right of level 1").to.be.greaterThan(left[0]);
      expect(left[2], "level 3 sits right of level 2").to.be.greaterThan(left[1]);
      expect(left[3], "level 2 again").to.equal(left[1]);
    });
    // The words above the first heading are at the top: nothing is current.
    cy.get(current).should("not.exist");

    openNote("Cy outline none", "Words above nothing.\n\n#tag is not a heading.\n");
    cy.get("[data-testid=right-panel] [data-testid=outline]").should("not.exist");
  });

  it("jumps to a heading and highlights it", () => {
    openNote("Cy outline jump");
    cy.contains(entries, "Hope").click();
    expectAtTop("Hope");
    cy.get(current).should("have.length", 1).and("contain", "Hope").and("have.attr", "aria-current", "location");
    cy.contains(entries, "par. 12").click();
    expectAtTop("par. 12");
    cy.get(current).should("contain", "par. 12");
  });

  it("moves the highlight as the editor scrolls", () => {
    openNote("Cy outline scroll");
    // Into Hope's text, below its heading: Hope is still the current one.
    cy.contains(entries, "Hope").click();
    expectAtTop("Hope");
    cy.get("[data-testid=talk]").scrollTo(0, 0);
    cy.get(current).should("not.exist");
    cy.get("[data-testid=talk]").then(($talk) => {
      const talk = $talk[0];
      talk.scrollTop = talk.scrollHeight;
    });
    cy.get(current).should("contain", "par. 13");
  });

  it("follows the text as it is typed", () => {
    openNote("Cy outline typing");
    // Focused, not clicked: the text is taller than its pane, so its middle can
    // be out of reach.
    cy.get(".cm-content").focus().type("{ctrl}{end}").type("{enter}{enter}## Typed heading");
    cy.get(entries).should("have.length", 5).last().should("contain", "Typed heading");
    // Typing changes the heading's words too.
    cy.get(".cm-content").type(" again");
    cy.get(entries).last().should("contain", "Typed heading again");
  });

  it("works in Reading mode", () => {
    openNote("Cy outline reading");
    cy.get("[data-testid=reading-toggle]").click();
    cy.get("[data-testid=reading-toggle]").should("have.attr", "aria-pressed", "true");
    cy.get(entries).should("have.length", 4);
    cy.contains(entries, "par. 13").click();
    expectAtTop("par. 13");
    cy.get(current).should("contain", "par. 13");
    // Nothing was typed or selected: still read-only.
    cy.get(".cm-content").should("have.attr", "contenteditable", "false");
    cy.get("[data-testid=reading-toggle]").click();
  });

  it("works in Source mode", () => {
    openNote("Cy outline source");
    cy.get("body").type("{ctrl}e");
    cy.get(".cm-line").contains("# Article").should("exist");
    cy.contains(entries, "Hope").click();
    expectAtTop("Hope");
    cy.get(current).should("contain", "Hope");
    cy.get("body").type("{ctrl}e");
  });

  // At the meeting, on a phone: the Outline is in the right-panel sheet, and
  // a choice closes the sheet and lands on the heading behind it.
  it("on a phone, closes the sheet on a choice and scrolls to the heading", () => {
    cy.viewport(390, 844);
    cy.bridge("create_document", { docType: "note", title: "Cy outline phone", fields: {}, body });
    cy.openApp();
    cy.openDoc("Cy outline phone");
    cy.get("[data-testid=talk] .cm-content", { timeout: 10000 }).should("contain", "Words above");
    // On a phone the panel starts closed; the toggle opens it as a sheet.
    cy.get("[data-testid=right-panel]").should("not.exist");
    cy.get("[data-testid=toggle-panel]").click();
    cy.get("[data-slot=sheet-content] [data-testid=right-panel] [data-testid=outline]").should("be.visible");
    cy.get(entries).should("have.length", 4);
    cy.contains(entries, "par. 13").click();
    cy.get("[data-slot=sheet-content]").should("not.exist");
    cy.get("[data-testid=right-panel]").should("not.exist");
    expectAtTop("par. 13");
    // Reopened, the sheet highlights where the editor now is.
    cy.get("[data-testid=toggle-panel]").click();
    cy.get(current).should("contain", "par. 13");
    cy.get("[data-slot=sheet-content] [data-slot=sheet-close]").click();
    cy.get("[data-testid=right-panel]").should("not.exist");
  });
});
