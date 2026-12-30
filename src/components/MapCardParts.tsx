// The parts of a Place's card on the Map after its height (PLAN §45.3):
// the first lines of its page, the Events there, the Characters tied to it,
// how many documents mention it and in which Books, and the Journeys that stop
// there. Only what the Vault records (`cardContents` in lib/mapCard); a part
// with nothing in it is left out. A long part shows a few and "Show more".
// Every Event, Character and Journey named opens its page. An Event's mark
// opens the card with that Event highlighted and scrolled into view (#438).
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { CardContents } from "@/lib/mapCard";
import { scrollToShow, tieLine } from "@/lib/mapCard";
import { useFormat, useT } from "@/i18n";

/** How many rows a part shows before "Show more". */
export const CARD_FEW = 5;

export interface MapCardPartsProps {
  contents: CardContents;
  /** The first lines of the Place's page; empty or null when it has none, undefined while read. */
  excerpt: string | null | undefined;
  bookName: (n: number) => string;
  /** The Event whose mark opened the card: highlighted and shown, behind Show more too. */
  highlight?: string;
  /** Open a page named on the card. */
  onOpen: (id: string) => void;
}

const NAME = "min-h-6 min-w-0 break-words rounded px-1 py-0.5 text-left hover:bg-accent focus-visible:outline-2";

export function MapCardParts({ contents, excerpt, bookName, highlight, onOpen }: MapCardPartsProps) {
  const t = useT();
  const fmt = useFormat();
  const { events, characters, mentions, books, journeys } = contents;
  const lit = highlight ? events.findIndex((e) => e.doc.id === highlight) : -1;
  const litRow = useRef<HTMLLIElement>(null);
  useShown(litRow, lit < 0 ? null : highlight!);
  return (
    <>
      {excerpt && (
        <p data-testid="map-pin-card-excerpt" className="min-w-0 whitespace-pre-line break-words">
          {excerpt}
        </p>
      )}
      <Part
        part="events"
        title={t.map_card_events}
        open={lit >= CARD_FEW}
        rows={events.map((e, i) => ({
          key: e.doc.id,
          node: (
            <li
              key={e.doc.id}
              ref={i === lit ? litRow : undefined}
              data-testid="map-pin-card-event"
              data-id={e.doc.id}
              data-highlighted={i === lit ? "true" : undefined}
              className={"flex min-w-0 flex-col rounded" + (i === lit ? " bg-accent ring-1 ring-primary/40" : "")}
            >
              <button type="button" className={NAME} aria-current={i === lit ? "true" : undefined} onClick={() => onOpen(e.doc.id)}>
                {e.doc.label}
              </button>
              {(e.when || e.at) && (
                <span data-testid="map-pin-card-event-when" className="min-w-0 break-words px-1 text-muted-foreground">
                  {[e.when, e.at && t.map_card_tie.in(e.at.title)].filter(Boolean).join(" · ")}
                </span>
              )}
            </li>
          ),
        }))}
      />
      <Part
        part="characters"
        title={t.map_card_characters}
        rows={characters.map((c) => ({
          key: c.doc.id,
          node: (
            <li key={c.doc.id} data-testid="map-pin-card-character" data-id={c.doc.id} className="flex min-w-0 flex-col">
              <button type="button" className={NAME} onClick={() => onOpen(c.doc.id)}>
                {c.doc.label}
              </button>
              <ul className="ml-3 flex min-w-0 flex-col text-muted-foreground">
                {c.ways.map((w) =>
                  w.kind === "event" ? (
                    <li key={`event:${w.event.id}:${w.at?.id ?? ""}`} data-testid="map-pin-card-tie" data-kind="event" className="min-w-0">
                      <button
                        type="button"
                        data-testid="map-pin-card-tie-event"
                        data-id={w.event.id}
                        className={NAME}
                        onClick={() => onOpen(w.event.id)}
                      >
                        {w.event.label}
                      </button>
                      {w.at && <span className="break-words"> {t.map_card_tie.in(w.at.title)}</span>}
                    </li>
                  ) : (
                    <li key={`${w.kind}:${w.at?.id ?? ""}`} data-testid="map-pin-card-tie" data-kind={w.kind} className="min-w-0 break-words px-1">
                      {tieLine(w, t.map_card_tie)}
                    </li>
                  ),
                )}
              </ul>
            </li>
          ),
        }))}
      />
      {(mentions > 0 || books.length > 0) && (
        <div data-testid="map-pin-card-mentions" className="flex min-w-0 flex-col gap-1">
          {mentions > 0 && (
            <p data-testid="map-pin-card-mention-count" className="min-w-0 break-words">
              {t.map_card_mentions(mentions, fmt.number(mentions))}
            </p>
          )}
          <Part
            part="books"
            title={t.map_card_books}
            rows={books.map((n) => ({
              key: String(n),
              node: (
                <li key={n} data-testid="map-pin-card-book" data-book={n} className="min-w-0 break-words px-1">
                  {bookName(n)}
                </li>
              ),
            }))}
          />
        </div>
      )}
      <Part
        part="journeys"
        title={t.map_card_journeys}
        rows={journeys.map((j) => ({
          key: j.id,
          node: (
            <li key={j.id} data-testid="map-pin-card-journey" data-id={j.id} className="min-w-0">
              <button type="button" className={NAME} onClick={() => onOpen(j.id)}>
                {j.label}
              </button>
            </li>
          ),
        }))}
      />
    </>
  );
}

