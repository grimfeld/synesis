// The Map card (spec #627, ticket #629): a live Map of the Places its own
// filters choose, kept in the Dashboard's cards file as the card's `choices`
// (`dashboardMap.ts`). The main Map's filters (Period, Places, Tags, Books,
// Only Places something mentions, Journeys) plus Characters; never the main
// Map's or the Timeline's filters, nor another card's. The map itself is the
// main Map's code (`MapView` with `cardFilters`), in its map type and pin
// colours. The card shows its chosen filters on a line of small chips above
// the map, which fills the rest.
import { useEffect, useMemo, useRef, useState } from "react";
import { MessageSquareQuote } from "lucide-react";
import { api, type DocSummary, type DocTag, type EventLink, type Journey, type PlaceFact, type PlaceTie } from "@/lib/api";
import {
  anyChosen,
  dashboardMapFiltersOf,
  type DashboardMapFilters,
} from "@/lib/dashboardMap";
import { placeBooks, type PlaceFacts } from "@/lib/map";
import { mapTagChoices } from "@/lib/mapPeriod";
import { fieldToYear, formatPeriod, ordered, yearToField, type Period } from "@/lib/period";
import type { PeriodFields, YearText } from "@/lib/usePeriodFields";
import { useStore } from "@/lib/store";
import { useQuery } from "@/lib/useQuery";
import { useT } from "@/i18n";
import { MapView } from "@/views/MapView";
import { Chips } from "@/components/FilterChips";
import { FilterToggle } from "@/components/FilterRow";
import { DocChoiceList, PeriodYears } from "@/components/PeriodFilter";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import type { CardSetupProps, CardViewProps } from "./cardKinds";

/** A card's filters, the same object while its `choices` say the same. */
function useCardFilters(choices: Record<string, unknown>): DashboardMapFilters {
  const key = JSON.stringify(choices ?? {});
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is what `choices` say.
  return useMemo(() => dashboardMapFiltersOf(choices), [key]);
}

/** Whether a Map card is set up: something is chosen. */
export const mapCardIsSetUp = (choices: Record<string, unknown> | undefined) => anyChosen(dashboardMapFiltersOf(choices));

/** A Map card that is set up: its chosen filters, then the map. */
export function MapCardView({ card }: CardViewProps) {
  const filters = useCardFilters(card.choices);
  return (
    <div data-testid="map-card" className="-m-3 flex h-[calc(100%+1.5rem)] min-w-0 flex-col">
      <ChosenLine filters={filters} />
      <div className="relative min-h-0 min-w-0 flex-1">
        <MapView cardFilters={filters} />
      </div>
    </div>
  );
}

/** The chosen filters, as small muted chips, in the order the setup offers them. */
function ChosenLine({ filters: f }: { filters: DashboardMapFilters }) {
  const t = useT();
  const s = useStore();
  const title = (id: string) => s.docsById.get(id)?.title ?? id;
  const bookName = (n: number) => s.books.find((b) => b.number === n)?.name ?? String(n);
  const period = ordered(f.period);
  const chips: { key: string; text: string }[] = [
    ...(period ? [{ key: "period", text: formatPeriod(period, { bce: t.bce, ce: t.ce }) }] : []),
    ...f.places.map((id) => ({ key: `place:${id}`, text: title(id) })),
    ...f.tags.map((tag) => ({ key: `tag:${tag}`, text: `#${tag}` })),
    ...f.books.map((n) => ({ key: `book:${n}`, text: bookName(n) })),
    ...(f.mentionedOnly ? [{ key: "mentioned", text: t.map_filter_mentioned }] : []),
    ...f.journeys.map((id) => ({ key: `journey:${id}`, text: title(id) })),
    ...f.characters.map((id) => ({ key: `character:${id}`, text: title(id) })),
  ];
  return (
    <ul
      data-testid="map-card-chosen"
      aria-label={t.dashboard.map_chosen}
      className="flex min-w-0 shrink-0 flex-wrap gap-1 border-b px-2 py-1.5"
    >
      {chips.map((c) => (
        <li
          key={c.key}
          data-testid="map-card-chip"
          data-key={c.key}
          className="max-w-full min-w-0 truncate rounded-full border px-2 py-0.5 text-[11px] leading-4 text-muted-foreground"
        >
          {c.text}
        </li>
      ))}
    </ul>
  );
}

/** What the setup offers to choose from: the same reads as the Map's. */
function useChoices() {
  const { data: places } = useQuery<DocSummary[]>({ key: [], deps: { types: ["place"] }, fetch: () => api.places() });
  const { data: rawFacts } = useQuery<PlaceFact[]>({ key: [], deps: { any: true }, fetch: () => api.placeFacts() });
  const { data: journeys } = useQuery<Journey[]>({ key: [], deps: { types: ["journey"] }, fetch: () => api.journeys() });
  const { data: tied } = useQuery<{ docTags: DocTag[]; ties: PlaceTie[]; links: EventLink[] }>({
    key: [],
    deps: { any: true },
    fetch: async () => {
      const [docTags, ties, links] = await Promise.all([api.docTags(), api.placeTies(), api.eventLinks()]);
      return { docTags, ties, links };
    },
  });
  return useMemo(() => {
    const facts: PlaceFacts = { tags: new Map(), books: new Map(), mentions: new Map() };
    for (const r of rawFacts ?? []) {
      facts.tags.set(r.doc, r.tags);
      facts.books.set(r.doc, r.books);
      facts.mentions.set(r.doc, r.mentions);
    }
    return {
      books: placeBooks(places ?? [], facts),
      tags: mapTagChoices(facts.tags, tied?.docTags ?? [], tied?.ties ?? [], tied?.links ?? []),
      journeys: journeys ?? [],
    };
  }, [places, rawFacts, journeys, tied]);
}

