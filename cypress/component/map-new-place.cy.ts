// New Place here on the Map (#567): right-clicking empty land, or a finger
// held still on it, offers a New Place there. The New Place window opens with
// that position; nothing is written until Create, Cancel leaves the Map as it
// was, and after Create the Map shows the new pin. Never on a pin, never while
// a Border is drawn, never from a drag; + Place stays.
import { drawnSelector, mapFitted, mapSettled, revealPin } from "../support/map";
import { emptyLand, holdOnMap, lngLatAt, rightClickMap, type MapPoint } from "../support/mapPoint";

const offer = () => cy.get("[data-testid=map-new-place-here]");
const form = () => cy.get("[data-testid=new-doc-form]");
const canvas = () => cy.get("[data-testid=map] .maplibregl-canvas");
const places = () => cy.query<{ id: string; title: string; lat?: number | null; lon?: number | null }[]>({ kind: "list", docType: "place" });

function openMap() {
  cy.runCommand("Go to Map");
  mapFitted();
  mapSettled();
}

/** The New Place window's position is the point's, to the precision the Map reports its view. */
function expectPositionOf(p: MapPoint) {
  lngLatAt(p).then(({ lat, lng }) => {
    cy.get("[data-testid=new-lat]").invoke("val").then((v) => expect(Number(v)).to.be.closeTo(lat, 0.02));
    cy.get("[data-testid=new-lon]").invoke("val").then((v) => expect(Number(v)).to.be.closeTo(lng, 0.02));
  });
}

describe("Map: New Place here", () => {
  beforeEach(() => {
    cy.openApp();
    openMap();
  });

  it("is offered on a right-click on empty land, and opens New Place with that position; Cancel writes nothing, the focus on the Map", () => {
    places().then((before) => {
      emptyLand().then((p) => {
        rightClickMap(p);
        offer().should("be.visible").and("contain", "New Place here").and("have.focus");
        cy.get("[data-testid=map-new-place-menu]").should("have.attr", "aria-label", "New Place here");
        offer().click();
        form().should("be.visible");
        cy.get("[data-testid=new-doc-type-place]").should("have.attr", "data-state", "on");
        expectPositionOf(p);
      });
      cy.get("[data-testid=new-doc-cancel]").click();
      form().should("not.exist");
      offer().should("not.exist");
      canvas().should("have.focus");
      places().should("have.length", before.length);
    });
    // + Place stays.
    cy.get("[data-testid=map-new-place]").should("be.visible");
  });

  it("after Create stays on the Map and shows the new pin there", () => {
    emptyLand().then((p) => {
      rightClickMap(p);
      offer().click();
      cy.get("[data-testid=new-doc-title]").type("Ebenezer");
      cy.get("[data-testid=submit-doc]").click();
      form().should("not.exist");
      cy.get("[data-testid=map]").should("exist");
      lngLatAt(p).then(({ lat, lng }) =>
        places().should((all) => {
          const made = all.find((d) => d.title === "Ebenezer");
          expect(made, "the new Place").to.exist;
          expect(made!.lat).to.be.closeTo(lat, 0.02);
          expect(made!.lon).to.be.closeTo(lng, 0.02);
        }),
      );
      revealPin("Ebenezer");
      cy.contains("[data-testid=map] [data-testid=map-pin]", "Ebenezer").should("exist");
    });
  });

  it("after Create shows the new pin though a filter would hide it", () => {
    cy.get("[data-testid=map-search]").type("Jerusalem");
    cy.get("[data-testid=map-search-only]").click();
    cy.get("[data-testid=map-active-title]").should("contain", "Jerusalem");
    mapSettled();
    emptyLand().then((p) => rightClickMap(p));
    offer().click();
    cy.get("[data-testid=new-doc-title]").type("Ebenezer");
    cy.get("[data-testid=submit-doc]").click();
    form().should("not.exist");
    cy.docByTitle("Ebenezer").then((made) => cy.get(drawnSelector(made.id)).should("exist"));
    // The filter stays as it was.
    cy.get("[data-testid=map-active-title]").should("contain", "Jerusalem");
  });

  it("closes the offer when the Map moves", () => {
    emptyLand().then((p) => rightClickMap(p));
    offer().should("be.visible");
    // A narrower window resizes the Map, which moves it: the point is no longer where the offer stands.
    cy.viewport(1000, 633);
    offer().should("not.exist");
    form().should("not.exist");
  });

  it("closes with Escape, the focus on the Map, and writes nothing", () => {
    emptyLand().then((p) => rightClickMap(p));
    offer().should("have.focus");
    cy.focused().type("{esc}");
    offer().should("not.exist");
    form().should("not.exist");
    canvas().should("have.focus");
  });

  it("is not offered on a pin", () => {
    revealPin("Jerusalem");
    cy.contains("[data-testid=map] [data-testid=map-pin]", "Jerusalem").find(".map-pin").rightclick({ force: true });
    cy.get("[data-testid=map-pin-card]").should("not.exist");
    offer().should("not.exist");
  });

  it("is not offered while a Border is being drawn", () => {
    cy.openDoc("Egypt");
    cy.hubTitle("Egypt");
    cy.get("[data-testid=hub-border-draw]").click();
    cy.get("[data-testid=border-toolbar]").should("be.visible");
    mapSettled();
    emptyLand().then((p) => {
      rightClickMap(p);
      holdOnMap(p);
    });
    offer().should("not.exist");
    cy.get("[data-testid=border-toolbar]").should("be.visible");
  });

  it("is offered where a finger is held still on empty land, with that position", () => {
    emptyLand().then((p) => {
      holdOnMap(p);
      offer().should("be.visible");
      offer().click();
      form().should("be.visible");
      expectPositionOf(p);
    });
  });

  it("is not offered by a drag that then stays still, nor by a finger held on a pin", () => {
    emptyLand().then((p) => holdOnMap(p, { moveBy: 40 }));
    offer().should("not.exist");
    revealPin("Jerusalem");
    cy.contains("[data-testid=map] [data-testid=map-pin]", "Jerusalem")
      .find(".map-pin")
      .then(($pin) => {
        const r = $pin[0].getBoundingClientRect();
        const x = r.left + r.width / 2;
        const y = r.top + r.height / 2;
        const send = (type: string) =>
          $pin[0].dispatchEvent(
            new PointerEvent(type, { pointerId: 1, pointerType: "touch", isPrimary: true, clientX: x, clientY: y, bubbles: true, cancelable: true }),
          );
        send("pointerdown");
        cy.wait(700);
        cy.then(() => send("pointerup"));
      });
    offer().should("not.exist");
  });
});
