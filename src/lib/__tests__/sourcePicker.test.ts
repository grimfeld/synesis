// The Source picker's choices (spec #324): what a search lists and in which
// order, what Enter chooses, and the line that tells two Sources apart.
import { describe, expect, it } from "vitest";
import type { DocSummary, LibraryEntry, NameEntry } from "../api";
import { NameIndex } from "../names";
import {
  NOTE_SOURCE,
  addSourcePlace,
  attachSource,
  PART_OF_SOURCE,
  holderFor,
  holderPlace,
  libraryIndex,
  newSourceFields,
  placeAllows,
  readSourceProperty,
  sourcePropertyPlace,
  propertyRemovable,
  searchSources,
  sourceCreate,
  sourceEnter,
  sourceLine,
  sourcePagePartOf,
  partOfLink,
} from "../sourcePicker";

const src = (id: string, title: string, mtime = 0): DocSummary =>
  ({ id, title, label: title, type: "source", path: `Sources/${id}.md`, mtime }) as DocSummary;

const lib = (id: string, title: string, kind: string, parent_id: string | null = null): LibraryEntry => ({
  id,
  title,
  kind,
  cover: "",
  date: "",
  parent_id,
  child_count: 0,
});

const book = src("book", "Keep Enduring with Joy", 1);
const part = src("part", "Part 2", 2);
const intro1 = src("intro1", "Introduction", 3);
const intro2 = src("intro2", "Introduction", 4);
const joyful = src("joyful", "Enduring Love", 5);
const daily = src("daily", "Daily Text", 6);
const docs = [book, part, intro1, intro2, joyful, daily];
const library = [
  lib("book", book.title, "book"),
  lib("part", part.title, "chapter", "book"),
  lib("intro1", intro1.title, "chapter", "book"),
  lib("intro2", intro2.title, "chapter", "other-book"),
  lib("other-book", "Imitate Their Faith", "book"),
  lib("joyful", joyful.title, "article"),
  lib("daily", daily.title, "sermon"),
];
const idx = libraryIndex(library);
const entries: NameEntry[] = [{ name: "Enduring Joy", id: "daily", type: "source", alias: true }];
const ids = (xs: { doc: DocSummary }[]) => xs.map((m) => m.doc.id);

describe("searchSources", () => {
  it("lists own titles, then Aliases, then parents' titles", () => {
    const s = searchSources(docs, "enduring", { entries, library: idx });
    expect(ids(s.matches)).toEqual(["joyful", "book", "daily", "intro1", "part"]);
    expect(s.matches.map((m) => m.via)).toEqual(["title", "title", "alias", "parent", "parent"]);
  });

  it("ignores case and accents, in titles and parents' titles", () => {
    const fr = [src("j", "Jérusalem", 1), src("c", "Chapitre 1", 2)];
    const frLib = [lib("j", "Jérusalem", "book"), lib("c", "Chapitre 1", "chapter", "j")];
    expect(ids(searchSources(fr, "JERUS", { library: libraryIndex(frLib) }).matches)).toEqual(["j", "c"]);
  });

  it("lists every Source, most recently edited first, with nothing typed", () => {
    const s = searchSources(docs, "  ", { library: idx });
    expect(ids(s.matches)).toEqual(["daily", "joyful", "intro2", "intro1", "part", "book"]);
  });

  it("lists parents' matches only once the Library is known", () => {
    expect(ids(searchSources(docs, "keep", { library: null }).matches)).toEqual(["book"]);
  });

  it("leaves out what the place hides, and greys a hidden exact title", () => {
    const s = searchSources(docs, "enduring love", { library: idx, allowed: (d) => d.id !== "joyful" });
    expect(ids(s.matches)).toEqual([]);
    expect(s.excluded?.id).toBe("joyful");
    expect(s.taken).toBe(true);
  });
});

