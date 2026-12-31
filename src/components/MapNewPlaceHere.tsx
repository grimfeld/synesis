// New Place here on the Map (#567): right-clicking empty land, or a finger
// held still on it (`HoldWatch`), offers a New Place at that point. Choosing
// it opens the New Place window with the point's position; nothing is written
// until Create, after which the Map stays and shows the new pin, even where
// its filters would hide it. Not on a pin
// or an Event's mark, not while a Border is drawn, never from a drag.
import { useEffect, useRef, useState, type RefObject } from "react";
import { MapPin } from "lucide-react";
import type { MapMouseEvent } from "maplibre-gl";
import { useT } from "@/i18n";
import { useStore } from "@/lib/store";
import type { MlMap } from "@/lib/maplibre";
import { isMarkerTarget, onMarker } from "@/lib/mapMarkers";
import { HoldWatch, newPlaceFields } from "@/lib/mapNewPlace";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

/** Where the offer stands: from the Map's top left, and the point on the Earth it is for. */
interface Offer {
  x: number;
  y: number;
  lat: number;
  lng: number;
}

/** Nothing holds the keyboard focus: it is on the page's body. */
const focusLost = () => !document.activeElement || document.activeElement === document.body;

export function MapNewPlaceHere({
  map,
  ready,
  drawing,
  onCreated,
}: {
  map: RefObject<MlMap | null>;
  /** The map exists. */
  ready: boolean;
  /** A Border is being drawn: its clicks and taps are its corners. */
  drawing: boolean;
  /** The Place made here: the Map shows its pin, whatever its filters say. */
  onCreated: (id: string) => void;
}) {
  const t = useT();
  const { dialog, setDialog } = useStore();
  const [offer, setOffer] = useState<Offer | null>(null);
  const item = useRef<HTMLDivElement>(null);
  // The offer chosen: the window opens once the menu has gone, so its focus
  // is not taken back by the menu closing, and Cancel brings it to the Map.
  const chosen = useRef<Offer | null>(null);
  const drawingRef = useRef(drawing);
  drawingRef.current = drawing;

  useEffect(() => {
    if (drawing) setOffer(null);
  }, [drawing]);

  // The New Place window it opened has closed (Cancel, Escape, Create): the
  // dialog hands the focus to no trigger, as it has none, so the Map takes it.
  const windowOpen = useRef(false);
  useEffect(() => {
    if (dialog || !windowOpen.current) return;
    windowOpen.current = false;
    if (focusLost()) map.current?.getCanvas().focus({ preventScroll: true });
  }, [dialog, map]);

  // The menu takes the focus to itself as it opens: on to its one item, so
  // Enter chooses it at once.
  useEffect(() => {
    if (!offer) return;
    const f = requestAnimationFrame(() => item.current?.focus());
    return () => cancelAnimationFrame(f);
  }, [offer]);

  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    const box = m.getCanvasContainer();
    const at = (x: number, y: number): Offer => {
      const p = m.unproject([x, y]);
      return { x, y, lat: p.lat, lng: p.lng };
    };
    // A finger is the hold's: the right-click a phone may make of a long
    // press is left to it, so one press never offers twice.
    let byFinger = false;
    const onContextMenu = (e: MapMouseEvent) => {
      if (byFinger) {
        e.originalEvent.preventDefault();
        return;
      }
      if (drawingRef.current || onMarker(e)) return;
      e.originalEvent.preventDefault();
      setOffer(at(e.point.x, e.point.y));
    };
    const watch = new HoldWatch(({ x, y }) => {
      if (drawingRef.current) return;
      const r = box.getBoundingClientRect();
      setOffer(at(x - r.left, y - r.top));
    });
    // The finger lifted from a hold: the click a phone adds to it would land
    // on the Map, under the offer, and take it away again.
    let swallow = false;
    const finger = (e: PointerEvent) => e.pointerType === "touch" || e.pointerType === "pen";
    const onDown = (e: PointerEvent) => {
      byFinger = finger(e);
      if (!byFinger || drawingRef.current) return;
      watch.down(e.pointerId, e.clientX, e.clientY);
      // A finger on a pin or a mark is never held, though it still counts
      // as one: a second beside it makes a pinch.
      if (isMarkerTarget(e.target)) watch.cancel();
    };
    const onMove = (e: PointerEvent) => {
      if (finger(e)) watch.move(e.pointerId, e.clientX, e.clientY);
    };
    const onUp = (e: PointerEvent) => {
      if (finger(e)) swallow = watch.up(e.pointerId) || swallow;
    };
    const onCancel = (e: PointerEvent) => {
      if (!finger(e)) return;
      watch.up(e.pointerId);
      swallow = false;
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (!swallow) return;
      swallow = false;
      if (e.cancelable) e.preventDefault();
    };
    // The Map moved under it (a fit, a Journey followed): the point is no longer there.
    const onMoveStart = () => {
      watch.cancel();
      setOffer(null);
    };
    m.on("contextmenu", onContextMenu);
    m.on("movestart", onMoveStart);
    box.addEventListener("pointerdown", onDown, true);
    box.addEventListener("pointermove", onMove, true);
    box.addEventListener("pointerup", onUp, true);
    box.addEventListener("pointercancel", onCancel, true);
    box.addEventListener("touchend", onTouchEnd, { capture: true, passive: false });
    return () => {
      watch.cancel();
      m.off("contextmenu", onContextMenu);
      m.off("movestart", onMoveStart);
      box.removeEventListener("pointerdown", onDown, true);
      box.removeEventListener("pointermove", onMove, true);
      box.removeEventListener("pointerup", onUp, true);
      box.removeEventListener("pointercancel", onCancel, true);
      box.removeEventListener("touchend", onTouchEnd, true);
    };
  }, [ready, map]);

  if (!offer) return null;
  return (
    <DropdownMenu open onOpenChange={(open) => !open && setOffer(null)}>
      <DropdownMenuTrigger asChild>
        <span
          aria-hidden
          tabIndex={-1}
          className="pointer-events-none absolute size-0"
          style={{ left: offer.x, top: offer.y }}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        data-testid="map-new-place-menu"
        // Its trigger is an empty point: the menu is named for its one item.
        aria-label={t.map_new_place_here}
        className="w-auto max-w-[calc(100vw-1rem)]"
        // Off the finger that opened it, so the finger does not hide it.
        sideOffset={12}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          const canvas = map.current?.getCanvas();
          const go = chosen.current;
          chosen.current = null;
          // The focus goes back to the Map, unless a click outside took it elsewhere.
          if (go || focusLost()) canvas?.focus({ preventScroll: true });
          if (!go) return;
          windowOpen.current = true;
          setDialog({ kind: "new", type: "place", fields: newPlaceFields(go), open: false, onCreated });
        }}
        // The Map's own Escape (closing a card) is not this menu's.
        onKeyDown={(e) => {
          if (e.key === "Escape") e.stopPropagation();
        }}
      >
        <DropdownMenuItem
          ref={item}
          data-testid="map-new-place-here"
          className="min-w-0 whitespace-normal"
          onSelect={() => {
            chosen.current = offer;
          }}
        >
          <MapPin />
          <span className="min-w-0">{t.map_new_place_here}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
