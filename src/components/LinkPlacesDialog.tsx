import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useLang, useT } from "@/i18n";
import { api, type Lang, type PlaceLink } from "@/lib/api";
import { chosenPicks, initialPicks, pickChoice, tickPlace, type Picks } from "@/lib/linkPlaces";
import { placeRow } from "@/lib/map";
import { focusPane } from "@/lib/focusPane";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { PlaceRowText } from "@/components/PlaceRowText";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { Shell } from "./Dialogs";

/** "Hebron, Jericho and Bethel", in the app's language. */
const listOf = (lang: Lang, titles: string[]) => new Intl.ListFormat(lang, { type: "conjunction" }).format(titles);

/**
 * Link my Places to the Bible places list (PLAN §50): every Place without an
 * ID that the list has a match for (or only `ids`), shown before anything is
 * written. A Place whose name fits and whose position is close is ticked;
 * a shared name, or a position missing or far off, shows the choices with
 * their verses, nothing ticked, and the user picks one or none. Confirming
 * adds the ID and only what each Place is missing (the engine's
 * `link_places`); a toast says how many were linked and skipped, and names a
 * Place linked without its Aliases (a list it cannot add to without
 * rewriting it), with Undo for as long as it shows, which
 * leaves a file changed since alone and names it. Cancel writes nothing.
 *
 * The review names every document it would touch, so it is the confirmation
 * a batch write asks for (ADR 0011). It fills the screen on a phone; the
 * count and the buttons stay in view while the list scrolls.
 *
 * Test ids: `link-places`, `link-places-loading`, `link-places-none`,
 * `link-places-error`, `link-places-count`, `link-places-list`, `link-place`
 * (`data-id`, the Place's ID), `link-place-tick`, `link-place-choice`
 * (`data-id`, the Bible place's ID), `link-places-confirm`, `link-places-cancel`.
 */
export function LinkPlacesDialog({ ids, onClose }: { ids?: string[]; onClose: () => void }) {
  const t = useT();
  const lang = useLang();
  const s = useStore();
  const { books, announceChanged } = s;
  const [links, setLinks] = useState<PlaceLink[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picks, setPicks] = useState<Picks>({});
  // Where the focus goes back to: what opened the review, when it is still
  // there, else the Pane in use.
  const opener = useRef<Element | null>(typeof document === "undefined" ? null : document.activeElement);
  useEffect(() => {
    let alive = true;
    api
      .placeLinks(ids ?? null)
      .then((l) => {
        if (!alive) return;
        setLinks(l);
        setPicks(initialPicks(l));
      })
      .catch((e) => alive && setError(String(e)));
    return () => {
      alive = false;
    };
  }, [ids]);
  const chosen = useMemo(() => (links ? chosenPicks(links, picks) : []), [links, picks]);

  const undo = (linked: Awaited<ReturnType<typeof api.linkPlaces>>["linked"]) => {
    // The toast's button goes, and the toast does not always hand the focus back: the Pane in use takes it.
    focusPane();
    api
      .undoLinkPlaces(linked)
      .then((u) => {
        toast(u.kept.length ? t.link_places_kept(u.kept.length, listOf(lang, u.kept.map((k) => k.title))) : t.undone, {
          id: "link-places-undo",
        });
        return announceChanged(u.restored);
      })
      .catch(console.error);
  };

  const link = () => {
    if (chosen.length === 0) return;
    onClose();
    api
      .linkPlaces(chosen)
      .then((r) => {
        const titles = (places: { title: string }[]) => listOf(lang, places.map((p) => p.title));
        const msg = [
          t.link_places_done(r.linked.length),
          r.skipped.length ? t.link_places_skipped(r.skipped.length, titles(r.skipped)) : t.link_places_none_skipped,
          r.no_alias.length ? t.link_places_no_alias(r.no_alias.length, titles(r.no_alias)) : "",
        ]
          .filter(Boolean)
          .join(" ");
        toast(msg, {
          id: "link-places",
          action: r.linked.length ? { label: t.undo, onClick: () => undo(r.linked) } : undefined,
        });
        return announceChanged(r.linked.map((l) => l.id));
      })
      .catch((e) => {
        console.error(e);
        toast.error(t.link_places_failed, { id: "link-places" });
      });
  };

  const state = (testid: string, text: string, role?: string) => (
    <p data-testid={testid} role={role} className="min-w-0 break-words text-sm text-muted-foreground">
      {text}
    </p>
  );
  const middle = error
    ? state("link-places-error", error, "alert")
    : links === null
      ? state("link-places-loading", t.link_places_loading, "status")
      : links.length === 0
        ? state("link-places-none", t.link_places_none, "status")
        : (
          <ul
            data-testid="link-places-list"
            className="thin-scroll grid min-h-0 min-w-0 content-start gap-1.5 overflow-y-auto rounded-md border p-1.5"
          >
            {links.map((l) => (
              <LinkRow
                key={l.id}
                link={l}
                picked={picks[l.id] ?? null}
                books={books}
                lang={lang}
                onTick={(on) => setPicks((p) => tickPlace(p, l, on))}
                onPick={(id) => setPicks((p) => pickChoice(p, l, id))}
              />
            ))}
          </ul>
        );

  return (
    <Shell
      title={t.link_places}
      wide
      onClose={onClose}
      onCloseAutoFocus={(e) => {
        const back = opener.current;
        e.preventDefault();
        if (back instanceof HTMLElement && back.isConnected && back !== document.body) back.focus();
        // Opened from the Command list, whose box is gone: the Pane in use.
        else focusPane();
      }}
      // At phone width it fills the screen, clear of the notch and the home
      // bar (the app's insets, src/index.css), as Merge does.
      className={cn(
        "max-h-[calc(100dvh-2rem)] grid-rows-[auto_auto_minmax(0,1fr)_auto] max-sm:top-0 max-sm:left-0 max-sm:h-dvh max-sm:max-h-none max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none",
        "max-sm:pt-[calc(var(--safe-top)+1rem)] max-sm:pr-[calc(var(--safe-right)+1rem)]",
        "max-sm:pb-[calc(var(--safe-bottom)+1rem)] max-sm:pl-[calc(var(--safe-left)+1rem)]",
        "max-sm:[&>[data-slot=dialog-close]]:top-[calc(var(--safe-top)+0.5rem)]",
        "max-sm:[&>[data-slot=dialog-close]]:right-[calc(var(--safe-right)+0.5rem)]",
      )}
    >
      <div data-testid="link-places" className="grid min-w-0 gap-1">
        <p className="min-w-0 break-words text-sm text-muted-foreground">{t.link_places_body}</p>
        {links && links.length > 0 && (
          <p data-testid="link-places-count" role="status" className="min-w-0 break-words text-sm font-medium">
            {t.link_places_count(links.length, chosen.length)}
          </p>
        )}
      </div>
      {middle}
      <DialogFooter
        className={cn(
          "min-w-0 flex-wrap",
          // Its band reaches the screen's edges, its buttons clear of the insets.
          "max-sm:-mr-[calc(var(--safe-right)+1rem)] max-sm:-mb-[calc(var(--safe-bottom)+1rem)] max-sm:-ml-[calc(var(--safe-left)+1rem)]",
          "max-sm:pr-[calc(var(--safe-right)+1rem)] max-sm:pb-[calc(var(--safe-bottom)+1rem)] max-sm:pl-[calc(var(--safe-left)+1rem)]",
        )}
      >
        <Button
          type="button"
          variant="outline"
          data-testid="link-places-cancel"
          className="h-auto min-h-8 whitespace-normal"
          onClick={onClose}
        >
          {t.cancel}
        </Button>
        {links && links.length > 0 && (
          <Button
            type="button"
            data-testid="link-places-confirm"
            className="h-auto min-h-8 whitespace-normal"
            disabled={chosen.length === 0}
            onClick={link}
          >
            {t.link_places_confirm(chosen.length)}
          </Button>
        )}
      </DialogFooter>
    </Shell>
  );
}

