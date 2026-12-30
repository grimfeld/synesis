// "Merge with another Place…" (ADR 0032): the dialog on a Place's page, its
// preview, its states, and the message with Undo.
import { vaultFile } from "../support/vault";

const KEPT = "Places/neapolis.md";
const OTHER = "Places/neapolis harbour.md";
const NOTE = "Notes/landing.md";

/** Two Places of one place, and a Note linking the second by its path. */
function twoPlaces(fields: { kept?: object; other?: object } = {}) {
  cy.bridge("create_document", {
    docType: "place",
    title: "Neapolis",
    fields: fields.kept ?? {},
    body: "The port of Philippi.",
  });
  cy.bridge("create_document", {
    docType: "place",
    title: "Neapolis harbour",
    fields: fields.other ?? {},
    body: "Paul landed here (Ac 16:11).",
  });
  cy.bridge("create_document", {
    docType: "note",
    title: "Landing",
    fields: {},
    body: "Ashore at [[Places/neapolis harbour]].",
  });
  cy.openApp();
  cy.openDoc("Neapolis", { exact: true });
  cy.hubTitle("Neapolis");
}

/** Open the dialog from the page and pick the other Place. */
function pickOther() {
  cy.get("[data-testid=merge-place]").click();
  cy.get("[data-testid=merge-other]").should("have.focus").type("Neapolis harb");
  cy.contains("[data-testid=picker-option]", "Neapolis harbour").click();
}

const read = (rel: string) => cy.task<string | null>("file:read", vaultFile(rel));
const exists = (rel: string) => cy.task<boolean>("file:exists", vaultFile(rel));

