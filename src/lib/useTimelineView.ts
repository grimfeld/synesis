// The Timeline's view and how input moves it (#382): which years are on
// screen, Back, and every wheel, trackpad pinch, key, drag and touch pinch.
// One job per gesture (`timelineInput`): the plain wheel scrolls the Lanes,
// Shift + wheel, a sideways wheel, a drag or a sideways swipe moves through
// the years, Ctrl/⌘ + wheel or a pinch zooms around the pointer, never past
// the drawing limits (`TIMELINE_LIMITS`). Each move is recorded for Back
// (`recordView`), one step per gesture. A finger held still for `HOLD_MS` is
// handed to the view (`onHold`), which adds an Event on an empty spot (#446).
// The view only draws what this gives.
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import {
  canGoBack,
  clampView,
  goBack,
  NO_HISTORY,
  panView,
  recordView,
  type View,
  type ViewHistory,
  zoomAround,
} from "@/lib/timeline";
import {
  dragStarted,
  HOLD_MS,
  keyGesture as keyGestureId,
  timelineKey,
  wheelBurst,
  type WheelBurst,
  wheelHintDue,
  wheelIntent,
  yearUnder,
} from "@/lib/timelineInput";
import { capture } from "@/lib/usePanZoom";

/** ← → move this share of the years on screen. */
const KEY_PAN = 0.1;
/** ↑ ↓ scroll this many Lanes. */
const KEY_SCROLL_LANES = 3;
/** How long the wheel hint stays, unless dismissed first. */
const WHEEL_HINT_MS = 8000;

export interface TimelineViewInput {
  /** The scrolling Timeline: it gets the wheel and pinch listeners and the key scroll. */
  host: RefObject<HTMLDivElement | null>;
  /** The Vault extent, which Fit all shows. */
  extent: View;
  /** Whether there is anything to move through; with no Lanes, input does nothing. */
  enabled: boolean;
  /** The gutter of Lane names, left of the plot, and the plot's width, in pixels. */
  gutter: number;
  plotW: number;
  /** One Lane's height, for ↑ ↓. */
  laneH: number;
  /** The per-Device setting: whether the wheel hint was seen (missing: not seen). */
  hintSeen: boolean | undefined;
  /** Remember the hint as seen, as it shows. */
  onHintShown: () => void;
  /**
   * A finger held still on the plot for `HOLD_MS`: where, and on what.
   * Answers whether it took the press: one it took then neither moves nor
   * zooms; one it left (a mark under the finger) still pans.
   */
  onHold?: (at: { clientX: number; clientY: number; target: EventTarget | null }) => boolean;
}

