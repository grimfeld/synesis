// Measuring on the Map (spec #562): Measure from here on a Place's card
// starts it from that Place; the next pin or point chosen ends the line, and
// another choice moves its end. Holds the two points, reads their heights
// from the bundled terrain (`placeHeight`, as the card does) and draws the
// line in the overlay's `measure` group. What it says is `measureBetween`;
// `MapMeasure` shows it. Session-only: nothing is written anywhere.
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { LatLon } from "@/lib/map";
import type { DistanceUnit } from "@/lib/mapFollow";
import { measureBetween, type MeasureResult } from "@/lib/mapMeasure";
import type { ShapeOverlay } from "@/lib/mapOverlay";
import { placeHeight } from "@/lib/maplibre";
import { cssVar } from "@/lib/utils";

/** One end of the line: a Place (its id and title), or a point that is none. */
export interface MeasureEnd {
  at: LatLon;
  id: string | null;
  title: string | null;
}

export interface MapMeasure {
  /** Where it measures from, while measuring. */
  from: (MeasureEnd & { id: string; title: string }) | null;
  /** The point chosen, once one is. */
  to: MeasureEnd | null;
  /** What the line measures; its height null until both heights are read, or when either is unknown. */
  result: MeasureResult | null;
  start: (from: { id: string; title: string; at: LatLon }) => void;
  /** Choose the point it measures to, while measuring; never the Place it measures from. */
  pick: (to: MeasureEnd) => void;
  end: () => void;
}

const keyOf = (at: LatLon) => at.join(",");

export function useMapMeasure(o: {
  overlay: RefObject<ShapeOverlay | null>;
  ready: boolean;
  unit: DistanceUnit;
  /** Counts the theme and Skin changes: the line takes their colours again. */
  skinTick: number;
}): MapMeasure {
  const { overlay, ready, unit, skinTick } = o;
  const [from, setFrom] = useState<MapMeasure["from"]>(null);
  const [to, setTo] = useState<MeasureEnd | null>(null);
  // Heights read, by position: a point chosen twice is read once.
  const [heights, setHeights] = useState<ReadonlyMap<string, number | null>>(new Map());
  const asked = useRef(new Set<string>());

  useEffect(() => {
    for (const at of [from?.at, to?.at]) {
      if (!at || asked.current.has(keyOf(at))) continue;
      const key = keyOf(at);
      asked.current.add(key);
      placeHeight(at)
        .catch((e) => {
          console.warn("The height of a point measured could not be read:", e);
          return null;
        })
        .then((h) => setHeights((m) => new Map(m).set(key, h)));
    }
  }, [from, to]);

  // A height not read yet is not known: measureBetween then says none.
  const result = useMemo(() => {
    if (!from || !to) return null;
    const hs: [number | null, number | null] = [heights.get(keyOf(from.at)) ?? null, heights.get(keyOf(to.at)) ?? null];
    return measureBetween(from.at, to.at, hs, unit);
  }, [from, to, heights, unit]);

  // The line, a halo under it so it reads on shaded relief, and a dot where it ends.
  useEffect(() => {
    const ov = overlay.current;
    if (!ready || !ov) return;
    if (!from || !to) return void ov.set("measure", []);
    const color = cssVar("--foreground", "#1f2937");
    const halo = cssVar("--c-atlas-land", cssVar("--background", "#ffffff"));
    const leg = [from.at, to.at];
    ov.set("measure", [
      { rings: [leg], closed: false, attrs: { stroke: halo, "stroke-width": 6, "stroke-opacity": 0.8, fill: "none" } },
      {
        rings: [leg],
        closed: false,
        attrs: {
          "data-testid": "map-measure-line",
          stroke: color,
          "stroke-width": 2.5,
          "stroke-dasharray": "6 5",
          fill: "none",
        },
      },
      // A path of no length draws its round cap: a dot.
      { rings: [[to.at, to.at]], closed: false, attrs: { stroke: color, "stroke-width": 9, fill: "none" } },
    ]);
    // skinTick: the colours are read again after a theme or Skin change.
  }, [overlay, ready, from, to, skinTick]);
  // Gone with the Map.
  useEffect(() => () => overlay.current?.set("measure", []), [overlay]);

  const start = useCallback((f: { id: string; title: string; at: LatLon }) => {
    setFrom({ ...f });
    setTo(null);
  }, []);
  const end = useCallback(() => {
    setFrom(null);
    setTo(null);
  }, []);
  const fromId = from?.id ?? null;
  const pick = useCallback(
    (t: MeasureEnd) => {
      if (fromId !== null && t.id !== fromId) setTo(t);
    },
    [fromId],
  );
  return { from, to, result, start, pick, end };
}
