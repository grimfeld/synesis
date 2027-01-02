// Kinship read the other way (ADR 0024): children, siblings and spouses on
// both sides, from edges stored once.
import { describe, expect, it } from "vitest";
import type { DocSummary, Kinship, KinRelation, KinshipWarning } from "../api";
import {
  ancestorPickerExclude,
  checkAddChild,
  descendantPickerExclude,
  drawnAncestors,
  removableAncestor,
  writableAncestors,
  writableLinks,
  withAncestor,
  withoutAncestor,
  familyOf,
  hasKin,
  kinGraph,
  parentRoleOf,
  relationsOf,
  withSpouse,
  withoutSpouse,
  writtenLinks,
} from "../kinship";

function doc(id: string, title: string): DocSummary {
  return {
    id,
    path: `Characters/${title}.md`,
    title,
    label: title,
    type: "character",
    mtime: 0,
    book: null,
    chapter: null,
    verse: null,
    lat: null,
    lon: null,
    first_verse: null,
    start: null,
    end: null,
    artifact_kind: null,
  };
}

const [abraham, sarah, hagar, isaac, ishmael, rebekah, esau, jacob] = [
  "Abraham",
  "Sarah",
  "Hagar",
  "Isaac",
  "Ishmael",
  "Rebekah",
  "Esau",
  "Jacob",
].map((t) => doc(t.toLowerCase(), t));
const [leah, rachel, reuben, judah, joseph, benjamin, dinah] = [
  "Leah",
  "Rachel",
  "Reuben",
  "Judah",
  "Joseph",
  "Benjamin",
  "Dinah",
].map((t) => doc(t.toLowerCase(), t));
const lot = doc("lot", "Lot");

function edge(character: DocSummary, relation: KinRelation, kin: DocSummary) {
  return { character, relation, kin };
}

/** As the engine answers: each tie once, on the side that names it. */
const kinship: Kinship = {
  edges: [
    edge(abraham, "spouse", sarah),
    edge(abraham, "spouse", hagar),
    edge(isaac, "father", abraham),
    edge(isaac, "mother", sarah),
    edge(isaac, "spouse", rebekah),
    edge(ishmael, "father", abraham),
    edge(ishmael, "mother", hagar),
    edge(esau, "father", isaac),
    edge(esau, "mother", rebekah),
    edge(jacob, "father", isaac),
    edge(jacob, "mother", rebekah),
    edge(jacob, "spouse", leah),
    edge(jacob, "spouse", rachel),
    // Named by both sides: one tie.
    edge(rachel, "spouse", jacob),
    edge(reuben, "father", jacob),
    edge(reuben, "mother", leah),
    edge(judah, "father", jacob),
    edge(judah, "mother", leah),
    edge(dinah, "father", jacob),
    edge(dinah, "mother", leah),
    edge(joseph, "father", jacob),
    edge(joseph, "mother", rachel),
    edge(benjamin, "father", jacob),
    edge(benjamin, "mother", rachel),
    // No mother named: stands under the father alone.
    edge(lot, "father", jacob),
  ],
  warnings: [],
  relations: [],
};

const titles = (ds: DocSummary[]) => ds.map((d) => d.title);

