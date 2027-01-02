// A Place's card on the Map (PLAN §48): what a click on its pin, or on a
// region's name, opens. It stands beside its pin and follows it while the Map
// moves or zooms; on a phone it is a sheet from the bottom, at most half the
// screen and never taller than the Map's box (a small Map card's), and the Map
// moves the pin above it when it would be covered. It
// opens at once with the name and fills in as the rest arrives.
//
// The Map owns it: which Place, closing it (✕, Escape, empty land), the
// focus once it closes, and Measure from here (spec #562). What it says
// comes from `lib/mapCard`; `children` are the parts after the height
// (`MapCardParts`).
import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { EyeOff, FileText, Ruler, X } from "lucide-react";
import type { MlMap } from "@/lib/maplibre";
import type { LatLon } from "@/lib/map";
import { cardPlace, CARD_GAP, type HeightLine, type PinCard } from "@/lib/mapCard";
import { certaintyWords } from "@/lib/placeSites";
import { propertyLabel, useFormat, useT } from "@/i18n";
import { Button } from "@/components/ui/button";

export interface MapPinCardProps {
  map: MlMap;
  /** Where its pin stands, or its region's name. */
  at: LatLon;
  card: PinCard;
  /** The height line; undefined while it is read, null when there is none. */
  height: HeightLine | null | undefined;
  /** How many Event marks stand stacked above its pin: the card leaves them clear. */
  marks?: number;
  /** A sheet from the bottom (a phone), else a card beside the pin. */
  sheet: boolean;
  /** Take the focus as it opens: it was opened from the keyboard. */
  focus: boolean;
  /** A filter hides its Place, shown while the card is open (Show on map, #441). */
  hidden?: boolean;
  onClose: () => void;
  onOpenHub: () => void;
  /** Measure from here (spec #562); offered only when given. */
  onMeasure?: () => void;
  /** Its other possible sites' lines (`MapCardSites`), after how sure the main one is. */
  sites?: ReactNode;
  children?: ReactNode;
}

