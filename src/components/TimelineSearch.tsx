// The Timeline's search (PLAN §53): it goes to a Subject or an Event and hides
// nothing. Its list is every match by title (`searchTimeline`), each with its
// kind, its Dates as written, and whether the Timeline leaves it out; choosing
// one picks it, or opens its Hub when nothing can be drawn. Last, "Show only
// matches for '…'" sets the title filter. The box is the pickers' combobox
// (`useCombobox`); only this component renders while typing, not the Timeline.
import { useMemo } from "react";
import { ListFilter, Search } from "lucide-react";
import { cn } from "cn";
import type { DatedProperty, DocSummary } from "@/lib/api";
import type { Lane } from "@/lib/timeline";
import { openInTimeline } from "@/lib/timelineFilters";
import type { TimelinePick } from "@/lib/timelinePick";
import { matchFacts, MATCHES_SHOWN, searchTimeline, timelineFacts, type MatchFacts } from "@/lib/timelineSearch";
import { focusHubOnOpen } from "@/lib/hubFocus";
import { useStore } from "@/lib/store";
import { hold, useCombobox } from "@/lib/useCombobox";
import { useFormat, useT } from "@/i18n";
import { TypeDot } from "@/components/DocLink";
import { Input } from "@/components/ui/input";

export function TimelineSearch({
  rows,
  lanes,
  matched,
  hiddenLanes,
  loaded,
  wide = false,
  onPick,
  onShowOnly,
}: {
  /** Every Date row, unfiltered. */
  rows: DatedProperty[];
  /** The Lanes with no filter: what the Timeline can draw. */
  lanes: Lane[];
  /** The Lanes the filters leave, before "only what's on screen". */
  matched: Lane[];
  hiddenLanes: string[];
  /** The Dates are read: until then no match can say what it has. */
  loaded: boolean;
  /** The box takes the row's width (a phone's row). */
  wide?: boolean;
  /** Pick this and move to its years, the focus on what it opens. */
  onPick: (pick: TimelinePick) => void;
  /** Set the title filter. */
  onShowOnly: (text: string) => void;
}) {
  const s = useStore();
  const t = useT();
  const fmt = useFormat();
  const box = useCombobox("");
  const { q, active } = box;
  const matches = useMemo(() => searchTimeline(s.docs, q), [s.docs, q]);
  const facts = useMemo(
    () => timelineFacts({ rows, lanes, matched, hiddenLanes }),
    [rows, lanes, matched, hiddenLanes],
  );
  const shown = matches.slice(0, MATCHES_SHOWN);
  const more = matches.length - shown.length;

  const leave = () => {
    box.setDraft("");
    box.close();
  };
  const go = (doc: DocSummary) => {
    leave();
    if (matchFacts(doc, facts).state !== "undrawn") return onPick(openInTimeline(doc).pick);
    focusHubOnOpen(doc.id);
    s.openDoc(doc.id);
  };
  // The box keeps the focus: it is where the next search is typed.
  const showOnly = () => {
    onShowOnly(q);
    leave();
  };
  const { open, inputProps, listProps, optionProps } = box.bind({
    value: "",
    count: matches.length > 0 ? shown.length + 1 : 0,
    listed: q !== "" && loaded,
    escapeClosesList: true,
    onType: () => {},
    // Escape on a closed list empties the box; on an empty one it is the Timeline's.
    onKey: (e) => {
      if (e.key !== "Escape" || open || !box.draft) return false;
      e.stopPropagation();
      box.setDraft("");
      return true;
    },
    // With nothing pointed at, the first match.
    onEnter: (active) => {
      const i = active ?? 0;
      if (!open || matches.length === 0) return;
      if (i < shown.length) go(shown[i]);
      else showOnly();
    },
  });
  const none = open && matches.length === 0 ? t.tl_search_none(q) : null;
  // With nothing matching, the message shows and there is no list to say is open.
  const listed = open && !none;
  const moreLine = open && more > 0 ? t.tl_search_more(fmt.number(more), more) : null;
  const row = "flex min-w-0 cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-left text-xs";

  return (
    <div className={cn("relative min-w-0", wide && "flex-1")}>
      <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        {...inputProps}
        aria-expanded={listed}
        aria-controls={listed ? listProps.id : undefined}
        data-testid="tl-search"
        aria-label={t.tl_search_label}
        placeholder={t.tl_search}
        autoComplete="off"
        className={cn("h-8 pl-7 text-xs", wide ? "w-full" : "w-40")}
      />
      {/* Always mounted, so a screen reader announces what appears in it. */}
      <span role="status" className="sr-only">
        {none ?? moreLine}
      </span>
      {open && (
        <div
          data-testid="tl-search-list"
          className="absolute left-0 top-full z-30 mt-1 w-80 max-w-[calc(100vw-1rem)] rounded-lg border bg-popover text-popover-foreground shadow-md"
        >
          {none ? (
            <p data-testid="tl-search-none" className="min-w-0 px-3 py-2 text-xs break-words text-muted-foreground">
              {none}
            </p>
          ) : (
            // Never a Tab stop, though it scrolls: the arrows go through it. A press
            // anywhere on it, its scrollbar included, leaves the focus in the box.
            <ul {...listProps} tabIndex={-1} onMouseDown={hold} aria-label={t.tl_search_label} className="thin-scroll max-h-80 scroll-pb-14 overflow-auto px-1 pt-1">
              {shown.map((d, i) => (
                <Match
                  key={d.id}
                  doc={d}
                  facts={matchFacts(d, facts)}
                  {...optionProps(i)}
                  className={cn(row, active === i && "bg-accent text-accent-foreground")}
                  onClick={() => go(d)}
                />
              ))}
              {moreLine && (
                <li role="presentation" data-testid="tl-search-more" className="px-2 py-1.5 text-xs text-muted-foreground">
                  {moreLine}
                </li>
              )}
              {/* Pinned at the foot, so it is there however long the list. */}
              <li
                {...optionProps(shown.length)}
                data-testid="tl-search-only"
                className="sticky bottom-0 cursor-pointer border-t bg-popover py-1"
                onClick={showOnly}
              >
                <span className={cn(row, active === shown.length && "bg-accent text-accent-foreground")}>
                  <ListFilter className="size-3.5 shrink-0" />
                  <span className="min-w-0 break-words">{t.tl_search_only(q)}</span>
                </span>
              </li>
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** One match: its title, its kind and Dates, and what the Timeline makes of it. */
function Match({ doc, facts, ...props }: { doc: DocSummary; facts: MatchFacts } & React.ComponentProps<"li">) {
  const t = useT();
  const { state } = facts;
  const dates = facts.dates.length > 0 ? facts.dates.join(" · ") : state === "undrawn" ? null : t.tl_search_by_events;
  const note =
    state === "undrawn"
      ? t.tl_search_undrawn
      : state === "hidden"
        ? t.tl_search_hidden
        : state === "filtered"
          ? t.tl_search_filtered
          : null;
  return (
    <li {...props} data-testid="tl-search-option" data-doc={doc.id} data-state={state}>
      <TypeDot type={doc.type} className="mt-1" />
      <span className="flex min-w-0 flex-1 flex-col break-words">
        <span data-testid="tl-search-title" className="min-w-0">
          {doc.title}
        </span>
        <span className="min-w-0 text-muted-foreground">
          {t.types[doc.type] ?? doc.type}
          {dates && ` · ${dates}`}
        </span>
        {note && <span className="min-w-0 text-muted-foreground italic">{note}</span>}
      </span>
    </li>
  );
}
