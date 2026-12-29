// Timeline: every dated thing along the Bible's chronology (PLAN §14).
// Events lane on top, then one lane per Subject carrying at least one Date.
// A span (start+end, born+died) is a bar; any other Date Property is a mark
// labelled by its name (`propertyLabel`); an Event is also drawn on the lanes
// of the Characters and Place it names. The year axis and the Events Lane
// stay pinned at the top while the Lanes scroll. One job per gesture
// (`timelineInput`): the plain wheel scrolls the Lanes, Shift + wheel, a
// sideways wheel, a drag or a sideways swipe moves through the years, Ctrl/⌘
// + wheel or a pinch zooms around the pointer, never past the drawing limits
// (`TIMELINE_LIMITS`). Each move is recorded for Back (`recordView`), one step
// per gesture. Above the axis, the years on screen are written out
// (`writtenRange`) beside the note on the Dates outside the limits
// (`OutsideDates`), over the Overview strip (`OverviewStrip`), which runs over
// the Vault extent whatever the filters.
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { CalendarRange, EyeOff, Maximize2, Plus, Search, Undo2, ZoomIn, ZoomOut } from "lucide-react";
import { api } from "@/lib/api";
import {
  activeCount,
  cullToView,
  emphasizedLines,
  eventLines,
  type Emphasis,
  canGoBack,
  clampView,
  drawableLanes,
  goBack,
  NO_HISTORY,
  outsideLimits,
  panView,
  recordView,
  vaultExtent,
  type View,
  type ViewHistory,
  yearTicks,
  zoomAround,
  hiddenLaneList,
  hiddenMatches,
  clearFilters,
  leastCertain,
  markTitle,
  matchedLanes,
  NO_FILTERS,
  formatYear,
  placeMarks,
  runsOnAttr,
  propertyNames,
  resolveLabels,
  type EventLine,
  type Lane,
  type LaneInput,
  type Mark,
  type Placed,
} from "@/lib/timeline";
import { writtenRange } from "@/lib/overviewStrip";
import { timelineKey, wheelHintDue, wheelIntent } from "@/lib/timelineInput";
import { MOD } from "@/lib/keys";
import { filterByPeriod, isFiltered, itemsOf, NO_PERIOD_FILTER, tiesOf } from "@/lib/period";
import { useTagsByDoc } from "@/lib/useTagsByDoc";
import { useQuery } from "@/lib/useQuery";
import { TimelineFilters } from "@/components/TimelineFilters";
import { hideLane } from "@/lib/timelineFilters";
import { PeriodBar } from "@/components/PeriodBar";
import { Input } from "@/components/ui/input";
import { useStore } from "@/lib/store";
import { propertyLabel, useFormat, useT } from "@/i18n";
import { OutsideDates, OverviewStrip } from "@/components/OverviewStrip";
import { ViewHeader } from "@/components/ViewHeader";
import { Button } from "@/components/ui/button";
import { TypeDot } from "@/components/DocLink";
import {
  certaintyAttrs,
  pointLook,
  spanFill,
  useFadeIds,
} from "@/components/CertaintyShapes";

const GUTTER_WIDE = 150;
const GUTTER_NARROW = 84; // a phone cannot spare 150px of lane labels
const RIGHT_PAD = 24;
const AXIS_H = 36;
const LANE_H = 34;
/** Wheel events closer together than this are one gesture, one step Back. */
const WHEEL_GESTURE_MS = 300;
/** ← → move this share of the years on screen. */
const KEY_PAN = 0.1;
/** ↑ ↓ scroll this many Lanes. */
const KEY_SCROLL_LANES = 3;
/** How long the wheel hint stays, unless dismissed first. */
const WHEEL_HINT_MS = 8000;

/** Roughly how wide an 11px label draws, without measuring the SVG text. */
const labelWidth = (label: string) => label.length * 5.7;

/** A mark's colour: its document type's. */
const color = (m: Mark) => `var(--c-${m.type === "other" ? "note" : m.type})`;

