// A Translation's Descent on its page (CONTEXT.md, Descent; spec #686): what
// it was made from, added with a Translation picker and removed, written in
// its own `made_from` as a list of links (ADR 0003, no custom syntax); and
// the Translations made from it, read from the other side (`api.descent`)
// and never written here. A link to the page itself, or to a page that is
// not a Translation, is left out and says why, as Kinship does on a
// Person's page; the file keeps it until it is removed here.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CircleAlert, Plus, X } from "lucide-react";
import { toast } from "sonner";
import type { DocSummary, DocumentPayload } from "@/lib/api";
import { MADE_FROM, madeFromRows, nextFocus, type LeftOutRow } from "@/lib/descent";
import { splitFrontmatter } from "@/lib/frontmatter";
import { linkWords } from "@/lib/linkText";
import { addTie, readTies, removeTie, tieEntry, type TieRow } from "@/lib/tieList";
import { useDescent } from "@/lib/useDescent";
import { useNames } from "@/lib/useNames";
import { useStore } from "@/lib/store";
import { useTieWrite } from "@/lib/useTieWrite";
import { propertyLabel, useT } from "@/i18n";
import { DocPicker } from "@/components/Dialogs";
import { TypeDot } from "@/components/DocLink";
import { PanelTitle } from "@/components/Field";
import { IconButton, REMOVE_BUTTON } from "@/components/IconButton";
import { PickerShell } from "@/components/PickerShell";
import { Button } from "@/components/ui/button";

const TRANSLATION: DocSummary["type"][] = ["translation"];
const LIST = { list: true };

const CHIP =
  "inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-full border bg-background px-2.5 py-0.5 text-left text-sm transition-colors hover:bg-accent hover:text-accent-foreground";

/** A stable key per written entry: the entry, numbered when written twice. */
function keyed<R extends { entry: string }>(rows: R[]): (R & { key: string })[] {
  const seen = new Map<string, number>();
  return rows.map((r) => {
    const n = seen.get(r.entry) ?? 0;
    seen.set(r.entry, n + 1);
    return { ...r, key: n === 0 ? r.entry : `${r.entry}#${n}` };
  });
}

/** The Translation picker: search by title or Alias, or "Create Translation “X”". */
function TranslationPicker({ exclude, onPick }: { exclude: Set<string>; onPick: (d: DocSummary) => void }) {
  const s = useStore();
  const t = useT();
  const filter = useCallback((d: DocSummary) => !exclude.has(d.id), [exclude]);
  return (
    <DocPicker
      types={TRANSLATION}
      value=""
      testId="descent-picker-input"
      placeholder={t.descent.search}
      filter={filter}
      aliases
      inlineList
      autoFocus
      createLabel={t.descent.create}
      // Only a pick writes: typing writes nothing.
      onChange={(_, d) => d && onPick(d)}
      onCreate={async (name) => {
        try {
          const created = await s.createDoc("translation", name, undefined, undefined, false);
          onPick(created.summary);
        } catch (e) {
          toast.error(String(e));
        }
      }}
    />
  );
}

/** Where the focus goes once a removed entry has left the list: a key in its group, else Add. */
type PendingFocus = { gone: string; to: string | null };

/**
 * Made from: the Translations the page names in its own `made_from`, in the
 * order written, each with its ×; a link to no page as written, as a tie
 * section shows one; Add opening the Translation picker. When a × takes the
 * focus away, it goes to the next entry's ×, else to Add.
 *
 * Test ids: `descent-made-from` the section, `-row` each entry (`data-id`,
 * `data-problem`), `-remove` its ×, `-add` the button, `-empty` the words
 * for none, `descent-picker` the open picker; `descent-left-out` each entry
 * left out (`data-kind` `self_link` | `not_a_translation`), with its
 * `descent-left-out-remove`.
 */
