// A capture box's text, for the component that submits it.
import { useRef, useState } from "react";

/**
 * `text` is what the last render showed. `textRef` is the text as of now, and
 * what a submit reads: Ctrl/⌘+Enter can come before the last words render, and
 * a box that stays open is typed in while its save runs.
 */
export function useBoxText(initial = "") {
  const [text, setText] = useState(initial);
  const textRef = useRef(initial);
  const change = (v: string) => {
    textRef.current = v;
    setText(v);
  };
  return { text, textRef, change };
}
