---
status: accepted
---

# Subjects share packed rows on the Timeline

Amended by ADR 0034 (`a-characters-own-events-and-dates-show-on-the-row`): a Character's row also draws the Character's other Dates and the Events shown only on its Lane.

The Timeline gave every dated Subject a Lane of its own, sorted by first Date. In a full Vault that is a long diagonal of mostly empty space, and people who lived at the same time are rarely on screen together, although "who lived when" is what the page is mainly for. We decided that Subjects share a row when neither their bars nor their names overlap, in sections by kind, and that a Subject's full Lane opens when it is picked.

## Considered options

- **One Lane per Subject, with pinned years.** Each Subject keeps a fixed place, but the page stays as tall and as empty. Rejected.
- **A list of Events beside those alive at the chosen one.** Good for following events, but shows one moment at a time. Kept only as the Event's card.

## Consequences

- A Subject has no fixed row. Rows are packed again after a zoom, never while moving through the years.
- A bar has room for a name only, so a Subject's other Dates and Events are read in its Lane.
