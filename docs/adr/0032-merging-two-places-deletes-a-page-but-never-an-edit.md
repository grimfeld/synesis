---
status: accepted
---

# Merging two Places deletes a page, but never an edit

Two pages about one place could only be joined by hand. We decided on a Merge the user starts: the kept page takes the other's text after its own, its Tags, and its names as Aliases, and the other page is deleted. The files that change are named first, and Undo is offered after. An edit another Device made to the deleted page meanwhile brings that page back, listed as a likely duplicate.

## Considered options

- **Merge automatically when two pages match.** Rejected: a match can be wrong, and it would write text the user did not ask for.
- **Let the deletion win over the edit, as an ordinary one does.** Rejected: whoever deletes a page means its words to go; whoever merges it means to keep them.
- **Add the late edit to the kept page.** Rejected: it changes a page nobody is looking at, at a time nobody chose.

## Consequences

- What syncs must tell a page merged away from a deleted one.
- Plain links to the old title keep working through its Alias, so only links by path are rewritten, and links by a name that another page has too.
- It covers Places only. Other Subjects would follow the same rules.
