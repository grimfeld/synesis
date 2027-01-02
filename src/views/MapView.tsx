import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Maximize2, MapPin, Plus } from "lucide-react";
import {
  api,
  type DatedProperty,
  type DocSummary,
  type DocTag,
  type EventLink,
  type Journey,
  type KindSuggestion,
  type PlaceFact,
  type PlaceTie,
  type RegionMember,
} from "@/lib/api";
import { useBorders, useRegionIds } from "@/lib/useBorders";
import { borderStrokes, isRegion } from "@/lib/border";
import { BorderDrawing } from "@/components/BorderDrawing";
import { MapNewPlaceHere } from "@/components/MapNewPlaceHere";
import { useFillKinds } from "@/lib/fillKinds";
import { focusHubOnOpen } from "@/lib/hubFocus";
import {
  activeCount,
  bezierLeg,
  extentOf,
  filterPlaces,
  FIRST_VIEW,
  keepMapView,
  type MapCamera,
  readMapView,
  viewAfterFilter,
  viewOf,
  placeView,
  hasPin,
  legArrow,
  kindCatalogue,
  kindOf,
  labelStyle,
  legendKinds,
  pinOutline,
  pinPaint,
  positionsOf,
  placeBooks,
  placeTags,
  routePoints,
  routeToken,
  characterDates,
  journeyDates,
  splitWedges,
  PIN_SIZE,
  NO_MAP_FILTERS,
  type KindDef,
  type MapFilters,
  type Extent,
  type LatLon,
  type PinOutline,
  type PinPaint,
  type PlaceFacts,
  type RoutePoint,
} from "@/lib/map";
import { pinIconSvg } from "@/lib/pinIcons";
import { clusterEvents, clusterPaint, clustersAt, clusterZoom, type Cluster, type ClusterPin } from "@/lib/mapClusters";
import { mapInPeriod, mapTagChoices, type EventMark } from "@/lib/mapPeriod";
import { isFiltered, ordered, type PeriodFilter } from "@/lib/period";
import type { DashboardMapFilters, DashboardMapMatch } from "@/lib/dashboardMap";
import type { MapCardData } from "@/views/dashboard/mapCardData";
import { filterKeyOf, useMapFollow } from "./useMapFollow";
import { useClearMapFilters } from "@/lib/useClearMapFilters";
import { useTagsByDoc } from "@/lib/useTagsByDoc";
import { sliderExtent } from "@/lib/periodSlider";
import { timelineRows } from "@/lib/timelineFilters";
import { lastYearOf, yearOf } from "@/lib/timeline";
import { canDrawMap, createMap, LngLatBounds, MAX_ZOOM, mapWords, placeHeight, type AtlasMap, type MapWords, type MlMap } from "@/lib/maplibre";
import { cardContents, heightLine, pinCard } from "@/lib/mapCard";
import { MarkerLayer, onMarker, type MarkerSpec } from "@/lib/mapMarkers";
import { ShapeOverlay, viewMarkOf, viewportOf, type OverlayShape } from "@/lib/mapOverlay";
import { useQuery } from "@/lib/useQuery";
import { useStore } from "@/lib/store";
import { cssVar, esc } from "@/lib/utils";
import { useFormat, useLang, useT } from "@/i18n";
import type { Dict } from "@/i18n/en";
import { ViewHeader } from "@/components/ViewHeader";
import { MapJourneys } from "@/components/MapJourneys";
import { MapFollowPanel } from "@/components/MapFollowPanel";
import { MapFollowLifeStep, MapFollowStep } from "@/components/MapFollowStep";
import { MapFilterRow } from "@/components/MapFilterRow";
import { byTestid, useRowFocus } from "@/components/FilterRow";
import { MapColorBy } from "@/components/MapColorBy";
import { MapLegend } from "@/components/MapLegend";
import { MapPanel } from "@/components/MapPanel";
import { MapTypeChoice } from "@/components/MapTypeChoice";
import { MapCannotDraw } from "@/components/MapCannotDraw";
import { MapPinCard } from "@/components/MapPinCard";
import { MapMeasure } from "@/components/MapMeasure";
import { useMapMeasure } from "./useMapMeasure";
import { MapCardSites, useMapSites } from "@/components/MapSites";
import { MapClusterList } from "@/components/MapClusterList";
import { useKindName } from "@/components/KindPicker";
import { MapCardParts } from "@/components/MapCardParts";
import { Button } from "@/components/ui/button";
import { MapSearch, type MapSearchProps } from "@/components/MapSearch";
import { MapPlacesOf } from "@/components/MapPlacesOf";
import { placesOfView, type PlaceWhere } from "@/lib/placesOf";

/**
 * One Place as the Map draws it: a round badge carrying the kind's glyph on
 * the rule's colour (split into wedges when several apply), the Stop numbers
 * in a small badge on its edge, and the name set in the atlas style of its
 * kind. A region is an area and has no pin, only its name (§27.11) — unless
 * a Journey stops there, because a Stop's number needs somewhere to sit.
 */
function placeHtml(o: {
  id: string;
  title: string;
  kind: KindDef | null;
  colors: string[];
  paint: PinPaint;
  stops: number[] | undefined;
  stopColor: string | undefined;
  /** The Stop the Map is following is here (spec #544): the pin is marked. */
  current?: boolean;
  /** Dashed where its main site is uncertain (`pinOutline`); a Cluster's is solid. */
  outline?: PinOutline;
  /** A Cluster (PLAN §48): drawn as its lead's pin, named "Jerusalem +3", standing for `ids`. */
  cluster?: { ids: string[]; name: string };
  /** Not among the Places of the page the Map shows (#563). */
  dimmed?: boolean;
}): string {
  const style = labelStyle(o.kind);
  const pinned = hasPin(o.kind) || !!o.stops;
  const classes = [
    "map-place",
    `map-place--${style}`,
    pinned ? "has-pin" : "no-pin",
    o.paint.muted ? "is-muted" : "",
    o.dimmed ? "is-dimmed" : "",
    o.stops ? "is-stop" : "",
    o.current ? "is-current" : "",
    o.cluster ? "map-cluster" : "",
  ].filter(Boolean);
  const outline = o.outline ?? "solid";
  // A ring of dashes in the pin's own paint, outside its halo: the doubt is
  // the outline's and never the colour's (PLAN §27.1).
  const doubt =
    outline === "dashed"
      ? `<svg class="map-pin-doubt" width="${PIN_SIZE + 10}" height="${PIN_SIZE + 10}" viewBox="0 0 ${PIN_SIZE + 10} ${PIN_SIZE + 10}" aria-hidden="true">` +
        `<circle cx="${PIN_SIZE / 2 + 5}" cy="${PIN_SIZE / 2 + 5}" r="${PIN_SIZE / 2 + 4}"/></svg>`
      : "";
  const wedges = splitWedges(o.colors.length, PIN_SIZE / 2)
    .map((d, i) => `<path d="${d}" fill="${esc(o.colors[i])}"/>`)
    .join("");
  const glyph = o.kind ? pinIconSvg(o.kind.icon, 13) : `<span class="map-pin-dot"></span>`;
  const pin = pinned
    ? `<span class="map-pin">${doubt}<svg class="map-pin-disc" width="${PIN_SIZE}" height="${PIN_SIZE}" viewBox="0 0 ${PIN_SIZE} ${PIN_SIZE}" aria-hidden="true">${wedges}</svg>` +
      `<span class="map-pin-glyph">${glyph}</span>` +
      (o.paint.more ? `<span class="map-pin-more">+</span>` : "") +
      (o.stops
        ? `<span class="map-pin-stop" data-testid="map-stop-number" style="background:${esc(o.stopColor ?? o.colors[0])}">${o.stops.join("·")}</span>`
        : "") +
      `</span>`
    : "";
  const cluster = o.cluster
    ? `data-testid="map-cluster" data-ids="${esc(o.cluster.ids.join(" "))}" data-count="${o.cluster.ids.length}"`
    : `data-testid="map-pin"`;
  return (
    `<div class="${classes.join(" ")}" ${cluster} data-id="${esc(o.id)}" data-kind="${esc(o.kind?.name ?? "")}" data-outline="${outline}"${o.current ? ` data-current="true"` : ""} ` +
    `data-colors="${o.paint.tokens.join(" ")}" style="--pin:${esc(o.colors[0])}">` +
    pin +
    `<span class="map-name">${esc(o.cluster?.name ?? o.title)}</span></div>`
  );
}

/** A Cluster's name: its lead with the count of the others, "Jerusalem +3". */
function clusterName(t: Dict, num: (n: number) => string, g: Cluster): string {
  return t.map_cluster_name(g.members[0].title, num(g.members.length - 1));
}

/** MapLibre's zoom 8 shows what a 256 px tile map's 9 does: its tiles are 512 px. */
const FIT_MAX_ZOOM = 8;

/** An extent as MapLibre takes it: west-south, east-north, longitude first. */
function lngLatBounds(e: Extent) {
  return new LngLatBounds([e.west, e.south], [e.east, e.north]);
}

/** Narrower than this, the Map's card is a sheet from the bottom (as the Timeline's pick). */
const NARROW = 520;

/** The search goes at least this close to the Place it found (MapLibre's zoom 7: a region's towns). */
const SOUGHT_ZOOM = 7;

/**
 * A Map card's mode (spec #627): the Map drawn for a card on a Dashboard, from
 * the card's own filters, kept in the Dashboard's file.
 */
export interface MapCardMode {
  filters: DashboardMapFilters;
  /** What every card on the Dashboard draws from, read once there: the Map reads none of it itself. */
  data: MapCardData;
  /**
   * Everything the card draws, from its filters (`dashboardMapMatch`): its
   * Places, Journeys, regions with no pin and Event marks. Null until read.
   */
  match: DashboardMapMatch | null;
  /** The view set in Edit: it opens there rather than on everything it shows. */
  view?: MapCamera | null;
  /** The map once made, and null once it is gone: a card takes its still picture from it. */
  onMap?: (m: MlMap | null) => void;
  /** The map could not be made: the card gives its turn to draw to the next (`mapCardSlots`). */
  onCannotDraw?: () => void;
  /** A Place's card or a Cluster's list opened (true) or closed (false) on the map: the card keeps its buttons off it. */
  onLayer?: (open: boolean) => void;
}

const NO_DOC_TAGS: DocTag[] = [];
const NO_TAGS: string[] = [];
const NO_JOURNEYS: Journey[] = [];
const NO_ROWS: DatedProperty[] = [];
const NO_LINKS: EventLink[] = [];
const NO_TIES: PlaceTie[] = [];
/** The Period pass a card skips: nothing in it. */
const NO_PERIOD_PASS = mapInPeriod({ places: [], journeys: [], events: [], rows: [], eventLinks: [], period: null });

