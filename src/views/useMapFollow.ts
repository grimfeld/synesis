// Following a Journey on the Map (spec #544), as MapView uses it: the Journey
// followed and its steps, the current one, each step's leg and Events, and
// what starts, moves and ends following. The panel (MapFollowPanel) and the
// drawn routes and pins read what it returns; the Map itself stays MapView's,
// lent here through its refs.
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { DatedProperty, EventLink, Journey } from "@/lib/api";
import { routePoints, viewOf, type Extent, type LatLon, type MapFilters } from "@/lib/map";
import { journeySteps, stepEvents, stepLegs, type StepEvent } from "@/lib/mapFollow";
import type { PeriodFilter } from "@/lib/period";
import { placeHeight, type MlMap } from "@/lib/maplibre";
import { useStore } from "@/lib/store";

/**
 * What the Map's own filters and the Period keep, as one value: the view may
 * move when it changes (`viewAfterFilter`).
 */
export function filterKeyOf(mf: MapFilters, pf: PeriodFilter): string {
  return JSON.stringify([mf.search, mf.books, mf.mentionedOnly, mf.journeys, pf]);
}

/** Room the follow panel leaves around a route it fits. */
interface Padding {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/**
 * The room the follow panel leaves the route it fits. On a wide Map it is a
 * panel on the right (MapFollowPanel: w-72 at right-2.5), on a narrow one a
 * sheet over the bottom half (max-h-[50%]); none on the right where the Map is
 * too narrow to spare it.
 */
function followPadding(width: number, height: number, narrowBelow: number): Padding {
  if (width < narrowBelow) return { top: 48, left: 24, right: 24, bottom: Math.round(height / 2) + 24 };
  return { top: 48, bottom: 48, left: 48, right: width > 640 ? 288 + 10 + 24 : 24 };
}

export function useMapFollow(o: {
  /** Every Journey of the Vault. */
  journeys: Journey[];
  /** The Journeys have been read: until then a followed one is not known to be gone. */
  journeysLoaded: boolean;
  rows: DatedProperty[];
  links: EventLink[];
  map: RefObject<MlMap | null>;
  /** The Map's box, measured for the room the panel leaves. */
  host: RefObject<HTMLDivElement | null>;
  /** The whole view: where the panel and the Journeys button are looked for. */
  view: RefObject<HTMLDivElement | null>;
  /** The Map is narrow: the panel is a sheet. */
  narrow: boolean | null;
  /** Narrower than this, the Map is narrow (MapView's NARROW). */
  narrowBelow: number;
  /** The filters the view last moved for (MapView's `fittedFor`). */
  fittedFor: { current: string | null };
  /** Fit the Map to a route's box. */
  fit: (box: Extent, how: { duration: number; padding: Padding }) => void;
  /** Following starts: what else was open over the Map closes. */
  onStart: () => void;
}) {
  const s = useStore();
  const { journeys, map, host, view, narrow, fittedFor } = o;
  const mf = s.mapFilters;
  const pf = s.periodFilter;
  // The Journey followed, its steps and the current one. Session-only, in the
  // store, so the panel is still there when the Map is opened again.
  const follow = s.mapFollow;
  const followed = useMemo(
    () => (follow ? journeys.find((j) => j.doc.id === follow.journey) : undefined),
    [follow, journeys],
  );
  const steps = useMemo(() => (followed ? journeySteps(followed.stops) : []), [followed]);
  // Each step's height, read from the bundled terrain once it is followed,
  // for the climb or descent from the Stop before (#553). Kept with the
  // positions they were read at, so another Journey's never show.
  const heightsKey = steps.map((st) => st.at?.join(",") ?? "").join(";");
  const [stepHeights, setStepHeights] = useState<{ key: string; h: (number | null)[] } | null>(null);
  const stepsNow = useRef(steps);
  stepsNow.current = steps;
  useEffect(() => {
    const at = stepsNow.current.map((st) => st.at);
    if (!at.some(Boolean)) return;
    let live = true;
    Promise.all(
      at.map((p) =>
        p
          ? placeHeight(p).catch((e) => {
              console.warn("The height of a Stop could not be read:", e);
              return null;
            })
          : null,
      ),
    ).then((h) => live && setStepHeights({ key: heightsKey, h }));
    return () => {
      live = false;
    };
  }, [heightsKey]);
  const legs = useMemo(
    () => stepLegs(steps, stepHeights?.key === heightsKey ? stepHeights.h : []),
    [steps, stepHeights, heightsKey],
  );
  const at = follow ? Math.max(0, Math.min(follow.at, steps.length - 1)) : 0;
  // The Place the current step stands at, when it can be drawn: its pin is marked.
  const currentPlace = steps[at]?.at ? steps[at].place : null;
  // How many times the reader has followed something while the Map is open
  // (the list's Follow, Show on map): each opens the panel afresh, with the
  // focus, even on the Journey already followed. 0: it was open already.
  const [opened, setOpened] = useState(0);

  // The Events at each of its Places that belong to it (#553): in its Dates
  // or naming its Characters, whatever the Period says.
  const { rows, links } = o;
  const docsById = s.docsById;
  const events = useMemo(
    () =>
      followed
        ? stepEvents({ journey: followed.doc.id, characters: followed.characters, links, rows, docs: docsById })
        : new Map<string, StepEvent[]>(),
    [followed, links, rows, docsById],
  );

  // Follow: the Journey is drawn and fitted, the panel opens on its first
  // Stop. What closing puts back is taken now, unless another Journey is
  // being followed already: then it is the view and filters from before that.
  const { setMapFollow, setMapFilters } = s;
  const startNow = useRef<(id: string, duration: number) => void>(() => {});
  startNow.current = (id, duration) => {
    const m = map.current;
    const c = m?.getCenter();
    const before = follow?.before ?? {
      filters: mf,
      view: m && c ? { center: [c.lat, c.lng] as LatLon, zoom: m.getZoom() } : null,
    };
    setMapFollow({ journey: id, at: 0, before });
    setOpened((n) => n + 1);
    o.onStart();
    if (!mf.journeys.includes(id)) {
      const next = { ...mf, journeys: [...mf.journeys, id] };
      // The fit below is the move this change makes: not another after it.
      fittedFor.current = filterKeyOf(next, pf);
      setMapFilters(next);
    }
    const j = journeys.find((x) => x.doc.id === id);
    const box = j ? viewOf(routePoints(j.stops).map((pt) => pt.at)) : null;
    if (m && box)
      o.fit(box, {
        duration,
        padding: followPadding(host.current?.clientWidth ?? 0, host.current?.clientHeight ?? 0, o.narrowBelow),
      });
  };
  /** Follow the Journey `id`, the fit taking `duration` ms. Stable. */
  const start = useCallback((id: string, duration: number) => startNow.current(id, duration), []);

  /** Go to step `i`: it is current, and the Map moves there when it can be drawn. */
  const goTo = (i: number) => {
    if (!follow) return;
    setMapFollow({ ...follow, at: i });
    const to = steps[i]?.at;
    // On a phone, in the middle of what the sheet leaves free above it.
    const sheetHeight = narrow
      ? (view.current?.querySelector<HTMLElement>("[data-testid=map-follow]")?.offsetHeight ?? 0)
      : 0;
    if (to) map.current?.easeTo({ center: [to[1], to[0]], offset: [0, -sheetHeight / 2], duration: 400 });
  };

  /**
   * Stop following: the view and the Map's filters go back to how they were
   * before. The Period stays as it is: following never changes it, and the
   * Timeline shares it. From inside the panel, the focus goes to the Journeys
   * button.
   */
  const close = useCallback(() => {
    if (!follow) return;
    const inPanel = !!document.activeElement?.closest("[data-testid=map-follow]");
    const { filters, view: was } = follow.before;
    fittedFor.current = filterKeyOf(filters, pf);
    setMapFollow(null);
    setMapFilters(filters);
    if (was) map.current?.jumpTo({ center: [was.center[1], was.center[0]], zoom: was.zoom });
    if (inPanel) view.current?.querySelector<HTMLElement>("[data-testid=map-journeys]")?.focus();
  }, [follow, pf, fittedFor, map, view, setMapFollow, setMapFilters]);
  // The Journey followed is gone (deleted, another Vault): the panel closes.
  const { journeysLoaded } = o;
  useEffect(() => {
    if (follow && journeysLoaded && !followed) close();
  }, [follow, journeysLoaded, followed, close]);

  return { follow, followed, steps, legs, at, currentPlace, opened, events, start, goTo, close };
}
