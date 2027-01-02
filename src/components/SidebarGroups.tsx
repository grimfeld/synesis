// The sidebar's automatic folded lists (PLAN §28.6, §61.7): one list of rows,
// each with a chevron and a count, used by the Sources' Shelves and the
// Artifacts' groups by kind; and the one document row of the plain lists. The
// user's own folders are in SidebarFolders.tsx.

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "cn";
import { api, type DocSummary, type DocType, type LibraryEntry } from "@/lib/api";
import { ancestorsOf, sourceFolders, UNSHELVED, type SourceNode } from "@/lib/library";
import { kindGroupKey, kindGroups } from "@/lib/artifactKinds";
import { useQuery } from "@/lib/useQuery";
import { useStore } from "@/lib/store";
import { useT } from "@/i18n";
import {
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { TypeDot } from "./DocLink";

/**
 * What is unfolded in a folded list, remembered per row. Everything starts
 * folded; `want` (the way to the open document) unfolds by itself whenever the
 * open document or that way changes. Only adds: whatever else the reader
 * unfolded stays as it was.
 */
function useUnfolded(activeId: string | null, want: readonly string[]) {
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = (k: string) =>
    setOpen((o) => {
      const n = new Set(o);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  // A string, so a new array with the same keys doesn't unfold again what the reader folded.
  const wantKey = want.join("\n");
  useEffect(() => {
    if (!wantKey) return;
    const keys = wantKey.split("\n");
    setOpen((o) => (keys.every((k) => o.has(k)) ? o : new Set([...o, ...keys])));
  }, [activeId, wantKey]);
  return { open, toggle };
}

/** One group of a `GroupList`: its key in the open set, words, count and data attributes. */
interface ListGroup {
  key: string;
  label: ReactNode;
  count: number;
  attrs?: Record<`data-${string}`, string>;
}

/**
 * Groups as chevron rows with a count; an unfolded group shows `children(g)`
 * beneath it.
 */
function GroupList<G extends ListGroup>({
  groups,
  testId,
  open,
  toggle,
  children,
}: {
  groups: G[];
  testId: string;
  open: ReadonlySet<string>;
  toggle: (key: string) => void;
  children: (group: G) => ReactNode;
}) {
  return (
    <SidebarMenu>
      {groups.map((g) => {
        const isOpen = open.has(g.key);
        return (
          <SidebarMenuItem key={g.key}>
            <SidebarMenuButton
              data-testid={testId}
              {...g.attrs}
              size="sm"
              className="pl-6"
              aria-expanded={isOpen}
              onClick={() => toggle(g.key)}
            >
              <ChevronRight
                className={cn(
                  "size-3.5 text-muted-foreground transition-transform",
                  isOpen && "rotate-90",
                )}
              />
              <span>{g.label}</span>
            </SidebarMenuButton>
            <SidebarMenuBadge>{g.count}</SidebarMenuBadge>
            {isOpen && <ul className="flex min-w-0 flex-col gap-0.5 py-0.5">{children(g)}</ul>}
          </SidebarMenuItem>
        );
      })}
    </SidebarMenu>
  );
}

/** A document's button in a sidebar list (`doc-item`): its dot and title; opens it. */
function DocItemButton({
  id,
  type,
  label,
  title,
  activeId,
  className,
}: {
  id: string;
  type: DocType;
  label: string;
  title: string;
  activeId: string | null;
  className?: string;
}) {
  const s = useStore();
  return (
    <SidebarMenuButton
      data-testid="doc-item"
      size="sm"
      className={className}
      isActive={activeId === id}
      {...s.openDocClicks(id)}
      title={title}
    >
      <TypeDot type={type} className="ml-0.5" />
      <span>{label}</span>
    </SidebarMenuButton>
  );
}

/** A document's row in a sidebar list, titled by its path. */
export function DocItemRow({
  doc,
  activeId,
  className,
}: {
  doc: DocSummary;
  activeId: string | null;
  className: string;
}) {
  return (
    <SidebarMenuItem>
      <DocItemButton
        id={doc.id}
        type={doc.type}
        label={doc.label}
        title={doc.path}
        activeId={activeId}
        className={className}
      />
    </SidebarMenuItem>
  );
}

/**
 * The Sources, on the Library's Shelves (PLAN §28.5–6): a folder per kind
 * that has any, then Unshelved, and each Source's parts beneath it. A parent
 * is a Source too, so its row opens it and only its chevron folds it.
 */
export function SourceTree({ activeId }: { activeId: string | null }) {
  const t = useT();
  const { data } = useQuery<LibraryEntry[]>({
    key: ["sidebar-sources"],
    deps: { types: ["source"] },
    fetch: () => api.library(),
    quiet: true,
  });
  const entries = useMemo(() => data ?? [], [data]);
  const folders = useMemo(() => sourceFolders(entries), [entries]);
  // The way to the open Source, so its row is always in sight.
  const want = useMemo(() => {
    if (!activeId) return [];
    const folder = folders.find((f) => f.nodes.some((n) => holds(n, activeId)));
    if (!folder) return [];
    return [`f:${folder.id}`, ...ancestorsOf(entries, activeId).map((a) => `s:${a.id}`)];
  }, [activeId, entries, folders]);
  const { open, toggle } = useUnfolded(activeId, want);
  const groups = folders.map((f) => ({
    key: `f:${f.id}`,
    label: f.id === UNSHELVED ? t.shelf_unshelved : t.shelf_folders[f.id],
    count: f.nodes.length,
    attrs: { "data-shelf": f.id },
    nodes: f.nodes,
  }));
  return (
    <GroupList groups={groups} testId="source-folder" open={open} toggle={toggle}>
      {(g) =>
        g.nodes.map((n) => (
          <SourceRow key={n.entry.id} node={n} depth={1} open={open} toggle={toggle} activeId={activeId} />
        ))
      }
    </GroupList>
  );
}

function holds(n: SourceNode, id: string): boolean {
  return n.entry.id === id || n.children.some((c) => holds(c, id));
}

function SourceRow({
  node,
  depth,
  open,
  toggle,
  activeId,
}: {
  node: SourceNode;
  depth: number;
  open: ReadonlySet<string>;
  toggle: (k: string) => void;
  activeId: string | null;
}) {
  const t = useT();
  const key = `s:${node.entry.id}`;
  const isOpen = open.has(key);
  const parent = node.children.length > 0;
  return (
    <li className="min-w-0">
      {/* Indented by depth rather than by nested menus, whose borders and
          margins would eat a 16rem rail by the third level. */}
      <div className="flex min-w-0 items-center" style={{ paddingLeft: `${depth * 0.75 + 0.75}rem` }}>
        {parent ? (
          <button
            type="button"
            data-testid="source-node-toggle"
            aria-expanded={isOpen}
            aria-label={isOpen ? t.parts_hide : t.parts_show}
            className="flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
            onClick={() => toggle(key)}
          >
            <ChevronRight className={cn("size-3.5 transition-transform", isOpen && "rotate-90")} />
          </button>
        ) : (
          <span className="size-5 shrink-0" />
        )}
        <DocItemButton
          id={node.entry.id}
          type="source"
          label={node.entry.title}
          title={node.entry.title}
          activeId={activeId}
          className="min-w-0 flex-1"
        />
      </div>
      {parent && isOpen && (
        <ul className="flex min-w-0 flex-col gap-0.5 pt-0.5">
          {node.children.map((c) => (
            <SourceRow key={c.entry.id} node={c} depth={depth + 1} open={open} toggle={toggle} activeId={activeId} />
          ))}
        </ul>
      )}
    </li>
  );
}

/**
 * The Artifacts in one group per kind in use, then those without a kind
 * (spec #669), like the Sources' Shelves: folded at first, and the group of
 * the Artifact opened unfolds by itself.
 */
export function ArtifactKindGroups({ docs, activeId }: { docs: DocSummary[]; activeId: string | null }) {
  const t = useT();
  const groups = useMemo(
    () =>
      kindGroups(docs).map((g) => ({
        key: kindGroupKey(g.kind),
        label: g.kind ? t.artifact.kind_groups[g.kind] : t.artifact.kind_group_none,
        count: g.docs.length,
        attrs: { "data-kind": kindGroupKey(g.kind) },
        docs: g.docs,
      })),
    [docs, t],
  );
  const active = groups.find((g) => g.docs.some((d) => d.id === activeId));
  const { open, toggle } = useUnfolded(activeId, active ? [active.key] : []);
  return (
    <GroupList groups={groups} testId="artifact-kind-group" open={open} toggle={toggle}>
      {(g) => g.docs.map((d) => <DocItemRow key={d.id} doc={d} activeId={activeId} className="pl-11" />)}
    </GroupList>
  );
}
