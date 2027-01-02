// The years the Timeline opens on (#680, PLAN §16): from the earliest Date to
// about 100 CE, whatever the kinds of Subject; Fit all shows every Date, and
// Undo zoom or move comes back to the opening view, not to Fit all. The demo
// Vault's Vulgate (382–405 CE) is dated after it.
import { plot, subjects, view } from "../support/timeline";

const strip = "[data-testid=tl-strip]";
const tid = (id: string) => `[data-testid=${id}]`;

/** The ends of the Overview strip, the Vault extent, in years. */
const ends = (then: (from: number, to: number) => void) =>
  cy.get(strip).then(($s) => then(Number($s.attr("data-from")), Number($s.attr("data-to"))));

const shows = (v: { from: number; to: number }) =>
  cy.get(plot).should(($p) => {
    expect(view($p).from, "from").to.equal(v.from);
    expect(view($p).to, "to").to.equal(v.to);
  });

describe("Timeline: the years it opens on", () => {
  beforeEach(() => {
    cy.openApp();
    cy.get("[data-testid=nav-timeline]").click();
    cy.get(subjects()).should("have.length.greaterThan", 1);
  });

  it("opens from the earliest Date to about 100 CE; Fit all shows every Date", () => {
    ends((first, last) => {
      expect(last, "the Vulgate widens the extent").to.be.greaterThan(405);
      cy.get(plot).should(($p) => {
        const v = view($p);
        // Padded as the extent is: a little past 100 CE, well short of the Vulgate.
        expect(v.to).to.be.within(101, 382);
        expect(v.from).to.be.within(first, first + 0.1 * (last - first));
      });
      cy.get(tid("tl-fit")).click();
      shows({ from: first, to: last });
    });
  });

  it("comes back to the opening view, not to Fit all, from a move or from Fit all", () => {
    cy.get(plot).then(($p) => {
      const opening = view($p);
      cy.get(tid("tl-undo")).should("be.disabled");
      cy.get(tid("tl-zoom-in")).click();
      cy.get(plot).should(($q) => expect(view($q).span).to.be.lessThan(opening.span));
      cy.get(tid("tl-undo")).click();
      shows(opening);
      cy.get(tid("tl-undo")).should("be.disabled");
      cy.get(tid("tl-fit")).click();
      cy.get(plot).should(($q) => expect(view($q).to).to.be.greaterThan(opening.to));
      cy.get(tid("tl-undo")).click();
      shows(opening);
      cy.get(tid("tl-undo")).should("be.disabled");
    });
  });
});
