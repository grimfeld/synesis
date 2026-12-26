const folder = (key: string) => `[data-testid=folder-tree-note] [data-testid=folder][data-folder="${key}"]`;
const row = (key: string) => `${folder(key)} > [data-testid=folder-row]`;

// Every row's "…" opens one menu shared by its tree (`RowMenu.tsx`): a menu
// per row, each listening to every key, made typing slower with each Note.
describe("The rows' shared menu", () => {
  const docRow = (title: string) => cy.contains("[data-testid=folder-tree-note] [data-testid=doc-row]", title);
  /** The open menu stands to the right of `$button`, level with it. */
  const besideButton = ($button: JQuery<HTMLElement>) =>
    cy.get("[role=menu]").should(($m) => {
      const b = $button[0].getBoundingClientRect();
      const m = $m[0].getBoundingClientRect();
      expect(m.left, "menu left").to.be.gte(b.right - 1);
      expect(Math.abs(m.top - b.top), "top edges").to.be.lte(4);
      expect($m.attr("aria-labelledby"), "named by its button").to.equal($button[0].id);
    });

  it("adds no key listener to the page for each row", () => {
    let listening = 0;
    cy.openApp();
    cy.visit("/", {
      onBeforeLoad: ({ document }) => {
        const [add, remove] = [document.addEventListener.bind(document), document.removeEventListener.bind(document)];
        document.addEventListener = (type: string, ...rest: [EventListener, AddEventListenerOptions?]) => {
          if (type === "keydown") listening++;
          add(type, ...rest);
        };
        document.removeEventListener = (type: string, ...rest: [EventListener, AddEventListenerOptions?]) => {
          if (type === "keydown") listening--;
          remove(type, ...rest);
        };
      },
    });
    cy.get(row("Sermons")).should("exist");
    cy.get("[data-testid=folder-tree-note] [data-testid=doc-row]").should("exist");
    cy.wait(500);
    cy.then(() => {
      const before = listening;
      cy.get(row("Sermons")).click();
      cy.get(row("Sermons/2026")).click();
      docRow("Week 10").should("exist");
      cy.then(() => expect(listening, "key listeners once three more rows show").to.equal(before));
    });
  });

  it("opens from the keyboard on its first item, and gives a Folder's button focus back", () => {
    cy.openApp();
    const button = `${folder("Sermons")} > [data-testid=folder-menu]`;
    for (const key of ["{enter}", "{downarrow}"]) {
      cy.get(button).should("have.attr", "aria-expanded", "false").focus().type(key);
      cy.focused().should("have.attr", "data-testid", "folder-menu-new-here");
      cy.get(button).should("have.attr", "aria-expanded", "true").then(besideButton);
      cy.focused().type("{esc}");
      cy.get("[role=menu]").should("not.exist");
      cy.focused().should("have.attr", "data-testid", "folder-menu");
    }
  });

  it("opens at the row that asked, one row after another", () => {
    cy.openApp();
    docRow("Reading plan").find("[data-testid=doc-menu]").click().then(besideButton);
    cy.get("[data-testid=doc-menu-move]").should("be.visible");
    cy.get("body").type("{esc}");
    cy.get("[role=menu]").should("not.exist");
    cy.get(row("Sermons")).rightclick();
    cy.get("[data-testid=folder-menu-rename]").should("be.visible");
    cy.get("[data-testid=doc-menu-move]").should("not.exist");
    cy.get(`${folder("Sermons")} > [data-testid=folder-menu]`).then(besideButton);
  });

  it("moves to another row right-clicked while it is open", () => {
    cy.openApp();
    docRow("Reading plan").find("[data-testid=doc-menu]").click();
    cy.get("[data-testid=doc-menu-move]").should("be.visible");
    cy.get(row("Sermons")).then(($r) => {
      const doc = $r[0].ownerDocument;
      // Cypress scrolled the list to click the first row.
      $r[0].scrollIntoView({ block: "center" });
      const { left, top } = $r[0].getBoundingClientRect();
      const [clientX, clientY] = [left + 20, top + 10];
      // What is under the pointer, asked again for each event as the browser
      // does. `rightclick()` would send both to the row, open menu or not.
      const send = (type: string, Kind: typeof MouseEvent) =>
        doc.elementFromPoint(clientX, clientY)!.dispatchEvent(new Kind(type, { bubbles: true, cancelable: true, button: 2, clientX, clientY }));
      send("pointerdown", PointerEvent);
      // macOS and Linux send `contextmenu` with the press: only microtasks run between.
      return Promise.resolve().then(() => void send("contextmenu", MouseEvent));
    });
    cy.get("[data-testid=folder-menu-rename]").should("be.visible");
    cy.get("[data-testid=doc-menu-move]").should("not.exist");
  });

  it("goes when its row does", () => {
    cy.openApp();
    cy.openDoc("Week 2");
    docRow("Week 2").find("[data-testid=doc-menu]").click();
    cy.get("[data-testid=doc-menu-move]").should("be.visible");
    // A DOM click: a real one would close the menu before it reached the row.
    cy.get(row("Sermons")).then(($r) => $r[0].click());
    cy.get("[role=menu]").should("not.exist");
    cy.get(row("Sermons")).click().should("have.attr", "aria-expanded", "true");
  });
});
