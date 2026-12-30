// The row under the Map's header (spec #533): the Timeline's row (`FilterRow`,
// PLAN §53), shared. A button for each filter opening its choices (Period,
// Places, Books), Only Places something mentions turned on and off, then the
// Journeys drawn and Colour by, which hide nothing. What is on is written out
// after them (`mapActiveFilters`), each entry with its own ✕, the search in
// the header too while it narrows; then what the Period left out and Clear
// filters. Opening Period shows the time slider on a line of its own, which
// closes while the Period stays.
//
// Until there is one Tag filter (#536) the Map's own Tags have a button here,
// and the shared Tags set on the Timeline are entries; until the panel (#537)
// Colour by has one.
import { useState, type ReactNode, type RefObject } from "react";
import { BookOpen, CalendarClock, ListFilter, MapPin, MessageSquareQuote, Palette, Route, Tag, X } from "lucide-react";
import type { MapFilters } from "@/lib/map";
import { dropFromMapFilters, mapActiveFilters, type MapActiveFilter, type MapActiveKind } from "@/lib/mapActive";
import { dropFromPeriod } from "@/lib/timelineActive";
import type { Extent } from "@/lib/periodSlider";
import { useClearMapFilters } from "@/lib/useClearMapFilters";
import { usePeriodFields } from "@/lib/usePeriodFields";
import { useStore } from "@/lib/store";
import { useT } from "@/i18n";
import {
  byTestid,
  ClearFilters,
  FILTER_ROW,
  FilterButton,
  FilterEntries,
  FilterToggle,
  UndatedNote,
  useRowFocus,
  type EntryLook,
} from "@/components/FilterRow";
import { Chips } from "@/components/FilterChips";
import { MapColorBy } from "@/components/MapColorBy";
import { PeriodButton, PeriodYears, PlacesButton } from "@/components/PeriodFilter";
import { PeriodSlider } from "@/components/PeriodSlider";
import { Button } from "@/components/ui/button";

/** How each kind of entry looks, and the button that takes the focus once the last entry after it is gone. */
const ENTRY: Record<MapActiveKind, EntryLook> = {
  period: { testid: "map-active-period", icon: <CalendarClock />, button: "period" },
  place: { testid: "period-place", icon: <MapPin />, button: "period-places" },
  // Set on the Timeline; the Map has no button for them yet (#536).
  tag: { testid: "period-tag", icon: <Tag />, button: "map-tags" },
  maptag: { testid: "map-active-tag", icon: <Tag />, button: "map-tags" },
  book: { testid: "map-active-book", icon: <BookOpen />, button: "map-books" },
  mentioned: { testid: "map-active-mentioned", icon: <MessageSquareQuote />, button: "map-mentioned-only" },
  title: { testid: "map-active-title", icon: <ListFilter />, button: "map-search" },
};

