---
status: accepted
---

# An ancestor is Kinship with unknown generations

The Bible often gives a descent without the people in between: Elizabeth is of the daughters of Aaron. ADR 0024 limited Kinship to `father`, `mother` and `spouses` and left skipped generations to the About. We add a fourth built-in Property on a Character, `ancestors`, a list of links meaning "descends from, by an unknown number of generations". It follows ADR 0024 otherwise: stored once, on the descendant, and derived the other way. The Family tree draws it as a dotted line, unless other ties already join the two.

## Considered options

- **Leaving it a Relation.** Works today in the user's own word, but the tree cannot place it. Rejected.
- **A link for any relative.** It has no direction, so it cannot be placed above or below. Rejected: it stays a Relation.
- **Placeholder Characters for the missing people.** Puts invented people in the Vault. Rejected.
- **Removing the link once the generations are filled in.** The app does not rewrite what the user wrote. Rejected: the tree stops drawing it and the file keeps it.

## Consequences

- Links already written under `ancestors` move from Relations to Family with no file changed.
- When ancestor links and parent ties contradict each other, the parent ties stand.
- Which parent the line runs through, and how many generations are missing, is not recorded.