describe("sourceCreate", () => {
  it("offers Create for a new title, and Create another for a taken one", () => {
    expect(sourceCreate(searchSources(docs, "Psalms", { library: idx }), "Psalms", true)).toBe("new");
    expect(sourceCreate(searchSources(docs, "introduction", { library: idx }), "introduction", true)).toBe(
      "another",
    );
    expect(sourceCreate(searchSources(docs, "Psalms", { library: idx }), "Psalms", false)).toBeNull();
    expect(sourceCreate(searchSources(docs, " ", { library: idx }), " ", true)).toBeNull();
  });

  it("offers Create another also when the taken title is hidden here", () => {
    const s = searchSources(docs, "Enduring Love", { library: idx, allowed: (d) => d.id !== "joyful" });
    expect(sourceCreate(s, "Enduring Love", true)).toBe("another");
  });

  it("offers plain Create for a name that is only an Alias", () => {
    const s = searchSources(docs, "enduring joy", { entries, library: idx });
    expect(s.exact.map((d) => d.id)).toEqual(["daily"]);
    expect(sourceCreate(s, "enduring joy", true)).toBe("new");
  });
});

describe("sourceEnter", () => {
  it("chooses neither of two Sources with the very title typed", () => {
    const s = searchSources(docs, "Introduction", { library: idx });
    expect(ids(s.matches)).toEqual(["intro2", "intro1"]);
    expect(sourceEnter(s, "another", null)).toBeNull();
    expect(sourceEnter(s, "another", 1)).toEqual({ kind: "doc", doc: intro1 });
  });

  it("chooses Create another only when the arrows moved to it", () => {
    const s = searchSources(docs, "Enduring Love", { library: idx, allowed: (d) => d.id !== "joyful" });
    expect(s.matches).toEqual([]);
    expect(sourceEnter(s, "another", null)).toBeNull();
    expect(sourceEnter(s, "another", 0)).toEqual({ kind: "create" });
  });

  it("chooses nothing among several matches, even with one exact title; Create when nothing matches", () => {
    const s = searchSources(docs, "Keep Enduring with Joy", { library: idx });
    expect(ids(s.matches)).toEqual(["book", "intro1", "part"]);
    expect(sourceEnter(s, "another", null)).toBeNull();
    expect(sourceEnter(s, "another", 0)).toEqual({ kind: "doc", doc: book });
    const none = searchSources(docs, "Psalms", { library: idx });
    expect(sourceEnter(none, "new", null)).toEqual({ kind: "create" });
  });

  it("chooses the one match", () => {
    const s = searchSources(docs, "daily", { library: idx });
    expect(sourceEnter(s, "new", null)).toEqual({ kind: "doc", doc: daily });
  });

  it("chooses nothing among several matches none of which is exact", () => {
    expect(sourceEnter(searchSources(docs, "enduring", { entries, library: idx }), "new", null)).toBeNull();
  });
});

describe("libraryIndex", () => {
  it("is null until the Library is known", () => {
    expect(libraryIndex(null)).toBeNull();
    expect(libraryIndex(undefined)).toBeNull();
  });

  it("knows every entry by id, and each Source's parents' titles, outermost first", () => {
    const deep = libraryIndex([...library, lib("sub", "Introduction", "chapter", "part")])!;
    expect(deep.byId.get("intro2")?.title).toBe("Introduction");
    expect(deep.parents("sub")).toEqual(["Keep Enduring with Joy", "Part 2"]);
    expect(deep.parents("book")).toEqual([]);
    expect(deep.parents("unknown")).toEqual([]);
  });

  it("stops at a loop of parents", () => {
    const loop = libraryIndex([lib("a", "A", "chapter", "b"), lib("b", "B", "chapter", "a")])!;
    expect(loop.parents("a")).toEqual(["B"]);
  });

  it("searches and lines a long chain of parents", () => {
    // 3000 chapters, each inside the one before.
    const n = 3000;
    const many = Array.from({ length: n }, (_, i) => src(`c${i}`, `Chapter ${i}`, i));
    const chain = libraryIndex(many.map((d, i) => lib(d.id, d.title, "chapter", i ? `c${i - 1}` : null)))!;
    const found = searchSources(many, "chapter 0", { library: chain });
    expect(found.matches[0].doc.id).toBe("c0");
    expect(found.matches).toHaveLength(n);
    expect(found.matches[1].via).toBe("parent");
    expect(sourceLine(chain, "c2", { kinds: {}, within: (p) => p })).toBe("chapter · Chapter 0 › Chapter 1");
  });
});

