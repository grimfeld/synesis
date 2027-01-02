// The Timeline's search and filters (PLAN §53, spec #385). Search goes to a
// Subject or an Event and hides nothing; only "Show only matches for '…'"
// narrows the Timeline by title.
import { realClick, realTap } from "../support/realInput";
import { astronomical, eventCard, eventsLane, hideFromLane, laneOf, pickLane, pickSheet, plot, subjects, view } from "../support/timeline";

const search = "[data-testid=tl-search]";
const option = "[data-testid=tl-search-option]";
const only = "[data-testid=tl-search-only]";
const list = "[data-testid=tl-search-list]";
const optionOf = (id: string) => `${option}[data-doc="${id}"]`;

describe("Timeline search", () => {
  const open = () => {
    cy.openApp();
    cy.get("[data-testid=nav-timeline]").click();
    cy.get(subjects()).should("have.length.greaterThan", 1);
  };
  beforeEach(open);
  // The kinds are a Device setting, which outlives a test.
  afterEach(() => cy.resetTimelineFilters());

  /** How many filters are in force: the entries written out in the row. */
  const active = (n: number) => cy.get("[data-testid=tl-filter-row]").should("have.attr", "data-active", String(n));

  it("lists the matching Subjects and Events with their kind and Dates, best first, and hides nothing", () => {
    cy.get(subjects()).then(($s) => {
      cy.get(list).should("not.exist");
      cy.get(search).type("PÀUL");
      cy.get(option).first().should("contain", "Paul").and("contain", "Person").and("contain", "c. 65 CE");
      cy.get(option).then(($o) => {
        const titles = [...$o].map((o) => o.querySelector("[data-testid=tl-search-title]")!.textContent!);
        const starts = titles.map((t) => t.startsWith("Paul"));
        expect(starts, titles.join(", ")).to.deep.equal([...starts].sort((a, b) => Number(b) - Number(a)));
      });
      cy.docByTitle("Paul in Ephesus").then((ev) => cy.get(optionOf(ev.id)).should("contain", "Event"));
      active(0);
      cy.get(subjects()).should("have.length", $s.length);
    });
  });

  it("goes to the Subject chosen: picked, its years on screen, the focus on its Lane, one Back undoing the move", () => {
    cy.get(plot).then(($svg) => {
      const all = view($svg);
      cy.docByTitle("David").then((david) => {
        cy.get(search).type("david");
        cy.get(optionOf(david.id)).click();
        cy.get(pickLane).should("have.attr", "data-lane", david.id).and("have.focus");
        cy.get(search).should("have.value", "");
        cy.get(list).should("not.exist");
        active(0);
        // Born c. 1107 BCE, died 1037 BCE: all on screen, and close.
        cy.get(plot).should(($v) => {
          expect(view($v).from).to.be.at.most(-1106);
          expect(view($v).to).to.be.at.least(-1036);
          expect(view($v).span).to.be.below(200);
        });
        cy.get("[data-testid=tl-undo]").click();
        cy.get(plot).should(($v) => expect(view($v)).to.deep.equal(all));
        cy.get("[data-testid=tl-undo]").should("be.disabled");
        // Chosen again while picked, it still goes there.
        cy.get(pickLane).should("have.attr", "data-lane", david.id);
        cy.get(search).type("david{enter}");
        cy.get(plot).should(($v) => expect(view($v).span).to.be.below(200));
        cy.get(pickLane).should("have.focus");
      });
    });
  });

  it("goes to the Event chosen, one shown only on its Character's Lane too", () => {
    cy.docByTitle("Paul's conversion").then((ev) => {
      cy.get(search).type("conversion");
      cy.get(option).should("have.length", 1);
      cy.get(search).type("{enter}");
      cy.get(eventCard).should("have.attr", "data-event", ev.id).and("have.focus");
      cy.get(plot).should(($v) => {
        expect(view($v).from).to.be.below(34);
        expect(view($v).to).to.be.above(34);
        expect(view($v).span).to.be.below(50);
      });
      // With "Only what's on screen", Paul's row stays for the Event on it,
      // though his only Date, his death about 65 CE, is off screen.
      cy.docByTitle("Paul").then((paul) => {
        cy.get(`${laneOf(paul.id)} [data-testid=tl-mark][data-doc="${ev.id}"]`).should("exist");
        cy.get(`${laneOf(paul.id)} [data-own=true]`).should("exist");
      });
    });
  });

  it("is used from the keyboard: arrows, Enter on the first match, Escape for the list, then for the text", () => {
    cy.docByTitle("David").then((david) => {
      cy.get(search).type("david{enter}");
      cy.get(pickLane).should("have.attr", "data-lane", david.id);
      cy.get(search).type("paul");
      cy.get(search).type("{downarrow}{downarrow}");
      cy.get(option).eq(1).should("have.attr", "aria-selected", "true").invoke("attr", "id").then((id) => {
        cy.get(search).should("have.attr", "aria-activedescendant", id);
      });
      // Up from the first is the last: "Show only matches".
      cy.get(search).type("{uparrow}{uparrow}");
      cy.get(only).should("have.attr", "aria-selected", "true");
      // Escape is the list's, then the box's, and only then the pick's.
      cy.get(search).type("{esc}");
      cy.get(list).should("not.exist");
      cy.get(search).should("have.value", "paul").and("have.focus");
      cy.get(pickLane).should("exist");
      cy.get(search).type("{esc}").should("have.value", "").and("have.focus");
      cy.get(pickLane).should("exist");
      cy.get(search).type("{esc}");
      cy.get(pickLane).should("not.exist");
    });
  });

  it("lists a match hidden by hand or filtered off, says which, and still shows it", () => {
    cy.docByTitle("Abraham").then((abraham) => {
      cy.docByTitle("The Exodus").then((exodus) => {
        hideFromLane(abraham.id);
        cy.get("[data-testid=tl-kinds]").click();
        cy.get("[data-testid=tl-filter-kinds] [data-value=event]").click();
        cy.closePopover();
        cy.get(eventsLane).should("not.exist");
        active(2);
        cy.get(search).type("abraham");
        cy.get(optionOf(abraham.id)).should("have.attr", "data-state", "hidden").and("contain", "Hidden").click();
        cy.get(pickLane).should("have.attr", "data-lane", abraham.id);
        cy.get(laneOf(abraham.id)).should("not.exist");
        cy.get(search).type("exodus");
        cy.get(optionOf(exodus.id)).should("have.attr", "data-state", "filtered").and("contain", "Filtered off").click();
        cy.get(eventCard).should("have.attr", "data-event", exodus.id).and("have.focus");
        active(2);
        // Out of view is not filtered off.
        cy.docByTitle("Paul").then((paul) => {
          cy.get(laneOf(paul.id)).should("not.exist");
          cy.get(search).type("paul");
          cy.get(optionOf(paul.id)).should("have.attr", "data-state", "shown");
        });
      });
    });
  });

  it("says when a match has no Date to show, and opens its Hub", () => {
    cy.bridge("create_document", { docType: "character", title: "Cy Undated", fields: {} });
    cy.bridge("create_document", { docType: "event", title: "Cy Unread", fields: { start: "long ago" } });
    open();
    cy.get(search).type("cy un");
    cy.get(option).should("have.length", 2).each(($o) => {
      expect($o.attr("data-state")).to.equal("undrawn");
      expect($o.text()).to.contain("No Date the Timeline can show");
    });
    cy.get(option).eq(1).should("contain", "long ago");
    cy.get(option).eq(0).click();
    cy.hubTitle("Cy Undated");
    cy.get("[data-testid=hub-page]").should("have.focus");
    cy.get("[data-testid=hub-page]").should("have.attr", "role", "region").and("have.attr", "aria-label", "Cy Undated");
  });

  it("narrows the Timeline only by \"Show only matches\", one-Character Events included", () => {
    cy.get(search).type("conversion");
    cy.get(only).should("contain", "Show only matches for “conversion”").click();
    cy.get(search).should("have.value", "").and("have.focus");
    cy.get(list).should("not.exist");
    active(1);
    cy.get(eventsLane).should("not.exist");
    cy.docByTitle("Paul's conversion").then((ev) =>
      cy.docByTitle("Paul").then((paul) => {
        cy.get(subjects()).should("have.length", 1).and("have.attr", "data-subject", paul.id);
        cy.get(`${laneOf(paul.id)} [data-testid=tl-subject-name]`).click();
        cy.get(`${pickLane} [data-doc=${ev.id}], ${pickLane} [data-docs~="${ev.id}"]`).should("exist");
      }),
    );
    // Typing again, or emptying the box, changes no filter.
    cy.get(search).type("david").clear();
    active(1);
    cy.get(subjects()).should("have.length", 1);
  });

  it("says when nothing matches, with nothing to choose", () => {
    cy.get(search).type("zzz");
    cy.get("[data-testid=tl-search-none]").should("be.visible").and("contain", "No Subject or Event matches “zzz”");
    cy.get(option).should("not.exist");
    cy.get(only).should("not.exist");
    cy.get(search).type("{enter}").should("have.value", "zzz").and("have.focus");
    active(0);
    // No list is shown, so the box says it has none open.
    cy.get(search).should("have.attr", "aria-expanded", "false").and("not.have.attr", "aria-controls");
    // Escape still takes the message first, then the text.
    cy.get(search).type("{esc}").should("have.value", "zzz");
    cy.get("[data-testid=tl-search-none]").should("not.exist");
    cy.get(search).type("{esc}").should("have.value", "");
  });

  it("leaves a list longer than its box for the next control on Tab", () => {
    cy.get(search).type("a");
    cy.get(`${list} [role=listbox]`).should(($l) => expect($l[0].scrollHeight).to.be.greaterThan($l[0].clientHeight));
    cy.press(Cypress.Keyboard.Keys.TAB);
    cy.get(list).should("not.exist");
    cy.get("[data-testid=period]").should("have.focus");
  });

  it("keeps the list open, and the focus in the box, on a press on its line of more matches", () => {
    for (let i = 1; i <= 53; i++)
      cy.bridge("create_document", { docType: "concept", title: `Cy Many ${String(i).padStart(2, "0")}`, fields: {} });
    open();
    cy.get(search).type("cy many");
    cy.get("[data-testid=tl-search-more]").scrollIntoView().then(($more) => realClick($more[0]));
    // Longer than the 150 ms a box that lost the focus waits before closing.
    cy.wait(400);
    cy.get(list).should("be.visible");
    cy.get(search).should("have.focus");
  });

  it("lists the first fifty of many matches, and says how many more there are", () => {
    for (let i = 1; i <= 53; i++)
      cy.bridge("create_document", { docType: "concept", title: `Cy Many ${String(i).padStart(2, "0")}`, fields: {} });
    open();
    cy.get(search).type("cy many");
    cy.get(option).should("have.length", 50);
    cy.get("[data-testid=tl-search-more]").should("contain", "3 more matches");
    cy.get(only).should("exist");
  });
});

