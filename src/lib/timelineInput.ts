// What a wheel turn or a key does on the Timeline (#382): one job per gesture.
// The plain wheel scrolls the Lanes (the browser's own scroll), Shift + wheel
// or a sideways delta moves through the years, Ctrl/⌘ + wheel (also what a
// trackpad pinch sends) zooms. Pure, so the view only applies the answer.
import { typingInField } from "@/lib/keys";
import type { DatePick } from "@/lib/api";
import { CLICK_SLOP } from "@/lib/usePanZoom";

/** The fields of a WheelEvent this reads. */
export interface WheelInput {
  deltaX: number;
  deltaY: number;
  /** 0 pixels, 1 lines, 2 pages (`WheelEvent.DOM_DELTA_*`). */
  deltaMode: number;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

export type WheelIntent =
  /** Leave it to the browser: the Lanes scroll, the years stay. */
  | { kind: "scroll" }
  /** Move through the years by this many pixels of plot (positive: later). */
  | { kind: "pan"; px: number }
  /** Zoom by this factor around the pointer (< 1 zooms in). */
  | { kind: "zoom"; factor: number }
  /** A modified wheel event that carries no movement. */
  | { kind: "none" };

const LINE_PX = 16;
/** Pixels of wheel per e-fold of zoom; a pinch sends a few, a mouse notch ~100. */
const ZOOM_PX = 100;
/** The most one wheel event zooms, either way. */
const MAX_ZOOM_STEP = 2;

/** How `e` should move the Timeline; `pagePx` is one page's height for page deltas. */
export function wheelIntent(e: WheelInput, pagePx = 800): WheelIntent {
  const unit = e.deltaMode === 1 ? LINE_PX : e.deltaMode === 2 ? pagePx : 1;
  // A synthetic event may leave a delta out.
  const dx = (Number(e.deltaX) || 0) * unit;
  const dy = (Number(e.deltaY) || 0) * unit;
  if (e.ctrlKey || e.metaKey) {
    if (dy === 0) return { kind: "none" };
    const factor = Math.exp(dy / ZOOM_PX);
    return {
      kind: "zoom",
      factor: Math.min(MAX_ZOOM_STEP, Math.max(1 / MAX_ZOOM_STEP, factor)),
    };
  }
  if (e.shiftKey) {
    const px = dx !== 0 ? dx : dy;
    return px === 0 ? { kind: "none" } : { kind: "pan", px };
  }
  if (Math.abs(dx) > Math.abs(dy)) return { kind: "pan", px: dx };
  return { kind: "scroll" };
}

/** The fields of a KeyboardEvent this reads. */
export interface KeyInput {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  target: EventTarget | null;
}

export type KeyAction =
  /** One step through the years, earlier (-1) or later (1). */
  | { kind: "pan"; dir: -1 | 1 }
  /** One step of the Lanes' scroll, up (-1) or down (1). */
  | { kind: "scroll"; dir: -1 | 1 }
  /** Zoom by this factor, as the Zoom in / Zoom out buttons do. */
  | { kind: "zoom"; factor: number }
  /** Fit all. */
  | { kind: "fit" };

const KEYS: Record<string, KeyAction> = {
  ArrowLeft: { kind: "pan", dir: -1 },
  ArrowRight: { kind: "pan", dir: 1 },
  ArrowUp: { kind: "scroll", dir: -1 },
  ArrowDown: { kind: "scroll", dir: 1 },
  // "=" and "_" are + and − on their keys without (or with) Shift.
  "+": { kind: "zoom", factor: 0.5 },
  "=": { kind: "zoom", factor: 0.5 },
  "-": { kind: "zoom", factor: 2 },
  _: { kind: "zoom", factor: 2 },
  "\u2212": { kind: "zoom", factor: 2 },
  "0": { kind: "fit" },
};

/**
 * What a key does on the focused Timeline, or null to leave it alone: never
 * while typing in a field, never with Ctrl, ⌘ or Alt (the app's shortcuts),
 * and, given the Timeline's own element `host`, never for a key from outside
 * it (React bubbles a portaled popover's keys to the Timeline).
 */
export function timelineKey(e: KeyInput, host?: Node | null): KeyAction | null {
  if (e.ctrlKey || e.metaKey || e.altKey || typingInField(e.target)) return null;
  if (host && !(e.target instanceof Node && host.contains(e.target))) return null;
  return KEYS[e.key] ?? null;
}

/**
 * Whether this wheel event shows the hint on how to zoom: the first plain
 * wheel over the Timeline on a Device. `seen` is the per-Device setting,
 * missing meaning not seen.
 */
export function wheelHintDue(intent: WheelIntent, seen: boolean | undefined): boolean {
  return intent.kind === "scroll" && seen !== true;
}

/** Wheel events closer together than this are one gesture, one step Back. */
export const WHEEL_GESTURE_MS = 300;

/** The latest wheel burst: its gesture id, its kind, and when its last event came. */
export interface WheelBurst {
  id: string;
  kind: string;
  at: number;
}

/**
 * The burst a wheel event of `kind` at `at` (ms) belongs to: the last one
 * while the kind stays and the events come closer than `WHEEL_GESTURE_MS`,
 * otherwise a new gesture with an id from `newId`. A move after a zoom is a
 * new gesture too.
 */
export function wheelBurst(
  last: WheelBurst | null,
  kind: string,
  at: number,
  newId: () => string,
): WheelBurst {
  const same = last != null && last.kind === kind && at - last.at < WHEEL_GESTURE_MS;
  return { id: same ? last.id : newId(), kind, at };
}

/**
 * The gesture id of a key press: a held key's repeats keep the id of the
 * press that started it (one step Back); a new press gets one from `newId`.
 */
export function keyGesture(last: string | null, repeat: boolean, newId: () => string): string {
  return repeat && last != null ? last : newId();
}

/** Where the plot sits in the Timeline: the gutter of Lane names, then the plot. */
export interface PlotBox {
  gutter: number;
  width: number;
}

/**
 * The year under `px`, pixels from the Timeline's left edge, in `view`: what
 * the wheel, a trackpad pinch and a touch pinch zoom around. Over the gutter
 * there is none, so the zoom keeps the view's centre.
 */
export function yearUnder(
  px: number,
  [from, to]: readonly [number, number],
  plot: PlotBox,
): number | undefined {
  if (px < plot.gutter) return undefined;
  return from + ((px - plot.gutter) / plot.width) * (to - from);
}

/** How long a finger held still on the plot takes to add an Event there (#446). */
export const HOLD_MS = 500;

/**
 * How wide one year must be drawn, in pixels, to be aimed at: closer than
 * this, an empty spot gives a rounded approximate year (`spotDate`).
 */
export const AIM_PX = 8;
/** The rounded steps an approximate year is said in, finest first. */
const SPOT_STEPS = [5, 10, 25, 50, 100, 250, 500, 1000];

/**
 * The Date an empty spot stands for, at `px` pixels from the Timeline's left
 * edge, in `view` (#446): the year clicked, as people say it (there is no
 * year 0), when single years are at least `AIM_PX` wide; otherwise that year
 * rounded to the finest step `AIM_PX` can tell apart, and approximate. Never
 * rounded across the change of era: c. 1 BCE or c. 1 CE instead of a year 0.
 * Over the gutter there is none. The engine writes it out (`write_date`).
 */
export function spotDate(
  px: number,
  view: readonly [number, number],
  plot: PlotBox,
): DatePick | undefined {
  const y = yearUnder(px, view, plot);
  if (y === undefined) return undefined;
  // Astronomical year Y is drawn from Y to Y + 1 (`yearOf`); 0 is 1 BCE.
  const astro = Math.floor(y);
  const bce = astro <= 0;
  const said = bce ? 1 - astro : astro;
  const pxPerYear = plot.width / (view[1] - view[0]);
  if (pxPerYear >= AIM_PX) return { era_year: said, bce, certainty: "exact" };
  const step =
    SPOT_STEPS.find((s) => s * pxPerYear >= AIM_PX) ?? SPOT_STEPS[SPOT_STEPS.length - 1];
  const rounded = Math.round(said / step) * step;
  return { era_year: Math.max(rounded, 1), bce, certainty: "approximate" };
}

/**
 * Whether a press has become a drag: the pointer at `now` has left the click
 * slop around `press`. Only then may the plot capture the pointer, since a
 * captured pointer's click goes to the plot, not the mark or name under it.
 */
export function dragStarted(
  press: { x: number; y: number },
  now: { x: number; y: number },
): boolean {
  return Math.hypot(now.x - press.x, now.y - press.y) >= CLICK_SLOP;
}
