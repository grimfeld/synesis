import { useEffect, type RefObject } from "react";
import { LangContext } from "./i18n";
import { StoreProvider, useStore } from "./lib/store";
import { AppearanceProvider } from "./lib/appearance";
import { useCommands } from "./lib/commands";
import { matchShortcut, typingInField } from "./lib/keys";
import { AppSidebar } from "./components/AppSidebar";
import { Dialogs } from "./components/Dialogs";
import { DocView } from "./views/DocView";
import { DashboardsView } from "./views/DashboardsView";
import { DashboardView } from "./views/DashboardView";
import { DeliveryView } from "./views/DeliveryView";
import { HubView } from "./views/HubView";
import { TimelineView } from "./views/TimelineView";
import { HUB_TYPES } from "./lib/api";
import { GraphView } from "./views/GraphView";
import { LibraryView } from "./views/LibraryView";
import { ClippingsView } from "./views/ClippingsView";
import { HomeView } from "./views/HomeView";
import { MapView } from "./views/MapView";
import { CoverageView } from "./views/CoverageView";
import { FamilyTreeView } from "./views/FamilyTreeView";
import { SettingsView } from "./views/SettingsView";
import { Welcome } from "./views/Welcome";
import { api } from "./lib/api";
import { onPicturesArrived } from "./editor/pictures";
import { BORDERS_CHANGED } from "./lib/border";
import { SidebarInset, SidebarProvider } from "./components/ui/sidebar";
import { TooltipProvider } from "./components/ui/tooltip";
import { Toaster } from "sonner";
import { TutorialProvider } from "./lib/tutorialState";
import { TutorialPanel } from "./components/TutorialPanel";
import { SkinGallery } from "./components/SkinGallery";
import { DemoBanner } from "./components/DemoBanner";
import { UpdateBanner } from "./components/UpdateBanner";
import { Panes } from "./components/Panes";
import { TabRow } from "./components/Tabs";
import { keyedInWindow, useAppMenu } from "@/lib/appMenu";
import type { Command } from "./lib/commands";

/**
 * Global keyboard shortcuts come from the Command registry; `menu` holds the
 * ones the app menu runs on macOS (`useAppMenu`), none once the Vault closes.
 */