/** Capturing a pointer the browser does not know about throws; the drag works without it. */
function capture(el: Element, id: number) {
  try {
    el.setPointerCapture(id);
  } catch {
    /* synthetic pointer, or already released */
  }
}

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
        if (l.x2 != null) {
          // A band is treated as its bar is: faded at an uncertain end only.
          const { fill, def } = spanFill(
            `${ids}-${i}`,
            "var(--c-event)",
            l.x2 - l.x,
            l.fromCertainty,
            l.toCertainty,
          );
          return (
            <g key={l.key}>
              {def}
              <rect
                {...common}
                data-from-certainty={l.fromCertainty}
                data-to-certainty={l.toCertainty}
                x={l.x}
                y={top}
                width={l.x2 - l.x}
                height={bottom - top}
                fill={fill}
                fillOpacity={on ? 0.16 : 0.06}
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

/** The members of a Cluster, listed where the pointer met it (PLAN §16.7). */
function ClusterCard({
  state,
  onZoom,
  onClose,
}: {
  state: { p: Placed; x: number; y: number };
  onZoom: () => void;
  onClose: () => void;
}) {
  const s = useStore();
  const t = useT();
  const left = Math.max(8, Math.min(state.x - 100, window.innerWidth - 232));
  const top = Math.min(state.y + 10, window.innerHeight - 200);
  return (
    <div
      data-testid="tl-cluster-card"
      className="fixed z-50 w-56 rounded-xl border bg-popover p-2 text-popover-foreground shadow-lg"
      style={{ left, top }}
      onPointerLeave={onClose}
    >
      <ul className="thin-scroll max-h-40 overflow-auto">
        {state.p.marks.map((m) => (
          <li key={m.key}>
            <button
              type="button"
              className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-xs hover:bg-accent"
              onClick={() => {
                onClose();
                s.openDoc(m.doc.id);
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

export function TimelineView() {
  const s = useStore();
  const t = useT();
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(900);
  const fadeIds = useFadeIds();
  // The view, or null to show the Vault extent (Fit all). In memory only.
  const [range, setRange] = useState<View | null>(null);
  // The views Back returns to; the Back button reads it (`goBack`, `canGoBack`).
  const [history, setHistory] = useState<ViewHistory>(NO_HISTORY);
  const fmt = useFormat();
  // Each press, pinch and wheel burst gets its own id: one gesture, one step Back.
  const gestures = useRef(0);
  const nextGesture = (kind: string) => `${kind}-${++gestures.current}`;
  // The latest wheel burst: a new kind (pan after zoom) is a new gesture too.
  const wheel = useRef<{ id: string; kind: string; at: number } | null>(null);
  // A held key repeats as one gesture.
  const keyGesture = useRef<string | null>(null);
  // The hint on how to zoom, at the first plain wheel on this Device.
  const [wheelHint, setWheelHint] = useState(false);
  const drag = useRef<{ x: number; from: number; to: number; gesture: string } | null>(null);
  // Live touch points, so a second finger turns the drag into a pinch.
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<
    { dist: number; from: number; to: number; gesture: string } | null
  >(null);

  // Any Subject may carry a Date and any document may Tag one, so the Lanes
  // move with the whole vault. Three reads that have to agree with each
  // other, so they are one query and arrive together.
  const { data } = useQuery({
    key: [],
    deps: { any: true },
    fetch: async () => {
      const [rows, links, characters, docTags, placeTies, members] = await Promise.all([
        api.timeline(),
        api.eventLinks(),
        // How many Characters each Event names: where it shows (ADR 0028).
        api.eventCharacters(),
        api.timelineTags(),
        api.placeTies(),
        // The Places inside each region's Border (ADR 0023).
        api.regions(),
      ]);
      return { rows, links, characters, docTags, placeTies, members };
    },
  });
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

  const f = s.timelineFilters;
  const pf = s.periodFilter;
  // The Tags the Lanes carry come with the Dates; an undated Character or
  // Event only matters to the "undated not shown" count, and only when it
  // carries a chosen Tag, so those are asked for by Tag.
  const tagsByDoc = useTagsByDoc(pf.tags, docTags);
  // The Period filter decides per document, before the Timeline's own filters
  // narrow the rows: every Character and Event is an item, dated or not, so
  // the ones the Period hides for having no Date can be counted.
  const perioded = useMemo(() => {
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
  }, [rows, s.docs, tagsByDoc, f.hiddenTypes, pf, ties, data]);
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
  const allLanes = useMemo(
    () => drawableLanes(matchedLanes(input(rows), NO_FILTERS)),
    [input, rows],
  );
  const matched = useMemo(
    () => drawableLanes(matchedLanes(input(perioded.rows), f)),
    [input, perioded.rows, f],
  );
  // The Vault extent ignores the filters, so narrowing them does not move the
  // view; Fit all shows it.
  const extent = useMemo(() => vaultExtent(allLanes), [allLanes]);
  const [from, to] = range ?? extent;
  /** Show `next`, kept inside the limits, and record the view it leaves for Back. */
  const move = useCallback(
    (next: View | null, gesture?: string) => {
      const after = next && clampView(next);
      setHistory((h) => recordView(h, [from, to], after ?? extent, gesture));
      setRange(after);
    },
    [from, to, extent],
  );
  /** Back: the view before the last move or zoom; it records nothing itself. */
  const back = () => {
    const b = goBack(history);
    if (!b.view) return;
    setHistory(b.history);
    setRange(b.view);
  };
  // The Dates nothing draws, whatever the filters: the note counts and lists them.
  const outside = useMemo(() => outsideLimits(rows), [rows]);
  const GUTTER = width < 520 ? GUTTER_NARROW : GUTTER_WIDE;
  const plotW = Math.max(200, width - GUTTER - RIGHT_PAD);
  const x = useCallback(
    (y: number) => GUTTER + ((y - from) / (to - from)) * plotW,
    [from, to, plotW, GUTTER],
  );
  const yearAt = (px: number) => from + ((px - GUTTER) / plotW) * (to - from);

  const zoom = useCallback(
    (factor: number, aroundYear?: number, gesture?: string) =>
      move(zoomAround([from, to], factor, aroundYear), gesture),
    [from, to, move],
  );

  /** One wheel burst of one kind, one gesture: one step Back. */
  const wheelGesture = (kind: string, at: number) => {
    const w = wheel.current;
    const id =
      w && w.kind === kind && at - w.at < WHEEL_GESTURE_MS ? w.id : nextGesture(`wheel-${kind}`);
    wheel.current = { id, kind, at };
    return id;
  };
  /** Years for `px` pixels of plot at the current zoom. */
  const yearsFor = (px: number) => (px / plotW) * (to - from);
  // The wheel: a native listener, not React's passive one, so the browser's
  // own scroll can be cancelled when the wheel moves or zooms instead. The
  // plain vertical wheel is left alone: the Lanes scroll, the years stay.
  const onWheel = useRef<(e: WheelEvent) => void>(() => {});
  onWheel.current = (e) => {
    const el = host.current;
    if (!el || allLanes.length === 0) return;
    const intent = wheelIntent(e, el.clientHeight);
    if (intent.kind === "scroll") {
      if (wheelHintDue(intent, s.settings?.timeline_wheel_hint_seen)) {
        setWheelHint(true);
        s.markWheelHintSeen();
      }
      return;
    }
    e.preventDefault();
    if (intent.kind === "none") return;
    const id = wheelGesture(intent.kind, e.timeStamp);
    if (intent.kind === "pan") {
      move(panView([from, to], yearsFor(intent.px)), id);
      return;
    }
    const px = e.clientX - el.getBoundingClientRect().left;
    zoom(intent.factor, px >= GUTTER ? yearAt(px) : undefined, id);
  };
  // A trackpad pinch in Safari's engine (the macOS and iOS app) is a
  // `gesture*` event rather than Ctrl + wheel. A pinch on a touch screen also
  // sends pointers, which `onPointerMove` already zooms by, so then it is only
  // kept from zooming the page.
  const onGesture = useRef<(e: Event & { scale?: number; clientX?: number }) => void>(
    () => {},
  );
  const trackpadPinch = useRef<{ from: number; to: number; gesture: string } | null>(null);
  onGesture.current = (e) => {
    e.preventDefault();
    const el = host.current;
    if (!el || allLanes.length === 0 || touches.current.size > 0) return;
    if (e.type === "gesturestart") {
      trackpadPinch.current = { from, to, gesture: nextGesture("pinch") };
      return;
    }
    const p = trackpadPinch.current;
    if (e.type === "gestureend" || !p || !e.scale) {
      if (e.type === "gestureend") trackpadPinch.current = null;
      return;
    }
    const px = (e.clientX ?? 0) - el.getBoundingClientRect().left;
    const center =
      px >= GUTTER ? p.from + ((px - GUTTER) / plotW) * (p.to - p.from) : undefined;
    move(zoomAround([p.from, p.to], 1 / e.scale, center), p.gesture);
  };
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const listen = (e: WheelEvent) => onWheel.current(e);
    const gesture = (e: Event) => onGesture.current(e);
    el.addEventListener("wheel", listen, { passive: false });
    for (const g of ["gesturestart", "gesturechange", "gestureend"])
      el.addEventListener(g, gesture, { passive: false });
    return () => {
      el.removeEventListener("wheel", listen);
      for (const g of ["gesturestart", "gesturechange", "gestureend"])
        el.removeEventListener(g, gesture);
    };
  }, []);
  useEffect(() => {
    if (!wheelHint) return;
    const timer = window.setTimeout(() => setWheelHint(false), WHEEL_HINT_MS);
    return () => window.clearTimeout(timer);
  }, [wheelHint]);
  /** ← → ↑ ↓ + − 0 on the focused Timeline, never while typing in a field. */
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const a = timelineKey(e);
    if (!a || allLanes.length === 0) return;
    e.preventDefault();
    if (a.kind === "scroll") {
      host.current?.scrollBy({ top: a.dir * KEY_SCROLL_LANES * LANE_H });
      return;
    }
    if (a.kind === "fit") {
      move(null);
      return;
    }
    const id =
      e.repeat && keyGesture.current ? keyGesture.current : nextGesture("key");
    keyGesture.current = id;
    if (a.kind === "pan") move(panView([from, to], a.dir * KEY_PAN * (to - from)), id);
    else zoom(a.factor, undefined, id);
  };
  /** The plot x of a pointer, and the two-finger midpoint / spread when pinching. */
  const spread = () => {
    const [a, b] = [...touches.current.values()];
    return { dist: Math.hypot(a.x - b.x, a.y - b.y), mid: (a.x + b.x) / 2 };
  };
  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    capture(e.currentTarget, e.pointerId);
    if (touches.current.size === 2) {
      drag.current = null;
      pinch.current = { dist: spread().dist, from, to, gesture: nextGesture("pinch") };
    } else {
      pinch.current = null;
      drag.current = { x: e.clientX, from, to, gesture: nextGesture("drag") };
    }
  };
  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (touches.current.has(e.pointerId))
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = pinch.current;
    if (p && touches.current.size === 2) {
      const { dist, mid } = spread();
      if (dist < 1) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const px = Math.max(mid - rect.left, GUTTER);
      const center = p.from + ((px - GUTTER) / plotW) * (p.to - p.from);
      move(zoomAround([p.from, p.to], p.dist / dist, center), p.gesture);
      return;
    }
    const d = drag.current;
    if (!d) return;
    const dy = ((e.clientX - d.x) / plotW) * (d.to - d.from);
    if (dy !== 0) move(panView([d.from, d.to], -dy), d.gesture);
  };
  const onPointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    touches.current.delete(e.pointerId);
    pinch.current = null;
    // The finger still down keeps panning from where it now is.
    const [rest] = [...touches.current.values()];
    drag.current = rest
      ? { x: rest.x, from, to, gesture: nextGesture("drag") }
      : null;
  };

  // Cluster members shown on hover, or on tap where there is no hover.
  const [card, setCard] = useState<
    { p: Placed; x: number; y: number; on: Emphasis } | null
  >(null);
  // The mark a mouse is over, for its Event line's emphasis; never remembered.
  const [hover, setHover] = useState<{ key: string; on: Emphasis } | null>(
    null,
  );
  const placedFor = useCallback(
    (lane: Lane) =>
      resolveLabels(placeMarks(lane.marks, x, GUTTER + plotW), labelWidth, GUTTER + plotW),
    [x, GUTTER, plotW],
  );
  const showCard = (p: Placed, cx: number, cy: number, on: Emphasis) =>
    setCard(p.marks.length > 1 ? { p, x: cx, y: cy, on } : null);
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

  // The cull comes last, so it narrows what the other filters already matched.
  const lanes = useMemo(
    () => (f.inView ? cullToView(matched, from, to) : matched),
    [matched, f.inView, from, to],
  );
  // The hidden Lanes the other filters would show: only asked for when
  // nothing shows, for the empty state's "N matching Lanes are hidden".
  const hiddenMatched = useMemo(() => {
    if (lanes.length > 0 || f.hiddenLanes.length === 0) return [];
    const unhidden = matchedLanes(input(perioded.rows), { ...f, hiddenLanes: [] });
    return hiddenMatches(f.inView ? cullToView(unhidden, from, to) : unhidden, f.hiddenLanes);
  }, [lanes.length, f, perioded.rows, input, from, to]);
  const hiddenDocs = useMemo(
    () => hiddenLaneList(f.hiddenLanes, s.docs),
    [f.hiddenLanes, s.docs],
  );
  // Placed once per render: the Events Lane's marks are also where its lines go.
  const placed = lanes.map((lane) => placedFor(lane));
  const eventsAt = lanes.findIndex((l) => l.id === "events");
  const lines =
    f.eventLines && eventsAt >= 0
      ? eventLines(placed[eventsAt], x, [GUTTER, GUTTER + plotW])
      : [];
  // A mark unmounted under the pointer (a zoom split its Cluster) gets no
  // pointerleave, so only a mark still drawn keeps its emphasis.
  const hovered =
    hover && placed[eventsAt]?.some((p) => p.key === hover.key)
      ? hover.on
      : null;
  const active = emphasizedLines([hovered, card?.on ?? null]);
  const filtered = isFiltered(pf, activeCount(f));
  const tagChips = useMemo(
    () => [...new Set(docTags.map((d) => d.tag))],
    [docTags],
  );
  const propChips = useMemo(() => propertyNames(rows), [rows]);

  const ticks = yearTicks(from, to, plotW);
  // The pinned header: the year axis, and the Events Lane when the filters
  // leave one (it is always the first Lane). The other Lanes scroll under it.
  const pinned = eventsAt === 0 ? 1 : 0;
  const headH = AXIS_H + pinned * LANE_H;
  // A floor of three Lanes' worth, so an empty result still leaves a plot the
  // user can pan and zoom back to where the Lanes are.
  const bodyH = (Math.max(lanes.length, 3) - pinned) * LANE_H + 8;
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
  const plotHandlers = {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel: onPointerUp,
  };
  const plotClass = "block touch-pan-y cursor-grab select-none active:cursor-grabbing";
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
  /** One Lane's row: its name in the gutter, its marks in the plot. */
  const laneRow = (lane: Lane, i: number, top: number, clip: string): ReactNode => {
    const mid = top + LANE_H / 2;
    return (
      <g
        key={lane.id}
        data-testid="tl-lane"
        data-lane={lane.id}
        data-type={lane.type}
        className="group/lane"
      >
        {/* HTML in the gutter, so the name truncates to whatever
            the hide button leaves it, in any language. */}
        <foreignObject x={0} y={top} width={GUTTER} height={LANE_H}>
          <div className="flex h-full min-w-0 items-center justify-end gap-0.5 pr-2">
            {lane.doc && (
              <button
                type="button"
                data-testid="tl-lane-hide"
                aria-label={t.tl_lane_hide(lane.title)}
                title={t.tl_lane_hide(lane.title)}
                className="flex h-8 w-6 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-fine:opacity-0 pointer-fine:group-hover/lane:opacity-100 pointer-fine:focus-visible:opacity-100"
                // The plot pans on a press anywhere in the SVG; not here.
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  // An update, not `f`: a burst of hides all sticks.
                  s.setTimelineFilters(hideLane(lane.id));
                }}
              >
                <EyeOff className="size-3.5" />
              </button>
            )}
            <span
              data-testid="tl-lane-name"
              className={
                lane.doc
                  ? "min-w-0 cursor-pointer truncate text-xs text-foreground hover:underline"
                  : "min-w-0 truncate text-[11px] font-semibold uppercase text-muted-foreground"
              }
              onClick={() => lane.doc && s.openDoc(lane.doc.id)}
            >
              {lane.title}
            </span>
          </div>
        </foreignObject>
        <g clipPath={`url(#${clip})`}>
          {placed[i].map((p, j) => {
            const [m] = p.marks;
            const cluster = p.marks.length > 1;
            const look = pointLook(m.fromCertainty);
            const bar =
              p.x2 != null
                ? spanFill(
                    `${fadeIds}-${i}-${j}`,
                    color(m),
                    p.x2 - p.x,
                    m.fromCertainty,
                    m.toCertainty,
                  )
                : null;
            const tint = color(m);
            // An Event also on the Events Lane is echoed small
            // here; one shown only on these Lanes reads like
            // the Lane's own Dates (ADR 0028).
            const onLane = m.echo === true;
            // A point over a span rides above the bar rather than on it.
            const cy = mid - (p.overSpan ? 7 : 0);
            const open = (e: ReactMouseEvent) => {
              e.stopPropagation();
              if (cluster) zoomToCluster(p);
              else s.openDoc(m.doc.id);
            };
            return (
              <g
                key={p.key}
                data-testid={cluster ? "tl-cluster" : "tl-mark"}
                data-doc={cluster ? undefined : m.doc.id}
                data-count={cluster ? p.marks.length : undefined}
                {...(cluster ? {} : certaintyAttrs(m, p.x2 != null))}
                data-runs-on={runsOnAttr(p)}
                className="cursor-pointer"
                onClick={open}
                onPointerEnter={(e) => {
                  const on = {
                    lane: lane.id,
                    pointer: e.pointerType,
                    marks: p.marks,
                  };
                  setHover({ key: p.key, on });
                  showCard(p, e.clientX, e.clientY, on);
                }}
                onPointerLeave={() => setHover(null)}
                // A span fades along its bar instead (`bar`).
                opacity={cluster || p.x2 != null ? 1 : look.opacity}
              >
                {!cluster && <title>{markTitle(m)}</title>}
                {bar?.def}
                {p.x2 != null ? (
                  <rect
                    x={p.x}
                    y={mid - (onLane ? 4 : 7)}
                    width={p.x2 - p.x}
                    height={onLane ? 8 : 14}
                    rx={4}
                    fill={bar?.fill}
                  />
                ) : cluster ? (
                  <>
                    <circle
                      cx={p.x}
                      cy={cy}
                      r={9}
                      fill="var(--background)"
                      stroke={tint}
                      strokeWidth={2}
                    />
                    <text
                      x={p.x}
                      y={cy + 3.5}
                      textAnchor="middle"
                      className="fill-foreground text-[10px] font-semibold tabular-nums"
                    >
                      {p.marks.length}
                    </text>
                  </>
                ) : (
                  <circle
                    cx={p.x}
                    cy={cy}
                    r={onLane ? 4 : 6}
                    fill={onLane || look.hollow ? "var(--background)" : tint}
                    stroke={tint}
                    strokeWidth={2}
                    strokeLinecap={look.hollow ? "round" : undefined}
                    strokeDasharray={look.dash}
                  />
                )}
                {p.label != null && !cluster && !onLane && (
                  <text
                    x={(p.x2 ?? p.x) + 8}
                    y={mid + 4}
                    className="pointer-events-none fill-foreground text-[11px]"
                  >
                    {p.label}
                  </text>
                )}
              </g>
            );
          })}
        </g>
      </g>
    );
  };
  const eraLabels = { bce: t.bce, ce: t.ce };

  return (
    <div className="flex h-full flex-col">
      <ViewHeader
        title={t.views.timeline}
        icon={<CalendarRange />}
        tutorials={{ kind: "timeline" }}
        // Tighter below 360px, so seven buttons and the Tutorials' "?" stay
        // on one row on a 320px phone.
        className="max-[359px]:gap-1 max-[359px]:px-2"
      >
        {/* Only the room the title and the buttons leave, so the longer
            gesture hint never cuts the title short. */}
        <span className="hidden min-w-0 flex-1 basis-0 truncate text-xs text-muted-foreground md:inline">
          {lanes.length === 0 ? t.no_timeline : t.timeline_hint(MOD)}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <div className="relative hidden lg:block">
            <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              data-testid="tl-search"
              value={f.search}
              onChange={(e) =>
                s.setTimelineFilters({ ...f, search: e.currentTarget.value })
              }
              placeholder={t.tl_filter_search}
              className="h-8 w-40 pl-7 text-xs"
            />
          </div>
          <TimelineFilters
            filters={f}
            onChange={s.setTimelineFilters}
            selectedTags={pf.tags}
            onTags={(tags) => s.setPeriodFilter({ ...pf, tags })}
            tagChoices={tagChips}
            props={propChips}
            typeLabel={(ty) => t.types_plural[ty] ?? ty}
            hidden={hiddenDocs}
          />
          {/* Icon-only, so the row still fits a 320px phone in French. */}
          <Button
            size="icon-sm"
            variant="outline"
            data-testid="tl-back"
            aria-label={t.tl_back}
            title={t.tl_back_title}
            disabled={!canGoBack(history)}
            onClick={back}
          >
            <Undo2 />
          </Button>
          <Button
            size="icon-sm"
            variant="outline"
            aria-label={t.zoom_in}
            onClick={() => zoom(0.5)}
          >
            <ZoomIn />
          </Button>
          <Button
            size="icon-sm"
            variant="outline"
            aria-label={t.zoom_out}
            onClick={() => zoom(2)}
          >
            <ZoomOut />
          </Button>
          <Button
            size="icon-sm"
            variant="outline"
            aria-label={t.zoom_fit}
            onClick={() => move(null)}
          >
            <Maximize2 />
          </Button>
          <Button
            size="sm"
            variant="outline"
            aria-label={t.types.event}
            onClick={() => s.setDialog({ kind: "new", type: "event" })}
          >
            <Plus />
            {/* Icon-only below 420px: beside five icon buttons (Back
                among them), "Événement" pushes the row past a 390px phone. */}
            <span className="hidden min-[420px]:inline">{t.types.event}</span>
          </Button>
        </div>
      </ViewHeader>
      <PeriodBar undated={perioded.undated} />
      <div
        ref={host}
        data-testid="timeline"
        // Focusable, so ← → ↑ ↓ + − 0 work on it (`timelineKey`).
        tabIndex={0}
        role="region"
        aria-label={t.tl_plot_label}
        onKeyDown={onKeyDown}
        // A Lane scrolled to (a focused hide button) lands below the pinned
        // header, not under it.
        style={{ scrollPaddingTop: allLanes.length ? headPx || headH : undefined }}
        className="thin-scroll relative min-h-0 flex-1 overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        {allLanes.length === 0 ? (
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
                place while the Lanes below scroll. */}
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
                  {outside.length > 0 && <OutsideDates rows={outside} />}
                </div>
                <OverviewStrip
                  extent={extent}
                  view={[from, to]}
                  rows={rows}
                  width={svgW - 16}
                  onMove={(next, gesture) => move(next, gesture)}
                  nextGesture={nextGesture}
                />
              </div>
              <div className="relative">
                <svg
                  data-testid="tl-head-plot"
                  width={svgW}
                  height={headH}
                  className={plotClass}
                  {...plotHandlers}
                >
                  <defs>
                    <clipPath id="tl-plot">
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
                    {ticks.map((y) => (
                      <text
                        key={y}
                        data-testid="tl-year"
                        x={x(y)}
                        y={AXIS_H - 14}
                        textAnchor="middle"
                        className="tabular-nums"
                      >
                        {formatYear(y, eraLabels)}
                      </text>
                    ))}
                  </g>
                  {lines.length > 0 && (
                    <EventLinesLayer
                      lines={lines}
                      // From the Events Lane's centre down; the Lanes below
                      // carry them on.
                      top={AXIS_H + LANE_H / 2}
                      bottom={headH}
                      active={active}
                      clip="tl-plot"
                    />
                  )}
                  {pinned === 1 && laneRow(lanes[0], 0, AXIS_H, "tl-plot")}
                </svg>
                {wheelHint && (
                  <div
                    data-testid="tl-wheel-hint"
                    role="status"
                    className="absolute right-2 top-1 z-20 flex max-w-[calc(100%-1rem)] min-w-0 items-center gap-2 rounded-lg border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md sm:max-w-sm"
                  >
                    <span className="min-w-0">{t.tl_wheel_hint(MOD)}</span>
                    <Button
                      size="sm"
                      variant="ghost"
                      data-testid="tl-wheel-hint-close"
                      className="h-auto min-h-7 shrink-0 px-2 text-xs"
                      onClick={() => setWheelHint(false)}
                    >
                      {t.tl_wheel_hint_close}
                    </Button>
                  </div>
                )}
              </div>
            </div>
            {/* The Lanes that scroll. */}
            <svg
              width={svgW}
              height={bodyH}
              className={plotClass}
              data-from={Math.round(from)}
              data-to={Math.round(to)}
              {...plotHandlers}
            >
              <defs>
                <clipPath id="tl-plot-below">
                  <rect x={GUTTER} y={0} width={plotW} height={bodyH} />
                </clipPath>
              </defs>
              {tickLines(0, bodyH)}
              {/* stripes: drawn before the Event lines, which sit above them */}
              {lanes.map((lane, i) =>
                i % 2 === 1 ? (
                  <rect
                    key={lane.id}
                    x={0}
                    y={(i - pinned) * LANE_H}
                    width={svgW}
                    height={LANE_H}
                    className="fill-muted/40"
                  />
                ) : null,
              )}
              {lines.length > 0 && lanes.length > pinned && (
                <EventLinesLayer
                  lines={lines}
                  // On to the bottom of the last Lane.
                  top={0}
                  bottom={(lanes.length - pinned) * LANE_H}
                  active={active}
                  clip="tl-plot-below"
                  below
                />
              )}
              {lanes.map((lane, i) =>
                i < pinned ? null : laneRow(lane, i, (i - pinned) * LANE_H, "tl-plot-below"),
              )}
            </svg>
          </>
        )}
        {allLanes.length > 0 && lanes.length === 0 && (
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
                  onClick={() => {
                    s.setTimelineFilters(clearFilters(f));
                    s.setPeriodFilter(NO_PERIOD_FILTER);
                  }}
                >
                  {t.tl_filter_clear}
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
      {card && (
        <ClusterCard
          state={card}
          onZoom={() => zoomToCluster(card.p)}
          onClose={() => setCard(null)}
        />
      )}
    </div>
  );
}
