// How a Date's certainty is drawn (ADR 0025), shared by the Timeline and the
// Hub's mini timeline so a mark looks the same in both. The maths is
// `spanFade` in src/lib/timeline.ts; this is only its SVG.
import { useId } from "react";
import type { Certainty } from "@/lib/api";
import { leastCertain, spanFade, type BarPart, type Mark } from "@/lib/timeline";

/** A prefix for gradient ids that is safe inside `url(#…)`. */
export function useFadeIds(): string {
  return `fade${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
}

/**
 * The fill for a span's bar or band: plain `color` when both ends are exact,
 * else a gradient (`def`, to put next to the shape) that fades the uncertain
 * end(s) along the shape's own box.
 */
export function spanFill(
  id: string,
  color: string,
  width: number,
  from: Certainty,
  to: Certainty,
): { fill: string; def: React.ReactNode } {
  const stops = spanFade(width, from, to);
  if (!stops) return { fill: color, def: null };
  return {
    fill: `url(#${id})`,
    def: (
      <defs>
        <linearGradient id={id} x1="0" x2="1" y1="0" y2="0">
          {stops.map((s, i) => (
            <stop
              key={i}
              offset={s.offset}
              style={{ stopColor: color, stopOpacity: s.opacity }}
            />
          ))}
        </linearGradient>
      </defs>
    ),
  };
}

/** The stripes' spacing in a range's hatching, in pixels: `RANGE_MIN_PX` holds two. */
const HATCH_PX = 5;

/**
 * The fill for a range's bar or band (ADR 0036): diagonal stripes of `color`
 * over a pale wash of it (`def`, to put next to the shape), so it never reads
 * as a Span's solid bar, and the stripes show on either theme's background,
 * since `color` is the theme's own type colour. It does not fade: the
 * hatching already says the moment is unsure.
 */
export function rangeFill(id: string, color: string): { fill: string; def: React.ReactNode } {
  return {
    fill: `url(#${id})`,
    def: (
      <defs>
        <pattern
          id={id}
          patternUnits="userSpaceOnUse"
          width={HATCH_PX}
          height={HATCH_PX}
          patternTransform="rotate(45)"
        >
          <rect width={HATCH_PX} height={HATCH_PX} style={{ fill: color, fillOpacity: 0.22 }} />
          <line x1={1} y1={0} x2={1} y2={HATCH_PX} style={{ stroke: color, strokeWidth: 2 }} />
        </pattern>
      </defs>
    ),
  };
}

/**
 * A Span's bar whose start or end is a range (spec #658), in its parts
 * (`spanParts`): a range end's years hatched as a range on its own, the sure
 * years solid and faded at an end that is approximate or a guess, as any
 * Span's. The parts are cut from one rounded bar, so it still reads as one.
 * `id` is a prefix for the fills' and the clip's ids.
 */
export function BarParts({
  parts,
  id,
  color,
  y,
  h,
  rx,
  from,
  to,
  fillOpacity,
}: {
  parts: BarPart[];
  id: string;
  color: string;
  y: number;
  h: number;
  rx: number;
  from: Certainty;
  to: Certainty;
  /**
   * A band's opacity, solid and hatched; a bar's parts are opaque. A band's
   * hatched part gets no outline, a bar's does.
   */
  fillOpacity?: { solid: number; hatched: number };
}) {
  const a = parts[0].x;
  const b = parts[parts.length - 1].x2;
  const last = parts.length - 1;
  // A bar's hatched part is outlined, as a range on its own; a band's is not.
  const outlined = !fillOpacity;
  return (
    <>
      <defs>
        <clipPath id={`${id}-clip`}>
          <rect x={a} y={y} width={b - a} height={h} rx={rx} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${id}-clip)`}>
        {parts.map((part, i) => {
          const w = part.x2 - part.x;
          const { fill, def } = part.hatched
            ? rangeFill(`${id}-${i}`, color)
            : // A range end does not fade: its hatching already says it is unsure.
              spanFill(`${id}-${i}`, color, w, i === 0 ? from : "exact", i === last ? to : "exact");
          return (
            <g key={i}>
              {def}
              <rect
                data-testid="bar-part"
                data-hatched={part.hatched ? "true" : "false"}
                x={part.x}
                y={y}
                width={w}
                height={h}
                fill={fill}
                fillOpacity={fillOpacity && (part.hatched ? fillOpacity.hatched : fillOpacity.solid)}
                stroke={part.hatched && outlined ? color : undefined}
                // The clip cuts the stroke's outer half: 2 so 1px shows.
                strokeWidth={part.hatched && outlined ? 2 : undefined}
              />
            </g>
          );
        })}
      </g>
    </>
  );
}

/**
 * A single point's look: approximate is faded with a dashed outline; a guess
 * is hollow, dotted and fainter still.
 */
export function pointLook(c: Certainty): {
  opacity: number;
  dash: string | undefined;
  hollow: boolean;
} {
  if (c === "guess") return { opacity: 0.35, dash: "1 2.5", hollow: true };
  if (c === "approximate") return { opacity: 0.55, dash: "2 2", hollow: false };
  return { opacity: 1, dash: undefined, hollow: false };
}

/**
 * `data-certainty` (the weaker end), and for a span each end's, for tests;
 * `data-range` on a Date that is a range, drawn hatched.
 */
export function certaintyAttrs(m: Mark, span: boolean) {
  return {
    "data-certainty": leastCertain(m.fromCertainty, m.toCertainty),
    "data-from-certainty": span ? m.fromCertainty : undefined,
    "data-to-certainty": span ? m.toCertainty : undefined,
    "data-range": m.rangeEnd != null ? "true" : undefined,
  };
}
