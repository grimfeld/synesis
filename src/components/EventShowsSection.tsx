// Where an Event shows on the Timeline, on its Hub, with the switch that
// overrules the count (ADR 0028). The file is written through the page's own
// front matter, so the engine does the write (ADR 0004).
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import type { DocumentPayload, EventCharacters } from "@/lib/api";
import { eventShowing, overruleFm } from "@/lib/eventShows";
import type { SaveStatus } from "@/lib/liveDocument";
import { useStore } from "@/lib/store";
import { useT } from "@/i18n";
import { Switch } from "@/components/ui/switch";

export function EventShowsSection({
  doc,
  fm,
  onFmChange,
  status,
  entry,
}: {
  doc: DocumentPayload;
  fm: string;
  onFmChange: (fm: string) => void;
  status: SaveStatus;
  /** The engine's count for this Event; undefined while it loads. */
  entry: EventCharacters | undefined;
}) {
  const t = useT();
  const s = useStore();
  const showing = eventShowing(entry, doc.frontmatter);
  // What the switch was just turned to, until the file says so or the save
  // fails: then it shows what the file says again.
  const [pending, setPending] = useState<boolean | null>(null);
  useEffect(() => {
    if (pending == null) return;
    if (showing.everyone === pending) setPending(null);
    else if (status === "error") {
      toast.error(t.event_shows_failed);
      setPending(null);
    }
  }, [pending, showing.everyone, status, t]);
  const names = useMemo(() => {
    const byId = new Map(s.docs.map((d) => [d.id, d.title]));
    return showing.only.map((id) => byId.get(id) ?? id);
  }, [s.docs, showing.only]);

  if (!entry) return null;
  const everyone = pending ?? showing.everyone;
  return (
    <section data-testid="hub-event-shows" className="min-w-0 space-y-2">
      <p
        data-testid="event-shows-where"
        data-everyone={showing.everyone ? "true" : "false"}
        className="min-w-0 text-sm text-muted-foreground [overflow-wrap:anywhere]"
      >
        {showing.everyone ? t.event_shows_everyone : t.event_shows_only(names)}
      </p>
      {showing.switchable && (
        <label className="flex min-w-0 items-start justify-between gap-3 text-sm">
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {t.property_labels.on_all_timelines}
          </span>
          <Switch
            className="mt-0.5"
            checked={everyone}
            onCheckedChange={(on) => {
              setPending(on);
              onFmChange(overruleFm(fm, entry, on));
            }}
            data-testid="event-on-all-timelines"
          />
        </label>
      )}
    </section>
  );
}