export function useTimelineView({
  host,
  extent,
  enabled,
  gutter,
  plotW,
  laneH,
  hintSeen,
  onHintShown,
  onHold,
}: TimelineViewInput) {
  // The view, or null to show the Vault extent (Fit all). In memory only.
  const [range, setRange] = useState<View | null>(null);
  // The views Back returns to; the Back button reads it (`goBack`, `canGoBack`).
  const [history, setHistory] = useState<ViewHistory>(NO_HISTORY);
  // Each press, pinch and wheel burst gets its own id: one gesture, one step Back.
  const gestures = useRef(0);
  const nextGesture = useCallback((kind: string) => `${kind}-${++gestures.current}`, []);
  // The latest wheel burst: a new kind (pan after zoom) is a new gesture too.
  const wheel = useRef<WheelBurst | null>(null);
  // A held key repeats as one gesture.
  const keyGesture = useRef<string | null>(null);
  // The hint on how to zoom, at the first plain wheel on this Device.
  const [wheelHint, setWheelHint] = useState(false);
  // The press that may become a drag; `started` once it has (`dragStarted`).
  const drag = useRef<{
    x: number;
    y: number;
    from: number;
    to: number;
    gesture: string;
    started: boolean;
  } | null>(null);
  // Live touch points, so a second finger turns the drag into a pinch.
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; from: number; to: number; gesture: string } | null>(
    null,
  );
  // A finger that may be held still long enough (`HOLD_MS`); the latest
  // `onHold`, so the timer calls the one of the render it fires in.
  const hold = useRef<number | null>(null);
  const holdHandler = useRef(onHold);
  holdHandler.current = onHold;
  const cancelHold = () => {
    if (hold.current != null) window.clearTimeout(hold.current);
    hold.current = null;
  };
  useEffect(
    () => () => {
      if (hold.current != null) window.clearTimeout(hold.current);
    },
    [],
  );

  const [from, to] = range ?? extent;
  /** Show `next`, kept inside the limits, and record the view it leaves for Back. */
  const move = useCallback(
    (next: View | null, gesture?: string) => {
      const after = next && clampView(next);
      setHistory((h) => recordView(h, range, after, extent, gesture));
      setRange(after);
    },
    [range, extent],
  );
  /** Back: the view before the last move or zoom; it records nothing itself. */
  const back = () => {
    const b = goBack(history);
    if (!b) return;
    setHistory(b.history);
    setRange(b.view);
  };
  const plotBox = { gutter, width: plotW };

  const zoom = useCallback(
    (factor: number, aroundYear?: number, gesture?: string) =>
      move(zoomAround([from, to], factor, aroundYear), gesture),
    [from, to, move],
  );

  /** One wheel burst of one kind, one gesture: one step Back (`wheelBurst`). */
  const wheelGesture = (kind: string, at: number) => {
    wheel.current = wheelBurst(wheel.current, kind, at, () => nextGesture(`wheel-${kind}`));
    return wheel.current.id;
  };
  /** Years for `px` pixels of plot at the current zoom. */
  const yearsFor = (px: number) => (px / plotW) * (to - from);
  // The wheel: a native listener, not React's passive one, so the browser's
  // own scroll can be cancelled when the wheel moves or zooms instead. The
  // plain vertical wheel is left alone: the Lanes scroll, the years stay.
  const onWheel = useRef<(e: WheelEvent) => void>(() => {});
  onWheel.current = (e) => {
    const el = host.current;
    if (!el || !enabled) return;
    const intent = wheelIntent(e, el.clientHeight);
    if (intent.kind === "scroll") {
      if (wheelHintDue(intent, hintSeen)) {
        setWheelHint(true);
        onHintShown();
      }
      return;
    }
    e.preventDefault();
    if (intent.kind === "none") return;
    const id = wheelGesture(intent.kind, e.timeStamp);
    if (intent.kind === "pan") {
      move(panView([from, to], yearsFor(intent.px)), id);
      return;
    }
    const px = e.clientX - el.getBoundingClientRect().left;
    zoom(intent.factor, yearUnder(px, [from, to], plotBox), id);
  };
  // A trackpad pinch in Safari's engine (the macOS and iOS app) is a
  // `gesture*` event rather than Ctrl + wheel. A pinch on a touch screen also
  // sends pointers, which `onPointerMove` already zooms by, so then it is only
  // kept from zooming the page.
  const onGesture = useRef<(e: Event & { scale?: number; clientX?: number }) => void>(
    () => {},
  );
  const trackpadPinch = useRef<{ from: number; to: number; gesture: string } | null>(null);
  onGesture.current = (e) => {
    e.preventDefault();
    const el = host.current;
    if (!el || !enabled || touches.current.size > 0) return;
    if (e.type === "gesturestart") {
      trackpadPinch.current = { from, to, gesture: nextGesture("pinch") };
      return;
    }
    if (e.type === "gestureend") {
      trackpadPinch.current = null;
      return;
    }
    const p = trackpadPinch.current;
    if (!p || !e.scale) return;
    const px = (e.clientX ?? 0) - el.getBoundingClientRect().left;
    const center = yearUnder(px, [p.from, p.to], plotBox);
    move(zoomAround([p.from, p.to], 1 / e.scale, center), p.gesture);
  };
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const listen = (e: WheelEvent) => onWheel.current(e);
    const gesture = (e: Event) => onGesture.current(e);
    el.addEventListener("wheel", listen, { passive: false });
    for (const g of ["gesturestart", "gesturechange", "gestureend"])
      el.addEventListener(g, gesture, { passive: false });
    return () => {
      el.removeEventListener("wheel", listen);
      for (const g of ["gesturestart", "gesturechange", "gestureend"])
        el.removeEventListener(g, gesture);
    };
  }, [host]);
  useEffect(() => {
    if (!wheelHint) return;
    const timer = window.setTimeout(() => setWheelHint(false), WHEEL_HINT_MS);
    return () => window.clearTimeout(timer);
  }, [wheelHint]);
  /** ← → ↑ ↓ + − 0 on the focused Timeline, never while typing in a field. */
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const a = timelineKey(e, host.current);
    if (!a || !enabled) return;
    e.preventDefault();
    if (a.kind === "scroll") {
      host.current?.scrollBy({ top: a.dir * KEY_SCROLL_LANES * laneH });
      return;
    }
    if (a.kind === "fit") {
      move(null);
      return;
    }
    const id = keyGestureId(keyGesture.current, e.repeat, () => nextGesture("key"));
    keyGesture.current = id;
    if (a.kind === "pan") move(panView([from, to], a.dir * KEY_PAN * (to - from)), id);
    else zoom(a.factor, undefined, id);
  };
  /** The plot x of a pointer, and the two-finger midpoint / spread when pinching. */
  const spread = () => {
    const [a, b] = [...touches.current.values()];
    return { dist: Math.hypot(a.x - b.x, a.y - b.y), mid: (a.x + b.x) / 2 };
  };
  // The pointer is captured only once a press has become a drag
  // (`dragStarted`): captured at once, the click would go to the plot and not
  // to the mark or Lane name under it.
  const startDrag = (plot: SVGSVGElement, id: number) => {
    if (!drag.current) return;
    drag.current.started = true;
    capture(plot, id);
  };
  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    cancelHold();
    if (touches.current.size === 2) {
      drag.current = null;
      pinch.current = { dist: spread().dist, from, to, gesture: nextGesture("pinch") };
      for (const id of touches.current.keys()) capture(e.currentTarget, id);
    } else {
      pinch.current = null;
      drag.current = {
        x: e.clientX,
        y: e.clientY,
        from,
        to,
        gesture: nextGesture("drag"),
        started: false,
      };
      if (e.pointerType === "touch" && enabled) {
        const at = { clientX: e.clientX, clientY: e.clientY, target: e.target };
        hold.current = window.setTimeout(() => {
          hold.current = null;
          // Held, not dragged: a press the hold took is the hold's, so
          // lifting the finger does nothing more. One it left still pans.
          if (holdHandler.current?.(at)) drag.current = null;
        }, HOLD_MS);
      }
    }
  };
  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    // A mouse released outside the plot before its drag began sent no
    // pointerup here: it is no longer pressed.
    if (e.pointerType === "mouse" && e.buttons === 0 && touches.current.has(e.pointerId)) {
      onPointerUp(e);
      return;
    }
    if (touches.current.has(e.pointerId))
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = pinch.current;
    if (p && touches.current.size === 2) {
      const { dist, mid } = spread();
      if (dist < 1) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const center = yearUnder(mid - rect.left, [p.from, p.to], plotBox);
      move(zoomAround([p.from, p.to], p.dist / dist, center), p.gesture);
      return;
    }
    const d = drag.current;
    if (!d) return;
    if (!d.started) {
      if (!dragStarted(d, { x: e.clientX, y: e.clientY })) return;
      cancelHold();
      startDrag(e.currentTarget, e.pointerId);
    }
    const years = ((e.clientX - d.x) / plotW) * (d.to - d.from);
    if (years !== 0) move(panView([d.from, d.to], -years), d.gesture);
  };
  // A quick drag from near the edge can leave the plot before its first move
  // inside it: it is a drag, so keep following it.
  const onPointerLeave = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.buttons !== 0 && touches.current.has(e.pointerId) && drag.current?.started === false) {
      cancelHold();
      startDrag(e.currentTarget, e.pointerId);
    }
  };
  const onPointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    cancelHold();
    touches.current.delete(e.pointerId);
    pinch.current = null;
    // The finger still down keeps panning from where it now is: it was
    // captured by the pinch, so it is a drag already.
    const [rest] = [...touches.current.values()];
    drag.current = rest
      ? { ...rest, from, to, gesture: nextGesture("drag"), started: true }
      : null;
  };

  return {
    /** The years on screen. */
    from,
    to,
    move,
    zoom,
    back,
    canGoBack: canGoBack(history),
    nextGesture,
    onKeyDown,
    /** Drag and touch pinch, for each of the plot's SVGs. */
    plotHandlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel: onPointerUp,
      onPointerLeave,
    },
    wheelHint,
    closeWheelHint: () => setWheelHint(false),
  };
}
