// Places on a Character's Hub, Characters here on a Place's (spec #363): one
// row per Place or Character, merged from the Character's own `places`, their
// birth and death Places, and Events naming both (`hubTies`), with Add Place /
// Add Character and a × on the ties named in `places`. Both sides write the Character's `places`:
// on a Place's Hub that is another page's file, through `editFrontmatter`,
// so typing in that Character's own Pane is saved first and kept. On a
// Character's Hub, Show on map follows their Places on the Map (spec #545),
// shown only when they have one.
import { useMemo, useState } from "react";
import { CircleAlert, MapPin, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { api, type DocSummary, type DocumentPayload } from "@/lib/api";
import type { FrontmatterEdit } from "@/lib/editFrontmatter";
import { splitFrontmatter } from "@/lib/frontmatter";
import { readTies } from "@/lib/tieList";
import { hubTieRemovable, hubTies, withPlace, withoutPlace, type HubTie } from "@/lib/ties";
import { useNames } from "@/lib/useNames";
import { useQuery } from "@/lib/useQuery";
import { useStore } from "@/lib/store";
import { useTieWrite } from "@/lib/useTieWrite";
import { propertyLabel, useT } from "@/i18n";
import { DocLink } from "@/components/DocLink";
import { PanelTitle } from "@/components/Field";
import { IconButton, REMOVE_BUTTON } from "@/components/IconButton";
import { PickerShell } from "@/components/PickerShell";
import { CharacterPicker, PlacePicker } from "@/components/TieSection";
import { Button } from "@/components/ui/button";

/**
 * The Hub's ties section, shown even when empty (its heading and Add button).
 * `fm` is the Hub page's live front matter: on a Character's Hub, whether
 * their `places` can be read back decides whether Add and × can write.
 *
 * Test ids: `hub-ties` the section, `hub-tie` each row (`data-id`,
 * `data-lifelong`), `hub-tie-remove` its ×, `hub-tie-lifelong`,
 * `hub-tie-life` (`data-kind` born or died, its Date as written in
 * `hub-tie-life-date`) and `hub-tie-event` the ways it holds, `hub-ties-add` the button,
 * `hub-ties-picker` the open picker, `hub-ties-unreadable` the reason Add is
 * off, `character-show-on-map` a Character's Show on map.
 */
export function HubTiesSection({ doc, fm }: { doc: DocumentPayload; fm: string }) {
  const t = useT();
  const s = useStore();
  const names = useNames();
  const [open, setOpen] = useState(false);
  const { busy, write: writeTie } = useTieWrite();
  const id = doc.summary.id;
  const isPlace = doc.summary.type === "place";
  const { data } = useQuery({
    key: [id, doc.summary.mtime],
    deps: { types: ["character", "place", "event"] },
    fetch: () => api.placeTies(id),
  });
  // The rows follow what the engine has indexed, so a write that fails leaves them as they were.
  const rows = useMemo(() => hubTies(data ?? [], id), [data, id]);
  const exclude = useMemo(() => new Set(rows.filter(hubTieRemovable).map((r) => r.other.id)), [rows]);
  // A Place holds no `places` of its own: each Character's is checked as it is written.
  const readable =
    isPlace || (readTies(fm, "places").readable && readTies(splitFrontmatter(doc.text).fm, "places").readable);

  /** Edit the `places` of Character `character`, saying so when they cannot be read back. */
  const write = (character: DocSummary, edit: FrontmatterEdit) =>
    void writeTie(character.id, edit).then((outcome) => {
      if (outcome === "unreadable") {
        toast.error(t.ties_edit.places_unreadable(character.label), { id: "tie-save-failed" });
      }
    });

  const pick = (d: DocSummary) => {
    setOpen(false);
    if (isPlace) write(d, (f) => withPlace(f, doc.summary, s.docs));
    else write(doc.summary, (f) => withPlace(f, d, s.docs));
  };
  const remove = (r: HubTie) => {
    if (isPlace) write(r.other, (f) => withoutPlace(f, id, s.docs, names));
    else write(doc.summary, (f) => withoutPlace(f, r.other.id, s.docs, names));
  };

  const label = isPlace ? t.ties_edit.add_character : t.ties_edit.add_place;
  return (
    <section data-testid="hub-ties" className="min-w-0">
      <PanelTitle className="mb-3">{isPlace ? t.ties_characters : t.ties_places}</PanelTitle>
      {rows.length > 0 && (
        <ul className="mb-2 min-w-0 space-y-1">
          {rows.map((r) => (
            <li
              key={r.other.id}
              data-testid="hub-tie"
              data-id={r.other.id}
              data-lifelong={r.lifelong ? "true" : "false"}
              className="flex min-w-0 flex-wrap items-center"
            >
              <DocLink doc={r.other} wrap className="w-auto min-w-0 flex-1" />
              {hubTieRemovable(r) && readable && (
                <IconButton
                  label={t.ties_edit.remove(r.other.label)}
                  size="icon-xs"
                  data-testid="hub-tie-remove"
                  className={REMOVE_BUTTON}
                  disabled={busy}
                  onClick={() => remove(r)}
                >
                  <X />
                </IconButton>
              )}
              <ul className="ml-6 min-w-0 basis-full space-y-0.5 text-xs text-muted-foreground">
                {r.lifelong && (
                  <li data-testid="hub-tie-lifelong" className="px-2">
                    {t.tie_lifelong}
                  </li>
                )}
                {r.life.map((l) => (
                  // Changed in the Dates row of the Character's Hub, never here.
                  <li
                    key={l.kind}
                    data-testid="hub-tie-life"
                    data-kind={l.kind}
                    className="min-w-0 px-2 break-words"
                  >
                    {propertyLabel(l.kind, t)}
                    {l.date && (
                      <>
                        {" · "}
                        <span data-testid="hub-tie-life-date">{l.date}</span>
                      </>
                    )}
                  </li>
                ))}
                {r.events.map((e) => (
                  <li key={e.id} data-testid="hub-tie-event" className="min-w-0">
                    <DocLink doc={e} wrap className="py-0.5 text-xs" />
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
      {!readable && (
        <p
          data-testid="hub-ties-unreadable"
          className="mb-2 flex min-w-0 items-start gap-1.5 text-sm text-muted-foreground"
        >
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0 break-words">{t.ties_edit.unreadable(propertyLabel("places", t))}</span>
        </p>
      )}
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <PickerShell
          label={label}
          testId="hub-ties-picker"
          open={open}
          onOpenChange={setOpen}
          disabled={!readable || busy}
          trigger={
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="hub-ties-add"
              disabled={!readable || busy}
              className="h-auto min-h-7 max-w-full text-left whitespace-normal"
            >
              <Plus />
              {label}
            </Button>
          }
        >
          <div className="grid min-w-0 gap-2">
            {isPlace ? <CharacterPicker exclude={exclude} onPick={pick} /> : <PlacePicker exclude={exclude} onPick={pick} page={id} />}
          </div>
        </PickerShell>
        {/* Their birth, Events and death in date order, and the Places of their
            whole life: none of them, nothing to follow. */}
        {!isPlace && rows.length > 0 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="character-show-on-map"
            className="h-auto min-h-7 max-w-full text-left whitespace-normal"
            onClick={s.openViewOnClick({ kind: "map", show: { character: id } })}
          >
            <MapPin />
            {t.show_on_map}
          </Button>
        )}
      </div>
    </section>
  );
}