export function MadeFromSection({
  doc,
  fm,
}: {
  doc: DocumentPayload;
  /** The page's live front matter: whether it can be written back. */
  fm: string;
}) {
  const t = useT();
  const s = useStore();
  const names = useNames();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<PendingFocus | null>(null);
  const { busy, write } = useTieWrite();
  const box = useRef<HTMLElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const id = doc.summary.id;
  // The rows follow the saved file, so a write that fails leaves them as they were.
  const saved = useMemo(() => readTies(splitFrontmatter(doc.text).fm, MADE_FROM), [doc.text]);
  const { listed, leftOut } = useMemo(() => {
    const r = saved.readable ? madeFromRows(saved.entries, id, s.docs, names) : { listed: [], leftOut: [] };
    return { listed: keyed(r.listed), leftOut: keyed(r.leftOut) };
  }, [saved, id, s.docs, names]);
  const readable = saved.readable && readTies(fm, MADE_FROM).readable;
  const exclude = useMemo(
    () => new Set([id, ...listed.flatMap((r) => (r.doc ? [r.doc.id] : []))]),
    [id, listed],
  );

  // Once the removed entry has left the list, the focus goes on.
  useEffect(() => {
    if (!pending) return;
    const keys = [...listed, ...leftOut].map((r) => r.key);
    if (keys.includes(pending.gone)) return;
    setPending(null);
    const to = pending.to
      ? [...(box.current?.querySelectorAll<HTMLButtonElement>("[data-focus-key]") ?? [])].find(
          (b) => b.dataset.focusKey === pending.to,
        )
      : undefined;
    (to ?? addButton.current)?.focus();
  }, [pending, listed, leftOut]);

  const unreadable = () =>
    toast.error(t.ties_edit.unreadable(propertyLabel(MADE_FROM, t)), { id: "tie-save-failed" });

  const pick = (d: DocSummary) => {
    setOpen(false);
    const entry = tieEntry(d, s.docs);
    void write(id, (f) => addTie(f, MADE_FROM, entry, LIST)).then((o) => o === "unreadable" && unreadable());
  };
  const remove = (r: TieRow & { key: string }, group: { key: string }[]) => {
    if (busy) return;
    const next = { gone: r.key, to: nextFocus(group.map((g) => g.key), r.key) };
    void write(id, (f) => removeTie(f, MADE_FROM, r.index, r.entry, LIST)).then((o) => {
      if (o === "written" || o === "unchanged") setPending(next);
      else if (o === "unreadable") unreadable();
    });
  };

  const hint = (p: TieRow["problem"]) => (p === "no_page" ? t.ties_edit.no_page : t.ties_edit.not_a_link);

  return (
    <section ref={box} data-testid="descent-made-from" className="min-w-0">
      <PanelTitle className="mb-3">{t.descent.made_from}</PanelTitle>
      {leftOut.length > 0 && (
        <ul className="mb-3 space-y-1">
          {leftOut.map((r) => (
            <li
              key={r.key}
              data-testid="descent-left-out"
              data-kind={r.why}
              data-id={r.doc.id}
              className="flex min-w-0 items-start gap-1.5 text-sm text-destructive"
            >
              <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span className="min-w-0 flex-1 break-words">{leftOutText(r, t)}</span>
              {readable && (
                <IconButton
                  label={t.ties_edit.remove(linkWords(r.entry))}
                  size="icon-xs"
                  data-testid="descent-left-out-remove"
                  data-focus-key={r.key}
                  className={REMOVE_BUTTON}
                  onClick={() => remove({ ...r, problem: null }, leftOut)}
                >
                  <X />
                </IconButton>
              )}
            </li>
          ))}
        </ul>
      )}
      {listed.length > 0 ? (
        <ul className="mb-2 flex min-w-0 flex-wrap items-start gap-1.5">
          {listed.map((r) => {
            const name = r.doc && !r.problem ? r.doc.label : r.entry;
            return (
              <li
                key={r.key}
                data-testid="descent-made-from-row"
                data-id={r.doc?.id}
                data-problem={r.problem ?? undefined}
                className="inline-flex max-w-full min-w-0 items-center"
              >
                {r.problem || !r.doc ? (
                  <span className="inline-flex max-w-full min-w-0 flex-col rounded-2xl border border-dashed px-2.5 py-0.5 text-sm">
                    <span className="min-w-0 break-words">{r.entry}</span>
                    <span className="min-w-0 text-xs break-words text-muted-foreground">{hint(r.problem)}</span>
                  </span>
                ) : (
                  <button type="button" onClick={s.openDocOnClick(r.doc.id)} title={r.doc.path} className={CHIP}>
                    <TypeDot type={r.doc.type} />
                    <span className="min-w-0 break-words">{name}</span>
                  </button>
                )}
                {readable && (
                  <IconButton
                    label={t.ties_edit.remove(r.problem ? linkWords(r.entry) : name)}
                    size="icon-xs"
                    data-testid="descent-made-from-remove"
                    data-focus-key={r.key}
                    className={REMOVE_BUTTON}
                    onClick={() => remove(r, listed)}
                  >
                    <X />
                  </IconButton>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p data-testid="descent-made-from-empty" className="mb-2 min-w-0 text-sm break-words text-muted-foreground">
          {t.descent.made_from_empty}
        </p>
      )}
      {!readable && (
        <p
          data-testid="descent-made-from-unreadable"
          className="mb-2 flex min-w-0 items-start gap-1.5 text-sm text-muted-foreground"
        >
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0 break-words">{t.ties_edit.unreadable(propertyLabel(MADE_FROM, t))}</span>
        </p>
      )}
      <PickerShell
        label={t.descent.add}
        testId="descent-picker"
        open={open}
        onOpenChange={setOpen}
        disabled={!readable}
        trigger={
          <Button
            ref={addButton}
            type="button"
            variant="outline"
            size="sm"
            data-testid="descent-made-from-add"
            disabled={!readable}
            className="h-auto min-h-7 max-w-full text-left whitespace-normal"
          >
            <Plus />
            {t.descent.add}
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

function leftOutText(r: LeftOutRow, t: ReturnType<typeof useT>): string {
  return r.why === "self_link" ? t.descent.self_link(r.doc.title) : t.descent.not_a_translation(r.doc.title);
}

/**
 * The Translations made from it: those whose Made from names this page, by
 * title, read from the other side and never written here (no Add, no ×).
 *
 * Test ids: `descent-made-from-it` the section, `-row` each (`data-id`),
 * `-empty` the words for none.
 */
export function MadeFromItSection({ doc }: { doc: DocumentPayload }) {
  const t = useT();
  const s = useStore();
  const { data } = useDescent(doc.summary.id, doc.summary.mtime);
  if (!data) return null;
  return (
    <section data-testid="descent-made-from-it" className="min-w-0">
      <PanelTitle className="mb-3">{t.descent.made_from_it}</PanelTitle>
      {data.made_from_it.length > 0 ? (
        <ul className="flex min-w-0 flex-wrap items-start gap-1.5">
          {data.made_from_it.map((d) => (
            <li key={d.id} className="inline-flex max-w-full min-w-0">
              <button
                type="button"
                data-testid="descent-made-from-it-row"
                data-id={d.id}
                onClick={s.openDocOnClick(d.id)}
                title={d.path}
                className={CHIP}
              >
                <TypeDot type={d.type} />
                <span className="min-w-0 break-words">{d.label}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p data-testid="descent-made-from-it-empty" className="min-w-0 text-sm break-words text-muted-foreground">
          {t.descent.made_from_it_empty}
        </p>
      )}
    </section>
  );
}
