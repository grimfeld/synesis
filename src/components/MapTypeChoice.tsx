// The Map's map type (ADR 0030): Atlas, the default, or Topographic. Beside
// the legend, over the map's bottom-left corner; a Device setting, applied at
// once.
import { MAP_TYPES, type MapType } from "@/lib/atlasStyle";
import { useT } from "@/i18n";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

export function MapTypeChoice({ value, onChange }: { value: MapType; onChange: (t: MapType) => void }) {
  const t = useT();
  return (
    <ToggleGroup
      type="single"
      value={value}
      // Choosing the type already shown would clear it: keep it instead.
      onValueChange={(v) => v && onChange(v as MapType)}
      variant="outline"
      size="sm"
      spacing={0}
      aria-label={t.map_type}
      data-testid="map-type"
      className="pointer-events-auto max-w-full min-w-0 rounded-lg bg-popover/95 text-popover-foreground shadow-md backdrop-blur-sm"
    >
      {MAP_TYPES.map((m) => (
        <ToggleGroupItem
          key={m}
          value={m}
          data-testid={`map-type-${m}`}
          // Labels wrap rather than push the choice wider than the map (Locales).
          className="h-auto min-h-8 min-w-0 shrink whitespace-normal text-xs data-[state=off]:text-muted-foreground data-[state=on]:bg-accent data-[state=on]:text-accent-foreground"
        >
          {t.map_type_opts[m]}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
