// Capture boxes are the editor (spec #206): the shared CodeMirror editor with
// autocomplete, Passage decorations, editor Commands and Pictures, plus a
// box's own keys (Ctrl/⌘+Enter submits, Enter is a new line), no navigation
// on click, and a height that grows with the text to about 12 lines.
//
// Home's quick-capture box (#223), the Quick capture dialog and the New
// document dialog's Clipping text (#224), and the Source capture box (#225),
// with the same helpers.
import { until } from "../support/until";
import { vaultFile } from "../support/vault";

const HOME = "[data-testid=home-quick]";

/** The editable text of the box inside `box`. */
const content = (box: string) => cy.get(`${box} .cm-content`);

/**
 * Type at a person's pace: the autocomplete list opens after CodeMirror's
 * activation delay, so faster typing can hide a list that never narrowed.
 */
const typeSlowly = (box: string, text: string) => content(box).type(text, { delay: 150 });

/** Paste a picture the way a screenshot arrives: a File and no text. */
function pastePicture(selector: string) {
  cy.fixture("athens.png", null).then((bytes: Uint8Array<ArrayBuffer>) => {
    cy.window().then((win) => {
      const dt = new win.DataTransfer();
      dt.items.add(new win.File([bytes], "image.png", { type: "image/png" }));
      cy.get(selector).then(($el) => {
        $el[0].dispatchEvent(new win.ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
      });
    });
  });
}

/**
 * Paste `text` and press Ctrl+Enter in the same tick, `presses` times: the
 * editor has the text, and React has had no chance to render it, or that a save
 * is running. The box must submit it all the same, and once.
 */
function pasteAndSubmitAtOnce(box: string, text: string, presses = 1) {
  cy.window().then((win) => {
    const dt = new win.DataTransfer();
    dt.setData("text/plain", text);
    content(box).then(($c) => {
      const init = { bubbles: true, cancelable: true };
      const ctrlEnter = { ...init, key: "Enter", code: "Enter", keyCode: 13, ctrlKey: true };
      $c[0].dispatchEvent(new win.ClipboardEvent("paste", { ...init, clipboardData: dt }));
      for (let i = 0; i < presses; i++) $c[0].dispatchEvent(new win.KeyboardEvent("keydown", ctrlEnter));
    });
  });
}

/** The stored text of every Note a capture made (titled with its moment). */
function capturedNotes() {
  return cy.query<{ title: string; path: string }[]>({ kind: "list", docType: "note" }).then((notes) => {
    const made = notes.filter((n) => /^\d{4}-\d{2}-\d{2} \d{2}\.\d{2}/.test(n.title));
    const texts: string[] = [];
    for (const n of made) cy.task<string>("file:read", vaultFile(n.path)).then((t) => texts.push(t));
    return cy.wrap(texts);
  });
}

/**
 * The box's textbox (CodeMirror's content) has an accessible name: its own
 * `aria-label`, or a visible label it points to with `aria-labelledby`.
 */
function hasAccessibleName(box: string) {
  content(box)
    .should("have.attr", "role", "textbox")
    .then(($c) => {
      const label = $c.attr("aria-label")?.trim();
      const by = $c.attr("aria-labelledby");
      if (label) return;
      expect(by, "aria-label or aria-labelledby").to.be.a("string").and.not.be.empty;
      cy.document().then((doc) => {
        const names = by!.split(/\s+/).map((id) => doc.getElementById(id)?.textContent?.trim() ?? "");
        expect(names.join(" ").trim(), "the labelling element's text").to.not.be.empty;
      });
    });
}

/** Run `fn` with the raw markdown showing (Source mode), then go back to Live Preview. */
function inSource(box: string, fn: () => void) {
  content(box).type("{ctrl}e");
  fn();
  content(box).type("{ctrl}e");
}

describe("Writing boxes: Home's quick capture", () => {
  beforeEach(() => {
    cy.openApp();
    cy.get("h1").should("contain", "Home");
  });

  it("has an accessible name", () => {
    hasAccessibleName(HOME);
  });

  it("autocompletes links with [[ and Tags with #, Enter picking the completion", () => {
    content(HOME).click();
    typeSlowly(HOME, "See [[Geth");
    cy.get(".cm-tooltip-autocomplete").should("contain", "Gethsemane");
    content(HOME).type("{enter}");
    cy.get(".cm-tooltip-autocomplete").should("not.exist");
    cy.get(`${HOME} .cm-wikilink`).should("contain", "Gethsemane");
    typeSlowly(HOME, "{end} #pra");
    cy.get(".cm-tooltip-autocomplete").should("contain", "prayer");
    content(HOME).type("{enter}");
    cy.get(`${HOME} .cm-tag`).should("contain", "prayer");
    // Both Enters picked: still one line.
    cy.get(`${HOME} .cm-line`).should("have.length", 1);
  });

  it("keeps every letter typed while the names are reloading", () => {
    const text = "Every letter typed here has to be kept, whatever the Vault announces meanwhile.";
    let timer = 0;
    cy.window().then((win) => {
      const announce = () =>
        (win as unknown as { __devEmit: (e: string, p: unknown) => void }).__devEmit("vault:changed", {
          changed: [],
          removed: [],
          boards: [],
        });
      timer = win.setInterval(announce, 25);
    });
    // No pause between keys, whatever the suite's own: with one, the page draws
    // between two letters and none is at risk.
    content(HOME).click().type(text, { delay: 0 });
    cy.window().then((win) => win.clearInterval(timer));
    content(HOME).should("have.text", text);
  });

  it("decorates a Passage and shows its hover card", () => {
    content(HOME).click().type("Read Jas 1:2-4 today");
    cy.get(`${HOME} .cm-passage`).should("contain", "Jas 1:2-4").trigger("mouseover");
    cy.get("[data-testid=hover-card]").should("be.visible");
    // A card without a way out: leaving Home would lose the unsaved text.
    cy.get("[data-testid=hover-card]").should("not.contain", "Open page");
  });

  it("navigates nowhere when a link or Passage is clicked", () => {
    content(HOME).click().type("See [[Paul]] and Jas 1:2-4");
    cy.get("body").type("{esc}");
    cy.get(`${HOME} .cm-wikilink`).contains("Paul").click();
    cy.get(`${HOME} .cm-wikilink`).contains("Paul").click({ ctrlKey: true });
    cy.get(`${HOME} .cm-passage`).contains("Jas 1:2-4").click();
    cy.get("[data-testid=hover-card]").should("be.visible");
    cy.get(`${HOME} .cm-passage`).contains("Jas 1:2-4").click({ ctrlKey: true });
    cy.get("h1").should("contain", "Home");
    cy.get("[data-testid=hub-header]").should("not.exist");
    cy.get("[data-testid=panes]").should("not.have.attr", "data-count", "2");
    content(HOME).should("contain", "Jas 1:2-4");
  });

  it("bolds with Mod+B and runs palette Commands in the box", () => {
    content(HOME).click().type("bold me{ctrl}a{ctrl}b");
    content(HOME).type("{end}{enter}a task{ctrl}l");
    inSource(HOME, () => {
      content(HOME).should("contain", "**bold me**").and("contain", "- [ ] a task");
    });
    // From the palette: focus leaves the box for the palette and the Command still reaches it.
    content(HOME).click().type("{ctrl}{end}").type("{enter}lean");
    content(HOME).type("{ctrl}a");
    cy.runCommand("Italic");
    inSource(HOME, () => {
      content(HOME).should("contain", "***bold me**");
    });
  });

  it("keeps the words typed right before Ctrl/⌘+Enter", () => {
    content(HOME).click();
    pasteAndSubmitAtOnce(HOME, "every last letter on Home");
    cy.get(`${HOME} .cm-placeholder`).should("exist");
    capturedNotes().should((texts) => {
      expect(texts.some((t) => t.includes("every last letter on Home"))).to.eq(true);
    });
  });

  it("Ctrl/⌘+Enter creates the Note and stays on Home; Enter is a new line", () => {
    content(HOME).click().type("first line{enter}second line");
    cy.get(`${HOME} .cm-line`).should("have.length", 2);
    content(HOME).type("{ctrl}{enter}");
    cy.get(`${HOME} .cm-placeholder`).should("exist");
    cy.get("h1").should("contain", "Home");
    cy.wait(500);
    capturedNotes().should((texts) => {
      expect(texts.some((t) => t.includes("first line\nsecond line"))).to.eq(true);
    });
  });

  it("keeps a pasted picture in Attachments, named by the time of the paste, and draws it", () => {
    content(HOME).click();
    pastePicture(`${HOME} .cm-content`);
    cy.get(`${HOME} [data-testid=picture][data-state=shown]`).should("exist");
    // Untitled, so named by the moment (ADR 0019); `a35094` is the fixture's hash.
    content(HOME)
      .invoke("text")
      .then((text) => {
        const m = /Attachments\/(\d{4}-\d{2}-\d{2} \d{6} a35094\.png)/.exec(text);
        expect(m, "time-named Picture").to.not.be.null;
        cy.task<boolean>("file:exists", vaultFile(`Attachments/${m![1]}`)).should("eq", true);
      });
  });

  it("takes a dropped picture too", () => {
    content(HOME).selectFile("cypress/fixtures/athens.png", { action: "drag-drop" });
    cy.get(`${HOME} [data-testid=picture][data-state=shown]`).should("exist");
  });

  it("starts 3 lines tall, grows to about 12, then scrolls inside", () => {
    const scroller = `${HOME} .cm-scroller`;
    content(HOME).click().type("x");
    cy.get(`${HOME} .cm-line`)
      .first()
      .invoke("outerHeight")
      .then((lh) => {
        const line = lh as number;
        cy.get(scroller).invoke("outerHeight").should("be.closeTo", 3 * line + 16, 4);
        content(HOME).type("{enter}".repeat(19));
        cy.get(scroller).invoke("outerHeight").should("be.closeTo", 12 * line + 16, 8);
        cy.get(scroller).should(($s) => expect($s[0].scrollHeight).to.be.greaterThan($s[0].clientHeight));
      });
  });

  // Mod+B never reaches a Writing page open beside the box.
  it("leaves the Writing page in the other Pane alone", () => {
    const pane = (i: 0 | 1) => `[data-testid=pane][data-pane=${i}]`;
    cy.openDoc("Endurance in trials");
    cy.get(`${pane(0)} .cm-content [data-link="Undeserved kindness in Romans"]`).first().click({ ctrlKey: true });
    cy.get("[data-testid=panes]").should("have.attr", "data-count", "2");
    cy.get(`${pane(1)} [data-testid=doc-title]`).should("have.value", "Undeserved kindness in Romans");
    cy.get(`${pane(0)} [data-testid=doc-back]`).click();
    cy.get(`${pane(0)} ${HOME}`).should("exist");
    cy.get(`${pane(1)} .cm-content`)
      .invoke("text")
      .then((before) => {
        content(`${pane(0)} ${HOME}`).click().type("bold me{ctrl}a{ctrl}b");
        cy.runCommand("Toggle checkbox");
        inSource(`${pane(0)} ${HOME}`, () => {
          content(`${pane(0)} ${HOME}`).should("contain", "- [ ] **bold me**");
        });
        cy.get(`${pane(1)} .cm-content`).invoke("text").should("equal", before);
      });
  });
});

// The capture box on a Source's page (#225), in Clipping and Note mode: the
// same editor, Ctrl/⌘+Enter keeping the focus for the next capture, a
// Clipping quoted on every line, and Pictures named after the Source.
describe("Writing boxes: the Source capture box", () => {
  const SOURCE = "Keep Enduring with Joy";
  const BOX = "[data-testid=capture-text]";
  const pane = (i: 0 | 1) => `[data-testid=pane][data-pane=${i}]`;
  const focusedInBox = () => cy.focused().should("have.class", "cm-content").closest(BOX).should("exist");
  /** The stored text of the one Clipping of this Source with Locator `locator`. */
  const clippingText = (locator: string) =>
    cy.query<{ path: string; type: string }[]>({ kind: "list", docType: null }).then((docs) => {
      const kept = docs.filter((d) => d.type === "clipping" && d.path.includes(locator));
      expect(kept, `the Clipping at ${locator}`).to.have.length(1);
      return cy.task<string>("file:read", vaultFile(kept[0].path));
    });

  beforeEach(() => {
    cy.openApp();
    cy.openDoc(SOURCE);
    cy.get("[data-testid=hub-capture]").should("exist");
  });

  it("has an accessible name in both modes", () => {
    for (const mode of ["clipping", "note"] as const) {
      cy.get(`[data-testid=capture-as-${mode}]`).click();
      hasAccessibleName(BOX);
    }
  });

  for (const mode of ["clipping", "note"] as const) {
    it(`autocompletes links and Tags and decorates a Passage (${mode})`, () => {
      cy.get(`[data-testid=capture-as-${mode}]`).click();
      content(BOX).click();
      typeSlowly(BOX, "See [[Geth");
      cy.get(".cm-tooltip-autocomplete").should("contain", "Gethsemane");
      content(BOX).type("{enter}");
      cy.get(`${BOX} .cm-wikilink`).should("contain", "Gethsemane");
      typeSlowly(BOX, "{end} #pra");
      cy.get(".cm-tooltip-autocomplete").should("contain", "prayer");
      content(BOX).type("{enter}");
      cy.get(`${BOX} .cm-tag`).should("contain", "prayer");
      cy.get(`${BOX} .cm-line`).should("have.length", 1);
      content(BOX).type("{end} and Jas 1:2-4");
      cy.get(`${BOX} .cm-passage`).should("contain", "Jas 1:2-4").trigger("mouseover");
      cy.get("[data-testid=hover-card]").should("be.visible").and("not.contain", "Open page");
    });
  }

  it("navigates nowhere when a link or Passage is clicked", () => {
    content(BOX).click().type("See [[Paul]] and Jas 1:2-4");
    cy.get("body").type("{esc}");
    cy.get(`${BOX} .cm-wikilink`).contains("Paul").click({ ctrlKey: true });
    cy.get(`${BOX} .cm-passage`).contains("Jas 1:2-4").click({ ctrlKey: true });
    cy.hubTitle(SOURCE);
    cy.get("[data-testid=panes]").should("not.have.attr", "data-count", "2");
    content(BOX).should("contain", "Jas 1:2-4");
  });

  it("bolds with Mod+B and runs palette Commands in the box", () => {
    content(BOX).click().type("bold me{ctrl}a{ctrl}b");
    content(BOX).type("{end}{enter}a task{ctrl}l");
    content(BOX).type("{ctrl}a");
    cy.runCommand("Italic");
    inSource(BOX, () => {
      content(BOX).should("contain", "***bold me**").and("contain", "- [ ] a task");
    });
  });

  it("stores a Clipping quoted on every line, markdown kept inside the quote", () => {
    content(BOX).click().type("*Kept* in [[Paul]] today{enter}second **line**");
    cy.get(`${BOX} .cm-line`).should("have.length", 2);
    cy.get("[data-testid=capture-locator]").type("par. 98");
    content(BOX).type("{ctrl}{enter}");
    // Emptied for the next one, which the focus is already in.
    cy.get(`${BOX} .cm-placeholder`).should("exist");
    focusedInBox();
    cy.hubTitle(SOURCE);
    cy.get("[data-testid=hub-clippings]").should("contain", "Kept");
    clippingText("par. 98").should("contain", "> *Kept* in [[Paul]] today\n> second **line**\n");
  });

  it("keeps the words typed right before Ctrl/⌘+Enter", () => {
    cy.get("[data-testid=capture-locator]").type("par. 55");
    content(BOX).click();
    pasteAndSubmitAtOnce(BOX, "every last letter from the Source");
    cy.get("[data-testid=hub-clippings]").should("contain", "every last letter from the Source");
  });

  it("creates one Clipping, however often the key is pressed", () => {
    cy.intercept("POST", "**/invoke/create_document").as("create");
    content(BOX).click();
    pasteAndSubmitAtOnce(BOX, "Pressed twice", 2);
    cy.get(`${BOX} .cm-placeholder`).should("exist");
    cy.get("[data-testid=hub-clippings]").should("contain", "Pressed twice");
    cy.get("@create.all").should("have.length", 1);
  });

  it("Ctrl/⌘+Enter keeps a Note citing the Source and keeps the focus, empty", () => {
    cy.get("[data-testid=capture-as-note]").click();
    content(BOX).click().type("A Note in the box{enter}on two lines");
    cy.get("[data-testid=capture-title]").type("Box note");
    content(BOX).type("{ctrl}{enter}");
    cy.get(`${BOX} .cm-placeholder`).should("exist");
    focusedInBox();
    cy.get("[data-testid=hub-trail]").should("contain", "Box note");
    cy.docByTitle("Box note").then((d) =>
      cy.task<string>("file:read", vaultFile(d.path)).then((text) => {
        expect(text).to.contain("A Note in the box\non two lines");
        expect(text).to.contain(`source: "[[${SOURCE}]]"`);
      }),
    );
    // And the next one goes straight in.
    cy.focused().type("Another{ctrl}{enter}");
    cy.get(`${BOX} .cm-placeholder`).should("exist");
  });

  it("names a pasted picture after the Source, in both modes", () => {
    for (const mode of ["clipping", "note"] as const) {
      cy.get(`[data-testid=capture-as-${mode}]`).click();
      content(BOX).click();
      pastePicture(`${BOX} .cm-content`);
      cy.get(`${BOX} [data-testid=picture][data-state=shown]`).should("exist");
      // `a35094` is the fixture's hash (ADR 0019).
      inSource(BOX, () => {
        content(BOX).should("contain", "![[Attachments/keep enduring with joy a35094.png]]");
      });
      cy.task<boolean>("file:exists", vaultFile("Attachments/keep enduring with joy a35094.png")).should("eq", true);
      content(BOX).type("{ctrl}a{backspace}");
    }
  });

  it("starts 3 lines tall and grows to about 12", () => {
    const scroller = `${BOX} .cm-scroller`;
    content(BOX).click().type("x");
    cy.get(`${BOX} .cm-line`)
      .first()
      .invoke("outerHeight")
      .then((lh) => {
        const line = lh as number;
        cy.get(scroller).invoke("outerHeight").should("be.closeTo", 3 * line + 16, 4);
        content(BOX).type("{enter}".repeat(19));
        cy.get(scroller).invoke("outerHeight").should("be.closeTo", 12 * line + 16, 8);
      });
  });

  it("is not locked by Reading mode", () => {
    // Reading mode is the Device's; its switch is on a Writing page.
    cy.openDoc("Talk on endurance");
    cy.get("[data-testid=reading-toggle]").click();
    cy.openDoc(SOURCE);
    content(BOX).click().type("Read, then kept");
    // An editor Command from the palette still reaches the box: Reading mode
    // locks the Writing page, not the box.
    content(BOX).type("{ctrl}a");
    cy.runCommand("Bold");
    content(BOX).should("contain", "Read, then kept");
    cy.get("[data-testid=capture-locator]").type("par. 77");
    content(BOX).type("{ctrl}{enter}");
    cy.get("[data-testid=hub-clippings]").should("contain", "Read, then kept");
    clippingText("par. 77").should("contain", "> **Read, then kept**");
    cy.openDoc("Talk on endurance");
    cy.get("[data-testid=reading-toggle]").click();
  });

  // A document dragged from a Composition's Candidates panel lands only in
  // that Composition's text (spec #202): never in a capture box.
  it("inserts nothing when a Candidate is dropped on it", () => {
    cy.bridge<{ summary: { id: string } }>("create_document", {
      docType: "note",
      title: "Stray note",
      fields: { tags: ["endurance"] },
      body: "",
    }).then(({ summary }) => {
      const row = `[data-testid=right-panel] [data-testid=candidate][data-doc="${summary.id}"] [data-testid=candidate-open]`;
      cy.openApp();
      cy.openDoc("Talk on endurance");
      cy.runCommand("Open in other Pane");
      cy.get("[data-testid=panes]").should("have.attr", "data-count", "2");
      // The palette opens in the last-used Pane: the right one.
      cy.openDoc(SOURCE);
      cy.get(`${pane(1)} ${BOX}`).should("exist");
      // The side panel follows the last-used Pane: the talk's Candidates.
      cy.get(`${pane(0)} .cm-content`).click();
      cy.docByTitle("Talk on endurance").then((talk) => {
        cy.get("[data-testid=right-panel]").should("have.attr", "data-doc", talk.id);
      });
      const data = new DataTransfer();
      const target = () => cy.get(`${pane(1)} ${BOX} .cm-content`);
      cy.get(row).trigger("dragstart", { dataTransfer: data });
      target().trigger("dragover", { dataTransfer: data });
      cy.get(`${pane(1)} ${BOX} .cm-dropCursor:visible`).should("not.exist");
      target().trigger("drop", { dataTransfer: data });
      cy.get(row).trigger("dragend", { dataTransfer: data });
      cy.wait(1000);
      target().should("not.contain", "Stray note");
      cy.get(`${pane(1)} ${BOX} .cm-placeholder`).should("exist");
      cy.get(`${pane(1)} [data-testid=pane-close]`).click();
      cy.get("[data-testid=panes]").should("have.attr", "data-count", "1");
    });
  });
});

/** The Writing page open behind a dialog (the dialog itself is portalled out of the Pane). */
const PAGE = "[data-testid=pane] .cm-content";

/**
 * A hover card sits on the word it describes, inside a dialog too: the
 * dialog is centred with a transform, which would otherwise carry the
 * fixed card off by the dialog's own offset.
 */
function expectCardBy(target: string) {
  cy.get(target).then(($t) => {
    const t = $t[0].getBoundingClientRect();
    cy.get("[data-testid=hover-card]").should(($c) => {
      const c = $c[0].getBoundingClientRect();
      expect(c.left, "card's left edge").to.be.lte(t.right + 1);
      expect(c.top, "card's top edge").to.be.lte(t.bottom + 12);
      // Below the word, or flipped above it.
      expect(c.top >= t.top || c.bottom <= t.bottom, "card beside the word").to.eq(true);
    });
  });
}

/** Escape with the autocomplete popup open closes only the popup; the next one closes the dialog. */
function escapeOrder(box: string) {
  content(box).click();
  typeSlowly(box, "See [[Geth");
  cy.get(".cm-tooltip-autocomplete").should("contain", "Gethsemane");
  content(box).type("{esc}");
  cy.get(".cm-tooltip-autocomplete").should("not.exist");
  cy.get("[role=dialog]").should("exist");
  content(box).should("contain", "See [[Geth");
  content(box).type("{esc}");
  cy.get("[role=dialog]").should("not.exist");
}

/** `[[` and `#` autocomplete, Enter picking the completion rather than making a line. */
function completes(box: string) {
  content(box).click();
  typeSlowly(box, "See [[Geth");
  cy.get(".cm-tooltip-autocomplete").should("contain", "Gethsemane");
  content(box).type("{enter}");
  cy.get(".cm-tooltip-autocomplete").should("not.exist");
  cy.get(`${box} .cm-wikilink`).should("contain", "Gethsemane");
  typeSlowly(box, "{end} #pra");
  cy.get(".cm-tooltip-autocomplete").should("contain", "prayer");
  content(box).type("{enter}");
  cy.get(`${box} .cm-tag`).should("contain", "prayer");
  cy.get(`${box} .cm-line`).should("have.length", 1);
  cy.get("[role=dialog]").should("exist");
}

/** Mod+B and Mod+L act on the box, never on the Writing page open behind the dialog. */
function boldsInTheBox(box: string, open: () => void) {
  cy.openDoc("Endurance in trials");
  cy.get(PAGE)
    .invoke("text")
    .then((before) => {
      open();
      content(box).click().type("bold me{ctrl}a{ctrl}b");
      content(box).type("{end}{enter}a task{ctrl}l");
      inSource(box, () => {
        content(box).should("contain", "**bold me**").and("contain", "- [ ] a task");
      });
      cy.get(PAGE).invoke("text").should("equal", before);
      cy.get("[role=dialog]").should("exist");
    });
}

const QUICK = "[data-testid=quick-capture-box]";

describe("Writing boxes: the Quick capture dialog", () => {
  const openQuick = () => {
    cy.get("body").type("{ctrl}{shift}n");
    cy.get(QUICK).should("be.visible");
  };
  beforeEach(() => {
    cy.openApp();
    cy.get("h1").should("contain", "Home");
  });

  it("has an accessible name", () => {
    openQuick();
    hasAccessibleName(QUICK);
  });

  it("autocompletes links with [[ and Tags with #, Enter picking the completion", () => {
    openQuick();
    completes(QUICK);
  });

  it("decorates a Passage and shows its hover card beside it, with no way out", () => {
    openQuick();
    content(QUICK).type("Read Jas 1:2-4 today");
    cy.get(`${QUICK} .cm-passage`).should("contain", "Jas 1:2-4").trigger("mouseover");
    cy.get("[data-testid=hover-card]").should("be.visible").and("not.contain", "Open page");
    expectCardBy(`${QUICK} .cm-passage`);
  });

  it("navigates nowhere when a link or Passage is clicked", () => {
    openQuick();
    content(QUICK).type("See [[Paul]] and Jas 1:2-4");
    cy.get(`${QUICK} .cm-wikilink`).contains("Paul").click({ ctrlKey: true });
    cy.get(`${QUICK} .cm-passage`).contains("Jas 1:2-4").click({ ctrlKey: true });
    cy.get("[role=dialog]").should("exist");
    content(QUICK).should("contain", "Jas 1:2-4");
    cy.get("h1").should("contain", "Home");
  });

  it("bolds with Mod+B in the box, not in the page behind it", () => {
    boldsInTheBox(QUICK, openQuick);
  });

  it("Ctrl/⌘+Enter creates and opens the Note; Enter is a new line", () => {
    openQuick();
    content(QUICK).type("first line{enter}second line");
    cy.get(`${QUICK} .cm-line`).should("have.length", 2);
    content(QUICK).type("{ctrl}{enter}");
    cy.get("[role=dialog]").should("not.exist");
    cy.get(PAGE).should("contain", "second line");
    capturedNotes().should((texts) => {
      expect(texts.some((t) => t.includes("first line\nsecond line"))).to.eq(true);
    });
  });

  it("keeps the words typed right before Ctrl/⌘+Enter", () => {
    openQuick();
    pasteAndSubmitAtOnce(QUICK, "every last letter in the dialog");
    cy.get("[role=dialog]").should("not.exist");
    cy.get(PAGE).should("contain", "every last letter in the dialog");
  });

  it("closes the autocomplete popup on the first Escape, the dialog on the second", () => {
    openQuick();
    escapeOrder(QUICK);
  });

  it("keeps a pasted picture named by the time of the paste", () => {
    openQuick();
    pastePicture(`${QUICK} .cm-content`);
    cy.get(`${QUICK} [data-testid=picture][data-state=shown]`).should("exist");
    content(QUICK)
      .invoke("text")
      .should("match", /Attachments\/\d{4}-\d{2}-\d{2} \d{6} a35094\.png/);
  });

  it("starts 6 lines tall, grows to about 12, then scrolls inside", () => {
    openQuick();
    const scroller = `${QUICK} .cm-scroller`;
    content(QUICK).type("x");
    cy.get(`${QUICK} .cm-line`)
      .first()
      .invoke("outerHeight")
      .then((lh) => {
        const line = lh as number;
        cy.get(scroller).invoke("outerHeight").should("be.closeTo", 6 * line + 16, 4);
        content(QUICK).type("{enter}".repeat(19));
        cy.get(scroller).invoke("outerHeight").should("be.closeTo", 12 * line + 16, 8);
        cy.get(scroller).should(($s) => expect($s[0].scrollHeight).to.be.greaterThan($s[0].clientHeight));
      });
  });
});

const CLIP = "[data-testid=clipping-text]";

describe("Writing boxes: the New document dialog's Clipping text", () => {
  const openClipping = () => {
    cy.runCommand("New Clipping");
    cy.get(CLIP).should("be.visible");
  };
  const pickSource = (name: string) => {
    cy.get("[data-testid=source-picker]").type(name.slice(0, 12));
    cy.get("[data-testid=picker-option]").contains(name).click();
    cy.get("[data-testid=source-picker]").should("have.value", name);
  };
  beforeEach(() => {
    cy.openApp();
    cy.get("h1").should("contain", "Home");
  });

  it("has an accessible name, from its visible label", () => {
    openClipping();
    hasAccessibleName(CLIP);
    content(CLIP).should("have.attr", "aria-labelledby");
  });

  it("autocompletes links with [[ and Tags with #, Enter picking the completion", () => {
    openClipping();
    completes(CLIP);
  });

  it("decorates a Passage and shows its hover card beside it", () => {
    openClipping();
    content(CLIP).type("Read Jas 1:2-4 today");
    cy.get(`${CLIP} .cm-passage`).should("contain", "Jas 1:2-4").trigger("mouseover");
    cy.get("[data-testid=hover-card]").should("be.visible").and("not.contain", "Open page");
    expectCardBy(`${CLIP} .cm-passage`);
  });

  it("bolds with Mod+B in the box, not in the page behind it", () => {
    boldsInTheBox(CLIP, openClipping);
  });

  it("closes the autocomplete popup on the first Escape, the dialog on the second", () => {
    openClipping();
    escapeOrder(CLIP);
  });

  it("Ctrl/⌘+Enter creates the Clipping, quoted on every line with its markdown inside the quote", () => {
    openClipping();
    pickSource("Keep Enduring with Joy");
    content(CLIP).click().type("*A line* worth{enter}keeping, see [[Paul]]");
    cy.get(`${CLIP} .cm-line`).should("have.length", 2);
    content(CLIP).type("{ctrl}{enter}");
    cy.get("[role=dialog]").should("not.exist");
    cy.get("[data-testid=doc-citation]").should("contain", "Keep Enduring with Joy");
    cy.query<{ title: string; path: string }[]>({ kind: "list", docType: "clipping" }).then((clips) => {
      const texts: string[] = [];
      for (const c of clips) cy.task<string>("file:read", vaultFile(c.path)).then((t) => texts.push(t));
      cy.wrap(texts).should((all) => {
        const mine = all.find((t) => t.includes("*A line* worth"));
        expect(mine, "the new Clipping").to.exist;
        expect(mine).to.contain("> *A line* worth\n> keeping, see [[Paul]]");
      });
    });
  });

  it("keeps the words typed right before Ctrl/⌘+Enter", () => {
    openClipping();
    pickSource("Keep Enduring with Joy");
    content(CLIP).click().type("Typed in ");
    pasteAndSubmitAtOnce(CLIP, "one breath");
    cy.get("[role=dialog]").should("not.exist");
    cy.get("[data-testid=doc-citation]").should("contain", "Keep Enduring with Joy");
    cy.get(".cm-content").should("contain", "Typed in one breath");
  });

  it("creates one Clipping, however often the key is pressed, and again after a failure", () => {
    let failing = true;
    cy.intercept("POST", "**/invoke/create_document", (req) => {
      if (failing) return req.reply({ statusCode: 500, body: { error: "disk full" }, delay: 500 });
      req.continue((res) => {
        res.setDelay(500);
      });
    }).as("create");
    openClipping();
    pickSource("Keep Enduring with Joy");
    content(CLIP).click().type("Pressed twice{ctrl}{enter}{enter}");
    cy.get("[role=dialog]").should("contain", "disk full");
    cy.get("@create.all").should("have.length", 1);
    cy.then(() => (failing = false));
    content(CLIP).type("{ctrl}{enter}{enter}");
    cy.get("[role=dialog]").should("not.exist");
    cy.get(".cm-content").should("contain", "Pressed twice");
    cy.get("@create.all").should("have.length", 2);
  });

  it("names a pasted picture after the chosen Source", () => {
    openClipping();
    pickSource("Keep Enduring with Joy");
    content(CLIP).click();
    pastePicture(`${CLIP} .cm-content`);
    cy.get(`${CLIP} [data-testid=picture][data-state=shown]`).should("exist");
    content(CLIP).invoke("text").should("contain", "Attachments/keep enduring with joy a35094.png");
    cy.task<boolean>("file:exists", vaultFile("Attachments/keep enduring with joy a35094.png")).should("eq", true);
  });

  it("navigates nowhere when a link or Passage is clicked", () => {
    openClipping();
    content(CLIP).type("See [[Paul]] and Jas 1:2-4");
    cy.get(`${CLIP} .cm-wikilink`).contains("Paul").click();
    cy.get(`${CLIP} .cm-wikilink`).contains("Paul").click({ ctrlKey: true });
    cy.get(`${CLIP} .cm-passage`).contains("Jas 1:2-4").click({ ctrlKey: true });
    cy.get("[role=dialog]").should("exist");
    content(CLIP).should("contain", "Jas 1:2-4");
    cy.get("h1").should("contain", "Home");
    cy.get("[data-testid=panes]").should("not.have.attr", "data-count", "2");
  });

  it("starts 6 lines tall", () => {
    openClipping();
    content(CLIP).type("x");
    cy.get(`${CLIP} .cm-line`)
      .first()
      .invoke("outerHeight")
      .then((lh) => {
        cy.get(`${CLIP} .cm-scroller`).invoke("outerHeight").should("be.closeTo", 6 * (lh as number) + 16, 4);
      });
  });
});

// A Board's text bubbles are the editor too (spec #207, #226): rendered and
// locked at rest, a link or Passage opening on click, edited in place after a
// double-click with the editor's help, the Board's keys standing aside.
describe("Writing boxes: a Board's bubbles", () => {
  const TRIALS = "a1b2c3d4e5f60002";
  const WHO_RAN = "a1b2c3d4e5f60006";
  const RICH = "Who ran before us — **[[Paul]]**, and Heb 12:1-3.\n![[insight on the scriptures.png|80]]";
  /** The bubble that holds `text` (at rest or being edited). */
  const bubble = (text: string) => cy.contains("[data-testid=board-bubble]", text);
  const editingBox = "[data-testid=board-bubble][data-editing]";
  type Saved = { nodes: { id: string; text?: string }[] };
  const saved = (check: (b: Saved) => void) => {
    cy.wait(700); // the Board save is debounced
    cy.docByTitle("Talk on endurance").then((d) => {
      cy.bridge<Saved>("get_board", { id: d.id }).should(check);
    });
  };
  const openBoard = () => {
    cy.openDoc("Talk on endurance");
    cy.get("[data-sidebar=trigger]").first().click();
    cy.get("[data-testid=tab-board]").click();
    cy.get("[data-testid=board-canvas]").should("exist");
  };

  // The demo Board as shipped, one bubble given a link, bold and a Picture.
  beforeEach(() => {
    cy.readFile("examples/demo-vault/Compositions/talk on endurance.canvas").then((raw) => {
      const board = typeof raw === "string" ? JSON.parse(raw) : raw;
      board.nodes = board.nodes.map((n: { id: string }) => (n.id === WHO_RAN ? { ...n, text: RICH } : n));
      cy.docByTitle("Talk on endurance").then((d) => cy.bridge("save_board", { id: d.id, board }));
    });
    cy.openApp();
    openBoard();
  });

  it("renders its markdown at rest and opens a link on click", () => {
    bubble("Who ran").within(() => {
      cy.get(".cm-content").should("have.attr", "contenteditable", "false");
      // Rendered: the markup hidden, the link and Passage decorated, the Picture drawn.
      cy.get(".cm-content").should("not.contain", "**").and("not.contain", "[[");
      cy.get(".cm-wikilink").should("contain", "Paul");
      cy.get(".cm-passage").should("contain", "Heb 12:1-3");
      cy.get("[data-testid=picture][data-state=shown]").should("exist");
    });
    // A Passage shows its card, as on a Writing page.
    bubble("Who ran").find(".cm-passage").click();
    cy.get("[data-testid=hover-card]").should("be.visible");
    cy.get("body").type("{esc}");
    bubble("Who ran").find(".cm-wikilink").contains("Paul").click();
    cy.get("[data-testid=hub-header]").should("exist");
  });

  it("edits on double-click with autocomplete and Passages, the Board's keys inert, and saves on Escape", () => {
    bubble("Trials feel like").dblclick();
    cy.get(editingBox).should("have.length", 1).and("contain", "Trials feel like");
    cy.get(`${editingBox} .cm-content`).should("have.attr", "contenteditable", "true");
    cy.get(`${editingBox} .cm-content`).type("{ctrl}{end}").type(" See [[Geth", { delay: 150 });
    cy.get(".cm-tooltip-autocomplete").should("be.visible").and("contain", "Gethsemane");
    cy.get(`${editingBox} .cm-content`).type("{enter}");
    cy.get(`${editingBox} .cm-wikilink`).should("contain", "Gethsemane");
    cy.get(`${editingBox} .cm-content`).type("{end} and Jas 1:2-4");
    cy.get(`${editingBox} .cm-passage`).should("contain", "Jas 1:2-4").trigger("mouseover");
    cy.get("[data-testid=hover-card]").should("be.visible");
    // Delete and select-all are the editor's: the selected node stays, and
    // the Board's selection stays one node.
    cy.get(`${editingBox} .cm-content`).type("{del}{ctrl}a{rightarrow}");
    cy.get(`[data-node-id=${TRIALS}]`).should("exist");
    cy.get("[data-testid=board-selection]").should("have.attr", "data-count", "1");
    cy.get(`${editingBox} .cm-content`).type("{esc}");
    cy.get(editingBox).should("not.exist");
    bubble("Trials feel like").find(".cm-content").should("have.attr", "contenteditable", "false");
    saved((b) => {
      const n = b.nodes.find((x) => x.id === TRIALS);
      expect(n, "the bubble kept").to.exist;
      expect(n!.text).to.contain("Gethsemane").and.contain("Jas 1:2-4");
      expect(b.nodes).to.have.length(8);
    });
    // And it survives a reload.
    cy.openApp();
    openBoard();
    bubble("Trials feel like").find(".cm-wikilink").should("contain", "Gethsemane");
  });

  it("closes on an Escape right after typing, and only the popup when one is open", () => {
    // Right after a letter the autocomplete is still looking, with nothing shown.
    bubble("Trials feel like").dblclick();
    cy.get(`${editingBox} .cm-content`).type(" in haste{esc}", { delay: 0 });
    cy.get(editingBox).should("not.exist");
    cy.get("[data-testid=board-root]").should("have.focus");
    saved((b) => expect(b.nodes.find((x) => x.id === TRIALS)!.text).to.contain("in haste"));
    // An open popup has Escape first, even while a letter refreshes it.
    bubble("Trials feel like").dblclick();
    cy.get(`${editingBox} .cm-content`).type(" [[Get", { delay: 150 });
    cy.get(".cm-tooltip-autocomplete").should("be.visible");
    cy.get(`${editingBox} .cm-content`).type("h{esc}", { delay: 0 });
    cy.get(".cm-tooltip-autocomplete").should("not.exist");
    cy.get(editingBox).should("have.length", 1);
    cy.get(`${editingBox} .cm-content`).type("{esc}");
    cy.get(editingBox).should("not.exist");
  });

  it("runs editor Commands in the bubble and saves on a click elsewhere", () => {
    bubble("Trials feel like").dblclick();
    cy.get(`${editingBox} .cm-content`).type("{ctrl}{end}").type("{enter}bold me").type("{shift}{home}").type("{ctrl}b");
    cy.get("[data-testid=board-canvas]").click("bottom");
    cy.get(editingBox).should("not.exist");
    saved((b) => {
      expect(b.nodes.find((x) => x.id === TRIALS)!.text).to.contain("**bold me**");
    });
  });

  it("opens a selected bubble with Enter or F2, the caret after its text, a named text box only while edited", () => {
    // At rest a bubble is its text, not a text box.
    bubble("Trials feel like")
      .find(".cm-content")
      .should("have.attr", "role", "document")
      .and("not.have.attr", "aria-label");
    bubble("Trials feel like").click();
    cy.get("[data-testid=board-selection]").should("have.attr", "data-count", "1");
    cy.get("[data-testid=board-root]").should("have.focus");
    cy.focused().type("{enter}");
    cy.get(editingBox).should("have.length", 1).and("contain", "Trials feel like");
    cy.get(`${editingBox} .cm-content`)
      .should("have.focus")
      .and("have.attr", "role", "textbox")
      .and("have.attr", "aria-label")
      .and("not.be.empty");
    // Enter opened it and typed nothing: the text is as it was.
    cy.get(`${editingBox} .cm-line`).should("have.length", 2);
    cy.focused().type(" by keyboard");
    cy.focused().type("{esc}");
    cy.get(editingBox).should("not.exist");
    cy.get("[data-testid=board-root]").should("have.focus");
    saved((b) => {
      expect(b.nodes.find((x) => x.id === TRIALS)!.text).to.match(/ by keyboard$/);
    });
    // F2 the same way, on the bubble still selected.
    cy.get("[data-testid=board-root]").trigger("keydown", { key: "F2" });
    cy.get(editingBox).should("have.length", 1).and("contain", "by keyboard");
    cy.get(`${editingBox} .cm-content`).should("have.focus").type("{esc}");
    cy.get(editingBox).should("not.exist");
    cy.get("[data-testid=board-selection]").should("have.attr", "data-count", "1");
    // Enter on a toolbar button presses it, the bubble still selected: the
    // keydown, then the click a browser makes of it. A new note opens, not
    // the selected bubble.
    cy.get("[data-testid=board-add-note]").focus().trigger("keydown", { key: "Enter" });
    cy.get(editingBox).should("not.exist");
    cy.get("[data-testid=board-add-note]").should("have.focus").click();
    // The button's tooltip takes an Escape for itself until it has faded out.
    cy.get("[data-slot=tooltip-content]").should("not.exist");
    cy.get(editingBox).should("have.length", 1).and("not.contain", "Trials feel like");
    cy.get(`${editingBox} .cm-content`).should("have.focus").type("{esc}");
    cy.get(editingBox).should("not.exist");
    // A file card selected: Enter opens no editor.
    cy.contains("[data-testid=board-canvas] div", "Endurance is not merely putting up").click();
    cy.get("[data-testid=board-selection]").should("have.attr", "data-count", "1");
    cy.get("[data-testid=board-root]").should("have.focus");
    cy.focused().type("{enter}");
    cy.get(editingBox).should("not.exist");
    cy.get("[data-testid=board-canvas] .cm-content[contenteditable=true]").should("not.exist");
    cy.get("[data-testid=board-root]").should("have.focus");
  });

  // PLAN §17.14: the Board reloads from disk while a bubble is open (Obsidian,
  // a sync). The bubble keeps what is being typed; closing saves it over the
  // outside text, and a bubble closed as it opened saves nothing, so the
  // outside text stays. The watcher's event does not reach a plain browser,
  // so the test plays it (`__devEmit`, src/lib/devbridge.ts) once the engine
  // has folded the file in.
  describe("edited outside the app while a bubble is open", () => {
    const CLOSE = "a1b2c3d4e5f60007";
    const OUTSIDE = "Changed outside the app.";
    const MARK = "Also changed outside.";
    const editOutside = () =>
      cy.docByTitle("Talk on endurance").then((talk) => {
        const file = vaultFile(talk.path.replace(/\.md$/, ".canvas"));
        cy.task<string>("file:read", file).then((text) => {
          const board = JSON.parse(text);
          board.nodes = board.nodes.map((n: { id: string }) =>
            n.id === TRIALS ? { ...n, text: OUTSIDE } : n.id === CLOSE ? { ...n, text: MARK } : n,
          );
          cy.task("file:write", { path: file, text: JSON.stringify(board, null, 2) });
        });
        until(
          "the watcher to fold the canvas",
          () => cy.bridge<Saved>("get_board", { id: talk.id }),
          (b) => b.nodes.find((n) => n.id === CLOSE)?.text === MARK,
        );
        cy.window().then((win) =>
          (win as unknown as { __devEmit: (e: string, p: unknown) => void }).__devEmit("vault:changed", {
            changed: [],
            removed: [],
            boards: [talk.id],
          }),
        );
        // The Board reloaded: the other bubble shows the outside text.
        bubble(MARK).should("exist");
      });

    it("saves what was typed over the outside text", () => {
      bubble("Trials feel like").dblclick();
      cy.get(`${editingBox} .cm-content`).type("{ctrl}{end}").type(" typed in the app", { delay: 50 });
      editOutside();
      // Still being typed, as typed.
      cy.get(editingBox).should("contain", "typed in the app").and("not.contain", OUTSIDE);
      cy.get(`${editingBox} .cm-content`).type("{esc}");
      cy.get(editingBox).should("not.exist");
      bubble("typed in the app").should("contain", "Trials feel like");
      cy.get("[data-testid=board-canvas]").should("not.contain", OUTSIDE);
      saved((b) => {
        const text = b.nodes.find((x) => x.id === TRIALS)!.text;
        expect(text).to.contain("Trials feel like").and.match(/ typed in the app$/);
        expect(b.nodes.find((x) => x.id === CLOSE)!.text).to.equal(MARK);
      });
    });

    it("keeps the outside text when the bubble closes unchanged", () => {
      bubble("Trials feel like").dblclick();
      cy.get(`${editingBox} .cm-content`).should("have.focus");
      editOutside();
      cy.get(`${editingBox} .cm-content`).type("{esc}");
      cy.get(editingBox).should("not.exist");
      bubble(OUTSIDE).should("exist");
      cy.get("[data-testid=board-canvas]").should("not.contain", "Trials feel like");
      saved((b) => {
        expect(b.nodes.find((x) => x.id === TRIALS)!.text).to.equal(OUTSIDE);
      });
    });
  });

  it("keeps what was typed when a palette Command leaves the Board with the bubble open", () => {
    bubble("Trials feel like").dblclick();
    cy.get(`${editingBox} .cm-content`).type("{ctrl}{end}").type(" kept on leaving", { delay: 50 });
    // The palette keeps the bubble open, so a Command picked there reaches
    // it; this one switches to the talk, taking the Board off screen.
    cy.palette(">Talk");
    cy.get(editingBox).should("exist");
    cy.get("[data-testid=palette] [cmdk-item][data-value='doc.board']").click();
    cy.get("[data-testid=palette]").should("not.exist");
    cy.get("[data-testid=board-canvas]").should("not.exist");
    saved((b) => {
      expect(b.nodes.find((x) => x.id === TRIALS)!.text).to.contain("kept on leaving");
    });
  });

  it("moves when dragged by its link, and opens nothing", () => {
    const opts = { pointerId: 1, isPrimary: true, button: 0, force: true };
    const node = () => cy.get(`[data-node-id=${WHO_RAN}]`).first();
    const link = () => bubble("Who ran").find(".cm-wikilink").contains("Paul");
    node().then(($n) => {
      const before = $n[0].getBoundingClientRect();
      link().then(($a) => {
        const r = $a[0].getBoundingClientRect();
        const x = r.left + r.width / 2;
        const y = r.top + r.height / 2;
        cy.wrap($a).trigger("pointerdown", { ...opts, clientX: x, clientY: y });
        cy.get("[data-testid=board-canvas]")
          .trigger("pointermove", { ...opts, clientX: x + 80, clientY: y + 60 })
          .trigger("pointerup", { ...opts, clientX: x + 80, clientY: y + 60 });
        // The click the browser ends a drag with lands on the link: not a
        // click on it. Only the click, as a press would start a new gesture.
        link().trigger("click", { force: true });
      });
      cy.get("[data-testid=hover-card]").should("not.exist");
      cy.get("[data-testid=hub-header]").should("not.exist");
      cy.get("[data-testid=board-canvas]").should("exist");
      node().should(($after) => {
        const r = $after[0].getBoundingClientRect();
        expect(Math.round(r.left), "the bubble moved").to.not.equal(Math.round(before.left));
      });
    });
    // A click that did not travel still opens it.
    link().click();
    cy.get("[data-testid=hub-header]").should("exist");
  });

  it("renders and opens on a Board opened for reading, and edits nothing", () => {
    cy.get("[data-testid=board-mode]").click();
    bubble("Trials feel like").dblclick();
    cy.get(editingBox).should("not.exist");
    bubble("Trials feel like").find(".cm-content").should("have.attr", "contenteditable", "false");
    bubble("Who ran").find(".cm-wikilink").contains("Paul").click();
    cy.get("[data-testid=hub-header]").should("exist");
  });

  it("renders in the Delivery view, opens a link over it, and Escape closes the card before the view", () => {
    cy.get("[data-testid=deliver]").click();
    cy.get("[data-testid=delivery]").should("be.visible");
    cy.get("[data-testid=delivery-face-board]").should("have.attr", "aria-selected", "true");
    /** The Delivery view's own bubble, not the Board's on the page behind it. */
    const delivered = (text: string) =>
      cy.get("[data-testid=delivery]").contains("[data-testid=board-bubble]", text);
    delivered("Who ran").within(() => {
      cy.get(".cm-content").should("have.attr", "contenteditable", "false");
      cy.get(".cm-content").should("not.contain", "**").and("not.contain", "[[");
      cy.get("[data-testid=picture][data-state=shown]").should("exist");
    });
    // Not editable there.
    delivered("Trials feel like").dblclick();
    cy.get(editingBox).should("not.exist");
    // A link opens in the view's one card, and nothing navigates.
    delivered("Who ran").find(".cm-wikilink").contains("Paul").click();
    cy.get("[data-testid=hover-card]").should("have.length", 1).and("be.visible").and("contain", "Paul");
    cy.get("[data-testid=delivery]").should("be.visible");
    cy.get("[data-testid=hub-header]").should("not.exist");
    // Escape closes the card first; the view stays, on the same face.
    cy.get("body").type("{esc}");
    cy.get("[data-testid=hover-card]").should("not.exist");
    cy.get("[data-testid=delivery]").should("be.visible");
    cy.get("[data-testid=delivery-face-board]").should("have.attr", "aria-selected", "true");
    delivered("Who ran").should("be.visible");
    // A Passage the same way; then Escape leaves the view.
    delivered("Who ran").find(".cm-passage").click();
    cy.get("[data-testid=hover-card]").should("have.length", 1).and("be.visible");
    cy.get("body").type("{esc}");
    cy.get("[data-testid=hover-card]").should("not.exist");
    cy.get("[data-testid=delivery]").should("be.visible");
    cy.get("body").type("{esc}");
    cy.get("[data-testid=delivery]").should("not.exist");
  });
});
