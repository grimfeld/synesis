// A Translation's Descent on its page (CONTEXT.md, Descent; spec #686): what
// it was made from, a tie section (`TieSection`) writing its own `made_from`
// as a list of links (ADR 0003, no custom syntax); and the Translations made
// from it, read from the other side (`api.descent`). Adding one there writes
// this page into the picked Translation's own `made_from`: the link is stored
// only on the later Translation (ADR kinship-is-stored-once-and-derived). A
// link to the page itself, or to a page that is not a Translation, is left
// out and says why, as Kinship does on a Person's page; the file keeps it
// until it is removed here.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { api, type Descent, type DocSummary, type DocumentPayload } from "@/lib/api";
import { madeFromLeftOut } from "@/lib/descent";
import { MADE_FROM, addTie, tieEntry, type TieRow } from "@/lib/tieList";
import { useStore } from "@/lib/store";
import { useTieWrite } from "@/lib/useTieWrite";
import { useT } from "@/i18n";
import { TypeDot } from "@/components/DocLink";
import { PanelTitle } from "@/components/Field";
import { PickerShell } from "@/components/PickerShell";
import { TIE_CHIP, TieSection, TypePicker, type LeftOutTie, type TiePickerProps } from "@/components/TieSection";
import { Button } from "@/components/ui/button";

/**
 * The Translation picker: search by title or Alias, or "Create Translation
 * “X”". `testId` names its search (`descent-picker-input` by default); an
 * Artifact's Carries uses it too.
 */
export function TranslationPicker({ testId = "descent-picker-input", ...p }: TiePickerProps & { testId?: string }) {
  const t = useT();
  return (
    <TypePicker
      {...p}
      type="translation"
      testId={testId}
      placeholder={t.descent.search}
      createLabel={t.descent.create}
    />
  );
}

/**
 * Made from: the Translations the page names in its own `made_from`, as a
 * tie section lists them, with the link to itself and those to a page of
 * another type left out above the list, each saying why.
 *
 * Test ids (`TieSection`): `descent-made-from` the section, `-row`, `-remove`,
 * `-add`, `-empty`, `-picker`, `-left-out` (`data-kind` `self_link` |
 * `not_a_translation`) and `-left-out-remove`; `descent-picker-input` the
 * picker's search.
 */
export function MadeFromSection({
  doc,
  fm,
}: {
  doc: DocumentPayload;
  /** The page's live front matter: what is written to. */
  fm: string;
}) {
  const t = useT();
  const id = doc.summary.id;
  const leftOut = useCallback(
    (rows: TieRow[]): LeftOutTie[] =>
      madeFromLeftOut(rows, id).map((l) => ({
        row: l.row,
        kind: l.why,
        words: l.why === "self_link" ? t.descent.self_link(l.row.doc.title) : t.descent.not_a_translation(l.row.doc.title),
      })),
    [id, t],
  );
  return (
    <TieSection
      doc={doc}
      fm={fm}
      tie={MADE_FROM}
      testId="descent-made-from"
      words={{ add: t.descent.add }}
      empty={t.descent.made_from_empty}
      leftOut={leftOut}
      picker={(p) => <TranslationPicker {...p} />}
    />
  );
}

/**
 * A Translation just added here: once this page's Descent lists it (`listed`,
 * as a Descent read after the write says), the focus goes to its chip; else
 * at once to Add. `page` is the page it was added from.
 */
type PendingFocus = { page: string; id: string; listed: boolean };

/**
 * The Translations made from it: those whose Made from names this page, by
 * title, read from the other side (`descent`, the page's `useDescent`).
 * "Add a Translation made from it" opens the Translation picker; a pick
 * writes this page into the picked Translation's own `made_from`, never
 * here. Once it is listed, the focus goes to its chip, else to Add.
 *
 * Test ids: `descent-made-from-it` the section, `-row` each (`data-id`),
 * `-empty` the words for none, `-add` the button, `-picker` the open picker;
 * `descent-picker-input` the picker's search.
 */
export function MadeFromItSection({ doc, descent }: { doc: DocumentPayload; descent: Descent | undefined }) {
  const t = useT();
  const s = useStore();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<PendingFocus | null>(null);
  const { busy, write } = useTieWrite();
  const box = useRef<HTMLElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const id = doc.summary.id;
  // The page shown now, for a write that lands after it was left.
  const page = useRef(id);
  useEffect(() => {
    page.current = id;
    return () => {
      page.current = "";
    };
  }, [id]);
  const exclude = useMemo(() => new Set([id, ...(descent?.made_from_it.map((d) => d.id) ?? [])]), [id, descent]);

  // The focus waits for the chip of the Translation added, whatever other
  // answers come first; Add takes it when it will not be listed.
  useEffect(() => {
    if (!pending) return;
    if (pending.page !== id) return setPending(null);
    const listed = descent?.made_from_it.some((d) => d.id === pending.id) ?? false;
    if (pending.listed && !listed) return;
    setPending(null);
    const chip = [...(box.current?.querySelectorAll<HTMLElement>("[data-testid=descent-made-from-it-row]") ?? [])].find(
      (b) => b.dataset.id === pending.id,
    );
    (chip ?? addButton.current)?.focus();
  }, [pending, descent, id]);

  if (!descent) return null;

  const pick = (d: DocSummary) => {
    setOpen(false);
    // This page, as the picked Translation's Made from names it.
    const entry = tieEntry(doc.summary, s.docs);
    void write(d.id, (f) => addTie(f, MADE_FROM.key, entry, MADE_FROM.shape)).then(async (outcome) => {
      if (outcome === "unreadable") toast.error(t.descent.made_from_unreadable(d.title), { id: "tie-save-failed" });
      // Read after the write landed: whether the page's Descent will list it.
      const after = outcome === "written" ? await api.descent(id).catch(() => null) : null;
      if (page.current !== id) return;
      setPending({ page: id, id: d.id, listed: after?.made_from_it.some((m) => m.id === d.id) ?? false });
    });
  };

  return (
    <section ref={box} data-testid="descent-made-from-it" className="min-w-0">
      <PanelTitle className="mb-3">{t.descent.made_from_it}</PanelTitle>
      {descent.made_from_it.length > 0 ? (
        <ul className="mb-2 flex min-w-0 flex-wrap items-start gap-1.5">
          {descent.made_from_it.map((d) => (
            <li key={d.id} className="inline-flex max-w-full min-w-0">
              <button
                type="button"
                data-testid="descent-made-from-it-row"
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
        <p data-testid="descent-made-from-it-empty" className="mb-2 min-w-0 text-sm break-words text-muted-foreground">
          {t.descent.made_from_it_empty}
        </p>
      )}
      <PickerShell
        label={t.descent.add_made_from_it}
        testId="descent-made-from-it-picker"
        open={open}
        onOpenChange={setOpen}
        disabled={busy}
        trigger={
          <Button
            ref={addButton}
            type="button"
            variant="outline"
            size="sm"
            data-testid="descent-made-from-it-add"
            disabled={busy}
            className="h-auto min-h-7 max-w-full text-left whitespace-normal"
          >
            <Plus />
            {t.descent.add_made_from_it}
          </Button>
        }
      >
        <div className="grid min-w-0 gap-2">
          <TranslationPicker exclude={exclude} onPick={pick} />
        </div>
      </PickerShell>
    </section>
  );
}
