// A Cluster's list on the Map (PLAN §48): what a click on a Cluster opens when
// its pins still overlap at the closest zoom, so zooming cannot part them. It
// names every Place the Cluster stands for, the most-mentioned first; choosing
// one opens its card. It stands beside the Cluster as the card does, and on a
// phone it is a sheet from the bottom; a long list scrolls.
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
  id: string;
  title: string;
  /** Its kind's name, in the app's language; null for a Place with none. */
  kind: string | null;
}

export interface MapClusterListProps {
  map: MlMap;
  /** Where the Cluster stands. */
  at: LatLon;
  /** The Place it is named after. */
  lead: string;
  items: ClusterListItem[];
  /** A sheet from the bottom (a phone), else beside the Cluster. */
  sheet: boolean;
  /** Opened from the keyboard: the first Place takes the focus. */
  focus: boolean;
  onChoose: (id: string) => void;
  onClose: () => void;
}

export function MapClusterList({ map, at, lead, items, sheet, focus, onChoose, onClose }: MapClusterListProps) {
  const t = useT();
  const el = useRef<HTMLDivElement>(null);
  useCardPlacement(el, { map, at, sheet });

  const focusAtOpen = useRef(focus);
  useLayoutEffect(() => {
    if (focusAtOpen.current) el.current?.querySelector<HTMLElement>("[data-testid=map-cluster-item]")?.focus({ preventScroll: true });
  }, []);

  return (
    <div
      ref={el}
      role="dialog"
      aria-label={t.map_cluster_list(lead)}
      tabIndex={-1}
      data-testid="map-cluster-list"
      data-layout={sheet ? "sheet" : "card"}
      className={
        "absolute z-[1001] flex min-w-0 flex-col gap-2 bg-popover p-3 text-xs text-popover-foreground outline-none " +
        (sheet
          ? "thin-scroll inset-x-0 bottom-0 max-h-[50dvh] overflow-auto rounded-t-xl border-t shadow-[0_-4px_12px_rgb(0_0_0/0.08)]"
          : "thin-scroll w-64 max-w-[calc(100%-1rem)] max-h-[calc(100%-1rem)] overflow-auto rounded-md border shadow-md")
      }
    >
      <div className="flex min-w-0 items-start gap-1">
        <h2 className="min-w-0 flex-1 break-words text-sm font-semibold">{t.map_cluster_list(lead)}</h2>
        <Button size="icon-sm" variant="ghost" aria-label={t.map_cluster_close} data-testid="map-cluster-list-close" onClick={onClose}>
          <X />
        </Button>
      </div>
      <ul className="flex min-w-0 flex-col">
        {items.map((it) => (
          <li key={it.id} className="min-w-0">
            <button
              type="button"
              data-testid="map-cluster-item"
              data-id={it.id}
              className="flex w-full min-w-0 flex-col items-start rounded px-1.5 py-1 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
              onClick={() => onChoose(it.id)}
            >
              <span className="min-w-0 break-words font-medium">{it.title}</span>
              {it.kind && <span className="min-w-0 break-words text-muted-foreground">{it.kind}</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
