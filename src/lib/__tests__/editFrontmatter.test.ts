// Writing a tie into a page's front matter (spec #362): typing in that page's
// Pane, not yet saved, is kept; a page no Pane holds is read and written
// through the engine.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentPayload } from "../api";
import { TAKEN, editFrontmatter } from "../editFrontmatter";
import { setField } from "../frontmatter";
import { createLiveDocuments, type LiveEngine } from "../liveDocument";

function fakeEngine(files: Record<string, string>, failSaves = false) {
  const saves: { id: string; text: string }[] = [];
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
    saveDocument: async (id, text) => {
      if (failSaves) throw new Error("disk full");
      saves.push({ id, text });
      files[id] = text;
      return payload(id, saves.length + 1);
    },
  };
  return { engine, saves, files };
}

const addPlace = (fm: string) => setField(fm, "place", "[[Jerusalem]]");
const EVENT = "---\ntype: event\n---\nThe ark comes up.";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("editFrontmatter", () => {
  it("keeps the typing in the page's own Pane", async () => {
    const f = fakeEngine({ ark: EVENT });
    const live = createLiveDocuments(f.engine);
    const d = live.open("ark");
    await d.load();
    d.join(() => {}).write("The ark comes up to Jerusalem.");
    const announce = vi.fn(async () => {});

    expect(await editFrontmatter({ engine: f.engine, live, announce }, "ark", addPlace)).toBe("written");

    expect(f.files.ark).toBe('---\ntype: event\nplace: "[[Jerusalem]]"\n---\nThe ark comes up to Jerusalem.');
    expect(d.snapshot().body).toBe("The ark comes up to Jerusalem.");
  });

  it("says a page held by a Pane changed, so its Hub's lists ask again", async () => {
    // The live document's save tells no query, and the web build's in-memory
    // files may keep the same mtime.
    const f = fakeEngine({ ark: EVENT });
    const live = createLiveDocuments(f.engine);
    const d = live.open("ark");
    await d.load();
    d.join(() => {});
    const announce = vi.fn(async () => {});

    expect(await editFrontmatter({ engine: f.engine, live, announce }, "ark", addPlace)).toBe("written");

    expect(announce).toHaveBeenCalledWith(["ark"]);
  });

  it("writes a page no Pane holds through the engine, and says it changed", async () => {
    const f = fakeEngine({ ark: EVENT });
    const live = createLiveDocuments(f.engine);
    const announce = vi.fn(async () => {});

    expect(await editFrontmatter({ engine: f.engine, live, announce }, "ark", addPlace)).toBe("written");

    expect(f.files.ark).toBe('---\ntype: event\nplace: "[[Jerusalem]]"\n---\nThe ark comes up.');
    expect(announce).toHaveBeenCalledWith(["ark"]);
  });

  it("writes nothing, and says why, when the edit cannot read the value back", async () => {
    const f = fakeEngine({ ark: EVENT });
    const live = createLiveDocuments(f.engine);
    const announce = vi.fn(async () => {});

    expect(await editFrontmatter({ engine: f.engine, live, announce }, "ark", () => null)).toBe("unreadable");

    expect(f.saves).toEqual([]);
    expect(announce).not.toHaveBeenCalled();
  });

  it("tells an unreadable value from no change, and from a tie already taken", async () => {
    for (const held of [false, true]) {
      const f = fakeEngine({ ark: EVENT });
      const live = createLiveDocuments(f.engine);
      if (held) {
        const d = live.open("ark");
        await d.load();
        d.join(() => {});
      }
      const w = { engine: f.engine, live, announce: vi.fn(async () => {}) };

      expect(await editFrontmatter(w, "ark", () => null)).toBe("unreadable");
      expect(await editFrontmatter(w, "ark", (fm) => fm)).toBe("unchanged");
      expect(await editFrontmatter(w, "ark", () => TAKEN)).toBe("taken");

      expect(f.saves).toEqual([]);
      expect(w.announce).not.toHaveBeenCalled();
    }
  });

  it("writes nothing when the typing could not be saved first", async () => {
    const f = fakeEngine({ ark: EVENT }, true);
    const live = createLiveDocuments(f.engine);
    const d = live.open("ark");
    await d.load();
    d.join(() => {}).write("The ark comes up to Jerusalem.");
    const edit = vi.fn(addPlace);

    await expect(
      editFrontmatter({ engine: f.engine, live, announce: async () => {} }, "ark", edit),
    ).rejects.toThrow();

    expect(edit).not.toHaveBeenCalled();
    expect(d.snapshot().fm).toBe("---\ntype: event\n---\n");
  });

  it("leaves the page as it was when the save fails, typing in the body kept", async () => {
    const f = fakeEngine({ ark: EVENT });
    const live = createLiveDocuments(f.engine);
    const d = live.open("ark");
    await d.load();
    const member = d.join(() => {});
    const save = f.engine.saveDocument;
    f.engine.saveDocument = async () => {
      member.write("Typed while it saved.");
      throw new Error("disk full");
    };
    const announce = vi.fn(async () => {});

    await expect(editFrontmatter({ engine: f.engine, live, announce }, "ark", addPlace)).rejects.toThrow();

    expect(d.snapshot().fm).toBe("---\ntype: event\n---\n");
    expect(announce).not.toHaveBeenCalled();
    // What is saved once the disk has room again is the page as it is shown.
    f.engine.saveDocument = save;
    await vi.advanceTimersByTimeAsync(5000);
    expect(f.files.ark).toBe("---\ntype: event\n---\nTyped while it saved.");
  });

  it("keeps another Property edited during a save that then fails", async () => {
    const f = fakeEngine({ ark: EVENT });
    const live = createLiveDocuments(f.engine);
    const d = live.open("ark");
    await d.load();
    d.join(() => {});
    const save = f.engine.saveDocument;
    let typed = false;
    f.engine.saveDocument = async () => {
      await Promise.resolve();
      if (!typed) {
        typed = true;
        d.editFm(setField(d.snapshot().fm, "start", "1000 BCE"));
      }
      throw new Error("disk full");
    };
    const announce = vi.fn(async () => {});

    await expect(editFrontmatter({ engine: f.engine, live, announce }, "ark", addPlace)).rejects.toThrow();

    f.engine.saveDocument = save;
    await vi.advanceTimersByTimeAsync(5000);
    expect(f.files.ark).toBe('---\ntype: event\nplace: "[[Jerusalem]]"\nstart: 1000 BCE\n---\nThe ark comes up.');
  });

  it("asks an edit the engine works out again when the front matter changed meanwhile", async () => {
    const f = fakeEngine({ ark: EVENT });
    const live = createLiveDocuments(f.engine);
    const d = live.open("ark");
    await d.load();
    d.join(() => {});
    let asked = 0;
    const edit = async (fm: string) => {
      if (asked++ === 0) d.editFm(setField(fm, "start", "1000 BCE"));
      return addPlace(fm);
    };

    expect(await editFrontmatter({ engine: f.engine, live, announce: async () => {} }, "ark", edit)).toBe("written");

    expect(f.files.ark).toBe('---\ntype: event\nstart: 1000 BCE\nplace: "[[Jerusalem]]"\n---\nThe ark comes up.');
  });
});
