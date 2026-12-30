// The Period control (CONTEXT.md: Period): a row under the Map's header that
// always says which years are shown, as text ("640–580 BCE"), with the from/to
// fields behind it and a one-click clear, and the Places and Tags chosen with
// it. It reads and writes the shared Period filter in the store, so the
// Timeline and the Map show the same years, Places and Tags. The Timeline has
// a filter row of its own (`TimelineFilterRow`), built from the year fields,
// the Place list and the chip here.
import { useMemo, useState, type FocusEvent, type ReactNode } from "react";
import { CalendarClock, Check, MapPin, Tag, X } from "lucide-react";
import { cn } from "cn";
import { useStore } from "@/lib/store";
import { fold } from "@/lib/names";
import { formatPeriod, ordered } from "@/lib/period";
import { usePeriodFields, type PeriodFields, type YearText } from "@/lib/usePeriodFields";
import { useT } from "@/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

/** One end of the Period: a year field and the era it counts in. */
function YearField({
  id,
  label,
  value: { text, bce },
  onChange,
  onEntered,
}: {
  id: string;
  label: string;
  value: YearText;
  onChange: (value: YearText) => void;
  /** Enter, the era chosen, or the focus gone from the year and its era. */
  onEntered: () => void;
}) {
  const t = useT();
  return (
    <label
      onBlur={(e: FocusEvent<HTMLElement>) => {
        if (!e.currentTarget.contains(e.relatedTarget)) onEntered();
      }}
      className="flex min-w-0 flex-wrap items-center gap-2 text-xs"
    >
      <span className="w-8 shrink-0 text-muted-foreground">{label}</span>
      <Input
        data-testid={`period-${id}`}
        inputMode="numeric"
        value={text}
        onChange={(e) => onChange({ text: e.currentTarget.value, bce })}
        onKeyDown={(e) => e.key === "Enter" && onEntered()}
        className="h-8 w-20 text-xs tabular-nums"
      />
      <Button
        type="button"
        size="sm"
        variant="outline"
        data-testid={`period-${id}-era`}
        data-bce={bce ? "true" : "false"}
        onClick={() => {
          onChange({ text, bce: !bce });
          onEntered();
        }}
      >
        {bce ? t.bce : t.ce}
      </Button>
    </label>
  );
}

/** The Period's two ends, typed as years with their eras. */
export function PeriodYears({ fields }: { fields: PeriodFields }) {
  const t = useT();
  return (
    <>
      <YearField
        id="from"
        label={t.period_from}
        value={fields.from}
        onChange={(v) => fields.change("from", v)}
        onEntered={fields.entered}
      />
      <YearField
        id="to"
        label={t.period_to}
        value={fields.to}
        onChange={(v) => fields.change("to", v)}
        onEntered={fields.entered}
      />
    </>
  );
}

/**
 * The Places the shared filter keeps, any of them (CONTEXT.md: Period): a
 * searchable list of every Place to add or remove one.
 */
