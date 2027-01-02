// The Timeline card (spec #628, ticket #632): the Timeline of what its own
// filters choose, kept in the Dashboard's cards file as the card's `choices`
// (`dashboardTimeline.ts`). The main Timeline's filters (Period, Places, Tags,
// Kinds, Dates, title) plus Characters; never the main Timeline's or the
// Map's filters, nor another card's, nor what is hidden by hand on the main
// Timeline. The Timeline itself is the main Timeline's drawing (`TimelineBody`)
// from a source of the card's own (`useCardTimelineSource`): the card's match
// from `useTimelineCardMatch` and the Dashboard's one read, `timelineCardData`,
// and a pick and folded sections that live as long as it is shown. The card shows its chosen
// filters on a line of small chips above the Timeline, which fills the rest.
// On the page (ticket #633): on a touch screen it rests until tapped, so the
// page scrolls over it, and Enlarge fills the screen with it (`EnlargedCard`,
// shared with the Map card).
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { Hand, Maximize2 } from "lucide-react";
import {
  anyTimelineChosen,
  dashboardTimelineFiltersOf,
  type DashboardTimelineFilters,
  type DashboardTimelineMatch,
} from "@/lib/dashboardTimeline";
import type { DatedProperty, DocType } from "@/lib/api";
import { formatPeriod, ordered } from "@/lib/period";
import { NO_FILTERS, propertyNames } from "@/lib/timeline";
import type { TimelineData } from "@/lib/timelineData";
import type { TimelinePick } from "@/lib/timelinePick";
import { TIMELINE_TYPES } from "@/lib/timelineFilters";
import { useStore } from "@/lib/store";
import { useCoarsePointer } from "@/hooks/use-coarse-pointer";
import { propertyLabel, useT } from "@/i18n";
import { TimelineBody, type TimelineChromeProps, type TimelineSource } from "@/views/TimelineView";
import { useFadeIds } from "@/components/CertaintyShapes";
import { Chips } from "@/components/FilterChips";
import { DocChoiceList, PeriodYears } from "@/components/PeriodFilter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { CardSetupProps, CardViewProps } from "./cardKinds";
import { ChosenLine, type Chip } from "./ChosenLine";
import { EnlargeButton, EnlargedCard, EnlargedLayer, useEnlarge } from "./EnlargedCard";
import { Part, useDraftPeriod } from "./MapCard";
import { useTimelineCardData } from "./timelineCardData";
import { useTimelineCardMatch } from "./useTimelineCardMatch";

/** A card's filters, the same object while they say the same. */
function useCardFilters(choices: Record<string, unknown>): DashboardTimelineFilters {
  const filters = dashboardTimelineFiltersOf(choices);
  const key = JSON.stringify(filters);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is what the filters say.
  return useMemo(() => filters, [key]);
}

/** Whether a Timeline card is set up: something is chosen. */
export const timelineCardIsSetUp = (choices: Record<string, unknown> | undefined) =>
  anyTimelineChosen(dashboardTimelineFiltersOf(choices));

/**
 * A Timeline card that is set up: its chosen filters, then the Timeline,
 * which fills the rest of the card. Without Edit it is scrolled, zoomed and
 * opened from as the main Timeline is. On a touch screen it rests until
 * tapped, so a finger over it scrolls the page (`TimelineCardWake`). Enlarge
 * fills the screen with the same filters.
 */
export function TimelineCardView({ card }: CardViewProps) {
  const t = useT();
  const filters = useCardFilters(card.choices);
  const data = useTimelineCardData();
  const match = useTimelineCardMatch(filters, data);
  const title = card.title || t.dashboard.kinds.timeline;
  const { enlarged, button: enlarge, open, close } = useEnlarge();
  const box = useRef<HTMLDivElement>(null);
  // Something drawn to move: not while it waits, nor when nothing is left to
  // draw (the Timeline's own title and Dates filters included).
  const [movable, setMovable] = useState(false);
  const resting = useRest(box, movable);
  return (
    <div data-testid="timeline-card" className="-m-3 flex h-[calc(100%+1.5rem)] min-w-0 flex-col">
      <TimelineChosenLine filters={filters} />
      {/* A usable height whatever the chips above it take; the card's box, drawn or not. */}
      <div ref={box} className="relative isolate min-h-24 min-w-0 flex-1">
        <div className="absolute inset-0" inert={resting.on}>
          <CardTimeline data={data} match={match} title={title} onLanes={setMovable} />
        </div>
        {resting.on && <TimelineCardWake ref={resting.wakeButton} onWake={resting.wake} />}
        {/* Gone while enlarged: its tooltip, left open, would take the Escape meant for a pick. */}
        {!enlarged && <EnlargeButton ref={enlarge} testid="timeline-card-enlarge" onClick={open} />}
      </div>
      {enlarged && (
        <EnlargedCard testid="timeline-card" title={title} busy={timelineBusy} onClose={close}>
          <CardTimeline data={data} match={match} title={title} />
        </EnlargedCard>
      )}
    </div>
  );
}

