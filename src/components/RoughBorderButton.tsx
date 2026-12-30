import { useLayoutEffect, useRef, type RefObject } from "react";
import { Shapes } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { useRoughBorder } from "@/lib/roughBorders";

/**
 * Use a rough Border (PLAN §46), on the page of a region it is offered for.
 * Once used it is offered no more and the button goes: `next` gets the
 * keyboard focus if the button had it.
 */
export function RoughBorderButton({ id, next }: { id: string; next: RefObject<HTMLButtonElement | null> }) {
  const t = useT();
  const useRough = useRoughBorder();
  const ref = useRef<HTMLButtonElement>(null);
  const writing = useRef(false);
  useLayoutEffect(() => {
    const button = ref.current;
    // Runs before the button leaves the page, while it still has the focus.
    return () => {
      if (button && button === document.activeElement) next.current?.focus();
    };
  }, [next]);
  return (
    <Button
      ref={ref}
      size="sm"
      variant="outline"
      className="h-auto min-h-8"
      data-testid="hub-border-rough"
      onClick={(e) => {
        // WebKit does not focus a button that is clicked.
        e.currentTarget.focus();
        if (writing.current) return;
        writing.current = true;
        void useRough(id).finally(() => (writing.current = false));
      }}
    >
      <Shapes />
      {t.border_rough}
    </Button>
  );
}
