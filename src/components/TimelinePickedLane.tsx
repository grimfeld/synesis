// The picked Subject's whole Lane (CONTEXT.md, Pick; spec #444), pinned under
// the Events Lane in the Timeline's sticky header: a bar naming it, with room
// for its actions and its close button, over every Date it has, every Event
// naming it and a Character's birth and death Places, with the labels stacked
// on as many lines as they need, up to `PICK_MAX_LINES`, then Clusters. The view
// builds and places it (`pickedLane`, `layoutPickedLane`); this draws it.
import type { ReactNode, Ref } from "react";
import { X } from "lucide-react";
import type { Emphasis, Lane, Placed } from "@/lib/timeline";
import type { StackedLabel, TimelinePick } from "@/lib/timelinePick";
import { useT } from "@/i18n";
import { TypeDot } from "@/components/DocLink";
import { LANE_H, LaneMark, type ClusterAt } from "@/components/TimelineLane";
import { Button } from "@/components/ui/button";

/** How many lines the picked Lane's labels may take before its marks merge into Clusters. */
export const PICK_MAX_LINES = 4;
/** One label line's height, in pixels. */
export const PICK_LINE_H = 14;

/** The picked Lane's plot height for `lines` label lines. */
export function pickedLaneHeight(lines: number): number {
  return LANE_H + lines * PICK_LINE_H + 6;
}

export function TimelinePickedLane({
  lane,
  placed,
  labels,
  width,
  clip,
  gutter,
  plotW,
  fadeId,
  background,
  actions,
  plotProps,
  closeRef,
  sectionRef,
  onClose,
  onCluster,
  onPick,
  onEnter,
  onLeave,
}: {
  lane: Lane;
  /** The Lane's marks, placed in plot space, labels aside. */
  placed: Placed[];
  /** Their labels and the Places, each on its line (`stackLabels`). */
  labels: StackedLabel[];
  width: number;
  /** An id for its plot clip, unique in the view. */
  clip: string;
  gutter: number;
  plotW: number;
  fadeId: string;
  /**
   * Drawn under the marks with the plot's height as argument: the year lines,
   * the pick's band and the Event lines, as the other Lanes have them.
   */
  background: (height: number) => ReactNode;
  /** The Lane's actions, before its close button (Open Hub, Zoom to its years, Hide: #449). */
  actions?: ReactNode;
  /** The plot's drag and pinch handlers, as on the other Lanes. */
  plotProps: object;
  closeRef?: Ref<HTMLButtonElement>;
  /** The Lane itself, focused after a pick from the keyboard (its actions are next). */
  sectionRef?: Ref<HTMLElement>;
  onClose: () => void;
  onCluster: (p: Placed, at: ClusterAt) => void;
  onPick: (pick: TimelinePick, keyboard?: boolean) => void;
  onEnter: (p: Placed, on: Emphasis, x: number, y: number) => void;
  onLeave: () => void;
}) {
  const t = useT();
  const lines = labels.reduce((n, l) => Math.max(n, l.line + 1), 0);
  const h = pickedLaneHeight(lines);
  const mid = LANE_H / 2;
  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      data-testid="tl-pick"
      data-lane={lane.id}
      data-type={lane.type}
      data-lines={lines}
      aria-label={t.tl_pick_label(lane.title)}
      className="border-y bg-background outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      {/* The title, then the actions, which go under it when the row is
          short of room (a phone, French labels); the close button stays
          at the end of the first line. */}
      <div className="flex min-w-0 items-start gap-2 px-2 py-1">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="flex min-h-7 min-w-0 max-w-full items-center gap-2">
            <TypeDot type={lane.type} />
            <span data-testid="tl-pick-title" className="min-w-0 truncate text-xs font-semibold">
              {lane.title}
            </span>
          </span>
          <div data-testid="tl-pick-actions" className="flex min-w-0 max-w-full flex-wrap items-center gap-1">
            {actions}
          </div>
        </div>
        <Button
          ref={closeRef}
          size="icon-sm"
          variant="ghost"
          data-testid="tl-pick-close"
          aria-label={t.tl_pick_close(lane.title)}
          title={t.tl_pick_close(lane.title)}
          className="shrink-0"
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      <svg
        data-testid="tl-pick-plot"
        data-plot="pick"
        width={width}
        height={h}
        className="block touch-pan-y cursor-grab select-none active:cursor-grabbing"
        {...plotProps}
      >
        <defs>
          <clipPath id={clip}>
            <rect x={gutter} y={0} width={plotW} height={h} />
          </clipPath>
        </defs>
        {background(h)}
        <g clipPath={`url(#${clip})`}>
          {placed.map((p, j) => (
            <LaneMark
              key={p.key}
              p={p}
              laneId={lane.id}
              mid={mid}
              fadeId={`${fadeId}-${j}`}
              inlineLabel={false}
              ids={{ mark: "tl-pick-mark", cluster: "tl-pick-cluster" }}
              onCluster={onCluster}
              onPick={onPick}
              onEnter={onEnter}
              onLeave={onLeave}
            />
          ))}
          {labels.map((l) => (
            <text
              key={l.key}
              data-testid={l.place ? "tl-pick-place" : "tl-pick-label"}
              data-place={l.place}
              data-line={l.line}
              x={l.x}
              y={LANE_H + l.line * PICK_LINE_H + 6}
              className={`pointer-events-none text-[11px] ${l.place ? "fill-muted-foreground italic" : "fill-foreground"}`}
            >
              {l.text}
            </text>
          ))}
        </g>
      </svg>
    </section>
  );
}