/** A card's Timeline: the one Timeline drawing, from the card's own source. */
function CardTimeline({
  data,
  match,
  title,
  onLanes,
}: {
  data: TimelineData | null;
  match: DashboardTimelineMatch | null;
  /** The card's title, or the kind's name: what tells its Timeline from another card's. */
  title: string;
  onLanes?: (any: boolean) => void;
}) {
  return <TimelineBody source={{ ...useCardTimelineSource(data, match, title), onLanes }} />;
}

const NO_ROWS: DatedProperty[] = [];
const noPeriod = () => null;

/**
 * A card's Timeline source (spec #628): drawn from the card's match and the
 * Dashboard's one read, never from the shared filters, Period or pick, nor
 * what is hidden by hand. Its filters are its match's, finished by the
 * Timeline's own rule (Kinds, Dates, title); the Period, Places and Tags are
 * already weighed by the card's rule. Everything is what it shows: its extent,
 * and what may be picked on it. Its pick and folded sections are its own, for
 * as long as it is shown; nothing is added from it, nor hidden by hand. Its
 * box is a layer of its own, so a Cluster's list is drawn on the page, over
 * every card, or in the enlarged card's layer while enlarged.
 */
function useCardTimelineSource(data: TimelineData | null, match: DashboardTimelineMatch | null, title: string): TimelineSource {
  const t = useT();
  const [pick, setPick] = useState<TimelinePick | null>(null);
  const [folded, setFolded] = useState<DocType[]>([]);
  const ids = useFadeIds();
  const layer = useContext(EnlargedLayer);
  const rows = match?.rows ?? NO_ROWS;
  const perioded = useMemo(() => ({ rows, undated: 0 }), [rows]);
  return {
    data,
    filters: match?.filters ?? NO_FILTERS,
    perioded,
    lanesOf: "matched",
    pick,
    setPick,
    goTo: null,
    usePeriod: noPeriod,
    folded,
    onFold: (kind, fold) => setFolded((k) => (fold ? [...k.filter((x) => x !== kind), kind] : k.filter((x) => x !== kind))),
    canAdd: false,
    hide: null,
    clipId: `${ids}-plot`,
    // Named for the card, so two cards are two regions a screen reader tells apart.
    plotLabel: `${title} — ${t.tl_plot_label}`,
    clusterLayer: layer ?? document.body,
    sheetClass: "max-h-[50%]",
    // Clear of the card's Enlarge, top right of the same box.
    hintClass: "right-12",
    chrome: { Empty: CardTimelineEmpty, NothingShown: CardTimelineOutOfView },
  };
}

/** Nothing to draw: not yet drawn (it keeps its box, so the page does not jump), or nothing matches. */
function CardTimelineEmpty({ data }: TimelineChromeProps) {
  const t = useT();
  if (!data)
    return (
      <div data-testid="timeline-card-waiting" className="flex size-full min-w-0 items-center justify-center p-3 text-center text-xs text-muted-foreground">
        <p className="min-w-0">{t.dashboard.timeline_drawing}</p>
      </div>
    );
  return (
    <div className="flex size-full min-w-0 items-center justify-center p-3 text-center">
      <p data-testid="dashboard-timeline-empty" className="min-w-0 text-xs text-muted-foreground">
        {t.dashboard.timeline_empty}
      </p>
    </div>
  );
}

