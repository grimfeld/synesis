// A Place's possible sites on its page (ADR 0033): the section of a Place
// whose site is not settled, the long shots behind Show more, how sure the
// main site is, and what Properties shows of the user's own words.
import { expectNoOverflow } from "../support/layout";

const EMMAUS = { bible_place: "ae7274b", lat: 31.7929, lon: 35.1642, modern_name: "Qalunya" };
const CAPERNAUM = { bible_place: "af2161c", lat: 32.8811, lon: 35.575, modern_name: "Tell Hum" };

const section = () => cy.get("[data-testid=possible-sites]");
const more = () => cy.get("[data-testid=possible-sites-more]");
const certainty = () => cy.get("[data-testid=site-certainty]");
const names = (expected: string[]) =>
  cy
    .get("[data-testid=possible-site-name]")
    .should(($n) => expect([...$n].map((n) => n.textContent)).to.deep.equal(expected));

/** A new Place with these Properties, its page open. */
function openPlace(title: string, fields: Record<string, unknown>) {
  cy.bridge("create_document", { docType: "place", title, fields });
  cy.openApp();
  cy.openDoc(title);
  cy.hubTitle(title);
}

describe("Possible sites", () => {
  it("Emmaus: three sites, the main one marked, how sure it is, and the long shots behind Show more", () => {
    openPlace("Emmaus", EMMAUS);
    names(["Qalunya", "Emmaus Nicopolis", "El Qubeibeh"]);
    cy.get("[data-testid=possible-site-main]").should("have.length", 1);
    cy.get("[data-testid=possible-site][data-main]").should("contain", "Qalunya").and("contain", "Main site");
    certainty().should("have.attr", "data-level", "uncertain").and("have.attr", "data-by", "list");
    certainty().should("contain", "Uncertain, says the list of Bible places");
    more().should("have.attr", "aria-expanded", "false").click();
    names(["Qalunya", "Emmaus Nicopolis", "El Qubeibeh", "Artas", "Khirbet Khamasa", "Abu Ghosh"]);
    more().should("have.attr", "aria-expanded", "true").and("have.focus").click();
    names(["Qalunya", "Emmaus Nicopolis", "El Qubeibeh"]);
  });

  it("Capernaum: settled, so no section, only Show more for its long shots, which keeps the focus", () => {
    openPlace("Capernaum", CAPERNAUM);
    more().should("contain", "Show more possible sites");
    section().should("not.exist");
    more().click();
    names(["Tell Hum", "Khirbet Minyeh"]);
    certainty().should("have.attr", "data-level", "well_established");
    more().should("have.focus").click();
    section().should("not.exist");
    more().should("have.focus");
  });

  it("a settled Place with no other site, and one with no ID, show nothing", () => {
    cy.openApp();
    cy.openDoc("Ephesus");
    cy.hubTitle("Ephesus");
    cy.get("[data-testid=property-lat]").should("exist");
    section().should("not.exist");
    more().should("not.exist");
    openPlace("Our garden", { lat: 1, lon: 2 });
    cy.get("[data-testid=property-lat]").should("exist");
    section().should("not.exist");
    more().should("not.exist");
  });

  it("a position that is not one of the list's sites is the main site, with nothing said of how sure it is", () => {
    openPlace("Emmaus", { ...EMMAUS, lat: 31.9, lon: 35 });
    names(["The position you set", "Qalunya", "Emmaus Nicopolis", "El Qubeibeh"]);
    cy.get("[data-testid=possible-site][data-main]").should("have.attr", "data-origin", "position");
    certainty().should("not.exist");
  });

  it("the user's own sites and their word are in the section, not in Properties", () => {
    openPlace("Emmaus", {
      ...EMMAUS,
      possible_sites: ["Latrun (31.838, 34.98)"],
      site_certainty: "likely",
    });
    names(["Qalunya", "Emmaus Nicopolis", "El Qubeibeh", "Latrun"]);
    certainty().should("have.attr", "data-by", "user").and("contain", "Likely, in your judgement");
    cy.get("[data-testid=property-lat]").should("exist");
    cy.get("[data-testid=property-possible_sites]").should("not.exist");
    cy.get("[data-testid=property-site_certainty]").should("not.exist");
  });

  it("an unreadable site or word stays in Properties, as written, saying why; made readable there, it moves to the section", () => {
    openPlace("Emmaus", {
      ...EMMAUS,
      possible_sites: ["Latrun (31.838, 34.98)", "Har Karkom"],
      site_certainty: "sure",
    });
    names(["Qalunya", "Emmaus Nicopolis", "El Qubeibeh", "Latrun"]);
    certainty().should("have.attr", "data-by", "list");
    cy.get("[data-testid=property-site_certainty]").should("contain", "Write well established, likely or uncertain");
    cy.get("[data-testid=property-possible_sites]").should("contain", "Har Karkom (30.28, 34.73)");
    cy.get("[data-testid=property-possible_sites] input")
      .should("have.value", "Latrun (31.838, 34.98), Har Karkom")
      .type(" (30.28, 34.73)")
      .blur();
    names(["Qalunya", "Emmaus Nicopolis", "El Qubeibeh", "Latrun", "Har Karkom"]);
    cy.get("[data-testid=property-possible_sites]").should("not.exist");
  });

  it("the Place pickers do not say how sure a site is", () => {
    openPlace("Our garden", {});
    cy.get("[data-testid=set-location-open]").click();
    cy.get("[data-testid=gazetteer] input").type("Emmaus");
    cy.get("[data-testid=gazetteer-option]")
      .should("contain", "Emmaus")
      .invoke("text")
      .should("not.match", /uncertain|likely|established|338/i);
  });

  for (const lang of ["en", "fr"] as const) {
    it(`fits a phone, with a long name (${lang})`, () => {
      cy.bridge("set_language", { lang });
      cy.viewport(390, 844);
      openPlace("Emmaus", {
        ...EMMAUS,
        possible_sites: [`${"The spring below the old road to the coast ".repeat(3)}(31.838, 34.98)`, "Unread"],
        site_certainty: "likely",
      });
      more().scrollIntoView().click();
      section().should("contain", lang === "fr" ? "Site principal" : "Main site");
      expectNoOverflow();
    });
  }
});
