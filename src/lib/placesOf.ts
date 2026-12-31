// Show Places on map (#563, spec #561): the Map fits the Places a page is
// about and dims the others. For a Note, a Clipping or a Composition these are
// the Places it links to in its text, by title or by Alias, as the engine
// resolved each link; a Place on a Board does not count (PLAN §17.6), and the
// payload holds only the file's own links. Kept free of React for `test:unit`.
import type { BookMeta, DocSummary, DocumentPayload, LinkRange } from "./api";
import { clippingCitation } from "./linkText";
import { placeView, viewOf, type Extent, type LatLon } from "./map";
import type { PlacesOf } from "./panes";

/** The Places the links resolve to, once each, in the order they are written. */
export function linkedPlaceIds(links: Pick<LinkRange, "resolved">[]): string[] {
  const ids = new Set<string>();
  for (const l of links) if (l.resolved?.type === "place") ids.add(l.resolved.id);
  return [...ids];
}

/**
 * What Show Places on map opens for a document: its name as its header says
 * it (a Clipping's Citation, ADR 0013) and the Places it links to; null when
 * it links to none, and the entry is off.
 */
export function placesOfDocument(doc: Pick<DocumentPayload, "summary" | "frontmatter" | "links">): PlacesOf | null {
  const ids = linkedPlaceIds(doc.links);
  if (ids.length === 0) return null;
  const title = doc.summary.type === "clipping" ? clippingCitation(doc.frontmatter) || doc.summary.label : doc.summary.title;
  return { title, ids };
}

/**
 * What Show Places on map opens for a Chapter's or a Book's page (#564): its
 * name as its page says it ("Acts 16", "Acts") and `ids`, the Places linked to
 * by the documents citing it (`api.placesCiting`); null when there are none.
 */
export function placesOfScripture(
  sum: Pick<DocSummary, "type" | "book" | "chapter" | "title">,
  books: Pick<BookMeta, "number" | "name">[],
  ids: string[],
): PlacesOf | null {
  if (ids.length === 0) return null;
  const name = books.find((b) => b.number === sum.book)?.name ?? sum.title;
  const title = sum.type === "chapter" && sum.chapter ? `${name} ${sum.chapter}` : name;
  return { title, ids };
}

/** Where one Place is on the Map: its pin, its Border's corners, and whether it is a region. */
export interface PlaceWhere {
  at: LatLon | null;
  border: LatLon[] | null;
  region: boolean;
}

/**
 * The view for the Places of a page: one Place with its surroundings, as Show
 * on map shows it (`placeView`), many fitted with Show all's margin, Borders
 * whole. `unplaced`: those with neither a position nor a Border, which the
 * strip counts; with none placed, `box` is null and the view stays.
 */
export function placesOfView(ids: string[], where: (id: string) => PlaceWhere): { box: Extent | null; unplaced: string[] } {
  const placed: PlaceWhere[] = [];
  const unplaced: string[] = [];
  for (const id of ids) {
    const w = where(id);
    if (w.at || w.border?.length) placed.push(w);
    else unplaced.push(id);
  }
  if (placed.length === 1) return { box: placeView(placed[0]), unplaced };
  const points = placed.flatMap((w) => (w.border?.length ? w.border : w.at ? [w.at] : []));
  return { box: viewOf(points), unplaced };
}
