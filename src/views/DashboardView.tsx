// A Dashboard's own page (spec #614): its title and Edit toggle, its Tags, its
// introduction, then where its cards go. The introduction is written in Edit
// with the app's editor; outside Edit it reads as text, and an empty one shows
// nothing in its place. The cards themselves come with part 2 of #583: this
// page only reads their file, and says so when it cannot, never writing it.
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, CircleAlert, Pencil, Trash2 } from "lucide-react";
import { cn } from "cn";
import { api } from "@/lib/api";
import { DASHBOARD_USED, markUsed } from "@/lib/dashboards";
import { formatShortcut } from "@/lib/keys";
import { deliverLatest } from "@/lib/latest";
import { usePane, useStore } from "@/lib/store";
import { useDocument } from "@/lib/useDocument";
import { useT } from "@/i18n";
import { Editor } from "@/editor/Editor";
import { useEditorEnv } from "@/editor/useEditorEnv";
import { TagsRow, TitleEditor } from "@/components/DocHeader";
import { HoverCard, type HoverState } from "@/components/HoverCard";
import { IconButton } from "@/components/IconButton";
import { TypeDot } from "@/components/DocLink";
import { PaneButtons } from "@/components/Panes";
import { TutorialButton } from "@/components/TutorialPanel";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { useIsMobile } from "@/hooks/use-mobile";

