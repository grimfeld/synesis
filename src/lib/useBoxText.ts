import { useCallback, useRef, useState } from "react";

/**
 * A capture box's text (spec #206). `text` is for rendering. `current()` is
 * the editor's text as of now, and what a submit must read: Ctrl/⌘+Enter can
 * arrive after the editor changed but before React rendered, when `text` (and
 * any closure over it) still lacks the last letters.
 */
export function useBoxText(initial = "") {
  const [text, setText] = useState(initial);
  const latest = useRef(initial);
  const change = useCallback((v: string) => {
    latest.current = v;
    setText(v);
  }, []);
  const current = useCallback(() => latest.current, []);
  return { text, change, current };
}
