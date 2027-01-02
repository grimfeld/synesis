# Synesis

A local-first note-taking app for Bible study. The user reads Scripture, meditates, writes, collects material from other people's work, and composes their own talks and content from all of it. Everything lives in a Vault the user owns.

## Language

### Things the user writes

**Note**:
A piece of the user's own thinking, usually a meditation on a passage. The core unit of study.
_Avoid_: Entry, page, document (too generic)

**Section**:
A heading of a Writing and the text under it, up to the next heading of the same or a higher level. A Section nests inside the heading above it, so "par. 12 › Hope" is the Hope Section of the par. 12 Section. Wherever a Writing is found because of something written inside a Section, that Section is what is shown and opened, so a long Note reads as many small ones from the outside. Text above the first heading belongs to the Writing as a whole, and so does text under a lone `# Title` opening the Writing: that heading names the Writing and is not a Section.
_Avoid_: Block (Obsidian's `^block` is a paragraph, not a Section), part (a part is a child Source), chapter (that is Scripture)

**Outline**:
The list of a Writing's headings, shown beside it, by which the user jumps to a Section. Follows the text as it is typed; works while reading.
_Avoid_: Table of contents, TOC, navigator

**Study note**:
The one Note the user writes alongside a whole Source, citing it without a Locator, usually arranged in Sections that follow the Source (one per paragraph of an article) and span every topic it raises. A role a Note plays, not a kind of document: any Note citing a Source without a Locator is one, and the Source's page opens the most recently edited.
_Avoid_: Article note, summary, outline (the Outline is the list of a Writing's headings)

**Clipping**:
A verbatim excerpt from a Source, kept as-is. The words are someone else's; the user only chose to keep them. A Clipping has no title, because naming someone else's words is the user's commentary rather than the excerpt: it is known by its own text, and identified by its Citation. It always names exactly one Source and carries a Locator.
_Avoid_: Quote, snippet, highlight

**Composition**:
A talk or piece of content the user writes for others, by hand and from scratch. Notes are consulted while composing but are never copied into it; Clippings may be embedded so a quotation and its Source travel together. A Composition may be drawing on Sources: the works the writer is preparing from. Attaching a Source does not cite or quote it; it only widens the Candidates.
_Avoid_: Talk, sermon, essay, article (these are kinds of Composition, not the term)

**Embed**:
A Clipping shown live inside a Composition. The Composition displays the Clipping's current text and Source rather than holding a copy.
_Avoid_: Transclusion, include

**Picture**:
An image kept in the vault's Attachments and shown where it is named in a document's text. Any document can hold Pictures. A Picture is not a document: it has no Hub, no backlinks, and is never searched. An Artifact's main picture, its `cover` (a path in the vault or a web address, shown large across the top of its page), is also called its Picture in the UI.
_Avoid_: Image, attachment, Embed (an Embed is a live Clipping)

**Version**:
A named moment in a Composition's history, kept by the user ("as delivered, 2026-09-20"). A Version can be read, compared with the current text, or restored; restoring is a new edit, never a rewind. Not a separate document.
_Avoid_: Revision, snapshot, backup, draft

### Things the user collects

**Source**:
Someone else's work that the user studied, at whatever unit the user cites: a periodical, an issue, an article, a book, a chapter, a video, a talk. Has structured metadata (kind, URL, date, Cover) and is cited by Notes and Clippings. A Source may sit inside a parent Source, so a chapter belongs to its book and an issue to its periodical, and a parent's page gathers everything cited from its descendants. Its page is also where Clippings and Notes citing it are written, so a sitting with one chapter does not mean leaving it. Its kind is one of nine: book, chapter, periodical, issue, article, video, talk, podcast, other. The user cannot add kinds; a work that fits none is "other".
_Avoid_: Reference, resource, material, publication (a periodical is just a Source with children)

**Library**:
The view that shows every Source the user holds, arranged on Shelves. Browsing, not searching: it answers "what do I have?" rather than "where was that quote?". Only top-level Sources appear; a child is reached through its parent.
_Avoid_: Catalogue, collection, bookshelf (one Shelf is not the Library)

**Clippings**:
The view that shows every Clipping as its own text, newest first, narrowed by Tag or by Source. Answers "where was that quote?", the question the Library deliberately does not: the Library is browsed when the user knows what they read, the Clippings view when they remember only what was said.
_Avoid_: Quotes, Commonplace, Excerpts

**Shelf**:
A row of the Library holding every top-level Source of one kind: all the books together, all the videos together. Kinds that only ever sit inside something else, like a chapter or an issue, never get a Shelf. A Source whose kind has no Shelf, or that is missing the parent it needs, waits on the Unshelved row until the user files it. The sidebar arranges Sources on the same Shelves, as folders, with each Source's parts nested beneath it, so a Source stands in the same place in both.
_Avoid_: Category, section, group, collection

**Cover**:
The picture that stands for a Source in the Library. May be a picture on the web, a picture kept in the vault, or, when the user has given neither, one the app draws from the Source's own title, kind and date. Every Source has a Cover; only some have a picture.
_Avoid_: Image, thumbnail, artwork, poster

**Locator**:
Where within a Source a Clipping or Note was taken from: a paragraph, page, or timestamp. Lives on the citing document, not on the Source.
_Avoid_: Position, anchor

**Citation**:
The Source and Locator a Clipping names, said the way a reader would say it: "Keep Enduring with Joy, par. 12". A Clipping has no title, so its Citation is what identifies it — as its file's name, and as the text shown wherever it is linked from another document. Two Clippings may carry the same Citation, so the file's name also carries the moment it was kept.
_Avoid_: Reference (overloaded with Source), title (a Clipping has none)

### Things the writing points at

**Subject**:
A thing in the Bible's world or in its history since that Notes, Clippings and Compositions refer to. Every Subject has its own page with backlinks and a place in the graph. Subjects are either Scripture (Book, Chapter, Verse) or Topical (Place, Person, Concept, Event, Journey, Translation, Artifact).
_Avoid_: Entity, topic page, node

**Alias**:
Another name a Subject goes by, which links to it and is found as an Unlinked mention just as its title is: Saul for Paul, Joppa for Jaffa. A Place picked from the Bible places starts with its name in the app's other language as an Alias. The user keeps a Topical Subject's aliases; a Scripture page's aliases are its names in every language, and are generated. A Place's modern name is not an alias: it says where the site is today, not what the writing calls it. A Source has no aliases.
_Avoid_: Nickname, synonym, alternate title

**Book**:
One of the 66 books of the Bible, grouped into the Hebrew-Aramaic Scriptures and the Christian Greek Scriptures. Pre-seeded; its page comes into being the first time it is mentioned.
_Avoid_: Old Testament, New Testament

**Chapter**:
A chapter of a Book. Pre-seeded; its page comes into being the first time it is mentioned.

**Verse**:
A single verse of a Chapter. The finest unit of Scripture. Pre-seeded; its page comes into being the first time it is mentioned.

**Passage**:
A contiguous run of Scripture named as one unit, from a single Verse up to a whole Book. A Passage always resolves to the set of Verses it covers.
_Avoid_: Range, reference, pericope

**Backlink**:
A document that Mentions this one, seen from the page being Mentioned. One Backlink however many times that document Mentions the page: the list answers "who points here", and the Mentions inside it are occurrences of the one answer. Counting Backlinks therefore counts documents, not Mentions. (The engine's `Backlink` row is one Mention, not one Backlink — it predates this entry, and renaming it would change a serialised type for a vocabulary reason.)

**Mention**:
A link from one document to another. A Scripture Mention names a Passage and therefore links to every Verse in it, and is detected automatically. Every other Mention is written explicitly by the user, either inline in a sentence or as a Tag. Both forms are the same link and produce the same backlink.
_Avoid_: Reference (overloaded with Source), citation (a Citation names a Source and a Locator; a Mention is a link, and most Mentions cite nothing)

**Tag**:
A Mention placed outside the prose, used when the target is relevant but naming it in a sentence would read badly. Any document can be tagged, and any Tag names a document, creating it if needed. Tags are not a separate kind of thing from links.
_Avoid_: Label, keyword, hashtag

**Unlinked mention**:
A Mention that isn't: text in another document that matches this Hub's name or one of its aliases but was never written as a link. Shown on the Hub it names, so the user can see who talks about it without pointing at it, and link it if it is worth linking.
_Avoid_: Unlinked reference, ghost link, potential backlink

**Linkable**:
A name in the document being written that matches a Topical Subject or a Source and is not yet a Mention. Shown while writing, so the user can turn it into a Mention in place. A Bible place the document names and the Vault does not hold is not a Linkable, since there is no page to link yet; it is offered beside them, and linking it makes the Place. A name counts only as a whole word, though a French elision before it does not hide it ("d'Israël", "l'Égypte"); a longer word containing it ("Pauline" for Paul) is not that name, and needs an Alias. A name inside a Passage is never Linkable, and never an Unlinked mention: the "Jérémie" of "Jérémie 48:2" is the Book, not the Person. The mirror of an Unlinked mention, seen from the other end: the same documents that gather Unlinked mentions are the ones that can appear as a Linkable. Scripture is never Linkable, because a Passage is already a Mention.
_Avoid_: Link suggestion, autolink, loose name

**Place**:
A geographical location in the Bible's world, with a position on the map. May carry a Span as `start` and `end` — when it existed — so a city, a kingdom or a province sits on the Timeline and on the Map only within the Periods it existed in. A region may also have a Border. Has a kind — what sort of place it is — which the Map draws as the shape of its pin. Five kinds come with the app: settlement, mountain, water, region and site; the user may add their own. A kind nobody has defined is still a Place, drawn with the plain pin. Created manually by the user.
_Avoid_: Location

**Possible site**:
Somewhere a Place may have been, when its position is unsure or disputed. A Place has one main site, which gives its position, and any number of others; some come with the app and the user may add their own.
_Avoid_: Candidate (a document a Composition might use), alternative location

**Bible place**:
An entry in the list of places that comes with the app: its names, the verses that name it and where it may have been. Not a Subject and not in the Vault until the user picks it, which makes a Place that remembers its entry.
_Avoid_: Gazetteer entry, location

**Person** (plural **People**; "Personnage" in French):
Someone the user's study is about, in the Bible or after it: Moses, Paul, Jerome. May carry a Span — their lifespan, as `born` and `died` — and so sit on the Timeline. Is tied to a Place by naming it among their Places, by naming it as where they were born or died, or by an Event that names both; either way that Person is "in" that Place: for their whole life, at that Date, or for the Event's time. Has Kinship with other People, and may have Relations to them. Created manually by the user.
_Avoid_: Figure. "Character" is the older word, and remains the name in files and code.

**Kinship**:
The family ties between People: a father, a mother, spouses, and ancestors, each named once on one side. A Person's children, siblings and descendants are never named; they are read from the other side, so a parent's page lists children whose own pages name the parent, and two People sharing a parent are siblings. A Person has at most one father and one mother; a legal or adoptive father is not Kinship. An ancestor is someone the Person descends from with the generations between unknown; a relative whose tie is unknown is not Kinship but a Relation.
_Avoid_: Relationship, family link, genealogy (that is what Kinship adds up to)

**Family tree**:
The view that draws Kinship: every family at once, or one Person's ancestors and descendants a chosen number of generations each way. Each Person is drawn once, however many ways they descend from someone. A descent with unknown generations is a dotted line, and counts as one generation.
_Avoid_: Genealogy, pedigree, lineage

**Relation**:
A tie from one Person to another that is not Kinship, named by the user in their own word: Elisha's mentor is Elijah. Seen from both ends: Elijah is "mentor of" Elisha. A Relation is shown on the Hubs it joins and nowhere else.
_Avoid_: Tie (a tie joins a Person to a Place), link, connection

**Tie**:
What makes a Person "in" a Place: the Person naming it among their Places, for their whole life; the Person naming it as where they were born or died, at that Date; or an Event naming both, for the Event's time. A Place's Hub lists the People tied to it, and a Person's Hub lists its Places.
_Avoid_: Relation (that joins two People), link, association

**Concept**:
An idea or theme the user studies across Scripture, such as grace or covenant. Created manually by the user.
_Avoid_: Topic, theme, idea

**Artifact** ("Artefact" in French):
A physical thing that survives from the past and can be pointed to: a scroll, a codex, an inscription, a seal, a coin. Has a kind, one of five: manuscript, inscription, seal, coin, object. May have a main picture, a Date it was made, the Places where it was made and found, where it is kept, and the Passages it holds. Created manually by the user.
_Avoid_: Find, discovery (the event of finding it), evidence and proof (what someone concludes from it), Source (someone's work about it)

**Holds**:
The Passages an Artifact physically contains, as the user lists them. Not a Mention, and not counted in Coverage: a scroll that holds all of Isaiah does not mean that the user studied all of Isaiah.
_Avoid_: Contents, mentions

**Carries**:
The tie between an Artifact and a Translation whose text is on it: Codex Sinaiticus carries the Septuagint. An Artifact may carry several.
_Avoid_: Holds (the Passages on it)

**Event**:
Something that happened in the Bible's world at a point or a Span in time, such as the Flood or Paul's stay in Ephesus. Has a Date, or a Span as `start` and `end`; may name a Place and People. Naming exactly one Person, it shows on that Person's Timeline only; naming none or several, on everyone's; the user may overrule either. Created manually by the user.
_Avoid_: Happening, occurrence, milestone

**Journey**:
An ordered course through Places that someone in the Bible's world travelled, such as Paul's second missionary journey or Israel's route out of Egypt. Names its Stops in order, carries a Span as `start` and `end`, and so sits on the Map as a route and on the Timeline as a span. Created manually by the user.
_Avoid_: Route, Trip, Itinerary, Travels

**Stop**:
One Place on a Journey, at one position in its order. The same Place may be Stopped at more than once, so a Journey that returns where it began names that Place twice.
_Avoid_: Leg, Waypoint, Station

**Translation** ("Traduction" in French):
A text of the Bible in one language, as a step in its history: the Septuagint, the Vulgate, Tyndale's New Testament. Also covers a text in the original languages, such as the Masoretic Text, marked as an original-language text. May have a language, a start and an end, translators, and the Translations it was made from. Created manually by the user.
_Avoid_: Version (a saved moment of a Composition), edition, Bible (a printed one that the user quotes is a Source)

**Descent**:
How Translations come from one another: each names those it was made from, and the ones made from it are read from the other side.
_Avoid_: Genealogy, Kinship (between People)

**Date**:
A moment in the Bible's chronology, written the way a reader would say it: "c. 1513 BCE", "14 Nisan 33 CE", "52 CE". Carries its own precision (year, month, day), its certainty, and its Reckoning. Its certainty is one of three: exact; approximate, an estimate written with "c." ("c. 1513 BCE"); or a guess, a year the user does not know but needs, written with "?" ("2000? BCE"). Its month may be a civil one or a Hebrew one. The app never rewrites a Date on its own: it changes only when the user types it or picks it, and a pick keeps the Date's Reckoning and any note beside it. A pair of Dates makes a Span. May be a range or a century ("180–100 BCE", "3rd century BCE"), when all that is known is that the moment falls within those years. A range is one Date, not a Span: it says when something happened, not how long it lasted.
_Avoid_: Timestamp, year (a year is one precision of Date); unknown Date (a guess has a value)

**Reckoning**:
Which words a Date counts its years in: the Common Era (BCE/CE, av. n. è./de n. è.) or the Christian era (BC/AD, av. J.-C./ap. J.-C.). Both count the same years; the Reckoning is the writer's choice and is kept. A Date with none is not a Date. Where the user has not chosen one, the app writes the Common Era.
_Avoid_: Era (a stretch of time; see Period), era style, calendar (the civil and Hebrew months are calendars)

**Span**:
The stretch between a pair of Dates: a Person's lifespan, an Event's or a Journey's duration. One concept whichever it is, carried by two Date Properties whose names differ by what the Span is of — a Person is `born` and `died`, an Event, a Journey and a Place `start` and `end`. A Span is recognised, never declared: the user writes two Dates and the app sees the Span in them, so there is nothing named "span" to fill in. Recognised on any page that carries such a pair, so a Person with a reign has that Span too; each kind of page only *suggests* the pair conventional for it.
_Avoid_: Lifespan or duration (both are what a particular Span is of, not a second term), period, range, interval

**Property**:
A named, typed value on a document's front matter, such as a Place's latitude or a Person's `born` Date. Its name is the user's own words, kept as they typed them ("anointed king", "entrée à Jérusalem"); two names differing only in case or accents are the same Property. A property name means the same thing and has the same type everywhere in the Vault; the user chooses the type once, the first time the name is used. Types: text, number, Date, calendar date (today's world), link, list, checkbox.
_Avoid_: Field, attribute, metadata (Source metadata is a set of Properties), key (that is how the file stores the name)

### Kinds of page

**Writing**:
A page whose body is the point: a Note, a Clipping or a Composition. Opens in the editor.
_Avoid_: Document (every page is a document), content page

**Hub**:
A page that gathers what points at it: a Source or any Subject. Opens as a view (metadata, Clippings, reading trail, mentions, backlinks); its body is an optional "About" the user may fill or ignore. A Source's Hub is where its Clippings are read, since a Clipping belongs to its Source in a way that a Note merely citing it does not.
_Avoid_: Index page, landing page, entity page

**Dashboard**:
A page the user builds for one study, out of cards that each show what the user chose: an article, someone's life, a war. Put together while studying and opened again later. It shows things and never suggests any.
_Avoid_: Home (the view the app opens on), Diagram (a Composition's own arrangement), Screen

**Card**:
One box on a Dashboard, of one kind, with its own title and its own choices. Empty until it is set up.
_Avoid_: Widget, tile, panel

### Where things live

**Vault**:
The folder that holds every document as a markdown file. The user owns it; the app is an index over it. Obsidian opens the same folder. A Vault knows its own name and carries an identity of its own, so that two of them can never be mistaken for each other: a Device may hold several and the same Vault may sit at a different path on each Device. On a phone the Device chooses that path from the Vault's name, and chooses somewhere the user can reach with their file manager, so the folder is never hidden from the person who owns it.
_Avoid_: Library, workspace, database

**Vault id**:
What makes a Vault itself rather than whatever folder it happens to sit in. Written once when the Vault comes into being and never changed, so a Device joining one can refuse a folder that already holds another. A Vault that predates ids is given one the first time it is opened.
_Avoid_: Folder name, path (both change per Device and per whim)

**Folder**:
A folder the user makes inside Notes or Compositions to arrange them, nested as deep as they like. Arrangement only: a Folder means nothing, so nothing but the sidebar reads it; what a document is about is said by its Tags and Mentions. Not a Shelf, which arranges Sources by kind.
_Avoid_: Collection, Category, Notebook, Group

**Known Vault**:
A Vault this Device holds: its name, its id, and where it sits here. The user adds one by making it or by joining it, and removes it deliberately; it is what the Vault switcher lists. Not a history of what was opened lately, which is why opening something else can never push a Vault out of the list.
_Avoid_: Recent, workspace list

**Device**:
One installation of the app on one machine or phone. Each Device writes its own sync snapshots into the Vault and reads the others'; merging happens on the Device, never in the cloud.
_Avoid_: Client, node, peer

**Pairing**:
Making two Devices trust each other for one Vault by scanning or pasting an Invite, then approving the newcomer on an already paired Device. Done once per Device per Vault; afterwards the Devices sync directly whenever both are online.
_Avoid_: Linking, connecting, registering

**Invite**:
The QR code or short text code a paired Device shows so another Device can request to join a Vault. Single use and short-lived: it lapses after 15 minutes, once a request it brought has been answered, or when revoked. Joining still needs approval.
_Avoid_: Ticket, token, key

### Things the user does in the app

**Home**:
The view the app opens on: recent documents, a quick-capture box, and Compositions in progress. Not a document, and not a Dashboard. Home's quick capture is for a thought that belongs to no Source; the same box on a Source's page keeps a passage from the work being read.
_Avoid_: start page, landing

**Timeline**:
The view that lays every dated thing along the Bible's chronology: Events, and each Subject that carries a Date, in rows grouped by kind. Zooms from millennia to a single year, and narrows to the Lanes worth seeing by type, Tag, Property name, title, or what the current zoom covers. A single Subject can also be hidden by hand. Hidden Lanes are listed in the Timeline's Filter to bring back, and each Device remembers its own for each Vault.
_Avoid_: Chronology (that is the subject matter), history view, Gantt

**Period**:
A stretch of the Bible's chronology the reader narrows to, shared by the Timeline and the Map: set it on one and the other shows the same years. Setting one on the Timeline also moves the view there; moving the view never changes the Period. Whatever overlaps the Period is shown; whatever lies wholly outside it is not. Narrowing to Places as well ("prophets in Judah, 640–580 BCE") keeps only what is in those Places, a region taking in every Place inside it. A Person or Event with no Date lies outside every Period; a Place with no Span lies inside every one, and a Place's Span missing one end runs on without limit that way. Anything else with a single Date counts at that Date alone: a Person with only a death year is in a Period only if it holds that year.
_Avoid_: Era, epoch, range, time filter

**Lane**:
One line of the Timeline given to one thing: the Events Lane on top, holding the Events shown on everyone's Timeline, and the Lane of the Subject the reader picked, carrying its own Dates and every Event naming it. Subjects not picked are drawn as bars sharing packed rows. A Person's row also carries the Person's other Dates and the Events shown only on that Person's Lane. A Subject's Hub shows its Lane in miniature.
_Avoid_: Track, swimlane, row (a row is shared by several Subjects)

**Overview strip**:
The narrow band above the Timeline showing every year the Vault's Dates cover, with the years on screen marked as a window the reader can move and resize. It never changes with the filters.
_Avoid_: Minimap, scrollbar, slider (the Map's Period slider sets the Period; the strip only moves the view)

**Cluster**:
Marks on the Timeline, or pins on the Map, that fall too close together to draw apart, shown as one carrying how many it stands for. Zooming or opening it reveals the members. Spans are never Clustered.
_Avoid_: Group, bundle, stack

**Pick**:
Choosing one Subject or Event on the Timeline to look at it in place: a Subject's whole Lane, or an Event with who was alive then. A pick hides nothing and changes no filter.
_Avoid_: Selection, focus, filter

**Candidate**:
A document that shares a Tag or a Passage with a Composition, or that cites a Source the Composition is drawing on (or one of its parts), and is not yet Mentioned by it: material the writer might still pull in. Once the Composition Mentions it (inline, as an Embed, or as a Tag) it stops being a Candidate and counts as used. Placing it on the Composition's Diagram does not: the Diagram is where nothing is committed yet, so a Candidate there is marked as on the Diagram and stays a Candidate.
_Avoid_: Suggestion, related, recommendation

**Diagram**:
A spatial arrangement of the material for one Composition: the writer's own bubbles, documents from the Vault, and labelled groups, laid out by hand. Where a talk is thought out before it is written. Every Composition may have one, stored beside it as a JSON Canvas file that Obsidian opens as a canvas of its own.
_Avoid_: Board (the older word, which remains the name in files and code), Canvas (that is the file format on disk), Mind map, Map (that is the Places view), Whiteboard

**Diagram excerpt**:
The few lines of a document's own text shown on the card that stands for it on a Diagram: a Clipping's quote, a Note's opening line, or the section a card points at. A snapshot taken when the Diagram is read, not a live view — a Diagram never renders the documents it holds. A Hub with nothing to quote shows how many documents mention it instead.
_Avoid_: Embed (that is live, and belongs to Compositions), Preview, Summary, Snippet

**Delivery view**:
The full-screen view a Composition is given from: its text, its Diagram, or both side by side where the screen fits them, with a timer and nothing else. Nothing in it can be edited, and nothing in it navigates away: a Passage, a link or a card on the Diagram opens over the view rather than leaving it. The timer counts down from the Composition's duration when it has one, and up from zero when it does not.
_Avoid_: Presentation mode, presenter view, slideshow, teleprompter

**Map**:
The view that plots every Place with coordinates, and draws Journeys as routes through their Stops. Narrows to the Places worth seeing by Tag, title, the Book they are mentioned in, and whether anything mentions them at all. Each pin's shape shows its Place's kind, except a region, which is an area rather than a point and is shown by its Border, or by its name alone when it has none. Narrows to a Period as well, which the Timeline shares. A pin's colour answers a question the reader picks — kind (the default), Tag or Book — except that a Stop on a Journey being drawn wears the route's colour. Is drawn as one of two map types, Atlas or Topographic, the reader's choice on each Device. A click on a pin, or on a region's name, opens a card about its Place over the Map; its Hub is a second step. So does a click on an Event's mark in a Period, with that Event highlighted on the card.
_Avoid_: Atlas, Globe, Geography view

**Border**:
The drawn outline of a region Place: the land it covered. A region's Border does not change over time; when the land changes hands it becomes another Place with its own Span and Border, as the Kingdom of Judah and the Roman province of Judea are two Places. A Place lies inside a region when it lies within that region's Border. A Border may start as a rough one that comes with the app, which says about where the region was and not where its edge ran; editing it makes it the user's own.
_Avoid_: Shape, polygon, outline, territory

**Merge**:
Making one Place of two that are the same place: the kept page takes the other's text, Tags and names, and what linked to the other links to it. Always started by the user, and shown before it is written.
_Avoid_: Combine, deduplicate; a sync merge (that joins edits of one document)

**Pane**:
One of the side-by-side places a document is open in within a window, so two documents can be read or written together. Each Pane goes back and forward on its own; the side panel, the Command Palette and Back follow the Pane last used.
_Avoid_: Split, tab, column

**Window**:
A separate window of the app on a desktop Device, with its own Panes. The same document may be open in several Windows and Panes at once, and they always show the same text.
_Avoid_: Instance, view

**Tab**:
What is open together in a Window on a desktop Device: one page, or two Panes side by side. A Window can hold several and shows one at a time. Kept on the Device, never synced.
_Avoid_: Pane (one side of what a Tab holds), Window, Dashboard (which is kept in the Vault)

**Command**:
A named action the user can run from the Command Palette ("New Clipping", "Toggle Source mode", "Go to Graph"). Commands may also have a keyboard shortcut; the shortcut is a way to run the command, not a separate thing.
_Avoid_: Action, verb, hotkey

**Command Palette**:
The single search box that finds documents by default and runs Commands when the query starts with `>`.
_Avoid_: Quick switcher, launcher, omnibox

**Tutorial**:
A short explanation of one feature, in the app's language, opened from the views where that feature is used or from the Command Palette. Every Tutorial ends by having the user do the thing once, for real in their own Vault, so they leave having used the feature rather than read about it. A step may add to what the user has or create something new, saying so; it never changes what the user already wrote. Setting up sync is a feature like any other, so its Tutorials are Tutorials too, with a variant per platform.
_Avoid_: Help page, guide, walkthrough, docs

**Live Preview**:
The default editing mode: markdown syntax is hidden and rendered except on the line being edited. The text underneath is unchanged.
_Avoid_: WYSIWYG, rich text, rendered mode

**Source mode**:
The editing mode that shows the raw markdown of a document exactly as stored.
_Avoid_: Raw mode, text mode, code view

**Appearance mode**:
Whether the app shows the light or the dark side of the active Skin, or follows the operating system's setting.
_Avoid_: Theme, colour scheme, dark mode (that is one value of it)

**Skin**:
A named, shareable look for the app: colours and typography for a light side and a dark side, either of which may be left to the default. A Device holds several and wears one at a time. The built-in Skin cannot be edited; editing it makes a copy.
_Avoid_: Theme (that word belongs to Concept), Style, Palette

**Skin gallery**:
The list of community Skins accepted into the Synesis repository, browsed from Settings when the user opens it and installed into the Vault from there. Only Skins submitted and merged there appear; a Skin from anywhere else comes in by Import.
_Avoid_: Theme store, marketplace, community themes

**Text scale**:
How large this Device draws text, as a percentage applied on top of the active Skin's sizes. Set per Device, because it is about the screen and the reader's eyes rather than the look.
_Avoid_: Zoom, font size (that belongs to the Skin)

**Reading mode**:
A lock on a Writing that stops it being edited, whichever of Live Preview or Source mode is showing. Nothing can be typed, and a phone's keyboard never comes up; the title, Tags and Properties are fixed. Links, Passages and Embeds still open, the text can be selected and copied, and a checkbox can still be ticked, so a checklist stays usable. A Diagram opens for reading too, rather than for arranging. Set once per Device and kept, since a phone is mostly for reading and a desktop for writing.
_Avoid_: Read-only mode, Reading view, locked mode
