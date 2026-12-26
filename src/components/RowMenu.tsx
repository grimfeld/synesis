// One "…" menu for all the rows of a list. A Radix `DropdownMenu` listens to
// every key pressed on the page even while it is closed, so a list that mounts
// one per row makes typing slower with each row. Here a row draws only its
// button, and the list's single menu opens at the button of the row that asked.
import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { MoreHorizontal } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { SidebarMenuAction } from "@/components/ui/sidebar";

interface RowMenu {
  /** The row's "…" button: where the menu opens, what names it, and where focus returns. */
  button: HTMLElement;
  items: ReactNode;
  onCloseAutoFocus: (e: Event) => void;
  onOpenChange: (open: boolean) => void;
}

interface RowMenus {
  /** Open the menu for a row, or show that row's current items if it is open there. */
  show: (menu: RowMenu) => void;
  /** Close the menu if it is open at `button`. */
  hide: (button: HTMLElement) => void;
}

const RowMenusContext = createContext<RowMenus | null>(null);

/** Wrap a list whose rows draw a `RowMenuButton`. */
export function RowMenuProvider({ children }: { children: ReactNode }) {
  // Kept once closed: the menu fades out with its items still in it.
  const [menu, setMenu] = useState<RowMenu | null>(null);
  /** The button the menu is open at. */
  const [openAt, setOpenAt] = useState<HTMLElement | null>(null);
  const open = openAt !== null;
  const show = useCallback((m: RowMenu) => {
    setMenu(m);
    setOpenAt(m.button);
  }, []);
  const hide = useCallback((button: HTMLElement) => setOpenAt((at) => (at === button ? null : at)), []);
  // Never changes, so opening the menu re-renders no row but the one it is for.
  const menus = useMemo(() => ({ show, hide }), [show, hide]);
  const onOpenChange = (o: boolean) => {
    // Closed here as well as by the row, whose own closing reaches this menu a
    // render later. Until then the page takes no clicks, so a right-click on
    // another row, sent right after its press, would miss that row.
    if (!o) setOpenAt(null);
    menu?.onOpenChange(o);
  };
  return (
    <RowMenusContext.Provider value={menus}>
      {children}
      <DropdownMenu open={open} onOpenChange={onOpenChange}>
        <DropdownMenuTrigger asChild>
          <StandIn for={menu?.button ?? null} />
        </DropdownMenuTrigger>
        {menu && (
          <DropdownMenuContent
            key={menu.button.id}
            id={contentId(menu.button.id)}
            aria-labelledby={menu.button.id}
            side="right"
            align="start"
            className="max-w-[min(18rem,calc(100vw-2rem))]"
            onCloseAutoFocus={menu.onCloseAutoFocus}
          >
            {menu.items}
          </DropdownMenuContent>
        )}
      </DropdownMenu>
    </RowMenusContext.Provider>
  );
}

const contentId = (buttonId: string) => `${buttonId}-menu`;

/**
 * Hands Radix a row's own button as the menu's trigger, which it places the
 * menu at and returns focus to. Draws nothing: the row has drawn the button.
 */
function StandIn({ for: button, ref }: { for: HTMLElement | null; ref?: Ref<HTMLElement> }) {
  useLayoutEffect(() => {
    if (typeof ref === "function") ref(button);
    else if (ref) ref.current = button;
  }, [button, ref]);
  return null;
}

/** A row's "…" button. Opens as a Radix menu trigger does: on press, Enter, Space or the down arrow. */
export function RowMenuButton({
  label,
  open,
  onOpenChange,
  items,
  onCloseAutoFocus,
  "data-testid": testId,
}: {
  label: string;
  /** Held by the row, which also opens its menu on a right-click. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: ReactNode;
  onCloseAutoFocus: (e: Event) => void;
  "data-testid": string;
}) {
  const menus = useContext(RowMenusContext);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  // On every render while open, so the menu shows the row as it now is.
  useLayoutEffect(() => {
    if (open && button.current) menus?.show({ button: button.current, items, onCloseAutoFocus, onOpenChange });
  });
  // Closed by its row, or the row went away.
  useEffect(() => {
    const el = button.current;
    if (!open || !el) return;
    return () => menus?.hide(el);
  }, [open, menus]);
  return (
    <SidebarMenuAction
      ref={button}
      id={id}
      type="button"
      data-testid={testId}
      className="top-0.5 w-6"
      aria-label={label}
      aria-haspopup="menu"
      aria-expanded={open}
      aria-controls={open ? contentId(id) : undefined}
      data-state={open ? "open" : "closed"}
      onPointerDown={(e) => {
        if (e.button !== 0 || e.ctrlKey) return;
        onOpenChange(!open);
        // Focus is the menu's to take.
        if (!open) e.preventDefault();
      }}
      onKeyDown={(e) => {
        if (!["Enter", " ", "ArrowDown"].includes(e.key)) return;
        e.preventDefault();
        onOpenChange(e.key === "ArrowDown" || !open);
      }}
    >
      <MoreHorizontal />
    </SidebarMenuAction>
  );
}
