// A Place's possible sites on its page (ADR 0033): where it may have been,
// which site is the main one, and how sure that one is, in words. The user
// swaps the main site and has their own word on it here.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { MapPin } from "lucide-react";
import { toast } from "sonner";
import { api, type CertaintyLevel, type DocumentPayload, type PlaceSite, type PlaceSites, type SiteEdit } from "@/lib/api";
import { formatCoordinates } from "@/lib/coordinates";
import { applySiteChanges, showsSection } from "@/lib/placeSites";
import { usePlaceSitesNow } from "@/lib/usePlaceSites";
import { useTieWrite } from "@/lib/useTieWrite";
import { propertyLabel, useLang, useT } from "@/i18n";
import { PanelTitle } from "@/components/Field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const LEVELS: CertaintyLevel[] = ["well_established", "likely", "uncertain"];

/** A button that wraps rather than force its row wider. */
const WRAPS = "h-auto min-h-6 max-w-full text-left whitespace-normal";

/**
 * Where the focus goes once an edit is written and shown (or refused): the
 * row of the site it was about, or the button for how sure the main one is.
 */
type FocusNext = { on: "row" | "use"; site: string } | { on: "sure" };

const siteKey = (s: PlaceSite) => `${s.name ?? ""}@${s.lat},${s.lon}`;

/**
 * The section is there when the Place is not settled (`showsSection`). The
 * list's long shots are behind Show more, which a settled Place has alone,
 * and which opens the section. Without the section, the user's word on the
 * main site is still said, with the button that changes it, so a word that
 * settles the Place can be taken back; so is the list's after an edit here
 * closed the section, until the page is left. Give it the Place's ID as `key`.
 *
 * Test ids: `possible-sites` the section, `possible-site` a row (`data-origin`,
 * `data-main`), `site-use-main` its Use as main site, `site-certainty` how
 * sure the main one is (`data-level`, `data-by`), `site-certainty-edit` the
 * button that opens its menu, with an item `site-certainty-<level>` for each
 * word and `site-certainty-back`, `possible-sites-more` Show more.
 */
export function PossibleSites({ doc, fm }: { doc: DocumentPayload; fm: string }) {
  const t = useT();
  const { sites: p, current } = usePlaceSitesNow(doc.summary.id, fm);
  const { busy, write } = useTieWrite();
  const [more, setMore] = useState(false);
  const [edited, setEdited] = useState(false);
  const listId = useId();
  const root = useRef<HTMLDivElement>(null);
  const [focusNext, setFocusNext] = useState<FocusNext | null>(null);

  // The row or button that held the focus goes when its site becomes the main
  // one, and when the section closes: moved once the page shows the outcome.
  useEffect(() => {
    const next = focusNext;
    if (!next || busy || !current) return;
    setFocusNext(null);
    const active = document.activeElement;
    // The user went on to something else meanwhile.
    if (active && active !== document.body && !root.current?.contains(active) && !active.closest("[role=menu]")) return;
    const find = (sel: string) => root.current?.querySelector<HTMLElement>(sel);
    const row = next.on === "sure" ? null : find(`[data-site=${CSS.escape(next.site)}]`);
    const target = next.on === "use" ? row?.querySelector<HTMLElement>("[data-testid=site-use-main]") : row;
    (target ?? find("[data-testid=site-certainty-edit]"))?.focus();
  }, [focusNext, busy, current]);

  if (!p) return null;
  const hidden = p.sites.some((s) => s.low && !s.main);
  const open = showsSection(p) || (more && hidden);
  const main = p.sites.find((s) => s.main);
  const said = !open && !!main && (edited || !!p.certainty?.by_user);
  if (!open && !hidden && !said) return null;
  const rows = p.sites.filter((s) => more || s.main || !s.low);

  /** Write what `edit` changes, in one save; the focus then goes to `done`, or `refused`. */
  const save = async (edit: SiteEdit, done: FocusNext, refused: FocusNext) => {
    if (busy) return;
    let unreadable = "";
    const outcome = await write(doc.summary.id, async (live) => {
      const next = applySiteChanges(live, await api.editPlaceSites(live, edit));
      if ("fm" in next) return next.fm;
      unreadable = next.unreadable;
      return null;
    });
    if (outcome === "unreadable") {
      toast.error(t.ties_edit.unreadable(propertyLabel(unreadable, t)), { id: "tie-save-failed" });
    }
    if (outcome === "written") setEdited(true);
    setFocusNext(outcome === "written" ? done : refused);
  };
  const useAsMain = (s: PlaceSite) =>
    void save(
      { kind: "use_main", site: { name: s.name, lat: s.lat, lon: s.lon }, unnamed: t.sites.position },
      { on: "row", site: siteKey(s) },
      { on: "use", site: siteKey(s) },
    );
  const certainty = (
    <Certainty
      p={p}
      alone={!open}
      onChange={(level) => void save({ kind: "certainty", level }, { on: "sure" }, { on: "sure" })}
    />
  );

  // One wrapper in both states, so Show more keeps the focus when the section
  // opens above it.
  return (
    <div ref={root} className="min-w-0 space-y-2">
      {open && (
        <section data-testid="possible-sites" className="min-w-0 space-y-2">
          <PanelTitle>{t.sites.title}</PanelTitle>
          <ul id={listId} className="min-w-0 space-y-2">
            {rows.map((s, i) => (
              <SiteRow key={`${siteKey(s)}:${i}`} site={s}>
                {s.main ? (
                  certainty
                ) : (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    className={WRAPS}
                    data-testid="site-use-main"
                    aria-label={t.sites.use_main_label(s.name ?? t.sites.position)}
                    aria-disabled={busy}
                    onClick={() => useAsMain(s)}
                  >
                    {t.sites.use_main}
                  </Button>
                )}
              </SiteRow>
            ))}
          </ul>
        </section>
      )}
      {said && certainty}
      {hidden && (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className={`${WRAPS} text-muted-foreground`}
          data-testid="possible-sites-more"
          aria-expanded={more}
          aria-controls={open ? listId : undefined}
          onClick={() => setMore(!more)}
        >
          {more ? t.sites.show_fewer : t.sites.show_more}
        </Button>
      )}
    </div>
  );
}

