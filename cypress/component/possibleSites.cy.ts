// A Place's possible sites on its page (ADR 0033): the section of a Place
// whose site is not settled, the long shots behind Show more, how sure the
// main site is, and what Properties shows of the user's own words.
import { expectConsoleErrors } from "../support/consoleErrors";
import { expectNoOverflow } from "../support/layout";

const EMMAUS = { bible_place: "ae7274b", lat: 31.7929, lon: 35.1642, modern_name: "Qalunya" };
const CAPERNAUM = { bible_place: "af2161c", lat: 32.8811, lon: 35.575, modern_name: "Tell Hum" };

/** Likely, only long shots beside it. */
const MAMRE = { bible_place: "aeb9e97", lat: 31.5565, lon: 35.1053, modern_name: "Ramat el Khalil" };

const section = () => cy.get("[data-testid=possible-sites]");
const more = () => cy.get("[data-testid=possible-sites-more]");
const certainty = () => cy.get("[data-testid=site-certainty]");
const names = (expected: string[]) =>
  cy
    .get("[data-testid=possible-site-name]")
    .should(($n) => expect([...$n].map((n) => n.textContent)).to.deep.equal(expected));

const site = (name: string) => cy.contains("[data-testid=possible-site]", name);
const useMain = (name: string) => site(name).find("[data-testid=site-use-main]");
const sure = () => cy.get("[data-testid=site-certainty-edit]");
const level = (l: string) => cy.get(`[data-testid=site-certainty-${l}]`);
const adder = () => cy.get("[data-testid=site-add]");
const editSite = (name: string) => site(name).find("[data-testid=site-edit]");
const removeSite = (name: string) => site(name).find("[data-testid=site-remove]");
const nameBox = () => cy.get("[data-testid=site-name]");
const coords = () => cy.get("[data-testid=set-location-coords]");
const saveSite = () => cy.get("[data-testid=set-location-use]").click();
const dialog = () => cy.get("[data-testid=set-location]");
const file = (title: string) =>
  cy.docByTitle(title).then((d) => cy.bridge<{ text: string }>("get_document", { id: d.id }).its("text"));

/** A new Place with these Properties, its page open. It stands in for the demo Vault's own of that title (Emmaus). */
function openPlace(title: string, fields: Record<string, unknown>) {
  cy.query<{ id: string; title: string }[]>({ kind: "list", docType: "place" }).then((places) => {
    const own = places.find((p) => p.title === title);
    if (own) cy.bridge("delete_document", { id: own.id });
  });
  cy.bridge("create_document", { docType: "place", title, fields });
  cy.openApp();
  cy.openDoc(title);
  cy.hubTitle(title);
}

