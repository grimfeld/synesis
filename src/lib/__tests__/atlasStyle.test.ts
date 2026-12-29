// The relief on the MapLibre Map: the bundled grey hillshade, where 128 is
// flat, turned into shade and light that MapLibre can lay over any land colour.
import { describe, expect, it } from "vitest";
import { reliefPixels } from "../atlasStyle";

const grey = (...vs: number[]) => new Uint8ClampedArray(vs.flatMap((v) => [v, v, v, 255]));

describe("reliefPixels", () => {
  it("leaves flat ground clear", () => {
    expect([...reliefPixels(grey(128), 1)]).toEqual([0, 0, 0, 0]);
  });

  it("darkens with black, as hard light does below the middle grey", () => {
    // Hard light of grey g over b, for g < ½, is 2g·b: black at alpha 1 − 2g.
    expect([...reliefPixels(grey(0), 1)]).toEqual([0, 0, 0, 255]);
    expect([...reliefPixels(grey(64), 1)]).toEqual([0, 0, 0, 128]);
  });

  it("lightens with white above it", () => {
    expect([...reliefPixels(grey(255), 1)]).toEqual([255, 255, 255, 255]);
  });

  it("scales by the relief's opacity, pixel by pixel", () => {
    expect([...reliefPixels(grey(0, 128, 255), 0.5)]).toEqual([0, 0, 0, 128, 0, 0, 0, 0, 255, 255, 255, 128]);
  });

  it("keeps a transparent pixel transparent", () => {
    expect([...reliefPixels(new Uint8ClampedArray([0, 0, 0, 0]), 1)]).toEqual([0, 0, 0, 0]);
  });
});
