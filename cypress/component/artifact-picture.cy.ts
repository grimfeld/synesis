// An Artifact's main picture (spec #668, ticket #675): large across the top of
// its page, added from the device or a web address as a Source's Cover is, a
// web picture saved into the Vault on request. Without one the page starts at
// its title; a missing or unreachable picture says so in its place. The web
// test build cannot open a file dialog, save a picture or fetch one, so those
// commands are answered here, and so is `load_web_picture`, through which a
// web picture is shown. Phone widths are checked in locales.ts.
import { vaultFile } from "../support/vault";

const pic = (part = "") => `[data-testid=hub-artifact-picture${part ? `-${part}` : ""}]`;
const SCROLL = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400"><rect width="800" height="400" fill="#8a6d3b"/></svg>',
)}`;
const WEB = "https://pictures.example/great-isaiah-scroll.svg";

/** Until the file holds what the page wrote: the save is not instant. */
const writtenMatches = (title: string, re: RegExp) =>
  cy.docByTitle(title).then((d) => {
    const check = (tries: number): Cypress.Chainable =>
      cy.task<string>("file:read", vaultFile(d.path)).then((text) => {
        if (re.test(text) || tries === 0) {
          expect(text).to.match(re);
          return;
        }
        cy.wait(200);
        return check(tries - 1);
      });
    return check(30);
  });

function open(title: string, fields: Record<string, unknown> = {}) {
  cy.bridge("create_document", { docType: "artifact", title, fields });
  cy.openApp();
  cy.openDoc(title);
  cy.hubTitle(title);
}

describe("An Artifact's picture", () => {
  beforeEach(() => cy.viewport(1280, 800));

  it("starts the page at its title when there is none, offering Add without an empty frame", () => {
    open("Nash Papyrus");
    cy.get(pic()).should("not.exist");
    cy.get("[data-testid=hub-header] img").should("not.exist");
    cy.get(pic("add")).should("be.visible").and("contain", "Add a picture");
    // Nothing of the picture's stands above the type line and the title.
    cy.get("[data-testid=hub-header]")
      .find("[data-testid=hub-type-line]")
      .then(($line) => {
        const header = Cypress.$("[data-testid=hub-header]")[0].getBoundingClientRect();
        expect($line[0].getBoundingClientRect().top - header.top).to.be.lessThan(40);
      });
  });

  it("adds one from the device, kept large, and moves the focus to it", () => {
    cy.answer("plugin:dialog|open", () => "/home/me/Pictures/IMG_0042.png");
    cy.answer("attach_image", (args) => {
      expect(args).to.include({ title: "Nash Papyrus", path: "/home/me/Pictures/IMG_0042.png", docType: "artifact" });
      return "Attachments/nash papyrus.png";
    });
    cy.answer("read_attachment", (args) => {
      expect(args.path).to.eq("Attachments/nash papyrus.png");
      return SCROLL;
    });
    open("Nash Papyrus");
    cy.get(pic("add")).click();
    cy.get(pic("editor")).should("contain", "Picture");
    cy.get(pic("device")).click();
    writtenMatches("Nash Papyrus", /^cover: ["']?Attachments\/nash papyrus\.png["']?$/m);
    cy.get(pic("image")).should("be.visible").and("have.attr", "src", SCROLL);
    cy.get(pic("add")).should("not.exist");
    cy.get(pic("change")).should("have.focus");
  });

  it("shows it large across the top of the page", () => {
    cy.answer("read_attachment", () => SCROLL);
    open("Great Isaiah Scroll", { cover: "Attachments/great isaiah scroll.png" });
    cy.get(pic("image")).should("be.visible");
    cy.get("[data-testid=hub-header]").then(($h) => {
      const header = $h[0].getBoundingClientRect();
      const box = Cypress.$(pic())[0].getBoundingClientRect();
      // Full width, from the header's top, above the title.
      expect(box.width).to.be.closeTo(header.width, 4);
      expect(box.top).to.be.closeTo(header.top, 4);
      expect(box.height).to.be.greaterThan(200);
      expect(box.bottom).to.be.at.most(Cypress.$("[data-testid=hub-type-line]")[0].getBoundingClientRect().top);
    });
    cy.get(pic("save-copy")).should("not.exist");
  });

  it("takes a web address and saves a copy into the Vault", () => {
    cy.answer("load_web_picture", (args) => {
      expect(args.url).to.eq(WEB);
      return SCROLL;
    });
    cy.answer("save_remote_cover", (args) => {
      expect(args).to.include({ title: "Tel Dan Stele", url: WEB, docType: "artifact" });
      return "Attachments/tel dan stele.png";
    });
    cy.answer("read_attachment", () => SCROLL);
    open("Tel Dan Stele");
    cy.get(pic("add")).click();
    cy.get(pic("url")).should("have.focus").type(`${WEB}{enter}`);
    writtenMatches("Tel Dan Stele", new RegExp(`^cover: ["']?${WEB.replace(/[.]/g, "\\.")}["']?$`, "m"));
    // Fetched by the engine, shown as a data URL: the app's policy loads no
    // picture from the web itself.
    cy.get(pic("image")).should("be.visible").and("have.attr", "src", SCROLL);
    cy.get(pic("change")).should("have.focus");
    // Full screen shows what the engine fetched, not the address.
    cy.get(pic("open")).click();
    cy.get(pic("fullscreen-image")).should("be.visible").and("have.attr", "src", SCROLL);
    cy.press(Cypress.Keyboard.Keys.ESC);
    cy.get(pic("fullscreen")).should("not.exist");
    cy.get(pic("save-copy")).should("contain", "Save a copy").click();
    writtenMatches("Tel Dan Stele", /^cover: ["']?Attachments\/tel dan stele\.png["']?$/m);
    cy.get(pic("save-copy")).should("not.exist");
    cy.get(pic("change")).should("have.focus");
  });

  it("closes the editor on Escape without writing, the focus back on Add", () => {
    open("Nash Papyrus");
    cy.get(pic("add")).click();
    cy.get(pic("url")).type("https://half");
    cy.get(pic("url")).type("{esc}");
    cy.get(pic("editor")).should("not.exist");
    cy.get(pic("add")).should("have.focus");
    cy.docByTitle("Nash Papyrus").then((d) =>
      cy.task<string>("file:read", vaultFile(d.path)).then((text) => expect(text).not.to.match(/^cover:/m)),
    );
  });

  it("removes it, the focus going to Add", () => {
    cy.answer("read_attachment", () => SCROLL);
    open("Great Isaiah Scroll", { cover: "Attachments/great isaiah scroll.png" });
    cy.get(pic("remove")).click();
    cy.get(pic()).should("not.exist");
    cy.get(pic("add")).should("have.focus");
    writtenMatches("Great Isaiah Scroll", /^(?![\s\S]*^cover:)/m);
  });

  it("says which picture is missing from the Vault and leaves the page usable", () => {
    open("Great Isaiah Scroll", { cover: "Attachments/gone.png" });
    cy.get(pic("missing"))
      .should("be.visible")
      .and("contain", "Attachments/gone.png")
      .and("contain", "not in the Vault");
    cy.get(pic("image")).should("not.exist");
    cy.get(pic("change")).should("be.visible");
    cy.get("[data-testid=hub-artifact-found-add]").click();
    cy.get("[data-testid=hub-artifact-found-input]").should("have.focus");
  });

  it("says a web picture could not be loaded, offline or gone, and leaves the page usable", () => {
    cy.answer("load_web_picture", () => Promise.reject("error sending request: offline"));
    open("Tel Dan Stele", { cover: WEB });
    cy.get(pic("missing")).should("be.visible").and("contain", WEB).and("contain", "offline");
    cy.get(pic("image")).should("not.exist");
    cy.get(pic("remove")).should("be.visible");
    cy.get("[data-testid=hub-artifact-found-add]").should("be.visible");
  });

  it("calls it Picture on an Artifact, in French Image, and a Source's still Cover", () => {
    open("Nash Papyrus");
    cy.get(pic("add")).click();
    cy.get(pic("editor")).find("label").should("have.text", "Picture");
    cy.runCommand("New Source");
    cy.get("[role=dialog]").should("contain", "Cover").and("not.contain", "Picture");
    cy.bridge("set_language", { lang: "fr" });
    cy.openApp();
    cy.openDoc("Nash Papyrus");
    cy.get(pic("add")).should("contain", "Ajouter une image").click();
    cy.get(pic("editor")).find("label").should("have.text", "Image");
    cy.runCommand("Nouvelle Source");
    cy.get("[role=dialog]").should("contain", "Couverture").and("not.contain", "Image");
  });
});