/** One Place in the review: a tick, its title, and the Bible places it may be. */
function LinkRow({
  link,
  picked,
  books,
  lang,
  onTick,
  onPick,
}: {
  link: PlaceLink;
  picked: string | null;
  books: Parameters<typeof placeRow>[1];
  lang: Lang;
  onTick: (on: boolean) => void;
  onPick: (id: string) => void;
}) {
  const t = useT();
  const one = link.choices.length === 1;
  return (
    <li data-testid="link-place" data-id={link.id} className="grid min-w-0 gap-1 rounded-md p-1.5 hover:bg-muted/50">
      <label className="flex min-w-0 items-start gap-2">
        <input
          type="checkbox"
          data-testid="link-place-tick"
          className="mt-0.5 size-4 shrink-0"
          aria-label={t.link_places_tick(link.title)}
          checked={picked !== null}
          onChange={(e) => onTick(e.target.checked)}
        />
        <span className="min-w-0 break-words font-medium">{link.title}</span>
      </label>
      {!link.ticked && (
        <p className="min-w-0 break-words ps-6 text-xs text-muted-foreground">{t.link_places_doubt}</p>
      )}
      {one ? (
        <div className="flex min-w-0 ps-6 text-sm" data-testid="link-place-choice" data-id={link.choices[0].id}>
          <PlaceRowText row={placeRow(link.choices[0], books, lang)} />
        </div>
      ) : (
        <div role="radiogroup" aria-label={link.title} className="grid min-w-0 gap-1 ps-6">
          {link.choices.map((h) => (
            <label
              key={h.id}
              data-testid="link-place-choice"
              data-id={h.id}
              className="flex min-w-0 items-start gap-2 text-sm"
            >
              <input
                type="radio"
                name={`link-place-${link.id}`}
                className="mt-1 size-4 shrink-0"
                checked={picked === h.id}
                onChange={() => onPick(h.id)}
              />
              <PlaceRowText row={placeRow(h, books, lang)} />
            </label>
          ))}
        </div>
      )}
    </li>
  );
}
