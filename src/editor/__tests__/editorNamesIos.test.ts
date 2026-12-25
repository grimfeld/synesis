import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EditorView } from "@codemirror/view";

// CodeMirror looks at the browser once, as it loads: it has to be an iPhone by then.
vi.hoisted(() => {
  const iphone = {
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1",
    vendor: "Apple Computer, Inc.",
    platform: "iPhone",
  };
  for (const [k, value] of Object.entries(iphone)) Object.defineProperty(navigator, k, { value, configurable: true });
});
const { Editor } = await import("../Editor");

// jsdom lays nothing out; CodeMirror only needs an answer.
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

describe("Editor on iOS", () => {
  let unmount = () => {};
  afterEach(() => unmount());

  // While a word is composed (an accent, autocorrect), CodeMirror reads a
  // shortened text a frame later, not in a microtask.
  it("keeps a composed change when the names change before it is read", async () => {
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    unmount = () => {
      root.unmount();
      host.remove();
    };
    let view: EditorView | null = null;
    const props = {
      value: "Paul",
      onChange: vi.fn(),
      env: {},
      tags: [],
      onView: (v: EditorView | null) => {
        view = v;
      },
    };
    // A new array each time: to the Editor, the names have changed.
    const render = () => flushSync(() => root.render(createElement(Editor, { ...props, names: [] } as never)));
    render();
    await new Promise((r) => setTimeout(r, 50));
    const v = view!;
    v.contentDOM.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    (v as unknown as { inputState: { composing: number } }).inputState.composing = 1;
    expect(v.composing).toBe(true);
    (v.contentDOM.querySelector(".cm-line")!.firstChild as Text).data = "Pau";
    render();
    await new Promise((r) => setTimeout(r, 100));
    expect(v.state.doc.toString()).toBe("Pau");
  });
});
