// Walks the Artifacts Tutorial (docs/tutorials/artifacts.en.md) step by step,
// doing what each step says, so a change to an Artifact's page that outdates
// the Tutorial fails here (PLAN §25.13, §61), as does a change to its sidebar
// groups, its Timeline section (#669) or its Carries (#688). Making an Artifact is making a
// page, not a new main user task, so the walk is a component spec.
import { vaultFile } from "../../support/vault";

const fact = (name: string, part = "") => `[data-testid=hub-artifact-${name}${part ? `-${part}` : ""}]`;
const kind = "[data-testid=hub-artifact-kind]";
const FACTS = ["made", "made_at", "found", "found_at", "kept_at", "holds", "url"] as const;
const PICTURE = "https://pictures.example/nash-papyrus.svg";
/** What the engine answers for it: the picture as a data URL. */
const PICTURE_DATA = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="300"><rect width="900" height="300" fill="#c9b48a"/></svg>',
)}`;
const artifacts = "[data-testid=tl-section][data-kind=artifact]";
const artifactsTitle = `${artifacts} [data-testid=tl-section-title]`;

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

describe("Tutorial: Artifacts", () => {
  beforeEach(() => {
    cy.viewport(1280, 800);
    cy.openApp();
  });
  // The kinds and the folded sections are Device settings, which outlive a test.
  afterEach(() => cy.resetTimelineFilters());

  it("can be followed to the end", () => {
    const opened: string[] = [];
    cy.answer("plugin:opener|open_url", (args) => {
      opened.push(String(args.url));
      return null;
    });
    cy.runCommand("Tutorial: Artifacts");
    cy.get("[data-testid=tutorial-body]").should("have.attr", "data-id", "artifacts");

    // 1. New Artifact: its page, with no kind and every fact offering Add.
    cy.tutorialStep(0);
    cy.tutorialCommand("create.artifact");
    cy.get("[data-testid=new-doc-title]").type("Nash Papyrus");
    cy.get("[data-testid=submit-doc]").should("contain", "Create").click();
    cy.hubTitle("Nash Papyrus");
    cy.get("[data-testid=hub-header] [data-testid=hub-type-line]").should("have.text", "Artifact");
    cy.get(kind).should("contain", "No kind");
    for (const name of FACTS) cy.get(fact(name, "add")).should("be.visible");
    cy.tutorialNext();

    // 2. Its kind: Manuscript, one of five and none.
    cy.tutorialStep(1);
    cy.get(kind).click();
    for (const k of ["manuscript", "inscription", "seal", "coin", "object", "none"])
      cy.get(`[data-testid=artifact-kind-${k}]`).should("exist");
    cy.get("[data-testid=artifact-kind-manuscript]").click();
    cy.get(kind).should("contain", "Manuscript");
    writtenMatches("Nash Papyrus", /^kind: manuscript$/m);
    cy.tutorialNext();

    // 3. Made, read as a Date; Found at, a Place; Found and Kept at as typed.
    cy.tutorialStep(2);
    cy.get(fact("made", "add")).click();
    cy.get(fact("made", "input")).type("c. 150 BCE");
    cy.get("[data-testid=date-picker-made-open]").should("be.visible");
    cy.get("[data-testid=date-preview-made]").should("have.attr", "data-ok", "true");
    cy.get(fact("made", "input")).type("{enter}");
    cy.get(fact("made", "value")).should("have.text", "c. 150 BCE");
    cy.get(fact("found_at", "add")).should("contain", "Add Place").click();
    cy.get("[data-testid=tie-picker-input]").type("Egypt");
    cy.get(`${fact("found_at", "picker")} [data-testid=picker-option]`).contains("Egypt").click();
    cy.get(fact("found_at", "row")).should("contain", "Egypt");
    cy.get(fact("made_at", "add")).should("contain", "Add Place");
    cy.get(fact("found", "add")).click();
    cy.get(fact("found", "input")).type("1902{enter}");
    cy.get(fact("found", "value")).should("have.text", "1902");
    cy.get(fact("kept_at", "add")).click();
    cy.get(fact("kept_at", "input")).type("Cambridge University Library{enter}");
    cy.get(fact("kept_at", "value")).should("have.text", "Cambridge University Library");
    writtenMatches("Nash Papyrus", /^kept_at: ["']?Cambridge University Library["']?$/m);
    // Emptied, a fact offers Add again; Escape leaves it as it was.
    cy.get(fact("found", "edit")).click();
    cy.get(fact("found", "input")).clear().type("{enter}");
    cy.get(fact("found", "add")).should("be.visible").click();
    cy.get(fact("found", "input")).type("1902{enter}");
    cy.get(fact("found", "edit")).click();
    cy.get(fact("found", "input")).clear().type("1903{esc}");
    cy.get(fact("found", "value")).should("have.text", "1902");
    cy.tutorialNext();

    // 4. Holds: Passages as links, the rest as typed and marked not read; a
    // Passage opens its first verse, and Back comes back.
    cy.tutorialStep(3);
    cy.get(fact("holds", "add")).click();
    cy.get(fact("holds", "input")).type("Exodus 20:2-17\nDeuteronomy 6:4, 5\na blessing");
    cy.get(fact("holds", "done")).click();
    cy.get(fact("holds", "item")).should("have.length", 3);
    cy.get(`${fact("holds", "item")}[data-read=false]`)
      .should("contain", "a blessing")
      .find(fact("holds", "unread"))
      .should("have.text", "Not read as a Passage");
    cy.get(fact("holds", "passage")).first().should("have.text", "Exodus 20:2-17").click();
    cy.hubTitle("Exodus 20:2");
    cy.tutorialCommand("nav.back");
    cy.hubTitle("Nash Papyrus");
    cy.tutorialNext();

    // 5. The web address, and the button that opens it.
    cy.tutorialStep(4);
    cy.get(fact("url", "add")).click();
    cy.get(fact("url", "input")).type("https://example.org/nash-papyrus{enter}");
    cy.get(fact("url", "value")).should("have.text", "https://example.org/nash-papyrus");
    cy.get(fact("url", "open")).click();
    cy.wrap(opened).should("deep.equal", ["https://example.org/nash-papyrus"]);
    cy.tutorialNext();

    // 6. Its picture, from a web address: large across the top, full screen
    // on a click, Escape back to the page; Save a copy keeps it in the Vault.
    cy.tutorialStep(5);
    cy.answer("load_web_picture", (args) => {
      expect(args.url).to.eq(PICTURE);
      return PICTURE_DATA;
    });
    cy.get("[data-testid=hub-artifact-picture]").should("not.exist");
    cy.get("[data-testid=hub-artifact-picture-add]").click();
    cy.get("[data-testid=hub-artifact-picture-device]").should("be.visible");
    cy.get("[data-testid=hub-artifact-picture-url]").type(`${PICTURE}{enter}`);
    cy.get("[data-testid=hub-artifact-picture-image]").should("be.visible").and("have.attr", "src", PICTURE_DATA);
    writtenMatches("Nash Papyrus", /^cover: ["']?https:\/\/pictures\.example\/nash-papyrus\.svg["']?$/m);
    cy.get("[data-testid=hub-artifact-picture-save-copy]").should("be.visible");
    cy.get("[data-testid=hub-artifact-picture-open]").click();
    cy.get("[data-testid=hub-artifact-picture-fullscreen]").should("be.visible");
    cy.press(Cypress.Keyboard.Keys.ESC);
    cy.get("[data-testid=hub-artifact-picture-fullscreen]").should("not.exist");
    cy.get("[data-testid=hub-artifact-picture-open]").should("have.focus");
    cy.tutorialNext();

    // 7. The sidebar's groups by kind, the open one's unfolded; the
    // Timeline, opening on the Bible's years, with its Artifacts section last:
    // Made drawn, Found never; folded to its count, hidden under Kinds.
    cy.tutorialStep(6);
    cy.get("[data-testid=group-artifact]").should("contain", "Artifacts").click();
    cy.get("[data-testid=group-artifact]").should("have.attr", "data-state", "open");
    // The demo Vault's Artifacts all have a kind, so there is no Without a kind.
    cy.get("[data-testid=artifact-kind-group]").then(($f) => {
      expect([...$f].map((el) => el.dataset.kind)).to.deep.equal(["manuscript", "inscription", "seal"]);
    });
    cy.get("[data-testid=artifact-kind-group][data-kind=manuscript]")
      .should("contain", "Manuscripts")
      .and("have.attr", "aria-expanded", "true")
      .parent()
      .find("[data-testid=doc-item]")
      .should("contain", "Nash Papyrus");
    cy.tutorialCommand("nav.timeline");
    cy.get(artifacts).should("exist");
    cy.get("[data-testid=tl-section]").last().should("have.attr", "data-kind", "artifact");
    cy.get("[data-testid=tl-section]").then(($s) => {
      const kinds = [...$s].map((el) => el.getAttribute("data-kind"));
      expect(kinds.at(-2)).to.equal("translation");
    });
    // It opens on the Bible's years: short of the last Date, the Vulgate's.
    cy.get("[data-testid=tl-strip]").then(($strip) =>
      cy.get("[data-testid=timeline] > svg").should(($p) => {
        expect(Number($p.attr("data-to"))).to.be.lessThan(Number($strip.attr("data-to")));
      }),
    );
    cy.docByTitle("Nash Papyrus").then((nash) => {
      const row = `${artifacts} [data-testid=tl-subject][data-subject=${nash.id}]`;
      cy.get(`${row} [data-testid=tl-mark][data-mark$=":made"]`).should("exist");
      cy.get(`${row} [data-testid=tl-mark][data-mark$=":found"]`).should("not.exist");
    });
    cy.get(artifactsTitle).should("have.attr", "aria-expanded", "true").click();
    cy.get(artifactsTitle).should("have.text", "Artifacts · 6").and("have.attr", "aria-expanded", "false");
    cy.get(artifactsTitle).click();
    cy.get(artifactsTitle).should("have.attr", "aria-expanded", "true");
    cy.get("[data-testid=tl-kinds]").click();
    cy.get("[data-testid=tl-filter-kinds] [data-value=artifact]").should("contain", "Artifacts").click();
    cy.closePopover();
    cy.get(artifacts).should("not.exist");
    cy.get("[data-testid=tl-kinds]").click();
    cy.get("[data-testid=tl-filter-kinds] [data-value=artifact]").click();
    cy.closePopover();
    cy.get(artifacts).should("exist");
    cy.tutorialNext();

    // 8. Carries: Back to Nash Papyrus, the Masoretic Text added, the focus
    // on it; its page lists Nash Papyrus, and not again among its backlinks.
    cy.tutorialStep(7);
    cy.tutorialCommand("nav.back");
    cy.hubTitle("Nash Papyrus");
    cy.get(fact("carries", "row")).should("not.exist");
    cy.get(fact("carries", "add")).should("contain", "Add Translation").click();
    cy.get("[data-testid=carries-picker-input]").type("Masoretic");
    cy.get(`${fact("carries", "picker")} [data-testid=picker-option]`).contains("Masoretic Text").click();
    cy.get(fact("carries", "row")).should("have.length", 1).and("contain", "Masoretic Text");
    cy.get(`${fact("carries", "row")} [data-focus-entry="[[Masoretic Text]]"]`).first().should("have.focus");
    writtenMatches("Nash Papyrus", /^carries:[\s\S]*\[\[Masoretic Text\]\]/m);
    cy.get(fact("carries", "row")).contains("Masoretic Text").click();
    cy.hubTitle("Masoretic Text");
    cy.get("[data-testid=translation-carried-by-row]").should("have.length", 1).and("contain", "Nash Papyrus");
    cy.get("[data-testid=backlinks]").should("not.contain", "Nash Papyrus");
    cy.tutorialNext();

    // 9. Do it once: another Artifact, its kind, what it holds and a line in About.
    cy.tutorialStep(8);
    cy.tutorialCommand("create.artifact");
    cy.get("[data-testid=new-doc-title]").type("Silver Scrolls");
    cy.get("[data-testid=submit-doc]").click();
    cy.hubTitle("Silver Scrolls");
    cy.get(kind).click();
    cy.get("[data-testid=artifact-kind-object]").click();
    cy.get(fact("holds", "add")).click();
    cy.get(fact("holds", "input")).type("Numbers 6:24-26");
    cy.get(fact("holds", "done")).click();
    cy.get(`${fact("holds", "item")}[data-read=true]`).should("have.length", 1);
    writtenMatches("Silver Scrolls", /^holds:\n {0,2}- ["']?Numbers 6:24-26["']?$/m);
    cy.get("[data-testid=hub-about-empty]").click();
    cy.get("[data-testid=hub-about] .cm-content").should("be.visible").type("Found at Ketef Hinnom, Nu 6:24.");
    cy.get("[data-testid=hub-about] .cm-passage").should("contain", "Nu 6:24");
    cy.docByTitle("Silver Scrolls").its("path").should("match", /^Artifacts\//);
    cy.tutorialDone();
  });
});
