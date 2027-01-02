// The picked Event's card (CONTEXT.md, Pick; spec #445), in the Timeline's
// pinned header under the Events Lane (and the picked Subject's Lane, when one
// is open), or in the bottom sheet on a phone: its title and Date, the Places
// and Characters it names, and the Characters alive at its moment with their
// ages then, "perhaps" when a range leaves it unsure (#659). A row with nothing in it is left out; who was alive always has
// its row, a line saying so when no one was. A long list is cut, with a
// button to see it all. The view finds what to show (`pickedEventMark`,
// `eventDetails`, `aliveAt`) and passes its actions in; this only draws it.
import { useRef, useState, type ReactNode, type Ref } from "react";
import { flushSync } from "react-dom";
import { X } from "lucide-react";
import type { DocSummary } from "@/lib/api";
import type { Mark } from "@/lib/timeline";
import type { AliveThen, EventDetails } from "@/lib/timelineEventPick";
import { useFormat, useT } from "@/i18n";
import { TypeDot } from "@/components/DocLink";
import { Button } from "@/components/ui/button";

/** How many of the Characters alive then are listed before the list is cut. */
export const ALIVE_SHOWN = 8;

/** One labelled row of the card: what it is, then its titles. */
function Row({ testid, label, children }: { testid: string; label: string; children: ReactNode }) {
  return (
    <div data-testid={testid} className="flex min-w-0 gap-2 text-xs">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

const titles = (docs: DocSummary[]) => docs.map((d) => d.title).join(", ");

/**
 * An age as the card words it: one age ("about" when unsure), else the span
 * a range leaves ("up to 20" from newborn, "10 to 40"), "perhaps" before it
 * when the ranges leave them perhaps not alive (#659).
 */
function ageText(a: AliveThen, t: ReturnType<typeof useT>, n: (x: number) => string): string {
  const age =
    a.age === a.oldest ? t.tl_event_age(n(a.age), a.about) : t.tl_event_age_range(a.age === 0 ? null : n(a.age), n(a.oldest));
  return a.perhaps ? t.tl_event_perhaps(age) : age;
}

export function TimelineEventCard({
  mark,
  details,
  alive,
  actions,
  sectionRef,
  onClose,
}: {
  /** The picked Event's mark: its document, and its Date as written. */
  mark: Mark;
  details: EventDetails;
  /** The Characters alive at its moment, eldest first (`aliveAt`). */
  alive: AliveThen[];
  /** Its actions before the close button: Open Hub, then Previous and Next (#452). */
  actions?: ReactNode;
  /** The card itself, focused after a pick from the keyboard (its actions are next). */
  sectionRef?: Ref<HTMLElement>;
  onClose: () => void;
}) {
  const t = useT();
  const fmt = useFormat();
  const ev = mark.doc;
  // Cut until asked; a new Event gets a new card (the view keys it), cut again.
  const [all, setAll] = useState(false);
  const shown = all ? alive : alive.slice(0, ALIVE_SHOWN);
  // "Show all" goes as it is pressed: the focus moves to the first entry it showed.
  const firstMore = useRef<HTMLLIElement>(null);
  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      data-testid="tl-event-card"
      data-event={ev.id}
      aria-label={t.tl_event_label(ev.title)}
      className="border-y bg-background outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <div className="flex min-w-0 items-start gap-2 px-2 py-1">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="flex min-h-7 min-w-0 max-w-full items-center gap-2">
            <TypeDot type="event" className="shrink-0" />
            {/* A long title wraps rather than being cut. */}
            <span data-testid="tl-event-title" className="min-w-0 break-words text-xs font-semibold">
              {ev.title}
            </span>
            <span data-testid="tl-event-date" className="shrink-0 text-xs tabular-nums text-muted-foreground">
              {mark.text}
            </span>
          </span>
          <div data-testid="tl-event-actions" className="flex min-w-0 max-w-full flex-wrap items-center gap-1">
            {actions}
          </div>
        </div>
        <Button
          size="icon-sm"
          variant="ghost"
          data-testid="tl-event-close"
          aria-label={t.tl_pick_close(ev.title)}
          title={t.tl_pick_close(ev.title)}
          className="shrink-0"
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      <dl className="flex min-w-0 flex-col gap-1 px-2 pb-2">
        {details.places.length > 0 && (
          <Row testid="tl-event-places" label={t.tl_event_place}>
            {titles(details.places)}
          </Row>
        )}
        {details.characters.length > 0 && (
          <Row testid="tl-event-characters" label={t.tl_event_characters}>
            {titles(details.characters)}
          </Row>
        )}
        <Row testid="tl-event-alive" label={t.tl_event_alive}>
          {alive.length === 0 ? (
            <span data-testid="tl-event-alive-none" className="text-muted-foreground">
              {t.tl_event_alive_none}
            </span>
          ) : (
            <>
              <ul className="thin-scroll flex max-h-32 min-w-0 flex-wrap gap-x-3 gap-y-0.5 overflow-auto">
                {shown.map((a, i) => (
                  <li
                    key={a.doc.id}
                    ref={i === ALIVE_SHOWN ? firstMore : undefined}
                    tabIndex={i === ALIVE_SHOWN ? -1 : undefined}
                    data-testid="tl-event-alive-item"
                    data-doc={a.doc.id}
                    data-age={a.age}
                    data-about={a.about ? "true" : undefined}
                    data-perhaps={a.perhaps ? "true" : undefined}
                    className="min-w-0 break-words outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {a.doc.title}{" "}
                    <span className="tabular-nums text-muted-foreground">
                      ({ageText(a, t, fmt.number)})
                    </span>
                  </li>
                ))}
              </ul>
              {!all && alive.length > ALIVE_SHOWN && (
                <Button
                  size="sm"
                  variant="link"
                  data-testid="tl-event-alive-all"
                  className="h-auto min-h-6 px-0 text-xs"
                  onClick={() => {
                    // Drawn at once: the button is gone, the entry it showed takes the focus.
                    flushSync(() => setAll(true));
                    firstMore.current?.focus();
                  }}
                >
                  {t.tl_event_alive_all(fmt.number(alive.length))}
                </Button>
              )}
            </>
          )}
        </Row>
      </dl>
    </section>
  );
}
