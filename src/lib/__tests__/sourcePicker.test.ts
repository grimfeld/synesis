// The Source picker's choices (spec #324): what a search lists and in which
// order, what Enter chooses, and the line that tells two Sources apart.
import { describe, expect, it } from "vitest";
import type { DocSummary, LibraryEntry, NameEntry } from "../api";
import { searchSources, sourceCreate, sourceEnter, sourceLine } from "../sourcePicker";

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
const entries: NameEntry[] = [{ name: "Enduring Joy", id: "daily", type: "source", alias: true }];
const ids = (xs: { doc: DocSummary }[]) => xs.map((m) => m.doc.id);

describe("searchSources", () => {
  it("lists own titles, then Aliases, then parents' titles", () => {
    const s = searchSources(docs, "enduring", { entries, library });
    expect(ids(s.matches)).toEqual(["joyful", "book", "daily", "intro1", "part"]);
    expect(s.matches.map((m) => m.via)).toEqual(["title", "title", "alias", "parent", "parent"]);
  });

  it("ignores case and accents, in titles and parents' titles", () => {
    const fr = [src("j", "Jérusalem", 1), src("c", "Chapitre 1", 2)];
    const frLib = [lib("j", "Jérusalem", "book"), lib("c", "Chapitre 1", "chapter", "j")];
    expect(ids(searchSources(fr, "JERUS", { library: frLib }).matches)).toEqual(["j", "c"]);
  });

  it("lists every Source, most recently edited first, with nothing typed", () => {
    const s = searchSources(docs, "  ", { library });
    expect(ids(s.matches)).toEqual(["daily", "joyful", "intro2", "intro1", "part", "book"]);
  });

  it("lists parents' matches only once the Library is known", () => {
    expect(ids(searchSources(docs, "keep", { library: null }).matches)).toEqual(["book"]);
  });

  it("leaves out what the place hides, and greys a hidden exact title", () => {
    const s = searchSources(docs, "enduring love", { library, allowed: (d) => d.id !== "joyful" });
    expect(ids(s.matches)).toEqual([]);
    expect(s.excluded?.id).toBe("joyful");
    expect(s.taken).toBe(true);
  });
});

describe("sourceCreate", () => {
  it("offers Create for a new title, and Create another for a taken one", () => {
    expect(sourceCreate(searchSources(docs, "Psalms", { library }), "Psalms", true)).toBe("new");
    expect(sourceCreate(searchSources(docs, "introduction", { library }), "introduction", true)).toBe(
      "another",
    );
    expect(sourceCreate(searchSources(docs, "Psalms", { library }), "Psalms", false)).toBeNull();
    expect(sourceCreate(searchSources(docs, " ", { library }), " ", true)).toBeNull();
  });

  it("offers Create another also when the taken title is hidden here", () => {
    const s = searchSources(docs, "Enduring Love", { library, allowed: (d) => d.id !== "joyful" });
    expect(sourceCreate(s, "Enduring Love", true)).toBe("another");
  });

  it("offers plain Create for a name that is only an Alias", () => {
    const s = searchSources(docs, "enduring joy", { entries, library });
    expect(s.exact.map((d) => d.id)).toEqual(["daily"]);
    expect(sourceCreate(s, "enduring joy", true)).toBe("new");
  });
});

describe("sourceEnter", () => {
  it("chooses neither of two Sources with the very title typed", () => {
    const s = searchSources(docs, "Introduction", { library });
    expect(ids(s.matches)).toEqual(["intro2", "intro1"]);
    expect(sourceEnter(s, "another", null)).toBeNull();
    expect(sourceEnter(s, "another", 1)).toEqual({ kind: "doc", doc: intro1 });
  });

  it("chooses Create another only when the arrows moved to it", () => {
    const s = searchSources(docs, "Enduring Love", { library, allowed: (d) => d.id !== "joyful" });
    expect(s.matches).toEqual([]);
    expect(sourceEnter(s, "another", null)).toBeNull();
    expect(sourceEnter(s, "another", 0)).toEqual({ kind: "create" });
  });

  it("chooses the one exact title among several matches, and Create when nothing matches", () => {
    const s = searchSources(docs, "Keep Enduring with Joy", { library });
    expect(ids(s.matches)).toEqual(["book", "intro1", "part"]);
    expect(sourceEnter(s, "another", null)).toEqual({ kind: "doc", doc: book });
    const none = searchSources(docs, "Psalms", { library });
    expect(sourceEnter(none, "new", null)).toEqual({ kind: "create" });
  });

  it("chooses nothing among several matches none of which is exact", () => {
    expect(sourceEnter(searchSources(docs, "enduring", { entries, library }), "new", null)).toBeNull();
  });
});

describe("sourceLine", () => {
  const words = {
    kinds: { book: "Book", chapter: "Chapter", article: "Article" } as Record<string, string>,
    within: (parents: string) => `in ${parents}`,
  };
  const deep = [...library, lib("sub", "Introduction", "chapter", "part")];

  it("tells two same-titled chapters apart by their parents", () => {
    expect(sourceLine(library, "intro1", words)).toBe("Chapter · in Keep Enduring with Joy");
    expect(sourceLine(library, "intro2", words)).toBe("Chapter · in Imitate Their Faith");
  });

  it("names every parent, outermost first", () => {
    expect(sourceLine(deep, "sub", words)).toBe("Chapter · in Keep Enduring with Joy › Part 2");
  });

  it("shows the kind alone without a parent, an unknown kind as written", () => {
    expect(sourceLine(library, "joyful", words)).toBe("Article");
    expect(sourceLine(library, "daily", words)).toBe("sermon");
  });

  it("leaves a missing kind out", () => {
    const bare = [...library, lib("x", "X", "  ", "book"), lib("y", "Y", "")];
    expect(sourceLine(bare, "x", words)).toBe("in Keep Enduring with Joy");
    expect(sourceLine(bare, "y", words)).toBe("");
  });

  it("is null until the Library knows the Source", () => {
    expect(sourceLine(null, "intro1", words)).toBeNull();
    expect(sourceLine(library, "unknown", words)).toBeNull();
  });
});
