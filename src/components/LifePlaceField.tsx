// Where a Character was born or died (spec #355), beside that Date on their
// Hub: a quiet "Add Place", then the Place, changed or cleared. It writes
// `born_place` / `died_place` (`withLifePlace`), never the Date.
import { useMemo, useState } from "react";
import { MapPin, X } from "lucide-react";
import { toast } from "sonner";
import type { DocSummary, DocumentPayload } from "@/lib/api";
import { splitFrontmatter } from "@/lib/frontmatter";
import { readTies, tieRows } from "@/lib/tieList";
import { LIFE_DATES, withLifePlace, type LifeDate } from "@/lib/ties";
import { useNames } from "@/lib/useNames";
import { useStore } from "@/lib/store";
import { useTieWrite } from "@/lib/useTieWrite";
import { propertyLabel, useT } from "@/i18n";
import { TypeDot } from "@/components/DocLink";
import { IconButton, REMOVE_BUTTON } from "@/components/IconButton";
import { PickerShell } from "@/components/PickerShell";
import { PlacePicker } from "@/components/TieSection";
import { Button } from "@/components/ui/button";

/**
 * The Place of the Date `date` on the Character `doc`: the saved one, a link
 * to it with its ×, and the button opening #346's Place picker (search, the
 * bundled place lookup, a bottom Sheet on a phone). Shown only where the
 * Dates section offers it (`lifePlaceDates`): a value that is not one link to
 * a Place stays in Properties, as written.
 *
 * Test ids: `life-place-<date>` the group, `-row` the Place (`data-id`),
 * `-remove` its ×, `-add` the button, `-picker` the open picker.
 */
export function LifePlaceField({ doc, date }: { doc: DocumentPayload; date: LifeDate }) {
  const t = useT();
  const s = useStore();
  const names = useNames();
  const [open, setOpen] = useState(false);
  const { busy, write } = useTieWrite();
  const key = LIFE_DATES[date];
  const testId = `life-place-${date}`;
  // The Place follows the saved file, so a write that fails leaves it as it was.
  const place = useMemo(() => {
    const read = readTies(splitFrontmatter(doc.text).fm, key);
    if (!read.readable || read.entries.length !== 1) return null;
    return tieRows(read.entries, "place", s.docs, names)[0].doc ?? null;
  }, [doc.text, key, s.docs, names]);

  const set = (d: DocSummary | null) =>
    void write(doc.summary.id, (f) => withLifePlace(f, date, d, s.docs)).then((outcome) => {
      if (outcome === "unreadable") {
        toast.error(t.ties_edit.unreadable(propertyLabel(key, t)), { id: "tie-save-failed" });
      }
    });
  const label = place ? t.ties_edit.change_place : t.ties_edit.add_place;

  return (
    <div
      role="group"
      aria-label={propertyLabel(key, t)}
      data-testid={testId}
      className="flex max-w-full min-w-0 flex-wrap items-center gap-1"
    >
      {place && (
        <span data-testid={`${testId}-row`} data-id={place.id} className="inline-flex max-w-full min-w-0 items-center">
          <button
            type="button"
            onClick={s.openDocOnClick(place.id)}
            title={place.path}
            className="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-full border bg-background px-2.5 py-0.5 text-left text-sm transition-colors hover:bg-accent hover:text-accent-foreground"
          >
            <TypeDot type="place" />
            <span className="min-w-0 break-words">{place.label}</span>
          </button>
          <IconButton
            label={t.ties_edit.remove(place.label)}
            size="icon-xs"
            data-testid={`${testId}-remove`}
            className={REMOVE_BUTTON}
            disabled={busy}
            onClick={() => set(null)}
          >
            <X />
          </IconButton>
        </span>
      )}
      <PickerShell
        label={label}
        testId={`${testId}-picker`}
        open={open}
        onOpenChange={setOpen}
        disabled={busy}
        trigger={
          <Button
            type="button"
            size="xs"
            variant="ghost"
            data-testid={`${testId}-add`}
            disabled={busy}
            className="h-auto min-h-6 max-w-full text-left whitespace-normal text-muted-foreground"
          >
            <MapPin />
            {label}
          </Button>
        }
      >
        <div className="grid min-w-0 gap-2">
          <PlacePicker
            page={doc.summary.id}
            exclude={new Set(place ? [place.id] : [])}
            onPick={(d) => {
              setOpen(false);
              set(d);
            }}
          />
        </div>
      </PickerShell>
    </div>
  );
}
