// Carries (CONTEXT.md, Carries; spec #688): on an Artifact's page, the
// Translations it carries, a tie section (`TieSection`) writing its own
// `carries` as a list of links (ADR 0003, no custom syntax); on a
// Translation's page, the Artifacts that carry it, read from the other side
// (`api.artifactsCarrying`), oldest first. The link is stored only on the
// Artifact.
import type { DocSummary, DocumentPayload } from "@/lib/api";
import { CARRIES } from "@/lib/tieList";
import { useStore } from "@/lib/store";
import { useT } from "@/i18n";
import { TypeDot } from "@/components/DocLink";
import { PanelTitle } from "@/components/Field";
import { TranslationPicker } from "@/components/DescentSection";
import { TIE_CHIP, TieSection } from "@/components/TieSection";

/**
 * The Translations an Artifact names in its own `carries`, in the order
 * written, each with its ×, and Add, shown even when it carries none. A link
 * to no page, or to a page that is not a Translation, shows as written with
 * why, as a tie section shows one.
 *
 * Test ids (`TieSection`): `hub-artifact-carries` the section, `-row`,
 * `-remove`, `-add`, `-picker`, `-unreadable`; `carries-picker-input` the
 * picker's search.
 */
export function CarriesSection({
  doc,
  fm,
}: {
  doc: DocumentPayload;
  /** The page's live front matter: what is written to. */
  fm: string;
}) {
  const t = useT();
  return (
    <TieSection
      doc={doc}
      fm={fm}
      tie={CARRIES}
      testId="hub-artifact-carries"
      words={{ add: t.carries.add, wrongType: t.carries.not_a_translation }}
      picker={(p) => <TranslationPicker {...p} testId="carries-picker-input" />}
    />
  );
}

/**
 * The Artifacts that carry the Translation, oldest first as the engine
 * answers (`carriers`, the page's `useArtifactsCarrying`), each a chip that
 * opens its page; a few words when none does. Nothing while it loads.
 *
 * Test ids: `translation-carried-by` the section, `-row` each (`data-id`),
 * `-empty` the words for none.
 */
export function CarriedBySection({ carriers }: { carriers: DocSummary[] | undefined }) {
  const t = useT();
  const s = useStore();
  if (!carriers) return null;
  return (
    <section data-testid="translation-carried-by" className="min-w-0">
      <PanelTitle className="mb-3">{t.carries.carried_by}</PanelTitle>
      {carriers.length > 0 ? (
        <ul className="flex min-w-0 flex-wrap items-start gap-1.5">
          {carriers.map((d) => (
            <li key={d.id} className="inline-flex max-w-full min-w-0">
              <button
                type="button"
                data-testid="translation-carried-by-row"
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
      ) : (
        <p data-testid="translation-carried-by-empty" className="min-w-0 text-sm break-words text-muted-foreground">
          {t.carries.carried_by_empty}
        </p>
      )}
    </section>
  );
}