describe("familyOf", () => {
  const g = kinGraph(kinship);

  it("reads a Character's own father, mother and spouses", () => {
    const f = familyOf(g, "jacob");
    expect(f.father?.title).toBe("Isaac");
    expect(f.mother?.title).toBe("Rebekah");
    expect(titles(f.spouses)).toEqual(["Leah", "Rachel"]);
  });

  it("derives a parent's children, grouped under the mother each names", () => {
    const f = familyOf(g, "jacob");
    expect(
      f.children.map((c) => [c.other?.title ?? null, titles(c.children)]),
    ).toEqual([
      // In the order of the spouses, children by title.
      ["Leah", ["Dinah", "Judah", "Reuben"]],
      ["Rachel", ["Benjamin", "Joseph"]],
      // No mother named, last.
      [null, ["Lot"]],
    ]);
  });

  it("derives children for a father whose file names none", () => {
    const f = familyOf(g, "isaac");
    expect(f.children).toHaveLength(1);
    expect(f.children[0].other?.title).toBe("Rebekah");
    expect(titles(f.children[0].children)).toEqual(["Esau", "Jacob"]);
  });

  it("groups a mother's children under the father each names", () => {
    const f = familyOf(g, "rachel");
    expect(f.children.map((c) => [c.other?.title, titles(c.children)])).toEqual([
      ["Jacob", ["Benjamin", "Joseph"]],
    ]);
  });

  it("shows a spouse on both sides, even when only one names the other", () => {
    expect(titles(familyOf(g, "leah").spouses)).toEqual(["Jacob"]);
    expect(titles(familyOf(g, "hagar").spouses)).toEqual(["Abraham"]);
    expect(titles(familyOf(g, "rebekah").spouses)).toEqual(["Isaac"]);
    // Named on both sides: once, not twice.
    expect(titles(familyOf(g, "rachel").spouses)).toEqual(["Jacob"]);
    expect(titles(familyOf(g, "jacob").spouses)).toEqual(["Leah", "Rachel"]);
  });

  it("derives siblings with the parents they share, half-siblings included", () => {
    const isaacs = familyOf(g, "isaac").siblings;
    expect(isaacs.map((s) => [titles(s.parents), titles(s.siblings)])).toEqual([
      [["Abraham"], ["Ishmael"]],
    ]);
    const josephs = familyOf(g, "joseph").siblings;
    expect(josephs.map((s) => [titles(s.parents), titles(s.siblings)])).toEqual([
      // Both parents first, then the father's side.
      [["Jacob", "Rachel"], ["Benjamin"]],
      [["Jacob"], ["Dinah", "Judah", "Lot", "Reuben"]],
    ]);
    expect(titles(familyOf(g, "jacob").siblings[0].siblings)).toEqual(["Esau"]);
  });

  it("leaves what is not named empty", () => {
    const f = familyOf(g, "abraham");
    expect(f.father).toBeNull();
    expect(f.mother).toBeNull();
    expect(f.siblings).toEqual([]);
    expect(familyOf(g, "nobody")).toMatchObject({
      father: null,
      mother: null,
      spouses: [],
      children: [],
      siblings: [],
    });
  });

  it("gives each Character the warnings about their own Kinship", () => {
    const w: KinshipWarning = {
      kind: "two_values",
      character: lot,
      property: "father",
      targets: ["Abraham", "Haran"],
    };
    const g2 = kinGraph({ ...kinship, warnings: [w] });
    expect(familyOf(g2, "lot").warnings).toEqual([w]);
    expect(familyOf(g2, "jacob").warnings).toEqual([]);
  });
});

