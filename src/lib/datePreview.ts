// The live preview under a Date field (ADR 0005): what the engine read. The
// engine words the Date in the app language, as the picker writes it
// (`read_date`), so the preview, the picker and the parser share one table of
// names; this adds the precision, or says why the text is not a Date.

import type { Dict } from "@/i18n/en";
import type { DatePreview, DateWords } from "./api";

/**
 * "c. 1513 BCE · year", "14 Nissan 33 de n. è. · jour", or why it is not a Date.
 * A range says it is one moment between its years (ADR 0036), with the era
 * words of its Reckoning from `eras` (`date_words`); until they are known it
 * shows the engine's words like any other Date.
 */
export function datePreviewText(
  p: DatePreview,
  t: Dict,
  eras?: DateWords["eras"] | null,
): { ok: boolean; text: string } {
  if (!p.ok) return { ok: false, text: t.date_errors[p.error] };
  if (p.last && eras) {
    const words = eras[p.reckoning];
    const era = (bce: boolean) => (bce ? words.bce : words.ce);
    const to = `${p.last.era_year} ${era(p.last.bce)}`;
    const from = p.bce === p.last.bce ? String(p.era_year) : `${p.era_year} ${era(p.bce)}`;
    return { ok: true, text: t.date_range[p.certainty](from, to) };
  }
  return { ok: true, text: `${p.words} · ${t.date_precision[p.precision]}` };
}
