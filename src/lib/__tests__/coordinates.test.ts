// Typed or pasted coordinates in Set location (PLAN §27.16).
import { describe, expect, it } from "vitest";
import { formatCoordinates, readCoordinates } from "../coordinates";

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
