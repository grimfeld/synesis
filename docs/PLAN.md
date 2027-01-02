# Synesis — Design Plan

Outcome of the grilling session on 2026-09-08. Vocabulary is defined in [CONTEXT.md](../CONTEXT.md); hard-to-reverse decisions are in [docs/adr](./adr). This document is the shared understanding; nothing below is built yet.

## 1. What it is

A local-first, Obsidian-style note-taking app for Bible study. The user reads Scripture, meditates, writes Notes, keeps Clippings from Sources, and composes talks. Every document links to every other; Scripture references are detected automatically and become links to Verse pages. The vault is a plain folder the user owns.

## 2. Non-negotiables

- **Local-first.** Files on device. The app is an index over a folder.
- **Obsidian-compatible vault** (ADR 0003). Plain markdown, `[[links]]`, `#tags`, `![[embeds]]`, YAML frontmatter. No custom syntax. Obsidian is the fallback client everywhere.
- **Conflict-free sync** (ADR 0001). CRDT per-device change logs; markdown files are the materialisation. Transports: the user's cloud folder and Pairing, both free. No paid tier (ADR 0021): the hosted blob store once planned here is dropped.
- **Never rewrite the user's text.** Detected Passages are decorations, not edits.
- **Open source.** App under MIT or GPL, sync server under AGPL.

## 3. Document model

| Type | Who creates it | Notes |
|---|---|---|
| Note | user | the core unit; may cite one Source |
| Clipping | user | verbatim excerpt; must cite exactly one Source; carries a Locator |
| Composition | user | hand-written talk/content; may Embed Clippings; never contains copied Notes |
| Source | user (URL-enriched) | unit you cite; may nest under a parent Source; identified by URL when it has one |
| Book / Chapter / Verse | pre-seeded | file materialises on first Mention |
| Place | user | has coordinates (gazetteer lookup, click-to-set override) |
| Person (`character`) | user | may carry Date Properties (`born`, `died`, ...) |
| Concept | user | |
| Event | user | has `start` and optional `end` Date; names its Place and People via link Properties |
| Journey | user | has `start` / `end` Dates; names its Stops in order via a `places` link-list (ADR 0010, §19) |
| Translation | user | a text of the Bible in one language; `start` / `end` Dates, a `language`, an `original_text` mark (ADR 0037, §60) |

Links: a **Mention** is any link between documents. Scripture Mentions are auto-detected and resolve a Passage to its Verse set (ADR 0002). All other Mentions are explicit, either inline `[[Paul]]` or as a Tag `#Paul`; both are the same link. Any document is taggable; any Tag names a document.

Every file carries a ULID `id` in frontmatter; the CRDT and index key on it. Two files never share one: a copy that brought its original's `id` along (duplicated in Finder or Obsidian) gets a fresh one written in its place, the original being the file the index already knew (#63). `type` in frontmatter is the truth; folders are only a default.

## 4. Vault layout

```
Vault/
  Notes/  Clippings/  Compositions/  Sources/
  Scripture/John/John 3/John 3.16.md     (aliases so [[John 3:16]] resolves)
  Places/  Characters/  Concepts/  Events/  Journeys/  Translations/
  Dashboards/<name>.md  + <name>.dashboard.json   (its cards, §59)
  .bible-study/properties.json           (Property schema, ADR 0006)
  .bible-study/sync/<device-id>/         (CRDT snapshots, one per changed document; ignored by Obsidian)
```

The search index and local CRDT state live in the app data directory, per device, not in the vault.

Files are named in English. UI is localised (English and French in alpha, built for more). Verse identity is language-neutral: 66-book canon, standard English / NWT versification. Vocabulary: Hebrew-Aramaic Scriptures and Christian Greek Scriptures.

## 5. Scripture detection rules

- Detect only when a chapter number is present ("Ro 8:38", "Acts 20", "Rev. 15"). Bare book names need `[[Acts]]`.
- Accept common English, Watchtower-standard, and French abbreviations and punctuation ("Jn 3,16"). Parser = language-neutral core + per-language tables.
- Contextual "v. 17" only after an explicit Passage in the same section (since the last heading, across blank lines); a heading ends the context, and an inferred Passage is never the context for another. Shown with a distinct underline.
- Ranges, including cross-chapter, expand to every Verse. Whole-chapter and whole-book Mentions expand too.
- Detection runs in Clippings as well as Notes and Compositions.
- Display collapses a Mention to the coarsest covering unit ("via Romans 8"). Graph defaults to Chapter nodes with a toggle to Verse level.
- No Bible text in the app, structure only.

## 6. Architecture (ADR 0004)

- **Tauri 2**, targets macOS, Windows, iOS, Android.
- **Rust engine:** vault watcher, markdown + Passage parser, SQLite index (search, backlinks, graph, coverage), CRDT (Loro or Automerge), sync transports, external-edit reconciliation on launch.
- **React + TypeScript + Tailwind + Vite** UI with an in-memory mirror of the index; never touches files directly.
- **CodeMirror 6** live-preview editor.
- **Leaflet or MapLibre** map view. *Decided (issue #418):* MapLibre GL JS for the Map view, for continuous zoom; the small maps followed in #412's part 3 (#431).
- Engine API vocabulary: get document, replace body, links to, search, subscribe to changes.

## 7. Alpha scope

Platforms: all four, with folder-transport sync (iCloud container on Apple, user-chosen folder elsewhere). Hosted and self-hosted sync come after folder sync is proven.

> **Amended (2026-10-13).** The iCloud container is now real. Until 0.0.19 the iPhone's "iCloud" folder was the app's own local Documents, which never synced. Built for 0.1.0 ([ADR 0022](adr/0022-vaults-sync-through-synesis-own-icloud-container.md)):
> - The iOS app holds the ubiquity container `iCloud.tech.grimfeld.synesis` (entitlements in `src-tauri/ios/Synesis_iOS.entitlements`, written into the generated Xcode project by `npm run ios:post-init`), and `src-tauri/Info.ios.plist` publishes its `Documents` folder to iCloud Drive as **Synesis**. The shell resolves it with `NSFileManager URLForUbiquityContainerIdentifier` on a background thread (`src-tauri/src/icloud.rs`, objc2-foundation); unavailable (signed out, iCloud Drive off) means the wizard says so and the Vault stays on the iPhone.
> - The Mac finds the same folder at `~/Library/Mobile Documents/iCloud~tech~grimfeld~synesis/Documents`, and Windows at `iCloudDrive\iCloud~tech~grimfeld~synesis`, offered before plain iCloud Drive. Vaults sit directly in it, each named after itself.
> - iCloud evicts files and leaves `.name.icloud` placeholders (`engine::cloud`). An evicted document stays indexed, is never written over, renamed or deleted, and its name stays taken; remote merges onto it wait until it is back; an evicted sync snapshot is not overwritten (the publish waits), and an evicted `vault.json` is never replaced by a new identity. On Apple platforms the shell asks iCloud to download every evicted item (`startDownloadingUbiquitousItemAtURL`) when a Vault opens, when the watcher sees a placeholder, and every 15 seconds, and rescans when something arrives.
> - The iOS release build links SystemConfiguration and Network, which iroh needs (`bundle.iOS.frameworks`, checked by `scripts/ios-post-init.mjs`).

Features:
1. Editor with live preview, links, tags, Passage decorations, autocomplete.
2. Backlinks panel; graph view (Chapter default); map view of Places.
3. Verse hover card: everything touching that Verse.
4. Coverage grid: 66 books × chapters shaded by how much is written.
5. Canonical (Bible-order) grouping of backlinks on Concept, Person, Place pages.
6. Candidate-material sidebar on Compositions (shared Tags / Passages).
7. Source page as a reading trail, ordered by Locator; parent Source rolls up descendants.
8. Templates per type.
9. Quick capture (Ctrl/⌘+Shift+N, only while the app has focus: an OS-wide hotkey took the chord from every other app).
10. Clipping capture: paste + URL enrichment, Source deduped by URL.

## 8. Later

- Share-sheet capture on mobile.
- Composition export (print / PDF / DOCX) with Embeds resolved and Sources cited.
- ~~Journeys on the map (ordered Places as a route).~~ Designed in §19.
- Reading-plan tracking tied to the coverage grid.
- Additional languages via contributed tables and resource files.

## 9. Dropped

Bible text, Notes copied into Compositions, resurfacing / spaced review, browser extension, genealogies, talk timer, collaboration, Daily Note / journal page, Bases (table views per type).

## 10. Assumptions made without asking

- Place coordinates: lookup from the OpenBible.info dataset with manual override.
- Inline Topical Mentions use `[[...]]` syntax; nothing but Scripture is auto-detected.
- Graph: nodes coloured by type, filterable by type, plus a local graph per document.
  **Built (2026-10-13): the local graph.** `{ kind: "graph", focus }` is the Graph view cut to one document and its neighbours, either direction, at depth 1 or 2 (`src/lib/graph.ts`), from the same whole-graph query, so there is one notion of an edge. Reached by the "Open local graph" Command and a header button on Writing and Hub pages (the Command only, on a phone's Hub). A Scripture page is drawn at its own level, where it has a node, without changing the remembered level; the document is circled and never filtered away by the type buttons.
- Search: SQLite full-text over titles and bodies, filterable by type.
  **Built (2026-10-13):** `Query::Search` takes `types`; the palette narrows by a `type:` token (`type:composition endurance`, also in the app language's names) or by the chips under the box, which only edit that token, so the query text stays the whole state as `>` already is (§12.4). Scripture is one chip for Book, Chapter and Verse pages; a chip with no words lists that kind, newest first. Logic in `src/lib/paletteQuery.ts`.
  **Built (spec #667):** an Artifact's Kept at is searched too, in its own column of the search table (`docs_fts.kept_at`), so unlinked mentions and everything else that reads the text never see it; no other fact is searched. A hit found by Kept at alone shows its words under a Kept at label (`SearchHit.field`).
- Mobile uses the same responsive UI, not a separate app.

## 11. Known risks

- The Passage parser (multi-language, contextual references, cross-chapter ranges) is the hardest and most-tested component.
- Folding external edits (Obsidian, text editors) into the CRDT is mandatory and non-trivial.
- Renames on the folder transport look like delete + create; the frontmatter `id` is what reconciles them.
- Tauri mobile share intents and signing pipelines are the least mature part of the stack.

## 12. UI revision (grilling session, 2026-09-10)

Outcome of a second session after the first alpha UI. Lifeline (`F:\WORKPLACE\SOFTWARE\lifeline`) was surveyed for inspiration; what was borrowed and what was declined is listed here so it is not re-litigated.

### Decided

1. **Home** replaces Coverage as the opening view: recent documents (by modified time), a quick-capture box (Ctrl/⌘+Enter creates a Note), Compositions in progress (edited in the last 30 days, with candidate-material count). Coverage, Graph and Map stay as views.
2. **Editor = Live Preview + Source mode** on CodeMirror 6, Obsidian's default. Off the active line: hide markers for headings, emphasis, quotes, horizontal rules, lists, checkboxes (clickable), fenced and inline code. Wikilinks, Tags, Passages and Embeds keep their decorations. Not in this round: tables. (Inline images came later as Pictures, ADR 0019: dropped, pasted or picked into any editor, About included.) Ctrl/⌘E toggles Source mode; one global setting, also a header icon and a Command. No Reading view. **The editor runs in every place the user writes prose** (spec #206): Writing pages, a Hub's About, Home's capture box, the Quick capture dialog, the New document dialog's Clipping text and a Source's capture box. One shared component, not a lighter copy: the capture boxes have the same Live Preview or Source mode, decorations and hover cards, `[[` and `#` autocomplete, editor Commands and Pictures, plus a box's own rules — Ctrl/⌘+Enter creates and Enter is a new line, a click on a link or Passage opens nothing (the text is unsaved), the box grows with its text to about 12 lines, and editor Commands act on the box while it has focus. Reading mode does not reach the boxes.
3. **Document layout**: editable title as a heading above the body (committing renames the file; Scripture pages read-only), then a Tags row of editable chips backed by the `tags` property, then the body. Typed properties stay in the right panel with Backlinks, Candidates and Reading trail. The Rename dialog goes away.
4. **Command Palette**: one palette on Ctrl/⌘K. Default mode searches documents; a leading `>` switches to Commands; Ctrl/⌘⇧P opens in command mode. Commands are declared in one registry (id, title, keywords, icon, shortcut, run) so the palette, shortcuts and menus share it. Groups this round: Create + capture, Navigate, Editor. Document/app commands later.
5. **Sidebar**: Home, views and Settings on top; then tabs **Documents** (today's list grouped by type plus the Scripture tree) and **Tags** (every Tag with counts; click lists the tagged documents). Search is palette-only.
6. **Naming**: file names are lowercase (`Characters/paul of tarsus.md`, `Scripture/John/John 3/john 3.16.md`); the app shows the title with its first letter capitalised. A `title` property is written only when the typed title carries capitalisation the stem cannot ("Paul of Tarsus"). Links resolve case-insensitively, so `[[Paul of Tarsus]]` and `[[paul of tarsus]]` are the same Mention. A case-only rename keeps the file (no " 2" suffix on case-insensitive file systems).

### Declined from Lifeline

- Properties form above the body (kept in the panel).
- Daily Note / journal page and capture-appends-to-today (quick capture keeps creating its own Note).
- Paste-first clip dialog and a Home quick-clip card (current dialog with URL metadata fetch stays).
- Bases / table views per type.
- Folder file tree as the sidebar.

## 13. Writing pages and Hub pages (grilling session, 2026-09-10)

Problem: six of the nine types (Source, Book, Chapter, Verse, Place, Person, Concept) are files whose markdown body has no purpose beyond Obsidian compatibility, yet the app opened them in the editor like a Note. Vocabulary in [CONTEXT.md](../CONTEXT.md): **Writing** (Note, Clipping, Composition) and **Hub** (Source and every Subject).

### Decided

1. **Writing pages** keep today's layout: title, tags, editor, right panel (properties, backlinks, candidates).
2. **Hub pages** open as a view, full width, no right panel. Top to bottom: (a) header card: title (read-only for Scripture), type, tags, properties editable inline; (b) type section; (c) backlinks; (d) **About**: the file body, collapsed to one muted prompt line when empty, otherwise the same Live Preview editor as Writing pages.
3. **Type sections.** Source: reading trail ordered by Locator, grouped under child Sources for a parent; header has Open URL and New Clipping from this Source. Book: chapter strip shaded by mention count plus mentions of the whole Book. Chapter: verse strip plus mentions of the whole Chapter. Verse: every mention with excerpt in Bible order. Place, Person, Concept: mentions grouped by Book; Place shows a mini-map in the header. Every Topical Subject (Place, Person, Concept, Event, Journey) shows its aliases as editable chips; Scripture pages generate theirs, and a Source has none. A Place's `modern_name` stays apart from its aliases: it says where the site is today, not another name the text links by.
4. **Lists.** Home Recent shows Writing only. Sidebar groups unchanged.
5. **Files unchanged.** A Hub is still one markdown file with frontmatter; nothing here changes the vault format (ADR 0003).

### Declined

- Hiding the body entirely (Obsidian edits would become invisible).
- Prompt templates in the body (keeps the editor-first confusion).
- Related Subjects (co-occurrence) section: later, needs an engine query.

## 14. Events, Timeline, typed Properties, Place lookup, Candidates, Versions (grilling session, 2026-09-10)

Outcome of a third session after the user tried the app. New vocabulary in [CONTEXT.md](../CONTEXT.md): **Event**, **Date**, **Property**, **Timeline**, **Candidate**, **Version**. Decisions on disk format are ADR 0005 (Dates), 0006 (Property schema), 0007 (Versions).

### Decided

1. **Event** is a fourth Topical Subject: `type: event`, `Events/` folder, Hub page, created manually, Mentioned like any Subject. Template: `start`, `end`, `place`, `characters`. Hub type section: its Date(s), Place, People, then mentions grouped by Book.
2. **Dates** are human text (`c. 1513 BCE`, `14 Nisan 33 CE`), parsed by the engine into astronomical year + precision + certainty: exact, approximate ("c.") or a guess ("2000? BCE") (ADR 0005, ADR 0025). A Date may also be a range or a century ("180–100 BCE", "c. 850–800 BCE", "3rd century BCE", "IIIe siècle av. n. è."): one moment somewhere within those years, kept as one Date with a first and a last year, never as a Span (ADR 0036). The Timeline draws it as a hatched bar to the end of its last year, with a minimum width so the hatching shows when zoomed out; it sorts from its first year, and a Period holds it when any of its years falls within. A range of days or months, or one written backwards, is refused. Unparseable Date stays off the Timeline; the Hub shows a warning.
3. **Typed Properties**, one type per name vault-wide, in `.bible-study/properties.json` (ADR 0006). Types: text, number, date, calendar, link, list, checkbox. Built-in names pre-declared. The right panel and Hub header render a widget per type; "add property" asks for a type when the name is new. The Place dialog's `lat` / `lon` become number Properties.
4. **Dated Subjects**: any Person or Place with at least one Date Property is dated. Open-ended: `born`, `died`, `anointed`, `reign_start`, whatever the user declares as `date`.
5. **Timeline view**: lanes by Subject. Events lane on top (point or bar per Event); one lane per dated Subject, ordered by earliest Date. `born` + `died` (or `start` + `end`) draw a bar; every other Date Property is a mark labelled by its name (humanized when it has no built-in label: `reign_start` reads "Reign start"). An Event is also drawn on the lane of each Person and Place it names in its `characters` / `place` Properties (body mentions do not count). Since §38, an Event naming exactly one Person is drawn only on that Person's Lane and its Place's, not on the Events Lane. An approximate or guessed end fades; see ADR 0025. Ctrl / ⌘ + wheel or a pinch zooms from millennia to a single year; Shift + wheel, a sideways swipe or a drag moves through the years, and the plain wheel scrolls the Lanes (§41); labels hide at coarse zoom. Click opens the Hub. *Superseded (§42, specs #444 and #445):* a click on a Subject or an Event picks it (an Event's card shows who was alive then, with Previous and Next); a double-click, or **Open Hub** on the picked Lane or the Event's card, opens its Hub. Sidebar view next to Coverage, Graph, Map. *Superseded (§45, spec #384):* the dated Subjects share packed rows in sections by kind, each drawn as one bar or point with its name; a Subject's other Dates and its Events are drawn in its Lane once it is picked. *Superseded for People (§58, spec #587):* a Person's row also draws its other Dates and the Events shown only on its Lane.
6. **Place lookup**: the OpenBible.info geocoding dataset (CC BY 4.0, ~1,300 names) bundled in the engine; since §40 found by other names too, and each row shows what tells it apart and the verses that name it. The New Place dialog suggests as you type; picking fills title, `lat`, `lon`, `modern_name`. The Place Hub mini-map gets "Set location" (click on map) as the override. No online geocoder: modern names are useless for ancient sites.
7. **Candidates**: a document the Composition already Mentions (inline `[[..]]`, Embed `![[..]]`, or a Tag naming it) is not a Candidate. The panel shows **Candidates** (unused) and a collapsed **Used in this Composition** list with the same shared Tags / Passages. Home's candidate count counts unused only. Notes that merely share a Tag with the Composition stay Candidates. A Composition may also draw on Sources, whose reading trail joins its Candidates (§34).
8. **Versions**: "Save version" labels the current frontier of the Composition's Loro document; stored in the document so it syncs (ADR 0007). Panel section lists Versions newest first, each openable read-only with a diff against current and a Restore (new edit). "Browse history" underneath scrubs unnamed history by time. "Duplicate as new Composition" is a separate Command for adapting a talk to a new occasion.
   **Built (2026-10-13):** `doc.duplicate` on a Composition, `Vault::duplicate` in the engine. The copy keeps the body, Tags and Properties and gets a fresh id, the title "<title> (copy)" and an empty `occasion` and `date` (those belonged to the old occasion). Its Board is copied too: a Version covers talk and Board together (§17.17), so the fork is of that whole moment. No Versions come along — a fork starts its own history (ADR 0007). Offered from the palette only, not from the Versions panel: the plan names no "duplicate this Version", and restoring then duplicating does it.
9. **Event lines** (spec #241; since §38 only Events on everyone's Timeline are on the Events Lane, so a one-Person Event draws none): every Event the Events Lane shows draws a faint vertical line at its Date from the Events Lane down through every Lane below; an Event with a Span draws a faint band in the Event colour from `start` to `end` instead, fainter than a line. Approximate Dates draw dashed, as their marks do. The lines come from the very marks the Events Lane places (after filters, the Period and the cull, each Cluster expanded to its members; `eventLines` in `lib/timeline.ts`), so lines and marks never disagree. One layer inside the plot clip, above the Lane stripes and year ticks and behind every mark, ignoring the pointer; nothing new is drawn where a line crosses a Lane. An **Event lines** checkbox in the Filter popover turns them off; it is on by default and persisted with the kinds and the cull (`timeline_event_lines` in the app settings, the `eventLines` argument of `set_timeline_filters`), but as a display option it neither counts toward the Filter badge nor is reset by Clear. *Superseded (§45, spec #384):* a line or band crosses the rows only while its Event is pointed at or picked; **Event lines** draws them all, starts off for everyone and is saved as `timeline_all_event_lines`. *Superseded (§53, spec #385):* **Event lines** is under **Display** in the row of filters, and there is no Filter badge.

### Build order

Each step ships with tests (engine unit tests, Cypress spec under `cypress/e2e/`) and demo-vault content in `examples/demo-vault` that exercises it. All six steps were built on 2026-09-10/11: engine modules `properties.rs`, `dates.rs`, `gazetteer.rs` (plus `data/gazetteer.tsv`, CC BY 4.0, see `data/GAZETTEER-NOTICE.txt`), Versions in `sync.rs`; UI `TimelineView.tsx`, typed Property rows, Set-location and Version dialogs; specs `candidates`, `properties`, `events`, `timeline`, `places`, `versions`.

1. Candidates used / unused split. Engine: `candidates` returns `used: bool`; test with a Composition that embeds one Clipping and tags one Concept. Demo vault already has "Talk on endurance" embedding a Clipping.
2. Property schema + typed widgets. Engine: read / write `.bible-study/properties.json`, expose typed Properties on `get document`; tests for defaulting, first-use declaration, re-index on type change. Demo vault gains a `properties.json`.
3. Date parser (engine, one test case per accepted form and per bug, English + French) + Event type + template + Hub section. Demo vault: `Events/` with the Flood, the Exodus, Paul in Ephesus, Jesus' death; `born` / `died` on David, Paul, Jesus.
4. Timeline view. Engine query: every dated Subject and Event with parsed years. Cypress: lanes present, zoom changes visible range, click opens Hub.
5. Place lookup. Engine: bundled gazetteer + prefix search; Cypress: type "Eph", pick, `lat` / `lon` filled; click-to-set on Hub mini-map. Demo Places lose hand-typed coordinates in favour of looked-up ones.
6. Versions. Engine: save / list / read / restore over Loro, tests including two-device sync (`crates/engine/tests/sync_two_devices.rs`). Cypress: save, edit, diff, restore.

### Found while building

- **Stale remote snapshots overwrite newer on-disk text.** `Vault::scan` imports other devices' snapshots (`apply_remote`) *before* folding the current file text into the CRDT. A snapshot never imported on this device (a foreign `.bible-study/sync/<device>/` folder, or a first open after a data-directory reset) is materialised over the file even when the file is newer, which is how the demo vault lost hand-edited Person dates. Fixed the same day: `apply_remote` now folds a file that is newer than the newest remote snapshot into the merged state (a diff over the imported text) instead of overwriting it; only a file older than the snapshot is treated as a stale copy. Import stays first so a file that already reflects remote edits does not duplicate them. Regression test in `crates/engine/tests/sync_two_devices.rs`.
- **Another Device's change landing in the wrong file.** The index can be behind the files (a rename made while the app was closed, or one whose commit a power cut lost), and another file may have taken the old name. Found 2026-12-24. A remote edit or delete now touches a file only when the file identifies itself as that document: by its `id`, or by its path for one whose YAML takes no `id`. A file that cannot say (broken YAML, an empty `id:`, not UTF-8) or cannot be read is left alone and the change **waits**: its snapshot is not imported, so an edit made here meanwhile merges with it later instead of undoing it. It waits too when the file is plainly another one but the index still has the document there: the walk of the same scan then finds the renamed file, and the change lands on it. It is tried again at every scan and import, and lands once the file is mended, readable or gone, or the document is found under another name. A file that cannot be read, moved, written or deleted after the import (a lock, a save at that moment) has its import undone and waits like the others, without holding back the changes that came with it. To make that safe, a merge lands each document in two passes: its files first, then its history and its index, one document at a time (§39.5). Indexing one document can publish a change to another (a Board's card for a renamed Note), and an import can only be undone while nothing has been published on top of it: no other document is imported and not yet kept by then. The history is saved between the two passes, so an app that stops halfway meets the change again. A path this Device cannot use (a control character, a Folder that is a link out of the Vault here, a name its disk cannot hold for the file or its Board) counts as one another document holds: the words are merged where the document already is, and its own path is put back. One change that fails never keeps the Vault from opening, and the documents that landed are announced all the same: an open Note that missed the news would be saved back over the new words (`vault::PartlyApplied`, `vault::LastKnown`, `Vault::merge_one`, `Sync::import_document`, `Sync::put_back`, `Sync::commit_imported`). `no_line_is_ever_lost_whatever_happens_on_three_devices` plays random edits and mishaps on three Devices; run more of them with `SYNC_SEEDS=500`.
- **An `id` used as a file name.** A Note's `id` names its history files (`<id>.loro`), and any text was accepted, from the user's file or from another Device's snapshot. Found 2026-12-25: an absolute path or `../` wrote a `.loro` file outside the Vault, and one no disk takes (300 characters, a NUL) stopped the Vault from opening. `document::is_usable_id` now refuses those, and the file is known by its path like one with an empty `id:`; it is never rewritten. Ids other tools write, such as `2024-01-01T10:00`, are still used. Windows takes some of those in no file name (`?`, `*`, `:`): there the Note is listed without a saved history, and Pairing doesn't send it. A file of the Vault that cannot be indexed, or whose history cannot be saved or published, is tried again by the next scan, after a restart too (`Sync::flush_unsaved`), and never stops the others, nor does a change from another Device that cannot be applied (above). An edit held back because iCloud evicted the published snapshot is kept for a later try the same way. A deletion that could not be recorded here before the app closed is lost: the other Devices keep the Note. Tests in `crates/engine/tests/note_ids.rs` and `crates/engine/tests/icloud_placeholders.rs`.
- Loro merges consecutive same-peer commits into one change by default; the change merge interval is now disabled so history can be browsed save by save. Snapshots grow slightly faster as a result.
- **A retired Device's sync folder resurrects its documents.** Second instance of the merge ADR 0014 exists for, found 2026-09-21: re-pairing a phone whose vault folder was empty brought back 84 documents that were not part of the Vault and synced them to the desktop. The Vault held two `sync/<device>/` folders for one phone (old id, new id) because nothing ever removes another Device's folder, and both `import_remote` and the pairing manifest trusted every directory they found. Pairing mirrored the dead folder onto the phone, the phone materialised documents the Vault no longer had, and `publish_missing` republished them under its new id. Fixed by making the pairing roster the authority on which folders may be read (`sync::Roster`, a blocklist so folder-synced vaults are unaffected), recording removals by device id as well as node id, and adding the operations that were missing: `Vault::leave` (take this Device out of a Vault, optionally with the documents) and `forget_device` (evict another Device, roster first, then its folder). Approving a Device lifts its retirement, so an evicted Device can be paired again — it could not before. See the ADR 0014 amendment. Not fixed: document ids are still per-Device ULIDs, so the duplicates that already exist cannot be detected automatically.

### Declined

- Fixed `born` / `died` only on People (user wants open-ended dated Properties).
- Inferring Dates by parsing every string value (replaced by typed Properties).
- Online geocoder (Nominatim): modern names, network dependency, no gain for ancient sites.
- Versions as vault files.
- Dates on Compositions / Sources joining the Timeline: those are today's calendar, a different Property type.

## 14. Onboarding and free sync (grilling session, 2026-09-12)

### Decided

1. **Onboarding is the Welcome wizard**, shown whenever no Vault is open: (1) Welcome: what a Vault is; (2) Devices & sync: "Which devices will you use?" (current one pre-ticked) -> the app recommends the one free method covering that set and shows its tutorial, the others one click away; "Only this device" skips; (3) Vault: open a Vault found in the synced folder ("synced from <device>"), create one at the suggested path inside the synced folder, or choose any folder; (4) Done: three things to try. No coach marks, no starter Note, no separate Help view.
2. **Free sync methods documented**: iCloud Drive (macOS, iOS; Apple-only sets), Syncthing (Windows, macOS, Linux, Android; any set with Android), provider desktop clients OneDrive / Google Drive / Dropbox (desktop-only sets). Git declined. Recommendation rule: Apple-only -> iCloud; contains Android -> Syncthing; desktop-only -> provider client (Syncthing offered as alternative). iOS + Android together: no free method; say so.
3. **Sync first, Vault second.** The wizard proposes a default Vault path inside the synced folder (iCloud Drive/Synesis, ~/Sync/Synesis, <Provider>/Synesis) so no Vault ever needs moving.

   > **Amended (2026-10-13).** For iCloud, "iCloud Drive/Synesis" is now Synesis's own container (iCloud Drive → Synesis on every Apple device; ADR 0022), since an iPhone app cannot reach the rest of iCloud Drive. On an iPhone the synced-folder route with iCloud creates the Vault there (`suggest_vault_path` with `method: "icloud"`), and falls back to the iPhone's Documents with a message when iCloud is unavailable. A Mac proposes the container when it exists and plain iCloud Drive/Synesis otherwise (Mac-only sets). The `sync-icloud.ios` and `sync-icloud.mac` Tutorials say which to use.
4. **Second device**: step 3 scans the suggested locations for folders containing `.bible-study/` and offers them first, labelled by the Device that created them. Each Device writes `device.json` (name, platform, last snapshot time) into its sync folder; a status query lists the Devices seen.
5. **Sync in Settings**: method, Vault path, Devices seen with last snapshot time, "Set up sync on another device" reopening the wizard's sync step; a Command "Set up sync".
6. **Tutorials** are markdown files `docs/sync/<method>.<platform>.<lang>.md` (en, fr), bundled at build time and rendered in-app; each ends with a verification step (create a Note on one Device, watch it appear on the other) and a short note on how conflicts are merged.

### Declined

- Coach-mark tour, starter "Getting started" Note, standalone Help view.
- Git as a sync method.
- Tutorials as i18n string arrays.

## 15. One-tap sync: Pairing over Iroh (grilling session, 2026-09-12)

Syncthing was judged too involved for most users. Decided: a built-in peer-to-peer transport (Iroh: Rust, encrypted QUIC, hole-punching with public relays) that mirrors each Device's `.bible-study/sync/<device>/` snapshots between paired Devices. Merge, Versions, materialised markdown and the folder methods are unchanged; the transport only moves snapshot files. ADR 0008.

### Decided

1. **Positioning**: the wizard's sync step leads with *Pair your devices* for every device set (including iOS + Android). The folder tutorials sit under *Use a folder you already sync*. Both can coexist on one Vault.
2. **Flow**: a Device that has the Vault shows an Invite as a QR and as a copyable code (~60 chars). A phone scans it (camera plugin); a desktop pastes it. The joiner requests to join; every paired online Device shows *Allow <name> to join?*; the first tap approves and the prompt clears elsewhere. The joiner shows *Waiting for approval on …* meanwhile, then receives the Vault key and member list, creates the Vault at the default path (`<home>/Synesis/<vault name>`), downloads every snapshot and opens.
3. **Trust**: the Invite carries the showing Device's node id, a relay hint and an invite secret; it stays valid until revoked, and joining always needs approval. Membership changes (join, remove) are gossiped to all peers.
4. **Scope**: Pairing is per Vault. Each Vault has its own member list and Invite.
5. **Relays**: Iroh's public relays by default (encrypted packets only, nothing stored); a custom relay URL in Settings for self-hosters. No hosted store will follow (ADR 0021).
6. **Background**: on desktop, closing the window leaves a tray / menu-bar icon that keeps syncing; *Quit* stops it; a setting turns this off. Mobile syncs while the app is open.
7. **Removal**: from any Device, Settings → Sync → Remove. Gossiped; peers refuse that node id from then on. Its published snapshots stay in history. Revoking the Invite is the same action on the Invite. Key rotation: later.
8. **Live**: every save publishes the changed snapshot to every connected peer immediately; a reconnecting Device catches up from whoever is online. No re-pairing ever, except after a reinstall.

### Declined

- One-time, 10-minute Invites with auto-accept (chosen: durable Invite + approval prompt).
- Per-Device pairing covering all Vaults.
- Same-network-only sync without relays.
- Key rotation on removal (later).

## 16. Timeline filters and Hub mini-timeline (grilling session, 2026-09-12)

The Timeline works but crowds on both axes: one Lane per dated Subject means endless vertical scroll in a grown Vault, and marks on a Lane collide horizontally because zoom only moves the x-axis. New vocabulary in [CONTEXT.md](../CONTEXT.md): **Lane**, **Cluster**.

### Decided

1. **Five filters**, AND across them, OR within each: **type chips** (event / character / place / concept, the `ToggleGroup` GraphView already uses), **viewport cull** (a Lane renders only when one of its marks falls in the visible range), **title search**, **Tag chips**, and **Property-name chips** (`born`, `died`, `reign_start`, …). Property filtering applies *before* span pairing, so filtering to `born` alone breaks a `born`/`died` span back into a point.
2. **Viewport cull is a toggle, default on.** It makes zoom do double duty: narrowing to 33 CE collapses the Vault to the Subjects alive then. Lane order stays globally sorted by first Date, so culled Lanes leave no gap and survivors never jump past each other while panning. The toggle is the escape hatch for a Lane that vanishes mid-drag. *Superseded (§45, spec #384):* it is "Only rows in view", and leaves out whole rows, so what stays never moves to another row. *Superseded (§53, spec #385):* it is **Only what's on screen**, under **Display**.
3. **One filter popover** with an active-count badge, plus the search box inline in the header where width allows. Tag and Property chip lists are unbounded, so a wrapping bar would be three rows tall; a popover also survives `GUTTER_NARROW` on a phone. The cull toggle sits in the popover but does not count toward the badge, which counts user-added restrictions only. *Superseded (§53, spec #385):* one row of filters, each active one written out with its own ✕, and no badge; the search goes to a match and hides nothing.
4. **Empty result gets its own state**, naming the active filters with a "clear filters" button. Reusing `no_timeline` would claim the Vault holds no dated things.
5. **Persistence splits** along the `graph_level` precedent: the cull toggle and type chips persist through engine settings; Tag chips, Property chips and search are session-only, because a Tag renamed in the Vault would otherwise silently hide everything with no way to see why. All five live in the app store rather than component state, so the Timeline -> Hub -> back round-trip keeps them.
6. **Label collision**: per Lane, skip a label overlapping the last drawn, spans before points and earliest first, so which label survives does not depend on frontmatter order. This replaces the blanket `LABEL_MAX_SPAN` cutoff, which is removed — a few labels that fit beat none. *Superseded on the main Timeline (§45, spec #384):* a row shows each Subject's name only; labels are read on the picked Lane (§42.3). The Hub's small Timeline keeps this rule.
7. **Clusters**: points within 14px (mark diameter plus a gap) merge into one mark carrying a count; spans never Cluster, since a bar's width is the thing it shows. Click zooms to the Cluster's extent, hover lists the members, and on touch a tap opens that list with a "Zoom to these" button. The list is not optional: two People born "c. 1513 BCE" never separate under zoom, so a zoom-only Cluster would be a trap.
8. **Hub mini-timeline** on any Subject with at least one parsed Date — Person, Place, Concept and Event alike. One rule the user can learn, matching how the Timeline already picks Lanes without special-casing Person. Notes and Sources stay out (§14 Declined: their dates are today's calendar).
9. **Mini content is the Subject's own Dates plus the Events naming it** — what `DatesSection` already fetches, and the same Lane the Timeline builds. Two Lanes: own Dates above, Events below; an Event's own Hub collapses to one. Static: no zoom or pan, because a wheel-zoom inside a scrolling Hub hijacks the page. Extent is the content plus 6% padding, reusing the main view's degenerate-range padding. Labels off except the span bar. The existing Dates and Events text lists stay — they carry the unparseable Dates no timeline can show.
10. **"Open in Timeline"** on the mini's header sets the range to the Subject's extent and prefills search with its title. A soft scope, so "who else was alive then?" stays answerable; a hard one-document filter would show a single Lane and be useless. *Superseded for a Subject (§42, spec #444):* it picks the Subject and moves to its years, and leaves the search and every filter as they were. *Superseded for an Event too (§42 item 15, #452):* it picks the Event and moves to it.
11. **Filtering stays client-side.** `timeline()` keeps returning every parsed Date and all five filters run in JS: one person's Vault is ~1500 rows at worst, and a round-trip per search keystroke would be slower than filtering in memory.
12. **One new engine command, `timeline_tags()`** -> `(doc_id, tag)[]` over dated documents, mirroring `event_links()`. `DocSummary` is left alone; adding `tags` there would grow every query in the app to serve one feature. The Tag chips offer only Tags present on dated documents, so a chip can never match nothing.
13. **`src/lib/timeline.ts`** takes the shared core — `buildLanes`, `yearOf`, `formatYear`, scale projection, collision skipping, Clustering — leaving `TimelineView` and `MiniTimeline` as thin SVG shells. That logic needs no engine, so it is Vitest territory (`npm run test:unit`), tested once rather than through two views.

### Build order

Each step ships with tests and demo-vault content that exercises it.

1. Extract `src/lib/timeline.ts`: move `buildLanes` / `yearOf` / `formatYear` with no behaviour change, Vitest covering what they already do. Green before anything else.
2. Label collision and Clusters as pure functions in that module (Vitest: overlap, span priority, identical Dates), then wired into `TimelineView` with the Cluster hover card and click-to-zoom.
3. Engine `timeline_tags()`: query, Rust test, Tauri command, `api.timelineTags()`.
4. Filter state in the store, plus the popover: five controls, AND / OR, empty state, the persistence split. Cypress: each filter narrows Lanes, the badge counts, clear-filters restores. *Superseded (§53, spec #385):* on the Timeline there is no badge; each active filter is written out in the row.
5. Viewport cull: the toggle and stable ordering. Cypress: zoom in and Lane count drops; toggle off and they return.
6. `MiniTimeline` and the Hub section: two Lanes, static, "Open in Timeline". Cypress: a Person Hub shows it, a mark opens its document, Open-in-Timeline lands with search prefilled. Check the demo Vault's David / Paul / Jesus and four Events exercise Clustering, and give a Place `founded` / `destroyed` if none has Dates.

### Amendment: hidden Lanes (spec #240, 2026-11)

14. **A Subject's Lane can be hidden by hand**: a hide button in its gutter (never on the Events Lane), and a **Hidden Lanes** section in the Filter popover with a Show per Subject and a **Show all**. Hiding drops the Subject's own Lane only; Events naming it stay on the Events Lane and on other Lanes. Since §38, an Event shown only on its People's Lanes goes with a hidden Person Lane, staying on its Place's Lane if that shows. Some Lanes hidden counts as one filter in the badge, and **Clear** brings them back. "Open in Timeline" un-hides the Subject it opens. *Superseded (§42, spec #444):* it picks the Subject instead and keeps its Lane hidden; the pick shows it. An Event's Hub still brings back the Lanes of the People it shows on. *Superseded (§45, spec #384):* the margin and its hide button are gone; a Subject is hidden with **Hide** on its picked Lane, and Filter still lists it under **Hidden Lanes**. *Superseded (§53, spec #385):* the row's **N hidden** entry opens the list.
15. **Hidden Lanes persist on this Device, per Vault**: `timeline_hidden_lanes` in the app settings maps a Vault id (ADR 0014, not the path) to document ids, set with its own command `set_timeline_hidden_lanes` because it belongs to one Vault, unlike the kinds. Ids survive a rename, so the §16.5 reason for keeping Tag chips session-only does not apply, and the badge and the Hidden Lanes list always show what is hidden. An id with no document is ignored when shown and dropped at the next save; forgetting a Vault drops its list. Not in the Vault: hiding a Lane is a personal viewing choice. *Superseded (§53, spec #385):* there is no badge; the row's **N hidden** entry opens the Hidden Lanes list.
16. **The inverse of the declined pin list**: a hide list costs nothing to maintain, because you only touch the Lanes you do not want, while a pin list has to name every Lane you do.

### Declined

- **A pin list** of hand-picked Subjects: it needs a persistence decision of its own and users rarely maintain one. Tags already do the job and live in the Vault.
- **Mentioned-by and mentions-Passage filters**: relational queries are the Graph's job, and they would turn the filter popover into a query builder.
- **Contemporaries on the mini-timeline**: that is the Timeline. The Hub's job is the one Subject.
- **Reusing `TimelineView` behind a `mini` prop**: the mini has no gutter, axis, filters, header or pan, which is four `if (mini)` branches through 500 lines.
- **Engine-side filtering**, **`tags` on `DocSummary`**, **Notes and Sources on the Timeline**.
## 17. Boards: a mind map per Composition (grilling session, 2026-09-13)

People preparing talks want to arrange their material spatially before writing prose. New vocabulary in [CONTEXT.md](../CONTEXT.md): **Board**.

> **Renamed (#582):** a person now reads **Diagram** (French **Diagramme**) wherever this section and §22 say Board, so that "Tableau" is free for the Dashboard. Files, stored fields, Command ids and the code keep "board"; the text below keeps the word it was written with.

Disk format is [JSON Canvas 1.0](https://jsoncanvas.org/spec/1.0/), the open spec Obsidian uses for `.canvas` files (ADR 0009).

### Decided

1. **A Board is a free-form canvas**, not an outline mirror of the Composition's headings and not a filtered Graph. The job is the thinking done *before* there is prose, so it needs its own surface and its own state.
2. **JSON Canvas**, one file per Composition: `Compositions/talk on endurance.canvas` beside `talk on endurance.md`. The deciding argument is the fallback-client promise (ADR 0003): every other storage option shows coordinate soup or nothing in Obsidian, while a `.canvas` opens there as a working canvas. The format also gives `file` nodes a `subpath` (`#Heading`, `#^block`), which is a Clipping or a Note section on the Board without inventing anything.
3. **One Board per Composition, paired by path.** Boards are not a document type: JSON Canvas has no root metadata slot, so a canvas cannot carry the ULID every other file does (§3), and a standalone Map type would fall back to identity-by-path — the exact problem the frontmatter `id` exists to avoid (§11). Pairing sidesteps identity altogether.
4. **Merged as a Loro map inside the Composition's existing `LoroDoc`**, a `canvas` container beside `body` and `meta`. Node-id-keyed, so two Devices dragging two different nodes both win; concurrent edits to the *same* node fall to per-key LWW, which is right for a coordinate. One snapshot, one delete path, one Version covering talk and Board together. A text CRDT over JSON would interleave into invalid files; last-writer-wins over the whole file would drop a Device's work and break the conflict-free non-negotiable (§2).
5. **Node types: `text`, `file`, `group`.** No `link` nodes — an external URL is a Source. `group` earns its place because labelled sections are what turn a scatter of ideas into a talk.
6. **Board refs are indexed apart from prose links**, via a `kind` column on `links`. `candidates` filters to prose only, so placing a Candidate on the Board (by its button in the Candidates panel, or a Material drawer row; nothing is dragged onto the Board) does not mark it used — §14.7 defines used as committed to the talk, and the Board is where nothing is committed yet. The Candidates panel gains an "on the board" state between unused and used, and a referenced document's Hub gains a "Boards" line, so material placed on a Board is visible from both ends.
7. **Editing**: pan, zoom, create / drag / select / delete / edit nodes, draw edges, create groups, multi-select with marquee, edge labels, colors, resize. No auto-layout: arrangement by hand is the entire point. No group auto-move: JSON Canvas has no parent field, membership is geometric only, so a group is an honest visual backdrop.
8. **Preserve unknown fields.** Hard requirement, not a nicety. The spec is silent on unknown keys and Obsidian round-trips them, so anything Synesis parses and does not keep is destroyed the moment the user touches the Board here. Keep the raw JSON per node.
9. **UI is a tab on the Composition** ("Talk" / "Board"). A tab is discoverable where a third editor mode behind a shortcut is not, and Live Preview / Source are two views of one text (§12.2) while a Board is different content in a different file. The Board sizes from its container and the tab lives in the store rather than the route, so the later split pane (talk left, Board right) is not foreclosed.
10. **Material arrives** three ways: palette search on the canvas, a Candidates drawer on the Board, and a button on the Candidates panel. The drawer is what makes this Synesis rather than a generic canvas — the app already knows which material shares Tags and Passages with this talk.
    **Built (2026-10-13): the Candidates-panel button.** "Place on the Board" beside each unused Candidate (not while Reading mode is on). When the Board is on screen beside the talk the card goes through it (`src/lib/activeBoard.ts`), since a Board saves whole and a write behind its back would be overwritten by its next save; otherwise the Board is read, the card placed to the right of the content (`placeDocument` in `src/lib/board.ts`) and written, and the save announced so the Candidate moves to "On the Board". A document already on the Board is not placed twice.
11. **Typed `[[links]]` in a `text` node are ordinary Mentions; dragged `file` nodes are Board refs.** A known rough edge, accepted: the alternative is markdown meaning different things in different files. What you typed is a claim, what you dragged is a reference.
12. **`file` nodes render as card plus excerpt** — a Clipping shows its quote rather than its made-up title, a Note its first line, a Hub its type and mention count, and a `subpath` node that section. No live embeds: a renderer per node will not survive a forty-node Board, and body text is unreadable at the zoom where a Board is useful.
    **Amended (2026-09-15): specified but never implemented; now built, and as one rule rather than four.** The card's excerpt slot shipped empty — `excerptFor` returned the subpath or nothing at all, so an imported card showed its title and the bare word "Clipping" while the hand-typed bubbles beside it carried real text. What is built now: **one rule for every type** — the first meaningful block of body text, minus a heading that merely repeats the title (the vault's house style, and the card shows the title already). That yields this section's Clipping and Note answers without a branch per type, so a new document type gets a sensible excerpt the day it is added. A `subpath` selects the section to start from and the same rule then applies; an unresolvable one shows the document's opening and **says the section is gone** rather than passing it off as what was pinned (§17.13). A Subject Hub falls back to its mention count only when its body says nothing, so a Concept page that opens with real prose shows the prose. The excerpt **replaces** the type label rather than stacking under it: on a 140px card the type is the least valuable row once there is text, though the subpath marker stays, because a sectioned card is otherwise indistinguishable from a whole-document one. Extraction lives in `crates/engine/src/excerpt.rs` (plain text, capped at 200 chars on a word boundary, no ellipsis — the card's `line-clamp` draws its own), reached through one `board_excerpts` call per Board keyed by path *and* subpath, since a Board may legitimately hold both a whole document and one of its sections. Text comes from the FTS row indexing already wrote, so nothing is re-read or re-parsed, and the UI refetches only when a *referenced* document's mtime changes.

13. **Rename rewrites paths** in every Board referencing the document, engine-side in `rename_document`. **Delete keeps the node**, rendered as missing — never silently remove something the user placed by hand, and a hole in a spatial layout is worse than a missing list row. Precedent: `unresolved_links` surfaces broken references rather than hiding them.
14. **External edits reconcile structurally**: parse the JSON, diff node by node against the map, apply. The watcher learns `.canvas`. Folding outside edits is mandatory (ADR 0003), and wholesale replace would reintroduce through Obsidian exactly the loss the map CRDT exists to prevent.
    **Built (2026-10-13):** `src-tauri/src/watch.rs` hands a `.canvas` to `Vault::fold_board_file`, which records it node by node, rewrites Board refs and reports the Composition only when the map really changed — so this app's own `write_board` is not echoed back. `vault:changed` gains `boards` (Composition ids, never in `changed`, which would read as an edit to the talk's text), and an open Board reloads on it, writing any debounced edit first. A deleted `.canvas` is not folded: the CRDT still holds the Board, as it does for a Board another Device made. Events do not reach a plain browser, so the Cypress case checks the index (`boardsReferencing`), not the redraw.
15. **Mobile is view plus light edit**: pan, zoom, long-press to move a node. No edge-drawing (fiddly by finger in every app that has tried it), no groups, no marquee. Preparing a talk is a desk activity; reviewing a Board before speaking is a phone one.

    **Amended (2026-09-14): opening a document is a mode, not a platform rule.** A toolbar toggle switches the Board between *arranging* (the default: click selects, drag moves, nothing navigates) and *reading* (a press opens the card's document, nothing moves or is selectable). The original rule — tap opens on touch, click opens on the desktop — made a card hard to pick up, because the press that selects it is the press that navigates away. It also made `file` nodes wholly undraggable: rendering one as a button marked it `data-board-ui`, which the canvas skips, so it never entered a move gesture. One mode answers both platforms, and touch gains the open gesture rather than losing one. Entering reading mode clears the selection and hides the editing tools (add, drawer, selection toolbar, delete key), so nothing destructive is reachable while reading.
16. **Fit-all on open, no viewport persistence.** A Board's shape is the point and fit-all shows it. The Timeline persists its range because that range is a query (§16.5); a Board's viewport is not.
17. **Versions cover text and Board together**, and the diff view gains a Board tab listing nodes added, removed and moved. Restore restores both, said plainly in the confirmation. A Version is a moment (§14.8); restoring half of one is not.
18. **Export** is a Command producing SVG and PNG of the Board's extent. The renderer is SVG anyway (the `TimelineView` precedent), so this is cheap. Not PDF — that belongs to the later Composition export (§8), and a Board is not a page.
    **Built (2026-10-13):** `board.export`, "Export the Board", offered on any Composition. One Command, the format picked in the save dialog by extension, as the toolbar button already did. The picture is drawn from the Board on screen, so from the talk the Command switches to the Board and waits for it to mount (`src/lib/activeBoard.ts`, where a loaded, editable Board registers itself).
19. **A `text` node is the editor, and renders at rest** (spec #207, closing the open question on Passage detection). A bubble at rest is the shared editor, locked: its markdown rendered as in Live Preview, Pictures drawn, and a click on a link, Tag or Passage opening it as on a Writing page (in the Delivery view, over the view). A double-click edits it in place with the editor's writing help (`[[` and `#` autocomplete, Passage decorations with hover cards, the editor Commands); blur or Escape hands the text to the Board's debounced save, and the Board's keys stand aside meanwhile. A Board opened for reading renders and opens, and edits nothing. Passages in a bubble are **detected for decoration only, never indexed**: the `.canvas` is not a body the engine scans for Passages, and a typed `[[link]]` stays an ordinary Mention (11).

### Build order

Each step ships with engine tests, a Cypress spec, and demo-vault content that exercises it.

1. **Engine: canvas model and the Loro map.** Parse and serialise JSON Canvas, preserve unknown fields, add the `canvas` container to the Composition's doc, structural reconcile. Rust tests including two Devices dragging different nodes concurrently and an Obsidian-style external edit folded in.
2. **Engine: indexing.** `kind` on `links`, Board refs recorded, `candidates` filtered to prose, `boards_referencing(id)`, path rewrite in `rename_document`.
3. **UI: the Board tab and canvas.** Render, pan / zoom, table-stakes editing. `src/lib/board.ts` takes the geometry — hit-testing, marquee, fit-all — as Vitest territory, mirroring the `src/lib/timeline.ts` precedent (§16.13).
4. **UI: material.** Candidates drawer, palette insert, Candidates-panel button, card-plus-excerpt rendering.
5. **Editing extras.** Multi-select and marquee, edge labels, colors, resize, groups.
6. **Mobile.** The view-plus-light-edit gesture model; `cypress/e2e/touch.cy.ts`.
7. **Versions Board diff and export.**

Demo vault: "Talk on endurance" gains a Board exercising every node type — a few `text` bubbles for its points, `file` nodes pointing at the existing Clipping and a Note, one labelled `group`, one labelled edge.

### Declined

- **Outline mirror** (the Composition's heading tree drawn as a radial map) and **scoped Graph** (GraphView filtered to one Composition's neighbourhood): both are views of existing data, and neither is the pre-writing surface the feature is for.
- **Standalone Map documents** in a `Maps/` folder: no place for a ULID in the format.
- **Sidecar JSON under `.bible-study/`** and **coordinates in the Composition's frontmatter**: both invisible or ugly in the fallback client.
- **Last-writer-wins on the whole file**, and **a separate `LoroDoc` for the canvas** (splits Versions).
- **`link` nodes**, **auto-layout**, **group auto-move**, **live embeds in nodes**, **full mobile editing**, **viewport persistence**, **PDF export**.

### Open

- Whether a Board can exist before its Composition does. Currently no: name the talk first.
- Nested groups.

## 18. Events listed elsewhere carry their Date (grilling session, 2026-09-14)

After using the Timeline for a while, an Event title on its own ("Paul in Ephesus") in a Hub's Events list, a backlink row or the palette reads as half a fact: the Date is what makes an Event an Event. No new vocabulary; [CONTEXT.md](../CONTEXT.md) already says an Event *has a Date*. This is a presentation rule, so no ADR.

### Decided

1. **Rule**: wherever an Event is listed outside its own Hub, its Date follows its title. Surfaces: a Subject Hub's Events section, Home recent documents, backlinks and related lists in the side panel, Hub mentions, the palette (title and content hits) and the link HoverCard. Not the Timeline and mini-timeline (position already says it), not Graph nodes or Board cards (their own visual language, no room).
2. **The text is the Date as written** (ADR 0005): `start`, or `start – end` when both are present, or `– end` when only `end` is. An unparseable value is still shown; the Hub already flags it. An Event with neither shows its title alone. Never normalised, never a computed year.
3. **`DocSummary` carries `start` and `end`** as two nullable strings, null on every other type, so any list can show them without a second query. §16.12 refused adding `tags` to `DocSummary` because every query would grow to serve one feature; two nullable columns for a rule that applies to every list is the opposite case, and `DocSummary` already carries `lat` / `lon` for Places and `book` / `chapter` / `verse` for Scripture.
4. **Layout**: inline after the title, muted, tabular figures; the title truncates and the Date is capped at half the row, so a long French span squeezes the title rather than pushing it out of its box. `DocLink` renders it for any Event by itself; the rows that do not use `DocLink` render the same `EventDate`.
5. **A Hub's Events list is chronological** by parsed `start`; Events whose `start` is missing or unparseable come last, alphabetically. Alphabetical order beside visible Dates reads as wrong. Other lists keep their own order (Home by recency, backlinks by their own rules).

### Declined

- A normalised year ("1513 BCE") instead of the text as written: contradicts ADR 0005 and hides precision the user chose.
- A vault-wide `event_dates()` lookup cached in the store: every list component would have to consult it; the summary is what lists already hold.
- Dates on Timeline marks, Graph nodes and Board cards.

## 19. Map filters and Journeys (grilling session, 2026-09-14)

The Map is the least-developed view: 83 lines, one query (`places()`), one layer group of identical markers, no filters and no Cypress spec. Meanwhile the engine already knows a Place's Tags, backlinks, Dates and the Events naming it, and §8 has carried "Journeys on the map (ordered Places as a route)" since the first session. Both halves are settled here. New vocabulary in [CONTEXT.md](../CONTEXT.md): **Journey**, **Stop**, **Map**. Disk format is ADR 0010.

### Decided

1. **A Journey is a fifth Topical Subject** — `type: journey`, `Journeys/` folder, ULID, Hub page, Mentioned and Tagged like any Subject. Not a derived view over Events (ordering would be inferred from Dates, and two Stops in the same year have no defined order), and not a widened `place:` on Event (an Event happens at one Place; a Journey is a course through many). ADR 0010.
2. **The route is a flat, ordered `places:` link-list**, with the About body carrying the per-leg narrative. Order of the list is order of travel. Rejected: a list of objects per Stop — legal YAML that Obsidian's property editor cannot edit, which fails the fallback-client promise (ADR 0003) on the one Property that matters most on the page. Template mirrors Event's: `start`, `end`, `places`, `characters`.
3. **Journeys are off by default and opt in per Journey**, as a chip group in the same filter popover as the Place filters. One control surface, and multi-select falls out for free — the second and third missionary journeys overlap at Ephesus and are worth seeing together. Rejected: drawing all Journeys at once (spaghetti in a grown Vault), and a single-select "active Journey" dropdown (forecloses comparison, and invents a second way to mean "show this"). *Revised (spec #544, §56):* the chips left the filters (the row's **Journeys** button since §54) for a **Journeys** button of their own in the Map's header, listing every Journey in the Period with its Dates; each still switches on and off, several at once, and one of them can be followed Stop to Stop. *Since spec #545 (§56):* a Person can be followed in the same panel from their page, but nothing about them is switched on here and no line is drawn between their Places: the Journeys list stays a list of routes the user wrote.
4. **A Journey's Hub has "Show on map"**, which sets that Journey's chip and navigates — the entry point that makes (3) discoverable. Same pattern as §16.10's "Open in Timeline". The `show_on_map` string and the `hub-map` button already exist. *Revised (spec #544, §56):* Show on map now follows the Journey: its route is drawn and fitted and the follow panel opens on its first Stop; the page no longer switches the Journey on itself, so closing the panel puts the filters back as they were. **Edit Stops** in the panel is the way back to this page.
5. **Four filter axes**, AND across them, OR within each: **Tag chips**, **title search**, **Book chips** ("Places mentioned in Acts"), and **mentioned-ness** ("only Places something mentions"). The Timeline's type axis is dead here — everything is a Place — and its viewport cull is meaningless, because the map *is* a viewport and panning already culls. Book is the axis that makes this a Bible-study map rather than a pin board, and it is the only one using Passage-to-Verse resolution (ADR 0002). Mentioned-ness is defensive: the bundled gazetteer holds ~1,300 Places, so the moment anyone bulk-imports, "only what I have written about" is the rescue. *Superseded (§54, spec #533):* the Map's own Tag axis is gone; the one Tag filter is the Period's, shared with the Timeline (§30.5). Books and **Only Places something mentions** are buttons on the Map's row of filters, the title search an entry of it while it narrows. *Superseded (§55, spec #534):* typing in the search no longer narrows the Map; it lists the matching Places and goes to the one chosen. The title axis is set by its last entry, **Show only matches**.
6. **Deferred: an era filter.** One of eleven demo Places carries a Date, so it would ship unexercised, and §16's `props` axis already covers filtering by Date Property where it belongs. *Superseded (2026-10-29, issue #34):* the Map narrows to the **Period** (CONTEXT.md) it shares with the Timeline, set with a two-ended time slider; in a Period it shows the Places that overlap it, the Journeys whose Span overlaps it, and its Events as marks at their Place. The Places and Tags chosen with the Period are shared too (issue #44): several Places mean any of them, and keep themselves and the People and Events tied to them within the Period (a Person's `places` for its life, an Event naming both for the Event's time); a Tag keeps a Place that carries it or where something carrying it is tied within the Period, so "prophet" keeps Jerusalem while Jeremiah is there. Journeys answer to the Period alone. In a Period a click on a pin opens its card, which lists the **People here** in those years; without one it opens the Hub as before. *Revised (spec #433, §48):* a click on a pin opens its card with or without a Period, and a double-click or the card's **Open Hub** opens the Hub. A chosen region takes in every Place inside its Border (issue #46). The whole session is §30.
7. **Filters govern ordinary Places; a Journey switched on governs its own Stops.** A Journey that is on (in the **Journeys** list, §56; once a chip) draws its complete route and shows every Stop's marker regardless of the other four filters, in the route's colour. The two controls answer different questions — "which Places am I browsing?" against "draw me this route" — and a route with holes is a lie about geography. The accepted cost: a Place outside your Book filter can stay on screen because a Journey put it there, which the route colouring makes legible rather than looking like a bug.
8. **Undrawable Stops are skipped and reported, never silently dropped.** `journeys()` returns every Stop with a status — `ok`, `no_coords`, `unresolved`, `not_a_place` — and the polyline connects the survivors, because a journey is still a journey with one unlocatable Stop. The Hub lists what could not be drawn, with "Set location" as the fix for `no_coords`. Precedent: §17.13 keeps a Board node whose file was deleted rather than removing what the user placed by hand.
9. **One new engine command, `journeys()`** -> `[{doc, stops: [{doc, status}]}]`, Stops ordered by `l.rowid` and carrying coordinates, mirroring how `places()` serves the Map in a single query. Wikilink resolution stays in the engine where `norm` matching lives (ADR 0004). The `rowid` ordering is load-bearing — a re-index that rewrote those rows in another order would silently reverse a Journey — so a test round-trips a Journey through a re-index. *Revised (spec #544, §56):* each Journey also carries `characters`, the ids of the People its page names, once each, so a followed Stop can list the Events naming them: `[{doc, stops: [{doc, status}], characters}]`.
10. **Drawing: a palette by index, numbered Stops, arrowheads, and curved legs.** Palette rather than a `color` Property, so nothing has to be chosen before anything is visible; as CSS tokens beside `--c-place`, so dark mode works. Numbers do double duty: direction, and telling apart a Place visited twice — Antioch as both "1" and "14" is the whole story of a round trip that two identical markers cannot tell. Legs are quadratic Bézier curves with a consistent bulge direction, which separates an outbound leg from its return between the same two Places instead of drawing one on top of the other.
11. **Stops are edited on the Journey Hub**, as an ordered list with drag-to-reorder, insert and remove, and a picker that searches existing Places first and the bundled gazetteer second, offering to create the Place when a gazetteer entry is picked. A twelve-Stop journey must not mean twelve trips to the New Place dialog. Rejected: the plain `list` widget (getting the order wrong on first pass is certain, and Source mode as the only fix makes the feature unused), and click-the-Map-to-route (a modal editing state on a view that has none, and it only works for Places that already exist).
12. **Journeys reach the Timeline for free.** `start` and `end` are Date Properties, so §14.4 makes a Journey a dated Subject and §16 draws the pair as a span — three missionary journeys become three comparable bars. `journey` joins `TIMELINE_TYPES` and the Graph's `FILTERABLE`; verify rather than build.
13. **Persistence follows §16.5's split**: Book chips and mentioned-ness persist through engine settings; Tag chips, search and the Journeys switched on (once Journey chips; the **Journeys** list since §56, with the Journey followed) are session-only, because a Tag renamed in the Vault would otherwise silently hide everything with no way to see why. All of it lives in the app store, so a Map -> Hub -> back round-trip keeps it.
14. **`src/lib/map.ts`** takes the filter predicate and the curve geometry, as Vitest territory — the `src/lib/timeline.ts` (§16.13) and `src/lib/board.ts` (§17.3) precedent. `cypress/e2e/map.cy.ts` does not exist today; the `data-zoom` / `data-center` hooks MapView already exposes were put there for exactly this.

### Build order

Filters first: they are self-contained, they give the Map the test coverage it lacks, and they establish the popover that the Journey chips then hang on. Building Journeys first would mean building that chip group twice. *Since §56 (spec #544)* the Journey chips are gone from the filters: Journeys have their own **Journeys** button. Each step ships engine tests, a Cypress spec, and demo-vault content.

All six steps were built on 2026-09-14: `src/lib/map.ts` (filter predicate, route
geometry, palette) with `src/lib/__tests__/map.test.ts`; engine `place_facts()`
and `journeys()` in `index.rs` with `StopStatus` / `JourneyStop` / `Journey`;
`DocType::Journey` threaded through `document.rs`, `templates.rs`,
`properties.rs` (`places` as a List) and both locales; `set_map_filters` and the
`map_books` / `map_mentioned_only` Settings; `MapFilters.tsx`, the rewritten
`MapView.tsx`, and `JourneySection` on the Hub; `cypress/e2e/map.cy.ts` (the
Map's first spec). Demo vault: Paul's second missionary journey (Antioch to
Antioch, with Troas deliberately uncoordinated) and the Exodus route.

The Stop picker (11) was not built then: Stops could only be reordered and
removed, and added by typing links into `places`. Added on 2026-09-25 as
`StopPicker` on the Journey Hub, with its ranking in `stopChoices`
(`src/lib/map.ts`): the Vault's Places first, then gazetteer entries it does
not hold, a gazetteer pick creating the Place with its coordinates. It appends,
and stays open for the next Stop; order is fixed with the move buttons rather
than by dragging, which the list already had.

1. **`src/lib/map.ts` and a baseline `map.cy.ts`.** The filter predicate as a pure function under Vitest, and a spec pinning today's behaviour: eleven Places plot, a click opens the Hub.
2. **Engine: Place-to-Books and mentioned-ness.** The query behind the Book axis, Rust test, Tauri command, `api.` mirror.
3. **The filter popover.** Four axes, AND / OR, active-count badge, filtered-empty state naming the active filters, `mapFilters` in the store with the persistence split. Cypress per axis.
4. **Engine: the Journey type.** Folder, template, indexing, `journeys()` with ordered Stops and statuses. Rust tests including the rowid round-trip through a re-index and one case per status.
5. **Map: routes.** Curve geometry in `src/lib/map.ts` (Vitest: consistent bulge, outbound and return separated), palette, numbered Stops, arrowheads, Journey chips (the **Journeys** list since §56), force-shown Stops.
6. **The Journey Hub.** Stops editor with drag-reorder and the picker, the "cannot be drawn" list, "Show on map". Confirm the Timeline span and the mini-timeline appear without new code.

Demo vault: Paul's second missionary journey (Antioch to Antioch, over ten Stops, exercising the repeat visit), one short Journey, and deliberately one Stop whose Place has no coordinates, so the "cannot be drawn" path is exercised by default.

### Declined

- **Journeys as a derived view over Events**, and **Event's `place:` widened to a list**.
- **A list of objects per Stop**, and **a JSON sidecar or paired file** on the ADR 0009 model (a Journey is markdown and can hold its own ULID).
- **All Journeys drawn at once**, and **a single-select active-Journey dropdown**.
- **Breaking the polyline at an undrawable Stop.**
- ~~**An era filter**~~ (superseded by the shared Period, issue #34), **the type axis**, and **the viewport cull** on the Map.
- **Click-the-Map-to-route**, and **the plain `list` widget** for Stops.
- **A typed Event-to-Journey link**: they already meet at the Place and on the Timeline, and relational queries are the Graph's job.
- **Great-circle legs**: rejected in the session in favour of Bézier curves, which separate outbound from return.

### Open

- Whether a Journey may name a Stop that is a Person or a Concept (currently `not_a_place`, surfaced as an error).
- Whether `places:` should accept a Passage (`Ac 15:36`) as a Stop, resolving to whatever Place that Passage names.
- A `color` Property overriding the palette, if anyone asks for it.

## 20. The Library: Sources on Shelves, with Covers (grilling session, 2026-09-16)

Sources had no view of their own — a flat, alphabetical sidebar group and a Hub each — so a Vault with sixty of them was a list of titles. This session turned the collection into a place you browse. New vocabulary in [CONTEXT.md](../CONTEXT.md): **Library**, **Shelf**, **Cover**. Disk format and attachments are ADR 0012.

### Decided

1. **A Shelf is a kind, and only top-level Sources stand on one.** A Source with a `parent` sits inside it and is reached through it, so the Library shows works rather than every fragment ever cited. Rejected: shelving every Source by kind, which turns "Chapters" into a junk drawer holding every chapter of every book.
2. **Only container kinds get a Shelf**: book, periodical, video, talk, podcast, article, other. `chapter` and `issue` never do — they exist only inside something. A Source of a child kind that has lost its parent, or whose kind the app has never heard of, falls to a trailing **Unshelved** row that doubles as the user's fix-it queue. Rejected: auto-promoting a parentless chapter onto the Books shelf (blurs the model), and forbidding it at creation (blocks fast capture to protect a rule the user did not ask for).
3. **The container/child split lives in the UI** (`src/lib/library.ts`), not the engine. `kind` stays `PropertyType::Text`, so a hand-written `kind: sermon` shelves as Unshelved rather than erroring — the vault stays editable by hand (ADR 0003). Rejected: a Rust enum, which would reject vocabulary the user invented in their own files.
4. **One `cover` Property, read three ways**: `http(s)://` is a picture on the web, anything else is a path inside the vault, and empty draws a Cover from the Source's own title, kind and date. Every Source has a Cover; only some have a picture. The drawn fallback is what makes a Shelf read as a library on the first day, and it frequently beats the site logo an `og:image` actually returns. ADR 0012.
5. **Pictures are copied into `Attachments/`, downscaled, and never indexed.** The scanner still reads `.md` only; an image is referenced by a `cover` value and is not a document. Read back as a data URL rather than through Tauri's asset protocol, because the asset protocol does not exist on the development bridge and a Cover no Cypress spec can see is a Cover that is not tested.
6. **`Fetch` fills `cover` from `og:image`; "Save a copy" is a separate, explicit action** that downloads it into the vault and rewrites the property. Pulling third-party images into the user's vault is a decision, not a side effect of asking for a title.
6b. **An attachment is named after its Source, so it cannot be written before the Source has a title.** In the New dialog a picked Cover is *staged* and copied in on submit; on a Hub, where the title already exists, it copies at once. `unique_path` refuses an empty title rather than falling back to "untitled" — nothing indexes attachments, so the file name is the only thing tying a picture to its Source, and `untitled.jpg` / `untitled 2.jpg` is a folder nobody can read. Found the hard way: the first real Cover saved from a URL landed as `Attachments/untitled.jpg`.
7. **Shelves scroll sideways at every width**, because the shelf is the metaphor. The cards inside still have to survive French at 375px, so each is `min-w-0` with a clamped title; `locales.cy.ts` walks the view in both languages. Arrows appear only when a Shelf overflows, and give the row a keyboard path.
8. **A card shows Cover, title, and its direct child count** ("12 parts"). Clicking opens the Source's Hub, where the Contains list already lives. Deferred: a clipping count, which would need an engine-side batch query rather than one `source_trail` call per card.
9. **Two gestures add parts.** A button on the parent's Hub opens the dialog with the parent filled **and locked** and the kind it usually holds (book -> chapter, periodical -> issue, issue -> article); an inline row under Contains takes a title and Enter, keeps focus, and creates the part without leaving the page. Pasting several lines creates them all behind a confirm, because a contents page is usually something you can copy and twelve new files is not something to do silently. Nothing but the title is inherited — date inheritance is right for a book's chapters and wrong for a periodical's issues, so it waits for a case that needs it.
10. **Child Sources sort naturally**, so "Chapter 2" precedes "Chapter 10" in the Contains list, in the reading trail's groups and on a Shelf. `natural_cmp` already existed for Locators one function away.
11. **"Part of" is never plain text.** The picker accepts a Source the user chose — capturing its **id**, so a rename cannot break the link — or an explicit "Create X" row; typing alone never becomes a `[[wikilink]]`. The same component replaces the `source` picker on Notes and Clippings, which had the identical bug. Rejected: a strict select over existing Sources only (a dead end mid-thought), and silent creation from typed text (how "The Watchtwoer" becomes a real Source).
12. **`author` is gone** from the dialog, the template, the built-in schema and the URL scrape — empty on every demo Source and a third of the metadata row. Existing values are never stripped: they stay in the file and render as an untyped Property.
13. **One new engine command, `library()`** -> `[{id, title, kind, cover, date, parent_id, child_count}]`, sorted naturally, with parents resolved to ids and children counted in SQL. `DocSummary` carries none of those fields and adding them would bloat all thirteen document types for the sake of one; the alternative is a round-trip per card.

### Open

- A clipping count on the card, once there is a batch query for it.
- Sidebar nesting: children under their parent in the rail, which is a second, independent piece of work.
- Sweeping `Attachments/` for pictures no `cover` names any more.
- Renaming a Source's Cover file when the Source is renamed, which also means rewriting the `cover` property in step.

## 21. Onboarding rebuilt: three ways in, and a Vault you can find (grilling session, 2026-09-19)

Outcome of a session after using the Android build. Two faults: the wizard's
sync step offered a pairing code field and a "Next" button that ignored it, so
typing a code and pressing Next silently created a local Vault; and every Vault
the phone made landed in `Android/data/`, which the Files app will not browse.
The location decision is [ADR 0015](adr/0015-the-app-decides-where-a-vault-lives-on-mobile.md).

### Decided

1. **Step 2 is a chooser, and nothing else.** Three cards: **Pair with another
   device** (recommended), **Use a synced folder**, **Just this device**. The
   cards are the navigation — tapping one opens its own screen. There is no
   `Next` on the chooser and no `Skip`; the footer carries only `Back`. Each
   detail screen has exactly one primary action, labelled with what it does
   (`Join vault`, `Create vault`), so no button can mean something other than
   the one the user is looking at. This is the fix for the reported bug, and it
   removes the class rather than the instance.
2. **Four steps stay**, on desktop and mobile alike: Welcome, Sync, Vault,
   Done. Step 2 is chooser-then-detail, and `Back` from a detail screen returns
   to the chooser rather than to step 1. The pairing branch reaches its Vault
   through the join itself, so it passes through step 3 without a screen.
3. **Mobile has no path field.** The app derives the path from the Vault's
   name: `<shared Documents>/Synesis/<name>`, with `free_path`'s suffix on a
   collision. The local branch asks for a name (prefilled, editable) and shows
   the resulting folder read-only underneath. Desktop is unchanged — picker and
   path input, defaulting inside the chosen sync tool's folder when there is
   one, `~/Documents/Synesis/<name>` otherwise.
4. **The permission is asked where the consequence is visible.** Each branch's
   screen shows the folder the Vault will occupy; on Android without all-files
   access that preview shows the `Android/data/` fallback, says it will be
   hidden from the Files app, and offers "Allow access to Documents". `Create`
   stays enabled throughout: refusing yields a working Vault in a hidden
   folder, never a blocked wizard. iOS needs no permission and shows no row.
5. **"Drive" is not a choice, because on Android it cannot be one.** Google
   Drive has no synced local folder on Android and reaches the engine only
   through SAF. The third card is **Use a synced folder** — honest about being
   any folder another app keeps in sync (Syncthing, a Drive-sync tool) — and
   carries the existing per-method tutorials.
6. **The synced-folder branch inverts the setup order on mobile**: create the
   Vault at `Documents/Synesis/<name>` first, then point the sync tool at a
   folder that already exists and already holds something. Discovery is
   unchanged and stays in this branch — found Vaults (`.bible-study/` in a
   known sync root, labelled by the Device that made them) are offered here,
   because they exist by virtue of a sync folder existing.
7. **A returning user does not walk a wizard.** When `settings.vaults` is not
   empty, step 1 lists the Vaults this Device holds with a "New vault" action
   underneath, instead of the three pillars. The pillars are for the first run.
8. **Joining derives its path from the Invite.** `inspect_invite` already
   reports the Vault's name; the join screen shows "Joining *main*, into
   `Documents/Synesis/main`" once the code parses. ADR 0014's occupied-folder
   case keeps moving to a sibling automatically, but is stated as information
   in that preview rather than as a destructive-red error — the app has already
   resolved it. Mobile gets no escape hatch: reintroducing a path field behind
   an "Advanced" disclosure would keep the confusion for the users likeliest to
   open it.
9. **Existing Vaults move on request, never on their own.** Settings gains a
   per-Vault "Move to Documents", shown when a Vault sits under `Android/data/`
   and the permission is granted. It closes the Vault, copies, updates
   `settings.vaults`, deletes the old folder and reopens at the new path.
10. **Settings keeps today's sync UI.** The chooser is onboarding-only: a
    Settings dialog opens with a Vault already open, where "create a local
    Vault" means nothing. `set_sync_method` moves from Vault-open time to each
    branch's action, where the method is actually known.

### Build order

One branch, several commits, shipped as one release — a half-migrated wizard is
worse than either end of it.

1. **Paths and permission.** `suggest_vault_path` parent `Synesis vaults` ->
   `Synesis`; shared-Documents parent on Android and iOS; `storage_access` and
   `request_storage_access` commands (a `@TauriPlugin` class injected by
   `scripts/android-post-init.mjs`, which also adds the manifest permission),
   reporting `{ needed: false, granted: true }` off Android; iOS Info.plist
   gains `UIFileSharingEnabled` and `LSSupportsOpeningDocumentsInPlace`. Rust
   tests for the parent and for collision suffixes.
2. **The wizard.** Chooser plus three detail screens; step 1's Vault list;
   found Vaults into the synced-folder branch; the path-preview component with
   its permission row.
3. **Move a Vault** in Settings: a `move_vault` command (close, copy, update,
   delete, reopen) and its row.
4. **Tutorials and strings.** Reword `docs/sync/syncthing.android.*` for the
   inverted order; en and fr for every new screen.
5. **Tests.** Vitest in `src/lib` for the decision rules — given platform,
   permission, method and name, which path and which screens — next to
   `syncRules.ts`, which already has that shape. A rewritten `onboarding.cy.ts`
   for the three-branch navigation and the absence of `wizard-next` on step 2,
   with `sync_locations` and `storage_access` intercepted to drive the Android
   shape. A `locales.cy.ts` case at phone width: three cards of French copy is
   exactly the overflow this repo's locale rule warns about.

### Declined

- **SAF and a `DocumentsProvider`**, both in ADR 0015: the first needs a VFS
  under the whole engine, the second leaves Obsidian unable to open the folder.
- **Google Drive as a named method on Android.** It would promise a thing the
  platform cannot deliver, and the user would discover it only after choosing.
- **An "Advanced" path field on mobile.** The choice is what confused; hiding
  it does not unconfuse it.
- **Automatic migration of Vaults already on the device** (ADR 0015).
- **Three steps instead of four.** Vault creation stops having its own screen
  on mobile, but renumbering the header per branch makes the progress indicator
  lie about where the user is.

## 22. Talk and Board side by side (grilling session, 2026-09-25)

Writing the talk while looking at its Board means flipping tabs today. §17.9
kept the tab in the store rather than the route so this split would not be
foreclosed; this section fills it in. No new vocabulary.

### Decided

1. **Only a Composition and its own Board.** Not a general split pane: that
   needs per-pane history, a second current document for the side panel and the
   palette, and a rule for which pane Back acts on. The side panel and the
   HoverCard already cover reading a Note while writing.
   **Superseded by §29:** two Panes now show any two documents side by side,
   each with its own history; this split lives on inside a Pane.
2. **A third state of the existing tab control: Talk | Split | Board.**
   `docTab` becomes `"talk" | "split" | "board"`, with a "Split Talk and Board"
   Command beside the existing toggle. One control, one piece of state, no
   ambiguous combinations. Source mode and the panel toggle stay in the header
   while split, because the editor is still there.
3. **The side panel stays available**, as a third column: Talk | Board | panel.
   Split is where Candidates matter most, and backlinks and Properties live
   only in the panel. The user trades width for it with the existing toggle.
   **Amended at build:** beside the talk, the Board's Material drawer starts
   closed. Open, its 288px left a 1280px window's Board about 190px wide —
   narrower than fit-all can frame at its minimum zoom, so cards sat under the
   talk. The panel's Candidates list the same material, and the drawer's edge
   reopens it with one click. The Board tab keeps it open, as before.
4. **A draggable divider, 50/50 by default**, each side at least ~320px. The
   ratio lives in the store beside `docTab`, session-only: `docTab` is not
   persisted and §17.16 does not persist a Board's viewport either. The Board
   fits-all when the split is entered, not on every divider drag, so dragging
   does not undo the user's pan and zoom.
5. **Split is offered only where both sides fit.** Below the width that holds
   both minimums — every phone — the option is hidden, and a `"split"` state
   renders as Talk, returning to split when there is room again. Talk, not
   Board, because the prose is the deliverable; §17.15 already makes the phone a
   place to review a Board, not to write beside one. Stacking vertically was
   rejected: half a phone is too little for either CodeMirror with a keyboard up
   or a Board.
6. **Keyboard input follows focus.** The Board's `window` keydown listener
   (`BoardView.tsx`) exempts only `<input>` and `<textarea>`, and CodeMirror is
   `contenteditable`: in split, Backspace in the talk would delete the selected
   Board nodes, and Mod+A would select every node and swallow the editor's
   select-all. The Board's shortcuts fire only when focus is inside the Board
   container, which becomes focusable and takes focus on click; a selection
   survives the editor taking focus, inert. A focus ring marks the active side.
7. **A card pressed in reading mode opens its document, as on the Board tab.**
   Back returns to the Composition still split. **Amended at build:** this was
   not free — `DocView` reset the tab to Talk on every document change. The
   reset now applies to the Board tab only, which hides the text; a split
   already shows it, so it stays across documents for the session.
8. **A Board save refreshes what depends on it**, so the Candidates panel's
   "on the Board" state updates while both are on screen. Until now the panel
   was hidden whenever the Board was shown, so the staleness never surfaced.
   The 400ms save debounce keeps a drag from refetching per frame.
   **Amended at build: announced by the store, not emitted by the engine.** The
   dev bridge and the web build stub events, so an engine `vault:changed` would
   reach neither Cypress nor the preview; `createDoc` already announces its own
   writes from the store for the same reason. A paired Device learns of the
   Board through `apply_remote`, which already emits. The announcement is an
   empty change: naming the Composition would read as an edit to its text and
   could reload the editor, while an empty one reaches exactly the queries
   that depend on anything — which is where the Candidates are.

### Build order

1. **Board saves announce themselves** from the store (decision 8).
2. **Focus-scoped Board keys**, shipped first on their own: they fix nothing
   visible on the tabs today but are the precondition for everything else.
3. **The Split tab, the layout and the divider**, with the width fallback.
4. **Tests.** `cypress/e2e/board.cy.ts` (or a new `split.cy.ts`): enter split,
   both panes present; select a node, Backspace in the talk, node survives;
   Mod+A in the talk does not select nodes; place a Candidate, the panel moves
   it to "on the Board"; below the width threshold the Split tab is gone and the
   talk shows. `locales.cy.ts`: the three-way tab control fits the header in
   French at phone width, where the Split tab is hidden, and at a desktop width.
   The divider clamp as Vitest in `src/lib`.

### Declined

- **Two-way sync between the talk and its Board** (prose generating a map and
  the map generating prose). It reverses §17.1 and the declined Outline mirror,
  writes into the user's text against the hard constraint that the app never
  rewrites it, collapses the Board ref / Mention distinction (§17.6), and needs a
  tree that JSON Canvas cannot hold without custom fields (§17.7, ADR 0003).
- **Dragging a card from the Board into the talk to insert a `[[link]]`.**
  Turning a Board ref into a Mention deserves its own decision, not a side
  effect of a layout change.
- **A general split pane** (decision 1; superseded by §29, Panes), **a vertical
  stack on narrow screens** (decision 5), **a persisted divider** (decision 4).

### Deferred

- In split, a reading-mode press showing the document in the HoverCard beside
  the card, keeping the talk in view.

## 23. Reading mode and the Delivery view (grilling session, 2026-09-25)

Giving a talk from Synesis means holding an editor: a tap on the text brings
up a phone's keyboard, and a stray keystroke changes the talk. New vocabulary
in [CONTEXT.md](../CONTEXT.md): **Reading mode**, **Delivery view**. This
reverses §12.2's "No Reading view" for the reason §12.2 could not see yet:
a talk is not only written in the app, it is given from it.

### Decided

1. **Two features, both built now.** Reading mode is the lock that stops a
   Writing being edited; the Delivery view is the full-screen place a
   Composition is given from, with a timer. The lock answers "the keyboard is
   in the way" on its own; the Delivery view answers the lectern.
2. **Reading mode covers every Writing** (Note, Clipping, Composition). Reading
   a Note on a phone has the same keyboard problem as reading a talk, and the
   mechanism is identical. Hubs are already views (§13).
3. **A lock beside the editor mode, not a third mode.** Live Preview and Source
   mode stay what they are; Reading mode combines with either, so read-only raw
   markdown is possible.
4. **Set once per Device and kept**, in `localStorage` like Source mode. A
   phone is mostly for reading and a desktop for writing; the lock is about the
   Device, not the document. Rejected: a per-document Property (a display
   preference in the user's files, synced to Devices that do not want it) and
   session-only (locking again before every talk, which is when it is
   forgotten). Because the lock outlives the session, its state is always
   visible in the header, and a keystroke into a locked Writing says so.
5. **The lock covers everything that edits, except checkboxes**: body, title,
   Tags, Properties, and panel actions that write the body (Link on an
   Unlinked mention, Version restore). What does not write still works —
   links, Passages, Embeds, the HoverCard, selection and copy, reading the
   panel. A checkbox stays tickable so a checklist is usable while locked.
   Delete stays in the header: it confirms, and it removes rather than edits.
6. **Reading mode opens the Board for reading.** With the lock on, the Board
   starts in its reading mode (§17.15 amendment) instead of arranging; its own
   toggle still switches for that visit. Not merged with it: the Board's modes
   also change what a press means, which is not what the lock is about.
7. **The Delivery view shows the talk, the Board, or both, and a timer.**
   Nothing else: no header, sidebar, panel or tabs. Side by side follows §22's
   fit rule. Some speakers give a talk from its Board, so the Board is a face
   of the view, not a preparation tool left behind. Always locked, whatever the
   Device's Reading mode.
8. **Nothing in the Delivery view navigates away.** A tap on a Passage, a link
   or a Board card opens the HoverCard over the view; Escape or a tap elsewhere
   dismisses it. Reading a verse aloud is part of a Bible talk; losing your
   place mid-talk is this view's worst failure. The Board keeps pan and zoom,
   nothing on it moves.
   **Amended at build:** the vault holds no Bible text, so a Passage's card
   shows its reference and what the Vault has written about it, not the verse.
   Every way out of the card — Open page, a row that opens a document, Create
   page — is disabled there. The app's global shortcuts are off while the view
   is open, so the palette and Back cannot act under it either.
9. **The talk renders fully**: no line shows its markdown, whatever the cursor
   or Source mode. In Live Preview a tap moves the cursor, and the line under
   it would suddenly show `**` and `#` mid-talk.
10. **The timer counts down from the Composition's `duration`** Property (a
    number of minutes, a new built-in in the vault-wide schema, ADR 0006), amber
    for the last two minutes, red at zero, then overtime as `+1:30`. Without a
    duration it counts up from 0:00. It starts on Start, never on open (the view
    opens before the speaker is introduced), pauses, and resets. It survives
    leaving and re-entering the view for the session, so an accidental exit
    costs nothing. A talk's length is set by whoever invited the speaker, a fact
    about the talk, so it is set once while preparing rather than typed at the
    lectern.
11. **Text size: large by default, A−/A+ in the bar and pinch on touch**, kept
    per Device. Reading distance varies more than anything else here. The Board
    ignores it; it has its own zoom.
12. **Entered from a "Deliver" button on a Composition's header and a
    Command**, on the face that was showing (Talk, Split or Board), with the same
    switch in the bar. The talk starts at the top: a talk is given from its
    beginning. Exit (button, Escape, Android back) returns to the tab and place
    that were showing. **Amended at build:** Android back is not handled
    anywhere in the app yet, so it is left to that later work; the button and
    Escape exit.
13. **The screen stays awake** while the view is open: the Wake Lock API where
    the webview has it, a native keep-awake call where it does not. If neither
    is available the bar says so rather than letting the screen sleep silently.
    **Amended at build:** the Wake Lock API only, for now. The native call needs
    a Tauri plugin with Android and iOS code that could not be built or tried
    here; until it lands, a webview without the API (Android's, at least) shows
    "This screen may go to sleep" in the bar.
14. **On a phone, Source mode and Delete move behind a "⋯" button** in the
    page header (added at build). A Composition's header gained Deliver and
    the lock beside its tabs, and at 390px Delete was pushed off the screen.
    The two moved are the ones used least while reading; the panel toggle and
    the lock stay in reach.
15. **The Delivery view keeps its content inside the device's safe area**
    (#203): its bar sits below the status bar, its text and Board clear the
    home indicator and side insets, and its background still fills the screen.
    Sheets pad the edges they touch the same way. One set of `--safe-*`
    variables in `index.css` serves `#root`, the view and Sheets.

### Build order

1. **Reading mode.** The Device lock in the store beside Source mode; the
   editor read-only through a compartment, with checkboxes still live; title,
   Tags and Properties locked; panel actions that write the body disabled; the
   header toggle and a Command; the "locked" hint on a keystroke; the Board
   opening for reading. Cypress: typing changes nothing, the title and Tags do
   not edit, a checkbox ticks, links open, the lock survives a reload.
2. **`duration` Property**: built-in in `crates/engine/src/properties.rs` and
   the UI's schema; `duration: 25` on the demo "Talk on endurance".
3. **Timer logic** in `src/lib/delivery.ts` — countdown, overtime, colour
   thresholds, pause and reset — as Vitest.
4. **The Delivery view**: full-screen layout, the face switch, full rendering,
   HoverCard on tap for Passages, links and Board cards, text size, wake lock,
   exit and return. Cypress `delivery.cy.ts`, and a `locales.cy.ts` case for the
   bar at phone width in French.

### Declined

- **A third editor mode** (decision 3) and **a per-document or session lock**
  (decision 4).
- **The side panel in the Delivery view**: nothing at a lectern should invite
  interaction.
- **Navigating from the Delivery view**, even with Back to return (decision 8).
- **A per-Composition choice of face**: the face showing when Deliver is
  pressed is the better guess, and needs no setting.

### Open

- Jumping between a talk's headings from the bar.
- Whether the timer's amber threshold should scale with the duration.

## 24. Skins: a light and a dark look, fully customisable and shareable (grilling session, 2026-09-25)

Today `src/lib/theme.ts` only follows the OS; the palette in `src/index.css` is fixed.

1. **A Skin** is a named, shareable look with a light side and a dark side. Each side holds three **seeds** (Background, Text, Accent), a **type-colour chroma** knob (tames or vivifies document-type, route and decoration colours in oklch while keeping their hues, so Places stay recognisably Place-coloured on any background), **Advanced overrides** and **typography**. A side left empty falls back to the default.
2. **Layering:** built-in base for the side -> tokens derived from the seeds (card, popover, sidebar, muted, border, input, ring, hover) -> Advanced overrides. Derived foregrounds (button labels, muted text) are computed to reach 4.5:1 against their surface. The user's own seeds and overrides are never corrected, only badged with their contrast ratio.
3. **Advanced token names are Synesis-owned and curated** (`surface.card`, `text.muted`, `type.place`, `route.2`, `cover.4`, `editor.passage`, …, about 45), mapped to CSS variables by the app, so a shadcn rename never breaks a shared Skin. Dead or duplicated tokens (`chart-*`, `sidebar-primary` = primary) are not exposed. The file has a `version`; unknown keys are ignored with a note, missing keys fall back. Slots can be added later; removing one is breaking.
4. **Typography:** prose and UI families, line height, line width, relative prose size. Families come from a bundled curated set (serif, sans, mono; e.g. Source Serif 4, Literata, iA Writer Quattro, Inter, Geist) or name a system family. Bundling fixes today's silent fallback to Georgia. As built: the mono family is iA Writer Quattro (its four static woff2 faces, SIL OFL, licence beside them in `src/assets/fonts/`) and the system monospace; the interface offers sans and mono.
5. **Per Device:** **Appearance mode** (Light, Dark, System) and **Text scale** (percentage on top of the Skin's sizes). Both in `settings.json`.
6. **Per Vault (ADR 0017):** Skins at `.bible-study/skins/<name>.json`, each with a ULID `id`, `name`, optional `author`, `version`, `light`, `dark`. The active Skin at `.bible-study/appearance.json`, by id. Pairing carries both (ADR 0016).
7. **Built-in Skins**, app-side and read-only: **Synesis** (today's palette), **Sepia** (warm reading), **High contrast** (WCAG AAA). Editing a built-in makes a copy. A missing active Skin falls back to Synesis.
8. **Import / export** a Skin as its JSON file. Same id already present -> "Replace or keep both" (keep both gets a new id and "Name 2"); same name, other id -> renamed "Name 2". Community Skins are PRs to a `skins/` folder in the repo, browsed in the app through the Skin gallery (§26).
9. **Settings -> Appearance:** mode, Text scale, Skin list (New, Duplicate, Import, Export, Delete), and the editor for the active Skin with Light / Dark tabs. Selecting a tab shows the app in that side while Settings is open. Changes apply live to the whole app and save debounced (~500 ms); **Revert** restores the Skin as it was when Settings opened.
10. **Everything follows the Skin:** graph, Map routes, Board export, Covers and CodeMirror re-resolve colours on Skin change, not only on the `.dark` toggle. The mobile status and navigation bars follow Background. As built: phone webviews ignore `theme-color`, so `set_system_bars` (`src-tauri/src/system_bars.rs`, JNI on Android, the Objective-C runtime on iOS, nothing in `gen/`) paints them, with light or dark icons by whichever reads better on Background. Each Device caches the last resolved Skin and applies it before first paint, including the Welcome screen.

**Declined:** raw CSS snippets (every class rename breaks them, and the UI would read CSS from the Vault outside the engine); every token as the only editing surface; font files shipped inside a Skin (licensing, binary sync); an in-app Skin gallery (reversed by §26).

## 25. Tutorials for every feature (grilling session, 2026-09-25)

Reverses part of §14: that section declined a standalone Help view and coach
marks, and still does. A Tutorial is not a place to go; it opens from the view
it explains.

### Decided

1. **Where**: every view's `ViewHeader` gets a "?" when it lists at least one
   Tutorial; the Command Palette opens any Tutorial by name. Which Tutorials a
   view lists is a table in code, not in the markdown, so a Tutorial may be
   listed on several views (*Properties & Dates* on the editor and the Hub).
2. **Unit**: one Tutorial per feature, not per view and not per task.
3. **Term**: *Tutorial* (CONTEXT.md). The sync tutorials are Tutorials, with a
   variant per platform, and follow every rule below.
4. **Languages**: exactly the app's `Lang`s, en and fr. Every Tutorial ships in
   every language; no fallback to English (the current fallback in
   `src/lib/sync.ts` goes). A new language is its own piece of work: book
   names in the engine, UI strings, then Tutorials.
5. **Do it once, for real**: the last step has the user use the feature in
   their own Vault. A step may add to what the user has or create something
   new, saying so and how to remove it; it never changes what the user already
   wrote. No step-completion detection.
6. **Panel**: one app-level Tutorial panel, docked right, non-modal, staying
   open across navigation (several Tutorials cross views). In the editor it
   sits beside `RightPanel`. At phone width it is a bottom sheet that
   collapses to a strip ("Step 3 of 4 · Embeds"). It tracks steps: current
   step highlighted, next and back.
7. **Files**: `docs/tutorials/<id>.<lang>.md`; sync ones become
   `docs/tutorials/sync-<method>.<platform>.<lang>.md`. Bundled with
   `import.meta.glob` like today.
8. **Shape**, by structure not heading text: `# Title`, intro prose, exactly
   one top-level numbered list (the steps, the last being the do-it-once
   step), then anything after it as reference. The sync files are rewritten to
   it: *Set up* and *Check that it works* merge into the one list; the
   provider alternatives become sub-bullets of one step.
9. **Command links**: a step names a Command as `[Quick capture](command:create.quick)`.
   The panel renders it with the Command's current localized title and the
   platform's shortcut, as a button that runs the Command. The link text is a
   fallback for readers outside the app. UI with no Command is named in words.
10. **Catalogue**, all shipped at once (views listing each in brackets):
    Quick capture & Notes (Home, editor); Passages (editor, Scripture Hubs,
    Coverage); Mentions & Tags (editor, Hub); Linkables & Unlinked mentions
    (editor, Hub); Properties & Dates (editor, Hub); Live Preview & Source mode
    (editor); Sources & the Library (Library, Source Hub); Clippings
    (Clippings, Source Hub); Compositions & Embeds (Composition editor, Home);
    Candidates (Composition editor); Boards (Board, Composition editor);
    Versions (Composition editor); Hubs & Backlinks (Hub); Timeline (Timeline,
    Hub); Map & Journeys (Map, Place and Journey Hubs); Graph (Graph);
    Coverage (Coverage); Command Palette (every view); Pairing (Settings,
    Welcome); and the folder-sync Tutorials (Settings, Welcome). Skins
    (Settings) followed with §26. Talk and Board side by side (Composition
    editor, Board), Reading mode (editor) and the Delivery view (Composition
    editor, Board) followed with §22 and §23, on 2026-10-13: Reading mode after
    Source mode, Split after Boards, the Delivery view after Versions. Pictures
    (editor, Hub) followed with ADR 0019, after Properties & Dates. Tidying
    Places (Map, Place Hub) followed with §50, after Map & Journeys. Dashboards
    (Dashboards, a Dashboard's page) followed with §59, after Coverage.
    Artifacts (an Artifact's page) followed with §61, after Hubs & Backlinks.
11. **Progress**: per Device, keyed by Tutorial id (not language): the step
    reached and whether it was finished. Kept in the webview's local storage,
    like Source mode, not in the engine's settings: it is a convenience of the
    Device's UI, nothing reads it but the panel, and losing it costs a click. Finished
    Tutorials carry a check in the "?" list. Nothing ever prompts: no dots, no
    badges. The Welcome wizard's Done step links three Tutorials: Quick
    capture & Notes, Passages, Command Palette.
    **Amended 2026-10-13:** Welcome is a place in `tutorialsFor` too, listing
    Pairing and this Device's folder-sync Tutorials (never the palette's: no
    Vault is open). The pairing screen shows the Pairing Tutorial in place,
    folded, as the folder screen already shows the chosen method's sync
    Tutorial; when the Done step follows the folder route, it adds a fourth
    link, that method's Tutorial, to check sync once the Vault opens.
12. **Pictures, on trial**: a card in Settings, below Appearance (local
    storage, as 11), chooses *none*,
    *diagrams* (language-neutral images, no text, one file for both languages)
    or *screenshots* (generated per language and theme from the web test build
    on `examples/demo-vault` by headless Chromium,
    `npm run tutorials:screenshots`; French screenshots show English demo
    content). A Tutorial names a picture once, `![alt](image:<name>)`, and the
    mode decides which file it is. The bundle weight each adds is measured,
    and one mode is kept once both have been tried.
    **Decided 2026-10-13: diagrams are kept**, and the trial ends. Tutorials
    always show their diagram; the Settings card, the *none* and
    *screenshots* modes, `docs/tutorials/screenshots/` and
    `npm run tutorials:screenshots` are gone. Diagrams need no regenerating
    when the UI or the demo Vault changes, serve both languages and both
    themes from one file, and cost less to bundle. `![alt](image:<name>)`
    names a diagram in `docs/tutorials/diagrams/<name>.svg`.
13. **Tests**: Vitest checks every Tutorial exists in every `Lang`, has the
    shape in 8, names only existing Command ids, and that every listed id
    exists. `cypress/e2e/tutorials.cy.ts` covers the panel (open from "?", the
    list, next/back, a Command link runs, progress survives reload, the check,
    staying open across views, the phone sheet). `locales.cy.ts` opens the
    longest French Tutorial at phone width. Each Tutorial's steps are walked
    by a scripted Cypress test in English only: the words differ by language,
    the steps do not.

### Declined

- A tutorial Vault per language (deferred, not rejected: a single tour Vault
  may come later).
- One Tutorial per view (the writing features have no view); task-shaped
  Tutorials as the unit.
- A modal dialog or a split pane for the panel.
- Steps marked by heading text or HTML comments.
- `{{i18n.key}}` placeholders; hand-written labels and shortcuts.
- A dot or badge on an unopened "?".
- New languages as part of this work.

## 26. The Skin gallery, and Nord and Paper as its first Skins (grilling session, 2026-09-26)

Reverses §24's "no in-app gallery": community Skins are browsed and installed
from the app. They are not built-ins; the built-in set stays Synesis, Sepia,
High contrast.

### Decided

1. **Term**: *Skin gallery* (CONTEXT.md). Only Skins merged into the repo's
   `skins/` folder appear; anything else still comes in by Import.
2. **Fetched at runtime, only when the gallery opens** (plus Retry), from a
   fixed URL on `main`: `raw.githubusercontent.com/grimfeld/synesis/main/skins/`.
   No GitHub API, no token, no background fetch. A Tauri command beside
   `fetch_url_metadata` does the request; the web test build answers it with
   an error like the other network commands.
3. **Installing is Import from a URL**: the Skin keeps its repo `id`, saves
   through the engine's `save_skin` under §24.8's collision rules, and becomes
   the active Skin. From then on it is an ordinary Vault Skin: editable,
   carried by Pairing, and no longer tied to the repo. The gallery marks a
   Skin *Installed* when a Vault Skin has its id; installing again goes
   through "Replace or keep both". No update tracking (the kept id leaves
   room for it later).
4. **Repo layout**: `skins/<slug>.json`, one Skin per file in the Export
   format; `skins/index.json` generated by `npm run skins:index`
   (`scripts/skins-index.ts`, sharing `src/lib/skinGallery.ts` with the gate)
   with each Skin's `id`, `name`, `author`, file, and both sides'
   Background, Text and Accent *as worn* (a side left to the default is
   filled from `index.css`), for swatches. `skins/README.md` explains
   submitting and credits palettes.
5. **Gate** (Vitest, so `ci.yml` runs it): the index is up to date; each Skin
   passes `normalizeSkin` with no `unknownOverrides`; ids are ULIDs and
   unique; names are unique ignoring case; Text on Background reaches 4.5:1
   on every side defined. Accent contrast is left to review (§24.2: the
   user's seeds are badged, not corrected). Review asks for screenshots of
   both sides.
6. **UI**: a *Gallery* button beside Import in Settings -> Appearance and a
   "Browse Skin gallery" Command (`skins.gallery`, which goes to Settings).
   It opens a **non-modal panel** without an overlay so the app stays
   visible: docked right on desktop, left of the Tutorial panel so the
   Skins Tutorial can stay open beside it; a bottom sheet on phone. Rows:
   name, author, light and dark swatches, and *Install*, or *Installed* with
   *Wear* and *Install again*. Loading shows skeleton rows; a failed fetch
   shows "Couldn't reach the gallery" and Retry.
7. **Live preview**: tapping a row wears that Skin over the whole app (no
   hover, for phones); a Light / Dark toggle in the sheet header uses
   `preview(side)`, starting on the side showing. This needs a *trial* Skin
   in `AppearanceProvider`, worn whatever its id: today's `draft` only
   repaints the active Skin's id. Nothing is saved or cached during a trial.
   Install keeps it; closing the sheet, Escape, or leaving Settings reverts.
8. **Nord** (`author: "grimfeld"`, palette by Arctic Ice Studio, MIT, credited
   in the README). Dark: seeds `#2E3440` / `#D8DEE9` / `#88C0D0`; card and
   sidebar `#3B4252`, muted and hover `#434C5E`, border and input `#4C566A`;
   Passage `#A3BE8C`, link `#88C0D0`, Tag `#B48EAD`, unresolved `#616E88`,
   danger `#BF616A`. Light: seeds `#ECEFF4` / `#2E3440` / `#5E81AC`; card and
   sidebar `#E5E9F0`, border `#D8DEE9`; Aurora and Frost hues darkened to
   4.5:1 for decorations. Type, route and cover colours are not overridden;
   `typeChroma: 0.7`. Typography unchanged. As built: muted text is left to
   the derivation (a blue one read as a link); on the dark side Tag and
   danger are lightened just to 4.5:1 (`#B892B1`, `#E3828A`); inferred
   Passages and unresolved links stay faint, as in the built-in palette.
9. **Paper** (`author: "grimfeld"`): a book page, not Sepia's old page.
   Light: `#F8F6F1` / ink `#1C1B19` / rubric red `#9E2B25`; cards a shade
   lighter than the page, pencil borders `#D9D5CC`. Lamp-lit dark:
   `#1E1C19` / `#E6DFD0` / `#D98B7A`, editor colours checked to 4.5:1. Both
   sides: Source Serif 4 prose, sans UI, line height 1.7, a 600px column,
   `typeChroma: 0.75`; light Passages darkened to 4.5:1 (`#5D7747`). Skins cannot carry texture; the paper feel is colour
   and type.
10. **Tutorial** `skins`, one for all of Skins (they had none), listed on
    Settings: mode and Text scale are the Device's, the Skin the Vault's;
    picking; [Browse Skin gallery](command:skins.gallery) and trying on;
    Customize; Import / Export. Try it once: try on Paper and install it,
    saying it adds a Skin to the Vault and how to remove it. Reference: where
    Skins live, that they sync, how to submit one.
11. **Tests**: Vitest runs the gate on the folder and pins Nord's and
    Paper's text and editor colours at 4.5:1. `skins-gallery.cy.ts` and the
    Tutorial walk stub the gallery commands with the repo's own `skins/`
    files and never reach GitHub; a `locales.cy.ts` case for the sheet at
    phone width in French.

### Declined

- Nord and Paper as built-in Skins.
- Bundling `skins/` into the app at build time (it ties the gallery to
  releases, which is what built-ins already are).
- Gallery Skins following repo updates, and read-only gallery Skins.
- A hand-maintained index, and listing the folder through the GitHub API.
- A modal gallery dialog (it would hide what is being previewed).
- A credit field in the Skin format for one Skin.

## 27. Map: Place kinds, colour rules and an atlas look (grilling session, 2026-09-28)

The Map drew every Place as the same 7px circle in `--c-place`, over standard
OpenStreetMap tiles, with a boxed permanent label each. Mount Sinai, Egypt and
Gethsemane were indistinguishable, and the base layer showed motorways and
modern names, ignored the Skin and needed the network. This session gives pins
meaning and the Map an atlas look. Vocabulary in [CONTEXT.md](../CONTEXT.md)
(Place, Map); base layer is ADR 0018.

### Decided

1. **Shape says what a Place is; colour answers a question the reader picks.**
   Nothing is coloured by hand, per Place: §19.10's "nothing has to be chosen
   before anything is visible" holds for Places as it does for routes.
2. **A Place has a `kind`**, reusing the Source Property of that name (ADR
   0006: Text, vault-wide, "what sort of this thing it is"). The vocabulary
   lives in the UI, as §20.3 does for Sources: an unknown value is not an
   error, it draws the plain pin.
3. **Five built-in kinds**: `settlement` (city, town, village), `mountain`
   (mountain, hill, range), `water` (river, sea, lake, spring, well), `region`
   (land, territory, province, wilderness), `site` (one spot: garden, tomb,
   altar, gate). Road and valley are not kinds; they draw the plain pin.
   Labelled in every locale.
4. **Custom kinds**: a name, a label, and one icon from a curated set of ~40
   Lucide icons, stored in the Vault under `.bible-study/` like Skins (ADR
   0017), so every Paired Device draws the same pins. No emoji (per-OS
   rendering, cannot be tinted) and no uploaded SVG (an attachment to sync, no
   stroke rules, a security surface). A custom kind takes the next free
   colour of the kind palette; there is no colour picker.
5. **"Colour by"** in the filter popover: **Kind** (default), **Tag**,
   **Book**, **None**, persisted through engine settings like the Book chips
   (§19.13). Kind colours are Skin tokens (`--c-kind-*`) in the `type` token
   group, so they follow dark mode, the Skin and `typeChroma`.
   *Superseded (§54, spec #533):* the Filter popover is gone; Colour by is in
   the Map's **Display** panel, with the map type and the legend.
6. **Under Tag or Book, the reader picks up to five values to colour**, by
   clicking the same chips the filters use; everything else is muted grey.
   Colour highlights and never hides; filtering stays the filters' job. A
   Place matching several chosen values gets a **split pin**: the disc divided
   between their colours, up to three segments, "+" beyond. Rejected:
   first-match-wins (Jerusalem would read as Genesis-only) and automatic
   top-five (answers a question nobody asked).
7. **A Stop on a Journey being drawn keeps its route colour** under every rule
   (§19.7), and its number moves to a small badge on the pin's edge, so the
   glyph and the label stay.
8. **Pins are round badges**: a ~22px disc in the rule's colour, the kind's
   glyph in white, a thin ring in the land colour. No kind: the same disc with
   a dot. Hover and focus lift the pin and its label. Muted: grey, lower
   opacity. Rejected: teardrops (tall, app-like, hide the label, cannot split)
   and bare glyphs (lost on relief, nowhere for a split).
9. **Base layer: a bundled Natural Earth shaded-relief atlas**, zooms 3–8 over
   the eastern Mediterranean to Mesopotamia, toned from Skin tokens; beyond
   zoom 8 a muted online layer fades in when there is a network. ADR 0018.
   *Superseded for the Map view (2026-12-29, issue #418):* the Map is drawn
   with MapLibre GL JS instead of Leaflet, zooms continuously, and shows the
   bundled atlas offline at every zoom up to 15, the relief drawn larger past
   its zoom 7; the online layer is gone from it. The small maps (a Place's
   page, Set location) kept Leaflet, and Set location its online close-up,
   until #412's part 3; they are MapLibre too since #431, and Leaflet and the
   online close-up are gone (#432).
   *Superseded for the Map view (spec #419, §44):* the pre-drawn relief is
   replaced by bundled terrain heights, drawn on the Device as one of two
   map types, Atlas or Topographic.
10. **Atlas labels**: no boxes; text with a halo in the land colour, typeset
    by kind: settlements and sites regular, water italic in the water colour,
    mountains small italic, regions spaced capitals, larger and fainter.
    Colliding labels hide the less-mentioned Place (`place_facts().mentions`)
    and return on zoom; Stop numbers never hide.
11. **A region has no pin.** It is an area, shown by its name alone, centred
    on its coordinates; the name is tappable and opens the Hub. *Revised
    (spec #433, §48):* a tap on the name opens the region's card, as a click
    on a pin does; a double-click or the card's **Open Hub** opens the Hub.
12. **How a Place gets its kind.** `gazetteer.tsv` is rebuilt with a `kind`
    column mapping OpenBible's types onto the five (unclear ones blank), so
    the New Place dialog and the Stop picker (§19.11) fill it. On the Place
    Hub, `kind` is a picker: the five, the Vault's custom kinds, and
    "New kind…", which creates one in place. Settings lists custom kinds for
    rename, icon change and delete; deleting never rewrites a Place, whose
    `kind:` text then draws the plain pin.
13. **Existing Places are never filled in silently.** A "Fill in kinds from
    the gazetteer" action on the Map offers, with a count and a confirmation,
    to set `kind` on Places without one whose title matches a gazetteer
    entry. It only adds a missing Property (ADR 0011 precedent for a
    confirmed action writing other documents).
14. **The legend** is a card at the Map's bottom-left: the kinds present on
    screen (not the catalogue), what colour means now (merged with kinds under
    "Kind"; under Tag or Book the chosen values with ✕ to remove, and
    "Other"), and a line per Journey drawn. Open on desktop, a "Legend" chip
    on phone, the choice remembered per Device. *Superseded (§54, spec
    #533):* the legend is part of the **Display** panel at the Map's
    bottom-left, under the map type and Colour by; the panel is open at first
    on a computer, closed on a phone, and whether it is open is remembered per
    Device under the legend's old key.
15. **Everything else follows**: the Place Hub mini-map uses the same atlas,
    badges and labels; routes keep §19.10's geometry and gain a halo in the
    land colour to read on relief.
16. **Set location takes typed or pasted coordinates** (spec #420, ticket
    #430). Clicking an exact spot, as in Jerusalem, was only possible on the
    street map, which is gone, so a **Coordinates** field under the map reads
    a latitude and a longitude in that order: `31.7794, 35.2397`, the French
    decimal comma `31,7794 ; 35,2397`, the two parted by a space, or as pasted
    from an encyclopedia, `31.7794° N, 35.2397° E` (`readCoordinates` in
    `src/lib/coordinates.ts`). A position moves the pin and the map as it is
    typed. Text that is not one, or out of range (latitude past ±90,
    longitude past ±180), keeps its text and changes nothing; on leaving the
    field, Enter or **Use this location** it says what is expected, and Use
    this location keeps the dialog open with the focus in the field. The
    lookup and a click on the map stay, and the field shows the position they
    pick, written in the app's language. The position is saved rounded to
    four decimals, as before. At phone width the field takes the full width.
17. **The small maps are the Map's own** (spec #420, ticket #431). A Place's
    small map and Set location's map are MapLibre maps on the bundled atlas,
    in the chosen map type (`useSmallMap` in `src/components/SmallMap.tsx`,
    over `createMap`); the Place's is a still picture with its badge, and a
    click on Set location's picks the position. Each frees its graphics
    memory when it closes, since a browser keeps only a few WebGL contexts
    and drops the oldest, which would leave a map blank. Without WebGL2 a
    Place's page says why in its small map's box, and Set location says it in
    its map's place and keeps the lookup and the Coordinates field.

### Build order

1. **Engine: `kind` in the gazetteer** — rebuild script and `kind` column,
   `GazetteerHit.kind`, Rust tests on the mapping. `kind` added to the Place
   template.
2. **`src/lib/map.ts`: kinds and colour** — built-in kinds, custom-kind
   merge, the colour rule and split-pin segments as pure functions under
   Vitest.
3. **Badges and labels** on the existing tiles: glyph discs, split pins,
   Stop badges, atlas labels with collision hiding, regions without pins.
4. **Colour by** in the popover and **the legend**; Cypress per rule.
5. **Custom kinds**: Vault storage and engine commands, the Hub picker with
   "New kind…", the Settings list.
6. **The atlas**: measure the tile set first, then the build script, bundling,
   Skin toning and the online detail fade; the Hub mini-map follows.
7. **Fill in kinds** action; demo vault Places given kinds, plus the Jordan as
   a `water` Place.

Each step ships its Tutorial changes (the Map & Journeys Tutorials, in every
language) and a case in `locales.cy.ts` for the legend and the kind picker.

### Declined

- **Per-Place colour and pin Properties**, **emoji** and **uploaded SVG**
  pins, and a colour picker for custom kinds.
- **First-match-wins colouring** and **automatic top-five values**.
- **Teardrop** and **bare-glyph** pins.
- **Keeping OSM tiles**, a **muted online style** alone, and the **atlas
  alone** without online detail. *Reversed for the Map view (#418, §44):* the
  Map is the bundled atlas alone, offline, with its detail from bundled
  heights.
- **Boxed labels with collision hiding**, and **names on hover only**.
- **A legend inside the filter popover**, and **a legend listing every kind**.
- **Filling in kinds automatically** on upgrade.

All seven steps were built on 2026-09-28. Engine: the gazetteer's `kind`
column (`scripts/gazetteer-kinds.mjs`, since §40 `scripts/gazetteer.mjs`; 1,264 of 1,335 entries get one),
`kind` in the Place template and in `place_facts()`, `place_kinds.rs` for the
synced `.bible-study/place-kinds.json`, `map_color_by` in the Device
settings, and `kind_suggestions()` / `fill_kinds()` on the Vault. UI: kinds,
colour, split wedges, label collisions and the legend's kinds in
`src/lib/map.ts` under Vitest; the curated icons in `src/lib/pinIcons.tsx`;
`MapView.tsx` redrawn with HTML pins; `MapLegend.tsx`, `KindPicker.tsx`,
`PlaceKindsCard.tsx`, `src/lib/atlas.ts` and `src/lib/fillKinds.ts`; the
atlas in `public/atlas/` from `scripts/atlas.mjs`. Where the build departs
from the decisions above:

- **(6) Values to colour are picked from their own chip list** in the Colour
  by section, not by clicking the filter chips: one chip meaning both "show
  only" and "colour" would make every click ambiguous. The five colours are
  the route palette, so a Tag coloured first and the first Journey share a
  hue; the legend names both. The chosen values are session-only, like the
  Tag chips (§19.13); Colour by itself persists.
- **(9) The atlas is zooms 3–7, not 3–8, and its relief comes from Mapzen's
  Terrain Tiles**, not Natural Earth's raster (unreachable, and too coarse
  past zoom 6). 9 MB of relief and 434 KB of shapes. ADR 0018 is amended.
  The atlas colours are a fifth Skin group, *Map atlas*, not tinted by
  Colour intensity.
  *Superseded for the Map view (spec #419, §44):* the relief tiles are gone;
  the Map bundles heights at zooms 3–11 (34.4 MB) and draws its relief from
  them. The *Map atlas* group still colours land and water.
- **(10) A name also hides when it would cover someone else's pin, or when
  its own pin is buried under a busier one's** (Gethsemane under Jerusalem at
  zoom 7), since a name beside the visible pin would label the wrong Place.
  More-mentioned pins sit on top. A Stop's name wins collisions but can hide
  too: its number is in the badge on its pin, which never hides.
- **(12) The New Place dialog carries the kind picker too**, filled by a
  gazetteer pick. Its field is `place_kind`: the dialog's fields are shared
  across types, and a Source's default `kind: article` had leaked into new
  Places. Settings edits a custom kind's label and icon, never its name,
  which is the text in the Places.
- **(13) Matching**: a Place's title against gazetteer names without their
  number; when several entries share it, the one nearest the Place within
  half a degree, and none when there are no coordinates and they disagree.
  The offer sits under the legend's "No kind" row and as a Command,
  `map.fill_kinds`. A batch the app writes itself now announces the change to
  its queries (`announceChanged`), since engine events do not reach the dev
  bridge or the web build.

### Open

- Which online layer serves the close-up detail from zoom 8, and on what
  terms: it is still OpenStreetMap's standard tiles, as before this session.
  *Settled for the Map view (2026-12-29, issue #418):* it has no online
  layer; only Set location keeps OpenStreetMap's tiles past zoom 7, until
  #412's part 3. *Settled for every map (#432):* no map has an online layer,
  and the content policies name no OpenStreetMap host.

## 28. Sources: a kind picker, Properties out of the header, a Shelved sidebar (grilling session, 2026-10-17)

Four complaints from use: a Source's kind was a plain text field on its Hub; every Hub opened on a grid of Properties, which reads as the page's content and confuses; the sidebar listed Sources flat, ignoring their parents; and on a Source's Hub the capture box, its parts and its Clippings sat below the fold. Vocabulary in [CONTEXT.md](../CONTEXT.md) is unchanged except that a Source's kind is now a closed set of nine and the sidebar arranges Sources on Shelves. This supersedes §13.2(a) on where Properties sit.

### Decided

1. **A Source's kind is a closed picker of nine**: book, chapter, periodical, issue, article, video, talk, podcast, other — the same list the New dialog already offers. Shown as a chip in the Hub header, the way a Place's kind is, and left out of the Properties grid. The user cannot add Source kinds: Shelves are keyed by kind, so a custom one would only ever reach Unshelved, which "other" already covers. A hand-written value the app does not know (`kind: sermon`) is shown as-is with a hint that it is Unshelved; picking a known kind replaces it, and nothing rewrites the file unasked (ADR 0003). `kind` stays `PropertyType::Text` in the engine (§20.3).
2. **Properties leave every Hub's header.** The header keeps what identifies the page: type, title, Tags, and the values a type edits with a control of its own (a Source's kind and Cover, a Place's kind and mini-map, a Topical Subject's Aliases). The rest of the Properties grid moves to its own **Properties** section near the bottom, open, edited inline as before, after Backlinks and Unlinked mentions and directly above About — the two sections that are the file's own content, together. Writings are unchanged: their Properties stay in the right panel.
3. **A Source's header**: a breadcrumb of its parents above the title (*Watchtower › June 2024 issue ›*), each step opening its Hub, with an edit button opening the existing "Part of" picker; a muted line under the title built from kind and date ("Book · 2019"); a compact Cover beside the title, about 96px wide rather than 160. A top-level Source has no breadcrumb, and its "Part of" is edited in the Properties section. `date` and `url` move down with the other Properties; Open URL stays in the toolbar; `cover` stays owned by the Cover.
4. **A Source's Hub, top to bottom**: header; capture box; **Contains** (its parts and the add-a-part row) as a section of its own, shown when the Source has parts or is a container kind (book, periodical, issue); Clippings; reading trail; then Boards, Backlinks, Unlinked mentions, Properties, About. Contains moves out of the end of the reading trail because it is navigation, and capture, Contains and Clippings are what a sitting with a Source is for. The capture box is the editor (§12.2, spec #206), in Clipping and Note mode: Ctrl/⌘+Enter creates and the box keeps the focus, empty, for the next capture; a Clipping is typed bare and stored quoted on every line, markdown kept inside the quote; a Picture dropped in is named after the Source (ADR 0019).
5. **The sidebar arranges Sources on Shelves.** One folder per Shelf kind, in Shelf order (Books, Periodicals, Videos, Talks, Podcasts, Articles, Other), then Unshelved; empty folders are hidden. Same rule as the Library (`shelve()` in `src/lib/library.ts`), so a Source stands in the same place in both: a chapter is under its book in Books, never in a Chapters folder, and a parentless chapter or an unknown kind sits in Unshelved.
6. **Inside a folder, Sources nest by parent**, to any depth (periodical › issue › article), sorted naturally. A parent row is a real Source: clicking it opens its Hub, its chevron folds its parts. Folders and parents start collapsed; the folder and parents of the open Source unfold on their own so the active row is always visible. Nothing is inherited from a parent (§20.9); "inheritance" in the request meant nesting.
7. **Picking chapter or issue on a Source with no parent opens the "Part of" picker** at once, narrowed to the kind that holds it (books for a chapter, periodicals for an issue), with its "Create X" row. Dismissing it keeps the kind and leaves the Source on Unshelved, in the Library and the sidebar alike: fast capture is never blocked (§20.2). The reverse does nothing automatically — a book with chapters changed to a video keeps its chapters.

### Declined

- User-defined Source kinds, as Places have (§27.12): they could only ever be Unshelved.
- A collapsed Properties disclosure in the header, or a right panel on Hubs: both keep Properties as the first thing the page offers.
- A sidebar tree by parent alone, without kind folders.
- Folders for chapters and issues: the junk drawer §20.1 rejected for Shelves.

8. **A Source's page announces a saved change of its parent or kind** (`announceChanged`). The sidebar, the Library and the breadcrumb all read `library()`, and the engine announces only changes made outside the app, so without it a part moved from its breadcrumb stayed under its old parent until something else changed. Found walking the web build, whose in-memory files have no mtime to key on either.
9. **On a phone the Cover sits under the title**, small, with "Save a copy" beside it: beside the title, the column left breaks a title like "The Watchtower" mid-word at 375px.

### Open

- Nothing from this session.

## 29. Panes: two documents side by side (grilling session, 2026-10-29)

Studying means reading one document while writing another: a Note beside the Clipping it answers, or a Person's Hub beside a meditation. §22.1 declined a general split pane because it needed per-pane history, a rule for which document the side panel and the Command Palette act on, and a rule for Back. This session gives those rules. Vocabulary in [CONTEXT.md](../CONTEXT.md): **Pane**, **Window**, **Tab**. Spec #35.

### Decided

1. **At most two Panes in a Window**, side by side, never stacked. Each has its own view, its own Back and Forward, and its own talk/Board split (§22), which keeps working inside it.
2. **The last-used Pane** is the one a press or a key went to last. The side panel, the Command Palette, Back and the editor Commands follow it, and Commands that open something ("New Clipping") open it there. It is marked by a thin line along its top. Focus alone does not move it: a dialog closing hands focus back to the Pane it came from, which would take the side panel away from a Pane just opened.
3. **Cmd/Ctrl-click on a link opens it in the other Pane**, opening the second Pane from one. The Command "Open in other Pane" (also a button in a document's header) does the same for the page in use; "Close Pane" closes the last-used one and "Swap Panes" swaps their sides, each keeping its width. *Extended (spec #580):* every whole-pane view opens in the other Pane too, where two fit: from **Open in other Pane** in its header (the icon and wording documents use, on its current view), from a Cmd/Ctrl-click on it in the sidebar (Settings at the bottom included; a plain click still opens it in the last-used Pane), and from a Cmd/Ctrl-click on a button of a page that leads to it (Show on map, Show Places on map, the small timeline, the local graph, the Family tree), which opens it on what the button asks for and leaves the page in its Pane. After the header's button the focus goes to the Pane just opened, which becomes the last-used one; after a sidebar Cmd/Ctrl-click it stays on the sidebar's entry. Menu entries and the Command Palette open in place, whatever key is held.
4. **The side panel is drawn once, beside both Panes**, for the last-used one's document, rather than inside a Pane between them.
5. **Width.** Two Panes show when each gets the split's minimum, `MIN_PANE` (320px). Below it, and always on a phone, only the last-used Pane shows; the other stays in state and returns with the room. Where two do not fit, a Cmd/Ctrl-click opens as a plain click. A divider resizes them, as in §22.4.
6. **One pure reducer** (`src/lib/panes.ts`) owns every transition; the store renders each Pane through a scope that gives its views that Pane's view, history and split.
7. **The layout is restored per Device and per Vault** (`localStorage`, keyed by the Vault's root): two Panes come back with their views, the last-used one and the divider, without their histories. A single Pane saves nothing, so the app opens on Home as it always has. A document gone since shows Home in its place.
8. **One live document per id** (`src/lib/liveDocument.ts`). Every Pane showing a document shares one copy of its text, which alone saves it, so one Pane can never save over the other's typing. Each editor joins it: its typing goes in, and the other editors apply it at once as the smallest change, kept out of their own Undo, so their caret stays put. A load, a restored Version or a panel rewriting the text replaces it wholesale in every editor. The last Pane to close it saves what is pending (unless it is opened again in the same turn, a remount). It is looked up during render but registered (its flush, its Window session) only when an effect retains it. A desktop Window (#51) keeps its own, kept the same as the other Windows' as decision 9 says.
9. **Windows (#51), desktop only.** The Command "Open in new Window" asks the engine (`open_window`) for a separate app Window on the document in the last-used Pane. Each Window has its own Panes and history; a secondary Window shares the Vault the main one opened rather than opening it again, and neither restores nor saves the Vault's Pane layout, which stays the main Window's. Every Window talks to the same engine process, so the engine is the one authority that orders their typing. A Window showing a document joins its session (`doc_join`, which hands a newcomer the text the others show, typing not saved yet included) and sends each change as a text operation on the revision it last saw (`doc_sync`); the engine takes it only if no other change came first, and otherwise hands back what the Window missed, over which the Window rebases its own typing (operational transformation: `src/lib/textOp.ts`, `src/lib/docSync.ts`) and sends it again. The engine never transforms, it orders (`engine::windows`), and tells the other Windows a document changed (`doc:poke`). So two Windows typing at the same instant both keep every keystroke and end on the same text. Every Window saves the merged text when it changes, whoever typed it, so whichever saves last the file holds what they all show; the engine remembers the Windows' saves, so the watcher's echo of one is not taken for an edit made outside the app, and an edit made outside is taken by every Window as a change (typing not yet sent survives it) unless typing is still unsaved, when it is shown as a change on disk. No typing is lost to a Window going away: a secondary Window saves (changes sent first) before it closes; closing the main Window, Quit in the tray, Cmd+Q or the app menu's Quit (`RunEvent::ExitRequested`, held once) has every Window save first (`windows:flush`, a few seconds at most), then quits, and so does installing an update before the installer runs (`flush_all_windows`); unless the main Window hides to the tray for background sync. Only the main Window opens, closes, leaves or moves a Vault: first every other Window saves and closes (`close_other_windows`), then every document there saves and is let go, and the engine ends every session, so no text of one Vault reaches a document of the next with the same id. Closing a secondary Window leaves the main one. Not on a phone, not in the web build, not through the dev bridge: none of them can make a Window. Checked by hand, since Cypress drives a single webview.

10. **Tabs (spec #642, 2027-01-01), desktop only.** A Window holds a row of tabs, each a whole arrangement (one page, or two Panes with their histories, the last-used one and the divider), never one page per Pane, so there is only ever one row. Tabs live in the same reducer (`tabsReducer` in `src/lib/panes.ts`): every Pane action goes to the tab shown, beside `newTab`, `showTab`, `closeTab` and `cycleTab`. They are available where two Panes fit (decision 5); elsewhere only the tab shown is drawn, and no tab is lost. The row (`src/components/Tabs.tsx`, a `tablist` with arrow keys, Home and End) shows from the second tab on, above the Panes; a tab with two Panes is named after both, "David on the Run | Map". A new tab opens on Home at the end of the row and is shown at once: from the row's **+**, a New tab button beside search in the sidebar, or the Command **New tab** (Cmd/Ctrl+T). **Next tab** and **Previous tab** (Ctrl+Tab and Ctrl+Shift+Tab on every system, a literal Ctrl even on macOS) go round the tabs and exist only with two or more. **Close tab** (Cmd/Ctrl+W, or the × on a tab) shows the tab after it, else the one before, with the focus there; with one tab left Ctrl+W does nothing and Cmd+W on macOS closes the Window as before, through an app menu whose own Close replaces Close Window (`src-tauri/src/menu.rs`, `src/lib/appMenu.ts`): the menu tells the Window in front, which listens on itself only (so one Cmd+W acts in one Window) and from the moment it starts (so Close closes it before a Vault is open, and during a Delivery). A tab not shown is unmounted (no live Map); its scroll is kept in memory per Pane (`src/lib/paneScroll.ts`) and what was typed is saved by the live document (decision 8) before it is left. Tabs are kept on the Device, never synced; until they are kept across restarts (#586), the saved layout (decision 7) is the Panes of the tab shown.

### Declined

- More than two Panes, Panes stacked vertically. *Tabs, declined here on 2026-10-29, are in since 2027-01-01 (spec #642, decision 10):* with two Panes at most, looking at something else meant losing the pair that was open, and finding both pages again.
- Dragging a Pane out into a Window.
- Making a Pane last-used on focus (decision 2).
- Testing Windows with Cypress, which drives a single webview: they are checked by hand, and their rules in unit tests (`engine::windows`, `docSync.test.ts`).

## 30. Period: one time-and-place filter for the Timeline and the Map, with region Borders (grilling session, 2026-10-29)

The Timeline knew *when* but not *where*, the Map *where* but not *when* (§19.6 had deferred its era filter), so "all prophets in Judah between 640 and 580 BCE" could be asked nowhere. Nothing tied a Person to a Place except an Event naming both, and a region was a name at one point, so "inside Judah" meant nothing. Issue #34, built in slices #41–#47. Vocabulary in [CONTEXT.md](../CONTEXT.md): **Period** and **Border** are new; **Place**, **Person** and **Map** are updated. Border storage is ADR 0023. This supersedes §19.6's deferred era filter.

### Decided

1. **One Period, shared.** A Period is a stretch of years, either end open. The Timeline and the Map share it, with the Places and Tags chosen beside it, as one `PeriodFilter` in app state: set it on one view and the other shows the same. It lasts until the app closes, like the Timeline's search. The Timeline's own filters (Kinds, Dates, search, the cull) and the Map's own (MapFilters) keep their view-specific parts.
2. **The rules live in one pure module**, `src/lib/period.ts`, tested once by Vitest, used by both views (client-side, as §16.11):
   - whatever overlaps the Period is in, whatever lies wholly outside it is out, the final year included;
   - a Person or Event with no Date is out, and counted: the Period row says "14 undated not shown"; *Superseded on the Timeline (§53, spec #385):* the row of filters says it, beside the Period's entry.
   - a Place with no Span is always in;
   - only a Place's Span missing one end runs on without limit that way ("founded 1000 BCE" still stands in 500 BCE). Anything else with a single Date counts at that Date alone: a Person with only `died` is in a Period only if it holds that year, and an Event with only `start` is a moment;
   - several Places mean any of them; Tags combine with Places and the Period.
3. **The Period reads as text** on both views ("640–580 BCE", the era named once when both ends share it) and clears in one click. The years are typed as positive numbers with a BCE/CE toggle each; ends typed the wrong way round are put in order.
4. **Person↔Place ties** (#41). A Person is in a Place for life by naming it in `places` (the existing List, reused per ADR 0006); through an Event naming both, only for the Event's time. An Event is in the Place it names. The engine answers them as one query (`placeTies`), each with the Event's `start`/`end` or none. *Since §38.3*, a third kind: a Person is in the Place named as where they were born or died (`born_place`, `died_place`) at that Date alone, never for life; each tie carries its kind (`places`, `born`, `died`, `event`). A Place's Hub lists the People tied to it, a Person's Hub its Places, from both sources, each with when.
5. **Places in the filter** (#44) keep themselves, and the People and Events tied to one of them while the tie holds within the Period. A Tag keeps what carries it, and also a Place where something carrying it, and itself in the Period, is tied in the Period: "prophet" keeps Jerusalem while Jeremiah is there. The Period row has a searchable Places picker and a chip per chosen Place and Tag, each with ✕. *Superseded on the Timeline (§53, spec #385):* the picker is under **Places** in the row of filters, and each chosen Place and Tag is one of its entries, with ✕.
6. **The Timeline** (#42) gains the Period row (from/to fields, the text, Clear, the undated count, the Places and Tag chips). Its zoom stays independent of the Period. *Since §53:* setting a Period on the Timeline moves the view to it; moving and zooming still never change the Period. The Tag chips moved out of the Timeline's own Filter state into the shared one. On the Timeline the Period row gave way to the row of filters; the Map keeps it. *Superseded (§54, spec #533):* the Map has the same row of filters, so the Period row is gone from both.
7. **The Map** (#43) gains the same row and a two-ended time slider under it, over every year the Vault's Dates name: its ends widen or narrow the Period, its middle moves it whole, by drag or keyboard. The view no longer refits while the slider moves. In a Period the Map shows the Places that overlap it, only the Journeys whose Span overlaps it (in the **Journeys** list too, §56; an undated Journey stays, like a Place), and each Event of those years as a small mark beside its Place's pin. Journeys answer to the Period alone, never to the shared Places or Tags: they are routes, not Places. With a Period set, a click on a pin opens its card listing the **People here** in those years; without one it opens the Hub as before. *Revised (spec #433, §48):* the card opens with or without a Period; the Hub opens on a double-click or from the card's **Open Hub**. People are never marks of their own. *Superseded (§54, spec #533):* the Period row is the Map's row of filters; the slider shows under it once Period is opened, and its ✕ closes it while the Period stays.
8. **Borders** (#45, #47, ADR 0023). A region Place may have a Border: a `.geojson` file beside the Place, named in its built-in `border` Link Property, so the Place stays plain markdown. **Draw Border** (a Command, and a button in the Hub's Border section) is a drawing mode on the Map: click corners, drag one to move it, double-click to close; **Edit Border** brings the corners back, **Delete Border** removes the Property after a confirm, and the file unless another region names it; deleting a region deletes its Border file the same way, as a Composition's Board goes with it. Only a region has a Border: the engine refuses the commands for any other Place, and the Hub and the Commands offer them only on a region. A `border` that names anything but a `.geojson` file inside the Vault (a note, a path out of it) is reported on the Hub and never read, written or deleted. **Import Border** copies a picked `.geojson` whole, every piece kept (islands, separate parts); a file with no Polygon or MultiPolygon is refused with the reason and nothing is written. A missing, malformed or not-yet-downloaded file is a warning on the Place's Hub, and the region is shown by its name, as one without a Border is.
9. **A Border is drawn** as a filled, outlined area in the region's pin colour, from Skin tokens, so it follows the Skin and dark mode. It has no dates of its own: it shows only while its region is in the Period, so Judah and Roman Judea never overlap on screen. A region with a Border and no coordinates goes through the Period module too.
10. **Pairing and iCloud carry Borders whole.** A Border is edited in place, so unlike a picture (ADR 0020) the same name can hold different bytes: the file carries an `updated` stamp as a top-level foreign member (RFC 7946 §6.1) and the newest write wins, as config files do (ADR 0016), "newest" being the later of that stamp and the file's modification time, so an edit made in another tool counts. Only the files some region names travel. A deletion leaves a tombstone in a per-Device register beside the index, carried in the Border manifest: a peer holding an older copy deletes it, one holding a later edit keeps it (ADR 0023).
11. **A region contains what lies within its Border, and nothing else** (#46). The engine computes containment at index time: point in polygon, over Polygons and MultiPolygons, holes respected, a Place on the line counting as inside. It keeps each region's polygons in the index beside the Places inside it, and recomputes when a Place is indexed, when a `.geojson` file changes on disk or arrives by Pairing, after every Border command, and on every scan (ADR 0023, Consequences). A region with no Border, or with one that cannot be read, contains nothing. The `regions` query answers every (Place, region) pair; both views expand a chosen region to its Places before the ties are weighed, and a region counts for a Tag where something tied to a Place inside it does. Containment follows the region's time (CONTEXT.md: Border, a changed rule is another Place with its own Span): with a Period set, a chosen region takes in its Places only if its own Span overlaps the Period, and a region with no Span always does. So choosing Judah in Paul's day takes in nothing, as the kingdom had ended. *Revised in review:* containment first had no time of its own, which kept Jerusalem chosen with Judah after 587 BCE. A region's pin card lists the People tied to the Places inside it as well as to the region.
12. **The demo vault** gains Judah (a region, 997–607 BCE, with a Border taking in Jerusalem, Bethlehem, Gethsemane and Anathoth), Anathoth, and two dated prophets, Jeremiah and Isaiah, tagged `prophet` with their `places`, so the Tutorials and Cypress can ask "prophets in Judah, 640–580 BCE" for real.
13. **Tutorials.** The Timeline Tutorial walks a Period, Places, and a region question; the Map Tutorial walks the slider, Event marks, the pin card, drawing and importing a Border, and a region question across the Period. Both in en and fr, with Cypress walks.

### Declined

- Several dated Borders on one Place (ADR 0023): a change of rule is a new Place.
- A `region` link on a Place as a second way of saying "inside": two answers to "is Bethlehem in Judah?" would drift apart.
- Per-Stop dates on Journeys.
- People as marks of their own on the Map: the pin card lists them instead, so the Map does not fill with people.
- A bundled dataset of historical borders. *Still declined (§46):* the rough Borders that come with the app say about where a region was, not where its Border ran in a given year, and one enters the Vault only when the user asks.

### Open

- Containment is planar, in degrees. Fine at the scale of the Bible's regions; a Border crossing the antimeridian would need splitting.

## 31. Folders for Notes and Compositions (issue #143)

A Vault with hundreds of Notes, or a speaker's years of talks, became one long list in the sidebar, sorted by title, and a folder made by hand in `Notes/` was indexed but invisible as a folder. Issue #143, built in parts #146–#150. Vocabulary in [CONTEXT.md](../CONTEXT.md): **Folder**.

This does not reopen §12's declined "Folder file tree as the sidebar": the sidebar stays grouped by type, and Folders arrange documents *within* the Notes and Compositions groups.

### Decided

1. **A Folder is a real directory** under the type's own folder (`Notes/Sermons/2026/x.md`), not a Property or an app-side list: Obsidian opens it as it is (ADR 0003), there is no new syntax, and folders made by hand appear for free. Only Notes and Compositions have Folders; Sources keep their Shelves, Clippings stay unlisted (ADR 0013), Hubs stay flat.
2. **Arrangement only.** Nothing but the sidebar reads a Folder: no Folder filter in search, the Command Palette, the Graph, Home, Candidates or the Clippings view.
3. **The tree** is drawn like the Source tree (§28.6): Folders first, then documents, both in natural order ("Week 2" before "Week 10"); a Folder's row counts the documents inside it, nested ones included. A chevron folds each; tapping a Folder only folds it, tapping a document opens it. Long names truncate with the full path in the tooltip, and the indent stops growing after four levels so labels keep room.
4. **Open Folders are remembered per Device and per Vault** (local storage, never the Vault). Folders start folded; opening a document unfolds the Folders holding it, once: a Folder folded afterwards stays folded.
5. **The engine lists the Folders** (`Vault::folders(type)`: nested and empty directories, relative to the type's folder), checked as every path is: hidden directories are skipped and a link is neither followed nor listed (#87). A Folder holding a document also appears from the document's own path, so the tree stands if the list is late.
6. **A document outside its type's folder** (the Vault root, `Study/`) is listed in its group under its real path from the Vault root, in a Folder marked with a leading `/` (`/Study`, or `/` for the Vault root itself) listed after the type's own, so the sidebar never misstates where a file is.
7. **Outside changes show within seconds.** The watcher reacts to directory events under `Notes/` and `Compositions/` (`Vault::folder_changed`): the documents under a Folder that went away are forgotten, those under one that appeared are indexed, each keeping its id, so a Folder renamed in Finder moves its documents rather than listing them twice.
8. **Moves follow their Boards everywhere** (#146): every change of a document's path goes through one engine function, `relocate()`, so a Composition's Board and other Boards' cards follow a rename, and a move arriving from another Device; such a move also removes the Folders it emptied there, never one the user kept empty. Empty Folders are plain directories, not carried by Pairing.
9. **Making and deleting Folders** (#148). The Notes and Compositions groups and every Folder row have a "…" menu, always shown so a phone reaches it, and opened by a right-click on desktop: the group's offers New folder; a Folder's offers New Note (or Composition) here, New folder and Delete folder. A Folder row's `+` is New Note here. Names: not empty, no leading dot, none of `/ \ : * ? " < > |`, unique among siblings ignoring case; the typed capitalisation is kept, since a Folder has no `title` to carry it. The sidebar checks the name first, to say what is wrong in the app's language; the engine checks again (`Vault::create_folder`). Delete works on an empty Folder only: any file (a document, a picture, a `.canvas`, a file iCloud evicted) refuses it, named in the message; `.DS_Store` and `Thumbs.db` do not count and go with it (`Vault::delete_folder`). Folders inside the type's folder only: a Folder shown with a leading `/` has no menu. The rows of a tree share one menu, opened at the row that asks (`src/components/RowMenu.tsx`): a closed Radix menu still listens to every key, so one per row made typing slower with each Note.
10. **New here.** `Vault::create_in` puts a new document in a Folder, checked like any path from the UI (#87). Only a Folder's `+` or menu asks for it, through the New dialog, which says which Folder; the New dialog opened anywhere else, Home's quick capture and the palette's New commands still create at the top of `Notes/` or `Compositions/`. Capture never asks where.
11. **Moving documents** (#149). `Vault::move_document(id, into)` moves a Note or Composition into a Folder of its own type (`into` relative to the type's folder, `""` for the top), through `relocate()`, so a Composition's Board and other Boards' cards follow it. A move never renames: a Folder already holding a file of the same name, ignoring case, refuses it, naming the clash, and no " 2" is added. A move never leaves the type's folder (a Note never goes into `Compositions/`; changing type is another feature); a document stored outside it moves under it; a file still downloading from the cloud is refused. The Folder it leaves stays. In the sidebar, every document row has a "…" menu (always shown; right-click on desktop) with **Move to folder…**, which is also the Command `doc.move_to_folder`; both open the Folder picker (`PickerShell` without its button: a Popover on desktop, the picker Sheet on a phone). On desktop, chosen from a row's menu (its "…" or a right-click), the Popover opens to the right of that row, top edges level, shifted up to stay inside the window (#200), and closes if that row leaves the sidebar while it is open (sync removes it, its group or Folder folds, the sidebar collapses), moving nothing; run from the Command palette, it opens at the top centre of the window. On desktop a document can be dragged onto a Folder of its group, or onto the group for the top; only those light up, and the other group is simply no drop target (a drop there does nothing, without a message). No drag at phone width; "Move to folder…" is the way there, and the keyboard's way everywhere. A clash the sidebar can see (another document of that name) is said in the app's language, by the picker and on a drop alike; the engine checks again.
12. **Renaming and moving Folders** (#150). A Folder's "…" menu is complete: New Note/Composition here, New folder, Rename, Move to folder…, Delete folder (empty only). Rename uses the name dialog with #148's rules; a name a sibling already has, ignoring case, is refused, never merged (a rename that only changes case is not a clash with itself). Move to folder… opens the Folder picker, on desktop beside the Folder's own row (not its unfolded contents), as for a document (item 11); it never offers the Folder itself or one of its own Folders; on desktop a Folder can be dragged onto another Folder or onto its group, and neither it nor its own Folders light up. The engine (`Vault::rename_folder`, `Vault::move_folder`) renames the directory, everything in it included, then takes every document inside through `relocate_all`: all of them are indexed at their new paths before any Board is rewritten, so other Boards' cards follow, and a moved Composition's own Board refs are recorded again. Titles and `[[links]]` are untouched: a link names a title, not a path. A Folder holding a file still downloading from the cloud is refused. Open Folders inside a renamed or moved Folder start folded again.

## 32. Kinship and the Family tree (night build, 2026-11-20)

Nothing in the app said that Jacob's father was Isaac, that Leah and Rachel were his wives, or which of his sons were Rachel's: a `father: "[[Isaac]]"` was a backlink labelled "father" and nothing more, so the genealogies a Bible student studies could only be read as prose. Issue #144, built in parts; this section opens with #151 (tickets #160, #162, #169), and the later parts add their decisions below. Vocabulary in [CONTEXT.md](../CONTEXT.md): **Kinship** is new, **Person** is updated. Storage is ADR 0024.

### Decided

1. **Kinship is three built-in Properties on a Person** (#160, ADR 0024): `father` and `mother`, one link each, and `spouses`, a list of links, written in front matter as ordinary links (`father: "[[Isaac]]"`, `spouses: ["[[Leah]]", "[[Rachel]]"]`), so ADR 0003 holds and Obsidian reads them as links. They join the engine's `BUILTIN` list (ADR 0006); their labels are localised like every built-in, the names in files stay English. The Person template is unchanged: a new Person does not start with empty Kinship fields. A Vault whose schema declares one of the names with another type keeps it; the Kinship query reads the links in the value whatever the type. **Amended (2026-12-26):** `ancestors` is a fourth, for skipped generations (item 17, ADR 0027).
2. **Stored once, derived the other way** (ADR 0024). A tie is written on the child (`father`, `mother`) or on either spouse; children and siblings are never written. The app reads the other direction at read time and never writes a file to keep two ends in step: Isaac's Hub lists Jacob and Esau among his Children from their `father`, and Leah's lists Jacob among her Spouses because Jacob names her. A spouse named on both sides is one tie.
3. **One engine query, one derivation module.** The engine answers `Query::Kinship` with every Kinship edge in the Vault as written (`character` names `kin` as its `father`, `mother` or `spouse`), read from the links table, plus warnings (`crates/engine/src/kinship.rs`, `Index::kinship`). No new Tauri command: it goes through `engine::api` like every read, so the web build shares it. The whole graph goes to the UI (a Vault holds hundreds of People, not millions), where `src/lib/kinship.ts` indexes it both ways and derives one Person's Family. The Family tree builds on the same module.
4. **Derived relations** (`familyOf`):
   - a parent's **Children** are grouped under the other parent each child names, the spouses' order first, then any other parent, then the children naming no other parent, who stand under this parent alone (no heading when they are the only group);
   - **Siblings** are the People sharing a father or a mother, half-siblings included, grouped by the parents they share: both parents first, then the father's side, then the mother's;
   - **Spouses** are those the Person names, in the order written, then those naming them.
5. **Bad data is reported, never rewritten** (#162). On a Person's Hub the Family section shows, inline, a Kinship Property naming something that is not a Person (a Place), a `father` or `mother` holding more than one link, and a Person who is their own ancestor, with the path of the cycle. The bad tie is left out and the rest is shown: of two fathers neither is used, and the parent ties on a cycle are dropped so whatever walks the tree ends. A link to a page that does not exist is no warning: following it creates the page as before, and it joins Kinship once its type is Person. Kinship on a page that is not a Person is ignored.
6. **The Family section** (#160) on a Person's Hub, after Dates and before Places, is read-only in this part: `father`, `mother` and `spouses` stay ordinary Property rows. Rows: Father and Mother always, an empty slot reading "Not named" when unset; Spouses, Children and Siblings only when not empty. Every Person is a chip that opens their Hub; chips wrap, and long names wrap inside the chip. Each row puts its label above its chips at every width, so a phone, a narrow Pane and a desktop read alike (one column).
7. **The demo Vault** gains the patriarchs with their Kinship: Terah, Abraham (already there), Sarah, Hagar, Ishmael, Isaac, Rebekah, Esau, Jacob, Leah, Rachel, Bilhah, Zilpah, Joseph, Benjamin and Judah, plus Dan and Gad so each of Jacob's four wives has a child. Every one is dated, so the demo's People stay all dated (the Timeline's undated count). Judah is titled "Judah (son of Jacob)", because the region Judah already holds that title and a shared title is ambiguous to links.
8. **Tutorial**: `family-tree` (en, fr, the `family-tree` diagram) is listed first on a Person's Hub; its walk reads Jacob's, Isaac's and Joseph's Family. Cypress: `family.cy.ts`, `tutorials/family-tree.cy.ts`, and a Family case in `locales.cy.ts`.
9. **Editing Kinship** (#152, tickets #170, #171). The Family section is where Kinship is edited, so it never reads as front matter: on a Person's Hub the Properties list no longer shows `father`, `mother` or `spouses` (nor, since item 17, `ancestors`) (they join the Hub's owned Properties, like a Span or the Aliases). Item 6's read-only section becomes:
   - **Father** and **Mother**: a chip and a × that clears it, or an empty slot reading "Choose…" that opens the **Person picker**. Picking writes `father: "[[Isaac]]"` (or `mother`); clearing removes the Property. A Property the section cannot read (two links, a Place) still shows the ×, and choosing replaces it: that is how bad data is corrected now that the rows are hidden.
   - **Spouses**: "Add spouse" appends `"[[Leah]]"` to `spouses`, keeping the entries already written as they are; a × removes the entries naming that spouse, and the Property with the last one. Only the spouses this Person's own file names have a ×: one named only by the other side is in the other file, and removing it here would mean writing a file the user is not on.
   - **Add child** and **Add spouse** stand below the rows even when Spouses and Children are empty, so a Person with no kin can start both.
10. **The Person picker** is the existing `DocPicker` (`src/components/Dialogs.tsx`), given `aliases` (search by title or Alias, accent-insensitive, through `matchByName` in `src/lib/names.ts`) and a "Create Person “X”" row when no title or Alias is what was typed. It opens in `PickerShell`: a Popover beside the button on a desktop, the bottom Sheet on a phone, its list in the flow so a long name wraps. Creating goes through the existing create command with no fields, so a new Person starts from the unchanged template, then the link is set. The Person itself is never offered (no one is their own parent, spouse or child), nor a spouse or child already there.
11. **Add child writes on the child, never on the parent.** The child's file gains `father: "[[Isaac]]"` (or `mother`), read and written through the engine (`get_document`, `save_document`) after any typing in the child's own Pane is saved, then announced so every Hub refetches. Which parent: asked the first time ("Is Isaac the father or the mother of Jacob?", two buttons in the same picker), then defaulted from the role this Person already plays for another child (`parentRoleOf`); a Person who is someone's father and someone's mother (bad data) is asked every time. A child whose file already names another father (or mother), even one that is not a Person, is refused with a message naming them and nothing is written (`checkAddChild`); one already naming this parent is left as it is.
12. **Writes and errors.** Father, Mother and Spouses are this Person's own front matter, edited like any Property on the Hub (`setField`, saved at once, the header's save status on failure). A failed Add child or Create Person shows the error toast and leaves the slot as it was. Nothing is written except by a pick, a clear, a remove or Add child.
13. **Tutorial**: `family-tree` gains the editing steps (choose Leah's Father, creating Laban; Add child on Joseph, creating Manasseh and answering the question); its Try it once is setting a Father. Cypress: the editing cases in `family.cy.ts`, the picker, the question and the refusal in French at phone width in `locales.cy.ts`, the new steps in `tutorials/family-tree.cy.ts`.
14. **Relations** (#153, ticket #172; CONTEXT.md: **Relation** and **Tie** are new, **Person** gains its Relations clause). A tie between People that is not Kinship (Elisha's mentor is Elijah) is a **Relation**: any link (or list-of-links) Property on a Person whose target is a Person, except `father`, `mother`, `spouses` (and, since item 17, `ancestors`) and `aliases`, named in the user's own word (`mentor: "[[Elijah]]"`). No new Property name, no new table, nothing written: the links table already carries each front-matter link's `property`. Like Kinship, a Relation is read from the links whatever type the schema gives the Property.
    - **One query.** `Query::Kinship` also answers `relations`, each as written (`character`'s `property` names `other`), in Person-title order then the order written (`kinship::read_relations`). A link to a Place, a Source or a page not yet written is no Relation and no warning (`places` is a Tie, not a mistake); a Person naming themself is dropped, and the same Person named twice under one Property is one Relation. Still the whole Vault: no per-Person filter, as the Family section already asks for the whole graph.
    - **The Relations section** on a Person's Hub, after Family and before Places, hidden when there are none: one row per Relation, "mentor: Elijah" on the Person naming it, then "mentor of: Elisha" on the Person named, ordered by the namer's title (`relationsOf` in `src/lib/kinship.ts`). The label is the Property's name as written (through `propertyLabel`, so a built-in name would show its localised label); the inverse is "<label> of" (fr "<label> de"). Read-only: a Relation stays an ordinary Property row, edited in **Properties**. Relations are not drawn in the Family tree.
    - **Demo, Tutorial, tests.** The demo Vault gains Elijah and Elisha, dated approximately ("c. 980 BCE"), since every demo Person is dated (item 7), with no Place so the Map and the Place-filtered Timeline cases are unchanged, with `mentor: "[[Elijah]]"` on Elisha. `family-tree` gains a step reading Elisha's and Elijah's Relations before its Try it once, and a Good-to-know line. Engine: a Relation in both directions, and Kinship, `aliases`, a Place, a page not yet written and a Place naming a Person are not Relations (`index.rs`), plus the demo's one Relation (`tests/demo_vault_kinship.rs`). Cypress: a Relations block in `family.cy.ts`, a Relations case in `locales.cy.ts`, the step in `tutorials/family-tree.cy.ts`.

15. **The Family tree view** (#154, tickets #173, #174; CONTEXT.md: **Family tree** is new). A whole-pane view, registered once in the view registry (`src/lib/views.ts`, kind `family-tree`, a simple kind after the Map, so the views already listed keep their places): "Go to Family tree" and the sidebar entry come from there, and a saved two-Pane layout restores it by its kind. It draws every Person who has kin, each unrelated family as its own tree side by side (the largest first); a Person with no kin is absent. Nothing is written: it reads the Kinship query and `kinGraph`. Clicking (or Enter on) a person opens their Hub; the focused view, the person card and the search box are #155.
    - **Layout** (`familyLayout` in `src/lib/familyTree.ts`, pure, unit-tested): a hand-written layered (Sugiyama-style) layout, no new dependency. Generation rows come from parent links, never Dates: the longest parent path from the top. People with no parents drawn who are married to one another stand in one row: the row of a spouse who has parents (Rebekah beside Isaac, Hagar beside Abraham, Tamar beside Er even though she bore Judah's son Perez; a chain of such spouses follows the same rule), or else just above the nearest child of any of them; a child always stands below every parent it names, so a spouse's row may push their children down, repeated until nothing moves. Spouses, and two parents a child names who name no marriage, form one unit in their row; the one with most partners is the hub, their partners in the order written stand right, left, right… of them, and a partner's other partners further out on that side, so each couple's bar spans only the two of them where it can (Mahlon, Ruth, Boaz). The bar is solid for a marriage and dashed otherwise; two parents in different rows (Judah and Tamar) are joined by a squared bar: down from a little off the middle of the upper one's box (the middle is for the lines of one parent alone), along a lane of the gap above the lower row, and down to a little off the middle of the lower one's box; parents more than a row apart first run along a lane of the gap below the upper one, then down between the rows where it crosses fewest lines, clear of every box. Such a bar takes lanes like a line, so it passes below where another's line comes down. Their children leave it in the gap above the lower row and go down just beside the lower parent's unit: on the side where the bar passes over fewer lines coming down into that row (a line coming straight down weighing ten), settled once the first positions are found and settled again if the final ones make the other side better; each such child's centre is packed on that side and before the next unit with a line coming down, in that row and the row above the child's, with room left beside the unit for them (a unit that cannot hold there trades places with its neighbour); a unit is turned round when that frees the way (the upper parent's only to spare a line coming straight down); and a Person stands a little towards a partner in the row above. So the line runs under no couple of that row. A child's line goes down on the side nearer it unless that side crosses more lines, from the bar and on to the child. Several such pairs beside one unit go down a few pixels apart, clear of every other line. A line reaches its child along a run across the gap above the child's row; runs of different parents that would overlap take lanes of their own in that gap, a run passing under where another's line comes down going below it, one passing over where another's go on down going above it, and one whose line goes on down where another's comes down going below that one; when such asks go round in a circle, a run from parents in two rows is the one let go below (`laneLevels`). The upper of two parents in different rows is drawn towards where their bar goes, never after their children (it would chase them forever). A marriage to one's own descendant sets no row, and no row is left empty. Where this cannot hold: the bar lands on the lower parent's box beside where the line coming down to them ends, so when a spouse on the other side of them has a line coming down as well, the children's line crosses one of the two (a man's child by his son's wife, both of them drawn under their own parents); and the order of the rows can leave a line coming straight down between two parents in different rows, or a row too crowded to hold every such child beside its parent's unit (a few in a hundred random families). Each child hangs from the bar of the parents it names: at the gap between them when they stand side by side, else at the gap next to the partner with fewer partners on the hub's side (so each of Jacob's wives has her own spot on his bar), and from the parent's box when one parent is named. A father and a mother naming the same Person count as one parent. Order within a row: four barycentre sweeps down and up; positions: least-squares fits per row under a minimum gap (pool-adjacent-violators), parents over their children and children under their parents, up to eight passes (fewer once nothing moves). Each Person is one box: a second parentage path (Abraham and Sarah, children of Terah and spouses) is another line, never another box. A parent tie that would close a cycle (the engine already drops those) is skipped by a depth-first walk, and the rest is drawn.
    - **Drawing**: SVG, boxes over lines; box width from the title (84 to 220 px, a longer title is cut with an ellipsis and whole in the tooltip). Pan and zoom by wheel and drag on a desktop, pinch and drag on touch, and − / + / Fit all buttons (`src/lib/usePanZoom.ts`, the Graph view's gestures copied, since there they are tangled with dragging a node; a drag only takes the pointer once it has moved, so a click still reaches the person). The first drawing frames itself, never above life size; when framing it all would need less than 0.8 (a phone, hundreds of People), it opens instead at 0.8 on the top of the largest family, where the names read, and Fit all frames everything. A later change keeps the reader's view. Below 0.6 zoom (the names under 7 px) they hide, and come back on zoom.
    - **States**: loading as the other views, a read failure says so with Try again, and a Vault where no Person has kin shows a message with "Show me how", opening the `family-tree` Tutorial. The header's counts ("18 People · 1 family" in the demo) and the zoom buttons wrap at phone width in French.
    - **Tutorial and tests**: `family-tree` gains a step reading the tree in the demo Vault, and its Try it once ends in the tree; the view lists it (`tutorialsFor`). Unit: rows, one box per Person with a line per parent path, families side by side, a cycle broken, children by mother, a spouse with no parents in their partner's row, a wife with two husbands, a child naming one Person as both parents, `packRow`'s bounds and `laneLevels`' asks (`familyTree.test.ts`); a property test drawing 500 random families (unions one and two rows apart, lone parents, titles short and long) and checking every box once, no empty row, no line through a box, on another's drop or bar or run or down another's way, no bar between two rows through a box, and no line or bar of parents in two rows under another's line coming down, plus the families it and a second random check once caught (`familyTree.property.test.ts`). Cypress: the global view and the empty state in `family.cy.ts`, the view's controls in French at phone width in `locales.cy.ts`, the step in `tutorials/family-tree.cy.ts`.
16. **The Family tree focused on a Person** (#155, tickets #175, #176). The view can draw one Person's ancestors and descendants instead of everyone.
    - **The focus is view state**, part of the Pane's view: `{ kind: "family-tree", focus, up, down }` (`src/lib/panes.ts`), nothing written to the Vault. A Person's Hub with kin has a tree button in its header ("Show in Family tree", at every width, absent when the Person has no kin), and the Command `doc.show_in_family_tree` on any Person's page does the same; a Person with no kin opens on a message saying so, with "Everyone". Each opens a new focus: 3 generations up and 3 down. **Ancestors** and **Descendants** set each from 1 to 10 or All, in place, as no step of Pane history; a new focus ("Focus here", the Hub button, the Command) is a step, so Back returns to the previous focus and Forward brings back its generations. "Focus here" keeps the generations chosen; from everyone it starts at 3 and 3. **Everyone** returns to the global view, as a step.
    - **The subset** (`focusSubset` in `src/lib/familyTree.ts`, pure, unit-tested): the focus, their ancestors through `father` and `mother` (and, since item 18, drawn ancestor links) up to `up` generations, their descendants up to `down`, and the spouses of everyone reached, each at the distance of their partner nearest the focus. Siblings, uncles and cousins are not in it: they are another Person's ancestors' descendants. The subset is laid out by the same `familyLayout` on the Kinship graph cut to it (`subGraph`); rows still come from parent links, never Dates, and a spouse with no parents or children drawn takes the row of the partner nearest the focus. The focused Person's box is tinted and drawn bold. A focused tree opens framed whole when that keeps the names readable (zoom 0.8 or more), and otherwise centred on the focused Person at 0.8.
    - **The person card.** A click or tap on a person no longer opens their Hub: it opens a card (as the Map's pin card: under the box in the top half of the view, over it in the bottom half, kept on screen, following the drawing as it pans) with the title, the Span as written from `born` and `died` when dated ("1858 BCE – 1711 BCE", or "born …" / "died …" with one), "Focus here" (absent on the focused Person) and "Open Hub" (Cmd/Ctrl-click: the other Pane). A double-click opens the Hub; Enter on a person opens the card; the ×, Escape, a click on the background or a new focus closes it. Undated People are drawn like dated ones; their card shows no Span.
    - **The search box** ("Find a Person"), in a toolbar under the header with the generation controls: the drawn People whose title holds what is typed, accent-insensitive, those starting with it first; choosing one (or Enter for the first) centres the view on them, at zoom 0.8 at least, and opens their card. It searches the tree on screen only: a Person not drawn is reached by "Everyone" or by focusing them.
    - **Restoring.** Carrying a focus, `family-tree` is no longer a simple kind in the view registry (`simple: false`, forced by `SimpleKind`); `restoreFamilyTree` in `panes.ts` restores it by hand, as `restoreGraph` does the graph: a focus on a Person that still exists comes back with its generations (an unreadable count reads as 3), and a focus whose document is gone shows everyone rather than Home, since the view the Pane held still has something to show.
    - **Tutorial and tests**: `family-tree` gains two steps (Show in Family tree on Jacob and the generations; Joseph's card, Focus here, Back, the search box, Everyone), its Try it once ends with Show in Family tree on the father, and its Good-to-know says what a focused tree holds. Unit: the subset N up and N down and all, a Person with no kin, the nearest-partner row, the count read back (`familyTree.test.ts`); the property test's families, three focused trees from each of 250 at random generations, held to the same checks (`familyTree.property.test.ts`); the restore and the in-place replace (`panes.test.ts`); the Command id (`views.test.ts`). Cypress: the focused view from the Hub button, the generation controls, Everyone, Back, the Command, no button with no kin, the card and Open Hub, an undated Person, a tap at phone width, the search box (`family.cy.ts`); the toolbar and the card in French at phone width (`locales.cy.ts`); the steps in `tutorials/family-tree.cy.ts`.

17. **Ancestors: Kinship with unknown generations** (#345, part 1 #347, tickets #349, #350, #351; ADR 0027, amending ADR 0024; CONTEXT.md: **Kinship** updated). The Bible often gives a descent without the people between (Elizabeth is of the daughters of Aaron, Luke 1:5; Jesus is son of David, son of Abraham, Matthew 1:1). A Person can name **ancestors**: a fourth built-in Kinship Property, a list of links (`ancestors: ["[[Aaron]]"]`), meaning "descends from, by an unknown number of generations". It means descent, never "any relative" (a relative whose tie is unknown, Mary and Elizabeth, stays a Relation), so it has a direction and can be read from both sides.
    - **Stored on the descendant only**, derived the other way (ADR 0024): the ancestor's Hub lists the Person under **Descendants**, which holds only those who name this Person in `ancestors`, never children or grandchildren. One plain link reads the same as a list. Links already written under `ancestors` move from Relations to Family with no file changed; `ancestors` leaves the Relations and the Hub's Properties.
    - **One more relation in the one Kinship query** (`Relation::Ancestor` in `crates/engine/src/kinship.rs`): no new command, no second query. An ancestor edge is never read as a parent: it takes no part in Children, Siblings or the one-father, one-mother rule. In the UI, `kinGraph` keeps ancestors and descendants in maps of their own (`src/lib/kinship.ts`).
    - **Cycles and bad data.** Parent ties are judged first, on their own, as before; ancestor links are then judged against what is left, so a wrong ancestor link never removes a parent. Each ancestor link on a cycle (a Person naming themself included) is left out, with a warning giving the path. An entry naming something that is not a Person warns as `father` does. Each entry a warning leaves out can be removed with a × in the Family section.
    - **The Family section** gains **Ancestors** (just after Father and Mother; the Hub row is called so though parents are ancestors too, since they have their own rows) and **Descendants** (after Siblings), each absent when empty. An Ancestors chip has a × that removes that entry from this file, and the Property with the last one; a Descendants chip has none, since the link is in the other file. **Add ancestor** and **Add descendant** join Add spouse and Add child below the rows, always there. Add ancestor appends to this Person's own `ancestors`; Add descendant appends `[[this]]` to the picked or created Person's `ancestors`, written through the engine as Add child is, with no father-or-mother question. Neither picker offers the Person themself, anyone already linked this way, their parents or children, or anyone who would make a Person their own ancestor. Adding and removing keep every other entry as written; a value the app cannot write back safely is left alone, with an error toast.
    - **The Family tree ignored ancestors in this part**: it drew exactly as before, and a Person whose only tie is an ancestor link had no tree button. Part 2 (item 18) draws the link as a dotted line, unless other ties already join the two.
    - **Demo, Tutorial, tests.** The demo Vault's David names `[[Judah (son of Jacob)]]`. `family-tree` gains a step reading David's Ancestors, adding David as an ancestor on Jesus's Hub and reading Jesus under David's Descendants; its Good-to-know says Kinship is four Properties and what an ancestor means. Engine: the edge, list and single value, not a Person, self, a circle with parents, a circle of ancestor links, no longer a Relation (`index.rs`, `tests/demo_vault_kinship.rs`). Unit: Ancestors, Descendants, the picker exclusions, add and remove keeping the other entries (`kinship.test.ts`). Cypress: an Ancestors and Descendants block in `family.cy.ts`, the four buttons in French at phone width in `locales.cy.ts`, the new step in `tutorials/family-tree.cy.ts`.

18. **Ancestor links in the Family tree** (#348, part 2 of #345, tickets #352, #353; CONTEXT.md: **Family tree** updated). The tree draws an `ancestors` link (item 17) as a dotted line from the ancestor down to the descendant, so both stand in one family with the gap visible.
    - **Which links are drawn** (`judgeAncestorLinks` in `src/lib/familyTree.ts`) is decided once, on the whole Kinship graph, through parents and ancestor links together, before a focused tree is cut down; the focus walk and the focused layout both take that one result and never judge it again on the cut: every dotted line the whole tree draws between two People a focused tree draws is drawn there too, the descendant in a lower row (should the cut's own rows not hold every link, with a parent cut away, the cut is laid out by its own rules with the parents and ancestors it cut away above each link's descendant added back for the rows only, never drawn; a parent's line to a child it then stands more than a row above comes down between the boxes of the rows between, through none of them). A link is left out when another way up already reaches the ancestor (every parent filled in between, or Jesus naming David and Abraham while David names Abraham; `drawnAncestors` in `src/lib/kinship.ts`), when it would make a Person their own ancestor (father and mother ties on that path stay drawn), and when the parent ties contradict it in the rows (a brother named as his brother's ancestor). Another way up counts only through links that stand, so it is asked again without the links the rows left out. Each link is tried on the families it joins only, so an unrelated family whose rows never settle leaves every other link drawn, and a link whose gap between the two rows stays shut two steps running (the ancestor following the descendant down) is given up then rather than after a step per Person; one whose ancestor follows only a step or two before another tie holds them still stands. The Hub still lists every link, with its ×.
    - **Layout** (`familyLayout`): an ancestor edge is never a parent: no bar, no Children grouping. The descendant stands in a lower row than the ancestor (a descendant with no parents drawn is pulled under the ancestor), the two count as one family, and two ancestors of one Person are two lines with no bar between them. The line leaves the bottom of the ancestor's box and reaches the top of the descendant's along its own lane, below every solid run in the gap, and runs through no Person's box. Families without `ancestors` lay out exactly as before. Drawn as round dots (`family-tree-ancestor-line`), set apart from the dashed bar of two parents who name no marriage, at a width that reads zoomed out, in light and dark.
    - **In the tree** a Person whose only tie is an ancestor or a descendant is drawn, and their Hub has the tree button (`hasKin`).
    - **Focus counting**: in a focused tree a drawn dotted line is one generation each way (`focusSubset` walks the links `judgeAncestorLinks` draws up, and their reverse down): focused on Elizabeth with **Ancestors** at 1, Aaron is drawn; focused on Aaron with **Descendants** at 1, Elizabeth is. A link not drawn counts for nothing, so the generations are counted along the way that joins the two.
    - **Tutorial and tests**: `family-tree`'s tree step reads the dotted lines Judah > David > Jesus, and its Good-to-know says how the link is drawn and how it counts when focused. Unit: `drawnAncestors` (`kinship.test.ts`); the row below, two lines, the redundant link, one family, focus counting up and down and the redundant link counting for nothing, the brother's link left out of a focused tree both ways, a link beside an unrelated marriage loop, a link whose ancestor moves down a step before the gap opens, a bound on the work for contradicted links in a large family (`familyTree.test.ts`); the property test's random families with random ancestor links, held to the same checks (on seeds 1-8, four families the links make unsound are pinned by name, each a bar under another's line, a class the layout without links shows too), unchanged without them, and a property that a focused tree draws and walks only the dotted lines the full tree draws, draws every one of them between two People it draws, the descendant lower, and is drawn soundly but for what the same focus draws without links (`familyTree.property.test.ts`); a focused tree whose cut leaves out the mother holding a child below his half-brother keeps the father's line clear of the half-brother's box (`familyTree.test.ts`). Cypress: David joined to Judah by a dotted line, and focused on David at Ancestors 1 Judah drawn (`family.cy.ts`); the dotted lines in `tutorials/family-tree.cy.ts`.

### Declined

- A sidecar file or custom syntax for richer ties (ADR 0024).
- Storing both directions (`children` on the parent): two files must agree, and the app would rewrite one the user did not touch.
- User-declared kinship kinds, and `children` or `siblings` written by hand: always derived.
- Legal and adoptive parenthood as Kinship: one `father` and one `mother`; the nuance goes in the About body. Skipped generations were declined too until #347; they are now `ancestors` (item 17).
- Placeholder People for the missing generations, a link for any relative with no direction, and recording which parent the line runs through or how many generations are missing (#347, ADR 0027).
- A `sex` or gender Property.
- Editing Relations with a Person picker, and Relations in the Family tree (#153): a Relation is an ordinary Property, shown on the Hubs it joins only.
- A layered-graph library (d3-dag) for the Family tree (#154): a family tree's rows and bars are simpler than a general DAG, and a hand-written layout adds no dependency.

### Open

- Family tree filters beyond a focus: the tie between two People ("how are David and Jesus related?") and narrowing by Tag.

## 33. Drag material into the talk (spec #202)

The Candidates are on screen while the writer writes; dragging one into the sentence where it belongs brings it in, without searching for it again by name.

1. **Drag sources.** On desktop, every row of the Candidates panel (Candidates, On the Board, Used) can be dragged into its Composition's text; so can every row of the Board's Material drawer, Candidates and Vault search results, while the Board is split beside its talk (with the Board alone on screen there is no text to drop into, and a row only places); a row already on the Board is marked rather than disabled, so it still drags. Rows stay buttons: a click keeps its action, and a drag past the browser's threshold never also clicks (the next pointer press or key press clears that guard, so Enter or Space after a drag still activates the row). While dragging, the pointer carries a chip with the row's type dot and label on one line (ellipsis when long), and the row is dimmed in place. Phones: no drag (no drop target is on screen); Insert link / Insert embed remain. The source is one hook, `useDocDrag` (`src/lib/useDocDrag.ts`).
2. **What the drag carries.** HTML5 drag-and-drop, not pointer events, for the editor's drop cursor and `posAtCoords`. The data is a Synesis-private type, `application/x-synesis-doc`, naming the document and the Composition the drag belongs to (`src/lib/docDrag.ts`), and no `text/plain`: CodeMirror's own text drop, other editors and other apps find nothing to insert. Only the editor of that Composition accepts it (`src/editor/docDrop.ts`, beside the picture-file drop), and only when the payload names the same document and Composition as the drag this window started: a payload alone, which any page or app can write, inserts nothing. The window forgets the drag on any `dragend` or `drop` it hears, so a row unmounted mid-drag leaves nothing stale. The document is resolved again at the drop; one gone since is ignored, and the drop point is carried through any edit made while it is looked up.
3. **What lands.** A Clipping arrives as an Embed in ADR 0013's aliased form, `![[<file's stem>|<Citation>]]`, the Citation being the Source and Locator joined by " · " as everywhere it is shown (`embedLink`, `clippingCitation` in `src/lib/linkText.ts`); anything else as a link built by `linkText` unchanged, `[[Title]]`, by path when the title is ambiguous. Only a Clipping is ever embedded.
4. **Where it lands** (`placeMaterial` in `src/lib/dropPlacement.ts`, pure). A link goes exactly at the drop point. An Embed dropped on an empty line goes on that line; on a paragraph's line, on a new line after that line; on any other block — a heading (a setext heading's text line included), a list, a quote, a fence — on a new line after the whole block, and before a fence left open, which runs to the end of the text. An Embed never changes the blocks already written: the same headings, thematic breaks, lists, quotes and fences, in the same order with the same text, and the Embed is a paragraph holding only itself. Blank lines are added only where Markdown would otherwise run it into its neighbours: none after a heading, a thematic break or a closed fence, none before a line that interrupts a paragraph (a heading, a fence, a quote, a list item with text, `***`), but always one before `---` or `===`, which would underline the Embed into a heading. The blocks are read with the editor's own Markdown parser, and a seeded property test holds the rule over random documents.
5. **After the drop.** One transaction, its own Undo step; the inserted link or Embed is selected and the editor focused. "Used" follows from the saved text, as for a typed link. Live Preview and Source mode behave the same.
6. **Guards.** Every other editor — another Pane's Note, a Hub, another Composition — refuses the drag: no drop, and no drop cursor. CodeMirror's drop cursor follows every drag, so it is hidden unless an accepted document drag is over the owning editor (a class, `cm-docDropAccepted`); a picture file or any other drag shows none, as before. Capture boxes are plain text fields and find no `text/plain` to insert. Reading mode makes the rows undraggable and the text read-only, so nothing lands while it is on. A document deleted since the drag began no longer resolves and the drop inserts nothing; one renamed keeps its id and arrives under its new name.

## 34. A Composition draws on Sources (spec #205)

Candidates (§14.7) found only what shares a Tag or a Passage with the talk, so a Clipping kept from the very book the talk is built on, without a Tag in common, never showed up. A Composition can now be *drawing on* Sources.

1. **Stored as a Property.** A built-in `sources` list Property on the Composition, holding wiki links to Sources: `sources: ["[[Keep Enduring with Joy]]"]`. Plain YAML, an ordinary list Property in Obsidian (ADR 0003, 0006). It indexes as Property links, so a Source's backlinks show the Composition. On a Note it is inert: the engine enforces no type, the UI offers it only on Compositions.
2. **What it brings in.** Every document in an attached Source's reading trail (`source_trail`: what links to the Source or one of its parts) is a Candidate, minus Sources, Compositions and the Composition itself. A book brings in what cites its chapters; a chapter only what cites it. Each such Candidate shows "from *Title*" beside its shared Tags and Passages, and each Source reaching it adds 2 to its score, as a shared Tag does. Attaching never marks anything used: "Used" is still the Composition Mentioning that document. Entries that resolve to no Source bring in nothing and show as struck-through chips, still removable. Home's count, the Board's Material drawer and "Place on the Board" follow, as they read the same Candidates.
3. **Where it is attached.** A Sources row at the top of Candidate material (chips with remove buttons, and **Add Source**), the palette command **Add Source** (`composition.addSource`, offered only while a Composition is open and Reading mode is off), and the `sources` row in Properties. Row and command open the same picker: Sources only, none already attached. Writes go through the Composition's front matter, never its text. Reading mode shows the chips without Add or remove.
4. **Tutorial and tests.** The Candidates Tutorial gains a step attaching a Source, walked for real on the demo vault (attaching "Insight on the Scriptures" brings in a Clipping kept from its part "Insight: Ephesus"). `locales.cy.ts` checks the row in French at phone width, a long title ending in an ellipsis inside its chip.

## 35. One Note per article: Study notes, Sections and the Outline (spec #239)

Studying an article meant scattering thoughts across many small Notes, then jumping from Note to Note at the meeting. The user writes one Note per article instead, split by its own Markdown headings, reached from the article itself. No new document type, no new syntax (ADR 0003).

1. **Study note** (spec #244). A role a Note plays, not a type: a Note whose `source` is the Source itself and which has no `locator`. A Note citing the Source with a Locator, or citing one of its parts, is not one. The Source's Hub has a **Study note** button and a palette command of the same name (`source.studyNote`, offered while a Source's Hub is open); it opens the most recently edited Study note (on a tie, the one created last: ids are ULIDs), found UI-side from the Source's reading trail narrowed to what cites the Source through its `source` Property in the Source's Backlinks, since the trail also holds a Note that only links to it in its text (`chooseStudyNote`, `src/lib/studyNote.ts`; no new engine command), or creates one titled "Notes — <Source title>" in the app language (so `[[<Source title>]]` never becomes ambiguous; the user may rename it and it is still found by `source`). On desktop with room for two Panes it opens beside the Hub; on a phone, in the same Pane, the button sitting with the header's other actions (a Hub's header drops its separator and type dot on a phone, as a document's does, to make the room). Reading mode never creates a document, so there the button only opens an existing Study note, and is disabled with a hint when there is none; the command stays offered and says the same in a toast. A heading that reads like a Locator (`par. 12`) has no special meaning.
2. **Sections** (spec #242). A Writing is split into Sections by its own ATX headings (the engine's existing heading rule: not in a code fence, not a `#tag` line; setext headings are not Sections). A Mention belongs to the deepest heading whose Section contains it (a Section runs to the next heading of the same or higher level), shown with its parents as a breadcrumb, "par. 12 › Hope". Mentions above the first heading, frontmatter Tags and Property links belong to the whole Note. So do Mentions under a lone `# Title` opening the body (nothing but blank lines before it, and no other `#` heading): most Notes begin with one, and it names the Writing rather than splitting it, so the Study note's `### Hope` reads "par. 12 › Hope", not "Notes — … › par. 12 › Hope". The path still resolves, since the nested-subpath rule starts its search anywhere in the Writing. The engine computes it once, at query time, from the stored text (no index migration), so `backlinks`, `mentions_of` and `unlinked_mentions` agree. A row carries its Section as a heading path (outermost first), not an offset; opening resolves the path against the current text by Obsidian's nested-subpath rule (`#par. 12#Hope`), the resolver the Board excerpt uses, and falls back to the top when the heading is gone. One row per document, as before, with its Section entries as occurrences (several Mentions in one Section give one entry, with the first Mention's excerpt); the row keeps the excerpt of a Mention outside every Section, if any; counts stay per document. A deep breadcrumb drops its outermost parents first, to one ellipsis (`breadcrumb`, `src/lib/sections.ts`), truncates what is left of them, and keeps the deepest heading whole, on a line of its own when it does not fit beside them. The engine attributes with `document::Sections` (one per document per query, then one lookup per occurrence); entries render with `SectionEntries` (`src/components/SectionEntries.tsx`) under a Verse's mentions, under each Backlinks row on every Hub and in the side panel (a Subject's Backlinks still grouped by Book), and under each Unlinked mentions row. Unlinked mentions are one row per document too (`groupUnlinked`, `src/lib/unlinked.ts`); the row's link button links the document's first occurrence, as **Link all** does, and each Section entry has its own link button for the first occurrence in that Section, so a Section can be linked where it is written; a document with more than one occurrence also has a chevron, as a Backlinks row does, listing every occurrence with its excerpt, its Section and its own link button, so each one can still be linked on its own; the header still counts occurrences. Every Writing gets Sections, not only Notes: a Composition's `## Introduction` shows under the Composition's row. A Board card pointing at `[[Note#Heading]]` (or `#par. 12#Hope`) opens at that Section; one pointing at a block (`#^id`) opens at the top. The doc View carries the Section, so Back, Forward and the other Pane keep it, and each opening scrolls once: typing never scrolls back, opening the same Section again does. Scrolling a heading to the top of the editor is one reusable step, which neither moves the cursor nor focuses the editor (so it works in Reading mode and raises no phone keyboard).
3. **Outline** (spec #243). Every Writing with at least one heading shows an Outline in its right panel (desktop, the phone's right-panel sheet, Reading mode, Live Preview and Source mode alike): every heading, indented by level (capped past level 4), long headings wrapping to two lines then truncating. It is computed in the UI from the editor's current text with the same ATX rule as the engine (not from the index), so it follows typing. Clicking a heading scrolls it to the top of the editor, with the step Sections use; the current heading, the last at or above the editor's top visible line, is highlighted and follows scrolling; while the text above the first heading is at the top, none is. It sits right after Properties, collapsible like the panel's other sections, with a count. A heading with no words shows its hashes, so it can still be chosen. The top visible line is read from the editor's height map at the top edge of the element that scrolls the editor (the talk, title included), on every scroll, edit and change of line heights (`src/lib/outline.ts`, `src/components/Outline.tsx`). On a phone, choosing a heading closes the sheet, and the scroll happens once the sheet has gone, in place of Radix handing focus back to the panel toggle in the header (which would scroll the talk back up and could raise the keyboard) (`src/views/DocView.tsx`, `onCloseAutoFocus`). No Outline in the Delivery view.

## 36. Every Date on a Hub is edited in the Dates section (spec #282)

On a Hub, Born and Died (or Start and End) were edited in the Dates section, while a Date the user named had a field there only until its first value was written; from then on it was a read-only line under Dates and was edited in the Properties section further down. This narrows what §28.2 puts in a Hub's Properties section: on a Hub with a Dates section (Person, Event, Journey, Place, Concept), its Dates are edited under Dates, not in Properties.

1. **Which Properties are Dates here** (ticket #283). Those the Vault's schema types as Date whose value is one text, a number or empty, and that no other control on the page edits (a Place's kind, Aliases, Kinship). A list value, or a Span half whose type is no longer Date, stays in Properties. Every one is a row under Dates with the field, Date picker and preview Born has, whether the app or the user named it; the read-only group is gone. The rows follow the page's own front matter and the schema (`dateRows`, `src/lib/docTypes.tsx`), not only the engine's list of Dates, which skips an empty value and is not refetched when a type changes; that list only says whether a saved value reads as a Date (the red field).
2. **Order.** The Span the type suggests, in the Span's order, then the other Dates in the file's order, then Dates just added through Add Date.
3. **One place to edit.** The Hub's Properties section leaves out exactly the Properties its Dates section shows (`propertiesLeftOut`, beside `dateRows`), instead of a fixed list of Span names, so nothing is offered twice and nothing is offered nowhere. A Source's Hub has no Dates section and keeps its Dates in Properties, with their picker; a Writing's Properties panel is unchanged.
4. **Empty and emptied.** A Date already in the file with no value (`founded:`, `end: ""`) shows as an empty field, no error; opening and leaving it writes nothing, and Add Date does not offer it again. Emptying a named Date's field removes the Property from the file, as for Born; its Vault-wide type stays. Editing a Date stored as a number (`founded: 33`) writes text.
5. **The label menu moves with the Date** (ticket #284). A Subject has no side panel, so on its Hub the Dates section is the only place a Date is edited, and a named Date's label opens the same menu Properties has: change its type for the whole Vault, or Remove property, which deletes the key from the file and leaves its type. It is one component (`PropertyMenu`, `src/components/PropertyMenu.tsx`) used by both sections, so a Writing's Properties panel is unchanged. The Span halves the type suggests (Born and Died on a Person; Start and End on an Event, a Journey or a Place) have no menu. Hovering any label shows the stored name. A type change rewrites no document and moves the row between the two sections at once: both follow the schema, so a Date retyped under Dates reappears in Properties and a Property retyped to Date reappears under Dates, without reopening the page.
6. **Adding a Date from Properties** (ticket #285). On a Hub with a Dates section, the Properties section's Add property hands a Date to the Dates section instead of writing it: a new name given type Date, or a name the Vault already knows as a Date (`Born` included), opens an empty, focused field under Dates, exactly as Add Date does. The row is local until a value is typed, and the type is recorded with the first value, so an abandoned Date leaves no trace in the page or the schema. The Hub holds the list of Dates named and not yet written (`AddedDates`, `src/lib/docTypes.tsx`) above both sections. Any other type, and Add property beside a Writing, write at once as before.
7. **A Place beside Born and Died, and Turn into an Event** (spec #355, §38.3). On a Person, the Born and Died rows each carry an optional Place, written to `born_place` / `died_place` and never into the Date's text; a Place set without a Date keeps its row with an empty field. Every other Date with a value has **Turn into an Event**, which opens the short Add Event form under it and removes the Date only once the Event is written.

## 37. One Source picker (spec #324)

The New dialog chose a Source in three places, each with the generic document picker: rows showed only a title, two chapters called "Introduction" looked identical, and the link written was `[[Introduction]]` whichever was picked. One **Source picker** replaces it wherever a Source is chosen (`SourcePicker`, `src/components/SourcePicker.tsx`; its logic in `src/lib/sourcePicker.ts`). The generic picker stays for Places, People and the other types. This builds on §20.11: the "Part of" picker and the `source` pickers become this one, place by place.

1. **Rows.** Each row shows the Source's title and a muted line under it: its kind, then "in" and its parents, outermost first ("Chapter · in *Keep Enduring with Joy* › *Part 2*"). No parent: the kind alone; a kind the app does not know: as written; no kind: left out. Kinds and parents come from the Library query the sidebar uses; until it answers, rows show their titles alone and picking works. After a pick the field shows the Source's title with the same line under it.
2. **Search.** Titles, Aliases and the parents' titles, ignoring case and accents: own title first, then Alias, then a parent's title, each group most recently edited first. With nothing typed, every Source, most recently edited first. The list is not cut at 8 rows; it scrolls.
3. **Keys.** Arrows, Enter and Escape (which closes the list, not the dialog). Enter with several matches and none pointed at chooses nothing, also with two Sources of the very title typed. A title a Source already has, even one hidden here, offers a last row "Create another '<name>'", which Enter chooses only when the arrows moved to it.
4. **The link.** A pick writes the link that opens that Source (`sourceLink`): `[[Title]]`, or a path link when another document shares the title.
5. **Per place.** A place sets only what it hides, which kind alone it offers (`only`), the kind a Source created there starts as, whether creating asks for "Part of", and whether a choice can be cleared (`SourcePlace`). New dialog → Note → Source (`NOTE_SOURCE`) and New dialog → Clipping → Source (`CLIPPING_SOURCE`) start a new Source as an article and ask for Part of; New dialog → Source → Part of (`PART_OF_SOURCE`) starts it as a book and does not.
6. **Creating.** "Create '<name>'" (or "Create another '<name>'") opens a panel in place, under the field: the nine kinds, the place's default already chosen, and Create and Back. Nothing is written until its Create; Back, or Escape, leaves no file. Choosing chapter or issue, where the place asks, adds an optional "Part of" that offers only existing books or only existing periodicals (`holderPlace`; no Create of its own): filled in, the new Source's `parent` names that one (`newSourceFields`, a path link when its title is shared); left empty, it stands on Unshelved. The created Source is then the one picked. A Create that fails (a name too long for a file) shows its message in the panel, which keeps the name and the kind. The dialog's own Create with the panel open confirms it first (`SourcePickerHandle.confirm`), and stops there if it fails, so a page is never saved without the Source the user was making.
7. **New Source from a Source's page** (§20.11) opens with that Source as Part of, filled in and locked; the New dialog writes it as `sourceLink` does.
8. **A Clipping's Source.** The Clipping's create panel also holds the date and the Cover (a place adds fields to the panel, `panelExtra`), and the new Source is written with them and the page's URL when the panel's Create, or the dialog's, is pressed, never before: the kind, date and Cover fields that used to appear under the field once "Create" was chosen, and the Source written only on submit, are gone. A Cover picked from disk is copied in then, named after the new Source (ADR 0012). The Clipping names the Source picked or created, as `sourceLink` links it; a name typed and neither picked nor created writes no Source and no link (before, submit created a Source from any name it could not resolve).
9. **Fetch, in a Clipping.** A page that is already a Source is picked. One that is not yet opens the create panel (`SourcePickerHandle.openPanel`) filled with the page's title, date and Cover, to check and confirm. A Source's own Fetch still fills the dialog's Title, Date and Cover.
10. **The New dialog scrolls** when a panel makes it taller than the screen, so its Create stays reachable on a phone.
11. **What it changes elsewhere.** §20.11's "Part of" picker and the `source` pickers on Notes and Clippings are this picker in the New dialog; its "Create X" row is the create panel, so nothing is written on the row's click any more. The kind chosen in the panel is one of the nine kinds of §28's kind picker, and §28.7's "Part of" opened from the kind picker on a Source's page and Add Source (§34.3) are this picker too (items 13 and 14), and the `source` Property's row is this picker as well (item 12), each with its own `SourcePlace`.
12. **The `source` Property** (spec #326). On a Note's or a Clipping's page, the Properties panel's `source` row is this picker, under the row's label so the list and the create panel take the panel's or sheet's whole width (`SourcePropertyRow`, `src/components/SourceProperty.tsx`; which documents get it: `sourcePropertyPlace`). Both places (`NOTE_SOURCE_PROPERTY`, `CLIPPING_SOURCE_PROPERTY`) start a new Source as an article and ask for Part of. A pick or a Create writes `source` at once, as `sourceLink` links it; a name typed and neither picked nor created writes nothing, and Back from the panel leaves no file. The row's open button still opens the Source. A Note has a Remove button that writes an empty `source`, as a new Note has, and the picker stays to choose again. A Clipping has no Remove, and the menu on its Source label leaves out "Remove property" (`propertyRemovable`); changing the Property's type stays, and every other Property's menu is unchanged. Changing a Clipping's Source leaves its file name, its Citation stem, as it was: the same drift ADR 0013 accepts for a Source rename; the `source:` link is what counts. A value that names something that is not a Source in this Vault is shown as written, with "Not a Source in this Vault", and nothing is rewritten until a pick; a value that is not one link (a list, plain text) keeps the plain text field. In Reading mode the row shows the Source and its open button, and nothing can be changed. `source` and `parent` on other documents, and a Composition's `sources`, stay plain fields.
13. **Part of on a Source's page** (spec #325). The breadcrumb's popover (§28.3), the Properties section of a Source that stands alone, and the question asked after picking chapter or issue as its kind (§28.7) are this picker (`sourcePagePartOf`). It hides the Source itself and everything inside it; a Source named exactly so shows greyed, "Not available here". The question still offers only books or only periodicals. "Create '<name>'" opens the panel on the holder's kind when the question narrows it, else on book, and the panel never asks for a Part of, so a chapter or issue created there stands on Unshelved. A pick, or a Source created there, writes `parent` as `sourceLink` does (`partOfLink`, which counts a Source just created before the store lists it, so a second "Introduction" gets its path link at once). "Not part of anything" stays beside the breadcrumb's picker and empties Part of; the picker has no clear button of its own there. Escape closes the list, then backs out of the panel, then closes the popover.
14. **Add Source (§34.3, spec #325).** A Composition's Add Source is this picker (`addSourcePlace`): the Sources its `sources` Property already names are hidden (typed exactly, one shows greyed, "Not available here"); "Create '<name>'" starts a new Source as a book and asks for Part of for a chapter or an issue; the created Source is attached. A pick, or a Source created, joins `sources` at once (`attachSource`, a path link when the title is shared, counting a Source created this instant), leaves the list, and empties the box for the next (`SourcePlace.repeats`): the dialog stays open, and **Done** or Escape (the first Escape closes an open list) closes it. Typing and closing without picking writes nothing.

## 38. Where an Event shows, and linking from Hubs (spec #361, part 1 of #346)

Every Event sat on the Events Lane with a line across every Lane, so a user who wanted one person's moment kept off everyone's Timeline wrote it as a Date on that Person and lost its Place, its page and its other People (Jeremiah's Hub: "Discovery of the book of the law", in Jerusalem). ADR 0028. This first half settles where an Event shows; adding Places, People and Events from Hubs is #346's other parts.

1. **The rule follows the count.** An Event naming no Person, or two and more, is on everyone's Timeline: the Events Lane and its line or band (§14.9), as before. Naming exactly one, it is on that Person's Lane and its Place's Lane (when that Place has one) only: not on the Events Lane, and no line or band. Every Event still sits on the Lanes of the Subjects it names (§14.5); "everyone's Timeline" means the Events Lane and its lines. Its copy on a Person's Lane is drawn like the Lane's own Dates, labelled at full size; copies of everyone's Events stay small. A Person with no Dates gets a Lane when such an Event names it. *Superseded (§58, spec #587):* the Person's packed row draws it too, without picking the Person; the rule of which Events show for everyone stands.
2. **What counts as a Person.** Each wiki link in `characters` to a Person page, or to a page that does not exist yet, counts once: a title and an Alias of one Person are one name, and a link to a page that is not a Person does not count. When none of the named People has a page, the Event shows on everyone's Timeline. The engine answers the count, the named People and the overrule for every Event (`Query::EventCharacters`, `Index::event_characters`, shared by the web build); `EventLink.tie` tells a Person tie from a Place tie. The rule itself is one pure UI function, `showsForEveryone` (`src/lib/timeline.ts`), used by the Timeline and the Event's Hub.
3. **The overrule.** `on_all_timelines`, a built-in checkbox Property on an Event (plain YAML, ADR 0003), overrules the count both ways. It is written only when it differs from the count and removed when it agrees again; the count is never stored. It is ignored on other types, on an Event naming no Person, and when it is not a YAML `true` or `false` (then it stays in Properties). Switched off with several People, the Event shows on each of their Lanes and its Place's. No migration: existing one-Person Events leave the Events Lane until switched on.
4. **The Event's Hub** says where it shows, under its Dates ("Shown on David's timeline only", several names joined as a list, or "Shown on everyone's timeline"), with the switch **Show on everyone's timeline** (`EventShowsSection`, logic in `src/lib/eventShows.ts`). No switch when the Event names no Person, or none with a page. The Property does not appear a second time in Properties while the switch shows it. A failed write shows an error toast and the switch goes back to what the file says.
5. **Filters, hidden Lanes and the Period** (`laneRule`, `matchedLanes` in `src/lib/timeline.ts`). A search, Tag, Date chip or Period match on a one-Person Event brings its Person's Lane, holding the Event, though the Person does not match. A kind turned off in Filter removes that kind's Lanes, one-Person Events with them. Hiding a Person's Lane by hand hides the Events shown only there (they stay on their Place's Lane if it shows) and they return with the Lane; a match never brings back a Lane hidden by hand, and the "matching Lanes are hidden" message offers it back (§16.14 amended). The Timeline's extent ignores every filter. *Superseded (§53, spec #385):* kinds are turned off under **Kinds**.
6. **Open in Timeline** on a one-Person Event's Hub searches for it and brings back its People's hidden Lanes (`openInTimeline`, `src/lib/timelineFilters.ts`), so it lands on the Event.
7. **Unchanged:** the Map and the Period read the ties, not the Lanes, so the Map marks an Event at its Place whatever its count, and a Hub's small Timeline shows the same Events as before.
8. **Demo Vault:** switched on for Creation of Adam, The Flood, The Exodus, Law covenant at Sinai, David king over all Israel, Solomon's temple built, Death of Jesus and Pentecost 33; Abraham crosses the Euphrates, David anointed king, Paul's conversion and John on Patmos show on their Person's Timeline only.

### 38.1 An Event's Place and People, linked where they show (spec #362, part 2 of #346)

An Event's Place and People were plain text fields at the foot of its Hub, and the New dialog had no People field. Ties are now made where they are seen; adding from Person and Place Hubs is #346's third part.

1. **The Event's Hub** lists Dates, Place, People. **Place** and **People** are sections of their own (`TieSection`, `src/components/TieSection.tsx`), each showing its Add button even when empty. Place is picked, changed and cleared; People are added one pick at a time and removed with each name's ×. × removes the tie, never a page. Each entry shows the page it ties, or, as written with a hint, why it ties none: a plain name ("Not a link to a page"), a link to no page, a page of another type. That entry keeps its own ×.
2. **The pickers** search the Vault's pages of that type by title or Alias, leave out those already tied, and create what is missing ("Create Person “X”"). The Place picker also offers the bundled Bible places the Vault lacks, as adding a Stop to a Journey does, so a Place made from one has its position. A picker is a Popover on a computer and a bottom Sheet on a phone (`PickerShell`); every picker is the shared `DocPicker`.
3. **The list editor** (`src/lib/tieList.ts`) adds, replaces and removes one entry without losing another value of the same Property, whatever its form: an unquoted `[[A]]`, an Alias link, a hand-written block list. A link is written as the Source picker writes it (`tieEntry`): `[[Title]]`, or a path link when another page shares the title. `place` stays one value while it has one entry; `characters` is always a list. A value that cannot be read back safely (a map, a nested list, or one carrying a YAML `#` comment, which a rewrite would drop) is left untouched: Add is off and says why, and it stays editable under Properties.
4. **Writing** goes to the Event's own file, the one that holds the tie today (`editFrontmatter`). Typing in that file's Pane is saved first and kept; if that save fails nothing is written. A failed write shows an error toast and the lists stay as the file has them.
5. **The New Event dialog** picks its **Place** with the Hub's Place picker (`PlaceField`, the same field as the Hub's short New Event form), and has a **People** field beside it, taking several People through the same Person picker (`TieListField`), each with its ×. Nothing is written until the dialog is sent; then `characters` is written as a list of links, in the order picked, even of one (`FRONTMATTER.event`, `src/lib/docTypes.tsx`). A Place or Person created from a picker is made at once, so a cancelled dialog leaves it in the Vault.
6. **The Hub's Properties section** no longer lists `place` and `characters` on an Event whenever the new sections can show the value (`tiesLeftOut`); a value they cannot read back stays there. On every other type, a Journey's `characters` included, both stay in Properties.
7. **Ties are unchanged in meaning**: the engine reads `place` and `characters` as before, so a Person's or a Place's Hub lists the Event, the Map marks it and the Timeline counts its People (§38, items 1 and 2) from what is written. No migration, no file rewritten.

### 38.2 Adding Events, Places and People from Person and Place Hubs (spec #363, part 3 of #346)

From a Person's Hub there was no way to add something that happened, with its Place (Jeremiah's Hub: "Discovery of the book of the law", in Jerusalem): Hubs listed Events, Places and People here, read-only. They are now tied from the Hub that lists them, with §38.1's pickers and list editor. A tie is written once, in the file that holds it today; no migration, no file rewritten.

1. **Sections.** A Person's Hub lists Dates, Events, Family, Relations, Places; a Place's lists Dates, Events, People here. Events, Places and People here each show their heading and Add button even when empty, with no text. An Events row (`HubEventsSection`, `src/components/HubEventsSection.tsx`; rows from `eventRows`, `src/lib/hubEvents.ts`) shows the Event's title, its Date as written, its Place and its other People, leaving the Hub's own page out; titles, Dates and People wrap, and an Event with many People shows them all. Order is the engine's, by date, undated last (`Index::events_naming`).
2. **Add Event** on a Person's or a Place's Hub searches the Vault's Events by title and Alias (the shared `DocPicker`, a Popover on a computer and a bottom Sheet on a phone). Picking one writes the Event's own file (`joinEvent`): on a Person's Hub it adds this Person to `characters`, on a Place's Hub it sets `place`. The user stays on the Hub and the row appears.
3. **The in-place form.** A typed name that matches nothing offers **New Event “X”…**, which opens a short form in the section: Title, Start, End, Place, People, with the Hub's page already filled in (`newEventForm`). **Create** writes the Event (`eventFormFields`: the Span, `place` and a `characters` list, links by `tieEntry`) and stays on the Hub; **Cancel** writes nothing. A failed write shows its message in the form and keeps what was typed.
4. **The not-available Place.** A Place is never replaced from a Place's Hub. An Event whose `place` names another page shows in the picker greyed, never picked, with that Place's name ("Not available: in Babylon"; `otherPlace`, the picker's `unavailable` rows); its exact title offers no New Event either. An Event whose `place` is empty takes this Place.
5. **Add Place and Add Person** (`HubTiesSection`, `src/components/HubTiesSection.tsx`). Add Place on a Person's Hub and Add Person on a Place's Hub both write the Person's `places` (`withPlace`, `src/lib/ties.ts`), always as a list, with the link `tieEntry` writes: on a Place's Hub that is another file, the picked Person's. Each picker leaves out what `places` already names and can create the missing page; Add Place also offers the bundled Bible places, with their position, as §38.1's Place picker does. A Place reached only through an Event can still be added; it then holds for the whole life.
6. **×** removes the tie, never a page. On an Events row it takes this page out of that Event (`leaveEvent`: this Person from `characters`, or the `place`), and the Event stays. On a Person's Places or a Place's People here it shows only on a row named in the Person's `places` (`hubTieRemovable`), and removes every entry there that resolves to that page, by title, Alias or path (`withoutPlace`). A row tied only through Events has no ×, and names those Events as links. A Person's `places` that cannot be read back safely (a comment, a map) is left untouched: on that Person's Hub, Add and × are off and say why, as §38.1's lists do; from a Place's Hub, a write to it stops with a toast naming the Person.
7. **Writing another file** goes through `editFrontmatter` (§38.1, item 4): adding or removing never loses another value of the same Property, the typing in that file's open Pane is saved first and kept, and if that save fails nothing is written. A failed write shows an error toast and the lists stay as they were.
8. **Not here:** a Place on Born and Died and "Turn into an Event" (#355, §38.3); several Places on one Event (a course through Places is a Journey); adding from the Map or the Timeline; a Journey's People; Add buttons on Concept and Source Hubs.

### 38.3 A Place on Born and Died, and turning a Date into an Event (spec #355)

A Date on a Person had no Place, so "Jesus, born 2 BCE in Bethlehem" needed a separate Event and Bethlehem's Hub did not know; and a Date the user named (`anointed`) could not become the Event it really is without retyping it. Builds on §38: an Event naming one Person shows on that Person's Timeline only.

1. **A second Property, not text in the Date.** Born and Died each get an optional Place, written as `born_place` / `died_place`, built-in link Properties on a Person (`born_place: "[[Bethlehem]]"`, plain YAML, ADR 0003; English names in every language). Dates are human text the app never rewrites (ADR 0005), and Obsidian shows a link Property as a link. Only Born and Died: they make the life bar and stay Dates; anything else with a Place is an Event. No migration, no file rewritten: a link already written under these names is read from now on, and a Vault that gave a name another type keeps it, the link read whatever the type.
2. **Edited in the Dates row** (§36), beside the Date (`LifePlaceField`, `src/components/LifePlaceField.tsx`): **Add Place**, or the Place as a link with its × and **Change Place**, through §38.1's Place picker (the Vault's Places and the bundled Bible places, created if missing; Popover or bottom Sheet). Writing is `withLifePlace` (`src/lib/ties.ts`): one link set by `tieEntry`, or the Property removed when cleared; the Date's text is never touched. A Place can be set without a Date, and its row then shows with an empty Date (`dateRows`' `placed`). On a narrow row the Place sits under its Date.
3. **One place to edit.** The Hub's Properties section leaves out `born_place` / `died_place` when it is exactly one link to a Place, read back alike from the live and the saved front matter (`lifePlacesInProperties`); otherwise the value stays there as written, with a hint, editable, and the Dates row offers no picker, since a pick would overwrite it. Neither name is read as a Relation (`NOT_RELATIONS`, `crates/engine/src/kinship.rs`).
4. **The tie** (§30.4) holds at the Date's own time, as one Event's does: the engine's `placeTies` gives it kind `born` or `died`, the Date as written and its parsed `start`/`end` (`Index::life_ties`). A Person's first `born_place` link that resolves to a Place wins; anything else ties no one. With no readable Date, the tie still shows on both Hubs and counts in no Period. A Place chosen in the Period, on the Timeline and the Map, keeps a Person born or died there when that Date is in the Period (`tiesOf`, `src/lib/period.ts`), and the Map's pin card lists them, as any other tie.
5. **Both Hubs** list it: the Person's Places and the Place's People here say Born or Died with the Date as written. A Place tied in several ways (lived there, born there, an Event) is one row that says each (`HubTie.life`). A row tied only by birth or death has no ×: the Place is changed in the Dates row.
6. **Turn into an Event** is on every Date of a Person with a value, but Born and Died (`canTurnIntoEvent`, `src/lib/dateToEvent.ts`). It opens §38.2's short Add Event form under that Date (`EventFormView`) with this Person, the Date as written (an unreadable one carried and flagged as today) and the title "<Person>: <Date's label>", "David: Anointed", ready to change; a Place and other People can be added. One Date's form at a time.
7. **Order of writes** (`turnDateIntoEvent`). **Create** writes the Event first, then removes the one Date from the Person (`removeDate`); the rest of the file is unchanged and the Property's Vault-wide type stays. If the Event cannot be written, the Date stays and the form says why; if the Event is written but the Date cannot be removed, a toast says the Date is still there. **Cancel** changes nothing. The Event is an ordinary one: it names one Person, so §38, item 1, keeps it on that Person's Timeline, where the Date was. No Date is ever turned into an Event unless the user asks.
8. **Demo Vault:** Jesus has Bethlehem as birth Place and Jerusalem as death Place; the Jerusalem row merges Died with "Death of Jesus".
9. **Not here:** a Place on any other Date, or on the Dates of a Place, Event, Journey or Concept; Turn into an Event on Born and Died, on other types or on several Dates at once; turning a Date into an Event that already exists, and spotting duplicates; a Born or Died mark on the Place's Lane or the Map; birth and death Places in the New Person dialog.

## 39. Pairing: batches, short steps and a sync indicator (spec #294)

A first sync froze the app and showed nothing for a long time: a Device merged the files it fetched only once the last one had arrived, in one go, holding the Vault the whole time, and merged the files it was sent one by one, each merge checking every snapshot. This section is written in parts; part 1 (spec #297) is the batches and the short steps. The bytes Devices exchange do not change, and a test pins them (`p2p::wire_bytes`).

### Batches and short steps

1. **One merge queue** (`engine::merge_queue::MergeQueue`). Pairing, the file watcher and the iCloud arrival check hand it what arrived, and one worker thread (`start_merge_worker` in the shell) merges, so the same files are never merged twice and two merges never run at once. The node stores one snapshot file at a time (`Node::write_file`), since a peer may push a file while this Device pulls it, and reports each as it lands (`p2p::Event::Arrived`, for the queue only, never forwarded to the UI). The watcher hands over each other Device's snapshot file it sees, skipping this Device's own folder and files still on their way in (a `.part`, a `.tmp-`), and asks for the full comparison with every snapshot only for an event that names no snapshot (a Device's folder appearing or going). The iCloud arrival check and the rescan command reindex the folder without merging (`Vault::scan_without_merging`), then ask for the full comparison. The debug bridge runs the same commands, so it shares the queue.
2. **Batches.** Arrived files are merged together: a batch is handed over 500 ms after its first file arrived when little is coming in, or as soon as 100 are waiting, whichever comes first (`BATCH_WAIT`, `BATCH_FILES`). Files that arrive while a batch is merged wait for the next one; handing a file over never waits for a merge. A batch only looks at the files that arrived; the full comparison stays for opening a Vault and for folder sync.
3. **Short steps.** Each batch is merged in steps of at most 50 ms (`turns::MERGE_STEP`), unless one document takes longer by itself. One document is never split over two steps: reading its file, merging and writing it happen in one hold of the Vault, so a save made between two steps is merged with what arrives, never written over. The Vault sits behind a fair lock (`turns::FairLock`) that serves callers in the order they asked, so typing, opening and searching get their turn between two steps; a plain mutex hands the lock straight back to the merge. Each step's changed documents are gathered and announced to the UI as `vault:changed` at most once a second (`engine::announce::Announcer`), except the documents open in a Window, which are announced at once. The watcher takes in the files it saw change in the same short steps (`turns::each_in_steps`) and announces them through the same once-a-second announcer.
4. **A batch belongs to its Vault.** Opening another Vault, closing it or leaving it drops what waits and stops a batch at its next step. Its files are on disk, and opening that Vault again merges them.
5. **Interruptions.** A batch lands as §14's "Another Device's change landing in the wrong file" (Found while building) describes, one document at a time (`Vault::merge_one`): its snapshots are imported in memory (`Sync::import_document`), its files written or moved, and only then is its history kept (`Sync::commit_imported`) and the document indexed, so a snapshot counts as imported only once its document is on disk, and no document but the one being merged is ever imported and not kept. A document whose file cannot be written, moved or deleted (a full disk, a file where its Folder should go) has its import put back and **waits** (`Sync::put_back`, `Vault::changes_waiting`), and the rest of its batch goes on. That waiting change is the only retry: every batch, arrived or full, takes the waiting documents first, and the watcher asks the queue for the full comparison after a rescan while one waits. The import list is written by the step that ends the batch, not after every document (that would cost a first sync the square of its size), and at once by a step that leaves a change to wait, so a restart still meets it as one; an app that stops before then imports those snapshots again, with nothing left to change. An interrupted merge so ends at the next start as an uninterrupted one would have.
6. **Missing snapshots.** A document is missing a snapshot only when no trusted Device's folder in the Vault holds one (`Sync::is_missing`, `Sync::published_somewhere`), so a Device does not publish what it received again under its own name; once a Device is removed, the documents only it had published are published by this one, in the background: the command that removes it answers at once (`pairing::republish_after_removal`), and what a closed app leaves is published when Pairing next starts. They are looked for when Pairing starts and on "Sync now", in the same short steps (`turns::publish_in_steps`). A save checks only the documents it wrote (`Vault::write`), never the whole Vault.
7. **Scripture pages** cited by documents a merge writes are not created on arrival: the other Device's own page may still be on its way, and a page made here first would hold its path under another id. They are created when the round ends (`p2p::Event::RoundEnded`, for the queue only, then `MergeQueue::push_round_end`) or pauses (nothing arrived for 2 s after a batch, `ROUND_PAUSE`), by `Vault::materialise_pending`, or at the next opening: a per-Device record in the app's data folder (`scripture-pending.json`) keeps them meanwhile. From the first document a round writes until it ends or pauses (`Vault::round_open`), the pages a save cites wait too: a user who edits a Note mid-round must not make a page the other Device is about to send. A page that cannot be created is tried again the next time, and holds back neither the others nor the Vault's opening. The all-at-once merge a scan makes (`Vault::apply_remote`: at opening, and the web build's rescan) ends as a round does and creates them at its end.
8. **A save made from an older text is merged** (#316). The editor saves with the text it last read or wrote as its base (`save_document`'s `base`; between Windows, the session's last saved text, `Windows::disk_text`). When the file has changed since, an arriving edit merged in or an edit made in Obsidian, the engine merges the save with it (`Vault::write_from`, a diff3 in `engine::merge_text`: line by line, then word by word, then character by character where both changed one region; a change made the same way on both sides is kept once, two different ones are both kept, the save's first), and the editors take the merged text in over whatever was typed meanwhile. Between Windows the edit goes into the session's text as a change each Window saves (`Windows::outside`). An outside change noticed while there is typing not yet saved is saved over at once, so it reaches the editor; the old "This file changed on disk" banner is gone.
9. **Tested** by two local nodes paired in one process, relays off, each with a real Vault behind it (`p2p::tests::a_first_sync_merges_in_batches_while_files_arrive`): the joiner receives 1,000 documents with the host's text, in at most 30 batches, the first readable before the last file has arrived, and a document edited on both Devices during the sync ends up with both edits on both. That document cites a Verse whose pages may still be on their way. The test has no limit on the whole sync, which takes as long as the machine is busy: it counts batches, and the passes of its own loop that bring the sync no further. Afterwards every Verse, Chapter and Book page exists once with the host's id, and "Sync now" on the joiner finds nothing to send.

## 40. Finding Bible places by name and Passage (spec #403, part 1 of #392)

The built-in place list was searched by its English name only, so "Jaffa", "Konya" or "Lake of Gennesaret" found nothing, Israel was missing, and 58 rows repeated a place under the same name at the same spot. This section is written in parts; part 1 (tickets #406, #407) is the list's data, its French names and its search.

### The list and its search

1. **Rebuilt by one script.** `scripts/gazetteer.mjs` reads OpenBible.info's `ancient.jsonl` (fetched, or a local copy) and writes `crates/engine/data/gazetteer.tsv`, committed and bundled with `include_str!`, so nothing needs the network. A rerun on the same source gives the same bytes (rows sorted by name in code points). Columns in `GAZETTEER-NOTICE.txt`. It replaces `gazetteer-kinds.mjs` and keeps its kind mapping.
2. **Per place:** the source's ID, its name, coordinates and modern name (the best-scored identification, as before), its kind, the other Bible spellings of the ten English translations OpenBible indexes, a note that tells it apart when the name is shared (the first clause of OpenBible's comment, "in Pisidia", dropped when longer than a label), and every verse naming it, in English versification (OpenBible's verse order is the engine's `VerseId` packing), so ordering and searching by Passage need no new data.
3. **Merged rows.** A row with the same name (without its number) at the same spot as an earlier one names it in `same_as`. The engine offers the two as one place with the verses and names of both; the merged row's ID still leads to it (`gazetteer::by_id`), because a Place may carry it. Both rows stay in the file.
4. **Israel and Judah** are added by hand as regions, IDs `synesis-israel` and `synesis-judah`: Judah at 31.55, 35.0, where the demo Vault has it, Israel near Samaria. No verses (OpenBible counts these names as peoples), no Border.
5. **Search** (`gazetteer::search`): a name equal to the query, then starting with it, then containing it, accents and case aside; at each step the place's own name before its other names and its modern name, then the most-mentioned. Modern names and other spellings are searchable only, never Aliases. A hit (`GazetteerHit`) carries the ID, the count of verses and the first three, the other names and the note.
6. **"Fill in kinds"** (§27.13) reads every source row, merged ones too, and not the hand-added regions, so it gives exactly the answers it gave before; `fill_kinds_answers_are_unchanged` pins them.

### The rows of a Place picker

The New Place dialog's lookup, **Set location**, a Journey's Stop picker and the shared Place picker (a Person's, an Event's, Born / Died) show a Bible place the same way (ticket #408), so two places of one name read differently:

1. **What a row reads.** The name (its number dropped: "Antioch", not "Antioch 2"), and beside it the note that tells it apart when the name is shared ("in Pisidia"); then, muted, the modern name when it is not the name itself, the first verses as Passages in the app's language ("Acts 13:14, 14:19, 14:21", the book named again only when it changes) and how many verses name it in all ("4 verses"). A place with no verses (Israel, Judah) shows none and no count. A picker that makes a Place on the pick adds "New Place".
2. **One shape, one place to change it.** `placeRow` (`src/lib/map.ts`) turns a `GazetteerHit` into the row and `PlaceRowText` (`src/components/PlaceRowText.tsx`) draws it; the Stop picker's choices (`stopChoices`) and the shared picker's (`lookupChoices`) carry it. `hitName` gives both the row's name and the title a pick gives the Place, so a name in the app's language is one change.
3. **Rows wrap.** Every part breaks onto the next line rather than widening the row or being cut off, at phone width and in French (`locales.cy.ts`).
4. **The hint** under the lookup says places are found by their name, another Bible spelling, their modern name or a Passage that names them.

### The order by the page's Passages (spec #404)

When several Bible places share a name, the one the page is about comes first: a Note citing Acts 13:14 is offered Antioch in Pisidia before Antioch in Syria, and one citing Acts 13:1 the other way round.

1. **Three bands.** Places named in a verse the page cites come first, then those named in the same Chapter as a cited verse, then the rest. A cited whole Chapter counts as citing each of its verses. Within a band, the order of §40 "Search": the best name match, then the most-mentioned. OpenBible's verses follow English versification, the app's own, so a cited verse and a place's verse compare as Verse identities.
2. **The matching verse is shown.** A hit in the first two bands carries it (`cited_verse`), and its row lists it first ("Acts 13:14, 14:19, 14:21"); the rest show their first verses as before.
3. **Which page.** The engine reads the page's cited verses from the index (`api::gazetteer(v, query, limit, page)`), so a picker passes only the page's id. The shared Place picker (a Person's, an Event's, Born / Died) and **Set location** pass their own page; a Journey's Stop picker passes the Journey's; the New Place dialog passes the page open behind it in the last-used Pane, and with no page open (Home, the Map, any other view) it passes none.
4. **No page, or no Scripture on it:** the order is as it was, best name match then most-mentioned. Nothing is ever chosen for the user, and the user's own Places still come before the list's.

### Search by Passage (spec #405)

Typing a Passage in any Place picker lists every place named in it, so the user need not know their names already: "Acts 13" offers Antioch, Cyrene, Cyprus, Seleucia, Salamis, Paphos and the rest.

1. **Read by the Passage parser**, in either language and with any of its Book names ("Acts 13", "Actes 13", "Ac 13:4-14"), the first letter's case aside, so a query reads as it would in a Note. The whole query must be the reference; anything else around it makes it a name only.
2. **A Passage needs a number.** A bare Book name is searched as a name only: "Dan" finds the place, "Dan 5" the Chapter.
3. **Name matches first.** Places whose name matches come first, in the order of the bands above; then each other place named in the Passage, once, by the first of its verses there, the most-mentioned first at the same verse. That verse is the hit's `cited_verse`, so its row lists it first.
4. **The picker's usual limit** applies to the whole list. The user's own Places still come before the list's, and a Passage naming no place shows what each picker shows when nothing is found.

### French names (ticket #407)

1. **From ACAI** by Mission Mutual (CC BY-SA 4.0), read by the same script at a pinned commit (`ACAI_COMMIT`; its tarball from codeload, or a local tarball or copy) into their own file, `crates/engine/data/gazetteer-fr.tsv`, with its own notice (`GAZETTEER-FR-NOTICE.txt`), so the share-alike licence covers that file only.
2. **Matching.** An OpenBible row takes the French name of the ACAI record that carries its ID; else of the one record with its English name, when no other OpenBible place has that name; else of the record of that name with most of its verses, at least twice as alike as any other (ACAI counts verses as the Hebrew Bible does, so a verse one off counts as shared). Anything less certain stays English: of 1,335 rows, 511 match by ID, 446 by name, 241 by verses, and 137 have none (Mount Zion, Hamath, Greece among the most-mentioned). A merged row's name serves the place it is merged into when that has none.
3. **Plain titles.** The build takes ACAI's bracketed note out of the name ("Antioche (de Pisidie)" is "Antioche"), capitalises the first letter ("Mer Rouge") and makes apostrophes typographic. Israel and Judah are given Israël and Juda by hand.
4. **Corrections** are kept in `gazetteer-fr-corrections.tsv` (ID, the name the build makes of ACAI's label, the name shown) and applied on every build. A correction whose `from` no longer matches stops the build, so a changed ACAI label is looked at again. The replaced spelling is written beside the name and stays searchable.
5. **Search and title.** The French name is one of the place's own names in `gazetteer::search` (it ranks like the English one); replaced spellings rank as other names; a typographic apostrophe matches a straight one. A hit carries `name_fr`. A row's name and a picked place's title are `hitName(hit, lang)` (`src/lib/map.ts`): the French name in French, else the English one without its number.
6. **French notes.** The bracketed note becomes the place's French note (`note_fr` in the file and on a hit, "de Pisidie"), cleaned the same way, where the English note is kept (the place shares its name) and no other place of that name has the same one ("Ancien Testament" names both Jerichos, so it is dropped). In French a row shows the French note, else the English one; an English note or modern name in a French row is marked `lang="en"`, and the page's own `lang` follows the app language.

## 41. Timeline rework: finding your way (spec #382, part 1 of the Timeline rework)

On the Timeline it was easy to get lost: scrolling down took the years and the Events Lane off the screen, one turn of the wheel zoomed and scrolled at once, sideways scrolling did nothing, zooming out reached about four times the span of the Dates, nothing showed where the view sat in the whole chronology, there was no way back to the view before, and the axis read 4001, 3501, 3001 BCE. This part keeps today's one-Lane-per-Subject layout; packed rows, the picked Subject's Lane, the new filter row and the Period on the strip are the next parts. New vocabulary in [CONTEXT.md](../CONTEXT.md): **Overview strip**.

### Decided

1. **The years stay in place.** The year axis and the Events Lane are pinned at the top of the Timeline while the Lanes scroll under them (`tl-head`); when the filters leave no Events Lane, the axis stays alone. The Overview strip and the written range sit above the axis in the same pinned block.
2. **One job per gesture.** The plain wheel (or two fingers up and down) scrolls the Lanes and never changes the years shown. Shift + wheel, or two fingers sideways, moves through the years. Ctrl or ⌘ + wheel, or a trackpad pinch, zooms, keeping the year under the pointer under it. No gesture both zooms and scrolls. The wheel listener is not passive, so it can cancel the browser's own scroll (the old passive one could not, which is why one turn did both). The split is `wheelIntent` in `src/lib/timelineInput.ts`. Dragging still moves through the years; on touch, a sideways swipe moves, an up-and-down swipe scrolls and a pinch zooms. The Map and the Board keep their wheel as it is.
3. **A hint, once per Device.** The first plain wheel over the Timeline shows a short hint on how to zoom (⌘ on a Mac, Ctrl elsewhere). It is marked seen as it shows (`timeline_wheel_hint_seen` in the app settings, missing means not seen; the web build keeps it in its stand-in settings) and never comes back.
4. **Keys.** With the Timeline focused, ← → move through the years, ↑ ↓ scroll the Lanes, + and − zoom, 0 is Fit all (`timelineKey`). None of them acts while typing in a field, or with Ctrl, ⌘ or Alt held.
5. **The Overview strip** (`src/components/OverviewStrip.tsx`): a band above the axis from the Vault's first Date to its last, with a small margin. Tick marks show where the Dates are, taller where several fall together; the years on screen are a window on it. Dragging the window moves the view, dragging either edge zooms (that end moves, the other stays), and pressing elsewhere centres the view there. At phone width it stays full width with fewer year labels. An empty Vault shows no strip.
6. **The strip and Fit all share one extent** (`vaultExtent` in `src/lib/timeline.ts`): the Vault's readable Dates inside the limits, whatever the filters, Search or Period. Narrowing never changes the strip's scale; adding an earlier or later Date extends it. One Date alone keeps the minimum width the extent always had. *Superseded for the opening view (spec #669, §61.8):* the Timeline opens from the earliest Date to about 100 CE (`openingView`); the strip and Fit all still show the whole extent.
7. **The written range.** The years on screen are written out above the strip, "1100 BCE – 1000 BCE · 100 years", in the app language (`writtenRange` in `src/lib/overviewStrip.ts`, with the strip's own maths).
8. **Back** (an icon button in the header, between Filter and Zoom in) returns to the view before the last move or zoom. One continuous gesture, a drag, a wheel burst, a pinch or a press on the strip, is one step (`recordView` coalesces by gesture id); each button press and key press is a step, and a held key is one step however long it repeats. A move that leaves the years on screen as they were (Zoom out at the limits, Zoom in at one year, Fit all at the extent) is no step, and Back to Fit all is Fit all again, following the Vault extent. *Revised (spec #669, §61.8):* before the first move the view is the opening view, and Back returns to it, not to Fit all. It is disabled with nothing to go back to and never leaves the Timeline. Views and Back live in memory only, like the zoom. No palette command: `nav.back` already means the Pane's Back, and a second "Back" would be ambiguous. *Superseded (§53, spec #385):* the header has no Filter button; **Back** is the first of its buttons, before Zoom in. *Superseded (spec #580):* this curved arrow is named **Undo zoom or move** ("Annuler le zoom ou le déplacement"), keeping its place and action, since every whole-pane view's header now carries the page's own Back and Forward (`HistoryButtons`), straight arrows on the left, as a document's page does.
9. **Drawing limits: 5000 BCE to 2500 CE** (`TIMELINE_LIMITS`). Zooming and moving never show a year outside them; the closest zoom stays one year across. A Date outside them does not stretch the strip or Fit all and is not drawn; a Span with one end outside is drawn up to the limit. A note beside the written range says how many such Dates there are ("3 Dates outside 5000 BCE – 2500 CE") and opens a list of them, each opening its Hub. The limits are for drawing only: the engine still reads and stores any Date, the Period still counts it, and no Date is ever changed.
10. **Round axis years** (`yearTicks`), as people say them: 4000 BCE, 3500 BCE, 500 CE. With steps over one year, "1 CE" marks the change of era; there is no year 0.
11. **Unchanged:** Zoom in, Zoom out, Fit all, the Event button, search, Filter, the Period row, hiding Lanes, Clusters and Event lines. The Hub's small Timeline shares the geometry and does not change. No engine query changed.

### Out of scope

Remembering the view after the app is closed. The landing page's Timeline screenshots are out of date until they are retaken with the desktop app.

## 42. Timeline rework: picking a Subject or an Event, adding on an empty spot (specs #444, #445 and #446, parts 1 to 3 of #383)

Clicking anything on the Timeline left it for a Hub, so comparing several people meant going back and forth. "Open in Timeline" only filled in the search: it hid everyone else, did not move to the Subject's years, and showed no Lane at all when that kind was filtered off. Part 1 (#444) picks a Subject; part 2 (#445) picks an Event; part 3 (#446) adds an Event on an empty spot, and the layout stays one Lane per Subject. New vocabulary in [CONTEXT.md](../CONTEXT.md): **Pick**. The app shows what the user recorded and never concludes for them: a pick puts one Subject's Dates beside everyone else's, or lists who has a Born and a Died Date around an Event's, nothing more.

### Decided

1. **A click picks a Subject.** A click on a Subject's bar, mark or Lane name picks it; a double-click on a Subject or an Event opens its Hub. A click on an Event picks it (item 12). Removing the single-click Hub is the owner's choice (#383); double-click and **Open Hub** replace it. No gesture on the Timeline changes a Date. *Since §45:* a click on its bar or point, or its name on the row.
2. **The pick is a view of one thing, not a filter.** It lives in the store (`timelinePick`: `{ kind: "subject", id }`, or `{ kind: "event", id, subject? }`), in memory only: a round-trip to a Hub keeps it, a reload drops it. It never writes to the filters, the search or the hidden Lanes.
3. **The picked Lane.** The Subject's whole Lane is pinned under the Events Lane, in the block that stays while the Lanes scroll (`TimelinePickedLane`). It is built from the unfiltered Lanes (`pickedLane` in `src/lib/timelinePick.ts`), so it shows when its kind is filtered off, its Lane hidden or a filter excludes it. It holds all its Dates and every Event naming it, each labelled, on up to four lines (`PICK_MAX_LINES`): the Spans' labels take their lines first, then the points', then the Places'. A point whose label fits none of them merges into a Cluster with the nearest point, until every point left alone has its label (`layoutPickedLane`); Spans are never Clustered, so a Span whose label fits no line keeps its bar unlabelled (a point with no other point to join takes the line from it), and a Place's label that fits no line is left out; a Person's birth and death Places (#355) sit beside those Dates (`lifePlaces`). A Subject with nothing else shows its bar alone.
4. **Its years through every Lane.** A light band marks the Subject's years, its own first Date to its last (`laneYears`), across the header and every Lane. Subjects whose marks share no year with them are dimmed (`dimmedLanes`); nothing is hidden or moved, and the Events Lane is never dimmed.
5. **On the picked Lane:** **Open Hub**, **Zoom to its years**, **Hide** and close. Hide hides the Subject's Lane exactly as the margin button does and closes the pick; hidden Lanes are still listed in Filter. Escape closes the pick too, and the focus goes back to the Timeline. A pick whose document is deleted or whose Dates are removed closes by itself. *Since §45* the margin button is gone, and **Hide** is the way to hide a Subject. *Superseded (§53, spec #385):* hidden Lanes are listed from the row's **N hidden** entry.
6. **Clusters.** A click on a Cluster still zooms until it separates; when its Dates are identical it opens the list, and choosing a Subject or an Event there picks it.
7. **Keyboard and screen readers.** A Subject's mark, not its name, is its Tab stop, and so is each of an Event's marks; Enter picks and moves the focus to the picked Lane or the Event's card, and a screen reader hears the title and the Date (`markName`, `laneName`). *Since §45:* a Subject's mark reads its title and all its Dates (`laneName`); Tab and Shift+Tab move between Subject marks in row order across the whole Timeline, drawn or not (each section's title, then its rows top to bottom, by start within a row, `rowStops`), drawing each row as it is reached, and past the first and the last they leave the rows as usual; Event counts are reached with Tab too.
8. **On a phone** (narrower than 520 pixels) the picked Lane and the Event's card open in a sheet from the bottom (`tl-pick-sheet`), at most half the screen, with the Timeline usable above; English and French labels wrap inside it.
9. **"Open in Timeline" on a Subject's Hub picks it** and moves the view to its years, as **Zoom to its years** does (`pickZoomView`), as one step **Back** undoes. It no longer fills in the search or un-hides the Lane, and the filters stay as they were (`openInTimeline` in `src/lib/timelineFilters.ts`; the store's `timelineGoTo` asks the Timeline to move once its Lanes are known). An Event's Hub picks the Event (item 15).
10. **The header hint** now reads "click a Subject or an Event to pick it, double-click to open", and since #446 "double-click an empty spot to add an Event there".
11. **Adding on an empty spot** (spec #446, part 3 of #383). A double-click on an empty spot of the plot, or a finger held still there for half a second on touch (`HOLD_MS`, cancelled once the finger travels into a drag or a second finger pinches), opens the New dialog on an Event with its Start Date filled in. An empty spot is the plot with no mark, Cluster, Lane name or button under the pointer (`emptySpot` in `TimelineView`); a double-click whose first click was on one of those does what it did before, so a Cluster's zoom never turns into an Event. The Date follows the zoom (`spotDate` in `src/lib/timelineInput.ts`): when one year is drawn at least 8 pixels wide (`AIM_PX`), the exact year under the pointer ("33 CE"); closer than that, that year rounded to the finest step of 5, 10, 25, 50, 100, 250, 500 or 1000 years drawn at least that wide, and approximate ("c. 1500 BCE"). There is no year 0: a rounding to it keeps the side of the era clicked, c. 1 BCE or c. 1 CE. The engine writes the text in the app language (`write_date`); the UI never builds it. On the picked Subject's Lane the dialog also has that Person, or that Place, filled in (`spotEventFields` in `src/lib/timelinePick.ts`); on any other Lane, only the Date. Nothing is written before Create, Cancel writes nothing and gives the focus back to the Timeline, and no gesture on the Timeline changes a Date.
12. **A click picks an Event** (#445). Its card (`TimelineEventCard`) sits where the picked Lane does, under the Events Lane (in the sheet on a phone): its title, which wraps, and its Date as written; the Places and People it names (`eventDetails`); and who was alive then; with **Open Hub**, **Previous**, **Next** (item 14) and close. A row with nothing in it is left out. Its moment is marked through every Lane: a line at its Date, a band over its Span (`tl-pick-moment`). Escape or ✕ closes the card. Picked on a picked Subject's Lane, that Lane stays open above the card (`pickEvent`), with its band and dimming, and closing the card goes back to it (`closeEventPick`), the focus on it; an Event not on that Lane closes it. A picked Event deleted or losing its Dates closes its card (`pickedEventMark`).
13. **Who was alive then** (`aliveAt` in `src/lib/timelineEventPick.ts`): every Person whose Born-to-Died Span holds the Event's start (`eventStart`: its `start`, else its first Date that reads), whatever the certainty of those Dates (ADR 0025), its ends included when the Dates cannot tell them apart from the start. A Person with one Date is not counted. Eldest first, each with an age in whole years at the Event's start (`ageAt`), in astronomical years so there is no year 0 to correct for; "about" when either Date it uses is approximate or a guess, or they cannot tell whether the birthday had come (one known only to the year, or the same month with a day missing). They come from every Date, whatever the filters. With no one, a line says so. More than eight are cut, with **Show all N**, which moves the focus to the first one it shows.
14. **Previous and Next** on the Event's card (#452) go to the Event before or after it by Date (`eventNeighbours` in `src/lib/timelineEventPick.ts`): by year, then those on one Date by title, then by id, so the order never changes between two steps. With a Subject's Lane open they step through that Lane's Events only, the Lane kept open; otherwise through the Events Lane as the filters leave it (the search, the kinds, the Tags, the Period; not the in-view cull, since stepping moves the view). An Event the list leaves out, picked from its Hub, steps from where its Date would sit. Each is disabled at its end, and its title names where it goes. A step moves the view onto the Event, its width kept (`viewOnEvent`); a Span wider than the view is shown whole. The card is new for each Event, so the focus goes on to the same button on it, or to the other one when this one is disabled at the end, never to the page.
15. **"Open in Timeline" on an Event's Hub picks the Event** (`openInTimeline`) and moves the view to it as `pickZoomView` does to its Date or Span (at least five years either side). It never fills in the search, un-hides a Lane or changes a filter: the pick comes from the unfiltered Lanes, so it is shown when a filter excludes it, and an Event shown only on its Person's Lane needs no Lane brought back.

### Out of scope

Packed rows (the next spec); the margin's hide button stays until then. Editing Dates on the Timeline, picking several Subjects at once, remembering the pick after leaving the app, opening a Hub beside the Timeline with Ctrl + click, and Stories.

## 43. Picked Places: names, ID and recognition (spec #454, part 1 of #393)

Picking a Bible place made a page that the app then forgot came from the list: a Vault with "Éphèse" was offered "Ephesus" as a new Place, and once it held an Antioch the pickers never offered the other one, while nothing on the page said which Antioch it was. ADR 0029. A picked Place now gets a clear title, an Alias in the other language and the ID of its entry, and the pickers recognize a Place the Vault already has. The New Place dialog then says when the Vault already has the Place being typed, the dialog that creates a missing page offers the list, and the links the app writes to a shared title point at that very page (spec #455, part 2 of #393); giving the ID to Places made before is #394.

### The names a pick gives

1. **One place makes them.** `pickedPlace(hit, lang, places)` (`src/lib/map.ts`) gives the title, the Aliases and the front matter of a Place made from a Bible place. The New Place dialog's lookup, a Journey's Stop picker and the shared Place picker (an Event's Place, a Person's Places, Born / Died) all create through it. **Set location** gives a page only its position and modern name, as before.
2. **Title in the app's language.** The French name in French, else the English one without its number (`hitName`), whatever language the search was typed in. Its name in the other language is an Alias: Ephesus picked in French is "Éphèse" with the Alias "Ephesus", and in English the reverse. When both names are the same, no Alias is added. A modern name is never an Alias (§40 "Search").
3. **Shared names.** The engine marks each place that shares its plain name with another, in each language on its own (`share_en`, `share_fr` on a hit: `alone`, `most_mentioned` or `other`), once, when the list is loaded (`share_titles`). A place merged into another (§40.3) does not count. The most-mentioned takes the plain title; each other says which it is, "Antioch (of Pisidia)", "Antioche (de Pisidie)", and gets the plain name as an Alias before the other language's: "Antioch", "Antioche".
4. **What tells it apart** is its note when that is a short label in the app's language, else its modern name when that differs from the name, else nothing (the plain title). In English a label is a note starting "in " or "of ", and "in Pisidia" reads "of Pisidia" after a name; in French only the French note is one. A note that is a sentence of commentary ("Babylonia may refer to the Kassites") never reaches a title, and a French title never gets an English note. The two Jerichos have no note, so the less-mentioned is "Jericho (Tell el Alayiq)".
5. **A taken title is never moved.** When a Place of the Vault already has the plain title, the most-mentioned says which it is too, and the existing page keeps its title and its file.
6. **Changed before and after.** In the New Place dialog the pick fills the title (a title the user typed stays; one an earlier pick gave follows the new pick) and lists the Aliases under it, each editable and removable (`new-doc-alias`, `new-doc-alias-remove`; the focus goes to the next Alias, else the one before, else the title). After creating, they are the Hub's title and **Aliases** like any others.

### The ID

1. **`bible_place`** is a built-in text Property of a Place, holding the ID of its entry in the list (`bible_place: a5feb15`): plain YAML, English in every language (ADR 0003). Every picker that creates a Place writes it (`placeFields`). It is ignored on other types, and when no entry has that ID; a merged entry's ID leads to the place it is merged into (`gazetteer::by_id`).
2. **Read, not copied.** What the list knows (verses, names, notes) is read through the ID; nothing more is written to the file.
3. **Hidden in the panel.** The Properties panel leaves it out on a Place (`panelShows`, `src/lib/propertyName.ts`); Obsidian shows it as an ordinary property, and so does the panel on any other type.
4. **The demo Vault's** Places from the list carry it (Antioch is Antioch in Syria); `demo_vault_bible_places.rs` checks each leads to its title and position.

### Recognition

The lookup (`api::gazetteer`) says which Vault Place each Bible place is: `gazetteer::recognize(hits, &v.vault_places())` gives each hit a `vault` list of ties `{doc, tie, near}`. Nothing is written; no file changes.

1. **By ID first.** A Place whose `bible_place` leads to an entry is that entry (`same`), whatever its title or position now: renamed or moved, it is still recognized.
2. **Else by name.** Its title and each Alias are compared, accents and case aside, with each entry's English name (its number dropped) and French name.
3. **Then by position.** Exactly one entry of that name within 50 km (`SAME_PLACE_KM`, great-circle distance) is `same`. Two or more within 50 km are each `unsure`, and `near` lists them, most-mentioned first. None within 50 km, or no position, ties every entry of that name as `name` only. 50 km is about the half degree the kind lookup uses (§27.13); of the 98 names shared by places at different spots, 25 have two within 50 km, hence a question rather than the nearest. The distance is from the source's position; only when no entry of the name is within 50 km of that is it from the middle of a region's outline, where the list now puts it (§46.5).
4. **A region whose name only one entry has** is `same` with or without a position.
5. **An ID no entry has** is ignored, and the name rule applies.

### What the pickers show

In a Journey's Stop picker and the shared Place picker:

1. **Recognized (`same`).** The Place is listed as the user's own, under its own title, with the list's note, modern name and verses and the tag "In your Vault". The list's row for that entry is not offered. Having Antioch in Syria no longer hides Antioch in Pisidia, which is still offered as a new Place. Rows carry `data-recognized` (`journey-stop-option`, `picker-option`, `picker-extra`).
2. **Name only (`name`).** The Place is listed as it is, and the list's row beside it as "New Place", with its verses, so the user sees both and picks.
3. **Near two (`unsure`).** Picking such a list row opens a question in the picker instead of the list (`PlaceQuestion`, `src/components/PlaceQuestion.tsx`): "Which place is your “Jericho”?", saying it lies within 50 km of more than one Bible place of that name. Each candidate is a button with its row and verses, then "Neither of these" and Cancel. The candidate the user picked links to their Place; another candidate, or Neither, makes the picked Bible place as a new Place, titled by `pickedPlace`. Cancel or Escape closes the question and puts the focus back in the search; when it opens, the focus is on the first candidate. The answer is not stored, and the app never guesses.
4. **The New Place dialog's lookup** lists every place of the list, each pickable, and marks with "In your Vault" (`data-recognized`) a row the engine tied `same` to a Vault Place; its notice says so before a second one is made (below).
5. **Rows wrap** at phone width and in French, the question included (`locales.cy.ts`).

### "You already have this Place"

A second "Antioch" or Ephesus was made without a word. Now the New Place dialog says so first (`KnownPlaceNotice`, `src/components/KnownPlaceNotice.tsx`), above the lookup so the open list never covers it.

1. **Which names.** `knownPlaces(name, places, names, hits)` (`src/lib/map.ts`) gives the Vault's Places the typed name is a whole name of, accents, case and spacing aside: a Place's title or Alias, or any name of a Bible place the engine tied `same` to one of them (its other language, its modern name, another Bible spelling). "Éphèse", "Ephesus" and "Alexandria Troas" name the demo's Ephesus and Troas; "Eph" names nothing. A Place that only shares the name with a Bible place, without being it, is not named. The lookup's text is checked, else the title while the lookup is empty, so a pick that fills the title still shows it.
2. **What it says.** "You already have this Place: Ephesus", with **Open it**, which closes the dialog, opens the Place and puts the focus on its title (`focusOpenedTitle`). When Bible places share the typed name, it says "You already have one of the places of this name: Antioch", and the list's other rows stay pickable, each saying which it is and showing its verses.
3. **Never a refusal.** **Create** still works: a second Place of the name is the user's to make. The app does not decide that two pages are the same place.
4. **Only where something is created.** The notice is in the New Place dialog and the missing-page dialog; **Set location**, which only gives a page its position, has none.
5. **Wraps** at phone width and in French (`places.cy.ts`).

### A missing page made a Place

A Place made from a link to a missing page got no lookup, so it had no position.

1. **The list, searched by the link's name.** The dialog that creates a missing page (`CreateLink`, `src/components/Dialogs.tsx`, opened from **Unresolved links** in the sidebar, a hover card or following the link) shows the Bible places lookup when the type is Place, holding the link's name and focused, so the matching places are listed at once. The notice above it says when the Vault already has a Place by that name, with **Open it**.
2. **A pick gives position and ID.** `pickedPlaceForm` (`src/lib/map.ts`), which the New Place dialog's pick uses too, fills `bible_place`, `lat`, `lon`, `modern_name` and the kind, and the pick's names other than the title become Aliases (`aliasesUnder`): its plain name and its name in the other language, never a title that says which place it is. `[[Lystre]]` picking Lystra makes "Lystre" with the Alias "Lystra".
3. **The title stays the link's**, whatever the pick would title it, so the link resolves to the new page and no file is rewritten: `[[Pisidian Antioch]]` picking Antioch in Pisidia makes "Pisidian Antioch" with the ID `a6c704a`.
4. **No pick** makes a plain Place, as before; other types are unchanged. A pick is undone with the × on its row, the focus back in the lookup.

### Links to a shared title

Once two pages share a title or an Alias, a link the app wrote as `[[Antioch]]` went to whichever page that opens (the shortest path), not the one meant.

1. **Path links.** A Stop, a tie on a Hub or the New Event dialog's Place (`tieEntry`, `src/lib/tieList.ts`) to a Place whose title another page shares is written as a path link to that very page, `[[<path without .md>|<title>]]`, as a Source is (`sourceLink`); a title no other page has stays `[[Antioch]]`. A Place just made from the list counts, though the index may not hold it yet.
2. **Linkable names asks.** When a written name is the title or an Alias of more than one page (`Index::linkables`, `docs_named` in `crates/engine/src/index.rs`), its row is named by the words written, and its link icon opens a choice: "More than one page goes by this name. Pick one:", each page with its type, title and path. The pick writes `[[<path>|<the written words>]]`, so the words in the text stay the same. Nothing is written until one is picked, and the focus then moves to the next row's link, else the previous one's, else the section's header.
3. **A plain link opens as before**: the shortest path, as Obsidian does. Only the links the app writes change.

## 44. Map rework: base map and map types (spec #419, part 2 of #412)

The Map's land was a faint grey relief, pre-drawn at zooms 3–7, that went blurry up close and stopped at a hard edge; the Caspian Sea was drawn as land, and the Dead Sea included today's salt ponds. This part draws the Map on the Device from bundled terrain heights, and gives the reader two map types. It builds on part 1's MapLibre Map (#418, §27.9's note). Decision record: ADR 0030, which supersedes ADR 0018. Vocabulary in [CONTEXT.md](../CONTEXT.md): **Map**, which is drawn as one of two map types.

### Decided

1. **Heights, not pictures of relief.** The atlas bundles terrain heights as lossless WebP in MapLibre's `terrarium` encoding, each area under its own path (area, zoom, column, row) in `public/atlas/heights/`. `scripts/atlas.mjs` fetches and builds them, deterministically, and the result is committed, so no build needs the network. The old `public/atlas/relief/` is gone. The areas: *wide*, zooms 3–6, from Tarshish and Spain to India (10° W–70° E, 10–48° N), and *core*, zooms 7–8, the Bible's lands from Rome to Persepolis (12–54° E, 22–42° N), both from Mapzen's Terrain Tiles (SRTM, GMTED2010, ETOPO1; public domain, credited as "Mapzen Terrain Tiles"), in whole metres; *close*, zooms 8–12, Israel and the Jordan valley (34–36° E, 30–33.5° N), and fourteen places outside it, each about 40 km across, at zoom 12 (Damascus, Antioch in Syria, Antioch in Pisidia, Ephesus, Corinth, Athens, Philippi, Thessalonica with Berea, Rome, Babylon, Nineveh, Mount Sinai, Memphis with Giza, Rameses), from Copernicus GLO-30 (about 30 m a point, sharper than SRTM at the same spacing; spec #498), rounded to 0.5 m. Areas may hold the same zoom from different sources; where they overlap, the finest one is used. GLO-30's public set lacks the square holding Mount Ararat, which keeps the wider heights. About 88 MB in all; `atlas.json` indexes them under `heights`. Copernicus measures the surface, so large modern earthworks and dense building leave faint traces in the relief; nothing modern is drawn as such.
2. **The sea is flat.** Heights below 0 more than 3 px off Natural Earth's land are set to 0, so neither relief nor contours appear in the sea; land below sea level (the Jordan valley, the Dead Sea, the Caspian's shores) keeps its real heights.
3. **Drawn on the Device.** A `heights://` protocol (`src/lib/maplibre.ts`) hands MapLibre each tile from the bundled ones (`planTile` in `src/lib/heightTiles.ts`): past an area's zooms, or outside its bounds, the nearest coarser tile is enlarged with a cubic B-spline across its neighbours, its heights prefiltered first (with a margin of about 10 pixels from the neighbouring tiles) so the curve passes through them: the enlargement keeps the heights exact rather than averaging them, and hills grow softer rather than disappear; each finer area is eased in over an eighth of its narrower side; the widest area fades out at its limit over about 3° (2° on the south side, so Punt keeps its full heights), never a hard edge. A Place beyond it keeps its pin on plain ground. The Map still zooms to 15, where Gethsemane and the Temple stand apart; relief tiles are made up to zoom 15. Relief, colours and contours are computed from the heights, so a Skin or dark mode needs no second set of tiles, and a missing tile leaves flat land, never a blank Map.
4. **Shores from the heights.** The Sea of Galilee and the Dead Sea are traced from the zoom 11 heights at 2 m above their recorded flat surfaces (Galilee 165 km²; the Dead Sea its deep northern basin alone, 31.30–31.77° N, without the southern salt ponds, after Bookman and others, 2004), and the coast of Israel from Rafah to Tyre is the heights' zero line. The build stops if Galilee leaves 160–172 km² or the Dead Sea reaches south of 31.1° N. Other coasts, the other lakes and all rivers stay Natural Earth's; the Caspian is water; Natural Earth's reservoirs (Lake Nasser, Lake Assad and the rest) are not drawn, and the rivers through them are; every river ends on the shore it meets. No ODbL data is used.
5. **Two map types.** **Atlas**, the default: strong relief at every zoom in one look, tinted from the Skin's *Map atlas* land colour, its light or dark side chosen from that colour's luminance; no roads, borders or names. **Topographic**: fixed height colours (one set for light, one for dark, not Skin tokens), relief, and contour lines from `maplibre-contour` (BSD-3-Clause), finer as the Map zooms in (500 m far out down to 20 m close up), the major ones labelled "<height> m"; they read heights up to zoom 14 and their own tiles go up to zoom 14, so lines are traced on enlarged, smooth ground and stay smooth curves up close. Contours and labels lie under the sea's fill and stop at −450 m, so nothing is drawn on the water. Water keeps the Skin's colours in both types. One set of heights serves both.
6. **The choice** is a two-button toggle, **Map type**, above the legend at the Map's bottom-left (`src/components/MapTypeChoice.tsx`); it shows whenever the Map can be drawn, even with no legend. It applies at once, without reloading the Map.
7. **Remembered per Device**: `map_type` in the Device settings, `"atlas"` or `"topographic"`, read by `engine::api::map_type_or_atlas` (missing or unknown is Atlas) and written by `set_map_type`, in the desktop app, the dev bridge and the web test build. Nothing is written to the Vault.
8. **Credits.** The Map's own credits read "Heights: Copernicus WorldDEM-30, Mapzen Terrain Tiles (SRTM, GMTED2010, ETOPO1) · Shapes: Natural Earth", in both types; Settings → About lists the same three under Bundled data, Copernicus with the notice its licence asks for word for word ("produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved") and the sentence that the organisations in charge of the Copernicus programme incur no liability for any use of it, translated in French. No Copernicus, ESA or Airbus logo, and nothing that suggests their endorsement. `public/atlas/NOTICE.txt` carries the notice too, and tells whoever redistributes the heights that the same duties bind them. No map loads OpenStreetMap's tiles since #431, so it is no longer credited there (#432), and the desktop and web content policies allow no OpenStreetMap host.
9. **Offline.** With the network off both types work at every zoom; the Map makes no request outside the app (`map.cy.ts` intercepts any). The heights take about 88 MB, and the app is about 100 MB to download (it first grew by about 25 MB; spec #498 traded size for sharper ground). Downloading extra areas on demand is out: the Map stays offline and complete.

### Replaces in §27

§27.9 (a bundled shaded-relief atlas, zooms 3–8, and an online layer past it), the build note on (9) (zooms 3–7, a 9 MB greyscale relief from Mapzen) and the Declined line "atlas alone without online detail" are replaced, for the Map view, by this section. Each is marked where it stands.

### Out of scope

The small map on a Place's page and the map in Set location (#412's part 3). They stay on Leaflet and lose their relief with `public/atlas/relief/`: until part 3 they draw the atlas's land, lakes and rivers flat. Remembering the view, the pin card, grouping pins and heights in the card (#413). Rearranging the filters (#414). Bible places the Vault does not hold, satellite photos, a tilted 3D view, printing or exporting, and any street map.

## 45. Timeline rework: packed rows (spec #384, part 3 of the Timeline rework)

One Lane per Subject made the Timeline a long diagonal of mostly empty space: about 240 dated things filled ten screens, so people who lived at the same time were rarely on screen together. Marks often said only "Born", crowded Events collapsed into a number, and the lines of many Events formed a curtain behind the bars. ADR 0031. The **Lane** and **Timeline** entries in [CONTEXT.md](../CONTEXT.md) change with it.

### Decided

1. **Packed rows.** The dated Subjects share rows (`packRows` in `src/lib/timelineRows.ts`): two share a row only when neither their bars nor their names overlap, with 12 pixels between them (`ROW_GAP_PX`). Each section is filled from its first row, earliest first (ties by id), each Subject in the first row it fits. Rows are packed from the names' width at the current zoom, over everything the filters leave, not only what is on screen: that is what keeps rows still while moving. *Superseded (§58, spec #587):* a Person's row also draws its other Dates and its own Events, and two Subjects share a row only when nothing either draws overlaps, the joining line included.
2. **Sections by kind,** in this order: People, Places, Journeys, Concepts (`SECTION_KINDS`), then any other kind with a Date, by name. A kind with nothing to show has no section. Each section has a title (`tl-section-title`).
3. **One bar per Subject** (`subjectBar`): its Span (the one its kind offers first when it has several), else its first Date, else, for a Subject known only by its Events (an Event naming one Person, ADR 0028), a point at its first Event. Its other Dates and its Events (Destroyed, Anointed and the like) are drawn in its Lane when it is picked (§42.3). Uncertain Dates look as before: faded ends, hollow points, dashed or dotted lines; a Place with no end runs on to the edge. *Superseded for People (§58, spec #587):* a Person's row also draws its other Dates as points and the Events shown only on its Lane, bars and points in the Event colour; Places, Journeys and Concepts keep one bar.
4. **Names on the bars.** Every bar and point shows its Subject's name, on it or beside it, cut with an ellipsis past 180 pixels (`NAME_MAX_PX`); the tooltip and the Lane have it whole. When a bar starts left of the screen, its name stays at the plot's left edge (`nameX`), and shows the keyboard focus there while its bar holds it; when the room the packing gave it ends closer to the edge than the name is long, the name is shortened to that room with an ellipsis, or left out when not even a letter fits, as at the right edge.
5. **No margin of names,** on a phone too: the plot takes the full width, with a small left pad. Hiding a Subject is **Hide** on its picked Lane (§42.5); hidden Subjects are still listed in Filter under **Hidden Lanes**, with **Show** and **Show all**. Hidden Lanes keep their saved list. *Superseded (§53, spec #385):* the row's **N hidden** entry opens that list (on a phone the Filter sheet holds it too).
6. **Folding.** Clicking a section's title folds it to one line with its count, "Places · 12" (`foldSections`): every Subject of the kind the filters leave, on screen or not. A folded section shows only where its unfolded form would. What is folded is remembered on the Device (`timeline_folded_sections` in the app settings, a list of kinds, set with `set_timeline_folded_sections`; missing means none folded), in the desktop app, the dev bridge and the web test build. With every section folded the titles show, not the empty message.
7. **Rows still while moving.** Moving through the years never changes any Subject's row: the packing reads the zoom rounded to six significant digits (`yearsPerPx`), and the zoom it packs at (`packYpp` in `src/lib/useTimelineView.ts`) is held while a wheel burst, a pinch or a drag of the Overview strip's edge goes on. After a zoom ends, rows may repack, and Subjects slide to their new place in 200 ms, at once when reduced motion is asked for. Folding and the in-view cull never slide. The vertical scrollbar always keeps its room, so rows leaving the view while moving never change the plot's width, and with it the packing.
8. **Only rows in view** replaces "Only Lanes in view", on by default (`rowsInView`): it leaves out the rows with no Subject in the years on screen. A row stays whole or goes, so nothing moves to another row. *Superseded (§53, spec #385):* it is labelled **Only what's on screen**, under **Display**. *Superseded (§58, spec #587):* a Person's row stays when anything it draws, its other Dates and its own Events included, is in the years on screen.
9. **Only rows on screen are drawn** (`rowsWindow`): the rows reaching into the scrolled view, with a margin, and the rows of the Subject holding the keyboard focus and of the picked one. Every row keeps its place and the whole height, so scrolling only adds and removes rows. With 2,000 dated Subjects, zooming and moving stay smooth.
10. **Event titles in the Events Lane** (`eventTitles` in `src/lib/timelineEventTitles.ts`): each title under its mark, in a block 120 pixels wide, on up to three lines, wrapped between words, with an ellipsis if it is still too long; the full title is in the tooltip. Events too close for their blocks to sit apart share one: two or three get a line each, in year order; four or more show a count, "8 Events" (`tl-event-count`), which opens as a Cluster does (zooms them apart, or lists them when no zoom can, and lists them on hover with a mouse). Clicking a title picks its Event. The marks above are unchanged: points closer than 14 pixels still form a Cluster.
11. **Event lines on demand** (`linesShown`): an Event's line, or band, crosses the rows only while it is pointed at with a mouse or picked, and an open Cluster shows its members' lines; on touch, only a picked Event shows its line. The **Event lines** checkbox in Filter draws them all, as before §45, and stays a display option (no badge, Clear leaves it). Today's saved value could not tell a choice from the default, so it is no longer read: a new setting, `timeline_all_event_lines`, starts off for everyone, and is remembered once changed (`set_timeline_filters` keeps its `eventLines` argument). *Superseded (§53, spec #385):* the **Event lines** checkbox is under **Display**.
12. **Unchanged:** the filters, the Period and the hidden Lanes decide what is shown exactly as before; only the drawing changes. An Event match on a one-Person Event brings its Person into the rows, as it brought its Lane. Picking, the picked Lane, the Event's card, adding on an empty spot (§42), and the Hub's small Timeline. No engine query changed; nothing is written to the Vault.

### Out of scope

Grouping by family or by Tag. The new search and filter row (the next spec). The Hub's small Timeline, which stays as it is. The landing page's Timeline screenshots are out of date until they are retaken with the desktop app.

## 46. Rough Borders (spec #397, part 6 of 6 on creating and identifying Places)

A region had no area until its user drew or imported a Border, so it contained no Place, and until then it was one point: Egypt near Cairo, Judea on Jerusalem. The app now holds a rough outline of the regions OpenBible.info outlines, and offers it as a starting Border. Vocabulary in [CONTEXT.md](../CONTEXT.md): **Border**, which may start as a rough one.

### Decided

1. **Offered, never added.** A region's page, and the Command list from it, offer **Use a rough Border** when the app has an outline for it and it has no Border. Nothing else adds one: a Border also decides which Places a region contains, and so what the Period and Places filters show.
2. **The outlines** are OpenBible.info's own drawings (CC BY 4.0). Each comes in up to nine bands of confidence, from loose (10%) to strict (90%); the third loosest (30%) is used. The middle one leaves Thebes out of Egypt and Asshur out of Assyria. An outline with fewer than three bands is left out. The 30% band of Judea leaves out Hebron, which the user can change by editing it. `scripts/rough-borders.mjs` builds them into `crates/engine/data`, so it works offline.
3. **Which region gets which outline.** The one OpenBible identifies it with where the list of Bible places puts it, so two names of one region (Syria and Aram, Shinar and Babylonia) share an outline. A place that is only somewhere inside an outlined region (Uz, in Edom) has none. Entries the list merges into one (Judea 1 and 2, §40) share the outline of either. A Vault's region is matched by its `bible_place` ID, else as the pickers recognize it (§43); a name that could mean several places is not guessed at.
4. **An ordinary Border.** Using one writes a `.geojson` file beside the Place, as Import Border does. The file says it is a rough one in a top-level member, `"rough": "OpenBible.info"`, kept as `updated` is (ADR 0023), so the credit travels with it. Drawing or editing in the app writes the file without it; Import Border still copies a file whole, so a rough Border's file imported again is still a rough one. While it is there the page says the Border is approximate and credits OpenBible.info. The Place's position does not change. If the file cannot be written, the Place is left as it was and the rough Border is still offered.
5. **Where a picked region sits.** A region picked from the list is placed in the middle of its outline when it has one: the middle of its area, or where the outline bends around that, the middle of the widest stretch inside it at that latitude (`rough_border::middle`). Egypt moves from near Cairo about 200 km south; Judea, whose outline is centred near Jerusalem, only about 4 km west of it. A region without an outline, and every Place that is not a region, keeps the source's position, and `gazetteer.tsv` still holds the source's for all. Places already in a Vault do not move, and are still recognized at the position the list used to give (§43, Recognition 3), with the kind it gave them (§27.13); one placed in the middle, within 0.05 degree, is also given its region's kind.

### Out of scope

Borders for a given date, the kingdoms of Israel and Judah (the source does not outline them), outlines from OpenStreetMap (ODbL), and adding rough Borders to many regions at once. How the Map shows that a Border is rough came with #417: a soft edge (§48, item 14).

## 47. Possible sites and the verses that name a Place (specs #501 and #502, parts 1 and 2 of #396)

A Place's page gave one exact position, even when nobody is sure of it: the list pinned Emmaus at one site although its source names several and rates the first at about a third of full confidence, and there was nowhere to record another site a book argues for. Decision record: ADR 0033. Vocabulary in [CONTEXT.md](../CONTEXT.md): **Possible site**.

### Possible sites

#### The sites

1. **One main site, any number of others.** The main site is the Place's position, in `lat`, `lon` and `modern_name` as before; Journeys, regions and the pin use it alone. No file is migrated.
2. **The list's sites** are in `crates/engine/data/gazetteer-sites.tsv`, written by `scripts/gazetteer.mjs` from the same OpenBible data as the list of Bible places: name, position and OpenBible's confidence out of 1,000. An entry that is not a site ("unknown location", for Eden) is left out. They are read through `bible_place` (§43 "The ID"), a merged entry's ID included, and never copied into the file.
3. **The user's own** are in `possible_sites`, a built-in list Property of readable text: `possible_sites: ["Deir el Azar (31.809, 35.1038)"]`. A Place without an ID can have them too.
4. **Which one is main.** The site within 100 m of the Place's position, the nearest first (positions are written to four decimals); of two at one point, the one `modern_name` names. When there is none, the position itself is the main site and stays so: it goes by `modern_name`, or by "The position you set" when it has no modern name or that name is a listed site's, somewhere else. The list's best site for a region is in the middle of its outline (§46), so a region moved to another site and back is there again. A region a Vault still has where the list used to put it is at that site too; moved away and back, it comes back in the middle.
5. **One model.** `sites::place_sites` (`crates/engine/src/sites.rs`) works all this out from the front matter alone, so the Map rework can use it for every Place at once. The page asks for it with its live front matter (`place_sites`, `src/lib/usePlaceSites.ts`).

#### How sure the main site is

1. **In words, from the main site's own score:** Well established (700 and up; Capernaum), Likely (500 to 699; Cana), Uncertain (under 500; Mount Sinai, Emmaus). The page says whose word it is: "Uncertain, says the list of Bible places".
2. **The user overrules it** with **Change how sure**, written as `site_certainty`: `well established`, `likely` or `uncertain`, in English in every language (ADR 0003). **Back to the list** removes the Property, and so does choosing what the list says already.
3. **Nothing is guessed.** A main site the list does not rate (one of the user's own, or a bare position) has no word until the user says one.
4. **Settled** means well established, by the list or the user, with no other site of the list scored 50 or more and none of the user's own.
5. **Not in the Place pickers**, which do not say how sure a site is.

#### On the page

1. **The section** (`src/components/PossibleSites.tsx`) shows when the Place is not settled: the main site first, marked, then the list's by score, then the user's own, marked "Yours". The list's sites scored under 50 are behind **Show more possible sites**, except the main one, which always shows: Emmaus has three sites at first and Mount Sinai five.
2. **A settled Place** has no section, only **Add a possible site**, and **Show more possible sites** when the list has low-scored ones. The user's own word on the main site is still shown there, with its button, or a word that settles the Place could never be taken back.
3. **Use as main site** writes `lat`, `lon` and `modern_name` in one save, so the regions the Place lies in and its Journeys follow. The old main site stays listed; a position that was nowhere else is added to `possible_sites`, under its modern name or as "The position you set" in the app's language. The user's `site_certainty` is removed: it was said of the other site. **Set location** to another site, or to a position that is none, removes it too, and moves the Place even when a comment beside the word keeps it from being removed: it then stays, and a message says so. A move within the same site keeps the word. The position Set location leaves is not added to `possible_sites`.
4. **Add a possible site** opens Set location's lookup, map and coordinates with a name field (`src/components/SiteDialog.tsx`). A lookup fills the name with the place's modern name, never over one the user typed. A new position has four decimals, as Set location's has; an edit that leaves the position alone keeps its digits. A site already there is not added twice. The dialog stays open, with what was typed, when the save fails.
5. **Edit and Remove** are on the user's own sites only. Editing the one that is main moves the Place, and keeps the user's word on it; it has no Remove while it is main.

#### The file

1. **Nothing of the user's is lost.** An entry the app cannot read is kept as written by every edit. Where writing a Property anew would lose a comment or an odd form, nothing is written and a message names the Property.
2. **In Properties.** `possible_sites` and `site_certainty` are left out of the panel while the page shows them; unreadable, they are there as written, with a hint (`sitesInProperties`, `src/lib/placeSites.ts`). An unknown `site_certainty` is ignored.
3. **The engine decides, the page writes.** `edit_place_sites(fm, edit)` answers which Properties an edit changes; the page applies them to its live document in one save, and a failed save shows a message and leaves the page as it was.
4. **One edit at a time.** An edit made while another is being saved waits its turn (`src/lib/inTurn.ts`) and is worked out from what that one left, so both are in the file; one that fails does not take the next with it. When the site to use, edit or remove is gone by then, the one to remove has become the main one, or the word on how sure the main site is was said of another one, it changes nothing and a message says so; only a Remove pressed again on a site already removed says nothing. The second click of a double click on **Use as main site** or **Remove** is ignored on purpose, as another site may be under the pointer by then. The focus follows the last one.

#### The demo Vault

Emmaus is there at Qalunya, with Deir el Azar as a site of the user's own; the Tutorial *Map & Journeys* teaches the section on it.

#### Out of scope

How the Map draws possible sites or an uncertain main site (the Map rework); more than one main site; Dates or Sources on a site, whose arguments go in the Place's own text.

### The verses that name a Place

A Place's page showed what the user wrote about the Place, not where Scripture names it.

#### The verses

1. **Read from the list, never copied.** They are the verses the list of Bible places (§43) gives the Place's `bible_place`, a merged entry's ID included, and are not written to the file.
2. **Not Mentions.** They never enter the index, so Coverage, the Graph, Backlinks and Candidates do not change.
3. **Cited, as Coverage says it.** Each verse says whether a document of the Vault cites it, from the same index rows Coverage counts: a Passage that takes the verse in counts, a whole Chapter too. One query answers for all of a Place's verses, 955 for Jerusalem (`place_verses`, `crates/engine/src/place_verses.rs`).
4. **English translations.** The list indexes ten of them, so another Bible may name the place in slightly different verses; the section says so, in every language.

#### On the page

1. **Named in the Bible** (`src/components/PlaceVerses.tsx`) comes after the Place's Events and People: the total, then the Books in Bible order, each a button with its count that opens and closes it.
2. **A short list starts open, a long one closed:** up to 20 verses in all, every Book is open (Corinth's 11); past that, every Book is closed (Jerusalem's 955). What the user opens or closes is not remembered once they leave the page.
3. **Inside a Book, the verses wrap by Chapter,** the Chapter's number written once, so a Book with many verses stays compact at phone width. A click on a verse opens its page.
4. **A cited verse** has a check mark and is bold, not only coloured; its label says it in words for a screen reader, and one line above the Books says what the mark means when any verse has it. A verse cited while the page is open is marked at once.
5. **No section** for a Place without an ID, with an ID no entry has, or whose entry has no verses (Israel and Judah, added to the list by hand).

#### The Tutorial

*Hubs & Backlinks* teaches the section on Jerusalem's page.

#### Out of scope

The places a Verse names, on the Verse's page; choosing the Place's entry in the list from its page (#394).

## 48. Map rework: the view, the card and Clusters (spec #433, part 1 of #413; part 2 of 6 of the Map rework)

A pin said little: a click left the Map for the Hub, or, in a Period, listed a few People. Now a click on a pin always opens a card about the Place, without leaving the Map; going to a page is a second step. The same rule as the Timeline rework (§42): a click picks. The owner's rule holds throughout: the app shows what the user recorded and looks up what they ask for; it never interprets, concludes or writes for them. Remembering the view and Show on map came with #413's part 2 (items 10 to 12); Clusters with #413's part 3 (spec #435, item 13). Vocabulary: **Map** in [CONTEXT.md](../CONTEXT.md).

### Decided

1. **A click opens the card** (`src/components/MapPinCard.tsx`): on a pin, on a region's name (with a pin or a Border alone) and on a region's Border, with or without a Period. Another Place's click moves it there; a second click on the same pin keeps it. This removes something users had: one click no longer opens the Hub. The owner chose this.
2. **The Hub is a second step.** A double-click on a pin or a region's name (`MarkerSpec.onDouble`, which never reaches the map, so it does not zoom), or **Open Hub** on the card.
3. **What it says** (`pinCard` in `src/lib/mapCard.ts`): the name, the kind, the Place's own Dates as written with their labels, the height, and **Open Hub**; then its parts (`cardContents`, drawn by `src/components/MapCardParts.tsx`), each left out when it has nothing in it: the first lines of its page (the engine's Board excerpt, `boardExcerpts`: the first block of prose, capped); the **Events** there in date order (`start`, else `end`; the undated last), each with its Dates as written; the **People** tied to it by name, each with every way the tie holds (`tieLine`): lived there (their `places`), born or died there with the Date as written, or the Event naming both; how many documents mention it and in which **Books** (`PlaceFact`); the **Journeys** with a Stop there. With a Period set, the Events and People are those the Period keeps (`mapInPeriod`'s `eventsIn` and `charactersAt`), as the Period card did; a Person's tie by an Event shows when that Event's own Dates lie in the Period, whatever the Tags (`eventsInYears`), and a Person with no tie left is named alone; the rest is not a matter of years. A region's card takes in the Places inside its Border, naming the Place each row is at. A part longer than six rows shows five and **Show 2 more**, the focus moving to the first row it reveals; the card scrolls. Every Event, Person and Journey named opens its page, closing the card.
4. **The height** is read from the heights bundled by #412 (§44; `heightPixel` and `readHeight` in `src/lib/heightTiles.ts`, `placeHeight` in `src/lib/maplibre.ts`): the one pixel of the closest-zoom bundled tile at the Place's position. It reads "about 740 m above sea level", or below it, as at Jericho (`heightLine`): to the nearest ten metres, or to the metre under 100 m. "About", since the data is approximate. None for a region (an area, not a point), past the bundle, or where it reads 0, the bundle's flat sea. Never written into any file.
5. **Closing.** ✕ and Escape close it, the focus back on its pin or name (Keyboard focus, CLAUDE.md); a click on empty land closes it. It stays open while the Map is moved or zoomed, beside its pin (`cardPlace`: below it in the Map's top half, above it in the bottom half and clear of the whole stack of its Event marks, else below it when the marks leave no room above, inside the Map, and never taller than the room on the pin's side, so a long card scrolls rather than cover its pin). It closes when its Place is deleted, loses its position or leaves the Map (a filter, the Period), and when a Border starts being drawn. While a Border is drawn no card opens.
6. **On a phone** (the Map narrower than 520 px, as the Timeline's pick): a sheet from the bottom, at most half the screen, not modal; when it would cover its pin, the Map moves the pin into the middle of what the sheet leaves free.
7. **Keyboard.** A pin and a region's name are buttons in the tab order; Enter or Space opens the card with the focus on it, so Tab goes on into it; Escape closes it, back on the pin.
8. **Loading.** The card opens at once with the name; the Dates and the height fill in as they arrive.
9. **An Event's mark** (#438). In a Period, a click on an Event's mark beside a pin opens that Place's card with the Event highlighted (`data-highlighted`, the `highlight` of `MapCardParts`) and scrolled into view in the card alone (`scrollToShow` in `src/lib/mapCard.ts`), its part expanded when the Event is behind **Show more**; another Event's mark at the same Place moves the highlight. A double-click on the mark, or a click on the Event on the card, opens the Event's page. Enter on a mark opens the card with the focus on it, and Escape takes the focus back to the mark. This replaces the click that opened the Event's page (§30.7).
10. **The view it opens on** (spec #434, #439). The Map opens on the view left in the Vault, after another page and after the app is closed: its centre and zoom, kept per Vault on the Device in `localStorage` under the Vault's root (`readMapView` and `keepMapView` in `src/lib/map.ts`), never in the Vault. The first time, it opens on Israel and the Jordan valley, Dan to Eilat and the coast to the far bank of the Jordan (`FIRST_VIEW`). The view is kept whenever it comes to rest and when the Map closes, so the view left last wins; a second Pane starts from it and then moves on its own. It no longer fits every Place on opening. **Show all**, over the Map's top right, fits every Place shown, pins and the Borders of regions drawn without one, with 30% more on every side (`viewOf`). A Pane's Map view (`{ kind: "map", show? }` in `src/lib/panes.ts`) can say what to show when it opens, for Show on map; a saved layout drops it, the kept view being where it went.
11. **When a filter moves the view** (spec #434, #440). A change of the Map's own filters or of the Period leaves the view alone while one Place it keeps is on screen, a drawn route's Stops included; when none is, the Map moves to all of them (`viewAfterFilter` in `src/lib/map.ts`, which takes `viewOf`). When nothing matches, the view stays and the empty message says so. While a handle of the time slider is held the Map stays still; when it is let go the Period it left counts as one change, so the Map moves at most once (`PeriodSlider`'s `onHold`). A Period typed in, or a key on the slider, is a change of its own.
12. **Show on map** (spec #434, #441). From a Place's Hub (its small map), the Map goes to the Place, close enough to see what is around it (a view at least 1° across, at most zoom 8), and opens its card; a region fits its Border, or, with none, a view 4° across around its name (`placeView` in `src/lib/map.ts`). An Event whose Place is on the Map has **Show on map** beside its Place, which goes there. A Journey's **Show on map** turns its route on and fits all of it (`viewOf` of its drawable Stops); *since §56* it follows the Journey, the follow panel open. **Draw Border** and **Edit Border** go to the region the same way, without the card. The page sends `show` in the Map's view; the Map goes there once its Places, Journeys and Borders are in, then drops `show` (`replaceView`), so a re-render or Back and Forward never go there again; where it went is the view kept, as any other. A Place a filter or the Period hides is drawn anyway while its card is open, and the card says so ("Hidden by a filter, shown while this card is open"); the filters do not change, and once the card closes it is hidden again.
13. **Clusters** (spec #435, #442; CONTEXT.md: **Cluster**). Pins that would overlap at the zoom the Map rests at are drawn as one Cluster, named after its most-mentioned Place with the count of the others, "Jerusalem +3" (`map_cluster_name`), and read out with every Place it stands for. As on the Timeline (§16), the nearest marks join: taken most-mentioned first, a pin joins the Cluster whose lead it would overlap (centres closer than a pin's 22 px), else leads its own (`clustersAt` in `src/lib/mapClusters.ts`), drawn at its lead. The grouping depends on the zoom alone, so a pan never regroups; it is laid out again when a zoom comes to rest. Never in a Cluster: the Stops of a Journey being drawn, the Place whose card is open, and a region's name, which hides on collision as before (§27.10); a drawn Border is not a pin. A click, Enter or Space on a Cluster zooms until no two of its pins that can part still overlap, no closer than the closest zoom (15), on the middle of them (`clusterZoom`); Places on one spot never part, so Zion on Jerusalem keeps neither its neighbours from parting nor itself from being listed: once no zoom up to the closest splits a Cluster, or the Map is there already, a click lists its Places instead, most-mentioned first (`src/components/MapClusterList.tsx`: beside the Cluster as the card stands, a sheet on a phone, scrolling when long), and choosing one opens its card, with the focus in it. ✕, Escape and empty land close the list, the focus back on the Cluster. The focus on a pin or a Cluster that a zoom groups or parts moves to the Cluster it joined, or to the Place leading the one that split (`heirOf` in `src/lib/mapMarkers.ts`). A Cluster wears the colours of its Places, split as a pin in two colours is (§27.6): each colour once, the lead's first, up to three, then "+"; a muted Place adds none, and a Cluster of muted Places alone is muted (`clusterPaint`, #443). In a Period, a Cluster holding Events has one mark for them, a diamond with a second behind it as its pin has a second disc, read out with their count (`map_cluster_events_label`); only a Place drawn alone has a mark per Event. A click, Enter or Space on it lists the Events of its Places, its lead's first, each with its Place under it (`clusterEvents`; the same list, `data-list=events`); an Event of two of its Places is there once for each. Choosing one does what that Event's own mark does (item 9): it opens its Place's card with the Event highlighted and the focus in it, which takes that Place out of the Cluster, so its Event marks stand beside its pin again. ✕, Escape and empty land close the list, the focus back on the mark; the focus on an Event's own mark whose Place joins a Cluster moves to the Cluster's mark, and back as it parts (`holds`). The legend counts the kinds of every Place shown, those inside Clusters included.
14. **Doubt on the Map** (spec #417, part 6 of 6 of the Map rework; ADR 0033, §46, §47). Doubt is shown by the outline, never by colour, which answers the reader's question (§27.1). A Place whose main site is Uncertain, by the list's word or the user's, has a pin with a dashed outline (`pinOutline` in `src/lib/map.ts`) in both map types and under every Colour by rule; Likely and Well established look as any other, and a Cluster is never dashed. A Journey through it still goes to its main site, the Stop dashed as its pin. Its card says how sure the site is in its page's words (`pinCard`'s `certainty`, `certaintyWords` in `src/lib/placeSites.ts`), hidden for a settled site unless it is the user's word. **Possible sites show only while the card is open**, so the Map is not filled with places nobody chose: the sites its page lists outside **Show more**, the main one aside (`mapSites`), as small hollow rings with their names on a layer of their own (`src/components/MapSites.tsx`). They are never Places: never in a Cluster, a filter or the legend's kinds; names that collide hide, every mark stays. A click on one names it on the card and offers the Place's page, where the main site is chosen; nothing is written from the Map. Sites off screen do not move the Map; the card says how many. A **rough Border** is drawn with a soft, faded edge instead of a line (`borderStrokes` in `src/lib/border.ts`), as any Border once the user edits it; what lies inside it does not change (decided by the engine from its outline). The legend's *How sure* part explains the dashed pin and the soft edge, each only while one is drawn. A region with a Border but no position of its own, which has no small map on its page, has **Show on map** beside its Border (`hub-border-show`), fitting the Border with its card open (#434's D16). The Map & Journeys Tutorial (`docs/tutorials/map.*.md`) walks all of it.

### Replaces

§19.6's note, §27.11 and §30.7, where a click opened the Hub (each is marked where it stands). Tests and Tutorials that clicked to open the Hub (Cypress `map`, `hubs`, the Map Tutorial and its walk, en and fr) double-click or press **Open Hub**. An Event's mark opened its page on a click; it now opens its Place's card (item 9).

### Out of scope

Following a Journey Stop by Stop (#415; Journeys built in §56). Distances and New Place from an empty spot (#416). Choosing another main site from the Map (it is chosen on the Place's page). Writing a height into any file.

## 49. Linking existing Places and merging duplicates: merging (spec #485, part of #394)

Two pages about one place stayed two: tidying them meant copying the text, repairing the links and deleting a page by hand. ADR 0032. A Place's page now has **Merge with another Place…**, which makes one Place of the two after naming every file that changes, with Undo after. Vocabulary in [CONTEXT.md](../CONTEXT.md): **Merge**, never a sync merge. Giving the ID to Places made before, and listing likely duplicates, are the other parts of #394.

### Decided

1. **Always the user's.** The Command `place.merge` (`src/lib/commands.tsx`) and the button `merge-place` in a Place's Hub header (`src/views/HubView.tsx`) open the dialog (`src/components/MergePlaces.tsx`), only on a Place's page. The app never decides that two pages are the same place (§43, "Never a refusal"). The user picks the other Place (by title or Alias), then which page to keep; the page it was opened from is kept by default.
2. **What the kept page takes.** The other page's text after its own, unchanged, after a blank line; its title and Aliases as Aliases; its Tags (frontmatter `tags`/`tag`, unions compared without case; inline `#tags` come with the text); and each Property the kept page has empty. `id`, `type`, `title` and `created` are never copied. A list grows in the form it has (block list, flow list, scalar becoming a flow list). Appending text the user asked for and previewed keeps "never rewrite the user's text".
3. **Both set it differently.** Each such Property is shown with both values and the user chooses; with no choice the kept page's value stays. `lat` and `lon` are one choice, **Location**, never one page's latitude with the other's longitude. A choice can change the files listed (a Border), so the preview is asked again (`merge_preview` with `choices`).
   Possible sites (§47, ADR 0033): the two pages' own `possible_sites` are combined, an entry the app cannot read included, and the position not chosen is added to them, named by its page's `modern_name`, else its title, unless the page already lists a site there; the dialog says so. `site_certainty` is the user's word on a position, so where the positions differ it is part of the **Location** choice.
4. **Links.** A plain link to the other page's title or an Alias is left as written: it opens the kept page through the new Alias, so its file is not changed. Unless another page has that name too, as its title or an Alias (a Person called Dan): a title is looked up before an Alias, so the link would open that page, and it is rewritten to the kept page's path instead, showing the same words (`Index::opens_elsewhere`). A link by path is rewritten to the kept page, the words shown kept, else the other page's title added as `|words` (`rewrite_path_links`, `crates/engine/src/vault.rs`, shared with renaming). So is a link by the other page's file name when that name is not its title or an Alias (`[[troas 2]]` for a second `Places/troas 2.md` titled Troas, which Obsidian writes): nothing else would open it. Property links (`place`, `places`, `born_place`, `died_place`) follow the same rule, with the title quoted as the value it is written in needs. In a table no words are added, since `|` would end the cell (`place_merge/links.rs`). A Board's card for the removed page (§17.13) points at the kept one, as after a rename: the Board is listed, written after the documents, and put back by Undo unless it changed since. A `.canvas` beside the removed page is the user's own and stays, as it does now for any deletion but a Composition's.
5. **Stops.** A Journey's Stops keep their order, every one of them: only their links by path are rewritten. Two Stops in a row that are now the kept page both stay; a Place may be in a list twice (ADR 0010).
6. **Borders** (ADR 0023). A Border file no region names after the Merge is deleted, whichever page it was on, and listed as "Deleted" in the preview; one taken from a page in another folder is relinked from the kept page. Undo writes it back when its path is still free, else names it.
7. **Named first.** The preview (`Vault::merge_preview`, `crates/engine/src/vault/place_merge.rs`) lists each file, by title and path (duplicates often share a title), with what happens to it: the page kept, the page deleted, each page whose links follow it. It shows that it is gathering them and can be cancelled meanwhile; Cancel writes nothing. Typing over the Place picked lets it go. A long list scrolls with the buttons in view; at phone width the dialog fills the screen. Unsaved typing is flushed first, and `merge_places` plans again from disk.
8. **All or nothing.** What cannot be carried over without losing the user's text (a list with a comment that would have to be written again, an entry that is not a name, frontmatter that is not YAML, a link that would break its Property) refuses the Merge before anything is written, naming the page and the Property. The files are written in order; after any failure every file is tried and put back, the one that failed included when it reached the disk. "Nothing was merged" is said only when all are back; else the dialog names those that are not (`MergeOutcome::Partly`) and can only be closed. If the other page itself cannot come back, the kept page stays as merged, since its text is nowhere else.
9. **Undo** is the action of the message that follows, as long as it shows, as for **Link all** (ADR 0011). The UI holds the `MergeUndo` (each file's text before and after) and sends it back; nothing is kept in the engine. Undo brings back the deleted page with its own id and each changed file still equal to what the Merge wrote; a file changed since is left alone, one that cannot be written is passed over, and the message names both. If the deleted page cannot come back, nothing else is undone, for the same reason as above.
10. **Sync: merged away, not deleted.** The removal is a tombstone (`deleted = true`) that also records `merged`, the sha256 of the page's text at the Merge (`Sync::record_merged`, `Vault::delete_merged`). A page counts as deleted while its synced text still has that digest (`is_deleted`, `crates/engine/src/sync.rs`). So a Merge reaches other Devices as one page; when another Device edited the removed page meanwhile, the merged text differs, every Device computes "not deleted" from the same state, and the page comes back at its path with the edit, in either order of arrival. The kept page is not changed. An ordinary deletion clears the mark and leaves its own, `plain`, which wins over a `merged` it meets: made at the same time as a Merge, or over an edit made meanwhile, it still wins. One made by an older version has no `plain`, so there a late edit can still bring the page back. Older versions read only `deleted`, so they treat a Merge as a deletion; no wire change.
11. **Places only.** Other Subjects could follow the same rules later. Two pages at once, never more.

### Tests

Engine: `place_merge.rs` and `place_merge/followers.rs` (links, names another page shares, Boards, Stops, Tags, conflicting values, Borders, Undo, Undo after a file changed, a failed merge), `crates/engine/tests/sync_two_devices.rs` (a Merge while another Device edits the removed page, both orders; a plain deletion that still wins, one made at the same time as the Merge included). Component: `cypress/component/mergePlaces.cy.ts`, and a phone-width case in `locales.ts`. E2e: one Merge with Undo in `places.cy.ts`; the Map & Journeys Tutorial (`docs/tutorials/map.*.md`) walks it.

### Not here

The "likely duplicate" listing ADR 0032 names for a page that comes back is §52: that page shares the kept page's names and ID, so it is listed there with no record of its own.

## 50. Linking existing Places and merging duplicates: linking (spec #484, part of #394)

Places made before the list of Bible places and its IDs were tied together (§43 "The ID", ADR 0029), or made by typing a title alone, have no `bible_place`, so they get none of what the list knows: the position, the kind, the modern name, the other language's name, the Possible sites (§47). One action links them, after the user has seen every match. Merging duplicates is §49; finding them is §52.

### Linking existing Places

#### What is offered

1. **A Command, *Link my Places to the Bible places list*** (`map.link_places`, in the Command list's create group). It opens a review of every Place without an ID whose title or Aliases, in English or French, the list knows, sorted by title. Nothing is written before the user confirms.
2. **On a Place's page without an ID** (absent, null or empty `bible_place`, as the engine reads it) whose name the list has a match for (the review for that Place finds it), a section *Bible places list* says it has none and offers **Link to the Bible places list**: the same review, for that Place alone (`src/components/PlaceLinkSection.tsx`).
3. **Never by itself, mentioned once.** Nothing opens the review unasked. The first Place page without an ID that a Vault shows on a Device mentions the Command, with a button that opens it and **Got it**; it is marked seen as it shows (local storage, `synesis.place-links-mentioned:<vault>`), so it never comes back in that Vault on that Device.

#### Which Bible place, and what is ticked

1. **The rule recognition follows** (§43): the Bible places of the Place's name, each with its verses, the most-mentioned first (`gazetteer::link_choices`).
2. **Ticked** only when the Place has a position and one Bible place of its name is the same place by position, within `SAME_PLACE_KM` (50 km) of where the source puts it or of its outline's middle. A region, which recognition takes as the same by its name alone when no other place has it, is ticked only by the same rule. A name the list gives several places with no single one nearby, a Place with no position, or one far from its only namesake, ticks nothing: the choices are shown, and the user picks one or none. Picking a choice ticks the Place; unticking leaves it as it is.
3. **The review's states.** While it searches it says so and can still be cancelled; with nothing to link it says so and offers no confirm; hundreds of matches scroll, the count ("3 Places found, 1 ticked") and the buttons staying in view; at phone width it fills the screen and wraps.

#### What confirming writes

1. **Only what is missing.** Each confirmed Place gets `bible_place`, and only where absent, null or empty: `lat` and `lon` (both, and only when both are missing), `modern_name`, `kind`, and in `aliases` each of the place's plain English and French names that is not already its title or an Alias (case aside; accents count). Titles, the text and every value already written never change (ADR 0003). An `aliases` list in a form the app cannot append to without rewriting it (a single name, a list over several lines; the shapes Merge would write again, `document::append_to_list`) is left alone; the rest is still written, and the result names that Place as linked without its Aliases (`no_alias`).
2. **Re-read at the write.** Each file is read again as it is written (`Vault::link_places`, `crates/engine/src/place_links.rs`): one that is no longer a Place, now has a `bible_place`, names an ID the list does not have, or cannot be written is skipped. What was written for the others is kept.
3. **The result** says how many Places were linked and how many were skipped ("None skipped." when none), naming the skipped ones and any Place linked without its Aliases, and offers **Undo**, as **Link all** does (ADR 0011). Undo lasts as long as its message; the review before is the main safeguard.
4. **Undo** writes each file back only when it is still exactly what the link wrote; a file changed since is kept, and the message names it (`Vault::undo_link_places`).

#### Where it lives

Engine: `Query::PlaceLinks { ids }` for the review (every Place, or only `ids`), the commands `link_places { picks }` and `undo_link_places { linked }` in the Tauri shell, the dev bridge and the web test build. UI: `src/components/LinkPlacesDialog.tsx`, the pick state in `src/lib/linkPlaces.ts`, the dialog `{ kind: "link-places", ids? }` in the store.

#### Tutorial and tests

The Tutorial *Tidying Places* (`tidy-places`, en and fr) is listed on the Map and on a Place's page after *Map & Journeys*; it makes Shiloh and Hebron without an ID in the demo Vault, links Shiloh from its page, reviews Hebron with the Command, links it and undoes it. *Map & Journeys* points to the Command where it says how a Place without an ID is known. Engine: matching and its doubts, only-missing writes, Undo, and Undo after a file changed (`place_links.rs`). Unit: the pick state and the once-per-Vault mention (`linkPlaces.test.ts`). Cypress: the review, its states and focus, the Place page and the mention (`cypress/component/link-places.cy.ts`), both at phone width in French (`locales.ts`), the review with Undo start to end (`cypress/e2e/places.cy.ts`), and the walk (`cypress/e2e/tutorials/tidy-places.cy.ts`).

#### Out of scope

Merging Places (§49), finding duplicates (§52), and linking without the user asking.

## 51. Bible places named in the text (specs #514 and #515, #395)

**Linkable names** listed only names the Vault already has: in "Paul quitta Troas pour Philippes", with only Troas in the Vault, Philippes went unnoticed, and adding it meant leaving the text, finding the place and coming back to link it. Below the user's own names, the side panel now lists the Bible places the document names that the Vault does not hold, and one click makes the Place and links the word, and ✕ hides a name the user never wants offered (spec #515). Vocabulary in [CONTEXT.md](../CONTEXT.md): **Linkable**, which such a place is not, since there is no page to link yet.

### The group

1. **Bible places** (`NamedPlaces`, `src/components/RightPanel.tsx`) comes right after **Linkable names**, wherever that shows while writing: in Notes, Clippings and Compositions, not in Reading mode, not on a locked document. With nothing to suggest and nothing hidden it is not shown; when every suggestion is hidden, it shows only its header and the **Hidden names** line (below). Nothing is marked in the text itself.
2. **One row per name as written**, in the order first written, each with a verse that names the place (a cited one when there is one); "Philippi" and "Philippes" are two rows. The group starts open with the first five, then **Show more**; its title gives the total. Clicking a name selects where it is written, as in **Linkable names**. Rows wrap at phone width.
3. **The names looked for** are each place's English title without its number, its French title and its other Bible spellings from the list of Bible places (§40), in both languages whatever the app's language. A name only counts written with a capital.
4. **The text that counts is a Linkable's** (ADR 0011): a whole word, a French elision before it allowed ("d'Éphèse"), never inside a Passage, a link or a heading.
5. **Not what the Vault holds.** A name that is the title or an Alias of any page is not listed, and neither is a place a Vault Place already is (by `bible_place` or recognition, §43), under any of its names.
6. **One query while writing** (`named_places`, `api::named_places` over `gazetteer::named_in`), on the Passages the editor's text already has, at most 50 rows; `perfbench.rs` times it on long Notes, so typing stays as smooth as before.

### The doubtful names

1. **Decided when the list is built, not while writing.** `scripts/gazetteer.mjs` writes `crates/engine/data/gazetteer-doubtful.tsv`, one line per spelling with why: an ordinary word in English or French (a lowercase entry of the en_US or fr Hunspell dictionary), the name of a person in the Bible (ACAI's people), or 3 letters or fewer. The mark belongs to the spelling: "Dan" is doubtful for every place called Dan. "On", "Pont", "Midi", "Dan", "Juda" and "Abel" are among them.
2. **Listed only with their verse.** A doubtful name is listed only for the places one of whose verses the document cites, or whose Chapter it cites, among the Passages already detected. "On" shows in a Note citing Genesis 41:45, or Genesis 41, and not in one that cites nothing or Genesis 40.

### The click

1. **One click makes the Place** as picking it from the New Place list does (`pickedPlace`, §43): its title in the app's language, the other language's name an Alias, its position, modern name, kind and `bible_place`. It then links the first capitalised occurrence where it stands, `[[Philippi|Philippes]]` with the app in English, `[[Philippes]]` in French: the sentence reads the same, and one undo in the editor takes the link out (the Place stays). In a Clipping the link goes around the word and the quoted words stay as they are, as with **Linkable names**.
2. **A shared name asks which one.** The link icon of a name several Bible places share opens "More than one Bible place has this name. Pick one:", each place with its note and first verse, the places in the cited verses first. Nothing is made until one is picked.
3. **Then the row leaves the list,** once the new Place is indexed. The focus goes to the row that takes its place, else the one before, else, when the group empties, the **Linkable names** header.
4. **A failing create** shows an error toast; the text is unchanged and the focus stays on the row's button.

### Hiding a name (spec #515)

1. **✕ hides a name for the whole Vault,** on every Device: it goes from this and every other document, wherever it is written, until shown again. The toast that follows offers **Undo**. The names are kept in `.bible-study/hidden-places.json` (`hidden_places.rs`, `{"names": [...]}`), compared folded (`unlinked::fold`), a settings file Pairing syncs (§15, ADR 0016); the documents never change.
2. **Counted, not offered.** `named_places` answers `{places, hidden}`: `hidden` holds the names this text would offer that are hidden, in the order first written, after the held and Vault-place filters, so a name the Vault holds is never counted.
3. **"Hidden names (n)"** at the bottom of the group opens or closes the document's hidden names, each with **Show again**, which offers the name again for the whole Vault. The line goes with the last name.
4. **The focus.** After ✕ it goes to the next row's ✕, else the last one, else the group's header (the group stays for its **Hidden names** line). After **Undo** or **Show again** it goes to the restored row's ✕, opening **Show more** when the row is beyond the first five.
5. **Failing.** A failing ✕ shows an error toast and keeps the row; a failing **Undo** or **Show again** shows an error toast and the name stays hidden, in the list.

### The Tutorial

*Linkables & Unlinked mentions* teaches it on Tarsus in "The brothers at Antioch": it hides Tarsus with ✕, brings it back with **Show again**, then makes its Place.

### Out of scope

Hiding the user's own Linkable names, any mark in the text, suggesting places across the whole Vault at once, suggesting people or other Subjects the Vault does not hold, and making a Place without a click.

## 52. Linking existing Places and merging duplicates: finding duplicates (spec #486, part of #394)

Two pages about one place could sit in the Vault unnoticed: nothing pointed them out, so the user never thought to merge them (§49). The sidebar's list of shared titles, **Ambiguous titles**, now also lists the Places that look like the same one, in pairs, each with **Merge** and **Not the same**. The app still never decides that two pages are one place: it only lists them (§43, "Never a refusal").

### Decided

1. **What makes a pair** (`Vault::place_duplicates`, `crates/engine/src/place_duplicates.rs`). Two Places are listed when they have the same `bible_place` ID (one the list does not know counts as itself), or when the one Bible place their names and position fit is the same (`gazetteer::same_entry`, the `Tie::Same` that ticks a Place in the linking review, §50: within `SAME_PLACE_KM`, a region by its name alone). A name several Bible places share with no single one nearby, or a name with no position, makes no pair: the spec asks for names and position. Three Places of one place are three pairs, so each can be told apart on its own. Pairs come in order of title, then path.
2. **Merge** opens the Merge dialog (§49) for that pair: the pair's first page is kept by default and the other is picked already; the user can switch. Cancel brings the focus back to that pair's Merge; after a Merge the list is read again and the focus goes to the next pair's Merge, else the group's toggle. On a phone, keeping the other page opens it and closes the sidebar's sheet, so the focus goes to that page's Merge button instead. While the group is open, the list is read again whenever the Vault's pages change: an Undo of a Merge, a page merged or deleted from its Hub, a new duplicate.
3. **Not the same** hides the pair on every Device: the pair of document IDs, sorted, goes in `.bible-study/not-same-places.json`, a config file (ADR 0016) that Pairing carries whole, the newest write winning. Nothing is written in the pages. So a pair marked on two Devices before they synced can lose one mark, the older file giving way to the newer whole, and that pair comes back: the user marks it again (the Tutorial says so). The focus goes to the next pair's Not the same, else the group's toggle.
4. **A page brought back** after a Merge, because another Device had edited it meanwhile (§49 item 10), has the kept page's names and ID, so it is listed as a pair with it, with no record of its own.
5. **States.** With no pair, a line says **No duplicates** (it replaces the "—" of the shared titles). Many pairs scroll within the group; at phone width a pair's pages and buttons wrap.

### Where it lives

Engine: `place_duplicates.rs` (`place_duplicates`, `mark_not_same`, `not_same`), the commands `place_duplicates` and `mark_not_same_places { a, b }` in the Tauri shell (which tells paired Devices), the dev bridge and the web test build. UI: `AmbiguousTitles()` in `src/components/AppSidebar.tsx`, strings `t.duplicates`; the dialog `{ kind: "merge-places", id, other?, returnFocus? }` in the store, `MergePlaces`'s `otherId`.

### Tutorial and tests

The Tutorial *Tidying Places* (`tidy-places`, en and fr) makes a second Corinth from the list, opens its pair's Merge and cancels it, then marks it Not the same; its walk is `cypress/e2e/tutorials/tidy-places.cy.ts`. Engine: same ID, names and position, a pair marked Not the same left out and its file synced as config (`place_duplicates.rs`); a page brought back after a Merge listed as a pair (`crates/engine/tests/sync_two_devices.rs`). Component: the group, Merge, Not the same, focus and scrolling (`cypress/component/place-duplicates.cy.ts`), and French and English at phone width (`locales.ts`).

### Not here

Pairs of anything but Places, and merging or linking without the user asking.

## 53. Timeline rework: search, filters and the Period (spec #385, part 4 of the Timeline rework)

Narrowing the Timeline was spread over a search box, a Filter button showing only a number and the Period row. Search hid everyone else, those who lived at the same time included, and a phone had no search box. Setting a Period could leave an empty screen.

### Decided

1. **Search goes somewhere and hides nothing.** It lists the matching Subjects (Topical) and Events among the documents already loaded, by title, with the title filter's own rule (`fold`), so the list and "Show only matches" always agree. Each shows its kind and its Dates as written. Choosing one picks it (§42) and moves to its years (`timelineGoTo`), one step **Back** undoes. The filters do not change. The list shows the first fifty matches and says how many more there are.
2. **A match left out of the Timeline is still listed**, saying it is filtered off or hidden; choosing it shows it, since a pick comes from the unfiltered Lanes. One with nothing the Timeline can draw says so and opens its Hub.
3. **"Show only matches for '…'"**, last in the list, is the old search: it sets the title filter (`Filters.search`), one-Person Events included (§38), and shows as an active filter.
4. **One row of filters** under the header: the search, then Period, Places, Kinds, Dates and Tags, each opening its choices, and Display, with "Only what's on screen" and Event lines, which are not filters: never counted, never cleared. It replaces the Filter button and, on the Timeline, the Period row; the Map keeps its Period row. *Superseded (§54, spec #533):* the Map has the same row, built from the same pieces (`src/components/FilterRow.tsx`).
5. **Each active filter is written out with its own ✕**: "1100–1000 BCE", "Bethlehem", "prophet", "Places hidden". Hidden Subjects are one entry that opens their list. **Clear filters** clears them all, the Period, Places and Tags included. The buttons keep their plain names. An entry removed gives the focus to the next one, else to its button (Kinds for the hidden Subjects, the search for the title filter). A filter with nothing to choose from keeps its button and says so inside.
6. **On a phone** (narrower than 520 pixels, as the pick's sheet) the row is a search button, a Filter button opening a sheet with every filter, and, beside them, a line of active filters that scrolls sideways. The search opens over the row; Clear filters is in the sheet.
7. **Setting a Period moves the view to it**, with a small margin, once the year is entered and not at every key; an open end goes to the end of the Overview strip, and the view stops at the drawing limits. **Back** returns to the view before: all the years entered in one visit to the fields are one step. A Period set on the Map moves the Timeline the same way the next time it opens, once, unless "Open in Timeline" asks for somewhere else; a Timeline open beside the Map stays where it is. Moving and zooming never change the Period, and clearing it leaves the view where it is.
8. **The Overview strip greys out** the years outside the Period.
9. **Use the years on screen** sets the Period to the years shown, without moving the view; the Map shows the same Period.
10. **Unchanged:** the filter rules, what is saved per Device and what lasts for the session (§16.5), and the undated count.

### Out of scope

New kinds of filter, saved filters, the Map's own filters, and searching the text of documents (the command palette does that).

## 54. Map rework: search and filters (spec #533, part 1 of #414; part 3 of 6 of the Map rework)

Narrowing the Map was spread over a Filter button showing only a number, a Period row, a Places picker and a slider. There were two Tag filters, the one shared with the Timeline and the Map's own, which could disagree without a word. This part gives the Map the Timeline's row of filters (§53). Search going to a Place, and "Show only matches", are part 2 of #414 (§55).

### Decided

1. **One row of filters** under the header (`src/components/MapFilterRow.tsx`), built from the Timeline's pieces (`src/components/FilterRow.tsx`, `src/components/PeriodFilter.tsx`): Period, Places, Tags, Books, each opening its choices, and **Only Places something mentions**, turned on and off. Until the Journey panel (#415), **Journeys** is a button on the row too; drawing a Journey hides nothing, so it is no entry. It replaces the Filter button, its badge and the Period row. *Superseded (§56, spec #544):* Journeys left the row for their own **Journeys** button in the Map's header.
2. **Each active filter is written out with its own ✕** (`mapActiveFilters` in `src/lib/mapActive.ts`): "1100–1000 BCE", "Jerusalem", "prayer", "Exodus", "Only Places something mentions", and "Only matches for '…'" while the header's search narrows the Map by title, as today (*superseded, §55:* set by the search's "Show only matches"). **Clear filters** clears them all, the Period, Places and Tags included; Journeys and Colour by stay. An entry removed gives the focus to the next one, else to its button (the search box for the title). Nothing matching keeps today's message, with Clear filters.
3. **One Tag filter**, the Period's, shared with the Timeline (§30.5): it keeps a Place that carries the Tag, or where something carrying it is tied, within the Period if one is set; without one, at any time. The Map's own Tag filter is gone. This removes something users had; the shared one also counts what is tied to a Place. The owner chose it (#414). The Tags offered are those a Place carries or a document tied to one does (`mapTagChoices` in `src/lib/mapPeriod.ts`).
4. **The time slider** shows on a line of its own under the row once Period is opened, and works as before (§30.7); its ✕ closes it while the Period stays, the focus back on Period.
5. **Map type, Colour by and the legend** sit together in one small panel, **Display**, over the Map's bottom-left corner (`src/components/MapPanel.tsx`). It is open at first on a computer and closed on a phone, and whether it is open is remembered per Device. ✕ or Escape closes it, the focus back on its button.
6. **On a phone** (the Map narrower than 520 pixels, as its card's sheet, §48.6) the row is a **Filter** button opening a sheet from the bottom with every filter, and beside it a line of active filters that scrolls sideways, as on the Timeline (§53.6). Clear filters is in the sheet. Opening the sheet opens Period, so the slider shows under the row once it closes; closed, the sheet gives the focus back to Filter, which also takes it from the last entry removed and from the slider's ✕. The header's search is for wider screens, as before (*superseded, §55:* the row starts with a search button).
7. **Unchanged:** the filter rules (AND across filters, OR within one; a Journey being drawn shows all its Stops), and what is saved: Books, Only Places something mentions and Colour by are remembered per Device; the rest lasts until the app closes.
8. **A Dashboard's Map card draws the Map from its own filters** (§59, items 32 to 39; spec #627): the same `MapView`, handed the card's filters and what they match (its `card` mode, `dashboardMapMatch`: Places, Journeys, regions with no pin and Event marks) instead of reading the shared ones, with a People filter the main Map lacks. What a card chooses never changes the main Map, the Timeline or another card, nor the reverse; it takes the main Map's map type and pin colours.

### Replaces

§19.5's Tag axis, §27.5's Colour by in the popover, §27.14's legend card, §30.6 and §30.7's Period row on the Map, and §53.4's note that the Map keeps it (each is marked where it stands). Tests and the Map Tutorial (en, fr) and its walk use the row, the one Tag filter and the panel.

### Out of scope

Search going to a Place and "Show only matches" (part 2 of #414). New kinds of filter, saved filters. The panel for following a Journey (#415).

## 55. Map rework: search goes to a Place (spec #534, part 2 of #414; part 3 of 6 of the Map rework)

The Map's search hid every Place but the matches, and a phone had no search at all. Searching for a Place should take you to it. This part gives the Map the Timeline's search (§53.1–3), one component for both views (`src/components/SearchList.tsx`).

### Decided

1. **Search goes to a Place and hides nothing** (`src/components/MapSearch.tsx`). It lists the Places whose title or an Alias holds the text, accent- and case-folded (`searchPlaces` in `src/lib/mapSearch.ts`): a name starting with it first, then a word starting with it, then anywhere. Each shows its kind, and the Alias it was found by. Choosing one moves the Map to it (at least as close as a region's towns) and opens its card, the focus in it. The filters do not change. Long names are cut, the full one in the tooltip; the list shows the first fifty matches and says how many more there are. A search with no match says so.
2. **A match the filters leave out is still listed**, saying it is filtered off; choosing it shows it while its card is open. One with no position and no Border says so and opens its Hub.
3. **"Show only matches for '…'"**, last in the list, is the old search: it sets the title filter (`MapFilters.search`, by title only, not by Alias) and shows as an active filter in the row, "Only matches for '…'", with its own ✕; Clear filters clears it too. Its ✕ gives the focus to the search box, or on a phone to the search button.
4. **By keyboard:** ↑ ↓ move through the list, "Show only matches" included; Enter chooses (the first match when none is pointed at); Escape closes the list, then empties the box.
5. **Where the box is:** in the Map's header on a computer. On a phone (the Map narrower than 520 pixels, §54.6) the row starts with a **search button**, as on the Timeline (§53.6), which opens the box over the row, the focus in it; ✕, or Escape on an empty box, closes it, the focus back on the button. Choosing a Place or "Show only matches" closes it too.

### Replaces

§19.5's title search narrowing as you type, and §54.2 and §54.6's notes on the header's search (each is marked where it stands). Tests and the Map Tutorial (en, fr) and its walk use the search this way.

### Out of scope

Finding Bible places the Vault does not hold: search is over the user's own Places. The panel for following a Journey (#415).

## 56. Following a Journey or a Person on the Map (spec #544, part 1 of #415; part 4 of 6 of the Map rework)

Journeys were hidden in the Map's filters, and drawing one only put numbers on pins: nothing said when it was, what happened at each Stop, or let you go along it. The first part (spec #544) does Journeys; the second (spec #545) brings People to the same panel. Vocabulary: **Journey**, **Stop**, **Map** in [CONTEXT.md](../CONTEXT.md). The owner's rule holds (§48): the app shows what the user recorded and looks up what they ask for; it draws no route the user did not write.

### Decided

1. **A Journeys button** over the Map (`src/components/MapJourneys.tsx`) lists the Journeys in the Period with their Dates as written (`journeyDates` in `src/lib/map.ts`) and the colour of their route (`routeColor`, one per Journey by its place among all Journeys). Each row switches its route on or off, several at once, as the chips did (§19.3); the button counts those on. The Journey followed counts as on, its switch held on until the panel closes, since its route stays drawn. With no Journey in the Vault the list says so and offers **New Journey**; when the Period hides them all it says that instead. The Journey chips left the Map's row of filters (§54.1).
2. **Follow** beside a row opens the follow panel (`src/components/MapFollowPanel.tsx`) and switches the Journey on: its title, Dates and Stops in order, numbered, the whole route fitted, Stop 1 marked current with the focus in the panel. Following another Journey replaces it; Follow on the one followed starts again from Stop 1.
3. **One panel, fed a list of steps** (`FollowStep`, `journeySteps` in `src/lib/mapFollow.ts`): it knows nothing of Journeys, so a Person's story (#415's second part), and later a Story (#386), can use it as is.
4. **Previous and Next** move the Map to the Stop before or after, keeping the zoom, and mark it on the Map (its pin ringed) and in the list. A click on a Stop goes to it. The first Stop has no Previous and the last no Next; the focus on the one that goes moves to the other. While the panel has the focus the arrow keys, Home and End do the same, and from a Stop's row the focus goes along the rows. Escape and **Stop following** close it, the focus back on the Journeys button. The current Stop stays in view as a long list scrolls; long titles wrap. A hidden status line (`role=status`) says the current Stop to a screen reader ("Stop 3 of 6: Corinth").
5. **Each Stop shows** its number, its Place, the straight-line (great circle) distance from the Stop before, rounded to whole kilometres or miles, and the climb or descent in metres between the two, read from the bundled heights as the card's height is (§48.4; "Level" when it rounds to nothing, none when a height is unknown). Kilometres or miles is a setting of the Device (Settings → Map → Distances, `distance_unit`), kept with the other settings; heights stay in metres. No walking days or road distances: they would be a guess.
6. **The Events at a Stop**: those at that Place that fall in the Journey's Dates (whole years) or name one of its People, those naming them first (`stepEvents`). The titles only; the row is the button that goes to the Stop.
7. **A Stop with no position** (Troas in the demo Vault) stays in the list with its number and says why it cannot be drawn ("Not drawn: …", by its status, §19.8). Going to it moves nothing and marks no pin. The distance after it is counted from the last Stop that has a position, and says so ("1,193 km from Antioch, the last Stop drawn").
8. **A Place visited twice is two Stops**, each with its own number and turn (Antioch, 1 and 6).
9. **The Places followed are shown whatever the filters say**, the Period included: following shows the whole story, so no Stop or Event outside the Period is skipped. Closing the panel puts the view and the Map's filters back as they were before following, a Journey switched on before staying on. *Revised in review:* the Period stays as it is: following never changes it, and the Timeline shares it, so a Period set there meanwhile is kept.
10. **Show on map** on a Journey's page follows it (§19.4); **Edit Stops** in the panel opens that page. Stops are not edited on the Map.
11. **Where it stands.** On a Map wider than 520 px the panel stands over the Map's top right, under Show all, and the route is fitted clear of it. Narrower (a phone, a narrow Pane), it is a sheet from the bottom, the whole width, at most half the Map, not modal. *Revised in review:* its body (title, Dates, Stops, **Edit Stops**) scrolls as one under a bar that stays on top with Previous, Next and **Stop following**, so a short screen still shows a whole Stop (320 × 568 included) and Previous and Next are always in reach; the same on the wide panel. The route is fitted into the half above it, and each Stop gone to is put in the middle of what the sheet leaves free, so the current Place is always seen above it. The Display panel (map type, Colour by and the legend, §54.5), which it covers, leaves the tab order while it is open.
12. **What is followed lasts until the app closes** (the store's `mapFollow`), as the Journeys switched on do: leaving the Map and coming back keeps the panel.

### People (spec #545, part 2 of #415)

13. **Show on map** on a Person's page (`character-show-on-map`, in the Places section beside **Add Place**, `src/components/HubTiesSection.tsx`) opens the same panel on what is recorded about them, in date order (`characterSteps` in `src/lib/mapFollow.ts`): where they were born, their Events that have a Place, where they died. A birth or a death with a guessed or approximate Date takes its place in the order as on the Timeline. Two ties at one Place in a row are one step, each tie a line of it ("Death of Jesus · 14 Nisan 33 CE", "Died here · 14 Nisan 33 CE"). The panel's Dates are the Person's born and died as written (`characterDates`); the status line says "Place 2 of 4: Egypt".
14. **Events with no Date come last**, marked **Undated**. The Places tied to them for life (their `places`, §30) are listed apart under **All their life**, after the rest, and stepped through too.
15. **No line is drawn** between a Person's Places and no distance is given: a line would claim a route nobody wrote (the owner's choice). A Person with nothing to show (no birth or death Place, no Event with a Place, no life-long Place) has no button.
16. **As for a Journey:** the Places followed are shown whatever the filters say, the Period included (with a Period set, following still shows the whole story); closing the panel puts the view and the filters back as they were, the focus on the Map; on a phone the sheet keeps the current Place in view above it. **Open their page** in the panel is the way back. In the demo Vault Jesus is followed from Bethlehem to Egypt, Jerusalem and the undated Emmaus.

### Tests and Tutorial

Vitest: the steps of a Journey in order, a missing Stop, distance and climb, which Events belong to a Stop (`src/lib/__tests__/mapFollow.test.ts`). Component: `cypress/component/map-journeys.cy.ts` (the Journeys list, following, the phone sheet at 390 and 320 px), `cypress/component/map-follow.cy.ts` (what each Stop shows) and the locale cases at 390 and 320 px. Cypress `map` follows Paul's second missionary journey to the end and back, past Troas. The Map Tutorial (en, fr) and its walk follow a Journey. For People (spec #545): Vitest `characterSteps` (in order, the undated last, the life-long apart) and `characterDates`; component `cypress/component/map-follow.cy.ts` "Map: following a Character" and the locale cases at 390 and 320 px; Cypress `hubs` follows Jesus from his page; the Hubs Tutorial (en, fr) and its walk use Show on map.

### Out of scope

Editing Stops, or anything else, on the Map. A line between a Person's Places. Walking days or road distances. Drawing a route the user did not write. Stories (#386) on the Map; the panel can hold one later.

## 57. The Places of a page, distances and New Place on the Map (specs #561 and #562, the two parts of #416; part 5 of 6 of the Map rework)

Reading a Chapter or writing a Note, you could not go to the Map and see just the Places it is about. The Map could not say how far one Place is from another, and adding a Place seen on the Map meant finding its position elsewhere. Vocabulary: **Place**, **Map** in [CONTEXT.md](../CONTEXT.md). The owner's rule holds (§48): the app shows what the user recorded and looks up what they ask for; nothing is written to the Vault but the Place the user creates.

### The Places of a page

1. **Where it is.** A Note, a Clipping and a Composition have **Show Places on map**: a pin button in the header beside the local graph on a computer, an entry of the page's menu on a phone (`doc-places-map`). A Chapter's and a Book's page have it in the Hub's header at every width (`hub-places-map`). Each is also the Command `doc.places_on_map`, one id for every page, so the Tutorials name one action. A Verse's page and the other Hubs do not have it.
2. **Which Places.** A Note, a Clipping or a Composition: the Places it links to in its text, by title, Alias or path, in page order (`placesOfDocument` in `src/lib/placesOf.ts`). A Place only on a Board does not count, as for mentions (§17.6). A Chapter or a Book: the Places linked to by the documents that cite it, as the Book filter works (`Query::PlacesCiting`, `Index::places_citing`). A Chapter counts the documents citing something in it, a range over two Chapters counting for both, and not those citing the whole Book (`Acts 1-28`), unless the Book has a single Chapter.
3. **What the Map does.** It opens on those Places: one is shown with its surroundings, not at the closest zoom; several are fitted together, a region by its Border (`placesOfView`). Every other Place, Cluster and Border is dimmed, not hidden, because what lies around is part of understanding a passage; the page's own Places are never gathered into a Cluster. The filters stay set, and a Place of the page they would hide is shown anyway.
4. **The strip.** A row between the filters and the Map says "Places of Acts 16" (or the page's title, a Clipping's Citation), with ✕ (`src/components/MapPlacesOf.tsx`). Places of the page with neither a position nor a Border are counted there, "2 with no position", and a click lists them, each opening its Hub. On a phone the row wraps.
5. **Coming and going.** The Places of a page are part of the view (`{ kind: "map", places }` in `src/lib/panes.ts`): Back and Forward return to it, and a saved layout drops it. ✕ shows every Place again and puts back the view from before. Going elsewhere keeps that view too, so the Map opens next where you had left it.
6. **None.** A page that links to no Place keeps its button off and says so, "This page links to no Place", and a Chapter or Book with nothing citing it that links to a Place says "Nothing citing this links to a Place"; the Command shows the same message.
7. **Tutorials.** The `map` Tutorial and the one on Passages (en, fr) name the action as `[Show Places on map](command:doc.places_on_map)`, and their walks go from a Note and from a Chapter to the Map and back.

### Distances and New Place: decided

1. **Measure from here** is a button on a point Place's card (`src/components/MapPinCard.tsx`); a region's card has none, since a region is an area. It closes the card and opens the measure box (`src/components/MapMeasure.tsx`, `src/views/useMapMeasure.ts`) with the focus in it and a line of help: "Choose another Place or any point on the Map to measure from Jerusalem." It is not a Command: it starts from a card only.
2. **The second point** is another pin (a click, a tap, or Enter on a focused pin), a region's name, an Event mark, a Place chosen in the Map's search or any point of the Map, a Border's inside included. A dashed straight line joins the two, with a dot at its end; the box says between what ("Jerusalem to Rome", or "to the point chosen"), the distance and the difference in height. Another click moves the end; the start stays the Place it was opened from, whose own pin is ignored.
3. **Straight lines only**, a great circle (`measureBetween` in `src/lib/mapMeasure.ts`, with `distanceKm` and `inUnit` from `mapFollow.ts`): "2,306 km in a straight line". No walking days or road distances: they depend on the road and would be a guess (the owner's choice). Kilometres, or miles when Settings → Map → Distances says so (`distance_unit`, §56.5); to a tenth under 10, else whole. The height difference is in metres ("750 m lower", "At the same height"), read from the bundled heights as the card's height is (§48.4), and only when both heights are known.
4. **It ends** with Escape in the Map, or the box's ✕ ("Stop measuring"); the focus goes back to the Map. From inside a Cluster's list, the follow panel or the Display panel, Escape closes that first. Starting a Border drawing ends it too.
5. **Where it stands.** On a Map wider than 520 px the box sits at the top left, beside the zoom buttons. Narrower, it is a sheet on the bottom edge; while a Cluster's list or the follow panel is open there, it stands just above that sheet, following its height, so neither covers the other. The Display panel is hidden meanwhile.
6. **New Place here.** A right-click on empty land, or a press held still for about half a second on a touch screen (the Timeline's hold), opens a small menu at that point with one item, **New Place here**, which has the focus (`src/components/MapNewPlaceHere.tsx`, `src/lib/mapNewPlace.ts`). It opens the usual New Place window with Latitude and Longitude filled in from the point, to five decimals, the longitude wrapped to ±180. What else the window holds, and whether it recognizes a known place near that position, is #393's.
7. **Nothing is written until Create.** Cancel or Escape leaves the Map as it was. After Create the app stays on the Map, unlike **+ Place**, which opens the new page; the new pin shows where pointed, the focus back on the Map. **+ Place** in the header stays as it was.
8. **Neither gesture gets in the way.** Nothing is offered on a pin, a region's name or an Event mark, while a Border is drawn, after a drag (a finger moved past 8 px), with two fingers, or once the Map moves (which closes the menu). A click while measuring picks the point; a drag still moves the Map.

### Tests and Tutorial

Vitest: the distance and the unit, the height difference (`src/lib/__tests__/mapMeasure.test.ts`); the hold, the slop and the fields filled in (`src/lib/__tests__/mapNewPlace.test.ts`). Component: `cypress/component/map-measure.cy.ts`, `cypress/component/map-new-place.cy.ts`, and the locale cases at 390 and 320 px. Cypress `map` measures Jerusalem to Rome and creates a Place where pointed; `touch` offers New Place here on a held finger. The Map Tutorial (en, fr) measures once and adds a Place where pointed, and its walk (`cypress/e2e/tutorials/map.cy.ts`) does both.

### Out of scope

Naming the Bible places of a passage that the Vault does not hold: the Map shows only the user's own Places. Walking days, road distances, measuring along several points. What the New Place window contains (#393).

## 58. Timeline: a Person's own Events and Dates on the row (spec #587)

Since §45 a Subject's row drew one bar or one point, and an Event naming exactly one Person is not on the Events Lane (§38): such an Event, and every Date of a Person but one, could be seen only by picking the Person. The reigns of the kings of Israel, recorded as Events naming only the king, were dots for their deaths with **Places** set to Samaria; Solomon's row showed his `reign_start` and not his `died`; and around 34 CE, the year of Paul's conversion, **Only what's on screen** showed neither the Event nor Paul, whose only Date is his death about 65 CE. ADR 0034 (amending ADR 0028 and ADR 0031). The **Lane** entry in [CONTEXT.md](../CONTEXT.md) changes with it. This brings back something 0.0.30 showed; it removes nothing 0.0.31 showed.

### What a Person's row draws

1. **Its own bar first, then the rest** (`rowMarks` in `src/lib/timelineRows.ts`). A Person's row draws its own bar or point (`subjectBar`, §45.3), then its other Dates (Anointed, `died` beside `reign_start`) as points, and the Events shown only on that Person's Lane: a lasting one as a bar over its years, one at a single Date as a point. Events keep the Event colour; the Person's own bar and Dates keep the Person colour. A Person known only by Events draws those Events, without a second point for the first one.
2. **Which Events** follows `showsForEveryone` (§38), still the one place the rule is written: an Event on everyone's Timeline (naming none, or two and more, or `on_all_timelines: true`) is not repeated on the rows; one with `on_all_timelines: false` and several People is on each of their rows. The filters decide what is shown as before: a Date or an Event they leave out is not on the row either.
3. **Only the name is written.** The row is as high as before (32 px) and carries no Event titles. Pointing at a mark with a mouse gives its title and Date.
4. **What a click picks.** A click or tap on an Event's mark picks the Event and opens its card (in the sheet from the bottom on a phone); on the name, the Person's bar or one of the Person's Dates, it picks the Person. Tab stops at each mark of the row, left to right (`subjectStops` in `src/components/TimelineRows.tsx`), and Enter does what a click does. The name's focus ring shows while any mark of its Subject has the focus.
5. **Only People.** Rows of Places, Journeys and Concepts are as before: a Place's Events are seen by picking the Place.

### The look: decided

1. **Clusters.** Points of one row too close to draw apart (`CLUSTER_PX`) become a Cluster, a count in a circle, which opens as Clusters do. Bars never join a Cluster.
2. **The own bar stays visible** (`placeRow`, `ROW_BAR_H`). The Person's Born to Died bar is drawn first, at full height; every Event bar over it is drawn thinner, so the own bar shows above and below it at any zoom. Of two overlapping lasting Events, the longer is drawn first and the shorter thinner over it, so both show and each can be clicked: three heights, 14, 8 and 4 px.
3. **Points over a bar** ride 7 px above it, so the bar shows under them. The name sits a little higher than before (baseline 10) so those points mostly clear its letters.
4. **The lasting Event wins.** When a lasting Event is too short on screen to show beside the point of one of the Person's own Dates at its start or end (under `CLUSTER_PX`), only the Event is drawn. The Person's own first mark is never left out, so the keyboard can always reach the Person.
5. **A joining line.** A thin, faint line in the Person's colour (1 px, 45% opacity, not clickable, always solid) joins a Person's separate marks, drawn only in the gaps between its bars, so never along its own bar (`tl-join`).
6. **Certainty** looks as elsewhere: faded ends, hollow points, dashed or dotted lines.

### Packing and the in-view cull

1. **The footprint** of a Subject runs from its earliest mark to its latest, or to the end of its name (`footprintYears`); the joining line lies inside it. Two Subjects share a row only when nothing either of them draws overlaps, bars, points, joining line and name; `packRows` and the drawing read the same footprint. Packing still reads the zoom as §45.7 says, so moving through the years changes no row. A Person takes more of a row than before, so fewer share one.
2. **Only what's on screen** keeps a Person's row when anything it draws is in the years on screen (`rowsInView` over every mark). In the demo Vault, Paul shows around 34 CE.

### Tests and Tutorial

Vitest: `src/lib/__tests__/timelineRows.test.ts` (what a Subject draws, the footprint and the packing with Events, the in-view cull, `placeRow`). Component: `cypress/component/timeline-rows.cy.ts` ("a Person's own Events and Dates": a lasting Event and a single one, what a click on each part picks, the focus, a Cluster, the far zoom), `cypress/component/timeline-filters.cy.ts` (the Places filter with reigns), and the locale cases at 390 and 320 px. The `timeline` Tutorial (en, fr) says that Paul's conversion sits on Paul's row without picking him, and its walk checks it there.

### Out of scope

Event titles on the rows (most did not fit, and every row grew about 45% taller). A Place's Events on its row (every reign in Samaria would pile up on one row). Which Events are on everyone's Timeline: ADR 0028 and `on_all_timelines` do not change. The picked Lane, the Event's card, the Hub's small Timeline and the Map. Stories (#386).

### On a Dashboard

A Dashboard's Timeline card (§59, items 40 to 44; spec #628) is this Timeline, drawn from the card's own filters rather than the shared ones, with its own view and pick, and without the header, the filter row, the Overview strip or New Event on an empty spot. On a phone it rests until tapped, so the page scrolls over it.

## 59. Dashboards (specs #614, #615 and #616, parts 1 to 3 of #583; specs #627 and #628, parts 1 and 2 of #584)

Studying an article, someone's life or a war means going back and forth between Notes, a Map and a Timeline, and nothing kept what was gathered for one study together, ready to open again at the meeting. A **Dashboard** ("Tableau" in French) is a page the user builds card by card while studying, then opens again later. It shows what the user chose and never suggests anything. Vocabulary: **Dashboard**, **Card**, **Home** in [CONTEXT.md](../CONTEXT.md); the decision is [ADR 0035](adr/0035-a-dashboards-cards-live-in-a-file-beside-its-page.md).

Part 1 (spec #614) makes the Dashboard itself; part 2 (spec #615) its cards, their grid, Edit for cards and the Document card; part 3 (spec #616) the List card. The layout chosen (prototype, variant A): a grid of cards on a computer, one column on a phone, plus a card that can be pinned (spec #636, items 45 to 50).

### Decided

1. **A page.** A Dashboard is a markdown file in `Dashboards/` with `type: dashboard`, its title and Tags in front matter, and its introduction as the body (`DocType::Dashboard`). It is creatable (**New Dashboard**, `create.dashboard`), found by search (the palette's `type:dashboard` filter), and linked to like any page; links typed in its introduction count as Mentions. It is neither a Writing nor a Hub: `src/views/DashboardView.tsx` shows it, and it opens beside another page in a Pane as `{ kind: "doc", id }`. In Obsidian it is an ordinary page holding its introduction, with no custom syntax (ADR 0003). An older app sees an unknown type, shows it as a page in the editor and leaves the cards file alone.
2. **The cards file** is `<name>.dashboard.json` beside the page (`crates/engine/src/dashboard.rs`): JSON of our own, since JSON Canvas nodes cannot hold a card's choices. It holds the page's id (`page`), so an older app that renames only the page is paired again at the next scan, and its cards, each with an id, a kind, a title, a place and size in the grid, and its choices. Cards point to pages by id, so a rename breaks none. Keys the app does not know are kept when the file is written, at the top and in each card. It is renamed, moved and deleted with the page, on this Device and on the others (`companion_path` in `vault.rs`, as a Composition's `.canvas`, ADR 0009). Deleting a Dashboard never deletes or changes a Note or another page. Nothing changes in an existing Vault until its first Dashboard is made.
3. **Merged card by card** inside the page's Loro document, as a Board's nodes are (ADR 0009): two Devices that changed different cards while apart both keep their changes. Each card's place (`x`, `y`, `w`, `h`) is kept under a key of its own beside its content (kind, title, choices, unknown keys; `crates/engine/src/sync/cards.rs`), so moving a card, or pushing it aside by moving another, never undoes a title or a page another Device gave it, nor the reverse. Only when both Devices changed the same card's content, or both its place, does one side's win, that half whole. A card is there while its content is: one removed here and only moved elsewhere stays removed. Inside the app, every view of a Dashboard shares one copy of its cards (`src/views/dashboard/dashboardCardsStore.ts`); a file read again while changes made here are not yet saved is merged with them card by card and key by key, this Device winning a key changed on both sides (`src/lib/dashboardMerge.ts`).
4. **A file that cannot be read** is never written over: the engine refuses to write it, and the page says so where the cards go, with **Try again** (`dashboard-cards-unreadable`). It is read again when the watcher or a sync names it.
5. **The introduction** sits above where the cards go, written with the app's editor in **Edit** (`dashboard-edit`, a toggle on the page). Outside Edit it reads as text, and an empty one shows nothing in its place. Leaving Edit by the button or Escape moves the focus to the button.
6. **The Dashboards list** is the sidebar's **Dashboards** entry (`{ kind: "dashboards" }`, after the Family tree; `src/views/DashboardsView.tsx`). It lists every Dashboard, the last used on this Device first, then those never opened here by title; each row opens its Dashboard (Cmd-click or Ctrl-click in the other Pane). **New Dashboard** is under the list. With none, the page says so ("No Dashboards yet…") and offers New Dashboard there.
7. **Last used is this Device's own.** Opening a Dashboard, from the list or any other way, marks it used; when is kept in localStorage per Vault (`synesis.dashboards.used:<vault>`, `src/lib/dashboards.ts`), never in the Vault, as the open Folders are (§31). Two Devices each keep their own order.
8. **The demo Vault** has a sample, `Dashboards/the night in gethsemane.md` with an introduction, and its cards file with one Document card showing the Note "Gethsemane and prayer" (spec #615), beside it a List card of the Notes and Clippings tagged `prayer` (spec #616), below them a Map card set up on Jerusalem and Gethsemane, opening on a set view of the two (spec #627), and under it a Timeline card of Jesus's life and the Events naming him (spec #628).
9. **Tutorial.** `dashboards` (en, fr; "Tableaux" in French, the word the Diagram gave up in spec #582), listed by the Dashboards list and a Dashboard's page. Its walk, `cypress/e2e/tutorials/dashboards.cy.ts`, is also the spec's one e2e case: make a Dashboard, give it a Document card, arrange it, leave its page, find it again from the sidebar. Since spec #615 the Tutorial's steps add a Document card and arrange the cards, on a computer and on a phone; since spec #616 they add a List card, and the walk makes a Note that then appears in it; since spec #627 they add a Map card too, set up on a Place; since spec #628 a Timeline card, set up on a Person; since spec #634 they start one from a Source's page (item 31), as the `hubs` Tutorial does.

### Cards and Edit (spec #615, part 2 of #583)

10. **Cards in a grid.** On a computer the cards sit in a grid of 4 columns and rows of 96 px (`src/lib/dashboardGrid.ts`, `src/views/dashboard/DashboardCards.tsx`). Each card has its own id, kind, title, place and size in the cards file (item 2). A new card is 2 by 2, put in the first free spot row by row. When a card is moved or resized onto others, it keeps its place and the cards it covers go down; nothing floats up, so a removal leaves its gap.
11. **Edit** (the same `dashboard-edit` toggle as the introduction, item 5; it reads **Done** while on) is the only way to change the cards. In Edit a person adds a card from the list of kinds (**Add card** in the top bar, `src/views/dashboard/cardKinds.tsx`), gives it a title of its own, sets it up, moves it, resizes it and removes it. Without Edit they can read and scroll what the cards show and open their links, but not arrange them. Edit works in Reading mode too; Reading mode still locks the texts a card shows. An empty Dashboard says so (`dashboard-cards-empty`) and offers Add card outside Edit too; picking a kind there starts Edit. Every change is saved at once; a failed save says so.
12. **A card starts empty** and asks to be set up (**Set up**). The same kind can be added several times, each with its own choices. Set up can be opened again from the card's gear in Edit. Nothing is ever suggested: a card shows what its choices name and nothing else.
13. **Undo.** Right after a card is removed, the message that says so offers **Undo**, which puts it back whole: same id, title, place, size, choices and unknown keys. Removing a card never deletes or changes a page.
14. **On a computer** a card is moved by dragging its grip and resized by dragging its bottom right corner. The grip and the corner also take the arrow keys, one cell per press; a live region says where the card went or its new size.
15. **On a phone, and wherever the card grid is narrower than 640 px** (a narrow Pane; `isOneColumn`, on the grid's own width, not the Pane's), the cards are one column in the grid's reading order (row by row, left to right). In Edit each card has buttons to move it up or down and make it shorter or taller, beside Set up and remove (a List card showing its list has no shorter or taller: it takes its content's height, item 24); shorter and taller keep the order of the cards. The grip and the corner are not drawn.
16. **The focus lands on purpose**: in a new card's title after Add card; back on the control used after a move or resize (on its pair when that one became disabled, at the top or the bottom); on the next card after a removal, else the previous one, else Add card; on the card after Set up picks a page, on Set up after Cancel; on the Edit button when Edit ends. Everything in Edit can be done from the keyboard.
17. **The Document card** shows one page, named by its id in the card's choices (`{ "page": "<id>", "title": "<its title when chosen>" }`, `src/views/dashboard/DocumentCard.tsx`). Set up is a page picker (found by title or Alias) offering Notes, Clippings, Compositions, Sources, Places, People, Concepts, Events, Journeys and other pages, but not Dashboards, nor Books, Chapters and Verses, whose pages are lists. The card shows the page's picture (a Source's Cover), its Dates and other Properties, locked (a link in them still opens its page, by mouse and by keyboard, as in Reading mode: `src/components/OpenLink.tsx`, a link rather than a button; a locked Property holding several lists each by its name), then its text in the app's editor, read only, checkboxes locked; never a Hub's lists. Untitled, the card is named after its page, and outside Edit that name opens the page. A renamed page keeps its card, since the id counts; a deleted one leaves the card in place, saying which page is missing (the `title` kept in its choices, never updated afterwards). No engine change: `getDocument(id)` is enough. The cards file is not indexed, so what a card shows is not a Mention.
18. **Back returns to the same spot.** A link opened in a card opens that page; Back restores the Dashboard's scroll and each Document card's own (`src/lib/keptScroll.ts`). On a computer a Document card's text scrolls inside the card; on a phone the card is cut and faded at its bottom, so a swipe scrolls the page, not a card.
19. **Two Devices** that changed different cards while apart both keep their changes, and so do one that moved a card, or pushed it aside, and one that titled it or set it up (item 3).

### The List card (spec #616, part 3 of #583)

20. **A List card** (`kind: "list"`, `src/views/dashboard/ListCard.tsx`) shows the Notes, Clippings and other pages that match its choices: a Source, Tags, a Subject and kinds of page, each optional, kept in the card's choices as `{ "source": "<id>", "sourceTitle": "…", "tags": [..], "subject": "<id>", "subjectTitle": "…", "kinds": ["note", ..] }` (read by `src/lib/listCard.ts`). Different kinds of choice must all match; with several Tags, carrying any one is enough. A Source includes what cites its parts, as its reading trail does; a Subject what links to it or carries it as a Tag, as its backlinks do. Kinds alone list every page of those kinds. Dashboards and Books, Chapters and Verses are never listed. The query is the engine's (`Index::list_card`, `crates/engine/src/list_card.rs`, the `listCard` query; ticket #625).
21. **Order.** For a Source, grouped by Locator in natural order, those without one last; otherwise, and within one Locator, by the `created` Property, oldest first, so editing a page never moves it. The engine gives the order; the card never sorts again.
22. **Set up** offers a Source picker, a Subject picker (Places, People, Concepts, Events, Journeys, Translations, found by title or Alias), the Vault's Tags and the kinds of page as chips (a chosen Tag nothing carries any more is still offered, to let it go), then **Show what matches** and Cancel. The focus lands as for the Document card (item 16). Nothing is ever suggested.
23. **What it shows.** Each row has the page's title (it opens the page, Cmd-click or Ctrl-click in the other Pane), its kind and its Locator; a Note, and a Clipping, known by its words, show their full text in the app's editor, locked, so Passages, links and pictures look and open as elsewhere. Untitled, the card is named after its Source, else its Subject, else its Tags.
24. **Only the rows in view are drawn**, with 400 px ahead (an IntersectionObserver on the box that scrolls: the card's, or the page's). A row not drawn keeps the height it last had (kept per card and page for the session, so Back lands on the same row), else a guess; a row drawn keeps that room until its text has come. On a computer a long list scrolls inside its card. In one column (a phone, a narrow Pane: item 15) a List card takes its content's height instead of its rows', and the page scrolls through every row: no box of its own to scroll, nothing cut, so a swipe on a phone scrolls the page and still reaches the last row (a kind's `growsInColumn`; the Document card keeps item 18). Its Shorter and Taller are not shown then, since they would change only its height in the computer's grid, unseen (they show while its Set up is open). Back restores the card's scroll, or in one column the page's, with the Dashboard's (`src/lib/keptScroll.ts`).
25. **Up to date.** The card asks again at every change in the Vault, so a new Note that matches appears, and each Note's text at every change to that Note.
26. **States.** Not set up (no choice names anything): the card says it shows nothing yet, with Set up in Edit. Nothing matches: it says so, in other words (`list-card-nothing`). A Source or Subject deleted since: the card stays and names it by the title it had when chosen (`list-card-missing`); a Tag nothing carries any more simply matches nothing. A rename keeps the card working, since the ids count.
27. **Its own choices.** A card's choices never read or change the filters of the Timeline, the Map or any other view. The cards file is not indexed, so what a card shows is not a Mention.
28. **Writing from a List card (spec #635).** A card set to one Source, with no Subject and no Tags, and kinds either none or both Notes and Clippings, has the Source page's own quick box (`src/components/SourceCapture.tsx`, shared with the Source's page; `list-card-capture`): Clipping or Note, the text, the Locator and, for a Note, its title (spec #581). Anything else chosen could leave out what is written there, so such a card has none (`listHasQuickBox` in `src/lib/listCard.ts`); a card about a Subject has none either, since a Note is tied to a Subject by naming it in its text. The box sits above the rows, inside what scrolls, and also when nothing cites the Source yet, so the first Note can be written; not while the card loads nor when the Source is missing. It works outside Edit and in Reading mode, as on the Source's page. What is written is linked to the Source, the Dashboard stays open, and it appears in the list at its Locator (item 25); the focus goes back to the box for the next one.

### Part 4: a page's Dashboards (spec #634, part 1 of #585)

29. **The Dashboards line.** A Source's or a Subject's page has a **Dashboards** line right under its header (`src/views/dashboard/DashboardsLine.tsx`), listing by title every Dashboard with a card about it; each opens its Dashboard (Cmd-click or Ctrl-click in the other Pane), the focus going to its title. On a Source's page and the List card's Subjects (Place, Person, Concept, Event, Journey, Translation), **New Dashboard** closes the line, offered alone when there is none (item 31). A Book's, Chapter's or Verse's page takes no List card, so it offers no New Dashboard; a Document card can still be set to it, and its line shows only when it lists at least one Dashboard, never as a bare heading (`listsDashboards` and `offersNewDashboard` in `src/lib/newDashboard.ts`). With many, the line holds a few rows and scrolls within them, so the page's own content stays where it was.
30. **About it** means a card, of any kind, set to the page: a List card's Source or Subject, a Document card's page, and a Place or Character a later kind chooses. Any choice holding the page's id, alone or in a list, counts (`Dashboard::is_about`); a link to the page in a Dashboard's introduction, or its title kept beside an id (`sourceTitle`), never does. The engine answers (`Vault::dashboards_about`, the `dashboardsAbout` query), reading each cards file on every ask, since they are not indexed: cards hold ids, so a rename of the page or of a Dashboard changes nothing, a deleted Dashboard is not there, and a deleted page has none. A cards file that cannot be read leaves its Dashboard out.
31. **Starting one from a page.** **New Dashboard**, in the page's Dashboards line and among the Commands as **New Dashboard about this page** (`doc.new_dashboard`, offered on a Source's or a Subject's page only; not in the page's header, which is full on a phone), makes a Dashboard named after the page with a single List card of its Notes and Clippings (`{ "source" | "subject": "<id>", "sourceTitle" | "subjectTitle": "…", "kinds": ["note", "clipping"] }`, 2 by 2 at the grid's top left: `src/lib/newDashboard.ts`), and nothing else, then opens it, the focus on its title. Creating the page announces it while it has no card yet; it is announced again once its card is saved, and that second announcement is what makes the line list it on the way back. When the card cannot be saved, the page just made is deleted again and announced as removed, and the error shows, so no empty Dashboard is left behind. A second Dashboard with the same name gets its file named as two pages with one name already are (`Vault::unique_path`). No engine change: the page is created, then its cards file saved.

### Map cards (spec #627, part 1 of #584)

The main Map shares one Period with the Timeline and forgets its filters when the app closes, so a Map prepared while studying could not be kept on a study's Dashboard, nor two Maps seen on one page.

32. **The Map card** (`kind: "map"`, `src/views/dashboard/MapCard.tsx`) is offered by **Add card**. It starts with nothing on it and asks to be set up, like every card (item 12).
33. **Its own filters.** Set up offers the main Map's filters (Period, Places, Tags, Books, Only Places something mentioned, Journeys) plus **People**, kept in the card's `choices` (`characters`) (ids, not titles; `dashboardMapFiltersOf` in `src/lib/dashboardMap.ts`). The rules are the main views': different kinds must all match, several choices of one kind mean any of them. A Person shows the Places **Show on map** takes on their page (born, their Events with a Place, died, their listed Places; `characterPlaceIds` in `src/lib/mapFollow.ts`, so the two cannot disagree), as pins with no line between them; a Place only a Note ties to them does not show. A chosen Journey shows its whole route and every Stop, whatever the rest say. Places picked one by one stay exactly those; otherwise the card keeps up with what matches. A Person with no Place that can be drawn is named on the card. A region with a Border and no pin is drawn only where the card's Places, Period or Tags keep it, and every other kind chosen keeps it too.
34. **Nothing chosen means nothing shown**, unlike the main views, where it means everything: Save stays disabled until something is chosen, and any one choice is enough, a Period alone included. Nothing matching, the card says so, over its still picture as over its live map.
35. **Not the main Map's.** A card's filters never change the main Map, the Timeline or another card, nor the reverse. It uses the map type and pin colours chosen on the main Map and offers none of its own (§54.8).
36. **Its view.** A card opens with everything it shows in view, unless a view was set for it in Edit: **Keep this view** stores `choices.view` (`{ center: [lat, lng], zoom }`, `dashboardMapViewOf`), **Show everything** drops it. Outside Edit a person can move and zoom the card and open what is on it; next time it opens on its set view again.
37. **Drawn when in view, as a still picture until tapped.** Browsers keep only a few live maps and blank the oldest, so a card's Map is drawn only once its card comes into view, then kept as a still picture of itself (`src/lib/mapStill.ts`), drawn again when what it shows, the main Map's pin colours, the language or the card's size change; a tap or click makes it live (`map-card-wake`). At most two draw at once and one is live (`src/lib/mapCardSlots.ts`); a card scrolled away before its picture is taken gives up its place in line and its turn, so the cards on screen go first; a card whose map cannot be made or whose picture cannot be taken gives its turn to the next and shows its map as it is, two such cards at most, the others saying they could not be drawn; another card tapped, or the live one scrolled away, goes back to its picture. The button says a tap or a click by the pointer, a finger or a mouse, not by the width. The Dashboard reads the Map data once for all its Map cards (`src/views/dashboard/mapCardData.tsx`); a card's Map reads none of it, and skips the main Map's own work (its Period pass, following, the filter row, the search, the legend). So on a phone, scrolling over a card scrolls the page, six cards never show a blank one, and a card not yet drawn keeps its size.
38. **Enlarge** (`map-card-enlarge`) fills the screen with the same filters. Its button, Escape or the phone's Back close it, back to the same spot on the Dashboard, the focus on Enlarge (`src/hooks/useBackToClose.ts`).
39. **Offline** as the main Map is; when the Map cannot be drawn, the card gives the main Map's message.

### Timeline cards (spec #628, part 2 of #584)

A Timeline prepared while studying (a king's reign, the events of a night) could not be kept on a study's Dashboard: the main Timeline shares its Period with the Map and keeps one set of filters.

40. **The Timeline card** (`kind: "timeline"`, `src/views/dashboard/TimelineCard.tsx`) is offered by **Add card** and starts with nothing on it, like every card (item 12). Set up offers the main Timeline's filters (Period, Places, Tags, Kinds, Dates, Title contains) plus **People** (`characters`), kept in the card's `choices` (`dashboardTimelineFiltersOf` in `src/lib/dashboardTimeline.ts`). Nothing chosen shows nothing, as on a Map card (item 34). A Person's row carries their Dates and the Events naming them as on the main Timeline (§58). Its filters never change the main Timeline, the Map or another card, nor the reverse, and what is hidden by hand on the main Timeline never reaches it.
41. **Drawn by the main Timeline's code** (`TimelineView` in card mode), without its header, filter row or Overview strip, and adding no Event from an empty spot. The Dashboard reads the Timeline's data once for all its Timeline cards (`src/views/dashboard/timelineCardData.tsx`). Nothing matching, it says so; moved away from all it shows, it says so and offers **Show everything**.
42. **Without Edit** a person scrolls and zooms the card as the main Timeline (the wheel, a drag, a pinch, the keys), picks what is on it, and opens its page from the pick. The view and the pick are the card's own, for as long as it is shown.
43. **On a touch screen it rests until tapped** (`timeline-card-wake`, "Tap to move the Timeline"): the Timeline is out of reach of the finger (`inert`) and a button over it takes the tap, so a swipe over the card scrolls the page, not the card's rows. Tapped, it moves and takes the focus; a tap anywhere else puts it back to rest where it was moved to. It is SVG, so unlike a Map card (item 37) it needs no still picture, and with a mouse it is always live. A card still loading, or where nothing matches, has nothing to move and so no button.
44. **Enlarge** (`timeline-card-enlarge`) fills the screen with the same filters, as a Map card's does (item 38; the layer is `src/views/dashboard/EnlargedCard.tsx`, shared by both). Its button, Escape or Back close it, back to the same spot on the Dashboard with the card where it was, the focus on Enlarge; Escape closes a pick or an Event's card open on it first. Enlarge is not drawn while the card is enlarged, so its tooltip cannot take that Escape.

### Part 5: the pinned card (spec #636, part 3 of #585)

On a phone, the Map or the List a study is about scrolled away while the other cards were read.

45. **Pin in Edit.** In Edit each card's header has a **Pin card at the top** toggle (`card-pin`, `aria-pressed`) between Set up and Remove. One card at most is pinned: pinning another unpins the first. Which one is kept in the cards file's top-level `pinned` key, the card's id (`src/lib/dashboardPin.ts`), so it follows the Dashboard on every Device; an older app keeps the key as an unknown one (item 2). Unpinning deletes the key; removing the pinned card unpins it, and Undo pins it again. A `pinned` naming no card pins nothing. The focus stays on the toggle.
46. **One column on a phone and a tablet held upright.** A touch screen held upright up to 1100 px wide, or any touch screen 500 px high at most (a phone held sideways), shows one column as a phone does (`HANDHELD_QUERY`, `isOneColumn` in `src/lib/dashboardGrid.ts`), kept while a box in the cards has the focus, since a tablet's keyboard shrinks the window until it can read as sideways; turned sideways, a tablet shows the grid again, and the card at the top of the page stays where it was (`useKeptPlace`). On a computer, pinning changes nothing in the grid.
47. **Stuck at the top.** In the one column of a phone or a tablet held upright (item 46; not a narrow Pane's column on a computer, where the pinned card keeps its place in the reading order, with no chevron, and moves like any other) the pinned card is drawn first and sticks to the top of the page's scrolling box while the others scroll under it. It is never taller than its rows, nor than half what the page shows (40% when the screen is wider than high, so a phone held sideways keeps most of it for the others: `pinnedMaxPx`); a long List scrolls inside it rather than growing to its content. In Edit it has no Move up or down there: the other cards move among themselves, stepping over it (`moveInColumn`), and the position said counts them as shown.
48. **Folding.** Stuck, the pinned card has a chevron before its title (`card-fold`, "Card content", `aria-expanded`): a tap folds it to its title, and another opens it again, the focus staying on the chevron. Its name stays the same; `aria-expanded` and the chevron, pointing down when folded, say whether the card is open. Whether it is folded is not kept: it is open when the Dashboard opens, and when it is pinned again after being unpinned. In the grid it has no chevron.
49. **It folds while typing.** While a box in another card has the focus (a title in Edit, Set up's fields, a Note a card lets one write), the pinned card folds by itself, and opens again once the focus leaves the box, unless the person had folded it; a box in the pinned card itself folds nothing. When a press on another card's button takes the focus, the card opens only once the press is over, after its click, so the button does not move before the click lands; a finger's tap, which takes the focus only once lifted, waits for its click too.
50. **The keyboard of a phone.** The box being typed in is never hidden by the pinned card: once it has folded, the page scrolls the box out from under it, and so it does for anything in another card the keyboard reaches (`:focus-visible`, WCAG 2.4.11), and for the control a move kept the focus on (Move up or down, or its pair), pressed or reached from the keyboard. Its height limit follows what the keyboard leaves of the page (`visualViewport`), so on iOS, where the keyboard shrinks only what is seen, the open card still takes half of that at most; while a box in the pinned card itself is typed in, it may take all of that, and keeps to its share again once the focus leaves the box (after the press that took it, if one did).

### Tests

Engine: `crates/engine/tests/dashboards.rs` (make, reopen, rename, move, delete, two Devices, unknown keys, an unreadable file, pairing again) and `crates/engine/tests/dashboard_sync.rs` (the merge). Vitest: the last-used order (`src/lib/__tests__/dashboards.test.ts`), the sidebar's order (`views.test.ts`), the Tutorial places. Component: `cypress/component/dashboard.cy.ts` (the page; since spec #615 also the cards, Edit, Undo, the Document card, the phone's column and the keyboard), `cypress/component/dashboards.cy.ts` (the list: with some, empty, order by last use, the focus; the sample's Document card), and the locale cases at 390 and 320 px for both, and for the cards in Edit. Vitest: the grid's rules (`src/lib/dashboardGrid.test.ts`), the merge with unsaved changes (`src/lib/dashboardMerge.test.ts`), the shared copy and its saves (`src/views/dashboard/dashboardCardsStore.test.ts`), the links a Property holds (`src/lib/__tests__/propertyLinks.test.ts`). Since spec #616: the engine's List query (`crates/engine/tests/list_card.rs`, and the order's unit tests in `list_card.rs`), the List card's choices and states (`src/lib/__tests__/listCard.test.ts`), its component tests (`dashboard.cy.ts`, "List card": set up, a Source by Locator and a Subject, nothing matches, a deleted Source and Subject, a new Note appearing, drawing only the rows in view and Back, the names read once for the card, a phone and a narrow Pane growing to the list so the page reaches its last row), the sample's List card (`dashboards.cy.ts`), and the locale case at 390 and 320 px. Since spec #635: which cards have the quick box (`listCard.test.ts`); a Note written from a card's quick box at Locator 7 appearing between those at 4 and 11, linked to the Source, outside Edit, and no quick box with a Tag, a Subject, kinds without Notes or Clippings, or the Source gone (`dashboard.cy.ts`, "List card"); the quick box and its Locator field in the locale case; the Tutorial's walk. Since spec #634: which Dashboards are about a page, after a rename and a deletion too (`crates/engine/tests/dashboards_about.rs`), the Dashboards line with none, several and many, opening one (`cypress/component/dashboards-line.cy.ts`), and the locale case at 390 and 320 px; New Dashboard from a Source's and a Subject's page, by the line and by the Command, twice with one name (`dashboards-line.cy.ts`), its cards (`src/lib/__tests__/newDashboard.test.ts`), and the `dashboards` and `hubs` Tutorials' walks, which each start one from a Source's page. Map cards (spec #627): Vitest `dashboardMap.test.ts`, `mapCardSlots.test.ts`, `mapStill.test.ts`; component `cypress/component/dashboard-map.cy.ts` (Set up, the filters, People, nothing chosen) and `dashboard-map-cards.cy.ts` (six cards none blank, set view, Enlarge and Back, phone scrolling), the sample's Map card in `dashboards.cy.ts`, and the locale case for Map cards at 390 and 320 px. Timeline cards (spec #628): Vitest `dashboardTimeline.test.ts`; component `cypress/component/dashboard-timeline.cy.ts` (Set up, People, two cards and the main Timeline kept apart, nothing matches, not yet drawn, zoomed and opened without Edit, a phone's page scrolling over it until tapped, Enlarge with its button, Escape and Back), the sample's Timeline card in `dashboards.cy.ts`, the locale case for Timeline cards at 390 and 320 px (on a touch screen, enlarged too), and the Tutorial's walk. Since spec #636: the pin and the column's order (`src/lib/dashboardPin.test.ts`), the one-column rule (`dashboardGrid.test.ts`), the file's top-level keys merged (`dashboardMerge.test.ts`), the pinned card's component tests (`dashboard.cy.ts`, "Pinned card": pin and unpin, one at most, removed and Undo, on a 390 and a 320 px phone, held sideways, a tablet upright and turned, a computer; folding and opening, open again on reopening, folding while typing in another card and not opening after a fold by hand, nor during a press or a tap on another card's button, a fold by hand forgotten once unpinned, the box typed in, a button reached with Tab and the button a Move up kept the focus on kept clear of it, a box in it typed in above an iOS keyboard, the cards under it moved among themselves, a tablet's keyboard keeping one column, a narrow Pane on a computer changing nothing), the locale case at 390 and 320 px, folded and open, and the `dashboards` Tutorial's walk, which pins a card.


### Out of scope

Other kinds of card (family tree, Passage, free text); changing a page's text from inside a card; more than one pinned card; on a Timeline card, zoom buttons, Undo zoom or move and a view kept in Edit; on a Map card, a map type or pin colours of its own and following a Journey or a Person from Stop to Stop; sharing, printing or versions of a Dashboard.

## 60. Translations (spec #685, part 1 of #597)

A study of the Bible's translations follows a line: which text a translation was made from, who made it, when, and what was later made from it. The app had no page for one: a Source is a printed Bible the user quotes, not a step in that history, and a Concept holds none of these links. A **Translation** ("Traduction" in French) is a new kind of Subject, a text of the Bible in one language followed through history, which also covers the texts in the original languages, such as the Masoretic Text, marked as such. Vocabulary: **Translation** and **Subject** in [CONTEXT.md](../CONTEXT.md); the decision is [ADR 0037](adr/0037-a-translation-is-its-own-kind-of-subject.md).

This part brings the page itself: the kind, its Dates, its Language and the original-language mark. Made from and the Translations made from it are #686; Translators and a Person's Translations #687; what an Artifact carries #688; the tree drawing a later spec.

### Decided

1. **A kind of Subject.** A Translation is a markdown file in `Translations/` with `type: translation` (`DocType::Translation`, topical, so a Hub, linkable and creatable). **New Translation** (`create.translation`) asks for a title and, optionally, a Start and an End; a new one is written with `start: ""`, `end: ""`, `language: ""`, `original_text: false` and `aliases: []` (`templates.rs`). It has Tags, About, Aliases and backlinks like any topical Subject, is found by search, linked to from any page, and renaming it keeps the links to it. A new Vault gets the folder. In Obsidian it is an ordinary page with its fields in front matter, with no custom syntax (ADR 0003). The parser's version went up (7), so existing Vaults are read again: a `Translations` folder or pages with `type: translation` that were Notes become Translations, their files unchanged.
2. **Properties.** `start` and `end` are the Span's Dates, each of which may be a range or a century (spec #657), shown in the page's Dates section rather than Properties. `language` is a built-in Text Property and `original_text` a built-in Checkbox; the page's own controls hold them, so Properties does not show them. A type the user set in `.bible-study/properties.json` for one of these names is kept.
3. **The page** (`HubView.tsx`, `TranslationSection`). The type line above the title, and the pane's top bar, say **Translation**, or **Original-language text** when `original_text` is true. Under the title, the Dates as written ("382 CE – c. 405 CE") and the Language; the line is absent when both are empty, and an empty Language shows nothing. The Translation section, before the Dates, holds **Language** (written on blur or Enter, trimmed) and the **Original-language text** checkbox (written at once); the focus stays on each.
4. **Language is free text** in the user's own words ("Latin", "Hebrew and Aramaic"), because one text can mix languages and the app has no list to keep up. Sorting or grouping by language is what Tags are for.
5. **"Version" is not the name:** the glossary uses it for a saved moment of a Composition. A printed Bible the user quotes stays a Source; one that is also studied as a step in the history gets a Translation page too, and the two may link to each other.
6. **Around the app.** The sidebar has a **Translations** group after Events (`AppSidebar.tsx` `ORDER`). The Graph shows them in their own colour (`--c-translation`) with their own kind toggle (`GRAPH_KINDS` in `src/lib/graph.ts`). The palette filters them with `type:translation` (and `type:traduction`). The type's icon is `Languages`.
7. **The Timeline.** A Translation with a Date sits on the Timeline in a **Translations** section below every other but the Artifacts (§61), even kinds outside the usual sections (`LAST_KINDS` in `src/lib/timelineRows.ts`). It folds to one line like the others ("Translations · 3"), and **Kinds** hides it (`TIMELINE_TYPES` ends with `translation`, `artifact`). A start that is a range or a century draws hatched. A Date needs its era: a bare "382" is not read, and the Translation then has no Lane.
8. **The demo Vault** has three, in `examples/demo-vault/Translations/`: the Masoretic Text (Hebrew and Aramaic, marked original-language, undated, so it shows a Translation with no Lane), the Septuagint (Greek, a start only, "3rd century BCE", drawn hatched) and the Vulgate (Latin, "382 CE" to "c. 405 CE"); in their bodies the Vulgate links to the Septuagint, and the Septuagint to the Masoretic Text. Since #686 they also name what they were made from: the Septuagint the Masoretic Text, the Vulgate both, so the Masoretic Text lists two Translations made from it.
9. **Tutorial.** `translations` (en, fr), listed first on a Translation's page, before the Timeline's. Its walk is a component test, `cypress/component/tutorials/translations.cy.ts` (no new main user task): make a Translation, give it a Language and Dates, mark it and unmark it, then find it in the sidebar, the Timeline's section and the Graph. The Timeline Tutorial names the Translations section, last.
10. **Descent (spec #686).** A Translation names the Translations it was **made from** in its own `made_from`, a built-in List of `"[[Title]]"` links stored only on the later one; the page's **Translations made from it** is read from the other side and never written (`Query::Descent`, `crates/engine/src/descent.rs`). The page shows both after the Dates (`DescentSection.tsx`): Made from with **Add Translation** (a picker that leaves out the page itself and those listed, and can create one) and a × per entry; a link to the page itself or to a page that is not a Translation is left out with its reason. The pages listed there are left out of the page's backlinks. The Tutorial has a Made from step, and `cypress/e2e/translations.cy.ts` does the main user task: make two Translations, link them, see each on the other's page.

### Tests

Engine: `crates/engine/tests/translations.rs` (make, read, rename, delete; from its folder and from `type:`; files unchanged; search; the built-in Property types and a user's own kept) and `crates/engine/tests/demo_vault_translations.rs` (the demo Vault's three). Vitest: the Timeline's order and Kinds (`timelineRows.test.ts`, `timelineFilters.test.ts`), the palette filter (`paletteQuery.test.ts`), the Graph kinds (`graph.test.ts`), the Skin tokens, the Tutorial places. Component: `cypress/component/translations.cy.ts` (the page: new, Dates and Language, Language, the mark), `cypress/component/translations-around.cy.ts` (the sidebar group; the Timeline section last, folded, hidden under Kinds), the Tutorial walk, and the locale cases at 390 and 320 px for the page and for the group and section.

### Out of scope

Made from and the Translations made from a Translation (#686); Translators (#687); Carries on an Artifact (#688); the tree drawing (a later spec); a list of languages to pick from; the text of any translation and comparing translations verse by verse; a built-in list of translations; merging a Source and a Translation.

## 61. Artifacts (spec #667, part 1 of #595)

Studying how the Bible reached us means following physical things: the Great Isaiah Scroll, the Tel Dan inscription, a seal, a codex. Nothing had a page for them: a Concept has no place for where the thing was found, where it is kept or what it contains, and mixes it with ideas such as Faith. An **Artifact** ("Artefact" in French) is a new kind of Subject, a physical thing that survives from the past and can be pointed to. Its page shows its facts and is written by the user like any other page. What others say about it stays in Sources and Clippings, what the user concludes stays in Notes: the app gives no verdict and supplies no finds of its own. Vocabulary: **Artifact** and **Holds** in [CONTEXT.md](../CONTEXT.md), where Artifact joins the Topical Subjects; the decision is [ADR 0038](adr/0038-an-artifact-is-its-own-kind-of-subject.md).

This part makes the type, its page and its facts, finds it by search and shows it on the Graph. Its main picture is #668, below (The main picture); the sidebar's groups by kind and the Timeline's Artifacts section come in #669.

### Decided

1. **A document type.** `type: artifact` in `Artifacts/` (`DocType::Artifact`): a Subject, so a Hub, a link target and creatable (**New Artifact**, `create.artifact`, with the icon `Amphora` and the colour `--c-artifact`, a Skin colour name fixed from now on). The New dialog asks for the title only; the facts are filled on the page. In Obsidian it is an ordinary markdown page, its facts in front matter, with no custom syntax (ADR 0003). The parser's version went up, so existing Vaults are read again: an `Artifacts` folder or pages with `type: artifact` that were Notes become Artifacts, as for every kind the app knows, their files unchanged. Otherwise nothing changes in a Vault until its first Artifact is made.
2. **Its kind** is Manuscript, Inscription, Seal, Coin, Object, or nothing (`kind`, `ARTIFACT_KINDS` in `src/lib/artifactKinds.ts`), picked under the title (`ArtifactKindLine`). All kinds have the same facts, so a kind is enough and there is no type per sort of find (ADR 0038). A word that is not one of the five is kept and shown as typed. Kinds the user adds are out of scope: Tags do the finer sorting.
3. **Its facts**, all optional, each offering **Add** when empty (`ArtifactFacts` in `src/components/ArtifactFacts.tsx`), one column at phone width: **Made** (`made`, a Date, which may be a range: the one dating the user goes with), **Made at** and **Found at** (`made_at`, `found_at`, links to Places, with the Place picker), **Found** (`found`, a year, as text), **Kept at** (`kept_at`, text), **Holds** (`holds`, a list) and the **web address** (`url`) with a button that opens it. `made` and `made_at`, `found` and `found_at` are pairs: when, then where. They are built-in Property types; a Vault where the user set another type for one of these names keeps it, and no page is changed. The page's own facts are not offered again under Properties. Every value is written as typed.
4. **Found is text** and never reaches the Timeline: a find made in 1947 would stretch it to today and say nothing about the Bible's years. **Made** is not in a Dates section; it is a fact beside Made at, with the Date picker and the line that reads it.
5. **Holds** lists what the thing physically contains, one item per line, written as a block list. An item made only of Passages (commas, semicolons and spaces between them; a Book's name alone is the whole Book) shows them as links to their pages, opening at the first verse; any other text stays as typed, marked **Not read as a Passage** (`api.artifactFacts`, `artifact_facts` command). Holds is kept apart from Mentions: front matter is never scanned for Passages, so it makes no Backlink and Coverage goes on meaning what the user studied (ADR 0038). Until a later spec, it shows only on the Artifact's own page.
6. **Search by Kept at.** Search finds an Artifact by the words of its Kept at, and the result shows the words that matched. No other fact is searched: Made at and Found at are links with pages of their own, Holds would fill every search for a book's name, and Dates belong to the Timeline. The words are kept in the index apart from the page's text, which other features read (Unlinked mentions); every other search finds the same pages as before.
7. **Around the app.** The sidebar lists Artifacts grouped by kind (#669, `ArtifactKindGroups` in `src/components/SidebarGroups.tsx`, `kindGroups` in `src/lib/artifactKinds.ts`): one per kind in use, in the picker's order, then **Without a kind**, which also holds a word that is not one of the five; folded at first, the group of the Artifact opened unfolds by itself. The kind comes with the list (`artifact_kind` on a document's summary, read from its front matter as written); the Graph shows them in their own colour, with a filter; the palette's `type:` filter knows them; an Artifact has Aliases, Tags, About and backlinks like any Topical Subject. Making one never makes a pin on the Map.
8. **The Timeline** (spec #669). Artifacts have their own **Artifacts** section, below every other, the Translations' too (`LAST_KINDS` in `src/lib/timelineRows.ts`). It folds to one line like the others ("Artifacts · 4"), and **Kinds** hides it (`TIMELINE_TYPES` ends with `artifact`). **Made** is drawn there, as a point or, for a range such as "150–100 BCE", a hatched bar; **Found** is text and never drawn. A Date the user adds to the page, under a Property of type Date, is drawn as on any page. The Map's Period slider spans every Date the Timeline draws, an Artifact's Made included. **The view it opens on** (`openingView` in `src/lib/timeline.ts`, #680) runs from the earliest Date to about 100 CE, whatever the kinds of Subject, padded as the Vault extent is, so a later Artifact, Translation or Person, such as Jerome, does not stretch it past the Bible's years. A Vault with nothing after 100 CE, or whose first Date is after 1 CE, opens on all its Dates, as before. The Overview strip and **Fit all** still show every Date. The view is not remembered, so it applies each time the Timeline opens. **Undo zoom or move** after the first move returns to it, not to Fit all (`useTimelineView` records it as a view of its own). "Open in Timeline", the search and a Period set on the Map still move to their own years.
9. **The demo Vault** has a few sample Artifacts, and the web test build carries them. Since #668 the Hezekiah seal impression has a picture (`Attachments/hezekiah seal impression.jpg`, 1200 × 800): a drawing made for the demo, not a photograph, under CC0, its licence recorded beside it in `Attachments/NOTICE.txt` and said in the page's text.
10. **Tutorial.** `artifacts` (en, fr; "Artefacts" in French), listed first on an Artifact's page. Its walk is a component spec, `cypress/component/tutorials/artifacts.cy.ts`: making an Artifact is making a page, not a new main user task. Since #668 it has a step for the picture (from a web address in the walk, full screen and back).

### Tests

Engine: `crates/engine/tests/artifacts.rs` (make, read, rename, delete; the Properties' types; Holds read as Passages, never a Mention nor counted in Coverage) and the search by Kept at, with Unlinked mentions unchanged. Vitest: the Tutorial's places. Component: `cypress/component/artifacts.cy.ts` (the page, the New dialog, the kind, each fact, Holds, the web address, the focus), the Graph's filter and the sidebar, and the locale cases at 390 and 320 px in both languages.

### The main picture (spec #668, part 2 of #595)

An Artifact is a physical thing: what the person came to see is the object itself. So an Artifact has one main picture, large across the top of its page.

1. **Where it is kept.** The `cover` Property a Source's Cover uses: a path in `Attachments/` or a web address. Nothing changes in an existing Vault. On an Artifact's page it is labelled **Picture** ("Image" in French; `propertyLabel(name, t, type)` reads `property_labels_by_type`), and its messages speak of a picture; on a Source it still reads Cover. The glossary's **Cover** stays about Sources: a Cover stands for a Source in the Library and can be drawn by the app, which an Artifact's picture never is. The page owns it, so Properties does not show it a second time.
2. **Adding it** (`ArtifactPicture`, `ArtifactPictureAdd` in `src/components/ArtifactPicture.tsx`): **Add a picture** under the kind line, then **From this device** or a web address, as a Source's Cover is added; a web picture stays online until **Save a copy** keeps it in the Vault. **Change the picture** and **Remove the picture** are under it. The New Artifact dialog has no picture field: the New dialog's staging is tied to Source titles. One picture only; others go in the page's text.
3. **Its size.** Kept at up to 1600 px on its longest edge, as pictures in a page's text are (`PICTURE_MAX_EDGE`, `store_cover` in `crates/engine/src/attachments.rs`), not at a Cover's 600 px, so it can be read full screen. On the page it is full width at the top, at most 70% of the window's height, on a phone and on a computer.
4. **Full screen.** A click, a tap, Enter or Space on the picture shows it full screen (`PictureFullScreen`, reusable by any picture); Escape, its close button or a click closes it, and the focus goes back to the picture.
5. **No picture, or a missing one.** Without a picture the page starts at its title, with only **Add a picture**: no empty frame and nothing drawn. A stored picture the Vault does not hold, or a web picture that does not load (moved, blocked, offline), is said in its place, and the page stays usable.
6. **Tests.** Engine: the picture kept large and a Source's Cover as a Cover. Component: `cypress/component/artifact-picture.cy.ts` (with and without a picture, from the device and the web, missing and unreachable, the labels, full screen and its focus, the demo Vault's picture read by the web build) and the locale cases at 390 and 320 px. E2E: `cypress/e2e/artifacts.cy.ts`, the main user task: make an Artifact with a picture from the device, close the page and find it again with its picture.

### Out of scope

The sidebar's groups by kind and the Timeline's Artifacts section (#669); listing Artifacts on Scripture and Place pages and on the Map (a later spec); the link to the Translation an Artifact carries; kinds the user adds; fields for rival datings, who found it or whether it is genuine (About, Clippings or Tags); a built-in list of finds, and turning existing Concepts into Artifacts unasked; things that stay where they are, such as Hezekiah's tunnel, which are Places.