/**
 * One part: its title and rows, the first few of a long one with "Show more".
 * Once shown, the button goes, and the focus moves to the first row it
 * revealed (its first button, else the list), never to `<body>`.
 */
function Part({
  part,
  title,
  rows,
  open = false,
}: {
  part: string;
  title: string;
  rows: { key: string; node: ReactNode }[];
  /** Show every row, as Show more would: a row past the first few must be seen. */
  open?: boolean;
}) {
  const t = useT();
  const fmt = useFormat();
  const [shown, setAll] = useState(false);
  const all = shown || open;
  const list = useRef<HTMLUListElement>(null);
  const revealed = useRef(false);
  useEffect(() => {
    if (!all || !revealed.current) return;
    revealed.current = false;
    const row = list.current?.children[CARD_FEW] as HTMLElement | undefined;
    (row?.querySelector<HTMLElement>("button") ?? list.current)?.focus({ preventScroll: false });
  }, [all]);
  if (rows.length === 0) return null;
  // "Show 1 more" would take the row's own room: show it instead.
  const few = all || rows.length <= CARD_FEW + 1 ? rows : rows.slice(0, CARD_FEW);
  return (
    <section data-testid={`map-pin-card-${part}`} className="flex min-w-0 flex-col gap-0.5">
      <h3 className="min-w-0 font-medium text-muted-foreground">{title}</h3>
      <ul ref={list} tabIndex={-1} className="flex min-w-0 flex-col outline-none">
        {few.map((r) => r.node)}
      </ul>
      {few.length < rows.length && (
        <button
          type="button"
          data-testid="map-pin-card-more"
          data-part={part}
          className="min-h-6 min-w-0 self-start break-words rounded px-1 py-0.5 text-left text-primary hover:bg-accent focus-visible:outline-2"
          onClick={() => {
            revealed.current = true;
            setAll(true);
          }}
        >
          {t.map_card_more(fmt.number(rows.length - few.length))}
        </button>
      )}
    </section>
  );
}

/**
 * Keep `row` in view in the card that scrolls it, from when `key` (the
 * highlighted Event) changes: now, and again as the card is placed and fills
 * in above it (Dates, height, first lines), until the reader scrolls or
 * touches the card themselves. Only the card scrolls, never the Map or the page.
 */
function useShown(row: RefObject<HTMLElement | null>, key: string | null) {
  useEffect(() => {
    const el = row.current;
    const box = el?.closest<HTMLElement>("[data-testid=map-pin-card]");
    if (!key || !el || !box) return;
    const show = () => {
      const r = el.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      const top = r.top - b.top - box.clientTop + box.scrollTop;
      box.scrollTop = scrollToShow({ top: box.scrollTop, height: box.clientHeight }, { top, height: r.height });
    };
    show();
    // The card grows until it reaches its room, then its content does.
    const ro = new ResizeObserver(show);
    ro.observe(box);
    for (const c of box.children) ro.observe(c);
    const mo = new MutationObserver(show);
    mo.observe(box, { childList: true, subtree: true, characterData: true });
    const stop = () => {
      ro.disconnect();
      mo.disconnect();
    };
    const by = ["wheel", "pointerdown", "touchstart", "keydown"] as const;
    for (const e of by) box.addEventListener(e, stop, { once: true, passive: true });
    return () => {
      stop();
      for (const e of by) box.removeEventListener(e, stop);
    };
  }, [row, key]);
}