export function PlaceList() {
  const s = useStore();
  const t = useT();
  const pf = s.periodFilter;
  const [q, setQ] = useState("");
  const places = useMemo(
    () =>
      s.docs
        .filter((d) => d.type === "place")
        .sort((a, b) => a.title.localeCompare(b.title)),
    [s.docs],
  );
  const shown = useMemo(() => {
    const needle = fold(q.trim());
    return needle ? places.filter((p) => fold(p.title).includes(needle)) : places;
  }, [places, q]);
  const toggle = (id: string) =>
    s.setPeriodFilter({
      ...pf,
      places: pf.places.includes(id)
        ? pf.places.filter((x) => x !== id)
        : [...pf.places, id],
    });
  return (
    <>
      <Input
        data-testid="period-places-search"
        value={q}
        onChange={(e) => setQ(e.currentTarget.value)}
        placeholder={t.period_places_search}
        className="h-8 text-xs"
      />
      <div className="thin-scroll flex max-h-60 min-w-0 flex-col overflow-auto">
        {shown.length === 0 && (
          <p className="p-2 text-xs text-muted-foreground">{t.period_places_none}</p>
        )}
        {shown.map((p) => {
          const on = pf.places.includes(p.id);
          return (
            <button
              key={p.id}
              type="button"
              data-testid="period-place-option"
              data-id={p.id}
              data-on={on ? "true" : "false"}
              aria-pressed={on}
              onClick={() => toggle(p.id)}
              className="flex min-w-0 items-center gap-2 rounded px-2 py-1 text-left text-xs hover:bg-accent"
            >
              <Check className={on ? "size-3.5 shrink-0" : "size-3.5 shrink-0 opacity-0"} />
              <span className="min-w-0 truncate">{p.title}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}

/** The Map row's Places button, with the list behind it. */
function PlacePicker() {
  const s = useStore();
  const t = useT();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          size="sm"
          variant={s.periodFilter.places.length > 0 ? "secondary" : "ghost"}
          data-testid="period-places"
          className="min-w-0"
        >
          <MapPin />
          <span className="min-w-0">{t.period_places}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-72 flex-col gap-2">
        <PlaceList />
      </PopoverContent>
    </Popover>
  );
}

/**
 * One active filter (a chosen Place or Tag on the Map; any filter on the
 * Timeline), written out on the row with a way to remove it. Its name is cut
 * with an ellipsis when the row is short of room.
 */
export function FilterChip({
  testid,
  id,
  entry,
  icon,
  label,
  title,
  removeTestid = `${testid}-remove`,
  removeLabel,
  className,
  onRemove,
  children,
}: {
  testid: string;
  id: string;
  /** Its key in the Timeline's row, by which the focus finds it. */
  entry?: string;
  icon: ReactNode;
  label: string;
  /** The full text, when `className` cuts it. */
  title?: string;
  removeTestid?: string;
  /** What the ✕ does, when it is not to remove `label`. */
  removeLabel?: string;
  className?: string;
  onRemove: () => void;
  /** In place of the plain label: a button that opens something. */
  children?: ReactNode;
}) {
  const t = useT();
  return (
    <span
      data-testid={testid}
      data-id={id}
      data-entry={entry}
      className={cn(
        "inline-flex min-w-0 max-w-full items-center gap-1 rounded-full border bg-secondary py-0.5 pl-2 pr-0.5 text-secondary-foreground",
        className,
      )}
    >
      <span className="shrink-0 [&_svg]:size-3">{icon}</span>
      {children ?? (
        <span className="min-w-0 truncate" title={title}>
          {label}
        </span>
      )}
      <button
        type="button"
        data-testid={removeTestid}
        data-remove
        aria-label={removeLabel ?? t.period_remove(label)}
        onClick={onRemove}
        className="shrink-0 rounded-full p-0.5 hover:bg-accent"
      >
        <X className="size-3" />
      </button>
    </span>
  );
}

export function PeriodBar({
  undated,
  children,
}: {
  undated: number;
  /** A view's own way of setting the Period (the Map's slider), on a row of its own. */
  children?: ReactNode;
}) {
  const s = useStore();
  const t = useT();
  const pf = s.periodFilter;
  const period = ordered(pf.period);
  const eras = { bce: t.bce, ce: t.ce };

  const fields = usePeriodFields();
  const clear = () => s.setPeriodFilter({ ...pf, period: null });

  return (
    <div
      data-testid="period-bar"
      className="flex min-w-0 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b px-3 py-1.5 text-xs"
    >
      <Popover>
        <PopoverTrigger asChild>
          <Button
            size="sm"
            variant={period ? "secondary" : "ghost"}
            data-testid="period"
            data-active={period ? "true" : "false"}
            className="min-w-0"
          >
            <CalendarClock />
            <span data-testid="period-text" className="min-w-0 tabular-nums">
              {period ? formatPeriod(period, eras) : t.period}
            </span>
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="flex w-72 flex-col gap-2">
          <PeriodYears fields={fields} />
        </PopoverContent>
      </Popover>
      <PlacePicker />
      {pf.places.map((id) => (
        <FilterChip
          key={id}
          testid="period-place"
          id={id}
          icon={<MapPin />}
          label={s.docsById.get(id)?.title ?? id}
          onRemove={() =>
            s.setPeriodFilter({ ...pf, places: pf.places.filter((x) => x !== id) })
          }
        />
      ))}
      {pf.tags.map((tag) => (
        <FilterChip
          key={tag}
          testid="period-tag"
          id={tag}
          icon={<Tag />}
          label={tag}
          onRemove={() =>
            s.setPeriodFilter({ ...pf, tags: pf.tags.filter((x) => x !== tag) })
          }
        />
      ))}
      {period && undated > 0 && (
        <span data-testid="period-undated" className="min-w-0 text-muted-foreground">
          {t.period_undated(undated)}
        </span>
      )}
      {period && (
        <Button
          size="sm"
          variant="ghost"
          data-testid="period-clear"
          className="ml-auto"
          onClick={clear}
        >
          <X />
          {t.period_clear}
        </Button>
      )}
      {children}
    </div>
  );
}
