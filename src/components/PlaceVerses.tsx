// The verses that name a Place, on its page (spec #502), read from the bundled
// list of Bible places through the Place's `bible_place` ID. They are not
// Mentions: a verse is marked when a document of the Vault cites it, and that
// is all the Vault has to do with them.
import { useId, useMemo, useState } from "react";
import { Check, ChevronRight } from "lucide-react";
import { cn } from "cn";
import { api, type BookVerses, type DocumentPayload, type PlaceVerse } from "@/lib/api";
import { useQuery } from "@/lib/useQuery";
import { useStore } from "@/lib/store";
import { useFormat, useT } from "@/i18n";
import { PanelTitle } from "@/components/Field";

/** Up to this many verses in all, the Books start open. */
const SHORT_LIST = 20;

/**
 * No section for a Place with no ID, or whose entry has no verses. Give it the
 * Place's ID as `key`: which Books are open is the page's own.
 *
 * Test ids: `place-verses` the section, `place-verses-book` a Book's button,
 * `place-verse` a verse (`data-verse` as `book:chapter.verse`, `data-cited`),
 * `place-verses-legend` what the mark means.
 */
export function PlaceVerses({ doc }: { doc: DocumentPayload }) {
  const t = useT();
  const { number } = useFormat();
  const id = typeof doc.frontmatter.bible_place === "string" ? doc.frontmatter.bible_place.trim() : "";
  const { data } = useQuery({
    key: [id],
    // Any document can come to cite one of them.
    deps: { any: true },
    fetch: async () => ({ id, books: await api.placeVerses(id) }),
    enabled: id !== "",
  });
  // The Books the user opened or closed; the others follow the list's length.
  const [toggled, setToggled] = useState<ReadonlyMap<number, boolean>>(new Map());

  if (!id || data?.id !== id || data.books.length === 0) return null;
  const { books } = data;
  const total = books.reduce((n, b) => n + b.verses.length, 0);
  const isOpen = (book: number) => toggled.get(book) ?? total <= SHORT_LIST;

  return (
    <section data-testid="place-verses" className="min-w-0 space-y-2">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
        <PanelTitle>{t.place_verses.title}</PanelTitle>
        <span className="text-xs text-muted-foreground">{t.place_verses.count(total, number(total))}</span>
      </div>
      <p className="text-xs text-muted-foreground">{t.place_verses.translations}</p>
      {books.some((b) => b.verses.some((v) => v.cited)) && (
        <p data-testid="place-verses-legend" className="flex min-w-0 items-start gap-1 text-xs text-muted-foreground">
          <Check className="mt-0.5 size-3 shrink-0" aria-hidden />
          <span className="min-w-0">{t.place_verses.legend}</span>
        </p>
      )}
      <ul className="min-w-0 space-y-0.5">
        {books.map((b) => (
          <BookRow
            key={b.book}
            entry={b}
            open={isOpen(b.book)}
            onToggle={() => setToggled(new Map(toggled).set(b.book, !isOpen(b.book)))}
          />
        ))}
      </ul>
    </section>
  );
}

/** A Book's button with its count and, when open, its verses by Chapter. */
function BookRow({ entry, open, onToggle }: { entry: BookVerses; open: boolean; onToggle: () => void }) {
  const t = useT();
  const s = useStore();
  const { number } = useFormat();
  const listId = useId();
  const name = s.books.find((b) => b.number === entry.book)?.name ?? String(entry.book);
  const chapters = useMemo(() => {
    const by = new Map<number, PlaceVerse[]>();
    for (const v of entry.verses) by.set(v.chapter, [...(by.get(v.chapter) ?? []), v]);
    return [...by];
  }, [entry]);

  return (
    <li className="min-w-0">
      <button
        type="button"
        data-testid="place-verses-book"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        className="flex min-h-7 w-full min-w-0 items-center gap-1.5 rounded-md px-1 text-left text-sm transition-colors hover:bg-accent"
        onClick={onToggle}
      >
        <ChevronRight
          className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")}
          aria-hidden
        />
        <span className="min-w-0 break-words">{name}</span>
        <span className="text-xs text-muted-foreground tabular-nums" aria-hidden>
          {number(entry.verses.length)}
        </span>
        <span className="sr-only">{t.place_verses.count(entry.verses.length, number(entry.verses.length))}</span>
      </button>
      {open && (
        <ul id={listId} className="flex min-w-0 flex-wrap gap-x-4 gap-y-1 py-1 pl-6">
          {chapters.map(([chapter, verses]) => (
            <li key={chapter} className="flex min-w-0 flex-wrap items-center gap-0.5 text-xs tabular-nums">
              <span className="text-muted-foreground" aria-hidden>
                {chapter}:
              </span>
              {verses.map((v) => {
                const label = `${name} ${chapter}:${v.verse}`;
                const said = v.cited ? t.place_verses.cited(label) : label;
                return (
                  <button
                    key={v.verse}
                    type="button"
                    data-testid="place-verse"
                    data-verse={`${entry.book}:${chapter}.${v.verse}`}
                    data-cited={v.cited || undefined}
                    aria-label={said}
                    title={said}
                    className={cn(
                      "flex h-6 min-w-6 items-center justify-center gap-0.5 rounded-md px-1 hover:bg-accent hover:underline",
                      v.cited && "bg-muted font-semibold",
                    )}
                    onClick={() => void s.openScripture(entry.book, chapter, v.verse)}
                  >
                    {v.cited && <Check className="size-3 shrink-0" aria-hidden />}
                    {v.verse}
                  </button>
                );
              })}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
