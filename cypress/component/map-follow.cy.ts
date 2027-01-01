// More of the Map's follow panel: a Character followed from their page (spec
// #545), and what each Stop shows (spec #544). Following a Journey itself is in
// map-journeys.cy.ts.
import { mapSettled } from "../support/map";
import {
  ANTIOCH,
  centre,
  CORINTH,
  currentStop,
  follow,
  followJourney,
  JERUSALEM,
  openMap,
  PAUL,
  showOnly,
  stops,
  titleFilter,
} from "../support/mapPage";

/** The follow panel's row of the Stop numbered `n`. */
const stopRow = (n: number) => cy.get(`[data-testid=map-follow-stop][data-n=${n}]`);
/** Its distance from the Stop before, read as a number (`data-distance`, in the unit shown). */
const distance = (n: number) =>
  stopRow(n).find("[data-testid=map-follow-distance]").then(($d) => Number($d.attr("data-distance")));
/** The titles of the Events a Stop lists, in order. */
const stopEvents = (n: number) =>
  stopRow(n).then(($r) => [...$r.find("[data-testid=map-follow-event]")].map((el) => el.textContent));

// Following a Character (spec #545): Show on map on their page steps
// through the Places of their life in date order, in the panel a Journey
// uses. Jesus in the demo Vault: born in Bethlehem (2 BCE), taken into
// Egypt (c. 1 BCE), dead in Jerusalem (14 Nisan 33 CE, and the Event
// "Death of Jesus" there), and on the road to Emmaus with no Date.
const BETHLEHEM = "01M26CD24KGX597H40KHE068A6";

/** The titles of the steps listed, in order, Places of the whole life included. */
const stepTitles = () =>
  stops().then(($s) => [...$s].map((el) => el.querySelector("[data-testid=map-follow-stop-title]")!.textContent));

/** Open the Character's page and press Show on map there. */
function followCharacter(title: string) {
  cy.openDoc(title);
  cy.get("[data-testid=character-show-on-map]").scrollIntoView().click();
  mapSettled();
}