/** A site, and under its name what can be done with it. The focus lands on it once it is made the main one. */
function SiteRow({ site, children }: { site: PlaceSite; children: ReactNode }) {
  const t = useT();
  const lang = useLang();
  return (
    <li
      data-testid="possible-site"
      data-site={siteKey(site)}
      data-origin={site.origin}
      data-main={site.main || undefined}
      tabIndex={-1}
      className="flex min-w-0 items-start gap-2 rounded-md text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <MapPin className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          <span data-testid="possible-site-name" className="min-w-0 break-words">
            {site.name ?? t.sites.position}
          </span>
          {site.main && <Badge data-testid="possible-site-main">{t.sites.main}</Badge>}
          {site.origin === "own" && <Badge variant="outline">{t.sites.own}</Badge>}
          <span className="text-xs text-muted-foreground">{formatCoordinates(site.lat, site.lon, lang)}</span>
        </div>
        {children}
      </div>
    </li>
  );
}

/**
 * How sure the main site is, whose word that is, and the menu that sets the
 * user's own or takes it back. `alone`: no row beside it names the main site.
 */
function Certainty({
  p,
  alone,
  onChange,
}: {
  p: PlaceSites;
  alone: boolean;
  onChange: (level: CertaintyLevel | null) => void;
}) {
  const t = useT();
  const c = p.certainty;
  const text = c && (c.by_user ? t.sites.by_user : t.sites.by_list)(t.sites.levels[c.level]);
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
      {c && text && (
        <p
          data-testid="site-certainty"
          data-level={c.level}
          data-by={c.by_user ? "user" : "list"}
          className="min-w-0 break-words text-xs text-muted-foreground"
        >
          {alone ? t.sites.sure_of(text) : text}
        </p>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className={`${WRAPS} text-muted-foreground`}
            data-testid="site-certainty-edit"
          >
            {c ? t.sites.change_sure : t.sites.say_sure}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-max max-w-[calc(100vw-2rem)]">
          <DropdownMenuLabel>{propertyLabel("site_certainty", t)}</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={c?.level ?? ""} onValueChange={(v) => onChange(v as CertaintyLevel)}>
            {LEVELS.map((l) => (
              <DropdownMenuRadioItem key={l} value={l} data-testid={`site-certainty-${l}`}>
                {t.sites.levels[l]}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          {c?.by_user && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem data-testid="site-certainty-back" onSelect={() => onChange(null)}>
                {p.list_certainty ? t.sites.back_to_list(t.sites.levels[p.list_certainty]) : t.sites.back_to_none}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
