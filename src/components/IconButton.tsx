import type { ComponentProps } from "react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/**
 * A remove or clear × beside a chip or a row: a finger-sized hit area on a
 * phone (as `TOUCH_TARGET`), the glyph at its desktop size; always shown,
 * never on hover.
 */
export const REMOVE_BUTTON = "size-10 shrink-0 text-muted-foreground md:size-6";

type Props = ComponentProps<typeof Button> & { label: string; shortcut?: string };

/** Icon-only ghost button with an accessible name and a tooltip. */
export function IconButton({ label, shortcut, children, variant = "ghost", size = "icon-sm", ...props }: Props) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" variant={variant} size={size} aria-label={label} {...props}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        {label}
        {shortcut && <span className="ml-2 opacity-70">{shortcut}</span>}
      </TooltipContent>
    </Tooltip>
  );
}
