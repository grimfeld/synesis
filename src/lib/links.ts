// Where Synesis's source and licence live. The AGPL (ADR 0021) asks every
// copy, installed or hosted (§13 for the web build), to offer its source.
import { openUrl } from "@tauri-apps/plugin-opener";

export const SOURCE_URL = "https://github.com/grimfeld/synesis";
export const LICENCE_URL = "https://github.com/grimfeld/synesis/blob/main/LICENSE";

/**
 * The site's legal and support pages (site/src/i18n/legal.ts), in the order
 * Settings → About lists them. The app stores ask for the privacy policy to be
 * reachable inside the app.
 */
export const LEGAL_PAGES = ["privacy", "terms", "legal", "support"] as const;
export type LegalPageId = (typeof LEGAL_PAGES)[number];

/** `site` is the landing page in the app's language (`t.demo_site`). */
export const legalUrl = (site: string, page: LegalPageId) => new URL(`${page}/`, site).href;

/** Open a web page in the browser: through the opener plugin in the app, a new tab elsewhere. */
export function openExternal(url: string) {
  openUrl(url).catch(() => window.open(url, "_blank", "noopener"));
}
