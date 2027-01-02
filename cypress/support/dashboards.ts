// Dashboards made through the engine for a spec, with cards already chosen
// (ADR 0035, spec #634). No UI step: a spec about a page that lists its
// Dashboards should not have to set cards up by hand.

type Doc = { id: string; path: string; title: string; type: string };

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
