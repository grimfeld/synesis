// What the setups of cards with filters of their own share (Map cards, spec
// #627; Timeline cards, spec #628): the card's saved filters read from its
// `choices`, the Period's year fields on the setup's draft, a part of the
// setup under its name, and a choice added or taken off a list.
import { useMemo, useState } from "react";
import { fieldToYear, yearToField, type Period } from "@/lib/period";
import type { PeriodFields, YearText } from "@/lib/usePeriodFields";
import { Label } from "@/components/ui/label";

/** A card's filters read from its `choices` by `parse`, the same object while they say the same. */
export function useCardFilters<F>(choices: Record<string, unknown>, parse: (choices: Record<string, unknown>) => F): F {
  const filters = parse(choices);
  const key = JSON.stringify(filters);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is what the filters say.
  return useMemo(() => filters, [key]);
}

/** The Period's two year fields, on the setup's own draft rather than the shared Period. */
export function useDraftPeriod(period: Period | null, onChange: (p: Period | null) => void): PeriodFields {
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
export function Part({ label, children, testid }: { label: string; children: React.ReactNode; testid: string }) {
  return (
    <section data-testid={testid} className="flex min-w-0 flex-col gap-1.5">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      {children}
    </section>
  );
}

/** `list` with `id` added, or taken off when it is there. */
export const toggle = <T,>(list: T[], id: T): T[] => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