const tid = (id: string) => `[data-testid=${id}]`;
const row = tid("tl-filter-row");
const chip = "[data-entry]";
/** The entries written out in the row, in order. */
const entries = (texts: string[]) =>
  cy.get(row).should(($r) => {
    expect([...$r[0].querySelectorAll(chip)].map((c) => c.textContent)).to.deep.equal(texts);
    expect($r.attr("data-active")).to.equal(String(texts.length));
  });
/** Close a popover, and wait for the focus it hands back to its button a moment after. */
const closeFrom = (button: string) => {
  cy.closePopover();
  cy.get(tid(button)).should("have.focus");
};
/**
 * Close the phone's sheet and wait for it to give the focus back to Filter: it does that just after
 * it has left the page, so a test that goes on at once can have the focus taken from it.
 */
const closeSheet = () => {
  cy.get("body").type("{esc}");
  cy.get(tid("tl-filter-sheet")).should("not.exist");
  cy.get(tid("tl-filter")).should("have.focus");
};
/** Open a filter, choose in it, and close it. */
const choose = (button: string, option: string) => {
  cy.get(tid(button)).click();
  cy.get(option).click();
  closeFrom(button);
};
const choosePlace = (title: string) =>
  cy.docByTitle(title).then((p) => choose("period-places", `${tid("period-place-option")}[data-id="${p.id}"]`));
