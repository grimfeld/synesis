# Clippings

A Clipping keeps someone else's words exactly as they wrote them, together with the Source they come from and where in it (its Locator). Keep one whenever a sentence is worth quoting later; the Clippings view finds it again when you remember only what was said.

1. Open [Clippings](command:nav.clippings). Every Clipping is shown as its own words, newest first, with its Source and Locator underneath. Click a Tag or a Source above the list to narrow it, and **Clear filters** to see them all again.
2. Click a Clipping to open it. It has no title: its header is its Citation, the Source and Locator, which is also what names it wherever it is linked.
3. Run [New Clipping](command:create.clipping) to keep words from a Source you do not have open. In its Source field, type part of the Source's title, or of the book it sits in: each row shows the Source's title with its kind and where it sits under it, so two chapters called "Introduction" are told apart. Pick one, or close the dialog for now.
4. Open a Source you are reading from the [Library](command:nav.library), or create one with [New Source](command:create.source). The box at the top of its page keeps Clippings from that Source without leaving it.
5. Try it once: on that Source's page, run [Capture from this Source](command:doc.capture). With **Clipping** selected, paste or type the words you are keeping, put where they are in the Locator box (a paragraph, page or timestamp) and press **Create**. The Clipping appears on the page and at the top of [Clippings](command:nav.clippings). To remove it, open it and use the **Delete** button in its header.

## Good to know

- The same box writes a Note about the Source instead: select **Note** before you type.
- In [New Clipping](command:create.clipping), the Source list shows the most recently edited Sources first when nothing is typed, and typing a book's title also lists its chapters, after the Sources whose own title matches. "Create" on a name not in the list opens a small panel with its kind, date and Cover; nothing is written until its Create, or the dialog's, and a name typed but neither picked nor created leaves the Clipping without a Source. **Fetch** on a page that is not a Source yet opens that panel filled with the page's title, date and Cover.
- To change a Clipping's Source later, open the Clipping and use the `source` row under **Properties**: it is the same Source list, and a pick is written at once. A Clipping always keeps a Source, so it has no Remove there, and its file keeps the name its first Citation gave it.
- A Clipping is stored as a quotation in a markdown file named after its Citation, so it reads the same in Obsidian.
- The box is the editor, as in a Note: `[[` offers documents and `#` offers Tags, a Passage is marked as you type, editor Commands such as [Italic](command:editor.italic) and [Insert picture](command:editor.picture) act on it, and a picture dropped or pasted in is kept in the `Attachments` folder, named after the Source. Type the words bare: each line is quoted when the Clipping is kept, italics and links included. Ctrl+Enter (Cmd+Enter on a Mac) keeps it too, and leaves the box ready for the next one.