/** Only its years left what a card shows: the way back to all of it. */
function CardTimelineOutOfView({ controls }: TimelineChromeProps) {
  const t = useT();
  return (
    <div className="pointer-events-none absolute inset-x-0 top-1/3 flex min-w-0 flex-col items-center gap-2 px-3 text-center">
      <p data-testid="tl-empty" className="min-w-0 text-xs text-muted-foreground">
        {t.dashboard.timeline_out_of_view}
      </p>
      <Button
        size="sm"
        variant="outline"
        className="pointer-events-auto h-auto min-h-8 whitespace-normal"
        data-testid="timeline-card-fit-all"
        onClick={() => controls.move(null)}
      >
        <Maximize2 />
        <span className="min-w-0">{t.dashboard.timeline_fit_all}</span>
      </Button>
    </div>
  );
}

/**
 * Escape is the Timeline's own while a pick, an Event's card or a Cluster's
 * card is open and the focus is in it: that closes first.
 */
const timelineBusy = (body: HTMLElement) =>
  body.contains(document.activeElement) &&
  !!body.querySelector("[data-testid=tl-pick], [data-testid=tl-event-card], [data-testid=tl-cluster-card]");

/**
 * Whether a card's Timeline rests: on a touch screen, until it is tapped, and
 * again after a tap anywhere else. Woken, the focus goes to the Timeline; put
 * back to rest while it held the focus, to the button that wakes it.
 */
function useRest(box: React.RefObject<HTMLDivElement | null>, movable: boolean) {
  const touch = useCoarsePointer();
  const [awake, setAwake] = useState(false);
  const on = touch && movable && !awake;
  const wakeButton = useRef<HTMLButtonElement>(null);
  const focusTimeline = useRef(false);
  useEffect(() => {
    if (!awake) return;
    if (focusTimeline.current) {
      focusTimeline.current = false;
      box.current?.querySelector<HTMLElement>("[data-testid=timeline]")?.focus({ preventScroll: true });
    }
    const elsewhere = (e: PointerEvent) => {
      const node = box.current;
      if (!node || node.contains(e.target as Node)) return;
      // Its Cluster's list, drawn on the page over the cards, is still the card.
      if (e.target instanceof Element && e.target.closest("[data-testid=tl-cluster-card]")) return;
      const hadFocus = node.contains(document.activeElement);
      setAwake(false);
      // What the tap lands on takes the focus first; left on nothing, it goes to the wake button.
      if (hadFocus)
        setTimeout(() => {
          const active = document.activeElement;
          if (!active || active === document.body || node.contains(active)) wakeButton.current?.focus({ preventScroll: true });
        });
    };
    document.addEventListener("pointerdown", elsewhere, true);
    return () => document.removeEventListener("pointerdown", elsewhere, true);
  }, [awake, box]);
  const wake = () => {
    focusTimeline.current = true;
    setAwake(true);
  };
  return { on, wake, wakeButton };
}

/** Over a resting Timeline: the whole box is the button that wakes it, and says so. */
function TimelineCardWake({ onWake, ref }: { onWake: () => void; ref: React.Ref<HTMLButtonElement> }) {
  const t = useT();
  return (
    <button
      ref={ref}
      type="button"
      data-testid="timeline-card-wake"
      className="absolute inset-0 z-[1000] flex min-w-0 cursor-pointer items-end justify-center p-2 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
      onClick={onWake}
    >
      <span className="flex max-w-full min-w-0 items-center gap-1 rounded-full border bg-background/90 px-3 py-1 text-xs text-foreground shadow-sm">
        <Hand className="size-3.5 shrink-0" />
        <span className="min-w-0">{t.dashboard.timeline_tap_to_move}</span>
      </span>
    </button>
  );
}

/** The chosen filters, in the order the setup offers them (`ChosenLine`). */
function TimelineChosenLine({ filters: f }: { filters: DashboardTimelineFilters }) {
  const t = useT();
  const s = useStore();
  const title = (id: string) => s.docsById.get(id)?.title ?? id;
  const period = ordered(f.period);
  const chips: Chip[] = [
    ...(period ? [{ key: "period", text: formatPeriod(period, { bce: t.bce, ce: t.ce }) }] : []),
    ...f.places.map((id) => ({ key: `place:${id}`, text: title(id) })),
    ...f.tags.map((tag) => ({ key: `tag:${tag}`, text: `#${tag}` })),
    ...f.kinds.map((k) => ({ key: `kind:${k}`, text: t.types_plural[k] ?? k })),
    ...f.dates.map((d) => ({ key: `date:${d}`, text: propertyLabel(d, t) })),
    ...(f.search.trim() ? [{ key: "title", text: `“${f.search.trim()}”` }] : []),
    ...f.characters.map((id) => ({ key: `character:${id}`, text: title(id) })),
  ];
  return <ChosenLine chips={chips} testid="timeline-card" />;
}