const setPeriod = (from: string, to: string) => {
  cy.get(tid("period")).click();
  cy.get(tid("period-from")).type(from);
  cy.get(tid("period-to")).type(to);
  closeFrom("period");
};
/**
 * Remove an entry from the keyboard: the focus on its ✕, then a real Space (`cy.press` sends an
 * Enter without the character a button needs).
 */
const removeByKey = (selector: string) => {
  cy.get(selector).focus().should("have.focus");
  cy.press(Cypress.Keyboard.Keys.SPACE);
};

describe("Timeline filter row", () => {
  const open = () => {
    cy.openApp();
    cy.get("[data-testid=nav-timeline]").click();
    cy.get(subjects()).should("have.length.greaterThan", 1);
  };
  beforeEach(open);
  afterEach(() => cy.resetTimelineFilters());

  it("shows the filters' names only, with nothing active", () => {
    entries([]);
    cy.get(`${row} button`).then(($b) =>
      expect([...$b].map((b) => b.textContent)).to.deep.equal(["Period", "Places", "Kinds", "Dates", "Tags", "Display"]),
    );
    cy.get(search).should("be.visible");
    cy.get(tid("tl-filter-clear")).should("not.exist");
  });

  it("writes out every active filter with its own ✕, which takes off that one alone", () => {
    // Every Subject: the opening view leaves out those after about 100 CE (#680).
    cy.get(tid("tl-fit")).click();
    cy.get(subjects()).then(($all) => {
      setPeriod("1100", "1000");
      choosePlace("Bethlehem");
      choose("tl-kinds", "[data-value=place]");
      choose("tl-dates", "[data-value=born]");
      choose("tl-tags", "[data-value=prayer]");
      cy.showOnlyMatches("david");
      entries(["1100–1000 BCE", "Bethlehem", "Places hidden", "Born", "prayer", "Only matches for “david”"]);
      // The buttons keep their plain names.
      cy.get(tid("period")).should("have.text", "Period");
      cy.get(tid("period-clear")).click();
      entries(["Bethlehem", "Places hidden", "Born", "prayer", "Only matches for “david”"]);
      cy.get(tid("tl-active-title-remove")).click();
      entries(["Bethlehem", "Places hidden", "Born", "prayer"]);
      cy.get(tid("tl-active-kind-remove")).click();
      entries(["Bethlehem", "Born", "prayer"]);
      cy.get(tid("tl-active-date-remove")).click();
      cy.get(tid("period-place-remove")).click();
      entries(["prayer"]);
      cy.get(tid("period-tag-remove")).click();
      entries([]);
      // Back to the years the Period had left.
      cy.get(tid("tl-fit")).click();
      cy.get(subjects()).should("have.length", $all.length);
    });
  });

  it("clears every filter at once, the hidden Subjects included, and neither option of Display", () => {
    cy.docByTitle("Paul").then((paul) => {
      hideFromLane(paul.id);
      setPeriod("1100", "1000");
      choosePlace("Bethlehem");
      choose("tl-kinds", "[data-value=place]");
      choose("tl-dates", "[data-value=born]");
      choose("tl-tags", "[data-value=prayer]");
      cy.showOnlyMatches("david");
      cy.get(tid("tl-display")).click();
      cy.contains("label", "Only what's on screen").find(tid("tl-in-view")).should("be.checked").uncheck();
      cy.get(tid("tl-event-lines-toggle")).check();
      cy.closePopover();
      // Counted: the seven filters, not the two options.
      cy.get(row).should("have.attr", "data-active", "7");
      cy.get(tid("tl-filter-clear")).click();
      entries([]);
      cy.get(tid("tl-filter-clear")).should("not.exist");
      // It went with the focus: on the row's first button.
      cy.get(tid("period")).should("have.focus");
      // The view stays at the years of the Period cleared.
      cy.get(tid("tl-fit")).click();
      cy.get(laneOf(paul.id)).should("exist");
      cy.get(tid("tl-display")).click();
      cy.get(tid("tl-in-view")).should("not.be.checked");
      cy.get(tid("tl-event-lines-toggle")).should("be.checked");
    });
  });

  it("holds the hidden Subjects in one entry: its list shows one or all of them back, its ✕ all", () => {
    cy.docByTitle("Paul").then((paul) =>
      cy.docByTitle("Timothy").then((timothy) => {
        for (const d of [paul, timothy]) hideFromLane(d.id);
        entries(["2 hidden"]);
        cy.get(tid("tl-active-hidden-open")).click();
        cy.get(tid("tl-hidden-lane")).should("have.length", 2);
        // The one shown leaves the list: the focus goes to the next one's Show.
        cy.get(`${tid("tl-hidden-lane")}[data-id=${paul.id}] button`).click();
        cy.get(laneOf(paul.id)).should("exist");
        cy.get(`${tid("tl-hidden-lane")}[data-id=${timothy.id}] button`).should("have.focus");
        entries(["1 hidden"]);
        // The last one, and the entry with it.
        cy.focused().click();
        entries([]);
        cy.get("[data-slot=popover-content]").should("not.exist");
        cy.get(laneOf(timothy.id)).should("exist");
        cy.get(tid("tl-kinds")).should("have.focus");
        for (const d of [paul, timothy]) hideFromLane(d.id);
        cy.get(tid("tl-active-hidden-open")).click();
        cy.get(tid("tl-hidden-show-all")).click();
        entries([]);
        cy.get(tid("tl-kinds")).should("have.focus");
        for (const d of [paul, timothy]) hideFromLane(d.id);
        cy.get(tid("tl-active-hidden-remove")).should("have.attr", "aria-label", "Show all").click();
        entries([]);
        cy.get(laneOf(paul.id)).should("exist");
      }),
    );
  });

  it("moves the focus to the next entry as one is removed from the keyboard, else to its button", () => {
    choosePlace("Bethlehem");
    choosePlace("Jerusalem");
    choose("tl-dates", "[data-value=born]");
    removeByKey(`${tid("period-place")}:first ${tid("period-place-remove")}`);
    entries(["Jerusalem", "Born"]);
    cy.get(`${tid("period-place")} ${tid("period-place-remove")}`).should("have.focus");
    cy.press(Cypress.Keyboard.Keys.SPACE);
    cy.get(tid("tl-active-date-remove")).should("have.focus");
    cy.press(Cypress.Keyboard.Keys.SPACE);
    entries([]);
    cy.get(tid("tl-dates")).should("have.focus");
    choosePlace("Bethlehem");
    removeByKey(tid("period-place-remove"));
    cy.get(tid("period-places")).should("have.focus");
    setPeriod("1100", "1000");
    removeByKey(tid("period-clear"));
    cy.get(tid("period")).should("have.focus");
    choose("tl-kinds", "[data-value=place]");
    removeByKey(tid("tl-active-kind-remove"));
    cy.get(tid("tl-kinds")).should("have.focus");
    choose("tl-tags", "[data-value=prayer]");
    removeByKey(tid("period-tag-remove"));
    cy.get(tid("tl-tags")).should("have.focus");
    cy.showOnlyMatches("david");
    removeByKey(tid("tl-active-title-remove"));
    cy.get(search).should("have.focus");
  });

  it("shows each Character's reign on its row with the Places filter, nobody picked; a Date filter leaves it out", () => {
    // The kings of a Place, each known by one Date and a reign recorded as
    // an Event naming only him: added to the test's own Vault copy.
    cy.bridge("create_document", { docType: "place", title: "Cy Samaria", fields: {} });
    cy.bridge("create_document", { docType: "character", title: "Cy Omri", fields: { died: "c. 874 BCE" } });
    cy.bridge("create_document", { docType: "character", title: "Cy Ahab", fields: { died: "853 BCE" } });
    const reign = (title: string, king: string, start: string, end: string) =>
      cy.bridge("create_document", {
        docType: "event",
        title,
        fields: { start, end, place: "[[Cy Samaria]]", characters: [`[[${king}]]`] },
      });
    reign("Cy Reign of Omri", "Cy Omri", "885 BCE", "874 BCE");
    reign("Cy Reign of Ahab", "Cy Ahab", "874 BCE", "853 BCE");
    open();
    choosePlace("Cy Samaria");
    const kings = [
      ["Cy Omri", "Cy Reign of Omri"],
      ["Cy Ahab", "Cy Reign of Ahab"],
    ];
    for (const [king, title] of kings)
      cy.docByTitle(king).then((k) =>
        cy.docByTitle(title).then((r) => {
          // A bar over its years, beside the point of his death.
          cy.get(`${laneOf(k.id)} [data-testid=tl-mark][data-doc="${r.id}"] rect`).should("exist");
          cy.get(`${laneOf(k.id)} [data-own=true]`).should("exist");
          cy.get(`${eventsLane} [data-testid=tl-mark][data-doc="${r.id}"]`).should("not.exist");
        }),
      );
    cy.get(pickLane).should("not.exist");
    // The Dates filter on Died: the reigns' Dates are left out, and so are
    // the reigns on the rows.
    choose("tl-dates", "[data-value=died]");
    cy.docByTitle("Cy Omri").then((k) => {
      cy.get(`${laneOf(k.id)} [data-own=true]`).should("exist");
      cy.get(`${laneOf(k.id)} [data-testid=tl-mark]`).should("have.length", 1);
    });
  });

  it("counts the undated only while a Period is set", () => {
    cy.bridge("create_document", { docType: "character", title: "Jael", fields: {} });
    open();
    cy.get(tid("period-undated")).should("not.exist");
    choose("tl-kinds", "[data-value=place]");
    cy.get(tid("period-undated")).should("not.exist");
    setPeriod("1100", "1000");
    // Jael, and the demo Vault's Event with no Date (Jesus on the road to Emmaus).
    cy.get(tid("period-undated")).should("have.text", "2 undated not shown");
    // A hidden kind is not left out by the Period.
    choose("tl-kinds", "[data-value=character]");
    cy.get(tid("period-undated")).should("have.text", "1 undated not shown");
    choose("tl-kinds", "[data-value=event]");
    cy.get(tid("period-undated")).should("not.exist");
  });

  it("wraps many entries onto more lines, and cuts a long name with the whole of it in the tooltip", () => {
    const long = `Valley of ${"Jehoshaphat ".repeat(6)}`.trim();
    cy.bridge("create_document", { docType: "place", title: long, fields: {} });
    cy.viewport(1000, 800);
    open();
    choosePlace(long);
    choosePlace("Bethlehem");
    choosePlace("Jerusalem");
    choosePlace("Corinth");
    cy.contains(tid("period-place"), "Valley").find(`[title="${long}"]`).should(($n) => {
      expect($n[0].scrollWidth, "cut").to.be.greaterThan($n[0].clientWidth);
    });
    cy.get(row).should(($r) => {
      const tops = [...$r[0].querySelectorAll(chip)].map((c) => c.getBoundingClientRect().top);
      expect(Math.max(...tops), "more than one line").to.be.greaterThan($r[0].getBoundingClientRect().top + 30);
      expect($r[0].scrollWidth).to.be.lte($r[0].clientWidth);
    });
  });

  it("says so when there is nothing to choose from", () => {
    cy.query<{ id: string; type: string }[]>({ kind: "list", docType: null }).then((docs) => {
      for (const d of docs) cy.bridge("delete_document", { id: d.id });
    });
    cy.openApp();
    cy.get("[data-testid=nav-timeline]").click();
    cy.get(tid("tl-empty")).should("exist");
    for (const button of ["tl-dates", "tl-tags"]) {
      cy.get(tid(button)).click();
      cy.get(tid("tl-filter-no-choices")).should("contain", "Nothing to choose from yet");
      cy.closePopover();
    }
    // Nothing is drawn: no years to use, and a year entered moves nothing.
    cy.get(tid("period")).click();
    cy.get(tid("period-use-view")).should("be.disabled");
    cy.get(tid("period-from")).type("1100{enter}");
    cy.get(tid("tl-undo")).should("be.disabled");
  });

  it("offers Clear filters, and Show for hidden matches, when nothing matches", () => {
    cy.docByTitle("Zilpah").then((zilpah) => {
      hideFromLane(zilpah.id);
      choose("tl-kinds", "[data-value=event]");
      cy.showOnlyMatches("Zilpah");
      cy.get(tid("tl-empty")).should("contain", "1 matching Lane is hidden.");
      cy.get(tid("tl-empty-show-hidden")).click();
      entries(["Events hidden", "Only matches for “Zilpah”"]);
      choose("tl-kinds", "[data-value=character]");
      cy.get(tid("tl-empty")).should("contain", "No Lane matches the filters");
      cy.get(tid("tl-empty-clear")).click();
      entries([]);
      cy.get(tid("tl-empty")).should("not.exist");
    });
  });
});

