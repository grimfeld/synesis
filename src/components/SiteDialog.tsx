// Add a possible site, or edit one of the user's own (ADR 0033): Set
// location's lookup, map and coordinates, with a name.
import { useId, useRef, useState } from "react";
import type { PlaceSite } from "@/lib/api";
import type { LatLon } from "@/lib/map";
import { useT } from "@/i18n";
import { NO_POSITION, PositionDialog } from "@/components/Dialogs";
import { Field, FieldError } from "@/components/Field";
import { Input } from "@/components/ui/input";

const rounded = (n: number) => Number(n.toFixed(4));

/**
 * `site`: the one to edit; without it, a new one is added, the map opening
 * `near` the Place. A lookup's pick fills the name, but never replaces one the
 * user typed. It stays open, with what was typed, until the caller closes it.
 *
 * Test ids: `site-name`, `site-name-error`, and Set location's own.
 */
export function SiteDialog({
  page,
  site,
  near,
  busy,
  onSave,
  onClose,
  onCloseAutoFocus,
}: {
  page: string;
  site: PlaceSite | null;
  near: LatLon | null;
  busy: boolean;
  onSave: (name: string, lat: number, lon: number) => void;
  onClose: () => void;
  onCloseAutoFocus: (e: Event) => void;
}) {
  const t = useT();
  const [name, setName] = useState(site?.name ?? "");
  const [missing, setMissing] = useState(false);
  // The name the last lookup filled in, which the next one may replace.
  const [filled, setFilled] = useState("");
  const box = useRef<HTMLInputElement>(null);
  const errorId = `${useId()}-error`;
  return (
    <PositionDialog
      title={site ? t.sites.edit_title : t.sites.add}
      page={page}
      start={site && [site.lat, site.lon]}
      near={near ?? NO_POSITION}
      zoom={site || near ? 7 : 5}
      use={site ? t.sites.save_edit : t.sites.save_add}
      busy={busy}
      onLookup={(hit, picked) => {
        if (name.trim() && name !== filled) return;
        const found = hit.modern_name || picked.title;
        setName(found);
        setFilled(found);
        setMissing(false);
      }}
      valid={() => {
        const ok = !!name.trim();
        setMissing(!ok);
        if (!ok) box.current?.focus();
        return ok;
      }}
      onUse={(lat, lon) => {
        // A position not touched keeps the digits the dialog does not show.
        const same = site && lat === rounded(site.lat) && lon === rounded(site.lon);
        // As the entry is written: on one line.
        onSave(name.trim().replace(/\s+/g, " "), same ? site.lat : lat, same ? site.lon : lon);
      }}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      <div className="grid min-w-0 gap-1.5">
        <Field label={t.sites.name} className="min-w-0">
          <Input
            ref={box}
            data-testid="site-name"
            className="w-full min-w-0"
            autoComplete="off"
            value={name}
            aria-invalid={missing || undefined}
            aria-describedby={missing ? errorId : undefined}
            onChange={(e) => {
              setName(e.target.value);
              setMissing(false);
            }}
          />
        </Field>
        {missing && (
          <FieldError id={errorId} testId="site-name-error">
            {t.sites.name_expected}
          </FieldError>
        )}
      </div>
    </PositionDialog>
  );
}
