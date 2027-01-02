// A Cluster's list on the Map (PLAN §48): what a click on a Cluster opens when
// its pins still overlap at the closest zoom, so zooming cannot part them. It
// names every Place the Cluster stands for, the most-mentioned first; choosing
// one opens its card. In a Period, the Cluster's one Event mark opens it too,
// listing the Events of its Places, each with its Place. It stands beside the
// Cluster as the card does, and on a phone it is a sheet from the bottom; a
// long list scrolls.
//
// The Map owns it: which Cluster, closing it (✕, Escape, empty land), and the
// focus once it closes.
import { useLayoutEffect, useRef } from "react";
import { X } from "lucide-react";
import type { MlMap } from "@/lib/maplibre";
import type { LatLon } from "@/lib/map";
import { useT } from "@/i18n";
import { Button } from "@/components/ui/button";
import { useCardPlacement } from "@/components/MapPinCard";

export interface ClusterListItem {
  /** The Place's id, or the Event's. */
  id: string;
  title: string;
  /** The line under it: a Place's kind, in the app's language, or an Event's Place; null for none. */
  sub: string | null;
  /** An Event's: the Place it is listed for. */
  place?: string;
}

export interface MapClusterListProps {
  map: MlMap;
  /** Where the Cluster stands. */
  at: LatLon;
  /** Its heading, and the name it is read out by. */
  title: string;
  /** The Events of its Places rather than the Places themselves. */
  events?: boolean;
  items: ClusterListItem[];
  /** A sheet from the bottom (a phone), else beside the Cluster. */
  sheet: boolean;
  /** Opened from the keyboard: the first Place takes the focus. */
  focus: boolean;
  onChoose: (item: ClusterListItem) => void;
  onClose: () => void;
  /** It goes with the focus still in it: the Map moves the focus on (Keyboard focus, CLAUDE.md). */
  onGoneWithFocus?: () => void;
}

export function MapClusterList({ map, at, title, events = false, items, sheet, focus, onChoose, onClose, onGoneWithFocus }: MapClusterListProps) {
  const t = useT();
  const el = useRef<HTMLDivElement>(null);
  useCardPlacement(el, { map, at, sheet });

  const row = events ? "map-cluster-event" : "map-cluster-item";
  const focusAtOpen = useRef(focus);
  useLayoutEffect(() => {
    if (focusAtOpen.current) el.current?.querySelector<HTMLElement>(`[data-testid=${row}]`)?.focus({ preventScroll: true });
  }, [row]);
  // Run as it unmounts, before its box leaves the page: the focus is still in it then.
  const gone = useRef(onGoneWithFocus);
  gone.current = onGoneWithFocus;
  useLayoutEffect(() => {
    const box = el.current;
    return () => {
      if (box?.contains(document.activeElement)) gone.current?.();
    };
  }, []);

  return (
    <div
      ref={el}
      role="dialog"
      aria-label={title}
      tabIndex={-1}
      data-testid="map-cluster-list"
      data-list={events ? "events" : "places"}
      data-layout={sheet ? "sheet" : "card"}
      className={
        "absolute z-[1001] flex min-w-0 flex-col gap-2 bg-popover p-3 text-xs text-popover-foreground outline-none " +
        (sheet
          ? "thin-scroll inset-x-0 bottom-0 max-h-[min(50dvh,100%)] overflow-auto rounded-t-xl border-t shadow-[0_-4px_12px_rgb(0_0_0/0.08)]"
          : "thin-scroll w-64 max-w-[calc(100%-1rem)] max-h-[calc(100%-1rem)] overflow-auto rounded-md border shadow-md")
      }
    >
      <div className="flex min-w-0 items-start gap-1">
        <h2 className="min-w-0 flex-1 break-words text-sm font-semibold">{title}</h2>
        <Button size="icon-sm" variant="ghost" aria-label={t.map_cluster_close} data-testid="map-cluster-list-close" onClick={onClose}>
          <X />
        </Button>
      </div>
      <ul className="flex min-w-0 flex-col">
        {items.map((it, i) => (
          // An Event of two of the Places is there once for each; a link written twice, twice.
          <li key={`${i}:${it.id}`} className="min-w-0">
            <button
              type="button"
              data-testid={row}
              data-id={it.id}
              data-place={it.place}
              className="flex w-full min-w-0 flex-col items-start rounded px-1.5 py-1 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => onChoose(it)}
            >
              <span className="min-w-0 break-words font-medium">{it.title}</span>
              {it.sub && <span className="min-w-0 break-words text-muted-foreground">{it.sub}</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
