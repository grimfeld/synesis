// The line of a card's chosen filters (a Map card's, a Timeline card's):
// small muted chips, in the order the card's setup offers them. Two lines at
// most: more scroll, and the line then takes the focus so a keyboard scrolls
// it too. A chip cut short says its whole name on hover.
import { useLayoutEffect, useRef, useState } from "react";
import { useT } from "@/i18n";

export interface Chip {
  key: string;
  text: string;
}

/** `testid` names the line (`${testid}-chosen`) and each chip (`${testid}-chip`, with its `data-key`). */
export function ChosenLine({ chips, testid }: { chips: Chip[]; testid: string }) {
  const t = useT();
  const list = useRef<HTMLUListElement>(null);
  const [scrolls, setScrolls] = useState(false);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const measure = () => setScrolls(el.scrollHeight > el.clientHeight + 1);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [chips.length]);
  return (
    <ul
      ref={list}
      data-testid={`${testid}-chosen`}
      aria-label={t.dashboard.map_chosen}
      tabIndex={scrolls ? 0 : undefined}
      className="flex max-h-[3.75rem] min-w-0 shrink-0 flex-wrap gap-1 overflow-y-auto border-b px-2 py-1.5 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
    >
      {chips.map((c) => (
        <li
          key={c.key}
          data-testid={`${testid}-chip`}
          data-key={c.key}
          title={c.text}
          className="max-w-full min-w-0 truncate rounded-full border px-2 py-0.5 text-[11px] leading-4 text-muted-foreground"
        >
          {c.text}
        </li>
      ))}
    </ul>
  );
}