/** Set up: the card's own filters, saved together. */
export function TimelineCardSetup({ card, onChoose, onCancel }: CardSetupProps) {
  const t = useT();
  const s = useStore();
  const saved = useCardFilters(card.choices);
  const [draft, setDraft] = useState<DashboardTimelineFilters>(saved);
  const set = (part: Partial<DashboardTimelineFilters>) => setDraft((d) => ({ ...d, ...part }));
  const fields = useDraftPeriod(saved.period, (period) => set({ period }));
  const data = useTimelineCardData();
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const placeDocs = useMemo(() => s.docs.filter((d) => d.type === "place"), [s.docs]);
  const characterDocs = useMemo(() => s.docs.filter((d) => d.type === "character"), [s.docs]);
  // What the main Timeline's filters offer: the Tags of what is dated, and every Date name in play.
  const tags = useMemo(() => [...new Set((data?.docTags ?? []).map((d) => d.tag))], [data]);
  const dates = useMemo(() => propertyNames(data?.rows ?? []), [data]);
  // Set up opening takes the focus from its button: to the first field.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => root.current?.querySelector<HTMLElement>("input")?.focus(), []);

  return (
    <div ref={root} data-testid="timeline-card-setup" className="flex min-w-0 flex-col gap-4">
      <p className="min-w-0 text-xs text-muted-foreground">{t.dashboard.timeline_setup_hint}</p>
      <Part label={t.period} testid="timeline-card-period">
        <PeriodYears fields={fields} />
      </Part>
      <Part label={t.period_places} testid="timeline-card-places">
        <DocChoiceList
          docs={placeDocs}
          selected={draft.places}
          onToggle={(id) => set({ places: toggle(draft.places, id) })}
          placeholder={t.period_places_search}
          none={t.period_places_none}
          testid="timeline-card-place"
          searchTestid="timeline-card-places-search"
        />
      </Part>
      <Chips
        testid="timeline-card-kinds"
        label={t.dashboard.timeline_kinds}
        values={TIMELINE_TYPES}
        selected={draft.kinds}
        onChange={(kinds) => set({ kinds: kinds as DocType[] })}
        name={(k) => t.types_plural[k as DocType] ?? k}
        wrap
      />
      <Chips
        testid="timeline-card-dates"
        label={t.dashboard.timeline_dates}
        values={dates}
        selected={draft.dates}
        onChange={(dates) => set({ dates })}
        name={(d) => propertyLabel(d, t)}
        hint={(d) => d}
        wrap
      />
      <Chips testid="timeline-card-tags" label={t.tl_filter_tags} values={tags} selected={draft.tags} onChange={(tags) => set({ tags })} wrap />
      <Part label={t.dashboard.timeline_title} testid="timeline-card-title">
        <Input
          data-testid="timeline-card-title-input"
          value={draft.search}
          placeholder={t.dashboard.timeline_title_placeholder}
          aria-label={t.dashboard.timeline_title}
          onChange={(e) => set({ search: e.target.value })}
        />
      </Part>
      <Part label={t.types_plural.character} testid="timeline-card-characters">
        <DocChoiceList
          docs={characterDocs}
          selected={draft.characters}
          onToggle={(id) => set({ characters: toggle(draft.characters, id) })}
          placeholder={t.dashboard.map_characters_search}
          none={t.dashboard.map_characters_none}
          testid="timeline-card-character"
          searchTestid="timeline-card-characters-search"
        />
      </Part>
      <div className="flex min-w-0 flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          className="min-h-8"
          data-testid="timeline-card-save"
          disabled={!anyTimelineChosen(draft)}
          onClick={() => onChoose({ ...card.choices, ...draft, search: draft.search.trim() })}
        >
          {t.save}
        </Button>
        <Button type="button" variant="ghost" size="sm" className="min-h-8" data-testid="timeline-card-cancel" onClick={onCancel}>
          {t.cancel}
        </Button>
      </div>
    </div>
  );
}
