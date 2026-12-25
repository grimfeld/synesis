// Folders in the sidebar (PLAN §31): Notes and Compositions drawn as a tree of
// the folders inside `Notes/` and `Compositions/`, read-only here. The demo
// Vault has a hand-made `Notes/Sermons/2026/` holding "Week 2" and "Week 10".
import { freshVaultEachTest, vaultFile } from "../support/vault";

// Every test starts from the demo's own Folders, whatever the ones before moved.
freshVaultEachTest();

const folder = (key: string) => `[data-testid=folder-tree-note] [data-testid=folder][data-folder="${key}"]`;
const row = (key: string) => `${folder(key)} > [data-testid=folder-row]`;

const clearOpenFolders = () =>
  cy.window().then((w) => {
    for (const k of Object.keys(w.localStorage)) if (k.startsWith("synesis.sidebar.folders")) w.localStorage.removeItem(k);
  });

describe("Sidebar Folders", () => {
  beforeEach(() => {
    cy.openApp();
    clearOpenFolders();
    cy.openApp();
  });

  it("shows a hand-made Folder, folded, with its count, Folders before documents", () => {
    cy.get(row("Sermons")).should("have.attr", "aria-expanded", "false");
    cy.get(`${folder("Sermons")} > [data-testid=folder-count]`).should("have.text", "2");
    cy.get("[data-testid=folder-tree-note] > [data-testid=folder]").first().should("have.attr", "data-folder", "Sermons");
    cy.get("[data-testid=folder-tree-note]").should("not.contain", "Week 2");
  });

  it("folds and unfolds, in natural order, and opens a document", () => {
    cy.get(row("Sermons")).click();
    cy.get(row("Sermons/2026")).should("be.visible").click();
    cy.get(`${folder("Sermons/2026")} [data-testid=doc-item]`).then(($d) => {
      expect([...$d].map((e) => e.textContent?.trim())).to.deep.equal(["Week 2", "Week 10"]);
    });
    cy.contains(`${folder("Sermons/2026")} [data-testid=doc-item]`, "Week 10").click();
    cy.get("[data-testid=doc-title]").should("have.value", "Week 10");
    cy.get(row("Sermons")).click();
    cy.get("[data-testid=folder-tree-note]").should("not.contain", "Week 10");
  });

  it("unfolds the Folders holding the open document, and remembers open Folders across a reload", () => {
    cy.openDoc("Week 2");
    cy.get(row("Sermons")).should("have.attr", "aria-expanded", "true");
    cy.get(row("Sermons/2026")).should("have.attr", "aria-expanded", "true");
    cy.get(`${folder("Sermons/2026")} [data-testid=doc-item][data-active=true]`).should("contain", "Week 2");
    cy.openApp();
    cy.get(row("Sermons/2026")).should("have.attr", "aria-expanded", "true");
  });

  it("remembers open Folders in both groups", () => {
    cy.task("dir:make", vaultFile("Compositions/Talks"));
    cy.openApp();
    cy.get(row("Sermons")).click();
    cy.get('[data-testid=folder-tree-composition] [data-folder="Talks"] > [data-testid=folder-row]').click();
    cy.openApp();
    cy.get(row("Sermons")).should("have.attr", "aria-expanded", "true");
    cy.get('[data-testid=folder-tree-composition] [data-folder="Talks"] > [data-testid=folder-row]').should("have.attr", "aria-expanded", "true");
  });

  it("leaves a Folder the reader folded folded while the open document is saved", () => {
    cy.openDoc("Week 2");
    cy.get(row("Sermons")).should("have.attr", "aria-expanded", "true").click();
    cy.get(".cm-content").first().click().type(" More.");
    // The save refreshes the document list; the fold stays.
    cy.wait(1500);
    cy.get(row("Sermons")).should("have.attr", "aria-expanded", "false");
  });

  it("shows a Folder made outside the app, and one holding nothing", () => {
    cy.task("dir:make", vaultFile("Notes/Kept empty"));
    cy.task("file:write", { path: vaultFile("Notes/Outside/Deep/found.md"), text: "Made in Finder.\n" });
    // A page on the dev bridge hears no `vault:changed`; the watcher's half
    // (`Vault::folder_changed`) is tested in the engine.
    cy.openApp();
    cy.get(row("Outside"), { timeout: 10000 }).should("exist");
    cy.get(`${folder("Outside")} > [data-testid=folder-count]`).should("have.text", "1");
    cy.get(`${folder("Kept empty")} > [data-testid=folder-count]`).should("have.text", "0");
  });
});

