import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorView } from "@codemirror/view";
import { Editor } from "../Editor";

// jsdom lays nothing out; CodeMirror only needs an answer.
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

describe("Editor", () => {
  let unmount = () => {};
  afterEach(() => unmount());

  it("keeps a letter the browser has put in the page when the names change before it is read", async () => {
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    unmount = () => {
      root.unmount();
      host.remove();
    };
    let view: EditorView | null = null;
    const onChange = vi.fn();
    const props = {
      value: "Pau",
      onChange,
      env: {} as never,
      tags: [],
      onView: (v: EditorView | null) => {
        view = v;
      },
    };
    const render = (names: never[]) => flushSync(() => root.render(createElement(Editor, { ...props, names } as never)));
    render([]);
    await new Promise((r) => setTimeout(r, 50));
    const text = view!.contentDOM.querySelector(".cm-line")!.firstChild as Text;
    // The browser's part of a keystroke, then new names in the same task.
    text.data = "Paul";
    render([]);
    await new Promise((r) => setTimeout(r, 50));
    expect(view!.state.doc.toString()).toBe("Paul");
  });
});
