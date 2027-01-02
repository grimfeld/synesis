// What opens the page a Property links to. A link, never a <button>: Reading
// mode and a Dashboard's card lock the Properties with a disabled fieldset,
// which turns off every button inside it, and the page must still open, by
// mouse and by keyboard (specs #326 and #615, F45).
import type { MouseEvent, ReactNode } from "react";
import { ExternalLink } from "lucide-react";
import { cn } from "cn";
import { useStore } from "@/lib/store";
import { useT } from "@/i18n";

export function OpenLink({
  target,
  testId,
  children,
}: {
  /** What the link names: a title, an Alias or a path. */
  target: string;
  testId: string;
  /** The words that open it; an icon when there are none. */
  children?: ReactNode;
}) {
  const s = useStore();
  const t = useT();
  const clicks = s.openLinkClicks(target);
  return (
    <a
      href="#"
      data-testid={testId}
      className={cn(
        "rounded-md text-link outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
        children
          ? "min-w-0 break-words hover:underline"
          : "inline-flex size-6 shrink-0 items-center justify-center hover:bg-accent [&_svg]:size-3.5",
      )}
      {...clicks}
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        e.preventDefault();
        clicks.onClick(e);
      }}
      title={target}
      aria-label={children ? undefined : `${t.open} ${target}`}
    >
      {children ?? <ExternalLink />}
    </a>
  );
}
