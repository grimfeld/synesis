// One live document per id (spec #35, issue #50), Vitest: `npm run test:unit`.
// The engine is a fake that keeps one file per id, like the vault does.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLiveDocuments, type LiveEngine } from "../liveDocument";
import type { DocumentPayload } from "../api";
import { FakeEngine, run } from "./fakeWindows";
import { rng } from "./randomText";
import { apply, diff, transform } from "../textOp";
import { EditorSelection, EditorState } from "@codemirror/state";
import { textChanges } from "@/editor/textChange";

/**
 * A stand-in for the engine's merged save (`Vault::write_from`, tested in
 * Rust): `mine` and the file, both made from `base`, the save's change first.
 */
function mergeFrom(base: string, file: string, mine: string): string {
  const a = diff(base, mine);
  const b = diff(base, file);
  if (!a) return file;
  if (!b) return mine;
  return apply(transform(a, b)[1], mine);
}

function fakeEngine(files: Record<string, string>) {
  const saves: { id: string; text: string }[] = [];
  /** The base each save was made from. */
  const bases: (string | undefined)[] = [];
  const payload = (id: string, mtime = 1): DocumentPayload =>
    ({
      summary: { id, title: id, mtime },
      text: files[id],
      frontmatter: {},
      body_offset: 0,
      links: [],
      tags: [],
      references: [],
    }) as unknown as DocumentPayload;
  const engine: LiveEngine = {
    getDocument: async (id) => payload(id),
    saveDocument: async (id, text, base) => {
      saves.push({ id, text });
      bases.push(base);
      const file = files[id];
      files[id] = base !== undefined && file !== base ? mergeFrom(base, file, text) : text;
      return payload(id, saves.length + 1);
    },
  };
  return { engine, saves, bases, files };
}

/** Let the engine's promises settle, without moving the clock. */
const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

async function opened(text: string) {
  const f = fakeEngine({ a: text });
  const docs = createLiveDocuments(f.engine);
  const left = docs.open("a");
  const right = docs.open("a");
  await left.load();
  return { ...f, docs, left, right };
}

