// The Map card (spec #627, ticket #629): a live Map of the Places its own
// filters choose, kept in the Dashboard's cards file as the card's `choices`
// (`dashboardMap.ts`). The main Map's filters (Period, Places, Tags, Books,
// Only Places something mentions, Journeys) plus Characters; never the main
// Map's or the Timeline's filters, nor another card's. The map itself is the
// main Map's code (`MapView` in card mode, drawing the card's match from
// `useMapCardMatch` and the Dashboard's one read of the Map data,
// `mapCardData`), in its map type and pin colours. The card shows its
// chosen filters on a line of small chips above the map, which fills the
// rest, and says over the map when nothing matches or a Person has no Place
// that can be drawn, whether the map is live or its still picture.
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Crosshair, Expand, Hand, Maximize2, MessageSquareQuote, X } from "lucide-react";
import { api, type DocSummary, type DocTag, type EventLink, type Journey, type PlaceFact, type PlaceTie } from "@/lib/api";
import {
  anyChosen,
  dashboardMapFiltersOf,
  dashboardMapViewOf,
  type DashboardMapFilters,
  type DashboardMapMatch,
} from "@/lib/dashboardMap";
import { placeBooks, type MapCamera, type PlaceFacts } from "@/lib/map";
import { canDrawMap, type MlMap } from "@/lib/maplibre";
import { mapCardSlots } from "@/lib/mapCardSlots";
import { stillPictureOf } from "@/lib/mapStill";
import { useCoarsePointer } from "@/hooks/use-coarse-pointer";
import { useBackToClose } from "@/hooks/useBackToClose";
import { IconButton } from "@/components/IconButton";
import { mapTagChoices } from "@/lib/mapPeriod";
import { fieldToYear, formatPeriod, ordered, yearToField, type Period } from "@/lib/period";
import type { PeriodFields, YearText } from "@/lib/usePeriodFields";
import { useStore } from "@/lib/store";
import { useQuery } from "@/lib/useQuery";
import { useLang, useT } from "@/i18n";
import { MapView } from "@/views/MapView";
import { Chips } from "@/components/FilterChips";
import { FilterToggle } from "@/components/FilterRow";
import { DocChoiceList, PeriodYears } from "@/components/PeriodFilter";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import type { CardSetupProps, CardViewProps } from "./cardKinds";
import { useMapCardData, type MapCardData } from "./mapCardData";
import { useMapCardMatch, type MapCardMatch } from "./useMapCardMatch";

/** A card's filters, the same object while they say the same. */
function useCardFilters(choices: Record<string, unknown>): DashboardMapFilters {
  const filters = dashboardMapFiltersOf(choices);
  const key = JSON.stringify(filters);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is what the filters say.
  return useMemo(() => filters, [key]);
}

/** A card's set view, the same object while it says the same. */
function useCardView(choices: Record<string, unknown>): MapCamera | null {
  const view = dashboardMapViewOf(choices);
  const key = JSON.stringify(view);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is what the view says.
  return useMemo(() => view, [key]);
}

/** Whether a Map card is set up: something is chosen. */
export const mapCardIsSetUp = (choices: Record<string, unknown> | undefined) => anyChosen(dashboardMapFiltersOf(choices));

/** A view as a card keeps it: rounded, so saving the same view writes the same file. */
const viewOfMap = (m: MlMap): MapCamera => {
  const c = m.getCenter();
  const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;
  return { center: [round(c.lat, 5), round(c.lng, 5)], zoom: round(m.getZoom(), 3) };
};

/**
 * A Map card that is set up: its chosen filters, then the map. In Edit, a
 * line to keep the view the map shows as the one it opens on, or to go back
 * to everything it shows. Enlarge fills the screen with the same map.
 */
