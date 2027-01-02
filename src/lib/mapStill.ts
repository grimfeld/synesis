// A Map card's still picture (spec #627, ticket #630): the map as it was
// drawn, so a page of Map cards holds pictures rather than live WebGL maps,
// which a browser keeps only a few of. The canvas becomes an image of what it
// drew; the pins, names, routes and credits, which are page elements laid
// over the canvas (#418), are copied as they stood. Nothing in the picture can
// be pressed, focused or found by test id: it is shown under the card's own
// button that makes the map move, and hidden from screen readers.

/** The markup of a still picture of the map drawn in `host`, its canvas shown as `canvasUrl`. */
export function stillPictureOf(host: HTMLElement, canvasUrl: string): string {
  const still = host.cloneNode(true) as HTMLElement;
  for (const canvas of still.querySelectorAll("canvas")) {
    const img = host.ownerDocument.createElement("img");
    img.setAttribute("src", canvasUrl);
    img.setAttribute("alt", "");
    img.setAttribute("draggable", "false");
    img.setAttribute("style", canvas.getAttribute("style") ?? "");
    img.className = canvas.className;
    canvas.replaceWith(img);
  }
  // The zoom buttons belong to a map that moves.
  still.querySelectorAll(".maplibregl-ctrl-top-left, .maplibregl-ctrl-top-right").forEach((el) => el.remove());
  // Buttons inside stay drawn as they were, as plain boxes.
  for (const b of still.querySelectorAll("button")) {
    const box = host.ownerDocument.createElement("span");
    box.className = b.className;
    box.innerHTML = b.innerHTML;
    b.replaceWith(box);
  }
  for (const el of [still, ...still.querySelectorAll<HTMLElement>("*")]) {
    for (const a of ["id", "tabindex", "role", "data-testid", "aria-label", "title"]) el.removeAttribute(a);
  }
  still.setAttribute("aria-hidden", "true");
  still.setAttribute("inert", "");
  return still.outerHTML;
}