// Ancestors, the generations between unknown (ADR 0027): stored on the
// descendant, read the other way as Descendants, never a parent.
describe("Ancestors and Descendants", () => {
  const [aaron, elizabeth, zechariah, levi, david] = ["Aaron", "Elizabeth", "Zechariah", "Levi", "David"].map((t) =>
    doc(t.toLowerCase(), t),
  );
  const k: Kinship = {
    ...kinship,
    edges: [
      ...kinship.edges,
      // Before Elizabeth: Descendants are sorted by title.
      edge(zechariah, "ancestor", aaron),
      // In the order written: Levi before Aaron.
      edge(elizabeth, "ancestor", levi),
      edge(elizabeth, "ancestor", aaron),
      // David descends from Judah, Jacob's son.
      edge(david, "ancestor", judah),
    ],
  };
  const g = kinGraph(k);

  it("lists a Character's ancestors in the order written", () => {
    expect(titles(familyOf(g, "elizabeth").ancestors)).toEqual(["Levi", "Aaron"]);
    expect(titles(familyOf(g, "david").ancestors)).toEqual(["Judah"]);
  });

  it("derives an ancestor's descendants, by title, from those naming them", () => {
    expect(titles(familyOf(g, "aaron").descendants)).toEqual(["Elizabeth", "Zechariah"]);
    expect(titles(familyOf(g, "judah").descendants)).toEqual(["David"]);
  });

  it("never counts children or grandchildren as descendants", () => {
    // Jacob has children and grandchildren by parent ties; none names him an ancestor.
    expect(familyOf(g, "jacob").descendants).toEqual([]);
    expect(familyOf(g, "isaac").descendants).toEqual([]);
  });

  it("is empty for a Character with none", () => {
    const f = familyOf(g, "jacob");
    expect(f.ancestors).toEqual([]);
    expect(familyOf(g, "nobody")).toMatchObject({ ancestors: [], descendants: [] });
  });

  it("never reads an ancestor as a parent: no father, child or sibling from it", () => {
    const f = familyOf(g, "david");
    expect(f.father).toBeNull();
    expect(f.mother).toBeNull();
    expect(f.siblings).toEqual([]);
    expect(familyOf(g, "judah").children).toEqual([]);
    // Elizabeth and Zechariah share an ancestor, not a parent.
    expect(familyOf(g, "elizabeth").siblings).toEqual([]);
    expect(parentRoleOf(g, "aaron")).toBeNull();
  });

  it("puts Characters tied only by an ancestor link in the tree's graph, as no parent", () => {
    expect(g.docs.has("david")).toBe(true);
    expect(g.docs.has("aaron")).toBe(true);
    const before = kinGraph(kinship);
    expect(g.father).toEqual(before.father);
    expect(g.mother).toEqual(before.mother);
    expect(g.children).toEqual(before.children);
    expect(g.spouses).toEqual(before.spouses);
  });

  it("counts an ancestor or a descendant as kin, for the tree and the Hub's tree button", () => {
    expect(hasKin(k, "david")).toBe(true);
    expect(hasKin(k, "aaron")).toBe(true);
    expect(hasKin(k, "judah")).toBe(true);
    expect(hasKin(k, "nobody")).toBe(false);
  });
});

// Which ancestor links the Family tree draws (#352): judged on the whole graph.
describe("drawnAncestors", () => {
  const [jesus, joseph2, jacob2, matthan, aaron, levi, elizabeth, ruth, david] = [
    "Jesus",
    "Joseph2",
    "Jacob2",
    "Matthan",
    "Aaron",
    "Levi",
    "Elizabeth",
    "Ruth",
    "David",
  ].map((t) => doc(t.toLowerCase(), t));
  const drawn = (edges: ReturnType<typeof edge>[]) => {
    const d = drawnAncestors(kinGraph({ edges, warnings: [], relations: [] }));
    return Object.fromEntries([...d].map(([k, v]) => [k, [...v]]));
  };

  it("draws a link no other way up joins", () => {
    expect(drawn([edge(elizabeth, "ancestor", aaron), edge(elizabeth, "ancestor", levi)])).toEqual({
      elizabeth: ["aaron", "levi"],
    });
  });

  it("leaves out a link every parent between already fills in", () => {
    expect(
      drawn([
        edge(jesus, "father", joseph2),
        edge(joseph2, "father", jacob2),
        edge(jacob2, "father", matthan),
        edge(jesus, "ancestor", matthan),
      ]),
    ).toEqual({});
  });

  it("leaves out a link another ancestor link already joins: Jesus names David and Abraham, David names Abraham", () => {
    expect(
      drawn([edge(jesus, "ancestor", david), edge(jesus, "ancestor", abraham), edge(david, "ancestor", abraham)]),
    ).toEqual({ jesus: ["david"], david: ["abraham"] });
  });

  it("joins through parents and ancestor links together", () => {
    // Jesus's father Joseph descends from David, who descends from Abraham.
    expect(
      drawn([
        edge(jesus, "father", joseph2),
        edge(joseph2, "ancestor", david),
        edge(david, "ancestor", abraham),
        edge(jesus, "ancestor", abraham),
      ]),
    ).toEqual({ joseph2: ["david"], david: ["abraham"] });
  });

  it("leaves out a link that would make a Character their own ancestor, and keeps the parent ties", () => {
    // Ruth is David's grandmother here: David as Ruth's ancestor closes a circle.
    expect(
      drawn([edge(david, "father", jacob2), edge(jacob2, "mother", ruth), edge(ruth, "ancestor", david)]),
    ).toEqual({});
  });
});