export function MapCardView({ card, editing = false, onChoices }: CardViewProps) {
  const t = useT();
  const filters = useCardFilters(card.choices);
  const view = useCardView(card.choices);
  const data = useMapCardData();
  const matched: MapCardMatch = useMapCardMatch(filters, data);
  const id = useId();
  const [live, setLive] = useState<MlMap | null>(null);
  const [enlarged, setEnlarged] = useState(false);
  const enlarge = useRef<HTMLButtonElement>(null);
  const keepButton = useRef<HTMLButtonElement>(null);
  const mapBox = useRef<HTMLDivElement>(null);
  const layer = useBackToClose(enlarged, setEnlarged);
  // Closing the enlarged Map, however it closes, gives the focus back to Enlarge.
  const wasEnlarged = useRef(false);
  useEffect(() => {
    if (enlarged) wasEnlarged.current = true;
    else if (wasEnlarged.current) {
      wasEnlarged.current = false;
      enlarge.current?.focus({ preventScroll: true });
    }
  }, [enlarged]);
  // A Place's card or a Cluster's list open on the map: Enlarge, drawn above the
  // map's own layers, would lie over it (its close button on a phone's sheet), so
  // it goes meanwhile. Holding the focus, it hands it to what opened.
  const [layerOpen, setLayerOpen] = useState(false);
  const enlargeHadFocus = useRef(false);
  const onLayer = useCallback((open: boolean) => {
    if (open && enlarge.current && document.activeElement === enlarge.current) enlargeHadFocus.current = true;
    setLayerOpen(open);
  }, []);
  useEffect(() => {
    if (!layerOpen || !enlargeHadFocus.current) return;
    enlargeHadFocus.current = false;
    const box = mapBox.current;
    (box?.querySelector<HTMLElement>("[data-testid=map-pin-card], [data-testid=map-cluster-list]") ?? box?.querySelector<HTMLElement>("canvas"))?.focus({
      preventScroll: true,
    });
  }, [layerOpen]);
  // Show everything takes itself away: the focus goes to Keep this view, else the map's button.
  const refocus = useRef(false);
  useEffect(() => {
    if (!refocus.current || view) return;
    refocus.current = false;
    (keepButton.current ?? mapBox.current?.querySelector<HTMLElement>("[data-testid=map-card-wake]"))?.focus();
  });

  return (
    <div data-testid="map-card" className="-m-3 flex h-[calc(100%+1.5rem)] min-w-0 flex-col">
      <ChosenLine filters={filters} />
      {editing && onChoices && (
        <div data-testid="map-card-view" className="flex min-w-0 shrink-0 flex-wrap items-center gap-1 border-b px-2 py-1">
          {live ? (
            <Button
              ref={keepButton}
              type="button"
              size="sm"
              variant="outline"
              className="h-auto min-h-7 whitespace-normal"
              data-testid="map-card-keep-view"
              onClick={() => onChoices({ ...card.choices, view: viewOfMap(live) })}
            >
              <Crosshair />
              <span className="min-w-0">{t.dashboard.map_keep_view}</span>
            </Button>
          ) : (
            <p className="min-w-0 flex-1 text-xs text-muted-foreground">{t.dashboard.map_view_hint}</p>
          )}
          {view && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-auto min-h-7 whitespace-normal"
              data-testid="map-card-fit-all"
              onClick={() => {
                const rest = { ...card.choices };
                delete rest.view;
                refocus.current = true;
                onChoices(rest);
              }}
            >
              <Maximize2 />
              <span className="min-w-0">{t.dashboard.map_fit_all}</span>
            </Button>
          )}
        </div>
      )}
      {/* Isolated: the buttons over the map stack only within the card, under dialogs and sheets. */}
      {/* A usable height whatever the chips above it take. */}
      <div ref={mapBox} className="relative isolate min-h-24 min-w-0 flex-1">
        <MapCardMap id={id} filters={filters} view={view} data={data} matched={matched} paused={enlarged} onLive={setLive} onLayer={onLayer} />
        <MapCardNotes match={matched.match} />
        {!layerOpen && (
          <IconButton
            ref={enlarge}
            label={t.dashboard.map_enlarge}
            variant="outline"
            className="absolute top-2 right-2 z-[1001] bg-background/90 shadow-sm"
            data-testid="map-card-enlarge"
            onClick={layer.open}
          >
            <Expand />
          </IconButton>
        )}
      </div>
      {enlarged && (
        <EnlargedMap
          title={card.title || t.dashboard.kinds.map}
          filters={filters}
          view={view}
          data={data}
          match={matched.match}
          onClose={layer.close}
        />
      )}
    </div>
  );
}

