/// <reference types="cypress" />

/**
 * The `it` of a slow spec, which can run some of its cases on their own:
 *
 *   npx cypress run --spec cypress/e2e/locales.cy.ts --expose cases="Timeline+every view"
 *
 * runs the cases whose title holds one of these texts, whatever the letter
 * case. (`+` between them: Cypress splits on a comma and rewrites `|` as one.)
 * Without `cases`, every case runs. Call `done` at the end of the spec: a text
 * no title holds fails there, where Cypress would pass a run of no test.
 */
export function chosenCases(): { it: (title: string, test: () => void) => void; done: () => void } {
  const cases = Cypress.expose("cases") as unknown;
  if (cases === undefined) return { it: (title, test) => void it(title, test), done: () => {} };
  const texts = String(cases).split("+").map((t) => t.trim().toLowerCase());
  const unmatched = new Set(texts);
  return {
    it: (title, test) => {
      const held = texts.filter((t) => t !== "" && title.toLowerCase().includes(t));
      for (const t of held) unmatched.delete(t);
      if (held.length > 0) it(title, test);
    },
    done: () => {
      if (unmatched.size > 0) throw new Error(`--expose cases: no case's title holds "${[...unmatched].join('", "')}"`);
    },
  };
}
