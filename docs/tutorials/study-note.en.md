# Study note

A Study note is the one Note you write alongside a whole Source, such as the article you are preparing for the meeting. Instead of many small Notes, everything you want to say about the article goes in one place, split into Sections by your own headings, one per paragraph you will comment on. It is an ordinary Note that cites the Source with no Locator, reached from the Source's page.

1. Open an article you are studying with [Search](command:nav.search), then run [Study note](command:source.studyNote), also the notebook button in the page's header. Its Study note opens beside the article (in the same Pane on a phone). If it has none yet, one is started, titled "Notes — " followed by the Source's title, already citing the Source.
2. Write one Section per paragraph you want to comment on. On a new line, type the paragraph, such as `par. 18`, and run [Cycle heading](command:editor.heading) twice: the line becomes the heading `## par. 18`. A `###` heading under it holds one point of that paragraph. Passages, links and Tags work as in any Note, and the headings are plain markdown, so Obsidian shows them the same.
3. Jump between Sections with the side panel's **Outline**: it lists the Note's headings, each `###` point indented under its paragraph. Click `par. 12` and its Section comes to the top of the Note, highlighted in the Outline; as you scroll on, the highlight follows the Section you are in.
4. Go back to the article: click its page, or open it with [Search](command:nav.search) when only the Note is showing. Run [Study note](command:source.studyNote) again. The same Note opens rather than a second one: the article keeps one Study note, however often you come back to it.
5. Try it once: open a Source you are reading with [Search](command:nav.search), or add one with [New Source](command:create.source), run [Study note](command:source.studyNote) and write your first Section under a heading of your own, made with [Cycle heading](command:editor.heading). To remove the Note, use the **Delete** button in its header.

## Good to know

- The Note opened is the most recently edited one citing this whole Source with no Locator. A Note with a Locator (`par. 12`) is about one place in the Source and never counts, nor does a Note citing only a part of it. The box on the Source's page writes such Notes when you fill in its Locator.
- A Note made with [New Note](command:create.note) can cite its Source from the dialog's Source field. Each Source in its list shows its kind and the Sources it sits in, so two chapters called "Introduction" are told apart; typing a book's title also lists its chapters, after the Sources whose own title matches, and with nothing typed the most recently edited Sources come first. "Create" on a name not in the list opens a small panel to choose its kind (a chapter or an issue can be put inside a book or a periodical); nothing is written until its Create, or the dialog's.
- To change a Note's Source later, use the `source` row under **Properties**: it is the same Source list, and a pick is written at once. **Remove** empties it, and the list stays there to pick another.
- Rename the Study note as you like: it is found by its `source` Property, not by its title.
- A heading that reads like a Locator (`par. 12`) is only a heading: Sections stay where you wrote them.
- On a phone the **Outline** is in the side panel's sheet, which closes as you choose a heading.
- In [Reading mode](command:editor.reading) the button opens an existing Study note but never starts one. With none, it is dimmed and says why.
