// Locale layout: French strings are much longer than English ones, so a card or a
// button that cannot shrink pushes its container past the screen and the app clips
// the overflow (Card is overflow-hidden). Every view must stay inside its box in
// every language, at phone width as well as on a desktop window.
//
// The cases of both languages: locales.en.cy.ts and locales.fr.cy.ts each run
// this file in their own, so the two go side by side.
import { expectNoOverflow } from "../support/layout";
import { mapSettled, mapSettledAt, openClusterList, revealPin, withoutWebGL2 } from "../support/map";
import { emptyLand, holdOnMap } from "../support/mapPoint";
import { eventSheet, eventsLane, laneOf, pickSheet, subjects, unseeWheelHint } from "../support/timeline";
import { en } from "../../src/i18n/en";
import { VIEW_KINDS } from "../../src/lib/views";
import { fr } from "../../src/i18n/fr";
import { VAULT } from "../support/engine";
import { dashboardAbout, touchScreen } from "../support/dashboards";

const named = /^locales\.(en|fr)\.cy\.ts$/.exec(Cypress.spec.name)?.[1] as "en" | "fr" | undefined;
if (!named) throw new Error(`no language in the spec's name: ${Cypress.spec.name}`);
/** The one language of the spec running this file. */
const LANGS = [named];

/** `inner` spans the width of `outer`, give or take its padding. */
const fillsWidth = (inner: string, outer: string) =>
  cy.get(outer).then(($o) => {
    const o = $o[0].getBoundingClientRect();
    cy.get(inner).should(($i) => {
      const i = $i[0].getBoundingClientRect();
      expect(i.left, "starts inside").to.be.gte(o.left - 1);
      expect(i.right, "ends inside").to.be.lte(o.right + 1);
      expect(i.width, "takes the width").to.be.greaterThan(o.width * 0.85);
    });
  });

/**
 * Every control in `header` ends inside it. A Pane does not clip its header:
 * a control pushed past its end would slide under the other Pane.
 */
function expectControlsInside(header: HTMLElement, controls = "button, h1") {
  const box = header.getBoundingClientRect();
  for (const el of header.querySelectorAll(controls)) {
    const r = el.getBoundingClientRect();
    if (r.width === 0) continue;
    const name = el.getAttribute("aria-label") ?? el.textContent;
    expect(r.left, `${name} starts inside its header`).to.be.gte(box.left - 1);
    expect(r.right, `${name} inside its header`).to.be.lte(box.right + 1);
  }
}

/**
 * Type `[[Ge` into the capture box's editor and check the autocomplete popup
 * opens on screen (spec #206), then close it and empty the box again.
 */
function expectCompletionOnScreen(box: string) {
  cy.get(`${box} .cm-content`).click().type("[[Ge", { delay: 150 });
  cy.get(".cm-tooltip-autocomplete").should(($p) => {
    const r = $p[0].getBoundingClientRect();
    const win = $p[0].ownerDocument.defaultView!;
    expect(r.width, "popup width").to.be.greaterThan(0);
    expect(r.left, "popup left").to.be.gte(0);
    expect(r.top, "popup top").to.be.gte(0);
    expect(r.right, "popup right").to.be.lte(win.innerWidth);
    expect(r.bottom, "popup bottom").to.be.lte(win.innerHeight);
  });
  // The first Escape closes only the popup, in a dialog too.
  cy.get(`${box} .cm-content`).type("{esc}");
  cy.get(".cm-tooltip-autocomplete").should("not.exist");
  cy.get(`${box} .cm-content`).type("{ctrl}a{backspace}");
}

/**
 * A fresh Character, opened from the sidebar, with its lifespan just added
 * through "Add Date". Made through the engine rather than the palette: a spec
 * should not have to know what the Command is called in each language.
 */
function jaelWithALifespan() {
  cy.bridge("create_document", { docType: "character", title: "Jael", fields: {} });
  cy.openApp();
  cy.get("[data-sidebar=trigger]").first().click();
  cy.get("[data-testid=group-character]").click();
  cy.contains("[data-sidebar=content] a, [data-sidebar=content] button", "Jael").click();
  cy.get("[data-testid=hub-dates] [data-testid=add-date]").click();
  cy.get("[data-testid=add-date-pair]").click();
}

