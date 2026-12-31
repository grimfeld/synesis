import { until } from "../support/until";

/**
 * Unlinked mentions and Linkables (ADR 0011): the two ends of the same
 * question. A Hub lists documents that write its name without linking it; a
 * document being written lists the names it could link.
 */
describe("Unlinked mentions", () => {
  beforeEach(() => {
    cy.openApp();
  });

  it("lists prose that names the Hub without linking it", () => {
    cy.openDoc("Antioch");
    cy.get("[data-testid=unlinked-mentions]")
      .should("exist")
      .and("contain", "The brothers at Antioch");
    // The excerpt shows the sentence it was found in.
    cy.get("[data-testid=unlinked-mentions]").should(
      "contain",
      "first called Christians",
    );
  });

  it("keeps Unlinked mentions and Backlinks disjoint", () => {
    // "Paul in Ephesus" writes [[Ephesus]], so it is a Backlink there and must
    // not also be offered as an Unlinked mention.
    cy.openDoc("Ephesus");
    cy.get("[data-testid=backlinks]").should("contain", "Paul in Ephesus");
    cy.get("[data-testid=unlinked-mentions]").should(
      "not.contain",
      "Paul in Ephesus",
    );
  });

  it("links one occurrence, then Undo puts the words back", () => {
    // One test for the round trip: the specs share a vault, so linking and
    // undoing in the same test leaves it as it was found.
    cy.docByTitle("The brothers at Antioch").then((note) => {
      cy.openDoc("Antioch");
      cy.get("[data-testid=unlinked-mentions]")
        .find("[data-testid=unlinked-link]")
        .first()
        .click();

      // The document now links, so it leaves the list and joins Backlinks.
      cy.get("[data-testid=unlinked-mentions]", { timeout: 10000 }).should(
        "not.contain",
        "The brothers at Antioch",
      );
      cy.get("[data-testid=backlinks]").should(
        "contain",
        "The brothers at Antioch",
      );

      // The prose is unchanged apart from the brackets.
      cy.bridge<{ text: string }>("get_document", { id: note.id }).then((d) => {
        expect(d.text).to.contain("[[Antioch]] is where the disciples");
        expect(d.text).to.contain("first called Christians");
      });

      cy.contains("button", "Undo").click();
      cy.get("[data-testid=unlinked-mentions]", { timeout: 10000 }).should(
        "contain",
        "The brothers at Antioch",
      );
      cy.bridge<{ text: string }>("get_document", { id: note.id }).then((d) => {
        expect(d.text).to.contain("Antioch is where the disciples");
        expect(d.text).to.not.contain("[[Antioch]] is where");
      });
    });
  });

  it("never counts the Book name inside a Passage, on the Hub or in the editor", () => {
    // The panel offers Linkables on Writing only, so a Note that names the
    // Character is needed beside the demo's: Patmos is a Hub.
    cy.bridge("create_document", { docType: "note", title: "An exile", fields: {}, body: "John wrote from the island." });
    cy.openApp();
    // "Psalm 23 reflections" writes "John 10:11-15": the Book, not the
    // Character John. Patmos writes "John's exile": the Character. The Hub
    // and the editor's Linkables must agree on both.
    cy.openDoc("John");
    cy.get("[data-testid=unlinked-mentions]", { timeout: 10000 })
      .should("contain", "Patmos")
      .and("not.contain", "Psalm 23 reflections");

    // The new Note first, so the panel is known to offer John where he is named.
    cy.openDoc("An exile");
    cy.get("[data-testid=linkable-link][data-target='John']", { timeout: 10000 }).should(
      "exist",
    );

    // David and Jesus are linked already, so with John 10:11-15 skipped the
    // note has nothing left to offer.
    cy.openDoc("Psalm 23 reflections");
    cy.get(".cm-content").should("contain", "John 10:11-15");
    cy.get("[data-testid=linkables]").parent().find("li").should("have.length", 0);
    cy.get("[data-testid=linkable-link][data-target='John']").should("not.exist");
  });

  it("sees a name after a French elision, in the Hub and the editor alike", () => {
    // "d'Egypt": the apostrophe follows an elision, so it separates two words
    // rather than gluing them. Linking leaves the "d'" outside the link.
    cy.bridge<{ summary: { id: string } }>("create_document", {
      docType: "note",
      title: "Les fils sortirent",
      fields: {},
      body: "Les fils sortirent d'Egypt.\n",
    }).then(({ summary: note }) => {
      cy.openDoc("Les fils sortirent");
      cy.get("[data-testid=linkables]")
        .parent()
        .find("[data-testid=linkable-link][data-target='Egypt']")
        .should("exist");

      cy.openDoc("Egypt");
      cy.get("[data-testid=unlinked-mentions]")
        .should("contain", "Les fils sortirent")
        .find("[data-testid=unlinked-link][data-target='Les fils sortirent']")
        .click();
      cy.get("[data-testid=backlinks]", { timeout: 10000 }).should(
        "contain",
        "Les fils sortirent",
      );
      cy.bridge<{ text: string }>("get_document", { id: note.id }).then((d) => {
        expect(d.text).to.contain("sortirent d'[[Egypt]].");
      });
    });
  });

  it("lists a document once, with an entry per Section that names the Hub (PLAN §35.2)", () => {
    // Troas written above every Section, twice in `## Voyage` (one entry),
    // and under `### Dream` inside it.
    cy.bridge<{ summary: { id: string } }>("create_document", {
      docType: "note",
      title: "Cy unlinked sections",
      fields: {},
      body: [
        "# Cy unlinked sections",
        "Troas above every Section.",
        "## Voyage",
        "They came down to Troas by night.",
        "Troas again, later.",
        "### Dream",
        "At Troas a man of Macedonia appeared.",
      ].join("\n\n") + "\n",
    }).then(({ summary: note }) => {
      cy.openApp();
      cy.openDoc("Troas");
      cy.get("[data-testid=unlinked-mentions] [data-testid=unlinked-row]")
        .filter(':contains("Cy unlinked sections")')
        .should("have.length", 1)
        .as("row");
      cy.get("@row").find("button").first().should("contain", "Troas above every Section.");
      cy.get("@row")
        .find("[data-testid=section-entry]")
        .should("have.length", 2)
        .then(($e) => {
          const labels = [...$e].map((e) => e.querySelector("[data-testid=section-label]")!.textContent);
          expect(labels).to.deep.equal(["Voyage", "Voyage › Dream"]);
          expect($e.eq(0)).to.contain("They came down to Troas by night.");
        });

      // An entry's own link button links the first occurrence in its Section,
      // and leaves the rest as prose.
      cy.get("@row").find("[data-testid=unlinked-section-link]").last().click();
      cy.get("[data-testid=backlinks]", { timeout: 10000 }).should("contain", "Cy unlinked sections");
      cy.bridge<{ text: string }>("get_document", { id: note.id }).then((d) => {
        expect(d.text).to.contain("At [[Troas]] a man of Macedonia");
        expect(d.text).to.contain("Troas above every Section.");
      });
      // Now a Backlink, its link sits in the Dream Section.
      cy.get("[data-testid=backlinks] [data-testid=backlink-row]")
        .filter(':contains("Cy unlinked sections")')
        .find("[data-testid=section-label]")
        .should("have.text", "Voyage › Dream");
    });
  });

  it("links any one occurrence from the row's list of occurrences", () => {
    // Three occurrences: the row's button links the first, the Voyage entry's
    // links the first in Voyage. The second, "Troas again", is neither, and
    // must still be linkable on its own.
    cy.bridge<{ summary: { id: string } }>("create_document", {
      docType: "note",
      title: "Cy unlinked occurrences",
      fields: {},
      body: [
        "# Cy unlinked occurrences",
        "Troas above every Section.",
        "## Voyage",
        "They came down to Troas by night.",
        "Troas again, later.",
      ].join("\n\n") + "\n",
    }).then(({ summary: note }) => {
      cy.openApp();
      cy.openDoc("Troas");
      cy.get("[data-testid=unlinked-mentions] [data-testid=unlinked-row]")
        .filter(':contains("Cy unlinked occurrences")')
        .as("row");
      cy.get("@row").find("[data-testid=unlinked-occurrences]").should("not.exist");
      cy.get("@row").find("[data-testid=unlinked-expand]").click();
      cy.get("@row")
        .find("[data-testid=unlinked-occurrence]")
        .should("have.length", 3)
        .eq(2)
        .should("contain", "Troas again, later.")
        .find("[data-testid=unlinked-occurrence-link]")
        .click();
      cy.get("[data-testid=backlinks]", { timeout: 10000 }).should(
        "contain",
        "Cy unlinked occurrences",
      );
      cy.bridge<{ text: string }>("get_document", { id: note.id }).then((d) => {
        expect(d.text).to.contain("[[Troas]] again, later.");
        expect(d.text).to.contain("Troas above every Section.");
        expect(d.text).to.contain("down to Troas by night.");
      });
    });
  });

  it("shows no section on a Scripture page", () => {
    // A Passage is already a Mention, so Scripture has none by construction —
    // and the Book "John" shares its name with a Character.
    cy.openDoc("Ephesus");
    cy.get("[data-testid=unlinked-mentions]").should("exist");
    cy.runCommand("Open a Passage");
    cy.get("[data-testid=goto-passage] input").type("John 3:16");
    cy.get("[data-testid=goto-passage]").contains("button", "Open").click();
    cy.hubTitle("John 3:16");
    cy.get("[data-testid=unlinked-mentions]").should("not.exist");
  });
});