// Add ancestor and Add descendant (#350): what each picker leaves out.
describe("Ancestor pickers", () => {
  const [aaron, elizabeth, zechariah, john, levi, david, ruth] = [
    "Aaron",
    "Elizabeth",
    "Zechariah",
    "John",
    "Levi",
    "David",
    "Ruth",
  ].map((t) => doc(t.toLowerCase(), t));
  const k: Kinship = {
    ...kinship,
    edges: [
      ...kinship.edges,
      edge(elizabeth, "ancestor", aaron),
      edge(aaron, "ancestor", levi),
      edge(john, "mother", elizabeth),
      edge(john, "father", zechariah),
      // David descends from Judah, Jacob's son, Isaac's grandson.
      edge(david, "ancestor", judah),
    ],
    warnings: [
      // Ruth's link to David was left out: it closed a circle.
      { kind: "cycle", character: ruth, path: [ruth, david, ruth], property: "ancestors" },
    ],
  };
  const g = kinGraph(k);

  it("Add ancestor leaves out the Character, their ancestors and descendants, parents and children", () => {
    const ex = ancestorPickerExclude(g, "elizabeth");
    for (const id of ["elizabeth", "aaron", "john"]) expect(ex.has(id)).toBe(true);
    expect(ex.has("zechariah")).toBe(false);
    expect(ex.has("david")).toBe(false);
    const j = ancestorPickerExclude(g, "jacob");
    // Father, mother and every child.
    for (const id of ["isaac", "rebekah", "reuben", "joseph", "lot"]) expect(j.has(id)).toBe(true);
    expect(j.has("abraham")).toBe(false);
  });

  it("Add ancestor leaves out anyone below the Character, who would make them their own ancestor", () => {
    // David descends from Judah, Jacob's son: David as Jacob's (or Isaac's) ancestor is a circle.
    expect(ancestorPickerExclude(g, "jacob").has("david")).toBe(true);
    expect(ancestorPickerExclude(g, "isaac").has("david")).toBe(true);
    expect(ancestorPickerExclude(g, "abraham").has("judah")).toBe(true);
    // Levi, above Aaron, may not name Elizabeth.
    expect(ancestorPickerExclude(g, "levi").has("elizabeth")).toBe(true);
    // A link already written but left out of the family still counts as linked.
    expect(ancestorPickerExclude(g, "ruth").has("david")).toBe(true);
  });

  it("Add descendant leaves out the Character, their descendants and ancestors, parents and children", () => {
    const ex = descendantPickerExclude(g, "aaron");
    for (const id of ["aaron", "elizabeth", "levi"]) expect(ex.has(id)).toBe(true);
    expect(ex.has("zechariah")).toBe(false);
    const j = descendantPickerExclude(g, "jacob");
    for (const id of ["isaac", "rebekah", "reuben", "joseph"]) expect(j.has(id)).toBe(true);
    expect(j.has("david")).toBe(false);
    // Linked this way, though the link was left out.
    expect(descendantPickerExclude(g, "david").has("ruth")).toBe(true);
  });

  it("Add descendant leaves out anyone above the Character, who would make them their own ancestor", () => {
    // Abraham is above Judah through parents, Levi above Elizabeth through ancestors.
    expect(descendantPickerExclude(g, "judah").has("abraham")).toBe(true);
    expect(descendantPickerExclude(g, "david").has("isaac")).toBe(true);
    expect(descendantPickerExclude(g, "john").has("levi")).toBe(true);
    expect(descendantPickerExclude(g, "john").has("zechariah")).toBe(true);
    expect(descendantPickerExclude(g, "levi").has("john")).toBe(false);
  });
});

