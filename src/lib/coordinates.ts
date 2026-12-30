// Reading a position typed or pasted into Set location (PLAN §27.16).

export type ReadCoordinates =
  | { ok: true; lat: number; lon: number }
  | { ok: false; error: "format" | "range" };

/** A sign, a number with either decimal mark, a degree sign, a hemisphere. */
const PART = /^([+-]?)(\d+(?:[.,]\d*)?|[.,]\d+)\s*°?\s*([NSEW]?)$/i;

function degrees(part: string, axis: "NS" | "EW"): number | null {
  const m = PART.exec(part.trim());
  if (!m) return null;
  const [, sign, digits, letter] = m;
  const hemisphere = letter.toUpperCase();
  if (hemisphere && (sign || !axis.includes(hemisphere))) return null;
  const n = Number(digits.replace(",", "."));
  return sign === "-" || hemisphere === "S" || hemisphere === "W" ? -n : n;
}

/** The two halves: parted by a semicolon, a lone comma, or else a space. */
function halves(text: string): string[] {
  if (text.includes(";")) return text.split(";");
  if (text.split(",").length === 2) return text.split(",");
  return text.split(/,\s+|\s+/);
}

/**
 * A latitude and a longitude, in that order, as typed or pasted: `31.7794,
 * 35.2397`, the French `31,7794 ; 35,2397`, or `31.7794° N, 35.2397° E`.
 */
export function readCoordinates(text: string): ReadCoordinates {
  const clean = text
    .trim()
    .replace(/\u2212/g, "-")
    .replace(/([\d°])\s+([NSEW])\b/gi, "$1$2");
  const parts = halves(clean);
  if (parts.length !== 2) return { ok: false, error: "format" };
  const lat = degrees(parts[0], "NS");
  const lon = degrees(parts[1], "EW");
  if (lat == null || lon == null) return { ok: false, error: "format" };
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return { ok: false, error: "range" };
  return { ok: true, lat, lon };
}

/**
 * The position to four decimals, as Set location saves it: `31.7767, 35.2342`
 * in English, `31,7767 ; 35,2342` in French. `readCoordinates` reads it back.
 */
export function formatCoordinates(lat: number, lon: number, lang: string): string {
  const [a, b] = [lat.toFixed(4), lon.toFixed(4)];
  return lang === "fr" ? `${a.replace(".", ",")} ; ${b.replace(".", ",")}` : `${a}, ${b}`;
}
