import { fmString, type DocSummary, type Frontmatter } from "./api";
import { resolve } from "./findOccurrence";

/**
 * The wikilink that replaces matched text when linking to `target`.
 *
 * The mirror of `engine::unlinked::link_text`, kept in TypeScript because the
 * Linkable side inserts into the open editor rather than through a command:
 * the two paths apply the edit differently, but the text they insert must be
 * identical (ADR 0011).
 *
 * A bare `[[Title]]` only when the prose already reads exactly as the title;
 * otherwise the matched text is kept as the alias so the rendered document
 * does not change by a single character. An ambiguous title is written as a
 * path, because `resolve()` would otherwise send the link to whichever of the
 * same-named documents has the shortest path.
 */
export function linkText(
  target: DocSummary,
  matched: string,
  ambiguous: boolean,
): string {
  if (ambiguous) {
    return `[[${target.path.replace(/\.md$/, "")}|${matched}]]`;
  }
  return matched === target.title
    ? `[[${target.title}]]`
    : `[[${target.title}|${matched}]]`;
}

/** A file's name without its folders or `.md`: what a wikilink names it by. */
export function fileStem(path: string): string {
  return path.replace(/\.md$/, "").split("/").pop() ?? path;
}

/**
 * What a wikilink says when the app names its target in one line: a plain
 * link its target (its alias is not the document's name), a path link its
 * words, or its last part when it has none, never its folders (#323). The
 * mirror of the engine's `link_words`.
 */
export function linkWords(link: string): string {
  const inner = link.trim().replace(/^\[\[|\]\]$/g, "");
  const bar = inner.indexOf("|");
  const target = bar < 0 ? inner : inner.slice(0, bar);
  const words = bar < 0 ? "" : inner.slice(bar + 1);
  if (!target.includes("/")) return target.trim();
  return words.trim() || (target.split("/").pop() ?? "").trim();
}

/**
 * The Source a Clipping names, as its Citation says it: its `source`
 * wikilink's [`linkWords`].
 */
export function clippingSourceName(fm: Frontmatter): string {
  return linkWords(fmString(fm.source));
}

/**
 * A Clipping's Citation as the app says it: the Source it names and the
 * Locator within it, joined by " · " (ADR 0013).
 */
export function clippingCitation(fm: Frontmatter): string {
  return [clippingSourceName(fm), fmString(fm.locator).trim()].filter(Boolean).join(" · ");
}

/**
 * The Embed that brings a Clipping into a Composition, in ADR 0013's aliased
 * form: `![[<file's stem>|<Citation>]]`. The stem is stable and unique, the
 * alias is what a person reads. As for `linkText`, an ambiguous stem is
 * written as a path. The alias cannot hold what would end the link (`|`,
 * brackets, a line break), so those become look-alikes rather than vanish.
 */
export function embedLink(
  clipping: DocSummary,
  citation: string,
  ambiguous: boolean,
): string {
  const target = ambiguous ? clipping.path.replace(/\.md$/, "") : fileStem(clipping.path);
  const alias = citation
    .replace(/\s+/g, " ")
    .replace(/\|/g, "/")
    .replace(/\[/g, "(")
    .replace(/\]/g, ")")
    .trim();
  return alias ? `![[${target}|${alias}]]` : `![[${target}]]`;
}

/**
 * The body with a Linkable turned into a Mention, or null if its words are
 * gone from the text.
 *
 * The splice itself, which used to live inline in the panel beside the
 * identical call that only reveals the words. Keeping the two apart is how
 * they came to disagree by a few characters; keeping the whole edit here is
 * what lets it be tested without an editor.
 */
export function linkInBody(
  body: string,
  l: { start: number; end: number; matched: string; ambiguous: DocSummary[] },
  target: DocSummary,
): { body: string; at: number } | null {
  const at = resolve(body, l);
  if (at == null) return null;
  const link = linkText(target, l.matched, l.ambiguous.length > 1);
  return {
    body: body.slice(0, at) + link + body.slice(at + l.matched.length),
    at,
  };
}