describe("Making and deleting Folders", () => {
  beforeEach(() => cy.openApp());
  const nameIt = (name: string) => {
    // The menu this came from takes the focus as it goes, and the dialog selects
    // its text as it takes it back: a letter typed before that is lost.
    cy.get("[role=menu]").should("not.exist");
    cy.get("[data-testid=folder-name-input]").clear().type(name);
    cy.get("[data-testid=folder-name-submit]").click();
  };

  // The menu gave its button the focus back once the dialog was open; the
  // dialog took it again and selected the name, and the next letter replaced it.
  for (const from of ["the group's menu", "a Folder's menu"])
    it(`leaves the focus in the name dialog opened from ${from}`, () => {
      if (from === "the group's menu") {
        cy.get("[data-testid=group-menu-note]").click();
        cy.get("[data-testid=group-menu-new-folder]").should("be.visible");
      } else {
        cy.get('[data-testid=folder-tree-note] [data-folder="Sermons"] > [data-testid=folder-menu]').click();
        cy.get("[data-testid=folder-menu-new-folder]").should("be.visible");
      }
      const left: string[] = [];
      cy.document().then((d) =>
        d.addEventListener("focusout", (e) => {
          const el = e.target as HTMLElement;
          if (el.dataset.testid === "folder-name-input") left.push((e.relatedTarget as HTMLElement | null)?.dataset.testid ?? "nothing");
        }),
      );
      cy.get(from === "the group's menu" ? "[data-testid=group-menu-new-folder]" : "[data-testid=folder-menu-new-folder]").click();
      cy.get("[data-testid=folder-name-input]").should("have.focus");
      cy.get("[role=menu]").should("not.exist");
      // Long enough for a focus still on its way to land.
      cy.wait(500);
      cy.then(() => expect(left).to.deep.equal([]));
      cy.get("[data-testid=folder-name-input]").should("have.focus");
    });

  it("opens New here with the focus in the title, from a Folder's button and its menu", () => {
    const sermons = '[data-testid=folder-tree-note] [data-folder="Sermons"]';
    cy.get(`${sermons} > [data-testid=folder-new-here]`).click({ force: true });
    cy.get("[data-testid=new-doc-title]").should("have.focus").type("{esc}");
    cy.get("[data-testid=new-doc-title]").should("not.exist");
    const left: string[] = [];
    cy.document().then((d) =>
      d.addEventListener("focusout", (e) => {
        const el = e.target as HTMLElement;
        if (el.dataset.testid === "new-doc-title") left.push((e.relatedTarget as HTMLElement | null)?.dataset.testid ?? "nothing");
      }),
    );
    cy.get(`${sermons} > [data-testid=folder-menu]`).click();
    cy.get("[data-testid=folder-menu-new-here]").click();
    cy.get("[role=menu]").should("not.exist");
    // Long enough for a focus still on its way to land.
    cy.wait(500);
    cy.then(() => expect(left).to.deep.equal([]));
    cy.get("[data-testid=new-doc-title]").should("have.focus");
  });

  it("makes a Folder from the group's menu, keeping its capitals", () => {
    cy.get("[data-testid=group-menu-note]").click();
    cy.get("[data-testid=group-menu-new-folder]").click();
    nameIt("Sermons 2026");
    cy.get("[data-testid=folder-name-dialog]").should("not.exist");
    cy.get(row("Sermons 2026")).should("exist");
    cy.get(`${folder("Sermons 2026")} > [data-testid=folder-count]`).should("have.text", "0");
    cy.task("file:exists", vaultFile("Notes/Sermons 2026")).should("equal", true);
  });

  it("makes a Folder inside a Folder, from its menu and by right-click", () => {
    cy.get(`${folder("Sermons")} > [data-testid=folder-menu]`).click();
    cy.get("[data-testid=folder-menu-new-folder]").click();
    nameIt("Advent");
    cy.get(row("Sermons")).click();
    cy.get(row("Sermons/Advent")).should("exist");
    cy.get(row("Sermons/Advent")).rightclick();
    cy.get("[data-testid=folder-menu-new-folder]").should("be.visible");
  });

  it("refuses a bad name with a message and writes nothing", () => {
    cy.get("[data-testid=group-menu-note]").click();
    cy.get("[data-testid=group-menu-new-folder]").click();
    for (const bad of [".hidden", "a/b", "a:b", "SERMONS"]) {
      nameIt(bad);
      cy.get("[data-testid=folder-name-error]").should("be.visible");
    }
    cy.get("[data-testid=folder-name-input]").clear();
    cy.get("[data-testid=folder-name-submit]").click();
    cy.get("[data-testid=folder-name-error]").should("be.visible");
    cy.task("file:exists", vaultFile("Notes/.hidden")).should("equal", false);
    cy.task("file:exists", vaultFile("Notes/SERMONS")).then((exists) => {
      // On a case-insensitive disk `SERMONS` is `Sermons`, which is there.
      if (exists) cy.task("file:exists", vaultFile("Notes/Sermons")).should("equal", true);
    });
  });

  it("deletes an empty Folder and refuses one that holds anything", () => {
    cy.task("dir:make", vaultFile("Notes/Tidy"));
    cy.task("file:write", { path: vaultFile("Notes/Tidy/.DS_Store"), text: "x" });
    cy.openApp();
    cy.get(`${folder("Tidy")} > [data-testid=folder-menu]`).click();
    cy.get("[data-testid=folder-menu-delete]").click();
    cy.get(row("Tidy")).should("not.exist");
    cy.task("file:exists", vaultFile("Notes/Tidy")).should("equal", false);

    cy.get(`${folder("Sermons")} > [data-testid=folder-menu]`).click();
    cy.get("[data-testid=folder-menu-delete]").click();
    cy.contains("[data-sonner-toast]", "week 10.md").should("be.visible");
    cy.get(row("Sermons")).should("exist");
    cy.task("file:exists", vaultFile("Notes/Sermons/2026/week 2.md")).should("equal", true);
  });

  it("writes a new Note inside a Folder from its +, and at the top from New", () => {
    cy.get(row("Sermons")).click();
    cy.get(`${folder("Sermons/2026")} > [data-testid=folder-new-here]`).click();
    cy.get("[data-testid=new-doc-folder]").should("contain", "2026");
    cy.get("[data-testid=new-doc-form] [data-testid=new-doc-title]").type("Week 11");
    cy.get("[data-testid=submit-doc]").click();
    cy.get("[data-testid=doc-title]").should("have.value", "Week 11");
    cy.docAt("Week 11", "Notes/Sermons/2026/week 11.md");

    cy.get("[data-testid=sidebar-new]").click();
    cy.get("[data-testid=new-doc-folder]").should("not.exist");
    cy.get("[data-testid=new-doc-form] [data-testid=new-doc-title]").type("Loose thought");
    cy.get("[data-testid=submit-doc]").click();
    cy.docAt("Loose thought", "Notes/loose thought.md");
  });
});

