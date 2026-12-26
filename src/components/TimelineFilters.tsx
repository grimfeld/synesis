// The Timeline's five filters behind one trigger (PLAN §16.3): the chip lists
// are unbounded, so a wrapping bar would be three rows tall and would not
// survive a phone's narrow gutter.
import { Eye, Filter, X } from "lucide-react";
import type { DocSummary, DocType } from "@/lib/api";
import { activeCount, clearFilters, type Filters } from "@/lib/timeline";
import { propertyLabel, useT } from "@/i18n";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { TypeDot } from "@/components/DocLink";
import { Chips } from "@/components/FilterChips";

/** The Subject types that can carry a Date, and so can own a Lane. */
export const TIMELINE_TYPES: DocType[] = [
  "event",
  "character",
  "place",
  "concept",
  // A Journey's `start` / `end` make it a dated Subject, so it owns a Lane and
  // draws as a span like any other (PLAN §19.12).
  "journey",
];


export function TimelineFilters({
  filters,
  onChange,
  selectedTags,
  onTags,
  tagChoices,
  props,
  typeLabel,
  hidden,
}: {
  filters: Filters;
  onChange: (f: Filters) => void;
  /**
   * The Tags chosen, which belong to the Period filter the Map shares rather
   * than to the Timeline's own filters; shown here because this is where a
   * reader of the Timeline looks for them.
   */
  selectedTags: string[];
  onTags: (tags: string[]) => void;
  /** The Tags offered as chips. */
  tagChoices: string[];
  props: string[];
  typeLabel: (ty: DocType) => string;
  /**
   * The Subjects whose Lane is hidden, resolved and sorted (`hiddenLaneList`),
   * so an id whose document is gone is simply not listed.
   */
  hidden: DocSummary[];
}) {
  const t = useT();
  const n = activeCount(filters) + selectedTags.length;
  const shownTypes = TIMELINE_TYPES.filter(
    (ty) => !filters.hiddenTypes.includes(ty),
  );
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          size="sm"
          variant="outline"
          data-testid="tl-filter"
          data-active={n}
          aria-label={t.tl_filter}
        >
          <Filter />
          <span className="hidden sm:inline">{t.tl_filter}</span>
          {n > 0 && (
            <Badge
              variant="secondary"
              className="ml-0.5 h-4 min-w-4 px-1 tabular-nums"
            >
              {n}
            </Badge>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <Chips
          testid="tl-filter-kinds"
          label={t.tl_filter_types}
          values={TIMELINE_TYPES}
          selected={shownTypes}
          onChange={(v) =>
            onChange({
              ...filters,
              hiddenTypes: TIMELINE_TYPES.filter((ty) => !v.includes(ty)),
            })
          }
          dot={(v) => <TypeDot type={v as DocType} />}
          name={(v) => typeLabel(v as DocType)}
        />
        <Chips
          label={t.tl_filter_props}
          values={props}
          selected={filters.props}
          onChange={(v) => onChange({ ...filters, props: v })}
          // The chip is a Property name: a built-in reads in the current
          // language, one the user invented is humanized; the hover keeps the
          // front-matter key.
          name={(v) => propertyLabel(v, t)}
          hint={(v) => v}
        />
        <Chips
          testid="tl-filter-tags"
          label={t.tl_filter_tags}
          values={tagChoices}
          selected={selectedTags}
          onChange={onTags}
        />
        <label className="flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            data-testid="tl-in-view"
            className="size-3.5 accent-primary"
            checked={filters.inView}
            onChange={(e) =>
              onChange({ ...filters, inView: e.currentTarget.checked })
            }
          />
          {t.tl_filter_in_view}
        </label>
        <label className="flex min-w-0 items-center gap-2 text-xs">
          <input
            type="checkbox"
            data-testid="tl-event-lines-toggle"
            className="size-3.5 shrink-0 accent-primary"
            checked={filters.eventLines}
            onChange={(e) =>
              onChange({ ...filters, eventLines: e.currentTarget.checked })
            }
          />
          <span className="min-w-0">{t.tl_filter_event_lines}</span>
        </label>
        {hidden.length > 0 && (
          <HiddenLanes
            hidden={hidden}
            onShow={(id) =>
              onChange({
                ...filters,
                hiddenLanes: filters.hiddenLanes.filter((h) => h !== id),
              })
            }
            onShowAll={() => onChange({ ...filters, hiddenLanes: [] })}
          />
        )}
        {n > 0 && (
          <Button
            size="sm"
            variant="ghost"
            data-testid="tl-filter-clear"
            className="h-7 justify-start text-xs"
            onClick={() => {
              onChange(clearFilters(filters));
              onTags([]);
            }}
          >
            <X />
            {t.tl_filter_clear}
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** The Lanes hidden by hand, each with its way back (spec #240). */
function HiddenLanes({
  hidden,
  onShow,
  onShowAll,
}: {
  hidden: DocSummary[];
  onShow: (id: string) => void;
  onShowAll: () => void;
}) {
  const t = useT();
  return (
    <div data-testid="tl-hidden-lanes" className="min-w-0">
      <div className="mb-1.5 flex min-w-0 items-center gap-2">
        <Label className="min-w-0 flex-1 text-xs text-muted-foreground">
          {t.tl_hidden_lanes}
        </Label>
        <Button
          size="sm"
          variant="ghost"
          data-testid="tl-hidden-show-all"
          className="min-h-6 h-auto shrink-0 px-2 text-xs"
          onClick={onShowAll}
        >
          {t.tl_hidden_show_all}
        </Button>
      </div>
      {/* Many hidden Lanes scroll here rather than stretch the popover. */}
      <ul className="thin-scroll max-h-40 overflow-y-auto">
        {hidden.map((d) => (
          <li
            key={d.id}
            data-testid="tl-hidden-lane"
            data-id={d.id}
            className="flex min-w-0 items-center gap-2 py-0.5 text-xs"
          >
            <TypeDot type={d.type} />
            <span className="min-w-0 flex-1 truncate" title={d.title}>
              {d.title}
            </span>
            <span className="shrink-0 text-muted-foreground">
              {t.types[d.type] ?? d.type}
            </span>
            <Button
              size="sm"
              variant="outline"
              data-testid="tl-hidden-show"
              aria-label={t.tl_hidden_show_name(d.title)}
              className="min-h-6 h-auto shrink-0 gap-1 px-2 text-xs"
              onClick={() => onShow(d.id)}
            >
              <Eye />
              {t.tl_hidden_show}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