/** Emmaus with a site of the user's own. */
const LATRUN = { ...EMMAUS, possible_sites: ["Latrun (31.838, 34.98)"] };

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

  it("a settled Place with no other site, and one with no ID, show only the button to add one", () => {
    cy.openApp();
    cy.openDoc("Ephesus");
    cy.hubTitle("Ephesus");
    adder().should("contain", "Add a possible site");
    section().should("not.exist");
    more().should("not.exist");
    openPlace("Our garden", { lat: 1, lon: 2 });
    adder().should("be.visible");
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

  it("Use as main site moves the Place, its modern name with it, in one save; the old main site stays", () => {
    openPlace("Emmaus", { ...EMMAUS, site_certainty: "likely" });
    names(["Qalunya", "Emmaus Nicopolis", "El Qubeibeh"]);
    const saves: string[] = [];
    cy.answer("save_document", (args, real) => {
      saves.push(String(args.text));
      return real();
    });
    site("Qalunya").find("[data-testid=site-use-main]").should("not.exist");
    useMain("El Qubeibeh").should("have.attr", "aria-label", "Use as main site: El Qubeibeh").click();
    names(["El Qubeibeh", "Qalunya", "Emmaus Nicopolis"]);
    site("El Qubeibeh").should("have.attr", "data-main");
    site("El Qubeibeh").should("have.focus");
    // The user's word was said of the other site.
    certainty().should("have.attr", "data-by", "list");
    cy.get("[data-testid=property-lat] input").should("have.value", "31.8399");
    cy.get("[data-testid=property-modern_name] input").should("have.value", "El Qubeibeh");
    cy.then(() => expect(saves).to.have.length(1));
    file("Emmaus")
      .should("contain", "lat: 31.8399\nlon: 35.1369\nmodern_name: El Qubeibeh\n")
      .and("not.contain", "site_certainty")
      .and("not.contain", "possible_sites");
  });

  it("a position the user set stays listed, as theirs, once another site is the main one, and swaps back", () => {
    openPlace("Emmaus", { ...EMMAUS, lat: 31.9, lon: 35 });
    useMain("Emmaus Nicopolis").click();
    names(["Emmaus Nicopolis", "Qalunya", "El Qubeibeh", "The position you set"]);
    site("The position you set").should("have.attr", "data-origin", "own");
    useMain("The position you set").click();
    names(["The position you set", "Qalunya", "Emmaus Nicopolis", "El Qubeibeh"]);
    site("The position you set").should("have.focus");
    file("Emmaus").should("contain", 'possible_sites: ["The position you set (31.9, 35)"]').and("contain", "lat: 31.9\n");
  });

  it("a swap that settles the Place closes the section, the focus on how sure the site is", () => {
    openPlace("Capernaum", { ...CAPERNAUM, lat: 32.8647, lon: 35.5361, modern_name: "Khirbet Minyeh" });
    useMain("Tell Hum").click();
    section().should("not.exist");
    certainty().should("contain", "Well established, says the list");
    sure().should("have.focus");
  });

  it("a failed save says so, and the page stays as it was, the focus on the button", () => {
    openPlace("Emmaus", EMMAUS);
    expectConsoleErrors("disk full", "could not save");
    cy.answer("save_document", () => Promise.reject("disk full"));
    useMain("El Qubeibeh").click();
    cy.contains("[data-sonner-toast]", "Could not save this change").should("be.visible");
    names(["Qalunya", "Emmaus Nicopolis", "El Qubeibeh"]);
    useMain("El Qubeibeh").should("have.focus");
    cy.get("[data-testid=property-lat] input").should("have.value", "31.7929");
    file("Emmaus").should("contain", "modern_name: Qalunya");
  });

  /** Hold the next save until `letGo`; `asked` is how many saves were sent, `written` how many are over. `fails`: it then fails. */
  function holdSave(fails = false) {
    const held = { letGo: () => {}, asked: 0, written: 0 };
    const gate = new Promise<void>((go) => (held.letGo = go));
    cy.answer("save_document", async (args, real) => {
      if (++held.asked === 1) await gate;
      // A flush tries a save again: the first choice's tries all fail.
      if (fails && !String(args.text).includes("Latrun")) throw "disk full";
      const d = real();
      held.written++;
      return d;
    });
    return held;
  }
  const saving = (held: { asked: number }) => cy.wrap(held).its("asked").should("equal", 1);

  it("a choice made while another is being saved is kept: both are in the file, the focus on the last one", () => {
    openPlace("Emmaus", LATRUN);
    const held = holdSave();
    removeSite("Latrun").click();
    names(["Qalunya", "Emmaus Nicopolis", "El Qubeibeh"]);
    saving(held);
    useMain("El Qubeibeh").click();
    cy.then(() => held.letGo());
    names(["El Qubeibeh", "Qalunya", "Emmaus Nicopolis"]);
    site("El Qubeibeh").should("have.focus");
    file("Emmaus").should("contain", "modern_name: El Qubeibeh").and("not.contain", "possible_sites");
  });

  it("a menu open when a save ends keeps the focus, and its choice is kept too", () => {
    openPlace("Emmaus", LATRUN);
    const held = holdSave();
    removeSite("Latrun").click();
    names(["Qalunya", "Emmaus Nicopolis", "El Qubeibeh"]);
    saving(held);
    sure().click();
    level("likely").should("be.visible");
    cy.then(() => held.letGo());
    cy.wrap(held).its("written").should("equal", 1);
    file("Emmaus").should("not.contain", "possible_sites");
    cy.focused().closest("[role=menu]").should("exist");
    level("likely").click();
    cy.menuClosed();
    certainty().should("have.attr", "data-by", "user").and("have.attr", "data-level", "likely");
    sure().should("have.focus");
    file("Emmaus").should("contain", "site_certainty: likely").and("not.contain", "possible_sites");
  });

  it("a word chosen while another is being saved is the one the file ends up with", () => {
    openPlace("Emmaus", LATRUN);
    const held = holdSave();
    sure().click();
    level("likely").click();
    cy.menuClosed();
    saving(held);
    sure().click();
    level("well_established").click();
    cy.menuClosed();
    cy.then(() => held.letGo());
    certainty().should("have.attr", "data-level", "well_established");
    sure().should("have.focus");
    file("Emmaus").should("contain", "site_certainty: well established").and("contain", "Latrun (31.838, 34.98)");
  });

  it("a site added while a choice is being saved is kept, and the dialog closes once it is written", () => {
    openPlace("Emmaus", EMMAUS);
    const held = holdSave();
    sure().click();
    level("likely").click();
    cy.menuClosed();
    saving(held);
    adder().click();
    nameBox().type("Latrun");
    coords().type("31.838, 34.98");
    saveSite();
    dialog().should("be.visible");
    cy.then(() => held.letGo());
    dialog().should("not.exist");
    site("Latrun").should("have.focus");
    file("Emmaus").should("contain", "site_certainty: likely").and("contain", "Latrun (31.838, 34.98)");
  });

  it("a failed save says so, and the choice made meanwhile is still written", () => {
    openPlace("Emmaus", LATRUN);
    expectConsoleErrors("disk full", "could not save");
    const held = holdSave(true);
    removeSite("Latrun").click();
    names(["Qalunya", "Emmaus Nicopolis", "El Qubeibeh"]);
    saving(held);
    sure().click();
    level("likely").click();
    cy.menuClosed();
    cy.then(() => held.letGo());
    cy.contains("[data-sonner-toast]", "Could not save this change").should("be.visible");
    names(["Qalunya", "Emmaus Nicopolis", "El Qubeibeh", "Latrun"]);
    certainty().should("have.attr", "data-by", "user");
    sure().should("have.focus");
    file("Emmaus").should("contain", "site_certainty: likely").and("contain", "Latrun (31.838, 34.98)");
  });

  it("a word on the main site is never said of the one a choice before it put there", () => {
    openPlace("Emmaus", LATRUN);
    const held = holdSave();
    removeSite("Latrun").click();
    names(["Qalunya", "Emmaus Nicopolis", "El Qubeibeh"]);
    saving(held);
    // It waits, so the page still shows Qalunya as the main site.
    useMain("El Qubeibeh").click();
    sure().click();
    level("likely").click();
    cy.menuClosed();
    cy.then(() => held.letGo());
    cy.contains("[data-sonner-toast]", "Nothing was changed").should("be.visible");
    names(["El Qubeibeh", "Qalunya", "Emmaus Nicopolis"]);
    certainty().should("have.attr", "data-by", "list");
    sure().should("have.focus");
    file("Emmaus").should("contain", "modern_name: El Qubeibeh").and("not.contain", "site_certainty");
  });

  it("a site the choice before it made the main one is not removed, and that is said", () => {
    openPlace("Emmaus", { ...EMMAUS, possible_sites: ["Latrun (31.838, 34.98)", "Abu (31.8, 35.1)"] });
    const held = holdSave();
    removeSite("Abu").click();
    names(["Qalunya", "Emmaus Nicopolis", "El Qubeibeh", "Latrun"]);
    saving(held);
    useMain("Latrun").click();
    removeSite("Latrun").click();
    cy.then(() => held.letGo());
    cy.contains("[data-sonner-toast]", "Nothing was changed").should("be.visible");
    names(["Latrun", "Qalunya", "Emmaus Nicopolis", "El Qubeibeh"]);
    file("Emmaus").should("contain", 'possible_sites: ["Latrun (31.838, 34.98)"]').and("contain", "lat: 31.838\n");
  });

  it("a site edited while the choice that makes it the main one is waiting takes the edit, the Place with it", () => {
    openPlace("Emmaus", { ...EMMAUS, possible_sites: ["Latrun (31.838, 34.98)", "Abu (31.8, 35.1)"] });
    const held = holdSave();
    removeSite("Abu").click();
    names(["Qalunya", "Emmaus Nicopolis", "El Qubeibeh", "Latrun"]);
    saving(held);
    useMain("Latrun").click();
    editSite("Latrun").click();
    nameBox().clear().type("Latrun abbey");
    saveSite();
    cy.then(() => held.letGo());
    dialog().should("not.exist");
    names(["Latrun abbey", "Qalunya", "Emmaus Nicopolis", "El Qubeibeh"]);
    site("Latrun abbey").should("have.attr", "data-main");
    site("Latrun abbey").should("have.focus");
    cy.get("[data-sonner-toast]").should("not.exist");
    file("Emmaus")
      .should("contain", 'possible_sites: ["Latrun abbey (31.838, 34.98)"]')
      .and("contain", "modern_name: Latrun abbey");
  });

  it("Remove pressed again while it waits removes the site once, says nothing, and the focus goes to the next", () => {
    openPlace("Emmaus", { ...EMMAUS, possible_sites: ["Latrun (31.838, 34.98)", "Abu (31.8, 35.1)"] });
    const held = holdSave();
    useMain("El Qubeibeh").click();
    site("El Qubeibeh").should("have.attr", "data-main");
    saving(held);
    removeSite("Latrun").click();
    removeSite("Latrun").click();
    cy.then(() => held.letGo());
    names(["El Qubeibeh", "Qalunya", "Emmaus Nicopolis", "Abu"]);
    site("Abu").should("have.focus");
    cy.get("[data-sonner-toast]").should("not.exist");
    file("Emmaus").should("contain", 'possible_sites: ["Abu (31.8, 35.1)"]');
  });

  it("a dialog cancelled while its site is saving closes no other, and leaves the focus to the choice made since", () => {
    openPlace("Emmaus", LATRUN);
    const held = holdSave();
    adder().click();
    nameBox().type("Har Karkom");
    coords().type("30.28, 34.73");
    saveSite();
    saving(held);
    nameBox().type("{esc}");
    dialog().should("not.exist");
    adder().click();
    nameBox().type("Abu");
    cy.then(() => held.letGo());
    cy.wrap(held).its("written").should("equal", 1);
    file("Emmaus").should("contain", "Har Karkom (30.28, 34.73)");
    names(["Qalunya", "Emmaus Nicopolis", "El Qubeibeh", "Latrun", "Har Karkom"]);
    dialog().should("be.visible");
    nameBox().should("have.value", "Abu").and("have.focus");
    coords().type("31.8, 35.1");
    saveSite();
    dialog().should("not.exist");
    site("Abu").should("have.focus");
  });

  it("Remove of a site that a waiting edit renamed changes nothing, and that is said", () => {
    openPlace("Emmaus", LATRUN);
    const held = holdSave();
    useMain("El Qubeibeh").click();
    site("El Qubeibeh").should("have.attr", "data-main");
    saving(held);
    editSite("Latrun").click();
    nameBox().clear().type("Latrun abbey");
    saveSite();
    nameBox().type("{esc}");
    dialog().should("not.exist");
    removeSite("Latrun").click();
    cy.then(() => held.letGo());
    cy.contains("[data-sonner-toast]", "Nothing was changed").should("be.visible");
    names(["El Qubeibeh", "Qalunya", "Emmaus Nicopolis", "Latrun abbey"]);
    file("Emmaus").should("contain", 'possible_sites: ["Latrun abbey (31.838, 34.98)"]');
  });

  it("Remove of a site removed before and added back is said too when it no longer fits", () => {
    openPlace("Emmaus", LATRUN);
    removeSite("Latrun").click();
    names(["Qalunya", "Emmaus Nicopolis", "El Qubeibeh"]);
    file("Emmaus").should("not.contain", "possible_sites");
    adder().click();
    nameBox().type("Latrun");
    coords().type("31.838, 34.98");
    saveSite();
    dialog().should("not.exist");
    const held = holdSave();
    sure().click();
    level("likely").click();
    cy.menuClosed();
    saving(held);
    useMain("Latrun").click();
    removeSite("Latrun").click();
    cy.then(() => held.letGo());
    cy.contains("[data-sonner-toast]", "Nothing was changed").should("be.visible");
    site("Latrun").should("have.attr", "data-main");
  });

  it("a cancelled dialog whose site is there already leaves the focus to the choice made since", () => {
    openPlace("Emmaus", LATRUN);
    const held = holdSave();
    sure().click();
    level("likely").click();
    cy.menuClosed();
    saving(held);
    adder().click();
    nameBox().type("Latrun");
    coords().type("31.838, 34.98");
    saveSite();
    nameBox().type("{esc}");
    dialog().should("not.exist");
    useMain("El Qubeibeh").click();
    // The later choice's own save is held too: the focus must not go to Latrun meanwhile.
    const later = holdSave();
    cy.then(() => held.letGo());
    cy.contains("[data-sonner-toast]", "already").should("be.visible");
    saving(later);
    site("Latrun").should("not.have.focus");
    cy.then(() => later.letGo());
    site("El Qubeibeh").should("have.attr", "data-main");
    site("El Qubeibeh").should("have.focus");
  });

  it("choices still waiting when the Place is left go to that Place", () => {
    openPlace("Emmaus", LATRUN);
    file("Ephesus").then((before) => {
      const held = holdSave();
      useMain("El Qubeibeh").click();
      site("El Qubeibeh").should("have.attr", "data-main");
      saving(held);
      removeSite("Latrun").click();
      cy.openDoc("Ephesus");
      cy.hubTitle("Ephesus");
      cy.then(() => held.letGo());
      cy.wrap(held).its("written").should("equal", 2);
      file("Emmaus").should("contain", "modern_name: El Qubeibeh").and("not.contain", "possible_sites");
      file("Ephesus").should("equal", before);
    });
  });

  it("a double click makes one choice, not one more on the row that took its place", () => {
    openPlace("Emmaus", { ...EMMAUS, possible_sites: ["Latrun (31.838, 34.98)", "Abu (31.8, 35.1)"] });
    useMain("Emmaus Nicopolis").dblclick();
    names(["Emmaus Nicopolis", "Qalunya", "El Qubeibeh", "Latrun", "Abu"]);
    site("Emmaus Nicopolis").should("have.focus");
  });

  it("the user's word overrules the list's, and goes back to it", () => {
    openPlace("Emmaus", EMMAUS);
    sure().click();
    level("back").should("not.exist");
    level("likely").click();
    cy.menuClosed();
    certainty().should("have.attr", "data-by", "user").and("contain", "Likely, in your judgement");
    sure().should("have.focus");
    file("Emmaus").should("contain", "site_certainty: likely");
    sure().click();
    level("back").should("contain", "Uncertain").click();
    cy.menuClosed();
    certainty().should("have.attr", "data-by", "list").and("have.attr", "data-level", "uncertain");
    sure().should("have.focus");
    file("Emmaus").should("not.contain", "site_certainty");
  });

  it("a word that settles the Place closes the section, and can still be taken back on a later visit", () => {
    openPlace("Mamre", MAMRE);
    names(["Ramat el Khalil"]);
    sure().click();
    level("well_established").click();
    cy.menuClosed();
    section().should("not.exist");
    certainty().should("contain", "Well established, in your judgement");
    sure().should("have.focus");
    cy.openDoc("Ephesus");
    cy.hubTitle("Ephesus");
    cy.openDoc("Mamre");
    cy.hubTitle("Mamre");
    section().should("not.exist");
    cy.get("[data-testid=property-site_certainty]").should("not.exist");
    sure().click();
    level("back").click();
    cy.menuClosed();
    section().should("exist");
    sure().should("have.focus");
    file("Mamre").should("not.contain", "site_certainty");
  });

  it("Set location elsewhere takes the user's word away with the site it was said of; a comment beside it stays, and is said", () => {
    const setLocation = (at: string) => {
      cy.get("[data-testid=set-location-open]").click();
      coords().clear().type(at);
      saveSite();
      dialog().should("not.exist");
    };
    openPlace("Emmaus", EMMAUS);
    sure().click();
    level("likely").click();
    cy.menuClosed();
    certainty().should("have.attr", "data-by", "user");
    setLocation("31.9, 35");
    names(["The position you set", "Qalunya", "Emmaus Nicopolis", "El Qubeibeh"]);
    certainty().should("not.exist");
    file("Emmaus")
      .should("contain", "lat: 31.9\n")
      .and("not.contain", "site_certainty")
      .and("not.contain", "possible_sites");
    cy.docByTitle("Emmaus").then((d) =>
      cy.bridge<{ text: string }>("get_document", { id: d.id }).then(({ text }) =>
        cy.bridge("save_document", { id: d.id, text: text.replace("lat:", "site_certainty: likely # Dalman\nlat:") }),
      ),
    );
    cy.openApp();
    cy.openDoc("Emmaus");
    certainty().should("have.attr", "data-by", "user");
    setLocation("32, 35");
    cy.contains("[data-sonner-toast]", "How sure the site is").should("be.visible");
    cy.get("[data-testid=property-lat] input").should("have.value", "32");
    cy.get("[data-testid=property-site_certainty]").should("exist");
    file("Emmaus").should("contain", "site_certainty: likely # Dalman").and("contain", "lat: 32\n");
  });

  it("a site the list does not rate says nothing until the user does, and nothing once they take it back", () => {
    openPlace("Emmaus", { ...EMMAUS, lat: 31.9, lon: 35 });
    certainty().should("not.exist");
    sure().should("contain", "Say how sure it is").click();
    level("uncertain").click();
    cy.menuClosed();
    certainty().should("contain", "Uncertain, in your judgement");
    sure().click();
    level("back").should("contain", "Remove my judgement").click();
    cy.menuClosed();
    certainty().should("not.exist");
    sure().should("have.focus");
  });

  it("a Property with the user's comment in it is never rewritten: the swap says where to change it", () => {
    openPlace("Emmaus", { ...EMMAUS, lat: 31.9, lon: 35 });
    cy.docByTitle("Emmaus").then((d) =>
      cy.bridge<{ text: string }>("get_document", { id: d.id }).then(({ text }) =>
        cy.bridge("save_document", {
          id: d.id,
          text: text.replace("lat:", "possible_sites:\n  - Latrun (31.838, 34.98) # Dalman\nlat:"),
        }),
      ),
    );
    cy.openApp();
    cy.openDoc("Emmaus");
    useMain("Qalunya").click();
    cy.contains("[data-sonner-toast]", "Other possible sites is written in a form").should("be.visible");
    names(["The position you set", "Qalunya", "Emmaus Nicopolis", "El Qubeibeh", "Latrun"]);
    cy.get("[data-testid=property-possible_sites]").should("exist");
    file("Emmaus").should("contain", "# Dalman").and("contain", "lat: 31.9");
  });

  it("a Place without an ID takes a site by typed coordinates; a missing name or position is said, the focus on it", () => {
    openPlace("Our garden", {});
    adder().click();
    // Nothing is chosen yet: no pin, no coordinates.
    coords().should("have.value", "");
    cy.get("[data-testid=set-location-pin]").should("be.empty");
    cy.get("[data-testid=gazetteer] input").should("have.focus");
    coords().focus().blur();
    cy.get("[data-testid=set-location-coords-error]").should("not.exist");
    saveSite();
    cy.get("[data-testid=site-name-error]").should("contain", "name");
    cy.get("[data-testid=set-location-coords-error]").should("be.visible");
    nameBox().should("have.focus").and("have.attr", "aria-invalid", "true").type("Har Karkom (north), by the well");
    cy.get("[data-testid=site-name-error]").should("not.exist");
    coords().type("95, 34.73");
    saveSite();
    cy.get("[data-testid=set-location-coords-error]").should("contain", "from -90 to 90");
    coords().should("have.focus").and("have.value", "95, 34.73").clear().type("30.28, 34.73");
    cy.get("[data-testid=set-location-pin] .map-pin").should("exist");
    saveSite();
    dialog().should("not.exist");
    names(["Har Karkom (north), by the well"]);
    site("Har Karkom").should("have.focus").and("have.attr", "data-origin", "own");
    file("Our garden").should("contain", 'possible_sites: ["Har Karkom (north), by the well (30.28, 34.73)"]');
    useMain("Har Karkom").click();
    cy.get("[data-testid=property-lat] input").should("have.value", "30.28");
  });

  it("a lookup fills the name and the position; a click on the map moves it; a name the user typed stays", () => {
    openPlace("Capernaum", CAPERNAUM);
    const look = (name: string) => {
      cy.get("[data-testid=gazetteer] input").type(name);
      cy.get("[data-testid=gazetteer-option]").contains("[data-testid=place-row-name]", new RegExp(`^${name}$`)).click();
    };
    adder().click();
    look("Emmaus");
    nameBox().should("have.value", "Qalunya");
    coords().should("have.value", "31.7929, 35.1642");
    look("Cana");
    nameBox().should("not.have.value", "Qalunya").clear().type("Bethsaida road");
    look("Emmaus");
    nameBox().should("have.value", "Bethsaida road");
    cy.get("[data-testid=set-location-map]").should("have.attr", "data-ready", "true").click(80, 60);
    coords().should("not.have.value", "31.7929, 35.1642");
    nameBox().should("have.value", "Bethsaida road");
    saveSite();
    // No longer settled: the section opens.
    names(["Tell Hum", "Bethsaida road"]);
    site("Bethsaida road").should("have.focus");
  });

  it("cancel and Escape add nothing, the focus back on the button; Escape closes an open lookup first", () => {
    openPlace("Our garden", {});
    adder().click();
    nameBox().type("Nowhere");
    cy.contains("[role=dialog] button", "Cancel").click();
    dialog().should("not.exist");
    adder().should("have.focus").click();
    nameBox().should("have.value", "");
    cy.get("[data-testid=gazetteer] input").type("Emmaus");
    cy.get("[data-testid=gazetteer-option]").should("exist");
    cy.get("[data-testid=gazetteer] input").type("{esc}");
    cy.get("[data-testid=gazetteer-option]").should("not.exist");
    dialog().should("be.visible");
    cy.get("[data-testid=gazetteer] input").type("{esc}");
    dialog().should("not.exist");
    adder().should("have.focus");
    section().should("not.exist");
    file("Our garden").should("not.contain", "possible_sites");
  });

  it("a site already there is not added twice, even one behind Show more: the focus goes to it", () => {
    openPlace("Capernaum", CAPERNAUM);
    adder().click();
    nameBox().type("Khirbet Minyeh");
    coords().type("32.8647, 35.5361");
    saveSite();
    cy.contains("[data-sonner-toast]", "already").should("be.visible");
    dialog().should("not.exist");
    site("Khirbet Minyeh").should("have.focus").and("have.attr", "data-origin", "list");
    file("Capernaum").should("not.contain", "possible_sites");
  });

  it("the user's own sites are edited and removed, never the list's; an unreadable entry stays as written", () => {
    openPlace("Emmaus", { ...EMMAUS, possible_sites: ["Motza", "Latrun (31.838123, 34.98)", "Abu (31.8, 35.1)"] });
    site("El Qubeibeh").find("[data-testid=site-edit], [data-testid=site-remove]").should("not.exist");
    editSite("Latrun").click();
    nameBox().should("have.value", "Latrun").clear().type("Latrun, the abbey");
    coords().should("have.value", "31.8381, 34.9800");
    saveSite();
    dialog().should("not.exist");
    names(["Qalunya", "Emmaus Nicopolis", "El Qubeibeh", "Latrun, the abbey", "Abu"]);
    site("Latrun, the abbey").should("have.focus");
    // The position was not touched: it keeps the digits the dialog does not show.
    file("Emmaus").should("contain", 'possible_sites: [Motza, "Latrun, the abbey (31.838123, 34.98)", "Abu (31.8, 35.1)"]');
    editSite("Latrun").click();
    nameBox().type("{esc}");
    dialog().should("not.exist");
    editSite("Latrun").should("have.focus");
    removeSite("Latrun").click();
    names(["Qalunya", "Emmaus Nicopolis", "El Qubeibeh", "Abu"]);
    site("Abu").should("have.focus");
    removeSite("Abu").click();
    names(["Qalunya", "Emmaus Nicopolis", "El Qubeibeh"]);
    adder().should("have.focus");
    file("Emmaus").should("contain", "possible_sites: [Motza]");
  });

  it("editing a site of the user's that is the main one moves the Place; it has no Remove", () => {
    openPlace("Our garden", { lat: 31.838, lon: 34.98, modern_name: "Latrun", possible_sites: ["Latrun (31.838, 34.98)"] });
    removeSite("Latrun").should("not.exist");
    editSite("Latrun").click();
    coords().clear().type("32, 35");
    saveSite();
    site("Latrun").should("have.attr", "data-main");
    site("Latrun").should("have.focus");
    cy.get("[data-testid=property-lat] input").should("have.value", "32");
    names(["Latrun"]);
  });

  it("removing the last site of the user's closes the section of a Place then settled, the focus on the button", () => {
    openPlace("Capernaum", { ...CAPERNAUM, possible_sites: ["Latrun (31.838, 34.98)"] });
    removeSite("Latrun").click();
    section().should("not.exist");
    adder().should("have.focus");
    file("Capernaum").should("not.contain", "possible_sites");
  });

  it("a failed save says so and keeps what was typed in the dialog; a failed Remove keeps the site", () => {
    openPlace("Emmaus", LATRUN);
    expectConsoleErrors("disk full", "could not save");
    let full = true;
    cy.answer("save_document", (_args, real) => (full ? Promise.reject("disk full") : real()));
    removeSite("Latrun").click();
    cy.contains("[data-sonner-toast]", "Could not save this change").should("be.visible");
    removeSite("Latrun").should("have.focus");
    adder().click();
    nameBox().type("Har Karkom");
    coords().type("30.28, 34.73");
    saveSite();
    cy.contains("[data-sonner-toast]", "Could not save this change").should("be.visible");
    dialog().should("be.visible");
    nameBox().should("have.value", "Har Karkom");
    coords().should("have.value", "30.28, 34.73");
    file("Emmaus")
      .should("not.contain", "Har Karkom")
      .and("contain", "Latrun")
      .then(() => (full = false));
    saveSite();
    dialog().should("not.exist");
    names(["Qalunya", "Emmaus Nicopolis", "El Qubeibeh", "Latrun", "Har Karkom"]);
    site("Har Karkom").should("have.focus");
  });

  it("a site gone from the file while it was edited is said, and what was typed stays in the dialog", () => {
    openPlace("Emmaus", LATRUN);
    editSite("Latrun").click();
    // As after another device took the entry out.
    cy.answer("edit_place_sites", () => []);
    nameBox().clear().type("Abbey");
    saveSite();
    cy.contains("[data-sonner-toast]", "no longer in the file").should("be.visible");
    dialog().should("be.visible");
    nameBox().should("have.value", "Abbey");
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
      sure().click();
      level("back").should("be.visible");
      expectNoOverflow();
    });

    it(`the dialog for a site of the user's fits a phone, its messages too (${lang})`, () => {
      cy.bridge("set_language", { lang });
      cy.viewport(375, 667);
      openPlace("Emmaus", LATRUN);
      editSite("Latrun").scrollIntoView().click();
      nameBox().clear();
      coords().clear().type("95, 400");
      saveSite();
      cy.get("[data-testid=site-name-error]").should("exist");
      cy.get("[data-testid=set-location-coords-error]").should("exist");
      expectNoOverflow();
      cy.get("[role=dialog]").should(($d) => expect($d[0].getBoundingClientRect().bottom).to.be.lte(667));
      cy.get("[data-testid=set-location-use]").scrollIntoView().should("be.visible");
    });

    it(`fits a phone with only the user's word to show (${lang})`, () => {
      cy.bridge("set_language", { lang });
      cy.viewport(390, 844);
      openPlace("Mamre", { ...MAMRE, site_certainty: "well established" });
      sure().scrollIntoView().should("be.visible");
      section().should("not.exist");
      expectNoOverflow();
    });
  }
});
