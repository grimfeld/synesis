// The Period's choices on the Timeline, in its popover and in the phone's
// sheet: the year fields, and the years on screen taken as the Period.
import { ScanLine } from "lucide-react";
import type { PeriodFields } from "@/lib/usePeriodFields";
import { useT } from "@/i18n";
import { hold } from "@/lib/useCombobox";
import { PeriodYears } from "@/components/PeriodFilter";
import { Button } from "@/components/ui/button";

export function TimelinePeriodYears({
  fields,
  onUseView,
}: {
  fields: PeriodFields;
  /** Null while no years are on screen. */
  onUseView: (() => void) | null;
}) {
  const t = useT();
  return (
    <>
      <PeriodYears fields={fields} />
      <Button
        type="button"
        size="sm"
        variant="outline"
        data-testid="period-use-view"
        className="min-w-0 self-start"
        disabled={!onUseView}
        // A press leaves the focus in a year field: blurred, it would enter the
        // year typed and move the view before the click reads it.
        onMouseDown={hold}
        onClick={(e) => {
          fields.drop();
          onUseView?.();
          e.currentTarget.focus();
        }}
      >
        <ScanLine />
        <span className="min-w-0">{t.tl_period_use_view}</span>
      </Button>
    </>
  );
}