describe("Ancestors as written", () => {
  const link = (text: string, d: DocSummary | null) => ({ text, doc: d && { id: d.id, title: d.title } });
  const aaron = doc("aaron", "Aaron");
  const levi = doc("levi", "Levi");
  const fm = (lines: string) => `---\ntype: character\n${lines}---\n`;

  it("adds an ancestor at the end, keeping every other entry as written", () => {
    const cur = [link("[[Levi|the priest]]", levi), link("[[Moab]]", null), link("[[Bethel]]", doc("bethel", "Bethel"))];
    expect(withAncestor(cur, "[[Aaron]]", "aaron")).toEqual([
      "[[Levi|the priest]]",
      "[[Moab]]",
      "[[Bethel]]",
      "[[Aaron]]",
    ]);
    expect(withAncestor([], "[[Aaron]]", "aaron")).toEqual(["[[Aaron]]"]);
    // Already named: nothing to write.
    expect(withAncestor([link("[[aaron|Aaron]]", aaron)], "[[Aaron]]", "aaron")).toBeNull();
  });

  it("removes only the entries naming that Character, and the Property with the last", () => {
    const cur = [link("[[Levi]]", levi), link("[[Moab]]", null), link("[[Aaron]]", aaron)];
    expect(withoutAncestor(cur, "aaron")).toEqual(["[[Levi]]", "[[Moab]]"]);
    expect(withoutAncestor([link("[[Aaron]]", aaron)], "aaron")).toBeNull();
  });

  it("reads a value it can write back without loss: links, one or a list", () => {
    expect(writableLinks(undefined)).toEqual([]);
    expect(writableLinks(null)).toEqual([]);
    expect(writableLinks("[[Aaron]]")).toEqual(["[[Aaron]]"]);
    expect(writableLinks(["[[Levi]]", "[[Aaron|the priest]]", 'Say "hi"'])).toEqual([
      "[[Levi]]",
      "[[Aaron|the priest]]",
      'Say "hi"',
    ]);
  });

  it("reads ancestors from the file's text, refusing what the parsed front matter shows is not a link", () => {
    expect(writableAncestors(fm('ancestors: ["[[Levi]]", "[[Aaron]]"]\n'), ["[[Levi]]", "[[Aaron]]"])).toEqual([
      "[[Levi]]",
      "[[Aaron]]",
    ]);
    // The text holds what is not saved yet: it wins.
    expect(writableAncestors(fm('ancestors: "[[Aaron]]"\n'), undefined)).toEqual(["[[Aaron]]"]);
    expect(writableAncestors(fm(""), undefined)).toEqual([]);
    // A form the text reader does not take: the parsed value.
    expect(writableAncestors(fm("ancestors: &a\n  - x\n"), ["[[Levi]]"])).toEqual(["[[Levi]]"]);
    // A map entry the text reader takes for text: refused.
    expect(
      writableAncestors(fm('ancestors:\n  - "[[Moses]]"\n  - line: "[[Abraham]]"\n'), [
        "[[Moses]]",
        { line: "[[Abraham]]" },
      ]),
    ).toBeNull();
  });

  it("refuses a hand-written list whose lines it would leave behind", () => {
    const two = ["[[Moses]]", "[[Levi]]"];
    // A blank line or a comment inside a block list ends it for the text reader.
    expect(writableAncestors(fm('ancestors:\n  - "[[Moses]]"\n\n  - "[[Levi]]"\n'), two)).toBeNull();
    expect(writableAncestors(fm('ancestors:\n  - "[[Moses]]"\n# Exodus 6\n  - "[[Levi]]"\n'), two)).toBeNull();
    expect(writableAncestors(fm('ancestors:\n- "[[Moses]]"\n\n- "[[Levi]]"\n'), two)).toBeNull();
    // A flow list closed at the start of a line: its bracket would stay.
    expect(writableAncestors(fm('ancestors: [\n  "[[Moses]]",\n  "[[Levi]]"\n]\n'), two)).toBeNull();
    // A quoted key is not found, so a second one would be added.
    expect(writableAncestors(fm('"ancestors": ["[[Moses]]", "[[Levi]]"]\n'), two)).toBeNull();
    // A blank line or a comment before the next Property is no part of the list.
    expect(writableAncestors(fm('ancestors:\n  - "[[Moses]]"\n  - "[[Levi]]"\n\n# more\nborn: 1 BCE\n'), two)).toEqual(two);
  });

  it("reads an escaped name from the parse, not letter by letter", () => {
    expect(writableAncestors(fm('ancestors: ["[[\\u00c9lie]]"]\n'), ["[[Élie]]"])).toEqual(["[[Élie]]"]);
  });

  it("names the entry a warning leaves out of Ancestors, so it can be removed", () => {
    const eli = doc("elizabeth", "Elizabeth");
    const bethel = { ...doc("bethel", "Bethel"), type: "place" as const };
    expect(
      removableAncestor({ kind: "not_a_character", character: eli, property: "ancestors", target: bethel }, "elizabeth"),
    ).toEqual(bethel);
    expect(
      removableAncestor({ kind: "cycle", character: eli, path: [eli, aaron, eli], property: "ancestors" }, "elizabeth"),
    ).toEqual(aaron);
    // Herself.
    expect(removableAncestor({ kind: "cycle", character: eli, path: [eli, eli], property: "ancestors" }, "elizabeth")).toEqual(eli);
    // Not about her own ancestors: father, a parent-only circle, another Character's warning.
    expect(
      removableAncestor({ kind: "not_a_character", character: eli, property: "father", target: bethel }, "elizabeth"),
    ).toBeNull();
    expect(removableAncestor({ kind: "cycle", character: eli, path: [eli, levi, eli] }, "elizabeth")).toBeNull();
    expect(
      removableAncestor({ kind: "cycle", character: levi, path: [levi, eli, levi], property: "ancestors" }, "elizabeth"),
    ).toBeNull();
  });

  it("refuses a value it cannot write back safely", () => {
    // A map, a nested list, a number or yes/no would change or be lost.
    expect(writableLinks({ name: "[[Aaron]]" })).toBeNull();
    expect(writableLinks(["[[Levi]]", ["[[Aaron]]"]])).toBeNull();
    expect(writableLinks(["[[Levi]]", { a: 1 }])).toBeNull();
    expect(writableLinks(["[[Levi]]", 7])).toBeNull();
    expect(writableLinks(true)).toBeNull();
    // Text that does not read back as written.
    expect(writableLinks(["[[Levi]]", "line\nbreak"])).toBeNull();
  });
});

