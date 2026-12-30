# Linkables & Unlinked mentions

A name you wrote without linking is easy to miss. While you write, the app shows which names in the document match one of your Subjects or Sources, so you can link them where they stand; a Subject's page shows the same thing from the other end.

1. Open one of your Notes. In the side panel, **Linkable names** lists the Subjects and Sources it names without linking: one row per name, with a count when it is written more than once.
2. Click a name in that list. The editor selects where it is written, so you can read it in context before deciding. The link icon beside it is what makes it a Mention.
3. Open the page of one of those Subjects. Under **Unlinked mentions**, next to **Backlinks**, are the documents that write its name without linking it, each with the sentence it appears in.
4. A name can belong to more than one page. Run [New Place](command:create.place), type "Antioch", pick Antioch in Pisidia and press **Create**: it is **Antioch (of Pisidia)**, with **Antioch** as an Alias. Back in "The brothers at Antioch", the link icon beside Antioch now asks which page you mean: each is listed with its title and the folder it is in. Pick **Antioch**, the one in Syria where the disciples were first called Christians: the word stays "Antioch" in your text, linked to that very page.
5. Try it once: create a Note with [New Note](command:create.note) and write a sentence naming two of your Places or Characters (make one with [New Character](command:create.character) if you have none). Click the link icon beside the first in **Linkable names**: the words stay as you wrote them, now a link. Then open the second one's page and click the link icon beside your Note under **Unlinked mentions**: it moves to **Backlinks**.

## Good to know

- Scripture is never listed: a Passage is already a Mention.
- A name inside a Passage belongs to the Book: "John 3:16" never offers the Character John, but "John" on its own does.
- An alias counts: writing "Saul" offers a link to Paul when Saul is one of Paul's aliases.
- A name counts as a whole word: "Pauline" does not offer Paul. A French elision before it does not hide it: in "d'Israël" or "l'Égypte" the name is offered, and linking leaves the "d'" outside the link.
- A name that is the title or an Alias of two pages is never linked to one of them by guess: its link icon always asks. The link it writes names the page by its path, `[[Places/antioch|Antioch]]`, so it opens that page, whichever has the shorter path.
- Linking one occurrence takes the name off the list; the others stay plain prose.
- On a page, a document's link icon links its first mention, and a Section's under it the first in that Section. A document that names the page more than once has a chevron that lists every mention, each with its own link icon.
- On a page, **Link all** links the first mention in each listed document, after showing you which ones. **Undo** in the notice puts the words back.
