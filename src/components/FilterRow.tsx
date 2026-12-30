// The pieces of a view's filter row, shared by the Timeline's
// (`TimelineFilterRow`, PLAN §53) and the Map's (`MapFilterRow`, spec #533):
// a button per filter opening its choices, the active filters written out as
// entries with their own ✕, and Clear filters. What an entry reads as is the
// view's own (`timelineActive`, `mapActive`); how it looks, where the focus
// goes once it is removed and how the row lays out are here. On a phone the
// row is a Filter button opening a sheet with every filter (`FilterSheet`),
// and the entries on one line that scrolls sideways (`ActiveLine`).
import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { Filter, X } from "lucide-react";
import { cn } from "cn";
import { focusAfter, type ActiveFilter } from "@/lib/timelineActive";
import { useT } from "@/i18n";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

/** As tall as the screen leaves room for; many choices scroll inside it. */
export const FILTER_POPOVER =
  "thin-scroll max-h-(--radix-popover-content-available-height) max-w-[calc(100vw-1rem)] gap-2 overflow-y-auto";

/** One filter's button, its choices in a popover below it. */
export function FilterButton({
  testid,
  icon,
  label,
  onOpen,
  onClose,
  children,
}: {
  testid: string;
  icon: ReactNode;
  label: string;
  onOpen?: () => void;
  onClose?: () => void;
  children: ReactNode;
}) {
  return (
    <Popover onOpenChange={(open) => (open ? onOpen?.() : onClose?.())}>
      <PopoverTrigger asChild>
        <Button size="sm" variant="ghost" data-testid={testid} className="min-w-0">
          {icon}
          <span className="min-w-0">{label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" aria-label={label} className={FILTER_POPOVER}>
        {children}
      </PopoverContent>
    </Popover>
  );
}

/** A filter that is on or off, with no choices to open: pressed while on. */
export function FilterToggle({
  testid,
  icon,
  label,
  on,
  onChange,
}: {
  testid: string;
  icon: ReactNode;
  label: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <Button
      size="sm"
      variant={on ? "secondary" : "ghost"}
      data-testid={testid}
      data-on={on ? "true" : "false"}
      aria-pressed={on}
      className="min-w-0"
      onClick={() => onChange(!on)}
    >
      {icon}
      <span className="min-w-0">{label}</span>
    </Button>
  );
}

/**
 * One active filter, written out on the row with a way to remove it. Its name
 * is cut with an ellipsis when the row is short of room.
 */
export function FilterChip({
  testid,
  id,
  entry,
  icon,
  label,
  title,
  removeTestid = `${testid}-remove`,
  removeLabel,
  className,
  onRemove,
  children,
}: {
  testid: string;
  id: string;
  /** Its key in the row, by which the focus finds it. */
  entry?: string;
  icon: ReactNode;
  label: string;
  /** The full text, when `className` cuts it. */
  title?: string;
  removeTestid?: string;
  /** What the ✕ does, when it is not to remove `label`. */
  removeLabel?: string;
  className?: string;
  onRemove: () => void;
  /** In place of the plain label: a button that opens something. */
  children?: ReactNode;
}) {
  const t = useT();
  return (
    <span
      data-testid={testid}
      data-id={id}
      data-entry={entry}
      className={cn(
        "inline-flex min-w-0 max-w-full items-center gap-1 rounded-full border bg-secondary py-0.5 pl-2 pr-0.5 text-secondary-foreground",
        className,
      )}
    >
      <span className="shrink-0 [&_svg]:size-3">{icon}</span>
      {children ?? (
        <span className="min-w-0 truncate" title={title}>
          {label}
        </span>
      )}
      <button
        type="button"
        data-testid={removeTestid}
        data-remove
        aria-label={removeLabel ?? t.period_remove(label)}
        onClick={onRemove}
        className="shrink-0 rounded-full p-0.5 hover:bg-accent"
      >
        <X className="size-3" />
      </button>
    </span>
  );
}

/** How an entry of one kind looks, and the button that takes the focus once it is the last one gone. */
export interface EntryLook {
  testid: string;
  icon: ReactNode;
  button: string;
}

/** The selector of what holds `data-testid` `id`. */
export const byTestid = (id: string) => `[data-testid="${id}"]`;

/**
 * Where the focus goes once the next render has taken away what holds it,
 * looked for inside `root`.
 */
export function useRowFocus(root: RefObject<HTMLElement | null>) {
  const next = useRef<string | null>(null);
  useLayoutEffect(() => {
    const target = next.current;
    if (!target) return;
    next.current = null;
    root.current?.querySelector<HTMLElement>(target)?.focus();
  });
  return {
    /** After the next render, focus what `selector` finds. */
    later: (selector: string) => {
      next.current = selector;
    },
    /** Before `entry` goes: the next entry's ✕ takes the focus, else what `button` finds. */
    past: <K extends string>(entries: ActiveFilter<K>[], entry: ActiveFilter<K>, button: string) => {
      const after = focusAfter(entries, entry.key);
      next.current = after ? `[data-entry="${CSS.escape(after)}"] [data-remove]` : button;
    },
  };
}

/** The active filters as chips, each with its ✕; `inner` is in place of an entry's plain label. */
export function FilterEntries<K extends string>({
  entries,
  look,
  onRemove,
  inner,
  removeLabel,
}: {
  entries: ActiveFilter<K>[];
  look: Record<K, EntryLook>;
  onRemove: (entry: ActiveFilter<K>) => void;
  inner?: (entry: ActiveFilter<K>) => ReactNode;
  removeLabel?: (entry: ActiveFilter<K>) => string | undefined;
}) {
  return entries.map((e) => {
    const { testid, icon } = look[e.kind];
    return (
      <FilterChip
        key={e.key}
        entry={e.key}
        testid={testid}
        id={e.value}
        icon={icon}
        label={e.text}
        title={e.text}
        removeTestid={e.kind === "period" ? "period-clear" : undefined}
        removeLabel={removeLabel?.(e)}
        className="max-w-[min(14rem,100%)] shrink-0 [&_[data-remove]]:p-1.5"
        onRemove={() => onRemove(e)}
      >
        {e.kind === "period" ? (
          <span data-testid="period-text" className="min-w-0 truncate tabular-nums" title={e.text}>
            {e.text}
          </span>
        ) : (
          inner?.(e)
        )}
      </FilterChip>
    );
  });
}

/** Clear filters, which takes every entry away. */
export function ClearFilters({ testid, onClick }: { testid: string; onClick: () => void }) {
  const t = useT();
  return (
    <Button size="sm" variant="ghost" data-testid={testid} className="min-w-0 justify-start" onClick={onClick}>
      <X />
      {t.tl_filter_clear}
    </Button>
  );
}

/** What the Period leaves out for having no Date, shown only while a Period is set. */
export function UndatedNote({ shown, undated, phone }: { shown: boolean; undated: number; phone?: boolean }) {
  const t = useT();
  if (!shown || undated <= 0) return null;
  return (
    <span
      data-testid="period-undated"
      className={phone ? "shrink-0 whitespace-nowrap text-muted-foreground" : "min-w-0 text-muted-foreground"}
    >
      {t.period_undated(undated)}
    </span>
  );
}

/** The row on a computer: its buttons, then the entries, wrapping onto more lines as they grow. */
export const FILTER_ROW =
  "flex min-w-0 shrink-0 flex-wrap items-center gap-x-1.5 gap-y-1 border-b px-3 py-1.5 text-xs";

/** The row on a phone: its buttons, then the entries on one line. */
export const PHONE_ROW = "flex min-w-0 shrink-0 items-center gap-1 border-b px-2 py-1 text-xs";

/**
 * Filter on a phone: a button opening a sheet from the bottom with every
 * filter. The sheet itself takes the focus as it opens, not its first field,
 * which would open the keyboard; `sheet` is it, for what else hands it the
 * focus (Clear filters). Closed, it gives the focus back to its button.
 */
export function FilterSheet({
  testid,
  sheet,
  onOpenChange,
  children,
}: {
  /** The button's; the sheet's is `${testid}-sheet`. */
  testid: string;
  sheet: RefObject<HTMLDivElement | null>;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <Sheet onOpenChange={onOpenChange}>
      <SheetTrigger asChild>
        <Button size="sm" variant="ghost" data-testid={testid} className="shrink-0">
          <Filter />
          {t.tl_filter}
        </Button>
      </SheetTrigger>
      <SheetContent
        ref={sheet}
        side="bottom"
        data-testid={`${testid}-sheet`}
        aria-describedby={undefined}
        className="max-h-[85dvh] gap-0 rounded-t-xl outline-none"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          sheet.current?.focus();
        }}
      >
        <SheetHeader className="pb-2 pr-12">
          <SheetTitle>{t.tl_filter}</SheetTitle>
        </SheetHeader>
        <div className="thin-scroll flex min-h-0 flex-col gap-4 overflow-y-auto px-4 pb-4">{children}</div>
      </SheetContent>
    </Sheet>
  );
}

/** A part of the phone's sheet under its name. */
export function SheetSection({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

/** The active filters on a phone: one line that scrolls sideways, beside Filter. */
export function ActiveLine({ testid, children }: { testid: string; children: ReactNode }) {
  const t = useT();
  return (
    <div
      data-testid={testid}
      role="group"
      aria-label={t.tl_filter_active}
      className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-1 [scrollbar-width:none]"
    >
      {children}
    </div>
  );
}