describe("Locale layout", () => {
  for (const lang of LANGS) {
    describe(lang, () => {
      beforeEach(() => {
        cy.bridge("set_language", { lang });
        cy.viewport(390, 844);
        cy.openApp();
      });

      it("keeps Settings inside its cards on a phone", () => {
        cy.get("[data-sidebar=trigger]").first().click();
        cy.get("[data-testid=nav-settings]").click();
        cy.get("[data-testid=settings-sync]").scrollIntoView().should("be.visible");
        expectNoOverflow();
      });

      // A Dashboard's page (spec #614): its title beside Edit, long Tags, its
      // introduction in and out of Edit, and the word that its cards file
      // cannot be read, at 390px and on the narrowest phone, 320px.
      for (const width of [390, 320]) {
        it(`keeps a Dashboard's page inside the screen at ${width}px`, () => {
          cy.viewport(width, 844);
          const title = "The Acts of the Apostles, from Jerusalem to Rome, journey by journey";
          cy.bridge<{ summary: { path: string } }>("create_document", {
            docType: "dashboard",
            title,
            fields: { tags: ["missionary-journeys-of-the-apostle-paul", "early-congregation"] },
            body: "What the congregation lived through, from Pentecost to Paul's house arrest in Rome (Acts 2:1–28:31).\n",
          }).then(({ summary }) =>
            cy.task("file:write", { path: `${VAULT}/${summary.path.replace(/\.md$/, ".dashboard.json")}`, text: "{" }),
          );
          cy.openApp();
          cy.openDoc(title);
          cy.get("[data-testid=dashboard-intro]").should("be.visible");
          cy.get("[data-testid=dashboard-cards-unreadable]").should("be.visible");
          expectNoOverflow();
          cy.get("[data-testid=dashboard-edit]").click();
          cy.get("[data-testid=dashboard-intro] .cm-content").should("have.attr", "contenteditable", "true");
          expectNoOverflow();
        });
      }

      // A Translation's page (spec #685): a long title and a long Language
      // wrap under its Dates, and its Language field and original-language
      // mark stay in one column, at 390px and on the narrowest phone, 320px.
      for (const width of [390, 320]) {
        it(`keeps a Translation's page inside the screen at ${width}px`, () => {
          cy.viewport(width, 844);
          const title = "The Complutensian Polyglot Bible, with the Hebrew, the Aramaic Targum, the Septuagint and the Vulgate side by side";
          cy.bridge("create_document", {
            docType: "translation",
            title,
            fields: {
              start: "c. 1502 CE – 1510 CE",
              end: "1517 CE",
              language: "Hebrew, Aramaic, Koine Greek and Ecclesiastical Latin in parallel columns",
              original_text: true,
              tags: ["polyglot-bibles-of-the-sixteenth-century"],
            },
          });
          cy.openApp();
          cy.openDoc(title);
          cy.get("[data-testid=hub-translation-line]").should("contain", "Ecclesiastical Latin");
          cy.get("[data-testid=hub-type-line]").should("have.text", (lang === "en" ? en : fr).translation.original_text);
          cy.get("[data-testid=hub-translation-original]").scrollIntoView().should("be.visible");
          fillsWidth("[data-testid=hub-translation-language-input]", "[data-testid=hub-translation]");
          expectNoOverflow();
        });
      }

      // An Artifact's page (spec #667): a long title, a long kept-at and a
      // long Holds list wrap, in one column, at 390px and on the narrowest
      // phone, 320px; the empty facts' Add buttons stay inside it too.
      for (const width of [390, 320]) {
        it(`keeps an Artifact's page inside the screen at ${width}px`, () => {
          cy.viewport(width, 844);
          const title = "The Great Isaiah Scroll from the first cave at Qumran, with its corrections in a second hand";
          cy.bridge("create_document", {
            docType: "artifact",
            title,
            fields: {
              kind: "manuscript",
              kept_at: "The Shrine of the Book, Israel Museum, Jerusalem, in a facsimile under glass",
              url: "https://www.imj.org.il/en/wings/shrine-book/the-great-isaiah-scroll-and-its-many-corrections",
              holds: [
                "Isaiah 1:1-31, 2:1-22, 3:1-26, 4:1-6, 5:1-30, 6:1-13, 7:1-25, 8:1-23",
                "Isaiah",
                "Notesinthemarginbyalaterscribewhowrotewithoutanyspacesbetweenthewords",
                "a colophon in the scribe's own words, partly lost at the foot of the last column",
              ],
            },
          });
          cy.openApp();
          cy.openDoc(title);
          cy.get("[data-testid=hub-artifact-holds-item]").should("have.length", 4);
          cy.get("[data-testid=hub-artifact-made-add]").should("be.visible");
          const facts = "[data-testid=hub-artifact-facts]";
          fillsWidth("[data-testid=hub-artifact-holds]", facts);
          fillsWidth("[data-testid=hub-artifact-made]", facts);
          cy.get("[data-testid=hub-artifact-url-open]").scrollIntoView().should("be.visible");
          expectNoOverflow();
        });
      }

      // An Artifact's picture (spec #668): full width on top with Change,
      // Save a copy and Remove under it, then the word that a long web
      // address could not be loaded, and the editor with its long labels,
      // at 390px and 320px.
      for (const width of [390, 320]) {
        it(`keeps an Artifact's picture inside the screen at ${width}px`, () => {
          cy.viewport(width, 844);
          const url = "https://pictures.example/qumran/cave-one/the-great-isaiah-scroll-column-forty-seven.svg";
          const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400"><rect width="800" height="400" fill="#8a6d3b"/></svg>';
          let reachable = true;
          cy.answer("load_web_picture", () =>
            reachable ? `data:image/svg+xml,${encodeURIComponent(svg)}` : Promise.reject("offline"),
          );
          const title = "The Great Isaiah Scroll from the first cave at Qumran";
          cy.bridge("create_document", { docType: "artifact", title, fields: { cover: url } });
          cy.openApp();
          cy.openDoc(title);
          cy.get("[data-testid=hub-artifact-picture-image]").should("be.visible");
          fillsWidth("[data-testid=hub-artifact-picture]", "[data-testid=hub-header]");
          cy.get("[data-testid=hub-artifact-picture-save-copy]").should("be.visible");
          expectNoOverflow();
          cy.get("[data-testid=hub-artifact-picture-change]").click();
          cy.get("[data-testid=hub-artifact-picture-device]").should("be.visible");
          expectNoOverflow();
          cy.then(() => (reachable = false));
          cy.get("[data-testid=hub-artifact-picture-url]").clear().type(`${url}?again{enter}`);
          cy.get("[data-testid=hub-artifact-picture-missing]").should("be.visible");
          expectNoOverflow();
        });
      }

      // A Translation's Descent (spec #686): a long Translation it was made
      // from, a long link to no page, a link to itself left out with its
      // reason, a long Translation made from it, then the words for both
      // lists empty, one list under the other, at 390px and 320px.
      for (const width of [390, 320]) {
        it(`keeps a Translation's Made from and the Translations made from it inside the screen at ${width}px`, () => {
          cy.viewport(width, 844);
          const parent = "The Greek Old Testament of the Seventy, as the Alexandrian congregation read it";
          const title = "The Old Latin Bible of North Africa, before Jerome's Vulgate";
          const child = "The Old Latin Gospels revised against the Greek by an unknown hand in Gaul";
          cy.bridge("create_document", { docType: "translation", title: parent, fields: {} });
          cy.bridge("create_document", {
            docType: "translation",
            title,
            fields: {
              made_from: [
                `[[${parent}]]`,
                "[[The lost Hebrew scrolls the translators of Alexandria were said to have used]]",
                `[[${title}]]`,
              ],
            },
          });
          cy.bridge("create_document", { docType: "translation", title: child, fields: { made_from: [`[[${title}]]`] } });
          cy.bridge("create_document", { docType: "translation", title: "Empty", fields: {} });
          cy.openApp();
          cy.openDoc(title);
          cy.get("[data-testid=descent-made-from-row]").should("have.length", 2);
          cy.get("[data-testid=descent-made-from-left-out]").should("have.attr", "data-kind", "self_link");
          cy.get("[data-testid=descent-made-from-it-add]").scrollIntoView().should("be.visible");
          cy.get("[data-testid=descent-made-from-it-row]").scrollIntoView().should("contain", child);
          // One column: the Translations made from it stand under Made from.
          cy.get("[data-testid=descent-made-from]").then(($a) =>
            cy.get("[data-testid=descent-made-from-it]").should(($b) => {
              expect($b[0].getBoundingClientRect().top).to.be.gte($a[0].getBoundingClientRect().bottom - 1);
            }),
          );
          expectNoOverflow();
          cy.openDoc("Empty");
          cy.get("[data-testid=descent-made-from-empty]").should("be.visible");
          cy.get("[data-testid=descent-made-from-it-empty]").scrollIntoView().should("be.visible");
          expectNoOverflow();
        });
      }

      // Carries (spec #688): an Artifact's Carries with a long Translation, a
      // long link to no page and Add, one column under its facts; then the
      // Translation's list of the Artifacts that carry it, a long one, and
      // the words for none, at 390px and 320px.
      for (const width of [390, 320]) {
        it(`keeps an Artifact's Carries and the Artifacts that carry a Translation inside the screen at ${width}px`, () => {
          cy.viewport(width, 844);
          const text = "The Greek Old Testament of the Seventy, as the Alexandrian congregation read it";
          const artifact = "Codex Alexandrinus, the fifth-century Greek Bible sent to King Charles the First";
          cy.bridge("create_document", { docType: "translation", title: text, fields: {} });
          cy.bridge("create_document", {
            docType: "artifact",
            title: artifact,
            fields: {
              kind: "manuscript",
              made: "c. 420 CE",
              carries: [`[[${text}]]`, "[[The Greek Christian Scriptures in the Alexandrian hand of four scribes]]"],
            },
          });
          cy.openApp();
          cy.openDoc(artifact);
          cy.get("[data-testid=hub-artifact-carries-row]").should("have.length", 2);
          cy.get("[data-testid=hub-artifact-carries-add]").scrollIntoView().should("be.visible");
          fillsWidth("[data-testid=hub-artifact-carries]", "[data-testid=hub-artifact-facts]");
          expectNoOverflow();
          cy.openDoc(text);
          cy.get("[data-testid=translation-carried-by-row]").scrollIntoView().should("contain", artifact);
          expectNoOverflow();
          cy.openDoc("Vulgate");
          cy.get("[data-testid=translation-carried-by-empty]").scrollIntoView().should("be.visible");
          expectNoOverflow();
        });
      }

      // A Document card (spec #615): a page with a long title, Properties and
      // text, and one deleted since, named; at 390px and 320px.
      for (const width of [390, 320]) {
        it(`keeps a Document card inside the screen at ${width}px`, () => {
          cy.viewport(width, 844);
          const page = "Paul's defence before Agrippa and Festus at Caesarea, in his own words";
          cy.bridge<{ summary: { id: string } }>("create_document", {
            docType: "note",
            title: page,
            fields: { date: "AD 58", place: "[[Caesarea]]", characters: ["[[Paul]]", `[[Paul|${page}]]`, `[[${page}]]`] },
            body: "King Agrippa, I count myself fortunate to make my defence before you today (Acts 26:2).\n",
          }).then(({ summary: shown }) =>
            cy
              .bridge<{ summary: { id: string; path: string } }>("create_document", { docType: "dashboard", title: "Caesarea", fields: {} })
              .then(({ summary }) => {
                const card = (id: string, y: number, choices: Record<string, string>) => ({ id, kind: "document", title: "", x: 0, y, w: 4, h: 3, choices });
                cy.task("file:write", {
                  path: `${VAULT}/${summary.path.replace(/\.md$/, ".dashboard.json")}`,
                  text: JSON.stringify({
                    page: summary.id,
                    cards: [card("shown", 0, { page: shown.id, title: page }), card("gone", 3, { page: "deleted-page", title: page })],
                  }),
                });
              }),
          );
          cy.openApp();
          cy.openDoc("Caesarea");
          cy.get("[data-testid=document-card] .cm-content").should("contain", "King Agrippa");
          cy.get("[data-testid=document-card-missing]").scrollIntoView().should("be.visible");
          expectNoOverflow();
        });
      }

      // A List card (spec #616): long titles, Tags and a Locator in its rows,
      // nothing matching, a deleted Source and Subject named, a card set to
      // one Source with its quick box and Locator field (spec #635), and its
      // Set up with every kind of page; at 390px and 320px.
      for (const width of [390, 320]) {
        it(`keeps a List card inside the screen at ${width}px`, () => {
          cy.viewport(width, 844);
          const tag = "letters-from-the-first-imprisonment-in-rome";
          const long = "Paul's letter to the congregation in Philippi, written from his house arrest in Rome";
          cy.bridge<{ summary: { id: string; title: string } }>("create_document", {
            docType: "source",
            title: "Insight on the Scriptures, volume two, Jehovah to Zuzim",
            fields: { kind: "book" },
          }).then(({ summary }) => cy.wrap(summary).as("source"));
          cy.bridge("create_document", {
            docType: "note",
            title: long,
            fields: { tags: [tag], source: "[[Insight on the Scriptures, volume two, Jehovah to Zuzim]]", locator: "pages 627 to 629, under Philippians" },
            body: "I have learned, in whatever circumstances I am, to be self-sufficient (Philippians 4:11).\n",
          });
          cy.bridge("create_document", { docType: "clipping", title: long, fields: { tags: [tag] }, body: "Rejoice in the Lord always.\n" });
          cy.get<{ id: string; title: string }>("@source").then((source) =>
            cy.bridge<{ summary: { id: string; path: string } }>("create_document", { docType: "dashboard", title: "Philippi", fields: {} }).then(({ summary }) => {
              const card = (id: string, y: number, choices: Record<string, unknown>) => ({ id, kind: "list", title: "", x: 0, y, w: 4, h: 4, choices });
              cy.task("file:write", {
                path: `${VAULT}/${summary.path.replace(/\.md$/, ".dashboard.json")}`,
                text: JSON.stringify({
                  page: summary.id,
                  cards: [
                    card("rows", 0, { tags: [tag] }),
                    card("none", 4, { tags: ["a-tag-nothing-carries-any-more"] }),
                    card("gone", 8, { source: "deleted-source", sourceTitle: long, subject: "deleted-subject", subjectTitle: long }),
                    card("source", 12, { source: source.id, sourceTitle: source.title }),
                  ],
                }),
              });
            }),
          );
          cy.openApp();
          cy.openDoc("Philippi");
          cy.get("[data-card-id=rows] [data-testid=list-card-item]").should("have.length", 2);
          cy.get("[data-card-id=rows] [data-testid=list-card-item] .cm-content").should("contain", "self-sufficient");
          cy.get("[data-card-id=none] [data-testid=list-card-nothing]").scrollIntoView().should("be.visible");
          cy.get("[data-card-id=gone] [data-testid=list-card-missing]").scrollIntoView().should("be.visible");
          cy.get("[data-card-id=source] [data-testid=list-card-capture] [data-testid=capture-as-note]").scrollIntoView().click();
          cy.get("[data-card-id=source] [data-testid=capture-locator]").should("be.visible");
          cy.get("[data-card-id=source] [data-testid=capture-title]").should("be.visible");
          expectNoOverflow();
          cy.get("[data-testid=dashboard-edit]").click();
          cy.get("[data-card-id=rows] [data-testid=card-setup]").click();
          cy.get("[data-card-id=rows] [data-testid=list-card-setup]").should("be.visible");
          // With Set up open the card has its rows' height, and the buttons for it.
          cy.get("[data-card-id=rows] [data-testid=card-taller]").click().click().click().click();
          cy.get("[data-card-id=rows] [data-testid=list-card-kinds]").should("be.visible");
          expectNoOverflow();
        });
      }

      // A Dashboard's cards in Edit (spec #615): one column, each card with a
      // long title, its buttons to move and resize it, Set up and Remove, at
      // 390px and on the narrowest phone, 320px.
      for (const width of [390, 320]) {
        it(`keeps a Dashboard's cards in Edit inside the screen at ${width}px`, () => {
          cy.viewport(width, 844);
          const title = "Paul's journeys, from Antioch to Rome";
          const card = (id: string, x: number, y: number, cardTitle: string) => ({ id, kind: "document", title: cardTitle, x, y, w: 2, h: 2, choices: {} });
          cy.bridge<{ summary: { id: string; path: string } }>("create_document", { docType: "dashboard", title, fields: {} }).then(({ summary }) =>
            cy.task("file:write", {
              path: `${VAULT}/${summary.path.replace(/\.md$/, ".dashboard.json")}`,
              text: JSON.stringify({
                page: summary.id,
                cards: [
                  card("a", 0, 0, "The congregations Paul wrote to, in the order of his letters"),
                  card("b", 2, 0, ""),
                ],
              }),
            }),
          );
          cy.openApp();
          cy.openDoc(title);
          cy.get("[data-testid=dashboard-grid]").should("have.attr", "data-layout", "column");
          expectNoOverflow();
          cy.get("[data-testid=dashboard-edit]").click();
          cy.get("[data-testid=card-arrange]").should("have.length", 2).first().should("be.visible");
          cy.get("[data-testid=dashboard-add-card]").should("be.visible");
          expectNoOverflow();
        });
      }

      // A Dashboard's pinned card (spec #636): first and stuck at the top of
      // one column, with a long title, folded to it and open, and in Edit its
      // Pin toggle among the card's buttons, at 390px and on the narrowest
      // phone, 320px.
      for (const width of [390, 320]) {
        it(`keeps a Dashboard's pinned card, folded and open, and its Pin toggle inside the screen at ${width}px`, () => {
          cy.viewport(width, 844);
          const title = "The Temple, from Solomon to Herod";
          const card = (id: string, y: number, cardTitle: string) => ({ id, kind: "document", title: cardTitle, x: 0, y, w: 2, h: 3, choices: {} });
          cy.bridge<{ summary: { id: string; path: string } }>("create_document", { docType: "dashboard", title, fields: {} }).then(({ summary }) =>
            cy.task("file:write", {
              path: `${VAULT}/${summary.path.replace(/\.md$/, ".dashboard.json")}`,
              text: JSON.stringify({
                page: summary.id,
                pinned: "b",
                cards: [card("a", 0, ""), card("b", 3, "The courts, the porches and the gates, as Josephus describes them"), card("c", 6, "")],
              }),
            }),
          );
          cy.openApp();
          cy.openDoc(title);
          cy.get("[data-testid=dashboard-card]").first().should("have.attr", "data-pinned", "true").and("have.attr", "data-stuck", "true");
          cy.get("[data-testid=dashboard-scroll]").scrollTo("bottom");
          expectNoOverflow();
          // Folded to its title, with the chevron that opens it.
          cy.get("[data-testid=card-fold]").should("have.length", 1).and("have.attr", "aria-label", (lang === "fr" ? fr : en).dashboard.card_fold).click();
          cy.get("[data-testid=dashboard-card]").first().should("have.attr", "data-folded", "true");
          cy.get("[data-testid=card-fold]").should("have.attr", "aria-expanded", "false").and("have.attr", "aria-label", (lang === "fr" ? fr : en).dashboard.card_fold);
          cy.get("[data-testid=dashboard-card]").first().find("header").each(($h) => expectControlsInside($h[0]));
          expectNoOverflow();
          cy.get("[data-testid=dashboard-edit]").click();
          cy.get("[data-testid=dashboard-card]").first().should("have.attr", "data-folded", "true").find("header").each(($h) => expectControlsInside($h[0]));
          expectNoOverflow();
          cy.get("[data-testid=card-fold]").click();
          cy.get("[data-testid=card-pin]").should("have.length", 3).first().should("be.visible").and("have.attr", "aria-label", (lang === "fr" ? fr : en).dashboard.card_pin);
          cy.get("[data-testid=dashboard-card] header").each(($h) => expectControlsInside($h[0]));
          expectNoOverflow();
        });
      }

      // Artifacts around the app (spec #667, #669): the sidebar's Artifacts
      // group with every kind group unfolded, the longest labels (Coins,
      // Without a kind) and long titles among them, and the Graph's filters
      // with Artifacts among them, at 390px and on the narrowest phone, 320px.
      for (const width of [390, 320]) {
        it(`keeps the sidebar's Artifacts and the Graph's filters inside the screen at ${width}px`, () => {
          cy.viewport(width, 844);
          cy.bridge("create_document", {
            docType: "artifact",
            title: "The ossuary inscribed with the name of Caiaphas, from a burial cave south of the Old City",
            fields: { kind: "inscription" },
          });
          cy.bridge("create_document", {
            docType: "artifact",
            title: "A silver shekel of Tyre, the coin of the Temple tax in the days of the Second Temple",
            fields: { kind: "coin" },
          });
          cy.bridge("create_document", {
            docType: "artifact",
            title: "A potsherd with a list of names, found in a cistern near the Pool of Siloam",
            fields: { kind: "" },
          });
          cy.openApp();
          cy.get("[data-sidebar=trigger]").first().click();
          cy.get("[data-testid=group-artifact]").should("contain", lang === "fr" ? "Artefacts" : "Artifacts").click();
          const kinds = ["manuscript", "inscription", "seal", "coin", "none"];
          cy.get("[data-testid=artifact-kind-group]").then(($g) => {
            expect([...$g].map((el) => el.dataset.kind)).to.deep.equal(kinds);
          });
          for (const kind of kinds) {
            cy.get(`[data-testid=artifact-kind-group][data-kind=${kind}]`)
              .click()
              .should("have.attr", "aria-expanded", "true");
          }
          cy.contains("[data-testid=doc-item]", "Caiaphas").should("exist");
          cy.contains("[data-testid=doc-item]", "shekel").should("exist");
          cy.contains("[data-testid=doc-item]", "potsherd").should("exist");
          expectNoOverflow();
          cy.get("[data-testid=nav-graph]").click();
          cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
          cy.get("[data-testid=graph-type-artifact]").should("be.visible");
          expectNoOverflow();
        });
      }

      // The Dashboards list (spec #614): long titles, and with none, the
      // sentence saying so and New Dashboard, at 390px and 320px.
      for (const width of [390, 320]) {
        it(`keeps the Dashboards list inside the screen at ${width}px`, () => {
          cy.viewport(width, 844);
          cy.bridge("create_document", {
            docType: "dashboard",
            title: "Paul's missionary journeys, from Antioch to Rome, with every congregation he visited",
            fields: {},
          });
          cy.openApp();
          cy.get("[data-sidebar=trigger]").first().click();
          cy.get("[data-testid=nav-dashboards]").click();
          cy.get("[data-testid=dashboards-row]").should("have.length", 2);
          cy.get("[data-testid=dashboards-new]").should("be.visible");
          expectNoOverflow();
          cy.query<{ id: string }[]>({ kind: "list", docType: "dashboard" }).then((docs) => {
            for (const d of docs) cy.bridge("delete_document", { id: d.id });
          });
          cy.openApp();
          cy.get("[data-sidebar=trigger]").first().click();
          cy.get("[data-testid=nav-dashboards]").click();
          cy.get("[data-testid=dashboards-empty]").should("be.visible");
          cy.get("[data-testid=dashboards-new]").should("be.visible");
          expectNoOverflow();
        });
      }

      // Map cards on a page (spec #627, ticket #630): the line that says a tap
      // moves the map, Enlarge, in Edit the line to keep the view and Show
      // everything, and the enlarged Map with a long title, at 390px and 320px.
      // A card on twelve Places keeps its map a usable height; a card on a
      // Person with no Place says so; Set up, the longest words, in Edit.
      for (const width of [390, 320]) {
        it(`keeps Map cards inside the screen at ${width}px`, () => {
          cy.viewport(width, 844);
          const title = "Paul's journeys, from Antioch to Rome";
          cy.docByTitle<{ id: string }>("Rome").then((rome) =>
            cy.docByTitle<{ id: string }>("Job").then((job) =>
              cy.query<{ id: string }[]>({ kind: "list", docType: "place" }).then((places) =>
                cy.bridge<{ summary: { id: string; path: string } }>("create_document", { docType: "dashboard", title, fields: {} }).then(({ summary }) => {
                  const card = (id: string, y: number, cardTitle: string, choices: Record<string, unknown>) => ({ id, kind: "map", title: cardTitle, x: 0, y, w: 4, h: 3, choices });
                  cy.task("file:write", {
                    path: `${VAULT}/${summary.path.replace(/\.md$/, ".dashboard.json")}`,
                    text: JSON.stringify({
                      page: summary.id,
                      cards: [
                        card("a", 0, "The congregations Paul wrote to, in the order of his letters, from Thessalonica to Rome", {
                          places: [rome.id, ...places.filter((p) => p.id !== rome.id).slice(0, 11).map((p) => p.id)],
                        }),
                        card("b", 3, "", { places: [rome.id], view: { center: [41.9, 12.5], zoom: 6 } }),
                        card("c", 6, "", { characters: [job.id] }),
                      ],
                    }),
                  });
                }),
              ),
            ),
          );
          cy.openApp();
          cy.openDoc(title);
          cy.get("[data-testid=map-card-wake]").first().should("be.visible");
          // Twelve chips take two lines at most, and scroll, reached from the keyboard; the map keeps its height.
          cy.get("[data-testid=dashboard-card][data-card-id=a] [data-testid=map-card-chosen]")
            .should("have.attr", "tabindex", "0")
            .and(($ul) => expect($ul[0].getBoundingClientRect().height).to.be.at.most(62));
          cy.get("[data-testid=dashboard-card][data-card-id=a] [data-testid=map-card-map]").should(($m) =>
            expect($m[0].getBoundingClientRect().height, "a usable map").to.be.at.least(96),
          );
          expectNoOverflow();
          cy.get("[data-testid=dashboard-card][data-card-id=c]").scrollIntoView();
          cy.get("[data-testid=dashboard-card][data-card-id=c] [data-testid=dashboard-map-placeless]").should("be.visible");
          expectNoOverflow();
          cy.get("[data-testid=dashboard-edit]").click();
          cy.get("[data-testid=map-card-view]").should("have.length", 3).first().should("be.visible");
          expectNoOverflow();
          cy.get("[data-testid=dashboard-card][data-card-id=a] [data-testid=card-setup]").scrollIntoView().click();
          cy.get("[data-testid=map-card-setup]").should("be.visible");
          cy.get("[data-testid=map-card-journey-list]").should("exist");
          expectNoOverflow();
          cy.get("[data-testid=map-card-cancel]").click();
          cy.get("[data-testid=map-card-setup]").should("not.exist");
          // Woken in Edit: Keep this view beside Show everything.
          cy.get("[data-testid=dashboard-card][data-card-id=b] [data-testid=map-card-wake]").scrollIntoView().click();
          cy.get("[data-testid=dashboard-card][data-card-id=b] [data-testid=map-card-map]").should("have.attr", "data-phase", "live");
          cy.get("[data-testid=dashboard-card][data-card-id=b] [data-testid=map-card-keep-view]").should("be.visible");
          cy.get("[data-testid=dashboard-card][data-card-id=b] [data-testid=map-card-fit-all]").should("be.visible");
          expectNoOverflow();
          cy.get("[data-testid=dashboard-edit]").click();
          cy.get("[data-testid=dashboard-card][data-card-id=a] [data-testid=map-card-enlarge]").scrollIntoView().click();
          cy.get("[data-testid=map-card-enlarged]").should("be.visible");
          mapSettledAt("[data-testid=map-card-enlarged] [data-testid=map]");
          expectNoOverflow();
        });
      }

      // Timeline cards on a page (spec #628, tickets #632, #633): on a touch
      // screen, a card on several Persons, a Period, Kinds and a title, its
      // chips on two lines at most, its Timeline a usable height, and the
      // line that says a tap moves it; a card where nothing matches; a card
      // tapped and moved away from all it shows, with Show everything; the
      // enlarged Timeline with a long title; and Set up, the longest words,
      // in Edit; at 390px and 320px.
      for (const width of [390, 320]) {
        it(`keeps Timeline cards inside the screen at ${width}px`, () => {
          cy.viewport(width, 844);
          const title = "The kings of Israel, from Saul's anointing to the exile";
          cy.query<{ id: string }[]>({ kind: "list", docType: "character" }).then((people) =>
            cy.docByTitle<{ id: string }>("David").then((david) =>
            cy.bridge<{ summary: { id: string; path: string } }>("create_document", { docType: "dashboard", title, fields: {} }).then(({ summary }) => {
              const card = (id: string, y: number, cardTitle: string, choices: Record<string, unknown>) => ({ id, kind: "timeline", title: cardTitle, x: 0, y, w: 4, h: 3, choices });
              cy.task("file:write", {
                path: `${VAULT}/${summary.path.replace(/\.md$/, ".dashboard.json")}`,
                text: JSON.stringify({
                  page: summary.id,
                  cards: [
                    card("a", 0, "Every king and prophet from the united kingdom to the return from Babylon", {
                      characters: people.slice(0, 8).map((p) => p.id),
                      period: { from: -2999, to: 100 },
                      kinds: ["character", "event", "translation"],
                      search: "a",
                    }),
                    card("b", 3, "", { characters: [david.id], period: { from: 2400, to: 2500 } }),
                    card("c", 6, "", { characters: [david.id] }),
                  ],
                }),
              });
            }),
            ),
          );
          cy.openApp();
          touchScreen();
          cy.openDoc(title);
          cy.get("[data-testid=dashboard-card][data-card-id=a] [data-testid=tl-body-plot]").should("exist");
          cy.get("[data-testid=dashboard-card][data-card-id=a] [data-testid=timeline-card-wake]").should("be.visible");
          cy.get("[data-testid=dashboard-card][data-card-id=a] [data-testid=timeline-card-chosen]").should(($ul) =>
            expect($ul[0].getBoundingClientRect().height).to.be.at.most(62),
          );
          cy.get("[data-testid=dashboard-card][data-card-id=a] [data-testid=timeline]").should(($t) =>
            expect($t[0].getBoundingClientRect().height, "a usable Timeline").to.be.at.least(96),
          );
          expectNoOverflow();
          cy.get("[data-testid=dashboard-card][data-card-id=b]").scrollIntoView();
          cy.get("[data-testid=dashboard-card][data-card-id=b] [data-testid=dashboard-timeline-empty]").should("be.visible");
          expectNoOverflow();
          cy.get("[data-testid=dashboard-card][data-card-id=c]").scrollIntoView();
          cy.get("[data-testid=dashboard-card][data-card-id=c] [data-testid=tl-body-plot]").should("exist");
          cy.get("[data-testid=dashboard-card][data-card-id=c] [data-testid=timeline-card-wake]").click();
          cy.get("[data-testid=dashboard-card][data-card-id=c] [data-testid=timeline]").should("have.focus");
          for (let i = 0; i < 30; i++) cy.press(Cypress.Keyboard.Keys.LEFT);
          cy.get("[data-testid=dashboard-card][data-card-id=c] [data-testid=timeline-card-fit-all]").should("be.visible");
          expectNoOverflow();
          cy.get("[data-testid=dashboard-card][data-card-id=a] [data-testid=timeline-card-enlarge]").scrollIntoView().click();
          cy.get("[data-testid=timeline-card-enlarged] [data-testid=tl-body-plot]").should("exist");
          expectNoOverflow();
          cy.get("[data-testid=timeline-card-enlarged-close]").click();
          cy.get("[data-testid=timeline-card-enlarged]").should("not.exist");
          cy.get("[data-testid=dashboard-edit]").click();
          cy.get("[data-testid=dashboard-card][data-card-id=a] [data-testid=card-setup]").scrollIntoView().click();
          cy.get("[data-testid=timeline-card-setup]").should("be.visible");
          cy.get("[data-testid=timeline-card-kinds]").should("exist");
          expectNoOverflow();
        });
      }

      // The Copernicus licence (Article 6) asks for its notice word for word and
      // a sentence on its organisations' liability in the legal notice: About
      // carries both, the notice's long unbroken names included, at 390px and
      // on the narrowest phone, 320px (spec #498).
      for (const width of [390, 320]) {
        it(`keeps the Copernicus notice inside About at ${width}px`, () => {
          cy.viewport(width, 844);
          cy.get("[data-sidebar=trigger]").first().click();
          cy.get("[data-testid=nav-settings]").click();
          cy.get("[data-testid=about-data-copernicus]")
            .scrollIntoView()
            .should("be.visible")
            .and("contain", "produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved")
            .and("contain", (lang === "en" ? en : fr).licence.data.copernicus_liability);
          // The notice is English in both languages, and marked so (WCAG 3.1.2).
          cy.get("[data-testid=about-data-copernicus] [lang=en]").should("have.text", "produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved");
          cy.get("[data-testid=about-data]").should("contain", "Copernicus").and("contain", "Mapzen").and("contain", "Natural Earth");
          expectNoOverflow();
        });
      }

      // "Quitter et supprimer les documents" on a 390px phone is the longest
      // button label in the app, and it sits in a dialog rather than a card.
      // "Naissance"/"Mort" put a label beside a field on a 390px screen, and
      // the New dialog sets the pair in a two-column grid.
      it("keeps a Character's Span inside its row and its dialog", () => {
        jaelWithALifespan();
        cy.get("[data-testid=date-input-born]").should("be.visible");
        expectNoOverflow();
      });

      // The Dashboards line on a Source's and a Subject's page (spec #634):
      // its label, "Nouveau Tableau" offered alone with none, and long
      // Dashboard names that end in an ellipsis inside the line beside it, at
      // 390px and at 320px.
      for (const width of [390, 320]) {
        it(`keeps the Dashboards line inside a Source's and a Subject's page at ${width}px`, () => {
          cy.viewport(width, 844);
          cy.openDoc("Endurance");
          cy.get("[data-testid=hub-dashboard-new]").should("be.visible");
          expectNoOverflow();
          dashboardAbout("Une étude approfondie de l’endurance chrétienne face aux épreuves", "Jesus, the Way");
          dashboardAbout("Lecture suivie", "Jesus, the Way");
          cy.openApp();
          cy.openDoc("Jesus, the Way");
          cy.get("[data-testid=hub-dashboard]").should("have.length", 2);
          cy.get("[data-testid=hub-dashboard-new]").should("be.visible");
          expectNoOverflow();
        });
      }

      // "Ajouter naissance et mort", the menu beside "Dates", and the refusal
      // of a name the Vault types otherwise, at 390px (the Add Date control).
      it("keeps Add Date, its menu and its name field inside the Hub", () => {
        cy.bridge("create_document", {
          docType: "place",
          title: "Nineveh",
          fields: {},
        });
        cy.openApp();
        cy.openDoc("Nineveh");
        cy.get("[data-testid=hub-dates] [data-testid=add-date]").scrollIntoView().should("be.visible").click();
        cy.get("[data-testid=add-date-pair]").should("be.visible");
        expectNoOverflow();
        cy.get("[data-testid=add-date-named]").click();
        cy.get("[data-testid=date-name-input]").type("lat{enter}");
        cy.get("[data-testid=date-name-error]").should("be.visible");
        expectNoOverflow();
      });

      // A Property name is kept as typed and is its own label (ADR 0026), so a
      // long French name reaches the Dates row's label column and the mini
      // Timeline as it is; the row's field, picker and preview fit beside it,
      // and the Properties section leaves it to Dates. The refusal of a name
      // with a colon wraps under the add field.
      it("keeps a long humanized Property label and a refused name inside the Hub", () => {
        const name = "entrée triomphale à Jérusalem sur un ânon";
        cy.bridge("set_property_type", { name, propType: "date" });
        cy.bridge("create_document", {
          docType: "character",
          title: "Zacharie",
          fields: { [name]: "c. 30 CE" },
        });
        cy.openApp();
        cy.openDoc("Zacharie");
        cy.get(`[data-testid='date-${name}'] span[title='${name}']`)
          .scrollIntoView()
          .should("be.visible")
          .and("have.text", "Entrée triomphale à Jérusalem sur un ânon");
        cy.get(`[data-testid='date-input-${name}']`).should("be.visible").and("have.value", "c. 30 CE");
        cy.get(`[data-testid='hub-date-picker-${name}-open']`).should("be.visible");
        cy.get(`[data-testid='date-preview-${name}']`).should("be.visible");
        expectNoOverflow();
        // Its label opens the Properties menu, whose types and "Supprimer la
        // propriété" fit on the phone too.
        cy.get(`[data-testid='date-${name}'] [data-testid=property-label]`).click();
        cy.get(`[data-testid='remove-property-${name}']`).should("be.visible");
        expectNoOverflow();
        cy.get("body").type("{esc}");
        cy.get(`[data-testid='remove-property-${name}']`).should("not.exist");
        cy.menuClosed();
        cy.get(`[data-testid='property-${name}']`).should("not.exist");
        cy.get("[data-testid=add-property-input]").type("entrée : Jérusalem{enter}");
        cy.get("[data-testid=add-property-error]").should("be.visible");
        expectNoOverflow();
      });

      // A backwards range's refusal is a long line under a field, and it
      // sits beside a label on a 390px screen.
      it("keeps the Date preview inside its row on a phone", () => {
        jaelWithALifespan();
        cy.get("[data-testid=date-input-born]").type("1200–1250 BCE");
        cy.get("[data-testid=date-preview-born]").should(
          "have.attr",
          "data-error",
          "backwards_range",
        );
        expectNoOverflow();
        cy.get("[data-testid=date-input-born]").clear().type("c. 1250 BCE");
        cy.get("[data-testid=date-preview-born]").should("have.attr", "data-ok", "true");
        expectNoOverflow();
      });

      // The longest range (#661): "c. 180 – c. 100 av. n. è." shows whole in
      // its field on a 390px screen, and the line under it ("Approximative :
      // un moment entre 180 et 100 av. n. è. Pour un début et une fin…")
      // wraps inside its row.
      it("fits the longest range in its Date field on a phone", () => {
        jaelWithALifespan();
        const range = "c. 180 – c. 100 av. n. è.";
        cy.get("[data-testid=date-input-born]").type(range).should("have.value", range);
        cy.get("[data-testid=date-preview-born]").should("have.attr", "data-ok", "true");
        cy.get("[data-testid=date-input-born]").should(($i) => {
          const input = $i[0] as HTMLInputElement;
          expect(input.scrollWidth, "the text fits its field").to.be.lte(input.clientWidth);
        });
        expectNoOverflow();
      });

      // The Date picker's Sheet sets "Exacte · Approximative (vers) ·
      // Supposition (?)" in one row and "av. J.-C." / "ap. J.-C." beside the
      // year on a 390px screen.
      it("keeps the Date picker inside its Sheet on a phone", () => {
        cy.bridge("create_document", {
          docType: "note",
          title: `Picked ${lang}`,
          fields: { born: "1000 BC (1 Sam 16)" },
        });
        cy.openApp();
        // The sidebar's Search button, not ⌘K, which Cypress cannot press on macOS.
        cy.get("[data-sidebar=trigger]").first().click();
        cy.searchDoc(`Picked ${lang}`);
        cy.get("[data-testid=toggle-panel]").click();
        cy.get("[data-testid=date-picker-born-open]").click();
        cy.get("[data-testid=date-picker-born]")
          .should("have.attr", "data-shell", "sheet")
          .and("be.visible");
        cy.get("[data-testid=date-picker-born-year]").should("have.value", "1000");
        // Exact · Approximate (c.) · Guess (?) wraps rather than overflows.
        for (const c of ["exact", "approximate", "guess"]) {
          cy.get(`[data-testid=date-picker-born-certainty-${c}]`).should("be.visible");
        }
        cy.get("[data-testid=date-picker-born-certainty-exact]").should("have.attr", "data-state", "on");
        expectNoOverflow();
      });

      // The calendar date picker's Sheet sets the month and year dropdowns
      // ("sept." / 1611), the weekdays ("lun.") and "Aujourd’hui" / "Effacer"
      // on a 390px screen.
      it("keeps the calendar date picker inside its Sheet on a phone", () => {
        cy.bridge("create_document", {
          docType: "note",
          title: `Dated ${lang}`,
          fields: { date: "1611-09-08" },
        });
        cy.openApp();
        // The sidebar's Search button, not ⌘K, which Cypress cannot press on macOS.
        cy.get("[data-sidebar=trigger]").first().click();
        cy.searchDoc(`Dated ${lang}`);
        cy.get("[data-testid=toggle-panel]").click();
        cy.get("[data-testid=calendar-picker-date-open]").click();
        cy.get("[data-testid=calendar-picker-date]")
          .should("have.attr", "data-shell", "sheet")
          .and("be.visible");
        cy.get('[data-testid=calendar-picker-date] td[data-day="1611-09-08"]').should(
          "have.attr",
          "data-selected",
          "true",
        );
        expectNoOverflow();
      });

      // The New Event dialog sets "Début"/"Fin" in a two-column grid, each
      // field with its picker button beside it, on a 390px screen.
      it("keeps the Event dialog's Date pickers inside the dialog on a phone", () => {
        cy.get("[data-sidebar=trigger]").first().click();
        cy.get("[data-testid=sidebar-search]").click();
        cy.get("[data-testid=palette] input[cmdk-input]").type(">event");
        cy.get("[data-testid=palette] [cmdk-item][data-value='create.event']")
          .first()
          .click();
        cy.get("[data-testid=new-doc-form]").should("be.visible");
        cy.get("[data-testid=new-date-picker-start-open]").should("be.visible");
        cy.get("[data-testid=new-date-picker-end-open]").should("be.visible");
        expectNoOverflow();
        cy.get("[data-testid=new-date-picker-start-open]").click();
        cy.get("[data-testid=new-date-picker-start]")
          .should("have.attr", "data-shell", "sheet")
          .and("be.visible");
        cy.get("[data-testid=new-date-picker-start-year]").type("1513{enter}");
        cy.get("[data-testid=new-start]").should(
          "have.value",
          lang === "fr" ? "1513 av. n. è." : "1513 BCE",
        );
        expectNoOverflow();
      });

      // The filter row on a phone (PLAN §53): its two buttons, then every
      // active filter on one line that scrolls sideways ("Événements masqués",
      // "Seulement les résultats pour « … »", "1 non daté non affiché"); the
      // sheet with every filter; and the search's list over the Timeline.
      for (const width of [390, 320]) {
        it(`keeps the Timeline's filter row, its sheet and its search inside a ${width}px phone`, () => {
          const long = `Vallée de ${"Josaphat ".repeat(6)}`.trim();
          cy.bridge("create_document", { docType: "place", title: long, fields: {} });
          cy.bridge("create_document", { docType: "character", title: "Jael", fields: {} });
          cy.viewport(width, 700);
          cy.openApp();
          cy.get("[data-sidebar=trigger]").first().click();
          cy.get("[data-testid=nav-timeline]").click();
          cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
          expectNoOverflow();
          cy.get("[data-testid=tl-search-open]").click();
          for (const typed of ["David", "David zzz"]) {
            cy.get("[data-testid=tl-search]").clear().type(typed);
            cy.get("[data-testid=tl-search-list]").should("contain", typed).and(($l) => {
              const r = $l[0].getBoundingClientRect();
              expect(r.left, "list left").to.be.gte(0);
              expect(r.right, "list right").to.be.lte(width);
            });
            expectNoOverflow();
          }
          cy.get("[data-testid=tl-search]").clear().type("a");
          cy.get("[data-testid=tl-search-only]").click();
          cy.get("[data-testid=tl-filter]").click();
          const sheet = "[data-testid=tl-filter-sheet]";
          // "Utiliser les années à l’écran", under the year fields.
          cy.get(sheet).find("[data-testid=period-use-view]").scrollIntoView().should("be.visible").click();
          cy.get(sheet).find("[data-testid=period-from]").should("not.have.value", "").clear().type("1100");
          cy.get(sheet).find("[data-testid=period-to]").clear().type("1000");
          cy.get(sheet).find("[data-testid=period-to-era]").click().should("have.attr", "data-bce", "true");
          cy.get(sheet).find("[data-testid=period-places-search]").type("Josaphat");
          cy.get(sheet).find("[data-testid=period-place-option]").first().click();
          cy.get(sheet).find("[data-testid=tl-filter-dates] [data-value]").each(($d) => cy.wrap($d).click());
          for (const kind of ["event", "place", "concept"]) cy.get(sheet).find(`[data-value=${kind}]`).click();
          expectNoOverflow();
          cy.get(sheet).find("[data-testid=tl-filter-clear]").scrollIntoView().should("be.visible");
          cy.get(sheet).should(($s) => {
            const r = $s[0].getBoundingClientRect();
            expect(r.right, "sheet right").to.be.lte(width);
            for (const el of $s[0].querySelectorAll("button, input, label, p")) {
              const b = el.getBoundingClientRect();
              expect(b.right, `${el.textContent} inside the sheet`).to.be.lte(r.right);
            }
          });
          cy.get("body").type("{esc}");
          cy.get(sheet).should("not.exist");
          cy.get("[data-testid=tl-active-line]").should(($l) => {
            const line = $l[0].getBoundingClientRect();
            expect(line.right, "line right").to.be.lte(width);
            expect($l[0].scrollWidth, "scrolls sideways").to.be.greaterThan($l[0].clientWidth);
            const entries = [...$l[0].querySelectorAll("[data-entry]")].map((e) => e.getBoundingClientRect());
            expect(entries.length, "entries").to.be.greaterThan(6);
            expect(new Set(entries.map((r) => r.top)).size, "one line").to.equal(1);
            // The longest is cut, so its own ✕ is never scrolled apart from its start.
            for (const r of entries) expect(r.width, "entry inside the line").to.be.lte(line.width);
          });
          expectNoOverflow();
        });
      }

      // On a computer, at the narrowest its row can be: every button wraps
      // with the entries, and each popover stays inside the window.
      it("keeps the Timeline's filter row and each of its popovers inside a narrow window", () => {
        cy.bridge("create_document", { docType: "character", title: "Jael", fields: {} });
        cy.viewport(540, 800);
        cy.openApp();
        cy.get("[data-sidebar=trigger]").first().click();
        cy.get("[data-testid=nav-timeline]").click();
        cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
        cy.showOnlyMatches("a");
        const open = (button: string, choose: () => void) => {
          cy.get(`[data-testid=${button}]`).click();
          cy.get("[data-slot=popover-content]").should("be.visible");
          choose();
          cy.get("[data-slot=popover-content]").should(($p) => {
            const r = $p[0].getBoundingClientRect();
            expect(r.left, `${button} left`).to.be.gte(0);
            expect(r.right, `${button} right`).to.be.lte(540);
          });
          expectNoOverflow();
          cy.closePopover();
        };
        open("period", () => {
          cy.get("[data-testid=period-use-view]").should("be.visible");
          // The whole Vault's years, so the view it moves to cuts no bar.
          cy.get("[data-testid=period-from]").type("4500");
          cy.get("[data-testid=period-to]").type("1000");
          cy.get("[data-testid=period-to-era]").click();
        });
        open("period-places", () => cy.get("[data-testid=period-place-option]").first().click());
        cy.get("[data-testid=period-place-remove]").click();
        cy.get("[data-testid=period-undated]").should("be.visible");
        open("tl-kinds", () => {
          for (const kind of ["event", "place", "concept"]) cy.get(`[data-value=${kind}]`).click();
        });
        open("tl-dates", () => cy.get("[data-testid=tl-filter-dates] [data-value]").each(($d) => cy.wrap($d).click()));
        open("tl-tags", () => cy.get("[data-testid=tl-filter-tags] [data-value]").first().click());
        open("tl-display", () => cy.get("[data-testid=tl-event-lines-toggle]").should("be.visible"));
        cy.get("[data-testid=tl-filter-clear]").should("be.visible");
        expectNoOverflow();
      });

      // "Pour zoomer, maintenez Ctrl en faisant tourner la molette…": the
      // wheel hint wraps inside the pinned header on a 320px phone.
      it("keeps the Timeline's wheel hint inside a narrow phone", () => {
        unseeWheelHint();
        cy.viewport(320, 640);
        cy.openApp();
        cy.get("[data-sidebar=trigger]").first().click();
        cy.get("[data-testid=nav-timeline]").click();
        cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
        // The Timeline takes no wheel before its rows are there.
        cy.get(subjects()).should("have.length.greaterThan", 1);
        // On the Timeline itself, where the listener is: the Lanes run past
        // the bottom of a 640px screen, so their centre is out of sight.
        cy.get("[data-testid=timeline]").trigger("wheel", { deltaY: 100, clientX: 200, clientY: 300 });
        cy.get("[data-testid=tl-wheel-hint]").should("be.visible").and(($h) => {
          const r = $h[0].getBoundingClientRect();
          expect(r.left, "hint left").to.be.gte(0);
          expect(r.right, "hint right").to.be.lte(320);
        });
        expectNoOverflow();
      });

      // "4273 av. n. è. – 348 de n. è. · 4 620 ans" over the Overview strip,
      // with Back and Undo zoom or move among the header's buttons and the note on the Dates
      // outside the limits, at 390px and 320px: the strip keeps the full
      // width with fewer years, none of them overlapping, and the header's
      // buttons stay on one row inside the screen.
      for (const width of [390, 320]) {
        it(`keeps the Overview strip, the written range and both Backs inside a ${width}px phone`, () => {
          // Fresh Vault: a Date past the limits, so the note shows too.
          cy.bridge("create_document", { docType: "character", title: "Methuselah", fields: { born: "9000 BCE" } });
          cy.viewport(width, 700);
          cy.openApp();
          cy.get("[data-sidebar=trigger]").first().click();
          cy.get("[data-testid=nav-timeline]").click();
          cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
          cy.get("[data-testid=tl-range]")
            .invoke("text")
            .should("match", lang === "fr" ? / av\. n\. è\. – .* · [\d\s\u202f]+ ans$/ : / BCE – .* · [\d,]+ years$/);
          cy.get("[data-testid=tl-outside]").should("be.visible");
          fillsWidth("[data-testid=tl-strip]", "[data-testid=timeline]");
          cy.get("[data-testid=tl-strip-year]").should(($ys) => {
            expect($ys.length, "strip years").to.be.within(1, 5);
            const boxes = [...$ys].map((y) => y.getBoundingClientRect());
            for (const b of boxes) {
              expect(b.left, "strip year left").to.be.gte(0);
              expect(b.right, "strip year right").to.be.lte(width);
            }
            for (let i = 1; i < boxes.length; i++)
              expect(boxes[i].left, "strip years apart").to.be.greaterThan(boxes[i - 1].right);
          });
          cy.get("[data-testid=tl-year]").should(($ys) => {
            const boxes = [...$ys].map((y) => y.getBoundingClientRect());
            for (let i = 1; i < boxes.length; i++)
              expect(boxes[i].left, "axis years apart").to.be.greaterThan(boxes[i - 1].right);
          });
          cy.get("[data-testid=tl-undo]").should("be.visible");
          cy.get("[data-testid=view-back]").should("be.visible");
          cy.get("[data-testid=tl-undo]").closest("header").find("button:visible").should(($bs) => {
            const tops = new Set([...$bs].map((b) => Math.round(b.getBoundingClientRect().top)));
            expect(tops.size, "header buttons on one row").to.equal(1);
            for (const b of $bs) expect(b.getBoundingClientRect().right, "header button right").to.be.lte(width);
          });
          expectNoOverflow();
          cy.get("[data-testid=tl-outside]").click();
          cy.get("[data-testid=tl-outside-list]").should(($p) => {
            const r = $p[0].getBoundingClientRect();
            expect(r.left, "list left").to.be.gte(0);
            expect(r.right, "list right").to.be.lte(width);
          });
          expectNoOverflow();
        });
      }

      // Back on every view's header (spec #580): on a phone the view's icon
      // and the separator leave and Forward is not shown, so Back fits
      // beside every control the header had, "Chronologie" and "Arbre
      // généalogique" cut short rather than pushing a button off the row.
      for (const width of [390, 320]) {
        it(`keeps every view's header, Back among its buttons, inside a ${width}px phone`, () => {
          cy.viewport(width, 700);
          cy.openApp();
          for (const kind of VIEW_KINDS) {
            cy.get("[data-sidebar=trigger]").first().click();
            cy.get(`[data-testid=nav-${kind}]`).click();
            cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
            cy.get("[data-testid=view-back]").should("be.visible");
            cy.get("[data-testid=view-forward]").should("not.exist");
            cy.get("[data-testid=view-back]").closest("header").should(($h) => {
              const header = $h[0].getBoundingClientRect();
              expect(header.right, `${kind}: header right`).to.be.lte(width);
              expect($h[0].scrollWidth, `${kind}: header inside its box`).to.be.lte($h[0].clientWidth + 1);
              const buttons = [...$h[0].querySelectorAll("button")].filter((b) => b.getBoundingClientRect().width > 0);
              // The Graph's and the Family tree's headers wrap on purpose; the others keep one row.
              if (getComputedStyle($h[0]).flexWrap === "nowrap")
                for (const b of buttons) {
                  const r = b.getBoundingClientRect();
                  expect(r.top, `${kind}: ${b.getAttribute("aria-label") ?? b.textContent} on the header's row`).to.be.gte(header.top - 1);
                  expect(r.bottom, `${kind}: ${b.getAttribute("aria-label") ?? b.textContent} on the header's row`).to.be.lte(header.bottom + 1);
                }
              for (const b of buttons) expect(b.getBoundingClientRect().right, `${kind}: ${b.getAttribute("aria-label") ?? b.textContent} right`).to.be.lte(width);
            });
            expectNoOverflow();
          }
        });
      }

      // Two Panes on a landscape tablet, each a whole-pane view with Back and
      // Forward beside its controls: the Timeline's and the Map's headers,
      // the fullest, stay inside their half.
      it("keeps the Timeline's and the Map's headers inside two Panes on a tablet", () => {
        cy.viewport(1024, 768);
        cy.openApp();
        cy.openDoc("Endurance in trials");
        cy.get("[data-testid=pane][data-pane=0] [data-testid=pane-open-other]").click();
        cy.get("[data-testid=panes]").should("have.attr", "data-count", "2");
        cy.get("[data-testid=nav-map]").click();
        cy.get("[data-testid=pane][data-pane=1] [data-testid=map]").should("exist");
        cy.get("[data-testid=pane][data-pane=0] [data-testid=doc-title]").click();
        cy.get("[data-testid=nav-timeline]").click();
        cy.get("[data-testid=pane][data-pane=0] [data-testid=timeline]").should("exist");
        cy.get("[data-testid=view-forward]").should("have.length", 2);
        // A Pane does not clip its header: a control pushed past its end would
        // slide under the other Pane, so each header must hold its controls.
        cy.get("[data-testid=view-back]").each(($b) => cy.wrap($b.closest("header")).should(($h) => expectControlsInside($h[0])));
        expectNoOverflow();
        // The layout is kept per Device: leave one Pane for the next test.
        cy.get("[data-testid=pane-close]").first().click();
        cy.get("[data-testid=panes]").should("have.attr", "data-count", "1");
      });

      // Two Panes near their narrowest (MIN_PANE, 320px each): a 900px window
      // with the sidebar open. The Timeline's and the Map's headers give way
      // by their own width, every button inside and the title still shown.
      it("keeps the Timeline's and the Map's headers inside two Panes at their narrowest", () => {
        cy.viewport(900, 768);
        cy.openApp();
        cy.get("[data-slot=sidebar]").should("have.attr", "data-state", "expanded");
        cy.openDoc("Endurance in trials");
        cy.get("[data-testid=pane][data-pane=0] [data-testid=pane-open-other]").click();
        cy.get("[data-testid=panes]").should("have.attr", "data-count", "2");
        cy.get("[data-testid=pane]").each(($p) => expect($p[0].getBoundingClientRect().width, "a Pane near its narrowest").to.be.lessThan(340));
        const both = (kind: "timeline" | "map") => {
          for (const i of [1, 0]) {
            // A click in the Pane's title makes it the Pane in use.
            cy.get(`[data-testid=pane][data-pane=${i}]`).find("[data-testid=doc-title], header h1").first().click();
            cy.get(`[data-testid=pane][data-pane=${i}]`).should("have.attr", "data-last-used", "true");
            cy.get(`[data-testid=nav-${kind}]`).click();
            cy.get(`[data-testid=pane][data-pane=${i}] [data-testid=${kind}]`).should("exist");
          }
          cy.get("[data-testid=view-forward]").should("have.length", 2);
          cy.get("[data-testid=view-back]").each(($b) =>
            cy.wrap($b.closest("header")).should(($h) => {
              expectControlsInside($h[0]);
              expect($h[0].querySelector("h1")!.getBoundingClientRect().width, `${kind}: the title shown`).to.be.greaterThan(0);
            }),
          );
          expectNoOverflow();
        };
        both("timeline");
        both("map");
        cy.get("[data-testid=pane-close]").first().click();
        cy.get("[data-testid=panes]").should("have.attr", "data-count", "1");
      });

      // Open in other Pane from the Map's header (spec #580): two Maps side
      // by side on a desktop window, each wide enough for its search box,
      // keep the Pane's own buttons inside their header.
      it("keeps the Map's header, Open in other Pane and Close Pane among its buttons, inside each of two Panes", () => {
        cy.viewport(1400, 900);
        cy.openApp();
        cy.get("[data-testid=nav-map]").click();
        cy.get("[data-testid=pane][data-pane=0] [data-testid=pane-open-other]").click();
        cy.get("[data-testid=pane][data-pane=1] [data-testid=map]").should("exist");
        cy.get("[data-testid=map-search]").should("have.length", 2);
        cy.get("[data-testid=pane] header")
          .should("have.length", 2)
          .each(($h) => cy.wrap($h).should(($h) => expectControlsInside($h[0], "button, h1, input")));
        expectNoOverflow();
        cy.get("[data-testid=pane-close]").first().click();
        cy.get("[data-testid=panes]").should("have.attr", "data-count", "1");
      });

      // The Map's and the Coverage's hints are cut short, not dropped onto a
      // row of their own, where a Pane's header may wrap (spec #580).
      it("keeps the Map's and the Coverage's headers on one row inside two wide Panes", () => {
        cy.viewport(1440, 900);
        cy.openApp();
        cy.get("[data-testid=nav-map]").click();
        cy.get("[data-testid=pane][data-pane=0] [data-testid=pane-open-other]").click();
        cy.get("[data-testid=panes]").should("have.attr", "data-count", "2");
        const oneRow = (kind: string) =>
          cy
            .get("[data-testid=pane] [data-testid=view-back]")
            .should("have.length", 2)
            .each(($b) =>
              cy.wrap($b.closest("header")).should(($h) => {
                expect($h[0].getBoundingClientRect().height, `${kind}: one row`).to.equal(48);
                expectControlsInside($h[0], "button, h1, input");
              }),
            );
        cy.get("[data-testid=map-search]").should("have.length", 2);
        oneRow("map");
        for (const i of [1, 0]) {
          cy.get(`[data-testid=pane][data-pane=${i}] header h1`).click();
          cy.get(`[data-testid=pane][data-pane=${i}]`).should("have.attr", "data-last-used", "true");
          cy.get("[data-testid=nav-coverage]").click();
          cy.get(`[data-testid=pane][data-pane=${i}] [data-testid=coverage-book]`).should("exist");
        }
        oneRow("coverage");
        expectNoOverflow();
        cy.get("[data-testid=pane-close]").first().click();
        cy.get("[data-testid=panes]").should("have.attr", "data-count", "1");
      });

      // Tabs (spec #642): with many tabs and a two-Pane one named after both
      // its pages, each title is cut with an ellipsis, the row scrolls, the +
      // stays at hand, and every tab can be reached.
      it("keeps many tabs with long titles inside their row, every tab reachable", () => {
        cy.viewport(1400, 800);
        cy.openApp();
        cy.openDoc("Endurance in trials");
        cy.get("[data-testid=nav-family-tree]").click({ ctrlKey: true });
        cy.get("[data-testid=panes]").should("have.attr", "data-count", "2");
        cy.get("[data-testid=sidebar-new-tab]").click();
        for (let n = 0; n < 12; n++) cy.get("[data-testid=tab-new]").click();
        cy.get("[data-testid=tab-row] [data-testid=tab]").should("have.length", 14);
        cy.get("[data-testid=tab-row]").should(($r) => expect($r[0].scrollWidth, "the row scrolls").to.be.greaterThan($r[0].clientWidth));
        /** `selector` lies inside `box`'s visible part, give or take a pixel. */
        const inside = (selector: string, box: string) =>
          cy.get(box).then(($b) =>
            cy.get(selector).should(($e) => {
              const b = $b[0].getBoundingClientRect();
              const e = $e[0].getBoundingClientRect();
              expect(e.left, `${selector} starts inside`).to.be.gte(b.left - 1);
              expect(e.right, `${selector} ends inside`).to.be.lte(b.right + 1);
            }),
          );
        inside("[data-testid=tab-new]", "[data-testid=panes]");
        inside("[data-testid=tab][data-tab=13]", "[data-testid=tab-row]");
        cy.get("[data-testid=tab][data-tab=13]").type("{home}");
        cy.get("[data-testid=tab][data-tab=0]").should("have.focus").and("have.attr", "aria-selected", "true");
        inside("[data-testid=tab][data-tab=0]", "[data-testid=tab-row]");
        // The two-Pane tab holds both titles, each inside the tab.
        cy.get("[data-testid=tab][data-tab=0] span.truncate").should(($ts) => {
          expect($ts, "both titles").to.have.length(2);
          const tab = $ts[0].closest("[data-testid=tab]")!.getBoundingClientRect();
          for (const t of $ts) {
            const r = t.getBoundingClientRect();
            expect(r.left, "a title starts inside its tab").to.be.gte(tab.left - 1);
            expect(r.right, "a title ends inside its tab").to.be.lte(tab.right + 1);
          }
        });
        expectNoOverflow();
        cy.get("[data-testid=pane-close]").first().click();
        cy.get("[data-testid=panes]").should("have.attr", "data-count", "1");
      });

      // The search's list (PLAN §53): "Aucune Date que la Chronologie puisse
      // montrer…" and "N'afficher que les résultats pour…" wrap inside it.
      it("keeps the Timeline search's list inside the screen, every line inside it", () => {
        const title = `Cy Search ${"Nebuchadnezzar".repeat(3)}`;
        cy.bridge("create_document", { docType: "character", title, fields: {} });
        cy.viewport(1024, 768);
        cy.openApp();
        cy.get("[data-testid=nav-timeline]").click();
        for (const typed of [title, `${title} zzz`]) {
          cy.get("[data-testid=tl-search]").clear().type(typed);
          cy.get("[data-testid=tl-search-list]").should("be.visible").and("contain", typed);
          cy.get("[data-testid=tl-search-list]").should(($l) => {
            const r = $l[0].getBoundingClientRect();
            expect(r.right, "list right").to.be.lte(1024);
            for (const el of $l[0].querySelectorAll("*")) expect(el.getBoundingClientRect().right, el.textContent ?? "").to.be.lte(r.right + 1);
          });
          expectNoOverflow();
        }
      });

      // No margin of names on a phone (spec #384): the plot takes the full
      // width, the section titles ("Personnages", "Concepts") and every
      // Subject's name inside it, at 390px and 320px.
      for (const width of [390, 320]) {
        it(`draws the Timeline's rows on the full width of a ${width}px phone, every name inside`, () => {
          cy.viewport(width, 700);
          cy.get("[data-sidebar=trigger]").first().click();
          cy.get("[data-testid=nav-timeline]").click();
          cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
          cy.get(subjects("character")).should("have.length.greaterThan", 1);
          cy.get("[data-testid=tl-lane-hide]").should("not.exist");
          fillsWidth("[data-testid=tl-body-plot]", "[data-testid=timeline]");
          cy.get("[data-testid=tl-section-title]").each(($t) => {
            const r = $t[0].getBoundingClientRect();
            expect(r.left, "title left").to.be.gte(0);
            expect(r.right, "title right").to.be.lte(width);
            expect($t[0].scrollWidth, "title inside its box").to.be.lte($t[0].clientWidth + 1);
          });
          expectNoOverflow();
        });
      }

      // A folded section is one line with its count, "Personnages · 12" in
      // French (spec #384), and stays inside a narrow phone.
      it("folds a Timeline section to its title and count, inside a 320px phone", () => {
        cy.viewport(320, 700);
        cy.get("[data-sidebar=trigger]").first().click();
        cy.get("[data-testid=nav-timeline]").click();
        cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
        const title = "[data-testid=tl-section][data-kind=character] [data-testid=tl-section-title]";
        cy.get(title).click();
        const name = lang === "fr" ? "Personnages" : "People";
        cy.get(title)
          .invoke("text")
          .should("match", new RegExp(`^${name} · \\d+$`));
        cy.get(title).should(($t) => {
          const r = $t[0].getBoundingClientRect();
          expect(r.right, "title right").to.be.lte(320);
          expect($t[0].scrollWidth, "title inside its box").to.be.lte($t[0].clientWidth + 1);
        });
        expectNoOverflow();
        // Open again, for the cases after this one (a Device setting).
        cy.get(title).click().should("have.attr", "aria-expanded", "true");
      });

      // The picked Lane on a phone (spec #444): a sheet from the bottom, at
      // most half the screen, the Timeline usable above it, and "Zoomer sur
      // ses années" beside "Ouvrir la page" and "Masquer" wrapping inside it.
      it("opens the picked Lane in a bottom sheet on a phone, its actions inside it", () => {
        cy.get("[data-sidebar=trigger]").first().click();
        cy.get("[data-testid=nav-timeline]").click();
        cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
        cy.docByTitle("David").then((david) => {
          cy.get(`${laneOf(david.id)} [data-testid=tl-subject-name]`).click();
          cy.get(pickSheet).should("have.attr", "data-lane", david.id);
        });
        cy.get("[data-testid=tl-pick-hide]").should("be.visible");
        cy.get("[data-testid=tl-pick-zoom]").should("be.visible");
        cy.get("[data-testid=tl-pick-hub]").should("be.visible");
        cy.get("[data-testid=tl-pick-sheet]").should(($s) => {
          const r = $s[0].getBoundingClientRect();
          const win = $s[0].ownerDocument.defaultView!;
          expect(r.height, "sheet height").to.be.lte(win.innerHeight / 2);
          expect(r.bottom, "sheet bottom").to.be.lte(win.innerHeight);
          expect(r.left, "sheet left").to.be.gte(0);
          expect(r.right, "sheet right").to.be.lte(win.innerWidth);
        });
        // The Timeline stays above it, with room to use.
        cy.get("[data-testid=timeline]").should(($t) => {
          const t = $t[0].getBoundingClientRect();
          const s = $t[0].ownerDocument.querySelector("[data-testid=tl-pick-sheet]")!.getBoundingClientRect();
          expect(t.bottom, "Timeline above the sheet").to.be.lte(s.top + 1);
          expect(t.height, "Timeline height").to.be.greaterThan(150);
        });
        cy.get("[data-testid=tl-pick-actions] button").each(($b) => {
          const b = $b[0].getBoundingClientRect();
          const box = $b[0].closest("[data-testid=tl-pick-sheet]")!.getBoundingClientRect();
          expect(b.right, "action inside the sheet").to.be.lte(box.right);
          expect(b.left, "action inside the sheet").to.be.gte(box.left);
          expect($b[0].scrollWidth, "label inside its button").to.be.lte($b[0].clientWidth + 1);
        });
        expectNoOverflow();
      });

      // The picked Event's card on a phone (spec #445): in the bottom sheet,
      // a long title wrapping, "En vie alors" and "environ 100 ans" beside a
      // long name, "Ouvrir la page" inside it.
      it("opens the picked Event's card in a bottom sheet on a phone, its rows wrapping inside it", () => {
        const title = "The long assembly of the elders at the gate of the city before the flood";
        const name = "Methuselah the Elder, Son of Enoch and Grandfather of Noah";
        cy.bridge("create_document", { docType: "character", title: name, fields: { born: "4600 BCE", died: "4400 BCE" } });
        cy.bridge("create_document", { docType: "event", title, fields: { start: "4500 BCE" } });
        cy.openApp();
        cy.get("[data-sidebar=trigger]").first().click();
        cy.get("[data-testid=nav-timeline]").click();
        cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
        cy.docByTitle(title).then((ev) => {
          // Alone on the Events Lane, centuries before any other Date.
          cy.get(`${eventsLane} [data-testid=tl-mark][data-doc=${ev.id}]`).click({
            force: true,
          });
          cy.get(eventSheet).should("have.attr", "data-event", ev.id);
        });
        cy.get("[data-testid=tl-event-alive-item]").should("have.length", 1).and("have.attr", "data-age", "100");
        cy.get("[data-testid=tl-event-hub]").should("be.visible");
        cy.get("[data-testid=tl-pick-sheet]").should(($s) => {
          const r = $s[0].getBoundingClientRect();
          const win = $s[0].ownerDocument.defaultView!;
          expect(r.height, "sheet height").to.be.lte(win.innerHeight / 2);
          expect(r.bottom, "sheet bottom").to.be.lte(win.innerHeight);
          expect(r.left, "sheet left").to.be.gte(0);
          expect(r.right, "sheet right").to.be.lte(win.innerWidth);
        });
        cy.get("[data-testid=timeline]").should(($t) => {
          const t = $t[0].getBoundingClientRect();
          const s = $t[0].ownerDocument.querySelector("[data-testid=tl-pick-sheet]")!.getBoundingClientRect();
          expect(t.bottom, "Timeline above the sheet").to.be.lte(s.top + 1);
          expect(t.height, "Timeline height").to.be.greaterThan(150);
        });
        // The title and the rows wrap rather than run past the sheet.
        cy.get("[data-testid=tl-event-title], [data-testid=tl-event-alive], [data-testid=tl-event-actions] button").each(
          ($el) => {
            const r = $el[0].getBoundingClientRect();
            const box = $el[0].closest("[data-testid=tl-pick-sheet]")!.getBoundingClientRect();
            expect(r.right, "inside the sheet").to.be.lte(box.right);
            expect(r.left, "inside the sheet").to.be.gte(box.left);
            expect($el[0].scrollWidth, "text inside its box").to.be.lte($el[0].clientWidth + 1);
          },
        );
        expectNoOverflow();
      });

      // "Alive then" with a Born that is a range (#659): "peut-être,
      // jusqu’à 20 ans" beside a long name wraps inside the sheet.
      it("keeps a perhaps-alive entry of the picked Event's card inside the sheet on a phone", () => {
        const name = "Baruch the Scribe, Son of Neriah, Who Wrote at the Mouth of Jeremiah";
        cy.bridge("create_document", { docType: "character", title: name, fields: { born: "4640–4610 BCE", died: "4560 BCE" } });
        cy.bridge("create_document", { docType: "event", title: "Cy Scroll begun", fields: { start: "4620 BCE" } });
        cy.openApp();
        cy.get("[data-sidebar=trigger]").first().click();
        cy.get("[data-testid=nav-timeline]").click();
        cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
        cy.docByTitle("Cy Scroll begun").then((ev) => {
          cy.get(`${eventsLane} [data-testid=tl-mark][data-doc=${ev.id}]`).click({ force: true });
          cy.get(eventSheet).should("have.attr", "data-event", ev.id);
        });
        cy.get("[data-testid=tl-event-alive-item]").should("have.length", 1).and("have.attr", "data-perhaps", "true");
        cy.get("[data-testid=tl-event-alive], [data-testid=tl-event-alive-item]").each(($el) => {
          const r = $el[0].getBoundingClientRect();
          const box = $el[0].closest("[data-testid=tl-pick-sheet]")!.getBoundingClientRect();
          expect(r.right, "inside the sheet").to.be.lte(box.right);
          expect(r.left, "inside the sheet").to.be.gte(box.left);
          expect($el[0].scrollWidth, "text inside its box").to.be.lte($el[0].clientWidth + 1);
        });
        expectNoOverflow();
      });

      // A hidden Subject with a long title in the hidden entry's list of
      // Lanes, beside "Personnage" and "Afficher" on a 320px phone: the title
      // takes the ellipsis, the row stays inside the popover.
      it("keeps the filter row's list of hidden Lanes inside a narrow phone", () => {
        const title = "Nebuchadnezzar the Second, King of Babylon and Conqueror of Jerusalem";
        cy.bridge("create_document", { docType: "character", title, fields: { born: "c. 630 BCE" } });
        cy.openApp();
        cy.viewport(320, 640);
        cy.get("[data-sidebar=trigger]").first().click();
        cy.get("[data-testid=nav-timeline]").click();
        cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
        cy.docByTitle(title).then((d) => {
          // Hidden from its picked Lane, in the sheet on a phone.
          cy.get(`${laneOf(d.id)} [data-testid=tl-subject-name]`).click({ force: true });
          cy.get(`${pickSheet} [data-testid=tl-pick-hide]`).click();
          cy.get(laneOf(d.id)).should("not.exist");
        });
        cy.get("[data-testid=tl-active-hidden-open]").click();
        cy.get("[data-testid=tl-hidden-lanes]").scrollIntoView().should("be.visible");
        cy.get("[data-testid=tl-hidden-show]").should("be.visible");
        expectNoOverflow();
        cy.get("[data-slot=popover-content]").should(($p) => {
          const r = $p[0].getBoundingClientRect();
          expect(r.left, "popover left").to.be.gte(0);
          expect(r.right, "popover right").to.be.lte(320);
        });
        cy.get("[data-testid=tl-hidden-show]").should(($b) => {
          const r = $b[0].getBoundingClientRect();
          expect(r.right, "Show right").to.be.lte(320);
        });
      });

      // Set location's coordinates field (#430) takes the dialog's full width
      // on a phone, and its longest message (« La latitude va de -90 à 90 et la
      // longitude de -180 à 180. ») wraps under it.
      for (const width of [390, 320]) {
        it(`keeps Set location's coordinates field and its message inside a ${width}px phone`, () => {
          cy.viewport(width, 740);
          cy.openApp();
          cy.openDoc("Corinth");
          cy.get("[data-testid=set-location-open]").click();
          cy.get("[data-testid=set-location]").should("be.visible");
          fillsWidth("[data-testid=set-location-coords]", "[data-testid=set-location]");
          expectNoOverflow();
          cy.get("[data-testid=set-location-coords]").clear().type("95, 400{enter}");
          cy.get("[data-testid=set-location-coords-error]").should("be.visible");
          fillsWidth("[data-testid=set-location-coords]", "[data-testid=set-location]");
          expectNoOverflow();
        });
      }

      // With its map, the field and its message, Set location is taller than a
      // small phone: it scrolls, so Use this location stays within reach.
      it("keeps Set location's Use this location within reach on a 375×667 phone", () => {
        cy.viewport(375, 667);
        cy.openApp();
        cy.openDoc("Corinth");
        cy.get("[data-testid=set-location-open]").click();
        cy.get("[data-testid=set-location-coords]").clear().type("95, 400{enter}");
        cy.get("[data-testid=set-location-coords-error]").should("be.visible");
        cy.get("[role=dialog]").should(($d) => {
          const r = $d[0].getBoundingClientRect();
          expect(r.top, "the dialog starts on screen").to.be.gte(0);
          expect(r.bottom, "the dialog ends on screen").to.be.lte(667);
        });
        cy.get("[data-testid=set-location-use]").scrollIntoView();
        cy.get("[data-testid=set-location-use]").should(($b) => {
          const r = $b[0].getBoundingClientRect();
          expect(r.top, "the button's top on screen").to.be.gte(0);
          expect(r.bottom, "the button's bottom on screen").to.be.lte(667);
        });
        expectNoOverflow();
      });

      // Without WebGL2 a Place's page says why in its small map's box, and Set
      // location says it in its map's place (#431), both longer in French.
      for (const width of [390, 320]) {
        it(`keeps the small maps' "cannot be drawn" messages inside a ${width}px phone`, () => {
          cy.viewport(width, 740);
          cy.openApp();
          withoutWebGL2();
          cy.openDoc("Corinth");
          cy.get("[data-testid=hub-map-cannot-draw]").scrollIntoView().should("be.visible");
          cy.get("[data-testid=hub-map]").should(($b) => {
            expect($b[0].scrollHeight, "the message fits its box").to.be.lte($b[0].clientHeight);
          });
          expectNoOverflow();
          cy.get("[data-testid=set-location-open]").click();
          cy.get("[data-testid=set-location-map-cannot-draw]").should("be.visible");
          fillsWidth("[data-testid=set-location-coords]", "[data-testid=set-location]");
          expectNoOverflow();
        });
      }

      // Without WebGL2 the Map page explains why at length (« La Carte ne peut
      // pas être dessinée ici ») and lists the Places and Journeys (#424).
      for (const width of [390, 320]) {
        it(`keeps the Map page that cannot draw the map inside a ${width}px screen`, () => {
          cy.viewport(width, 740);
          cy.openApp();
          withoutWebGL2();
          cy.get("[data-sidebar=trigger]").first().click();
          cy.get("[data-testid=nav-map]").click();
          cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
          cy.get("[data-testid=map-cannot-draw-why]").should("be.visible");
          cy.get("[data-testid=map-cannot-draw-journey]").should("have.length.greaterThan", 0);
          cy.get("[data-testid=map-cannot-draw]").should(($p) => {
            expect($p[0].scrollWidth, "no sideways scroll").to.be.lte($p[0].clientWidth);
          });
          expectNoOverflow();
        });
      }

      // The Map's filter row on a computer, at the narrowest its row can be
      // (« Seulement les Lieux mentionnés »), each popover, and, once Period is
      // opened, the time slider, its track between the two years it spans
      // ("4027 av. n. è." … "96 de n. è.").
      it("keeps the Map's filter row, its popovers and slider inside a narrow window", () => {
        cy.viewport(600, 760);
        cy.openApp();
        cy.get("[data-sidebar=trigger]").first().click();
        cy.get("[data-testid=nav-map]").click();
        cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
        cy.get("[data-testid=map-filter-row]").should("be.visible");
        cy.get("[data-testid=map-filter]").should("not.exist");
        expectNoOverflow();
        for (const id of ["period-places", "map-tags", "map-books", "map-journeys"]) {
          cy.get(`[data-testid=${id}]`).click();
          cy.get("[data-slot=popover-content]").should(($p) => {
            const r = $p[0].getBoundingClientRect();
            expect(r.left, `${id} popover left`).to.be.gte(0);
            expect(r.right, `${id} popover right`).to.be.lte(600);
          });
          expectNoOverflow();
          cy.closePopover();
          cy.get(`[data-testid=${id}]`).should("have.focus");
        }
        cy.get("[data-testid=period]").click();
        cy.closePopover();
        cy.get("[data-testid=period-slider]").should("be.visible");
        cy.get("[data-testid=period-slider-from]").focus().type("{pageup}");
        cy.get("[data-testid=period-clear]").should("be.visible");
        expectNoOverflow();
      });

      // The Map's row on a phone (ticket #538): Filter, then every active
      // filter on one line that scrolls sideways (« Seulement les Lieux
      // mentionnés », "1 non daté non affiché"); the sheet with every filter;
      // and the time slider under the row.
      for (const width of [390, 320]) {
        it(`keeps the Map's filter row, its sheet and slider inside a ${width}px phone`, () => {
          const long = `Vallée de ${"Josaphat ".repeat(6)}`.trim();
          cy.bridge("create_document", { docType: "place", title: long, fields: {} });
          cy.viewport(width, 700);
          cy.openApp();
          cy.get("[data-sidebar=trigger]").first().click();
          cy.get("[data-testid=nav-map]").click();
          cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
          cy.get("[data-testid=map-filter]").should("be.visible");
          expectNoOverflow();
          cy.get("[data-testid=map-filter]").click();
          const sheet = "[data-testid=map-filter-sheet]";
          cy.get(sheet).find("[data-testid=period-from]").type("1100");
          cy.get(sheet).find("[data-testid=period-to]").type("1");
          cy.get(sheet).find("[data-testid=period-to-era]").click();
          cy.get(sheet).find("[data-testid=period-places-search]").type("Josaphat");
          cy.get(sheet).find("[data-testid=period-place-option]").first().click();
          cy.get(sheet).find("[data-testid=tl-filter-tags] [data-value]").first().click();
          cy.get(sheet).find("[data-testid=map-filter-books] button").each(($b, i) => i < 3 && cy.wrap($b).click());
          cy.get(sheet).find("[data-testid=map-mentioned-only]").click();
          expectNoOverflow();
          cy.get(sheet).find("[data-testid=map-filter-clear]").scrollIntoView().should("be.visible");
          cy.get(sheet).should(($s) => {
            const r = $s[0].getBoundingClientRect();
            expect(r.right, "sheet right").to.be.lte(width);
            for (const el of $s[0].querySelectorAll("button, input, label, p")) {
              const b = el.getBoundingClientRect();
              expect(b.right, `${el.textContent} inside the sheet`).to.be.lte(r.right);
            }
          });
          cy.get("body").type("{esc}");
          cy.get(sheet).should("not.exist");
          cy.get("[data-testid=map-filter]").should("have.focus");
          cy.get("[data-testid=map-active-line]").should(($l) => {
            const line = $l[0].getBoundingClientRect();
            expect(line.right, "line right").to.be.lte(width);
            expect($l[0].scrollWidth, "scrolls sideways").to.be.greaterThan($l[0].clientWidth);
            const entries = [...$l[0].querySelectorAll("[data-entry]")].map((e) => e.getBoundingClientRect());
            expect(entries.length, "entries").to.be.greaterThan(5);
            expect(new Set(entries.map((r) => r.top)).size, "one line").to.equal(1);
            for (const r of entries) expect(r.width, "entry inside the line").to.be.lte(line.width);
          });
          cy.get("[data-testid=period-slider]").should(($s) => {
            expect($s[0].getBoundingClientRect().right, "slider right").to.be.lte(width);
          });
          expectNoOverflow();
        });
      }

      // The Map's search on a phone (ticket #540): the row's search button
      // opens the box over the row; its list ("Filtré", « Aucune position sur
      // la Carte », « Aucun Lieu ne correspond à … », « N’afficher que les
      // résultats pour « … » ») stays on screen, a long name cut; then
      // "Only matches for …" is an entry on the active line.
      for (const width of [390, 320]) {
        it(`keeps the Map's search and its list inside a ${width}px phone`, () => {
          const long = `Vallée de ${"Josaphat ".repeat(6)}`.trim();
          cy.bridge("create_document", { docType: "place", title: long, fields: { lat: 31.78, lon: 35.24 } });
          cy.bridge("create_document", { docType: "place", title: `${long} sans position`, fields: {} });
          cy.viewport(width, 700);
          cy.openApp();
          cy.get("[data-sidebar=trigger]").first().click();
          cy.get("[data-testid=nav-map]").click();
          cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
          cy.get("[data-testid=map-search-open]").should("be.visible");
          expectNoOverflow();
          cy.get("[data-testid=map-search-open]").click();
          cy.get("[data-testid=map-search]").should("have.focus");
          expectNoOverflow();
          for (const typed of ["Josaphat", "Josaphat zzz"]) {
            cy.get("[data-testid=map-search]").clear().type(typed);
            cy.get("[data-testid=map-search-list]").should("contain", typed).and(($l) => {
              const r = $l[0].getBoundingClientRect();
              expect(r.left, "list left").to.be.gte(0);
              expect(r.right, "list right").to.be.lte(width);
              expect($l[0].scrollWidth, "no sideways scroll").to.be.lte($l[0].clientWidth);
            });
            expectNoOverflow();
          }
          cy.get("[data-testid=map-search]").clear().type("Josaphat");
          cy.get("[data-testid=map-search-option]").should("have.length", 2);
          cy.get("[data-testid=map-search-only]").click();
          cy.get("[data-testid=map-search-open]").should("have.focus");
          cy.get("[data-testid=map-active-line] [data-testid=map-active-title]").should(($e) => {
            expect($e[0].getBoundingClientRect().right, "entry right").to.be.lte(width);
          });
          expectNoOverflow();
        });
      }

      // The Places chosen with the Period sit on its row as chips beside
      // "Lieux", and a pin card lists "Personnages ici" over the map.
      // At 600px: narrower, the row is a phone's (above).
      it("keeps the Period's Place chips and a pin card inside the screen", () => {
        cy.viewport(600, 844);
        cy.openApp();
        cy.get("[data-sidebar=trigger]").first().click();
        cy.get("[data-testid=nav-map]").click();
        cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
        for (const title of ["Jerusalem", "Bethlehem", "Mount Sinai"]) {
          cy.get("[data-testid=period-places]").click();
          cy.get("[data-testid=period-places-search]").clear().type(title);
          cy.docByTitle(title).then((p) =>
            cy.get(`[data-testid=period-place-option][data-id="${p.id}"]`).click(),
          );
          expectNoOverflow();
          cy.get("body").type("{esc}");
          // Closed for good: as it goes it hands the focus back to its button,
          // which would close the next popover were it already open.
          cy.get("[data-testid=period-places-search]").should("not.exist");
        }
        cy.get("[data-testid=period-place]").should("have.length", 3);
        cy.get("[data-testid=period]").click();
        cy.get("[data-testid=period-from]").type("1100");
        cy.get("[data-testid=period-to]").type("1000");
        cy.get("body").type("{esc}");
        // Out of the Cluster it leads with Bethlehem at a phone's zoom (PLAN §48).
        revealPin("Jerusalem");
        cy.docByTitle("Jerusalem").then((p) =>
          cy.get(`[data-testid=map] [data-testid=map-pin][data-id="${p.id}"] .map-pin`).click({ force: true }),
        );
        cy.get("[data-testid=map-pin-card]").should("be.visible");
        expectNoOverflow();
      });

      // A Place's card on the Map (PLAN §48) is a sheet on a phone: the kind,
      // the Dates (« Détruit »), the height (« environ 740 m au-dessus du
      // niveau de la mer ») and « Ouvrir la page », at 390px and 320px.
      for (const width of [390, 320]) {
        it(`keeps the Map's card of a Place inside a ${width}px phone`, () => {
          cy.viewport(width, 700);
          cy.openApp();
          cy.get("[data-sidebar=trigger]").first().click();
          cy.get("[data-testid=nav-map]").click();
          cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
          revealPin("Jerusalem");
          cy.docByTitle("Jerusalem").then((p) =>
            cy.get(`[data-testid=map] [data-testid=map-pin][data-id="${p.id}"] .map-pin`).click({ force: true }),
          );
          cy.get("[data-testid=map-pin-card]").should("have.attr", "data-layout", "sheet");
          cy.get("[data-testid=map-pin-card-height]").should("be.visible");
          cy.get("[data-testid=map-pin-card-open]").should("be.visible");
          expectNoOverflow();
          // Its parts in full (#437): the Events, the Characters with how
          // they are tied (« Décès ici · 14 Nisan 33 CE »), the mentions.
          cy.get("[data-testid=map-pin-card-more][data-part=events]").click();
          cy.get("[data-testid=map-pin-card-event]").should("have.length", 7);
          cy.get("[data-testid=map-pin-card-tie]").should("have.length.greaterThan", 0);
          cy.get("[data-testid=map-pin-card-mention-count]").should("exist");
          expectNoOverflow();
        });
      }

      // Measuring from a Place's card (spec #562): « Mesurer d’ici » on the
      // card, then the measure, a sheet on a phone: its line of help (« Choisissez
      // un autre Lieu ou un point de la Carte pour mesurer depuis Jerusalem. »),
      // then « De Jerusalem à Bethlehem », « … km à vol d’oiseau » and the
      // height, at 390px and 320px.
      for (const width of [390, 320]) {
        it(`keeps the Map's measure inside a ${width}px phone`, () => {
          cy.viewport(width, 700);
          cy.openApp();
          cy.get("[data-sidebar=trigger]").first().click();
          cy.get("[data-testid=nav-map]").click();
          cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
          revealPin("Jerusalem");
          cy.docByTitle("Jerusalem").then((p) =>
            cy.get(`[data-testid=map] [data-testid=map-pin][data-id="${p.id}"] .map-pin`).click({ force: true }),
          );
          cy.get("[data-testid=map-pin-card-measure]").should("be.visible");
          expectNoOverflow();
          cy.get("[data-testid=map-pin-card-measure]").click();
          cy.get("[data-testid=map-measure]").should("have.attr", "data-layout", "sheet");
          cy.get("[data-testid=map-measure-help]").should("be.visible");
          expectNoOverflow();
          revealPin("Bethlehem");
          cy.docByTitle("Bethlehem").then((p) =>
            cy.get(`[data-testid=map] [data-testid=map-pin][data-id="${p.id}"] .map-pin`).click({ force: true }),
          );
          cy.get("[data-testid=map-measure-distance]").should("be.visible");
          cy.get("[data-testid=map-measure-height]").should("be.visible");
          expectNoOverflow();
        });
      }

      // A Place whose main site is uncertain (#546): the legend's dashed pin
      // (« Certitude », « Site incertain ») and its card's words (« Certitude
      // du site principal : Incertain, selon la liste des lieux bibliques »),
      // at 390px and 320px.
      for (const width of [390, 320]) {
        it(`keeps an uncertain site's legend entry and card inside a ${width}px phone`, () => {
          cy.viewport(width, 700);
          cy.openApp();
          cy.get("[data-sidebar=trigger]").first().click();
          cy.get("[data-testid=nav-map]").click();
          cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
          // Emmaus's site is uncertain, says the list; out of its Cluster, its pin is dashed.
          revealPin("Emmaus");
          cy.get("[data-testid=map-panel-open]").click();
          cy.get("[data-testid=map-legend-uncertain]").should("be.visible");
          expectNoOverflow();
          cy.get("[data-testid=map-panel-close]").click();
          cy.docByTitle("Emmaus").then((p) =>
            cy.get(`[data-testid=map] [data-testid=map-pin][data-id="${p.id}"] .map-pin`).click({ force: true }),
          );
          cy.get("[data-testid=map-pin-card]").should("have.attr", "data-layout", "sheet");
          cy.get("[data-testid=map-pin-card-certainty]").should("be.visible");
          expectNoOverflow();
        });
      }

      // An uncertain Place's other possible sites (#417): the card, a sheet on
      // a phone, names the one clicked with Open page, and says how many are
      // off screen (« 1 autre site possible est hors de l’écran »), at 390px and 320px.
      for (const width of [390, 320]) {
        it(`keeps the card's possible-site lines inside a ${width}px phone`, () => {
          // Emmaus with a site of the user's own beside it, and one far off screen.
          cy.restartEngine({
            "Places/emmaus.md":
              '---\nid: 01M2B7Q4J3EM8X5T2V9KD7GNAC\ntype: place\ntitle: "Emmaus"\nkind: settlement\nlat: 31.7929\nlon: 35.1642\n' +
              'modern_name: "Qalunya"\nbible_place: ae7274b\n' +
              'possible_sites: ["Khirbet el Kanisa beside Abu Ghosh (31.795, 35.17)", "Far east (31.8, 44)"]\n---\nA test copy.\n',
          });
          cy.viewport(width, 700);
          cy.openApp();
          cy.get("[data-sidebar=trigger]").first().click();
          cy.get("[data-testid=nav-map]").click();
          cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
          revealPin("Emmaus");
          cy.docByTitle("Emmaus").then((p) =>
            cy.get(`[data-testid=map] [data-testid=map-pin][data-id="${p.id}"] .map-pin`).click({ force: true }),
          );
          cy.get("[data-testid=map-pin-card]").should("have.attr", "data-layout", "sheet");
          cy.get("[data-testid=map] [data-testid=map-site][data-name^='Khirbet'] .map-site-ring").click({ force: true });
          cy.get("[data-testid=map-pin-card-site]").should("be.visible");
          cy.get("[data-testid=map-pin-card-sites-away]").should("be.visible");
          expectNoOverflow();
        });
      }

      // Show on map goes to a Place a filter hides (#441): its card, a sheet
      // on a phone, says so (« Masqué par un filtre, affiché tant que cette
      // fiche est ouverte »), at 390px and 320px.
      for (const width of [390, 320]) {
        it(`keeps the "hidden by a filter" line of a Place's card inside a ${width}px phone`, () => {
          cy.viewport(width, 700);
          cy.openApp();
          cy.get("[data-sidebar=trigger]").first().click();
          cy.get("[data-testid=nav-map]").click();
          cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
          cy.get("[data-testid=map-filter]").click();
          const sheet = "[data-testid=map-filter-sheet]";
          cy.get(sheet).find("[data-testid=period-places-search]").type("Jerusalem");
          cy.docByTitle("Jerusalem").then((p) =>
            cy.get(sheet).find(`[data-testid=period-place-option][data-id="${p.id}"]`).click(),
          );
          cy.get("body").type("{esc}");
          cy.get(sheet).should("not.exist");
          cy.openDoc("Rome");
          cy.get("[data-testid=hub-map]").scrollIntoView().click();
          cy.get("[data-testid=map-pin-card]").should("have.attr", "data-layout", "sheet");
          cy.get("[data-testid=map-pin-card-hidden]").should("be.visible");
          expectNoOverflow();
        });
      }

      // Show Places on map (#563): the page's menu on a phone (« Voir les
      // Lieux sur la carte »), then the Map's strip with a long page name
      // (« Lieux de … »), the count of Places with no position (« 1 sans
      // position ») and their list, wrapping at 390px and 320px.
      for (const width of [390, 320]) {
        it(`keeps the strip of a page's Places on the Map inside a ${width}px phone`, () => {
          cy.restartEngine({
            "Places/lystra.md": '---\ntype: place\ntitle: "Lystra"\n---\n',
            "Notes/long.md":
              '---\ntype: note\ntitle: "Paul and Barnabas on the first missionary journey through Galatia"\n---\n' +
              "[[Jerusalem]], [[Antioch]] and [[Lystra]].\n",
          });
          cy.bridge("set_language", { lang });
          cy.viewport(width, 700);
          cy.openApp();
          cy.openDoc("Paul and Barnabas");
          cy.get("[data-testid=doc-more]").click();
          cy.get("[data-testid=doc-places-map]").click();
          mapSettled();
          cy.get("[data-testid=map-places-unplaced]").click();
          cy.get("[data-testid=map-places-unplaced-item]").should("be.visible");
          cy.get("[data-testid=map-places-close]").should("be.visible");
          expectNoOverflow();
        });
      }

      // Show Places on map on a Chapter's page (#564): one more button in
      // its header beside Up, Previous and Next, then the strip with a long
      // Book name (« Lieux de 1 Thessaloniciens 5 »), at 390px and 320px.
      for (const width of [390, 320]) {
        it(`keeps a Chapter's header and the strip of its Places on the Map inside a ${width}px phone`, () => {
          cy.restartEngine({
            "Notes/thessalonica.md":
              '---\ntype: note\ntitle: "Watchful"\n---\nFrom [[Corinth]] to [[Jerusalem]] (1Th 5:6).\n',
          });
          cy.bridge("set_language", { lang });
          cy.viewport(width, 700);
          cy.openApp();
          cy.palette(">verse");
          cy.get("[data-testid=palette] [cmdk-item][data-value='nav.passage']").click();
          cy.get("[data-testid=goto-passage] input").type("1Th 5{enter}");
          cy.get("[data-testid=hub-places-map]").should("be.visible").and("have.attr", "aria-disabled", "false");
          expectNoOverflow();
          cy.get("[data-testid=hub-places-map]").click();
          mapSettled();
          cy.get("[data-testid=map-places-of-title]").should("contain", "5");
          cy.get("[data-testid=map-places-close]").should("be.visible");
          expectNoOverflow();
        });
      }

      // A Cluster's list on the Map (PLAN §48), where pins still overlap at
      // the closest zoom: a sheet on a phone (« Lieux réunis avec Jerusalem »,
      // « Fermer la liste »), with a Place's long name and its kind, at 390px
      // and 320px.
      for (const width of [390, 320]) {
        it(`keeps a Cluster's list on the Map inside a ${width}px phone`, () => {
          cy.viewport(width, 700);
          cy.restartEngine({
            "Places/zion.md":
              '---\ntype: place\ntitle: "Zion, the stronghold of David on the south-eastern hill"\nkind: site\nlat: 31.7767\nlon: 35.2342\n---\n',
          });
          cy.bridge("set_language", { lang });
          cy.openApp();
          cy.get("[data-sidebar=trigger]").first().click();
          cy.get("[data-testid=nav-map]").click();
          cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
          mapSettled();
          openClusterList("Zion, the stronghold of David on the south-eastern hill");
          cy.get("[data-testid=map-cluster-list]").should("have.attr", "data-layout", "sheet");
          cy.get("[data-testid=map-cluster-item]").should("have.length.greaterThan", 1);
          expectNoOverflow();
        });
      }

      // A Cluster's Event list on the Map (PLAN §48), in a Period: a sheet on
      // a phone (« Événements à Jerusalem +3 »), each Event with its Place,
      // one with a long title, at 390px and 320px.
      for (const width of [390, 320]) {
        it(`keeps a Cluster's Event list on the Map inside a ${width}px phone`, () => {
          cy.viewport(width, 700);
          cy.restartEngine({
            "Events/dedication.md":
              '---\ntype: event\ntitle: "The dedication of the house of the LORD with the ark brought up from the city of David"\nstart: "1027 BCE"\nplace: "[[Jerusalem]]"\n---\n',
          });
          cy.bridge("set_language", { lang });
          cy.openApp();
          cy.get("[data-sidebar=trigger]").first().click();
          cy.get("[data-testid=nav-map]").click();
          cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
          mapSettled();
          cy.get("[data-testid=map-filter]").click();
          const sheet = "[data-testid=map-filter-sheet]";
          cy.get(sheet).find("[data-testid=period-from]").type("1100");
          cy.get(sheet).find("[data-testid=period-to]").type("1000");
          cy.get("body").type("{esc}");
          cy.get(sheet).should("not.exist");
          cy.docByTitle("Jerusalem").then((p) =>
            cy.get(`[data-testid=map] [data-testid=map-cluster-events][data-ids~="${p.id}"]`).click({ force: true }),
          );
          cy.get("[data-testid=map-cluster-list][data-list=events]").should("have.attr", "data-layout", "sheet");
          cy.get("[data-testid=map-cluster-event]").should("have.length.greaterThan", 1);
          expectNoOverflow();
        });
      }

      // The Journeys list and the follow panel on the Map (spec #544), a sheet
      // on a phone: « Suivre », « Précédente » / « Suivante », « Modifier les
      // Étapes », Troas's « Non tracée : … » and, at Corinth, « 1 193 km depuis
      // Antioch, la dernière Étape tracée » with its two Events, at 390px and 320px.
      for (const width of [390, 320]) {
        it(`keeps the Journeys list and the follow panel on the Map inside a ${width}px phone`, () => {
          cy.viewport(width, 700);
          cy.openApp();
          cy.get("[data-sidebar=trigger]").first().click();
          cy.get("[data-testid=nav-map]").click();
          cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
          mapSettled();
          cy.get("[data-testid=map-journeys]").click();
          cy.get("[data-testid=map-journey]").should("have.length.greaterThan", 1);
          expectNoOverflow();
          cy.get("[data-testid=map-journey-follow][data-id=01M2A0J100000000000000000J1]").click();
          cy.get("[data-testid=map-follow]").should("have.attr", "data-layout", "sheet");
          cy.get("[data-testid=map-follow-next]").click();
          cy.get("[data-testid=map-follow-stop][data-n=2] [data-testid=map-follow-why]").should("be.visible");
          cy.get("[data-testid=map-follow-next]").click();
          cy.get("[data-testid=map-follow-previous]").should("be.visible");
          cy.get("[data-testid=map-follow-stop][data-n=3] [data-testid=map-follow-distance]").should("have.attr", "data-from");
          cy.get("[data-testid=map-follow-stop][data-n=3] [data-testid=map-follow-event]").last().scrollIntoView().should("be.visible");
          expectNoOverflow();
          // Edit Stops ends the panel's body, which scrolls as one.
          cy.get("[data-testid=map-follow-edit]").scrollIntoView().should("be.visible");
        });
      }

      // New Place here on the Map (#567), from a finger held still on empty
      // land on a phone: the offer (« Nouveau Lieu ici ») near the edge, then
      // the New Place window with the position, at 390px and 320px.
      for (const width of [390, 320]) {
        it(`keeps New Place here on the Map and its window inside a ${width}px phone`, () => {
          cy.viewport(width, 700);
          cy.openApp();
          cy.get("[data-sidebar=trigger]").first().click();
          cy.get("[data-testid=nav-map]").click();
          cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
          mapSettled();
          // The last empty spot found, at the right: the offer is kept on screen.
          emptyLand({ margin: 30, last: true }).then((p) => holdOnMap(p));
          cy.get("[data-testid=map-new-place-here]").should("be.visible");
          expectNoOverflow();
          cy.get("[data-testid=map-new-place-here]").click();
          cy.get("[data-testid=new-lat]").invoke("val").should("not.be.empty");
          expectNoOverflow();
        });
      }

      // A Character followed on the Map (spec #545), the same sheet on a phone:
      // Jesus from his page, « Naissance ici · 2 BCE », « Décès ici · 14 Nisan
      // 33 CE », the undated Emmaus « Sans date » and « Ouvrir sa page »; then
      // Anna, whose Places of a whole life go under « Toute sa vie ».
      for (const width of [390, 320]) {
        it(`keeps a Character's follow panel on the Map inside a ${width}px phone`, () => {
          cy.viewport(width, 700);
          cy.restartEngine({
            "Characters/anna.md":
              '---\ntype: character\ntitle: "Anna"\nplaces: ["[[Jerusalem]]", "[[Bethlehem]]"]\n---\nA prophetess (Lu 2:36).\n',
            "Events/anna in the temple.md":
              '---\ntype: event\ntitle: "Anna in the temple"\nplace: "[[Jerusalem]]"\ncharacters: ["[[Anna]]"]\n---\n',
          });
          cy.bridge("set_language", { lang });
          cy.openApp();
          cy.openDoc("Jesus");
          cy.get("[data-testid=character-show-on-map]").scrollIntoView().should("be.visible");
          expectNoOverflow();
          cy.get("[data-testid=character-show-on-map]").click();
          mapSettled();
          cy.get("[data-testid=map-follow]").should("have.attr", "data-layout", "sheet");
          cy.get("[data-testid=map-follow-tie][data-kind=born]").should("be.visible");
          expectNoOverflow();
          for (let n = 1; n < 4; n++) cy.get("[data-testid=map-follow-next]").click();
          cy.get("[data-testid=map-follow-stop][data-n=4][data-mark=undated] [data-testid=map-follow-undated]").should("be.visible");
          cy.get("[data-testid=map-follow-stop][data-n=3] [data-testid=map-follow-tie][data-kind=died]")
            .scrollIntoView()
            .should("be.visible");
          expectNoOverflow();
          cy.get("[data-testid=map-follow-edit]").scrollIntoView().should("be.visible");
          expectNoOverflow();
          cy.get("[data-testid=map-follow-close]").click();
          cy.openDoc("Anna");
          cy.get("[data-testid=character-show-on-map]").scrollIntoView().click();
          mapSettled();
          cy.get("[data-testid=map-follow-lifelong-title]").scrollIntoView().should("be.visible");
          cy.get("[data-testid=map-follow-lifelong] [data-testid=map-follow-stop][data-mark=lifelong]").should("have.length", 2);
          expectNoOverflow();
        });
      }

      // The Skin editor packs colour rows, sliders and font pickers with
      // long French labels ("Bordures des champs", "Taille d'écriture").
      it("keeps the Skin editor inside its card on a phone", () => {
        cy.get("[data-sidebar=trigger]").first().click();
        cy.get("[data-testid=nav-settings]").click();
        cy.get("[data-testid=appearance-duplicate]").click();
        cy.get("[data-testid=appearance-advanced-toggle]").click();
        cy.get("[data-testid='appearance-token-line.input']").should("be.visible");
        expectNoOverflow();
        cy.get("[data-testid=appearance-delete]").click();
        cy.get("[data-testid=appearance-delete-confirm]").click();
      });

      // The Skin gallery's sheet puts "Installer", "Réinstaller" and the
      // community blurb in a phone-wide bottom sheet (PLAN §26.11).
      it("keeps the Skin gallery inside its sheet on a phone", () => {
        cy.stubSkinGallery();
        cy.get("[data-sidebar=trigger]").first().click();
        cy.get("[data-testid=nav-settings]").click();
        cy.get("[data-testid=appearance-gallery]").click();
        cy.get("[data-testid=skin-gallery]").should("have.attr", "data-layout", "sheet");
        cy.get("[data-testid=skin-gallery-item]").first().find("[data-testid=skin-gallery-install]").click();
        cy.get("[data-testid=skin-gallery-reinstall]").should("be.visible");
        expectNoOverflow();
        cy.get("[data-testid=skin-gallery-close]").click();
        cy.get("[data-testid=appearance-delete]").click();
        cy.get("[data-testid=appearance-delete-confirm]").click();
      });

      it("keeps the Leave dialog inside the screen", () => {
        cy.get("[data-sidebar=trigger]").first().click();
        cy.get("[data-testid=nav-settings]").click();
        cy.get("[data-testid=vault-leave]").click();
        cy.get("[data-testid=vault-leave-confirm]").should("be.visible");
        expectNoOverflow();
      });

      // The seeded vault has no other Device, so one is planted: the dialog's
      // label is long in French and it is the only place it is seen.
      it("keeps the evict-device dialog inside the screen", () => {
        // Shaped like a ULID (no I, L, O or U), or the engine does not read it as a Device.
        cy.restartEngine({
          ".bible-study/sync/01N0CANESGH0STDEV1CE000000/device.json": JSON.stringify({
            name: "Ancien téléphone",
            platform: "android",
          }),
        });
        cy.bridge("set_language", { lang });
        cy.openApp();
        cy.get("[data-sidebar=trigger]").first().click();
        cy.get("[data-testid=nav-settings]").click();
        cy.get("[data-testid=device-evict]").first().click();
        cy.get("[data-testid=device-evict-confirm]").should("be.visible");
        expectNoOverflow();
      });

      it("keeps the Pairing panel inside its card once a code is shown", () => {
        cy.get("[data-sidebar=trigger]").first().click();
        cy.get("[data-testid=nav-settings]").click();
        // As long as a real one (`Invite::encode`); showing a real one is pairing.cy.ts's.
        cy.answer("pairing_invite", () => ({ code: `synesis:${"a7k2m9x4".repeat(16)}`, expires_in_ms: 600_000 }));
        cy.get("[data-testid=pairing-show]").click();
        cy.get("[data-testid=pairing-qr]").should("be.visible");
        expectNoOverflow();
      });

      // Home's quick-capture box is the editor (spec #206): full width of its
      // card, its placeholder and a long unbroken line wrapped inside it.
      it("keeps Home's capture box inside its card on a phone", () => {
        cy.get("[data-testid=home-quick-box]").then(($box) => {
          const card = $box.closest("[data-testid=home-quick]")[0].getBoundingClientRect();
          const box = $box[0].getBoundingClientRect();
          expect(box.left).to.be.gte(card.left);
          expect(box.right).to.be.lte(card.right);
          expect(box.width).to.be.greaterThan(card.width * 0.8);
        });
        expectNoOverflow();
        cy.get("[data-testid=home-quick] .cm-content").type("x".repeat(80) + " Jas 1:2-4");
        expectNoOverflow();
      });

      it("keeps the Quick capture dialog inside a phone, its Create button above the keyboard", () => {
        cy.get("body").type("{ctrl}{shift}n");
        cy.get("[data-testid=quick-capture-box]").then(($box) => {
          const dialog = $box.closest("[role=dialog]")[0].getBoundingClientRect();
          const box = $box[0].getBoundingClientRect();
          expect(box.left).to.be.gte(dialog.left);
          expect(box.right).to.be.lte(dialog.right);
          expect(box.width).to.be.greaterThan(dialog.width * 0.8);
        });
        expectNoOverflow();
        expectCompletionOnScreen("[data-testid=quick-capture-box]");
        cy.get("[role=dialog]").should("exist");
        // The on-screen keyboard resizes the viewport (`interactive-widget`),
        // here to what a phone keeps above it, and the box is filled past
        // its maximum: the box gives up height, the Create button stays.
        cy.viewport(390, 420);
        cy.get("[data-testid=quick-capture-box] .cm-content").type("x".repeat(80) + " Jas 1:2-4" + "{enter}line".repeat(14));
        cy.get("[data-testid=quick-capture-create]").should(($b) => {
          const r = $b[0].getBoundingClientRect();
          expect(r.top).to.be.gte(0);
          expect(r.bottom).to.be.lte($b[0].ownerDocument.defaultView!.innerHeight);
        });
        cy.get("[data-testid=quick-capture-box] .cm-scroller").should(($s) =>
          expect($s[0].scrollHeight).to.be.greaterThan($s[0].clientHeight),
        );
        expectNoOverflow();
      });

      it("keeps every view inside the screen", () => {
        for (const view of ["home", "timeline", "coverage", "graph", "library", "clippings", "map", "family-tree"]) {
          cy.get("[data-sidebar=trigger]").first().click();
          cy.get(`[data-testid=nav-${view}]`).click();
          cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
          expectNoOverflow();
        }
      });

      it("keeps the sidebar's Folder tree inside the screen", () => {
        // Folder rows carry a chevron, an icon, a name and a count, nested
        // two deep, beside the group's "?" and "+" (PLAN §31).
        cy.get("[data-sidebar=trigger]").first().click();
        cy.get('[data-testid=folder-tree-note] [data-folder="Sermons"] > [data-testid=folder-row]').click();
        cy.get('[data-testid=folder-tree-note] [data-folder="Sermons/2026"] > [data-testid=folder-row]').click();
        cy.contains("[data-testid=folder-tree-note] [data-testid=doc-item]", "Week 10").should("be.visible");
        cy.get("[data-testid=sidebar-tutorial-note]").should("be.visible");
        expectNoOverflow();
      });

      // "Lieux qui semblent n’en faire qu’un", two long titles with their
      // paths, and Fusionner beside Pas le même (spec #486): pairs and their
      // buttons wrap inside the sidebar on a 320px phone.
      it("keeps the Places that look like one inside the sidebar on a narrow phone", () => {
        cy.bridge("create_document", {
          docType: "place",
          title: "Antioch on the Orontes, the capital of Roman Syria",
          fields: { bible_place: "ae41ab4" },
        });
        cy.viewport(320, 640);
        cy.openApp();
        cy.get("[data-sidebar=trigger]").first().click();
        cy.get("[data-testid=group-ambiguous]").click();
        cy.get("[data-testid=place-duplicate]").should("have.length", 1);
        cy.get("[data-testid=place-duplicate-not-same]").should("be.visible");
        expectNoOverflow();
      });

      // The Translations (spec #685): their sidebar group with a long title,
      // and their Timeline section folded to "Traductions · 3" (with the demo
      // vault's dated Septuagint and Vulgate), on a 320px phone.
      it("keeps the Translations group and their Timeline section inside a narrow phone", () => {
        cy.bridge("create_document", {
          docType: "translation",
          title: "The New Testament translated out of the Greek by William Tyndale",
          fields: { start: "1526 CE" },
        });
        cy.viewport(320, 640);
        cy.openApp();
        cy.get("[data-sidebar=trigger]").first().click();
        cy.get("[data-testid=group-translation]").click();
        cy.contains("[data-testid=doc-item]", "William Tyndale").should("be.visible");
        expectNoOverflow();
        cy.get("[data-testid=nav-timeline]").click();
        cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
        const title = "[data-testid=tl-section][data-kind=translation] [data-testid=tl-section-title]";
        cy.get(title).click();
        cy.get(title).should("have.text", `${lang === "fr" ? "Traductions" : "Translations"} · 3`);
        expectNoOverflow();
        // Open again, for the cases after this one (a Device setting).
        cy.get(title).click().should("have.attr", "aria-expanded", "true");
      });

      // The Artifacts (spec #669): their Timeline section folded to
      // "Artefacts · 6" (the demo vault's five dated ones and a long-titled
      // one), and their chip in the Kinds filter of the phone's filter sheet.
      for (const width of [390, 320]) {
        it(`keeps the Artifacts' Timeline section and their Kinds chip inside a ${width}px phone`, () => {
          cy.bridge("create_document", {
            docType: "artifact",
            title: "Silver amulet scrolls from the burial caves of Ketef Hinnom",
            fields: { made: "c. 600 BCE" },
          });
          cy.viewport(width, 640);
          cy.openApp();
          cy.get("[data-sidebar=trigger]").first().click();
          cy.get("[data-testid=nav-timeline]").click();
          cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
          const title = "[data-testid=tl-section][data-kind=artifact] [data-testid=tl-section-title]";
          cy.get(title).click();
          cy.get(title).should("have.text", `${lang === "fr" ? "Artefacts" : "Artifacts"} · 6`);
          expectNoOverflow();
          cy.get("[data-testid=tl-filter]").click();
          const sheet = "[data-testid=tl-filter-sheet]";
          const chip = `${sheet} [data-testid=tl-filter-kinds] [data-value=artifact]`;
          cy.get(chip).scrollIntoView().should("be.visible").and("contain", lang === "fr" ? "Artefacts" : "Artifacts").click();
          cy.get(sheet).should(($s) => {
            const r = $s[0].getBoundingClientRect();
            expect(r.right, "sheet right").to.be.lte(width);
            for (const el of $s[0].querySelectorAll("[data-testid=tl-filter-kinds] [data-value]")) {
              const b = el.getBoundingClientRect();
              expect(b.right, `${el.textContent} inside the sheet`).to.be.lte(r.right);
            }
          });
          expectNoOverflow();
          cy.get("body").type("{esc}");
          cy.get(sheet).should("not.exist");
          cy.get("[data-testid=tl-section][data-kind=artifact]").should("not.exist");
          expectNoOverflow();
          // The kinds and the folded sections are Device settings.
          cy.resetTimelineFilters();
        });
      }

      it("keeps the Folder menus and the name dialog inside the screen", () => {
        cy.get("[data-sidebar=trigger]").first().click();
        cy.get("[data-testid=group-menu-note]").click();
        cy.get("[data-testid=group-menu-new-folder]").should("be.visible");
        expectNoOverflow();
        cy.get("body").type("{esc}");
        cy.get('[data-testid=folder-tree-note] [data-folder="Sermons"] > [data-testid=folder-menu]').click();
        cy.get("[data-testid=folder-menu-delete]").should("be.visible");
        expectNoOverflow();
        cy.get("[data-testid=folder-menu-new-folder]").click();
        cy.get("[data-testid=folder-name-input]").type(".x");
        cy.get("[data-testid=folder-name-submit]").click();
        cy.get("[data-testid=folder-name-error]").should("be.visible");
        expectNoOverflow();
      });

      it("keeps a Folder's full … menu, with Rename and Move to folder…, inside the screen", () => {
        cy.get("[data-sidebar=trigger]").first().click();
        cy.get('[data-testid=folder-tree-note] [data-folder="Sermons"] > [data-testid=folder-menu]').click();
        cy.get("[data-testid=folder-menu-rename]").should("be.visible");
        cy.get("[data-testid=folder-menu-move]").should("be.visible");
        expectNoOverflow();
        cy.get("[data-testid=folder-menu-move]").click();
        cy.get("[data-testid=folder-picker]").should("have.attr", "data-shell", "sheet");
        expectNoOverflow();
      });

      it("keeps a document's … menu and the Move to folder… picker inside the screen", () => {
        cy.get("[data-sidebar=trigger]").first().click();
        cy.contains("[data-testid=folder-tree-note] [data-testid=doc-row]", "Reading plan").find("[data-testid=doc-menu]").click();
        cy.get("[data-testid=doc-menu-move]").should("be.visible");
        expectNoOverflow();
        cy.get("[data-testid=doc-menu-move]").click();
        cy.get("[data-testid=folder-picker]").should("have.attr", "data-shell", "sheet");
        expectNoOverflow();
      });

      it("keeps a document and its side panel inside the screen", () => {
        cy.get("[data-sidebar=trigger]").first().click();
        cy.get("[data-testid=group-note]").click();
        cy.get("[data-testid=doc-item]").first().click();
        cy.get(".cm-content", { timeout: 10000 }).should("exist");
        expectNoOverflow();
        cy.get("[data-testid=toggle-panel]").click();
        cy.get("[data-testid=right-panel]").should("be.visible");
        expectNoOverflow();
      });

      // The Outline (spec #243) at 375px, the narrowest phone: a long French
      // heading, with a word too long for the line, wraps at two lines then
      // truncates inside the sheet, and nothing is laid out wider than it.
      it("keeps a long heading in the Outline inside its sheet at 375px", () => {
        const long =
          "Paragraphes 12 et 13 : l’endurance dans les épreuves produit une qualité approuvée, " +
          "anticonstitutionnellementinébranlable, et l’espérance qui ne déçoit pas";
        cy.viewport(375, 812);
        cy.bridge("create_document", {
          docType: "note",
          title: `Outlined ${lang}`,
          fields: {},
          body: `Words above.\n\n# ${long}\n\nText.\n\n#### ${long}\n\nMore text.\n`,
        });
        cy.openApp();
        cy.openDoc(`Outlined ${lang}`);
        cy.get("[data-testid=talk] .cm-content", { timeout: 10000 }).should("contain", "Words above");
        cy.get("[data-testid=toggle-panel]").click();
        const entry = "[data-slot=sheet-content] [data-testid=outline] [data-testid=outline-entry]";
        cy.get(entry).should("have.length", 2);
        cy.get(entry).each(($e) => {
          const box = $e[0].getBoundingClientRect();
          const sheet = $e[0].closest("[data-slot=sheet-content]")!.getBoundingClientRect();
          expect(box.right, "entry inside the sheet").to.be.lte(sheet.right + 1);
          const text = $e[0].querySelector("span")!;
          const lineHeight = parseFloat($e[0].ownerDocument.defaultView!.getComputedStyle(text).lineHeight);
          // Wrapped onto more than one line, but never past two.
          expect(text.getBoundingClientRect().height, "two lines at most").to.be.lte(lineHeight * 2 + 1);
          expect(text.getBoundingClientRect().height, "wraps").to.be.greaterThan(lineHeight + 1);
          expect(text.getBoundingClientRect().right, "text inside its entry").to.be.lte(box.right + 1);
        });
        expectNoOverflow();
      });

      it("keeps the Board toolbar inside the screen", () => {
        // The mode toggle carries a word, not just an icon, and "Disposition"
        // is half again as long as "Arranging".
        cy.openDoc("Talk on endurance");
        cy.get("[data-testid=tab-board]").click();
        cy.get("[data-testid=board-canvas]").should("exist");
        expectNoOverflow();
        cy.get("[data-testid=board-mode]").click();
        expectNoOverflow();
      });

      // A bubble is the editor (spec #207): a long line wraps inside its
      // node, and the autocomplete popup, on the page rather than in the
      // zoomed canvas, stays on the screen.
      it("keeps a Board bubble's text and its autocomplete inside a phone", () => {
        cy.openDoc("Talk on endurance");
        cy.get("[data-testid=tab-board]").click();
        cy.get("[data-testid=board-add-note]").click();
        const bubble = "[data-testid=board-bubble][data-editing]";
        expectCompletionOnScreen(bubble);
        cy.get(`${bubble} .cm-content`).type("x".repeat(60) + " Jas 1:2-4", { delay: 50 });
        cy.get(bubble).then(($b) => {
          const outer = $b[0].getBoundingClientRect();
          const content = $b.find(".cm-content")[0].getBoundingClientRect();
          expect(content.right).to.be.lte(outer.right + 1);
        });
        expectNoOverflow();
      });

      it("hides Split on a phone and keeps the tabs in the header", () => {
        // Two sides of 320px do not fit a 390px phone (PLAN §22.5).
        cy.openDoc("Talk on endurance");
        cy.get("[data-testid=tab-board]").should("exist");
        cy.get("[data-testid=tab-split]").should("not.exist");
        expectNoOverflow();
      });

      // A Composition's tabs (spec #582): "Diagramme" is the longest, longer
      // than the "Tableau" it replaced. On a phone Split is hidden, so Talk
      // and Diagram share the header at 390px and on the narrowest, 320px.
      for (const width of [390, 320]) {
        it(`keeps a Composition's tabs inside the header at ${width}px`, () => {
          const t = lang === "en" ? en : fr;
          cy.viewport(width, 740);
          cy.openDoc("Talk on endurance");
          cy.get("[data-testid=tab-board]").should("have.text", t.board_tab_board);
          cy.get("[data-testid=tab-split]").should("not.exist");
          for (const tab of ["board", "talk"] as const) {
            cy.get(`[data-testid=tab-${tab}]`).click().should("have.attr", "aria-selected", "true");
            cy.get("[role=tablist] [role=tab]").each(($tab) => {
              const el = $tab[0];
              const list = el.closest("[role=tablist]")!.getBoundingClientRect();
              const box = el.getBoundingClientRect();
              expect(el.scrollWidth, `${el.textContent} fits its tab`).to.be.lte(el.clientWidth + 1);
              expect(box.left, `${el.textContent} starts inside the tabs`).to.be.gte(list.left - 1);
              expect(box.right, `${el.textContent} ends inside the tabs`).to.be.lte(list.right + 1);
              expect(list.right, "the tabs inside the screen").to.be.lte(width + 1);
            });
            expectNoOverflow();
          }
        });
      }

      it("keeps the header and both sides of a split inside a desktop window", () => {
        // "Côte à côte" is the longest tab, next to "Discours" and "Diagramme".
        cy.viewport(1280, 720);
        cy.openDoc("Talk on endurance");
        cy.get("[data-sidebar=trigger]").first().click();
        cy.get("[data-testid=tab-split]").click();
        cy.get("[data-testid=split-board] [data-testid=board-canvas]").should("exist");
        expectNoOverflow();
        // The narrowest a split gets: the side panel open beside it. The page
        // loaded at phone width, where the panel starts closed and absent.
        cy.get("body").then(($b) => {
          if (!$b.find("[data-testid=right-panel]:visible").length) cy.get("[data-testid=toggle-panel]").click();
        });
        cy.get("[data-testid=right-panel]").should("be.visible");
        expectNoOverflow();
      });

      // Two Panes on a landscape tablet (spec #35): each header carries the
      // Pane's own buttons beside its tools, and "Ouvrir dans l’autre volet"
      // is the longest label among them.
      it("keeps two Panes and their headers inside a tablet", () => {
        cy.viewport(1024, 768);
        cy.openApp();
        cy.openDoc("Endurance in trials");
        cy.get("[data-testid=pane][data-pane=0] .cm-content [data-link='Undeserved kindness in Romans']")
          .first()
          .click({ ctrlKey: true });
        cy.get("[data-testid=panes]").should("have.attr", "data-count", "2");
        cy.get("[data-testid=pane-close]").should("have.length", 2);
        expectNoOverflow();
        // A Hub's header is the fullest; open one in the left Pane.
        cy.get("[data-testid=pane][data-pane=1] .cm-content [data-link=Paul]").first().click({ ctrlKey: true });
        cy.get("[data-testid=pane][data-pane=0] [data-testid=hub-header]").should("exist");
        expectNoOverflow();
        // The layout is kept per Device: leave one Pane for the next test.
        cy.get("[data-testid=pane-close]").first().click();
        cy.get("[data-testid=panes]").should("have.attr", "data-count", "1");
      });

      it("keeps the Delivery view's bar inside a phone", () => {
        // "Réinitialiser", "Quitter" and the timer share one wrapping row.
        cy.openDoc("Talk on endurance");
        cy.get("[data-testid=deliver]").click();
        cy.get("[data-testid=delivery-timer]").should("be.visible");
        expectNoOverflow();
        cy.get("[data-testid=delivery-exit]").click();
      });

      it("keeps a Composition's header inside a phone in Reading mode", () => {
        // A Composition's header carries the most controls: the tabs, Deliver
        // and the lock beside the editor's own.
        cy.openDoc("Talk on endurance");
        cy.get("[data-testid=reading-toggle]").click();
        expectNoOverflow();
        cy.get("[data-testid=reading-toggle]").click();
      });

      it("keeps a Hub's Events list, Dates included, inside the screen", () => {
        // An Event row carries its Date after the title; a span such as
        // "1034 BCE – 1027 BCE" is the longest row the demo vault produces.
        cy.openDoc("Jerusalem");
        cy.get("[data-testid=hub-events] [data-testid=event-date]").should("have.length.greaterThan", 3);
        expectNoOverflow();
      });

      // Where an Event shows (ADR 0028): "Affiché dans la chronologie de …
      // uniquement" with a long Character name, and the switch's label beside
      // it, both wrap at phone width.
      it("keeps an Event's line and its Show on everyone's timeline switch inside the screen", () => {
        const name = "Abiezer the Anathothite, one of David's mighty men";
        cy.bridge("create_document", { docType: "character", title: name, fields: {}, body: "" });
        cy.bridge("create_document", {
          docType: "event",
          title: "Abiezer guards the king",
          fields: { start: "c. 1000 BCE", characters: [`[[${name}]]`] },
          body: "",
        });
        cy.openApp();
        cy.openDoc("Abiezer guards the king");
        cy.get("[data-testid=event-shows-where]")
          .scrollIntoView()
          .should("have.attr", "data-everyone", "false")
          .and("contain", name);
        cy.get("[data-testid=event-on-all-timelines]").should("be.visible");
        expectNoOverflow();
      });

      // Jacob's Family is the longest the demo vault holds: four Spouses, his
      // children under four mothers ("Avec Zilpah"), "Frères et sœurs" with
      // "Par Isaac et Rebekah", and "Judah (son of Jacob)" as a chip. A
      // Kinship warning is the longest line the section can carry.
      it("keeps a Character's Family section inside the screen", () => {
        cy.openDoc("Jacob", { exact: true });
        cy.get("[data-testid=hub-family]").scrollIntoView().should("be.visible");
        cy.get("[data-testid=family-child-group]").should("have.length", 4);
        expectNoOverflow();
        cy.bridge("create_document", {
          docType: "character",
          title: "Nahor",
          fields: { father: ["[[Terah]]", "[[Jerusalem]]"] },
          body: "",
        });
        cy.openApp();
        cy.openDoc("Nahor", { exact: true });
        cy.get("[data-testid=family-warning]").should("have.length", 2);
        expectNoOverflow();
      });

      // An Event's Place (spec #362): "Changer de Lieu", an entry written as a
      // long name naming no page with its hint, the × beside each, and the
      // picker as a bottom Sheet with "Créer le Lieu « … »" and a Bible place.
      it("keeps an Event's Place section and its picker inside the screen", () => {
        cy.bridge("create_document", {
          docType: "event",
          title: "Paul before the council of the elders of Ephesus at Miletus",
          fields: { place: ["[[The harbour of Miletus where the elders came down]]", "[[Ephesus]]"] },
          body: "",
        });
        cy.openApp();
        cy.openDoc("Paul before the council of the elders of Ephesus at Miletus");
        cy.get("[data-testid=hub-event-place]").scrollIntoView().should("be.visible");
        cy.get("[data-testid=hub-event-place-row][data-problem=no_page]").should("be.visible");
        cy.get("[data-testid=hub-event-place-remove]").should("have.length", 2).and("be.visible");
        expectNoOverflow();
        cy.get("[data-testid=hub-event-place-add]").click();
        cy.get("[data-testid=hub-event-place-picker]").should("have.attr", "data-shell", "sheet");
        cy.get("[data-testid=tie-picker-input]").type("Miletus by the sea");
        cy.get("[data-testid=picker-create]").should("be.visible");
        expectNoOverflow();
        cy.get("[data-testid=tie-picker-input]").clear().type("Miletus");
        cy.get("[data-testid=picker-extra]").should("be.visible");
        expectNoOverflow();
      });

      // An Event's Characters (spec #362): many long names wrap, each with its
      // × beside it at phone width; "Ajouter un Personnage", an entry naming no
      // page with its hint, and the picker as a bottom Sheet with
      // "Créer le Personnage « … »".
      it("keeps an Event's Characters section and its picker inside the screen", () => {
        const title = `The elders of Ephesus come down to Miletus (${lang})`;
        cy.bridge("create_document", {
          docType: "event",
          title,
          fields: {
            characters: [
              "[[Paul]]",
              "[[Timothy]]",
              "[[Trophimus the Ephesian who went up with Paul to Jerusalem]]",
              "[[Peter]]",
              "[[John]]",
              "[[Moses]]",
              "Tychicus of the province of Asia",
            ],
          },
          body: "",
        });
        cy.openApp();
        cy.openDoc(title);
        cy.get("[data-testid=hub-event-characters]").scrollIntoView().should("be.visible");
        cy.get("[data-testid=hub-event-characters-row]").should("have.length", 7);
        cy.get("[data-testid=hub-event-characters-row][data-problem=no_page]").should("be.visible");
        cy.get("[data-testid=hub-event-characters-row][data-problem=not_a_link]").should("be.visible");
        cy.get("[data-testid=hub-event-characters-remove]").should("have.length", 7).each(($x) => {
          cy.wrap($x).scrollIntoView().should("be.visible");
        });
        expectNoOverflow();
        cy.get("[data-testid=hub-event-characters-add]").scrollIntoView().click();
        cy.get("[data-testid=hub-event-characters-picker]").should("have.attr", "data-shell", "sheet");
        cy.get("[data-testid=tie-picker-input]").type("Eutychus the young man who fell from the window");
        cy.get("[data-testid=picker-create]").should("be.visible");
        expectNoOverflow();
      });

      // Places on a Character's Hub and Characters here on a Place's (spec
      // #363): long names wrap beside their ×, "Ajouter un Lieu" / "Ajouter un
      // Personnage" wrap rather than widen the section, and each picker is a
      // bottom Sheet with "Créer … « … »".
      it("keeps a Character's Places and a Place's Characters here inside the screen", () => {
        const place = `The field at Anathoth that Jeremiah bought from his cousin (${lang})`;
        const character = `Hanamel son of Shallum, cousin of Jeremiah, who sold the field (${lang})`;
        cy.bridge("create_document", { docType: "place", title: place, fields: {} });
        cy.bridge("create_document", {
          docType: "character",
          title: character,
          fields: { places: [`[[${place}]]`, "[[Anathoth]]", "[[Jerusalem]]"] },
          body: "",
        });
        cy.openApp();
        cy.openDoc(character);
        cy.get("[data-testid=hub-ties]").scrollIntoView().should("be.visible");
        cy.get("[data-testid=hub-tie]").should("have.length", 3);
        cy.get("[data-testid=hub-tie-remove]").should("have.length", 3).each(($x) => {
          cy.wrap($x).scrollIntoView().should("be.visible");
        });
        expectNoOverflow();
        cy.get("[data-testid=hub-ties-add]").scrollIntoView().click();
        cy.get("[data-testid=hub-ties-picker]").should("have.attr", "data-shell", "sheet");
        cy.get("[data-testid=tie-picker-input]").type("The potter's house in the valley of the son of Hinnom");
        cy.get("[data-testid=picker-create]").should("be.visible");
        expectNoOverflow();
        cy.get("[data-testid=tie-picker-input]").type("{esc}");
        cy.get("[data-testid=hub-ties-picker]").should("not.exist");
        cy.openDoc(place);
        cy.get("[data-testid=hub-ties]").scrollIntoView().should("be.visible");
        cy.get("[data-testid=hub-tie-remove]").scrollIntoView().should("be.visible");
        expectNoOverflow();
        cy.get("[data-testid=hub-ties-add]").scrollIntoView().click();
        cy.get("[data-testid=hub-ties-picker]").should("have.attr", "data-shell", "sheet");
        cy.get("[data-testid=tie-picker-input]").type("Baruch son of Neriah, who wrote the scroll");
        cy.get("[data-testid=picker-create]").should("be.visible");
        expectNoOverflow();
      });

      // A Place's Add Event (spec #363): an Event in another Place shows, not
      // available, with that Place's name, wrapping inside the bottom Sheet.
      it("keeps a Place's Add Event picker, not-available Events included, inside the screen", () => {
        const place = `The upper room in the house of Mary, mother of John Mark (${lang})`;
        const event = `The disciples gathered in the house of Mary, praying for Peter (${lang})`;
        cy.bridge("create_document", { docType: "place", title: place, fields: {} });
        cy.bridge("create_document", {
          docType: "event",
          title: event,
          fields: { start: "44 CE", place: `[[${place}]]`, characters: ["[[Peter]]"] },
          body: "",
        });
        cy.openApp();
        cy.openDoc("Jerusalem");
        cy.get("[data-testid=hub-events-add]").scrollIntoView().click();
        cy.get("[data-testid=hub-events-picker]").should("have.attr", "data-shell", "sheet");
        cy.get("[data-testid=tie-picker-input]").type("The disciples gathered");
        cy.get("[data-testid=picker-unavailable]").should("be.visible");
        expectNoOverflow();
      });

      // Turn into an Event (spec #355): "Transformer en Événement" beside a
      // Date's field wraps under it, and the form it opens, titled "<long
      // name>: Anointed" with a long Date as written, stays inside the Hub.
      it("keeps a Date's Turn into an Event and its form inside the screen", () => {
        const name = `Abiezer the Anathothite, one of David's mighty men (${lang})`;
        cy.bridge("create_document", {
          docType: "character",
          title: name,
          // `anointed` is a Date in the demo Vault (.bible-study/properties.json).
          fields: { anointed: "c. 1077 BCE (after the death of Saul, at Hebron, by the men of Judah)" },
          body: "",
        });
        cy.openApp();
        cy.openDoc(name);
        cy.get("[data-testid=date-to-event-anointed]").scrollIntoView().should("be.visible");
        expectNoOverflow();
        cy.get("[data-testid=date-to-event-anointed]").click();
        cy.get("[data-testid=date-event-form-title]").should("have.value", `${name}: Anointed`);
        cy.get("[data-testid=date-event-form-create]").scrollIntoView().should("be.visible");
        expectNoOverflow();
      });

      // A Born or Died Place (spec #355): a long Date and a long Place wrap
      // onto two lines, the Place under its Date at phone width, with its ×
      // and "Changer de Lieu" visible; a Died with a Place and no Date shows
      // with an empty Date and "Ajouter un Lieu"; the picker is a bottom Sheet.
      it("keeps a Born or Died Place inside its Dates row on a phone", () => {
        const place = `The little town of Bethlehem Ephrathah in the hill country of Judah (${lang})`;
        const name = `Obed son of Boaz and Ruth the Moabitess (${lang})`;
        cy.bridge("create_document", { docType: "place", title: place, fields: {} });
        cy.bridge("create_document", {
          docType: "character",
          title: name,
          fields: {
            born: "c. 1100 BCE (in the days when the judges ruled, after the famine)",
            born_place: `[[${place}]]`,
            died_place: "[[Jerusalem]]",
          },
          body: "",
        });
        cy.openApp();
        cy.openDoc(name);
        cy.get("[data-testid=life-place-born-row]").scrollIntoView().should("be.visible");
        cy.get("[data-testid=life-place-born-remove]").should("be.visible");
        cy.get("[data-testid=life-place-born-add]").should("be.visible");
        cy.get("[data-testid=date-input-died]").should("have.value", "");
        cy.get("[data-testid=life-place-died-row]").should("contain", "Jerusalem");
        // Under its Date, not beside it, at phone width.
        cy.get("[data-testid=date-input-born]").then(($input) => {
          const input = $input[0].getBoundingClientRect();
          cy.get("[data-testid=life-place-born]").should(($p) => {
            expect($p[0].getBoundingClientRect().top).to.be.gte(input.bottom - 1);
          });
        });
        expectNoOverflow();
        cy.get("[data-testid=life-place-born-add]").click();
        cy.get("[data-testid=life-place-born-picker]").should("have.attr", "data-shell", "sheet");
        cy.get("[data-testid=tie-picker-input]").type("The house of bread where Rachel was buried on the way");
        cy.get("[data-testid=picker-create]").should("be.visible");
        expectNoOverflow();
      });

      // The New Event dialog's Place and Characters (spec #362): long names wrap, each
      // with its × beside it; "Ajouter un Personnage" wraps rather than
      // widening the dialog, and its picker is a bottom Sheet.
      it("keeps the New Event dialog's Place and Characters inside the dialog on a phone", () => {
        cy.bridge("create_document", {
          docType: "character",
          title: "Trophimus the Ephesian who went up with Paul to Jerusalem",
          fields: {},
        });
        cy.openApp();
        cy.get("[data-sidebar=trigger]").first().click();
        cy.get("[data-testid=sidebar-search]").click();
        cy.get("[data-testid=palette] input[cmdk-input]").type(">event");
        cy.get("[data-testid=palette] [cmdk-item][data-value='create.event']").first().click();
        // Its Place (« Ajouter un Lieu », then « Changer de Lieu ») beside a long name, from the same Sheet.
        cy.get("[data-testid=new-place-add]").scrollIntoView().click();
        cy.get("[data-testid=new-place-picker]").should("have.attr", "data-shell", "sheet");
        cy.get("[data-testid=tie-picker-input]").type("The harbour of Miletus where the elders of Ephesus wept");
        cy.get("[data-testid=picker-create]").should("be.visible");
        expectNoOverflow();
        cy.get("[data-testid=picker-create]").click();
        cy.get("[data-testid=new-place-picker]").should("not.exist");
        cy.get("[data-testid=new-place-remove]").scrollIntoView().should("be.visible");
        cy.get("[data-testid=new-characters-add]").scrollIntoView().should("be.visible");
        expectNoOverflow();
        for (const name of ["Trophimus", "Timothy"]) {
          cy.get("[data-testid=new-characters-add]").scrollIntoView().click();
          cy.get("[data-testid=new-characters-picker]").should("have.attr", "data-shell", "sheet");
          cy.get("[data-testid=tie-picker-input]").type(name);
          cy.get("[data-testid=new-characters-picker] [data-testid=picker-option]").first().click();
          // Opened again while it still closes, the Sheet is left under its own overlay.
          cy.get("[data-testid=new-characters-picker]").should("not.exist");
        }
        cy.get("[data-testid=new-characters-row]").should("have.length", 2);
        cy.get("[data-testid=new-characters-remove]").each(($x) => {
          cy.wrap($x).scrollIntoView().should("be.visible");
        });
        expectNoOverflow();
        cy.get("[data-testid=new-characters-add]").scrollIntoView().click();
        cy.get("[data-testid=tie-picker-input]").type("Eutychus the young man who fell from the window");
        cy.get("[data-testid=picker-create]").should("be.visible");
        expectNoOverflow();
      });

      // Ancestors (#350) at 390px: "Ajouter un conjoint", "Ajouter un
      // enfant", "Ajouter un ancêtre" and "Ajouter un descendant" wrap in one
      // row; the Ancestors row carries a chip with its ×, an entry that is not
      // a Character its warning with a ×, and the ancestor's Hub lists the
      // Character under Descendants. Both pickers open as the phone Sheet.
      it("keeps the Family section's Ancestors, Descendants and four buttons inside the screen", () => {
        const name = `Elisheba daughter of Amminadab of the tribe of Judah ${lang}`;
        cy.bridge("create_document", {
          docType: "character",
          title: name,
          fields: { ancestors: ["[[Judah (son of Jacob)]]", "[[Jerusalem]]"] },
          body: "",
        });
        cy.openApp();
        cy.openDoc(name, { exact: true });
        cy.get("[data-testid=hub-family]").scrollIntoView().should("be.visible");
        cy.get("[data-testid=family-ancestors] [data-testid=family-kin]").should("contain", "Judah (son of Jacob)");
        cy.get("[data-testid=family-ancestors] [data-testid=family-remove]").should("be.visible");
        cy.get("[data-testid=family-warning-remove]").should("be.visible");
        for (const b of ["add-spouse", "add-child", "add-ancestor", "add-descendant"])
          cy.get(`[data-testid=family-${b}]`).should("be.visible");
        expectNoOverflow();
        cy.get("[data-testid=family-add-ancestor]").scrollIntoView().click();
        cy.get("[data-testid=family-picker]").should("have.attr", "data-shell", "sheet");
        cy.get("[data-testid=family-picker-input]").type("Shelomith daughter of Dibri of the tribe of Dan");
        cy.get("[data-testid=picker-create]").should("be.visible");
        expectNoOverflow();
        cy.get("body").type("{esc}");
        cy.get("[data-testid=family-picker]").should("not.exist");
        cy.get("[data-testid=family-add-descendant]").scrollIntoView().click();
        cy.get("[data-testid=family-picker]").should("have.attr", "data-shell", "sheet");
        // Not Abraham: an ancestor already (through Judah), so the picker leaves him out.
        cy.get("[data-testid=family-picker-input]").type("Mos");
        cy.get("[data-testid=picker-option]").should("be.visible");
        expectNoOverflow();
        cy.get("body").type("{esc}");
        cy.openDoc("Judah (son of Jacob)", { exact: true });
        cy.get("[data-testid=family-descendants] [data-testid=family-kin]")
          .should("contain", "David")
          .and("contain", name);
        cy.get("[data-testid=family-descendants] [data-testid=family-remove]").should("not.exist");
        cy.get("[data-testid=hub-family]").scrollIntoView();
        expectNoOverflow();
      });

      // Relations (#153): "Mentor de :" and the Character's chip share a
      // wrapping row; a long user-chosen Property name, humanized ("Attendant
      // in the house of"), is the longest label.
      it("keeps a Character's Relations section inside the screen", () => {
        cy.openDoc("Elijah", { exact: true });
        cy.get("[data-testid=hub-relations]").scrollIntoView().should("be.visible");
        cy.get("[data-testid=hub-relation][data-direction=in]").should("contain", "Mentor");
        expectNoOverflow();
        cy.bridge("create_document", {
          docType: "character",
          title: "Gehazi, the servant of Elisha the man of God",
          fields: { attendant_in_the_house_of: "[[Elisha]]" },
          body: "",
        });
        cy.openApp();
        cy.openDoc("Elisha", { exact: true });
        // The vault copy lives for the whole spec, so the run in the other
        // language left its Gehazi too: count at least, not exactly.
        cy.get("[data-testid=hub-relation][data-direction=in][data-property=attendant_in_the_house_of]")
          .should("have.length.at.least", 1)
          .and("contain", "Gehazi, the servant of Elisha the man of God")
          .and("contain", "Attendant in the house of");
        cy.get("[data-testid=hub-relation][data-direction=out][data-property=mentor]").should("have.length", 1);
        expectNoOverflow();
      });

      // The Family tree (#154) at 390px: "Arbre généalogique", the counts
      // ("18 Personnages · 1 famille") and three zoom buttons share one header,
      // and the empty state's message and "Me montrer comment" sit in the pane.
      it("keeps the Family tree's controls and empty state inside the screen", () => {
        cy.get("[data-sidebar=trigger]").first().click();
        cy.get("[data-testid=nav-family-tree]").click();
        cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
        cy.get("[data-testid=family-tree]").should("be.visible");
        cy.get("[data-testid=family-tree-counts]").should("be.visible");
        cy.get("[data-testid=family-tree-fit]").should("be.visible");
        expectNoOverflow();
        cy.answer("query", (args, real) =>
          (args.query as { kind: string }).kind === "kinship"
            ? { kind: "kinship", value: { edges: [], warnings: [], relations: [] } }
            : real(),
        );
        cy.openApp();
        cy.get("[data-sidebar=trigger]").first().click();
        cy.get("[data-testid=nav-family-tree]").click();
        cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
        cy.get("[data-testid=family-tree-empty-tutorial]").should("be.visible");
        expectNoOverflow();
      });

      // The focused Family tree (#155) at 390px: "Arbre généalogique : Judah (son
      // of Jacob)" in the header, the search box, "Ancêtres" and "Descendants"
      // with their selects and "Tout le monde" in the toolbar, then the card with
      // the longest title in the demo's tree, "Recentrer ici" and "Ouvrir la page".
      it("keeps the focused Family tree's generation controls and card inside the screen", () => {
        cy.openDoc("Judah (son of Jacob)", { exact: true });
        cy.get("[data-testid=hub-family-tree]").click();
        cy.get("[data-testid=family-tree]").should("have.attr", "data-focus");
        cy.get("[data-testid=family-tree-up]").should("be.visible");
        cy.get("[data-testid=family-tree-down]").should("be.visible");
        cy.get("[data-testid=family-tree-everyone]").should("be.visible");
        cy.get("[data-testid=family-tree-search]").should("be.visible");
        expectNoOverflow();
        cy.get("[data-testid=family-tree-person][data-focus=true]").click();
        cy.get("[data-testid=family-tree-card]").should("be.visible");
        cy.get("[data-testid=family-tree-card-open]").should("be.visible");
        expectNoOverflow();
        // Closed first: over Judah's box, it may cover his father's.
        cy.get("[data-testid=family-tree-card-close]").click();
        cy.docByTitle("Jacob").then((jacob) => cy.get(`[data-testid=family-tree-person][data-id="${jacob.id}"]`).click());
        cy.get("[data-testid=family-tree-card-focus]").should("be.visible");
        expectNoOverflow();
      });

      // Editing Kinship (#152) at 390px: the Character picker opens as the
      // phone Sheet with "Créer le Personnage « … »" for a long name, and Add
      // child asks "Qui est … pour … : le père ou la mère ?" with two buttons
      // side by side. The refusal naming the other father is the longest line.
      it("keeps the Character picker and the father/mother question inside the screen", () => {
        cy.openDoc("Paul");
        cy.get("[data-testid=family-father-choose]").scrollIntoView().click();
        cy.get("[data-testid=family-picker]").should("have.attr", "data-shell", "sheet");
        cy.get("[data-testid=family-picker-input]").type("Shelomith daughter of Dibri of the tribe of Dan");
        cy.get("[data-testid=picker-create]").should("be.visible");
        expectNoOverflow();
        cy.get("[data-testid=family-picker-input]").clear().type("Abr");
        cy.get("[data-testid=picker-option]").should("be.visible");
        expectNoOverflow();
        cy.get("body").type("{esc}");
        cy.get("[data-testid=family-picker]").should("not.exist");
        cy.get("[data-testid=family-add-child]").scrollIntoView().click();
        cy.get("[data-testid=family-picker-input]").type("Timothy");
        cy.contains("[data-testid=picker-option]", "Timothy").click();
        cy.get("[data-testid=family-role-question]").should("be.visible");
        expectNoOverflow();
        cy.get("body").type("{esc}");
        cy.openDoc("Abraham");
        cy.get("[data-testid=family-add-child]").scrollIntoView().click();
        cy.get("[data-testid=family-picker-input]").type("Jacob");
        cy.contains("[data-testid=picker-option]", "Jacob").click();
        cy.get("[data-testid=family-refused]").should("be.visible");
        expectNoOverflow();
      });

      it("keeps Unlinked mentions and Linkables inside the screen", () => {
        // "Mentions non liées" and its hint are the longest strings either
        // section carries, and the rows end in a Link button that must not
        // push the excerpt out of the panel.
        cy.openDoc("Antioch");
        cy.get("[data-testid=unlinked-mentions]").should("exist");
        expectNoOverflow();
        cy.openDoc("The brothers at Antioch");
        cy.get("[data-testid=toggle-panel]").click();
        cy.get("[data-testid=linkables]").should("exist");
        expectNoOverflow();
      });

      it("keeps the Bible places named in a Note inside the panel", () => {
        // PLAN §51: a row's name and verse wrap, and so does Show more, and
        // the places a shared name asks between; its ✕ is never pushed out.
        cy.bridge("create_document", {
          docType: "note",
          title: "Paul en Macédoine",
          fields: {},
          body: "Paul quitta Troas pour Philippes, Thessalonique, Bérée, Athènes, Lystre et Icone. Ben-hadad monta à Aphek.\n",
        });
        cy.openApp();
        cy.openDoc("Paul en Macédoine");
        cy.get("[data-testid=toggle-panel]").click();
        cy.get("[data-testid=named-place]").should("have.length", 5);
        cy.get("[data-testid=named-places-more]").click();
        cy.get("[data-testid=named-place]").should("have.length", 7);
        // Spec #515: every row's ✕ stays on screen at phone width.
        cy.get("[data-testid=named-place-hide]").should("have.length", 7).each(($b) => cy.wrap($b).should("be.visible"));
        expectNoOverflow();
        cy.get("[data-testid=named-place-link][data-target='Aphek']").click();
        cy.get("[data-testid=named-place-pick]").should("have.length", 5);
        expectNoOverflow();
      });

      it("keeps the hidden Bible places and their Show again inside the panel", () => {
        // Spec #515: « Noms masqués (3) » and each name with « Réafficher »
        // wrap; a long name never pushes its button out.
        for (const name of ["Philippes", "Thessalonique", "Kibroth-hattaavah"])
          cy.bridge("hide_named_place", { name });
        cy.bridge("create_document", {
          docType: "note",
          title: "Paul en Macédoine",
          fields: {},
          body: "Paul quitta Troas pour Philippes, Thessalonique et Athènes. Israël campa à Kibroth-hattaavah.\n",
        });
        cy.openApp();
        cy.openDoc("Paul en Macédoine");
        cy.get("[data-testid=toggle-panel]").click();
        cy.get("[data-testid=named-places-hidden-toggle]").should("contain", "3").click();
        cy.get("[data-testid=named-place-hidden]").should("have.length", 3);
        cy.get("[data-testid=named-place-show]").should("have.length", 3).each(($b) => cy.wrap($b).should("be.visible"));
        expectNoOverflow();
      });

      it("keeps the Sources row, its chips and the Add Source picker inside the panel", () => {
        // Spec #205: a long Source title truncates inside its chip, and an
        // entry that is no Source carries its hint; the row wraps on a phone.
        const long = "The Endurance of the Faithful in Every Trial of This Present Wicked System of Things";
        cy.bridge("create_document", { docType: "source", title: long, fields: { kind: "book" }, body: "" });
        cy.bridge("create_document", {
          docType: "composition",
          title: "Talk with many Sources",
          fields: { sources: [`[[${long}]]`, "[[A Source that never was in this Vault]]"] },
          body: "",
        });
        cy.openApp();
        cy.openDoc("Talk with many Sources");
        cy.get("[data-testid=toggle-panel]").click();
        cy.get("[data-testid=right-panel] [data-testid=source-chip]").should("be.visible");
        cy.get("[data-testid=right-panel] [data-testid=source-chip-unresolved]").should("be.visible");
        expectNoOverflow();
        // The long title ends in an ellipsis inside its chip, and the chip
        // stays inside the row (#221).
        cy.get("[data-testid=right-panel] [data-testid=sources-row]").then(($row) => {
          const row = $row[0].getBoundingClientRect();
          cy.get("[data-testid=right-panel] [data-testid=source-chip]")
            .first()
            .should(($chip) => {
              const chip = $chip[0].getBoundingClientRect();
              expect(chip.left, "chip starts inside the row").to.be.at.least(row.left - 1);
              expect(chip.right, "chip ends inside the row").to.be.at.most(row.right + 1);
              const title = $chip.find("[data-testid=source-chip-open] .truncate")[0];
              expect(title.ownerDocument.defaultView!.getComputedStyle(title).textOverflow).to.equal("ellipsis");
              expect(title.scrollWidth, "the title is cut with an ellipsis").to.be.greaterThan(title.clientWidth);
            });
        });
        cy.get("[data-testid=right-panel] [data-testid=add-source]").click();
        cy.get("[data-testid=add-source-dialog]").should("be.visible");
        expectNoOverflow();
      });

      it("keeps the Source capture box inside the screen", () => {
        // Two type buttons carrying words, the Source's name beside them, and
        // a Locator whose French label names all three of paragraph, page and
        // timestamp — on a phone, in one row that must wrap rather than widen.
        cy.openDoc("Keep Enduring with Joy");
        cy.get("[data-testid=hub-capture]").should("exist");
        expectNoOverflow();
        cy.get("[data-testid=capture-as-note]").click();
        expectNoOverflow();
      });

      it("keeps a Source's breadcrumb, kind and the sidebar's folders inside the screen", () => {
        // Two parents above the title, the kind picker with its date beside
        // it, and folder names that run longer in French (PLAN §28).
        cy.openDoc("Keep Enduring with Joy");
        cy.get("[data-testid=hub-breadcrumb]").should("exist");
        cy.get("[data-testid=hub-source-kind]").should("exist");
        // The header's actions, the Study note among them (spec #244), in one
        // row that fits a phone.
        cy.get("[data-testid=study-note]").should("be.visible");
        expectNoOverflow();
        cy.get("[data-testid=part-of-edit]").click();
        cy.get("[data-testid=part-of-popover]").should("be.visible");
        expectNoOverflow();
        cy.get("body").type("{esc}");
        cy.get("[data-sidebar=trigger]").first().click();
        cy.get("[data-testid=doc-item][data-active=true]").should("be.visible");
        expectNoOverflow();
      });

      it("keeps a condensed Backlink row, badges and all, inside the screen", () => {
        // The longest row the panel can produce: a merged `via` list after
        // "via"/"Liens entrants", beside the kind markers and the mention
        // count, inside a Card that is overflow-hidden.
        cy.openDoc("Antioch");
        cy.get("[data-testid=backlinks] [data-testid=backlink-row]").should(
          "have.length.greaterThan",
          0,
        );
        expectNoOverflow();
        cy.get("[data-testid=backlink-expand]").first().click();
        cy.get("[data-testid=backlink-occurrences]").should("exist");
        expectNoOverflow();
      });

      // PLAN §35.2: a deep breadcrumb drops its outer parents to an ellipsis
      // and keeps the deepest heading whole, here in long French headings.
      it("keeps a deep Section breadcrumb under a Verse's mention inside the screen", () => {
        const deepest = "Ce qui entretient l’espérance quand l’épreuve dure plus longtemps que prévu";
        cy.bridge("create_document", {
          docType: "note",
          title: "Cy notes d’étude sur l’endurance",
          fields: {},
          body: [
            "# Cy notes d’étude sur l’endurance",
            "## Paragraphe 12 : l’endurance dans les épreuves de la vie",
            "### Ce que Paul écrit aux Romains sur la tribulation",
            `#### ${deepest}`,
            "Romains 5:3 relie la tribulation à l’endurance.",
          ].join("\n\n"),
        });
        cy.openApp();
        cy.palette(">verse");
        cy.get("[data-testid=palette] [cmdk-item][data-value='nav.passage']").click();
        cy.get("[data-testid=goto-passage] input").type("Romans 5:3{enter}");
        cy.get("[data-testid=hub-mentions] [data-testid=mention-row]")
          .filter(':contains("Cy notes d’étude")')
          .find("[data-testid=section-label]")
          .should("be.visible")
          .and("contain", "…")
          .and("contain", deepest);
        expectNoOverflow();
      });

      it("keeps an Unlinked mention's expanded occurrences inside the screen", () => {
        cy.bridge("create_document", {
          docType: "note",
          title: "Cy occurrences d’un nom non lié",
          fields: {},
          body: [
            "# Cy occurrences d’un nom non lié",
            "Troas, au-dessus de toute section.",
            "## Le voyage de Paul et de ses compagnons vers la Macédoine",
            "Ils descendirent à Troas pendant la nuit.",
            "Troas encore, plus tard.",
          ].join("\n\n"),
        });
        cy.openApp();
        cy.openDoc("Troas");
        cy.get("[data-testid=unlinked-mentions] [data-testid=unlinked-row]")
          .filter(':contains("Cy occurrences")')
          .find("[data-testid=unlinked-expand]")
          .click();
        cy.get("[data-testid=unlinked-occurrence]")
          .should("have.length", 3)
          .find("[data-testid=unlinked-occurrence-link]")
          .should("be.visible");
        expectNoOverflow();
      });

      it("keeps the sync setup dialog inside the screen", () => {
        cy.get("[data-sidebar=trigger]").first().click();
        cy.get("[data-testid=nav-settings]").click();
        cy.get("[data-testid=settings-sync-setup]").click();
        cy.get("[data-testid=sync-pairing]").should("be.visible");
        expectNoOverflow();
      });

      // « Pas encore de coordonnées » under a Stop's name, and the Stop
      // picker's gazetteer rows carrying a modern name and « Nouveau Lieu ».
      it("keeps a Journey's Stops and the Stop picker inside the screen", () => {
        cy.openDoc("Paul's second missionary journey");
        cy.get("[data-testid=journey-stop][data-status=no_coords]").should("be.visible");
        cy.get("[data-testid=journey-add-stop]").click();
        cy.get("[data-testid=journey-stop-input]").type("kadesh");
        cy.get("[data-testid=journey-stop-option][data-kind=gazetteer]").should("exist");
        expectNoOverflow();
      });

      // Bible-place rows (spec #403): a shared name with what tells it apart,
      // the modern name, the first verses as Passages and « 18 versets », in
      // the New Place dialog's lookup and the Stop picker, wrapping at phone width.
      it("keeps the Bible-place rows of the lookup and the Stop picker inside the screen", () => {
        cy.get("[data-sidebar=trigger]").first().click();
        cy.get("[data-testid=sidebar-search]").click();
        cy.get("[data-testid=palette] input[cmdk-input]").type(">place");
        cy.get("[data-testid=palette] [cmdk-item][data-value='create.place']").first().click();
        cy.get("[data-testid=new-doc-form] [data-testid=gazetteer] input").type("Antioch");
        cy.get("[data-testid=gazetteer-option] [data-testid=place-row-note]").should("have.length.at.least", 2);
        cy.get("[data-testid=gazetteer-option] [data-testid=place-row-verses]").first().should("be.visible");
        expectNoOverflow();
        // The first Escape closes the lookup's list, the second the dialog.
        cy.get("[data-testid=new-doc-form] [data-testid=gazetteer] input").type("{esc}{esc}");
        cy.get("[data-testid=new-doc-form]").should("not.exist");
        cy.openDoc("Paul's second missionary journey");
        cy.get("[data-testid=journey-add-stop]").click();
        cy.get("[data-testid=journey-stop-input]").type("antioch");
        cy.get("[data-testid=journey-stop-option][data-kind=gazetteer] [data-testid=place-row-count]").should("exist");
        expectNoOverflow();
      });

      // Recognition in the pickers (PLAN §43): the user's own Antioch with the
      // list's note, verses and « Dans votre coffre », and the question
      // « Quel lieu est votre “Jericho” ? » with both Jerichos and its buttons.
      it("keeps the recognized rows and the which-place question inside the screen", () => {
        cy.bridge("create_document", { docType: "place", title: "Jericho", fields: { lat: 31.86, lon: 35.44 }, body: "" });
        cy.openApp();
        cy.openDoc("Paul's second missionary journey");
        cy.get("[data-testid=journey-add-stop]").click();
        cy.get("[data-testid=journey-stop-input]").type("antioch");
        cy.get("[data-testid=journey-stop-option][data-recognized] [data-testid=place-row-tag]").should("be.visible");
        expectNoOverflow();
        cy.get("[data-testid=journey-stop-input]").clear().type("jericho");
        cy.get("[data-testid=journey-stop-option][data-kind=gazetteer]").first().click();
        cy.get("[data-testid=place-question-option]").should("have.length", 2).first().should("be.visible");
        cy.get("[data-testid=place-question-neither]").should("be.visible");
        expectNoOverflow();
        cy.get("[data-testid=place-question-cancel]").click();
        // The shared Place picker marks the Vault's Antioch the same way.
        cy.openDoc("Paul in Rome");
        cy.get("[data-testid=hub-event-place-add]").click();
        cy.get("[data-testid=tie-picker-input]").type("antioch");
        cy.get("[data-testid=picker-option][data-recognized] [data-testid=place-row-tag]").should("be.visible");
        expectNoOverflow();
      });

      // A region's Border section on its Hub (« Pas encore de frontière… »,
      // « Tracer la frontière ») and the Map's drawing bar with its region
      // picker, hint and « Enregistrer la frontière ».
      it("keeps a region's Border section and the Border drawing bar inside the screen", () => {
        cy.openDoc("Egypt");
        cy.get("[data-testid=hub-border]").scrollIntoView().should("be.visible");
        expectNoOverflow();
        cy.get("[data-testid=hub-border-draw]").click();
        cy.get("[data-testid=border-toolbar]").should("be.visible");
        cy.get("[data-testid=border-hint]").should("be.visible");
        expectNoOverflow();
        cy.get("[data-testid=border-cancel]").click();
      });

      // The Merge dialog (ADR 0032): « Fusionner avec un autre Lieu », the
      // page to keep with two long titles, a value both pages set, and a long
      // list of files with « Ses liens suivent la page conservée ».
      it("keeps the Merge dialog inside the screen", () => {
        const long = "The harbour of Neapolis where Paul landed from Samothrace";
        cy.bridge("create_document", {
          docType: "place",
          title: long,
          fields: { kind: "settlement", modern_name: "Kavala on the coast of Macedonia", lat: 40.94, lon: 24.41 },
          body: "",
        });
        for (let i = 1; i <= 8; i++)
          cy.bridge("create_document", {
            docType: "note",
            title: `The voyage from Troas to Neapolis and Philippi, part ${i}`,
            fields: {},
            body: `By [[Places/${long.toLowerCase()}]].`,
          });
        cy.openApp();
        cy.openDoc("Ephesus", { exact: true });
        cy.get("[data-testid=merge-place]").click();
        cy.get("[data-testid=merge-other]").type("harbour of Neapolis");
        cy.contains("[data-testid=picker-option]", long).click();
        cy.get("[data-testid=merge-file]").should("have.length", 10);
        cy.get("[data-testid=merge-conflict]").should("be.visible");
        cy.get("[data-testid=merge-other-site]").should("exist");
        cy.get("[data-testid=merge-confirm]").should("be.visible");
        expectNoOverflow();
        cy.get("[data-testid=merge-cancel]").click();
      });

      // The rough Border that comes with the app (PLAN §46): three buttons in
      // a row (« Utiliser une frontière approximative »), then the words that
      // say it is approximate and credit its source.
      it("keeps a region's rough Border inside the screen", () => {
        cy.openDoc("Egypt");
        cy.get("[data-testid=hub-border-rough]").scrollIntoView().should("be.visible");
        expectNoOverflow();
        cy.get("[data-testid=hub-border-rough]").click();
        cy.get("[data-testid=border-rough]").scrollIntoView().should("be.visible");
        cy.get("[data-testid=hub-border-draw]").should("have.focus");
        expectNoOverflow();
      });

      // A Place's possible sites with every one shown, the user's own
      // included: « Utiliser comme site principal » beside « Modifier » and
      // « Retirer », « Incertain, selon la liste des lieux bibliques » and
      // « Afficher moins de sites », at 390px and 320px (PLAN §47).
      for (const width of [390, 320]) {
        it(`keeps a Place's possible sites, every one shown, inside a ${width}px phone`, () => {
          cy.viewport(width, 740);
          cy.openApp();
          cy.openDoc("Emmaus");
          cy.get("[data-testid=possible-sites-more]").scrollIntoView().click();
          cy.get("[data-testid=possible-site]").should("have.length", 7);
          cy.get("[data-testid=possible-site][data-origin=own] [data-testid=site-remove]").should("exist");
          fillsWidth("[data-testid=possible-site][data-main]", "[data-testid=possible-sites]");
          expectNoOverflow();
        });
      }

      // The verses that name a Place with a long Book open, Jeremiah's 133 on
      // Jerusalem's page, under « Ces versets suivent des traductions
      // anglaises… » and « Cité dans un de vos documents » (PLAN §47).
      for (const width of [390, 320]) {
        it(`keeps the verses that name a Place, a long Book open, inside a ${width}px phone`, () => {
          cy.viewport(width, 740);
          cy.openApp();
          cy.openDoc("Jerusalem");
          cy.contains("[data-testid=place-verses-book]", "133").scrollIntoView().click();
          cy.get("[data-testid=place-verse]").should("have.length", 133);
          cy.get("[data-testid=place-verses-legend]").should("be.visible");
          expectNoOverflow();
        });
      }

      // The Map's panel with its legend and Colour by (« Affichage », « Couleur
      // selon », « Choisissez-en jusqu'à cinq à comparer », « En compléter 1
      // depuis le répertoire »), and a Place's kind picker with « Nouveau
      // genre… » and its icon grid.
      it("keeps the Map's panel, its legend and Colour by, and the kind picker inside the screen", () => {
        cy.get("[data-sidebar=trigger]").first().click();
        cy.get("[data-testid=nav-map]").click();
        cy.get("[data-testid=map-panel-open]").should("be.visible");
        expectNoOverflow();
        cy.get("[data-testid=map-panel-open]").click();
        cy.get("[data-testid=map-legend]").should("be.visible");
        expectNoOverflow();
        cy.get("[data-testid=map-color-by-book]").click();
        cy.get("[data-testid=map-color-values]").should("be.visible");
        expectNoOverflow();
        cy.get("[data-testid=map-color-by-kind]").click();
        cy.openDoc("Mount Sinai");
        cy.get("[data-testid=kind-picker]").click();
        cy.get("[data-testid=kind-new]").click();
        cy.get("[data-testid=kind-new-form]").should("be.visible");
        expectNoOverflow();
      });

      // The Map's panel (« Affichage »): the map type choice (« Atlas »,
      // « Topographique »), Colour by and the legend, at 390px and 320px: all
      // inside the screen and the map, none clipped.
      for (const width of [390, 320]) {
        it(`keeps the Map's panel, its map type choice and legend inside a ${width}px phone`, () => {
          cy.viewport(width, 700);
          cy.openApp();
          cy.get("[data-sidebar=trigger]").first().click();
          cy.get("[data-testid=nav-map]").click();
          cy.get("[data-testid=map-panel-open]").click();
          cy.get("[data-testid=map-type]").should("be.visible");
          cy.get("[data-testid=map-legend]").should("be.visible");
          cy.get("[data-testid=map-type-topographic]").click().should("have.attr", "data-state", "on");
          cy.get("[data-testid=map]").then(($m) => {
            const box = $m[0].getBoundingClientRect();
            for (const id of ["map-panel", "map-type", "map-type-atlas", "map-type-topographic", "map-color-by", "map-legend"])
              cy.get(`[data-testid=${id}]`).should(($e) => {
                const r = $e[0].getBoundingClientRect();
                expect(r.left, `${id} left`).to.be.gte(box.left);
                expect(r.right, `${id} right`).to.be.lte(Math.min(box.right, width));
                expect(r.top, `${id} top`).to.be.gte(box.top);
              });
          });
          // The two choices on one row, side by side.
          cy.get("[data-testid=map-type-atlas]").then(($a) => {
            cy.get("[data-testid=map-type-topographic]").should(($t) => {
              expect($t[0].getBoundingClientRect().left).to.be.gte($a[0].getBoundingClientRect().right - 1);
            });
          });
          expectNoOverflow();
        });
      }

      // A rough Border on the Map (PLAN §46): the legend explains its soft
      // edge (« Frontière approximative : à peu près où se trouvait la
      // région »), wrapped inside the legend at 390px and 320px.
      for (const width of [390, 320]) {
        it(`keeps the legend's rough Border entry inside a ${width}px phone`, () => {
          cy.docByTitle("Egypt").then((egypt) => cy.bridge("use_rough_border", { id: egypt.id }));
          cy.viewport(width, 700);
          cy.openApp();
          cy.get("[data-sidebar=trigger]").first().click();
          cy.get("[data-testid=nav-map]").click();
          cy.get("[data-testid=map-panel-open]").click();
          cy.get("[data-testid=map-legend-rough-border]").should("be.visible");
          cy.get("[data-testid=map-legend]").then(($l) => {
            const box = $l[0].getBoundingClientRect();
            expect(box.right, "legend right").to.be.lte(width);
            cy.get("[data-testid=map-legend-rough-border]").should(($r) => {
              expect($r[0].getBoundingClientRect().right, "entry inside the legend").to.be.lte(box.right);
            });
          });
          expectNoOverflow();
        });
      }

      // Link my Places to the Bible places list (PLAN §50) at 390px and
      // 320px: « Relier mes Lieux à la liste des lieux bibliques » as the
      // title, a Place near two of its name with the doubt line and both
      // choices with their verses, and « Relier 1 Lieu » beside « Annuler ».
      // The dialog fills the screen and wraps.
      for (const width of [390, 320]) {
        it(`keeps the review of Places to link inside a ${width}px phone`, () => {
          cy.bridge("create_document", { docType: "place", title: "Hebron", fields: { lat: 31.53, lon: 35.1 } });
          cy.bridge("create_document", { docType: "place", title: "Jericho", fields: { lat: 31.86, lon: 35.44 } });
          cy.viewport(width, 740);
          cy.openApp();
          cy.runCommand((lang === "fr" ? fr : en).link_places);
          cy.get("[data-testid=link-place]").should("have.length", 2);
          fillsWidth("[data-slot=dialog-content]", "body");
          cy.get("[data-testid=link-places-confirm]").should("be.visible");
          cy.get("[data-testid=link-places-cancel]").should("be.visible");
          expectNoOverflow();
        });
      }

      // A Place's page without an ID: « Relier à la liste des lieux bibliques »
      // and, the first time, the mention of the Command with its long title
      // beside « Compris ». Both wrap.
      it("keeps a Place's link to the Bible places list and its mention inside a 320px phone", () => {
        cy.bridge("create_document", { docType: "place", title: "Hebron", fields: { lat: 31.53, lon: 35.1 } });
        cy.viewport(320, 740);
        cy.openApp();
        cy.openDoc("Hebron");
        cy.get("[data-testid=hub-link-place]").scrollIntoView().should("be.visible");
        cy.get("[data-testid=place-links-mention]").should("be.visible");
        expectNoOverflow();
      });

      // Tutorials are the longest text in the app, in a 390px bottom sheet:
      // the folder-sync ones nest a provider's instructions two levels deep,
      // and French runs half again as long. Settings lists them all for this
      // Device, Pairing included.
      it("keeps every Tutorial Settings lists inside the bottom sheet", () => {
        cy.get("[data-sidebar=trigger]").first().click();
        cy.get("[data-testid=nav-settings]").click();
        // Below the fold on a phone (Appearance comes first): scrolled to,
        // since a card clipped by the page's scroll box is not "visible".
        cy.get("[data-testid=settings-sync]").scrollIntoView().should("be.visible");
        cy.get("[data-testid=tutorial-button]").click();
        cy.get("[data-testid=tutorial-list-item]").its("length").should("be.gte", 2);
        cy.get("[data-testid=tutorial-list-item]").then((items) => {
          const ids = [...items].map((el) => el.getAttribute("data-id")!);
          for (const id of ids) {
            cy.get(`[data-testid=tutorial-list-item][data-id="${id}"]`).click();
            cy.get("[data-testid=tutorial-panel]").should("have.attr", "data-layout", "sheet");
            cy.get("[data-testid=tutorial-body]").should("have.attr", "data-id", id);
            expectNoOverflow();
            cy.get("[data-testid=tutorial-to-list]").click();
          }
        });
      });
    });
  }
});