// Editing Kinship from the Family section (#152).
describe("Add child", () => {
  const g = kinGraph(kinship);

  it("asks a Character who is nobody's parent yet", () => {
    expect(parentRoleOf(g, "joseph")).toBeNull();
    expect(parentRoleOf(g, "nobody")).toBeNull();
  });

  it("defaults to the role the Character already plays", () => {
    expect(parentRoleOf(g, "isaac")).toBe("father");
    expect(parentRoleOf(g, "rebekah")).toBe("mother");
  });

  it("asks every time a Character who is both someone's father and someone's mother", () => {
    const both = kinGraph({
      edges: [edge(esau, "father", isaac), edge(dinah, "mother", isaac)],
      warnings: [],
      relations: [],
    });
    expect(parentRoleOf(both, "isaac")).toBeNull();
  });

  const link = (text: string, d: DocSummary | null) => ({ text, doc: d && { id: d.id, title: d.title } });

  it("writes a child's parent only when unset", () => {
    expect(checkAddChild([], "isaac")).toEqual({ kind: "write" });
    expect(checkAddChild([link("[[Isaac]]", isaac)], "isaac")).toEqual({ kind: "already" });
  });

  it("refuses a child who already has another parent, naming them", () => {
    expect(checkAddChild([link("[[Abraham]]", abraham)], "isaac")).toEqual({ kind: "refused", existing: "Abraham" });
    // A link to no Character is still a parent written: named as written.
    expect(checkAddChild([link("[[Terah|the father]]", null)], "isaac")).toEqual({
      kind: "refused",
      existing: "Terah",
    });
    // Two written, one of them this parent: the other is named.
    expect(checkAddChild([link("[[Isaac]]", isaac), link("[[Abraham]]", abraham)], "isaac")).toEqual({
      kind: "refused",
      existing: "Abraham",
    });
  });

  it("reads a Kinship Property as written, one value or a list", () => {
    expect(writtenLinks("[[Isaac]]")).toEqual(["[[Isaac]]"]);
    expect(writtenLinks(["[[Leah]]", " [[Rachel]] ", ""])).toEqual(["[[Leah]]", "[[Rachel]]"]);
    expect(writtenLinks(null)).toEqual([]);
    expect(writtenLinks(undefined)).toEqual([]);
  });
});

