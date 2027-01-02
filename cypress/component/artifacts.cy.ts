// An Artifact's page (spec #667, ticket #672): New Artifact makes one; its
// page shows its kind and its facts, each empty fact offering Add; Holds shows
// its Passages as links to their pages and the rest as typed, marked not read;
// the web address has a button that opens it. The wrapping at phone width is
// checked in locales.ts, in both languages.
import { vaultFile } from "../support/vault";

const written = (title: string) =>
  cy.docByTitle(title).then((d) => cy.task<string>("file:read", vaultFile(d.path)));

/** Until the file holds what the page wrote: the save is not instant. */
const writtenMatches = (title: string, re: RegExp) =>
  cy.docByTitle(title).then((d) => {
    const check = (tries: number): Cypress.Chainable =>
      cy.task<string>("file:read", vaultFile(d.path)).then((text) => {
        if (re.test(text) || tries === 0) {
          expect(text).to.match(re);
          return;
        }
        cy.wait(200);
        return check(tries - 1);
      });
    return check(30);
  });

const FACTS = ["made", "made_at", "found", "found_at", "kept_at", "holds", "url"] as const;
const fact = (name: string, part = "") => `[data-testid=hub-artifact-${name}${part ? `-${part}` : ""}]`;
const kind = "[data-testid=hub-artifact-kind]";

/**
 * A click as WebKit (Safari, the app on macOS and iOS) makes it: the pressed
 * button is not focused, so unless its mousedown is prevented the focus
 * leaves for the page before the click.
 */
const webkitClick = (selector: string) =>
  cy.get(selector).then(($el) => {
    const el = $el[0];
    const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 });
    el.dispatchEvent(down);
    const active = el.ownerDocument.activeElement;
    if (!down.defaultPrevented && active instanceof HTMLElement) active.blur();
    el.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true, button: 0 }));
    el.click();
  });

function open(title: string, fields: Record<string, unknown> = {}) {
  cy.bridge("create_document", { docType: "artifact", title, fields });
  cy.openApp();
  cy.openDoc(title);
  cy.hubTitle(title);
}