describe("Merging two Places", () => {
  it("names every file that changes, and Cancel writes nothing", () => {
    twoPlaces();
    read(KEPT).then((kept) => {
      pickOther();
      cy.get("[data-testid=merge-file]").should("have.length", 3);
      cy.get("[data-testid=merge-file][data-change=kept]").should("contain", "Neapolis");
      cy.get("[data-testid=merge-file][data-change=removed]").should("contain", "Neapolis harbour");
      cy.get("[data-testid=merge-file][data-change=links]").should("contain", "Landing");
      cy.get("[data-testid=merge-cancel]").click();
      cy.get("[data-testid=merge-dialog]").should("not.exist");
      cy.get("[data-testid=merge-place]").should("have.focus");
      read(KEPT).should("equal", kept);
      exists(OTHER).should("equal", true);
      read(NOTE).should("contain", "[[Places/neapolis harbour]]");
    });
  });

  it("merges into the page kept, and Undo brings both back", () => {
    twoPlaces();
    read(NOTE).then((note) => {
      pickOther();
      cy.get("[data-testid=merge-confirm]").should("be.enabled").click();
      cy.get("[data-testid=merge-dialog]").should("not.exist");
      cy.get("[data-testid=merge-place]").should("have.focus");
      exists(OTHER).should("equal", false);
      read(KEPT)
        .should("contain", "The port of Philippi.\n\nPaul landed here (Ac 16:11).")
        .and("contain", "aliases: [Neapolis harbour]");
      read(NOTE).should("contain", "[[Places/neapolis|Neapolis harbour]]");
      cy.get("[data-sonner-toast] button[data-button]").first().click();
      exists(OTHER).should("equal", true);
      read(NOTE).should("equal", note);
      read(KEPT).should("not.contain", "Paul landed here");
    });
  });

  it("keeps the other page when chosen, with the value chosen where both differ", () => {
    twoPlaces({ kept: { kind: "settlement" }, other: { kind: "city" } });
    pickOther();
    cy.get("[data-testid=merge-keep-other]").click();
    cy.get("[data-testid=merge-keep-other]").should("have.focus");
    cy.get("[data-testid=merge-conflict][data-name=kind] [data-testid=merge-choose-other]")
      .should("contain", "settlement")
      .click();
    cy.get("[data-testid=merge-file][data-change=kept]").should("contain", "Neapolis harbour");
    cy.get("[data-testid=merge-confirm]").click();
    cy.hubTitle("Neapolis harbour");
    cy.get("[data-testid=merge-place]").should("have.focus");
    exists(KEPT).should("equal", false);
    read(OTHER).should("contain", "kind: settlement").and("contain", "aliases: [Neapolis]");
  });

  it("tells two Places with one title apart by their files", () => {
    for (const body of ["The port.", "Paul landed here."])
      cy.bridge("create_document", { docType: "place", title: "Neapolis", fields: {}, body });
    cy.openApp();
    cy.openDoc("Neapolis", { exact: true });
    cy.hubTitle("Neapolis");
    cy.get("[data-testid=merge-place]").click();
    cy.get("[data-testid=merge-other]").should("have.focus").type("Neapolis");
    cy.contains("[data-testid=picker-option]", "Neapolis").click();
    const pair = [KEPT, "Places/neapolis 2.md"];
    const path = (el: JQuery<HTMLElement>) => pair.filter((p) => el.text().includes(p));
    cy.get("[data-testid=merge-keep-this]").then(($this) => {
      const mine = path($this);
      expect(mine).to.have.length(1);
      const theirs = pair.filter((p) => p !== mine[0]);
      cy.get("[data-testid=merge-keep-other]").should(($o) => expect(path($o)).to.deep.equal(theirs));
      cy.get("[data-testid=merge-file][data-change=kept]").should("contain", mine[0]);
      cy.get("[data-testid=merge-file][data-change=removed]").should("contain", theirs[0]);
    });
  });

  it("lets the other Place go when its name is typed over", () => {
    twoPlaces();
    pickOther();
    cy.get("[data-testid=merge-confirm]").should("be.enabled");
    cy.get("[data-testid=merge-other]").type("x").should("have.value", "Neapolis harbourx");
    cy.get("[data-testid=merge-confirm]").should("be.disabled");
    cy.get("[data-testid=merge-file]").should("not.exist");
    cy.get("[data-testid=merge-keep-this]").should("not.exist");
    cy.get("[data-testid=merge-other]").type("{backspace}");
    cy.get("[data-testid=merge-confirm]").should("be.disabled");
    cy.contains("[data-testid=picker-option]", "Neapolis harbour").click();
    cy.get("[data-testid=merge-confirm]").should("be.enabled");
  });

  it("drops the files of a Place typed over before they arrived", () => {
    twoPlaces();
    const late: { answer?: () => void; answered?: boolean } = {};
    cy.answer(
      "merge_preview",
      (_, real) =>
        new Promise((resolve) => {
          late.answer = () => {
            resolve(real());
            late.answered = true;
          };
        }),
    );
    pickOther();
    cy.get("[data-testid=merge-loading]").should("be.visible");
    cy.wrap(late).its("answer").should("be.a", "function");
    cy.get("[data-testid=merge-other]").type("x");
    cy.get("[data-testid=merge-loading]").should("not.exist");
    cy.then(() => late.answer!());
    cy.wrap(late).its("answered").should("equal", true);
    // Long enough for the answer to reach the dialog, were it still heard.
    cy.wait(500);
    cy.get("[data-testid=merge-file]").should("not.exist");
    cy.get("[data-testid=merge-confirm]").should("be.disabled");
    exists(OTHER).should("equal", true);
  });

  it("names the Border file that goes, following the Border chosen", () => {
    const square =
      '{"type":"FeatureCollection","features":[{"type":"Feature","properties":{},' +
      '"geometry":{"type":"Polygon","coordinates":[[[24,40],[25,40],[25,41],[24,41],[24,40]]]}}]}';
    cy.task("file:write", { path: vaultFile("Places/neapolis.geojson"), text: square });
    cy.task("file:write", { path: vaultFile("Places/harbour.geojson"), text: square });
    twoPlaces({
      kept: { kind: "region", border: "[[neapolis.geojson]]" },
      other: { kind: "region", border: "[[harbour.geojson]]" },
    });
    pickOther();
    cy.get("[data-testid=merge-file][data-change=removed]")
      .should("have.length", 2)
      .and("contain", "harbour.geojson");
    cy.get("[data-testid=merge-conflict][data-name=border] [data-testid=merge-choose-other]").click();
    cy.get("[data-testid=merge-file][data-change=removed]")
      .should("contain", "neapolis.geojson")
      .and("not.contain", "harbour.geojson");
    cy.get("[data-testid=merge-confirm]").click();
    cy.get("[data-testid=merge-dialog]").should("not.exist");
    exists("Places/neapolis.geojson").should("equal", false);
    exists("Places/harbour.geojson").should("equal", true);
    read(KEPT).should("contain", "[[harbour.geojson]]");
  });

  it("can be cancelled while it gathers the files", () => {
    twoPlaces();
    cy.answer("merge_preview", () => new Promise(() => {}));
    pickOther();
    cy.get("[data-testid=merge-loading]").should("be.visible");
    cy.get("[data-testid=merge-confirm]").should("be.disabled");
    cy.get("[data-testid=merge-cancel]").click();
    cy.get("[data-testid=merge-dialog]").should("not.exist");
    cy.get("[data-testid=merge-place]").should("have.focus");
  });

  it("waits for the files of a new choice before it merges", () => {
    twoPlaces({ kept: { kind: "settlement" }, other: { kind: "city" } });
    cy.answer("merge_preview", (args, real) =>
      Object.keys((args.choices as object | undefined) ?? {}).length ? new Promise(() => {}) : real(),
    );
    pickOther();
    cy.get("[data-testid=merge-confirm]").should("be.enabled");
    cy.get("[data-testid=merge-conflict][data-name=kind] [data-testid=merge-choose-other]").click();
    cy.get("[data-testid=merge-confirm]").should("be.disabled");
  });

  it("does not merge on the old files when the preview for a new choice fails", () => {
    twoPlaces({ kept: { kind: "settlement" }, other: { kind: "city" } });
    cy.answer("merge_preview", (args, real) =>
      Object.keys((args.choices as object | undefined) ?? {}).length
        ? Promise.reject("the index is busy")
        : real(),
    );
    pickOther();
    cy.get("[data-testid=merge-confirm]").should("be.enabled");
    cy.get("[data-testid=merge-conflict][data-name=kind] [data-testid=merge-choose-other]").click();
    cy.get("[data-testid=merge-error]").should("contain", "the index is busy");
    cy.get("[data-testid=merge-file]").should("not.exist");
    cy.get("[data-testid=merge-confirm]").should("be.disabled");
  });

  it("stays open while it writes, Cancel, Escape and the close button included", () => {
    twoPlaces();
    cy.answer("merge_places", () => new Promise(() => {}));
    pickOther();
    cy.get("[data-slot=dialog-close]").should("be.visible");
    cy.get("[data-testid=merge-confirm]").click();
    cy.get("[data-testid=merge-cancel]").should("be.disabled");
    cy.get("[data-slot=dialog-close]").should("not.exist");
    cy.focused().closest("[data-slot=dialog-content]").should("exist");
    cy.get("body").type("{esc}");
    cy.get("[data-testid=merge-dialog]").should("be.visible");
  });

  it("offers Undo when the lists fail to read the merge again", () => {
    twoPlaces();
    let merged = false;
    cy.answer("merge_places", (_, real) => {
      merged = true;
      return real();
    });
    cy.answer("vault_info", (_, real) => (merged ? Promise.reject("the index is busy") : real()));
    pickOther();
    cy.get("[data-testid=merge-confirm]").click();
    cy.get("[data-testid=merge-dialog]").should("not.exist");
    cy.get("[data-sonner-toast] button[data-button]").should("have.length.at.least", 1);
    cy.get("[data-testid=merge-error]").should("not.exist");
    exists(OTHER).should("equal", false);
  });

  it("leaves both pages when the merge fails, and says so", () => {
    twoPlaces();
    cy.answer("merge_places", () => Promise.reject("the disk is full"));
    read(KEPT).then((kept) => {
      pickOther();
      cy.get("[data-testid=merge-confirm]").click();
      cy.get("[data-testid=merge-error]").should("contain", "the disk is full");
      cy.get("[data-testid=merge-confirm]").should("be.enabled").and("have.focus");
      read(KEPT).should("equal", kept);
      exists(OTHER).should("equal", true);
    });
  });

  it("never says nothing was merged when files could not be put back, and names them", () => {
    twoPlaces();
    cy.answer("merge_places", () => ({
      kind: "partly",
      error: "the disk is full",
      left: [{ id: "x", path: KEPT, title: "Neapolis", change: "kept" }],
    }));
    pickOther();
    cy.get("[data-testid=merge-confirm]").click();
    cy.get("[data-testid=merge-error]")
      .should("contain", `Neapolis (${KEPT})`)
      .and("contain", "the disk is full")
      .and("not.contain", "Nothing was merged");
    // Merging again would add the text twice.
    cy.get("[data-testid=merge-confirm]").should("be.disabled");
    cy.get("[data-testid=merge-file]").should("not.exist");
    cy.get("[data-testid=merge-cancel]").should("have.focus").click();
    cy.get("[data-testid=merge-dialog]").should("not.exist");
  });

  it("names on Undo a file that could not be written back", () => {
    twoPlaces();
    cy.answer("undo_merge", (_, real) => {
      const r = real() as { restored: object[]; failed: object[] };
      return { ...r, failed: r.restored.slice(1, 2), restored: r.restored.slice(0, 1) };
    });
    pickOther();
    cy.get("[data-testid=merge-confirm]").click();
    cy.get("[data-testid=merge-dialog]").should("not.exist");
    cy.get("[data-sonner-toast] button[data-button]").first().click();
    cy.get("[data-sonner-toast][data-type=error]").should("contain", "Neapolis");
    cy.get("[data-sonner-toast]").should("not.contain", "Undone");
  });

  it("keeps the position not chosen as a possible site, and says so", () => {
    twoPlaces({ kept: { lat: 40.94, lon: 24.41 }, other: { lat: 41.5, lon: 24.9 } });
    pickOther();
    cy.get("[data-testid=merge-conflict][data-name=location]").should("contain", "possible site");
    cy.get("[data-testid=merge-confirm]").click();
    cy.get("[data-testid=merge-dialog]").should("not.exist");
    read(KEPT).should("contain", "lat: 40.94").and("contain", "Neapolis harbour (41.5, 24.9)");
    cy.contains("[data-testid=possible-site]", "Neapolis harbour").should("exist");
  });

  it("names a file changed since the merge, and leaves it alone on Undo", () => {
    twoPlaces();
    pickOther();
    cy.get("[data-testid=merge-confirm]").click();
    cy.get("[data-testid=merge-dialog]").should("not.exist");
    read(NOTE).then((note) => {
      const edited = `${note}Written after.\n`;
      cy.task("file:write", { path: vaultFile(NOTE), text: edited });
      cy.get("[data-sonner-toast] button[data-button]").first().click();
      cy.get("[data-sonner-toast]").should("contain", "Landing");
      read(NOTE).should("equal", edited);
      exists(OTHER).should("equal", true);
    });
  });

  it("leaves alone on Undo the kept page typed in since, even before it saves", () => {
    twoPlaces();
    const skipped: string[] = [];
    cy.answer("undo_merge", (_, real) => {
      const r = real() as { skipped: { path: string }[] };
      skipped.push(...r.skipped.map((f) => f.path));
      return r;
    });
    pickOther();
    cy.get("[data-testid=merge-confirm]").click();
    cy.get("[data-testid=merge-dialog]").should("not.exist");
    cy.contains(".cm-content", "Paul landed here").type("{ctrl}{end}").type(" Typed after.");
    // Undo at once, before the editor's own save.
    cy.get("[data-sonner-toast] button[data-button]").first().click();
    cy.wrap(skipped).should("deep.equal", [KEPT]);
    read(KEPT).should("contain", "Typed after.").and("contain", "Paul landed here");
    exists(OTHER).should("equal", true);
  });

  it("keeps a long list of files scrolling with the buttons in view", () => {
    for (let i = 1; i <= 30; i++)
      cy.bridge("create_document", {
        docType: "note",
        title: `Voyage ${i}`,
        fields: {},
        body: "By [[Places/neapolis harbour]].",
      });
    cy.viewport(390, 640);
    twoPlaces();
    pickOther();
    cy.get("[data-testid=merge-file]").should("have.length", 33);
    cy.get("[data-testid=merge-confirm]").should("be.visible");
    cy.get("[data-testid=merge-cancel]").should("be.visible");
    // At phone width the dialog takes the whole screen.
    cy.get("[data-slot=dialog-content]").should(($d) => {
      const r = $d[0].getBoundingClientRect();
      expect(r.left).to.be.closeTo(0, 1);
      expect(r.top).to.be.closeTo(0, 1);
      expect(r.width).to.be.closeTo(390, 1);
      expect(r.height).to.be.closeTo(640, 1);
    });
  });

  it("keeps clear of a phone's notch and home bar when it fills the screen", () => {
    cy.viewport(390, 640);
    twoPlaces();
    // What `env(safe-area-inset-*)` gives on a phone with a notch.
    cy.document().then((d) => {
      const s = d.documentElement.style;
      s.setProperty("--safe-top", "47px");
      s.setProperty("--safe-right", "10px");
      s.setProperty("--safe-bottom", "34px");
      s.setProperty("--safe-left", "12px");
    });
    pickOther();
    const box = (el: JQuery<HTMLElement>) => el[0].getBoundingClientRect();
    cy.get("[data-slot=dialog-close]").should(($b) => {
      expect(box($b).top).to.be.at.least(47);
      expect(box($b).right).to.be.at.most(390 - 10);
    });
    cy.get("[data-slot=dialog-title]").should(($t) => {
      expect(box($t).top).to.be.at.least(47);
      expect(box($t).left).to.be.at.least(12);
    });
    cy.get("[data-testid=merge-confirm]").should(($b) => {
      expect(box($b).bottom).to.be.at.most(640 - 34);
      expect(box($b).right).to.be.at.most(390 - 10);
    });
    cy.get("[data-testid=merge-cancel]").should(($b) => {
      expect(box($b).left).to.be.at.least(12);
    });
    // The footer's band still reaches the bottom of the screen.
    cy.get("[data-slot=dialog-footer]").should(($f) => {
      expect(box($f).bottom).to.be.closeTo(640, 1);
    });
  });

  it("names the Property to correct by hand when the pages cannot be merged, and writes nothing", () => {
    twoPlaces();
    // Written again as one list, the anchor would go and `former` would no
    // longer read.
    read(KEPT).then((kept) => {
      const broken = (kept as string).replace("type: place", "type: place\naliases: &n [Troy]\nformer: *n");
      expect(broken).not.to.equal(kept);
      cy.task("file:write", { path: vaultFile(KEPT), text: broken });
      pickOther();
      cy.get("[data-testid=merge-refused]")
        .should("contain", "aliases")
        .and("contain", "Neapolis")
        .and("contain", "by hand");
      cy.get("[data-testid=merge-file]").should("not.exist");
      cy.get("[data-testid=merge-confirm]").should("be.disabled");
      cy.get("[data-testid=merge-cancel]").click();
      read(KEPT).should("equal", broken);
      exists(OTHER).should("equal", true);
      read(NOTE).should("contain", "[[Places/neapolis harbour]]");
    });
  });
});
