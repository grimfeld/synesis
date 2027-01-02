// The inner size of an element as laid out (`clientWidth`, `clientHeight`),
// following it as it changes: null until measured, or without an element.
import { useLayoutEffect, useState } from "react";

export interface BoxSize {
  width: number;
  height: number;
}

export function useBoxSize(el: HTMLElement | null): BoxSize | null {
  const [size, setSize] = useState<BoxSize | null>(null);
  useLayoutEffect(() => {
    if (!el) return setSize(null);
    const measure = () => setSize((was) => (was?.width === el.clientWidth && was.height === el.clientHeight ? was : { width: el.clientWidth, height: el.clientHeight }));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return size;
}
