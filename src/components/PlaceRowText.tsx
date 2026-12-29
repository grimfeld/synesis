import { Fragment } from "react";
import { useT } from "@/i18n";
import type { Lang } from "@/lib/api";
import type { PlaceRow } from "@/lib/map";

/**
 * A Bible place's row in a Place picker (PLAN §40, rows): its name and, when the
 * name is shared, what tells it apart; then its modern name, its first verses
 * and how many there are, and the picker's own `tag` ("New Place"). Every part
 * wraps, so a long name or many verses never push the row wider than its box.
 * A part in another language than the row's says so (`lang`), so a screen
 * reader reads an English note in a French row as English.
 */
export function PlaceRowText({ row, tag }: { row: PlaceRow; tag?: string }) {
  const t = useT();
  const details = [
    row.modern && { id: "place-row-modern", text: row.modern, lang: row.modernLang },
    row.verses.length > 0 && { id: "place-row-verses", text: row.verses.join(", ") },
    row.count > 0 && { id: "place-row-count", text: t.place_row_verses(row.count) },
    tag && { id: "place-row-tag", text: tag },
  ].filter((d): d is { id: string; text: string; lang?: Lang } => !!d);
  return (
    <span className="grid min-w-0 flex-1 gap-0.5" data-testid="place-row">
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
        <span className="min-w-0 break-words" data-testid="place-row-name">
          {row.name}
        </span>
        {row.note && (
          <span
            className="min-w-0 break-words text-xs text-muted-foreground"
            data-testid="place-row-note"
            lang={row.noteLang}
          >
            {row.note}
          </span>
        )}
      </span>
      {details.length > 0 && (
        <span className="min-w-0 break-words text-xs text-muted-foreground">
          {details.map((d, i) => (
            <Fragment key={d.id}>
              {i > 0 && " · "}
              <span data-testid={d.id} lang={d.lang}>
                {d.text}
              </span>
            </Fragment>
          ))}
        </span>
      )}
    </span>
  );
}
