---
status: accepted
---

# A Property name is kept as the user typed it, and is its own label

A Property the user names (a Date such as "anointed king", or any other) used to be stripped to ASCII letters, digits, `_` and `-` and then shown raw, so "entrée à Jérusalem" became `entreJrusalem` in the file, the Hub and the Timeline. We decided that the name is saved as typed (trimmed) as the front-matter key, spaces, accents and case kept, and that the key is the label: a name without a built-in label is shown with `_`/`-` as spaces and its first letter capitalised. Names that YAML cannot hold as a plain key (a colon, `#`, quotes, flow characters, a leading indicator, a value word or a number) are refused rather than quoted. Two names that differ only in case or accents are the same Property: a new name matching an existing one that way reuses it.

## Considered options

- **Slug key plus a label stored in `.bible-study/properties.json`.** Renaming the label touches no file, but the words the user chose live outside the markdown, and Obsidian (ADR 0003) shows only the slug. Rejected.
- **Slug key, label derived from it.** No new data, but accents and the typed case are lost for good. Rejected.
- **Quote keys in every writer.** Allows any character, but four writers and two key matchers would have to learn quoted keys, and a mistake blanks a document's front matter. Rejected for a refusal list few names will meet.

## Consequences

- Front matter may hold keys with spaces and non-ASCII letters; the engine's key matching accepts them.
- Keys already stripped stay as they are; nothing is migrated.
- Comparisons that decide what a name means (Span pairs, Kinship roles) stay exact; the reuse at creation keeps a "Born" from becoming a second `born`.
