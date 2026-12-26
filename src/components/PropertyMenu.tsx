import type { ReactNode } from "react";
import { Trash2 } from "lucide-react";
import { cn } from "cn";
import { PROPERTY_TYPES, type PropertyType } from "@/lib/api";
import { useStore } from "@/lib/store";
import { propertyLabel, useT } from "@/i18n";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/**
 * A Property's label as the button that opens its menu: change its type for
 * the whole Vault (ADR 0006), or remove it from this page.
 *
 * Shared by the Properties panel (`PropertyRow`) and a Hub's Dates section,
 * so a Property is retyped or removed the same way wherever it is edited.
 * Retyping rewrites no document; `onRemove` is the page's own removal, and
 * without it the menu offers no removal (a Clipping's Source, spec #326).
 */
export function PropertyMenu({
  name,
  propType,
  onRemove,
  className,
  children,
}: {
  name: string;
  propType: PropertyType;
  /** Removes the Property from the page; left out when it can't be removed. */
  onRemove?: () => void;
  className?: string;
  /** The label itself, with its own hover title. */
  children: ReactNode;
}) {
  const s = useStore();
  const t = useT();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(
            "flex w-24 shrink-0 items-center text-left hover:text-foreground",
            className,
          )}
          aria-label={`${propertyLabel(name, t)}: ${t.property_type}`}
          data-testid="property-label"
        >
          {children}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuLabel>{t.property_type}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={propType}
          onValueChange={(v) =>
            s.setPropertyType(name, v as PropertyType).catch(console.error)
          }
        >
          {PROPERTY_TYPES.map((x) => (
            <DropdownMenuRadioItem key={x} value={x} data-testid={`property-type-${x}`}>
              {t.property_types[x]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {onRemove && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              data-testid={`remove-property-${name}`}
              onSelect={onRemove}
            >
              <Trash2 />
              {t.remove_property}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
