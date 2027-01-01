// The Map's Journeys button and the list it opens (PLAN §19.3): each Journey
// with its Dates, switched on to draw its route in its own colour, several at
// once. A Journey added Places rather than hiding any, so it was never a filter
// and has left the Map's filters.
//
// Each row is an `<li>` holding the switch and, beside it, Follow: the list
// closes and the Map follows that Journey Stop to Stop (MapFollowPanel). The
// Journey followed is drawn until the panel closes, so its switch stays on.
import { useRef, useState } from "react";
import { Footprints, Plus, Route } from "lucide-react";
import { useT } from "@/i18n";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

/** One row of the list. */
export interface JourneyRow {
  id: string;
  title: string;
  /** Its `start` and `end` as written (`journeyDates`), or null. */
  dates: string | null;
  /** The CSS variable of the colour its route is drawn in (`routeToken`). */
  token: string;
}

export function MapJourneys({
  journeys,
  total,
  selected,
  followed,
  onChange,
  onNew,
  onFollow,
}: {
  /** The Journeys the Period keeps, in the order they keep their colours. */
  journeys: JourneyRow[];
  /** How many Journeys the Vault holds, whatever the Period. */
  total: number;
  /** The ids of the Journeys drawn. */
  selected: string[];
  /** The id of the Journey followed, or null: its switch is on and cannot be turned off. */
  followed: string | null;
  onChange: (ids: string[]) => void;
  /** Start a new Journey: the list closes and the New dialog takes the focus. */
  onNew: () => void;
  /** Follow this Journey: the list closes and the panel that opens takes the focus. */
  onFollow: (id: string) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  // Closed by Follow: the focus goes to the panel, not back to the button.
  const following = useRef(false);
  const on = new Set(selected);
  const drawn = journeys.filter((j) => on.has(j.id)).length;
  const toggle = (id: string) => {
    if (id === followed) return;
    onChange(on.has(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          size="sm"
          variant="outline"
          data-testid="map-journeys"
          data-active={drawn}
          aria-label={t.map_journeys}
          title={t.map_journeys}
        >
          <Route />
          {/* Icon-only in a header under 40rem, on a phone or in a Pane beside
              another, so Open in other Pane and Close Pane keep their room. */}
          <span className="hidden @min-[40rem]/view-header:inline">{t.map_journeys}</span>
          {drawn > 0 && (
            <Badge variant="secondary" className="ml-0.5 h-4 min-w-4 px-1 tabular-nums">
              {drawn}
            </Badge>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        data-testid="map-journeys-list"
        aria-label={t.map_journeys}
        onCloseAutoFocus={(e) => {
          if (following.current) e.preventDefault();
          following.current = false;
        }}
        className="flex max-h-[80vh] w-80 max-w-[calc(100vw-2rem)] flex-col gap-2 overflow-y-auto"
      >
        {total === 0 ? (
          <>
            <p data-testid="map-journeys-empty" className="min-w-0 text-sm break-words text-muted-foreground">
              {t.map_journeys_empty}
            </p>
            <Button
              size="sm"
              variant="outline"
              data-testid="map-journeys-new"
              className="h-auto min-h-8 justify-start self-start whitespace-normal"
              onClick={onNew}
            >
              <Plus />
              <span className="min-w-0">{t.new_type.journey}</span>
            </Button>
          </>
        ) : (
          <>
            <p className="min-w-0 text-xs break-words text-muted-foreground">
              {journeys.length === 0 ? t.map_journeys_none_in_period : t.map_journeys_hint}
            </p>
            <ul className="grid min-w-0 gap-1">
              {journeys.map((j) => (
                <li key={j.id} className="flex min-w-0 items-stretch gap-1">
                  <button
                    type="button"
                    data-testid="map-journey"
                    data-id={j.id}
                    aria-pressed={on.has(j.id)}
                    aria-disabled={j.id === followed || undefined}
                    onClick={() => toggle(j.id)}
                    className={cn(
                      "flex min-w-0 flex-1 items-start gap-2 rounded-md border px-2 py-1.5 text-left text-sm outline-none",
                      "hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50",
                      on.has(j.id) ? "border-primary/60 bg-accent/60" : "border-transparent",
                    )}
                  >
                    <span
                      data-testid="map-journey-swatch"
                      data-token={j.token}
                      aria-hidden
                      className={cn("mt-2 h-0.5 w-4 shrink-0 rounded-full", !on.has(j.id) && "opacity-40")}
                      style={{ background: `var(${j.token})` }}
                    />
                    <span className="grid min-w-0 flex-1">
                      <span data-testid="map-journey-title" className="min-w-0 break-words">
                        {j.title}
                      </span>
                      {j.dates && (
                        <span data-testid="map-journey-dates" className="min-w-0 text-xs break-words text-muted-foreground">
                          {j.dates}
                        </span>
                      )}
                    </span>
                  </button>
                  <Button
                    size="sm"
                    variant="ghost"
                    data-testid="map-journey-follow"
                    data-id={j.id}
                    title={t.map_follow_label(j.title)}
                    aria-label={t.map_follow_label(j.title)}
                    className="h-auto min-h-8 shrink-0 self-center whitespace-normal"
                    onClick={() => {
                      following.current = true;
                      setOpen(false);
                      onFollow(j.id);
                    }}
                  >
                    <Footprints />
                    <span className="min-w-0">{t.map_follow}</span>
                  </Button>
                </li>
              ))}
            </ul>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
