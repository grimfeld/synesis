import { describe, expect, it } from "vitest";
import { en } from "@/i18n/en";
import { fr } from "@/i18n/fr";
import { datePreviewText } from "../datePreview";
import type { Certainty, DatePreview } from "../api";

// What the engine answers for a few values (crates/engine/src/api.rs
// `read_date`): the words are the engine's, in the app language, as the
// picker writes them.
const exodus = (words: string): DatePreview => ({
  ok: true,
  words,
  era_year: 1513,
  bce: true,
  last: null,
  reckoning: "common",
  month: null,
  hebrew_month: null,
  day: null,
  certainty: "approximate",
  precision: "year",
});
const passover = (words: string): DatePreview => ({
  ok: true,
  words,
  era_year: 33,
  bce: false,
  last: null,
  reckoning: "common",
  month: 4,
  hebrew_month: "nisan",
  day: 14,
  certainty: "exact",
  precision: "day",
});
const april = (words: string): DatePreview => ({
  ok: true,
  words,
  era_year: 33,
  bce: false,
  last: null,
  reckoning: "common",
  month: 4,
  hebrew_month: null,
  day: null,
  certainty: "exact",
  precision: "month",
});

const job = (words: string): DatePreview => ({
  ok: true,
  words,
  era_year: 2000,
  bce: true,
  last: null,
  reckoning: "common",
  month: null,
  hebrew_month: null,
  day: null,
  certainty: "guess",
  precision: "year",
});

// A range: "1513–1473 BCE", as the engine reads it.
const range = (
  certainty: Certainty,
  first: [number, boolean],
  last: [number, boolean],
): DatePreview => ({
  ok: true,
  words: "",
  era_year: first[0],
  bce: first[1],
  last: { era_year: last[0], bce: last[1] },
  reckoning: "common",
  month: null,
  hebrew_month: null,
  day: null,
  certainty,
  precision: "year",
});
const COMMON = {
  common: { bce: "BCE", ce: "CE" },
  christian: { bce: "BC", ce: "AD" },
};
const COMMUN = {
  common: { bce: "av. n. è.", ce: "de n. è." },
  christian: { bce: "av. J.-C.", ce: "ap. J.-C." },
};

describe("datePreviewText on a range", () => {
  it("says a range is one moment between its years, and keeps the advice", () => {
    expect(datePreviewText(range("exact", [1513, true], [1473, true]), en, COMMON)).toEqual({
      ok: true,
      text: "One moment between 1513 and 1473 BCE. For a start and an end, use two Dates.",
    });
    expect(datePreviewText(range("exact", [1513, true], [1473, true]), fr, COMMUN).text).toBe(
      "Un moment entre 1513 et 1473 av. n. è. Pour un début et une fin, utilisez deux Dates.",
    );
  });
  it("names both eras when the range crosses them", () => {
    expect(datePreviewText(range("exact", [100, true], [50, false]), en, COMMON).text).toBe(
      "One moment between 100 BCE and 50 CE. For a start and an end, use two Dates.",
    );
  });
  it("answers in the Reckoning typed", () => {
    const christian = { ...range("exact", [180, true], [100, true]), reckoning: "christian" as const };
    expect(datePreviewText(christian, fr, COMMUN).text).toBe(
      "Un moment entre 180 et 100 av. J.-C. Pour un début et une fin, utilisez deux Dates.",
    );
  });
  it("says when a range is approximate or a guess", () => {
    expect(datePreviewText(range("approximate", [850, true], [800, true]), en, COMMON).text).toBe(
      "Approximate: one moment between 850 and 800 BCE. For a start and an end, use two Dates.",
    );
    expect(datePreviewText(range("guess", [180, true], [100, true]), en, COMMON).text).toBe(
      "A guess: one moment between 180 and 100 BCE. For a start and an end, use two Dates.",
    );
    expect(datePreviewText(range("approximate", [180, true], [100, true]), fr, COMMUN).text).toBe(
      "Approximative : un moment entre 180 et 100 av. n. è. Pour un début et une fin, utilisez deux Dates.",
    );
    expect(datePreviewText(range("guess", [180, true], [100, true]), fr, COMMUN).text).toBe(
      "Supposition : un moment entre 180 et 100 av. n. è. Pour un début et une fin, utilisez deux Dates.",
    );
  });
});

describe("datePreviewText", () => {
  it("shows a guess with its question mark, in either language", () => {
    expect(datePreviewText(job("2000? BCE"), en).text).toBe("2000? BCE · year");
    expect(datePreviewText(job("2000 ? av. n. è."), fr).text).toBe(
      "2000 ? av. n. è. · année",
    );
  });
  it("reads a year in English", () => {
    expect(datePreviewText(exodus("c. 1513 BCE"), en)).toEqual({
      ok: true,
      text: "c. 1513 BCE · year",
    });
  });
  it("reads a Hebrew day in English", () => {
    expect(datePreviewText(passover("14 Nisan 33 CE"), en).text).toBe(
      "14 Nisan 33 CE · day",
    );
  });
  it("shows the engine's words in French, as the picker writes them", () => {
    expect(datePreviewText(exodus("vers 1513 av. n. è."), fr).text).toBe(
      "vers 1513 av. n. è. · année",
    );
    expect(datePreviewText(passover("14 Nissan 33 de n. è."), fr).text).toBe(
      "14 Nissan 33 de n. è. · jour",
    );
  });
  it("names the precision in the app language", () => {
    expect(datePreviewText(april("April 33 CE"), en).text).toBe("April 33 CE · month");
    expect(datePreviewText(april("avril 33 de n. è."), fr).text).toBe(
      "avril 33 de n. è. · mois",
    );
  });
  it("says why a value is not a Date", () => {
    expect(datePreviewText({ ok: false, error: "no_era" }, en)).toEqual({
      ok: false,
      text: en.date_errors.no_era,
    });
    expect(datePreviewText({ ok: false, error: "backwards_range" }, fr).text).toBe(
      fr.date_errors.backwards_range,
    );
  });
  it("says a range is of years, and which way it runs, in both languages", () => {
    // A range of days or months is refused: the message says a range is of
    // years or centuries, and gives one.
    expect(en.date_errors.range_of_days).toMatch(/years or centuries/);
    expect(en.date_errors.range_of_days).toMatch(/180–100 BCE/);
    expect(fr.date_errors.range_of_days).toMatch(/années ou en siècles/);
    expect(fr.date_errors.range_of_days).toMatch(/180–100 av\. n\. è\./);
    // Backwards: the earlier year comes first.
    expect(en.date_errors.backwards_range).toMatch(/earlier year first/);
    expect(en.date_errors.backwards_range).toMatch(/180–100 BCE/);
    expect(fr.date_errors.backwards_range).toMatch(/l’année la plus ancienne/);
    expect(fr.date_errors.backwards_range).toMatch(/180–100 av\. n\. è\./);
  });
  it("gives examples in the picker's forms", () => {
    // What the picker writes: "vers", and the French Hebrew month names
    // (crates/engine/src/dates.rs `HEBREW_MONTHS`).
    for (const s of [
      fr.date_placeholder,
      fr.date_errors.no_era,
      fr.date_errors.unknown_month,
      fr.date_errors.unreadable,
      fr.date_errors.range_of_days,
      fr.date_errors.backwards_range,
    ]) {
      expect(s).not.toMatch(/\bv\. \d/);
      expect(s).not.toMatch(/\bnisan\b/);
    }
    expect(fr.date_placeholder).toBe("vers 1513 av. n. è.");
    expect(fr.date_errors.unknown_month).toMatch(/14 Nissan 33 de n\. è\./);
  });
});
