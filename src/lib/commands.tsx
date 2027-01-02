// The Command registry: one list feeds the Command Palette, keyboard
// shortcuts and the Settings shortcut table. Commands are built from the
// store so they can navigate and open dialogs; editor commands act on the
// mounted editor.
import { useMemo } from "react";
import { flushSync } from "react-dom";
import type { LucideIcon } from "lucide-react";
import {
  ArrowLeft,
  ArrowLeftRight,
  Upload,
  ArrowRight,
  ArrowLeftToLine,
  ArrowRightToLine,
  BookOpenText,
  BookPlus,
  Amphora,
  CircleHelp,
  Code,
  Download,
  Info,
  Languages,
  LayoutDashboard,
  Columns2,
  Copy,
  Lock,
  LockOpen,
  Presentation,
  Dices,
  FilePlus,
  LayoutGrid,
  MapPin,
  Network,
  PenLine,
  RefreshCw,
  Shapes,
  Search,
  SquareSplitHorizontal,
  AppWindow,
  Waypoints,
  X,
  Zap,
  FolderInput,
  NotebookPen,
  Merge,
  SquareArrowOutUpRight,
  SquarePlus,
} from "lucide-react";
import { api, CREATABLE_TYPES, WRITING_TYPES, type DocType } from "@/lib/api";
import { typeAliases } from "@/lib/paletteQuery";
import { placesOfDocument, placesOfScripture } from "@/lib/placesOf";
import { useStore } from "@/lib/store";
import { useHasKin } from "@/lib/useHasKin";
import { IS_MAC } from "@/lib/keys";
import { useT } from "@/i18n";
import type { Dict } from "@/i18n/en";
import { tutorial, tutorialIds } from "@/lib/tutorials";
import { VIEW_KINDS, VIEW_REGISTRY, navCommandId } from "@/lib/views";
import { useTutorials } from "@/lib/tutorialState";
import { useAppearance } from "@/lib/appearance";
import { useFillKinds } from "@/lib/fillKinds";
import { useDrawBorder, useImportBorder, useRegionIds } from "@/lib/useBorders";
import { useRoughBorder, useRoughBorderIds } from "@/lib/roughBorders";
import { checkForUpdate, isDesktopApp } from "@/lib/updater";
import { openInNewWindow, windowsOffered } from "@/lib/windows";
import { SOURCE_URL, openExternal } from "@/lib/links";
import { toast } from "sonner";
import { whenBoard } from "@/lib/activeBoard";
import { openStudyNote } from "@/lib/openStudyNote";
import { offersNewDashboard, runNewDashboard } from "@/lib/newDashboard";
import { focusOpenedPane, focusShownTab, leaveFocus } from "@/lib/focusPane";
import {
  EDITOR_COMMANDS,
  getActiveEditor,
  useBoxActive,
  useHasEditor,
} from "@/editor/active";

export type CommandGroup = "create" | "navigate" | "editor" | "help";

export interface Command {
  id: string;
  title: string;
  group: CommandGroup;
  icon?: LucideIcon;
  /** Spec like "Mod+Shift+P"; see src/lib/keys.ts. */
  shortcut?: string;
  /**
   * The shortcut wins over the editor's own binding for the same keys. For
   * Back and Forward: CodeMirror binds Alt+←/→ to a syntax motion off macOS,
   * and handling the key there left Back dead whenever a page had focus.
   */
  overEditor?: boolean;
  /**
   * The app menu holds this shortcut on macOS in the desktop app
   * (`src-tauri/src/menu.rs`) and runs the Command from there
   * (`useAppMenu`), so the window's own keydown leaves the key to it.
   */
  inAppMenu?: boolean;
  keywords?: string;
  run: () => void;
}

const TYPE_ICON: Partial<Record<DocType, LucideIcon>> = {
  artifact: Amphora,
  composition: PenLine,
  dashboard: LayoutDashboard,
  translation: Languages,
};

/**
 * Panes (spec #35): what the last-used Pane shows, opened beside it, where
 * two fit; with two open, closing the last-used one or swapping their sides.
 * Windows (#51), where `windows` are offered (desktop only): the document in
 * the last-used Pane, in a Window of its own.
 */
