// The sync indicator's logic (spec #299): the open Vault's sync state in,
// the words and the icon out. The sidebar footer and Settings → Sync show
// the same words; the compact form in the top bars uses the icon.
//
// While changes sync (#310) it shows a bar, but only once the sync has run
// for half a second, so a short one does not flash; and the bar never moves
// back when the total grows. Both need what was seen before: `seeSync` keeps
// it between readings of the status, and `syncIndicator` takes it with the
// time now.
//
// When a Device goes offline with changes still to sync (#313) it says
// "Sync paused — ⟨device⟩ went offline" until a Round with that Device
// completes or it is removed. Syncing wins over paused, paused over idle.
import type { PairingStatus, SyncProgress } from "./api";
import { memberNode } from "./member";

/** The words the indicator uses, `t.sync_indicator`. */
export interface SyncIndicatorWords {
  connecting: string;
  synced: (n: number) => string;
  no_device_online: string;
  paused: string;
  /** "Sync paused — ⟨device⟩ went offline": the words before and after the Device name. */
  paused_offline: { before: string; after: string };
  /** "Syncing 37 of 120 changes": the counts formatted, and the total as a number for the plural. */
  syncing: (done: string, total: string, count: number) => string;
  /** "12 of 48 MB", the sizes formatted. */
  megabytes: (done: string, total: string) => string;
  /** What a screen reader hears while syncing, whatever the step. */
  syncing_state: string;
}

export type SyncIndicatorState = "connecting" | "synced" | "offline" | "damaged" | "syncing" | "paused";
export type SyncIndicatorIcon = "connecting" | "synced" | "offline" | "paused" | "syncing";

/** The bar while syncing. */
export interface SyncBar {
  /** How far the bar is, 0 to 1: it never moves back within one sync. */
  value: number;
  /** "12 of 48 MB" while pictures sync, else null. */
  bytes: string | null;
  /** The full text, for the compact form's label: the words and the size. */
  label: string;
  /** What a screen reader hears: the state, not every step. */
  announce: string;
}

export interface SyncIndicator {
  state: SyncIndicatorState;
  icon: SyncIndicatorIcon;
  words: string;
  /** Only while syncing. */
  progress?: SyncBar;
  /** Only while paused: `words` in three, so only the Device name is cut short. */
  device?: { before: string; name: string; after: string };
}

/** How long a sync must have run before the indicator shows it, so a short one does not flash. */
export const SHOW_AFTER_MS = 500;

/** What the indicator remembers of the sync between readings of the status. */
export interface SyncSeen {
  /** Which sync this is (`SyncProgress.sync`). */
  sync: number;
  /** When it first saw this sync, in ms. */
  since: number;
  /** How far its bar has got, 0 to `BAR_END`. */
  bar: number;
}

/** The sync's counts in `status`, or null when there is nothing to sync. */
function progressOf(status: PairingStatus | null): SyncProgress | null {
  const p = status?.state === "running" ? status.progress : null;
  return p && p.total > 0 ? p : null;
}

/**
 * As far as the bar goes while a sync runs. A sync that is over has no
 * counts, so one with counts is never at the end, even with all of them done:
 * a Device on v0.0.29 may have lists still to send.
 */
const BAR_END = 0.99;

function barOf(p: SyncProgress): number {
  return Math.min(BAR_END, p.done / p.total);
}

/**
 * What the indicator remembers after reading `status` at `now`: null while
 * nothing syncs; else since when this sync runs, and the bar, which only
 * moves forward. Another sync than the last one read starts both afresh.
 */
export function seeSync(prev: SyncSeen | null, status: PairingStatus | null, now: number): SyncSeen | null {
  const p = progressOf(status);
  if (!p) return null;
  const bar = barOf(p);
  if (prev?.sync !== p.sync) return { sync: p.sync, since: now, bar };
  return { ...prev, bar: Math.max(prev.bar, bar) };
}

/** Megabytes, one decimal under 10. */
function megabytes(bytes: number): number {
  const mb = bytes / 1_000_000;
  return mb < 10 ? Math.round(mb * 10) / 10 : Math.round(mb);
}

/**
 * What the indicator shows, or null for nothing: not paired, or paired with
 * no other Device yet. Idle, it counts the other Devices online now. While
 * changes sync, and `seen` says for half a second by `now`, it counts them;
 * syncing wins over the rest. Then a Device gone offline owing changes
 * (paused) wins over idle. `format` writes a number in the app language.
 */
export function syncIndicator(
  status: PairingStatus | null,
  w: SyncIndicatorWords,
  seen: SyncSeen | null = null,
  now = 0,
  format: (n: number) => string = String,
): SyncIndicator | null {
  if (!status) return null;
  switch (status.state) {
    case "not_paired":
      return null;
    case "starting":
      return { state: "connecting", icon: "connecting", words: w.connecting };
    case "damaged":
      return { state: "damaged", icon: "paused", words: w.paused };
    case "running": {
      if (status.joining) return { state: "connecting", icon: "connecting", words: w.connecting };
      const others = new Set(status.members.map(memberNode).filter((n) => n !== status.node));
      if (others.size === 0) return null;
      const p = progressOf(status);
      if (p && seen && now - seen.since >= SHOW_AFTER_MS) return syncing(p, seen, w, format);
      // Paused (#313): a Device went offline owing changes; the latest named.
      const gone = status.paused.filter((n) => others.has(n) && n !== status.node).at(-1);
      const member = gone && status.members.find((m) => memberNode(m) === gone);
      if (member) {
        const { before, after } = w.paused_offline;
        return { state: "paused", icon: "paused", words: before + member.name + after, device: { before, name: member.name, after } };
      }
      const online = status.connected.filter((n) => others.has(n)).length;
      return online > 0 ? { state: "synced", icon: "synced", words: w.synced(online) } : { state: "offline", icon: "offline", words: w.no_device_online };
    }
  }
}

function syncing(p: SyncProgress, seen: SyncSeen, w: SyncIndicatorWords, format: (n: number) => string): SyncIndicator {
  const words = w.syncing(format(p.done), format(p.total), p.total);
  // The size while pictures are on their way; one shows at least 0.1 MB.
  const pictures = p.bytes_total > 0 && p.bytes_done < p.bytes_total;
  const bytes = pictures ? w.megabytes(format(megabytes(p.bytes_done)), format(Math.max(0.1, megabytes(p.bytes_total)))) : null;
  return {
    state: "syncing",
    icon: "syncing",
    words,
    progress: {
      value: Math.max(seen.bar, barOf(p)),
      bytes,
      label: bytes ? `${words} · ${bytes}` : words,
      announce: w.syncing_state,
    },
  };
}