describe("Moving documents into Folders", () => {
  beforeEach(() => cy.openApp());
  const docRow = (title: string) => cy.contains("[data-testid=folder-tree-note] [data-testid=doc-row]", title);

  it("moves a Note into a Folder from its … menu", () => {
    docRow("Reading plan").find("[data-testid=doc-menu]").click();
    cy.get("[data-testid=doc-menu-move]").click();
    cy.get("[data-testid=folder-picker] [data-testid=folder-pick][data-folder='Sermons/2026']").click();
    cy.get("[data-testid=folder-picker]").should("not.exist");
    cy.docAt("Reading plan", "Notes/Sermons/2026/reading plan.md");
    cy.task("file:exists", vaultFile("Notes/reading plan.md")).should("equal", false);
  });

  it("moves the open Note with the Move to folder… Command", () => {
    cy.openDoc("Reading plan");
    cy.palette(">Move to folder");
    cy.get("[data-testid=palette] [cmdk-item]").contains("Move to folder").click();
    cy.get("[data-testid=folder-pick][data-folder='Sermons']").click();
    cy.docAt("Reading plan", "Notes/Sermons/reading plan.md");
  });

  it("refuses a Folder that already holds a file of that name, adding no number", () => {
    cy.task("file:write", { path: vaultFile("Notes/Sermons/READING PLAN.md"), text: "Another plan.\n" });
    cy.openApp();
    docRow("Reading plan").find("[data-testid=doc-menu]").click();
    cy.get("[data-testid=doc-menu-move]").click();
    cy.get("[data-testid=folder-pick][data-folder='Sermons']").click();
    cy.contains("[data-sonner-toast]", "READING PLAN.md").should("be.visible");
    cy.docByTitle("Reading plan").its("path").should("equal", "Notes/reading plan.md");
    cy.task("file:exists", vaultFile("Notes/Sermons/reading plan 2.md")).should("equal", false);
  });

  it("moves a Note by dragging it onto a Folder, and only its own group lights up", () => {
    const data = new DataTransfer();
    docRow("Reading plan").trigger("dragstart", { dataTransfer: data });
    cy.get('[data-testid=folder-tree-note] [data-folder="Sermons"]').trigger("dragover", { dataTransfer: data });
    cy.get('[data-testid=folder-tree-note] [data-folder="Sermons"]').should("have.attr", "data-drop-target", "true");
    // The Compositions group is no target for a Note.
    cy.get("[data-testid=folder-tree-composition]").trigger("dragover", { dataTransfer: data });
    cy.get("[data-testid=folder-tree-composition]").should("not.have.attr", "data-drop-target");
    // Dropped on Compositions, nothing happens: it is no target.
    cy.get("[data-testid=folder-tree-composition]").trigger("drop", { dataTransfer: data });
    cy.docByTitle("Reading plan").its("path").should("equal", "Notes/reading plan.md");
    cy.get('[data-testid=folder-tree-note] [data-folder="Sermons"]').trigger("drop", { dataTransfer: data });
    cy.docAt("Reading plan", "Notes/Sermons/reading plan.md");
  });

  it("moves a Note back to the top by dropping it on its group", () => {
    cy.get('[data-testid=folder-tree-note] [data-folder="Sermons"] > [data-testid=folder-row]').click();
    cy.get('[data-testid=folder-tree-note] [data-folder="Sermons/2026"] > [data-testid=folder-row]').click();
    const data = new DataTransfer();
    docRow("Week 2").trigger("dragstart", { dataTransfer: data });
    cy.get("[data-testid=folder-tree-note]").trigger("dragover", { dataTransfer: data });
    cy.get("[data-testid=folder-tree-note]").should("have.attr", "data-drop-target", "true");
    cy.get("[data-testid=folder-tree-note]").trigger("drop", { dataTransfer: data });
    cy.docAt("Week 2", "Notes/week 2.md");
  });

  it("moves a Composition with its Board", () => {
    cy.task("dir:make", vaultFile("Compositions/Talks"));
    cy.openApp();
    cy.contains("[data-testid=folder-tree-composition] [data-testid=doc-row]", "Talk on endurance").find("[data-testid=doc-menu]").click();
    cy.get("[data-testid=doc-menu-move]").click();
    cy.get("[data-testid=folder-pick][data-folder='Talks']").click();
    cy.docAt("Talk on endurance", "Compositions/Talks/talk on endurance.md");
    // Its Board went with it.
    cy.task("file:exists", vaultFile("Compositions/Talks/talk on endurance.canvas")).should("equal", true);
    cy.task("file:exists", vaultFile("Compositions/talk on endurance.canvas")).should("equal", false);
  });
});

