// The row under the Timeline's header (PLAN §53): the search, then a button
// for each filter opening its choices (`TimelineFilters`), and Display for the
// two options that are not filters. What is on is written out after them
// (`activeFilters`), each entry with its own ✕, then what the Period left out
// and Clear filters. Its pieces, and the Period's, are shared with the Map's
// row (`FilterRow`, `PeriodFilter`). On a phone the row is a button for the search, one
// opening a sheet with every filter, and the entries on one line that scrolls
// sideways.
import { useRef, useState, type ReactNode } from "react";
import {
  CalendarClock,
  CalendarDays,
  EyeOff,
  Filter,
  ListFilter,
  MapPin,
  Search,
  Shapes,
  SlidersHorizontal,
  Tag,
  X,
} from "lucide-react";
import type { DatedProperty } from "@/lib/api";
import type { Lane } from "@/lib/timeline";
import {
  activeFilters,
  dropFromFilters,
  dropFromPeriod,
  type ActiveFilter,
  type ActiveKind,
} from "@/lib/timelineActive";
import type { TimelinePick } from "@/lib/timelinePick";
import { useClearTimelineFilters } from "@/lib/useClearTimelineFilters";
import { usePeriodFields } from "@/lib/usePeriodFields";
import type { TimelinePeriod } from "@/lib/useTimelinePeriod";
import { useStore } from "@/lib/store";
import { useFormat, useT } from "@/i18n";
import {
  byTestid,
  ClearFilters,
  FILTER_POPOVER,
  FILTER_ROW,
  FilterButton,
  FilterEntries,
  UndatedNote,
  useRowFocus,
  type EntryLook,
} from "@/components/FilterRow";
import { PeriodButton, PlaceList, PlacesButton } from "@/components/PeriodFilter";
import {
  DatesFilter,
  DisplayOptions,
  HiddenSubjects,
  KindsFilter,
  TagsFilter,
} from "@/components/TimelineFilters";
import { TimelinePeriodYears } from "@/components/TimelinePeriodYears";
import { TimelineSearch } from "@/components/TimelineSearch";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

/**
 * How each kind of entry looks, and the control it belongs to: that takes the
 * focus once the last entry after it is gone. The hidden Subjects have none of
 * their own; Kinds is the nearest, which also turns Subjects off.
 */
const ENTRY: Record<ActiveKind, EntryLook> = {
  period: { testid: "tl-active-period", icon: <CalendarClock />, button: "period" },
  place: { testid: "period-place", icon: <MapPin />, button: "period-places" },
  kind: { testid: "tl-active-kind", icon: <Shapes />, button: "tl-kinds" },
  date: { testid: "tl-active-date", icon: <CalendarDays />, button: "tl-dates" },
  tag: { testid: "period-tag", icon: <Tag />, button: "tl-tags" },
  title: { testid: "tl-active-title", icon: <ListFilter />, button: "tl-search" },
  hidden: { testid: "tl-active-hidden", icon: <EyeOff />, button: "tl-kinds" },
};