export function paneCommands(
  s: Pick<ReturnType<typeof useStore>, "twoPanesFit" | "view" | "panes" | "openInOther" | "dispatchPanes">,
  t: Pick<Dict, "pane_open_other" | "window_open" | "pane_close" | "pane_swap">,
  windows: boolean,
): Command[] {
  const list: Command[] = [];
  if (s.twoPanesFit)
    list.push({
      id: "pane.open_other",
      title: t.pane_open_other,
      group: "navigate",
      icon: SquareSplitHorizontal,
      keywords: "pane split side by side two documents beside open other",
      run: () => {
        // Run from the palette's timeout, React would render the new Pane in
        // a task of its own, which the next frame, where the focus moves, can
        // beat on a busy machine: the focus would stay in this Pane.
        flushSync(() => s.openInOther(s.view));
        focusOpenedPane();
      },
    });
  if (s.view.kind === "doc" && windows) {
    const id = s.view.id;
    list.push({
      id: "window.open",
      title: t.window_open,
      group: "navigate",
      icon: AppWindow,
      keywords: "window new separate screen monitor detach",
      run: () => void openInNewWindow(id).catch(console.error),
    });
  }
  if (s.panes.panes.length === 2)
    list.push(
      {
        id: "pane.close",
        title: t.pane_close,
        group: "navigate",
        icon: X,
        keywords: "pane close one single",
        run: () => s.dispatchPanes({ type: "close" }),
      },
      {
        id: "pane.swap",
        title: t.pane_swap,
        group: "navigate",
        icon: ArrowLeftRight,
        keywords: "pane swap switch sides exchange left right",
        run: () => s.dispatchPanes({ type: "swap" }),
      },
    );
  return list;
}

/**
 * Tabs (spec #642), where they are available (where two Panes fit): a new tab
 * on Home at the end of the row, shown at once. The focus goes into it when
 * what held it went with the tab left. With two tabs or more, closing the one
 * shown: the one after it is shown, else the one before, and the focus lands in it.
 */
export function tabCommands(
  s: Pick<ReturnType<typeof useStore>, "twoPanesFit" | "dispatchPanes" | "tabs" | "view" | "docTab">,
  t: Pick<Dict, "tab_new" | "tab_open_new" | "tab_next" | "tab_previous" | "tab_close">,
): Command[] {
  if (!s.twoPanesFit) return [];
  // Each change first takes the focus from what holds it (`leaveFocus`), so
  // a title being typed is kept.
  const cycle = (step: 1 | -1) => () => {
    const from = leaveFocus();
    s.dispatchPanes({ type: "cycleTab", step });
    focusOpenedPane(from);
  };
  const list: Command[] = [
    {
      id: "tab.new",
      title: t.tab_new,
      group: "navigate",
      icon: SquarePlus,
      shortcut: "Mod+T",
      keywords: "tab new open another arrangement panes",
      run: () => {
        const from = leaveFocus();
        s.dispatchPanes({ type: "newTab" });
        focusOpenedPane(from);
      },
    },
    {
      id: "tab.open_new",
      title: t.tab_open_new,
      group: "navigate",
      icon: SquareArrowOutUpRight,
      keywords: "tab new open page another duplicate copy",
      run: () => {
        const from = leaveFocus();
        s.dispatchPanes({ type: "newTab", view: s.view, docTab: s.docTab });
        focusOpenedPane(from);
      },
    },
  ];
  // Going round the tabs and closing one: only with two tabs or more, so with
  // one the keys go where they went before tabs. Going round: Ctrl on every
  // system, as browsers do (⌘+Tab is the system's own app switcher on macOS),
  // caught before the editor so it works while typing. Closing: with one tab
  // left, Cmd+W on macOS closes the Window (the app menu, `useAppMenu`) and
  // Ctrl+W elsewhere does nothing.
  if (s.tabs.tabs.length > 1)
    list.push(
      {
        id: "tab.next",
        title: t.tab_next,
        group: "navigate",
        icon: ArrowRightToLine,
        shortcut: "Ctrl+Tab",
        overEditor: true,
        keywords: "tab next switch cycle",
        run: cycle(1),
      },
      {
        id: "tab.previous",
        title: t.tab_previous,
        group: "navigate",
        icon: ArrowLeftToLine,
        shortcut: "Ctrl+Shift+Tab",
        overEditor: true,
        keywords: "tab previous switch cycle back",
        run: cycle(-1),
      },
      {
        id: "tab.close",
        title: t.tab_close,
        group: "navigate",
        icon: X,
        shortcut: "Mod+W",
        inAppMenu: true,
        keywords: "tab close remove",
        run: () => {
          const fromRow = !!leaveFocus()?.closest("[data-testid=tab-row]");
          s.dispatchPanes({ type: "closeTab" });
          focusShownTab(fromRow);
        },
      },
    );
  return list;
}

