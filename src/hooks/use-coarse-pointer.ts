// Whether the page's main pointer is a finger (a phone, a tablet), rather than
// a mouse or a trackpad: what to call pressing something, a tap or a click.
// Its width says nothing of this: a tablet is wide, a mouse drives a narrow window.
import { useMediaQuery } from "./use-media-query";

export function useCoarsePointer(): boolean {
  return useMediaQuery("(pointer: coarse)");
}