describe("Linkables", () => {
  beforeEach(() => {
    cy.openApp();
  });

  it("lists names the open document could link, one row per target", () => {
    cy.openDoc("The brothers at Antioch");
    // "Saul" is an alias of Paul, and the note writes it twice: one row,
    // counted, not two rows.
    cy.get("[data-testid=linkables]")
      .parent()
      .should("contain", "Paul")
      .and("contain", "2×")
      .and("contain", "Troas");
  });

  it("does not offer a name inside a heading", () => {
    // The note names Antioch, Saul (an alias of Paul) and Troas in its prose.
    // Its H1 repeats the title, and a heading is structure rather than prose,
    // so it adds no fourth row.
    cy.openDoc("The brothers at Antioch");
    cy.get("[data-testid=linkables]").should("exist");
    cy.get("[data-testid=linkables]")
      .parent()
      .find("[data-testid=linkable-link]")
      .should("have.length", 3);
  });

  it("selects the occurrence when the row's label is clicked", () => {
    // The label reveals, the icon links: two behaviours on one row, and they
    // must agree about which words they mean.
    cy.openDoc("The brothers at Antioch");
    cy.get("[data-testid=linkables]")
      .parent()
      .contains("button", "Troas")
      .click();
    cy.window().then((win) => {
      expect(String(win.getSelection())).to.equal("Troas");
    });
  });

  it("selects the same words the icon would link, for every row", () => {
    // Both actions resolve the position through one function; this is the
    // assertion that keeps them from drifting apart again.
    cy.openDoc("The brothers at Antioch");
    cy.get("[data-testid=linkables]")
      .parent()
      .find("li")
      .each(($li) => {
        const title = $li.find("button").first().text();
        // The row shows the matched text in quotes when it differs from the
        // title; otherwise the title is what was matched.
        const quoted = /[“"]([^”"]+)[”"]/.exec(title);
        const expected = quoted ? quoted[1] : title.replace(/\d+×$/, "");
        cy.wrap($li).find("button").first().click();
        cy.window().then((win) => {
          expect(String(win.getSelection())).to.equal(expected);
        });
      });
  });

  it("leaves the file's line endings alone", () => {
    // The panel works in the editor's text, which is LF whatever the file is.
    // Writing that back must not quietly convert a CRLF document.
    cy.docByTitle("The brothers at Antioch").then((note) => {
      cy.bridge<{ text: string }>("get_document", { id: note.id }).then(
        (before) => {
          // Written here rather than assumed: whether the checkout is CRLF
          // depends on the machine's git settings.
          const crlf = before.text.replace(/\r\n/g, "\n").replace(/\n/g, "\r\n");
          cy.bridge("save_document", { id: note.id, text: crlf });
          cy.openApp();
          cy.openDoc("The brothers at Antioch");
          cy.get("[data-testid=linkable-link][data-target='Troas']", { timeout: 10000 }).click();
          cy.get("[data-testid=save-status]", { timeout: 10000 }).should(
            "have.attr",
            "data-status",
            "saved",
          );
          cy.bridge<{ text: string }>("get_document", { id: note.id }).then(
            (after) => {
              expect(after.text).to.contain("[[Troas]]");
              expect(after.text, "still CRLF").to.contain("\r\n");
            },
          );
          cy.bridge("save_document", { id: note.id, text: before.text });
        },
      );
    });
  });

  it("follows the text as it is typed", () => {
    // The list is built from the body the panel is holding. When that was kept
    // only in a ref, it stayed as the document loaded: typing a new name added
    // no row, and the list went stale the moment writing began.
    cy.docByTitle("The brothers at Antioch").then((note) => {
      cy.bridge<{ text: string }>("get_document", { id: note.id }).then(
        (before) => {
          cy.openDoc("The brothers at Antioch");
          cy.get("[data-testid=linkables]")
            .parent()
            .should("not.contain", "Ephesus");
          cy.get(".cm-content").click("bottom").type("\nEphesus was next.");
          cy.get("[data-testid=linkables]", { timeout: 10000 })
            .parent()
            .should("contain", "Ephesus");
          cy.bridge("save_document", { id: note.id, text: before.text });
        },
      );
    });
  });

  it("updates the open editor when a row is linked", () => {
    // Linking writes through the panel, which the editor only picks up on a
    // revision bump. Without one the brackets reached the file but not the
    // page, so the link appeared only after a reload.
    cy.docByTitle("The brothers at Antioch").then((note) => {
      cy.bridge<{ text: string }>("get_document", { id: note.id }).then(
        (before) => {
          cy.openDoc("The brothers at Antioch");
          cy.get("[data-testid=linkable-link][data-target='Troas']").click();
          // Asserted on the open page, with no reload in between. Live Preview
          // hides the brackets, so the proof that the link reached the editor
          // is the rendered link itself, not the literal "[[Troas]]".
          cy.get(".cm-content .cm-wikilink")
            .should("have.attr", "data-link", "Troas");
          // And the row is gone, because the name is now linked.
          cy.get("[data-testid=linkables]", { timeout: 10000 })
            .parent()
            .should("not.contain", "Troas");
          cy.get("[data-testid=save-status]", { timeout: 10000 }).should(
            "have.attr",
            "data-status",
            "saved",
          );
          cy.bridge("save_document", { id: note.id, text: before.text });
        },
      );
    });
  });

  it("retires a target once it is linked, however many times it is written", () => {
    // The note writes "Saul" twice, so the row counts 2×. Linking one does not
    // leave a 1× row behind: the decision to link Paul was made, and the
    // second mention stays as prose (ADR 0011).
    cy.docByTitle("The brothers at Antioch").then((note) => {
      cy.bridge<{ text: string }>("get_document", { id: note.id }).then(
        (before) => {
          cy.openDoc("The brothers at Antioch");
          cy.get("[data-testid=linkables]")
            .parent()
            .should("contain", "Paul")
            .and("contain", "2×");
          cy.get("[data-testid=linkable-link][data-target='Paul']").click();
          cy.get("[data-testid=linkables]", { timeout: 10000 })
            .parent()
            .should("not.contain", "Paul");
          cy.get("[data-testid=save-status]", { timeout: 10000 }).should(
            "have.attr",
            "data-status",
            "saved",
          );
          // One link written, the other mention untouched.
          cy.bridge<{ text: string }>("get_document", { id: note.id }).then(
            (after) => {
              expect(after.text.match(/\[\[Paul\|Saul\]\]/g)).to.have.length(1);
              expect(after.text).to.contain("look for Saul");
            },
          );
          cy.bridge("save_document", { id: note.id, text: before.text });
        },
      );
    });
  });

  it("asks which Antioch before linking a name two Places answer to", () => {
    // A second Antioch, titled to say which it is with the plain name as its
    // Alias, as a Place picked from the Bible places is (PLAN §43). The
    // written "Antioch" now names either page, so the app asks rather than
    // links whichever `[[Antioch]]` would open.
    cy.bridge<{ summary: { id: string; path: string } }>("create_document", {
      docType: "place",
      title: "Antioch (of Pisidia)",
      fields: { aliases: ["Antioch"] },
      body: "",
    }).then(({ summary: pisidia }) => {
      cy.docByTitle("The brothers at Antioch").then((note) => {
        cy.bridge<{ text: string }>("get_document", { id: note.id }).then((before) => {
          cy.openDoc("The brothers at Antioch");
          cy.get("[data-testid=linkable-link][data-target='Antioch'][data-shared]", { timeout: 10000 }).click();
          // Both pages are offered, nothing is written until one is picked.
          cy.get("[data-testid=linkable-pick]").should("have.length", 2);
          cy.get(`[data-testid=linkable-pick][data-id='${pisidia.id}']`).click();
          // The menu went with its row: the focus moves on to the next row's link.
          cy.get("[data-testid=linkable-link][data-target='Paul']").should("have.focus");
          cy.get("[data-testid=save-status]", { timeout: 10000 }).should("have.attr", "data-status", "saved");
          cy.bridge<{ text: string }>("get_document", { id: note.id }).then((after) => {
            const link = `[[${pisidia.path.replace(/\.md$/, "")}|Antioch]]`;
            // A path link to that very page, the words of the text unchanged.
            expect(after.text).to.contain(`${link} is where the disciples`);
            expect(after.text.replace(link, "Antioch")).to.equal(before.text);
          });
          cy.bridge("save_document", { id: note.id, text: before.text });
          cy.bridge("delete_document", { id: pisidia.id });
        });
      });
    });
  });

  it("inserts a link that leaves the prose as it was", () => {
    cy.docByTitle("The brothers at Antioch").then((note) => {
      cy.bridge<{ text: string }>("get_document", { id: note.id }).then(
        (before) => {
          cy.openDoc("The brothers at Antioch");
          cy.get("[data-testid=linkable-link][data-target='Troas']").click();
          // The words are unchanged; only the brackets are new.
          // The editor saves on a debounce, so the file is checked through a
          // retrying assertion rather than read once and raced.
          cy.get(".cm-content").should("contain", "comes later in the account");
          cy.get("[data-testid=save-status]", { timeout: 10000 }).should(
            "have.attr",
            "data-status",
            "saved",
          );
          cy.bridge<{ text: string }>("get_document", { id: note.id }).then(
            (after) => {
              expect(after.text).to.contain("[[Troas]] comes later");
            },
          );
          // Put the document back for whatever runs next.
          cy.bridge("save_document", { id: note.id, text: before.text });
        },
      );
    });
  });

  it("suggests a Bible place the Vault does not hold, makes it in one click, and one undo takes the link out (PLAN §51)", () => {
    const undoKey = Cypress.platform === "darwin" ? "{cmd}z" : "{ctrl}z";
    const text = (id: string) => cy.bridge<{ text: string }>("get_document", { id }).its("text");
    cy.bridge<{ summary: { id: string } }>("create_document", {
      docType: "note",
      title: "Cy Paul en Macédoine",
      fields: {},
      body: "Paul quitta Troas pour Philippes.\n",
    }).then(({ summary: note }) => {
      cy.openApp();
      cy.openDoc("Cy Paul en Macédoine");
      // Troas is the Vault's, a Linkable; Philippes is a Bible place to make.
      cy.get("[data-testid=linkable-link][data-target='Troas']", { timeout: 10000 }).should("exist");
      cy.get("[data-testid=named-places]", { timeout: 10000 }).should("contain", "Philippes");
      cy.get("[data-testid=named-place-link][data-target='Philippes']").click();

      cy.get("[data-testid=named-places]", { timeout: 10000 }).should("not.exist");
      cy.docByTitle("Philippi").then((place) => {
        text(place.id).should("contain", "bible_place: a49e1d0");
      });
      // The editor saves on a debounce: the file is asked until it says so.
      until("the link saved", () => text(note.id), (t) => t.includes("Paul quitta Troas pour [[Philippi|Philippes]]."));

      cy.get(".cm-content").type(undoKey);
      until("the link undone", () => text(note.id), (t) => t.includes("Paul quitta Troas pour Philippes."));
    });
  });

  it("hides a suggested Bible place for the whole Vault and brings it back with Show again (spec #515)", () => {
    // Not Philippes: the case above made Philippi, and the spec's Vault copy is shared.
    const hidden = () =>
      cy.bridge<{ places: unknown[]; hidden: string[] }>("named_places", { text: "Luc écrit Thessalonique." });
    cy.bridge("create_document", {
      docType: "note",
      title: "Cy Paul à Thessalonique",
      fields: {},
      body: "Paul quitta Troas pour Thessalonique.\n",
    });
    cy.bridge("create_document", {
      docType: "note",
      title: "Cy Luc à Thessalonique",
      fields: {},
      body: "Luc écrit Thessalonique et Bérée.\n",
    });
    cy.openApp();
    cy.openDoc("Cy Paul à Thessalonique");
    cy.get("[data-testid=named-place-hide][data-target='Thessalonique']", { timeout: 10000 }).click();
    // Only a hidden suggestion left: the group shows just its line.
    cy.get("[data-testid=named-place]", { timeout: 10000 }).should("not.exist");
    cy.get("[data-testid=named-places-hidden-toggle]").should("have.text", "Hidden names (1)");
    cy.get("[data-testid=named-places]").find("button").first().should("have.focus");
    // Hidden in the Vault's settings, so in every other document too.
    until("hidden for the Vault", hidden, (r) => r.places.length === 0 && r.hidden.includes("Thessalonique"));
    cy.openDoc("Cy Luc à Thessalonique");
    cy.get("[data-testid=named-places]", { timeout: 10000 }).should("contain", "Bérée").and("not.contain", "Thessalonique");
    cy.get("[data-testid=named-places-hidden-toggle]").should("have.text", "Hidden names (1)").click();
    cy.get("[data-testid=named-place-show][data-target='Thessalonique']").click();
    cy.get("[data-testid=named-place-hide][data-target='Thessalonique']", { timeout: 10000 }).should("have.focus");
    cy.get("[data-testid=named-places-hidden-toggle]").should("not.exist");
    until("shown again", hidden, (r) => r.hidden.length === 0 && r.places.length === 1);
    cy.openDoc("Cy Paul à Thessalonique");
    cy.get("[data-testid=named-places]", { timeout: 10000 }).should("contain", "Thessalonique");
  });
});
