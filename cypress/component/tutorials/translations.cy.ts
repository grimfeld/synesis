// Walks the Translations Tutorial (docs/tutorials/translations.en.md) step by
// step, from the demo vault's Vulgate, so a change to a Translation's page,
// its sidebar group or its Timeline section that outdates the Tutorial fails
// here (PLAN §25.13, §60, specs #685, #687).
import { writtenMatches } from "../../support/vault";

type Doc = { id: string; path: string; title: string };

const typeLine = "[data-testid=hub-header] [data-testid=hub-type-line]";
const underTitle = "[data-testid=hub-translation-line]";
const language = "[data-testid=hub-translation-language-input]";
const mark = "[data-testid=hub-translation-original]";
const section = "[data-testid=tl-section][data-kind=translation]";
const sectionTitle = `${section} [data-testid=tl-section-title]`;
const madeFrom = "[data-testid=descent-made-from]";
const madeFromRow = `${madeFrom} [data-testid=descent-made-from-row]`;
const madeFromAdd = `${madeFrom} [data-testid=descent-made-from-add]`;
const madeFromRemove = `${madeFrom} [data-testid=descent-made-from-remove]`;
const fromItRow = "[data-testid=descent-made-from-it] [data-testid=descent-made-from-it-row]";
const translators = "[data-testid=hub-translators]";
const translatorRow = `${translators} [data-testid=hub-translators-row]`;
const translatorRemove = `${translators} [data-testid=hub-translators-remove]`;
const translatorAdd = `${translators} [data-testid=hub-translators-add]`;
// The other kinds folded, so the Translations' rows are in sight.
const OTHERS = ["character", "place", "journey", "concept"];

/** Every Subject the Translations section holds, drawn or off screen. */
const held = () =>
  cy.get(`${section} [data-testid=tl-row]`).then(($rows) => [...$rows].flatMap((r) => r.getAttribute("data-subjects")!.split(" ")));