/**
 * What a Map card says over its map (spec #627): each chosen Person with no
 * Place that can be drawn, and that nothing matches its filters. Over the
 * still picture and the live map alike, and never inside the picture, which
 * screen readers skip; clear of the zoom buttons (top left) and Enlarge (top
 * right), and of the line that says a tap moves the map (bottom).
 */
function MapCardNotes({ match }: { match: DashboardMapMatch | null }) {
  const t = useT();
  const s = useStore();
  if (!match) return null;
  const empty = match.places.length === 0 && match.regions.length === 0;
  if (match.placeless.length === 0 && !empty) return null;
  const note = "min-w-0 max-w-full rounded-md bg-background/90 px-2 py-1 text-xs break-words text-muted-foreground shadow-sm";
  return (
    <div
      data-testid="map-card-notes"
      className="pointer-events-none absolute top-2 right-12 left-12 z-[1000] flex min-w-0 flex-col items-center gap-1 text-center"
    >
      {match.placeless.map((id) => (
        <p key={id} data-testid="dashboard-map-placeless" data-id={id} className={note}>
          {t.dashboard.map_placeless(s.docsById.get(id)?.title ?? id)}
        </p>
      ))}
      {empty && (
        <p data-testid="dashboard-map-empty" className={note}>
          {t.dashboard.map_empty}
        </p>
      )}
    </div>
  );
}

/** Whether `el` is at least partly on screen, inside whatever scrolls it. */
function useInView(el: React.RefObject<HTMLElement | null>) {
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting));
    io.observe(node);
    return () => io.disconnect();
  }, [el]);
  return inView;
}

/**
 * The card's map, drawn only once the card comes into view, and then as a
 * still picture until it is tapped or clicked (`mapCardSlots`): a browser keeps
 * only a few live WebGL maps and blanks the oldest. Until its picture is taken
 * the card shows the map drawing, or says it is about to (or, `spent`, that it
 * could not be drawn: too many cards failed to keep its map); a button over it all
 * says that a tap (a click) makes it move, and lets the page scroll over it on
 * a phone. Tapped, the map moves, zooms and opens what is on it, from its set
 * view; it goes back to its picture when another card is tapped or it leaves
 * the view, so it opens on its set view again.
 */
