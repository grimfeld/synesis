---
status: accepted
---

# A Dashboard's cards live in a file beside its page

A Dashboard is a markdown page, so it has an id, a title and Tags, and can be searched and linked like any other. Its cards are kept in one file beside it, and merged card by card inside that page's Loro document.

In that document each card has two keys: its content (kind, title, choices, keys the app doesn't know) under its id, and its place in the grid (`x`, `y`, `w`, `h`) under a key beside it. Moving one card pushes others aside, so a place changes on cards the person never touched; kept with the content, it would undo what another Device changed in them. The file is not affected: each card there is one object.

## Considered options

- **Cards in front matter.** Rejected: it needs nested objects, which ADR 0010 rejected.
- **Cards as a code block or other syntax in the page.** Rejected: ADR 0003 forbids custom syntax.
- **Each card whole under one key in the Loro document**, as a Board's node is (ADR 0009). Rejected: a card pushed aside on one Device would win over a title or a page given to it on another.
- **Cards only in the app's own data.** Rejected: they would not be in the Vault and would be lost with the Device.

## Consequences

- Obsidian shows the page without its cards.
- Two Devices that both changed one card's content while apart keep one side's, whole; the same for its place. Places merged from two Devices can overlap: the grid draws such cards one below the other.
- A removed card's place stays in the Loro document, where it shows nothing, so a card that comes back has its place.
- The two files are renamed and deleted together, as a Composition and its `.canvas` are (ADR 0009).