export function MapPinCard({ map, at, card, height, marks = 0, sheet, focus, hidden = false, onClose, onOpenHub, onMeasure, sites, children }: MapPinCardProps) {
  const t = useT();
  const fmt = useFormat();
  const el = useRef<HTMLDivElement>(null);
  useCardPlacement(el, { map, at, sheet, marks });

  // Only as it opens: a card for another Place is another card (its key).
  const focusAtOpen = useRef(focus);
  useLayoutEffect(() => {
    if (focusAtOpen.current) el.current?.focus({ preventScroll: true });
  }, []);

  const kindName = card.kind ? (card.kind.label ?? t.place_kind[card.kind.name] ?? card.kind.name) : null;
  return (
    <div
      ref={el}
      role="dialog"
      aria-label={card.title}
      tabIndex={-1}
      data-testid="map-pin-card"
      data-id={card.id}
      data-layout={sheet ? "sheet" : "card"}
      // Above the map type and legend, which come later in the page.
      className={
        "absolute z-[1001] flex min-w-0 flex-col gap-2 bg-popover p-3 text-xs text-popover-foreground outline-none " +
        (sheet
          ? "thin-scroll inset-x-0 bottom-0 max-h-[min(50dvh,100%)] overflow-auto rounded-t-xl border-t shadow-[0_-4px_12px_rgb(0_0_0/0.08)]"
          : "thin-scroll w-72 max-w-[calc(100%-1rem)] max-h-[calc(100%-1rem)] overflow-auto rounded-md border shadow-md")
      }
    >
      <div className="flex min-w-0 items-start gap-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 data-testid="map-pin-card-title" className="min-w-0 break-words text-sm font-semibold">
            {card.title}
          </h2>
          {kindName && (
            <p data-testid="map-pin-card-kind" className="min-w-0 text-muted-foreground">
              {kindName}
            </p>
          )}
        </div>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t.map_card_close(card.title)}
          data-testid="map-pin-card-close"
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      {hidden && (
        <p data-testid="map-pin-card-hidden" className="flex min-w-0 items-start gap-1.5 text-muted-foreground">
          <EyeOff className="mt-0.5 size-3 shrink-0" />
          <span className="min-w-0 break-words">{t.map_card_hidden}</span>
        </p>
      )}
      {card.certainty && (
        // In the words of its page's Possible sites (`certaintyWords`).
        <p
          data-testid="map-pin-card-certainty"
          data-level={card.certainty.level}
          data-by={card.certainty.by_user ? "user" : "list"}
          className="min-w-0 break-words text-muted-foreground"
        >
          {t.sites.sure_of(certaintyWords(t.sites, card.certainty))}
        </p>
      )}
      {sites}
      {card.dates.length > 0 && (
        <dl data-testid="map-pin-card-dates" className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-0.5">
          {card.dates.map((d) => (
            <div key={d.name} data-testid="map-pin-card-date" data-name={d.name} className="contents">
              <dt className="text-muted-foreground" title={d.name}>
                {propertyLabel(d.name, t)}
              </dt>
              <dd className="min-w-0 break-words">{d.text}</dd>
            </div>
          ))}
        </dl>
      )}
      {height && (
        <p data-testid="map-pin-card-height" className="min-w-0 text-muted-foreground">
          {t.map_card_height(fmt.number(height.metres), height.side)}
        </p>
      )}
      {children}
      <div className="flex min-w-0 flex-wrap gap-1">
        <Button
          size="sm"
          variant="outline"
          data-testid="map-pin-card-open"
          className="h-auto min-h-8 min-w-0 whitespace-normal text-xs"
          onClick={onOpenHub}
        >
          <FileText />
          {t.map_card_open_hub}
        </Button>
        {onMeasure && (
          <Button
            size="sm"
            variant="outline"
            data-testid="map-pin-card-measure"
            className="h-auto min-h-8 min-w-0 whitespace-normal text-xs"
            onClick={onMeasure}
          >
            <Ruler />
            {t.map_card_measure}
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * Stand `el` beside the point `at` on the Map, as a card (`cardPlace`), again
 * on every frame the Map moves; as a sheet, leave it on the bottom edge and
 * move the point into the Map above it when it would be covered. The Place's
 * card and a Cluster's list share it.
 */
export function useCardPlacement(
  el: RefObject<HTMLElement | null>,
  { map, at, sheet, marks = 0 }: { map: MlMap; at: LatLon; sheet: boolean; marks?: number },
) {
  const [lat, lon] = at;
  // Beside its pin, again on every frame the Map moves. As a sheet it has no
  // place of its own: its classes stand it on the bottom edge.
  useLayoutEffect(() => {
    const box = el.current;
    if (!box) return;
    if (sheet) {
      box.style.left = box.style.top = box.style.maxHeight = "";
      return;
    }
    const place = () => {
      const p = map.project([lon, lat]);
      const c = map.getContainer();
      // Its own height, unclamped: what it would take, were there room.
      const h = box.scrollHeight + (box.offsetHeight - box.clientHeight);
      const { left, top, maxHeight } = cardPlace(p, { w: c.clientWidth, h: c.clientHeight }, { w: box.offsetWidth, h }, marks);
      box.style.left = `${left}px`;
      box.style.top = `${top}px`;
      box.style.maxHeight = `${maxHeight}px`;
    };
    place();
    // Again as it fills in and grows.
    const ro = new ResizeObserver(place);
    ro.observe(box);
    map.on("move", place);
    map.on("resize", place);
    return () => {
      ro.disconnect();
      map.off("move", place);
      map.off("resize", place);
    };
  }, [map, lat, lon, sheet, marks]);

  // As a sheet: the pin is moved into the Map above it when it would be
  // covered, at opening and as the sheet grows.
  useLayoutEffect(() => {
    const box = el.current;
    if (!box || !sheet) return;
    const uncover = () => {
      const p = map.project([lon, lat]);
      // The measure stands just above it (MapMeasure).
      const measure = box.parentElement?.querySelector<HTMLElement>("[data-testid=map-measure]");
      const covered = box.offsetHeight + (measure?.offsetHeight ?? 0);
      const free = map.getContainer().clientHeight - covered;
      if (p.y > CARD_GAP * 2 && p.y < free - CARD_GAP * 2) return;
      // Its pin in the middle of what is left free.
      map.easeTo({ center: [lon, lat], offset: [0, -covered / 2], duration: 300 });
    };
    // A ResizeObserver reports once at the start: that is the opening.
    const ro = new ResizeObserver(uncover);
    ro.observe(box);
    return () => ro.disconnect();
  }, [map, lat, lon, sheet]);
}
