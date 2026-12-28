// The sync indicator (spec #299): the full form in the sidebar footer, and
// the compact form in the top bar while the sidebar is hidden. What it says
// comes from `syncIndicator` (src/lib/syncIndicator.ts); tapping either opens
// Settings with the Sync card in view.
import { CloudCheck, CloudOff, RefreshCw, TriangleAlert } from "lucide-react";
import { cn } from "cn";
import { usePairing } from "@/lib/pairing";
import { usePane, useStore } from "@/lib/store";
import { openSettingsAt } from "@/lib/settingsCard";
import { syncIndicator, type SyncIndicator, type SyncIndicatorIcon } from "@/lib/syncIndicator";
import { useT } from "@/i18n";
import { SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/components/ui/sidebar";
import { IconButton } from "@/components/IconButton";

/**
 * The open Vault's sync indicator, or null for nothing. Nothing while the
 * full-screen Delivery view is up: it covers the app and shows none.
 */
export function useSyncIndicator(): SyncIndicator | null {
  const t = useT();
  const s = useStore();
  const { sync } = usePairing();
  if (s.delivery) return null;
  return syncIndicator(sync, t.sync_indicator);
}

export function SyncIndicatorIconFor({ icon, className }: { icon: SyncIndicatorIcon; className?: string }) {
  switch (icon) {
    case "connecting":
      return <RefreshCw className={className} />;
    case "synced":
      return <CloudCheck className={className} />;
    case "offline":
      return <CloudOff className={cn("text-muted-foreground", className)} />;
    case "paused":
      return <TriangleAlert className={cn("text-destructive", className)} />;
  }
}

/** The full form, a row of the sidebar footer: nothing when not paired. */
export function SidebarSyncIndicator() {
  const s = useStore();
  const t = useT();
  const indicator = useSyncIndicator();
  if (!indicator) return null;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        data-testid="sync-indicator"
        data-sync-state={indicator.state}
        title={t.sync_indicator.open}
        onClick={() => openSettingsAt(s.navigate, "sync")}
        className={cn("text-xs", indicator.state === "offline" && "text-muted-foreground")}
      >
        <SyncIndicatorIconFor icon={indicator.icon} />
        {/* role=status: a screen reader hears the state change. */}
        <span role="status" className="min-w-0 truncate" data-testid="sync-indicator-words">
          {indicator.words}
        </span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

/**
 * The compact form, for a top bar beside the sidebar toggle: only while the
 * sidebar is hidden (always on a phone, on a computer when collapsed), and
 * with two Panes only in the first one's bar. Its label is the full text.
 */
export function TopBarSyncIndicator() {
  const s = useStore();
  const { isMobile, state } = useSidebar();
  const pane = usePane();
  const indicator = useSyncIndicator();
  if (!indicator) return null;
  if (!isMobile && state === "expanded") return null;
  if (pane.two && pane.index !== 0) return null;
  return (
    <IconButton
      label={indicator.words}
      data-testid="sync-indicator-compact"
      data-sync-state={indicator.state}
      onClick={() => openSettingsAt(s.navigate, "sync")}
      className="shrink-0"
    >
      <SyncIndicatorIconFor icon={indicator.icon} />
    </IconButton>
  );
}
