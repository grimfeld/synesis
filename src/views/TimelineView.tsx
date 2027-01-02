// Timeline: every dated thing along the Bible's chronology (PLAN §14).
// Events lane on top, then the dated Subjects in packed rows, in sections by
// kind (spec #384, ADR 0031: `packRows`, drawn by `TimelineRows`): each shows
// its Span as a bar, or its first Date, named above it. The plot has no
// margin, on a phone too. Its other Dates (labelled by their name,
// `propertyLabel`) and the Events naming it are drawn in its Lane once it is
// picked. The year axis and the Events Lane stay pinned at the top while the
// rows scroll. The years on screen, Undo zoom or move and
// every gesture that moves them are `useTimelineView`; the Events Lane is
// `TimelineLane`. Above the axis, the years on screen are written out
// (`writtenRange`) beside the note on the Dates outside the limits
// (`OutsideDates`), over the Overview strip (`OverviewStrip`), which runs over
// the Vault extent whatever the filters. A click on a Subject picks it
// (CONTEXT.md, Pick): its whole Lane is pinned under the Events Lane
// (`TimelinePickedLane`), a band marks its years through every row and the
// Subjects sharing none are dimmed; a double-click opens a Hub. The picked
// Lane has Open Hub, Zoom to its years and Hide; a hidden Subject is listed
// in the filter row, with Show and Show all. A click on an Event picks it
// (spec #445): its card (`TimelineEventCard`) shows its Date, Places and
// Characters and who was alive then, and its moment is marked through every
// Lane; picked from a picked Subject's Lane, that Lane stays open above it.
// On a phone the pick opens in a sheet from the bottom, the Timeline usable
// above it. A double-click, or a press and hold on touch, on an empty spot
// opens New Event with the Start Date of that spot (`spotDate`), and on the
// picked Lane its Subject too. Rows repack only once a zoom has ended,
// sliding to their new place, and only the rows in the scrolled viewport,
// with a margin, are drawn (`rowsWindow`), so a Vault of thousands of dated
// Subjects stays smooth.
//
// The same Timeline is a Dashboard's Timeline card (spec #628, `card`): drawn
// from the card's own match (`dashboardTimelineMatch`) and the Dashboard's one
// read, never from the shared filters, Period or pick, nor what is hidden by
// hand; with no header, filter row or Overview strip, and its pick, folded
// sections and view its own.
import {
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  FileText,
  Maximize2,
  Plus,
  Scan,
  Undo2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { api, type DocType } from "@/lib/api";
import type { DashboardTimelineMatch } from "@/lib/dashboardTimeline";
import { fetchTimelineData, type TimelineData } from "@/lib/timelineData";
import {
  activeCount,
  cullToView,
  emphasizedLines,
  eventLines,
  type Emphasis,
  drawableLanes,
  outsideLimits,
  vaultExtent,
  openingView,
  yearTicks,
  hiddenMatches,
  leastCertain,
  markEnd,
  matchedLanes,
  NO_FILTERS,
  formatYear,
  placeMarks,
  propertyNames,
  rangeBar,
  spanParts,
  type EventLine,
  type Lane,
  type LaneInput,
  type Mark,
  type Placed,
} from "@/lib/timeline";
import { writtenRange } from "@/lib/overviewStrip";
import {
  clusterGesture,
  dimmedLanes,
  laneYears,
  pickZoomView,
  layoutPickedLane,
  lifePlaces,
  markName,
  pickedLane,
  spotEventFields,
  type TimelinePick,
} from "@/lib/timelinePick";
import {
  aliveAt,
  closeEventPick,
  eventDetails,
  eventNeighbours,
  eventStart,
  pickEvent,
  pickedEventMark,
  viewOnEvent,
} from "@/lib/timelineEventPick";
import { spotDate } from "@/lib/timelineInput";
import {
  foldSections,
  packRows,
  rowsInView,
  rowsLayout,
  rowStops,
  rowsWindow,
  rowSubjects,
  sameStop,
  stepStop,
  subjectStops,
  yearsPerPx,
  type RowStop,
} from "@/lib/timelineRows";
import { eventTitles, linesShown } from "@/lib/timelineEventTitles";
import { useClearTimelineFilters } from "@/lib/useClearTimelineFilters";
import { useTimelineView } from "@/lib/useTimelineView";
import { MOD } from "@/lib/keys";
import { hideLane } from "@/lib/timelineFilters";
import { filterByPeriod, isFiltered, itemsOf, NO_PERIOD_FILTER, ordered, tiesOf } from "@/lib/period";
import { useTimelinePeriod } from "@/lib/useTimelinePeriod";
import { useTagsByDoc } from "@/lib/useTagsByDoc";
import { useQuery } from "@/lib/useQuery";
import { TimelineFilterRow } from "@/components/TimelineFilterRow";
import { useStore } from "@/lib/store";
import { propertyLabel, useFormat, useLang, useT } from "@/i18n";
import { OverviewStrip } from "@/components/OverviewStrip";
import { OutsideDates } from "@/components/OutsideDates";
import { ViewHeader } from "@/components/ViewHeader";
import {
  EVENTS_LANE_H,
  EVENTS_MARK_Y,
  TimelineLane,
  type ClusterAt,
} from "@/components/TimelineLane";
import { ROW_H, SECTION_H, TimelineRows } from "@/components/TimelineRows";
import { PICK_MAX_LINES, TimelinePickedLane } from "@/components/TimelinePickedLane";
import { TimelineEventCard } from "@/components/TimelineEventCard";
import { Button } from "@/components/ui/button";
import { TypeDot } from "@/components/DocLink";
import { BarParts, rangeFill, spanFill, useFadeIds } from "@/components/CertaintyShapes";

/** The plot's left edge: no margin of names, so the plot takes the width. */
const GUTTER = 8;
const RIGHT_PAD = 24;
/** Rows drawn above and below the scrolled viewport: half its height, at least this. */
const ROWS_MARGIN_PX = 240;
/** The scrolled viewport is followed in steps this tall, so a scroll re-renders rarely. */
const WINDOW_STEP_PX = 120;
const AXIS_H = 36;

/** Roughly how wide an 11px label draws, without measuring the SVG text. */
const labelWidth = (label: string) => label.length * 5.7;
/** The same for a 10px Event title under the Events Lane. */
const titleWidth = (title: string) => title.length * 5.4;

/**
 * Each shown Event's faint line (a band for a Span) from the Events Lane down
 * through every Lane below (PLAN §14). One layer inside the plot clip, above
 * the stripes and ticks and behind every mark, and blind to the pointer so
 * panning, zooming and the marks work as if it were not there.
 */
function EventLinesLayer({
  lines,
  top,
  bottom,
  active,
  clip,
  below = false,
}: {
  lines: EventLine[];
  top: number;
  bottom: number;
  /** Keys of the lines to strengthen (a hovered Event, a Cluster's members). */
  active?: ReadonlySet<string>;
  /** The plot clip of the SVG it is drawn in. */
  clip: string;
  /**
   * The lines' continuation under the pinned header, through the Lanes that
   * scroll: drawn the same, but the lines are counted once, in the header.
   */
  below?: boolean;
}) {
  const ids = useFadeIds();
  const tag = below ? "-below" : "";
  return (
    <g
      data-testid={`tl-event-lines${tag}`}
      clipPath={`url(#${clip})`}
      className="pointer-events-none"
    >
      {lines.map((l, i) => {
        const on = active?.has(l.key) ?? false;
        const common = {
          "data-testid": `tl-event-line${tag}`,
          "data-doc": l.doc,
          "data-certainty": leastCertain(l.fromCertainty, l.toCertainty),
          "data-active": on ? "true" : undefined,
        };
        if (l.parts) {
          // A band over a Span with a range end: in its bar's parts.
          return (
            <g key={l.key} {...common} data-from-certainty={l.fromCertainty} data-to-certainty={l.toCertainty}>
              <BarParts
                parts={l.parts}
                id={`${ids}-${i}`}
                color="var(--c-event)"
                y={top}
                h={bottom - top}
                rx={0}
                from={l.fromCertainty}
                to={l.toCertainty}
                fillOpacity={on ? { solid: 0.16, hatched: 0.4 } : { solid: 0.06, hatched: 0.18 }}
              />
            </g>
          );
        }
        if (l.x2 != null) {
          // A band is treated as its bar is: faded at an uncertain end only,
          // or hatched over the years of a range (ADR 0036).
          const { fill, def } = l.range
            ? rangeFill(`${ids}-${i}`, "var(--c-event)")
            : spanFill(`${ids}-${i}`, "var(--c-event)", l.x2 - l.x, l.fromCertainty, l.toCertainty);
          return (
            <g key={l.key}>
              {def}
              <rect
                {...common}
                data-from-certainty={l.range ? undefined : l.fromCertainty}
                data-to-certainty={l.range ? undefined : l.toCertainty}
                data-range={l.range ? "true" : undefined}
                x={l.x}
                y={top}
                width={l.x2 - l.x}
                height={bottom - top}
                fill={fill}
                fillOpacity={l.range ? (on ? 0.4 : 0.18) : on ? 0.16 : 0.06}
              />
            </g>
          );
        }
        // A point's line: dashed when approximate, dotted and fainter for a guess.
        const guess = l.fromCertainty === "guess";
        return (
          <line
            key={l.key}
            {...common}
            x1={l.x}
            x2={l.x}
            y1={top}
            y2={bottom}
            stroke="var(--c-event)"
            strokeOpacity={(on ? 0.7 : 0.25) * (guess ? 0.6 : 1)}
            strokeWidth={on ? 1.5 : 1}
            strokeLinecap={guess ? "round" : undefined}
            strokeDasharray={
              guess ? "1 3" : l.fromCertainty === "approximate" ? "3 3" : undefined
            }
          />
        );
      })}
    </g>
  );
}

/** An open Cluster card: where it was opened, and from what. */
type CardState = { p: Placed; x: number; y: number; on: Emphasis; el?: Element; keyboard?: boolean };

/**
 * The members of a Cluster, listed where the pointer met it (PLAN §16.7): a
 * Subject or an Event chosen there is picked. Opened with Enter, its first
 * entry takes the focus, and Escape gives it back to the Cluster.
 */
function ClusterCard({
  state,
  onZoom,
  onPick,
  onClose,
}: {
  state: CardState;
  onZoom: () => void;
  onPick: (pick: TimelinePick) => void;
  /** `escaped` when Escape closed it, so the focus goes back to the Cluster. */
  onClose: (escaped?: boolean) => void;
}) {
  const t = useT();
  const left = Math.max(8, Math.min(state.x - 100, window.innerWidth - 232));
  const top = Math.min(state.y + 10, window.innerHeight - 200);
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (state.keyboard) first.current?.focus();
  }, [state]);
  return (
    <div
      data-testid="tl-cluster-card"
      className="fixed z-50 w-56 rounded-xl border bg-popover p-2 text-popover-foreground shadow-lg"
      style={{ left, top }}
      onPointerLeave={() => onClose()}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        // Not the pick's Escape: only this card closes.
        e.preventDefault();
        e.stopPropagation();
        onClose(true);
      }}
    >
      <ul className="thin-scroll max-h-40 overflow-auto">
        {state.p.marks.map((m, i) => (
          <li key={m.key}>
            <button
              ref={i === 0 ? first : undefined}
              type="button"
              data-testid="tl-cluster-item"
              data-doc={m.doc.id}
              aria-label={markName(m)}
              className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => {
                onClose();
                onPick({ kind: m.type === "event" ? "event" : "subject", id: m.doc.id });
              }}
            >
              <TypeDot type={m.type} />
              <span className="truncate" title={m.name}>
                {m.label}
              </span>
              <span className="ml-auto shrink-0 tabular-nums text-muted-foreground">
                {m.text}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <Button
        size="sm"
        variant="ghost"
        className="mt-1 h-7 w-full text-xs"
        onClick={() => {
          onClose();
          onZoom();
        }}
      >
        <ZoomIn />
        {t.zoom_to_these}
      </Button>
    </div>
  );
}

