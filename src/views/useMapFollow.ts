// Following on the Map, as MapView uses it: a Journey (spec #544) or a
// Character (spec #545), its steps and the current one; a Journey's legs and
// Events; and what starts, moves and ends following. A Character's Places are
// shown, never joined by a line: that would claim a route nobody wrote. The panel (MapFollowPanel) and the
// drawn routes and pins read what it returns; the Map itself stays MapView's,
// lent here through its refs.
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { DatedProperty, DocSummary, EventLink, Journey, PlaceTie } from "@/lib/api";
import { routePoints, viewOf, type Extent, type LatLon, type MapFilters } from "@/lib/map";
import { characterPlaceIds, characterSteps, journeySteps, stepEvents, stepLegs, type FollowTarget, type StepEvent } from "@/lib/mapFollow";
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
  /** Every Character↔Place tie (`api.placeTies()`): a Character's steps. */
  ties: PlaceTie[];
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
  /** A Map card on a Dashboard: it follows nothing, nor sees what the main Map follows. */
  off?: boolean;
}) {
  const s = useStore();
  const { journeys, map, host, view, narrow, fittedFor } = o;
  const mf = s.mapFilters;
  const pf = s.periodFilter;
  // What is followed, its steps and the current one. Session-only, in the
  // store, so the panel is still there when the Map is opened again.
  const follow = o.off ? null : s.mapFollow;
  const target = follow?.target;
  const journeyId = target && "journey" in target ? target.journey : null;
  const characterId = target && "character" in target ? target.character : null;
  const followed = useMemo(
    () => (journeyId ? journeys.find((j) => j.doc.id === journeyId) : undefined),
    [journeyId, journeys],
  );
  const docsById = s.docsById;
  const character: DocSummary | undefined = useMemo(() => {
    const d = characterId ? docsById.get(characterId) : undefined;
    return d?.type === "character" ? d : undefined;
  }, [characterId, docsById]);
  const { ties } = o;
  const steps = useMemo(
    () => (followed ? journeySteps(followed.stops) : character ? characterSteps(ties, character.id) : []),
    [followed, character, ties],
  );
  /** The Places a Character's steps stand at: shown whatever the filters say. */
  const characterPlaces = useMemo(
    () => (character ? characterPlaceIds(steps) : []),
    [character, steps],
  );
  // Each step's height, read from the bundled terrain once it is followed,
  // for the climb or descent from the Stop before (#553). Kept with the
  // positions they were read at, so another Journey's never show.
  // A Character's steps have no legs: nothing travelled between them.
  const heightsKey = followed ? steps.map((st) => st.at?.join(",") ?? "").join(";") : "";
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
    () => (followed ? stepLegs(steps, stepHeights?.key === heightsKey ? stepHeights.h : []) : steps.map(() => null)),
    [followed, steps, stepHeights, heightsKey],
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
  const events = useMemo(
    () =>
      followed
        ? stepEvents({ journey: followed.doc.id, characters: followed.characters, links, rows, docs: docsById })
        : new Map<string, StepEvent[]>(),
    [followed, links, rows, docsById],
  );

  // Follow: a Journey is drawn and fitted, a Character's Places fitted; the
  // panel opens on the first step. What closing puts back is taken now,
  // unless something is being followed already: then it is the view and
  // filters from before that.
  const { setMapFollow, setMapFilters } = s;
  const startNow = useRef<(to: FollowTarget, duration: number) => void>(() => {});
  startNow.current = (to, duration) => {
    const m = map.current;
    const c = m?.getCenter();
    const before = follow?.before ?? {
      filters: mf,
      view: m && c ? { center: [c.lat, c.lng] as LatLon, zoom: m.getZoom() } : null,
    };
    setMapFollow({ target: to, at: 0, before });
    setOpened((n) => n + 1);
    o.onStart();
    const padding = () =>
      followPadding(host.current?.clientWidth ?? 0, host.current?.clientHeight ?? 0, o.narrowBelow);
    if ("character" in to) {
      const box = viewOf(characterSteps(o.ties, to.character).flatMap((st) => (st.at ? [st.at] : [])));
      if (m && box) o.fit(box, { duration, padding: padding() });
      return;
    }
    const id = to.journey;
    if (!mf.journeys.includes(id)) {
      const next = { ...mf, journeys: [...mf.journeys, id] };
      // The fit below is the move this change makes: not another after it.
      fittedFor.current = filterKeyOf(next, pf);
      setMapFilters(next);
    }
    const j = journeys.find((x) => x.doc.id === id);
    const box = j ? viewOf(routePoints(j.stops).map((pt) => pt.at)) : null;
    if (m && box) o.fit(box, { duration, padding: padding() });
  };
  /** Follow a Journey or a Character, the fit taking `duration` ms. Stable. */
  const start = useCallback((to: FollowTarget, duration: number) => startNow.current(to, duration), []);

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
   * button after a Journey, to the Map after a Character, who is not in that list.
   */
  const close = useCallback(() => {
    if (!follow) return;
    const inPanel = !!document.activeElement?.closest("[data-testid=map-follow]");
    const { filters, view: was } = follow.before;
    fittedFor.current = filterKeyOf(filters, pf);
    setMapFollow(null);
    setMapFilters(filters);
    if (was) map.current?.jumpTo({ center: [was.center[1], was.center[0]], zoom: was.zoom });
    if (!inPanel) return;
    if ("character" in follow.target) map.current?.getCanvas().focus({ preventScroll: true });
    else view.current?.querySelector<HTMLElement>("[data-testid=map-journeys]")?.focus();
  }, [follow, pf, fittedFor, map, view, setMapFollow, setMapFilters]);
  // What is followed is gone (deleted, another Vault): the panel closes.
  const { journeysLoaded } = o;
  const docsLoaded = docsById.size > 0;
  useEffect(() => {
    if (journeyId && journeysLoaded && !followed) close();
    if (characterId && docsLoaded && !character) close();
  }, [journeyId, journeysLoaded, followed, characterId, docsLoaded, character, close]);

  return { follow, followed, character, characterPlaces, steps, legs, at, currentPlace, opened, events, start, goTo, close };
}