/** What a card draws before its match is read: nothing. */
const NOTHING_DRAWN: DashboardMapMatch = { places: [], journeys: [], regions: [], events: [], placeless: [] };

/**
 * The Map, drawn from the filters handed to it: the main view's, from the
 * store, or a Map card's (`card`). One piece of code for both. A card draws
 * only what its match holds, in the main Map's map type and pin colours,
 * with the map filling its box: no header, filter row, panel, following,
 * Border drawing or New Place here, and it never keeps its view as the main
 * Map's. It reads none of the Vault itself (the Dashboard hands it
 * `card.data`), and skips what only the main Map shows: its Period pass
 * (unless a Place's card is open in the card's Period), the filter row's
 * chips and Journeys, the search, the legend and following. `isCard` says
 * so wherever the two differ, and `drawnSet` below is what is drawn.
 */
export function MapView({ card: cardMode }: { card?: MapCardMode } = {}) {
  const isCard = !!cardMode;
  const cardFilters = cardMode?.filters;
  const cardView = cardMode?.view ?? null;
  const cardMatch = cardMode?.match ?? null;
  const s = useStore();
  const t = useT();
  const lang = useLang();
  // Follows `lang`: an effect that formats with it lists `lang` among its dependencies.
  const fmt = useFormat();
  const kindName = useKindName();
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  // Places' pins, then Event marks and route arrows above them: page
  // elements, not drawn into the map (#418).
  const pins = useRef<MarkerLayer | null>(null);
  const marksLayer = useRef<MarkerLayer | null>(null);
  // The open card's other possible sites (#417), under the pins: never Places.
  const sitesLayer = useRef<MarkerLayer | null>(null);
  // The names of regions that have a Border and no pin, under the pins.
  const regionNames = useRef<MarkerLayer | null>(null);
  // Borders, routes and the Border being drawn, under the pins (mapOverlay).
  const overlay = useRef<ShapeOverlay | null>(null);
  // Set once the map exists, for children that draw on it.
  const [ready, setReady] = useState(false);
  // No WebGL2: the map cannot be drawn (#424 lists the Places instead).
  const [cannotDraw, setCannotDraw] = useState(false);
  const atlas = useRef<AtlasMap | null>(null);
  // MapLibre's names for the map and its controls, and the data sources
  // credited on it, in the app's language when the map is made.
  const words = useRef<MapWords>(mapWords(t, lang));
  // Opening a Place must not re-run the marker effect: the store object changes
  // on every update, and a re-run would refit the view under the reader.
  const openDoc = useRef(s.openDoc);
  openDoc.current = s.openDoc;
  // While a Border is being drawn, a click on a pin must not leave the Map.
  const drawingRef = useRef(false);
  // A card never draws a Border: that is the main Map's.
  const borderDraw = isCard ? null : s.borderDraw;
  drawingRef.current = !!borderDraw;
  // Markers and routes carry resolved colours: redraw when the Skin changes
  // (the measure's line too).
  const [skinTick, setSkinTick] = useState(0);
  useEffect(() => {
    const on = () => {
      atlas.current?.restyle();
      setSkinTick((n) => n + 1);
    };
    window.addEventListener("skin:applied", on);
    return () => window.removeEventListener("skin:applied", on);
  }, []);

  // Measuring from a Place (spec #562): the next pin or point chosen ends the line.
  const measure = useMapMeasure({ overlay, ready, unit: s.distanceUnit, skinTick });
  const measureNow = useRef(measure);
  measureNow.current = measure;
  // The Map's own filters and the Period (`filterKey`) the view last moved for:
  // it opens on the view kept for the Vault (or the first view), and moves only
  // when they change.
  const fittedFor = useRef<string | null>(null);
  // A Map card has made its first fit, on what it shows, or opened on its set view.
  const cardFitted = useRef(false);
  const cardModeNow = useRef(cardMode);
  cardModeNow.current = cardMode;
  // The Vault the Map was opened in: its view is kept under that Vault's root.
  const vaultRoot = useRef(s.info?.root ?? null);
  // A Place's card (PLAN §48, CONTEXT.md: Map): a click on its pin or its
  // region's name opens it, with or without a Period; a double-click, or its
  // Open Hub, opens the Hub. `focus` when it was opened from the keyboard;
  // `event` when an Event's mark opened it (#438): that Event is highlighted.
  // `reveal` when Show on map (#441) or the search (spec #534) opened it: its
  // Place is drawn while the card is open, even where a filter or the Period
  // would hide it. The filters stay as they are.
  const [cardOf, setCardOf] = useState<{ id: string; focus: boolean; event?: string; reveal?: boolean } | null>(null);
  const revealed = cardOf?.reveal ? cardOf.id : null;
  // The Map's box, the card included: where the focus is looked for.
  const pane = useRef<HTMLDivElement>(null);
  // The whole view, header and filter row included: where the row looks for what takes the focus.
  const view = useRef<HTMLDivElement>(null);
  const openCard = useRef<(id: string, by: "pointer" | "keyboard", event?: string) => void>(() => {});
  openCard.current = (id, by, event) => {
    if (drawingRef.current) return;
    // Measuring: a pin, a region's name or an Event's mark ends the line at its Place.
    // One chosen from a Cluster's list closes the list, the focus back on its Cluster.
    if (measure.from) {
      const at = pointOf(id);
      if (at) measure.pick({ at, id, title: s.docsById.get(id)?.title ?? shown.find((x) => x.id === id)?.title ?? id });
      if (listOf) closeList();
      return;
    }
    setListOf(null);
    // Its card already open: Enter or Space takes the focus to it, a click keeps it;
    // another of its Events' marks moves the highlight there.
    if (cardOf?.id === id) {
      if (event && event !== cardOf.event) setCardOf({ ...cardOf, event });
      if (by === "keyboard") pane.current?.querySelector<HTMLElement>("[data-testid=map-pin-card]")?.focus();
      return;
    }
    setCardOf({ id, focus: by === "keyboard", event });
  };
  // A Cluster's list (PLAN §48), by a Place in it, the lead clicked: its key
  // would change as the card's Place rejoins it, closing the card that
  // opening the list closes. Opened where no zoom up to the closest parts its
  // pins, or, with `events`, by its one Event mark in a Period. `focus` when
  // opened from the keyboard.
  const [listOf, setListOf] = useState<{ id: string; focus: boolean; events?: boolean } | null>(null);
  // The zoom the Map rests at: Clusters are laid out for it (`clustersAt`).
  const [zoom, setZoom] = useState(0);
  const openPage = useRef<(id: string) => void>(() => {});
  openPage.current = (id) => {
    if (drawingRef.current) return;
    setCardOf(null);
    openDoc.current(id);
  };
  // The Map is narrow (a phone, a narrow Pane): the card is a sheet. Null
  // until the Map is measured, so the panel does not open on a phone first.
  const [narrow, setNarrow] = useState<boolean | null>(null);
  const placesById = useRef(new Map<string, DocSummary>());
  // The Places of a page (Show Places on map, #563): the Pane's view carries
  // them until ✕. The Map fits them, dims the others and shows them whatever
  // the filters say; the view it left is kept, not the one it went to.
  const of = !isCard && s.view.kind === "map" ? s.view.places : undefined;
  const ofIds = useMemo(() => new Set(of?.ids ?? []), [of]);
  const holding = useRef(false);
  holding.current = !!of;

  // Three reads, three answers about what is stale. A Place's own page moves
  // the markers; a Journey's moves the routes; but the Book a Place is
  // mentioned in is counted from every document in the vault, so the facts
  // behind the filters move whenever anything is written.
  // A card reads none of it: the Dashboard has (`cardMode.data`).
  const cardData = cardMode?.data;
  const { data: ownPlaces } = useQuery<DocSummary[]>({
    key: [],
    deps: { types: ["place"] },
    enabled: !isCard,
    fetch: () => api.places(),
  });
  const { data: ownFacts } = useQuery<PlaceFact[]>({
    key: [],
    deps: { any: true },
    enabled: !isCard,
    fetch: () => api.placeFacts(),
  });
  const { data: ownJourneys } = useQuery<Journey[]>({
    key: [],
    deps: { types: ["journey"] },
    enabled: !isCard,
    fetch: () => api.journeys(),
  });
  const placesData = cardData ? cardData.places : ownPlaces;
  const factsData = cardData ? cardData.facts : ownFacts;
  const journeysData = cardData ? cardData.journeys : ownJourneys;
  // The Period (CONTEXT.md) needs every Date, which Place each Event names,
  // and who is in which Place, so it can keep what overlaps it, mark Events at
  // their Place, and say who is there; with every document's Tags, dated or
  // not, the shared Tags offer those of what is tied to a Place.
  const { data: ownDated } = useQuery<{
    rows: DatedProperty[];
    links: EventLink[];
    ties: PlaceTie[];
    members: RegionMember[];
    docTags: DocTag[];
  }>({
    key: [],
    deps: { any: true },
    enabled: !isCard,
    fetch: async () => {
      // `members`: the Places inside each region's Border, so a chosen region
      // takes them in (ADR 0023).
      const [rows, links, ties, members, docTags] = await Promise.all([
        api.timeline(),
        api.eventLinks(),
        api.placeTies(),
        api.regions(),
        api.docTags(),
      ]);
      // The Timeline's rows, so the Period slider spans the same years.
      return { rows: timelineRows(rows), links, ties, members, docTags };
    },
  });
  // A card's, as the main Map keeps them; the shared Tags' choices are the main Map's alone.
  const cardDated = cardData?.dated;
  const datedData = useMemo(
    () => (isCard ? (cardDated ? { ...cardDated, rows: timelineRows(cardDated.rows), docTags: NO_DOC_TAGS } : null) : ownDated),
    [isCard, cardDated, ownDated],
  );
  // Places the gazetteer could give a kind (PLAN §27.13), for the main Map's legend's offer.
  const { data: fillableData } = useQuery<KindSuggestion[]>({
    key: [],
    deps: { types: ["place"] },
    enabled: !isCard,
    fetch: () => api.kindSuggestions(),
  });
  const fillKinds = useFillKinds();
  const ownBorders = useBorders({ enabled: !isCard });
  const borders = cardData ? cardData.borders : ownBorders.borders;
  const bordersSettled = cardData ? cardData.bordersIn : ownBorders.settled;
  const places = useMemo(() => placesData ?? [], [placesData]);
  placesById.current = new Map(places.map((p) => [p.id, p]));
  const rawFacts = useMemo(() => factsData ?? [], [factsData]);
  // Each Place's row, by id: how sure its main site is, for its pin and card.
  const factById = useMemo(() => new Map(rawFacts.map((f) => [f.doc, f])), [rawFacts]);
  const journeys = useMemo(() => journeysData ?? [], [journeysData]);

  // The engine returns one row per Place; the filters want lookups by id.
  const facts: PlaceFacts = useMemo(() => {
    const f: PlaceFacts = {
      tags: new Map(),
      books: new Map(),
      mentions: new Map(),
    };
    for (const r of rawFacts) {
      f.tags.set(r.doc, r.tags);
      f.books.set(r.doc, r.books);
      f.mentions.set(r.doc, r.mentions);
    }
    return f;
  }, [rawFacts]);

  // The kinds this Vault knows, and each Place's kind as the Map draws it.
  const catalogue = useMemo(() => kindCatalogue(s.placeKinds), [s.placeKinds]);
  const kindById = useMemo(() => {
    const m = new Map<string, KindDef | null>();
    for (const r of rawFacts) m.set(r.doc, kindOf(r.kind, catalogue));
    return m;
  }, [rawFacts, catalogue]);

  // The filters handed to the Map: a card's own, with the main Map's pin
  // colours (Colour by is not a filter), or the main view's. A card's Places,
  // Journeys, regions and Event marks are its match's (`drawnSet`); these
  // only say what its pins' colours and its Places' cards follow.
  const mainFilters = s.mapFilters;
  const mainPeriod = s.periodFilter;
  const mf: MapFilters = useMemo(
    () =>
      cardFilters
        ? { ...NO_MAP_FILTERS, colorBy: mainFilters.colorBy, colored: mainFilters.colored }
        : mainFilters,
    [cardFilters, mainFilters],
  );
  const pf: PeriodFilter = useMemo(
    () => (cardFilters ? { period: cardFilters.period, tags: cardFilters.tags, places: cardFilters.places } : mainPeriod),
    [cardFilters, mainPeriod],
  );
  // A card's Places, Journeys, regions and Event marks are its match's: it
  // needs the Period pass only for what a Place's card lists in its Period.
  const periodPass = !isCard || (!!ordered(pf.period) && !!cardOf);
  // The shared Tags, asked for by Tag: a Place carries one, or someone tied
  // to it does (lib/period).
  const tagsByDoc = useTagsByDoc(periodPass ? pf.tags : NO_TAGS);
  // The Period the Timeline shares: Places and Journeys that overlap it, and
  // the Events in it, marked at their Place (lib/mapPeriod).
  const rows = datedData?.rows;
  // Regions with a Border and no pin: the Period alone decides their Border.
  const unpinnedRegions = useMemo(() => {
    const located = new Set(places.map((p) => p.id));
    return borders
      .filter((b) => !located.has(b.doc))
      .map((b) => s.docsById.get(b.doc))
      .filter((d): d is DocSummary => !!d);
  }, [borders, places, s.docsById]);
  const inPeriod = useMemo(
    () =>
      !periodPass
        ? NO_PERIOD_PASS
        : mapInPeriod({
            places,
            regions: unpinnedRegions,
            journeys,
            events: s.docs.filter((d) => d.type === "event"),
            characters: s.docs.filter((d) => d.type === "character"),
            rows: rows ?? [],
            eventLinks: datedData?.links ?? [],
            placeTies: datedData?.ties ?? [],
            regionMembers: datedData?.members ?? [],
            period: pf.period,
            tags: pf.tags,
            chosenPlaces: pf.places,
            tagsByDoc,
          }),
    [periodPass, places, unpinnedRegions, journeys, s.docs, rows, datedData, pf, tagsByDoc],
  );
  // The slider's track: every year the Vault's Dates name, as the Timeline's,
  // a range's last year too (ADR 0036).
  const extent = useMemo(
    () =>
      isCard
        ? null
        : sliderExtent((rows ?? []).filter((r) => r.date).flatMap((r) => [yearOf(r.date!), lastYearOf(r.date!)])),
    [isCard, rows],
  );
  // What is drawn: a card's match, or what the main Map's filters and the
  // Period keep (its Journeys below, with the one followed).
  const drawnSet = useMemo(
    (): Omit<DashboardMapMatch, "journeys" | "placeless"> =>
      isCard
        ? (cardMatch ?? NOTHING_DRAWN)
        : { places: filterPlaces(inPeriod.places, mf, facts), regions: inPeriod.regions, events: inPeriod.events },
    [isCard, cardMatch, inPeriod, mf, facts],
  );
  const filteredPlaces = drawnSet.places;
  // What the Map's own filters and the Period keep, as one value: the view may
  // move when it changes (`viewAfterFilter`), never while the slider is held.
  // Everything a card's pins and Borders are drawn from is read.
  const cardDataIn = isCard && !!cardMatch && !!(placesData && factsData && journeysData && datedData) && bordersSettled;
  const filterKey = cardFilters ? JSON.stringify(cardFilters) : filterKeyOf(mf, pf);
  const [sliding, setSliding] = useState(false);

  // ---- Following a Journey (spec #544) ----------------------------------
  // A card follows nothing: it hands none of what following is worked out from.
  const follow = useMapFollow({
    journeys: isCard ? NO_JOURNEYS : journeys,
    journeysLoaded: !!journeysData,
    rows: isCard ? NO_ROWS : (rows ?? NO_ROWS),
    links: isCard ? NO_LINKS : (datedData?.links ?? NO_LINKS),
    ties: isCard ? NO_TIES : (datedData?.ties ?? NO_TIES),
    map,
    host,
    view,
    narrow,
    narrowBelow: NARROW,
    fittedFor,
    fit: (box, how) => map.current?.fitBounds(lngLatBounds(box), { maxZoom: FIT_MAX_ZOOM, ...how }),
    onStart: () => {
      setCardOf(null);
      setListOf(null);
    },
    off: isCard,
  });
  const { followed, character: followedCharacter, characterPlaces, currentPlace } = follow;

  // The Journeys being drawn: those switched on that the Period keeps, plus
  // the one followed, whatever the Period says.
  const drawn = useMemo(() => {
    // A card's Journeys are drawn whatever its Period says: it chose them.
    if (isCard) return cardMatch?.journeys ?? [];
    const on = inPeriod.journeys.filter((j) => mf.journeys.includes(j.doc.id));
    if (followed && !on.some((j) => j.doc.id === followed.doc.id)) on.push(followed);
    return on;
  }, [isCard, cardMatch, inPeriod.journeys, mf.journeys, followed]);
  // A Journey's colour, by its place among every Journey, so the list's row
  // and its route agree and switching others on or off never changes it.
  const routeColor = useCallback(
    (id: string) => routeToken(Math.max(0, journeys.findIndex((x) => x.doc.id === id))),
    [journeys],
  );
  const routes = useMemo(
    () =>
      drawn.map((j) => ({
        id: j.doc.id,
        title: j.doc.title,
        color: routeColor(j.doc.id),
        points: routePoints(j.stops),
      })),
    [drawn, routeColor],
  );

  // A Journey that is on shows every Stop it can draw, whatever the other
  // filters say (PLAN §19.7): the filters ask "which Places am I browsing?",
  // a Journey switched on asks "draw me this". So do the Places of a
  // Character followed (spec #545), with no line between them.
  const byFilters = useMemo(() => {
    const byId = new Map(filteredPlaces.map((p) => [p.id, p]));
    const forced = [...routes.flatMap((r) => r.points.map((pt) => pt.id)), ...characterPlaces];
    for (const id of forced) {
      if (byId.has(id)) continue;
      const p = places.find((x) => x.id === id);
      if (p) byId.set(p.id, p);
    }
    return [...byId.values()];
  }, [filteredPlaces, routes, characterPlaces, places]);
  // The Place just made with New Place here (#567): drawn, as its maker expects
  // to see it, whatever the filters say, until they change.
  const [madeHere, setMadeHere] = useState<string | null>(null);
  useEffect(() => setMadeHere(null), [filterKey]);
  // What is drawn: that, the Place Show on map or the search went to while its
  // card is open, the Place just made here, and the Places of the page the Map
  // shows (#563), which the filters do not hide.
  const shown = useMemo(() => {
    const extra = new Set(ofIds);
    if (revealed) extra.add(revealed);
    if (madeHere) extra.add(madeHere);
    for (const p of byFilters) extra.delete(p.id);
    if (extra.size === 0) return byFilters;
    return [...byFilters, ...places.filter((x) => extra.has(x.id))];
  }, [byFilters, revealed, madeHere, ofIds, places]);
  // What a change of filter may move the view to: the pins its filters show, a
  // drawn route's Stops among them (not a Place Show on map or the search went to).
  const matches = useMemo(() => positionsOf(byFilters), [byFilters]);
  const matchesNow = useRef(matches);
  matchesNow.current = matches;

  // Stops belong to a route, so they wear its colour rather than the Place one.
  const routeColorOf = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of routes) for (const pt of r.points) m.set(pt.id, r.color);
    return m;
  }, [routes]);
  const numbersOf = useMemo(() => {
    const m = new Map<string, number[]>();
    for (const r of routes)
      for (const pt of r.points)
        m.set(pt.id, [...(m.get(pt.id) ?? []), pt.n]);
    return m;
  }, [routes]);

  // The filter row's and the panel's chips, and the Journeys list: the main Map's alone.
  const tagChips = useMemo(() => (isCard ? [] : placeTags(places, facts)), [isCard, places, facts]);
  const tagChoices = useMemo(
    () => (isCard ? [] : mapTagChoices(facts.tags, datedData?.docTags ?? [], datedData?.ties ?? [], datedData?.links ?? [])),
    [isCard, facts, datedData],
  );
  const bookChips = useMemo(() => (isCard ? [] : placeBooks(places, facts)), [isCard, places, facts]);
  // The Journeys list: those in the Period, each with its Dates and the
  // colour its route is drawn in (the same index `routes` uses).
  const journeyRows = useMemo(
    () =>
      isCard
        ? []
        : inPeriod.journeys.map((j) => ({
            id: j.doc.id,
            title: j.doc.title,
            dates: journeyDates(j.doc.id, rows ?? []),
            token: routeColor(j.doc.id),
          })),
    [isCard, inPeriod.journeys, routeColor, rows],
  );
  const filtered = isFiltered(pf, activeCount(mf));
  const clearFilters = useClearMapFilters();
  // Clear filters in the empty Map goes with the message: the row's first
  // button (Filter on a phone) takes the focus.
  const rowFocus = useRowFocus(view);
  const clearFromEmpty = () => {
    rowFocus.later(byTestid(narrow ? "map-filter" : "period"));
    clearFilters();
  };

  // Event marks at the Places on screen, numbered per Place so they stack.
  const marks = useMemo(() => {
    const on = new Set(shown.map((p) => p.id));
    return drawnSet.events.filter((m: EventMark) => on.has(m.place));
  }, [drawnSet.events, shown]);

  // What the legend explains: the kinds on screen, what colour means now, and
  // the routes drawn (PLAN §27.14).
  const bookName = (n: number) => s.books.find((b) => b.number === n)?.name ?? String(n);
  const legend = useMemo(() => {
    // The panel that holds it is the main Map's.
    if (isCard) return { kinds: [], plain: false, other: false };
    const onScreen = shown.filter((p) => p.lat != null && p.lon != null);
    const { kinds, plain } = legendKinds(
      onScreen.map((p) => kindById.get(p.id) ?? null),
      catalogue,
    );
    const comparing = (mf.colorBy === "tag" || mf.colorBy === "book") && mf.colored.length > 0;
    const other =
      comparing &&
      onScreen.some(
        (p) => !routeColorOf.has(p.id) && pinPaint(p.id, null, mf.colorBy, mf.colored, facts).muted,
      );
    return { kinds, plain, other };
  }, [isCard, shown, kindById, catalogue, mf.colorBy, mf.colored, routeColorOf, facts]);

  // The map type: the map is made in it, and redrawn at once when it changes.
  const mapTypeNow = useRef(s.mapType);
  mapTypeNow.current = s.mapType;
  useEffect(() => {
    if (ready) atlas.current?.setType(s.mapType);
  }, [ready, s.mapType]);

  useEffect(() => {
    const el = host.current;
    if (!el || map.current) return;
    let made: AtlasMap;
    try {
      // MapLibre would fall back to WebGL1, which the Map is not built or
      // tested on: without WebGL2 it lists the Places instead (#424).
      if (!canDrawMap()) throw new Error("no WebGL2");
      // The view left in this Vault, or Israel and the Jordan valley the first time.
      // A card opens on what it shows (the first fit), never on the main Map's view.
      const root = (vaultRoot.current = isCard ? null : (s.info?.root ?? null));
      // A card's set view stands in for the fit (`cardFitted`).
      const kept = isCard ? (cardModeNow.current?.view ?? null) : root ? readMapView(root) : null;
      cardFitted.current = !!(isCard && kept);
      const view = kept
        ? { center: [kept.center[1], kept.center[0]] as [number, number], zoom: kept.zoom }
        : { bounds: lngLatBounds(FIRST_VIEW) };
      made = createMap(el, { ...view, words: words.current, type: mapTypeNow.current });
    } catch (e) {
      // No WebGL2 here: say so on the page rather than leave it blank (#424).
      console.warn("The Map cannot be drawn:", e);
      setCannotDraw(true);
      cardModeNow.current?.onCannotDraw?.();
      return;
    }
    const m = made.map;
    map.current = m;
    atlas.current = made;
    overlay.current = new ShapeOverlay(m);
    regionNames.current = new MarkerLayer(m);
    sitesLayer.current = new MarkerLayer(m);
    pins.current = new MarkerLayer(m);
    marksLayer.current = new MarkerLayer(m);
    // The current view, for tests: what the map shows is not in the page,
    // these are. `data-moving` is set while the view changes, a fit included.
    const mark = () => {
      const v = viewMarkOf(m);
      el.dataset.zoom = v.zoom;
      el.dataset.center = v.center;
    };
    m.on("movestart", () => {
      el.dataset.moving = "true";
    });
    // The view left last is the one kept, for this Pane's next visit and the others'.
    // Not while it shows the Places of a page: leaving puts back the view from before (#563).
    const keep = () => {
      const root = vaultRoot.current;
      if (!root || holding.current) return;
      const c = m.getCenter();
      keepMapView(root, { center: [c.lat, c.lng], zoom: m.getZoom() });
    };
    m.on("moveend", () => {
      mark();
      delete el.dataset.moving;
      keep();
    });
    // Pins group and part as the zoom comes to rest.
    m.on("zoomend", () => setZoom(m.getZoom()));
    // A click on empty land closes the card, but not the click on a pin or
    // a Border that opened it.
    m.on("click", (e) => {
      // Measuring: a click on the land, or in a Border, ends the line there.
      const ms = measureNow.current;
      if (ms.from && !drawingRef.current) {
        if (onMarker(e)) return;
        ms.pick({ at: [e.lngLat.lat, e.lngLat.lng], id: null, title: null });
        // A Border cannot take the focus: the Map does, so Escape is still heard.
        m.getCanvas().focus({ preventScroll: true });
        return;
      }
      const target = e.originalEvent?.target;
      if (onMarker(e) || (target instanceof Element && target.closest(".map-overlay .is-interactive"))) return;
      setCardOf(null);
      setListOf(null);
    });
    m.once("load", () => (el.dataset.ready = "true"));
    mark();
    // MapLibre skips its own observer's first report, so a box that changed
    // before it (the filter row or its slider arriving above the map) would leave the map
    // drawn for the old size, off centre and with pins off their places.
    // The Tutorial panel docking beside the Map changes it too.
    setNarrow(el.clientWidth < NARROW);
    const ro = new ResizeObserver(() => {
      setNarrow(el.clientWidth < NARROW);
      const c = m.getCanvas();
      if (c.clientWidth !== el.clientWidth || c.clientHeight !== el.clientHeight) m.resize();
    });
    ro.observe(el);
    // Names are measured: measure again when the web font arrives.
    document.fonts?.ready.then(() => pins.current?.relabel()).catch(() => {});
    setZoom(m.getZoom());
    setReady(true);
    cardModeNow.current?.onMap?.(m);
    return () => {
      cardModeNow.current?.onMap?.(null);
      keep();
      ro.disconnect();
      pins.current?.destroy();
      marksLayer.current?.destroy();
      sitesLayer.current?.destroy();
      regionNames.current?.destroy();
      overlay.current?.destroy();
      pins.current = marksLayer.current = sitesLayer.current = regionNames.current = overlay.current = null;
      // Frees its WebGL context too: a browser keeps only a few alive, and
      // a Map left open in two Panes or reopened must never come up blank.
      m.remove();
      map.current = null;
      atlas.current = null;
      fittedFor.current = null;
      cardFitted.current = false;
      delete el.dataset.ready;
      delete el.dataset.cardDrawn;
      setReady(false);
    };
  }, []);

  // Without WebGL2 there is no map to draw a Border on: a request for one
  // (Draw Border, a Hub's Edit Border) is dropped rather than kept for later.
  const setBorderDraw = s.setBorderDraw;
  useEffect(() => {
    if (cannotDraw && borderDraw) setBorderDraw(null);
  }, [cannotDraw, borderDraw, setBorderDraw]);

  // ---- Clusters (PLAN §48) --------------------------------------------------
  // Pins that would overlap at the zoom the Map rests at are drawn as one. A
  // drawn Journey's Stop, a followed Character's Place, the Place whose card
  // is open and a region's name (which hides on collision instead) never join one.
  const cardId = cardOf?.id ?? null;
  const lifePlaces = useMemo(() => new Set(characterPlaces), [characterPlaces]);
  const clusterPins = useMemo(
    (): ClusterPin[] =>
      shown.flatMap((p) =>
        p.lat == null || p.lon == null
          ? []
          : [
              {
                id: p.id,
                title: p.title,
                at: [p.lat, p.lon] as LatLon,
                weight: facts.mentions.get(p.id) ?? 0,
                // A Place of the page the Map shows stands on its own, never inside a dimmed Cluster.
                apart:
                  numbersOf.has(p.id) ||
                  lifePlaces.has(p.id) ||
                  p.id === cardId ||
                  ofIds.has(p.id) ||
                  !hasPin(kindById.get(p.id) ?? null),
              },
            ],
      ),
    [shown, facts, numbersOf, lifePlaces, cardId, kindById, ofIds],
  );
  // The same grouping as before keeps its value, so a zoom that changes none
  // redraws nothing.
  const lastGroups = useRef<Cluster[]>([]);
  const groups = useMemo(() => {
    const next = clustersAt(clusterPins, zoom);
    const last = lastGroups.current;
    const same =
      next.length === last.length &&
      next.every((g, i) => g.key === last[i].key && g.members.length === last[i].members.length && g.members.every((m, j) => m === last[i].members[j]));
    if (same) return last;
    lastGroups.current = next;
    return next;
  }, [clusterPins, zoom]);
  // A dashed pin is drawn: a Place alone, with a pin, whose main site is
  // uncertain. The legend explains it only then; a Cluster's pin is never dashed.
  const dashedDrawn = useMemo(
    () =>
      groups.some((g) => {
        const id = g.members[0].id;
        return (
          g.members.length === 1 &&
          (hasPin(kindById.get(id) ?? null) || numbersOf.has(id)) &&
          pinOutline(factById.get(id)?.site_certainty) === "dashed"
        );
      }),
    [groups, kindById, numbersOf, factById],
  );

  /**
   * A Cluster clicked or entered: zoom until its pins that can part stand
   * apart, on all of them; when no zoom up to the closest splits it, or the
   * Map is there already, list them (`clusterZoom`).
   */
  const openCluster = useRef<(g: Cluster, by: "pointer" | "keyboard") => void>(() => {});
  openCluster.current = (g, by) => {
    const m = map.current;
    if (!m || drawingRef.current) return;
    const z = clusterZoom(g.members, zoom, MAX_ZOOM);
    const box = extentOf(g.members.map((x) => x.at));
    if (z != null && box) {
      setListOf(null);
      m.fitBounds(lngLatBounds(box), { maxZoom: z, padding: 48, duration: 400 });
      return;
    }
    setCardOf(null);
    setListOf({ id: g.members[0].id, focus: by === "keyboard" });
  };
  /** A Cluster's Event mark clicked or entered: list the Events of its Places. */
  const openClusterEvents = useRef<(g: Cluster, by: "pointer" | "keyboard") => void>(() => {});
  openClusterEvents.current = (g, by) => {
    if (drawingRef.current) return;
    setCardOf(null);
    setListOf({ id: g.members[0].id, focus: by === "keyboard", events: true });
  };

  useEffect(() => {
    const m = map.current;
    const g = pins.current;
    const ov = overlay.current;
    const ms = marksLayer.current;
    if (!ready || !m || !g || !ov || !ms) return;
    const placeColor = cssVar("--c-place", "#c04f6b");

    const halo = cssVar("--c-atlas-land", cssVar("--background", "#ffffff"));

    // Move first, so the pins are culled against the view they are seen in.
    // The Map opens where it was left; a change of filter moves it only when
    // none of what they keep is on screen, and the slider's drag counts as one
    // change, once it is let go.
    // A card opens with everything it shows in view, once what it shows is
    // read, unless it opened on its set view; `data-card-drawn` then says its
    // pins stand for what it shows, for its still picture.
    if (isCard && cardDataIn && !cardFitted.current) {
      cardFitted.current = true;
      const box = viewOf(matches);
      if (box) m.fitBounds(lngLatBounds(box), { maxZoom: FIT_MAX_ZOOM, duration: 0 });
    }
    if (isCard && cardDataIn && host.current) host.current.dataset.cardDrawn = "true";
    if (fittedFor.current === null) fittedFor.current = filterKey;
    else if (!sliding && fittedFor.current !== filterKey) {
      fittedFor.current = filterKey;
      const box = viewAfterFilter(matches, viewportOf(m));
      if (box) m.fitBounds(lngLatBounds(box), { maxZoom: FIT_MAX_ZOOM, duration: 400 });
    }

    // Routes under the pins, so markers sit on top of their own lines.
    const lines: OverlayShape[] = [];
    const arrows: MarkerSpec[] = [];
    for (const r of routes) {
      const color = cssVar(r.color, placeColor);
      for (let i = 0; i + 1 < r.points.length; i++) {
        const leg = bezierLeg(r.points[i].at, r.points[i + 1].at);
        // A halo in the land colour, so the route reads on shaded relief.
        lines.push({
          rings: [leg],
          closed: false,
          attrs: { class: "map-route-halo", stroke: halo, "stroke-width": 6, "stroke-opacity": 0.7, fill: "none" },
        });
        lines.push({
          rings: [leg],
          closed: false,
          title: r.title,
          attrs: { class: "map-route", "data-id": r.id, stroke: color, "stroke-width": 2.5, "stroke-opacity": 0.9, fill: "none" },
        });
        // An arrowhead near the end of the leg, for direction at a glance.
        const arrow = legArrow(leg);
        if (arrow) {
          arrows.push({
            key: `${r.id}:${i}`,
            at: arrow.at,
            className: "map-arrow",
            html: `<span data-testid="map-arrow" style="--a:${arrow.angle.toFixed(1)}deg;--c:${esc(color)}"></span>`,
          });
        }
      }
    }
    ov.set("routes", lines);

    const byId = new Map(shown.map((p) => [p.id, p]));
    const paintOf = (id: string): PinPaint => {
      const route = routeColorOf.get(id);
      // A Stop on a drawn Journey wears the route's colour under every rule
      // (§27.7): the route is the most specific thing the reader asked for.
      return route ? { tokens: [route], more: false, muted: false } : pinPaint(id, kindById.get(id) ?? null, mf.colorBy, mf.colored, facts);
    };
    // Showing the Places of a page (#563), every other pin, and a Cluster holding none of them, is dimmed.
    const dimmed = (ids: string[]) => ofIds.size > 0 && !ids.some((id) => ofIds.has(id));
    const placed: MarkerSpec[] = [];
    // The Places drawn alone: only their Events have marks of their own.
    const alone = new Map<string, LatLon>();
    for (const grp of groups) {
      const lead = grp.members[0];
      const p = byId.get(lead.id);
      if (!p) continue;
      const kind = kindById.get(p.id) ?? null;
      const weight = lead.weight;
      if (grp.members.length > 1) {
        // The colours of its Places, up to three then "+"; muted ones add none.
        const paint = clusterPaint(grp.members.map((x) => paintOf(x.id)));
        const colors = paint.tokens.map((tk) => cssVar(tk, placeColor));
        const name = clusterName(t, fmt.number, grp);
        const ids = grp.members.map((x) => x.id);
        placed.push({
          key: grp.key,
          at: grp.at,
          className: "map-place-icon",
          html: placeHtml({ id: p.id, title: p.title, kind, colors, paint, stops: undefined, stopColor: undefined, cluster: { ids, name }, dimmed: dimmed(ids) }),
          title: t.map_cluster_label(name, grp.members.map((x) => x.title).join(", ")),
          onOpen: (by) => openCluster.current(grp, by),
          z: paint.muted || dimmed(ids) ? 0 : 1000 + Math.min(weight, 1000),
          label: { id: grp.key, title: name, weight, pin: true },
          holds: ids,
        });
        continue;
      }
      alone.set(p.id, grp.at);
      const route = routeColorOf.get(p.id);
      const paint = paintOf(p.id);
      const colors = paint.tokens.map((tk) => cssVar(tk, placeColor));
      // Numbered when a route passes through: the number is the Stop's position
      // in the whole route, and a Place visited twice carries both (§19.10).
      const stops = numbersOf.get(p.id);
      placed.push({
        key: p.id,
        at: grp.at,
        className: "map-place-icon",
        html: placeHtml({
          id: p.id,
          title: p.title,
          kind,
          colors,
          paint,
          stops,
          stopColor: route ? cssVar(route, placeColor) : undefined,
          current: p.id === currentPlace,
          outline: pinOutline(factById.get(p.id)?.site_certainty),
          dimmed: dimmed([p.id]),
        }),
        title: p.title,
        onOpen: (by) => openCard.current(p.id, by),
        onDouble: () => openPage.current(p.id),
        // Stops on top, muted pins underneath, and otherwise the more a Place
        // is mentioned the higher it sits, so Jerusalem covers a neighbour
        // a Stop or its card keeps out of a Cluster.
        z: paint.muted || dimmed([p.id]) ? 0 : stops ? 3000 : 1000 + Math.min(weight, 1000),
        label: { id: p.id, title: p.title, weight, pinned: !!stops, pin: hasPin(kind) || !!stops },
      });
    }
    g.set(placed);

    // Events in the Period, as diamonds stacked beside their Place's pin. A
    // Cluster has one mark for all its Places' Events, which lists them.
    const stacked = new Map<string, number>();
    const seen = new Map<string, number>();
    // Its key stays as Clusters form and part, so the focus on it does too (`heirOf`).
    const keyOf = new Map<EventMark, string>();
    for (const mk of marks) {
      const key = `${mk.event.id}@${mk.place}`;
      const twice = seen.get(key) ?? 0;
      seen.set(key, twice + 1);
      keyOf.set(mk, twice ? `${key}:${twice}` : key);
    }
    const events: MarkerSpec[] = [];
    for (const grp of groups) {
      if (grp.members.length < 2) continue;
      const held = clusterEvents(grp.members, marks).filter((mk) => byId.has(mk.place));
      if (held.length === 0) continue;
      events.push({
        key: `events@${grp.key}`,
        at: grp.at,
        className: "map-event-icon",
        html:
          `<span class="map-event map-event--cluster" data-testid="map-cluster-events" data-id="${esc(grp.members[0].id)}" ` +
          `data-ids="${esc(grp.members.map((x) => x.id).join(" "))}" data-count="${held.length}"></span>`,
        vars: { "--i": 0 },
        title: t.map_cluster_events_label(held.length, fmt.number(held.length), clusterName(t, fmt.number, grp)),
        tip: true,
        onOpen: (by) => openClusterEvents.current(grp, by),
        z: 4000,
        // The focus on one of these Events' own marks comes here as its Place joins, and goes back as it parts.
        holds: held.map((mk) => keyOf.get(mk)!),
      });
    }
    for (const mk of marks) {
      const p = byId.get(mk.place);
      const at = alone.get(mk.place);
      if (!p || !at) continue;
      const i = stacked.get(p.id) ?? 0;
      stacked.set(p.id, i + 1);
      events.push({
        key: keyOf.get(mk)!,
        at,
        className: "map-event-icon",
        html: `<span class="map-event" data-testid="map-event" data-id="${esc(mk.event.id)}" data-place="${esc(p.id)}"></span>`,
        vars: { "--i": i },
        title: mk.event.title,
        tip: true,
        // Its Place's card, the Event highlighted (#438); its page on a double-click.
        onOpen: (by) => openCard.current(p.id, by, mk.event.id),
        onDouble: () => openPage.current(mk.event.id),
        z: 4000,
      });
    }
    ms.set([...arrows, ...events]);
  }, [ready, isCard, cardDataIn, shown, groups, marks, matches, filterKey, sliding, routes, routeColorOf, numbersOf, currentPlace, skinTick, kindById, mf.colorBy, mf.colored, facts, factById, ofIds, t, lang]);

  // A view set or dropped in Edit moves a card that is open: there, or onto
  // everything it shows.
  const cardViewKey = cardView ? JSON.stringify(cardView) : "";
  const cardViewShown = useRef(cardViewKey);
  useEffect(() => {
    const m = map.current;
    if (!isCard || !ready || !m || cardViewShown.current === cardViewKey) return;
    cardViewShown.current = cardViewKey;
    const v = cardModeNow.current?.view ?? null;
    if (v) m.jumpTo({ center: [v.center[1], v.center[0]], zoom: v.zoom });
    else {
      const box = viewOf(matchesNow.current);
      if (box) m.fitBounds(lngLatBounds(box), { maxZoom: FIT_MAX_ZOOM, duration: 400 });
    }
  }, [isCard, ready, cardViewKey]);

  // The zoom the pins are grouped for, as `data-zoom` writes it, once they are
  // drawn (the effect above runs first): tests wait for the two to agree.
  useEffect(() => {
    if (ready && host.current) host.current.dataset.clusteredAt = String(Math.round(zoom * 1000) / 1000);
  }, [ready, zoom]);

  // ---- Borders (ADR 0023) ---------------------------------------------------
  // Drawn under the pins, in the region's own colour, for every region the
  // filters show. A region with no coordinates has no pin to be filtered by,
  // so its Border is always drawn, with its name at the middle.
  // The regions a Border may be drawn for: the main Map's alone.
  const regionIds = useRegionIds(!isCard);
  const regions = useMemo(
    () =>
      [...regionIds]
        .map((id) => ({ id, title: s.docsById.get(id)?.title ?? id }))
        .sort((a, b) => a.title.localeCompare(b.title)),
    [regionIds, s.docsById],
  );
  const drawing = borderDraw?.placeId ?? null;
  // The regions drawn without a pin: those the Period keeps (a card's, those
  // its match keeps), and the one Show on map or the search went to.
  // And those of the page the Map shows (#563).
  const unpinnedIn = useMemo(
    () => new Set([...drawnSet.regions.map((r) => r.id), ...(revealed ? [revealed] : []), ...ofIds]),
    [drawnSet.regions, revealed, ofIds],
  );
  // Where the name of each region drawn with a Border and no pin stands: the
  // middle of its Border's extent. Outside the Period its Border goes, and
  // its name with it (CONTEXT.md: Border). `regionMiddles` holds every such
  // region, in the Period or not: the search goes to any of them.
  const regionMiddles = useMemo(() => {
    const located = new Set(places.map((p) => p.id));
    const at = new Map<string, LatLon>();
    for (const b of borders) {
      if (b.status !== "ok" || located.has(b.doc)) continue;
      const box = extentOf(b.polygons.flat().flat());
      if (box) at.set(b.doc, [(box.south + box.north) / 2, (box.west + box.east) / 2]);
    }
    return at;
  }, [borders, places]);
  const regionNamesAt = useMemo(() => {
    const at = new Map<string, LatLon>();
    for (const [id, middle] of regionMiddles) if (id !== drawing && unpinnedIn.has(id)) at.set(id, middle);
    return at;
  }, [regionMiddles, unpinnedIn, drawing]);

  // Show all: every pin drawn, and the Border of every region drawn without one.
  const showAllAt = useMemo(() => {
    const at = positionsOf(shown);
    for (const b of borders) {
      if (b.status !== "ok" || !regionNamesAt.has(b.doc)) continue;
      const box = extentOf(b.polygons.flat().flat());
      if (box) at.push([box.south, box.west], [box.north, box.east]);
    }
    return at;
  }, [shown, borders, regionNamesAt]);
  const showAll = () => {
    const box = viewOf(showAllAt);
    if (box) map.current?.fitBounds(lngLatBounds(box), { maxZoom: FIT_MAX_ZOOM, duration: 400 });
  };

  // The Borders on the Map: those of the regions the filters show, and of the
  // regions drawn without a pin, but never the one being drawn.
  const drawnBorders = useMemo(() => {
    const shownIds = new Set(shown.map((p) => p.id));
    const located = new Set(places.map((p) => p.id));
    return borders.filter((b) => {
      if (b.status !== "ok" || b.doc === drawing) return false;
      if (located.has(b.doc)) return shownIds.has(b.doc);
      // Outside the Period, a region's Border goes with it (CONTEXT.md: Border).
      return unpinnedIn.has(b.doc);
    });
  }, [borders, shown, places, unpinnedIn, drawing]);

  useEffect(() => {
    const ov = overlay.current;
    const m = map.current;
    if (!ready || !ov || !m) return;
    const placeColor = cssVar("--c-place", "#c04f6b");
    const shapes: OverlayShape[] = [];
    const names: MarkerSpec[] = [];
    for (const b of drawnBorders) {
      const kind = kindById.get(b.doc) ?? null;
      const paint = pinPaint(b.doc, kind, mf.colorBy, mf.colored, facts);
      const color = cssVar(paint.tokens[0] ?? "--c-place", placeColor);
      const title = s.docsById.get(b.doc)?.title ?? b.doc;
      // Not among the Places of the page the Map shows (#563): drawn quieter, as a muted one.
      const quiet = paint.muted || (ofIds.size > 0 && !ofIds.has(b.doc));
      const rings = b.polygons.flat();
      // A rough Border has a soft edge rather than a line (PLAN §46): its area
      // is the same path, so what lies inside it does not change.
      const strokes = borderStrokes(b, quiet);
      const line = b.rough ? null : strokes[0];
      shapes.push({
        rings,
        closed: true,
        title,
        // A click on a region's area opens its card, as its pin or name does.
        // Measuring, the click measures to the point inside it instead (the Map's click).
        onClick: () => !measureNow.current.from && openCard.current(b.doc, "pointer"),
        attrs: {
          class: "map-border",
          "data-testid": "map-border",
          "data-id": b.doc,
          "data-color": paint.tokens[0] ?? "",
          ...(line
            ? { stroke: color, "stroke-width": line.width, "stroke-opacity": line.opacity }
            : { stroke: "none", "data-rough": "true" }),
          fill: color,
          "fill-opacity": quiet ? 0.06 : 0.14,
          "fill-rule": "evenodd",
        },
      });
      if (b.rough) {
        for (const edge of strokes)
          shapes.push({
            rings,
            closed: true,
            attrs: {
              class: "map-border-edge",
              "data-testid": "map-border-edge",
              "data-id": b.doc,
              stroke: color,
              "stroke-width": edge.width,
              "stroke-opacity": edge.opacity,
              fill: "none",
            },
          });
      }
      // Its name at the middle of its extent, opening its card as a pin does.
      const at = regionNamesAt.get(b.doc);
      if (at) {
        names.push({
          key: b.doc,
          at,
          className: "map-place-icon map-border-name",
          title,
          html: `<div class="map-place map-place--region no-pin${quiet && !paint.muted ? " is-dimmed" : ""}" data-testid="map-border-label" data-id="${esc(b.doc)}" style="--pin:${esc(color)}"><span class="map-name">${esc(title)}</span></div>`,
          onOpen: (by) => openCard.current(b.doc, by),
          onDouble: () => openPage.current(b.doc),
        });
      }
    }
    ov.set("borders", shapes);
    regionNames.current?.set(names);
  }, [ready, drawnBorders, regionNamesAt, kindById, mf.colorBy, mf.colored, facts, ofIds, skinTick, s.docsById]);

  // ---- The search (spec #534) ----------------------------------------------
  // What it says of each match: on the Map now, or somewhere the filters
  // leave out, or nowhere at all.
  // A card has no search.
  const searchDrawn = useMemo(() => {
    const ids = new Set<string>();
    if (isCard) return ids;
    for (const p of byFilters) ids.add(p.id);
    for (const r of drawnSet.regions) if (regionMiddles.has(r.id)) ids.add(r.id);
    return ids;
  }, [isCard, byFilters, regionMiddles, drawnSet.regions]);
  const bordered = useMemo(() => new Set(isCard ? [] : regionMiddles.keys()), [isCard, regionMiddles]);
  /**
   * Go to a Place the search found and open its card, the focus in it; it
   * shows whatever the filters say. Measuring, the line ends there instead. One with nowhere on the Map opens its Hub.
   */
  const goTo = (id: string) => {
    const p = placesById.current.get(id);
    const at: LatLon | undefined = p && p.lat != null && p.lon != null ? [p.lat, p.lon] : regionMiddles.get(id);
    const m = map.current;
    if (!at || !m || cannotDraw) {
      // Its Hub instead; while a Border is drawn, nothing leaves the Map.
      if (!drawingRef.current) focusHubOnOpen(id);
      return openPage.current(id);
    }
    m.easeTo({ center: [at[1], at[0]], zoom: Math.max(m.getZoom(), SOUGHT_ZOOM), duration: 400 });
    // While a Border is drawn the Map only goes there, the focus staying in the search box.
    if (drawingRef.current) return;
    // Measuring: the line ends there, as at its pin, and no card opens.
    if (measure.from) {
      measure.pick({ at, id, title: p?.title ?? id });
      m.getCanvas().focus({ preventScroll: true });
      return;
    }
    if (cardOf?.id === id) {
      if (!cardOf.reveal) setCardOf({ ...cardOf, reveal: true });
      pane.current?.querySelector<HTMLElement>("[data-testid=map-pin-card]")?.focus();
      return;
    }
    setCardOf({ id, focus: true, reveal: true });
  };

  const search: MapSearchProps = {
    kindById,
    drawn: searchDrawn,
    bordered,
    loaded: !!placesData && !!factsData && bordersSettled,
    onGo: goTo,
    onShowOnly: (text) => s.setMapFilters({ ...s.mapFilters, search: text }),
  };

  /**
   * Where a Place stands on the Map: its pin, or its region's name. Null when
   * it is not drawn: deleted, without a position or filtered away. Where its
   * card points, and where a measure to it ends.
   */
  const pointOf = useCallback(
    (id: string): LatLon | null => {
      const p = shown.find((x) => x.id === id);
      if (p && p.lat != null && p.lon != null) return [p.lat, p.lon];
      return regionNamesAt.get(id) ?? null;
    },
    [shown, regionNamesAt],
  );

  // ---- The card (PLAN §48) --------------------------------------------------
  const periodSet = !!ordered(pf.period);
  // Where it points: its pin, or its region's name. Nothing once the Place
  // is deleted, loses its position or is filtered away: the card then goes.
  const cardAt = useMemo((): LatLon | null => (cardOf ? pointOf(cardOf.id) : null), [cardOf, pointOf]);
  const card = useMemo(() => {
    const doc = cardOf && (placesById.current.get(cardOf.id) ?? s.docsById.get(cardOf.id));
    return doc ? pinCard({ doc, kind: kindById.get(doc.id) ?? null, rows: rows ?? [], site: factById.get(doc.id) }) : null;
  }, [cardOf, s.docsById, kindById, rows, factById]);
  // What it lists (#437): from what the Map has loaded already; in a Period,
  // only the Events and Characters the Period keeps, as the Map does.
  const contents = useMemo(() => {
    if (!card) return null;
    return cardContents({
      id: card.id,
      members: datedData?.members ?? [],
      ties: datedData?.ties ?? [],
      links: datedData?.links ?? [],
      docs: s.docsById,
      rows: rows ?? [],
      journeys,
      fact: factById.get(card.id),
      period: periodSet
        ? {
            events: inPeriod.eventsIn,
            inYears: inPeriod.eventsInYears,
            characters: new Set((inPeriod.charactersAt.get(card.id) ?? []).map((c) => c.id)),
          }
        : null,
    });
  }, [card, datedData, s.docsById, rows, journeys, factById, periodSet, inPeriod]);
  // The first lines of its page, as a Board card shows them (`boardExcerpts`).
  const cardPath = card ? (placesById.current.get(card.id) ?? s.docsById.get(card.id))?.path : undefined;
  // Kept with its path, so another Place's card never shows these lines.
  const { data: excerptData } = useQuery<{ path: string; text: string }>({
    key: [cardPath, card?.id],
    deps: card ? { ids: [card.id] } : { none: true },
    enabled: !!cardPath,
    fetch: async () => {
      const path = cardPath!;
      return { path, text: (await api.boardExcerpts([{ path, subpath: null }]))[path]?.text ?? "" };
    },
  });
  const excerpt = !cardPath ? null : excerptData?.path === cardPath ? excerptData.text : undefined;
  // The height, read from the bundled terrain once the card is open.
  const [heightRead, setHeightRead] = useState<{ key: string; h: number | null } | null>(null);
  const heightKey = card?.height && cardAt ? `${card.id}@${cardAt.join(",")}` : null;
  // Read through the key, which changes with it.
  const heightAt = useRef(cardAt);
  heightAt.current = cardAt;
  useEffect(() => {
    const at = heightAt.current;
    if (!heightKey || !at) return;
    let live = true;
    placeHeight(at)
      .catch((e) => {
        console.warn("The height of a Place could not be read:", e);
        return null;
      })
      .then((h) => live && setHeightRead({ key: heightKey, h }));
    return () => {
      live = false;
    };
  }, [heightKey]);
  const cardHeight = !heightKey ? null : heightRead?.key === heightKey ? heightLine(heightRead.h) : undefined;
  // Its other possible sites, drawn while it is open (#417).
  const sitesId = card && cardAt ? card.id : null;
  const sitesTitle = card?.title ?? "";
  const sitesOf = useMemo(() => (sitesId ? { id: sitesId, title: sitesTitle } : null), [sitesId, sitesTitle]);
  const { counted: sitesCounted, ...cardSites } = useMapSites({ map, layer: sitesLayer, ready, place: sitesOf });
  // Which Place's sites the card has counted off screen, and for which view,
  // once it shows that count: tests wait for it to match `data-zoom` and `data-center`.
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    if (sitesCounted) el.dataset.sitesCounted = sitesCounted;
    else delete el.dataset.sitesCounted;
  }, [sitesCounted]);

  /**
   * Close the card. `pin`: the focus goes back to the pin or name it came
   * from (✕, Escape), else to the Map; it was in the card or on that pin.
   * Opened by Show on map for a Place the filters hide or a region drawn
   * without a pin, that pin or name goes with the redraw: the focus goes
   * to the Map. Closed on its own (its Place gone), it moves only a focus it held.
   */
  const closeCard = useCallback(
    (focus: "pin" | "kept") => {
      const id = cardOf?.id;
      const event = cardOf?.event;
      const box = pane.current;
      const held = !!box && box.contains(document.activeElement);
      const inCard = !!document.activeElement?.closest("[data-testid=map-pin-card]");
      // byFilters holds only located Places: a region without a pin is never in it.
      const markerGoes = !!cardOf?.reveal && !byFilters.some((p) => p.id === id);
      setCardOf(null);
      if (!id || !box || !(inCard || (focus === "pin" && held))) return;
      if (markerGoes) return void map.current?.getCanvas().focus({ preventScroll: true });
      // Opened from an Event's mark, back on that mark while it is drawn.
      const marks = [...box.querySelectorAll<HTMLElement>("[data-testid=map-event]")];
      const fromMark = event ? marks.find((el) => el.dataset.id === event && el.dataset.place === id) : undefined;
      const from = (
        fromMark ??
        [...box.querySelectorAll<HTMLElement>("[data-testid=map-pin], [data-testid=map-border-label]")].find(
          (el) => el.dataset.id === id,
        )
      )?.closest<HTMLElement>(".maplibregl-marker");
      if (focus === "pin" && from) from.focus({ preventScroll: true });
      else map.current?.getCanvas().focus({ preventScroll: true });
    },
    [cardOf, byFilters],
  );
  /** End measuring (✕, Escape): the line goes, the focus to the Map. */
  const endMeasure = () => {
    measure.end();
    map.current?.getCanvas().focus({ preventScroll: true });
  };
  // Its Place gone from the Map, the card goes too.
  useEffect(() => {
    if (cardOf && !cardAt) closeCard("kept");
  }, [cardOf, cardAt, closeCard]);
  // Drawing a Border, no card or Cluster's list stays open.
  useEffect(() => {
    if (borderDraw) {
      setCardOf(null);
      setListOf(null);
      measureNow.current.end();
    }
  }, [borderDraw]);

  // ---- A Cluster's list (PLAN §48) -----------------------------------------
  // The Cluster it lists, as grouped now: a zoom that parts it, or a filter
  // that empties it, closes the list.
  // Its Event mark's list goes too once none of its Places has an Event in the Period.
  const grouped = listOf ? groups.find((g) => g.members.length > 1 && g.members.some((m) => m.id === listOf.id)) : undefined;
  const listedEvents = useMemo(
    () => (grouped && listOf?.events ? clusterEvents(grouped.members, marks) : []),
    [grouped, listOf?.events, marks],
  );
  const listed = grouped && (!listOf?.events || listedEvents.length > 0) ? grouped : undefined;
  // A Place's card or a Cluster's list is drawn over the map: a Map card hears it, and again once it goes.
  const layerOpen = ready && !!map.current && ((!!card && !!cardAt) || (!!listed && !!listOf));
  useEffect(() => {
    if (!layerOpen) return;
    cardModeNow.current?.onLayer?.(true);
    return () => cardModeNow.current?.onLayer?.(false);
  }, [layerOpen]);
  useEffect(() => {
    if (listOf && !listed) setListOf(null);
  }, [listOf, listed]);
  // Whether the list is still meant to be open as it goes: then it closed on its own.
  const listOfNow = useRef(listOf);
  listOfNow.current = listOf;
  /**
   * The list gone on its own (a zoom parted its Cluster, a filter emptied it)
   * with the focus in it: the focus goes to the mark that held its lead, which
   * the redraw then hands to the mark now holding it (`heirOf`), else to the Map.
   */
  const listGone = () => {
    const was = listOfNow.current;
    const box = pane.current;
    if (!was || !box) return;
    const id = CSS.escape(was.id);
    const mark = box.querySelector<HTMLElement>(
      was.events
        ? `[data-testid=map-cluster-events][data-ids~="${id}"]`
        : `[data-testid=map-cluster][data-ids~="${id}"], [data-testid=map-pin][data-id="${id}"]`,
    );
    (mark?.closest<HTMLElement>(".maplibregl-marker") ?? map.current?.getCanvas())?.focus({ preventScroll: true });
  };
  /**
   * Close the list; from inside it, the focus goes back to its Cluster, or
   * to the Event mark that opened it (Keyboard focus, CLAUDE.md).
   */
  const closeList = () => {
    const box = pane.current;
    const inList = !!document.activeElement?.closest("[data-testid=map-cluster-list]");
    const lead = listed?.members[0].id;
    const opener = listOf?.events ? "map-cluster-events" : "map-cluster";
    setListOf(null);
    if (!box || !inList) return;
    const from = [...box.querySelectorAll<HTMLElement>(`[data-testid=${opener}]`)]
      .find((el) => el.dataset.id === lead)
      ?.closest<HTMLElement>(".maplibregl-marker");
    (from ?? map.current?.getCanvas())?.focus({ preventScroll: true });
  };
  // Whether the filters would hide the Place whose card is open: the card says so.
  const hiddenByFilter = useMemo(() => {
    if (!revealed) return false;
    if (places.some((p) => p.id === revealed)) return !byFilters.some((p) => p.id === revealed);
    return !drawnSet.regions.some((r) => r.id === revealed);
  }, [revealed, places, byFilters, drawnSet.regions]);

  // ---- Show on map (#441) ---------------------------------------------------
  // The Pane's view says what to go to: a Place (its card opened, a region's
  // Border fitted) or a Journey, followed (its route drawn and fitted, the
  // follow panel open). Once there, the request is dropped from the view, so a re-render or
  // Back and Forward never go there again; the view left is kept as any other.
  const show = !isCard && s.view.kind === "map" ? s.view.show : undefined;
  const replaceView = s.replaceView;
  const docsById = useRef(s.docsById);
  docsById.current = s.docsById;
  const loaded = !!placesData && !!journeysData && !!factsData && bordersSettled;
  // Where a Place is: its pin, its Border, whether it is a region. For Show on
  // map and for the Places of a page (#563).
  const whereOf = useCallback(
    (id: string): PlaceWhere => {
      const doc = placesById.current.get(id) ?? docsById.current.get(id);
      const border = borders.find((b) => b.doc === id && b.status === "ok");
      return {
        at: doc && doc.lat != null && doc.lon != null ? [doc.lat, doc.lon] : null,
        border: border ? border.polygons.flat().flat() : null,
        region: isRegion({ type: "place", kind: rawFacts.find((f) => f.doc === id)?.kind }),
      };
    },
    // `places` changes with what `placesById` holds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [borders, rawFacts, places],
  );
  // A Character's steps come from the ties, read with the Dates.
  const tiesRead = !!datedData;
  useEffect(() => {
    const m = map.current;
    if (!show || !ready || !m || !loaded) return;
    if ("journey" in show) {
      // Followed (spec #544): drawn, fitted at once, the panel open with the focus.
      follow.start(show, 0);
      replaceView({ kind: "map" });
      return;
    }
    if ("character" in show) {
      // A Character's Places (spec #545), once the ties are read: fitted, no line drawn.
      if (!tiesRead) return;
      follow.start(show, 0);
      replaceView({ kind: "map" });
      return;
    }
    const id = show.place;
    const box = placeView(whereOf(id));
    // Its card, unless a Border is being drawn: then the Map only goes there.
    const card = box && !drawingRef.current ? { id, focus: true, reveal: true } : null;
    // At once: the Map has just opened, and a phone's sheet then sees where its pin stands.
    if (box) m.fitBounds(lngLatBounds(box), { maxZoom: FIT_MAX_ZOOM, duration: 0 });
    // The button pressed is gone with its page: the focus goes to the card, else to the Map.
    // A Cluster's list closes: the card and the list are never open together.
    setListOf(null);
    if (card) setCardOf(card);
    else m.getCanvas().focus({ preventScroll: true });
    replaceView({ kind: "map" });
  }, [show, ready, loaded, tiesRead, whereOf, replaceView, follow.start]);

  // ---- The Places of a page (#563) -----------------------------------------
  // Until the Map has loaded, no Place is anywhere yet: the strip waits rather than say none has a position.
  const ofView = useMemo(() => (of && loaded ? placesOfView(of.ids, whereOf) : null), [of, loaded, whereOf]);
  // The view before the Map went to them, which ✕ puts back; and the request it last went for.
  const before = useRef<{ center: [number, number]; zoom: number } | null>(null);
  const fittedOf = useRef<typeof of>(undefined);
  useEffect(() => {
    const m = map.current;
    if (!of || !ofView || !ready || !m || !loaded || fittedOf.current === of) return;
    fittedOf.current = of;
    if (!before.current) {
      const c = m.getCenter();
      before.current = { center: [c.lng, c.lat], zoom: m.getZoom() };
    }
    setCardOf(null);
    setListOf(null);
    // None of them on the Map: it stays where it was, and the strip says so.
    if (ofView.box) m.fitBounds(lngLatBounds(ofView.box), { maxZoom: FIT_MAX_ZOOM, duration: 0 });
    // The button pressed is gone with its page: the focus goes to the Map.
    m.getCanvas().focus({ preventScroll: true });
  }, [of, ofView, ready, loaded]);
  // Left (✕, or the Map asked for again): back to the view from before.
  useEffect(() => {
    if (of) return;
    const was = before.current;
    before.current = null;
    fittedOf.current = undefined;
    if (was) map.current?.jumpTo({ center: was.center, zoom: was.zoom });
  }, [of]);
  /** ✕: the strip goes, every pin as bright as ever, and the focus goes to the Map. */
  const leavePlacesOf = () => {
    replaceView({ kind: "map" });
    map.current?.getCanvas().focus({ preventScroll: true });
  };
  const ofUnplaced = useMemo(
    () => (ofView?.unplaced ?? []).map((id) => ({ id, title: s.docsById.get(id)?.title ?? id })),
    [ofView, s.docsById],
  );

  return (
    <div ref={view} className="flex h-full min-w-0 flex-col" data-testid={isCard ? "dashboard-map" : undefined}>
      {!isCard && (
        <>
          <ViewHeader title={t.views.map} icon={<MapPin />} tutorials={{ kind: "map" }}>
            <span className="hidden min-w-0 flex-1 basis-0 truncate text-xs text-muted-foreground md:inline">{places.length === 0 ? t.no_places : t.map_hint}</span>
            <div className="ml-auto flex items-center gap-1">
              {/* On a phone the row's search button opens it instead. */}
              {narrow === false && <MapSearch {...search} />}
              <MapJourneys
                journeys={journeyRows}
                total={journeys.length}
                selected={followed && !mf.journeys.includes(followed.doc.id) ? [...mf.journeys, followed.doc.id] : mf.journeys}
                followed={followed?.doc.id ?? null}
                onChange={(ids) => s.setMapFilters({ ...mf, journeys: ids })}
                onNew={() => s.setDialog({ kind: "new", type: "journey" })}
                onFollow={(id) => follow.start({ journey: id }, 400)}
              />
              <Button
                size="sm"
                variant="outline"
                data-testid="map-new-place"
                onClick={() => s.setDialog({ kind: "new", type: "place" })}
              >
                <Plus />
                {t.types.place}
              </Button>
            </div>
          </ViewHeader>
          <MapFilterRow
            phone={narrow === true}
            search={search}
            root={view}
            tagChoices={tagChoices}
            books={bookChips}
            bookName={bookName}
            extent={extent}
            undated={inPeriod.undated}
            onSliderHold={setSliding}
          />
        </>
      )}
      {of && (
        <MapPlacesOf
          title={of.title}
          unplaced={ofUnplaced}
          none={!!ofView && ofView.box === null}
          onOpen={(id) => {
            focusHubOnOpen(id);
            openPage.current(id);
          }}
          onClose={leavePlacesOf}
        />
      )}
      {/* Isolated: the overlays' z-[1000] (above the map's controls and pins) stacks only
          within the Map, so the mobile sheet and the dialogs (z-50) cover them. */}
      <div
        ref={pane}
        className="relative isolate min-h-0 flex-1"
        // Escape ends measuring (a Cluster's list it is in closes first), else closes the card, from its pin, the Map or the card itself
        // (not from a popover's portal, which handles its own Escape).
        onKeyDown={(e) => {
          if (e.key !== "Escape" || e.defaultPrevented) return;
          if (measure.from) {
            e.preventDefault();
            // From inside a Cluster's list, the list closes first.
            if (listOf && document.activeElement?.closest("[data-testid=map-cluster-list]")) closeList();
            else endMeasure();
            return;
          }
          if (!cardOf && !listOf) return;
          e.preventDefault();
          if (listOf) closeList();
          else closeCard("pin");
        }}
      >
        <div data-testid="map" ref={host} className="size-full" />
        {/* Not while a Border is drawn: its toolbar would cover it. */}
        {!isCard && !cannotDraw && ready && !borderDraw && showAllAt.length > 0 && (
          <Button
            size="sm"
            variant="outline"
            data-testid="map-show-all"
            className="absolute top-2.5 right-2.5 z-[1000] max-w-[calc(100%-4rem)] bg-background/90 whitespace-normal shadow-sm"
            title={t.map_show_all_hint}
            onClick={showAll}
          >
            <Maximize2 />
            <span className="min-w-0">{t.map_show_all}</span>
          </Button>
        )}
        {/* A card lists what it shows; the main Map every Place and Journey. */}
        {cannotDraw && (
          <MapCannotDraw places={isCard ? shown : places} journeys={isCard ? drawn : journeys} onOpen={s.openDoc} />
        )}
        {!isCard && !cannotDraw && <MapNewPlaceHere map={map} ready={ready} drawing={!!borderDraw} onCreated={setMadeHere} />}
        {!isCard && !cannotDraw && (
          <BorderDrawing
            map={map}
            overlay={overlay}
            host={host}
            ready={ready}
            borders={borders}
            settled={bordersSettled}
            regions={regions}
            skinTick={skinTick}
          />
        )}
        {followed && (
          <MapFollowPanel
            key={`${followed.doc.id}:${follow.opened}`}
            title={followed.doc.title}
            dates={journeyDates(followed.doc.id, rows ?? [])}
            token={routeColor(followed.doc.id)}
            steps={follow.steps}
            at={follow.at}
            onGo={follow.goTo}
            onClose={follow.close}
            onEdit={() => openPage.current(followed.doc.id)}
            editLabel={t.map_follow_edit}
            focus={follow.opened > 0}
            sheet={narrow === true}
            details={(st, i) => {
              const leg = follow.legs[i];
              const from = leg ? follow.steps[leg.from] : null;
              return (
                <MapFollowStep
                  step={st}
                  leg={leg}
                  fromTitle={from?.title ?? null}
                  fromPlace={from?.place ?? null}
                  events={(st.place && follow.events.get(st.place)) || []}
                  unit={s.distanceUnit}
                />
              );
            }}
          />
        )}
        {followedCharacter && (
          <MapFollowPanel
            key={`${followedCharacter.id}:${follow.opened}`}
            title={followedCharacter.title}
            dates={characterDates(followedCharacter.id, rows ?? [])}
            token="--c-character"
            steps={follow.steps}
            at={follow.at}
            onGo={follow.goTo}
            onClose={follow.close}
            onEdit={() => openPage.current(followedCharacter.id)}
            editLabel={t.map_follow_open_character}
            listLabel={t.map_follow_places}
            statusText={t.map_follow_place_status}
            focus={follow.opened > 0}
            sheet={narrow === true}
            details={(st) => <MapFollowLifeStep step={st} />}
          />
        )}
        {ready && map.current && card && cardAt && (
          <MapPinCard
            key={card.id}
            map={map.current}
            at={cardAt}
            card={card}
            height={cardHeight}
            marks={marks.filter((m) => m.place === card.id).length}
            sheet={narrow === true}
            focus={cardOf?.focus ?? false}
            hidden={hiddenByFilter}
            onClose={() => closeCard("pin")}
            onOpenHub={() => openPage.current(card.id)}
            // From a point, not a region's name: the card goes, the measure takes the focus.
            onMeasure={
              !isCard && card.height
                ? () => {
                    measure.start({ id: card.id, title: card.title, at: cardAt });
                    setCardOf(null);
                    setListOf(null);
                  }
                : undefined
            }
            sites={<MapCardSites {...cardSites} onOpenPage={() => openPage.current(card.id)} />}
          >
            {contents && (
              <MapCardParts
                contents={contents}
                excerpt={excerpt}
                bookName={bookName}
                highlight={cardOf?.event}
                onOpen={(id) => openPage.current(id)}
              />
            )}
          </MapPinCard>
        )}
        {measure.from && (
          <MapMeasure key={measure.from.id} measure={measure} sheet={narrow === true} onClose={endMeasure} />
        )}
        {ready && map.current && listed && listOf && (
          <MapClusterList
            key={`${listOf.id}:${listOf.events ? "events" : "places"}`}
            map={map.current}
            at={listed.at}
            title={listOf.events ? t.map_cluster_events_list(clusterName(t, fmt.number, listed)) : t.map_cluster_list(listed.members[0].title)}
            events={!!listOf.events}
            items={
              listOf.events
                ? listedEvents.map((mk) => ({
                    id: mk.event.id,
                    title: mk.event.title,
                    sub: listed.members.find((x) => x.id === mk.place)?.title ?? null,
                    place: mk.place,
                  }))
                : listed.members.map((x) => {
                    const kind = kindById.get(x.id) ?? null;
                    return { id: x.id, title: x.title, sub: kind ? kindName(kind) : null };
                  })
            }
            sheet={narrow === true}
            focus={listOf.focus}
            // The list goes as the card opens: the focus moves into the card. An
            // Event opens its Place's card, the Event highlighted, as its own mark does.
            onChoose={(it) => openCard.current(it.place ?? it.id, "keyboard", it.place ? it.id : undefined)}
            onClose={closeList}
            onGoneWithFocus={listGone}
          />
        )}
        {/* The panel (Map type, Colour by, the legend) over the map's bottom-left corner;
            hidden behind a card or the follow panel that is a sheet, and out of the tab order with it. */}
        {!isCard && !cannotDraw && (
          <div
            className={
              "pointer-events-none absolute bottom-7 left-3 z-[1000] flex max-h-[calc(100%-2.5rem)] max-w-[calc(100%-1.5rem)] flex-col items-start" +
              (narrow && ((card && cardAt) || listed || follow.follow || measure.from) ? " invisible" : "")
            }
          >
            <MapPanel narrow={narrow}>
              <MapTypeChoice value={s.mapType} onChange={s.setMapType} />
              <MapColorBy
                filters={mf}
                onChange={s.setMapFilters}
                tags={tagChips}
                books={bookChips}
                bookName={bookName}
              />
              {shown.length > 0 && (
                <MapLegend
                  kinds={legend.kinds}
                  plain={legend.plain}
                  other={legend.other}
                  uncertain={dashedDrawn}
                  colorBy={mf.colorBy}
                  colored={mf.colored.map((v) => ({
                    value: v,
                    name: mf.colorBy === "book" ? bookName(Number(v)) : v,
                  }))}
                  onUncolor={(v) =>
                    s.setMapFilters({ ...mf, colored: mf.colored.filter((x) => x !== v) })
                  }
                  journeys={routes.map((r) => ({ id: r.id, title: r.title, token: r.color }))}
                  roughBorder={drawnBorders.some((b) => b.rough)}
                  fillable={fillableData?.length ?? 0}
                  onFill={() => fillKinds().catch(console.error)}
                />
              )}
            </MapPanel>
          </div>
        )}
        {!isCard && !cannotDraw && places.length > 0 && shown.length === 0 && (
          <div className="pointer-events-none absolute inset-x-0 top-1/3 z-[1000] flex flex-col items-center gap-3 px-8 text-center">
            <p data-testid="map-empty" className="text-sm text-muted-foreground">
              {t.map_filtered_empty}
            </p>
            {filtered && (
              <Button
                size="sm"
                variant="outline"
                className="pointer-events-auto"
                data-testid="map-empty-clear"
                onClick={clearFromEmpty}
              >
                {t.tl_filter_clear}
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export type { RoutePoint };
