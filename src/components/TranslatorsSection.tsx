// A Translation's Translators and a Person's Translations (spec #687). The
// Translators are a tie section (`TieSection`) of links to People or plain
// text, such as "72 translators, by tradition"; the Person's side is read
// from the links (`api.translationsBy`), shown only when there are any.
import type { DocSummary, DocumentPayload } from "@/lib/api";
import { TRANSLATORS } from "@/lib/tieList";
import { useStore } from "@/lib/store";
import { useT } from "@/i18n";
import { TypeDot } from "@/components/DocLink";
import { PanelTitle } from "@/components/Field";
import { TIE_CHIP, TieSection, TranslatorPicker } from "@/components/TieSection";

/**
 * A Translation's Translators: each a Person's chip or the words as written,
 * with its ×, many wrapping; Add opens the Person picker, which also takes
 * the words typed as text.
 *
 * Test ids: `hub-translators` and those of `TieSection` under it; a plain
 * text entry's row carries `data-text`.
 */
export function TranslatorsSection({ doc, fm }: { doc: DocumentPayload; fm: string }) {
  const t = useT();
  return (
    <TieSection
      doc={doc}
      fm={fm}
      tie={TRANSLATORS}
      testId="hub-translators"
      plainText
      words={{ add: t.translation.add_translator, wrongType: t.ties_edit.not_a_character }}
      picker={(p) => <TranslatorPicker {...p} />}
    />
  );
}

/**
 * A Person's Translations: those naming them among their translators, each
 * a chip opening it. Nothing while there are none, or while they load.
 *
 * Test ids: `hub-translations`, each `hub-translations-row` (`data-id`).
 */
export function PersonTranslationsSection({ translations }: { translations: DocSummary[] | undefined }) {
  const t = useT();
  const s = useStore();
  if (!translations || translations.length === 0) return null;
  return (
    <section data-testid="hub-translations" className="min-w-0">
      <PanelTitle className="mb-3">{t.types_plural.translation}</PanelTitle>
      <ul className="flex min-w-0 flex-wrap items-start gap-1.5">
        {translations.map((d) => (
          <li key={d.id} className="inline-flex max-w-full min-w-0">
            <button
              type="button"
              data-testid="hub-translations-row"
              data-id={d.id}
              {...s.openDocClicks(d.id)}
              title={d.path}
              className={TIE_CHIP}
            >
              <TypeDot type={d.type} />
              <span className="min-w-0 break-words">{d.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
