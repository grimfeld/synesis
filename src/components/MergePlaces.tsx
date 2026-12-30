// "Merge with another Place…" (ADR 0032): pick the other Place, choose the
// page to keep and the values both pages set differently, see every file that
// will change, then merge. Undo is offered by the message afterwards, for as
// long as it shows, as "Link all"'s is (ADR 0011).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { DocPicker, Shell } from "@/components/Dialogs";
import {
  api,
  type DocSummary,
  type MergeChange,
  type MergeConflict,
  type MergeFile,
  type MergeOutcome,
  type MergePreview,
  type MergeSide,
} from "@/lib/api";
import { flushPending } from "@/lib/pending";
import { useStore } from "@/lib/store";
import { useT } from "@/i18n";
import type { Dict } from "@/i18n/en";

const PLACE = ["place" as const];

/** Test id of the button on a Place's page that opens the dialog. */
export const MERGE_BUTTON = "merge-place";

/** Back on the button that opens the dialog, on the page now shown. */
export function focusMergeButton(tries = 20) {
  const b = document.querySelector<HTMLElement>(`[data-testid=${MERGE_BUTTON}]`);
  if (b) b.focus();
  else if (tries > 0) requestAnimationFrame(() => focusMergeButton(tries - 1));
}

export function MergePlaces({
  id,
  otherId,
  returnFocus,
  onClose,
}: {
  id: string;
  /** The other Place, picked already (a pair the sidebar lists). */
  otherId?: string;
  /** Where the focus goes on closing, else the page's Merge button. */
  returnFocus?: (merged: boolean) => void;
  onClose: () => void;
}) {
  const s = useStore();
  const t = useT();
  const self = s.docsById.get(id);
  const [other, setOther] = useState<DocSummary | null>(
    () => (otherId && s.docsById.get(otherId)) || null,
  );
  // What the box last had picked: typing over it lets `other` go, and the
  // text typed stays.
  const [picked, setPicked] = useState(other?.title ?? "");
  // The Merge was made: told to `returnFocus`.
  const merged = useRef(false);
  const [keepOther, setKeepOther] = useState(false);
  const [preview, setPreview] = useState<MergePreview | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [choices, setChoices] = useState<Record<string, MergeSide>>({});
  const [busy, setBusy] = useState(false);
  // A new preview for changed choices is on its way: the one shown may list
  // other files, so Merge waits for it.
  const [asking, setAsking] = useState(false);
  // The preview for the choices made failed: the one shown is for others,
  // so its files are not listed and Merge waits for a new choice.
  const [outdated, setOutdated] = useState(false);
  // A failed Merge left files changed: merging again would add the text
  // twice, so this dialog can only be closed.
  const [partly, setPartly] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  // After a failed Merge the focus is on the Merge button, once the write
  // has ended.
  const refocus = useRef(false);
  useEffect(() => {
    if (!busy && refocus.current) {
      refocus.current = false;
      (partly ? cancelRef : confirmRef).current?.focus();
    }
  }, [busy, partly]);

  const keep = keepOther ? other?.id : id;
  const gone = keepOther ? id : other?.id;
  // The preview asked for now; an older one that answers late is dropped.
  const asked = useRef("");
  useEffect(() => {
    setPreview(null);
    setFailed(null);
    setChoices({});
    setAsking(false);
    setOutdated(false);
    // An answer still on its way is for a Place no longer picked.
    asked.current = "";
    if (!keep || !gone) return;
    const key = `${keep}\u0000${gone}`;
    asked.current = key;
    // Unsaved typing on either page is on disk before the files are read.
    flushPending()
      .then(() => api.mergePreview(keep, gone))
      .then((p) => asked.current === key && setPreview(p))
      .catch((e) => asked.current === key && setFailed(String(e)));
  }, [keep, gone]);

  // Which Border file goes depends on the choices: the files listed follow
  // them. The preview shown stays until the new one answers.
  useEffect(() => {
    if (!keep || !gone || Object.keys(choices).length === 0) return;
    const key = `${keep}\u0000${gone}\u0000${JSON.stringify(choices)}`;
    asked.current = key;
    setAsking(true);
    setFailed(null);
    api
      .mergePreview(keep, gone, choices)
      .then((p) => {
        if (asked.current !== key) return;
        setPreview(p);
        setOutdated(false);
      })
      .catch((e) => {
        if (asked.current !== key) return;
        setFailed(String(e));
        setOutdated(true);
      })
      .finally(() => asked.current === key && setAsking(false));
    // Only a new choice asks again; a new pair resets the choices above.
  }, [choices]);

  const close = useCallback(() => {
    // While the files are written the dialog stays: closing would hide how
    // the Merge ended.
    if (busy) return;
    // A Cancel while the preview loads drops the answer.
    asked.current = "";
    onClose();
  }, [onClose, busy]);

  const merge = async () => {
    if (!preview || preview.refused || busy || asking || outdated || partly) return;
    setBusy(true);
    let done: MergeOutcome;
    try {
      await flushPending();
      done = await api.mergePlaces(preview.keep.id, preview.other.id, choices);
    } catch (e) {
      // The engine put back everything it had written.
      setFailed(t.merge.failed(String(e)));
      refocus.current = true;
      setBusy(false);
      return;
    }
    if (done.kind === "partly") {
      setFailed(t.merge.partly(done.left.map((f) => `${f.title} (${f.path})`), done.error));
      setPartly(true);
      refocus.current = true;
      setBusy(false);
      announce(
        done.left,
        done.left.filter((f) => f.path.endsWith(".canvas")).map((f) => f.id),
      ).catch((e) => toast.error(String(e)));
      return;
    }
    merged.current = true;
    onClose();
    if (done.kept.id !== id) s.openDoc(done.kept.id);
    const changed = [...done.undo.written.map((w) => w.file), done.undo.removed.file];
    const boards = done.undo.boards.map((w) => w.file.id);
    toast(t.merge.done(preview.other.title, done.kept.title), {
      action: {
        label: t.undo,
        onClick: () => {
          // Typing not saved yet on a page the Merge wrote is on disk first,
          // so Undo sees that the file changed and leaves it alone.
          flushPending()
            .then(() => api.undoMerge(done.undo))
            .then(async (r) => {
              const titles = (files: MergeFile[]) => files.map((f) => f.title);
              if (r.failed.length) toast.error(t.merge.undone_failed(titles(r.failed)));
              if (r.skipped.length) toast(t.merge.undone_skipped(titles(r.skipped)));
              else if (!r.failed.length) toast(t.undone);
              await announce(changed, boards);
            })
            .catch((e) => toast.error(String(e)));
        },
      },
    });
    // The Merge is written whatever this says: a refresh that fails is
    // reported on its own.
    announce(changed, boards).catch((e) => toast.error(String(e)));
  };

  /** The lists and the open pages read the files the Merge wrote again. */
  const announce = async (files: MergeFile[], boards?: string[]) => {
    await s.refresh();
    await s.announceChanged(
      files.map((f) => f.id),
      boards,
    );
  };

  const loading = !!other && !preview && !failed;
  // Duplicates often share a title: their files tell them apart.
  const alike = !!self && !!other && self.title.toLowerCase() === other.title.toLowerCase();
  return (
    <Shell
      title={t.merge.title}
      description={t.merge.intro}
      onClose={close}
      // While the files are written the dialog stays, as Cancel and Escape do.
      showCloseButton={!busy}
      onCloseAutoFocus={(e) => {
        // Back on the button that opened it, on the page kept: after a
        // Merge, that may be another page's.
        e.preventDefault();
        if (returnFocus) returnFocus(merged.current);
        else focusMergeButton();
      }}
      // At phone width the dialog fills the screen, clear of the notch and
      // the home bar (the app's insets, src/index.css); everywhere, the
      // middle scrolls and the buttons stay in view.
      className={cn(
        "flex max-h-[calc(100dvh-2rem)] flex-col sm:max-w-lg",
        "max-sm:top-0 max-sm:left-0 max-sm:h-dvh max-sm:max-h-dvh max-sm:w-full max-sm:max-w-full",
        "max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none",
        "max-sm:pt-[calc(var(--safe-top)+1rem)] max-sm:pr-[calc(var(--safe-right)+1rem)]",
        "max-sm:pb-[calc(var(--safe-bottom)+1rem)] max-sm:pl-[calc(var(--safe-left)+1rem)]",
        "max-sm:[&>[data-slot=dialog-close]]:top-[calc(var(--safe-top)+0.5rem)]",
        "max-sm:[&>[data-slot=dialog-close]]:right-[calc(var(--safe-right)+0.5rem)]",
      )}
    >
      <div
        data-testid="merge-dialog"
        className="thin-scroll -mx-1 min-h-0 flex-1 space-y-4 overflow-y-auto px-1"
      >
        <section className="min-w-0 space-y-1.5">
          <h3 className="text-xs font-medium text-muted-foreground">{t.merge.other}</h3>
          <DocPicker
            types={PLACE}
            value={picked}
            testId="merge-other"
            placeholder={t.merge.search}
            filter={(d) => d.id !== id}
            aliases
            inlineList
            autoFocus
            onChange={(_, d) => {
              // Typed over: no Place is chosen until one is picked again, so
              // Merge never deletes a page the box no longer names.
              setOther(d ?? null);
              if (d) setPicked(d.title);
              setKeepOther(false);
            }}
          />
        </section>
        {other && self && (
          <section className="min-w-0 space-y-1.5">
            <h3 className="text-xs font-medium text-muted-foreground">{t.merge.keep}</h3>
            <ToggleGroup
              type="single"
              value={keepOther ? "other" : "this"}
              onValueChange={(v) => v && setKeepOther(v === "other")}
              variant="outline"
              size="sm"
              spacing={1}
              className="flex-wrap justify-start"
            >
              <ToggleGroupItem
                value="this"
                data-testid="merge-keep-this"
                className="h-auto min-h-8 max-w-full whitespace-normal break-words data-[state=on]:bg-accent"
              >
                <KeepLabel page={self} withPath={alike} />
              </ToggleGroupItem>
              <ToggleGroupItem
                value="other"
                data-testid="merge-keep-other"
                className="h-auto min-h-8 max-w-full whitespace-normal break-words data-[state=on]:bg-accent"
              >
                <KeepLabel page={other} withPath={alike} />
              </ToggleGroupItem>
            </ToggleGroup>
          </section>
        )}
        {loading && (
          <p
            data-testid="merge-loading"
            role="status"
            className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground"
          >
            <Loader2 className="size-4 shrink-0 animate-spin" />
            <span className="min-w-0">{t.merge.loading}</span>
          </p>
        )}
        {preview?.refused && (
          <p
            data-testid="merge-refused"
            role="alert"
            className="min-w-0 break-words text-sm text-destructive"
          >
            {t.merge.refused(
              preview.refused.title,
              // The name as written in the file, where it is corrected.
              preview.refused.property === "location" ? "lat, lon" : preview.refused.property,
            )}
          </p>
        )}
        {failed && (
          <p data-testid="merge-error" role="alert" className="min-w-0 break-words text-sm text-destructive">
            {failed}
          </p>
        )}
        {preview && !partly && preview.conflicts.length > 0 && (
          <Conflicts
            preview={preview}
            choices={choices}
            onChoose={(name, side) => setChoices((c) => ({ ...c, [name]: side }))}
          />
        )}
        {preview && !preview.refused && !outdated && !partly && (
          <section className="min-w-0 space-y-1.5">
            <h3 className="text-xs font-medium text-muted-foreground">
              {t.merge.files(preview.files.length)}
            </h3>
            <ul data-testid="merge-files" className="space-y-1 rounded-md border p-2 text-sm">
              {preview.files.map((f) => (
                <li key={f.path} data-testid="merge-file" data-change={f.change} className="min-w-0">
                  <div className="break-words">{f.title}</div>
                  <div className="text-xs break-all text-muted-foreground">{f.path}</div>
                  <div className="break-words text-xs text-muted-foreground">
                    {changeLabel(t, f.change)}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      <DialogFooter
        className={cn(
          "shrink-0",
          // Its band reaches the screen's edges, its buttons clear of the insets.
          "max-sm:-mr-[calc(var(--safe-right)+1rem)] max-sm:-mb-[calc(var(--safe-bottom)+1rem)] max-sm:-ml-[calc(var(--safe-left)+1rem)]",
          "max-sm:pr-[calc(var(--safe-right)+1rem)] max-sm:pb-[calc(var(--safe-bottom)+1rem)] max-sm:pl-[calc(var(--safe-left)+1rem)]",
        )}
      >
        <Button
          variant="outline"
          className="h-auto min-h-8"
          ref={cancelRef}
          data-testid="merge-cancel"
          disabled={busy}
          onClick={close}
        >
          {t.cancel}
        </Button>
        <Button
          ref={confirmRef}
          data-testid="merge-confirm"
          className="h-auto min-h-8 aria-disabled:opacity-50"
          // While it writes the button keeps the focus it was clicked with,
          // so the focus stays in the dialog; it does nothing until then.
          disabled={!preview || !!preview.refused || asking || outdated || partly}
          aria-disabled={busy || undefined}
          onClick={merge}
        >
          {t.merge.confirm}
        </Button>
      </DialogFooter>
    </Shell>
  );
}

function KeepLabel({ page, withPath }: { page: DocSummary; withPath: boolean }) {
  const t = useT();
  return (
    <span className="min-w-0">
      {t.merge.keep_this(page.title)}
      {withPath && <span className="block text-xs break-all text-muted-foreground">{page.path}</span>}
    </span>
  );
}

function changeLabel(t: Dict, change: MergeChange): string {
  switch (change) {
    case "kept":
      return t.merge.change_kept;
    case "removed":
      return t.merge.change_removed;
    case "links":
      return t.merge.change_links;
  }
}

/** The values both pages set differently, each with its two choices. */
function Conflicts({
  preview,
  choices,
  onChoose,
}: {
  preview: MergePreview;
  choices: Record<string, MergeSide>;
  onChoose: (name: string, side: MergeSide) => void;
}) {
  const t = useT();
  const labels = t.property_labels as Record<string, string>;
  const label = useMemo(
    () => (c: MergeConflict) => (c.name === "location" ? t.merge.location : (labels[c.name] ?? c.name)),
    [t, labels],
  );
  return (
    <section data-testid="merge-conflicts" className="min-w-0 space-y-2">
      <h3 className="text-xs font-medium text-muted-foreground">{t.merge.values}</h3>
      {preview.conflicts.map((c) => (
        <div key={c.name} data-testid="merge-conflict" data-name={c.name} className="min-w-0 space-y-1">
          <div className="text-sm font-medium break-words">{label(c)}</div>
          <ToggleGroup
            type="single"
            value={choices[c.name] ?? "kept"}
            onValueChange={(v) => v && onChoose(c.name, v as MergeSide)}
            variant="outline"
            size="sm"
            spacing={1}
            className="flex-wrap justify-start"
            aria-label={label(c)}
          >
            {(["kept", "other"] as const).map((side) => (
              <ToggleGroupItem
                key={side}
                value={side}
                data-testid={`merge-choose-${side}`}
                className="h-auto min-h-8 max-w-full whitespace-normal break-words data-[state=on]:bg-accent"
              >
                {side === "kept" ? c.kept : c.other}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          {c.name === "location" && (
            <p data-testid="merge-other-site" className="min-w-0 break-words text-xs text-muted-foreground">
              {t.merge.other_site}
            </p>
          )}
        </div>
      ))}
    </section>
  );
}
