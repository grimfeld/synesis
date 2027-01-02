import { ArrowLeft, ArrowRight } from "lucide-react";
import { IconButton } from "@/components/IconButton";
import { useStore } from "@/lib/store";
import { formatShortcut } from "@/lib/keys";
import { useT } from "@/i18n";
import { focusPane } from "@/lib/focusPane";

type Way = "back" | "forward";

/**
 * After a press of Back or Forward that held the focus, put it back where the
 * keyboard can go on (CLAUDE.md, Keyboard focus): the new page draws its own
 * buttons, or the pressed one turns disabled at the end of the history. The
 * same-way button in that Pane if it can still go, else the other one, else
 * the view. Focus the new view took itself is left where it is.
 */
function keepFocus(button: HTMLButtonElement, go: () => void, way: Way) {
  const held = document.activeElement === button;
  const pane = button.closest<HTMLElement>("[data-testid=pane]");
  go();
  if (!held) return;
  requestAnimationFrame(() => {
    const now = document.activeElement;
    const lost = !now || now === document.body || (now instanceof HTMLButtonElement && now.disabled);
    if (!lost) return;
    const within = pane?.isConnected ? pane : document;
    const enabled = (w: Way) =>
      within.querySelector<HTMLButtonElement>(`[data-testid$="-${w}"][data-history]:not(:disabled)`);
    const next = enabled(way) ?? enabled(way === "back" ? "forward" : "back");
    if (next) next.focus();
    else focusPane(pane?.isConnected ? pane : null);
  });
}

/**
 * Back and Forward through the Pane's history, as Alt+← and Alt+→ do there:
 * the store inside a Pane is scoped to it, so the buttons act on the Pane
 * they are drawn in, not on the last-used one. One behaviour and one wording
 * for documents, Hubs and whole-pane views (spec #580). Disabled with nothing
 * to go to; `forward={false}` leaves Forward out (a view's header on a phone).
 */
export function HistoryButtons({ testid, forward = true }: { testid: "doc" | "hub" | "view"; forward?: boolean }) {
  const s = useStore();
  const t = useT();
  return (
    <>
      <IconButton
        label={t.back}
        data-testid={`${testid}-back`}
        shortcut={formatShortcut("Alt+ArrowLeft").join(" ")}
        disabled={!s.canBack}
        data-history=""
        onClick={(e) => keepFocus(e.currentTarget, s.back, "back")}
      >
        <ArrowLeft />
      </IconButton>
      {forward && (
        <IconButton
          label={t.forward}
          data-testid={`${testid}-forward`}
          shortcut={formatShortcut("Alt+ArrowRight").join(" ")}
          disabled={!s.canForward}
          data-history=""
          onClick={(e) => keepFocus(e.currentTarget, s.forward, "forward")}
        >
          <ArrowRight />
        </IconButton>
      )}
    </>
  );
}