describe("Timeline filter row on a phone", () => {
  const line = tid("tl-active-line");
  const open = () => {
    cy.viewport(390, 760);
    cy.openApp();
    cy.get("[data-sidebar=trigger]").first().click();
    cy.get("[data-testid=nav-timeline]").click();
    cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
    cy.get(subjects()).should("have.length.greaterThan", 1);
  };
  beforeEach(open);
  afterEach(() => cy.resetTimelineFilters());

  it("is a search button and a Filter button, and no line, with nothing active", () => {
    cy.get(`${row} button`).should("have.length", 2);
    cy.get(line).should("not.exist");
    cy.get(search).should("not.exist");
    cy.get(tid("tl-filter")).should("contain", "Filter");
  });

  it("opens the search over the row, and gives the focus back as it closes", () => {
    cy.docByTitle("David").then((david) => {
      cy.get(tid("tl-search-open")).click();
      cy.get(search).should("have.focus").type("david");
      cy.get(list).should("be.visible").then(($l) => {
        const r = $l[0].getBoundingClientRect();
        // Whole, over the Timeline, not cut by the row.
        const at = $l[0].ownerDocument.elementFromPoint(r.left + r.width / 2, r.bottom - 6);
        expect($l[0].contains(at), "the list's foot on top").to.equal(true);
        expect(r.right).to.be.lte(390);
      });
      // Escape is the list's, the box's text's, then the box's own.
      cy.get(search).type("{esc}");
      cy.get(list).should("not.exist");
      cy.get(search).type("{esc}").should("have.value", "");
      cy.get(search).type("{esc}");
      cy.get(search).should("not.exist");
      cy.get(tid("tl-search-open")).should("have.focus").click();
      cy.get(tid("tl-search-close")).click();
      cy.get(tid("tl-search-open")).should("have.focus").click();
      cy.get(search).type("david");
      cy.get(optionOf(david.id)).click();
      cy.get(pickSheet).should("have.attr", "data-lane", david.id).and("have.focus");
      cy.get(search).should("not.exist");
      // The box's Escape leaves the pick open.
      cy.get(tid("tl-search-open")).click();
      cy.get(search).type("{esc}");
      cy.get(pickSheet).should("exist");
    });
  });

  it("narrows by title from the search, the entry's ✕ giving the focus to the search button", () => {
    cy.get(tid("tl-search-open")).click();
    cy.get(search).type("david");
    cy.get(only).click();
    entries(["Only matches for “david”"]);
    cy.get(tid("tl-search-open")).should("have.focus");
    removeByKey(tid("tl-active-title-remove"));
    cy.get(line).should("not.exist");
    cy.get(tid("tl-search-open")).should("have.focus");
  });

  it("holds every filter and Display in the sheet, with Clear filters", () => {
    cy.docByTitle("Paul").then((paul) => {
      hideFromLane(paul.id, pickSheet);
      cy.get(tid("tl-filter")).click();
      cy.get(tid("tl-filter-sheet")).should("have.focus").within(() => {
        cy.get(tid("period-from")).type("1100");
        cy.get(tid("period-to")).type("1000");
        cy.get(tid("period-places-search")).type("Bethlehem");
        cy.get(tid("period-place-option")).first().click();
        cy.get(`${tid("tl-filter-kinds")} [data-value=place]`).click();
        cy.get(`${tid("tl-filter-dates")} [data-value=born]`).click();
        cy.get(`${tid("tl-filter-tags")} [data-value=prayer]`).click();
        cy.get(tid("tl-event-lines-toggle")).check();
        cy.get(tid("tl-in-view")).should("be.checked");
      });
      cy.get(tid("tl-hidden-show")).click();
      cy.get(tid("tl-filter-sheet")).should("have.focus");
      closeSheet();
      entries(["1100–1000 BCE", "Bethlehem", "Places hidden", "Born", "prayer"]);
      cy.get(tid("tl-filter")).click();
      cy.get(tid("tl-filter-clear")).click();
      cy.get(tid("tl-filter-clear")).should("not.exist");
      cy.get(tid("tl-filter-sheet")).should("have.focus");
      cy.get(tid("tl-event-lines-toggle")).should("be.checked");
      closeSheet();
      cy.get(line).should("not.exist");
    });
  });

  it("scrolls the entries sideways on one line, a removed one giving the focus to the next, else to Filter", () => {
    cy.get(tid("tl-filter")).click();
    for (const kind of ["event", "place", "concept", "journey"]) cy.get(`${tid("tl-filter-kinds")} [data-value=${kind}]`).click();
    closeSheet();
    entries(["Events hidden", "Places hidden", "Concepts hidden", "Journeys hidden"]);
    cy.get(line).should(($l) => {
      expect($l[0].scrollWidth).to.be.greaterThan($l[0].clientWidth);
      expect(new Set([...$l[0].querySelectorAll(chip)].map((c) => c.getBoundingClientRect().top)).size).to.equal(1);
    });
    removeByKey(`[data-entry="kind:event"] [data-remove]`);
    cy.get(`[data-entry="kind:place"] [data-remove]`).should("have.focus");
    removeByKey(`[data-entry="kind:journey"] [data-remove]`);
    cy.get(tid("tl-filter")).should("have.focus");
    entries(["Places hidden", "Concepts hidden"]);
  });
});

