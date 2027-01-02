// A card over the whole screen (Map cards, spec #627; Timeline cards, spec
// #628): the same filters as on the page, in a modal layer with its title and
// a Close button, closed with that button, Escape or Back (`useBackToClose`).
// The page under it stays where it was, the card on it too, and closing it,
// however it closes, gives the focus back to the card's Enlarge.
import { createContext, useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Expand, X } from "lucide-react";
import { useBackToClose } from "@/hooks/useBackToClose";
import { IconButton } from "@/components/IconButton";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";

/**
 * The enlarged card's layer, for what its view draws above itself (a
 * Timeline's Cluster list): the rest of the page is inert meanwhile, so
 * nothing drawn outside the layer can be reached. Null on the page.
 */
export const EnlargedLayer = createContext<HTMLElement | null>(null);

/**
 * Whether a card is enlarged, its Enlarge button's ref, and how to open and
 * close it. Closed, however it closes, the focus goes back to Enlarge.
 */
export function useEnlarge() {
  const [enlarged, setEnlarged] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const layer = useBackToClose(enlarged, setEnlarged);
  const wasEnlarged = useRef(false);
  useEffect(() => {
    if (enlarged) wasEnlarged.current = true;
    else if (wasEnlarged.current) {
      wasEnlarged.current = false;
      button.current?.focus({ preventScroll: true });
    }
  }, [enlarged]);
  return { enlarged, button, open: layer.open, close: layer.close };
}

/** A card's Enlarge: top right of the box its view fills, above what lies over that view. */
export function EnlargeButton({ testid, onClick, ref }: { testid: string; onClick: () => void; ref: React.Ref<HTMLButtonElement> }) {
  const t = useT();
  return (
    <IconButton
      ref={ref}
      label={t.dashboard.enlarge}
      variant="outline"
      className="absolute top-2 right-2 z-[1001] bg-background/90 shadow-sm"
      data-testid={testid}
      onClick={onClick}
    >
      <Expand />
    </IconButton>
  );
}

/**
 * The enlarged card: `children` fill the screen under a line with `title`
 * and Close. `busy` says whether Escape is the view's own now (a Map's
 * Place card, a Timeline's pick), looked at in the box holding `children`.
 */
export function EnlargedCard({
  testid,
  title,
  busy,
  onClose,
  children,
}: {
  testid: string;
  title: string;
  busy?: (body: HTMLElement) => boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const t = useT();
  const titleId = useId();
  const root = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement | null>(null);
  const [layer, setLayer] = useState<HTMLDivElement | null>(null);
  const bodyRef = useCallback((el: HTMLDivElement | null) => {
    body.current = el;
    setLayer(el);
  }, []);
  const close = useRef<HTMLButtonElement>(null);
  const onCloseNow = useRef(onClose);
  onCloseNow.current = onClose;
  const busyNow = useRef(busy);
  busyNow.current = busy;
  // Modal: the rest of the page can be neither reached nor read meanwhile.
  useEffect(() => {
    const layer = root.current;
    if (!layer) return;
    const others = [...document.body.children].filter((el) => el !== layer && !el.hasAttribute("inert"));
    for (const el of others) el.setAttribute("inert", "");
    close.current?.focus();
    return () => {
      for (const el of others) el.removeAttribute("inert");
    };
  }, []);
  // Escape closes it, unless the view wants it for itself. Heard first, so a
  // layer left open under it (the Enlarge tooltip) never takes it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (body.current && busyNow.current?.(body.current)) return;
      e.preventDefault();
      e.stopPropagation();
      onCloseNow.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  return createPortal(
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid={`${testid}-enlarged`}
      className="fixed inset-0 z-50 flex min-w-0 flex-col bg-background pt-[var(--safe-top)] pr-[var(--safe-right)] pb-[var(--safe-bottom)] pl-[var(--safe-left)] text-foreground"
    >
      <header className="flex min-h-11 min-w-0 shrink-0 items-center gap-2 border-b px-3 py-1">
        <h2 id={titleId} className="min-w-0 flex-1 truncate text-sm font-medium">
          {title}
        </h2>
        <Button
          ref={close}
          type="button"
          variant="ghost"
          size="sm"
          className="h-auto min-h-8 shrink-0 whitespace-normal"
          data-testid={`${testid}-enlarged-close`}
          onClick={() => onCloseNow.current()}
        >
          <X />
          {t.dashboard.enlarged_close}
        </Button>
      </header>
      <div ref={bodyRef} className="relative min-h-0 min-w-0 flex-1">
        <EnlargedLayer value={layer}>{children}</EnlargedLayer>
      </div>
    </div>,
    document.body,
  );
}