describe("one live document per id", () => {
  it("gives every opener of an id the same document", async () => {
    const { left, right, docs } = await opened("hello");
    expect(right).toBe(left);
    expect(docs.open("b")).not.toBe(left);
  });

  it("hands an editor's typing to the other editors at once, not back to itself", async () => {
    const { left } = await opened("---\ntype: note\n---\nhello");
    const heardA: string[] = [];
    const heardB: string[] = [];
    const a = left.join((t) => heardA.push(t));
    left.join((t) => heardB.push(t));
    heardA.length = heardB.length = 0;
    a.write("hello world");
    expect(heardB).toEqual(["hello world"]);
    expect(heardA).toEqual([]);
    expect(left.snapshot().body).toBe("hello world");
  });

  it("tells an editor that joins late the text as it stands", async () => {
    const { left } = await opened("hello");
    left.join(() => {}).write("hello there");
    const heard: string[] = [];
    left.join((t) => heard.push(t));
    expect(heard).toEqual(["hello there"]);
  });

  it("saves the edits of both editors once, with the frontmatter kept", async () => {
    const { left, saves } = await opened("---\ntype: note\n---\nhello");
    const a = left.join(() => {});
    const b = left.join(() => {});
    a.write("hello world");
    b.write("hello world, again");
    await vi.advanceTimersByTimeAsync(1000);
    expect(saves).toEqual([{ id: "a", text: "---\ntype: note\n---\nhello world, again" }]);
    expect(left.snapshot().status).toBe("saved");
  });

  it("keeps an edit made while a save is on its way, and saves it after", async () => {
    const { left, saves } = await opened("one");
    const a = left.join(() => {});
    const b = left.join(() => {});
    a.write("one two");
    await vi.advanceTimersByTimeAsync(700);
    // The first save is in flight; the other editor types.
    b.write("one two three");
    await vi.advanceTimersByTimeAsync(1000);
    expect(saves.map((s) => s.text)).toEqual(["one two", "one two three"]);
    expect(left.snapshot().body).toBe("one two three");
  });

  it("does not reload over unsaved typing when a second opener loads", async () => {
    const { left, right } = await opened("hello");
    left.join(() => {}).write("hello world");
    await right.load({ once: true });
    expect(right.snapshot().body).toBe("hello world");
  });

  it("bumps the revision for a wholesale replacement, which every editor follows", async () => {
    const { left, saves } = await opened("hello");
    const r = left.snapshot().revision;
    left.replaceText("---\ntype: note\n---\nrestored");
    expect(left.snapshot().revision).toBe(r + 1);
    expect(left.snapshot().body).toBe("restored");
    await settle();
    expect(saves.at(-1)?.text).toBe("---\ntype: note\n---\nrestored");
  });

  it("flushes pending typing when the last opener closes, not before", async () => {
    const { left, right, saves, docs } = await opened("hello");
    left.join(() => {}).write("hello world");
    left.release();
    await vi.advanceTimersByTimeAsync(0);
    expect(saves).toEqual([]);
    right.release();
    await vi.advanceTimersByTimeAsync(0);
    expect(saves).toEqual([{ id: "a", text: "hello world" }]);
    // Opened again, it is a fresh document read from the file.
    expect(docs.open("a")).not.toBe(left);
  });

  it("is not let go by a release and retain in the same turn (a Strict Mode remount)", async () => {
    const { left, right, saves, docs } = await opened("hello");
    right.release();
    left.write("hello world");
    left.release();
    left.retain();
    await vi.advanceTimersByTimeAsync(0);
    expect(docs.peek("a")).toBe(left);
    expect(saves).toEqual([]);
  });

  it("finds an open document without opening one", async () => {
    const { docs, left, right } = await opened("hello");
    expect(docs.peek("a")).toBe(left);
    expect(docs.peek("b")).toBeUndefined();
    left.release();
    right.release();
    await vi.advanceTimersByTimeAsync(0);
    expect(docs.peek("a")).toBeUndefined();
  });

  it("registers nothing for a document only looked up for a render", () => {
    const f = fakeEngine({ a: "x" });
    const held: string[] = [];
    const docs = createLiveDocuments(f.engine, {
      onOpen: (d) => {
        held.push(d.id);
        return () => {};
      },
    });
    docs.get("a");
    expect(held).toEqual([]);
    docs.get("a").retain();
    expect(held).toEqual(["a"]);
  });

  it("notifies subscribers on every change", async () => {
    const { left } = await opened("hello");
    const seen: string[] = [];
    left.subscribe(() => seen.push(left.snapshot().body));
    left.join(() => {}).write("hello!");
    expect(seen.at(-1)).toBe("hello!");
  });
});

/** Two Windows on one vault: each its own live documents, one engine between them. */
async function twoWindows(text: string) {
  const f = fakeEngine({ a: text });
  const windows = new FakeEngine();
  const engine: LiveEngine = {
    getDocument: f.engine.getDocument,
    // The Tauri command saves from the sessions' base and tells them what
    // it wrote (`save_document`).
    saveDocument: async (id, t, base) => {
      const from = windows.diskText(id) ?? base;
      const before = f.files[id];
      const d = await f.engine.saveDocument(id, t, from);
      if (from !== undefined && before !== from && before !== t)
        windows.outside(id, from, before, d.text);
      else windows.saved(id, d.text);
      return d;
    },
  };
  const main = createLiveDocuments(engine, { sync: windows.transport("main") });
  const other = createLiveDocuments(engine, { sync: windows.transport("doc-1") });
  windows.pokes.set("main", (id) => main.peek(id)?.poke());
  windows.pokes.set("doc-1", (id) => other.peek(id)?.poke());
  const a = main.open("a");
  const b = other.open("a");
  const loaded = Promise.all([a.load({ once: true }), b.load({ once: true })]);
  await run(windows);
  await loaded;
  return { ...f, windows, main, other, a, b };
}

