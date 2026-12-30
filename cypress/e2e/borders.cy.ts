// Drawing a region's Border on the Map (ADR 0023): click corners, double-click
// to close, and the region is drawn filled; the Border is a `.geojson` file
// beside the Place, named in its `border` Property. Egypt is the demo vault's
// region with coordinates and no Border (Judah has one already).
import { mapSettled, placeCorners, showAll } from "../support/map";
import { vaultFile } from "../support/vault";

describe("Borders", () => {
  // Map filters and Colour by are this Device's real settings: start from
  // none, so the region wears its kind's colour, and put them back after.
  let saved = { books: [] as number[], mentionedOnly: false, colorBy: "kind" };
  before(() => {
    cy.bridge<{ map_books?: number[]; map_mentioned_only?: boolean; map_color_by?: string }>("get_settings").then((s) => {
      saved = { books: s.map_books ?? [], mentionedOnly: s.map_mentioned_only ?? false, colorBy: s.map_color_by ?? "kind" };
    });
  });
  after(() => cy.bridge("set_map_filters", saved));
  beforeEach(() => {
    cy.bridge("set_map_filters", { books: [], mentionedOnly: false, colorBy: "kind" });
    // The spec shares one copy of the demo vault: each test starts with Egypt
    // as the demo has it, a region with no Border.
    cy.docByTitle("Egypt").then((egypt) => cy.bridge("delete_border", { id: egypt.id }));
    cy.openApp();
  });

  /** Place three corners around the middle of the Map and double-click a fourth. */
  const drawSquare = () => placeCorners([[200, 150], [320, 150], [320, 260], [200, 260]]);

  it("draws a Border from the region's Hub and shows the region filled", () => {
    cy.openDoc("Egypt");
    cy.hubTitle("Egypt");
    cy.get("[data-testid=hub-border]").should("exist");
    cy.get("[data-testid=border-none]").should("exist");
    cy.get("[data-testid=hub-border-draw]").click();

    cy.get("[data-testid=border-toolbar]").should("be.visible");
    cy.docByTitle("Egypt").then((egypt) => {
      cy.get("[data-testid=border-region]").should("have.value", egypt.id);
      drawSquare();
      cy.get("[data-testid=border-toolbar]").should("not.exist");
      // The region is drawn as a filled area in its own colour.
      cy.get(`[data-testid=map-border][data-id=${egypt.id}]`)
        .should("exist")
        .and("have.attr", "data-color", "--c-kind-region")
        .and("have.attr", "fill-opacity");
      // A `.geojson` beside the Place, named in `border`.
      const dir = egypt.path.replace(/[^/]+$/, "");
      cy.task<string | null>("file:read", vaultFile(`${dir}Egypt.geojson`)).then((text) => {
        const geo = JSON.parse(text ?? "{}");
        expect(geo.type).to.equal("FeatureCollection");
        expect(geo.features[0].geometry.type).to.equal("Polygon");
        expect(geo.features[0].geometry.coordinates[0]).to.have.length(5);
      });
      cy.task<string>("file:read", vaultFile(egypt.path)).then((text) => {
        expect(text).to.match(/^border: "\[\[Egypt\.geojson\]\]"$/m);
      });
    });
  });

  it("edits a Border's corners and deletes it", () => {
    cy.openDoc("Egypt");
    cy.get("[data-testid=hub-border-draw]").click();
    drawSquare();
    cy.docByTitle("Egypt").then((egypt) => cy.get(`[data-testid=map-border][data-id=${egypt.id}]`).should("exist"));

    // Back on the Hub the Border is named, and can be edited corner by corner.
    cy.openDoc("Egypt");
    cy.get("[data-testid=border-file]").should("contain", "Egypt.geojson");
    cy.get("[data-testid=hub-border-draw]").should("contain", "Edit Border").click();
    cy.get("[data-testid=border-corner]").should("have.length", 4);
    // While it is being edited, the saved area gives way to the draft.
    cy.get("[data-testid=map-border-draft]").should("exist");
    cy.docByTitle("Egypt").then((egypt) => {
      cy.get(`[data-testid=map-border][data-id=${egypt.id}]`).should("not.exist");
      const dir = egypt.path.replace(/[^/]+$/, "");
      const file = vaultFile(`${dir}Egypt.geojson`);
      cy.task<string>("file:read", file).then((before) => {
        // Drag one corner, then save.
        cy.get("[data-testid=border-corner]").first().parent()
          .trigger("mousedown", { button: 0, force: true })
          .trigger("mousemove", { clientX: 150, clientY: 120, force: true });
        cy.get("[data-testid=map]").trigger("mousemove", 140, 110, { force: true }).trigger("mouseup", { force: true });
        cy.get("[data-testid=border-save]").click();
        cy.get("[data-testid=border-toolbar]").should("not.exist");
        cy.task<string>("file:read", file).should("not.equal", before);
      });

      // Delete: the file and the Property go, and the region is a name again.
      cy.runCommand("Draw Border");
      cy.get("[data-testid=border-region]").select(egypt.id);
      cy.get("[data-testid=border-delete]").click();
      cy.get("[data-testid=confirm-batch]").click();
      cy.get(`[data-testid=map-border][data-id=${egypt.id}]`).should("not.exist");
      cy.task<boolean>("file:exists", file).should("equal", false);
      cy.task<string>("file:read", vaultFile(egypt.path)).should("not.match", /^border:/m);
    });
  });

  // A drag by mouse moves the corner and adds none, though the button comes
  // up over the map and a click follows there.
  it("moves a corner of an open outline by mouse without adding one", () => {
    cy.runCommand("Draw Border");
    cy.docByTitle("Egypt").then((egypt) => cy.get("[data-testid=border-region]").select(egypt.id));
    mapSettled();
    cy.get("[data-testid=map]").click(200, 150);
    cy.get("[data-testid=border-corner]").should("have.length", 1);
    cy.wait(300);
    cy.get("[data-testid=map]").click(320, 150);
    cy.get("[data-testid=border-corner]").should("have.length", 2);
    // Each handle is named, not MapLibre's English "Map marker" button.
    cy.get("[data-testid=map] .map-border-corner").each(($c, i) => {
      expect($c.attr("role")).to.equal("img");
      expect($c.attr("aria-label")).to.equal(`Border corner ${i + 1}`);
    });
    const centre = ($el: JQuery<HTMLElement>) => {
      const r = $el[0].getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    };
    const mouse = { eventConstructor: "MouseEvent", button: 0, force: true };
    cy.get("[data-testid=border-corner]")
      .first()
      .then(($h) => {
        const from = centre($h);
        const to = { clientX: from.x - 50, clientY: from.y + 70 };
        cy.wrap($h).parent().trigger("mousedown", mouse).trigger("mousemove", { ...mouse, ...to });
        // The handle lets the pointer through while it is dragged: the button
        // comes up over the map, and the click lands there.
        cy.get("[data-testid=map] .maplibregl-canvas").trigger("mouseup", { ...mouse, ...to }).trigger("click", { ...mouse, ...to });
        cy.get("[data-testid=border-corner]").should("have.length", 2);
        cy.get("[data-testid=border-corner]")
          .first()
          .should(($moved) => {
            const at = centre($moved);
            expect(Math.hypot(at.x - to.clientX, at.y - to.clientY), "the corner is where it was dropped").to.be.lessThan(2);
          });
      });
  });

  it("saves nothing over a Border that has not loaded, and edits it once it has", () => {
    // The Hub's Edit Border opens the Map before the Borders have loaded.
    cy.openDoc("Judah");
    cy.get("[data-testid=hub-border-draw]").should("contain", "Edit Border");
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    cy.intercept("POST", "**/invoke/query", (req) => {
      if ((req.body as { query: { kind: string } }).query.kind === "borders") return held.then(() => req.continue());
    });
    cy.get("[data-testid=hub-border-draw]").click();
    cy.get("[data-testid=border-toolbar]").should("be.visible");
    cy.get("[data-testid=map]").click(200, 150);
    cy.get("[data-testid=map]").click(320, 150);
    cy.get("[data-testid=map]").click(320, 260);
    // Three corners would do for a Border, but Judah's own is still on its way.
    cy.get("[data-testid=border-corner]").should("have.length", 3);
    cy.get("[data-testid=border-save]").should("be.disabled").then(() => answer());
    // It opens with the corners it was saved with, ready to edit.
    cy.docByTitle("Judah").then((judah) => {
      cy.readFile("examples/demo-vault/Places/judah.geojson").then((raw) => {
        const geo = typeof raw === "string" ? JSON.parse(raw) : raw;
        const ring = (geo.features ? geo.features[0].geometry : (geo.geometry ?? geo)).coordinates[0] as unknown[];
        cy.get("[data-testid=border-region]").should("have.value", judah.id);
        cy.get("[data-testid=border-corner]").should("have.length", ring.length - 1);
        cy.get("[data-testid=border-save]").should("be.enabled");
      });
    });
    cy.get("[data-testid=border-cancel]").click();
  });

  it("imports a Border from a .geojson file, every piece kept", () => {
    cy.openDoc("Egypt");
    cy.hubTitle("Egypt");
    cy.get("[data-testid=hub-border-import]").click();
    cy.get("[data-testid=border-input]").selectFile("cypress/fixtures/egypt.geojson", { force: true });
    cy.get("[data-testid=border-file]").should("contain", "Egypt.geojson");
    // Two pieces: the drawing mode cannot edit it corner by corner.
    cy.get("[data-testid=hub-border-draw]").should("contain", "Draw Border");
    cy.docByTitle("Egypt").then((egypt) => {
      const dir = egypt.path.replace(/[^/]+$/, "");
      cy.task<string | null>("file:read", vaultFile(`${dir}Egypt.geojson`)).then((text) => {
        const geo = JSON.parse(text ?? "{}");
        expect(geo.features[0].properties.name).to.equal("Egypt");
        expect(geo.features[0].geometry.type).to.equal("MultiPolygon");
        expect(geo.features[0].geometry.coordinates).to.have.length(2);
      });
      cy.task<string>("file:read", vaultFile(egypt.path)).then((text) => {
        expect(text).to.match(/^border: "\[\[Egypt\.geojson\]\]"$/m);
      });
      // On the Map the region is one filled area of two pieces.
      cy.runCommand("Go to Map");
      cy.get(`[data-testid=map-border][data-id=${egypt.id}]`)
        .should("have.length", 1)
        .invoke("attr", "d")
        .then((d) => expect(String(d).match(/M/g)).to.have.length(2));
    });
  });

  /** Open the drawing mode on Egypt and place three corners before the Borders load. */
  const drawBeforeBordersLoad = () => {
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    cy.intercept("POST", "**/invoke/query", (req) => {
      if ((req.body as { query: { kind: string } }).query.kind === "borders") return held.then(() => req.continue());
    });
    cy.get("[data-testid=hub-border-draw]").click();
    cy.get("[data-testid=border-toolbar]").should("be.visible");
    cy.get("[data-testid=map]").click(200, 150);
    cy.get("[data-testid=map]").click(320, 150);
    cy.get("[data-testid=map]").click(320, 260);
    cy.get("[data-testid=border-corner]").should("have.length", 3).then(() => answer());
  };

  it("says a Border has several pieces before it can be drawn over, however early the drawing", () => {
    cy.openDoc("Egypt");
    cy.hubTitle("Egypt");
    cy.get("[data-testid=hub-border-import]").click();
    cy.get("[data-testid=border-input]").selectFile("cypress/fixtures/egypt.geojson", { force: true });
    cy.get("[data-testid=border-file]").should("contain", "Egypt.geojson");
    drawBeforeBordersLoad();
    // The corners go, so that nothing can be saved before the notice is read.
    cy.get("[data-testid=border-hint]").should("contain", "several pieces");
    cy.get("[data-testid=border-corner]").should("not.exist");
    cy.get("[data-testid=border-save]").should("be.disabled");
    cy.get("[data-testid=border-cancel]").click();
  });

  it("keeps the corners placed early over a Border that cannot be read", () => {
    cy.docByTitle("Egypt").then((egypt) => {
      const dir = egypt.path.replace(/[^/]+$/, "");
      cy.task("file:write", { path: vaultFile(`${dir}Egypt.geojson`), text: '{"type":"Polygon"}' });
      cy.task<string>("file:read", vaultFile(egypt.path)).then((text) => {
        cy.task("file:write", {
          path: vaultFile(egypt.path),
          text: text.replace(/^kind: region$/m, 'kind: region\nborder: "[[Egypt.geojson]]"'),
        });
      });
    });
    cy.openDoc("Egypt");
    cy.get("[data-testid=border-warning]").should("have.attr", "data-status", "malformed");
    drawBeforeBordersLoad();
    // Save waits for the Borders, so by now they have loaded.
    cy.get("[data-testid=border-save]").should("be.enabled");
    cy.get("[data-testid=border-corner]").should("have.length", 3);
    cy.get("[data-testid=border-cancel]").click();
  });

  it("refuses a .geojson file with no area in it, saying why", () => {
    cy.openDoc("Egypt");
    cy.hubTitle("Egypt");
    cy.get("[data-testid=hub-border-import]").click();
    cy.get("[data-testid=border-input]").selectFile("cypress/fixtures/roads.geojson", { force: true });
    cy.get("[data-sonner-toast]").should("contain", "roads.geojson").and("contain", "no Polygon");
    cy.get("[data-testid=border-none]").should("exist");
    cy.docByTitle("Egypt").then((egypt) => {
      const dir = egypt.path.replace(/[^/]+$/, "");
      cy.task<boolean>("file:exists", vaultFile(`${dir}Egypt.geojson`)).should("equal", false);
      cy.task<string>("file:read", vaultFile(egypt.path)).should("not.match", /^border:/m);
    });
  });

  it("warns on the Place when its Border file cannot be read", () => {
    cy.docByTitle("Egypt").then((egypt) => {
      const dir = egypt.path.replace(/[^/]+$/, "");
      cy.task("file:write", { path: vaultFile(`${dir}Egypt.geojson`), text: '{"type":"Polygon"}' });
      cy.task<string>("file:read", vaultFile(egypt.path)).then((text) => {
        cy.task("file:write", {
          path: vaultFile(egypt.path),
          text: text.replace(/^kind: region$/m, 'kind: region\nborder: "[[Egypt.geojson]]"'),
        });
      });
    });
    cy.openDoc("Egypt");
    cy.get("[data-testid=border-warning]").should("have.attr", "data-status", "malformed").and("contain", "coordinates");
    // The Map draws nothing for it, and still shows the region by its name.
    cy.runCommand("Go to Map");
    showAll();
    cy.docByTitle("Egypt").then((egypt) =>
      cy.get(`[data-testid=map-border][data-id=${egypt.id}]`).should("not.exist"),
    );
    cy.contains("[data-testid=map-pin]", "Egypt").should("have.class", "no-pin");
  });

  it("offers a Border only on a region", () => {
    // Jerusalem is a settlement: its Hub offers no Border, and Draw Border
    // run from it asks for a region rather than picking Jerusalem.
    cy.openDoc("Jerusalem");
    cy.get("[data-testid=hub-border-draw]").should("not.exist");
    cy.get("[data-testid=hub-border-import]").should("not.exist");
    cy.runCommand("Draw Border");
    cy.get("[data-testid=border-region]").should("have.value", "");
    cy.docByTitle("Jerusalem").then((p) =>
      cy.get(`[data-testid=border-region] option[value="${p.id}"]`).should("not.exist"),
    );
    cy.get("[data-testid=border-cancel]").click();
  });

  it("refuses to touch a `border` that names a note", () => {
    cy.docByTitle("Egypt").then((egypt) => {
      cy.task<string>("file:read", vaultFile(egypt.path)).then((text) => {
        cy.task("file:write", {
          path: vaultFile(egypt.path),
          text: text.replace(/^kind: region$/m, 'kind: region\nborder: "[[Places/jerusalem.md]]"'),
        });
      });
    });
    cy.openDoc("Egypt");
    cy.get("[data-testid=border-warning]").should("have.attr", "data-status", "malformed").and("contain", ".geojson");
    cy.get("[data-testid=hub-border-draw]").click();
    cy.get("[data-testid=border-toolbar]").should("exist");
    placeCorners([[300, 200], [400, 200], [350, 300]]);
    // The engine refuses; the note is untouched.
    cy.docByTitle("Jerusalem").then((j) =>
      cy.task<string>("file:read", vaultFile(j.path)).should("not.contain", "FeatureCollection"),
    );
  });
});
