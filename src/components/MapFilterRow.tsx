// The row under the Map's header (spec #533): the Timeline's row (`FilterRow`,
// PLAN §53), shared. A button for each filter opening its choices (Period,
// Places, Tags, Books), Only Places something mentions turned on and off, then the
// Journeys drawn, which hide nothing. What is on is written out
// after them (`mapActiveFilters`), each entry with its own ✕, the search in
// the header too while it narrows; then what the Period left out and Clear
// filters. Opening Period shows the time slider on a line of its own, which
// closes while the Period stays. On a phone the row is a Filter button opening
// a sheet with every filter, and the entries on one line that scrolls sideways,
// as on the Timeline (ticket #538). There it starts with a search button that
// opens the search (`MapSearch`) over the row, as the Timeline's does (#540).
//
// Places, Tags and the Period are the filter the Timeline shares: set on
// either view, they show on both. Colour by is in the Map's panel
// (`MapPanel`), with the map type and the legend.
import { useRef, useState, type ReactNode, type RefObject } from "react";
import { BookOpen, CalendarClock, ListFilter, MapPin, MessageSquareQuote, Route, Search, Tag, X } from "lucide-react";
import type { MapFilters } from "@/lib/map";
import { dropFromMapFilters, mapActiveFilters, type MapActiveFilter, type MapActiveKind } from "@/lib/mapActive";
import { dropFromPeriod } from "@/lib/timelineActive";
import type { Extent } from "@/lib/periodSlider";
import { useClearMapFilters } from "@/lib/useClearMapFilters";
import { usePeriodFields } from "@/lib/usePeriodFields";
import { useStore } from "@/lib/store";
import { useT } from "@/i18n";
import {
  ActiveLine,
  byTestid,
  ClearFilters,
  FILTER_ROW,
  FilterButton,
  FilterEntries,
  FilterSheet,
  FilterToggle,
  PHONE_ROW,
  SheetSection,
  UndatedNote,
  useRowFocus,
  type EntryLook,
} from "@/components/FilterRow";
import { Chips } from "@/components/FilterChips";
import { TagsFilter } from "@/components/TimelineFilters";
import { PeriodButton, PeriodYears, PlaceList, PlacesButton } from "@/components/PeriodFilter";
import { PeriodSlider } from "@/components/PeriodSlider";
import { Button } from "@/components/ui/button";
import { MapSearch, type MapSearchProps } from "@/components/MapSearch";

/** How each kind of entry looks, and the button that takes the focus once the last entry after it is gone. */
const ENTRY: Record<MapActiveKind, EntryLook> = {
  period: { testid: "map-active-period", icon: <CalendarClock />, button: "period" },
  place: { testid: "period-place", icon: <MapPin />, button: "period-places" },
  tag: { testid: "period-tag", icon: <Tag />, button: "map-tags" },
  book: { testid: "map-active-book", icon: <BookOpen />, button: "map-books" },
  mentioned: { testid: "map-active-mentioned", icon: <MessageSquareQuote />, button: "map-mentioned-only" },
  title: { testid: "map-active-title", icon: <ListFilter />, button: "map-search" },
};