// The Map has the same row since #535 (spec #533); its own cases are in map-filters.cy.ts.
describe("The Map's row and the shared Period", () => {
  it("writes the Period and each Place out as entries on the Map's own row, shared with the Timeline", () => {
    cy.openApp();
    cy.get("[data-testid=nav-map]").click();
    cy.get(tid("period")).should("have.text", "Period");
    cy.get(tid("period-text")).should("not.exist");
    cy.get(tid("tl-filter-row")).should("not.exist");
    setPeriod("1100", "1000");
    cy.get(`${tid("map-filter-row")} ${tid("period-text")}`).should("have.text", "1100–1000 BCE");
    choosePlace("Bethlehem");
    cy.get(`${tid("map-filter-row")} ${tid("period-place")}`).should("have.text", "Bethlehem");
    cy.get(tid("period-clear")).click();
    cy.get(tid("period-text")).should("not.exist");
    // The same Places on the Timeline.
    cy.get("[data-testid=nav-timeline]").click();
    entries(["Bethlehem"]);
  });

  it("shows a Tag set on either view on both: one Tag filter (spec #533)", () => {
    cy.openApp();
    cy.get("[data-testid=nav-map]").click();
    choose("map-tags", `${tid("tl-filter-tags")} [data-value=prayer]`);
    cy.get(`${tid("map-filter-row")} ${tid("period-tag")}`).should("have.text", "prayer");
    cy.get("[data-testid=nav-timeline]").click();
    entries(["prayer"]);
    // Set on the Timeline, a second one shows on the Map too, each with its ✕.
    cy.get(tid("tl-tags")).click();
    cy.get(`${tid("tl-filter-tags")} [data-value]`).not("[data-value=prayer]").first().invoke("attr", "data-value").as("other", { type: "static" });
    cy.get<string>("@other").then((other) => {
      cy.get(`${tid("tl-filter-tags")} [data-value="${other}"]`).click();
      closeFrom("tl-tags");
      entries(["prayer", other]);
      cy.get("[data-testid=nav-map]").click();
      cy.get(`${tid("map-filter-row")} ${tid("period-tag")}`).should(($t) =>
        expect([...$t].map((e) => e.textContent)).to.deep.equal(["prayer", other]),
      );
      // Taken off on the Map, gone from the Timeline.
      cy.get(`${tid("period-tag")}[data-id=prayer] ${tid("period-tag-remove")}`).click();
      cy.get("[data-testid=nav-timeline]").click();
      entries([other]);
    });
    cy.get(tid("tl-filter-clear")).click();
    entries([]);
  });
});

