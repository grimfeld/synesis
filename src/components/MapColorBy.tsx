// The Map's Colour by rule (PLAN §27.5) and the Tags or Books it compares
// (§27.6). Not a filter: it hides nothing, so it is never an entry of the
// row. Until it moves to the panel with the map type and the legend (#537),
// it sits behind its own button at the end of the Map's filter row.
import { COLOR_BY, MAX_COLORED, type ColorBy, type MapFilters as Filters } from "@/lib/map";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useT } from "@/i18n";
import { Chips } from "@/components/FilterChips";

export function MapColorBy({
  filters,
  onChange,
  tags,
  books,
  bookName,
}: {
  filters: Filters;
  onChange: (f: Filters) => void;
  tags: string[];
  books: number[];
  bookName: (n: number) => string;
}) {
  const t = useT();
  return (
    <>
      <div className="min-w-0">
        <Label className="mb-1.5 text-xs text-muted-foreground">{t.map_color_by}</Label>
        <ToggleGroup
          type="single"
          value={filters.colorBy}
          onValueChange={(v) =>
            v &&
            onChange({
              ...filters,
              colorBy: v as ColorBy,
              // A Tag is not a Book: switching rule starts a new comparison.
              colored: v === filters.colorBy ? filters.colored : [],
            })
          }
          variant="outline"
          size="sm"
          spacing={1}
          className="flex-wrap justify-start"
          data-testid="map-color-by"
        >
          {COLOR_BY.map((c) => (
            <ToggleGroupItem
              key={c}
              value={c}
              data-testid={`map-color-by-${c}`}
              className="h-auto min-h-7 text-xs data-[state=off]:opacity-60"
            >
              {t.map_color_by_opts[c]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      {(filters.colorBy === "tag" || filters.colorBy === "book") && (
        <div data-testid="map-color-values" className="min-w-0">
          {(filters.colorBy === "tag" ? tags.length : books.length) === 0 ? null : (
            <Chips
              label={`${t.map_color_pick} (${filters.colored.length}/${MAX_COLORED})`}
              values={filters.colorBy === "tag" ? tags : books.map(String)}
              selected={filters.colored}
              // At most five: past that the chips do nothing rather than
              // silently dropping a colour already on the map.
              onChange={(v) => v.length <= MAX_COLORED && onChange({ ...filters, colored: v })}
              name={(v) => (filters.colorBy === "book" ? bookName(Number(v)) : v)}
            />
          )}
        </div>
      )}
    </>
  );
}
