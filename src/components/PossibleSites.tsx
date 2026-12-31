// A Place's possible sites on its page (ADR 0033): where it may have been,
// which site is the main one, and how sure that one is, in words. The user
// swaps the main site, has their own word on it and keeps sites of their own
// here.
import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { MapPin } from "lucide-react";
import { toast } from "sonner";
import { type CertaintyLevel, type DocumentPayload, type PlaceSite, type PlaceSites, type SiteEdit, type SiteRef } from "@/lib/api";
import { formatCoordinates } from "@/lib/coordinates";
import { certaintyWords, showsSection, shownSites } from "@/lib/placeSites";
import { usePlaceSitesNow } from "@/lib/usePlaceSites";
import { useSiteEdit } from "@/lib/useSiteEdit";
import { propertyLabel, useLang, useT } from "@/i18n";
import { PanelTitle } from "@/components/Field";
import { SiteDialog } from "@/components/SiteDialog";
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
 * row of the site it was about or one of its buttons, the button for how sure
 * the main one is, or the one that adds a site.
 */
type FocusNext = { on: "row" | "use" | "remove"; site: string } | { on: "sure" | "add" };

const siteKey = (s: Pick<PlaceSite, "name" | "lat" | "lon">) => `${s.name ?? ""}@${s.lat},${s.lon}`;
const siteRef = ({ name, lat, lon, main }: PlaceSite): SiteRef => ({ name, lat, lon, main });

/** A click that moves the rows: a double click's second one would land on the row that came under it. */
const once = (act: () => void) => (e: MouseEvent) => {
  if (e.detail < 2) act();
};

/**
 * The section is there when the Place is not settled (`showsSection`). The
 * list's long shots are behind Show more, which a settled Place has alone,
 * and which opens the section. Without the section, the user's word on the
 * main site is still said, with the button that changes it, so a word that
 * settles the Place can be taken back; so is the list's after an edit here
 * closed the section, until the page is left. The button that adds a site is
 * always there. Give it the Place's ID as `key`.
 *
 * Test ids: `possible-sites` the section, `possible-site` a row (`data-origin`,
 * `data-main`), `site-use-main` its Use as main site, `site-edit` and
 * `site-remove` on the user's own, `site-add` the button that adds one,
 * `site-certainty` how
 * sure the main one is (`data-level`, `data-by`), `site-certainty-edit` the
 * button that opens its menu, with an item `site-certainty-<level>` for each
 * word and `site-certainty-back`, `possible-sites-more` Show more.
 */
