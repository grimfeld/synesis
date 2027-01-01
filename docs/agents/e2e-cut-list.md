# What stays in e2e

The list for the next step: which Cypress cases stay on the real app, and where each other one goes. The rule is in `docs/agents/shipping.md`, Which test a change gets. Remove a row when its spec is done, and this file when the table is empty.

The baseline of `main` had 968 e2e cases in 77 specs. `locales` (146 then, 156 now) is already in `cypress/component`. The other 822, and 54 that `main` gained since (`borders`, `events`, `map`, `mobile`, `places`, `timeline`, `touch`), are below: **44 stay**, 822 move to component tests, 1 to a unit test, 9 go because a named test already covers them.

A case stays when it is a main user task done once from start to end, or when only the real app proves it: a file on a real disk, another program's edit, a second Vault, a Device's keys, a restart. Component tests run the real engine and read back what it wrote, so a case that checks the text of a saved file can move without losing that check.

**As is** counts the cases that passed as a component test with the spec file copied and nothing changed but its import paths and `freshVaultEachTest`: 726 of the 822, at about 3 s a case; the cases gained since were not tried. Nearly all the others need an edit listed under the table; three (in `updater`, `map` and `pictures`) were not looked into.

| Spec | Now | e2e | Component | Unit | Drop | As is | Why |
| --- | --: | --: | --: | --: | --: | --: | --- |
| `appearance` | 8 | 1 | 7 |  |  | 3/8 | Keep *a Skin chosen elsewhere is worn after a restart*: the app starts again and reads the Vault. Light/dark, text size, the Skin editor and its warnings are one screen. |
| `board` | 26 | 3 | 23 |  |  | 21/26 | Keep *adds a note and keeps it after a reload*, *keeps fields it does not understand through an edit*, *folds a Board edited outside the app into the index*: the user's `.canvas` file. The rest is drawing, selecting and Reading mode; the failed save and failed read are `cy.answer`. |
| `borders` | 11 | 1 | 10 |  |  | 5/10 | Keep *imports a Border from a .geojson file, every piece kept*: a real file in. The rest is the map's drawing tools and messages; what is written is also tested in `engine::api`. |
| `calendar-picker` | 9 |  | 9 |  |  | 9/9 | One control. |
| `candidates` | 22 |  | 22 |  |  | 21/22 | One panel and its drags. The task is walked for real in `tutorials/candidates`. |
| `capture` | 10 |  | 10 |  |  | 10/10 | One box on the Source Hub. The task is walked for real in `tutorials/capture`. |
| `clippings` | 7 |  | 7 |  |  | 7/7 | One view. The task is walked for real in `tutorials/clippings`. |
| `date-picker` | 28 |  | 23 |  | 5 | 26/28 | One control. Drop, because the engine tests of `write_date` and `read_date` (`engine::api`) already assert these texts: *writes the day and month in French* (`write_date_writes_the_civil_month_and_day_in_the_language`), *writes the Hebrew month in French* and *regenerates a Hebrew Date…* (`write_date_writes_the_hebrew_month_in_the_language`), *writes a guess on an empty field in English and in French* (`write_date_puts_a_guess_on_the_year_in_place_of_c`, `write_date_round_trips_every_pick`), *shows the picker's French forms in the preview* (`read_date_words_the_date_as_the_picker_writes_it_in_the_language`). *writes it in French in the French form* stays, so the wiring to the language is still tested on screen. |
| `delivery` | 12 |  | 12 |  |  | 12/12 | One view. |
| `dialogs` | 25 | 2 | 23 |  |  | 15/25 | Keep *creates and deletes a Note* and *creates a Clipping with a new Source…*: the two files a user makes most. The rest is the New dialog's fields, pickers, focus and errors. |
| `duplicate` | 2 |  | 2 |  |  | 2/2 | One list. |
| `editor` | 15 | 1 | 14 |  |  | 15/15 | Keep *renames through the title, lowercasing the file*: the file is renamed on disk and links follow. The rest is what the editor shows. |
| `events` | 38 | 1 | 37 |  |  | 32/36 | Keep *turns David's Anointed into an Event…*: two files change, and the Date must not be lost between them. The rest is one Hub's sections and failed writes (`cy.answer`). |
| `family` | 46 |  | 46 |  |  | 45/46 | The Kinship section and the Family tree view. The task is walked for real in `tutorials/family-tree`. |
| `graph` | 8 |  | 8 |  |  | 8/8 | One view. |
| `home` | 5 |  | 5 |  |  | 3/5 | One view. |
| `hubs` | 48 |  | 48 |  |  | 43/48 | One view, by Subject type. The task is walked for real in `tutorials/hubs`. |
| `leaving` | 5 | 3 | 2 |  |  | 2/5 | Keep the three that touch folders: *leaving without deleting keeps the folder…*, *deleting the documents needs the vault's name typed…*, *evicts a device…*. Deleting the user's files is proved on a disk. |
| `library` | 15 |  | 14 | 1 |  | 13/15 | One view. *lists parts in natural order* is the order of an engine query: a Rust test beside `library_sorts_numbered_titles_naturally`. |
| `map` | 47 |  | 47 |  |  | 31/32 | One view. The task is walked for real in `tutorials/map`. |
| `mobile` | 9 |  | 9 |  |  | 8/8 | Layout at phone width. |
| `onboarding` | 11 | 1 | 10 |  |  | 7/11 | Keep *creates the vault at the typed path and lands on Home*. The rest is the wizard's screens. |
| `outline` | 7 |  | 7 |  |  | 7/7 | One panel. |
| `outside-edit` | 2 | 2 |  |  |  | 2/2 | Keep both: another program's edit and the user's typing meet in one file, through the real watcher. |
| `pairing` | 8 | 5 | 3 |  |  | 1/8 | Keep the five that need real keys or a second Vault: *shows a pairing code and QR…*, *revoking makes a different code…*, *an Invite is short-lived…*, *forgetting a Device refuses a name that is not a Device id*, *refuses to join a folder that already holds another vault*. The dialog's layout, the approval dialog and the list of Vaults are `cy.answer` and `cy.engineEvent`. |
| `palette` | 10 |  | 10 |  |  | 9/10 | One dialog. |
| `panes` | 10 |  | 10 |  |  | 10/10 | Layout and focus. |
| `pictures` | 10 |  | 10 |  |  | 9/10 | What the editor and the Cover picker show. The task is walked for real in `tutorials/pictures`. |
| `places` | 14 |  | 14 |  |  | 2/2 | One dialog, one Hub section. The task is walked for real in `tutorials/map`. |
| `properties` | 52 |  | 52 |  |  | 52/52 | One panel. That a value is not altered by a visit is the engine's writing plus the field: the component tests run the real engine and read its file back. The task is walked for real in `tutorials/properties`. |
| `reading` | 7 |  | 7 |  |  | 7/7 | One mode of the page. |
| `responsive` | 64 |  | 64 |  |  | 44/64 | Layout, by width. Nothing in it needs the app. |
| `sidebar-folders` | 34 | 2 | 32 |  |  | 32/34 | Keep *shows a Folder made outside the app, and one holding nothing* and *moves a Composition with its Board*: real folders, and two files that must move together. The rest is menus, drags, focus and refusals. |
| `sidebar-row-menu` | 5 |  | 5 |  |  | 5/5 | One menu. |
| `sidebar` | 6 |  | 6 |  |  | 6/6 | One panel. |
| `skins-gallery` | 7 |  | 7 |  |  | 7/7 | One screen, the network faked already. The task is walked for real in `tutorials/skins`. |
| `sources` | 20 |  | 20 |  |  | 17/20 | One Hub. The task is walked for real in `tutorials/study-note` and `tutorials/clippings`. |
| `split` | 13 |  | 13 |  |  | 13/13 | Layout and focus. |
| `timeline` | 53 |  | 51 |  | 2 | 35/36 | One view. Drop, because `src/lib/__tests__/timeline.test.ts` already asserts them: *writes round axis years and never zooms past the drawing limits* ("lands on round years as people say them…", "stops at one year across, and at the limits"), *records no Back step for a move that changes nothing* ("records no step for a move that leaves the view as it was"). The second Vault in *remembers hidden Lanes…* is the engine test `hidden_lanes_are_kept_for_each_vault_apart`. |
| `touch` | 14 |  | 14 |  |  | 8/8 | Gestures on one view at a time. |
| `tutorials` | 11 |  | 11 |  |  | 11/11 | The Tutorial panel. |
| `unlinked` | 17 | 1 | 16 |  |  | 17/17 | Keep *leaves the file's line endings alone*: the user's bytes on a disk. The rest is one Hub section. |
| `updater` | 6 |  | 6 |  |  | 5/6 | One card and one banner, the update server faked already. |
| `versions` | 2 |  | 1 |  | 1 | 2/2 | *save, edit, compare, restore, browse history, delete* is `tutorials/versions` step by step, except Delete. Drop it once the other case, moved to component, also deletes its Version. |
| `views` | 5 |  | 4 |  | 1 | 5/5 | Drop *Map shows every Place with coordinates*: `map` › *plots every Place that has coordinates*. The rest is one view each. |
| `writing-boxes` | 57 |  | 57 |  |  | 53/57 | The same editor in four boxes. |
| `tutorials/`: boards, candidates, capture, clippings, compositions, family-tree, folders, hubs, library, linkables, map, mentions, pairing, passages, pictures, properties, skins, study-note, timeline, versions | 21 | 21 |  |  |  | 19/21 | Each does one main user task start to end and writes the user's files. `passages` also proves on the real file that finding Passages never rewrites the text. |
| `tutorials/`: coverage, delivery, graph, palette, panes, reading, source-mode, split, sync, updates | 14 |  | 14 |  |  | 10/14 | These teach how to look, open and arrange. Where one writes a Note on the way, `dialogs` and `passages` prove that write. `sync` is one screen's variants. |
| **Total** | **876** | **44** | **822** | **1** | **9** | | |

## Moving a spec

1. `git mv` it to `cypress/component`, fix the import paths, run `npm run test:component -- <spec>`. Delete no e2e case before its component case passes.
2. What usually needs a change:
   - **Data made once in a `before`** is gone at the first test: each test has a new engine. Make it in a `beforeEach`, or give the files to `cy.restartEngine({ path: text })`.
   - **`cy.intercept` on the bridge** sees nothing: use `cy.answer(cmd, (args, real) => …)`, which can count, delay, fail or change an answer.
   - **`window.__devEmit`** is `cy.engineEvent(event, payload)`.
   - **`freshVaultEachTest` and `openFreshVault`** go: every test already has its own Vault. A second Vault beside it needs the real app.
   - **A file written by the test** is not noticed by itself, as in e2e: `cy.bridge("rescan")`, then `cy.engineEvent` if the page is open.
3. Break the component on purpose once and see the case fail.
4. Watch the time of `.github/workflows/components.yml`: three machines share the specs by the times in `cypress/component/durations.json`. Add the moved spec's time there, from the run's log. When a machine passes 25 minutes, add a fourth: the matrix and the `/3` in `components.yml` and `nightly-e2e.yml`.
5. Split a spec that takes more than about two minutes: specs run side by side, cases do not.
