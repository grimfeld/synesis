import { useT } from "@/i18n";
import type { DocSummary } from "@/lib/api";
import type { KnownPlaces } from "@/lib/map";
import { Button } from "@/components/ui/button";

/**
 * "You already have this Place: Éphèse" (PLAN §43): the Places of the Vault
 * known by the name typed (`knownPlaces`), each with a button that opens it.
 * When Bible places share the name it says the Vault has one of them. It
 * only informs: creating a second Place still works.
 *
 * The live region is always there, so a screen reader hears the notice when
 * it appears. Its text wraps; nothing in it is wider than its box.
 *
 * Test ids: `place-known` (the region), `place-known-place` (`data-id`, the
 * Place's ID), `place-known-open`.
 */
export function KnownPlaceNotice({ known, onOpen }: { known: KnownPlaces; onOpen: (doc: DocSummary) => void }) {
  const t = useT();
  return (
    <div role="status" data-testid="place-known" className="min-w-0">
      {known.docs.length > 0 && (
        <div className="mb-2 grid min-w-0 gap-1.5 rounded-md border bg-muted/40 p-2 text-sm">
          {known.docs.map((d) => (
            <div key={d.id} data-testid="place-known-place" data-id={d.id} className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1 break-words">
                {known.shared ? t.place_known_one(d.title) : t.place_known(d.title)}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-auto min-h-8 whitespace-normal"
                data-testid="place-known-open"
                onClick={() => onOpen(d)}
              >
                {t.place_known_open}
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * After a Place is opened from a dialog, the focus goes to its title on its
 * page once the page shows it, rather than back to `<body>`. Gives up after
 * about two seconds (a page that never opens keeps the focus where it was).
 * `page` is what holds the title: a Hub's header unless said otherwise.
 * With `title` null, the title in `page` whatever it says, for a `page`
 * that names the one page by its id.
 */
export function focusOpenedTitle(title: string | null, page = "[data-testid=hub-header]") {
  let frames = 120;
  const find = () =>
    [...document.querySelectorAll<HTMLTextAreaElement>(`${page} [data-testid=doc-title]`)].find(
      (el) => title === null || el.value === title,
    );
  const tick = () => {
    const el = find();
    if (el) el.focus();
    else if (--frames > 0) requestAnimationFrame(tick);
  };
  tick();
}