export function PossibleSites({ doc, fm }: { doc: DocumentPayload; fm: string }) {
  const t = useT();
  const { sites: p, current } = usePlaceSitesNow(doc.summary.id, fm);
  const { edit: editSites } = useSiteEdit();
  const [more, setMore] = useState(false);
  const [edited, setEdited] = useState(false);
  const listId = useId();
  const root = useRef<HTMLDivElement>(null);
  const [focusNext, setFocusNext] = useState<FocusNext | null>(null);
  // How many edits were asked for here: only the last one moves the focus.
  const asked = useRef(0);
  // The sites removed here: Remove pressed again before the row went is as asked.
  const removed = useRef(new Set<string>());
  // The dialog, open to add a site or to edit one, and the button that opened it.
  const [dialog, setDialog] = useState<{ site: PlaceSite | null } | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  // The dialog whose site is being saved.
  const [saving, setSaving] = useState<typeof dialog>(null);

  // The row or button that held the focus goes when its site becomes the main
  // one, and when the section closes: moved once the page shows the outcome.
  useEffect(() => {
    const next = focusNext;
    if (!next || !current) return;
    setFocusNext(null);
    const active = document.activeElement;
    // The user went on to something else meanwhile; a menu that is closing is not.
    const ours = root.current?.contains(active) || active?.closest("[role=menu][data-state=closed]");
    if (active && active !== document.body && !ours) return;
    const find = (sel: string) => root.current?.querySelector<HTMLElement>(sel);
    const add = find("[data-testid=site-add]");
    if (next.on === "add") return add?.focus();
    const row = "site" in next ? find(`[data-site=${CSS.escape(next.site)}]`) : null;
    const button = { use: "site-use-main", remove: "site-remove", row: null, sure: null }[next.on];
    const target = button ? row?.querySelector<HTMLElement>(`[data-testid=${button}]`) : row;
    (target ?? find("[data-testid=site-certainty-edit]") ?? add)?.focus();
  }, [focusNext, current]);

  if (!p) return null;
  const hidden = p.sites.some((s) => s.low && !s.main);
  const open = showsSection(p) || (more && hidden);
  const main = p.sites.find((s) => s.main);
  const said = !open && !!main && (edited || !!p.certainty?.by_user);
  const rows = shownSites(p, more);

  /**
   * Write what `edit` changes, in one save, after those asked for before it,
   * and answer what became of it. One that no longer fits what they left is
   * said, but for a Remove of a site removed already. The focus then goes to
   * `done`, once it is as asked, or to `refused` (`null`: it stays in the
   * dialog), unless another edit was asked for since.
   */
  const save = async (edit: SiteEdit, done: FocusNext, refused: FocusNext | null) => {
    const turn = ++asked.current;
    setFocusNext(null);
    const outcome = await editSites(doc.summary.id, edit, main && siteRef(main));
    if (outcome === "written") setEdited(true);
    const key = edit.kind === "remove" ? siteKey(edit.site) : null;
    if (key && outcome === "written") removed.current.add(key);
    const again = outcome === "stale" && !!key && removed.current.has(key);
    if (outcome === "stale" && !again) toast.error(t.sites.changed);
    const asAsked = outcome === "written" || outcome === "unchanged" || again;
    if (turn === asked.current) setFocusNext(asAsked ? done : refused);
    return outcome;
  };
  const useAsMain = (s: PlaceSite) =>
    void save(
      { kind: "use_main", site: siteRef(s), unnamed: t.sites.position },
      { on: "row", site: siteKey(s) },
      { on: "use", site: siteKey(s) },
    );
  const removeSite = (s: PlaceSite) => {
    const next = rows[rows.indexOf(s) + 1];
    // Its row is here: if it was removed before, it came back since.
    removed.current.delete(siteKey(s));
    void save(
      { kind: "remove", site: siteRef(s) },
      next ? { on: "row", site: siteKey(next) } : { on: "add" },
      { on: "remove", site: siteKey(s) },
    );
  };
  const openDialog = (site: PlaceSite | null, button: HTMLElement) => {
    opener.current = button;
    setDialog({ site });
  };
  /** The dialog closes once the site is written, or is there already; else it keeps what was typed. */
  const saveSite = async (from: PlaceSite | null, name: string, lat: number, lon: number) => {
    const there: FocusNext = { on: "row", site: siteKey({ name, lat, lon }) };
    const edit: SiteEdit = from
      ? { kind: "update", site: siteRef(from), name, lat, lon }
      : { kind: "add", name, lat, lon };
    setSaving(dialog);
    const outcome = await save(edit, there, null);
    setSaving((s) => (s === dialog ? null : s));
    if (outcome === "unchanged") {
      if (from && siteKey(from) !== there.site) {
        toast.error(t.sites.gone);
        return;
      }
      if (!from) {
        toast(t.sites.already);
        setMore(true);
      }
    } else if (outcome !== "written") return;
    // Not one opened since this one was cancelled.
    setDialog((d) => {
      if (d !== dialog) return d;
      opener.current = null;
      return null;
    });
  };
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
                {s.main && certainty}
                <div className="flex min-w-0 flex-wrap gap-1 empty:hidden">
                  {!s.main && (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      className={WRAPS}
                      data-testid="site-use-main"
                      aria-label={t.sites.use_main_label(s.name ?? t.sites.position)}
                      onClick={once(() => useAsMain(s))}
                    >
                      {t.sites.use_main}
                    </Button>
                  )}
                  {s.origin === "own" && (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      className={WRAPS}
                      data-testid="site-edit"
                      aria-label={t.sites.edit_label(s.name ?? "")}
                      onClick={(e) => openDialog(s, e.currentTarget)}
                    >
                      {t.sites.edit}
                    </Button>
                  )}
                  {s.origin === "own" && !s.main && (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      className={WRAPS}
                      data-testid="site-remove"
                      aria-label={t.sites.remove_label(s.name ?? "")}
                      onClick={once(() => removeSite(s))}
                    >
                      {t.sites.remove}
                    </Button>
                  )}
                </div>
              </SiteRow>
            ))}
          </ul>
        </section>
      )}
      {said && certainty}
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        <Button
          type="button"
          size="xs"
          variant="outline"
          className={WRAPS}
          data-testid="site-add"
          onClick={(e) => openDialog(null, e.currentTarget)}
        >
          {t.sites.add}
        </Button>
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
      {dialog && (
        <SiteDialog
          page={doc.summary.id}
          site={dialog.site}
          near={main ? [main.lat, main.lon] : null}
          busy={saving === dialog}
          onSave={(name, lat, lon) => void saveSite(dialog.site, name, lat, lon)}
          onClose={() => setDialog(null)}
          onCloseAutoFocus={(e) => {
            // To the button it was opened from; after a save, `focusNext` says where.
            e.preventDefault();
            opener.current?.focus();
          }}
        />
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
  const text = c && certaintyWords(t.sites, c);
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
