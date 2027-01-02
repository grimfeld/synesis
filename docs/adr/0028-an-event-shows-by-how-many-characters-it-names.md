---
status: accepted
---

# Where an Event shows on the Timeline follows from how many Characters it names

Amended by ADR 0034 (`a-characters-own-events-and-dates-show-on-the-row`): a Character's packed row also draws the Events shown only on that Character's Lane.

Every Event was on the Events Lane, with a line across every Lane, so users kept one person's life off everyone's Timeline by writing it as a Date on that Character, and lost its Place, its page and its other Characters. We decided that an Event naming exactly one Character shows only on that Character's Lane and its Place's; one naming none, or two and more, shows for everyone. The count is read, never stored. The checkbox Property `on_all_timelines` overrules it, and is written only when it does.

## Considered options

- **A choice on every Event.** Explicit, but one more question each time, and a value in every file. Rejected: the count is right most of the time.
- **The count alone.** The Flood names only Noah, and the Exodus only Moses. Rejected.
- **Keeping Dates and Events apart, with a Place on every Date.** Two ways to record one thing. Rejected.

## Consequences

- Naming a second Character moves an Event to everyone's Timeline, and removing one can move it back. The Event's Hub says where it shows.
- Existing one-Character Events leave the Events Lane without any file changing.
- The Map is not affected: it marks an Event at its Place.
