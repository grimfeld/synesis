import { useEffect, useRef, useState } from "react";
import { Link2, X } from "lucide-react";
import { useT } from "@/i18n";
import { api, type DocumentPayload } from "@/lib/api";
import { focusPane } from "@/lib/focusPane";
import { markMentionSeen, mentionSeen } from "@/lib/linkPlaces";
import { useStore } from "@/lib/store";
import { PanelTitle } from "@/components/Field";
import { Button } from "@/components/ui/button";

/** A Place has an ID from the Bible places list; absent, null or empty is none, as the engine reads it. */
export function hasBibleId(doc: DocumentPayload): boolean {
  const v = doc.frontmatter.bible_place;
  return v != null && String(v).trim() !== "";
}

/**
 * A Place's page without an ID, whose name the list has a match for, offers
 * Link to the Bible places list for that Place alone (PLAN §50), the same
 * review as the Command for every Place (`LinkPlacesDialog`). The first such page in a Vault on this Device also
 * mentions that Command, once: it is marked seen as it shows. Nothing here
 * starts the linking by itself.
 *
 * Linked, the section goes; when it held the focus, the page's view takes it
 * (`focusPane`).
 *
 * Test ids: `hub-place-link`, `hub-link-place`, `place-links-mention`,
 * `place-links-mention-open`, `place-links-mention-close`.
 */
export function PlaceLinkSection({ doc }: { doc: DocumentPayload }) {
  if (hasBibleId(doc)) return null;
  return <Offered key={doc.summary.id} doc={doc} />;
}

/** Shown only when the list has a match for this Place: a name it does not know gets no section, and spends no mention. */
function Offered({ doc }: { doc: DocumentPayload }) {
  const id = doc.summary.id;
  const [found, setFound] = useState(false);
  // Asked again as the page changes: a new title or Alias may match.
  useEffect(() => {
    let alive = true;
    api
      .placeLinks([id])
      .then((l) => alive && setFound(l.length > 0))
      .catch(console.error);
    return () => {
      alive = false;
    };
  }, [id, doc]);
  return found ? <Unlinked id={id} /> : null;
}

function Unlinked({ id }: { id: string }) {
  const s = useStore();
  const t = useT();
  const vault = s.info?.meta.id ?? s.info?.root ?? "";
  // Decided once, as the page opens: shown now, never again in this Vault here.
  const [mention, setMention] = useState(() => vault !== "" && !mentionSeen(vault));
  useEffect(() => {
    if (mention) markMentionSeen(vault);
  }, [mention, vault]);

  const root = useRef<HTMLElement>(null);
  const action = useRef<HTMLButtonElement>(null);
  // Whether the focus is inside, so that when linking takes the section away
  // the focus goes to the Pane rather than to nothing.
  const held = useRef(false);
  useEffect(() => {
    const pane = root.current?.closest("[data-testid=pane]") ?? null;
    return () => {
      if (!held.current) return;
      requestAnimationFrame(() => {
        if (!document.activeElement || document.activeElement === document.body) focusPane(pane);
      });
    };
  }, []);

  return (
    <section
      ref={root}
      data-testid="hub-place-link"
      className="min-w-0 space-y-2"
      onFocus={() => (held.current = true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) held.current = false;
      }}
    >
      <PanelTitle>{t.bible_places_list}</PanelTitle>
      <p className="min-w-0 break-words text-sm text-muted-foreground">{t.place_link_none}</p>
      <Button
        ref={action}
        size="sm"
        variant="outline"
        className="h-auto min-h-8 max-w-full whitespace-normal text-left"
        data-testid="hub-link-place"
        onClick={() => s.setDialog({ kind: "link-places", ids: [id] })}
      >
        <Link2 />
        {t.link_place}
      </Button>
      {mention && (
        <div
          data-testid="place-links-mention"
          role="note"
          className="flex min-w-0 items-start gap-2 rounded-md border bg-muted/40 p-2 text-sm"
        >
          <p className="min-w-0 flex-1 break-words text-muted-foreground">
            {t.link_places_mention}{" "}
            <Button
              variant="link"
              data-testid="place-links-mention-open"
              className="h-auto min-h-0 whitespace-normal p-0 text-left align-baseline"
              onClick={() => s.setDialog({ kind: "link-places" })}
            >
              {t.link_places}
            </Button>
          </p>
          <Button
            size="sm"
            variant="ghost"
            className="h-auto min-h-7 shrink-0 whitespace-normal"
            data-testid="place-links-mention-close"
            onClick={() => {
              setMention(false);
              action.current?.focus();
            }}
          >
            <X />
            {t.link_places_mention_close}
          </Button>
        </div>
      )}
    </section>
  );
}
