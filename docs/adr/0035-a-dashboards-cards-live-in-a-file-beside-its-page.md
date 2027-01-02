---
status: accepted
---

# A Dashboard's cards live in a file beside its page

A Dashboard is a markdown page, so it has an id, a title and Tags, and can be searched and linked like any other. Its cards are kept in one file beside it, and merged card by card inside that page's Loro document.

## Considered options

- **Cards in front matter.** Rejected: it needs nested objects, which ADR 0010 rejected.
- **Cards as a code block or other syntax in the page.** Rejected: ADR 0003 forbids custom syntax.
- **Cards only in the app's own data.** Rejected: they would not be in the Vault and would be lost with the Device.

## Consequences

- Obsidian shows the page without its cards.
- The two files are renamed and deleted together, as a Composition and its `.canvas` are (ADR 0009).
