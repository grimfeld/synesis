# Translations

A Translation is a text of the Bible in one language, followed as a step in its history: the Septuagint, the Vulgate, Tyndale's New Testament. The texts in the original languages, such as the Masoretic Text, are Translations too, marked as original-language texts. Each has its own page, with its Language and its Dates, and it sits on the Timeline in its own section.

1. Make one with [New Translation](command:create.translation): give it a **Title**, such as "Vulgate", and press **Create**. Its page opens and says **Translation** above the title. A new Translation has no Language, no Dates and no mark.
2. Under **Language** on its page, write the language in your own words, such as "Latin" or "Hebrew and Aramaic", and press Enter. Under **Dates**, give it a **Start** and an **End** with their era, such as "382 CE" and "c. 405 CE". Either may be a range or a century, such as "250–150 BCE" or "3rd century BCE". The Dates and the Language then show under the title; an empty Language shows nothing there.
3. For a text in the languages the Bible was written in, such as the Masoretic Text, tick **Original-language text**. The page then says **Original-language text** instead of **Translation**. Untick it to say **Translation** again.
4. Say what it was made from: under **Made from** on its page, press **Add Translation** and pick the Translation it was made from, such as the Masoretic Text, or type a title that has no page yet to create that Translation too. Add each one it was made from; the × beside one removes it. The Translation you picked then lists yours under **Translations made from it**, so each page shows the other. From the earlier Translation's page, **Add a Translation made from it** under **Translations made from it** does the same the other way round.
5. Find your Translations again: the sidebar has a **Translations** group, and [Go to Timeline](command:nav.timeline) shows every dated one in a **Translations** section, below all the others. Click the section's title to fold it to one line, such as "Translations · 3"; **Kinds** hides it. On [Go to Graph](command:nav.graph), Translations have their own colour.
6. Try it once: make a page for a Translation you are studying, with its Language, a Start and what it was made from, then open [Go to Timeline](command:nav.timeline) and find it in the **Translations** section.

## Good to know

- A Translation is a page like any Subject: it has Tags, an About, backlinks and Aliases, is found by [Search](command:nav.search) (`type:translation`), and can be linked to from any page. Renaming it keeps the links to it.
- A printed Bible that you quote stays a Source, with its Locators. When you also study it as a step in the history, give it a Translation page too, and link the two pages to each other.
- The Language is free text, because one text can mix languages. To group Translations by language, give them a Tag.
- A Date with no era, such as "382", is not read, and the Translation then stays off the Timeline. A Translation with no Dates is still in the sidebar, in Search and on the Graph.
- Made from is stored only on the later Translation; **Translations made from it** is read from the other side. Adding one there writes your page into the Made from of the Translation you pick, never into this page. A page listed there, or under Made from, is not listed again among the backlinks.
- A Translation can't be made from itself, nor from a page that is not a Translation. If its file says so anyway, that link is left out, and the page says why; the × beside it removes it from the file.
- In Obsidian, a Translation is an ordinary markdown page in the `Translations` folder, its Language, Dates, mark and Made from in its front matter (`language`, `start`, `end`, `original_text`, and `made_from`, a list of links such as `"[[Septuagint]]"`).