describe("Tutorial: Translations", () => {
  beforeEach(() => {
    cy.viewport(1400, 900);
    cy.bridge("set_timeline_folded_sections", { kinds: OTHERS });
    cy.openApp();
  });
  // The folded sections and the kinds are Device settings, which outlive a test.
  afterEach(() => {
    cy.bridge("set_timeline_folded_sections", { kinds: [] });
    cy.resetTimelineFilters();
  });

  it("can be followed to the end", () => {
    // The demo vault's Vulgate lists the Tutorial first.
    cy.openDoc("Vulgate");
    cy.hubTitle("Vulgate");
    cy.get(underTitle).should("contain", "382 CE – c. 405 CE").and("contain", "Latin");
    cy.openTutorial("translations");

    // 1. New Translation: a page saying Translation, with nothing under its title.
    cy.tutorialStep(0);
    cy.tutorialCommand("create.translation");
    cy.get("[data-testid=new-doc-title]").type("Peshitta");
    cy.get("[data-testid=submit-doc]").click();
    cy.hubTitle("Peshitta");
    cy.get(typeLine).should("have.text", "Translation");
    cy.get(underTitle).should("not.exist");
    cy.get(language).should("have.value", "");
    cy.get(mark).should("not.be.checked");
    cy.docByTitle<Doc & { type: string }>("Peshitta").then((d) => {
      expect(d.type).to.eq("translation");
      expect(d.path).to.match(/^Translations\//);
    });
    cy.tutorialNext();

    // 2. Its Language in the user's words, and Dates with an era, one a century.
    cy.tutorialStep(1);
    cy.get(language).type("Syriac{enter}");
    cy.get(`${underTitle} [data-testid=hub-translation-language]`).should("have.text", "Syriac");
    writtenMatches("Peshitta", /^language: Syriac$/m);
    cy.get("[data-testid=date-input-start]").type("5th century CE");
    cy.focused().blur();
    cy.get("[data-testid=date-start]").should("have.attr", "data-valid", "true");
    cy.get("[data-testid=date-input-end]").type("c. 616 CE");
    cy.focused().blur();
    cy.get("[data-testid=date-end]").should("have.attr", "data-valid", "true");
    cy.get(underTitle).should("contain", "5th century CE").and("contain", "c. 616 CE").and("contain", "Syriac");
    writtenMatches("Peshitta", /^start: "?5th century CE"?$/m);
    cy.tutorialNext();

    // 3. The original-language mark changes what the page says, and back.
    cy.tutorialStep(2);
    cy.get(mark).click();
    cy.get(mark).should("be.checked").and("have.focus");
    cy.get(typeLine).should("have.text", "Original-language text");
    writtenMatches("Peshitta", /^original_text: true$/m);
    cy.get(mark).click();
    cy.get(mark).should("not.be.checked");
    cy.get(typeLine).should("have.text", "Translation");
    writtenMatches("Peshitta", /^original_text: false$/m);
    cy.tutorialNext();

    // 4. Translators: a Person picked or created, words kept as text, the ×
    // removes one, and the Person's page lists the Translation.
    cy.tutorialStep(3);
    cy.get(translatorRow).should("not.exist");
    cy.get(translatorAdd).click();
    cy.get("[data-testid=tie-picker-input]").should("have.focus").type("Rabbula of Edessa");
    cy.get("[data-testid=picker-create]").click();
    cy.get(translatorRow).should("have.length", 1).and("contain", "Rabbula of Edessa");
    cy.get(translatorRow).find("button").first().should("have.focus");
    cy.get(translatorAdd).click();
    cy.get("[data-testid=tie-picker-input]").type("Unknown Syriac translators");
    cy.get("[data-testid=picker-extra][data-kind=text]").click();
    cy.get(translatorRow).should("have.length", 2).eq(1).should("have.attr", "data-text");
    cy.get(translatorRemove).eq(1).should("have.focus");
    cy.get(translatorAdd).click();
    cy.get("[data-testid=tie-picker-input]").type("A mistake");
    cy.get("[data-testid=picker-extra][data-kind=text]").click();
    cy.get(translatorRow).should("have.length", 3);
    cy.get(translatorRemove).eq(2).click();
    cy.get(translatorRow).should("have.length", 2);
    cy.get(translatorAdd).should("have.focus");
    writtenMatches("Peshitta", /^translators:[\s\S]*\[\[Rabbula of Edessa\]\][\s\S]*Unknown Syriac translators/m);
    cy.get(translatorRow).eq(0).find("button").first().click();
    cy.hubTitle("Rabbula of Edessa");
    cy.get("[data-testid=hub-translations] [data-testid=hub-translations-row]").should("have.length", 1).and("contain", "Peshitta").click();
    cy.hubTitle("Peshitta");
    cy.tutorialNext();

    // 5. Made from: Add with the picker, the × removes one, and the Translation
    // picked lists it under Translations made from it.
    cy.tutorialStep(4);
    cy.get("[data-testid=descent-made-from-empty]").should("be.visible");
    cy.get(madeFromAdd).click();
    cy.get("[data-testid=descent-picker-input]").should("have.focus").type("Masor");
    cy.get("[data-testid=picker-option]").contains("Masoretic Text").click();
    cy.get(madeFromRow).should("have.length", 1).and("contain", "Masoretic Text");
    cy.get(madeFromAdd).click();
    cy.get("[data-testid=descent-picker-input]").type("Septua");
    cy.get("[data-testid=picker-option]").contains("Septuagint").click();
    cy.get(madeFromRow).should("have.length", 2).eq(1).should("contain", "Septuagint");
    cy.get(madeFromRemove).eq(1).click();
    cy.get(madeFromRow).should("have.length", 1).and("contain", "Masoretic Text");
    cy.get(madeFromAdd).should("have.focus");
    writtenMatches("Peshitta", /^made_from:[\s\S]*\[\[Masoretic Text\]\]/m);
    cy.openDoc("Masoretic Text");
    cy.hubTitle("Masoretic Text");
    // Beside the demo vault's own Septuagint and Vulgate.
    cy.get(fromItRow).should("contain", "Peshitta").and("contain", "Septuagint").and("contain", "Vulgate");
    // From the other side too: Add a Translation made from it.
    cy.get("[data-testid=descent-made-from-it] [data-testid=descent-made-from-it-add]").should("be.visible");
    cy.tutorialNext();

    // 6. The sidebar's group, the Timeline's section below the others, folded
    // and hidden under Kinds, and the Graph's own colour.
    cy.tutorialStep(5);
    cy.get("[data-testid=group-translation]").should("contain", "Translations").and("contain", "4");
    cy.tutorialCommand("nav.timeline");
    cy.get(section).should("exist");
    // Only the Artifacts' section comes after it (spec #669).
    cy.get("[data-testid=tl-section]").then(($s) => {
      const kinds = [...$s].map((s) => s.getAttribute("data-kind"));
      expect(kinds.slice(kinds.indexOf("translation") + 1)).to.deep.equal(["artifact"]);
    });
    // The undated Masoretic Text has no Lane: three dated Translations.
    cy.get(sectionTitle).should("have.attr", "aria-expanded", "true").click();
    cy.get(sectionTitle).should("have.text", "Translations · 3").and("have.attr", "aria-expanded", "false");
    cy.get(sectionTitle).click();
    cy.get(sectionTitle).should("have.attr", "aria-expanded", "true");
    cy.get("[data-testid=tl-kinds]").click();
    cy.get("[data-testid=tl-filter-kinds] [data-value=translation]").should("contain", "Translations").click();
    cy.closePopover();
    cy.get(section).should("not.exist");
    cy.get("[data-testid=tl-kinds]").click();
    cy.get("[data-testid=tl-filter-kinds] [data-value=translation]").click();
    cy.closePopover();
    cy.get(section).should("exist");
    cy.tutorialCommand("nav.graph");
    cy.get("[data-testid=graph-type-translation]").should("contain", "Translations").and("have.attr", "data-state", "on");
    cy.tutorialNext();

    // 7. Try it once: the new Translation, made from the Masoretic Text, is in
    // the Timeline's section, once Fit all shows the years after about 100 CE
    // it opens on (#680).
    cy.tutorialStep(6);
    cy.tutorialCommand("nav.timeline");
    cy.docByTitle<Doc>("Peshitta").then((peshitta) => held().should("not.include", peshitta.id));
    cy.get("[data-testid=tl-fit]").click();
    cy.docByTitle<Doc>("Peshitta").then((peshitta) => {
      cy.docByTitle<Doc>("Vulgate").then((vulgate) => {
        held().should("include.members", [peshitta.id, vulgate.id]);
      });
    });
    cy.tutorialDone();
  });
});
