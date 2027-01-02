// A `source` Property row that is the Source picker (spec #326, F): on a
// Note's or a Clipping's page, the Properties panel's `source` row. Picking
// writes the Property at once, linked as `sourceLink` links (a path link when
// the title is shared); typing alone never writes. On a Note, Remove empties
// the value, and the picker stays to choose again; a Clipping's Source has no
// Remove. Which documents get it, what a value reads as, and what can be
// removed are pure (`sourcePropertyPlace`, `readSourceProperty`,
// `propertyRemovable`).
import { useMemo, useRef, type MouseEvent, type ReactNode } from "react";
import { ExternalLink } from "lucide-react";
import { cn } from "cn";
import type { DocSummary, PropertyType } from "@/lib/api";
import { sourceLink } from "@/lib/docPicker";
import { setField } from "@/lib/frontmatter";
import { readSourceProperty, type SourcePlace, type SourceProperty as SourcePropertyValue } from "@/lib/sourcePicker";
import { useStore } from "@/lib/store";
import { useNames } from "@/lib/useNames";
import { propertyLabel, useT } from "@/i18n";
import { Button } from "@/components/ui/button";
import { SourcePicker, createSource, type SourcePickerHandle } from "./SourcePicker";
import { usePropertyLayout } from "./propertyLayout";

/**
 * The Properties panel's row for a `source` Property that a place chooses
 * with the Source picker (`sourcePropertyPlace`): the picker when the value
 * is one link or nothing, else `plain`, the row's plain field.
 */
export function SourcePropertyRow({
  name,
  value,
  propType,
  place,
  removable,
  label,
  fm,
  onFmChange,
  locked,
  plain,
}: {
  name: string;
  value: unknown;
  propType: PropertyType;
  place: SourcePlace;
  /** Whether the row offers Remove (`propertyRemovable`): not on a Clipping. */
  removable: boolean;
  label: ReactNode;
  fm: string;
  onFmChange: (fm: string) => void;
  locked: boolean;
  plain: ReactNode;
}) {
  const s = useStore();
  const t = useT();
  const names = useNames();
  const read = useMemo(() => readSourceProperty(value, s.docs, names), [value, s.docs, names]);
  if (read.state === "plain") return plain;
  return (
    <div className="min-w-0" data-testid={`property-${name}`} data-prop-type={propType} data-source-state={read.state}>
      <SourceProperty
        name={name}
        caption={propertyLabel(name, t)}
        read={read}
        place={place}
        removable={removable}
        label={label}
        fm={fm}
        onFmChange={onFmChange}
        locked={locked}
      />
    </div>
  );
}

function SourceProperty({
  name,
  caption,
  read,
  place,
  removable,
  label,
  fm,
  onFmChange,
  locked,
}: {
  /** The Property's name, `source`. */
  name: string;
  /** The Property's name in the app's language, the picker's accessible name. */
  caption: string;
  /** What its value reads as: never `plain`, which keeps the plain field. */
  read: Exclude<SourcePropertyValue, { state: "plain" }>;
  place: SourcePlace;
  /** Whether Remove is offered, which empties the value. */
  removable: boolean;
  /** The row's label, with its Property menu. */
  label: ReactNode;
  fm: string;
  onFmChange: (fm: string) => void;
  /** Reading mode: the Source and its open button, nothing to change. */
  locked: boolean;
}) {
  const s = useStore();
  const t = useT();
  const target = read.state === "empty" ? null : read.target;
  const chosen = read.state === "source" ? read.doc : null;
  const picker = useRef<SourcePickerHandle>(null);
  const layout = usePropertyLayout();
  const write = (d: DocSummary) => {
    // A Source created this instant is not in the store's list yet.
    const docs = s.docs.some((x) => x.id === d.id) ? s.docs : [...s.docs, d];
    onFmChange(setField(fm, name, sourceLink(d, docs)));
  };
  const clicks = s.openLinkClicks(target ?? "");
  const open = target && (
    // A link, not a <button>: Reading mode disables every control of the
    // Properties fieldset, and the Source must still open.
    <a
      href="#"
      role="button"
      data-testid={`property-${name}-open`}
      className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-link hover:bg-accent [&_svg]:size-3.5"
      {...clicks}
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        e.preventDefault();
        clicks.onClick(e);
      }}
      title={target}
      aria-label={t.open}
    >
      <ExternalLink />
    </a>
  );
  return (
    <div className="min-w-0 space-y-1">
      <div className={cn(layout.row, "min-w-0 text-sm")}>
        {label}
        {locked ? (
          <span data-testid={`property-${name}-value`} className="min-w-0 flex-1 break-words text-xs">
            {chosen ? chosen.title : read.state === "elsewhere" ? read.written : ""}
          </span>
        ) : (
          <span className="flex-1" />
        )}
        {open}
        {!locked && removable && read.state !== "empty" && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-auto min-h-6 shrink-0 px-2 py-0.5 text-xs"
            data-testid={`property-${name}-remove`}
            onClick={() => {
              onFmChange(setField(fm, name, ""));
              // The button goes with the value: the focus moves to the box.
              picker.current?.focus();
            }}
          >
            {t.source_remove}
          </Button>
        )}
      </div>
      {read.state === "elsewhere" && (
        <p data-testid={`property-${name}-elsewhere`} className="min-w-0 break-words text-xs text-muted-foreground">
          {!locked && <span className="text-foreground">{read.written}</span>}
          {!locked && " · "}
          {t.not_a_source}
        </p>
      )}
      {!locked && (
        // Under the label, not beside it: the list and the create panel take
        // the panel's whole width, on a phone too.
        <SourcePicker
          // Never remounted on a new value, which would drop the focus: a new
          // value (a pick, a Remove) starts the box afresh from it, and
          // leaving it typed over shows the stored Source again.
          restoreOnLeave
          handle={picker}
          place={place}
          inlineList
          value={chosen?.title ?? ""}
          valueId={chosen?.id}
          // Typing takes the choice back in the box alone: nothing is written
          // until a Source is picked or created.
          onChange={(d) => d && write(d)}
          onCreate={(draft) => createSource(s, draft)}
          testId={`property-${name}-picker`}
          ariaLabel={caption}
        />
      )}
    </div>
  );
}
