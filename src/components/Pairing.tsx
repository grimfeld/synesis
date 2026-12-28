// Pairing UI (ADR 0008): show an Invite (QR + code), approve or remove
// Devices, and join a vault from a code.
import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import { Check, Copy, Loader2, QrCode, RefreshCw, ScanLine, Trash2, X } from "lucide-react";
import { cn } from "cn";
import { api, type InviteInfo, type PairingMember, type PairingNodeStatus, type SyncLocations } from "@/lib/api";
import { canAsk, destination, looksLikeInvite, visible } from "@/lib/onboarding";
import { LandsIn } from "@/components/LandsIn";
import { canScan, memberNode, scanCode, usePairing } from "@/lib/pairing";
import { syncNowDone, syncNowWait, type SyncNowWait } from "@/lib/syncNow";
import { SyncIndicatorIconFor, SyncWords, useVaultSyncIndicator } from "@/components/SyncIndicator";
import { useStore } from "@/lib/store";
import { deliverLatest } from "@/lib/latest";
import { useT } from "@/i18n";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

function useQr(text: string | null) {
  const [svg, setSvg] = useState<string>("");
  useEffect(() => {
    if (!text) return setSvg("");
    return deliverLatest(
      QRCode.toString(text, { type: "svg", margin: 1, errorCorrectionLevel: "M" }),
      setSvg,
      () => setSvg(""),
    );
  }, [text]);
  return svg;
}

/** How long "Sync now" says "No device online" after a press with none. */
const NONE_ONLINE_MS = 3000;