// The Vault must be closed for the wizard to show, and closed before the app
// opens: a page still reading from it would report that none is open.
describe("Locale layout: the wizard", () => {
  for (const lang of LANGS) {
    // Three cards, each a title beside a badge with a sentence under it, and
    // the French bodies run half again as long: "Un dossier qu'une autre app
    // garde synchronisé…" against "A folder another app keeps in sync…".
    it(`keeps the wizard's three cards inside the screen (${lang})`, () => {
      cy.bridge("set_language", { lang });
      cy.viewport(390, 844);
      cy.bridge("close_vault");
      cy.loadApp();
      cy.get("[data-testid=wizard-step-1]", { timeout: 15000 }).should("exist");
      expectNoOverflow();
      cy.get("[data-testid=wizard-next]").click();
      cy.get("[data-testid=wizard-routes]").should("be.visible");
      expectNoOverflow();
      cy.get("[data-testid=route-local]").click();
      cy.get("[data-testid=route-screen-local]").should("be.visible");
      expectNoOverflow();
    });
  }
});

// The Source capture box is the editor (spec #206, #225): in either mode it
// takes its card's width on a phone, and a long line wraps inside it.
describe("Locale layout: the Source capture box", () => {
  for (const lang of LANGS) {
    it(`keeps the Source capture box inside its card on a phone (${lang})`, () => {
      cy.bridge("set_language", { lang });
      cy.viewport(390, 844);
      cy.openApp();
      cy.openDoc("Keep Enduring with Joy");
      for (const mode of ["clipping", "note"] as const) {
        cy.get(`[data-testid=capture-as-${mode}]`).click();
        cy.get("[data-testid=capture-text]").then(($box) => {
          const card = $box.closest("[data-testid=hub-capture]")[0].getBoundingClientRect();
          const box = $box[0].getBoundingClientRect();
          expect(box.left).to.be.gte(card.left);
          expect(box.right).to.be.lte(card.right);
          expect(box.width).to.be.greaterThan(card.width * 0.8);
        });
        expectNoOverflow();
        expectCompletionOnScreen("[data-testid=capture-text]");
        cy.get("[data-testid=capture-text] .cm-content").type("x".repeat(80) + " Jas 1:2-4");
        expectNoOverflow();
      }
    });

    // A Note takes a Locator beside its title (spec #581): the French label,
    // "Repère (paragraphe, page, minutage)", is the longest, and the two
    // fields and Create wrap onto more rows on a phone rather than overflow.
    for (const width of [390, 320]) {
      it(`keeps a Note's Locator, title and Create inside the Source capture box at ${width}px (${lang})`, () => {
        cy.bridge("set_language", { lang });
        cy.viewport(width, 844);
        cy.openApp();
        cy.openDoc("Keep Enduring with Joy");
        cy.get("[data-testid=capture-as-note]").click();
        cy.get("[data-testid=capture-locator]").should("have.attr", "placeholder", (lang === "en" ? en : fr).locator);
        cy.get("[data-testid=hub-capture]").then(($card) => {
          const card = $card[0].getBoundingClientRect();
          for (const id of ["capture-locator", "capture-title", "capture-submit"]) {
            cy.get(`[data-testid=${id}]`).should(($el) => {
              const r = $el[0].getBoundingClientRect();
              expect(r.left, `${id} starts inside the box`).to.be.gte(card.left);
              expect(r.right, `${id} ends inside the box`).to.be.lte(card.right);
            });
          }
        });
        expectNoOverflow();
      });
    }
  }
});

