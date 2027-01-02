import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import { anchorGone } from "@/lib/anchorGone";

/**
 * Touch-sized in the phone Sheet, like the calendar's days; the Popover's
 * compact size from `md` up (the Sheet's breakpoint, `useIsMobile`). Every
 * control inside a picker takes it, as a least height so a long label wraps.
 * The two below are the same sizes for controls whose height is fixed;
 * Tailwind reads class names from the source, so each is written out whole.
 */
export const TOUCH_TARGET = "min-h-10 md:min-h-8";
/** `TOUCH_TARGET` as a fixed height, for a text Input. */
export const TOUCH_TARGET_INPUT = "h-10 md:h-8";
/** `TOUCH_TARGET` as a Select trigger's height, overriding its fixed one. */
export const TOUCH_TARGET_TRIGGER = "data-[size=default]:h-10 md:data-[size=default]:h-8";

/**
 * Escape inside a picker's which-place question (`PlaceQuestion`, PLAN §43)
 * closes only the question, which puts the focus back in the search: the
 * layer listens on the document before the question's own handler runs, so it
 * is told to stay open here.
 */
function keepForQuestion(e: KeyboardEvent) {
  if (e.target instanceof Element && e.target.closest("[data-testid=place-question]")) e.preventDefault();
}

/**
 * The button beside a text field that opens a picker, and what it opens in:
 * a Popover beside the field on a desktop, a bottom Sheet at phone width.
 * Shared by every picker (the Date picker, the calendar date picker); the
 * picker itself is `children`, the same in both.
 *
 * Test ids: the button is `${testId}-open` (a custom `trigger` brings its
 * own), the open picker `${testId}` with `data-shell="popover" | "sheet"`.
 */
export function PickerShell({
  label,
  icon,
  trigger: customTrigger,
  testId,
  open,
  onOpenChange,
  disabled,
  triggerless,
  anchor,
  onCloseAutoFocus,
  className,
  children,
}: {
  /** Names the button for screen readers and titles the picker. */
  label: string;
  /** The button's icon. */
  icon?: ReactNode;
  /**
   * A button of the caller's own in place of the icon button (the Family
   * section's "Choose…", "Add child"): it opens the same Popover or Sheet.
   */
  trigger?: ReactNode;
  testId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  disabled?: boolean;
  /**
   * No button: the picker is opened by something else (a menu, a Command)
   * and only `open` shows it. On a desktop it stands beside `anchor` when
   * there is one (the row whose menu opened it), otherwise near the top of
   * the window, where a dialog would.
   */
  triggerless?: boolean;
  /**
   * With `triggerless`, on a desktop: the element the picker opens beside,
   * to its right with top edges level, shifted to stay inside the window.
   * If it leaves the sidebar while the picker is open (sync removes the row,
   * its group folds, the sidebar collapses), the picker closes through
   * `onOpenChange(false)`. A phone ignores it (the bottom Sheet).
   */
  anchor?: HTMLElement;
  /**
   * Once the closed picker has let go of the focus (the Sheet's focus trap
   * and the Popover's both hand it back here): prevent the event to put it
   * somewhere else than the button that opened it.
   */
  onCloseAutoFocus?: (e: Event) => void;
  /** For the picker's content box. */
  className?: string;
  children: ReactNode;
}) {
  const mobile = useIsMobile();
  // Counts the openings, and keys what the picker holds by it. Opened again
  // while it is still closing, the box on its way out is kept: what is in it
  // starts afresh all the same, or the last search is typed on to.
  const [opening, setOpening] = useState({ open, count: 0 });
  if (opening.open !== open) setOpening({ open, count: opening.count + (open ? 1 : 0) });
  const content = <Fragment key={opening.count}>{children}</Fragment>;
  const beside = useMemo(() => (triggerless && anchor ? { current: anchor } : null), [triggerless, anchor]);
  const closeRef = useRef(onOpenChange);
  closeRef.current = onOpenChange;
  // Close once the row it stands beside has gone, checked each frame while
  // open: a removal, a fold and the sidebar sliding away all show here first.
  const watched = !mobile && open ? beside?.current : undefined;
  useEffect(() => {
    if (!watched) return;
    let frame = 0;
    const check = () => {
      if (anchorGone(watched, { width: document.documentElement.clientWidth })) closeRef.current(false);
      else frame = requestAnimationFrame(check);
    };
    frame = requestAnimationFrame(check);
    return () => cancelAnimationFrame(frame);
  }, [watched]);
  const trigger = customTrigger ?? (
    <Button
      type="button"
      variant="ghost"
      size={mobile ? "icon" : "icon-sm"}
      className="shrink-0"
      aria-label={label}
      title={label}
      disabled={disabled}
      data-testid={`${testId}-open`}
    >
      {icon}
    </Button>
  );
  if (mobile) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        {!triggerless && <SheetTrigger asChild>{trigger}</SheetTrigger>}
        <SheetContent
          side="bottom"
          data-testid={testId}
          data-shell="sheet"
          onFocusOutside={triggerless ? (e) => e.preventDefault() : undefined}
          onEscapeKeyDown={keepForQuestion}
          onCloseAutoFocus={onCloseAutoFocus}
          className={cn(
            "gap-2 pr-[calc(var(--safe-right)+1rem)] pb-[calc(var(--safe-bottom)+1.5rem)] pl-[calc(var(--safe-left)+1rem)]",
            className,
          )}
        >
          <SheetHeader className="min-w-0 px-0 pb-0">
            <SheetTitle>{label}</SheetTitle>
            <SheetDescription className="sr-only">{label}</SheetDescription>
          </SheetHeader>
          {content}
        </SheetContent>
      </Sheet>
    );
  }
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      {!triggerless ? (
        <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      ) : beside ? (
        <PopoverAnchor virtualRef={beside} />
      ) : (
        <PopoverAnchor className="pointer-events-none fixed top-24 left-1/2 size-0" />
      )}
      <PopoverContent
        side={beside ? "right" : undefined}
        align={beside ? "start" : triggerless ? "center" : "end"}
        collisionPadding={beside ? 8 : undefined}
        // Opened from a menu, whose closing hands focus back to its own
        // button: that is not the person leaving the picker.
        onFocusOutside={triggerless ? (e) => e.preventDefault() : undefined}
        onEscapeKeyDown={keepForQuestion}
        onCloseAutoFocus={onCloseAutoFocus}
        // Opened from a modal dialog, it stands outside it: the dialog's scroll
        // lock, which listens on the document, would keep its list from scrolling.
        onWheel={(e) => e.stopPropagation()}
        onTouchMove={(e) => e.stopPropagation()}
        data-testid={testId}
        data-shell="popover"
        className={cn("w-80 max-w-[calc(100vw-2rem)]", className)}
      >
        <PopoverTitle className="sr-only">{label}</PopoverTitle>
        {content}
      </PopoverContent>
    </Popover>
  );
}