describe("Spouses", () => {
  const link = (text: string, d: DocSummary | null) => ({ text, doc: d && { id: d.id, title: d.title } });

  it("adds a spouse at the end, keeping the others as written", () => {
    expect(withSpouse([link("[[leah|Leah]]", leah)], "[[Rachel]]", "rachel")).toEqual(["[[leah|Leah]]", "[[Rachel]]"]);
    expect(withSpouse([], "[[Leah]]", "leah")).toEqual(["[[Leah]]"]);
    // Already named: nothing to write.
    expect(withSpouse([link("[[Leah]]", leah)], "[[Leah]]", "leah")).toBeNull();
  });

  it("removes only the entries naming that spouse, and the Property with the last", () => {
    expect(withoutSpouse([link("[[Leah]]", leah), link("[[Rachel]]", rachel)], "leah")).toEqual(["[[Rachel]]"]);
    expect(withoutSpouse([link("[[Leah]]", leah)], "leah")).toBeNull();
  });
});

describe("relationsOf", () => {
  const [elijah, elisha, gehazi] = ["Elijah", "Elisha", "Gehazi"].map((t) => doc(t.toLowerCase(), t));
  const k: Kinship = {
    edges: [],
    warnings: [],
    relations: [
      { character: elisha, property: "mentor", other: elijah },
      { character: gehazi, property: "master", other: elisha },
      { character: elisha, property: "servants", other: gehazi },
    ],
  };
  const rows = (id: string) =>
    relationsOf(k, id).map((r) => [r.property, r.inverse, r.other.title]);

  it("lists the Relations a Character names, then those naming them", () => {
    expect(rows("elisha")).toEqual([
      ["mentor", false, "Elijah"],
      ["servants", false, "Gehazi"],
      ["master", true, "Gehazi"],
    ]);
  });

  it("shows a Relation on the other end as its inverse", () => {
    expect(rows("elijah")).toEqual([["mentor", true, "Elisha"]]);
  });

  it("is empty for a Character with none", () => {
    expect(relationsOf(k, "abraham")).toEqual([]);
  });
});

describe("hasKin", () => {
  it("holds for a Character naming kin, and for one only named", () => {
    expect(hasKin(kinship, "lot")).toBe(true);
    // Sarah names no one; Abraham and Isaac name her.
    expect(hasKin(kinship, "sarah")).toBe(true);
  });

  it("fails for a Character in no tie", () => {
    expect(hasKin(kinship, "paul")).toBe(false);
    expect(hasKin({ edges: [], warnings: [], relations: [] }, "jacob")).toBe(false);
  });
});