function Shortcuts({ menu }: { menu: RefObject<Command[]> }) {
  const commands = useCommands();
  const s = useStore();
  // The Delivery view owns the keyboard: nothing under it may be opened,
  // navigated or edited mid-talk (PLAN §23.8).
  const delivering = s.delivery !== null;
  // The menu's Close closes the Window mid-talk, as before tabs.
  useEffect(() => {
    menu.current = delivering ? [] : commands;
    return () => void (menu.current = []);
  }, [menu, commands, delivering]);
  useEffect(() => {
    if (delivering) return;
    const onKey = (e: KeyboardEvent) => {
      // The editor's own keymap (bound from the same registry) runs first and prevents default.
      if (e.defaultPrevented) return;
      const c = commands.find(
        (c) => c.shortcut && !c.overEditor && keyedInWindow(c) && matchShortcut(e, c.shortcut),
      );
      if (!c) return;
      // An editing shortcut typed in a title, a Property or a dialog is that
      // field's own key: it must not change the note behind it (issue #62).
      if (c.group === "editor" && typingInField(e.target)) return;
      e.preventDefault();
      c.run();
    };
    // Commands that win over the editor are caught on the way down, before
    // CodeMirror sees the key and handles it as its own.
    const onKeyFirst = (e: KeyboardEvent) => {
      const c = commands.find(
        (c) => c.shortcut && c.overEditor && keyedInWindow(c) && matchShortcut(e, c.shortcut),
      );
      if (!c) return;
      e.preventDefault();
      e.stopPropagation();
      c.run();
    };
    window.addEventListener("keydown", onKeyFirst, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKeyFirst, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [commands, delivering]);
  return null;
}

/** What one Pane shows: its view, read from the store through its PaneScope. */
function PaneView() {
  const s = useStore();
  switch (s.view.kind) {
    case "home":
      return <HomeView />;
    case "doc": {
      const type = s.docsById.get(s.view.id)?.type;
      if (type === "dashboard") return <DashboardView key={s.view.id} id={s.view.id} />;
      return type && HUB_TYPES.includes(type) ? (
        <HubView key={s.view.id} id={s.view.id} />
      ) : (
        <DocView key={s.view.id} id={s.view.id} />
      );
    }
    case "graph":
      // Keyed by the document, so a local graph never inherits another's layout.
      return <GraphView key={s.view.focus ?? ""} focus={s.view.focus} />;
    case "library":
      return <LibraryView />;
    case "clippings":
      return <ClippingsView />;
    case "map":
      return <MapView />;
    case "timeline":
      return <TimelineView />;
    case "coverage":
      return <CoverageView />;
    case "family-tree":
      return <FamilyTreeView view={s.view} />;
    case "dashboards":
      return <DashboardsView />;
    case "settings":
      return <SettingsView />;
    default: {
      // A kind with no case is a type error here, not a blank Pane (spec #145).
      const missing: never = s.view;
      return missing;
    }
  }
}

function Shell() {
  const s = useStore();
  // Listening from the start: with no Vault open (Welcome, a Window still
  // opening its Vault) the menu's Close closes the Window.
  const menu = useAppMenu();

  useEffect(() => {
    let unPair: (() => void) | undefined;
    api
      .onPairingEvent((e) => {
        if (e.kind === "join_request") s.setDialog({ kind: "pairing-request", node: e.node, name: e.member.name, platform: e.member.platform });
        if (e.kind === "attachments") onPicturesArrived(e.names);
        if (e.kind === "borders") window.dispatchEvent(new Event(BORDERS_CHANGED));
      })
      .then((u) => (unPair = u));
    return () => {
      unPair?.();
    };
  }, [s]);

  // Dev/test hook: lets the Cypress suite raise dialogs the engine would (join requests).
  if (import.meta.env.DEV) (window as unknown as { __synesis_setDialog?: unknown }).__synesis_setDialog = s.setDialog;

  if (!s.info) return <Welcome />;

  return (
    <SidebarProvider
      // One Vault, one shell: the sidebar and the views keep what they read
      // from the engine (Folders, a Tag's documents), so another Vault starts
      // them afresh, as closing this one and opening that one does.
      key={s.info.root}
      open={s.sidebarOpen}
      onOpenChange={s.setSidebarOpen}
      // Clip, not hidden: an overflow-hidden box can still be scrolled by the
      // browser (focus, scrollIntoView), which slides the whole interface up
      // with no scrollbar to bring it back. A clipped box cannot scroll.
      className="h-full min-h-0 overflow-clip"
    >
      <AppSidebar />
      {/* min-w-0: as a flex item it would otherwise refuse to be narrower than
          its content, the open document plus the Tutorial panel, and the
          clipped root would cut the panel off the right edge instead. */}
      <SidebarInset className="h-full min-h-0 min-w-0 overflow-clip">
        {/* The Tutorial panel docks beside whatever view is showing and
            outlives navigation (PLAN §25.6); the Skin gallery docks beside
            Settings, left of it (§26.6). */}
        <DemoBanner />
        <UpdateBanner />
        <TabRow />
        <div className="flex min-h-0 flex-1">
          <Panes view={<PaneView />} />
          <SkinGallery />
          <TutorialPanel />
        </div>
      </SidebarInset>
      <Dialogs />
      <Shortcuts menu={menu} />
      {s.delivery && (
        <DeliveryView key={s.delivery.id} id={s.delivery.id} />
      )}
      <Toaster
        position="bottom-right"
        toastOptions={{
          classNames: {
            toast:
              "bg-popover text-popover-foreground border border-border shadow-md",
            actionButton: "bg-primary text-primary-foreground",
          },
        }}
      />
    </SidebarProvider>
  );
}

function LangBridge() {
  const s = useStore();
  // The page's own language follows the app's, so assistive technology
  // reads French text with a French voice (WCAG 3.1.1).
  useEffect(() => {
    document.documentElement.lang = s.lang;
  }, [s.lang]);
  return (
    <LangContext.Provider value={s.lang}>
      <AppearanceProvider>
        <TooltipProvider delayDuration={400}>
          <TutorialProvider>
            <Shell />
          </TutorialProvider>
        </TooltipProvider>
      </AppearanceProvider>
    </LangContext.Provider>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <LangBridge />
    </StoreProvider>
  );
}
