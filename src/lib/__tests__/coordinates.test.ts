// Typed or pasted coordinates in Set location (PLAN §27.16).
import { describe, expect, it } from "vitest";
import { formatCoordinates, readCoordinates } from "../coordinates";
import { rng } from "./randomText";

describe("readCoordinates", () => {
  it("reads a latitude and a longitude with a decimal point", () => {
    expect(readCoordinates("31.7794, 35.2397")).toEqual({ ok: true, lat: 31.7794, lon: 35.2397 });
  });

  it("reads a French decimal comma, the two parted by a semicolon", () => {
    expect(readCoordinates("31,7794 ; 35,2397")).toEqual({ ok: true, lat: 31.7794, lon: 35.2397 });
    expect(readCoordinates("31,7794;35,2397")).toEqual({ ok: true, lat: 31.7794, lon: 35.2397 });
  });

  it("reads the two parted by a space, or a French comma parted by a comma and a space", () => {
    expect(readCoordinates("31.7794 35.2397")).toEqual({ ok: true, lat: 31.7794, lon: 35.2397 });
    expect(readCoordinates("31,7794 35,2397")).toEqual({ ok: true, lat: 31.7794, lon: 35.2397 });
    expect(readCoordinates("31,7794, 35,2397")).toEqual({ ok: true, lat: 31.7794, lon: 35.2397 });
    expect(readCoordinates("  31.7794,35.2397  ")).toEqual({ ok: true, lat: 31.7794, lon: 35.2397 });
  });

  it("reads degree signs and N, S, E, W as pasted from an encyclopedia", () => {
    expect(readCoordinates("31.7794°N 35.2397°E")).toEqual({ ok: true, lat: 31.7794, lon: 35.2397 });
    expect(readCoordinates("31.7794° N, 35.2397° E")).toEqual({ ok: true, lat: 31.7794, lon: 35.2397 });
    expect(readCoordinates("33.9° S, 18.4° W")).toEqual({ ok: true, lat: -33.9, lon: -18.4 });
    expect(readCoordinates("−33.9, +18.4")).toEqual({ ok: true, lat: -33.9, lon: 18.4 });
    // A hemisphere on a signed number, or the wrong letter for the axis, is not a position.
    expect(readCoordinates("-33.9 S, 18.4 E")).toEqual({ ok: false, error: "format" });
    expect(readCoordinates("31.7 E, 35.2 N")).toEqual({ ok: false, error: "format" });
  });

  it("says a latitude past ±90 or a longitude past ±180 is out of range", () => {
    expect(readCoordinates("91, 35")).toEqual({ ok: false, error: "range" });
    expect(readCoordinates("-90.5, 35")).toEqual({ ok: false, error: "range" });
    expect(readCoordinates("31, 180.01")).toEqual({ ok: false, error: "range" });
    expect(readCoordinates("31,7 ; -181")).toEqual({ ok: false, error: "range" });
    // The edges themselves are positions.
    expect(readCoordinates("-90, 180")).toEqual({ ok: true, lat: -90, lon: 180 });
  });

  it("says text that is not a position is not one", () => {
    for (const text of ["", "   ", "Jerusalem", "31.7794", "31.7794, 35.2397, 12", "31.77.94, 35", "north, east", "31 35 12", "1e2, 3", "0x1f, 3", ";", ","])
      expect(readCoordinates(text), text).toEqual({ ok: false, error: "format" });
  });
});

describe("readCoordinates on generated positions (seeded)", () => {
  /** A number in [-max, max] with 0 to 4 decimals (at least `min`), and its digits. */
  function number(r: () => number, max: number, min = 0): { n: number; text: string } {
    const decimals = min + Math.floor(r() * (5 - min));
    const n = Number(((r() * 2 - 1) * max).toFixed(decimals));
    return { n, text: n.toFixed(decimals) };
  }
  const french = (text: string) => text.replace(".", ",");

  it("reads every French and plain pair as the two numbers written", () => {
    const r = rng(420);
    const forms: [string, (a: string, b: string) => string, number, number][] = [
      // French: both with a decimal comma, parted by a space or a semicolon.
      ["a,b c,d", (a, b) => `${french(a)} ${french(b)}`, 1, 1],
      ["a,b ; c,d", (a, b) => `${french(a)} ; ${french(b)}`, 1, 1],
      ["a,b;c,d", (a, b) => `${french(a)};${french(b)}`, 1, 1],
      ["a,b, c,d", (a, b) => `${french(a)}, ${french(b)}`, 1, 1],
      // French: one decimal comma, the other a whole number, parted by a space.
      ["a,b c", (a, b) => `${french(a)} ${b}`, 1, 0],
      ["a b,c", (a, b) => `${a} ${french(b)}`, 0, 1],
      // Plain: a decimal point, or none.
      ["a.b, c.d", (a, b) => `${a}, ${b}`, 0, 0],
      ["a.b,c.d", (a, b) => `${a},${b}`, 1, 1],
      ["a.b c.d", (a, b) => `${a} ${b}`, 0, 0],
    ];
    for (let i = 0; i < 400; i++) {
      for (const [name, write, latMin, lonMin] of forms) {
        const lat = number(r, 90, latMin);
        const lon = number(r, 180, lonMin);
        // A whole number in a form that wants one.
        const a = latMin === 0 && name.startsWith("a ") ? String(Math.trunc(lat.n)) : lat.text;
        const b = lonMin === 0 && name.endsWith(" c") ? String(Math.trunc(lon.n)) : lon.text;
        const text = write(a, b);
        expect(readCoordinates(text), `${name}: ${text}`).toEqual({ ok: true, lat: Number(a), lon: Number(b) });
      }
    }
  });

  it("never reads one number with a French decimal comma as a position", () => {
    const r = rng(77);
    for (let i = 0; i < 400; i++) {
      const text = french(number(r, 180, 1).text);
      expect(readCoordinates(text), text).toEqual({ ok: false, error: "format" });
    }
    for (const text of ["31,7", "31,77", "31,7794", "-31,5"]) expect(readCoordinates(text), text).toEqual({ ok: false, error: "format" });
  });

  it("reads a French decimal comma parted from a whole number by a space", () => {
    expect(readCoordinates("31,5 35")).toEqual({ ok: true, lat: 31.5, lon: 35 });
  });
});

describe("formatCoordinates", () => {
  it("writes the position rounded as it is saved, with the language's decimal mark", () => {
    expect(formatCoordinates(31.77671, 35.23419, "en")).toBe("31.7767, 35.2342");
    expect(formatCoordinates(31.77671, 35.23419, "fr")).toBe("31,7767 ; 35,2342");
    expect(formatCoordinates(-33.9, 18, "en")).toBe("-33.9000, 18.0000");
  });

  it("writes what readCoordinates reads back, in either language", () => {
    for (const lang of ["en", "fr"])
      expect(readCoordinates(formatCoordinates(-12.3456, 145.6789, lang))).toEqual({ ok: true, lat: -12.3456, lon: 145.6789 });
  });
});