export function TimelineFilterRow({
  phone,
  rows,
  lanes,
  matched,
  loaded,
  tags,
  dates,
  undated,
  onPick,
  period,
}: {
  /** The Timeline is phone-wide: buttons for the search and the sheet, one line. */
  phone: boolean;
  /** What the search needs: see `TimelineSearch`. */
  rows: DatedProperty[];
  lanes: Lane[];
  matched: Lane[];
  loaded: boolean;
  /** The Tags and the Dates (by Property name) to choose from. */
  tags: string[];
  dates: string[];
  /** How many Characters and Events the Period leaves out for having no Date. */
  undated: number;
  /** The search chose this: pick it and move to its years. */
  onPick: (pick: TimelinePick) => void;
  /** What the Period, which filters as typed, does to the view. */
  period: TimelinePeriod;
}) {
  const s = useStore();
  const t = useT();
  const row = useRef<HTMLDivElement>(null);
  const sheetEl = useRef<HTMLDivElement>(null);
  const [searching, setSearching] = useState(false);
  const fields = usePeriodFields(period.onEntered);
  const f = s.timelineFilters;
  const pf = s.periodFilter;
  const fmt = useFormat();
  const entries = activeFilters(f, pf, (id) => s.docsById.get(id)?.title, t, fmt.number);

  const focus = useRowFocus(row);
  /** Before `entry` goes: the next entry's ✕ takes the focus, else the entry's button. */
  const focusPast = (entry: ActiveFilter) => {
    const button = !phone ? ENTRY[entry.kind].button : entry.kind === "title" ? "tl-search-open" : "tl-filter";
    focus.past(entries, entry, byTestid(button));
  };
  const remove = (entry: ActiveFilter) => {
    focusPast(entry);
    s.setTimelineFilters((f) => dropFromFilters(f, entry));
    s.setPeriodFilter(dropFromPeriod(pf, entry));
  };
  const clear = useClearTimelineFilters();
  const clearButton = (onClear: () => void) => (
    <ClearFilters
      testid="tl-filter-clear"
      onClick={() => {
        onClear();
        clear();
      }}
    />
  );

  const search = (
    <TimelineSearch
      rows={rows}
      lanes={lanes}
      matched={matched}
      hiddenLanes={f.hiddenLanes}
      loaded={loaded}
      wide={phone}
      // What it opens takes the focus.
      onPick={(pick) => {
        setSearching(false);
        onPick(pick);
      }}
      onShowOnly={(search) => {
        if (phone) closeSearch();
        s.setTimelineFilters((f) => ({ ...f, search }));
      }}
    />
  );
  const closeSearch = () => {
    setSearching(false);
    focus.later(byTestid("tl-search-open"));
  };

  const chips = (
    <FilterEntries
      entries={entries}
      look={ENTRY}
      onRemove={remove}
      removeLabel={(e) => (e.kind === "hidden" ? t.tl_hidden_show_all : undefined)}
      inner={(e) =>
        e.kind === "hidden" ? (
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                data-testid="tl-active-hidden-open"
                className="min-w-0 truncate underline decoration-dotted underline-offset-2"
              >
                {e.text}
              </button>
            </PopoverTrigger>
            <PopoverContent align="start" aria-label={t.tl_hidden_lanes} className={`${FILTER_POPOVER} w-80`}>
              <HiddenSubjects onEmptied={() => focusPast(e)} />
            </PopoverContent>
          </Popover>
        ) : undefined
      }
    />
  );
  // Only a Period leaves the undated out.
  const periodSet = entries.some((e) => e.kind === "period");
  const common = {
    ref: row,
    "data-testid": "tl-filter-row",
    "data-active": entries.length,
    role: "group",
    "aria-label": t.tl_filter,
  };

  if (phone && searching)
    return (
      <div
        {...common}
        className="flex min-w-0 shrink-0 items-center gap-1 border-b px-2 py-1 text-xs"
        // Escape on a closed list and an empty box: the box closes, not the pick.
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.preventDefault();
          e.stopPropagation();
          closeSearch();
        }}
      >
        {search}
        <Button
          size="icon-sm"
          variant="ghost"
          data-testid="tl-search-close"
          aria-label={t.tl_search_close}
          onClick={closeSearch}
        >
          <X />
        </Button>
      </div>
    );

  if (phone) {
    const focusSheet = () => sheetEl.current?.focus();
    return (
      <div {...common} className="flex min-w-0 shrink-0 items-center gap-1 border-b px-2 py-1 text-xs">
        <Button
          size="icon-sm"
          variant="ghost"
          data-testid="tl-search-open"
          aria-label={t.tl_search_open}
          onClick={() => {
            setSearching(true);
            focus.later(byTestid("tl-search"));
          }}
        >
          <Search />
        </Button>
        <Sheet onOpenChange={(open) => (open ? period.onOpen() : fields.entered())}>
          <SheetTrigger asChild>
            <Button size="sm" variant="ghost" data-testid="tl-filter" className="shrink-0">
              <Filter />
              {t.tl_filter}
            </Button>
          </SheetTrigger>
          <SheetContent
            ref={sheetEl}
            side="bottom"
            data-testid="tl-filter-sheet"
            aria-describedby={undefined}
            className="max-h-[85dvh] gap-0 rounded-t-xl outline-none"
            // On the sheet, not its first field: that would open the keyboard.
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              focusSheet();
            }}
          >
            <SheetHeader className="pb-2 pr-12">
              <SheetTitle>{t.tl_filter}</SheetTitle>
            </SheetHeader>
            <div className="thin-scroll flex min-h-0 flex-col gap-4 overflow-y-auto px-4 pb-4">
              <Section label={t.period}>
                <TimelinePeriodYears fields={fields} onUseView={period.onUseView} />
              </Section>
              <Section label={t.period_places}>
                <PlaceList />
              </Section>
              <KindsFilter />
              <DatesFilter choices={dates} />
              <TagsFilter choices={tags} />
              <HiddenSubjects onEmptied={focusSheet} />
              <Section label={t.tl_display}>
                <DisplayOptions />
              </Section>
              {entries.length > 0 && clearButton(focusSheet)}
            </div>
          </SheetContent>
        </Sheet>
        {entries.length > 0 && (
          <div
            data-testid="tl-active-line"
            role="group"
            aria-label={t.tl_filter_active}
            className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-1 [scrollbar-width:none]"
          >
            {chips}
            <UndatedNote shown={periodSet} undated={undated} phone />
          </div>
        )}
      </div>
    );
  }

  return (
    <div {...common} className={FILTER_ROW}>
      {search}
      <PeriodButton fields={fields} onOpen={period.onOpen}>
        <TimelinePeriodYears fields={fields} onUseView={period.onUseView} />
      </PeriodButton>
      <PlacesButton />
      <FilterButton testid="tl-kinds" icon={<Shapes />} label={t.tl_filter_types}>
        <KindsFilter />
      </FilterButton>
      <FilterButton testid="tl-dates" icon={<CalendarDays />} label={t.tl_filter_props}>
        <DatesFilter choices={dates} />
      </FilterButton>
      <FilterButton testid="tl-tags" icon={<Tag />} label={t.tl_filter_tags}>
        <TagsFilter choices={tags} />
      </FilterButton>
      <FilterButton testid="tl-display" icon={<SlidersHorizontal />} label={t.tl_display}>
        <DisplayOptions />
      </FilterButton>
      {chips}
      <UndatedNote shown={periodSet} undated={undated} />
      {/* The row's first button takes the focus from Clear filters as it goes. */}
      {entries.length > 0 && clearButton(() => focus.later(byTestid("period")))}
    </div>
  );
}

/** A part of the sheet under its name. */
function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}
