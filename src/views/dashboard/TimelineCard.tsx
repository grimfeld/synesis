// The Timeline card (spec #628, ticket #632): the Timeline of what its own
// filters choose, kept in the Dashboard's cards file as the card's `choices`
// (`dashboardTimeline.ts`). The main Timeline's filters (Period, Places, Tags,
// Kinds, Dates, title) plus Characters; never the main Timeline's or the
// Map's filters, nor another card's, nor what is hidden by hand on the main
// Timeline. The Timeline itself is the main Timeline's code (`TimelineView`
// in card mode, drawing the card's match from `useTimelineCardMatch` and the
// Dashboard's one read, `timelineCardData`). The card shows its chosen
// filters on a line of small chips above the Timeline, which fills the rest.
import { useEffect, useMemo, useRef, useState } from "react";
import { anyTimelineChosen, dashboardTimelineFiltersOf, type DashboardTimelineFilters } from "@/lib/dashboardTimeline";
import type { DocType } from "@/lib/api";
import { formatPeriod, ordered } from "@/lib/period";
import { propertyNames } from "@/lib/timeline";
import { TIMELINE_TYPES } from "@/lib/timelineFilters";
import { useStore } from "@/lib/store";
import { propertyLabel, useT } from "@/i18n";
import { TimelineView } from "@/views/TimelineView";
import { Chips } from "@/components/FilterChips";
import { DocChoiceList, PeriodYears } from "@/components/PeriodFilter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { CardSetupProps, CardViewProps } from "./cardKinds";
import { ChosenLine, type Chip } from "./ChosenLine";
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
 * which fills the rest of the card. The box the Timeline fills is where a
 * button over it goes (Enlarge, as on a Map card).
 */
export function TimelineCardView({ card }: CardViewProps) {
  const filters = useCardFilters(card.choices);
  const data = useTimelineCardData();
  const match = useTimelineCardMatch(filters, data);
  const timeline = useMemo(() => ({ data, match }), [data, match]);
  return (
    <div data-testid="timeline-card" className="-m-3 flex h-[calc(100%+1.5rem)] min-w-0 flex-col">
      <TimelineChosenLine filters={filters} />
      {/* A usable height whatever the chips above it take; the card's box, drawn or not. */}
      <div className="relative isolate min-h-24 min-w-0 flex-1">
        <div className="absolute inset-0">
          <TimelineView card={timeline} />
        </div>
      </div>
    </div>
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