export function MapFilterRow({
  root,
  tags,
  books,
  bookName,
  journeys,
  extent,
  undated,
}: {
  /** The Map's pane, header included: where the focus is looked for (the search is in the header). */
  root: RefObject<HTMLElement | null>;
  /** The Tags and Books some Place carries or is mentioned in, to choose from. */
  tags: string[];
  books: number[];
  bookName: (n: number) => string;
  /** The Journeys the Period keeps, offered to draw (§19.3). */
  journeys: { id: string; title: string }[];
  /** The slider's track; null while no Date names a year. */
  extent: Extent | null;
  /** How many Places the Period leaves out for having no Date. */
  undated: number;
}) {
  const s = useStore();
  const t = useT();
  const mf = s.mapFilters;
  const pf = s.periodFilter;
  const fields = usePeriodFields();
  const focus = useRowFocus(root);
  const clear = useClearMapFilters();
  const [sliding, setSliding] = useState(false);
  const entries = mapActiveFilters(mf, pf, (id) => s.docsById.get(id)?.title, bookName, t);
  const set = (f: MapFilters) => s.setMapFilters(f);

  /** The selector of a button that is there to take the focus, else of the row's first. */
  const shown = (id: string) => {
    const el = root.current?.querySelector<HTMLElement>(byTestid(id));
    return el && el.offsetParent !== null ? byTestid(id) : byTestid("period");
  };
  const remove = (entry: MapActiveFilter) => {
    focus.past(entries, entry, shown(ENTRY[entry.kind].button));
    set(dropFromMapFilters(mf, entry));
    s.setPeriodFilter(dropFromPeriod(pf, entry));
  };

  return (
    <>
      <div
        data-testid="map-filter-row"
        data-active={entries.length}
        role="group"
        aria-label={t.tl_filter}
        className={FILTER_ROW}
      >
        <PeriodButton fields={fields} onOpen={() => setSliding(true)}>
          <PeriodYears fields={fields} />
        </PeriodButton>
        <PlacesButton />
        {tags.length > 0 && (
          <FilterButton testid="map-tags" icon={<Tag />} label={t.tl_filter_tags}>
            <Chips
              testid="map-filter-tags"
              label={t.tl_filter_tags}
              values={tags}
              selected={mf.tags}
              onChange={(v) => set({ ...mf, tags: v })}
            />
          </FilterButton>
        )}
        {books.length > 0 && (
          <FilterButton testid="map-books" icon={<BookOpen />} label={t.map_filter_books_button}>
            <Chips
              testid="map-filter-books"
              label={t.map_filter_books}
              values={books.map(String)}
              selected={mf.books.map(String)}
              onChange={(v) => set({ ...mf, books: v.map(Number) })}
              name={(v) => bookName(Number(v))}
            />
          </FilterButton>
        )}
        <FilterToggle
          testid="map-mentioned-only"
          icon={<MessageSquareQuote />}
          label={t.map_filter_mentioned}
          on={mf.mentionedOnly}
          onChange={(on) => set({ ...mf, mentionedOnly: on })}
        />
        {/* Until the Journey panel (#415): drawing one adds its Stops, so it is no entry. */}
        {journeys.length > 0 && (
          <FilterButton testid="map-journeys" icon={<Route />} label={t.map_filter_journeys}>
            <Chips
              testid="map-filter-journeys"
              label={t.map_filter_journeys}
              values={journeys.map((j) => j.id)}
              selected={mf.journeys}
              onChange={(v) => set({ ...mf, journeys: v })}
              name={(id) => journeys.find((j) => j.id === id)?.title ?? id}
            />
          </FilterButton>
        )}
        <FilterButton testid="map-color" icon={<Palette />} label={t.map_color_by}>
          <MapColorBy filters={mf} onChange={set} tags={tags} books={books} bookName={bookName} />
        </FilterButton>
        <FilterEntries entries={entries} look={ENTRY} onRemove={remove} />
        <UndatedNote shown={entries.some((e) => e.kind === "period")} undated={undated} />
        {entries.length > 0 && (
          <ClearFilters
            testid="map-filter-clear"
            onClick={() => {
              // The row's first button takes the focus from Clear filters as it goes.
              focus.later(byTestid("period"));
              clear();
            }}
          />
        )}
      </div>
      {sliding && extent && (
        <SliderLine
          onClose={() => {
            focus.later(byTestid("period"));
            setSliding(false);
          }}
        >
          <PeriodSlider extent={extent} />
        </SliderLine>
      )}
    </>
  );
}

/** The time slider on its own line under the row, with a ✕ that closes it and leaves the Period. */
function SliderLine({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const t = useT();
  return (
    <div className="flex min-w-0 shrink-0 items-center gap-2 border-b px-3 py-1 text-xs">
      {children}
      <Button
        size="icon-sm"
        variant="ghost"
        data-testid="period-slider-close"
        aria-label={t.period_slider_close}
        className="shrink-0"
        onClick={onClose}
      >
        <X />
      </Button>
    </div>
  );
}