function MapCardMap({
  id,
  filters,
  view,
  data,
  matched,
  paused,
  onLive,
  onLayer,
}: {
  id: string;
  filters: DashboardMapFilters;
  view: MapCamera | null;
  /** The Dashboard's Map data (`mapCardData`). */
  data: MapCardData;
  /** What it draws, and its signature (`useMapCardMatch`). */
  matched: MapCardMatch;
  /** Enlarged: the card's own map rests meanwhile. */
  paused: boolean;
  onLive: (m: MlMap | null) => void;
  /** A Place's card or a Cluster's list opened or closed on the live map. */
  onLayer: (open: boolean) => void;
}) {
  const t = useT();
  const s = useStore();
  const lang = useLang();
  const touch = useCoarsePointer();
  const drawable = useMemo(() => canDrawMap(), []);
  const phase = useSyncExternalStore(mapCardSlots.subscribe, () => mapCardSlots.phaseOf(id));
  const box = useRef<HTMLDivElement>(null);
  const wakeButton = useRef<HTMLButtonElement>(null);
  const inView = useInView(box);
  // A new Skin or theme paints the map anew: the picture is drawn again.
  const [skin, setSkin] = useState(0);
  useEffect(() => {
    const on = () => setSkin((n) => n + 1);
    window.addEventListener("skin:applied", on);
    return () => window.removeEventListener("skin:applied", on);
  }, []);
  // Its box's size, rounded and once it has settled: a picture taken at
  // another size (the phone turned, the window or the card resized) is drawn again.
  const [size, setSize] = useState("");
  useLayoutEffect(() => {
    const node = box.current;
    if (!node) return;
    const sizeOf = () => `${Math.round(node.clientWidth / 8) * 8}x${Math.round(node.clientHeight / 8) * 8}`;
    setSize(sizeOf());
    let settle: ReturnType<typeof setTimeout> | undefined;
    const ro = new ResizeObserver(() => {
      clearTimeout(settle);
      settle = setTimeout(() => setSize(sizeOf()), SIZE_SETTLE_MS);
    });
    ro.observe(node);
    return () => {
      ro.disconnect();
      clearTimeout(settle);
    };
  }, []);
  // The picture stands for these filters and this view, in this map type,
  // pin colours, language and Skin, at this size, and for what it draws
  // (its Places, Journeys, regions and Event marks, as they are now).
  const pictureKey = JSON.stringify([
    filters,
    view,
    s.mapType,
    s.mapFilters.colorBy,
    s.mapFilters.colored,
    s.placeKinds,
    lang,
    skin,
    size,
    matched.signature,
  ]);
  const [picture, setPicture] = useState<{ key: string; html: string } | null>(null);
  const fresh = picture?.key === pictureKey ? picture.html : null;
  // The key of the last picture taken, known at once: the slots' news may render before the picture does.
  const takenKey = useRef<string | null>(null);
  const [map, setMap] = useState<MlMap | null>(null);

  // In view without a fresh picture, it asks for a turn whenever it is idle:
  // also once another card is woken after it was woken before its picture was
  // taken, or while its picture went stale (`want` is nothing while it is live).
  useEffect(() => {
    if (drawable && inView && !fresh && takenKey.current !== pictureKey && !paused && phase === "idle") mapCardSlots.want(id);
  }, [drawable, inView, fresh, pictureKey, paused, phase, id]);
  useEffect(() => {
    if (!inView || paused) mapCardSlots.sleep(id);
  }, [inView, paused, id]);
  useEffect(() => () => mapCardSlots.leave(id), [id]);

  // Drawing: the picture is taken once the map is drawn and still.
  // A picture that cannot be taken gives the turn to the next card, the map kept as it is.
  useEffect(() => {
    if (!map || phase !== "draw") return;
    return whenDrawn(
      map,
      (html) => {
        takenKey.current = pictureKey;
        setPicture({ key: pictureKey, html });
        mapCardSlots.drawn(id);
      },
      () => mapCardSlots.failed(id),
    );
  }, [map, phase, pictureKey, id]);

  const isLive = phase === "live";
  useEffect(() => onLive(isLive ? map : null), [isLive, map, onLive]);

  // Woken while its button held the focus (from the keyboard, or a click that
  // focused it), the focus goes to the map; a map put back to its
  // picture while it held the focus hands it to the button that wakes it.
  const focusMap = useRef(false);
  const hadFocus = useRef(false);
  useEffect(() => {
    if (isLive && map && focusMap.current) {
      focusMap.current = false;
      map.getCanvas().focus({ preventScroll: true });
    }
  }, [isLive, map]);
  useEffect(() => {
    if (isLive || !hadFocus.current) return;
    hadFocus.current = false;
    const active = document.activeElement;
    if (!active || active === document.body) wakeButton.current?.focus({ preventScroll: true });
  }, [isLive]);

  const mounted = !drawable || phase === "draw" || phase === "live" || phase === "failed";
  const spent = phase === "spent";
  // While it waits to be drawn again, the picture it had stays rather than a blank.
  const still = fresh ?? picture?.html ?? null;
  // The same object while the picture is the same: React sets its HTML again, a large image included, only when it changes.
  const stillHtml = useMemo(() => (still ? { __html: still } : null), [still]);
  return (
    <div
      ref={box}
      data-testid="map-card-map"
      data-phase={mounted || spent ? phase : fresh ? "still" : "wait"}
      className="absolute inset-0"
    >
      {mounted ? (
        <LiveMap
          filters={filters}
          view={view}
          data={data}
          match={matched.match}
          // Without WebGL2 it lists what the card shows, to be opened: never out of reach.
          live={!drawable || isLive}
          onMap={setMap}
          onCannotDraw={() => mapCardSlots.failed(id)}
          onLayer={onLayer}
          onLeave={(focused) => (hadFocus.current ||= focused)}
        />
      ) : stillHtml ? (
        // The picture keeps the size it was taken at: no `max-width` squeezing its image.
        <div
          data-testid="map-card-still"
          data-fresh={fresh ? "true" : "false"}
          className="relative isolate size-full overflow-hidden [&_img]:max-w-none"
          dangerouslySetInnerHTML={stillHtml}
        />
      ) : (
        <div data-testid="map-card-waiting" className="flex size-full min-w-0 items-center justify-center bg-muted p-3 text-center text-xs text-muted-foreground">
          <p className="min-w-0">{spent ? t.dashboard.map_not_drawn : t.dashboard.map_drawing}</p>
        </div>
      )}
      {drawable && !isLive && (
        <button
          ref={wakeButton}
          type="button"
          data-testid="map-card-wake"
          className="absolute inset-0 z-[1000] flex min-w-0 cursor-pointer items-end justify-center p-2 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
          onClick={(e) => {
            // Enter or Space, or a click that focused it: the focus follows to the map.
            focusMap.current = e.detail === 0 || document.activeElement === e.currentTarget;
            mapCardSlots.wake(id);
          }}
        >
          <span className="flex max-w-full min-w-0 items-center gap-1 rounded-full border bg-background/90 px-3 py-1 text-xs text-foreground shadow-sm">
            <Hand className="size-3.5 shrink-0" />
            <span className="min-w-0">{touch ? t.dashboard.map_tap_to_move : t.dashboard.map_click_to_move}</span>
          </span>
        </button>
      )}
    </div>
  );
}