export function MapFilterRow({
  phone,
  search,
  root,
  tagChoices,
  books,
  bookName,
  journeys,
  extent,
  undated,
  onSliderHold,
}: {
  /** The Map is phone-wide: a Filter button opening a sheet, and the entries on one line. */
  phone: boolean;
  /** What the search needs: on a phone the row opens it. */
  search: MapSearchProps;
  /** The Map's pane, header included: where the focus is looked for (the search is in the header). */
  root: RefObject<HTMLElement | null>;
  /** The shared Tags that can keep a Place (`mapTagChoices`), to choose from. */
  tagChoices: string[];
  /** The Books some Place is mentioned in, to choose from. */
  books: number[];
  bookName: (n: number) => string;
  /** The Journeys the Period keeps, offered to draw (§19.3). */
  journeys: { id: string; title: string }[];
  /** The slider's track; null while no Date names a year. */
  extent: Extent | null;
  /** How many Places the Period leaves out for having no Date. */
  undated: number;
  /** Hears when a slider handle is taken and let go, so the Map waits for the end of a drag (PLAN §48). */
  onSliderHold?: (held: boolean) => void;
}) {
  const s = useStore();
  const t = useT();
  const mf = s.mapFilters;
  const pf = s.periodFilter;
  const fields = usePeriodFields();
  const focus = useRowFocus(root);
  const clear = useClearMapFilters();
  const [sliding, setSliding] = useState(false);
  const [searching, setSearching] = useState(false);
  const entries = mapActiveFilters(mf, pf, (id) => s.docsById.get(id)?.title, bookName, t);
  const set = (f: MapFilters) => s.setMapFilters(f);

  /** On a phone, Filter takes the focus that a button of the row would on a computer. */
  const first = byTestid(phone ? "map-filter" : "period");
  /** The selector of a button that is there to take the focus, else of the row's first. */
  const shown = (id: string) => {
    if (phone) return id === "map-search" ? byTestid("map-search-open") : first;
    const el = root.current?.querySelector<HTMLElement>(byTestid(id));
    return el && el.offsetParent !== null ? byTestid(id) : first;
  };
  const remove = (entry: MapActiveFilter) => {
    focus.past(entries, entry, shown(ENTRY[entry.kind].button));
    set(dropFromMapFilters(mf, entry));
    s.setPeriodFilter(dropFromPeriod(pf, entry));
  };
  const sheet = useRef<HTMLDivElement>(null);
  const clearButton = (onClear: () => void) => (
    <ClearFilters
      testid="map-filter-clear"
      onClick={() => {
        onClear();
        clear();
      }}
    />
  );

  const bookChoices =
    books.length > 0 ? (
      <Chips
        testid="map-filter-books"
        label={t.map_filter_books}
        values={books.map(String)}
        selected={mf.books.map(String)}
        onChange={(v) => set({ ...mf, books: v.map(Number) })}
        name={(v) => bookName(Number(v))}
      />
    ) : null;
  const mentioned = (
    <FilterToggle
      testid="map-mentioned-only"
      icon={<MessageSquareQuote />}
      label={t.map_filter_mentioned}
      on={mf.mentionedOnly}
      onChange={(on) => set({ ...mf, mentionedOnly: on })}
    />
  );
  // Until the Journey panel (#415): drawing one adds its Stops, so it is no entry.
  const journeyChoices =
    journeys.length > 0 ? (
      <Chips
        testid="map-filter-journeys"
        label={t.map_filter_journeys}
        values={journeys.map((j) => j.id)}
        selected={mf.journeys}
        onChange={(v) => set({ ...mf, journeys: v })}
        name={(id) => journeys.find((j) => j.id === id)?.title ?? id}
      />
    ) : null;
  const chips = <FilterEntries entries={entries} look={ENTRY} onRemove={remove} />;
  const periodSet = entries.some((e) => e.kind === "period");
  const closeSearch = () => {
    setSearching(false);
    focus.later(byTestid("map-search-open"));
  };
  const common = {
    "data-testid": "map-filter-row",
    "data-active": entries.length,
    role: "group",
    "aria-label": t.tl_filter,
  };

  return (
    <>
      {phone && searching ? (
        <div
          {...common}
          className={PHONE_ROW}
          // Escape on a closed list and an empty box: the box closes, not the card.
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.preventDefault();
            e.stopPropagation();
            closeSearch();
          }}
        >
          <MapSearch
            {...search}
            wide
            // What it opens takes the focus; while a Border is drawn nothing
            // opens, and the box stays with it.
            onGo={(id) => {
              if (!s.borderDraw) setSearching(false);
              search.onGo(id);
            }}
            onShowOnly={(text) => {
              closeSearch();
              search.onShowOnly(text);
            }}
          />
          <Button
            size="icon-sm"
            variant="ghost"
            data-testid="map-search-close"
            aria-label={t.tl_search_close}
            onClick={closeSearch}
          >
            <X />
          </Button>
        </div>
      ) : phone ? (
        <div {...common} className={PHONE_ROW}>
          <Button
            size="icon-sm"
            variant="ghost"
            data-testid="map-search-open"
            aria-label={t.tl_search_open}
            onClick={() => {
              setSearching(true);
              focus.later(byTestid("map-search"));
            }}
          >
            <Search />
          </Button>
          {/* The sheet holds Period: opening it shows the slider, as opening Period does on a computer. */}
          <FilterSheet testid="map-filter" sheet={sheet} onOpenChange={(open) => (open ? setSliding(true) : fields.entered())}>
            <SheetSection label={t.period}>
              <PeriodYears fields={fields} />
            </SheetSection>
            <SheetSection label={t.period_places}>
              <PlaceList />
            </SheetSection>
            <TagsFilter choices={tagChoices} />
            {bookChoices}
            <div className="flex min-w-0">{mentioned}</div>
            {journeyChoices}
            {entries.length > 0 && clearButton(() => sheet.current?.focus())}
          </FilterSheet>
          {entries.length > 0 && (
            <ActiveLine testid="map-active-line">
              {chips}
              <UndatedNote shown={periodSet} undated={undated} phone />
            </ActiveLine>
          )}
        </div>
      ) : (
        <div {...common} className={FILTER_ROW}>
          <PeriodButton fields={fields} onOpen={() => setSliding(true)}>
            <PeriodYears fields={fields} />
          </PeriodButton>
          <PlacesButton />
          <FilterButton testid="map-tags" icon={<Tag />} label={t.tl_filter_tags}>
            <TagsFilter choices={tagChoices} />
          </FilterButton>
          {bookChoices && (
            <FilterButton testid="map-books" icon={<BookOpen />} label={t.map_filter_books_button}>
              {bookChoices}
            </FilterButton>
          )}
          {mentioned}
          {journeyChoices && (
            <FilterButton testid="map-journeys" icon={<Route />} label={t.map_filter_journeys}>
              {journeyChoices}
            </FilterButton>
          )}
          {chips}
          <UndatedNote shown={periodSet} undated={undated} />
          {/* The row's first button takes the focus from Clear filters as it goes. */}
          {entries.length > 0 && clearButton(() => focus.later(first))}
        </div>
      )}
      {sliding && extent && (
        <SliderLine
          onClose={() => {
            focus.later(first);
            setSliding(false);
          }}
        >
          <PeriodSlider extent={extent} onHold={onSliderHold} />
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
