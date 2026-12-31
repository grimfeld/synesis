// The search that goes to what it finds and hides nothing (PLAN §53, spec
// #534): one box and its list for the Timeline (`TimelineSearch`) and the Map
// (`MapSearch`). Typing lists the matches, each with its kind and what the view
// makes of it; choosing one is the view's. Last, when the view offers it,
// "Show only matches for '…'". The box is the pickers' combobox
// (`useCombobox`): ↑ ↓ go through the list, Enter chooses (the first match
// with nothing pointed at), Escape closes the list, then empties the box,
// the focus staying in it. Only this component renders while typing.
import { useMemo, type ReactNode } from "react";
import { ListFilter, Search } from "lucide-react";
import { cn } from "cn";
import type { DocSummary } from "@/lib/api";
import { hold, useCombobox } from "@/lib/useCombobox";
import { useFormat } from "@/i18n";
import { TypeDot } from "@/components/DocLink";
import { Input } from "@/components/ui/input";

/** The matches listed at once; the list says how many more there are. */
export const MATCHES_SHOWN = 50;

/** One match as the list shows it. */
export interface SearchOption {
  doc: DocSummary;
  /** The line under the title: its kind, and what else it says. */
  detail: string;
  /** What the view makes of it, in italics; null when it is there as it is. */
  note: string | null;
  /** The view's word for what it makes of it, as `data-state` (for tests). */
  state: string;
}

/** The words of one view's search. */
export interface SearchWords {
  placeholder: string;
  /** The box's and the list's accessible name. */
  label: string;
  none: (q: string) => string;
  more: (n: string, count: number) => string;
  /** The last entry; its absence (with `onShowOnly`'s) leaves it out. */
  only?: (q: string) => string;
}

export function SearchList<M>({
  testid,
  words,
  find,
  describe,
  loaded,
  wide = false,
  cut = false,
  alignEnd = false,
  onChoose,
  onShowOnly,
}: {
  /** The box's test id; the list's parts are named after it (`-list`, `-option`, `-none`, `-more`, `-only`, `-title`). */
  testid: string;
  words: SearchWords;
  /** Every match for the text typed, best first; keep it stable (`useCallback`). */
  find: (q: string) => M[];
  /** What a match listed shows; asked only of those listed. */
  describe: (m: M) => SearchOption;
  /** What the matches say is read: until then the list stays shut. */
  loaded: boolean;
  /** The box takes the row's width (a phone's row). */
  wide?: boolean;
  /** Long titles are cut, the full one in the tooltip, rather than wrapped. */
  cut?: boolean;
  /** The list ends where the box does and opens leftwards: for a box near the right end. */
  alignEnd?: boolean;
  /** A match was chosen; the list has closed and the box emptied. */
  onChoose: (m: M) => void;
  /** "Show only matches" was chosen with this text; the box keeps the focus. */
  onShowOnly?: (q: string) => void;
}): ReactNode {
  const fmt = useFormat();
  const box = useCombobox("");
  const { q, active } = box;
  const matches = useMemo(() => find(q), [find, q]);
  const shown = matches.slice(0, MATCHES_SHOWN);
  const more = matches.length - shown.length;
  const only = words.only && onShowOnly ? words.only : null;

  const leave = () => {
    box.setDraft("");
    box.close();
  };
  const choose = (m: M) => {
    leave();
    onChoose(m);
  };
  // The box keeps the focus: it is where the next search is typed.
  const showOnly = () => {
    onShowOnly?.(q);
    leave();
  };
  const { open, inputProps, listProps, optionProps } = box.bind({
    value: "",
    count: matches.length > 0 ? shown.length + (only ? 1 : 0) : 0,
    listed: q !== "" && loaded,
    escapeClosesList: true,
    onType: () => {},
    // Escape on a closed list empties the box; on an empty one it is the view's.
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
      if (i < shown.length) choose(shown[i]);
      else if (only) showOnly();
    },
  });
  const none = open && matches.length === 0 ? words.none(q) : null;
  // With nothing matching, the message shows and there is no list to say is open.
  const listed = open && !none;
  const moreLine = open && more > 0 ? words.more(fmt.number(more), more) : null;
  const row = "flex min-w-0 cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-left text-xs";

  return (
    <div className={cn("relative min-w-0", wide && "flex-1")}>
      <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        {...inputProps}
        aria-expanded={listed}
        aria-controls={listed ? listProps.id : undefined}
        data-testid={testid}
        aria-label={words.label}
        placeholder={words.placeholder}
        autoComplete="off"
        className={cn("h-8 pl-7 text-xs", wide ? "w-full" : "w-40")}
      />
      {/* Always mounted, so a screen reader announces what appears in it. */}
      <span role="status" className="sr-only">
        {none ?? moreLine}
      </span>
      {open && (
        <div
          data-testid={`${testid}-list`}
          className={cn(
            "absolute top-full z-30 mt-1 w-80 max-w-[calc(100vw-1rem)] rounded-lg border bg-popover text-popover-foreground shadow-md",
            alignEnd ? "right-0" : "left-0",
          )}
        >
          {none ? (
            <p data-testid={`${testid}-none`} className="min-w-0 px-3 py-2 text-xs break-words text-muted-foreground">
              {none}
            </p>
          ) : (
            // Never a Tab stop, though it scrolls: the arrows go through it. A press
            // anywhere on it, its scrollbar included, leaves the focus in the box.
            <ul
              {...listProps}
              tabIndex={-1}
              onMouseDown={hold}
              aria-label={words.label}
              className={cn("thin-scroll max-h-80 overflow-auto px-1 pt-1", only ? "scroll-pb-14" : "pb-1")}
            >
              {shown.map((m, i) => {
                const o = describe(m);
                return (
                  <Match
                    key={o.doc.id}
                    testid={testid}
                    option={o}
                    cut={cut}
                    {...optionProps(i)}
                    className={cn(row, active === i && "bg-accent text-accent-foreground")}
                    onClick={() => choose(m)}
                  />
                );
              })}
              {moreLine && (
                <li role="presentation" data-testid={`${testid}-more`} className="px-2 py-1.5 text-xs text-muted-foreground">
                  {moreLine}
                </li>
              )}
              {/* Pinned at the foot, so it is there however long the list. */}
              {only && (
                <li
                  {...optionProps(shown.length)}
                  data-testid={`${testid}-only`}
                  className="sticky bottom-0 cursor-pointer border-t bg-popover py-1"
                  onClick={showOnly}
                >
                  <span className={cn(row, active === shown.length && "bg-accent text-accent-foreground")}>
                    <ListFilter className="size-3.5 shrink-0" />
                    <span className="min-w-0 break-words">{only(q)}</span>
                  </span>
                </li>
              )}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** One match: its title, its kind and what else it says, and what the view makes of it. */
function Match({
  testid,
  option,
  cut,
  ...props
}: { testid: string; option: SearchOption; cut: boolean } & React.ComponentProps<"li">) {
  const { doc, detail, note, state } = option;
  const line = cn("min-w-0", cut && "truncate");
  return (
    <li {...props} data-testid={`${testid}-option`} data-doc={doc.id} data-state={state}>
      <TypeDot type={doc.type} className="mt-1" />
      <span className={cn("flex min-w-0 flex-1 flex-col", !cut && "break-words")}>
        <span data-testid={`${testid}-title`} className={line} title={cut ? doc.title : undefined}>
          {doc.title}
        </span>
        <span className={cn(line, "text-muted-foreground")} title={cut ? detail : undefined}>
          {detail}
        </span>
        {note && <span className="min-w-0 text-muted-foreground italic">{note}</span>}
      </span>
    </li>
  );
}
