// What every Map card on a Dashboard draws from (spec #627): the Vault's
// Places, their facts, Journeys, Dates with what ties Events, Persons and
// regions to Places, and the Borders. Read once for the whole Dashboard, and
// kept fresh there, rather than once per card and again per map: each card
// works out its match from it (`useMapCardMatch`) and hands it to its Map, live
// or enlarged, which then reads none of it itself. Read only while the
// Dashboard holds a Map card.
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { api, type Border, type DatedProperty, type DocSummary, type EventLink, type Journey, type PlaceFact, type PlaceTie, type RegionMember } from "@/lib/api";
import { useBorders } from "@/lib/useBorders";
import { useQuery } from "@/lib/useQuery";

export interface MapCardDated {
  rows: DatedProperty[];
  links: EventLink[];
  ties: PlaceTie[];
  members: RegionMember[];
}

export interface MapCardData {
  /** Each null until read. */
  places: DocSummary[] | null;
  facts: PlaceFact[] | null;
  journeys: Journey[] | null;
  dated: MapCardDated | null;
  borders: Border[];
  /**
   * The Borders are read: once they have answered, the last answer stands
   * while they are read again (a Place saved), so no card's match goes, nor
   * its picture with it, for a save that changes nothing it draws.
   */
  bordersIn: boolean;
}

const MapCardDataContext = createContext<MapCardData | null>(null);

/** Read the Map cards' data for what is inside, while `on` (the Dashboard holds a Map card). */
export function MapCardDataProvider({ on, children }: { on: boolean; children: ReactNode }) {
  const { data: places } = useQuery<DocSummary[]>({ key: [], deps: { types: ["place"] }, enabled: on, fetch: () => api.places() });
  const { data: facts } = useQuery<PlaceFact[]>({ key: [], deps: { any: true }, enabled: on, fetch: () => api.placeFacts() });
  const { data: journeys } = useQuery<Journey[]>({ key: [], deps: { types: ["journey"] }, enabled: on, fetch: () => api.journeys() });
  const { data: dated } = useQuery<MapCardDated>({
    key: [],
    deps: { any: true },
    enabled: on,
    fetch: async () => {
      const [rows, links, ties, members] = await Promise.all([api.timeline(), api.eventLinks(), api.placeTies(), api.regions()]);
      return { rows, links, ties, members };
    },
  });
  const { borders, answered } = useBorders({ enabled: on });
  const value = useMemo(
    (): MapCardData => ({ places, facts, journeys, dated, borders, bordersIn: answered }),
    [places, facts, journeys, dated, borders, answered],
  );
  return <MapCardDataContext.Provider value={value}>{children}</MapCardDataContext.Provider>;
}

/** The Map cards' data, from the Dashboard around the card. */
export function useMapCardData(): MapCardData {
  const data = useContext(MapCardDataContext);
  if (!data) throw new Error("A Map card is drawn only inside a Dashboard's cards (MapCardDataProvider).");
  return data;
}
