// The Period (CONTEXT.md: Period) on a filter row, the Timeline's and the
// Map's alike (`FilterRow`): its button with the from/to fields behind it, and
// the Places button with the list of every Place. Both read and write the
// shared Period filter in the store, so the Timeline and the Map show the same
// years, Places and Tags. Once set, the Period is an entry of the row
// ("640–580 BCE"), with its ✕.
import { useMemo, useState, type FocusEvent, type ReactNode } from "react";
import { CalendarClock, Check, MapPin } from "lucide-react";
import { useStore } from "@/lib/store";
import { fold } from "@/lib/names";
import type { PeriodFields, YearText } from "@/lib/usePeriodFields";
import { useT } from "@/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FilterButton } from "@/components/FilterRow";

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

/**
 * The Period's button on a filter row: what is inside its popover is the
 * view's (the year fields, and on the Timeline the years on screen). `onOpen`
 * as it opens; closed, what was typed is entered.
 */
export function PeriodButton({
  fields,
  onOpen,
  children,
}: {
  fields: PeriodFields;
  onOpen?: () => void;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <FilterButton testid="period" icon={<CalendarClock />} label={t.period} onOpen={onOpen} onClose={fields.entered}>
      {children}
    </FilterButton>
  );
}

/** The Places button on a filter row, with the list of every Place behind it. */
export function PlacesButton() {
  const t = useT();
  return (
    <FilterButton testid="period-places" icon={<MapPin />} label={t.period_places}>
      <PlaceList />
    </FilterButton>
  );
}
