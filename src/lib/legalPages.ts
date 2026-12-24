/**
 * The site's legal and support pages (site/src/i18n/legal.ts), in the order
 * Settings → About lists them. The app stores ask for the privacy policy to be
 * reachable inside the app.
 *
 * No imports here: the site's tests load this file to check that the pages it
 * links to exist (site/src/i18n/legal.test.ts), without the app's packages.
 * Not the other way round: Vite cannot load a file of the site without the
 * site's own packages, which the app's CI job does not install.
 */
export const LEGAL_PAGES = ["privacy", "terms", "legal", "support"] as const;
export type LegalPageId = (typeof LEGAL_PAGES)[number];

/** `site` is the landing page in the app's language (`t.demo_site`). */
export const legalUrl = (site: string, page: LegalPageId) => new URL(`${page}/`, site).href;