/** The view a Period moves to: a twentieth of it on each side. 1100–1000 BCE is -1099 to -999. */
const V1100 = { from: -1104, to: -994, span: 110 };

describe("The Timeline's view and the Period", () => {
  const strip = tid("tl-strip");
  const toTimeline = () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.get(plot).should("exist");
  };
  const open = () => {
    cy.openApp();
    toTimeline();
    cy.get(subjects()).should("have.length.greaterThan", 1);
  };
  afterEach(() => cy.resetTimelineFilters());

  const shows = (v: { from: number; to: number }) =>
    cy.get(plot).should(($p) => {
      expect(view($p).from, "from").to.equal(v.from);
      expect(view($p).to, "to").to.equal(v.to);
    });
  /** The years on screen now, given to `then`. */
  const now = (then: (v: ReturnType<typeof view>) => void) => cy.get(plot).then(($p) => then(view($p)));
  /** The ends of the Overview strip, in years. */
  const ends = (then: (from: number, to: number) => void) =>
    cy.get(strip).then(($s) => then(Number($s.attr("data-from")), Number($s.attr("data-to"))));
  const backOnce = (v: { from: number; to: number }) => {
    cy.get(tid("tl-undo")).click();
    shows(v);
    cy.get(tid("tl-undo")).should("be.disabled");
  };
  /** Set the Period on the Map, which moves nothing by itself. */
  const setOnMap = (from: string, to: string) => {
    cy.get("[data-testid=nav-map]").click();
    cy.get(tid("map-filter-row")).should("exist");
    cy.get(tid("period")).click();
    if (from) cy.get(tid("period-from")).clear().type(from);
    if (to) cy.get(tid("period-to")).clear().type(to);
    closeFrom("period");
  };

  it("moves once a year is entered, not at each key: Enter, the field left, its era, the popover closed", () => {
    open();
    now((all) => {
      ends((first, last) => {
        cy.get(tid("period")).click();
        cy.get(tid("period-from")).type("1100");
        // The Period filters at each key; the view waits.
        cy.get(tid("period-text")).should("have.text", "1100 BCE –");
        shows(all);
        // An open end: the strip's.
        cy.get(tid("period-from")).type("{enter}");
        cy.get(plot).should(($p) => {
          expect(view($p).to).to.equal(last);
          expect(view($p).from).to.be.within(-1099 - 0.05 * (last + 1099) - 1, -1099 - 0.05 * (last + 1099) + 1);
        });
        now((half) => {
          cy.get(tid("period-to")).type("1000");
          cy.get(tid("period-text")).should("have.text", "1100–1000 BCE");
          shows(half);
          // The focus left the year and its era.
          cy.get(tid("period-from")).focus();
          shows(V1100);
          // The other era, entered as it is pressed.
          cy.get(tid("period-to-era")).click();
          cy.get(tid("period-text")).should("have.text", "1100 BCE – 1000 CE");
          shows({ from: -1204, to: 1105 });
          cy.get(tid("period-to-era")).click();
          shows(V1100);
          cy.get(tid("period-from")).clear();
          cy.get(tid("period-text")).should("have.text", "– 1000 BCE");
          shows(V1100);
          closeFrom("period");
          cy.get(plot).should(($p) => expect(view($p).from).to.equal(first));
        });
      });
      // One visit to the years is one step.
      backOnce(all);
    });
  });

  it("goes back in one step a visit, and does not move when a popover closes untouched", () => {
    open();
    now((all) => {
      setPeriod("1100", "1000");
      shows(V1100);
      cy.get(tid("period")).click();
      cy.get(tid("period-from")).clear().type("1200");
      closeFrom("period");
      shows({ from: -1209, to: -989 });
      cy.get(tid("tl-undo")).click();
      shows(V1100);
      cy.get(tid("period")).click();
      closeFrom("period");
      shows(V1100);
      backOnce(all);
      entries(["1200–1000 BCE"]);
    });
  });

  it("stops at the drawing limits, the Period as typed", () => {
    open();
    setPeriod("6000", "4000");
    entries(["6000–4000 BCE"]);
    shows({ from: -4999, to: -3949 });
  });

  it("keeps the Period as the view moves and zooms, and the view as the Period is cleared", () => {
    open();
    setPeriod("1100", "1000");
    shows(V1100);
    cy.get(tid("tl-zoom-out")).click();
    cy.get(tid("timeline")).focus().type("{rightarrow}{rightarrow}");
    cy.get(plot).should(($p) => expect(view($p).from).not.to.equal(V1100.from));
    entries(["1100–1000 BCE"]);
    now((v) => {
      cy.get(tid("period-clear")).click();
      entries([]);
      shows(v);
      setPeriod("1100", "1000");
      shows(V1100);
      cy.get(tid("tl-filter-clear")).click();
      entries([]);
      shows(V1100);
    });
  });

  it("goes to a Period set on the Map as it next opens, once, and not while it is open", () => {
    open();
    now((all) => {
      setOnMap("1100", "1000");
      toTimeline();
      shows(V1100);
      backOnce(all);
      // Beside the Map, its slider moves the Period and not the view.
      cy.runCommand("Open in other Pane");
      cy.get("[data-testid=panes]").should("have.attr", "data-count", "2");
      cy.get("[data-testid=nav-map]").click();
      cy.get(plot).should("have.length", 1);
      now((v) => {
        // The slider shows once the Map's Period is opened.
        cy.get(`${tid("map-filter-row")} ${tid("period")}`).click();
        cy.closePopover();
        cy.get(tid("period-slider-middle")).focus().type("{shift}{rightarrow}");
        cy.get(tid("tl-active-period")).should("contain", "1090–990 BCE");
        shows(v);
      });
    });
  });

  it("goes where Open in Timeline asks, not to a Period set on the Map", () => {
    cy.openApp();
    setOnMap("1100", "1000");
    cy.openDoc("Paul");
    cy.get("[data-testid=tl-open-full]").click();
    cy.get(pickLane).should("exist");
    cy.get(plot).should(($p) => expect(view($p).to).to.be.greaterThan(50));
    now((v) => {
      expect(v.from).to.be.greaterThan(-200);
      cy.get("[data-testid=nav-map]").click();
      cy.get(tid("map-filter-row")).should("exist");
      // The Period counts as shown: it does not come back for it later.
      toTimeline();
      cy.get(pickLane).should("exist");
      cy.get(tid("tl-undo")).should("be.disabled");
    });
  });

  it("sets the Period to the years on screen without moving, the Map showing the same", () => {
    open();
    cy.get(tid("tl-zoom-in")).click().click();
    now((v) => {
      cy.get(tid("tl-range")).invoke("text").then((range) => {
        const [from, to] = range.split(" · ")[0].split(" – ");
        cy.get(tid("period")).click();
        cy.get(tid("period-use-view")).should("have.text", "Use the years on screen").click();
        cy.get(tid("period-use-view")).should("have.focus");
        cy.get(tid("period-from")).should("have.value", from.split(" ")[0]);
        cy.get(tid("period-to")).should("have.value", to.split(" ")[0]);
        cy.get(tid("period-from-era")).should("have.text", from.split(" ")[1]);
        cy.get(tid("period-to-era")).should("have.text", to.split(" ")[1]);
        closeFrom("period");
        shows(v);
        cy.get(tid("period-text")).invoke("text").then((text) => {
          cy.get("[data-testid=nav-map]").click();
          cy.get(tid("period-text")).should("have.text", text);
          cy.get(tid("period")).click();
          closeFrom("period");
          cy.get(tid("period-slider-from")).should("have.attr", "data-year", String(astronomical(from)));
          cy.get(tid("period-slider-to")).should("have.attr", "data-year", String(astronomical(to)));
          // Already shown: coming back is no move.
          toTimeline();
          cy.get(subjects()).should("exist");
          cy.get(tid("tl-undo")).should("be.disabled");
        });
      });
    });
  });

  it("takes the years on screen, not a year still being typed, at a press of the mouse", () => {
    open();
    cy.get(tid("tl-zoom-in")).click().click();
    now((v) => {
      cy.get(tid("period")).click();
      cy.get(tid("period-from")).type("1100");
      cy.get(tid("period-use-view")).then(($b) => realClick($b[0]));
      cy.get(tid("period-use-view")).should("have.focus");
      cy.get(tid("period-from")).should("have.value", String(Math.round(1 - v.from)));
      shows(v);
      // Closing does not report the year that was dropped.
      closeFrom("period");
      shows(v);
    });
  });

  it("greys out the strip outside the Period only, under the window and blind to the pointer", () => {
    open();
    const outside = tid("tl-strip-outside");
    cy.get(outside).should("not.exist");
    setPeriod("1100", "1000");
    cy.get(outside).should("have.length", 2).then(($o) => {
      const s = $o[0].closest("svg")!.getBoundingClientRect();
      const [a, b] = [...$o].map((o) => o.getBoundingClientRect());
      const from = Number($o[0].closest("svg")!.getAttribute("data-from"));
      const to = Number($o[0].closest("svg")!.getAttribute("data-to"));
      const at = (y: number) => s.left + ((y - from) / (to - from)) * s.width;
      expect(a.left).to.be.closeTo(s.left, 0.5);
      expect(a.right, "1100 BCE").to.be.closeTo(at(-1099), 1);
      expect(b.left, "the end of 1000 BCE").to.be.closeTo(at(-998), 1);
      expect(b.right).to.be.closeTo(s.right, 0.5);
      for (const o of $o) expect(getComputedStyle(o).pointerEvents).to.equal("none");
      const window = $o[0].ownerDocument.querySelector(tid("tl-strip-window"))!;
      expect($o[1].compareDocumentPosition(window) & Node.DOCUMENT_POSITION_FOLLOWING).to.be.greaterThan(0);
    });
    // An open end leaves its side as it is.
    cy.get(tid("period")).click();
    cy.get(tid("period-to")).clear();
    cy.get(outside).should("have.length", 1);
    closeFrom("period");
    cy.get(tid("period-clear")).click();
    cy.get(outside).should("not.exist");
  });

  it("packs the rows again for a Period, and moves none while panning with one set", () => {
    open();
    choose("tl-display", tid("tl-in-view"));
    const rows = () =>
      cy.get(tid("tl-row")).then(($r) => [...$r].map((r) => r.getAttribute("data-subjects")).sort());
    // One end only leaves many Subjects, more to a row as the years get wider.
    setPeriod("1500", "1");
    entries(["1500–1 BCE"]);
    cy.get(plot).should(($p) => expect(view($p).from).to.equal(-1574));
    rows().then((close) => {
      cy.get(tid("timeline")).focus().type("{rightarrow}{rightarrow}{leftarrow}{rightarrow}");
      cy.get(plot).should(($p) => expect(view($p).from).to.be.greaterThan(-1500));
      rows().should("deep.equal", close);
      cy.get(tid("tl-fit")).click();
      rows().should("not.deep.equal", close);
    });
  });

  it("does the same from the sheet on a phone, a visit to it one step back", () => {
    cy.viewport(390, 760);
    cy.openApp();
    cy.get("[data-sidebar=trigger]").first().click();
    cy.get("[data-testid=nav-timeline]").click();
    cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
    cy.get(subjects()).should("have.length.greaterThan", 1);
    now((all) => {
      cy.get(tid("tl-filter")).click();
      cy.get(tid("period-from")).type("1100");
      cy.get(tid("period-to")).type("1000");
      cy.get(tid("period-text")).should("have.text", "1100–1000 BCE");
      closeSheet();
      shows(V1100);
      cy.get(tid("tl-undo")).click();
      shows(all);
      cy.get(tid("tl-filter")).click();
      cy.get(tid("period-use-view")).click();
      cy.get(tid("period-from")).should("have.value", String(1 - all.from));
      closeSheet();
      shows(all);
      cy.get(tid("tl-undo")).should("be.disabled");
      // A tap with a year still being typed takes the years on screen too.
      cy.get(tid("tl-filter")).click();
      cy.get(tid("period-from")).clear().type("1100");
      cy.get(tid("period-use-view")).scrollIntoView().then(($b) => realTap($b[0]));
      cy.get(tid("period-use-view")).should("have.focus");
      cy.get(tid("period-from")).should("have.value", String(Math.round(1 - all.from)));
      shows(all);
      closeSheet();
      shows(all);
    });
  });
});