// The Source picker in a new Clipping (spec #324): a long title and a long
// parent line wrap in its list, and its create panel, date and Cover
// included, takes the dialog's width. Its own describe, so it runs even when
// a case above stops "Locale layout".
describe("Locale layout: the Source picker", () => {
  const book = "The Endurance of the Faithful in Every Trial of This Present Wicked System";
  const chapter = "How the Faithful Kept Their Integrity Under Long and Severe Persecution";
  beforeEach(() => {
    cy.bridge("create_document", { docType: "source", title: book, fields: { kind: "book" }, body: "" });
    cy.bridge("create_document", {
      docType: "source",
      title: chapter,
      fields: { kind: "chapter", parent: `[[${book}]]` },
      body: "",
    });
  });
  for (const lang of LANGS) {
    it(`keeps the Source picker's list and create panel inside a new Clipping on a phone (${lang})`, () => {
      cy.bridge("set_language", { lang });
      cy.viewport(390, 844);
      cy.openApp();
      cy.get("body").type("{ctrl}n");
      cy.get("[data-testid=new-doc-type-clipping]").click();
      cy.get("[data-testid=source-picker]").type("Endurance of the Faithful");
      cy.get("[data-testid=picker-option] [data-testid=source-line]")
        .should("be.visible")
        .and("contain", book);
      fillsWidth("[role=listbox]", "[data-testid=new-doc-form]");
      expectNoOverflow();
      cy.get("[data-testid=source-picker]").clear().type(`${chapter} and Other Long Titles`, { delay: 0 });
      cy.get("[data-testid=picker-create]").click();
      cy.get("[data-testid=source-picker-panel] [data-testid=cover-input]").should("be.visible");
      cy.get("[data-testid=source-picker-kind-chapter]").click();
      cy.get("[data-testid=source-picker-part-of]").type("Endurance");
      cy.contains("[data-testid=picker-option]", book).click();
      fillsWidth("[data-testid=source-picker-panel]", "[data-testid=new-doc-form]");
      expectNoOverflow();
    });

    // A Note's `source` Property (spec #326, F): the picker sits under its
    // label, so its list and its create panel take the panel's whole width.
    it(`keeps a Note's Source picker and its create panel inside the Properties panel on a phone (${lang})`, () => {
      cy.bridge("set_language", { lang });
      cy.viewport(390, 844);
      cy.bridge("create_document", {
        docType: "note",
        title: `Sourced note ${lang}`,
        fields: { source: `[[${chapter}]]` },
        body: "Words.\n",
      });
      cy.openApp();
      cy.openDoc(`Sourced note ${lang}`);
      cy.get("[data-testid=toggle-panel]").click();
      const props = "[data-testid=right-panel] [data-testid=properties]";
      cy.get(`${props} [data-testid=property-source-picker]`).should("have.value", chapter);
      cy.get(`${props} [data-testid=property-source-remove]`).should("be.visible");
      expectNoOverflow();
      cy.get(`${props} [data-testid=property-source-picker]`).clear().type("Endurance of the Faithful");
      cy.get(`${props} [data-testid=picker-option] [data-testid=source-line]`).should("be.visible");
      fillsWidth(`${props} [role=listbox]`, props);
      expectNoOverflow();
      cy.get(`${props} [data-testid=property-source-picker]`).clear().type(`${chapter} and Other Long Titles`, { delay: 0 });
      cy.get(`${props} [data-testid=picker-create]`).click();
      cy.get(`${props} [data-testid=property-source-picker-kind-chapter]`).click();
      cy.get(`${props} [data-testid=property-source-picker-part-of]`).should("be.visible");
      fillsWidth(`${props} [data-testid=property-source-picker-panel]`, props);
      expectNoOverflow();
      cy.get(`${props} [data-testid=property-source-picker-back]`).click();
    });
  }
});