/**
 * The Diagram of a Composition (spec #582; "Board" in the code and files):
 * its tab, its export as a picture and the split. Named "Diagram" in the
 * palette, with "board", the older name, in the search words so the palette
 * finds them either way, as it does "mind map".
 */
export function diagramCommands(
  s: Pick<ReturnType<typeof useStore>, "docTab" | "setDocTab">,
  t: Pick<Dict, "board" | "board_tab_talk" | "board_export" | "board_export_failed" | "split_command">,
  docId: string,
): Command[] {
  return [
    {
      id: "doc.board",
      title: s.docTab === "board" ? t.board_tab_talk : t.board,
      group: "navigate",
      icon: Network,
      keywords: "board diagram mind map canvas talk outline",
      run: () => s.setDocTab(s.docTab === "board" ? "talk" : "board"),
    },
    // Export the Diagram as a picture (PLAN §17.18): the toolbar's button,
    // reachable from anywhere on the Composition. From the talk it opens
    // the Diagram first, since the picture is drawn from the Diagram on screen.
    {
      id: "board.export",
      title: t.board_export,
      group: "create",
      icon: Download,
      keywords: "export board diagram picture image png svg save mind map canvas",
      run: () => {
        if (s.docTab === "talk") s.setDocTab("board");
        void whenBoard(docId).then((b) => {
          if (b) return b.exportPicture();
          toast.error(t.board_export_failed);
        }).catch((e) => toast.error(String(e)));
      },
    },
    // Talk and Diagram side by side (PLAN §22.2). Offered even where the
    // split does not fit: the talk shows until there is room.
    {
      id: "doc.split",
      title: s.docTab === "split" ? t.board_tab_talk : t.split_command,
      group: "navigate",
      icon: Columns2,
      keywords: "split side by side board diagram talk both columns pane",
      run: () => s.setDocTab(s.docTab === "split" ? "talk" : "split"),
    },
  ];
}

/** Whether a Command answers a palette search: every word of it in its title, search words or id. */
export function matchesCommand(c: Command, q: string): boolean {
  const hay = `${c.title} ${c.keywords ?? ""} ${c.id}`.toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w));
}

