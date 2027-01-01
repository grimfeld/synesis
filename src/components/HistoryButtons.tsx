import { ArrowLeft, ArrowRight } from "lucide-react";
import { IconButton } from "@/components/IconButton";
import { useStore } from "@/lib/store";
import { formatShortcut } from "@/lib/keys";
import { useT } from "@/i18n";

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
        onClick={s.back}
      >
        <ArrowLeft />
      </IconButton>
      {forward && (
        <IconButton
          label={t.forward}
          data-testid={`${testid}-forward`}
          shortcut={formatShortcut("Alt+ArrowRight").join(" ")}
          disabled={!s.canForward}
          onClick={s.forward}
        >
          <ArrowRight />
        </IconButton>
      )}
    </>
  );
}