// Ticket #676: a click or tap on the picture shows it full screen; closing it
// returns the keyboard focus to the picture.
describe("An Artifact's picture, full screen", () => {
  beforeEach(() => {
    cy.viewport(1280, 800);
    cy.answer("read_attachment", () => SCROLL);
    open("Great Isaiah Scroll", { cover: "Attachments/great isaiah scroll.png" });
  });

  /** The full-screen picture fills the window and shows the same picture. */
  const shownFullScreen = () => {
    cy.get(pic("fullscreen")).should("be.visible");
    cy.get(pic("fullscreen-image"))
      .should("be.visible")
      .and("have.attr", "src", SCROLL)
      .and("have.attr", "alt", "Great Isaiah Scroll")
      .then(($img) => {
        const box = $img[0].getBoundingClientRect();
        // 800×400 at 1280×800: as wide as the window allows, past the page's picture.
        expect(box.width).to.be.greaterThan(1100);
      });
  };

  it("opens on a click and closes on its close button, the focus back on the picture", () => {
    cy.get(pic("open")).click();
    shownFullScreen();
    cy.get(pic("fullscreen-close")).should("have.focus").click();
    cy.get(pic("fullscreen")).should("not.exist");
    cy.get(pic("open")).should("have.focus");
  });

  it("opens from the keyboard and closes on Escape, the focus back on the picture", () => {
    // A real key press (`cy.press`): a synthetic `type` on a button clicks nothing.
    cy.get(pic("open")).focus().should("have.focus");
    cy.press(Cypress.Keyboard.Keys.SPACE);
    shownFullScreen();
    cy.press(Cypress.Keyboard.Keys.ESC);
    cy.get(pic("fullscreen")).should("not.exist");
    cy.get(pic("open")).should("have.focus");
  });

  it("closes on a click on the picture itself, the focus back on the picture", () => {
    cy.get(pic("open")).click();
    cy.get(pic("fullscreen-image")).click();
    cy.get(pic("fullscreen")).should("not.exist");
    cy.get(pic("open")).should("have.focus");
  });

  it("says in French what the buttons do", () => {
    cy.bridge("set_language", { lang: "fr" });
    cy.openApp();
    cy.openDoc("Great Isaiah Scroll");
    cy.get(pic("open")).should("have.attr", "aria-label", "Voir l’image en plein écran").click();
    cy.get(pic("fullscreen-close")).should("have.attr", "aria-label", "Fermer");
  });
});

// The demo Vault carries a picture for one sample Artifact (ticket #677), read
// from the Vault by the web test build itself: nothing is answered here.
describe("The demo Vault's sample Artifact", () => {
  it("shows its picture, read from the Vault", () => {
    cy.viewport(1280, 800);
    cy.openApp();
    cy.openDoc("Hezekiah seal impression");
    cy.hubTitle("Hezekiah seal impression");
    cy.get(pic("missing")).should("not.exist");
    cy.get(pic("image"))
      .should("be.visible")
      .and("have.attr", "src")
      .and("match", /^data:image\/jpeg;base64,/);
    cy.get(pic("image")).should(($img) => expect(($img[0] as HTMLImageElement).naturalWidth).to.eq(1200));
  });
});
