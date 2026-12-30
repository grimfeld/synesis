// What moves the Timeline's view besides the reader's own gestures (PLAN
// §51): somewhere asked for ("Open in Timeline", the search), and the shared
// Period, once a year of it is entered here, or as the Timeline opens when it
// was set on the Map meanwhile. A Period changed beside an open Timeline (the
// Map's slider in the other Pane) moves nothing until it next opens.
import { useEffect, useRef } from "react";
import { ordered, type Period } from "./period";
import { useStore } from "./store";
import type { View } from "./timeline";
import { periodOfView, periodView, samePeriod } from "./timelinePeriod";

export interface TimelinePeriod {
  /** The year fields opened: the moves until they next open are one step Back. */
  onOpen: () => void;
  /** A year was entered: show the Period. Emptied, the view stays. */
  onEntered: (period: Period | null) => void;
  /** Set the Period to the years on screen, moving nothing; null with nothing drawn. */
  onUseView: (() => void) | null;
}

export function useTimelinePeriod({
  loaded,
  ready,
  extent,
  view,
  goToView,
  move,
  nextGesture,
}: {
  /** The Dates have loaded, so what is asked for is known, or known missing. */
  loaded: boolean;
  /** There is something to draw. */
  ready: boolean;
  /** The Vault extent: the ends of the Overview strip. */
  extent: View;
  /** The years on screen. */
  view: View;
  /** The years of what the store's `timelineGoTo` asks for; null when it has none. */
  goToView: View | null;
  move: (next: View, gesture?: string) => void;
  nextGesture: (kind: string) => string;
}): TimelinePeriod {
  const s = useStore();
  const { periodFilter, timelineGoTo, setTimelineGoTo, timelinePeriodShown, setTimelinePeriodShown } = s;
  const period = ordered(periodFilter.period);
  const opened = useRef(false);
  useEffect(() => {
    if (!loaded) return;
    // Moved to, then forgotten, also when there is nothing to show.
    if (timelineGoTo != null) {
      if (goToView) move(goToView);
      setTimelineGoTo(null);
    }
    if (!ready || opened.current) return;
    opened.current = true;
    if (!period || samePeriod(period, timelinePeriodShown)) return;
    // What was asked for wins, and the Period does not come back for it later.
    setTimelinePeriodShown(period);
    if (timelineGoTo == null) move(periodView(period, extent));
  });

  const visit = useRef<string | undefined>(undefined);
  return {
    onOpen: () => (visit.current = nextGesture("period")),
    onEntered: (entered) => {
      // Entered before there is anything to move: shown as the Dates arrive.
      if (!entered || !ready) return;
      setTimelinePeriodShown(entered);
      move(periodView(entered, extent), visit.current);
    },
    onUseView: ready
      ? () => {
          const shown = periodOfView(view);
          setTimelinePeriodShown(shown);
          s.setPeriodFilter({ ...periodFilter, period: shown });
        }
      : null,
  };
}
