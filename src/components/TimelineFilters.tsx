// The Timeline's filters, one small component each (PLAN §16.3, §53): what is
// inside a button's popover in the filter row on a computer, and a section of
// the filter sheet on a phone (`TimelineFilterRow`). The Period's fields and
// the list of Places are shared with the Map (`PeriodFilter`).
import { useLayoutEffect, useRef } from "react";
import { Eye } from "lucide-react";
import type { DocType } from "@/lib/api";
import { hiddenLaneList } from "@/lib/timeline";
import { TIMELINE_TYPES } from "@/lib/timelineFilters";
import { useStore } from "@/lib/store";
import { propertyLabel, useT } from "@/i18n";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { TypeDot } from "@/components/DocLink";
import { Chips } from "@/components/FilterChips";

/** The kinds shown: one turned off is hidden. */
export function KindsFilter() {
  const s = useStore();
  const t = useT();
  const { hiddenTypes } = s.timelineFilters;
  return (
    <Chips
      testid="tl-filter-kinds"
      label={t.tl_filter_types}
      values={TIMELINE_TYPES}
      selected={TIMELINE_TYPES.filter((ty) => !hiddenTypes.includes(ty))}
      onChange={(v) =>
        s.setTimelineFilters((f) => ({
          ...f,
          hiddenTypes: TIMELINE_TYPES.filter((ty) => !v.includes(ty)),
        }))
      }
      dot={(v) => <TypeDot type={v as DocType} />}
      name={(v) => t.types_plural[v as DocType] ?? v}
    />
  );
}

/** A filter with nothing to choose says so, under its name. */
function NoChoices({ label }: { label: string }) {
  const t = useT();
  return (
    <div data-testid="tl-filter-no-choices" className="min-w-0 text-xs text-muted-foreground">
      <Label className="mb-1.5 text-xs">{label}</Label>
      <p>{t.tl_filter_no_choices}</p>
    </div>
  );
}

/** The Dates kept, by Property name (`choices`: those in the Vault). */
export function DatesFilter({ choices }: { choices: string[] }) {
  const s = useStore();
  const t = useT();
  if (choices.length === 0) return <NoChoices label={t.tl_filter_props} />;
  return (
    <Chips
      testid="tl-filter-dates"
      label={t.tl_filter_props}
      values={choices}
      selected={s.timelineFilters.props}
      onChange={(props) => s.setTimelineFilters((f) => ({ ...f, props }))}
      // The chip is a Property name: a built-in reads in the current
      // language, one the user invented is humanized; the hover keeps the
      // front-matter key.
      name={(v) => propertyLabel(v, t)}
      hint={(v) => v}
    />
  );
}

/** The Tags kept, which belong to the filter the Map shares (`choices`: those on dated documents). */
export function TagsFilter({ choices }: { choices: string[] }) {
  const s = useStore();
  const t = useT();
  if (choices.length === 0) return <NoChoices label={t.tl_filter_tags} />;
  return (
    <Chips
      testid="tl-filter-tags"
      label={t.tl_filter_tags}
      values={choices}
      selected={s.periodFilter.tags}
      onChange={(tags) => s.setPeriodFilter({ ...s.periodFilter, tags })}
    />
  );
}

/** Display: how the Timeline draws, not what it keeps, so never counted nor cleared. */
export function DisplayOptions() {
  const s = useStore();
  const t = useT();
  const f = s.timelineFilters;
  const box = "size-3.5 shrink-0 accent-primary";
  return (
    <>
      <label className="flex min-w-0 items-center gap-2 text-xs">
        <input
          type="checkbox"
          data-testid="tl-in-view"
          className={box}
          checked={f.inView}
          onChange={(e) => {
            const inView = e.currentTarget.checked;
            s.setTimelineFilters((f) => ({ ...f, inView }));
          }}
        />
        <span className="min-w-0">{t.tl_filter_in_view}</span>
      </label>
      <label className="flex min-w-0 items-center gap-2 text-xs">
        <input
          type="checkbox"
          data-testid="tl-event-lines-toggle"
          className={box}
          checked={f.eventLines}
          onChange={(e) => {
            const eventLines = e.currentTarget.checked;
            s.setTimelineFilters((f) => ({ ...f, eventLines }));
          }}
        />
        <span className="min-w-0">{t.tl_filter_event_lines}</span>
      </label>
    </>
  );
}

/**
 * The Subjects hidden by hand, each with its way back (spec #240). One shown
 * again leaves the list: the focus goes to the next one's Show. With the last,
 * the list goes too, and the caller, told first, moves the focus.
 */
export function HiddenSubjects({ onEmptied }: { onEmptied: () => void }) {
  const s = useStore();
  const t = useT();
  // An id whose document is gone is simply not listed.
  const hidden = hiddenLaneList(s.timelineFilters.hiddenLanes, s.docs);
  const list = useRef<HTMLUListElement>(null);
  const focusNext = useRef<string | null>(null);
  useLayoutEffect(() => {
    const id = focusNext.current;
    if (id == null) return;
    focusNext.current = null;
    list.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"] button`)?.focus();
  });
  if (hidden.length === 0) return null;
  const show = (id: string) => {
    const i = hidden.findIndex((d) => d.id === id);
    const next = hidden[i + 1] ?? hidden[i - 1];
    if (next) focusNext.current = next.id;
    else onEmptied();
    s.setTimelineFilters((f) => ({ ...f, hiddenLanes: f.hiddenLanes.filter((h) => h !== id) }));
  };
  const showAll = () => {
    onEmptied();
    s.setTimelineFilters((f) => ({ ...f, hiddenLanes: [] }));
  };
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
          onClick={showAll}
        >
          {t.tl_hidden_show_all}
        </Button>
      </div>
      {/* Many hidden Lanes scroll here rather than stretch the popover. */}
      <ul ref={list} className="thin-scroll max-h-40 overflow-y-auto">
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
              onClick={() => show(d.id)}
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