export function useCommands(): Command[] {
  const s = useStore();
  const t = useT();
  const hasEditor = useHasEditor();
  const boxActive = useBoxActive();
  const tutorials = useTutorials();
  const appearance = useAppearance();
  const fillKinds = useFillKinds();
  const importBorder = useImportBorder();
  const drawBorder = useDrawBorder();
  const regionIds = useRegionIds();
  const roughBorder = useRoughBorder();
  const roughBorderIds = useRoughBorderIds();
  // Read only while a Character is open, so no other view pays for it.
  const readingId = s.view.kind === "doc" ? s.view.id : null;
  const characterHasKin = useHasKin(readingId, {
    enabled: !!readingId && s.docsById.get(readingId)?.type === "character",
  });
  return useMemo(() => {
    const list: Command[] = [];
    // ---- create + capture
    for (const type of CREATABLE_TYPES) {
      list.push({
        id: `create.${type}`,
        title: t.new_type[type],
        group: "create",
        icon: TYPE_ICON[type] ?? FilePlus,
        shortcut: type === "note" ? "Mod+N" : undefined,
        // The stored names too: "characters" still finds New Person (spec #593).
        keywords: [t.types_plural[type], ...typeAliases(type)].join(" "),
        run: () => s.setDialog({ kind: "new", type }),
      });
    }
    list.push({
      id: "create.quick",
      title: t.quick_capture,
      group: "create",
      icon: Zap,
      shortcut: "Mod+Shift+N",
      run: () => s.setDialog({ kind: "quick" }),
    });
    // ---- navigate
    list.push({
      id: "nav.search",
      title: t.search,
      group: "navigate",
      icon: Search,
      shortcut: "Mod+K",
      run: () => s.setDialog({ kind: "search" }),
    });
    list.push({
      id: "nav.commands",
      title: t.cmd_palette,
      group: "navigate",
      icon: Search,
      shortcut: "Mod+Shift+P",
      run: () => s.setDialog({ kind: "search", query: ">" }),
    });
    for (const kind of VIEW_KINDS)
      list.push({
        id: navCommandId(kind),
        title: `${t.go_to} ${t.views[kind]}`,
        group: "navigate",
        icon: VIEW_REGISTRY[kind].icon,
        run: () => s.navigate({ kind }),
      });
    list.push({
      id: "nav.back",
      title: t.back,
      group: "navigate",
      icon: ArrowLeft,
      shortcut: "Alt+ArrowLeft",
      // Not on macOS, where Option+← is word-left in every text field and
      // taking it from the editor would break ordinary editing.
      overEditor: !IS_MAC,
      run: s.back,
    });
    list.push({
      id: "nav.forward",
      title: t.forward,
      group: "navigate",
      icon: ArrowRight,
      shortcut: "Alt+ArrowRight",
      overEditor: !IS_MAC,
      run: s.forward,
    });
    list.push(...paneCommands(s, t, windowsOffered()));
    list.push(...tabCommands(s, t));
    list.push({
      id: "nav.passage",
      title: t.open_passage,
      group: "navigate",
      icon: BookOpenText,
      keywords: "verse scripture",
      run: () => s.setDialog({ kind: "goto-passage" }),
    });
    list.push({
      id: "nav.sync",
      title: t.sync.setup_command,
      group: "navigate",
      icon: RefreshCw,
      keywords: "sync icloud syncthing dropbox onedrive drive devices",
      run: () => s.setDialog({ kind: "sync" }),
    });
    list.push({
      id: "skins.gallery",
      title: t.appearance.gallery_command,
      group: "navigate",
      icon: LayoutGrid,
      keywords: "skin theme look colours nord paper appearance",
      run: () => {
        s.navigate({ kind: "settings" });
        appearance.setGalleryOpen(true);
      },
    });
    list.push({
      id: "map.fill_kinds",
      title: t.fill_kinds,
      group: "create",
      icon: MapPin,
      keywords: "map place kind pin gazetteer",
      run: () => {
        s.navigate({ kind: "map" });
        fillKinds().catch(console.error);
      },
    });
    list.push({
      id: "map.link_places",
      title: t.link_places,
      group: "create",
      icon: MapPin,
      keywords: "map place bible list id gazetteer link openbible",
      run: () => s.setDialog({ kind: "link-places" }),
    });
    // Draw a region's Border on the Map (ADR 0023). From a region's page it
    // draws that region; anywhere else the Map asks which one.
    {
      const here = s.view.kind === "doc" ? s.docsById.get(s.view.id) : undefined;
      const region = here && regionIds.has(here.id) ? here : undefined;
      list.push({
        id: "map.draw_border",
        title: t.border_draw,
        group: "create",
        icon: MapPin,
        keywords: "border frontier outline region area polygon map draw geojson",
        run: () => drawBorder(region?.id ?? null),
      });
      // Import one from a `.geojson` file: from a region's page, for that region.
      if (region)
        list.push({
          id: "map.import_border",
          title: t.border_import,
          group: "create",
          icon: Upload,
          keywords: "border frontier outline region area polygon map import geojson file",
          run: () => importBorder(region.id),
        });
      // Or use the rough one that comes with the app, where it has one.
      if (region && roughBorderIds.has(region.id))
        list.push({
          id: "map.rough_border",
          title: t.border_rough,
          group: "create",
          icon: Shapes,
          keywords: "border frontier outline region area polygon map rough approximate",
          run: () => void roughBorder(region.id),
        });
    }
    // Merge two Places (ADR 0032), from a Place's page.
    {
      const here = s.view.kind === "doc" ? s.docsById.get(s.view.id) : undefined;
      if (here?.type === "place")
        list.push({
          id: "place.merge",
          title: t.merge.action,
          group: "create",
          icon: Merge,
          keywords: "merge duplicate combine join place same",
          run: () => s.setDialog({ kind: "merge-places", id: here.id }),
        });
    }
    list.push({
      id: "nav.random",
      title: t.random_note,
      group: "navigate",
      icon: Dices,
      run: () => {
        const notes = s.docs.filter((d) => d.type === "note");
        if (notes.length)
          s.openDoc(notes[Math.floor(Math.random() * notes.length)].id);
      },
    });
    // The local graph of the document being read (PLAN §10): any document,
    // Writing or Hub.
    if (s.view.kind === "doc") {
      const id = s.view.id;
      list.push({
        id: "doc.local_graph",
        title: t.local_graph,
        group: "navigate",
        icon: Waypoints,
        keywords: "graph local neighbours links connections network",
        run: () => s.navigate({ kind: "graph", focus: id }),
      });
      // Show Places on map (#563): the Map on the Places a Writing links to in
      // its text, as its header's button; read when run, so the palette pays
      // nothing for it. A page that links to none says so.
      const here = s.docsById.get(id);
      const type = here?.type;
      if (type && WRITING_TYPES.includes(type))
        list.push({
          id: "doc.places_on_map",
          title: t.places_on_map,
          group: "navigate",
          icon: MapPin,
          keywords: "map places where locations geography pins show linked",
          run: () =>
            void api
              .getDocument(id)
              .then((doc) => {
                const places = placesOfDocument(doc);
                if (places) s.navigate({ kind: "map", places });
                else toast(t.places_on_map_none);
              })
              .catch((e) => toast.error(String(e))),
        });
      // The same on a Chapter's or a Book's page (#564), one Command for the
      // Tutorials to name: the Places linked to by the documents citing it.
      else if (here && here.book && (type === "chapter" || type === "book")) {
        const chapter = type === "chapter" ? (here.chapter ?? undefined) : undefined;
        list.push({
          id: "doc.places_on_map",
          title: t.places_on_map,
          group: "navigate",
          icon: MapPin,
          keywords: "map places where locations geography pins show cited passage chapter book",
          run: () =>
            void api
              .placesCiting(here.book!, chapter)
              .then((ids) => {
                const places = placesOfScripture(here, s.books, ids);
                if (places) s.navigate({ kind: "map", places });
                else toast(t.places_on_map_none_cited);
              })
              .catch((e) => toast.error(String(e))),
        });
      }
      // The Family tree focused on this Character (#155): only on a Character
      // with kin, as the Hub's button (`useHasKin`, one rule for both).
      if (characterHasKin)
        list.push({
          id: "doc.show_in_family_tree",
          title: t.family_tree.show_in,
          group: "navigate",
          icon: Network,
          keywords: "family tree genealogy ancestors descendants parents children kin kinship",
          run: () => s.navigate({ kind: "family-tree", focus: id }),
        });
    }
    // The Diagram of the Composition being read: its tab, its export and the
    // split (diagramCommands).
    if (s.view.kind === "doc") {
      const doc = s.docsById.get(s.view.id);
      if (doc?.type === "composition") {
        list.push(...diagramCommands(s, t, doc.id));
        // Adapting a talk to a new occasion is a fork, not a Version
        // (PLAN §14.8, ADR 0007): the copy carries the Board along.
        list.push({
          id: "doc.duplicate",
          title: t.duplicate_command,
          group: "create",
          icon: Copy,
          keywords: "duplicate copy fork clone new occasion adapt talk composition",
          run: () => {
            s.duplicateComposition(doc.id, t.copy_title(doc.title)).catch((e) =>
              toast.error(String(e)),
            );
          },
        });
        // The Delivery view (PLAN §23.12).
        list.push({
          id: "doc.deliver",
          title: t.deliver_command,
          group: "navigate",
          icon: Presentation,
          keywords: "deliver present presentation talk give timer lectern full screen",
          run: () => s.openDelivery(doc.id),
        });
        // Attach a Source the talk draws on (spec #205): the same picker as
        // the Sources row's button. Not while locked, where the row hides it.
        if (!s.readingMode)
          list.push({
            id: "composition.addSource",
            title: t.add_source,
            group: "editor",
            icon: BookPlus,
            keywords: "source sources attach draw on preparing book article candidates material",
            run: () => s.setDialog({ kind: "add-source", id: doc.id }),
          });
      }
      // The capture box on a Source Hub. Reaching it by hand means scrolling
      // back up past a long list of Clippings, which is what the box exists to
      // avoid; the palette gets there from anywhere on the page.
      if (doc?.type === "source") {
        list.push({
          id: "doc.capture",
          // Not "Quick capture": that is the global command, which creates a
          // Note belonging to no Source. This one is the box on the page.
          title: t.capture_here,
          group: "create",
          icon: Zap,
          keywords: "capture clipping note keep quote excerpt source",
          run: () =>
            document
              .querySelector<HTMLElement>("[data-testid=capture-text] .cm-content")
              ?.focus(),
        });
        // The header's Study note button (spec #244). Offered in Reading mode
        // too, where it opens an existing one and says why it cannot start one.
        list.push({
          id: "source.studyNote",
          title: t.study_note,
          group: "navigate",
          icon: NotebookPen,
          keywords: "study note notes article whole source write sections open create",
          run: () => {
            openStudyNote(s, t, doc).catch((e) => toast.error(String(e)));
          },
        });
      }
    }
    // New Dashboard about the page being read (spec #634): the Dashboards
    // line's button, for the palette; not in the page's header, full on a phone.
    if (s.view.kind === "doc") {
      const doc = s.docsById.get(s.view.id);
      if (doc && offersNewDashboard(doc.type))
        list.push({
          id: "doc.new_dashboard",
          title: t.dashboard.new_about,
          group: "create",
          icon: LayoutDashboard,
          keywords: `${t.types_plural.dashboard} dashboard study card list notes clippings`,
          run: () => {
            void runNewDashboard(s, doc);
          },
        });
    }
    // "Move to folder…" (PLAN §31): a Note or Composition into a Folder of
    // its type, through the Folder picker; the way on a phone, where there is
    // no drag.
    if (s.view.kind === "doc") {
      const doc = s.docsById.get(s.view.id);
      if (doc && (doc.type === "note" || doc.type === "composition")) {
        list.push({
          id: "doc.move_to_folder",
          title: t.folders.move_command,
          group: "editor",
          icon: FolderInput,
          keywords: "move folder file arrange organise organize sort put into directory",
          run: () => s.setDialog({ kind: "move-to-folder", id: doc.id }),
        });
      }
    }
    // ---- editor
    // Reading mode is the Device's lock on every Writing (PLAN §23), so it is
    // offered wherever one is open.
    if (s.view.kind === "doc") {
      const doc = s.docsById.get(s.view.id);
      if (doc && WRITING_TYPES.includes(doc.type)) {
        list.push({
          id: "editor.reading",
          title: s.readingMode ? t.reading_unlock : t.reading_mode,
          group: "editor",
          icon: s.readingMode ? LockOpen : Lock,
          keywords: "reading read only lock locked keyboard edit unlock",
          run: () => s.setReadingMode(!s.readingMode),
        });
      }
    }
    // Editing Commands are not offered on a locked page: the lock would drop
    // their change anyway, and a Command that does nothing is a lie. A
    // capture box is never locked (spec #206).
    if (hasEditor && (!s.readingMode || boxActive)) {
      list.push({
        id: "editor.source",
        title: s.sourceMode ? t.live_preview : t.source_mode,
        group: "editor",
        icon: Code,
        shortcut: "Mod+E",
        keywords: "source live preview mode",
        run: () => s.setSourceMode(!s.sourceMode),
      });
      for (const c of EDITOR_COMMANDS) {
        list.push({
          id: c.id,
          title:
            t.editor_cmds[
              c.id.slice("editor.".length) as keyof typeof t.editor_cmds
            ],
          group: "editor",
          icon: PenLine,
          shortcut: c.shortcut,
          run: () => {
            const v = getActiveEditor();
            if (v) c.run(v);
          },
        });
      }
    }
    // ---- help: what this build is, and where its source is (ADR 0021).
    const showAbout = () => {
      s.navigate({ kind: "settings" });
      setTimeout(() => document.querySelector("[data-testid=settings-about]")?.scrollIntoView({ block: "start" }), 50);
    };
    list.push({
      id: "app.about",
      title: t.licence.about_command,
      group: "help",
      icon: Info,
      keywords: "about version licence license agpl copyright credits",
      run: showAbout,
    });
    list.push({
      id: "app.source",
      title: t.licence.source_command,
      group: "help",
      icon: Code,
      keywords: "source code github agpl licence license",
      run: () => openExternal(SOURCE_URL),
    });
    if (isDesktopApp())
      list.push({
        id: "app.check_updates",
        title: t.updater.check,
        group: "help",
        icon: Download,
        keywords: "update upgrade new version release",
        run: () => {
          s.navigate({ kind: "settings" });
          checkForUpdate();
        },
      });
    // ---- help: every Tutorial, by its title in the app's language (PLAN §25.1).
    for (const id of tutorialIds()) {
      const tut = tutorial(id, s.lang);
      if (!tut) continue;
      list.push({
        id: `tutorial.${id}`,
        title: t.tutorials.command(tut.title),
        group: "help",
        icon: CircleHelp,
        keywords: "tutorial help how",
        run: () => tutorials.show(id, tut.steps.length),
      });
    }
    return list;
  }, [s, t, hasEditor, boxActive, tutorials, appearance.setGalleryOpen, fillKinds, importBorder, drawBorder, regionIds, roughBorder, roughBorderIds, characterHasKin]);
}

