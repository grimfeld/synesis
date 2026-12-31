// The Map's search (spec #534): it goes to a Place and hides nothing. Its list
// (the shared `SearchList`, the Timeline's too) is every Place whose title or
// an Alias holds the text (`searchPlaces`), each with its kind and whether the
// Map leaves it out; choosing one goes to it and opens its card, or opens its
// Hub when it has nowhere on the Map. Last, "Show only matches for '…'" sets
// the title filter (`MapFilters.search`). On a computer the box is in the
// Map's header; on a phone the row's search button opens it (`MapFilterRow`).
import { useCallback } from "react";
import { namesApi, type NameEntry } from "@/lib/api";
import type { KindDef } from "@/lib/map";
import { mapMatchState, searchPlaces, type PlaceMatch } from "@/lib/mapSearch";
import { useQuery } from "@/lib/useQuery";
import { useStore } from "@/lib/store";
import { useT } from "@/i18n";
import { useKindName } from "@/components/KindPicker";
import { SearchList, type SearchOption } from "@/components/SearchList";

/** What the search needs from the Map, wherever its box is. */
export type MapSearchProps = {
  /** Each Place's kind as the Map draws it. */
  kindById: Map<string, KindDef | null>;
  /** The Places the Map draws now, by pin or by their Border's name. */
  drawn: Set<string>;
  /** The Places with no position and a Border the Map can draw. */
  bordered: Set<string>;
  /** The Places and their Borders are read: until then no match can say where it is. */
  loaded: boolean;
  /** The box takes the row's width (a phone's row). */
  wide?: boolean;
  /** A match was chosen: go to it and open its card, or open its Hub when it has nowhere on the Map. */
  onGo: (id: string) => void;
  /** Set the title filter. */
  onShowOnly: (text: string) => void;
};

export function MapSearch({ kindById, drawn, bordered, loaded, wide = false, onGo, onShowOnly }: MapSearchProps) {
  const s = useStore();
  const t = useT();
  const nameOfKind = useKindName();
  // Every name a Place has, its Aliases included.
  const { data: names } = useQuery<NameEntry[]>({
    key: [],
    deps: { types: ["place"] },
    fetch: async () => (await namesApi.names()).filter((n) => n.type === "place"),
  });
  const find = useCallback((q: string) => searchPlaces(s.docs, names ?? [], q), [s.docs, names]);
  const facts = { drawn, bordered };
  const describe = ({ doc, alias }: PlaceMatch): SearchOption => {
    const state = mapMatchState(doc, facts);
    const kind = kindById.get(doc.id);
    const kindName = kind ? nameOfKind(kind) : t.types.place;
    return {
      doc,
      detail: alias ? `${kindName} · ${t.map_search_alias(alias)}` : kindName,
      note: state === "filtered" ? t.tl_search_filtered : state === "unplaced" ? t.map_search_unplaced : null,
      state,
    };
  };
  return (
    <SearchList
      testid="map-search"
      words={{
        placeholder: t.map_filter_search,
        label: t.map_filter_search,
        none: t.map_search_none,
        more: t.tl_search_more,
        only: t.tl_search_only,
      }}
      find={find}
      describe={describe}
      // Until the names are read, a match by Alias alone is not there to be found.
      loaded={loaded && !!names}
      wide={wide}
      cut
      // In the header the box is near the right end.
      alignEnd={!wide}
      onChoose={({ doc }) => onGo(doc.id)}
      onShowOnly={onShowOnly}
    />
  );
}