export function DashboardView({ id }: { id: string }) {
  const s = useStore();
  const t = useT();
  const pane = usePane();
  const d = useDocument(id);
  const isMobile = useIsMobile();
  const [hover, setHover] = useState<HoverState | null>(null);
  const env = useEditorEnv(d.names, setHover);
  const [editing, setEditing] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);

  // Each opening counts as a use on this Device: the Dashboards list puts
  // the last used first (spec #614).
  const vault = s.info?.root;
  useEffect(() => {
    if (!vault) return;
    markUsed(vault, id, Date.now());
    window.dispatchEvent(new Event(DASHBOARD_USED));
  }, [vault, id]);

  // Leaving Edit removes the editor that may hold the focus: it goes to the
  // Edit button, which stays where it was (CLAUDE.md, Keyboard focus), and
  // what was typed is saved now rather than after the usual pause.
  const leaveEdit = () => {
    setEditing(false);
    editButton.current?.focus();
    d.flush().catch(console.error);
  };

  // The cards file is only read here, to say when it cannot be: a page that
  // cannot read it never writes it (the engine refuses too).
  const [cardsFailed, setCardsFailed] = useState(false);
  const [cardsAttempt, setCardsAttempt] = useState(0);
  const cardsBox = useRef<HTMLElement>(null);
  const cardsAlert = useRef<HTMLDivElement>(null);
  // Read again when the file changes outside this page: the watcher names
  // the Dashboard, and a sync merge names the page itself (spec #614).
  const { lastChange } = s;
  useEffect(() => {
    if (lastChange?.dashboards?.includes(id) || lastChange?.changed.some((c) => c.id === id))
      setCardsAttempt((n) => n + 1);
  }, [lastChange, id]);
  useEffect(() => {
    return deliverLatest(
      api.getDashboard(id),
      () => {
        // Read at last: the message and its button go, and a focus they held
        // goes to where the cards are rather than to the page's body.
        if (cardsAlert.current?.contains(document.activeElement)) cardsBox.current?.focus();
        setCardsFailed(false);
      },
      // Reported in place, where the cards would be: not a console fault.
      () => setCardsFailed(true),
    );
  }, [id, cardsAttempt]);

  const doc = d.doc;
  if (!doc)
    return (
      <div className="flex h-full flex-col">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3">
          <SidebarTrigger className="-ml-1" />
          <Skeleton className="h-4 w-48" />
        </header>
        <div className="mx-auto w-full max-w-(--prose-width) space-y-3 px-8 py-8">
          <Skeleton className="h-8 w-1/2" />
          <Skeleton className="h-4 w-full" />
        </div>
      </div>
    );
  const sum = doc.summary;
  const showIntro = editing || d.body.trim() !== "";

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col" data-testid="dashboard-page">
      <header className="flex h-12 shrink-0 items-center gap-1 border-b bg-background px-3">
        <SidebarTrigger className="-ml-1" />
        {!isMobile && (
          <Separator orientation="vertical" className="mx-1 data-vertical:h-4 data-vertical:self-center" />
        )}
        <IconButton
          label={t.back}
          shortcut={formatShortcut("Alt+ArrowLeft").join(" ")}
          disabled={!s.canBack}
          onClick={s.back}
        >
          <ArrowLeft />
        </IconButton>
        <IconButton
          label={t.forward}
          shortcut={formatShortcut("Alt+ArrowRight").join(" ")}
          disabled={!s.canForward}
          onClick={s.forward}
        >
          <ArrowRight />
        </IconButton>
        {!isMobile && <TypeDot type={sum.type} className="mx-1.5" />}
        <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground" title={sum.path}>
          {t.types[sum.type]}
        </span>
        <span
          className={cn("mx-2 text-xs text-muted-foreground transition-opacity", d.status === "idle" && "opacity-0")}
          aria-live="polite"
          data-testid="save-status"
          data-status={d.status}
        >
          {d.status === "saving" ? (
            t.saving
          ) : d.status === "saved" ? (
            t.saved
          ) : d.status === "error" ? (
            <>
              <CircleAlert className="inline size-3.5 text-destructive" aria-hidden="true" />
              <span className="sr-only">{t.dashboard.save_failed}</span>
            </>
          ) : (
            ""
          )}
        </span>
        <PaneButtons />
        <TutorialButton place={{ kind: "dashboard" }} />
        <IconButton
          label={t.delete}
          className="text-muted-foreground hover:text-destructive"
          onClick={() => s.setDialog({ kind: "delete", id })}
        >
          <Trash2 />
        </IconButton>
      </header>
      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-(--prose-width) px-8 pt-8">
          {/* The page's top bar: its title on the left, Edit on the right. */}
          <div className="flex min-w-0 items-start gap-3">
            <div className="min-w-0 flex-1">
              <TitleEditor title={sum.title} readOnly={false} onRename={d.rename} />
            </div>
            <Button
              ref={editButton}
              type="button"
              variant={editing ? "default" : "outline"}
              size="sm"
              className="mt-1 min-h-8 shrink-0"
              aria-pressed={editing}
              data-testid="dashboard-edit"
              onClick={() => (editing ? leaveEdit() : setEditing(true))}
            >
              <Pencil />
              {t.dashboard.edit}
            </Button>
          </div>
          <TagsRow doc={doc} fm={d.fm} onFmChange={d.onFmChange} />
          {showIntro && (
            <section
              aria-label={t.dashboard.intro}
              data-testid="dashboard-intro"
              data-editing={editing}
              // In Edit it is a box to write in; outside, the page's own text.
              className={cn("mt-4", editing && "rounded-xl border bg-card")}
            >
              <Editor
                // A new editor on each side of Edit, so entering it puts the caret in the text.
                key={editing ? "edit" : "read"}
                value={d.body}
                revision={d.revision}
                onChange={d.onBodyChange}
                live={d.live}
                env={env}
                names={d.names}
                tags={s.tags}
                placeholder={t.dashboard.intro_placeholder}
                ariaLabel={t.dashboard.intro}
                autofocus={editing && pane.active}
                register={editing && pane.active}
                readOnly={!editing}
                onEscape={editing ? () => leaveEdit() : undefined}
                pictureTitle={sum.title}
                compact
              />
            </section>
          )}
        </div>
        <section
          ref={cardsBox}
          tabIndex={-1}
          aria-label={t.dashboard.cards}
          data-testid="dashboard-cards"
          className="mx-auto w-full max-w-(--prose-width) rounded-md px-8 pt-4 pb-8 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          {cardsFailed && (
            <div
              ref={cardsAlert}
              role="alert"
              data-testid="dashboard-cards-unreadable"
              className="flex min-w-0 flex-col items-start gap-2 rounded-md border border-destructive/40 p-3"
            >
              <p className="flex min-w-0 items-start gap-2 text-sm text-muted-foreground">
                <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
                <span className="min-w-0">{t.dashboard.cards_unreadable}</span>
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-8"
                data-testid="dashboard-cards-retry"
                onClick={() => setCardsAttempt((n) => n + 1)}
              >
                {t.dashboard.cards_retry}
              </Button>
            </div>
          )}
        </section>
      </div>
      {hover && <HoverCard state={hover} excludeId={id} onClose={() => setHover(null)} />}
    </div>
  );
}
