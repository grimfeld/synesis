// A Map card's still picture (spec #627, ticket #630): the map as it was
// drawn, its pins and names included, with nothing in it to press or find.
import { describe, expect, it } from "vitest";
import { stillPictureOf } from "../mapStill";

function drawnMap(): HTMLElement {
  const host = document.createElement("div");
  host.dataset.testid = "map";
  host.innerHTML =
    `<div class="maplibregl-canvas-container">` +
    `<canvas class="maplibregl-canvas" tabindex="0" style="width: 300px; height: 200px;"></canvas>` +
    `<div class="maplibregl-marker" data-testid="map-pin" data-id="rome" role="button" tabindex="0" id="pin-1"><span class="map-name">Rome</span></div>` +
    `</div>` +
    `<div class="maplibregl-control-container">` +
    `<div class="maplibregl-ctrl-top-left"><button class="maplibregl-ctrl-zoom-in" aria-label="Zoom in"></button></div>` +
    `<div class="maplibregl-ctrl-bottom-right"><details class="maplibregl-ctrl-attrib"><summary></summary>Natural Earth</details></div>` +
    `</div>`;
  return host;
}

const parse = (html: string) => {
  const box = document.createElement("div");
  box.innerHTML = html;
  return box.firstElementChild as HTMLElement;
};

describe("stillPictureOf", () => {
  it("draws the map's canvas as a picture, the same size", () => {
    const still = parse(stillPictureOf(drawnMap(), "data:image/png;base64,AAAA"));
    expect(still.querySelector("canvas")).toBeNull();
    const img = still.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("data:image/png;base64,AAAA");
    expect(img.getAttribute("alt")).toBe("");
    expect(img.getAttribute("style")).toContain("width: 300px");
  });

  it("keeps the pins and their names, with the Place they stand for", () => {
    const still = parse(stillPictureOf(drawnMap(), "data:,"));
    expect(still.querySelector(".map-name")?.textContent).toBe("Rome");
    expect(still.querySelector(".maplibregl-marker")?.getAttribute("data-id")).toBe("rome");
  });

  it("leaves nothing to press, focus or find by test id, and hides itself from screen readers", () => {
    const still = parse(stillPictureOf(drawnMap(), "data:,"));
    expect(still.getAttribute("aria-hidden")).toBe("true");
    expect(still.hasAttribute("inert")).toBe(true);
    expect(still.querySelectorAll("button, [tabindex], [role], [id], [data-testid]")).toHaveLength(0);
    expect(still.hasAttribute("data-testid")).toBe(false);
    // The zoom buttons go; the credits stay, as on the map.
    expect(still.querySelector(".maplibregl-ctrl-top-left")).toBeNull();
    expect(still.textContent).toContain("Natural Earth");
  });

  it("leaves the live map as it was", () => {
    const host = drawnMap();
    const before = host.outerHTML;
    stillPictureOf(host, "data:,");
    expect(host.outerHTML).toBe(before);
  });
});
