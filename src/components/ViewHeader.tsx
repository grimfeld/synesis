import type { ReactNode } from "react";
import { cn } from "cn";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { TutorialButton } from "@/components/TutorialPanel";
import { PaneButtons } from "@/components/Panes";
import { usePane } from "@/lib/store";
import { HistoryButtons } from "@/components/HistoryButtons";
import { useIsMobile } from "@/hooks/use-mobile";
import type { TutorialPlace } from "@/lib/tutorials";
import type { DeviceKind } from "@/lib/syncRules";

/**
 * Top bar shared by every whole-pane view: sidebar toggle, Back and Forward
 * in this Pane (spec #580), title, then any controls, then the view's
 * Tutorials behind a "?" (PLAN §25.1), then Open in other Pane and Close
 * Pane (PLAN §29). On a phone the separator, the view's
 * icon and Forward leave, so Back fits beside every control the view has.
 */
export function ViewHeader({ title, icon, children, className, tutorials, deviceKind }: { title?: ReactNode; icon?: ReactNode; children?: ReactNode; className?: string; tutorials?: TutorialPlace; deviceKind?: DeviceKind }) {
  const isMobile = useIsMobile();
  const pane = usePane();
  return (
    // A container, so a control can follow the header's width rather than the
    // screen's: a Pane beside another is as narrow as a phone. There the
    // header is tighter too, and wraps where its row does not fit (320px,
    // MIN_PANE, with Forward and the Pane's own buttons): a Pane does not
    // clip its header, so a button pushed past its end would slide under the
    // other Pane. On one row it looks the same, 48px high.
    // Its own stacking level, over the view's content and under the Pane
    // divider, the sidebar's rail, dialogs and sheets: a WebView may make a
    // container a stacking context, which would leave the Map's search
    // results under the map.
    <header
      className={cn(
        "@container/view-header relative z-20 flex h-12 shrink-0 items-center gap-2 border-b bg-background px-3",
        pane.two && "h-auto min-h-12 flex-wrap gap-1 py-1.5",
        className,
      )}
    >
      <SidebarTrigger className="-ml-1" />
      {/* In a narrow Pane too, the separator and the icon give Back and Forward their room. */}
      {!isMobile && <Separator orientation="vertical" className="mr-1 data-vertical:h-4 data-vertical:self-center @max-[32rem]/view-header:hidden" />}
      <HistoryButtons testid="view" forward={!isMobile} />
      {icon && !isMobile && (
        <span data-testid="view-icon" className="text-muted-foreground @max-[32rem]/view-header:hidden [&_svg]:size-4">
          {icon}
        </span>
      )}
      {title && <h1 className="min-w-0 truncate text-sm font-semibold">{title}</h1>}
      {children}
      {tutorials && <TutorialButton place={tutorials} deviceKind={deviceKind} className={children ? undefined : "ml-auto"} />}
      {/* Open this view in the other Pane where two fit (spec #580), close this Pane while two are showing (spec #35). */}
      <PaneButtons />
    </header>
  );
}
