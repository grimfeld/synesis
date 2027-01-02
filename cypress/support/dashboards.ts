// Dashboards made through the engine for a spec, with cards already chosen
// (ADR 0035, spec #634). No UI step: a spec about a page that lists its
// Dashboards should not have to set cards up by hand. And what the card specs
// share: the Dashboard's cards file, written and read back, and its cards.
import { VAULT } from "./engine";
import { until } from "./until";

type Doc = { id: string; path: string; title: string; type: string };

/** A card as the cards file keeps it. */
export type Card = { id: string; kind: string; title: string; x: number; y: number; w: number; h: number; choices: Record<string, unknown> };
/** A Dashboard's cards file. */
export type CardsFile = { page?: string; cards: Card[] };
type DocFile = { id: string; path: string; title: string };

/** Where the cards file of Dashboard `d` is, beside its page. */
export const cardsFile = (d: DocFile) => `${VAULT}/${d.path.replace(/\.md$/, ".dashboard.json")}`;

/** The cards file of Dashboard `d`, as it is now. */
export const readCards = (d: DocFile) => cy.task<string>("file:read", cardsFile(d)).then((t) => JSON.parse(t) as CardsFile);

/** Wait until the cards file of Dashboard `d` says `ok`; `what` names it in the log. */
export const cardsSaved = (d: DocFile, what: string, ok: (f: CardsFile) => boolean) =>
  until(what, () => cy.task<string>("file:read", cardsFile(d)), (t) => {
    try {
      return ok(JSON.parse(t) as CardsFile);
    } catch {
      return false;
    }
  });

/** A Dashboard whose cards file holds `cards`, opened; `before` runs on the fresh page first. */
export function openWithCards(title: string, cards: Card[], before?: () => void) {
  return cy.bridge<{ summary: DocFile }>("create_document", { docType: "dashboard", title, fields: {} }).then(({ summary: d }) => {
    cy.task("file:write", { path: cardsFile(d), text: JSON.stringify({ page: d.id, cards }) });
    cy.openApp();
    before?.();
    cy.openDoc(title);
    cy.get("[data-testid=dashboard-page]").should("be.visible");
    return cy.wrap(d);
  });
}

/** The card `id` on the page, as a selector and as found. */
export const cardSel = (id: string) => `[data-testid=dashboard-card][data-card-id="${id}"]`;
export const cardEl = (id: string) => cy.get(cardSel(id));

/** The ids of demo Vault documents, by title. */
export function idsOf(...titles: string[]) {
  const out: Record<string, string> = {};
  return cy
    .wrap(titles)
    .each((t: string) => cy.docByTitle<DocFile>(t).then((d) => void (out[t] = d.id)))
    .then(() => out);
}

/**
 * A Dashboard titled `title` whose one card of `kind` has these `choices`
 * (a List card's `source` or `subject`, a Document card's `page`). Yields
 * the Dashboard's page.
 */
export function dashboardWith(title: string, kind: "list" | "document", choices: Record<string, unknown>) {
  return cy.bridge<{ summary: Doc }>("create_document", { docType: "dashboard", title, fields: {} }).then(({ summary }) =>
    cy
      .bridge("save_dashboard", {
        id: summary.id,
        dashboard: { page: summary.id, cards: [{ id: "c1", kind, title: "", x: 0, y: 0, w: 1, h: 1, choices }] },
      })
      .then(() => summary),
  );
}

/** A Dashboard with a List card of what cites or links to the page titled `title`. */
export function dashboardAbout(dashboard: string, page: string) {
  return cy.docByTitle<Doc>(page).then((p) =>
    dashboardWith(dashboard, "list", p.type === "source" ? { source: p.id } : { subject: p.id }),
  );
}

/** The element that scrolls the Dashboard's page. */
export function dashboardScroller(): Cypress.Chainable<JQuery<HTMLElement>> {
  return cy.get("[data-testid=dashboard-grid]").then(($g) => {
    for (let el: HTMLElement | null = $g[0]; el; el = el.parentElement) {
      const o = el.ownerDocument.defaultView!.getComputedStyle(el).overflowY;
      if ((o === "auto" || o === "scroll") && el.scrollHeight > el.clientHeight) return Cypress.$(el);
    }
    throw new Error("the Dashboard's page does not scroll");
  });
}

/** The page's pointer is a finger, as on a phone or a tablet: `(pointer: coarse)` matches. */
export function touchScreen() {
  cy.window().then((win) => {
    const real = win.matchMedia.bind(win);
    win.matchMedia = (query: string) =>
      query.replace(/\s/g, "") === "(pointer:coarse)"
        ? ({
            matches: true,
            media: query,
            onchange: null,
            addEventListener() {},
            removeEventListener() {},
            addListener() {},
            removeListener() {},
            dispatchEvent: () => false,
          } as MediaQueryList)
        : real(query);
  });
}
