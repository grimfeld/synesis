import { describe, expect, it } from "vitest";
import { en } from "@/i18n/en";
import { fr } from "@/i18n/fr";
import { datePreviewText } from "../datePreview";
import type { DatePreview } from "../api";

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