describe("Map: following a Character", () => {
  beforeEach(() => cy.openApp());

  it("opens the panel from a Character's page on their birth, Events and death in date order, the undated last; no line", () => {
    followCharacter("Jesus");
    follow().should("be.visible").and("have.focus");
    cy.get("[data-testid=map-follow-title]").should("have.text", "Jesus");
    cy.get("[data-testid=map-follow-dates]").should("have.text", "2 BCE – 14 Nisan 33 CE");
    stepTitles().should("deep.equal", ["Bethlehem", "Egypt", "Jerusalem", "Emmaus"]);
    stops().eq(1).find("[data-testid=map-follow-tie]").should("have.text", "Flight into Egypt · c. 1 BCE");
    stops().each(($s, i) => expect($s).to.have.attr("data-n", String(i + 1)));
    // How they are at each, as written; the Event with no Date marked.
    stops().eq(0).find("[data-testid=map-follow-tie]").should("have.text", "Born here · 2 BCE");
    stops().eq(2).find("[data-testid=map-follow-tie]").then(($t) =>
      expect([...$t].map((el) => el.textContent)).to.deep.equal(["Death of Jesus · 14 Nisan 33 CE", "Died here · 14 Nisan 33 CE"]),
    );
    stops().eq(3).should("have.attr", "data-mark", "undated").find("[data-testid=map-follow-undated]").should("have.text", "Undated");
    stops().eq(3).find("[data-testid=map-follow-tie]").should("have.text", "Jesus on the road to Emmaus");
    cy.get("[data-testid=map-follow-undated]").should("have.length", 1);
    cy.get("[data-testid=map-follow-lifelong]").should("not.exist");
    // No line between their Places, and no distance claimed.
    cy.get("[data-testid=map] .map-route").should("not.exist");
    cy.get("[data-testid=map-follow-distance]").should("not.exist");
    cy.get(`[data-testid=map] [data-testid=map-pin][data-current=true]`).should("have.attr", "data-id", BETHLEHEM);
    cy.get("[data-testid=map-follow-previous]").should("not.exist");
    cy.get("[data-testid=map-follow-status]").should("have.text", "Place 1 of 4: Bethlehem");
    cy.get("[data-testid=map-follow-next]").click();
    cy.get("[data-testid=map-follow-status]").should("have.text", "Place 2 of 4: Egypt");
  });

  it("goes to the Place of each step, the Map on each", () => {
    followCharacter("Jesus");
    cy.get("[data-testid=map-follow-stop][data-n=3]").click();
    currentStop(3, JERUSALEM);
    mapSettled();
    centre().should(([lat, lon]) => {
      expect(lat).to.be.closeTo(31.78, 0.1);
      expect(lon).to.be.closeTo(35.22, 0.1);
    });
  });

  it("lists the Places of their whole life apart, marked, and only undated Events when that is all there is", () => {
    cy.restartEngine({
      "Characters/anna.md":
        '---\ntype: character\ntitle: "Anna"\nplaces: ["[[Jerusalem]]", "[[Bethlehem]]"]\n---\nA prophetess (Lu 2:36).\n',
      "Events/anna in the temple.md":
        '---\ntype: event\ntitle: "Anna in the temple"\nplace: "[[Jerusalem]]"\ncharacters: ["[[Anna]]"]\n---\n',
    });
    cy.openApp();
    followCharacter("Anna");
    cy.get("[data-testid=map-follow-dates]").should("not.exist");
    stepTitles().should("deep.equal", ["Jerusalem", "Jerusalem", "Bethlehem"]);
    stops().eq(0).should("have.attr", "data-mark", "undated");
    cy.get("[data-testid=map-follow-lifelong]").within(() => {
      cy.get("[data-testid=map-follow-lifelong-title]").should("have.text", "All their life");
      stops().should("have.length", 2).each(($s) => expect($s).to.have.attr("data-mark", "lifelong"));
    });
    // The Places of a whole life are stepped through too, after the rest.
    cy.get("[data-testid=map-follow-stop][data-n=3]").click();
    cy.get("[data-testid=map-follow-status]").should("have.text", "Place 3 of 3: Bethlehem");
    cy.get("[data-testid=map-follow-next]").should("not.exist");
  });

  it("has no Show on map for a Character with nothing to show", () => {
    cy.restartEngine({ "Characters/nobody.md": '---\ntype: character\ntitle: "Nobody"\n---\nNo Places at all.\n' });
    cy.openApp();
    cy.openDoc("Nobody");
    cy.get("[data-testid=hub-ties]").should("exist");
    cy.get("[data-testid=character-show-on-map]").should("not.exist");
    cy.openDoc("Jesus");
    cy.get("[data-testid=character-show-on-map]").should("exist");
  });

  it("shows their Places whatever the filters say; closing puts the filters back, the focus on the Map", () => {
    openMap();
    showOnly("Rome");
    cy.get(`[data-testid=map] [data-testid=map-pin][data-id=${BETHLEHEM}]`).should("not.exist");
    cy.openDoc("Jesus");
    cy.get("[data-testid=character-show-on-map]").scrollIntoView().click();
    mapSettled();
    titleFilter().should("contain", "Rome");
    for (const id of [BETHLEHEM, JERUSALEM]) cy.get(`[data-testid=map] [data-testid=map-pin][data-id=${id}]`).should("exist");
    cy.get("[data-testid=map-follow-close]").click();
    follow().should("not.exist");
    titleFilter().should("contain", "Rome");
    cy.get(`[data-testid=map] [data-testid=map-pin][data-id=${BETHLEHEM}]`).should("not.exist");
    cy.get("[data-testid=map] .maplibregl-canvas").should("have.focus");
  });

  it("opens the Character's page from Open their page", () => {
    followCharacter("Jesus");
    cy.get("[data-testid=map-follow-edit]").should("contain.text", "Open their page").click();
    cy.get("[data-testid=map]").should("not.exist");
    cy.get("[data-testid=character-show-on-map]").should("exist");
  });
});

