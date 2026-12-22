import type { PropertyType } from "@/lib/api";

/**
 * Whether a number field can show `text`: HTML's own grammar for a number,
 * which is narrower than `Number()` ("0x10", "+5" and "5." are blank in one).
 */
export function isNumberText(text: string): boolean {
  return /^-?(\d+|\d*\.\d+)(e[-+]?\d+)?$/i.test(text) && Number.isFinite(Number(text));
}

/**
 * The field a Property's value is edited in. A Property can be retyped over
 * values its new type cannot show; those keep a text field, so the value stays
 * visible and is replaced only by what the user types.
 */
export function inputTypeFor(propType: PropertyType, shown: string): "text" | "number" | "checkbox" {
  if (propType === "number" && (shown === "" || isNumberText(shown))) return "number";
  if (propType === "checkbox" && ["", "true", "false"].includes(shown)) return "checkbox";
  return "text";
}
