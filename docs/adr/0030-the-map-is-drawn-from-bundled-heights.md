---
status: accepted
supersedes: 0018
---

# The Map is drawn on the Device from bundled heights, with no online layer

ADR 0018 gave the Map a bundled atlas with a pre-drawn grey relief, and OpenStreetMap's tiles from zoom 8. The relief was too faint and too coarse to study the land by, the look broke at zoom 8, and Leaflet's zoom jumped between whole levels. We decided to bundle the heights themselves and let MapLibre GL JS draw relief, height colours and contours from them. Two map types share that one set of heights: Atlas, the default, and Topographic. There is no street map and no online layer.

## Considered options

- **Keep Leaflet with finer zoom steps.** Smaller jumps, still jumps, and no contours or height colours. Rejected.
- **Keep a street map as an option.** Rejected by the owner: it shows modern cities, needs a connection and depends on a third party's terms.
- **Keep Leaflet for computers that cannot draw the new map.** Rejected: every feature would be built and tested twice. The Map page explains and lists the Places instead.

## Consequences

- The heights take about 88 MB, and the app is about 100 MB to download. (Amended: it first grew by about 25 MB.)
- The Map needs WebGL2. Some Linux setups lack it.
- Close-up detail is good around Israel and the Jordan valley and around fourteen places outside it, and softer elsewhere; more areas can be added at a cost in size.

## Amendment: sharper heights

The first heights were chosen to keep the app small, and the ground was blurred at everyday study zooms on a Retina screen. The owner accepts an app of about 100 MB for a sharper Map. We decided to:

- take the close-up heights, zooms 8 to 12, from Copernicus GLO-30, which is sharper than SRTM at the same 30 m, and add fourteen places outside Israel;
- give the Bible's lands zoom 8;
- store heights as lossless WebP, and enlarge them exactly rather than averaging.

Considered: zoom 13 (much larger, with no finer data behind it); generated detail (it would show land that is not there); fetching detail online (the Map stays offline); FABDEM (no commercial use).

Consequences: Copernicus must be credited with its own notice. It measures the surface, so large modern earthworks and dense building leave faint traces in the relief.