describe("a document held by two Windows (#51)", () => {
  it("keeps every keystroke typed in both at the same instant", async () => {
    const r = rng(7);
    const { windows, a, b } = await twoWindows("---\ntype: note\n---\n");
    const ea = a.join(() => {});
    const eb = b.join(() => {});
    const typed: string[] = [];
    for (let i = 0; i < 50; i++) {
      const [d, e] = r() < 0.5 ? [a, ea] : [b, eb];
      const ch = String.fromCharCode(0x4e00 + i);
      typed.push(ch);
      const body = d.snapshot().body;
      const at = Math.floor(r() * (body.length + 1));
      e.write(body.slice(0, at) + ch + body.slice(at));
      if (r() < 0.5) {
        await settle();
        windows.step(r);
      }
    }
    await run(windows, r);
    expect(a.snapshot().body).toBe(b.snapshot().body);
    expect([...a.snapshot().body].sort()).toEqual(typed.sort());
    expect(a.snapshot().fm).toBe("---\ntype: note\n---\n");
  });

  it("hands the other Window a frontmatter edit", async () => {
    const { windows, a, b } = await twoWindows("---\ntype: note\n---\nbody");
    a.editFm("---\ntype: study\n---\n");
    await run(windows);
    expect(b.snapshot().fm).toBe("---\ntype: study\n---\n");
    expect(b.snapshot().body).toBe("body");
  });

  it("hands each editor the other Window's typing as it comes", async () => {
    const { windows, a, b } = await twoWindows("hello");
    const heard: string[] = [];
    b.join((t) => heard.push(t));
    a.join(() => {}).write("hello world");
    await run(windows);
    expect(heard.at(-1)).toBe("hello world");
  });

  it("saves the merged text whichever Window saves last", async () => {
    const { windows, a, b, files } = await twoWindows("one");
    a.join(() => {}).write("one two");
    b.join(() => {}).write("zero one");
    await run(windows);
    await vi.advanceTimersByTimeAsync(1000);
    await run(windows);
    await vi.advanceTimersByTimeAsync(1000);
    expect(a.snapshot().body).toBe("zero one two");
    expect(files.a).toBe("zero one two");
  });

  it("sends and saves a closing Window's last typing first", async () => {
    const { windows, a, b, files } = await twoWindows("one");
    a.join(() => {}).write("one two");
    // The Window closes before the debounce or the engine answered.
    const flushed = a.flush();
    await run(windows);
    await flushed;
    expect(files.a).toBe("one two");
    expect(b.snapshot().body).toBe("one two");
  });

  it("takes the other Window's save as nothing new", async () => {
    const { windows, a, b, files, saves } = await twoWindows("one");
    a.join(() => {}).write("one two");
    await run(windows);
    const flushed = a.flush();
    await run(windows);
    await flushed;
    b.noticeChange([{ id: "a", mtime: 99 }]);
    await run(windows);
    await vi.advanceTimersByTimeAsync(2000);
    expect(files.a).toBe("one two");
    // Whichever Window saved, it wrote the text they share.
    expect(saves.map((s) => s.text)).toEqual(saves.map(() => "one two"));
    expect(b.snapshot().body).toBe("one two");
  });

  it("takes an edit made outside the app in both", async () => {
    const { windows, a, b, files, saves } = await twoWindows("one");
    files.a = "from Obsidian";
    a.noticeChange([{ id: "a", mtime: 99 }]);
    b.noticeChange([{ id: "a", mtime: 99 }]);
    await run(windows);
    expect(a.snapshot().body).toBe("from Obsidian");
    expect(b.snapshot().body).toBe("from Obsidian");
    await vi.advanceTimersByTimeAsync(2000);
    // Nothing typed, nothing to merge: no save.
    expect(saves).toEqual([]);
  });
});