describe("sourceLine", () => {
  const words = {
    kinds: { book: "Book", chapter: "Chapter", article: "Article" } as Record<string, string>,
    within: (parents: string) => `in ${parents}`,
  };
  const deep = [...library, lib("sub", "Introduction", "chapter", "part")];

  it("tells two same-titled chapters apart by their parents", () => {
    expect(sourceLine(idx, "intro1", words)).toBe("Chapter · in Keep Enduring with Joy");
    expect(sourceLine(idx, "intro2", words)).toBe("Chapter · in Imitate Their Faith");
  });

  it("names every parent, outermost first", () => {
    expect(sourceLine(libraryIndex(deep), "sub", words)).toBe("Chapter · in Keep Enduring with Joy › Part 2");
  });

  it("shows the kind alone without a parent, an unknown kind as written", () => {
    expect(sourceLine(idx, "joyful", words)).toBe("Article");
    expect(sourceLine(idx, "daily", words)).toBe("sermon");
  });

  it("leaves a missing kind out", () => {
    const bare = [...library, lib("x", "X", "  ", "book"), lib("y", "Y", "")];
    expect(sourceLine(libraryIndex(bare), "x", words)).toBe("in Keep Enduring with Joy");
    expect(sourceLine(libraryIndex(bare), "y", words)).toBe("");
  });

  it("is null until the Library knows the Source", () => {
    expect(sourceLine(null, "intro1", words)).toBeNull();
    expect(sourceLine(idx, "unknown", words)).toBeNull();
  });
});

describe("the create panel", () => {
  it("asks for Part of only for a chapter or an issue, where the place allows it", () => {
    expect(holderFor(NOTE_SOURCE, "chapter")).toBe("book");
    expect(holderFor(NOTE_SOURCE, "issue")).toBe("periodical");
    expect(holderFor(NOTE_SOURCE, "article")).toBeNull();
    expect(holderFor(NOTE_SOURCE, "book")).toBeNull();
    expect(holderFor(PART_OF_SOURCE, "chapter")).toBeNull();
  });

  it("starts with the place's kind: article for a Note, book for Part of", () => {
    expect(NOTE_SOURCE.defaultKind).toBe("article");
    expect(PART_OF_SOURCE.defaultKind).toBe("book");
  });

  it("offers only books, or only periodicals, as Part of, and nothing it can't vouch for", () => {
    const docsWithIssue = [...docs, src("wt", "The Watchtower", 7), src("unknown", "Not in the Library", 8)];
    const libWithIssue = [...library, lib("wt", "The Watchtower", "periodical")];
    const books = placeAllows(holderPlace("book"), libWithIssue);
    expect(docsWithIssue.filter(books).map((d) => d.id)).toEqual(["book"]);
    const periodicals = placeAllows(holderPlace("periodical"), libWithIssue);
    expect(docsWithIssue.filter(periodicals).map((d) => d.id)).toEqual(["wt"]);
    expect(docsWithIssue.filter(placeAllows(holderPlace("book"), null))).toEqual([]);
  });

  it("allows what the place does not hide, when it asks for no kind", () => {
    const allows = placeAllows({ ...NOTE_SOURCE, hide: (d) => d.id === "book" }, null);
    expect(docs.filter(allows).map((d) => d.id)).not.toContain("book");
    expect(docs.filter(placeAllows(NOTE_SOURCE, null))).toHaveLength(docs.length);
  });

  it("writes the new Source's kind, and its parent as a link only for a kind that takes one", () => {
    expect(newSourceFields({ title: "x", kind: "article" }, docs)).toEqual({ kind: "article" });
    expect(newSourceFields({ title: "x", kind: "chapter", parent: book }, docs)).toEqual({
      kind: "chapter",
      parent: "[[Keep Enduring with Joy]]",
    });
    // A parent left over from a kind chosen before is not written.
    expect(newSourceFields({ title: "x", kind: "article", parent: book }, docs)).toEqual({ kind: "article" });
  });

  it("links a parent whose title is shared by its path", () => {
    const shared = { ...intro2, path: "Sources/introduction 2.md" };
    const fields = newSourceFields({ title: "x", kind: "chapter", parent: shared }, [...docs, shared]);
    expect(fields.parent).toBe("[[Sources/introduction 2|Introduction]]");
  });

  it("writes the page's address, date and Cover a Clipping's panel adds, and leaves blank ones out", () => {
    expect(
      newSourceFields(
        { title: "x", kind: "article", url: "https://example.org/a", date: "2026-03-01", cover: "Attachments/x.jpg" },
        docs,
      ),
    ).toEqual({ kind: "article", url: "https://example.org/a", date: "2026-03-01", cover: "Attachments/x.jpg" });
    expect(newSourceFields({ title: "x", kind: "article", url: " ", date: "", cover: "" }, docs)).toEqual({
      kind: "article",
    });
  });
});

