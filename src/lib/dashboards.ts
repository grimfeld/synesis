// The Dashboards list (spec #614): the last used on this Device first.
// When each Dashboard was last opened is UI state, kept per Device and per
// Vault in localStorage (as the open Folders are, `folders.ts`), never in the
// Vault: two Devices each keep their own order.
import { naturalCompare } from "./folders";

const usedKey = (vault: string) => `synesis.dashboards.used:${vault}`;

/** Fired on `window` when a Dashboard is marked used, so an open list reorders. */
export const DASHBOARD_USED = "synesis:dashboard-used";

/** When each Dashboard of a Vault was last opened on this Device, by id (ms). */
export function loadUsed(
  vault: string,
  storage: Pick<Storage, "getItem"> | undefined = globalThis.localStorage,
): Record<string, number> {
  try {
    const raw = storage?.getItem(usedKey(vault));
    const v: unknown = raw ? JSON.parse(raw) : {};
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    return Object.fromEntries(
      Object.entries(v).filter((e): e is [string, number] => typeof e[1] === "number" && Number.isFinite(e[1])),
    );
  } catch {
    return {};
  }
}

/** Remembers that the Dashboard `id` was opened at `now` on this Device. */
export function markUsed(
  vault: string,
  id: string,
  now: number,
  storage: Pick<Storage, "getItem" | "setItem"> | undefined = globalThis.localStorage,
): void {
  try {
    storage?.setItem(usedKey(vault), JSON.stringify({ ...loadUsed(vault, storage), [id]: now }));
  } catch {
    // Private mode or a full disk: the order is a convenience.
  }
}

/**
 * The list's order: the last used first, then those never opened on this
 * Device by label (the title, or "Untitled"). A copy; `docs` is left as it was.
 */
export function orderDashboards<D extends { id: string; label: string }>(docs: readonly D[], used: Record<string, number>): D[] {
  return [...docs].sort((a, b) => {
    const ua = used[a.id];
    const ub = used[b.id];
    if (ua !== undefined || ub !== undefined) return (ub ?? -Infinity) - (ua ?? -Infinity);
    return naturalCompare(a.label, b.label);
  });
}
