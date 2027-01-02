// Naming a new Property: the one rule the Properties panel's "+ add property"
// and the Hub's "Add Date → Date…" share. The name is the user's own words,
// kept as typed and saved as the front-matter key (ADR 0026). A name means the
// same thing and has the same type everywhere in the Vault (ADR 0006), so a
// name already typed otherwise cannot be added as a Date.
import { RESERVED_PROPERTIES, type DocType, type PropertyType } from "./api";
import { fold } from "./names";
import type { Dict } from "@/i18n/en";

export type NameCheck =
  | { ok: true; name: string; known: PropertyType | undefined }
  | { ok: false; reason: "empty" }
  | { ok: false; reason: "character"; name: string; char: string }
  | { ok: false; reason: "start"; name: string; char: string }
  | { ok: false; reason: "value"; name: string }
  | { ok: false; reason: "reserved"; name: string }
  /** `typed`: the user's word, when `name` is the built-in it was read as (`READ_AS`). */
  | { ok: false; reason: "taken"; name: string; type: PropertyType; typed?: string };

/**
 * Characters YAML reads as syntax anywhere in a plain key, and the invisible
 * ones it refuses or breaks a line on: every control character, U+2028,
 * U+2029 and a byte-order mark. Names holding one are refused rather than
 * quoted, so the front-matter writers and the engine's key matcher
 * (`FM_KEY_RE`) only ever meet plain keys.
 */
const SYNTAX = /[:#"'[\]{},\p{Cc}\u2028\u2029\ufeff]/u;
/** What a reader takes for a line break: what `nameProblem` calls one. */
const LINE_BREAK = /^[\n\r\u0085\u2028\u2029]$/u;
/** Indicators that change what a plain scalar is when it starts with one. */
const INDICATOR = /^[-?&*!|>%@`]/;
/** Scalars YAML reads as a boolean, a null or a number, not as a string. */
const VALUE =
  /^(?:true|false|null|~|[-+]?(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:e[-+]?\d+)?|0x[\da-f_]+|0o[0-7_]+|[-+]?\.inf|\.nan)$/i;

/**
 * Built-in names the user reads under another word (#593): the app says
 * People where files say `characters`. Matched as stored names are, by
 * `fold`, and only when the Vault has no Property of that name itself.
 */
const READ_AS: ReadonlyMap<string, string> = new Map([["people", "characters"]]);

/**
 * Read what the user typed as a new Property's name.
 *
 * The name is trimmed and otherwise kept: spaces, accents and case. A name
 * YAML cannot hold as a plain key is refused, with the character to blame. A
 * name the Vault already knows apart from case or accents — a built-in such
 * as `born`, or one in its schema — is that name, spelt as the Vault has it.
 * "People", the word the app shows for `characters`, is `characters`, unless
 * the Vault has a `people` Property of its own.
 *
 * `known` is the type the Vault already gives that name, if any. With `fixed`
 * — the type the caller is adding, such as a Date — a name typed otherwise
 * is refused rather than silently retyped.
 */
export function checkNewProperty(
  raw: string,
  types: Record<string, PropertyType>,
  fixed?: PropertyType,
): NameCheck {
  const typed = raw.trim();
  if (!typed) return { ok: false, reason: "empty" };
  const bad = SYNTAX.exec(typed);
  if (bad) return { ok: false, reason: "character", name: typed, char: bad[0] };
  const lead = INDICATOR.exec(typed);
  if (lead) return { ok: false, reason: "start", name: typed, char: lead[0] };
  if (VALUE.test(typed)) return { ok: false, reason: "value", name: typed };
  const reserved = sameName(typed, RESERVED_PROPERTIES);
  if (reserved) return { ok: false, reason: "reserved", name: reserved };
  const own = sameName(typed, Object.keys(types));
  const readAs = own ? undefined : READ_AS.get(fold(typed));
  const name = own ?? readAs ?? typed;
  const known = Object.hasOwn(types, name) ? types[name] : undefined;
  if (fixed && known && known !== fixed) {
    return { ok: false, reason: "taken", name, type: known, ...(readAs && { typed }) };
  }
  return { ok: true, name, known };
}

/** An invisible character as people can read it: `U+0001`. */
function codePoint(c: string): string {
  return `U+${(c.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}`;
}

/** The name among `names` that `typed` is, ignoring case and accents; an exact match first. */
function sameName(typed: string, names: readonly string[]): string | undefined {
  if (names.includes(typed)) return typed;
  const key = fold(typed);
  return names.find((n) => fold(n) === key);
}

/**
 * The name as it would be saved, whether or not it can be added — what the
 * add field shows its type beside — or "" when nothing usable was typed or
 * the name cannot be a key at all.
 */
export function nameTyped(check: NameCheck): string {
  return check.ok || check.reason === "reserved" || check.reason === "taken" ? check.name : "";
}

/**
 * What to tell the user about a name that cannot be added, in their language,
 * or null when it can be (or nothing was typed yet).
 */
export function nameProblem(check: NameCheck, t: Dict): string | null {
  if (check.ok) return null;
  const e = t.property_name_errors;
  switch (check.reason) {
    case "empty":
      return null;
    case "character": {
      const c = check.char;
      const what =
        c === "\t"
          ? e.tab
          : LINE_BREAK.test(c)
            ? e.line_break
            : e.quoted(/^[\p{Cc}\ufeff]$/u.test(c) ? codePoint(c) : c);
      return e.contains(what);
    }
    case "start":
      return e.starts(check.char);
    case "value":
      return e.value(check.name);
    case "reserved":
      return t.date_name_reserved(check.name);
    case "taken":
      return t.date_name_taken(check.typed ?? check.name, t.property_types[check.type]);
  }
}

/**
 * Whether the Properties panel lists a front-matter name on a page of this
 * type. The names the app keeps for itself are never listed; neither is a
 * Place's `bible_place`, the ID of its entry in the Bible places list (ADR
 * 0029), of no use to read. Obsidian shows it as an ordinary Property, and so
 * does the panel on any other type, where the app ignores it.
 */
export function panelShows(type: DocType, name: string): boolean {
  if (name === "id" || name === "title" || name === "tags") return false;
  return !(type === "place" && name === "bible_place");
}