describe("an edit that lands while two Windows type (#316)", () => {
  it("survives in both, with what each typed", async () => {
    const { windows, a, b, files } = await twoWindows("one\n\ntwo\n");
    a.join(() => {}).write("one, in main\n\ntwo\n");
    await run(windows);
    b.join(() => {}).write("one, in main\n\ntwo, in the other\n");
    files.a = "zero\none\n\ntwo\n";
    a.noticeChange([{ id: "a", mtime: 99 }]);
    b.noticeChange([{ id: "a", mtime: 99 }]);
    for (let i = 0; i < 4; i++) {
      await run(windows);
      await vi.advanceTimersByTimeAsync(1000);
    }
    const all = "zero\none, in main\n\ntwo, in the other\n";
    expect(a.snapshot().body).toBe(all);
    expect(b.snapshot().body).toBe(all);
    expect(files.a).toBe(all);
  });
});

describe("what a Pane sees of one document", () => {
  it("resyncs every editor when the file is read again", async () => {
    const { left, files } = await opened("one");
    const before = left.snapshot().revision;
    files.a = "two";
    await left.load();
    expect(left.snapshot().revision).toBe(before + 1);
    expect(left.snapshot().body).toBe("two");
  });

  it("does not hand the editors their body again for a frontmatter edit", async () => {
    const { left } = await opened("---\ntype: note\n---\nbody");
    const heard: string[] = [];
    left.join((b) => heard.push(b));
    left.editFm("---\ntype: study\n---\n");
    expect(heard).toEqual(["body"]);
  });

  it("throws away typing a reload replaced, rather than saving it", async () => {
    const { left, saves } = await opened("one");
    left.write("one two");
    await left.load();
    await vi.advanceTimersByTimeAsync(2000);
    expect(saves).toEqual([]);
    expect(left.snapshot().body).toBe("one");
  });

  it("saves nothing when the last Pane closes without typing", async () => {
    const { left, right, saves } = await opened("one");
    left.release();
    right.release();
    await vi.advanceTimersByTimeAsync(2000);
    expect(saves).toEqual([]);
  });

  it("is held again, and found, after its last Pane let go of it", async () => {
    const { left, right, docs } = await opened("one");
    left.release();
    right.release();
    await vi.advanceTimersByTimeAsync(0);
    expect(docs.peek("a")).toBeUndefined();
    left.retain();
    expect(docs.peek("a")).toBe(left);
  });

  it("saves at once with no debounce", async () => {
    const f = fakeEngine({ a: "one" });
    const d = createLiveDocuments(f.engine, { delay: 0 }).open("a");
    await d.load();
    d.write("one two");
    await vi.advanceTimersByTimeAsync(0);
    expect(f.saves.map((s) => s.text)).toEqual(["one two"]);
  });
});

describe("saving", () => {
  it("is announced to every listener, with the id", async () => {
    const f = fakeEngine({ a: "x" });
    const docs = createLiveDocuments(f.engine);
    const heard: string[] = [];
    docs.onSaved((id) => heard.push(id));
    const d = docs.open("a");
    await d.load();
    d.write("xy");
    await vi.advanceTimersByTimeAsync(1000);
    expect(heard).toEqual(["a"]);
  });

  it("waits for a save already on its way before saving what came after", async () => {
    const { left, saves } = await opened("one");
    left.write("one two");
    await vi.advanceTimersByTimeAsync(700); // a save is in flight
    left.write("one two three");
    await left.flush();
    expect(saves.at(-1)?.text).toBe("one two three");
  });

  it("shows a failed save and tries again after the debounce", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { left, saves, engine } = await opened("one");
    const save = engine.saveDocument;
    engine.saveDocument = () => Promise.reject(new Error("disk full"));
    left.write("one two");
    await vi.advanceTimersByTimeAsync(700);
    expect(left.snapshot().status).toBe("error");
    expect(saves).toEqual([]);
    engine.saveDocument = save;
    await vi.advanceTimersByTimeAsync(700);
    expect(left.snapshot().status).toBe("saved");
    expect(saves.map((s) => s.text)).toEqual(["one two"]);
  });

  it("saves typing made during a save once the debounce runs out again", async () => {
    const { left, saves, engine } = await opened("one");
    let land!: () => void;
    const save = engine.saveDocument;
    engine.saveDocument = (id, text) => new Promise((r) => (land = () => r(save(id, text))));
    left.write("one two");
    await vi.advanceTimersByTimeAsync(700); // a save is in flight
    left.editFm("---\ntype: note\n---\n"); // saves now: joins the one in flight
    left.write("one two three");
    engine.saveDocument = save;
    land();
    await vi.advanceTimersByTimeAsync(700);
    expect(saves.map((s) => s.text)).toEqual(["one two", "---\ntype: note\n---\none two three"]);
    expect(left.snapshot().status).toBe("saved");
  });

  it("takes the frontmatter the engine wrote on save, unless there is typing since", async () => {
    const { left, engine, files } = await opened("---\ntype: note\n---\nbody");
    const save = engine.saveDocument;
    engine.saveDocument = async (id, text) => {
      const d = await save(id, text);
      files[id] = text.replace("type: note", "type: note\ncreated: today");
      return { ...d, text: files[id] };
    };
    left.write("body!");
    await left.flush();
    expect(left.snapshot().fm).toBe("---\ntype: note\ncreated: today\n---\n");
    expect(left.snapshot().body).toBe("body!");
  });

  it("has nothing to save when nothing was typed", async () => {
    const { left, saves } = await opened("one");
    await left.flush();
    await vi.advanceTimersByTimeAsync(2000);
    expect(saves).toEqual([]);
    expect(left.snapshot().status).toBe("idle");
  });

  it("normalises line breaks in a restored Version like a read does", async () => {
    const { left } = await opened("hello");
    left.replaceText("---\r\ntype: note\r\n---\r\nline one\r\nline two");
    expect(left.snapshot().body).toBe("line one\nline two");
  });
});

