import { createContext, useContext } from "react";
import { en, type Dict } from "./en";
import { fr } from "./fr";
import type { Lang } from "@/lib/api";

export const dictionaries: Record<Lang, Dict> = { en, fr };
export const LangContext = createContext<Lang>("en");

export function useT(): Dict {
  return dictionaries[useContext(LangContext)];
}
export function useLang(): Lang {
  return useContext(LangContext);
}

/**
 * Dates and numbers follow the app language, not the operating system's: a
 * French vault on an English machine still reads 14/09/2026.
 */
export function useFormat() {
  const lang = useLang();
  return {
    dateTime: (ms: number) => new Date(ms).toLocaleString(lang),
    date: (ms: number) => new Date(ms).toLocaleDateString(lang),
    number: (n: number) => n.toLocaleString(lang),
  };
}

/**
 * What to call a Property on screen.
 *
 * A built-in Property has a label in the current language. One the user
 * invented has no translation, so its name is humanized: `_` and `-` read as
 * spaces and the first letter is capitalised (`reign_start` → "Reign start",
 * `anointed` → "Anointed"); nothing else in the name changes (ADR 0026: the
 * key is the label). The name in the front matter is untouched either way —
 * the label is display, so the vault stays Obsidian-compatible (ADR 0003) and
 * the same file reads the same on every Device whatever language it is opened
 * in. Where a label is shown, its tooltip carries the raw key.
 *
 * Every place a Property name reaches the screen goes through here, so "what
 * is this called in French" has one answer: the Hub's Dates and its "Add …"
 * menu, the mini Timeline, the Timeline's marks and its Property filter, the
 * Properties panel, Dialogs, Relations and the Kinship warnings.
 */
export function propertyLabel(name: string, t: Dict): string {
  // `Object.hasOwn`, not `in` or a bare lookup: a Property the user named
  // `constructor` or `toString` would otherwise find Object's own and render a
  // function.
  const labels: Record<string, string> = t.property_labels;
  return Object.hasOwn(labels, name) ? labels[name] : humanize(name);
}

/** `reign_start` → "Reign start": `_`/`-` as spaces, first letter upper-cased. */
function humanize(name: string): string {
  const spaced = name.replace(/[_-]/g, " ");
  // By code point, so a name that starts outside the BMP is not split.
  const first = String.fromCodePoint(spaced.codePointAt(0) ?? 0);
  return spaced ? first.toUpperCase() + spaced.slice(first.length) : spaced;
}
