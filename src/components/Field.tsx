import type { ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import { cn } from "cn";

/** Small uppercase heading used for panel sections and form labels. */
export function PanelTitle({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("text-[11px] font-semibold tracking-wider text-muted-foreground uppercase", className)}>{children}</div>;
}

/** A labelled form control. Wraps the control in a <label> so clicking the caption focuses it. */
export function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn("grid gap-1.5", className)}>
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

/**
 * Why what was typed in a field was refused, on its own line under the field.
 * It wraps rather than widening its row (CLAUDE.md, Locales) and is announced
 * as it appears; give the field `aria-invalid` and point its
 * `aria-describedby` at `id` while it shows.
 */
export function FieldError({ id, children, testId }: { id: string; children: ReactNode; testId: string }) {
  return (
    <p id={id} role="alert" className="flex w-full min-w-0 items-start gap-1 text-xs text-destructive" data-testid={testId}>
      <CircleAlert className="mt-px size-3.5 shrink-0" aria-hidden />
      <span className="min-w-0">{children}</span>
    </p>
  );
}
