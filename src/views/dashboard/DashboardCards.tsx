// A Dashboard's cards on the page (spec #615): a CSS grid of whole cells,
// each card a bordered box with its title in a header row. Outside Edit a card
// only shows what its kind shows. In Edit its border is dashed, its title is a
// text box, and it gets tools: a grip to drag it elsewhere, a corner to drag
// it bigger or smaller (both snap to cells, `src/lib/dashboardGrid.ts`), Set
// up and Remove. What each kind shows and asks is in `cardKinds.tsx`.
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { GripVertical, Plus, Settings2, Trash2 } from "lucide-react";
import { cn } from "cn";
import type { DashboardCard } from "@/lib/api";
import { GRID_COLUMNS, GRID_ROW_PX, clampToGrid } from "@/lib/dashboardGrid";
import { useStore } from "@/lib/store";
import { useT } from "@/i18n";
import { IconButton } from "@/components/IconButton";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { CARD_KINDS, cardKind } from "./cardKinds";

/** Space between cells, in pixels. */
const GAP_PX = 12;

type Box = Pick<DashboardCard, "x" | "y" | "w" | "h">;

/** Add card: a button that opens the list of kinds. */
export function AddCardMenu({
  onAdd,
  testId,
  className,
  buttonRef,
  align = "end",
}: {
  onAdd: (kind: string) => void;
  align?: "start" | "end";
  testId: string;
  className?: string;
  buttonRef?: React.Ref<HTMLButtonElement>;
}) {
  const t = useT();
  // A kind picked hands the focus to the new card: the menu gives none back,
  // and traps none while it fades out (not modal).
  const picked = useRef(false);
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button ref={buttonRef} type="button" size="sm" className={cn("min-h-8", className)} data-testid={testId}>
          <Plus />
          {t.dashboard.add_card}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={align}
        className="w-auto"
        onCloseAutoFocus={(e) => {
          if (picked.current) e.preventDefault();
          picked.current = false;
        }}
      >
        {CARD_KINDS.map((k) => (
          <DropdownMenuItem
            key={k.id}
            data-testid={`dashboard-add-kind-${k.id}`}
            onSelect={() => {
              picked.current = true;
              onAdd(k.id);
            }}
          >
            <k.icon />
            {k.label(t)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export interface CardActions {
  place: (id: string, box: Box) => void;
  update: (id: string, patch: Partial<DashboardCard>) => void;
  remove: (id: string) => void;
}

/** The grid. Its cards carry `data-card-id`, for the page to move the focus to. */
export function CardGrid({ cards, editing, actions }: { cards: DashboardCard[]; editing: boolean; actions: CardActions }) {
  const grid = useRef<HTMLDivElement>(null);
  // The place a card is being dragged to, drawn until it is let go.
  const [drag, setDrag] = useState<{ id: string; box: Box } | null>(null);
  return (
    <div
      ref={grid}
      data-testid="dashboard-grid"
      data-columns={GRID_COLUMNS}
      data-row-px={GRID_ROW_PX + GAP_PX}
      className="grid min-w-0"
      style={{
        gridTemplateColumns: `repeat(${GRID_COLUMNS}, minmax(0, 1fr))`,
        gridAutoRows: `${GRID_ROW_PX}px`,
        gap: `${GAP_PX}px`,
      }}
    >
      {cards.map((c) => (
        <CardBox
          key={c.id}
          card={c}
          box={drag?.id === c.id ? drag.box : clampToGrid(c, GRID_COLUMNS)}
          editing={editing}
          actions={actions}
          grid={grid}
          onDrag={(box) => setDrag(box && { id: c.id, box })}
        />
      ))}
    </div>
  );
}

function CardBox({
  card,
  box,
  editing,
  actions,
  grid,
  onDrag,
}: {
  card: DashboardCard;
  box: Box;
  editing: boolean;
  actions: CardActions;
  grid: React.RefObject<HTMLDivElement | null>;
  onDrag: (box: Box | null) => void;
}) {
  const t = useT();
  const { docsById } = useStore();
  const kind = cardKind(card.kind);
  const chosenName = kind?.nameOf?.(card, docsById) || kind?.label(t) || card.kind;
  const name = card.title || chosenName;
  const setUp = kind?.isSetUp(card) ?? false;
  const [settingUp, setSettingUp] = useState(false);
  if (!editing && settingUp) setSettingUp(false);
  // Set up closing takes away the box that held the focus: choosing hands it
  // to the card, now showing what was chosen; cancelling, back to Set up.
  const article = useRef<HTMLElement>(null);
  const refocus = useRef<"card" | "setup" | null>(null);
  useEffect(() => {
    const f = refocus.current;
    if (!f) return;
    refocus.current = null;
    const el = article.current;
    (f === "card" ? el : el?.querySelector<HTMLElement>("[data-testid=card-setup]"))?.focus();
  });
  const [draft, setDraft] = useState(card.title);
  useEffect(() => setDraft(card.title), [card.title]);
  const commitTitle = () => {
    const title = draft.trim();
    if (title !== card.title) actions.update(card.id, { title });
  };

  // A drag on the grip moves the card, one on the corner resizes it: the
  // pointer's way in cells, from where it went down, rounded to whole cells.
  const start = useRef<{ px: number; py: number; box: Box; mode: "move" | "resize" } | null>(null);
  const pointerBox = (e: ReactPointerEvent) => {
    const s = start.current;
    const g = grid.current;
    if (!s || !g) return null;
    const col = (g.getBoundingClientRect().width + GAP_PX) / GRID_COLUMNS;
    const row = GRID_ROW_PX + GAP_PX;
    const dx = Math.round((e.clientX - s.px) / col);
    const dy = Math.round((e.clientY - s.py) / row);
    const b = s.box;
    const moved = s.mode === "move" ? { ...b, x: b.x + dx, y: b.y + dy } : { ...b, w: b.w + dx, h: b.h + dy };
    const { x, y, w, h } = clampToGrid({ id: card.id, ...moved }, GRID_COLUMNS);
    return { x, y, w, h };
  };
  const dragHandlers = (mode: "move" | "resize") => ({
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // A pointer the browser doesn't know (a test's): moves still reach the handle.
      }
      start.current = { px: e.clientX, py: e.clientY, box, mode };
    },
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
      const b = pointerBox(e);
      if (b) onDrag(b);
    },
    onPointerUp: (e: ReactPointerEvent<HTMLElement>) => {
      const b = pointerBox(e);
      start.current = null;
      onDrag(null);
      if (b) actions.place(card.id, b);
    },
    onPointerCancel: () => {
      start.current = null;
      onDrag(null);
    },
  });

  const Setup = kind?.Setup;
  const View = kind?.View;
  return (
    <article
      ref={article}
      data-testid="dashboard-card"
      data-card-id={card.id}
      data-kind={card.kind}
      data-editing={editing}
      tabIndex={-1}
      aria-label={name}
      style={{ gridColumn: `${box.x + 1} / span ${box.w}`, gridRow: `${box.y + 1} / span ${box.h}` }}
      className={cn(
        "relative flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border bg-card text-card-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
        editing && "border-dashed border-primary",
      )}
    >
      <header className="flex min-h-10 min-w-0 shrink-0 items-center gap-1 border-b px-2 py-1">
        {editing && (
          <IconButton
            label={t.dashboard.card_move}
            className="shrink-0 cursor-grab touch-none text-muted-foreground active:cursor-grabbing"
            data-testid="card-move"
            {...dragHandlers("move")}
          >
            <GripVertical />
          </IconButton>
        )}
        {editing ? (
          <Input
            value={draft}
            placeholder={chosenName}
            aria-label={t.dashboard.card_title}
            data-testid="card-title-input"
            className="h-7 min-w-0 flex-1"
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitTitle();
            }}
          />
        ) : kind?.Heading ? (
          <kind.Heading card={card} name={name} />
        ) : (
          <h3
            data-testid="card-title"
            className={cn("min-w-0 flex-1 truncate px-1 text-sm font-medium", !card.title && "text-muted-foreground")}
          >
            {name}
          </h3>
        )}
        {editing && setUp && Setup && (
          <IconButton
            label={t.dashboard.card_setup}
            className="shrink-0 text-muted-foreground"
            data-testid="card-setup"
            aria-pressed={settingUp}
            onClick={() => setSettingUp((v) => !v)}
          >
            <Settings2 />
          </IconButton>
        )}
        {editing && (
          <IconButton
            label={t.dashboard.card_remove}
            className="shrink-0 text-muted-foreground hover:text-destructive"
            data-testid="card-remove"
            onClick={() => actions.remove(card.id)}
          >
            <Trash2 />
          </IconButton>
        )}
      </header>
      <div className="thin-scroll min-h-0 min-w-0 flex-1 overflow-auto p-3 text-sm">
        {editing && settingUp && Setup ? (
          <Setup
            card={card}
            onChoose={(choices) => {
              actions.update(card.id, { choices });
              setSettingUp(false);
              refocus.current = "card";
            }}
            onCancel={() => {
              setSettingUp(false);
              refocus.current = "setup";
            }}
          />
        ) : setUp && View ? (
          <View card={card} />
        ) : (
          <div data-testid="card-not-set-up" className="flex min-w-0 flex-col items-start gap-2">
            <p className="min-w-0 text-muted-foreground">{t.dashboard.card_empty}</p>
            {editing && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-8"
                data-testid="card-setup"
                disabled={!Setup}
                onClick={() => setSettingUp(true)}
              >
                {t.dashboard.card_setup}
              </Button>
            )}
          </div>
        )}
      </div>
      {editing && (
        <button
          type="button"
          aria-label={t.dashboard.card_resize}
          title={t.dashboard.card_resize}
          data-testid="card-resize"
          className="absolute right-0 bottom-0 size-5 cursor-se-resize touch-none rounded-tl-md border-t border-l border-dashed border-primary bg-card outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          {...dragHandlers("resize")}
        />
      )}
    </article>
  );
}
