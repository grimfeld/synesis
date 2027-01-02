// What every Timeline card on a Dashboard draws from (spec #628): the
// Timeline's one read (`fetchTimelineData`), read once for the whole
// Dashboard and kept fresh there, rather than once per card. Each card works
// out its match from it (`useTimelineCardMatch`) and hands both to its
// Timeline, which then reads none of it itself. Read only while the
// Dashboard holds a Timeline card.
import { createContext, useContext, type ReactNode } from "react";
import { fetchTimelineData, type TimelineData } from "@/lib/timelineData";
import { useQuery } from "@/lib/useQuery";

/** Null until read. */
const TimelineCardDataContext = createContext<{ data: TimelineData | null } | null>(null);

/** Read the Timeline cards' data for what is inside, while `on` (the Dashboard holds a Timeline card). */
export function TimelineCardDataProvider({ on, children }: { on: boolean; children: ReactNode }) {
  const { data } = useQuery<TimelineData>({ key: [], deps: { any: true }, enabled: on, fetch: fetchTimelineData });
  return <TimelineCardDataContext.Provider value={{ data }}>{children}</TimelineCardDataContext.Provider>;
}

/** The Timeline cards' data, from the Dashboard around the card; null until read. */
export function useTimelineCardData(): TimelineData | null {
  const value = useContext(TimelineCardDataContext);
  if (!value) throw new Error("A Timeline card is drawn only inside a Dashboard's cards (TimelineCardDataProvider).");
  return value.data;
}
