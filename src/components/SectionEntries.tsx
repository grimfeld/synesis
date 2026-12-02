// The Section entries under one document's row on a Hub (PLAN §35.2): one
// indented entry per Section the document is found in, labelled with its
// heading path and the excerpt around the first Mention there. Clicking one
// opens the Writing at that Section (Cmd/Ctrl: in the other Pane, still at
// the Section); the document's own row keeps opening it at the top.
import type { ReactNode } from "react";
import { useStore } from "@/lib/store";
import { breadcrumb, CRUMB, type SectionEntry } from "@/lib/sections";
import type { SectionPath } from "@/lib/headings";

export function SectionEntries<E extends SectionEntry>({
  docId,
  entries,
  action,
}: {
  docId: string;
  entries: E[];
  /** A control beside each entry (Unlinked mentions' link button). */
  action?: (entry: E) => ReactNode;
}) {
  const s = useStore();
  if (entries.length === 0) return null;
  return (
    <ul className="ml-4 border-l pl-1" data-testid="section-entries">
      {entries.map((e) => (
        <li key={JSON.stringify(e.section)} className="flex items-start gap-1">
          <button
            type="button"
            data-testid="section-entry"
            className="min-w-0 flex-1 rounded-md px-2 py-1 text-left transition-colors hover:bg-accent"
            onClick={s.openDocOnClick(docId, e.section)}
          >
            <SectionLabel path={e.section} />
            {e.excerpt && (
              <div
                data-testid="section-excerpt"
                className="mt-0.5 line-clamp-2 text-xs text-muted-foreground break-words"
              >
                {e.excerpt}
              </div>
            )}
          </button>
          {action?.(e)}
        </li>
      ))}
    </ul>
  );
}

/**
 * "par. 12 › Hope": the outer parents drop first (to an ellipsis) and what
 * remains of them truncates, while the deepest heading is kept whole: it
 * moves to a line of its own and wraps when it does not fit beside them, so
 * the label never runs wider than its row.
 */
export function SectionLabel({ path }: { path: SectionPath }) {
  const { elided, parents, last } = breadcrumb(path);
  const lead = [...(elided ? ["…"] : []), ...parents];
  return (
    <div
      data-testid="section-label"
      title={path.join(CRUMB)}
      className="flex min-w-0 flex-wrap items-baseline text-sm"
    >
      {lead.length > 0 && (
        <span className="min-w-0 max-w-full overflow-hidden text-ellipsis whitespace-pre text-muted-foreground">
          {lead.join(CRUMB) + CRUMB}
        </span>
      )}
      <span className="min-w-0 max-w-full font-medium break-words">
        {last}
      </span>
    </div>
  );
}