/** The Period's two year fields, on the setup's own draft rather than the shared Period. */
function useDraftPeriod(period: Period | null, onChange: (p: Period | null) => void): PeriodFields {
  const [from, setFrom] = useState<YearText>(() => yearToField(period?.from ?? null));
  const [to, setTo] = useState<YearText>(() => yearToField(period?.to ?? null));
  return {
    from,
    to,
    change: (end, value) => {
      const a = end === "from" ? value : from;
      const b = end === "to" ? value : to;
      setFrom(a);
      setTo(b);
      const next = { from: fieldToYear(a.text, a.bce), to: fieldToYear(b.text, b.bce) };
      onChange(next.from == null && next.to == null ? null : next);
    },
    entered: () => {},
    drop: () => {},
  };
}

/** One part of the setup, under its name. */
function Part({ label, children, testid }: { label: string; children: React.ReactNode; testid: string }) {
  return (
    <section data-testid={testid} className="flex min-w-0 flex-col gap-1.5">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      {children}
    </section>
  );
}

/** Set up: the card's own filters, saved together. */
export function MapCardSetup({ card, onChoose, onCancel }: CardSetupProps) {
  const t = useT();
  const s = useStore();
  const saved = useCardFilters(card.choices);
  const [draft, setDraft] = useState<DashboardMapFilters>(saved);
  const set = (part: Partial<DashboardMapFilters>) => setDraft((d) => ({ ...d, ...part }));
  const fields = useDraftPeriod(saved.period, (period) => set({ period }));
  const choices = useChoices();
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const bookName = (n: number) => s.books.find((b) => b.number === n)?.name ?? String(n);
  const placeDocs = useMemo(() => s.docs.filter((d) => d.type === "place"), [s.docs]);
  const characterDocs = useMemo(() => s.docs.filter((d) => d.type === "character"), [s.docs]);
  // Set up opening takes the focus from its button: to the first field.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => root.current?.querySelector<HTMLElement>("input")?.focus(), []);

  return (
    <div ref={root} data-testid="map-card-setup" className="flex min-w-0 flex-col gap-4">
      <p className="min-w-0 text-xs text-muted-foreground">{t.dashboard.map_setup_hint}</p>
      <Part label={t.period} testid="map-card-period">
        <PeriodYears fields={fields} />
      </Part>
      <Part label={t.period_places} testid="map-card-places">
        <DocChoiceList
          docs={placeDocs}
          selected={draft.places}
          onToggle={(id) => set({ places: toggle(draft.places, id) })}
          placeholder={t.period_places_search}
          none={t.period_places_none}
          testid="map-card-place"
          searchTestid="map-card-places-search"
        />
      </Part>
      {choices.tags.length > 0 && (
        <Chips
          testid="map-card-tags"
          label={t.tl_filter_tags}
          values={choices.tags}
          selected={draft.tags}
          onChange={(tags) => set({ tags })}
        />
      )}
      {choices.books.length > 0 && (
        <Chips
          testid="map-card-books"
          label={t.map_filter_books}
          values={choices.books.map(String)}
          selected={draft.books.map(String)}
          onChange={(v) => set({ books: v.map(Number) })}
          name={(v) => bookName(Number(v))}
        />
      )}
      <div className="flex min-w-0">
        <FilterToggle
          testid="map-card-mentioned-only"
          icon={<MessageSquareQuote />}
          label={t.map_filter_mentioned}
          on={draft.mentionedOnly}
          onChange={(mentionedOnly) => set({ mentionedOnly })}
        />
      </div>
      <Part label={t.types_plural.journey} testid="map-card-journeys">
        {choices.journeys.length === 0 ? (
          <p className="min-w-0 text-xs text-muted-foreground">{t.dashboard.map_journeys_none}</p>
        ) : (
          <Chips
            testid="map-card-journey-list"
            label={t.types_plural.journey}
            values={choices.journeys.map((j) => j.doc.id)}
            selected={draft.journeys}
            onChange={(journeys) => set({ journeys })}
            name={(id) => choices.journeys.find((j) => j.doc.id === id)?.doc.title ?? id}
          />
        )}
      </Part>
      <Part label={t.types_plural.character} testid="map-card-characters">
        <DocChoiceList
          docs={characterDocs}
          selected={draft.characters}
          onToggle={(id) => set({ characters: toggle(draft.characters, id) })}
          placeholder={t.dashboard.map_characters_search}
          none={t.dashboard.map_characters_none}
          testid="map-card-character"
          searchTestid="map-card-characters-search"
        />
      </Part>
      <div className="flex min-w-0 flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          className="min-h-8"
          data-testid="map-card-save"
          disabled={!anyChosen(draft)}
          onClick={() => onChoose({ ...card.choices, ...draft })}
        >
          {t.save}
        </Button>
        <Button type="button" variant="ghost" size="sm" className="min-h-8" data-testid="map-card-cancel" onClick={onCancel}>
          {t.cancel}
        </Button>
      </div>
    </div>
  );
}
