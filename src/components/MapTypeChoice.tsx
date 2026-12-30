// The Map's map type (ADR 0030): Atlas, the default, or Topographic. The first
// part of the Map's panel (`MapPanel`); a Device setting, applied at once.
import { MAP_TYPES, type MapType } from "@/lib/atlasStyle";
import { useT } from "@/i18n";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

export function MapTypeChoice({ value, onChange }: { value: MapType; onChange: (t: MapType) => void }) {
  const t = useT();
  return (
    <div className="min-w-0">
      <Label className="mb-1.5 text-xs text-muted-foreground">{t.map_type}</Label>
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
        className="max-w-full min-w-0"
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
    </div>
  );
}