// Part of on a Source's page (spec #325): the breadcrumb's popover holds the
// Source picker, whose long rows wrap and whose create panel takes the
// popover's width. Its own describe, so it merges and runs on its own.
describe("Locale layout: Part of on a Source's page", () => {
  const book = "The Patient Endurance of Those Who Keep Waiting on Jehovah Through Many Trials";
  const chapter = "Why Faithful Servants Kept Waiting Even When the Promise Seemed Far Away";
  const other = "Another Long Book About Keeping Integrity Under Every Kind of Pressure and Trial";
  beforeEach(() => {
    cy.bridge("create_document", { docType: "source", title: book, fields: { kind: "book" }, body: "" });
    cy.bridge("create_document", { docType: "source", title: other, fields: { kind: "book" }, body: "" });
    cy.bridge("create_document", {
      docType: "source",
      title: chapter,
      fields: { kind: "chapter", parent: `[[${book}]]` },
      body: "",
    });
  });
  for (const lang of LANGS) {
    it(`keeps the Part of picker's list and create panel inside its popover on a phone (${lang})`, () => {
      cy.bridge("set_language", { lang });
      cy.viewport(390, 844);
      cy.openApp();
      cy.openDoc(chapter);
      cy.get("[data-testid=part-of-edit]").click();
      cy.get("[data-testid=part-of-popover] [data-testid=part-of-picker]").clear().type("Another Long Book");
      cy.get("[data-testid=part-of-popover] [data-testid=picker-option]").should("be.visible").and("contain", other);
      fillsWidth("[data-testid=part-of-popover] [role=listbox]", "[data-testid=part-of-popover]");
      expectNoOverflow();
      cy.get("[data-testid=part-of-popover] [data-testid=part-of-picker]")
        .clear()
        .type("A New Volume With a Remarkably Long Title for the Phone", { delay: 0 });
      cy.get("[data-testid=part-of-popover] [data-testid=picker-create]").click();
      cy.get("[data-testid=part-of-picker-panel]").should("be.visible");
      fillsWidth("[data-testid=part-of-picker-panel]", "[data-testid=part-of-popover]");
      expectNoOverflow();
      cy.get("[data-testid=part-of-picker-back]").click();
      cy.get("body").type("{esc}");
    });

    // In Properties the picker has the room its label leaves: the panel's
    // kinds take fewer columns there rather than break a word ("Périodiq|ue").
    it(`keeps every kind of the Part of picker's create panel in one piece in Properties on a phone (${lang})`, () => {
      cy.bridge("set_language", { lang });
      cy.viewport(390, 844);
      cy.openApp();
      cy.openDoc(book);
      cy.get("[data-testid=hub-part-of] [data-testid=part-of-picker]").type("A New Volume");
      cy.get("[data-testid=hub-part-of] [data-testid=picker-create]").click();
      cy.get("[data-testid^=part-of-picker-kind-]")
        .should("have.length", 9)
        .each(($b) => {
          const words = $b[0].ownerDocument.createRange();
          words.selectNodeContents($b[0]);
          expect(words.getClientRects(), `"${$b.text()}" on one line`).to.have.length(1);
        });
      expectNoOverflow();
    });
  }
});

