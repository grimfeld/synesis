// The follow panel (spec #544): what the Map follows, Stop to Stop. Its
// title and Dates, Previous and Next, and every step in order, numbered, the
// current one marked; a click on a step goes to it, and the arrow keys (Home
// and End too) move while the panel has the focus.
//
// It is fed a list of steps (`lib/mapFollow`) and knows nothing of Journeys:
// a Character's story (spec #545) uses it too, its Places of a whole life
// (`mark: "lifelong"`) listed apart after the rest, under their own heading. The Map owns which step is
// current, moving the view, and the focus once the panel closes. `details`
// fills the room each step's row keeps under its name (#553: the distance,
// the climb, the Events there).
//
// Its body scrolls as one, title, Stops and Edit Stops, so a short screen
// still shows a whole Stop; Previous, Next and Stop following stay on top of
// it, in reach. A hidden status line says which Stop is current.
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Pencil, X } from "lucide-react";
import { useFormat, useT } from "@/i18n";
import type { FollowStep } from "@/lib/mapFollow";
import { stepAfterKey } from "@/lib/mapFollow";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface MapFollowPanelProps {
  title: string;
  /** Its Dates as written, or null. */
  dates: string | null;
  /** The CSS variable of the colour its route is drawn in. */
  token: string;
  steps: FollowStep[];
  /** The index of the current step. */
  at: number;
  onGo: (i: number) => void;
  onClose: () => void;
  /** Open the page its steps are written on (Edit Stops), with its label. */
  onEdit: () => void;
  editLabel: string;
  /** What the list is called for a screen reader: Stops, else Places. */
  listLabel?: string;
  /** The hidden status line: which step is current. */
  statusText?: (n: string, total: string, title: string) => string;
  /** Take the focus as it opens. */
  focus: boolean;
  /** What a step's row shows under its name. */
  details?: (step: FollowStep, i: number) => ReactNode;
  /**
   * A sheet from the bottom (a phone), at most half the Map, Previous and Next
   * on top of its list; else a panel on the Map's right.
   */
  sheet?: boolean;
}