// "Move to folder…" opens beside the row it was chosen from, on desktop (spec
// #200); from the palette it stays at the top centre.
describe("Where the Folder picker opens", () => {
  beforeEach(() => cy.openApp());
  const docRow = (title: string) => cy.contains("[data-testid=folder-tree-note] [data-testid=doc-row]", title);
  /** The picker stands to the right of `$row`, its top level with the row's. */
  const besideRow = ($row: JQuery<HTMLElement>) =>
    cy.get("[data-testid=folder-picker]").should(($p) => {
      expect($p).to.have.attr("data-shell", "popover");
      const r = $row[0].getBoundingClientRect();
      const p = $p[0].getBoundingClientRect();
      expect(p.left, "picker left").to.be.gte(r.right - 1);
      expect(Math.abs(p.top - r.top), "top edges").to.be.lte(4);
    });
  const closePicker = () => {
    cy.get("[data-testid=folder-picker-find]").should("have.focus").type("{esc}");
    cy.get("[data-testid=folder-picker]").should("not.exist");
  };

  it("opens beside a document row, from its … menu and from a right-click", () => {
    docRow("Reading plan").find("[data-testid=doc-menu]").click();
    cy.get("[data-testid=doc-menu-move]").click();
    docRow("Reading plan").then(besideRow);
    closePicker();

    docRow("Reading plan").rightclick();
    cy.get("[data-testid=doc-menu-move]").click();
    docRow("Reading plan").then(besideRow);
  });

  it("opens beside a Folder's own row, from its … menu and from a right-click", () => {
    cy.get(`${folder("Sermons")} > [data-testid=folder-menu]`).click();
    cy.get("[data-testid=folder-menu-move]").click();
    cy.get(row("Sermons")).then(besideRow);
    closePicker();

    cy.get(row("Sermons")).rightclick();
    cy.get("[data-testid=folder-menu-move]").click();
    cy.get(row("Sermons")).then(besideRow);
  });

  it("shifts up for a row near the bottom, staying inside the window", () => {
    cy.viewport(1280, 520);
    cy.get("[data-testid=folder-tree-composition] [data-testid=doc-row]").last().as("last");
    cy.get("@last").then(($row) => {
      $row[0].scrollIntoView({ block: "end" });
      // A row in the lower half: a picker level with it would run off the bottom.
      expect($row[0].getBoundingClientRect().top).to.be.gt($row[0].ownerDocument.documentElement.clientHeight / 2);
    });
    cy.get("@last").find("[data-testid=doc-menu]").click();
    cy.get("[data-testid=doc-menu-move]").click();
    cy.get("@last").then(($row) => {
      cy.get("[data-testid=folder-picker]").should(($p) => {
        const r = $row[0].getBoundingClientRect();
        const p = $p[0].getBoundingClientRect();
        expect(p.left, "picker left").to.be.gte(r.right - 1);
        expect(p.top, "picker top").to.be.gte(0);
        expect(p.bottom, "picker bottom").to.be.lte($p[0].ownerDocument.documentElement.clientHeight);
      });
    });
  });

  it("opens at the top centre from the palette", () => {
    cy.openDoc("Reading plan");
    cy.palette(">Move to folder");
    cy.get("[data-testid=palette] [cmdk-item]").contains("Move to folder").click();
    cy.get("[data-testid=folder-picker]").should(($p) => {
      expect($p).to.have.attr("data-shell", "popover");
      const p = $p[0].getBoundingClientRect();
      const centre = p.left + p.width / 2;
      expect(Math.abs(centre - $p[0].ownerDocument.documentElement.clientWidth / 2), "horizontal centre").to.be.lte(2);
    });
  });

  // Ticket #211: the row leaves the sidebar while the picker is open. The
  // folds and the collapse are done with a DOM click, which has no pointerdown,
  // so the picker's own click-outside does not close it first: only the row
  // going can.
  const openFromRow = (title: string) => {
    docRow(title).find("[data-testid=doc-menu]").click();
    cy.get("[data-testid=doc-menu-move]").click();
    cy.get("[data-testid=folder-picker-find]").should("have.focus");
  };
  const nativeClick = (selector: string) => cy.get(selector).first().then(($el) => $el[0].click());

  it("closes when the row's Folder folds, moving nothing", () => {
    cy.openDoc("Week 2");
    cy.get(row("Sermons")).should("have.attr", "aria-expanded", "true");
    openFromRow("Week 2");
    nativeClick(row("Sermons"));
    cy.get(row("Sermons")).should("have.attr", "aria-expanded", "false");
    cy.get("[data-testid=folder-picker]").should("not.exist");
    cy.docByTitle("Week 2").its("path").should("equal", "Notes/Sermons/2026/week 2.md");
  });

  it("closes when the row's group folds, moving nothing", () => {
    openFromRow("Reading plan");
    nativeClick("[data-testid=group-note]");
    cy.get("[data-testid=folder-tree-note]").should("not.exist");
    cy.get("[data-testid=folder-picker]").should("not.exist");
    cy.docByTitle("Reading plan").its("path").should("equal", "Notes/reading plan.md");
  });

  it("closes when the sidebar collapses, moving nothing", () => {
    openFromRow("Reading plan");
    nativeClick("[data-sidebar=trigger]");
    cy.get("[data-testid=folder-picker]").should("not.exist");
    cy.docByTitle("Reading plan").its("path").should("equal", "Notes/reading plan.md");
    // Shown again, the sidebar holds the row where it was, with no picker.
    nativeClick("[data-sidebar=trigger]");
    docRow("Reading plan").should("be.visible");
    cy.get("[data-testid=folder-picker]").should("not.exist");
  });

  it("closes when sync removes the row", () => {
    cy.bridge<{ summary: { path: string } }>("create_document", {
      docType: "note",
      title: "Synced away",
      fields: {},
      body: "Gone on another Device.\n",
    }).then(({ summary }) => {
      cy.openApp();
      openFromRow("Synced away");
      cy.task("file:remove", vaultFile(summary.path));
      // The watcher's event does not reach a plain browser (src/lib/devbridge.ts):
      // wait until the engine has forgotten the Note, then play the event.
      const forgotten = (tries = 30): void => {
        cy.query<{ title: string }[]>({ kind: "list", docType: null }).then((docs) => {
          if (!docs.some((d) => d.title === "Synced away")) return;
          if (tries <= 0) throw new Error("the watcher never forgot the Note");
          cy.wait(250);
          forgotten(tries - 1);
        });
      };
      forgotten();
      cy.window().then((win) =>
        (win as unknown as { __devEmit: (e: string, p: unknown) => void }).__devEmit("vault:changed", {
          changed: [],
          removed: [summary.path],
          boards: [],
          folders: [],
        }),
      );
      docRow("Synced away").should("not.exist");
      cy.get("[data-testid=folder-picker]").should("not.exist");
    });
    // Nothing else moved: the Notes beside it are where they were.
    cy.docByTitle("Reading plan").its("path").should("equal", "Notes/reading plan.md");
  });

  it("stays open from the palette while the sidebar collapses", () => {
    cy.openDoc("Reading plan");
    cy.palette(">Move to folder");
    cy.get("[data-testid=palette] [cmdk-item]").contains("Move to folder").click();
    cy.get("[data-testid=folder-picker-find]").should("have.focus");
    nativeClick("[data-sidebar=trigger]");
    // Past the sidebar's 200ms slide.
    cy.wait(400);
    cy.get("[data-testid=folder-picker]").should("be.visible");
  });
});

