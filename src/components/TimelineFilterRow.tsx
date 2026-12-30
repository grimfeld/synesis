// The row under the Timeline's header (PLAN §48): the search, then a button
// for each filter opening its choices (`TimelineFilters`), and Display for the
// two options that are not filters. What is on is written out after them
// (`activeFilters`), each entry with its own ✕, then what the Period left out
// and Clear filters. On a phone the row is a button for the search, one
// opening a sheet with every filter, and the entries on one line that scrolls
// sideways.
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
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
import { clearFilters, type Lane } from "@/lib/timeline";
import {
  activeFilters,
  dropFromFilters,
  dropFromPeriod,
  focusAfter,
  type ActiveFilter,
  type ActiveKind,
} from "@/lib/timelineActive";
import type { TimelinePick } from "@/lib/timelinePick";
import { NO_PERIOD_FILTER } from "@/lib/period";
import { usePeriodFields } from "@/lib/usePeriodFields";
import type { TimelinePeriod } from "@/lib/useTimelinePeriod";
import { useStore } from "@/lib/store";
import { useT } from "@/i18n";
import { FilterChip, PlaceList } from "@/components/PeriodBar";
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
const ENTRY: Record<ActiveKind, { testid: string; icon: ReactNode; button: string }> = {
  period: { testid: "tl-active-period", icon: <CalendarClock />, button: "period" },
  place: { testid: "period-place", icon: <MapPin />, button: "period-places" },
  kind: { testid: "tl-active-kind", icon: <Shapes />, button: "tl-kinds" },
  date: { testid: "tl-active-date", icon: <CalendarDays />, button: "tl-dates" },
  tag: { testid: "period-tag", icon: <Tag />, button: "tl-tags" },
  title: { testid: "tl-active-title", icon: <ListFilter />, button: "tl-search" },
  hidden: { testid: "tl-active-hidden", icon: <EyeOff />, button: "tl-kinds" },
};

/** One filter's button, its choices in a popover below it. */
function FilterButton({
  testid,
  icon,
  label,
  onOpen,
  onClose,
  children,
}: {
  testid: string;
  icon: ReactNode;
  label: string;
  onOpen?: () => void;
  onClose?: () => void;
  children: ReactNode;
}) {
  return (
    <Popover onOpenChange={(open) => (open ? onOpen?.() : onClose?.())}>
      <PopoverTrigger asChild>
        <Button size="sm" variant="ghost" data-testid={testid} className="min-w-0">
          {icon}
          <span className="min-w-0">{label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" aria-label={label} className={POPOVER}>
        {children}
      </PopoverContent>
    </Popover>
  );
}

/** As tall as the screen leaves room for; many Tags scroll inside it. */
const POPOVER =
  "thin-scroll max-h-(--radix-popover-content-available-height) max-w-[calc(100vw-1rem)] gap-2 overflow-y-auto";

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
  const entries = activeFilters(f, pf, (id) => s.docsById.get(id)?.title, t);

  // Where the focus goes once the next render has taken away what holds it.
  const focusNext = useRef<string | null>(null);
  useLayoutEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = null;
    row.current?.querySelector<HTMLElement>(target)?.focus();
  });
  const byTestid = (id: string) => `[data-testid="${id}"]`;
  /** Before `entry` goes: the next entry's ✕ takes the focus, else the entry's button. */
  const focusPast = (entry: ActiveFilter) => {
    const next = focusAfter(entries, entry.key);
    const button = !phone ? ENTRY[entry.kind].button : entry.kind === "title" ? "tl-search-open" : "tl-filter";
    focusNext.current = next ? `[data-entry="${CSS.escape(next)}"] [data-remove]` : byTestid(button);
  };
  const remove = (entry: ActiveFilter) => {
    focusPast(entry);
    s.setTimelineFilters((f) => dropFromFilters(f, entry));
    s.setPeriodFilter(dropFromPeriod(pf, entry));
  };
  const clear = () => {
    s.setTimelineFilters(clearFilters);
    s.setPeriodFilter(NO_PERIOD_FILTER);
  };
  const clearButton = (onClear: () => void) => (
    <Button
      size="sm"
      variant="ghost"
      data-testid="tl-filter-clear"
      className="min-w-0 justify-start"
      onClick={() => {
        onClear();
        clear();
      }}
    >
      <X />
      {t.tl_filter_clear}
    </Button>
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
    focusNext.current = byTestid("tl-search-open");
  };

  const chips = entries.map((e) => {
    const { testid, icon } = ENTRY[e.kind];
    return (
      <FilterChip
        key={e.key}
        entry={e.key}
        testid={testid}
        id={e.value}
        icon={icon}
        label={e.text}
        title={e.text}
        removeTestid={e.kind === "period" ? "period-clear" : undefined}
        removeLabel={e.kind === "hidden" ? t.tl_hidden_show_all : undefined}
        className="max-w-[min(14rem,100%)] shrink-0 [&_[data-remove]]:p-1.5"
        onRemove={() => remove(e)}
      >
        {e.kind === "period" ? (
          <span data-testid="period-text" className="min-w-0 truncate tabular-nums" title={e.text}>
            {e.text}
          </span>
        ) : e.kind === "hidden" ? (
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
            <PopoverContent align="start" aria-label={t.tl_hidden_lanes} className={`${POPOVER} w-80`}>
              <HiddenSubjects onEmptied={() => focusPast(e)} />
            </PopoverContent>
          </Popover>
        ) : undefined}
      </FilterChip>
    );
  });
  // Only a Period leaves the undated out.
  const undatedNote = entries.some((e) => e.kind === "period") && undated > 0 && (
    <span
      data-testid="period-undated"
      className={phone ? "shrink-0 whitespace-nowrap text-muted-foreground" : "min-w-0 text-muted-foreground"}
    >
      {t.period_undated(undated)}
    </span>
  );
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
            focusNext.current = byTestid("tl-search");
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
            {undatedNote}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      {...common}
      className="flex min-w-0 shrink-0 flex-wrap items-center gap-x-1.5 gap-y-1 border-b px-3 py-1.5 text-xs"
    >
      {search}
      <FilterButton
        testid="period"
        icon={<CalendarClock />}
        label={t.period}
        onOpen={period.onOpen}
        onClose={fields.entered}
      >
        <TimelinePeriodYears fields={fields} onUseView={period.onUseView} />
      </FilterButton>
      <FilterButton testid="period-places" icon={<MapPin />} label={t.period_places}>
        <PlaceList />
      </FilterButton>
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
      {undatedNote}
      {/* The row's first button takes the focus from Clear filters as it goes. */}
      {entries.length > 0 && clearButton(() => (focusNext.current = byTestid("period")))}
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
