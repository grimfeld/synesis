// The sync indicator (spec #299): the full form in the sidebar footer, and
// the compact form in the top bar while the sidebar is hidden. What it says
// comes from `syncIndicator` (src/lib/syncIndicator.ts); tapping either opens
// Settings with the Sync card in view.
import { useEffect, useMemo, useRef, useState } from "react";
import { CloudCheck, CloudOff, RefreshCw, TriangleAlert } from "lucide-react";
import { cn } from "cn";
import type { PairingStatus } from "@/lib/api";
import { usePairing } from "@/lib/pairing";
import { usePane, useStore } from "@/lib/store";
import { openSettingsAt } from "@/lib/settingsCard";
import { SHOW_AFTER_MS, seeSync, syncIndicator, type SyncIndicator, type SyncIndicatorIcon, type SyncSeen } from "@/lib/syncIndicator";
import { useFormat, useT } from "@/i18n";
import { SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/components/ui/sidebar";
import { IconButton } from "@/components/IconButton";

/**
 * The open Vault's sync indicator, or null for nothing. Nothing while the
 * full-screen Delivery view is up: it covers the app and shows none.
 */
export function useSyncIndicator(): SyncIndicator | null {
  const s = useStore();
  const { sync } = usePairing();
  const indicator = useSyncIndicatorFor(sync);
  return s.delivery ? null : indicator;
}

/**
 * The indicator for the sync state `sync`, in the app language. It keeps
 * what `syncIndicator` needs of earlier readings (since when this sync runs,
 * how far the bar got) and looks again once the half second is up, so a
 * sync shows then even when the status has not changed meanwhile.
 */
export function useSyncIndicatorFor(sync: PairingStatus | null): SyncIndicator | null {
  const t = useT();
  const format = useFormat().number;
  const seenRef = useRef<SyncSeen | null>(null);
  const seen = useMemo(() => (seenRef.current = seeSync(seenRef.current, sync, Date.now())), [sync]);
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!seen) return;
    const left = seen.since + SHOW_AFTER_MS - Date.now();
    if (left <= 0) return;
    const timer = window.setTimeout(() => setTick((n) => n + 1), left);
    return () => window.clearTimeout(timer);
  }, [seen]);
  return syncIndicator(sync, t.sync_indicator, seen, Date.now(), format);
}

/** A ring that fills as far as `value` (0 to 1): the compact form while syncing. */
function SyncRing({ value, className }: { value: number; className?: string }) {
  const r = 9;
  const length = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" data-testid="sync-ring" data-value={value.toFixed(3)}>
      <circle cx="12" cy="12" r={r} fill="none" stroke="currentColor" strokeWidth="3" className="opacity-25" />
      <circle
        cx="12"
        cy="12"
        r={r}
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray={`${length * value} ${length}`}
        transform="rotate(-90 12 12)"
        className="transition-[stroke-dasharray] duration-300"
      />
    </svg>
  );
}

/** The bar while syncing, announced as a progress bar. */
function SyncBarFor({ indicator }: { indicator: SyncIndicator }) {
  const value = Math.round((indicator.progress?.value ?? 0) * 100);
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      aria-label={indicator.progress?.announce}
      data-testid="sync-progress"
      data-value={value}
      className="h-1 w-full overflow-hidden rounded-full bg-sidebar-accent"
    >
      <div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${value}%` }} />
    </div>
  );
}

export function SyncIndicatorIconFor({ icon, value = 0, className }: { icon: SyncIndicatorIcon; value?: number; className?: string }) {
  switch (icon) {
    case "syncing":
      return <SyncRing value={value} className={className} />;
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

/**
 * The indicator's words. Paused, the Device name alone is cut short with an
 * ellipsis when it is too long, and the words around it wrap rather than
 * being cut: give the parent `whitespace-normal`.
 */
export function SyncWords({ indicator }: { indicator: SyncIndicator }) {
  const d = indicator.device;
  if (!d) return <>{indicator.progress?.label ?? indicator.words}</>;
  return (
    <>
      {d.before}
      <span className="inline-block max-w-full truncate align-bottom" data-testid="sync-indicator-device">
        {d.name}
      </span>
      {d.after}
    </>
  );
}

/** The full form, a row of the sidebar footer: nothing when not paired. */
export function SidebarSyncIndicator() {
  const s = useStore();
  const t = useT();
  const indicator = useSyncIndicator();
  if (!indicator) return null;
  const progress = indicator.progress;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        data-testid="sync-indicator"
        data-sync-state={indicator.state}
        data-sync-icon={indicator.icon}
        title={t.sync_indicator.open}
        onClick={() => openSettingsAt(s.navigate, "sync")}
        className={cn(
          "text-xs",
          indicator.state === "offline" && "text-muted-foreground",
          progress && "h-auto min-h-8 items-start",
          indicator.device && "h-auto min-h-8",
        )}
      >
        {progress ? (
          // Syncing: the words, the size while pictures sync, and the bar.
          <span className="grid min-w-0 flex-1 gap-1">
            <span className="min-w-0 truncate" data-testid="sync-indicator-words">
              {indicator.words}
            </span>
            {progress.bytes && (
              <span className="min-w-0 truncate text-muted-foreground" data-testid="sync-indicator-bytes">
                {progress.bytes}
              </span>
            )}
            <SyncBarFor indicator={indicator} />
          </span>
        ) : (
          <>
            <SyncIndicatorIconFor icon={indicator.icon} />
            <span className={cn("min-w-0 truncate", indicator.device && "whitespace-normal!")} data-testid="sync-indicator-words">
              <SyncWords indicator={indicator} />
            </span>
          </>
        )}
      </SidebarMenuButton>
      {/* A screen reader hears a change of state, not every step of the sync. */}
      <span role="status" className="sr-only" data-testid="sync-indicator-status">
        {progress?.announce ?? indicator.words}
      </span>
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
      label={indicator.progress?.label ?? indicator.words}
      data-testid="sync-indicator-compact"
      data-sync-state={indicator.state}
      data-sync-icon={indicator.icon}
      onClick={() => openSettingsAt(s.navigate, "sync")}
      className="shrink-0"
    >
      <SyncIndicatorIconFor icon={indicator.icon} value={indicator.progress?.value} />
    </IconButton>
  );
}
