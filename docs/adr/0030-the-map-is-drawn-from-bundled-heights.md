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

- The app grows by about 25 MB.
- The Map needs WebGL2. Some Linux setups lack it.
- Close-up detail is good around Israel and the Jordan valley and softer elsewhere; more areas can be added at a cost in size.
