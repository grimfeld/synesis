// Who publishes Synesis: the one place these facts live. The privacy policy,
// the terms, the legal notice and the support page all read them from here
// (src/i18n/legal.ts).
//
// Every TO_FILL is a fact only the publisher can give. While one is left:
//  - the pages show it, highlighted, under a "draft" banner;
//  - CI, `npm run dev` and Vercel previews still build;
//  - Vercel's production build stops (publisherGate, from astro.config.mjs),
//    so an unfinished legal page is never published. The site already online
//    stays as it was.
// To fill one, replace TO_FILL("…") with a plain string.

const MARK = "\u2047"; // unlikely in a real name or address
const TO_FILL = (what: string) => `${MARK}${what}${MARK}`;

export const publisher = {
  /** Legal name: the person's first and last name, or the company's name. */
  name: TO_FILL("publisher’s legal name"),
  /** What the publisher is, in each language: a private individual, a sole trader with its registration number, a company with its form, capital and number… */
  status: { en: TO_FILL("publisher’s status"), fr: TO_FILL("statut de l’éditeur") },
  /** Postal address, without the country. */
  address: TO_FILL("postal address"),
  country: { en: TO_FILL("country"), fr: TO_FILL("pays") },
  /** Read by a person: privacy requests and support arrive here. */
  email: TO_FILL("contact email"),
  /** French law asks a publisher acting professionally for one. */
  phone: TO_FILL("phone number"),
  /** The person answerable for what the site publishes ("directeur de la publication"): the publisher, or a company's legal representative. */
  director: TO_FILL("person responsible for publication"),
};

export type Publisher = typeof publisher;

/** The names of the facts still missing, for the banner and the gate. */
export function unfilled(p: unknown = publisher, at = ""): string[] {
  if (typeof p === "string") return p.includes(MARK) || p.trim() === "" ? [at] : [];
  return Object.entries(p as object).flatMap(([k, v]) => unfilled(v, at ? `${at}.${k}` : k));
}

/**
 * One line of the legal pages as HTML: escaped, `**bold**` and
 * `[label](address)` honoured, and what is still to fill in highlighted.
 */
export function html(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+|\/[^)\s]*|mailto:[^)\s]+)\)/g, '<a href="$2">$1</a>')
    .replace(new RegExp(`${MARK}(.+?)${MARK}`, "g"), '<mark data-testid="to-fill">[$1]</mark>');
}

/** The contact address, as a link once it is filled in. */
export function emailLink(email: string = publisher.email): string {
  return email.includes(MARK) ? email : `[${email}](mailto:${email})`;
}

/**
 * Throw when the site is about to be published with a fact missing.
 * `PUBLISHER_GATE` is set by vercel.json, so only Vercel is held to it, and a
 * preview is let through: a build that cannot tell which it is counts as
 * production.
 */
export function publisherGate(env: Record<string, string | undefined>, missing: string[] = unfilled()): void {
  const publishing = env.VERCEL_ENV === "production" || (!!env.PUBLISHER_GATE && env.VERCEL_ENV !== "preview");
  if (!publishing || missing.length === 0) return;
  throw new Error(
    `The legal pages are not finished, so the site is not published. Fill in ${missing.join(", ")} in site/src/lib/publisher.ts. The version online stays as it is.`,
  );
}