describe("Part of on a Source's page", () => {
  const allowedIds = (place: ReturnType<typeof sourcePagePartOf>) =>
    docs.filter(placeAllows(place, library)).map((d) => d.id);

  it("never offers the Source itself or anything inside it", () => {
    const place = sourcePagePartOf(library, "book", null);
    expect(allowedIds(place)).toEqual(["intro2", "joyful", "daily"]);
    // A chapter may sit in any book but itself.
    expect(allowedIds(sourcePagePartOf(library, "intro1", null))).toEqual(["book", "part", "intro2", "joyful", "daily"]);
  });

  it("shows a hidden Source named exactly as typed greyed, not as a row", () => {
    const place = sourcePagePartOf(library, "book", null);
    const found = searchSources(docs, "Part 2", { allowed: placeAllows(place, library) });
    expect(found.matches).toEqual([]);
    expect(found.excluded?.id).toBe("part");
  });

  it("creates a book, and asks no Part of in its panel", () => {
    const place = sourcePagePartOf(library, "intro1", null);
    expect(place.defaultKind).toBe("book");
    expect(place.partOf).toBe(false);
    expect(place.only).toBeUndefined();
    expect(holderFor(place, "chapter")).toBeNull();
  });

  it("narrowed to the holder's kind, offers and creates only that kind", () => {
    const withIssue = [...library, lib("wt", "The Watchtower", "periodical")];
    const all = [...docs, src("wt", "The Watchtower", 7)];
    const books = sourcePagePartOf(withIssue, "intro1", "book");
    expect(books.defaultKind).toBe("book");
    expect(all.filter(placeAllows(books, withIssue)).map((d) => d.id)).toEqual(["book"]);
    const periodicals = sourcePagePartOf(withIssue, "intro1", "periodical");
    expect(periodicals.defaultKind).toBe("periodical");
    expect(all.filter(placeAllows(periodicals, withIssue)).map((d) => d.id)).toEqual(["wt"]);
    // A book is never offered as Part of itself, even narrowed to books.
    expect(all.filter(placeAllows(sourcePagePartOf(withIssue, "book", "book"), withIssue))).toEqual([]);
  });

  it("writes the picked Source's link, a path link when its title is shared", () => {
    expect(partOfLink(book, docs)).toBe("[[Keep Enduring with Joy]]");
    expect(partOfLink(intro2, docs)).toBe("[[Sources/intro2|Introduction]]");
  });

  it("links a Source just created by its path when it shares a title, before the store knows it", () => {
    const made = src("intro3", "Introduction", 9);
    expect(partOfLink(made, docs)).toBe("[[Sources/intro3|Introduction]]");
    const fresh = src("fresh", "A New Book", 9);
    expect(partOfLink(fresh, docs)).toBe("[[A New Book]]");
  });
});

describe("Add Source (spec #325 E)", () => {
  const names = new NameIndex(docs.map((d) => ({ name: d.title, id: d.id, type: "source", alias: false })));

  it("hides the Sources attached, by any form of their link, and creates a book", () => {
    const place = addSourcePlace(["[[Keep Enduring with Joy]]", "[[Sources/intro2|Introduction]]"], docs, names);
    expect(docs.filter(placeAllows(place, library)).map((d) => d.id)).toEqual(["part", "intro1", "joyful", "daily"]);
    expect(place.defaultKind).toBe("book");
    expect(place.repeats).toBe(true);
    expect(place.clearable).toBe(false);
  });

  it("offers every Source while none is attached", () => {
    expect(docs.filter(placeAllows(addSourcePlace([], docs, names), library))).toHaveLength(docs.length);
  });

  it("appends the picked Source, a path link when its title is shared", () => {
    expect(attachSource(["[[Daily Text]]"], book, names, docs)).toEqual([
      "[[Daily Text]]",
      "[[Keep Enduring with Joy]]",
    ]);
    expect(attachSource([], intro1, names, docs)).toEqual(["[[Sources/intro1|Introduction]]"]);
  });

  it("links a Source created this instant by its path when an older one has its title", () => {
    // Neither the names nor the store's documents know it yet.
    const fresh = src("fresh", "Enduring Love", 9);
    expect(attachSource([], fresh, names, docs)).toEqual(["[[Sources/fresh|Enduring Love]]"]);
    // Before the names arrive, the store's titles tell a shared one.
    expect(attachSource([], intro1, new NameIndex(), docs)).toEqual(["[[Sources/intro1|Introduction]]"]);
    const lone = src("lone", "Brand New", 9);
    expect(attachSource([], lone, names, docs)).toEqual(["[[Brand New]]"]);
  });

  it("once attached, the picked Source leaves the list", () => {
    const list = attachSource([], intro1, names, docs);
    expect(docs.filter(placeAllows(addSourcePlace(list, docs, names), library)).map((d) => d.id)).not.toContain(
      "intro1",
    );
  });
});

