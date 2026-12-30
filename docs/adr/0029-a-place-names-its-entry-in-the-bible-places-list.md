---
status: accepted
---

# A Place names its entry in the Bible places list

A Place picked from the built-in list was copied into the Vault and the tie forgotten, so the app offered the same place again under another name or language, and could not say which of two places sharing a name a page was. We decided that a Place carries the ID of its entry in a `bible_place` Property. What the list knows (verses, possible sites, names) is read through the ID and not copied into the file.

## Considered options

- **Compare names and positions only.** Nothing extra in the file, but a renamed page or a moved pin loses the tie, and two near places with similar names are confused. Kept only for Places without an ID.
- **Copy the verses and sites into the file.** Rejected: hundreds of lines for Jerusalem, stale after an update of the list.

## Consequences

- IDs must stay the same when the list is rebuilt. An entry merged into another keeps its ID as a second one that leads to it.
- The Property is of no use to read, so the Properties panel leaves it out. Obsidian shows it.