export function MapFollowPanel({
  title,
  dates,
  token,
  steps,
  at,
  onGo,
  onClose,
  onEdit,
  editLabel,
  listLabel,
  statusText,
  focus,
  details,
  sheet = false,
}: MapFollowPanelProps) {
  const t = useT();
  const fmt = useFormat();
  const status = statusText ?? t.map_follow_status;
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  // Where the focus goes once the step has moved: to its row when it moved
  // from a row, else it stays, unless the button it was on went with the move.
  const want = useRef<"row" | "keep" | null>(null);

  const focusAtOpen = useRef(focus);
  useLayoutEffect(() => {
    if (focusAtOpen.current) box.current?.focus({ preventScroll: true });
  }, []);

  useLayoutEffect(() => {
    const el = box.current;
    const row = body.current?.querySelector<HTMLElement>(`[data-testid=map-follow-stop][data-index="${at}"]`);
    // The current step in view as the body scrolls: below the bar that stays
    // on top, its top first when it is taller than the room left.
    const scroller = body.current;
    if (row && scroller) {
      const room = scroller.getBoundingClientRect();
      const r = row.getBoundingClientRect();
      const top = room.top + (bar.current?.offsetHeight ?? 0);
      if (r.top < top) scroller.scrollTop -= top - r.top;
      else if (r.bottom > room.bottom) scroller.scrollTop += Math.min(r.bottom - room.bottom, r.top - top);
    }
    const wanted = want.current;
    want.current = null;
    if (!el || !wanted) return;
    if (wanted === "row") row?.focus({ preventScroll: true });
    // Previous gone on the first step, Next on the last: the other one takes it.
    else if (!el.contains(document.activeElement))
      (el.querySelector<HTMLElement>("[data-testid=map-follow-next], [data-testid=map-follow-previous]") ?? el).focus({
        preventScroll: true,
      });
  }, [at]);

  const lifelong = steps.some((st) => st.mark === "lifelong");
  // One step's row: its number, its name and what `details` says under it.
  const stepRow = (st: FollowStep, i: number) => (
    <li key={st.key} className="min-w-0">
      <button
        type="button"
        data-testid="map-follow-stop"
        data-index={i}
        data-n={st.n}
        data-mark={st.mark}
        data-id={st.place ?? ""}
        aria-current={i === at ? "step" : undefined}
        onClick={() => go(i, "keep")}
        className={cn(
          "flex w-full min-w-0 items-start gap-2 rounded-md border px-2 py-1.5 text-left outline-none",
          "hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50",
          i === at ? "border-primary/60 bg-accent/60" : "border-transparent",
          !st.at && "text-muted-foreground",
        )}
      >
        <span
          className="mt-px flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full px-1 text-[10px] leading-none font-bold text-background tabular-nums"
          style={{ background: `var(${token})` }}
        >
          {fmt.number(st.n)}
        </span>
        <span className="grid min-w-0 flex-1">
          <span data-testid="map-follow-stop-title" className="min-w-0 break-words">
            {st.title}
          </span>
          {details?.(st, i)}
        </span>
      </button>
    </li>
  );

  const go = (i: number, from: "row" | "keep") => {
    if (i === at || i < 0 || i >= steps.length) return;
    want.current = from;
    onGo(i);
  };

  return (
    <div
      ref={box}
      role="region"
      aria-label={t.map_follow_panel(title)}
      tabIndex={-1}
      data-testid="map-follow"
      data-layout={sheet ? "sheet" : "panel"}
      className={cn(
        "absolute z-[1000] flex min-w-0 flex-col bg-background/95 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
        sheet
          ? "inset-x-0 bottom-0 max-h-[50%] rounded-t-xl border-t shadow-[0_-4px_12px_rgb(0_0_0/0.08)]"
          : "top-12 right-2.5 max-h-[calc(100%-3.75rem)] w-72 max-w-[calc(100%-1.25rem)] rounded-lg border shadow-md",
      )}
      onKeyDown={(e) => {
        if (e.defaultPrevented) return;
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
          return;
        }
        // From a step's row, the keys move from that row, as down a list.
        const row = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-testid=map-follow-stop]") : null;
        const from = row ? Number(row.dataset.index) : at;
        const to = stepAfterKey(e.key, from, steps.length);
        if (to == null) return;
        e.preventDefault();
        if (to === at) {
          // Already current: only the focus moves to its row.
          if (row) body.current?.querySelector<HTMLElement>(`[data-testid=map-follow-stop][data-index="${to}"]`)?.focus({ preventScroll: true });
          return;
        }
        go(to, row ? "row" : "keep");
      }}
    >
      <div ref={body} data-testid="map-follow-body" className="min-h-0 min-w-0 overflow-y-auto overscroll-contain">
        <div ref={bar} className="sticky top-0 z-10 flex min-w-0 items-center gap-1 border-b bg-background px-3 py-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
            {at > 0 && (
              <Button
                size="sm"
                variant="outline"
                data-testid="map-follow-previous"
                className="h-auto min-h-8 whitespace-normal"
                onClick={() => go(at - 1, "keep")}
              >
                <ChevronLeft />
                <span className="min-w-0">{t.map_follow_previous}</span>
              </Button>
            )}
            {at < steps.length - 1 && (
              <Button
                size="sm"
                variant="outline"
                data-testid="map-follow-next"
                className="ml-auto h-auto min-h-8 whitespace-normal"
                onClick={() => go(at + 1, "keep")}
              >
                <span className="min-w-0">{t.map_follow_next}</span>
                <ChevronRight />
              </Button>
            )}
          </div>
          <Button
            size="icon-sm"
            variant="ghost"
            data-testid="map-follow-close"
            aria-label={t.map_follow_close}
            title={t.map_follow_close}
            onClick={onClose}
          >
            <X />
          </Button>
        </div>
        <div className="flex min-w-0 items-start gap-2 px-3 pt-2 pb-1">
          <span aria-hidden className="mt-2 h-0.5 w-4 shrink-0 rounded-full" style={{ background: `var(${token})` }} />
          <div className="grid min-w-0 flex-1">
            <h2 data-testid="map-follow-title" className="min-w-0 font-medium break-words">
              {title}
            </h2>
            {dates && (
              <p data-testid="map-follow-dates" className="min-w-0 text-xs break-words text-muted-foreground">
                {dates}
              </p>
            )}
          </div>
        </div>
        <ol ref={list} aria-label={listLabel ?? t.map_follow_stops} className="grid min-w-0 gap-0.5 px-2 pb-2">
          {steps.map((st, i) => st.mark !== "lifelong" && stepRow(st, i))}
        </ol>
        {lifelong && (
          <section data-testid="map-follow-lifelong" className="min-w-0 border-t px-2 pt-2 pb-2">
            <h3 data-testid="map-follow-lifelong-title" className="min-w-0 px-1 pb-1 text-xs font-medium break-words text-muted-foreground">
              {t.map_follow_lifelong}
            </h3>
            <ol aria-label={t.map_follow_lifelong} className="grid min-w-0 gap-0.5">
              {steps.map((st, i) => st.mark === "lifelong" && stepRow(st, i))}
            </ol>
          </section>
        )}
        <div className="border-t px-3 py-2">
          <Button
            size="sm"
            variant="ghost"
            data-testid="map-follow-edit"
            className="h-auto min-h-8 whitespace-normal"
            onClick={onEdit}
          >
            <Pencil />
            <span className="min-w-0">{editLabel}</span>
          </Button>
        </div>
      </div>
      <p data-testid="map-follow-status" role="status" className="sr-only">
        {steps[at] ? status(fmt.number(steps[at].n), fmt.number(steps.length), steps[at].title) : ""}
      </p>
    </div>
  );
}