/** How long a card's box must keep its size before its picture is drawn again at it. */
const SIZE_SETTLE_MS = 200;

/**
 * The map itself; says, as it goes, whether it held the focus. Out of reach of
 * the keyboard and the pointer until the card is live: while it draws, or
 * failed, the button over it is what wakes it.
 */
function LiveMap({
  filters,
  view,
  data,
  match,
  live,
  onMap,
  onCannotDraw,
  onLayer,
  onLeave,
}: {
  filters: DashboardMapFilters;
  view: MapCamera | null;
  data: MapCardData;
  match: DashboardMapMatch | null;
  live: boolean;
  onMap: (m: MlMap | null) => void;
  onCannotDraw: () => void;
  onLayer: (open: boolean) => void;
  onLeave: (focused: boolean) => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const onLeaveNow = useRef(onLeave);
  onLeaveNow.current = onLeave;
  useLayoutEffect(() => {
    const node = el.current;
    return () => onLeaveNow.current(!!node && node.contains(document.activeElement));
  }, []);
  return (
    <div ref={el} className="size-full" inert={!live}>
      <MapView card={{ filters, view, data, match, onMap, onCannotDraw, onLayer }} />
    </div>
  );
}

/**
 * How long a card waits for its relief before taking its picture without it:
 * CI draws in software, where the relief takes up to half a minute (#497).
 */
const RELIEF_WAIT_MS = 45000;
/** How long nothing new must have come into the map before its picture is taken. */
const QUIET_MS = 300;
/** How long a card may hold its turn to draw before it gives up and gives the turn to the next. */
const PICTURE_GIVE_UP_MS = RELIEF_WAIT_MS + 30000;

/**
 * Take the picture of the card's map `m` once it is drawn and still: its pins
 * stand for what it shows (`data-card-drawn`), every tile is in, its relief
 * too, nothing moves, and its pins are grouped for the zoom it rests at. Read
 * in MapLibre's `idle`, right after a frame is drawn, while the canvas still
 * holds it. `failed` when the canvas cannot be read, or nothing is drawn in
 * time (`PICTURE_GIVE_UP_MS`).
 */
function whenDrawn(m: MlMap, taken: (html: string) => void, failed: () => void): () => void {
  const host = m.getContainer();
  const started = Date.now();
  let done = false;
  const check = () => {
    const d = host.dataset;
    if (done || d.cardDrawn !== "true" || d.ready !== "true" || d.moving || d.clusteredAt !== d.zoom) return;
    if (d.relief !== "true" && Date.now() - started < RELIEF_WAIT_MS) return;
    // A tile that just came in may still be drawn from its neighbours' edges: look again once nothing has come for a moment.
    const quiet = Date.now() - lastData;
    if (quiet < QUIET_MS) {
      clearTimeout(again);
      again = setTimeout(() => m.triggerRepaint(), QUIET_MS - quiet + 10);
      return;
    }
    let url: string;
    try {
      url = m.getCanvas().toDataURL("image/png");
    } catch (e) {
      console.warn("A Map card's picture cannot be taken:", e);
      done = true;
      failed();
      return;
    }
    done = true;
    taken(stillPictureOf(host, url));
  };
  let lastData = Date.now();
  let again: ReturnType<typeof setTimeout> | undefined;
  const onData = () => (lastData = Date.now());
  m.on("data", onData);
  m.on("idle", check);
  // What the check waits for is written on the host between frames: draw once more to look again.
  const watch = new MutationObserver(() => m.triggerRepaint());
  watch.observe(host, { attributes: true, attributeFilter: ["data-card-drawn", "data-ready", "data-relief", "data-clustered-at", "data-moving"] });
  const late = setTimeout(() => m.triggerRepaint(), RELIEF_WAIT_MS + 100);
  const giveUp = setTimeout(() => {
    if (done) return;
    done = true;
    failed();
  }, PICTURE_GIVE_UP_MS);
  m.triggerRepaint();
  return () => {
    m.off("idle", check);
    m.off("data", onData);
    watch.disconnect();
    clearTimeout(late);
    clearTimeout(again);
    clearTimeout(giveUp);
  };
}

/**
 * The card's Map over the whole screen, with the same filters and from the
 * same view, closed with its button, Escape or Back (`useBackToClose`). The
 * page under it stays where it was.
 */
function EnlargedMap({
  title,
  filters,
  view,
  data,
  match,
  onClose,
}: {
  title: string;
  filters: DashboardMapFilters;
  view: MapCamera | null;
  data: MapCardData;
  match: DashboardMapMatch | null;
  onClose: () => void;
}) {
  const t = useT();
  const root = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const onCloseNow = useRef(onClose);
  onCloseNow.current = onClose;
  // Modal: the rest of the page can be neither reached nor read meanwhile.
  useEffect(() => {
    const layer = root.current;
    if (!layer) return;
    const others = [...document.body.children].filter((el) => el !== layer && !el.hasAttribute("inert"));
    for (const el of others) el.setAttribute("inert", "");
    close.current?.focus();
    return () => {
      for (const el of others) el.removeAttribute("inert");
    };
  }, []);
  // Escape closes it, unless the Map wants it to close a Place's card or a
  // list. Heard first, so a layer left open under it (the Enlarge tooltip)
  // never takes it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (root.current?.querySelector("[data-testid=map-pin-card], [data-testid=map-cluster-list]")) return;
      e.preventDefault();
      e.stopPropagation();
      onCloseNow.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  return createPortal(
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-labelledby="map-card-enlarged-title"
      data-testid="map-card-enlarged"
      className="fixed inset-0 z-50 flex min-w-0 flex-col bg-background pt-[var(--safe-top)] pr-[var(--safe-right)] pb-[var(--safe-bottom)] pl-[var(--safe-left)] text-foreground"
    >
      <header className="flex min-h-11 min-w-0 shrink-0 items-center gap-2 border-b px-3 py-1">
        <h2 id="map-card-enlarged-title" className="min-w-0 flex-1 truncate text-sm font-medium">
          {title}
        </h2>
        <Button
          ref={close}
          type="button"
          variant="ghost"
          size="sm"
          className="h-auto min-h-8 shrink-0 whitespace-normal"
          data-testid="map-card-enlarged-close"
          onClick={() => onCloseNow.current()}
        >
          <X />
          {t.dashboard.map_enlarged_close}
        </Button>
      </header>
      <div className="relative min-h-0 min-w-0 flex-1">
        <MapView card={{ filters, view, data, match }} />
        <MapCardNotes match={match} />
      </div>
    </div>,
    document.body,
  );
}

/**
 * The chosen filters, as small muted chips, in the order the setup offers
 * them. Two lines at most: more scroll, and the line then takes the focus so
 * a keyboard scrolls it too. A chip cut short says its whole name on hover.
 */
function ChosenLine({ filters: f }: { filters: DashboardMapFilters }) {
  const t = useT();
  const s = useStore();
  const title = (id: string) => s.docsById.get(id)?.title ?? id;
  const bookName = (n: number) => s.books.find((b) => b.number === n)?.name ?? String(n);
  const period = ordered(f.period);
  const chips: { key: string; text: string }[] = [
    ...(period ? [{ key: "period", text: formatPeriod(period, { bce: t.bce, ce: t.ce }) }] : []),
    ...f.places.map((id) => ({ key: `place:${id}`, text: title(id) })),
    ...f.tags.map((tag) => ({ key: `tag:${tag}`, text: `#${tag}` })),
    ...f.books.map((n) => ({ key: `book:${n}`, text: bookName(n) })),
    ...(f.mentionedOnly ? [{ key: "mentioned", text: t.map_filter_mentioned }] : []),
    ...f.journeys.map((id) => ({ key: `journey:${id}`, text: title(id) })),
    ...f.characters.map((id) => ({ key: `character:${id}`, text: title(id) })),
  ];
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
      data-testid="map-card-chosen"
      aria-label={t.dashboard.map_chosen}
      tabIndex={scrolls ? 0 : undefined}
      className="flex max-h-[3.75rem] min-w-0 shrink-0 flex-wrap gap-1 overflow-y-auto border-b px-2 py-1.5 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
    >
      {chips.map((c) => (
        <li
          key={c.key}
          data-testid="map-card-chip"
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

/** What the setup offers to choose from: the same reads as the Map's. */
function useChoices() {
  const { data: places } = useQuery<DocSummary[]>({ key: [], deps: { types: ["place"] }, fetch: () => api.places() });
  const { data: rawFacts } = useQuery<PlaceFact[]>({ key: [], deps: { any: true }, fetch: () => api.placeFacts() });
  const { data: journeys } = useQuery<Journey[]>({ key: [], deps: { types: ["journey"] }, fetch: () => api.journeys() });
  const { data: tied } = useQuery<{ docTags: DocTag[]; ties: PlaceTie[]; links: EventLink[] }>({
    key: [],
    deps: { any: true },
    fetch: async () => {
      const [docTags, ties, links] = await Promise.all([api.docTags(), api.placeTies(), api.eventLinks()]);
      return { docTags, ties, links };
    },
  });
  return useMemo(() => {
    const facts: PlaceFacts = { tags: new Map(), books: new Map(), mentions: new Map() };
    for (const r of rawFacts ?? []) {
      facts.tags.set(r.doc, r.tags);
      facts.books.set(r.doc, r.books);
      facts.mentions.set(r.doc, r.mentions);
    }
    return {
      books: placeBooks(places ?? [], facts),
      tags: mapTagChoices(facts.tags, tied?.docTags ?? [], tied?.ties ?? [], tied?.links ?? []),
      journeys: journeys ?? [],
    };
  }, [places, rawFacts, journeys, tied]);
}

/** The Period's two year fields, on the setup's own draft rather than the shared Period. */
function useDraftPeriod(period: Period | null, onChange: (p: Period | null) => void): PeriodFields {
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
function Part({ label, children, testid }: { label: string; children: React.ReactNode; testid: string }) {
  return (
    <section data-testid={testid} className="flex min-w-0 flex-col gap-1.5">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      {children}
    </section>
  );
}

/** Set up: the card's own filters, saved together. */
export function MapCardSetup({ card, onChoose, onCancel }: CardSetupProps) {
  const t = useT();
  const s = useStore();
  const saved = useCardFilters(card.choices);
  const [draft, setDraft] = useState<DashboardMapFilters>(saved);
  const set = (part: Partial<DashboardMapFilters>) => setDraft((d) => ({ ...d, ...part }));
  const fields = useDraftPeriod(saved.period, (period) => set({ period }));
  const choices = useChoices();
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const bookName = (n: number) => s.books.find((b) => b.number === n)?.name ?? String(n);
  const placeDocs = useMemo(() => s.docs.filter((d) => d.type === "place"), [s.docs]);
  const characterDocs = useMemo(() => s.docs.filter((d) => d.type === "character"), [s.docs]);
  // Set up opening takes the focus from its button: to the first field.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => root.current?.querySelector<HTMLElement>("input")?.focus(), []);

  return (
    <div ref={root} data-testid="map-card-setup" className="flex min-w-0 flex-col gap-4">
      <p className="min-w-0 text-xs text-muted-foreground">{t.dashboard.map_setup_hint}</p>
      <Part label={t.period} testid="map-card-period">
        <PeriodYears fields={fields} />
      </Part>
      <Part label={t.period_places} testid="map-card-places">
        <DocChoiceList
          docs={placeDocs}
          selected={draft.places}
          onToggle={(id) => set({ places: toggle(draft.places, id) })}
          placeholder={t.period_places_search}
          none={t.period_places_none}
          testid="map-card-place"
          searchTestid="map-card-places-search"
        />
      </Part>
      {choices.tags.length > 0 && (
        <Chips
          testid="map-card-tags"
          label={t.tl_filter_tags}
          values={choices.tags}
          selected={draft.tags}
          onChange={(tags) => set({ tags })}
          wrap
        />
      )}
      {choices.books.length > 0 && (
        <Chips
          testid="map-card-books"
          label={t.map_filter_books}
          values={choices.books.map(String)}
          selected={draft.books.map(String)}
          onChange={(v) => set({ books: v.map(Number) })}
          name={(v) => bookName(Number(v))}
          wrap
        />
      )}
      <div className="flex min-w-0">
        <FilterToggle
          testid="map-card-mentioned-only"
          icon={<MessageSquareQuote />}
          label={t.map_filter_mentioned}
          on={draft.mentionedOnly}
          onChange={(mentionedOnly) => set({ mentionedOnly })}
        />
      </div>
      {/* The chips say their own name: the part's only for the message that there is none. */}
      {choices.journeys.length === 0 ? (
        <Part label={t.types_plural.journey} testid="map-card-journeys">
          <p className="min-w-0 text-xs text-muted-foreground">{t.dashboard.map_journeys_none}</p>
        </Part>
      ) : (
        <div data-testid="map-card-journeys" className="flex min-w-0 flex-col">
          <Chips
            testid="map-card-journey-list"
            label={t.types_plural.journey}
            values={choices.journeys.map((j) => j.doc.id)}
            selected={draft.journeys}
            onChange={(journeys) => set({ journeys })}
            name={(id) => choices.journeys.find((j) => j.doc.id === id)?.doc.title ?? id}
            wrap
          />
        </div>
      )}
      <Part label={t.types_plural.character} testid="map-card-characters">
        <DocChoiceList
          docs={characterDocs}
          selected={draft.characters}
          onToggle={(id) => set({ characters: toggle(draft.characters, id) })}
          placeholder={t.dashboard.map_characters_search}
          none={t.dashboard.map_characters_none}
          testid="map-card-character"
          searchTestid="map-card-characters-search"
        />
      </Part>
      <div className="flex min-w-0 flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          className="min-h-8"
          data-testid="map-card-save"
          disabled={!anyChosen(draft)}
          onClick={() => onChoose({ ...card.choices, ...draft })}
        >
          {t.save}
        </Button>
        <Button type="button" variant="ghost" size="sm" className="min-h-8" data-testid="map-card-cancel" onClick={onCancel}>
          {t.cancel}
        </Button>
      </div>
    </div>
  );
}