describe("a file written with CRLF (issue #61)", () => {
  const crlf = "---\r\ntype: note\r\n---\r\nline one\r\nline two";

  it("is not saved again when the editor echoes the body it was given", async () => {
    const { left, saves } = await opened(crlf);
    const m = left.join(() => {});
    m.write("line one\nline two");
    await left.load(); // a Reload
    m.write(left.snapshot().body);
    await vi.advanceTimersByTimeAsync(2000);
    expect(saves).toEqual([]);
  });

  it("keeps its CRLF line breaks when typed in", async () => {
    const { left, saves } = await opened(crlf);
    left.join(() => {}).write("line one\nline two\nline three");
    await left.flush();
    expect(saves.map((s) => s.text)).toEqual([
      "---\r\ntype: note\r\n---\r\nline one\r\nline two\r\nline three",
    ]);
    // Its own save, heard back from the watcher, is no change.
    left.noticeChange([{ id: "a", mtime: 99 }]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(saves.length).toBe(1);
    expect(left.snapshot().body).toBe("line one\nline two\nline three");
  });

  it("leaves a file written with LF as LF", async () => {
    const { left, saves } = await opened("---\ntype: note\n---\none");
    left.join(() => {}).write("one\ntwo");
    await left.flush();
    expect(saves.map((s) => s.text)).toEqual(["---\ntype: note\n---\none\ntwo"]);
  });
});

describe("a Vault change", () => {
  it("saves what is pending, then writes nothing more", async () => {
    const { left, saves, docs } = await opened("hello");
    left.write("hello world");
    await docs.suspend();
    expect(saves.map((s) => s.text)).toEqual(["hello world"]);
    // A late keystroke or the unmount's release lands nowhere.
    left.write("into the new vault");
    left.release();
    left.release();
    await vi.advanceTimersByTimeAsync(2000);
    expect(saves.length).toBe(1);
    expect(docs.peek("a")).toBeUndefined();
  });
});

describe("a change on disk", () => {
  it("reloads when nothing is pending", async () => {
    const { left, files } = await opened("hello");
    files.a = "from elsewhere";
    left.noticeChange([{ id: "a", mtime: 99 }]);
    await settle();
    expect(left.snapshot().body).toBe("from elsewhere");
  });

  it("saves from the text it last read, so the engine can merge", async () => {
    const { left, bases } = await opened("one");
    left.write("one two");
    await left.flush();
    left.write("one two three");
    await left.flush();
    expect(bases).toEqual(["one", "one two"]);
  });

  it("keeps an edit that lands while typing, and the typing (#316)", async () => {
    const { left, files } = await opened("first\n\nsecond\n");
    const heard: string[] = [];
    const e = left.join((b) => heard.push(b));
    e.write("first\n\nsecond, typed\n");
    // An arriving edit is merged into the file before the debounce runs out.
    files.a = "first, from the phone\n\nsecond\n";
    left.noticeChange([{ id: "a", mtime: 99 }]);
    await settle();
    // Saved at once and merged: the editor shows both, and so does the file.
    const both = "first, from the phone\n\nsecond, typed\n";
    expect(files.a).toBe(both);
    expect(left.snapshot().body).toBe(both);
    expect(heard.at(-1)).toBe(both);
    expect(left.snapshot().status).toBe("saved");
    // Nothing left to save.
    await vi.advanceTimersByTimeAsync(2000);
    expect(files.a).toBe(both);
  });

  it("keeps typing made while a merged save was on its way", async () => {
    const { left, engine, files } = await opened("one\n");
    const save = engine.saveDocument;
    let typeDuringSave = () => {};
    engine.saveDocument = async (id, text, base) => {
      typeDuringSave();
      return save(id, text, base);
    };
    const e = left.join(() => {});
    e.write("one\ntwo\n");
    files.a = "zero\none\n";
    typeDuringSave = () => {
      typeDuringSave = () => {};
      e.write("one\ntwo\nthree\n");
    };
    await left.flush();
    await vi.advanceTimersByTimeAsync(2000);
    expect(left.snapshot().body).toBe("zero\none\ntwo\nthree\n");
    expect(files.a).toBe("zero\none\ntwo\nthree\n");
  });

  it("keeps typing on its line and the caret in place when the merge changed lines above and below", async () => {
    const { left, engine, files } = await opened("one\ntwo\nthree\nfour\nfive\n");
    // An editor as the Editor applies arriving bodies: as changes, so its caret is mapped through them.
    let view = EditorState.create({ doc: "" });
    const e = left.join((body) => {
      const cs = textChanges(view.doc.toString(), body);
      if (cs.length) view = view.update({ changes: cs }).state;
    });
    const type = (at: number, s: string) => {
      view = view.update({ changes: { from: at, insert: s }, selection: EditorSelection.cursor(at + s.length) }).state;
      e.write(view.doc.toString());
    };
    const save = engine.saveDocument;
    let duringSave = () => {};
    engine.saveDocument = async (id, text, base) => {
      duringSave();
      duringSave = () => {};
      return save(id, text, base);
    };
    type(3, "!");
    // While the save is on its way the file gains edits on lines 2 and 5, and line 3 is typed on.
    duringSave = () => {
      files.a = "one\nTWO\nthree\nfour\nFIVE\n";
      type("one!\ntwo\nthree".length, " typed");
    };
    await left.flush();
    const both = "one!\nTWO\nthree typed\nfour\nFIVE\n";
    expect(left.snapshot().body).toBe(both);
    expect(view.doc.toString()).toBe(both);
    expect(view.selection.main.head).toBe("one!\nTWO\nthree typed".length);
    await vi.advanceTimersByTimeAsync(2000);
    expect(files.a).toBe(both);
  });

  it("merges an edit noticed while a save is on its way", async () => {
    const { left, engine, files, saves } = await opened("one\n");
    const save = engine.saveDocument;
    let release = () => {};
    engine.saveDocument = (id, text, base) =>
      new Promise((done) => {
        release = () => done(save(id, text, base));
      });
    left.join(() => {}).write("one\ntwo\n");
    await vi.advanceTimersByTimeAsync(700);
    // The save waits for the Vault; an arriving edit lands, and the watcher says so.
    files.a = "zero\none\n";
    left.noticeChange([{ id: "a", mtime: 99 }]);
    await settle();
    release();
    await settle();
    release();
    await vi.advanceTimersByTimeAsync(2000);
    expect(left.snapshot().body).toBe("zero\none\ntwo\n");
    expect(files.a).toBe("zero\none\ntwo\n");
    expect(saves.length).toBeLessThanOrEqual(2);
  });
});
