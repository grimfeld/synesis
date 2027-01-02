// A Date that is a range on the Timeline (ADR 0036, spec #657): a hatched bar
// over its years in the rows, never thinner than its hatching needs, in both
// themes; a single Date, approximate or not, looks as it always did. An
// Event dated by a range shows it as typed on its card. "Alive then" lists a
// Character a range leaves unsure as "perhaps", with the lowest and highest
// ages the ranges allow (#659), in both languages. A Span whose start or end
// is a range (spec #658) shows its sure years solid and its unsure years
// hatched, the whole bar hatched when no year is sure; its name on the small
// timeline sits on its solid years, and an Event's band, picked or as its
// Event line, is drawn in the same parts.
import { eventCard, eventsLane, laneOf, ownMark, pickByName, pickLane } from "../support/timeline";

/** A colour as the page paints it, in 0–255 sRGB, whatever CSS wrote it in. */
function rgbOf(color: string): [number, number, number] {
  const c = document.createElement("canvas").getContext("2d")!;
  c.fillStyle = color;
  c.fillRect(0, 0, 1, 1);
  const [r, g, b] = c.getImageData(0, 0, 1, 1).data;
  return [r, g, b];
}

/** WCAG contrast ratio of two colours. */
function contrast(a: string, b: string): number {
  const lum = (c: string) => {
    const [r, g, b] = rgbOf(c).map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Its hatched bar, and the stripes of the pattern filling it. */
const hatchOf = ($mark: JQuery<HTMLElement>) => {
  const bar = $mark.find("rect").not("[data-testid=tl-focus-ring]").not("pattern rect")[0];
  const id = /url\(["']?#([^"')]+)/.exec(bar.getAttribute("fill") ?? "")?.[1];
  const stripe = $mark.find(`pattern[id="${id}"] line`)[0];
  return { bar, stripe };
};

for (const theme of ["light", "dark"] as const) {
  describe(`A Date that is a range on the Timeline rows (${theme})`, () => {
    beforeEach(() => {
      cy.bridge("set_device_appearance", { mode: theme, textScale: 1 });
      // The other kinds folded, so the Concepts' rows are in sight.
      cy.bridge("set_timeline_folded_sections", { kinds: ["character", "place", "journey"] });
      cy.bridge("create_document", { docType: "concept", title: "Cy Coin", fields: { start: "180–100 BCE" } });
      cy.bridge("create_document", { docType: "concept", title: "Cy Ring", fields: { start: "30–29 BCE" } });
      cy.bridge("create_document", { docType: "concept", title: "Cy Seal", fields: { start: "c. 650 BCE" } });
      cy.bridge("create_document", { docType: "concept", title: "Cy Jar", fields: { start: "1200? BCE" } });
      cy.openApp();
      cy.get("[data-testid=nav-timeline]").click();
    });
    // Device settings, as in the app they would outlive a test.
    afterEach(() => {
      cy.bridge("set_timeline_folded_sections", { kinds: [] });
      cy.bridge("set_device_appearance", { mode: "system", textScale: 1 });
    });

    it("draws a range hatched over its years, readable on the theme's background", () => {
      cy.get("html").should(theme === "dark" ? "have.class" : "not.have.class", "dark");
      cy.docByTitle("Cy Coin").then(({ id }) => {
        cy.get(ownMark(id))
          .should("have.attr", "data-range", "true")
          .then(($m) => {
            const { bar, stripe } = hatchOf($m);
            expect(stripe, "a hatching pattern fills the bar").to.exist;
            expect(bar.getBoundingClientRect().width, "a bar, not a point").to.be.greaterThan(10);
            expect($m.find("circle"), "no point").to.have.length(0);
            const bg = getComputedStyle(document.body).backgroundColor;
            const ink = getComputedStyle(stripe).stroke;
            expect(contrast(ink, bg), "stripes against the background").to.be.at.least(3);
          });
        // Pointing at it shows the Date as typed.
        cy.get(ownMark(id)).find("title").should("contain.text", "180–100 BCE");
      });
    });

    it("keeps a short range wide enough for its hatching to show", () => {
      cy.docByTitle("Cy Ring").then(({ id }) => {
        cy.get(ownMark(id)).then(($m) => {
          const { bar, stripe } = hatchOf($m);
          expect(stripe).to.exist;
          // Two years of the whole Vault's span would be a sliver.
          expect(bar.getBoundingClientRect().width, "its minimum width").to.be.at.least(9.5);
        });
      });
    });

    it("draws approximate and guessed single Dates as points, as before", () => {
      cy.docByTitle("Cy Seal").then(({ id }) => {
        cy.get(ownMark(id)).should("not.have.attr", "data-range");
        cy.get(ownMark(id)).should("have.attr", "data-certainty", "approximate");
        cy.get(ownMark(id)).find("circle").should("have.attr", "stroke-dasharray", "2 2");
        cy.get(`${laneOf(id)} pattern`).should("not.exist");
      });
      cy.docByTitle("Cy Jar").then(({ id }) => {
        cy.get(ownMark(id)).should("not.have.attr", "data-range");
        cy.get(ownMark(id)).should("have.attr", "data-certainty", "guess");
        cy.get(ownMark(id)).find("circle").should("have.attr", "fill", "var(--background)");
      });
    });

    it("draws a range the same way on the small timeline of its page", () => {
      cy.openDoc("Cy Coin", { exact: true });
      cy.get("[data-testid=hub-minitimeline] [data-testid=mini-mark][data-range=true]").then(($m) => {
        const { bar, stripe } = hatchOf($m);
        expect(stripe, "a hatching pattern fills the bar").to.exist;
        expect(bar.getBoundingClientRect().width).to.be.at.least(9.5);
        expect($m.find("title").text()).to.contain("180–100 BCE");
      });
    });

    it("draws a range on the Overview strip hatched", () => {
      cy.get("[data-testid=tl-strip-range]").should("have.length.at.least", 1).first().should(($r) => {
        expect($r.attr("fill")).to.match(/^url\(#/);
        expect($r[0].getBoundingClientRect().width).to.be.at.least(5.5);
      });
    });
  });
}

/** A Span's bar parts (`BarParts`), left to right: each hatched or not, and its box. */
const partsOf = ($mark: JQuery<HTMLElement>) =>
  $mark
    .find("[data-testid=bar-part]")
    .toArray()
    .map((r) => ({ hatched: r.getAttribute("data-hatched") === "true", box: r.getBoundingClientRect() }))
    .sort((a, b) => a.box.left - b.box.left);

for (const theme of ["light", "dark"] as const) {
  describe(`A Span whose start or end is a range on the Timeline (${theme})`, () => {
    beforeEach(() => {
      cy.bridge("set_device_appearance", { mode: theme, textScale: 1 });
      cy.bridge("set_timeline_folded_sections", { kinds: ["character", "place", "journey"] });
      // Its start unsure, its end sure: hatched, then solid.
      cy.bridge("create_document", {
        docType: "concept",
        title: "Cy Reign",
        fields: { start: "1640–1610 BCE", end: "1160 BCE" },
      });
      // The ranges overlap: no year is sure.
      cy.bridge("create_document", {
        docType: "concept",
        title: "Cy Dynasty",
        fields: { start: "3900–3800 BCE", end: "3850–3700 BCE" },
      });
      // Its start approximate and sure, its end a range: solid, faded at its start, then hatched.
      cy.bridge("create_document", {
        docType: "concept",
        title: "Cy Rule",
        fields: { start: "c. 2900 BCE", end: "2400–2380 BCE" },
      });
      // No range: as ever, the approximate end faded.
      cy.bridge("create_document", {
        docType: "concept",
        title: "Cy Era",
        fields: { start: "2500 BCE", end: "c. 2100 BCE" },
      });
      cy.openApp();
      cy.get("[data-testid=nav-timeline]").click();
    });
    afterEach(() => {
      cy.bridge("set_timeline_folded_sections", { kinds: [] });
      cy.bridge("set_device_appearance", { mode: "system", textScale: 1 });
    });

    it("draws the start's range hatched and the sure years solid after it", () => {
      cy.get("html").should(theme === "dark" ? "have.class" : "not.have.class", "dark");
      cy.docByTitle("Cy Reign").then(({ id }) => {
        cy.get(ownMark(id)).should(($m) => {
          const parts = partsOf($m);
          expect(parts.map((p) => p.hatched)).to.deep.equal([true, false]);
          const [unsure, sure] = parts;
          expect(unsure.box.width, "the hatching's minimum width").to.be.at.least(9.5);
          expect(sure.box.left).to.be.closeTo(unsure.box.right, 0.5);
          expect(sure.box.width, "the sure years, longer than the range").to.be.greaterThan(unsure.box.width);
          const hatch = $m.find(`[data-testid=bar-part][data-hatched=true]`)[0];
          const id2 = /url\(["']?#([^"')]+)/.exec(hatch.getAttribute("fill") ?? "")?.[1];
          const stripe = $m.find(`pattern[id="${id2}"] line`)[0];
          expect(stripe, "a hatching pattern fills the range").to.exist;
          const bg = getComputedStyle(document.body).backgroundColor;
          expect(contrast(getComputedStyle(stripe).stroke, bg), "stripes against the background").to.be.at.least(3);
          expect($m.find("title").text()).to.contain("1640–1610 BCE – 1160 BCE");
        });
      });
    });

    it("hatches the whole bar when no year is sure", () => {
      cy.docByTitle("Cy Dynasty").then(({ id }) => {
        cy.get(ownMark(id)).should(($m) => {
          const parts = partsOf($m);
          expect(parts.map((p) => p.hatched)).to.deep.equal([true]);
          expect(parts[0].box.width).to.be.at.least(9.5);
        });
      });
    });

    it("draws a Span with no range end as before, faded at its approximate end", () => {
      cy.docByTitle("Cy Era").then(({ id }) => {
        cy.get(ownMark(id)).should("have.attr", "data-to-certainty", "approximate");
        cy.get(ownMark(id)).find("[data-testid=bar-part]").should("not.exist");
        cy.get(ownMark(id)).find("linearGradient").should("exist");
        cy.get(`${laneOf(id)} pattern`).should("not.exist");
      });
    });

    it("draws it the same way on its Lane and on the small timeline of its page", () => {
      cy.docByTitle("Cy Reign").then(({ id }) => {
        pickByName(id);
        cy.get(`${pickLane} [data-testid=tl-pick-mark][data-doc=${id}]`).should(($m) => {
          expect(partsOf($m).map((p) => p.hatched)).to.deep.equal([true, false]);
        });
      });
      cy.openDoc("Cy Reign", { exact: true });
      cy.get("[data-testid=hub-minitimeline] [data-testid=mini-mark]").should(($m) => {
        const parts = partsOf($m);
        expect(parts.map((p) => p.hatched)).to.deep.equal([true, false]);
        expect(parts[0].box.width).to.be.at.least(9.5);
      });
    });

    it("writes a Span's name on the small timeline on its solid years, never over its hatching", () => {
      /** Its label: on no hatched part, in the ink `ink`. */
      const labelOn = ($m: JQuery<HTMLElement>, ink: string) => {
        const label = $m.find("[data-testid=mini-label]")[0];
        expect(label, "its name").to.exist;
        const box = label.getBoundingClientRect();
        for (const { box: h } of partsOf($m).filter((p) => p.hatched))
          expect(box.right <= h.left + 0.5 || box.left >= h.right - 0.5, "the name clear of the hatching").to.equal(true);
        expect(label.getAttribute("class")).to.contain(ink);
      };
      cy.openDoc("Cy Reign", { exact: true });
      // After a hatched start, on the solid part, which does not fade: light ink.
      cy.get("[data-testid=hub-minitimeline] [data-testid=mini-mark]").should(($m) => {
        expect(partsOf($m).map((p) => p.hatched)).to.deep.equal([true, false]);
        labelOn($m, "fill-background");
      });
      cy.openDoc("Cy Rule", { exact: true });
      // On a solid start that fades, before a hatched end: dark ink.
      cy.get("[data-testid=hub-minitimeline] [data-testid=mini-mark]").should(($m) => {
        expect(partsOf($m).map((p) => p.hatched)).to.deep.equal([false, true]);
        labelOn($m, "fill-foreground");
      });
    });
  });
}

/** What a shape's `url(#…)` fill names: a pattern, a gradient. */
const fillOf = (el: Element) => {
  const id = /url\(["']?#([^"')]+)/.exec(el.getAttribute("fill") ?? "")?.[1] ?? "";
  return el.ownerDocument.getElementById(id)?.tagName.toLowerCase();
};

describe("An Event whose Span has a range end", () => {
  /** An Event of that name and Dates, on an open Timeline. */
  const eventOn = (title: string, fields: Record<string, string>) => {
    cy.bridge("create_document", { docType: "event", title, fields });
    cy.openApp();
    cy.get("[data-testid=nav-timeline]").click();
    return cy.docByTitle(title);
  };

  it("draws its band in its bar's parts when picked", () => {
    eventOn("Cy Sojourn", { start: "1640–1610 BCE", end: "1160 BCE" }).then(({ id }) => {
      cy.get(`${eventsLane} [data-testid=tl-mark][data-doc=${id}]`).click({ force: true });
      cy.get(eventCard).should("have.attr", "data-event", id);
      cy.get(`[data-testid=tl-pick-moment][data-doc=${id}]`).should(($g) => {
        expect($g.length).to.be.at.least(1);
        $g.each((_, g) => {
          expect(g.tagName.toLowerCase(), "the parts in one group").to.equal("g");
          expect(g.getAttribute("class")).to.contain("pointer-events-none");
          expect(partsOf(Cypress.$(g)).map((p) => p.hatched)).to.deep.equal([true, false]);
        });
      });
    });
  });

  it("draws its Event line's band in its bar's parts", () => {
    eventOn("Cy Sojourn", { start: "1640–1610 BCE", end: "1160 BCE" }).then(({ id }) => {
      cy.get("[data-testid=tl-display]").click();
      cy.get("[data-testid=tl-event-lines-toggle]").check();
      cy.get(`[data-testid=tl-event-line][data-doc=${id}]`).should(($l) => {
        expect(partsOf($l).map((p) => p.hatched)).to.deep.equal([true, false]);
      });
      cy.get("[data-testid=tl-event-lines-toggle]").uncheck();
    });
  });

  it("still fades its solid years at an approximate end, and not its hatching", () => {
    eventOn("Cy Sojourn", { start: "1640–1610 BCE", end: "c. 1160 BCE" }).then(({ id }) => {
      cy.get(`${eventsLane} [data-testid=tl-mark][data-doc=${id}]`).should(($m) => {
        const solid = $m.find("[data-testid=bar-part][data-hatched=false]")[0];
        const hatched = $m.find("[data-testid=bar-part][data-hatched=true]")[0];
        expect(fillOf(solid), "the sure years fade").to.equal("lineargradient");
        expect(fillOf(hatched), "the range is hatched").to.equal("pattern");
      });
    });
  });
});

describe("An Event dated by a range", () => {
  beforeEach(() => {
    cy.bridge("create_document", {
      docType: "event",
      title: "Cy Temple rebuilt",
      // Years no other Event of the demo Vault is near, so it is no Cluster.
      fields: { start: "c. 3020–2990 BCE" },
    });
    cy.openApp();
    cy.get("[data-testid=nav-timeline]").click();
  });

  it("is hatched on the Events Lane, and its card shows the Date as typed", () => {
    cy.docByTitle("Cy Temple rebuilt").then(({ id }) => {
      const mark = `${eventsLane} [data-testid=tl-mark][data-doc=${id}]`;
      cy.get(mark).should("have.attr", "data-range", "true").click();
      cy.get(eventCard).should("have.attr", "data-event", id);
      cy.get(`${eventCard} [data-testid=tl-event-date]`).should("have.text", "c. 3020–2990 BCE");
      // Its moment is a band over its years, not a line, hatched like its mark.
      cy.get(`[data-testid=tl-pick-moment][data-doc=${id}]`).should(($b) => {
        expect(Number($b.attr("width"))).to.be.greaterThan(2);
        expect($b.attr("data-range")).to.equal("true");
        const fillId = /url\(["']?#([^"')]+)/.exec($b.attr("fill") ?? "")?.[1] ?? "";
        const pattern = $b[0].ownerDocument.getElementById(fillId);
        expect(pattern?.tagName.toLowerCase(), "a hatching pattern fills the band").to.equal("pattern");
      });
    });
  });
});

/** The card's "Alive then" entry for the Character `id`. */
const aliveItem = (id: string) => `${eventCard} [data-testid=tl-event-alive-item][data-doc=${id}]`;

for (const [lang, words] of [
  ["en", { unsure: "(perhaps, up to 20)", sure: "(10 to 40)", at30: "(about 30)", at50: "(about 50)", dead: "(perhaps, about 75)" }],
  [
    "fr",
    {
      unsure: "(peut-être, jusqu’à 20 ans)",
      sure: "(10 à 40 ans)",
      at30: "(environ 30 ans)",
      at50: "(environ 50 ans)",
      dead: "(peut-être, environ 75 ans)",
    },
  ],
] as const) {
  describe(`"Alive then" with Dates that are ranges (${lang})`, () => {
    beforeEach(() => {
      cy.bridge("set_language", { lang });
      // Centuries before any other Date of the demo Vault, so nobody else is alive then.
      cy.bridge("create_document", { docType: "character", title: "Cy Baruch", fields: { born: "3640–3610 BCE", died: "3560 BCE" } });
      cy.bridge("create_document", { docType: "character", title: "Cy Neriah", fields: { born: "3650 BCE", died: "3590–3570 BCE" } });
    });
    afterEach(() => cy.bridge("set_language", { lang: "en" }));

    /** One Event at `start`, alone on its Lane so it is no Cluster, picked. */
    const pickEventAt = (start: string) => {
      cy.bridge("create_document", { docType: "event", title: "Cy Scroll", fields: { start } });
      cy.openApp();
      cy.get("[data-testid=nav-timeline]").click();
      cy.docByTitle("Cy Scroll").then(({ id }) => {
        cy.get(`${eventsLane} [data-testid=tl-mark][data-doc=${id}]`).click({ force: true });
        cy.get(eventCard).should("have.attr", "data-event", id);
      });
    };
    const both = (fn: (baruch: string, neriah: string) => void) =>
      cy.docByTitle("Cy Baruch").then((b) => cy.docByTitle("Cy Neriah").then((n) => fn(b.id, n.id)));

    it("marks someone perhaps not yet born as perhaps, up to the oldest they could be", () => {
      pickEventAt("3620 BCE");
      both((baruch, neriah) => {
        cy.get(aliveItem(baruch)).should("have.attr", "data-perhaps", "true").and("contain.text", words.unsure);
        // Nobody's range touches Neriah here: listed as before.
        cy.get(aliveItem(neriah)).should("not.have.attr", "data-perhaps");
        cy.get(aliveItem(neriah)).should("contain.text", words.at30);
      });
    });

    it("gives someone surely born by then the lowest and highest ages, without perhaps", () => {
      pickEventAt("3600 BCE");
      both((baruch, neriah) => {
        cy.get(aliveItem(baruch)).should("not.have.attr", "data-perhaps");
        cy.get(aliveItem(baruch)).should("contain.text", words.sure);
        cy.get(aliveItem(neriah)).should("contain.text", words.at50);
      });
    });

    it("marks someone who died some time in a range holding the moment as perhaps", () => {
      pickEventAt("3575 BCE");
      both((_, neriah) => {
        cy.get(aliveItem(neriah)).should("have.attr", "data-perhaps", "true").and("contain.text", words.dead);
      });
    });
  });
}