describe("Renaming and moving Folders", () => {
  beforeEach(() => cy.openApp());
  const nameIt = (name: string) => {
    // The menu this came from takes the focus as it goes, and the dialog selects
    // its text as it takes it back: a letter typed before that is lost.
    cy.get("[role=menu]").should("not.exist");
    cy.get("[data-testid=folder-name-input]").clear().type(name);
    cy.get("[data-testid=folder-name-submit]").click();
  };

  it("renames a Folder, keeping its documents and their titles", () => {
    cy.get(`${folder("Sermons")} > [data-testid=folder-menu]`).click();
    cy.get("[data-testid=folder-menu-rename]").click();
    cy.get("[data-testid=folder-name-input]").should("have.value", "Sermons").and("have.focus");
    nameIt("Talks given");
    cy.get(row("Talks given")).should("exist");
    // The row that opened the dialog was replaced; focus goes to the renamed one.
    cy.get(row("Talks given")).should("have.focus");
    cy.get(row("Sermons")).should("not.exist");
    cy.docAt("Week 2", "Notes/Talks given/2026/week 2.md");
    cy.task("file:exists", vaultFile("Notes/Sermons")).should("equal", false);
  });

  it("refuses renaming a Folder onto a sibling's name", () => {
    cy.task("dir:make", vaultFile("Notes/Archive"));
    cy.openApp();
    cy.get(`${folder("Sermons")} > [data-testid=folder-menu]`).click();
    cy.get("[data-testid=folder-menu-rename]").click();
    nameIt("ARCHIVE");
    cy.get("[data-testid=folder-name-error]").should("be.visible");
    cy.task("file:exists", vaultFile("Notes/Sermons/2026/week 2.md")).should("equal", true);
  });

  it("moves a Folder from its menu, never into itself", () => {
    cy.task("dir:make", vaultFile("Notes/Archive"));
    cy.openApp();
    cy.get(`${folder("Sermons")} > [data-testid=folder-menu]`).click();
    cy.get("[data-testid=folder-menu-move]").click();
    cy.get("[data-testid=folder-picker-find]").should("have.focus");
    // Neither the Folder nor its own Folders are offered.
    cy.get("[data-testid=folder-pick][data-folder='Sermons']").should("not.exist");
    cy.get("[data-testid=folder-pick][data-folder='Sermons/2026']").should("not.exist");
    cy.get("[data-testid=folder-pick][data-folder='Archive']").click();
    cy.docAt("Week 10", "Notes/Archive/Sermons/2026/week 10.md");
    // Archive is folded, so focus goes to it rather than to the page.
    cy.get(row("Archive")).should("have.focus");
  });

  it("moves a Folder by dragging it onto another, and back onto the group", () => {
    cy.task("dir:make", vaultFile("Notes/Archive"));
    cy.openApp();
    // Forced, so that the Folder's own item gets it, as from a browser:
    // Cypress otherwise sends it to the row that covers the item.
    const data = new DataTransfer();
    cy.get(folder("Sermons")).trigger("dragstart", { dataTransfer: data, force: true });
    // Not onto itself.
    cy.get(folder("Sermons")).trigger("dragover", { dataTransfer: data });
    cy.get(folder("Sermons")).should("not.have.attr", "data-drop-target");
    cy.get(folder("Archive")).trigger("dragover", { dataTransfer: data });
    cy.get(folder("Archive")).should("have.attr", "data-drop-target", "true");
    cy.get(folder("Archive")).trigger("drop", { dataTransfer: data });
    cy.docAt("Week 2", "Notes/Archive/Sermons/2026/week 2.md");

    cy.get(row("Archive")).click();
    const back = new DataTransfer();
    cy.get(folder("Archive/Sermons")).trigger("dragstart", { dataTransfer: back, force: true });
    cy.get("[data-testid=folder-tree-note]").trigger("dragover", { dataTransfer: back });
    cy.get("[data-testid=folder-tree-note]").trigger("drop", { dataTransfer: back });
    cy.docAt("Week 2", "Notes/Sermons/2026/week 2.md");
  });

  it("keeps a Composition's Board beside it when its Folder moves", () => {
    cy.task("dir:make", vaultFile("Compositions/Talks"));
    cy.task("dir:make", vaultFile("Compositions/Given"));
    cy.openApp();
    cy.contains("[data-testid=folder-tree-composition] [data-testid=doc-row]", "Talk on endurance").find("[data-testid=doc-menu]").click();
    cy.get("[data-testid=doc-menu-move]").click();
    cy.get("[data-testid=folder-pick][data-folder='Talks']").click();
    cy.get('[data-testid=folder-tree-composition] [data-folder="Talks"] > [data-testid=folder-menu]').click();
    cy.get("[data-testid=folder-menu-move]").click();
    cy.get("[data-testid=folder-pick][data-folder='Given']").click();
    cy.docAt("Talk on endurance", "Compositions/Given/Talks/talk on endurance.md");
    cy.task("file:exists", vaultFile("Compositions/Given/Talks/talk on endurance.canvas")).should("equal", true);
  });
});
