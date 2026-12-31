// The strip at the top of the Map while it shows the Places of a page
// (#563, spec #561): "Places of Acts 16", how many of them have no position
// (a button that lists them, each opening its Hub), and ✕, which leaves.
// It wraps on a phone rather than pushing the Map wider.
import { useState } from "react";
import { MapPin, X } from "lucide-react";
import { useFormat, useT } from "@/i18n";
import { IconButton } from "@/components/IconButton";
import { Button } from "@/components/ui/button";

export interface MapPlacesOfProps {
  title: string;
  /** The page's Places with neither a position nor a Border, in the page's order. */
  unplaced: { id: string; title: string }[];
  /** None of the page's Places is on the Map: the view stayed where it was. */
  none: boolean;
  onOpen: (id: string) => void;
  onClose: () => void;
}

export function MapPlacesOf({ title, unplaced, none, onOpen, onClose }: MapPlacesOfProps) {
  const t = useT();
  const fmt = useFormat();
  const [listed, setListed] = useState(false);
  return (
    <div
      data-testid="map-places-of"
      className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b bg-muted/50 py-1 pr-1 pl-3 text-sm"
    >
      <MapPin aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <span data-testid="map-places-of-title" className="min-w-0 font-medium break-words">
        {t.map_places_of(title)}
      </span>
      {unplaced.length > 0 && (
        <Button
          size="sm"
          variant="ghost"
          data-testid="map-places-unplaced"
          aria-expanded={listed}
          className="min-h-8 h-auto min-w-0 whitespace-normal text-muted-foreground"
          onClick={() => setListed(!listed)}
        >
          {none ? t.map_places_unplaced_all : t.map_places_unplaced(fmt.number(unplaced.length))}
        </Button>
      )}
      <IconButton label={t.map_places_close} data-testid="map-places-close" className="ml-auto" onClick={onClose}>
        <X />
      </IconButton>
      {listed && unplaced.length > 0 && (
        <ul data-testid="map-places-unplaced-list" className="flex max-h-40 min-w-0 basis-full flex-wrap gap-1 overflow-y-auto pb-1">
          {unplaced.map((p) => (
            <li key={p.id} className="min-w-0">
              <Button
                size="sm"
                variant="outline"
                data-testid="map-places-unplaced-item"
                className="min-h-8 h-auto min-w-0 whitespace-normal"
                onClick={() => onOpen(p.id)}
              >
                {p.title}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