// Add Source on a Composition (spec #325): the Source picker's list, a long
// title with its parent line, and its create panel take the dialog's width
// at phone width, with Done below. Its own describe, so it runs on its own.
describe("Locale layout: Add Source", () => {
  const book = "The Endurance of the Faithful Through Every Trial of a Long and Difficult Life";
  const chapter = "How the Faithful Held to Their Integrity Under Severe and Prolonged Persecution";
  const command = { en: "Add Source", fr: "Ajouter une Source" } as const;
  beforeEach(() => {
    cy.bridge("create_document", { docType: "source", title: book, fields: { kind: "book" }, body: "" });
    cy.bridge("create_document", {
      docType: "source",
      title: chapter,
      fields: { kind: "chapter", parent: `[[${book}]]` },
      body: "",
    });
  });
  for (const lang of LANGS) {
    it(`keeps Add Source's list, create panel and Done inside the dialog on a phone (${lang})`, () => {
      cy.bridge("set_language", { lang });
      cy.viewport(390, 844);
      cy.openApp();
      cy.openDoc("Talk on endurance");
      cy.runCommand(command[lang]);
      cy.get("[data-testid=add-source-input]").type("Endurance of the Faithful Through");
      cy.get("[data-testid=picker-option] [data-testid=source-line]").should("be.visible").and("contain", book);
      fillsWidth("[role=listbox]", "[data-testid=add-source-dialog]");
      cy.get("[data-testid=add-source-done]").should("be.visible");
      expectNoOverflow();
      cy.get("[data-testid=add-source-input]").clear().type(`${chapter} and Other Long Titles`, { delay: 0 });
      cy.get("[data-testid=picker-create]").click();
      cy.get("[data-testid=add-source-input-kind-book]").should("have.attr", "aria-checked", "true");
      cy.get("[data-testid=add-source-input-kind-chapter]").click();
      cy.get("[data-testid=add-source-input-part-of]").should("be.visible");
      fillsWidth("[data-testid=add-source-input-panel]", "[data-testid=add-source-dialog]");
      expectNoOverflow();
      // Closed without creating: nothing is written.
      cy.get("[data-testid=add-source-done]").click();
      cy.get("[data-testid=add-source-dialog]").should("not.exist");
    });

    // A phone with its keyboard up: the dialog scrolls to Create.
    it(`scrolls Add Source to its Create on a short screen (${lang})`, () => {
      cy.bridge("set_language", { lang });
      cy.viewport(390, 500);
      cy.openApp();
      cy.openDoc("Talk on endurance");
      cy.runCommand(command[lang]);
      cy.get("[data-testid=add-source-input]").type(`${chapter} and Other Long Titles`, { delay: 0 });
      cy.get("[data-testid=picker-create]").click();
      cy.get("[data-testid=add-source-input-kind-chapter]").click();
      cy.get("[data-testid=add-source-input-confirm]")
        .scrollIntoView()
        .should(($b) => {
          const r = $b[0].getBoundingClientRect();
          expect(r.top, "Create's top on screen").to.be.gte(0);
          expect(r.bottom, "Create's bottom on screen").to.be.lte(500);
        });
      cy.get("[data-testid=add-source-done]").scrollIntoView().should("be.visible").click();
      cy.get("[data-testid=add-source-dialog]").should("not.exist");
    });
  }
});