// The `source` Property's row (spec #326, F): what the value written in the
// file is, so the row knows whether it shows the picker, and with what.
describe("readSourceProperty", () => {
  const paul = { id: "paul", title: "Paul", label: "Paul", type: "character", path: "Characters/Paul.md", mtime: 0 } as DocSummary;
  const all = [...docs, paul];

  it("reads an empty or missing value as nothing chosen", () => {
    expect(readSourceProperty("", all)).toEqual({ state: "empty" });
    expect(readSourceProperty("  ", all)).toEqual({ state: "empty" });
    expect(readSourceProperty(null, all)).toEqual({ state: "empty" });
    expect(readSourceProperty(undefined, all)).toEqual({ state: "empty" });
  });

  it("reads one link to a Source as that Source", () => {
    expect(readSourceProperty("[[Keep Enduring with Joy]]", all)).toEqual({
      state: "source",
      doc: book,
      target: "Keep Enduring with Joy",
    });
    // A display text or a heading does not hide which Source it is.
    expect(readSourceProperty("[[Daily Text|today]]", all)).toMatchObject({ state: "source", doc: daily });
    // A path link, as `sourceLink` writes for a shared title.
    expect(readSourceProperty("[[Sources/intro2|Introduction]]", all)).toMatchObject({ state: "source", doc: intro2 });
  });

  it("reads one link to something that is not a Source as written, to be replaced", () => {
    expect(readSourceProperty("[[Paul]]", all)).toEqual({ state: "elsewhere", written: "[[Paul]]", target: "Paul" });
    expect(readSourceProperty("[[Never written]]", all)).toEqual({
      state: "elsewhere",
      written: "[[Never written]]",
      target: "Never written",
    });
  });

  it("leaves a list, plain text or more than one link to the plain field", () => {
    expect(readSourceProperty(["[[Daily Text]]"], all)).toEqual({ state: "plain" });
    expect(readSourceProperty("Daily Text", all)).toEqual({ state: "plain" });
    expect(readSourceProperty("[[Daily Text]] and [[Part 2]]", all)).toEqual({ state: "plain" });
    expect(readSourceProperty(3, all)).toEqual({ state: "plain" });
  });
});

describe("sourcePropertyPlace", () => {
  it("gives a Note's source row the picker, a new Source starting as an article", () => {
    expect(sourcePropertyPlace("note", "source")).toMatchObject({ defaultKind: "article", partOf: true });
  });

  it("gives a Clipping's source row the picker too, a new Source starting as an article", () => {
    expect(sourcePropertyPlace("clipping", "source")).toMatchObject({ defaultKind: "article", partOf: true });
  });

  it("leaves other Properties and other documents' source to the plain field", () => {
    expect(sourcePropertyPlace("note", "parent")).toBeNull();
    expect(sourcePropertyPlace("clipping", "parent")).toBeNull();
    expect(sourcePropertyPlace("composition", "source")).toBeNull();
    expect(sourcePropertyPlace("source", "source")).toBeNull();
    expect(sourcePropertyPlace("place", "source")).toBeNull();
  });
});

describe("propertyRemovable", () => {
  it("keeps a Clipping's Source: it can't be removed in the app", () => {
    expect(propertyRemovable("clipping", "source")).toBe(false);
  });

  it("lets every other Property be removed, a Note's Source included", () => {
    expect(propertyRemovable("note", "source")).toBe(true);
    expect(propertyRemovable("clipping", "tags")).toBe(true);
    expect(propertyRemovable("clipping", "date")).toBe(true);
    expect(propertyRemovable("source", "source")).toBe(true);
    expect(propertyRemovable("composition", "source")).toBe(true);
  });
});