/** The vault's Invite: QR + code, pending requests, members. Needs an open vault. */
export function PairingPanel({ className, compact }: { className?: string; compact?: boolean }) {
  const t = useT();
  const s = useStore();
  const { sync, status, refresh, lastEvent, forgetEvent } = usePairing();
  // The same words as the sync indicator, under the Devices.
  const indicator = useVaultSyncIndicator();
  // Damaged Pairing data: the explanation, also for a Window opened later.
  const damage = sync?.state === "damaged" ? sync.message : !status && lastEvent?.kind === "error" ? lastEvent.message : null;
  const [code, setCode] = useState<string | null>(null);
  // An Invite is single use and expires (#89): the code is hidden once it
  // can no longer admit anyone, so nobody scans a dead one.
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const showCode = (r: { code: string; expires_in_ms: number }) => {
    setCode(r.code);
    setExpiresAt(Date.now() + r.expires_in_ms);
    setExpired(false);
    setError(null);
  };
  const hideCode = () => {
    setCode(null);
    setExpiresAt(null);
    setExpired(true);
  };
  useEffect(() => {
    if (expiresAt === null) return;
    const timer = window.setTimeout(hideCode, Math.max(0, expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [expiresAt]);
  // "Sync now" (#312): spins from the press until a Round started after it
  // has ended with every Device online at that moment (`syncNowDone`), or
  // says at once that no Device is online. The engine may take a while to
  // answer: it first writes out what is not published yet.
  const [pressed, setPressed] = useState(false);
  const [wait, setWait] = useState<SyncNowWait | null>(null);
  const [noneOnline, setNoneOnline] = useState(false);
  useEffect(() => {
    if (wait && syncNowDone(wait, sync)) setWait(null);
  }, [wait, sync]);
  useEffect(() => {
    if (!noneOnline) return;
    const timer = window.setTimeout(() => setNoneOnline(false), NONE_ONLINE_MS);
    return () => window.clearTimeout(timer);
  }, [noneOnline]);
  const syncNow = async () => {
    // What an earlier press or Round failed on is being tried again.
    setError(null);
    forgetEvent();
    const none = syncNowWait(sync) === null;
    setNoneOnline(none);
    setPressed(!none);
    try {
      const w = syncNowWait(await api.pairingSyncNow());
      setWait(w);
      // Said already when it was known at the press.
      if (w || !none) setNoneOnline(!w);
    } catch (e) {
      setNoneOnline(false);
      setError(String(e));
    } finally {
      setPressed(false);
    }
    refresh();
  };
  const syncing = pressed || wait !== null;
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const svg = useQr(code);

  const showInvite = async () => {
    setBusy(true);
    try {
      showCode(await api.pairingInvite());
      if (s.settings?.sync_method !== "pairing") await s.setSyncMethod("pairing");
      refresh();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  const revoke = async () => {
    try {
      showCode(await api.pairingRevokeInvite());
    } catch (e) {
      setError(String(e));
    }
  };
  const copy = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  };

  return (
    <div className={cn("grid grid-cols-[minmax(0,1fr)] gap-4", className)} data-testid="pairing-panel">
      {!code ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={showInvite} disabled={busy} data-testid="pairing-show">
            {busy ? <Loader2 className="animate-spin" /> : <QrCode />}
            {t.pairing.show_code}
          </Button>
          <span className="min-w-0 text-xs text-muted-foreground" data-testid={expired ? "pairing-code-expired" : "pairing-show-hint"}>
            {expired ? t.pairing.code_expired : t.pairing.show_hint}
          </span>
        </div>
      ) : (
        <div className={cn("grid gap-4", compact ? "" : "sm:grid-cols-[auto_1fr]")}>
          <div className="mx-auto w-44 rounded-xl border bg-white p-2 [&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} data-testid="pairing-qr" />
          <div className="grid content-start gap-2">
            <p className="text-sm text-muted-foreground">{t.pairing.scan_hint}</p>
            <div className="flex gap-2">
              <Input readOnly value={code} className="font-mono text-xs" data-testid="pairing-code" onFocus={(e) => e.target.select()} />
              <Button variant="outline" size="icon" onClick={copy} aria-label={t.pairing.copy}>
                {copied ? <Check /> : <Copy />}
              </Button>
            </div>
            <div>
              <Button variant="ghost" size="sm" onClick={revoke} className="text-muted-foreground">
                <RefreshCw />
                {t.pairing.revoke}
              </Button>
            </div>
          </div>
        </div>
      )}
      {(error || damage) && (
        <p className="text-sm text-destructive" data-testid="pairing-error">
          {error ?? damage}
        </p>
      )}
      {status && (
        <PendingRequests
          status={status}
          onDone={() => {
            // Answering a request uses the Invite up.
            if (code) hideCode();
            refresh();
          }}
        />
      )}
      {status && status.members.length > 0 && <Members status={status} onDone={refresh} />}
      {status && status.members.length > 1 && (
        <div className="flex min-w-0 flex-wrap items-center gap-3 text-xs text-muted-foreground" data-testid="pairing-activity">
          {indicator && (
            <span className="flex min-w-0 items-center gap-1.5" data-testid="pairing-activity-words">
              <SyncIndicatorIconFor icon={indicator.icon} value={indicator.progress?.value} className="size-3.5 shrink-0" />
              <span className="min-w-0">
                <SyncWords indicator={indicator} />
              </span>
            </span>
          )}
          <Button
            variant="ghost"
            size="xs"
            onClick={syncNow}
            disabled={syncing}
            aria-busy={syncing}
            data-testid="pairing-sync-now"
            data-sync-now={syncing ? "syncing" : noneOnline ? "none" : "idle"}
          >
            <RefreshCw className={cn(syncing && "animate-spin")} />
            <span>{noneOnline ? t.sync_indicator.no_device_online : t.pairing.sync_now}</span>
          </Button>
          {/* Mounted before it fills, so a screen reader hears it. */}
          <span role="status" className="sr-only" data-testid="pairing-sync-now-status">
            {noneOnline ? t.sync_indicator.no_device_online : ""}
          </span>
          {lastEvent?.kind === "error" && <span className="min-w-0 text-destructive [overflow-wrap:anywhere]">{lastEvent.message}</span>}
        </div>
      )}
    </div>
  );
}

function PendingRequests({ status, onDone }: { status: PairingNodeStatus; onDone: () => void }) {
  const t = useT();
  if (status.pending.length === 0) return null;
  return (
    <ul className="grid gap-2" data-testid="pairing-pending">
      {status.pending.map((m) => (
        <li key={memberNode(m)} className="flex items-center gap-3 rounded-xl border border-primary/40 bg-primary/5 p-3">
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{t.pairing.wants_to_join(m.name || t.sync.unknown_device)}</span>
            <span className="block text-xs text-muted-foreground">{m.platform}</span>
          </span>
          <Button size="sm" onClick={() => api.pairingApprove(memberNode(m), true).then(onDone)} data-testid="pairing-allow">
            <Check />
            {t.pairing.allow}
          </Button>
          <Button size="sm" variant="outline" onClick={() => api.pairingApprove(memberNode(m), false).then(onDone)}>
            <X />
            {t.pairing.deny}
          </Button>
        </li>
      ))}
    </ul>
  );
}

function Members({ status, onDone }: { status: PairingNodeStatus; onDone: () => void }) {
  const t = useT();
  const connected = useMemo(() => new Set(status.connected), [status.connected]);
  return (
    <ul className="divide-y rounded-md border text-sm" data-testid="pairing-members">
      {status.members.map((m: PairingMember) => {
        const id = memberNode(m);
        const self = id === status.node;
        const on = self || connected.has(id);
        return (
          <li key={id} className="flex items-center gap-3 px-3 py-2">
            <span className={cn("size-2 shrink-0 rounded-full", on ? "bg-type-scripture" : "bg-muted-foreground/40")} title={on ? t.pairing.online : t.pairing.offline} />
            <span className="min-w-0 flex-1">
              {/* The name gives way, not the marker: a long name must not hide which row is this Device. */}
              <span className="flex min-w-0 items-baseline gap-2 font-medium">
                <span className="truncate">{m.name || t.sync.unknown_device}</span>
                {self && <span className="shrink-0 text-xs font-normal text-muted-foreground">({t.sync.this_device})</span>}
              </span>
              <span className="block truncate text-xs text-muted-foreground">{m.platform}</span>
            </span>
            {!self && (
              <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive" aria-label={t.pairing.remove} onClick={() => api.pairingRemove(id).then(onDone)}>
                <Trash2 />
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

interface JoinProps {
  platform: string;
  /** Where Vaults go here, and whether the user can reach that folder. */
  locations: SyncLocations | null;
  /** Called once the join request is sent; the parent shows the waiting state. */
  onJoined: (status: PairingNodeStatus) => void;
  /** Ask Android for the access that moves the folder somewhere visible. */
  onGrant: () => void;
}

/**
 * Enter (or scan) a code from another Device and ask to join its Vault.
 *
 * The folder is not asked for: the Invite says which Vault this is, and the
 * path follows from its name (ADR 0015). When that folder already holds a
 * different Vault the engine offers a sibling, and this says so as a fact —
 * it has already been handled, so it is not an error (ADR 0014).
 */
export function JoinPairing({ platform, locations, onJoined, onGrant }: JoinProps) {
  const t = useT();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [invite, setInvite] = useState<InviteInfo | null>(null);
  const [path, setPath] = useState("");
  const valid = looksLikeInvite(code);

  // Ask what the code is for as soon as it looks like one, then ask the engine
  // where that Vault would go. Nothing is written until Join.
  useEffect(() => {
    if (!valid) {
      setInvite(null);
      setPath("");
      return;
    }
    let alive = true;
    (async () => {
      try {
        const proposed = await api.suggestVaultPath("Synesis");
        const info = await api.inspectInvite(code.trim(), proposed);
        if (!alive) return;
        setInvite(info);
        setPath(await api.suggestVaultPath(info.vault_name));
      } catch {
        if (alive) setInvite(null);
      }
    })();
    return () => {
      alive = false;
    };
  }, [code, valid]);

  const dest = destination(locations, invite?.vault_name ?? "", path || undefined);
  const shown = path || dest.path;

  const join = async () => {
    setBusy(true);
    setError(null);
    try {
      onJoined(await api.pairingJoin(code.trim(), shown));
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid gap-3" data-testid="pairing-join">
      <div className="flex gap-2">
        <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder={t.pairing.paste_code} className="font-mono text-xs" data-testid="pairing-join-code" />
        {canScan(platform) && (
          <Button
            variant="outline"
            onClick={async () => {
              const c = await scanCode();
              if (c) setCode(c);
            }}
          >
            <ScanLine />
            {t.pairing.scan}
          </Button>
        )}
      </div>
      {invite && (
        <div className="grid gap-2" data-testid="join-destination">
          <div className="text-xs text-muted-foreground">{t.join_into(invite.vault_name)}</div>
          <LandsIn path={shown} visible={visible(locations?.storage)} canAsk={canAsk(locations?.storage)} onGrant={onGrant} />
          {invite.check.kind === "occupied" && (
            // Already resolved: the sibling path above is where it goes. Said
            // as information, not as a failure (ADR 0014).
            <p className="text-xs text-muted-foreground" data-testid="join-occupied">
              {t.vault_occupied(shown, invite.check.name)}
            </p>
          )}
        </div>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div>
        <Button onClick={join} disabled={!valid || !shown || busy} data-testid="pairing-join-go">
          {busy ? <Loader2 className="animate-spin" /> : <QrCode />}
          {t.pairing.join}
        </Button>
      </div>
    </div>
  );
}

/** "Waiting for approval on …" until the node reports approval. */
export function JoinWaiting({ status }: { status: PairingNodeStatus | null }) {
  const t = useT();
  const others = status?.members.filter((m) => memberNode(m) !== status.node).map((m) => m.name || t.sync.unknown_device) ?? [];
  return (
    <div className="flex items-center gap-3 rounded-xl border bg-card p-4" data-testid="pairing-waiting">
      <Loader2 className="size-5 shrink-0 animate-spin text-muted-foreground" />
      <div className="text-sm">
        <div className="font-medium">{t.pairing.waiting}</div>
        <div className="text-muted-foreground">{others.length ? t.pairing.waiting_on(others.join(", ")) : t.pairing.waiting_hint}</div>
      </div>
      <Badge variant="secondary" className="ml-auto">
        {status?.connected.length ? t.pairing.online : t.pairing.connecting}
      </Badge>
    </div>
  );
}