/**
 * The plot `target` is an empty spot of (none of a mark, a Cluster, a Lane
 * name, a Subject's name, an Event's title or a button), or null: where a
 * double-click or a hold adds an Event.
 */
function emptySpot(target: EventTarget | null): Element | null {
  if (!(target instanceof Element)) return null;
  if (target.closest("[data-mark], [data-nospot], foreignObject, button")) return null;
  return target.closest("svg[data-plot]");
}

/** What a Timeline card hands the Timeline (spec #628). */
export interface TimelineCard {
  /** The Dashboard's one read for its Timeline cards (`timelineCardData`); null until read. */
  data: TimelineData | null;
  /** The card's match (`dashboardTimelineMatch`); null until worked out. */
  match: DashboardTimelineMatch | null;
}

export function TimelineView({ card }: { card?: TimelineCard } = {}) {
  const s = useStore();
  const t = useT();
  const lang = useLang();
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(900);
  const fadeIds = useFadeIds();
  const fmt = useFormat();
  const clearAll = useClearTimelineFilters();
  // Any Subject may carry a Date and any document may Tag one, so the Lanes
  // move with the whole vault (`fetchTimelineData`). A card reads none of it:
  // the Dashboard reads it once for all its cards.
  const { data: own } = useQuery({
    key: [],
    deps: { any: true },
    enabled: !card,
    fetch: fetchTimelineData,
  });
  const data = card ? (card.match ? card.data : null) : own;
  const rows = useMemo(() => data?.rows ?? [], [data]);
  const links = useMemo(() => data?.links ?? [], [data]);
  const docTags = useMemo(() => data?.docTags ?? [], [data]);
  // Who is where, and which Place each Event names: the shared Places keep
  // what is tied to them (CONTEXT.md: Character, Period).
  const ties = useMemo(
    () => tiesOf(data?.placeTies ?? [], data?.links ?? []),
    [data],
  );

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  // A card's filters are its match's, finished by the Timeline's own rule
  // (Kinds, Dates, title); the shared Period, Places and Tags are not its own.
  const f = card ? (card.match?.filters ?? NO_FILTERS) : s.timelineFilters;
  const pf = card ? NO_PERIOD_FILTER : s.periodFilter;
  const cardRows = card?.match?.rows;
  // The Tags the Lanes carry come with the Dates; an undated Character or
  // Event only matters to the "undated not shown" count, and only when it
  // carries a chosen Tag, so those are asked for by Tag.
  const tagsByDoc = useTagsByDoc(pf.tags, docTags);
  // The Period filter decides per document, before the Timeline's own filters
  // narrow the rows: every Character and Event is an item, dated or not, so
  // the ones the Period hides for having no Date can be counted.
  const perioded = useMemo(() => {
    // A card's rule already weighed its Period, Places and Tags.
    if (card) return { rows: cardRows ?? [], undated: 0 };
    // Undated Places too: a chosen one, or one a Tag keeps, is no Lane, but
    // it is what Characters and Events are tied to.
    const undatedDocs = s.docs.filter(
      (d) => d.type === "character" || d.type === "event" || d.type === "place",
    );
    // The Timeline's Kinds chips still apply: a hidden kind is not "left out".
    const hidden = new Set(f.hiddenTypes);
    const items = itemsOf(rows, undatedDocs, tagsByDoc).filter(
      (it) => !hidden.has(it.doc.type),
    );
    const { visible, undated } = filterByPeriod(items, pf, ties, data?.members ?? []);
    const keep = new Set(visible.map((it) => it.doc.id));
    return { rows: rows.filter((r) => keep.has(r.doc.id)), undated };
  }, [card, cardRows, rows, s.docs, tagsByDoc, f.hiddenTypes, pf, ties, data]);
  const label = useCallback((name: string) => propertyLabel(name, t), [t]);
  // What the Lanes are built from; `matchedLanes` applies the filters and the
  // Lane rule (ADR 0028): an Event naming one Character shows on that
  // Character's Lane, which an Event's own match brings unless hidden by hand.
  const input = useCallback(
    (rows: LaneInput["rows"]): LaneInput => ({
      rows,
      links,
      characters: data?.characters ?? [],
      docs: s.docs,
      eventsTitle: t.events,
      propertyLabel: label,
    }),
    [links, data, s.docs, t.events, label],
  );
  // Nothing outside the drawing limits is drawn (`drawableLanes`).
  const matched = useMemo(
    () => drawableLanes(matchedLanes(input(perioded.rows), f)),
    [input, perioded.rows, f],
  );
  // On a card, everything is what it shows: its extent, and what may be picked on it.
  const unfiltered = useMemo(
    () => (card ? null : drawableLanes(matchedLanes(input(rows), NO_FILTERS))),
    [card, input, rows],
  );
  const allLanes = unfiltered ?? matched;
  // The pick is a view of one thing, not a filter: its Lane is built with no
  // filter, so it shows whatever the filters leave out. A card's is its own.
  const [cardPick, setCardPick] = useState<TimelinePick | null>(null);
  const pick = card ? cardPick : s.timelinePick;
  const setPick = card ? setCardPick : s.setTimelinePick;
  const picked = useMemo(() => (pick ? pickedLane(allLanes, pick) : null), [allLanes, pick]);
  const pickYears = useMemo(() => (picked ? laneYears(picked) : null), [picked]);
  // The picked Event: its mark, and what its card lists, from every Date
  // whatever the filters.
  const eventMark = useMemo(
    () => (pick?.kind === "event" ? pickedEventMark(allLanes, pick.id) : null),
    [allLanes, pick],
  );
  const eventCard = useMemo(() => {
    if (!eventMark) return null;
    const id = eventMark.doc.id;
    const start = eventStart(rows, id);
    return {
      details: eventDetails(id, links, s.docs),
      alive: start ? aliveAt(rows, start) : [],
    };
  }, [eventMark, rows, links, s.docs]);
  // Deleted, or its Dates removed: the pick closes (once the Lanes have
  // loaded). An Event's goes back to the Subject's Lane it was picked on.
  useEffect(() => {
    if (!data || !pick) return;
    if (pick.kind === "event") {
      if (!eventMark) setPick(closeEventPick(pick));
      else if (pick.subject != null && !picked) setPick({ kind: "event", id: pick.id });
    } else if (!picked) setPick(null);
  }, [data, pick, picked, eventMark, setPick]);
  // The Vault extent ignores the filters, so narrowing them does not move the
  // view; Fit all shows it.
  const extent = useMemo(() => vaultExtent(allLanes), [allLanes]);
  // The years it opens on: the earliest Date to about 100 CE (PLAN §16).
  const opening = useMemo(() => openingView(allLanes), [allLanes]);
  // The Dates nothing draws, whatever the filters: the note counts and lists them.
  const outside = useMemo(() => outsideLimits(rows), [rows]);
  const plotW = Math.max(200, width - GUTTER - RIGHT_PAD);
  const {
    from,
    to,
    packYpp,
    zoomGesture,
    move,
    zoom,
    undo,
    canUndo,
    nextGesture,
    onKeyDown,
    plotHandlers,
    wheelHint,
    closeWheelHint,
  } = useTimelineView({
    host,
    extent,
    opening,
    enabled: allLanes.length > 0,
    gutter: GUTTER,
    plotW,
    laneH: ROW_H,
    hintSeen: s.settings?.timeline_wheel_hint_seen,
    onHintShown: s.markWheelHintSeen,
    onHold: (at) => addAt(at.target, at.clientX),
  });
  const x = useCallback(
    (y: number) => GUTTER + ((y - from) / (to - from)) * plotW,
    [from, to, plotW, GUTTER],
  );
  // "Open in Timeline" or the search asked for the picked Subject's years, or
  // the picked Event's: the view Zoom to its years shows (`useTimelinePeriod` moves to it).
  const goTo = card ? null : s.timelineGoTo;
  let asked = goTo != null && picked?.id === goTo ? pickYears : null;
  if (goTo != null && eventMark?.doc.id === goTo) asked = [eventMark.from, markEnd(eventMark)];
  const goToView = asked && pickZoomView(asked);
  const view: [number, number] = [from, to];
  // The shared Period and "Open in Timeline" never move a card.
  const period = useTimelinePeriod({ loaded: !card && !!data, ready: allLanes.length > 0, extent, view, goToView, move, nextGesture });
  // Cluster members shown on hover, or on tap where there is no hover.
  const [cluster, setCluster] = useState<CardState | null>(null);
  // The mark a mouse is over, for its Event line's emphasis; never remembered.
  const [hover, setHover] = useState<{ key: string; on: Emphasis } | null>(
    null,
  );
  // No labels: the Events Lane's titles go under its marks (`eventTitles`).
  const placedFor = useCallback(
    (lane: Lane) => placeMarks(lane.marks, x, GUTTER + plotW),
    [x, GUTTER, plotW],
  );
  const showCard = (p: Placed, cx: number, cy: number, on: Emphasis) =>
    setCluster(p.marks.length > 1 ? { p, x: cx, y: cy, on } : null);
  /** Zoom to a Cluster's own extent, which splits it unless the Dates are identical. */
  const zoomToCluster = useCallback(
    (p: Placed) => {
      const ys = p.marks.map((m) => m.from);
      const lo = Math.min(...ys);
      const hi = Math.max(...ys);
      const span = Math.max((hi - lo) * 3, 1);
      const mid = (lo + hi) / 2;
      move([mid - span / 2, mid + span / 2]);
    },
    [move],
  );
  /**
   * A Cluster clicked or entered: zoom until it separates, or list it when no
   * zoom can (`clusterGesture`).
   */
  const refocus = useRef<{ lane: Element | null; mark: string } | null>(null);
  const openCluster = (p: Placed, at: ClusterAt) => {
    if (clusterGesture(p, [from, to]) === "zoom") {
      zoomToCluster(p);
      // From the keyboard, the focus follows the first member once the zoom splits it.
      // A Cluster on a Subject's row comes back within that Subject.
      if (at.keyboard)
        refocus.current = { lane: at.el.closest("[data-lane], [data-testid=tl-subject]"), mark: p.marks[0].key };
    } else setCluster({ p, ...at });
  };
  // A Cluster zoomed apart from the keyboard took the focus with it: on to its
  // first member's mark in that Lane (or the smaller Cluster holding it), else
  // the Timeline. A Cluster the zoom left whole keeps it.
  useLayoutEffect(() => {
    const r = refocus.current;
    if (!r) return;
    refocus.current = null;
    const now = document.activeElement;
    if (now && now !== document.body && now.isConnected) return;
    const el = r.lane?.isConnected ? r.lane.querySelector(`[data-mark="${CSS.escape(r.mark)}"]`) : null;
    if (el instanceof SVGElement || el instanceof HTMLElement) el.focus({ preventScroll: true });
    else host.current?.focus({ preventScroll: true });
  });

  // The Subjects in packed rows, over everything the filters leave (not only
  // what is on screen), at the zoom of the last zoom that ended (`packYpp`):
  // moving changes no row, and a zoom repacks them only once it is over.
  const subjectLanes = useMemo(() => matched.filter((l) => l.doc != null), [matched]);
  const ypp = yearsPerPx([from, to], plotW);
  const items = useMemo(() => rowSubjects(subjectLanes, labelWidth), [subjectLanes]);
  const sections = useMemo(() => packRows(items, packYpp), [items, packYpp]);
  // The sections folded on this Device keep their title only, with the
  // count of what they hold (spec #384); missing means none folded.
  // A card's are its own, for as long as it is shown.
  const [cardFolded, setCardFolded] = useState<DocType[]>([]);
  const foldedKinds = card ? cardFolded : s.settings?.timeline_folded_sections;
  const folded = useMemo(() => new Set(foldedKinds ?? []), [foldedKinds]);
  const onFold = (kind: DocType, fold: boolean) => {
    if (!card) return s.foldTimelineSection(kind, fold);
    setCardFolded((k) => (fold ? [...k.filter((x) => x !== kind), kind] : k.filter((x) => x !== kind)));
  };
  // The cull comes last, so it narrows what the other filters already
  // matched: a row with nothing on screen goes, the rest keep their rows.
  // A folded section shows when it would unfolded, so folding moves nothing.
  const layout = useMemo(
    () =>
      rowsLayout(
        foldSections(f.inView ? rowsInView(sections, from, to) : sections, sections, folded),
        { title: SECTION_H, row: ROW_H },
      ),
    [sections, folded, f.inView, from, to],
  );
  // Only the rows in the scrolled viewport are drawn, with a margin, and
  // always the picked Subject's and the focused one's, so the focus stays.
  const bodyEl = useRef<SVGSVGElement>(null);
  const [scrolled, setScrolled] = useState<{ at: [number, number]; margin: number }>({
    at: [0, 900],
    margin: 900,
  });
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const measureWindow = useCallback(() => {
    const el = host.current;
    const body = bodyEl.current;
    if (!el || !body) return;
    const top = el.scrollTop - (body.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop);
    const lo = Math.floor(top / WINDOW_STEP_PX) * WINDOW_STEP_PX;
    const hi = Math.ceil((top + el.clientHeight) / WINDOW_STEP_PX) * WINDOW_STEP_PX;
    const margin = Math.max(ROWS_MARGIN_PX, Math.round(el.clientHeight / 2 / WINDOW_STEP_PX) * WINDOW_STEP_PX);
    setScrolled((w) =>
      w.at[0] === lo && w.at[1] === hi && w.margin === margin ? w : { at: [lo, hi], margin },
    );
  }, []);
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    measureWindow();
    const ro = new ResizeObserver(measureWindow);
    ro.observe(el);
    el.addEventListener("scroll", measureWindow, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener("scroll", measureWindow);
    };
  }, [measureWindow]);
  const pickedSubject = pick?.kind === "subject" ? pick.id : null;
  // The Subject's mark Tab goes to next (`tabStep`), drawn before it takes the focus.
  const [tabTo, setTabTo] = useState<{ id: string; mark: string } | null>(null);
  // The focused and the picked Subject stay drawn, their rows and their
  // marks, even off screen (`TimelineRows`), so the focus stays; and the one
  // Tab goes to, so it is there to focus.
  const keep = useMemo(
    () => new Set([focusedId, pickedSubject, tabTo?.id].filter((id): id is string => id != null)),
    [focusedId, pickedSubject, tabTo],
  );
  const drawn = useMemo(
    () => rowsWindow(layout, scrolled.at, scrolled.margin, keep),
    [layout, scrolled, keep],
  );
  // A Subject picked whose row is out of sight (from the search, a Hub's
  // Open in Timeline, a Cluster's list): its row is scrolled into view,
  // below the pinned header as the pick has grown it. A pick made before its
  // row is there (the Timeline opened from a Hub, still loading) waits for
  // it; once scrolled to, scrolling away from it is the reader's.
  const pendingScrollId = useRef<string | null>(null);
  useLayoutEffect(() => {
    pendingScrollId.current = pickedSubject;
  }, [pickedSubject]);
  /** Scroll the row of Subject `id` into view below the pinned header; false when no row holds it. */
  const scrollToRow = (id: string) => {
    const el = host.current;
    const body = bodyEl.current;
    if (!el || !body) return false;
    const row = layout.sections
      .flatMap((sec) => sec.rows)
      .find((r) => r.items.some((it) => it.id === id));
    if (!row) return false;
    const bodyTop = body.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
    const head = headEl.current?.offsetHeight ?? 0;
    const top = bodyTop + row.top;
    if (top < el.scrollTop + head) el.scrollTop = top - head;
    else if (top + ROW_H > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW_H - el.clientHeight;
    return true;
  };
  useLayoutEffect(() => {
    const id = pendingScrollId.current;
    if (id && scrollToRow(id)) pendingScrollId.current = null;
  }, [pickedSubject, layout]);
  // Tab and Shift+Tab go through the rows as laid out, drawn or not (spec
  // #384): each section's title, then its Subjects row by row, by start in a
  // row, each Subject's stops on screen left to right (`rowStops`,
  // `subjectStops`). The page has a section's Subjects by start alone, so a
  // repack slides them, and a row drawn as Tab scrolls on would put Subjects
  // behind the focused one. Past the first and the last stop, Tab leaves the
  // rows as usual. A Subject with nothing on screen is no stop; the stop
  // holding the focus (`at`) stays one, though moved off screen.
  const tabStops = (at: RowStop | null) =>
    rowStops(layout, (it) =>
      subjectStops(
        it,
        x,
        [GUTTER, GUTTER + plotW],
        ypp,
        keep.has(it.id),
        at?.kind === "mark" && at.id === it.id ? at.mark : null,
      ),
    );
  /**
   * The stop `el` is: a section's title, or a mark (or Cluster) of a Subject,
   * or the name of one known only by Events (`NAME_STOP`).
   */
  const stopAt = (el: Element): RowStop | null => {
    const sec = el.closest("[data-testid=tl-section]")?.getAttribute("data-kind");
    if (el.matches("[data-testid=tl-section-title]") && sec) return { kind: "section", section: sec as DocType };
    const id = el.closest("[data-testid=tl-subject]")?.getAttribute("data-subject");
    const mark = el.getAttribute("data-mark");
    if (el.matches("[data-testid=tl-mark], [data-testid=tl-cluster], [data-testid=tl-subject-name]") && id && mark)
      return { kind: "mark", id, mark };
    return null;
  };
  /** Focus a stop: a title at once, a Subject's mark once its row is drawn (`tabTo`). */
  const focusStop = (to: RowStop) => {
    if (to.kind === "mark") return setTabTo({ id: to.id, mark: to.mark });
    bodyEl.current
      ?.querySelector<HTMLElement>(`[data-testid=tl-section][data-kind="${CSS.escape(to.section)}"] [data-testid=tl-section-title]`)
      ?.focus();
  };
  const tabStep = (e: ReactKeyboardEvent<SVGSVGElement>) => {
    if (e.key !== "Tab" || e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) return;
    const at = stopAt(e.target as Element);
    if (!at) return;
    const stops = tabStops(at);
    const to = stepStop(stops, at, e.shiftKey);
    if (to) {
      e.preventDefault();
      focusStop(to);
      return;
    }
    // Past the last Subject: from the last thing drawn in the rows, which
    // may be a Subject earlier in the rows, the browser's Tab leaves them.
    // The first stop is the first section's title, first in the page too.
    const last = stops.at(-1);
    if (e.shiftKey || !last || !sameStop(last, at)) return;
    const all = bodyEl.current?.querySelectorAll<HTMLElement | SVGElement>("[tabindex='0'], button");
    all?.[all.length - 1]?.focus({ preventScroll: true });
  };
  // Shift+Tab into the rows from after them lands on the last Subject drawn
  // in the page: on to the last stop instead. Only from that key, pressed
  // anywhere: a click or a focus moved by the app is left where it is.
  const backTab = useRef(false);
  useEffect(() => {
    const down = (e: KeyboardEvent) => (backTab.current = e.key === "Tab" && e.shiftKey);
    const up = () => (backTab.current = false);
    document.addEventListener("keydown", down, true);
    document.addEventListener("keyup", up, true);
    document.addEventListener("pointerdown", up, true);
    return () => {
      document.removeEventListener("keydown", down, true);
      document.removeEventListener("keyup", up, true);
      document.removeEventListener("pointerdown", up, true);
    };
  }, []);
  const enterFromAfter = (e: ReactFocusEvent<SVGSVGElement>) => {
    const from = e.relatedTarget;
    const at = stopAt(e.target);
    if (!backTab.current || !from || !at || e.currentTarget.contains(from)) return;
    if (!(e.currentTarget.compareDocumentPosition(from) & Node.DOCUMENT_POSITION_FOLLOWING)) return;
    const last = tabStops(null).at(-1);
    if (last && !sameStop(last, at)) focusStop(last);
  };
  // The Subject's mark Tab went to, its row now drawn: scrolled into view
  // below the pinned header, then focused.
  useLayoutEffect(() => {
    if (tabTo == null) return;
    setTabTo(null);
    const mark = bodyEl.current?.querySelector(
      `[data-testid=tl-subject][data-subject="${CSS.escape(tabTo.id)}"] [data-mark="${CSS.escape(tabTo.mark)}"]`,
    );
    if (!(mark instanceof SVGElement)) return;
    scrollToRow(tabTo.id);
    mark.focus({ preventScroll: true });
  }, [tabTo]);
  const eventsLane = useMemo(() => {
    const ev = matched.find((l) => l.id === "events");
    return ev && (!f.inView || cullToView([ev], from, to).length > 0) ? ev : null;
  }, [matched, f.inView, from, to]);
  // Every section folded still shows their titles: that is not nothing.
  const nothing = eventsLane == null && layout.sections.length === 0;
  // The hidden Lanes the other filters would show: only asked for when
  // nothing shows, for the empty state's "N matching Lanes are hidden".
  const hiddenMatched = useMemo(() => {
    if (!nothing || f.hiddenLanes.length === 0) return [];
    const unhidden = matchedLanes(input(perioded.rows), { ...f, hiddenLanes: [] });
    return hiddenMatches(f.inView ? cullToView(unhidden, from, to) : unhidden, f.hiddenLanes);
  }, [nothing, f, perioded.rows, input, from, to]);
  // Placed once per render: the Events Lane's marks are also where its lines go.
  const placed = eventsLane ? placedFor(eventsLane) : [];
  const dimmed = useMemo(
    () => (pickYears ? dimmedLanes(subjectLanes, pickYears) : null),
    [subjectLanes, pickYears],
  );
  // Many Events take more lines, up to the cap, then Clusters (`layoutPickedLane`).
  const pickLayout = picked
    ? layoutPickedLane(
        placeMarks(picked.marks, x, GUTTER + plotW),
        lifePlaces(data?.placeTies ?? [], picked.id),
        [GUTTER, GUTTER + plotW],
        labelWidth,
        PICK_MAX_LINES,
      )
    : null;
  const pickPlaced = pickLayout?.placed ?? [];
  const pickLabels = pickLayout?.labels ?? [];
  // Under the marks, their titles: listed when two or three are close, a
  // count beyond (spec #384).
  const titles = eventTitles(placed, [GUTTER, GUTTER + plotW], titleWidth);
  // A mark or title unmounted under the pointer (a zoom split its Cluster)
  // gets no pointerleave, so only one still drawn keeps its emphasis.
  const hovered =
    hover &&
    (placed.some((p) => p.key === hover.key || p.marks.some((m) => m.key === hover.key)) ||
      titles.some((g) => g.key === hover.key))
      ? hover.on
      : null;
  const active = emphasizedLines([hovered, cluster?.on ?? null]);
  // An Event's line crosses the rows while it is pointed at or picked; the
  // Event lines setting draws them all.
  const lines = linesShown(
    eventsLane ? eventLines(placed, x, [GUTTER, GUTTER + plotW]) : [],
    { all: f.eventLines, active, picked: pick?.kind === "event" ? pick.id : null },
  );
  const filtered = isFiltered(pf, activeCount(f));
  const tagChips = useMemo(
    () => [...new Set(docTags.map((d) => d.tag))],
    [docTags],
  );
  const propChips = useMemo(() => propertyNames(rows), [rows]);

  const ticks = yearTicks(from, to, plotW);
  // The pinned header: the year axis, and the Events Lane when the filters
  // leave one. The rows scroll under it.
  const pinned = eventsLane ? 1 : 0;
  const headH = AXIS_H + pinned * EVENTS_LANE_H;
  // A floor of two rows' worth, so an empty result still leaves a plot the
  // user can pan and zoom back to where the Subjects are.
  const bodyH = Math.max(layout.height, 2 * ROW_H) + 8;
  const svgW = Math.max(width, 320);
  // The pinned header's height, strip included, so a Lane scrolled to lands below it.
  const headEl = useRef<HTMLDivElement>(null);
  const [headPx, setHeadPx] = useState(0);
  const hasHead = allLanes.length > 0;
  useEffect(() => {
    const el = headEl.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeadPx(el.offsetHeight));
    ro.observe(el);
    setHeadPx(el.offsetHeight);
    return () => ro.disconnect();
  }, [hasHead]);
  // The rows in view measured again once their plot is there, and as it or
  // the header above it changes.
  useLayoutEffect(measureWindow, [measureWindow, hasHead, layout.height, headPx]);
  // The plot clips, unique in the page: two cards, or a card and the main
  // Timeline beside it, must not draw in each other's.
  const clipId = card ? `${fadeIds}-plot` : "tl-plot";
  const clipBelow = `${clipId}-below`;
  const clipPick = `${clipId}-pick`;
  const plotClass = "block touch-pan-y cursor-grab select-none active:cursor-grabbing";
  /** The focus left on nothing (`<body>`) goes back to the Timeline. */
  const refocusIfLost = (options?: FocusOptions) => {
    const el = document.activeElement;
    if (!el || el === document.body) host.current?.focus(options);
  };
  // The focused Subject's mark gone with its row (Only what's on screen left it
  // out as the years moved, a filter matched it no more): the focus goes to
  // the Timeline, never to nowhere.
  useLayoutEffect(() => {
    if (focusedId == null) return;
    const rows = drawn.sections.flatMap((sec) => sec.rows);
    if (rows.some((r) => r.items.some((it) => it.id === focusedId))) return;
    setFocusedId(null);
    refocusIfLost({ preventScroll: true });
  });
  // Anything else in the Timeline holding the focus and gone as the years
  // moved (a section title its section left out, an Event count drawn
  // again for other Events): the focus goes to the Timeline too.
  const focusedEl = useRef<Element | null>(null);
  useLayoutEffect(() => {
    const el = focusedEl.current;
    if (!el || el === document.activeElement) return;
    focusedEl.current = null;
    if (!el.isConnected) refocusIfLost({ preventScroll: true });
  });
  /** Close the pick; the focus goes back to the Timeline it belongs to. */
  const closePick = () => {
    setPick(null);
    host.current?.focus();
  };
  /**
   * Close the Event's card: back to the Subject's Lane it was picked on, the
   * focus on that Lane, else to nothing, the focus on the Timeline.
   */
  const closeEvent = () => {
    if (!pick) return;
    const back = closeEventPick(pick);
    setPick(back);
    if (back) pickEl.current?.focus({ preventScroll: true });
    else host.current?.focus();
  };
  // The pick closed by itself (its document deleted) while the focus was in
  // it: the focus goes to the Timeline rather than to nowhere.
  const hadFocus = useRef(false);
  const shown = picked != null || eventMark != null;
  useEffect(() => {
    if (shown || !hadFocus.current) return;
    hadFocus.current = false;
    refocusIfLost();
  }, [shown]);
  // A pick from the keyboard, or from a Cluster's list (which goes as it
  // picks): the focus goes to what it opened, the picked Lane or the Event's
  // card, its actions next.
  const pickEl = useRef<HTMLElement>(null);
  const cardEl = useRef<HTMLElement>(null);
  const focusPick = useRef(false);
  // What a click just picked with the mouse: a double-click opens its Hub,
  // though the pick opening moved what is under the pointer.
  const clicked = useRef<string | null>(null);
  /** Pick a Subject, or an Event (keeping the Subject's Lane open when it is on it). */
  const choose = (p: TimelinePick, focus = false) => {
    focusPick.current = focus;
    if (!focus) clicked.current = p.id;
    setPick(p.kind === "event" ? pickEvent(pick, p.id, picked) : p);
  };
  useEffect(() => {
    if (!focusPick.current) return;
    const el = pick?.kind === "event" ? (eventMark ? cardEl.current : null) : picked ? pickEl.current : null;
    if (!el) return;
    focusPick.current = false;
    el.focus({ preventScroll: true });
  }, [pick, picked, eventMark]);
  // Previous and Next on the Event's card: through the open Subject's Lane's
  // Events, else the Events Lane as filtered (whatever is in view).
  const steps = useMemo(() => {
    if (!eventMark) return null;
    const through =
      pick?.kind === "event" && pick.subject != null && picked
        ? picked.marks
        : (matched.find((l) => l.doc == null)?.marks ?? []);
    return eventNeighbours(through, eventMark);
  }, [eventMark, pick, picked, matched]);
  // The card is new for each Event: the focus goes on to the same button on
  // it, or the other one at an end, where this one is disabled.
  const stepFocus = useRef<"previous" | "next" | null>(null);
  const step = (m: Mark, dir: "previous" | "next") => {
    stepFocus.current = dir;
    setPick(pickEvent(pick, m.doc.id, picked));
    move(viewOnEvent(m, [from, to]));
  };
  useEffect(() => {
    const dir = stepFocus.current;
    const box = cardEl.current;
    if (!dir || !box || box.dataset.event !== (pick?.kind === "event" ? pick.id : null)) return;
    stepFocus.current = null;
    const other = dir === "next" ? "previous" : "next";
    const enabled = (d: string) =>
      box.querySelector<HTMLButtonElement>(`[data-testid="tl-event-${d}"]:not(:disabled)`);
    (enabled(dir) ?? enabled(other) ?? box).focus({ preventScroll: true });
  }, [pick, eventMark]);
  /** Hide the picked Subject, and close the pick; the filter row lists it, with Show. */
  const hidePick = () => {
    if (!picked) return;
    // An update, not `f`: a burst of hides all sticks.
    s.setTimelineFilters(hideLane(picked.id));
    closePick();
  };
  // On a phone the picked Lane opens in a sheet from the bottom instead.
  const sheet = width < 520;
  /** The picked Subject's years, from `y1` down to `y2`: a light band. */
  const band = (y1: number, y2: number) => {
    if (!pickYears || !picked) return null;
    const x1 = x(pickYears[0]);
    const w = Math.max(x(pickYears[1]) - x1, 2);
    return (
      <rect
        data-testid="tl-pick-band"
        x={x1}
        y={y1}
        width={w}
        height={Math.max(y2 - y1, 0)}
        fill={`var(--c-${picked.type === "other" ? "note" : picked.type})`}
        fillOpacity={0.08}
        className="pointer-events-none"
      />
    );
  };
  /**
   * The picked Event's moment, from `y1` down to `y2`: a line at its Date, a
   * band over its Span (in its bar's parts when an end is a range) or over
   * the years of its range.
   */
  const moment = (y1: number, y2: number, where: string) => {
    if (!eventMark) return null;
    const x1 = x(eventMark.from);
    if (eventMark.rangeEnd != null) {
      // Hatched over the range's bar, as its mark and Event line are (ADR 0036).
      const [a, b] = rangeBar({ from: eventMark.from, rangeEnd: eventMark.rangeEnd }, x);
      const { fill, def } = rangeFill(`${fadeIds}-moment-${where}`, "var(--c-event)");
      return (
        <g className="pointer-events-none">
          {def}
          <rect
            data-testid="tl-pick-moment"
            data-doc={eventMark.doc.id}
            data-range="true"
            x={a}
            y={y1}
            width={b - a}
            height={Math.max(y2 - y1, 0)}
            fill={fill}
            fillOpacity={0.3}
          />
        </g>
      );
    }
    const parts = spanParts(eventMark, x, GUTTER + plotW);
    if (parts) {
      // A Span with a range end: in its bar's parts, as its mark and Event line are.
      return (
        <g
          data-testid="tl-pick-moment"
          data-doc={eventMark.doc.id}
          className="pointer-events-none"
        >
          <BarParts
            parts={parts}
            id={`${fadeIds}-moment-${where}`}
            color="var(--c-event)"
            y={y1}
            h={Math.max(y2 - y1, 0)}
            rx={0}
            from={eventMark.fromCertainty}
            to={eventMark.toCertainty}
            fillOpacity={{ solid: 0.12, hatched: 0.3 }}
          />
        </g>
      );
    }
    const span = eventMark.to != null;
    return (
      <rect
        data-testid="tl-pick-moment"
        data-doc={eventMark.doc.id}
        x={span ? x1 : x1 - 1}
        y={y1}
        width={span ? Math.max(x(markEnd(eventMark)) - x1, 2) : 2}
        height={Math.max(y2 - y1, 0)}
        fill="var(--c-event)"
        fillOpacity={span ? 0.12 : 0.6}
        className="pointer-events-none"
      />
    );
  };
  /** The dashed year lines, from `y1` down to `y2`. */
  const tickLines = (y1: number, y2: number) =>
    ticks.map((y) => (
      <line
        key={y}
        x1={x(y)}
        x2={x(y)}
        y1={y1}
        y2={y2}
        className="stroke-border"
        strokeDasharray="2 4"
      />
    ));
  /** A mark entered: its Event line's emphasis, and a Cluster's card. */
  const enterMark = (p: Placed, on: Emphasis, cx: number, cy: number) => {
    setHover({ key: p.key, on });
    showCard(p, cx, cy, on);
  };
  /** The Events Lane: its name at the plot's edge, its marks in the plot. */
  const laneRow = (lane: Lane, top: number, clip: string) => (
    <TimelineLane
      key={lane.id}
      lane={lane}
      placed={placed}
      titles={titles}
      countLabel={(n) => t.tl_event_count(fmt.number(n))}
      top={top}
      clip={clip}
      left={GUTTER}
      fadeId={`${fadeIds}-events`}
      onCluster={openCluster}
      onPick={choose}
      onEnter={enterMark}
      onLeave={() => setHover(null)}
    />
  );
  const pickActions = picked && (
    <>
      <Button
        size="sm"
        variant="ghost"
        data-testid="tl-pick-hub"
        className="h-auto min-w-0 text-xs"
        onClick={() => s.openDoc(picked.id)}
      >
        <FileText />
        {t.tl_pick_hub}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        data-testid="tl-pick-zoom"
        className="h-auto min-w-0 text-xs"
        onClick={() => pickYears && move(pickZoomView(pickYears))}
      >
        <Scan />
        {t.tl_pick_zoom}
      </Button>
      {/* Nothing is hidden by hand on a card (spec #628). */}
      {!card && (
        <Button
          size="sm"
          variant="ghost"
          data-testid="tl-pick-hide"
          aria-label={t.tl_lane_hide(picked.title)}
          className="h-auto min-w-0 text-xs"
          onClick={hidePick}
        >
          <EyeOff />
          {t.tl_pick_hide}
        </Button>
      )}
    </>
  );
  const pickedEl = picked && (
    <TimelinePickedLane
      lane={picked}
      placed={pickPlaced}
      labels={pickLabels}
      width={svgW}
      clip={clipPick}
      gutter={GUTTER}
      plotW={plotW}
      fadeId={`${fadeIds}-pick`}
      plotProps={plotHandlers}
      actions={pickActions}
      sectionRef={pickEl}
      onClose={closePick}
      onCluster={openCluster}
      onPick={choose}
      onEnter={enterMark}
      onLeave={() => setHover(null)}
      background={(h) => (
        <>
          {tickLines(0, h)}
          <g clipPath={`url(#${clipPick})`}>
            {band(0, h)}
            {moment(0, h, "pick")}
          </g>
          {lines.length > 0 && (
            <EventLinesLayer
              lines={lines}
              top={0}
              bottom={h}
              active={active}
              clip={clipPick}
              below
            />
          )}
        </>
      )}
    />
  );
  const eventEl = eventMark && eventCard && (
    <TimelineEventCard
      // A new Event, a new card: its alive list cut again.
      key={eventMark.doc.id}
      mark={eventMark}
      details={eventCard.details}
      alive={eventCard.alive}
      sectionRef={cardEl}
      onClose={closeEvent}
      actions={
        <>
          <Button
            size="sm"
            variant="ghost"
            data-testid="tl-event-hub"
            className="h-auto min-w-0 text-xs"
            onClick={() => s.openDoc(eventMark.doc.id)}
          >
            <FileText />
            {t.tl_pick_hub}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            data-testid="tl-event-previous"
            className="h-auto min-w-0 text-xs"
            disabled={!steps?.previous}
            title={steps?.previous?.doc.title}
            onClick={() => steps?.previous && step(steps.previous, "previous")}
          >
            <ChevronLeft />
            {t.tl_event_previous}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            data-testid="tl-event-next"
            className="h-auto min-w-0 text-xs"
            disabled={!steps?.next}
            title={steps?.next?.doc.title}
            onClick={() => steps?.next && step(steps.next, "next")}
          >
            {t.tl_event_next}
            <ChevronRight />
          </Button>
        </>
      }
    />
  );
  // The pick, under the Events Lane: the picked Subject's Lane, then the
  // picked Event's card.
  const pickEls = shown && (
    <div onFocus={() => (hadFocus.current = true)}>
      {pickedEl}
      {eventEl}
    </div>
  );
  const eraLabels = { bce: t.bce, ce: t.ce };
  // Whether the first click of a double-click was on an empty spot: one on a
  // Cluster zooms, and its second click may land on a spot it emptied.
  const firstOnSpot = useRef(false);
  /**
   * A double-click or a hold at `clientX` on `target`: on an empty spot of a
   * plot (no mark, Cluster, Lane name or button), New Event opens with that
   * spot's Start Date, written by the engine in the app language, and on the
   * picked Lane its Character or Place. Nothing is written before Create;
   * Cancel gives the focus back to the Timeline. Answers whether it took
   * the gesture: not on a mark, nor where no Date can be aimed at.
   */
  function addAt(target: EventTarget | null, clientX: number): boolean {
    // A card only shows: no Event is added from it.
    if (card) return false;
    const plot = emptySpot(target);
    if (!plot) return false;
    const left = plot.getBoundingClientRect().left;
    const at = spotDate(clientX - left, [from, to], { gutter: GUTTER, width: plotW });
    if (!at) return false;
    const subject = plot.getAttribute("data-plot") === "pick" ? picked : null;
    const docs = s.docs;
    api
      .writeDate(at, lang, "")
      .then((start) => {
        addOpen.current = true;
        s.setDialog({
          kind: "new",
          type: "event",
          fields: spotEventFields(start, subject, docs),
        });
      })
      .catch(console.error);
    return true;
  }
  // The New Event window an empty spot opened, closed without leaving the
  // Timeline (Cancel, Escape): the focus it held goes back to the Timeline,
  // never to nowhere. The dialog hands it to no trigger, as it has none.
  const addOpen = useRef(false);
  useEffect(() => {
    if (s.dialog || !addOpen.current) return;
    addOpen.current = false;
    refocusIfLost({ preventScroll: true });
  }, [s.dialog]);

  return (
    <div
      className="flex h-full flex-col"
      // A double-click opens the Hub of what its first click picked, whatever
      // is under the pointer now (another Subject's mark or name), so its
      // second click does nothing; any other first click forgets it.
      onClickCapture={(e) => {
        if (e.detail <= 1) {
          clicked.current = null;
          firstOnSpot.current = emptySpot(e.target) != null;
        } else if (clicked.current) e.stopPropagation();
      }}
      onDoubleClick={(e) => {
        const id = clicked.current;
        clicked.current = null;
        if (id) s.openDoc(id);
        else if (firstOnSpot.current) addAt(e.target, e.clientX);
        firstOnSpot.current = false;
      }}
      // Escape closes the pick, from anywhere in the view (not from a
      // popover's portal, which handles its own Escape).
      // The Event's card goes first, then the Subject's Lane.
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !shown || e.defaultPrevented) return;
        if (!e.currentTarget.contains(e.target as Node)) return;
        e.preventDefault();
        if (eventMark) closeEvent();
        else closePick();
      }}
    >
      {!card && (
        <ViewHeader
          title={t.views.timeline}
          icon={<CalendarRange />}
          tutorials={{ kind: "timeline" }}
          // Tighter below 360px, so six buttons and the Tutorials' "?" stay
          // on one row on a 320px phone.
          className="max-[359px]:gap-1 max-[359px]:px-2"
        >
          {/* Only the room the title and the buttons leave, so the longer
              gesture hint never cuts the title short. */}
          <span className="hidden min-w-0 flex-1 basis-0 truncate text-xs text-muted-foreground md:inline">
            {nothing ? t.no_timeline : t.timeline_hint(MOD)}
          </span>
          <div className="ml-auto flex items-center gap-1">
            {/* Icon-only, so the row still fits a 320px phone in French. */}
            <Button
              size="icon-sm"
              variant="outline"
              data-testid="tl-undo"
              aria-label={t.tl_undo}
              title={t.tl_undo}
              disabled={!canUndo}
              onClick={undo}
            >
              <Undo2 />
            </Button>
            <Button
              size="icon-sm"
              variant="outline"
              data-testid="tl-zoom-in"
              aria-label={t.zoom_in}
              onClick={() => zoom(0.5)}
            >
              <ZoomIn />
            </Button>
            <Button
              size="icon-sm"
              variant="outline"
              data-testid="tl-zoom-out"
              aria-label={t.zoom_out}
              onClick={() => zoom(2)}
            >
              <ZoomOut />
            </Button>
            <Button
              size="icon-sm"
              variant="outline"
              data-testid="tl-fit"
              aria-label={t.zoom_fit}
              onClick={() => move(null)}
            >
              <Maximize2 />
            </Button>
            <Button
              size="sm"
              variant="outline"
              aria-label={t.types.event}
              title={t.types.event}
              onClick={() => s.setDialog({ kind: "new", type: "event" })}
            >
              <Plus />
              {/* Icon-only in a header under 420px, on a phone or in a Pane
                  beside another: beside the icon buttons (Back and Undo zoom or
                  move among them), "Événement" pushes the row past its end. */}
              <span className="hidden @min-[420px]/view-header:inline">{t.types.event}</span>
            </Button>
          </div>
        </ViewHeader>
      )}
      {!card && (
        <TimelineFilterRow
          phone={sheet}
          rows={rows}
          lanes={allLanes}
          matched={matched}
          loaded={!!data}
          tags={tagChips}
          dates={propChips}
          undated={perioded.undated}
          period={period}
          onPick={(p) => { choose(p, true); s.setTimelineGoTo(p.id); }}
        />
      )}
      <div
        ref={host}
        data-testid="timeline"
        // Focusable, so ← → ↑ ↓ + − 0 work on it (`timelineKey`).
        tabIndex={0}
        role="region"
        aria-label={t.tl_plot_label}
        onKeyDown={onKeyDown}
        // What in it holds the focus, for when it goes (`focusedEl`). Off
        // only when the focus went to something else: one removed with the
        // focus leaves it on nothing.
        onFocus={(e) => (focusedEl.current = e.target === e.currentTarget ? null : e.target)}
        onBlur={(e) => {
          if (e.relatedTarget) focusedEl.current = null;
        }}
        // A row scrolled to as it takes the focus (a Subject's mark, a
        // section's title) lands below the pinned header, not under it.
        style={{ scrollPaddingTop: allLanes.length ? headPx || headH : undefined }}
        // The vertical scrollbar always has its room, or one that comes or
        // goes as the years move would change the plot's width and so pack
        // the rows again. Not `scrollbar-gutter`: macOS 15.0's WebKit lacks it.
        className="thin-scroll relative min-h-0 flex-1 overflow-x-auto overflow-y-scroll outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        {card && !data ? (
          // A card not yet drawn: it keeps its box, so the page does not jump.
          <div data-testid="timeline-card-waiting" className="flex size-full min-w-0 items-center justify-center p-3 text-center text-xs text-muted-foreground">
            <p className="min-w-0">{t.dashboard.timeline_drawing}</p>
          </div>
        ) : card && allLanes.length === 0 ? (
          <div className="flex size-full min-w-0 items-center justify-center p-3 text-center">
            <p data-testid="dashboard-timeline-empty" className="min-w-0 text-xs text-muted-foreground">
              {t.dashboard.timeline_empty}
            </p>
          </div>
        ) : allLanes.length === 0 ? (
          <div className="flex flex-col items-start gap-2 p-8">
            <p data-testid="tl-empty" className="text-sm text-muted-foreground">
              {t.no_timeline}
            </p>
            {/* Every Date outside the limits: nothing is drawn, but they can be found. */}
            {outside.length > 0 && <OutsideDates rows={outside} />}
          </div>
        ) : (
          <>
            {/* The pinned header: the axis and the Events Lane stay in
                place while the rows below scroll. */}
            <div
              ref={headEl}
              data-testid="tl-head"
              data-pinned={pinned ? "events" : "axis"}
              className="sticky top-0 z-10 bg-background"
              style={{ width: svgW }}
            >
              {/* Finding your way: the years on screen written out, the
                  Dates nothing draws, and the Overview strip. */}
              <div data-testid="tl-overview" className="px-2 pt-1.5">
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 pb-1 text-xs">
                  <span data-testid="tl-range" className="min-w-0 tabular-nums">
                    {writtenRange([from, to], {
                      bce: t.bce,
                      ce: t.ce,
                      number: fmt.number,
                      years: t.tl_range_years,
                    })}
                  </span>
                  {!card && outside.length > 0 && <OutsideDates rows={outside} />}
                </div>
                {!card && (
                  <OverviewStrip
                    extent={extent}
                    view={view}
                    rows={rows}
                    period={ordered(pf.period)}
                    width={svgW - 16}
                    onMove={move}
                    nextGesture={nextGesture}
                    onZoom={zoomGesture}
                  />
                )}
              </div>
              <div className="relative">
                <svg
                  data-testid="tl-head-plot"
                  data-plot="head"
                  width={svgW}
                  height={headH}
                  className={plotClass}
                  {...plotHandlers}
                >
                  <defs>
                    <clipPath id={clipId}>
                      <rect x={GUTTER} y={0} width={plotW} height={headH} />
                    </clipPath>
                  </defs>
                  {/* axis */}
                  <g className="text-[11px] fill-muted-foreground">
                    <line
                      x1={GUTTER}
                      x2={GUTTER + plotW}
                      y1={AXIS_H - 8}
                      y2={AXIS_H - 8}
                      className="stroke-border"
                    />
                    {tickLines(AXIS_H - 12, headH)}
                    {ticks.map((y) => {
                      const text = formatYear(y, eraLabels);
                      // With no margin, a year at the very edge would be
                      // cut: its line stays, its label goes (3px for what `labelWidth` misses).
                      if (Math.abs(x(y) - svgW / 2) + labelWidth(text) / 2 + 3 > svgW / 2) return null;
                      return (
                        <text
                          key={y}
                          data-testid="tl-year"
                          x={x(y)}
                          y={AXIS_H - 14}
                          textAnchor="middle"
                          className="tabular-nums"
                        >
                          {text}
                        </text>
                      );
                    })}
                  </g>
                  {lines.length > 0 && (
                    <EventLinesLayer
                      lines={lines}
                      // From the Events Lane's marks down; the rows below
                      // carry them on.
                      top={AXIS_H + EVENTS_MARK_Y}
                      bottom={headH}
                      active={active}
                      clip={clipId}
                    />
                  )}
                  <g clipPath={`url(#${clipId})`}>
                    {band(AXIS_H - 8, headH)}
                    {moment(AXIS_H - 8, headH, "head")}
                  </g>
                  {eventsLane && laneRow(eventsLane, AXIS_H, clipId)}
                </svg>
                {!sheet && pickEls}
                {/* Always mounted, so a screen reader announces the hint
                    when it appears in the live region. */}
                <div
                  role="status"
                  className="absolute right-2 top-1 z-20 min-w-0 max-w-[calc(100%-1rem)] sm:max-w-sm"
                >
                  {wheelHint && (
                    <div
                      data-testid="tl-wheel-hint"
                      className="flex min-w-0 items-center gap-2 rounded-lg border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md"
                    >
                      <span className="min-w-0">{t.tl_wheel_hint(MOD)}</span>
                      <Button
                        size="sm"
                        variant="ghost"
                        data-testid="tl-wheel-hint-close"
                        className="h-auto min-h-7 shrink-0 px-2 text-xs"
                        onClick={closeWheelHint}
                      >
                        {t.tl_wheel_hint_close}
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            </div>
            {/* The rows that scroll. */}
            <svg
              ref={bodyEl}
              data-testid="tl-body-plot"
              data-plot="body"
              width={svgW}
              height={bodyH}
              className={plotClass}
              data-from={Math.round(from)}
              data-to={Math.round(to)}
              // Every row, drawn or not: only those in view are in the page.
              data-rows={layout.rows}
              {...plotHandlers}
              // The Subject holding the keyboard focus keeps its row drawn.
              onFocus={(e) => {
                setFocusedId(
                  (e.target as Element).closest("[data-testid=tl-subject]")?.getAttribute("data-subject") ?? null,
                );
                enterFromAfter(e);
              }}
              onBlur={() => setFocusedId(null)}
              // Tab and Shift+Tab in the rows' order (`tabStep`).
              onKeyDown={tabStep}
            >
              <defs>
                <clipPath id={clipBelow}>
                  <rect x={GUTTER} y={0} width={plotW} height={bodyH} />
                </clipPath>
              </defs>
              {tickLines(0, bodyH)}
              <g clipPath={`url(#${clipBelow})`}>
                {band(0, bodyH)}
                {moment(0, bodyH, "body")}
              </g>
              {lines.length > 0 && layout.rows > 0 && (
                <EventLinesLayer
                  lines={lines}
                  // On to the bottom of the last row.
                  top={0}
                  bottom={layout.height}
                  active={active}
                  clip={clipBelow}
                  below
                />
              )}
              <TimelineRows
                layout={drawn}
                x={x}
                plot={[GUTTER, GUTTER + plotW]}
                ypp={ypp}
                packedAt={packYpp}
                width={svgW}
                clip={clipBelow}
                fadeId={`${fadeIds}-row`}
                sectionTitle={(k) => t.types_plural[k] ?? k}
                count={fmt.number}
                onFold={onFold}
                widthOf={labelWidth}
                dimmed={dimmed}
                pickedId={picked?.id ?? null}
                keep={keep}
                onCluster={openCluster}
                onPick={choose}
                onEnter={enterMark}
                onLeave={() => setHover(null)}
              />
            </svg>
          </>
        )}
        {card && allLanes.length > 0 && nothing && (
          // Only its years left what a card shows: the way back to all of it.
          <div className="pointer-events-none absolute inset-x-0 top-1/3 flex min-w-0 flex-col items-center gap-2 px-3 text-center">
            <p data-testid="tl-empty" className="min-w-0 text-xs text-muted-foreground">
              {t.dashboard.timeline_out_of_view}
            </p>
            <Button
              size="sm"
              variant="outline"
              className="pointer-events-auto h-auto min-h-8 whitespace-normal"
              data-testid="timeline-card-fit-all"
              onClick={() => move(null)}
            >
              <Maximize2 />
              <span className="min-w-0">{t.dashboard.timeline_fit_all}</span>
            </Button>
          </div>
        )}
        {!card && allLanes.length > 0 && nothing && (
          <div className="pointer-events-none absolute inset-x-0 top-1/3 flex flex-col items-center gap-3 px-8 text-center">
            <p
              data-testid="tl-empty"
              className="text-sm text-muted-foreground"
            >
              {hiddenMatched.length > 0
                ? t.tl_hidden_matches(hiddenMatched.length)
                : filtered
                  ? t.tl_filtered_empty
                  : t.tl_filter_in_view}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {hiddenMatched.length > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  className="pointer-events-auto h-auto min-h-8"
                  data-testid="tl-empty-show-hidden"
                  onClick={() => {
                    const back = new Set(hiddenMatched);
                    s.setTimelineFilters({
                      ...f,
                      hiddenLanes: f.hiddenLanes.filter((id) => !back.has(id)),
                    });
                  }}
                >
                  {t.tl_hidden_show}
                </Button>
              )}
              {filtered && (
                <Button
                  size="sm"
                  variant="outline"
                  className="pointer-events-auto h-auto min-h-8"
                  data-testid="tl-empty-clear"
                  onClick={clearAll}
                >
                  {t.tl_filter_clear}
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
      {/* The pick on a phone: a sheet from the bottom, at most half the
          screen, the Timeline above it still scrolling, moving and zooming.
          Not modal: nothing is covered. */}
      {sheet && pickEls && (
        <div
          data-testid="tl-pick-sheet"
          className={`thin-scroll ${card ? "max-h-[50%]" : "max-h-[50dvh]"} shrink-0 overflow-auto rounded-t-xl border-t bg-background shadow-[0_-4px_12px_rgb(0_0_0/0.08)]`}
        >
          {pickEls}
        </div>
      )}
      {cluster && (
        <ClusterCard
          state={cluster}
          onZoom={() => zoomToCluster(cluster.p)}
          onPick={(p) => choose(p, true)}
          onClose={(escaped) => {
            // The card goes with the focus in it: back to the Cluster it came
            // from after Escape, else to the Timeline (a pick then moves it on).
            const inCard = document.activeElement?.closest("[data-testid=tl-cluster-card]");
            setCluster(null);
            if (!inCard) return;
            const back = cluster.el;
            if (escaped && (back instanceof SVGElement || back instanceof HTMLElement) && back.isConnected)
              back.focus();
            else host.current?.focus();
          }}
        />
      )}
    </div>
  );
}
