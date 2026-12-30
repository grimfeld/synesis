// The Map's panel (spec #533): Map type, Colour by and the legend together in
// one small card over the map's bottom-left corner (MapView places it). Open
// at first on a computer and closed on a phone, a button in its place while
// closed; each Device remembers which it prefers. Closing it, by ✕ or Escape,
// leaves the focus on that button; opening it puts the focus on its ✕.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { SlidersHorizontal, X } from "lucide-react";
import { useT } from "@/i18n";
import { Button } from "@/components/ui/button";

// The legend's key from before the panel: what a Device chose for it carries over.
const KEY = "synesis.mapLegend";

function initiallyOpen(): boolean {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "open") return true;
    if (v === "closed") return false;
  } catch {
    /* preference only */
  }
  return typeof window === "undefined" || window.innerWidth >= 640;
}

export function MapPanel({ children }: { children: ReactNode }) {
  const t = useT();
  const id = useId();
  const [open, setOpenState] = useState(initiallyOpen);
  // Where the focus goes once the panel has opened or closed, when a press moved it.
  const moveFocus = useRef(false);
  const opener = useRef<HTMLButtonElement>(null);
  const closer = useRef<HTMLButtonElement>(null);
  const setOpen = (b: boolean) => {
    moveFocus.current = true;
    setOpenState(b);
    try {
      localStorage.setItem(KEY, b ? "open" : "closed");
    } catch {
      /* preference only */
    }
  };
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    (open ? closer : opener).current?.focus({ preventScroll: true });
  }, [open]);

  if (!open)
    return (
      <Button
        ref={opener}
        size="sm"
        variant="outline"
        data-testid="map-panel-open"
        aria-expanded={false}
        aria-controls={id}
        className="pointer-events-auto h-auto min-h-8 bg-popover/95 shadow-md"
        onClick={() => setOpen(true)}
      >
        <SlidersHorizontal />
        {t.map_panel}
      </Button>
    );

  return (
    <section
      id={id}
      data-testid="map-panel"
      aria-label={t.map_panel}
      className="pointer-events-auto flex min-h-0 w-64 max-w-full flex-col gap-3 overflow-y-auto rounded-xl border bg-popover/95 p-3 text-popover-foreground shadow-md backdrop-blur-sm"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.defaultPrevented) return;
        e.preventDefault();
        setOpen(false);
      }}
    >
      <div className="flex min-w-0 items-center justify-between gap-2">
        <h2 className="min-w-0 text-xs font-semibold">{t.map_panel}</h2>
        <Button
          ref={closer}
          size="icon"
          variant="ghost"
          className="size-6 shrink-0"
          aria-label={t.map_panel_hide}
          aria-expanded={true}
          data-testid="map-panel-close"
          onClick={() => setOpen(false)}
        >
          <X />
        </Button>
      </div>
      {children}
    </section>
  );
}