/**
 * Every Command id the registry can hold, whatever the current view. The
 * registry itself only lists what applies now (the Board toggle on a
 * Composition, editor commands with an editor), so a Tutorial's
 * `command:` links are checked against this instead (PLAN §25.9).
 */
export function knownCommandIds(creatable: DocType[] = CREATABLE_TYPES): string[] {
  return [
    ...creatable.map((type) => `create.${type}`),
    "create.quick",
    "nav.search",
    "nav.commands",
    ...VIEW_KINDS.map(navCommandId),
    "nav.back",
    "nav.forward",
    "pane.open_other",
    "pane.close",
    "pane.swap",
    "tab.close",
    "tab.new",
    "tab.open_new",
    "tab.next",
    "tab.previous",
    "window.open",
    "nav.passage",
    "nav.sync",
    "nav.random",
    "skins.gallery",
    "map.fill_kinds",
    "map.link_places",
    "map.draw_border",
    "map.import_border",
    "place.merge",
    "map.rough_border",
    "doc.board",
    "doc.split",
    "doc.deliver",
    "composition.addSource",
    "doc.local_graph",
    "doc.places_on_map",
    "doc.show_in_family_tree",
    "board.export",
    "doc.duplicate",
    "doc.new_dashboard",
    "doc.move_to_folder",
    "doc.capture",
    "source.studyNote",
    "editor.reading",
    "editor.source",
    "app.about",
    "app.source",
    "app.check_updates",
    ...EDITOR_COMMANDS.map((c) => c.id),
    ...tutorialIds().map((id) => `tutorial.${id}`),
  ];
}