describe("Map: what each Stop shows", () => {
  beforeEach(() => cy.openApp());

  it("shows the straight-line distance from the Stop before, in kilometres, and the climb or descent", () => {
    openMap();
    followJourney(PAUL);
    // The first Stop has no Stop before it.
    stopRow(1).find("[data-testid=map-follow-distance]").should("not.exist");
    stopRow(1).find("[data-testid=map-follow-climb]").should("not.exist");
    // Ephesus to Jerusalem: about 994 km in a straight line, up to Jerusalem's ~750 m.
    stopRow(5).find("[data-testid=map-follow-distance]").should("contain", "km").and("not.contain", "last Stop drawn");
    distance(5).should("be.within", 985, 1005);
    stopRow(5).find("[data-testid=map-follow-climb]").should("have.attr", "data-way", "climb").and("contain", "m");
    stopRow(5)
      .find("[data-testid=map-follow-climb]")
      .should(($c) => expect(Number($c.attr("data-metres"))).to.be.within(500, 900));
    // Jerusalem to Antioch: about 500 km, down.
    distance(6).should("be.within", 490, 510);
    stopRow(6).find("[data-testid=map-follow-climb]").should("have.attr", "data-way", "descent");
  });

  it("keeps a Stop with no position, says why, and counts the next from the last Stop drawn", () => {
    openMap();
    followJourney(PAUL);
    stopRow(2).find("[data-testid=map-follow-why]").should("have.attr", "data-status", "no_coords").and("not.be.empty");
    stopRow(2).find("[data-testid=map-follow-distance]").should("not.exist");
    // Corinth after Troas: from Antioch, about 1,194 km, and it says so.
    stopRow(3).find("[data-testid=map-follow-distance]").should("have.attr", "data-from", ANTIOCH).and("contain", "Antioch");
    distance(3).should("be.within", 1180, 1210);
    // Ephesus follows a drawn Stop: from Corinth, no word about it.
    stopRow(4).find("[data-testid=map-follow-distance]").should("not.have.attr", "data-from");
    distance(4).should("be.within", 380, 400);
  });

  it("lists the Events there in the Journey's Dates or naming its Characters, those naming them first", () => {
    openMap();
    followJourney(PAUL);
    // Paul in Corinth names Paul; Gallio names no one but falls in c. 49-52 CE.
    stopEvents(3).should("deep.equal", ["Paul in Corinth", "Gallio proconsul of Achaia"]);
    stopRow(3).find("[data-testid=map-follow-event]").first().should("have.attr", "data-names", "true");
    stopRow(3).find("[data-testid=map-follow-event]").last().should("have.attr", "data-names", "false");
    stopEvents(4).should("deep.equal", ["Paul in Ephesus"]);
    // Jerusalem's Events are of other years and name neither Paul nor Timothy.
    stopEvents(5).should("deep.equal", []);
  });

  it("skips no Event for a Period", () => {
    openMap();
    followJourney(PAUL);
    // David's years: the Journey and every Event at its Stops lie outside them.
    cy.get("[data-testid=period]").click();
    cy.get("[data-testid=period-from]").type("1100");
    cy.get("[data-testid=period-to]").type("1000");
    cy.closePopover();
    cy.get(`[data-testid=map] [data-testid=map-pin][data-id=${CORINTH}]`).should("exist");
    stopEvents(3).should("deep.equal", ["Paul in Corinth", "Gallio proconsul of Achaia"]);
    stopEvents(4).should("deep.equal", ["Paul in Ephesus"]);
  });

  it("counts in miles once Settings says so, and keeps the choice", () => {
    cy.runCommand("Go to Settings");
    cy.get("[data-testid=settings-distance-unit]").should("contain", "Kilometres").click();
    cy.get("[data-testid=settings-distance-unit-miles]").click();
    cy.get("[data-testid=settings-distance-unit]").should("contain", "Miles").and("have.focus");
    cy.bridge<{ distance_unit?: string }>("get_settings").its("distance_unit").should("equal", "miles");
    openMap();
    followJourney(PAUL);
    // Ephesus to Jerusalem: about 994 km, 618 miles.
    stopRow(5).find("[data-testid=map-follow-distance]").should("contain", "mi").and("not.contain", "km");
    distance(5).should("be.within", 610, 625);
  });
});
