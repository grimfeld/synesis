// The row of tabs (spec #642): what is open together in a Window, one
// arrangement of Panes per tab, one shown. The state and its rules live in
// `src/lib/panes.ts` (`tabsReducer`); this draws them, above the Panes.
//
// Shown only with two tabs or more, and only where tabs are available (where
// two Panes fit, `twoPanesFit`): elsewhere only the tab in use shows, and the
// row comes back with the room. A tablist: one Tab stop, the arrow keys, Home
// and End move between tabs and show the one they reach. Each tab's × closes
// it (Cmd/Ctrl+W closes the one shown: the Close tab Command); the × is no Tab
// stop, the keys being the keyboard's way.
import { useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { Plus, X } from "lucide-react";
import { cn } from "cn";
import { useT } from "@/i18n";
import { useStore } from "@/lib/store";
import { tabLabel, tabTitles } from "@/lib/tabs";
import { tabAfter, type View } from "@/lib/panes";
import { IconButton } from "@/components/IconButton";
import { shortcut } from "@/lib/keys";
import { focusShownTab } from "@/lib/focusPane";

/** The id of the Panes' box, which the tabs control. */
export const TAB_PANEL_ID = "tab-panel";

/** The name of a view in a tab: a document's title, a whole-pane view's name. */
function useViewTitle(): (v: View) => string | undefined {
  const s = useStore();
  const t = useT();
  return (v) => (v.kind === "doc" ? s.docsById.get(v.id)?.title : t.views[v.kind]);
}

/** Whether the row of tabs is on screen: two tabs or more, where tabs are available. */
export function useTabRowShown(): boolean {
  const s = useStore();
  return s.twoPanesFit && s.tabs.tabs.length > 1;
}

export function TabRow() {
  const s = useStore();
  const t = useT();
  const title = useViewTitle();
  const shown = useTabRowShown();
  const listRef = useRef<HTMLDivElement>(null);
  const { tabs, shown: current } = s.tabs;

  // The tab shown stays in view when the row scrolls. By hand, not
  // scrollIntoView, which would scroll the clipped boxes around it too.
  useLayoutEffect(() => {
    const list = listRef.current;
    // The tab's box: the tab and its ×.
    const el = list?.querySelector<HTMLElement>(`[data-tab="${current}"]`)?.parentElement;
    if (!list || !el) return;
    if (el.offsetLeft < list.scrollLeft) list.scrollLeft = el.offsetLeft;
    else if (el.offsetLeft + el.offsetWidth > list.scrollLeft + list.clientWidth)
      list.scrollLeft = el.offsetLeft + el.offsetWidth - list.clientWidth;
  }, [current, tabs.length, shown]);

  if (!shown) return null;

  const show = (index: number, focus: boolean) => {
    s.dispatchPanes({ type: "showTab", index });
    if (focus) requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-tab="${index}"]`)?.focus());
  };

  // The focus lands in the tab shown next (CLAUDE.md, Keyboard focus).
  const close = (index: number) => {
    s.dispatchPanes({ type: "closeTab", index });
    focusShownTab(true);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const last = tabs.length - 1;
    const to =
      e.key === "ArrowRight" ? tabAfter(current, tabs.length, 1)
      : e.key === "ArrowLeft" ? tabAfter(current, tabs.length, -1)
      : e.key === "Home" ? 0
      : e.key === "End" ? last
      : null;
    if (to === null) return;
    e.preventDefault();
    show(to, true);
  };

  return (
    <div className="flex h-9 min-w-0 shrink-0 items-stretch border-b bg-muted/40">
      <div
        ref={listRef}
        role="tablist"
        aria-label={t.tab_row}
        data-testid="tab-row"
        className="thin-scroll flex min-w-0 items-stretch overflow-x-auto overflow-y-hidden"
        onKeyDown={onKeyDown}
      >
        {tabs.map((tab, i) => {
          const titles = tabTitles(tab, title);
          const label = tabLabel(titles);
          const selected = i === current;
          return (
            <div
              key={tab.key}
              role="presentation"
              className={cn(
                "flex w-48 min-w-24 shrink items-stretch border-r",
                selected
                  ? "bg-background font-medium text-foreground shadow-[inset_0_-2px_0_var(--ring)]"
                  : "text-muted-foreground hover:bg-background/60 hover:text-foreground",
              )}
            >
              <button
                type="button"
                role="tab"
                id={`tab-${tab.key}`}
                aria-selected={selected}
                aria-controls={selected ? TAB_PANEL_ID : undefined}
                aria-label={label}
                title={label}
                tabIndex={selected ? 0 : -1}
                data-testid="tab"
                data-tab={i}
                className={cn(
                  "flex min-w-0 flex-1 items-center gap-1.5 pl-3 pr-1 text-left text-xs outline-none",
                  "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                )}
                onClick={() => show(i, false)}
              >
                {titles.map((name, n) => (
                  <span key={n} className="flex min-w-0 items-center gap-1.5" style={{ flex: "1 1 0" }}>
                    {n > 0 && (
                      <span aria-hidden className="shrink-0 text-muted-foreground">
                        |
                      </span>
                    )}
                    <span className="min-w-0 truncate">{name}</span>
                  </span>
                ))}
              </button>
              <button
                type="button"
                tabIndex={-1}
                aria-label={t.tab_close_named(label)}
                title={t.tab_close}
                data-testid="tab-close"
                className={cn(
                  "m-1 flex size-5 shrink-0 items-center justify-center self-center rounded-sm text-muted-foreground",
                  "hover:bg-muted hover:text-foreground",
                )}
                onClick={() => close(i)}
              >
                <X className="size-3.5" />
              </button>
            </div>
          );
        })}
      </div>
      <IconButton
        label={t.tab_new}
        shortcut={shortcut("T")}
        data-testid="tab-new"
        className="m-0.5 shrink-0 self-center"
        onClick={() => s.dispatchPanes({ type: "newTab" })}
      >
        <Plus />
      </IconButton>
    </div>
  );
}
