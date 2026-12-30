// The two year fields of the shared Period (CONTEXT.md: Period), as typed.
// The Period follows every key; that a year has been *entered* (Enter, the
// focus leaving it, its popover or sheet closed) is told once, by `entered`:
// the one place a view hears it from.
import { useEffect, useRef, useState } from "react";
import { fieldToYear, yearToField, type Period } from "./period";
import { useStore } from "./store";

/** One end as typed: its year and the era it counts in. */
export interface YearText {
  text: string;
  bce: boolean;
}

export interface PeriodFields {
  from: YearText;
  to: YearText;
  /** One end typed in, or its era changed: the Period follows at once. */
  change: (end: "from" | "to", value: YearText) => void;
  /** The reader is done with the fields; reported only if they were changed since. */
  entered: () => void;
}

const same = (f: YearText, year: number | null) => fieldToYear(f.text, f.bce) === year;

export function usePeriodFields(onEntered?: (period: Period | null) => void): PeriodFields {
  const s = useStore();
  const pf = s.periodFilter;
  // The fields keep what is typed, even a half-typed year; the Period itself
  // only ever holds whole years.
  const [from, setFrom] = useState(() => yearToField(pf.period?.from ?? null));
  const [to, setTo] = useState(() => yearToField(pf.period?.to ?? null));
  // Cleared, or set from the other view: the fields follow.
  useEffect(() => {
    const p = pf.period;
    setFrom((f) => (same(f, p?.from ?? null) ? f : yearToField(p?.from ?? null)));
    setTo((f) => (same(f, p?.to ?? null) ? f : yearToField(p?.to ?? null)));
  }, [pf.period]);
  /** The Period the last change made, until it is reported. */
  const changed = useRef<{ period: Period | null } | null>(null);

  return {
    from,
    to,
    change: (end, value) => {
      const a = end === "from" ? value : from;
      const b = end === "to" ? value : to;
      setFrom(a);
      setTo(b);
      const next: Period = { from: fieldToYear(a.text, a.bce), to: fieldToYear(b.text, b.bce) };
      const period = next.from == null && next.to == null ? null : next;
      changed.current = { period };
      s.setPeriodFilter({ ...pf, period });
    },
    entered: () => {
      const last = changed.current;
      changed.current = null;
      if (last) onEntered?.(last.period);
    },
  };
}