describe("An Artifact's page", () => {
  beforeEach(() => cy.viewport(1280, 800));

  it("makes a new Artifact from the New dialog, every fact empty and offering Add", () => {
    cy.openApp();
    cy.runCommand("New Artifact");
    cy.get("[data-testid=new-doc-title]").type("Great Isaiah Scroll");
    cy.get("[data-testid=submit-doc]").click();
    cy.hubTitle("Great Isaiah Scroll");
    cy.get("[data-testid=hub-header] [data-testid=hub-type-line]").should("have.text", "Artifact");
    cy.get(kind).should("contain", "No kind");
    for (const name of FACTS) cy.get(fact(name, "add")).should("be.visible");
    cy.get(fact("url", "open")).should("not.exist");
    // The page's own facts are not offered a second time in Properties.
    for (const name of [...FACTS, "kind"])
      cy.get(`[data-testid=hub-properties] [data-testid=property-${name}]`).should("not.exist");
    cy.docByTitle("Great Isaiah Scroll").then((d) => {
      expect(d.type).to.eq("artifact");
      expect(d.path).to.match(/^Artifacts\//);
    });
    written("Great Isaiah Scroll").then((text) => expect(text).to.match(/^type: artifact$/m));
  });

  it("shows its kind and filled facts as written", () => {
    open("Great Isaiah Scroll", {
      kind: "manuscript",
      made: "c. 125 BCE",
      made_at: "[[Jerusalem]]",
      found: "1947",
      found_at: "[[Babylon]]",
      kept_at: "The Shrine of the Book, Israel Museum",
      url: "https://www.imj.org.il/en/wings/shrine-book",
    });
    cy.get(kind).should("contain", "Manuscript");
    cy.get(fact("made", "value")).should("have.text", "c. 125 BCE");
    cy.get(fact("found", "value")).should("have.text", "1947");
    cy.get(fact("kept_at", "value")).should("have.text", "The Shrine of the Book, Israel Museum");
    cy.get(fact("url", "value")).should("have.text", "https://www.imj.org.il/en/wings/shrine-book");
    cy.get(`${fact("made_at", "row")}`).should("contain", "Jerusalem");
    cy.get(`${fact("found_at", "row")}`).should("contain", "Babylon");
    cy.get(fact("found")).should("contain", "Found");
    for (const name of ["made", "found", "kept_at", "url"]) cy.get(fact(name, "add")).should("not.exist");
    cy.get(fact("holds", "add")).should("be.visible");
  });

  it("links the Passages Holds names to their pages and marks the rest not read", () => {
    open("Nash Papyrus", { holds: ["Exodus 20:2-17", "Deuteronomy 6:4, 5", "the Shema, in part"] });
    cy.get(fact("holds", "item")).should("have.length", 3);
    cy.get(`${fact("holds", "item")}[data-read=true]`).should("have.length", 2);
    cy.get(`${fact("holds", "item")}[data-read=false]`)
      .should("contain", "the Shema, in part")
      .find(fact("holds", "unread"))
      .should("have.text", "Not read as a Passage");
    cy.get(fact("holds", "passage")).should("have.length", 3).first().should("have.text", "Exodus 20:2-17").click();
    // Where a Passage opens from any page: its first verse.
    cy.get("[data-testid=hub-header] [data-testid=hub-type-line]").should("have.text", "Verse");
    cy.hubTitle("Exodus 20:2");
  });

  it("adds a fact through its Add, writing it and keeping the focus on it", () => {
    open("Tel Dan Stele");
    cy.get(fact("found", "add")).click();
    cy.get(fact("found", "input")).should("have.focus").type("1993{enter}");
    cy.get(fact("found", "value")).should("have.text", "1993");
    cy.get(fact("found", "edit")).should("have.focus");
    writtenMatches("Tel Dan Stele", /^found: ["']?1993["']?$/m);
    // Emptied, the fact offers Add again, and the focus goes to it.
    cy.get(fact("found", "edit")).click();
    cy.get(fact("found", "input")).should("have.focus").clear().type("{enter}");
    cy.get(fact("found", "add")).should("have.focus");
    writtenMatches("Tel Dan Stele", /^found: (""|'')?$/m);
    // Escape leaves the fact as it was.
    cy.get(fact("kept_at", "add")).click();
    cy.get(fact("kept_at", "input")).type("Israel Museum{esc}");
    cy.get(fact("kept_at", "add")).should("have.focus");
  });

  it("writes Holds one thing per line, the user's text kept as typed", () => {
    open("Codex Leningradensis");
    cy.get(fact("holds", "add")).click();
    cy.get(fact("holds", "input")).should("have.focus").type("Genesis\nruth 1-4\nsome marginal notes");
    cy.get(fact("holds", "done")).click();
    cy.get(fact("holds", "item")).should("have.length", 3);
    cy.get(`${fact("holds", "item")}[data-read=false]`).should("contain", "some marginal notes");
    cy.get(fact("holds", "edit")).should("have.focus");
    writtenMatches("Codex Leningradensis", /^holds:\n {0,2}- Genesis\n {0,2}- ruth 1-4\n {0,2}- some marginal notes$/m);
  });

  it("writes each part picked for Made, the field staying open", () => {
    open("Lachish Letters");
    cy.get(fact("made", "add")).click();
    cy.get(fact("made", "input")).should("have.focus");
    cy.get("[data-testid=date-picker-made-open]").click();
    cy.get("[data-testid=date-picker-made-year]").type("588{enter}");
    writtenMatches("Lachish Letters", /^made: ["']?588 BCE["']?$/m);
    cy.get("[data-testid=date-picker-made-month]").click();
    cy.get("[data-testid=date-picker-made-month-3]").click();
    writtenMatches("Lachish Letters", /^made: ["']?March 588 BCE["']?$/m);
    cy.get(fact("made", "input")).should("have.value", "March 588 BCE");
    cy.get("[data-testid=date-picker-made]").should("be.visible");
  });

  it("keeps the field open while its picker or Done is pressed, as WebKit does it", () => {
    open("Lachish Letters");
    cy.get(fact("made", "add")).click();
    cy.get(fact("made", "input")).should("have.focus").type("c. 590 BCE");
    webkitClick("[data-testid=date-picker-made-open]");
    cy.get("[data-testid=date-picker-made]").should("be.visible");
    cy.get(fact("made", "input")).should("exist");
    cy.press(Cypress.Keyboard.Keys.ESC);
    cy.get("[data-testid=date-picker-made]").should("not.exist");
    cy.get(fact("made", "input")).should("have.focus").and("have.value", "c. 590 BCE");

    cy.get(fact("holds", "add")).click();
    cy.get(fact("holds", "input")).should("have.focus").type("Jeremiah 34:7");
    webkitClick(fact("holds", "done"));
    cy.get(fact("holds", "edit")).should("have.focus");
    writtenMatches("Lachish Letters", /^holds:\n {0,2}- ["']?Jeremiah 34:7["']?$/m);
  });

  it("keeps Made's field open and focused when its phone Sheet closes", () => {
    cy.viewport(390, 844);
    open("Lachish Letters");
    cy.get(fact("made", "add")).click();
    cy.get(fact("made", "input")).should("have.focus").type("c. 590 BCE");
    cy.get("[data-testid=date-picker-made-open]").click();
    cy.get("[data-testid=date-picker-made]").should("have.attr", "data-shell", "sheet");
    cy.press(Cypress.Keyboard.Keys.ESC);
    cy.get("[data-testid=date-picker-made]").should("not.exist");
    cy.get(fact("made", "input")).should("have.focus").and("have.value", "c. 590 BCE");
    // The Sheet's own close button, then a tap on the page beside the Sheet.
    cy.get("[data-testid=date-picker-made-open]").click();
    cy.get("[data-testid=date-picker-made] [data-slot=sheet-close]").click();
    cy.get("[data-testid=date-picker-made]").should("not.exist");
    cy.get(fact("made", "input")).should("have.focus");
    cy.get("[data-testid=date-picker-made-open]").click();
    cy.get("[data-testid=date-picker-made]").should("be.visible");
    cy.get("[data-slot=sheet-overlay]").click("top");
    cy.get("[data-testid=date-picker-made]").should("not.exist");
    cy.get(fact("made", "input")).should("have.focus");
  });

  it("keeps a picked year when Escape closes Made's field", () => {
    open("Lachish Letters");
    cy.get(fact("made", "add")).click();
    cy.get("[data-testid=date-picker-made-open]").click();
    cy.get("[data-testid=date-picker-made-year]").type("588{enter}");
    writtenMatches("Lachish Letters", /^made: ["']?588 BCE["']?$/m);
    cy.press(Cypress.Keyboard.Keys.ESC);
    cy.get("[data-testid=date-picker-made]").should("not.exist");
    cy.get(fact("made", "input")).should("have.focus");
    cy.press(Cypress.Keyboard.Keys.ESC);
    cy.get(fact("made", "value")).should("have.text", "588 BCE");
    cy.get(fact("made", "edit")).should("have.focus");
    writtenMatches("Lachish Letters", /^made: ["']?588 BCE["']?$/m);
  });

  it("writes what was typed when the focus leaves past the picker or Done", () => {
    open("Lachish Letters");
    cy.get(fact("made", "add")).click();
    cy.get(fact("made", "input")).should("have.focus").type("c. 590 BCE");
    cy.press(Cypress.Keyboard.Keys.TAB);
    cy.get("[data-testid=date-picker-made-open]").should("have.focus");
    cy.press(Cypress.Keyboard.Keys.TAB);
    cy.get(fact("made", "value")).should("have.text", "c. 590 BCE");
    writtenMatches("Lachish Letters", /^made: ["']?c\. 590 BCE["']?$/m);

    cy.get(fact("holds", "add")).click();
    cy.get(fact("holds", "input")).should("have.focus").type("Jeremiah 34:7");
    cy.press(Cypress.Keyboard.Keys.TAB);
    cy.get(fact("holds", "done")).should("have.focus");
    cy.press(Cypress.Keyboard.Keys.TAB);
    cy.get(fact("holds", "item")).should("have.length", 1);
    writtenMatches("Lachish Letters", /^holds:\n {0,2}- ["']?Jeremiah 34:7["']?$/m);
  });

  it("opens the web address with its button", () => {
    const opened: string[] = [];
    cy.answer("plugin:opener|open_url", (args) => {
      opened.push(String(args.url));
      return null;
    });
    open("Tel Dan Stele", { url: "https://example.org/tel-dan" });
    cy.get(fact("url", "open")).click();
    cy.wrap(opened).should("deep.equal", ["https://example.org/tel-dan"]);
  });

  it("says so when the web address is not one it can open, keeping it as typed", () => {
    const opened: string[] = [];
    cy.answer("plugin:opener|open_url", (args) => {
      opened.push(String(args.url));
      return null;
    });
    open("Tel Dan Stele", { url: "example.org/tel-dan" });
    cy.get(fact("url", "open")).click();
    cy.get("[data-testid=hub-artifact-url-refused]").should("be.visible");
    cy.get(fact("url", "value")).should("have.text", "example.org/tel-dan");
    cy.wrap(opened).should("deep.equal", []);
    written("Tel Dan Stele").should("match", /^url: ["']?example\.org\/tel-dan["']?$/m);
  });

  it("sets its kind, and back to none", () => {
    open("Seal of Baruch");
    cy.get(kind).click();
    cy.get("[data-testid=artifact-kind-seal]").click();
    cy.get(kind).should("contain", "Seal").and("have.focus");
    writtenMatches("Seal of Baruch", /^kind: seal$/m);
    cy.get(kind).click();
    cy.get("[data-testid=artifact-kind-none]").click();
    cy.get(kind).should("contain", "No kind");
    writtenMatches("Seal of Baruch", /^kind: (""|'')?$/m);
  });

  it("keeps a kind that is not one of the five as typed", () => {
    open("Silver Scrolls", { kind: "amulet" });
    cy.get(kind).should("contain", "amulet");
  });
});
