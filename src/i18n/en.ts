import type { DistanceUnit, DocType, StopStatus } from "@/lib/api";

/** `s` ending a sentence: its full stop, unless it ends in one already ("av. n. è."). */
const stop = (s: string) => (s.endsWith(".") ? s : `${s}.`);

export const en = {
  app: "Synesis",
  demo_banner: "Demo: a sample vault in your browser. Nothing you write is kept.",
  demo_about: "About Synesis",
  demo_source: "Source code",
  demo_site: "https://synesis-app.vercel.app/",
  welcome_title: "Open a vault",
  welcome_body:
    "A vault is a folder of markdown files. It opens in Obsidian too.",
  open_folder: "Open folder…",
  create_folder: "Create new vault…",
  recent: "Recent vaults",
  search: "Search",
  search_placeholder: "Search notes, sources, verses…",
  new: "New",
  /** "New Note": its own string per type, because French agrees it with the type's gender. */
  new_type: {
    note: "New Note",
    clipping: "New Clipping",
    composition: "New Composition",
    source: "New Source",
    book: "New Book",
    chapter: "New Chapter",
    verse: "New Verse",
    place: "New Place",
    character: "New Person",
    concept: "New Concept",
    event: "New Event",
    journey: "New Journey",
    translation: "New Translation",
    artifact: "New Artifact",
    dashboard: "New Dashboard",
    other: "New document",
  },
  types: {
    note: "Note",
    clipping: "Clipping",
    composition: "Composition",
    source: "Source",
    book: "Book",
    chapter: "Chapter",
    verse: "Verse",
    place: "Place",
    character: "Person",
    concept: "Concept",
    event: "Event",
    journey: "Journey",
    translation: "Translation",
    artifact: "Artifact",
    dashboard: "Dashboard",
    other: "Other",
  },
  types_plural: {
    note: "Notes",
    clipping: "Clippings",
    composition: "Compositions",
    source: "Sources",
    book: "Books",
    chapter: "Chapters",
    verse: "Verses",
    place: "Places",
    character: "People",
    concept: "Concepts",
    event: "Events",
    journey: "Journeys",
    translation: "Translations",
    artifact: "Artifacts",
    dashboard: "Dashboards",
    other: "Other",
  },
  scripture: "Scripture",
  hebrew_aramaic: "Hebrew-Aramaic Scriptures",
  greek: "Christian Greek Scriptures",
  views: {
    home: "Home",
    editor: "Editor",
    graph: "Graph",
    library: "Library",
    clippings: "Clippings",
    map: "Map",
    timeline: "Timeline",
    coverage: "Coverage",
    "family-tree": "Family tree",
    dashboards: "Dashboards",
    settings: "Settings",
  },
  /** `mod` is the platform's zoom key: "⌘" on a Mac, "Ctrl" elsewhere. */
  timeline_hint: (mod: string) =>
    `Events and dated Subjects along the Bible's chronology. Scroll for the rows, Shift + scroll or drag to move through the years, ${mod} + scroll or pinch to zoom, click a Subject or an Event to pick it, double-click to open, double-click an empty spot to add an Event there.`,
  /** Shown once per Device, at the first plain wheel over the Timeline. */
  tl_wheel_hint: (mod: string) =>
    `To zoom, hold ${mod} while you scroll, or pinch. Shift + scroll moves through the years.`,
  tl_wheel_hint_close: "Got it",
  /** The focused Timeline's name, with its keys. */
  tl_plot_label:
    "Timeline: ← → move through the years, ↑ ↓ scroll the rows, + − zoom, 0 fits all",
  no_timeline:
    "Nothing dated yet. Create an Event, or give a Person a born / died Date.",
  zoom_in: "Zoom in",
  zoom_out: "Zoom out",
  zoom_fit: "Fit all",
  zoom_to_these: "Zoom to these",
  /**
   * The Timeline's curved arrow: the years on screen before the last move or
   * zoom, never another page (the page's Back is `back`, spec #580).
   */
  tl_undo: "Undo zoom or move",
  /** The written range's count: `n` is already formatted in the app language. */
  tl_range_years: (n: string, count: number) => `${n} year${count === 1 ? "" : "s"}`,
  tl_strip_label:
    "Overview strip: drag the window to move through the years, drag its edges to zoom, click elsewhere to centre the view there",
  /** `from` and `to` are the drawing limits, written as the axis writes years. */
  tl_outside: (n: string, count: number, from: string, to: string) =>
    `${n} Date${count === 1 ? "" : "s"} outside ${from} – ${to}`,
  tl_outside_title: (from: string, to: string) =>
    `Not drawn: the Timeline only runs from ${from} to ${to}, and each Date stays as written. Open its page to see or correct it.`,
  tl_filter: "Filter",
  tl_filter_types: "Kinds",
  tl_filter_tags: "Tags",
  tl_filter_props: "Dates",
  /** The filter row (PLAN §53): Display holds the two options that are not filters. */
  tl_display: "Display",
  tl_period_use_view: "Use the years on screen",
  tl_filter_no_choices: "Nothing to choose from yet",
  tl_filter_active: "Active filters",
  /** An active filter, written out in the row: a kind turned off, the title filter, the hidden Subjects. */
  tl_active_kind: (kinds: string) => `${kinds} hidden`,
  tl_active_title: (q: string) => `Only matches for “${q}”`,
  tl_active_hidden: (n: string, _count: number) => `${n} hidden`,
  tl_search_open: "Open search",
  tl_search_close: "Close search",
  /** The Timeline's search (PLAN §53): it goes to a match and hides nothing. */
  tl_search: "Search",
  tl_search_label: "Search Subjects and Events",
  tl_search_none: (q: string) => `No Subject or Event matches “${q}”`,
  /** The last option: the title filter, set on purpose. */
  tl_search_only: (q: string) => `Show only matches for “${q}”`,
  /** The matches past those listed. */
  tl_search_more: (n: string, count: number) =>
    `${n} more match${count === 1 ? "" : "es"}: type more of the title`,
  /** A match the filters leave out; choosing it shows it all the same. */
  tl_search_filtered: "Filtered off",
  tl_search_hidden: "Hidden",
  tl_search_undrawn: "No Date the Timeline can show: opens its Hub",
  /** A Subject with no Date of its own, on the Timeline by its Events. */
  tl_search_by_events: "Shown by its Events",
  tl_filter_in_view: "Only what's on screen",
  /** A Timeline section folded to its title: its kind and how many Subjects it holds. */
  tl_section_folded: (kind: string, n: string) => `${kind} · ${n}`,
  tl_section_fold: (kind: string) => `Fold ${kind}`,
  tl_section_unfold: (kind: string) => `Unfold ${kind}`,
  /** More Events too close together to list their titles, under the Events Lane (spec #384). */
  tl_event_count: (n: string) => `${n} Events`,
  /** What a screen reader hears on that count: the count as shown, then the Events. */
  tl_event_count_label: (count: string, names: string) => `${count}: ${names}`,
  tl_filter_event_lines: "Event lines",
  tl_lane_hide: (name: string) => `Hide ${name}`,
  /** The picked Subject's Lane (CONTEXT.md, Pick), pinned under the Events Lane. */
  tl_pick_label: (name: string) => `Picked: ${name}`,
  tl_pick_close: (name: string) => `Close ${name}`,
  /** The picked Lane's actions (#449); Hide reads `tl_lane_hide` to a screen reader. */
  tl_pick_hub: "Open Hub",
  tl_pick_zoom: "Zoom to its years",
  tl_pick_hide: "Hide",
  /** The picked Event's card (spec #445). */
  tl_event_label: (name: string) => `Picked Event: ${name}`,
  tl_event_previous: "Previous",
  tl_event_next: "Next",
  tl_event_place: "Place",
  tl_event_characters: "People",
  tl_event_alive: "Alive then",
  /** An age at the Event, in whole years; `about` when a Date used is not sure. */
  tl_event_age: (n: string, about: boolean) => (about ? `about ${n}` : n),
  /** An age a range leaves open (#659): from `low` to `high`, or up to `high` when `low` is null (not yet born, or newborn). */
  tl_event_age_range: (low: string | null, high: string) => (low == null ? `up to ${high}` : `${low} to ${high}`),
  /** Someone the ranges leave perhaps alive, perhaps not, with their age if alive. */
  tl_event_perhaps: (age: string) => `perhaps, ${age}`,
  tl_event_alive_none: "No Person with a Born and a Died Date was alive then.",
  tl_event_alive_all: (n: string) => `Show all ${n}`,
  /** A Cluster as a screen reader hears it: how many, then each member's title and Date. */
  tl_cluster_label: (n: number, names: string) => `${n} together: ${names}`,
  tl_hidden_lanes: "Hidden Lanes",
  tl_hidden_show: "Show",
  tl_hidden_show_name: (name: string) => `Show ${name}`,
  tl_hidden_show_all: "Show all",
  tl_hidden_matches: (n: number) =>
    n === 1 ? "1 matching Lane is hidden." : `${n} matching Lanes are hidden.`,
  tl_filter_clear: "Clear filters",
  tl_filtered_empty:
    "No Lane matches the filters. Clear them, or widen the view.",
  tl_open_in_timeline: "Open in Timeline",
  period: "Period",
  period_from: "From",
  period_to: "To",
  period_undated: (n: number) => `${n} undated not shown`,
  period_places: "Places",
  period_places_search: "Find a Place",
  period_places_none: "No Place matches",
  period_remove: (name: string) => `Remove ${name}`,
  /** A Place's card on the Map (PLAN §48): a click on its pin opens it. */
  map_card_events: "Events",
  map_card_characters: "People",
  map_card_journeys: "Journeys",
  map_card_books: "Books",
  /** `n` is `count` formatted in the app's language. */
  map_card_mentions: (count: number, n: string) => (count === 1 ? "Mentioned in 1 document" : `Mentioned in ${n} documents`),
  map_card_more: (n: string) => `Show ${n} more`,
  map_card_tie: {
    lived: (at: string | null) => (at ? `Lived in ${at}` : "Lived here"),
    born: (date: string | null, at: string | null) => (at ? `Born in ${at}` : "Born here") + (date ? ` · ${date}` : ""),
    died: (date: string | null, at: string | null) => (at ? `Died in ${at}` : "Died here") + (date ? ` · ${date}` : ""),
    /** After an Event's name on a region's card: the Place inside it. */
    in: (at: string) => `in ${at}`,
  },
  map_card_open_hub: "Open Hub",
  map_card_hidden: "Hidden by a filter, shown while this card is open",
  map_card_close: (name: string) => `Close ${name}`,
  /** Measuring on the Map (spec #562): from a Place's card to another pin or any point. */
  map_card_measure: "Measure from here",
  map_measure: "Measure",
  map_measure_help: (from: string) => `Choose another Place or any point on the Map to measure from ${from}.`,
  /** What the line joins; `to` is null for a point that is not a Place. */
  map_measure_between: (from: string, to: string | null) => (to ? `${from} to ${to}` : `${from} to the point chosen`),
  /** `d` is the distance as `map_follow_km` or `map_follow_mi` says it. */
  map_measure_distance: (d: string) => `${d} in a straight line`,
  map_measure_higher: (m: string) => `${m} m higher`,
  map_measure_lower: (m: string) => `${m} m lower`,
  map_measure_level: "At the same height",
  map_measure_close: "Stop measuring",
  /** Another of the Place's possible sites, a hollow mark while its card is open (#417): what it is read out as. */
  map_site_label: (site: string, place: string) => `${site}, a possible site of ${place}`,
  /** On the card, once one of those marks is clicked: nothing changes from the Map. */
  map_card_site: (site: string) => `${site} is a possible site. The main site is chosen on the Place's page.`,
  /** On the card: how many of those marks are off the Map's view (`n` formatted); the Map does not move to them. */
  map_card_sites_away: (count: number, n: string) =>
    count === 1 ? "1 other possible site is off screen" : `${n} other possible sites are off screen`,
  /** A Cluster on the Map (PLAN §48): its lead's name and how many others; `n` formatted. */
  map_cluster_name: (lead: string, n: string) => `${lead} +${n}`,
  /** What a Cluster is read out as: what it shows ("Jerusalem +3"), then every Place it stands for. */
  map_cluster_label: (name: string, names: string) => `${name}: ${names}`,
  /** The list a Cluster opens at the closest zoom, where its pins still overlap. */
  map_cluster_list: (lead: string) => `Places together with ${lead}`,
  map_cluster_close: "Close the list",
  /** A Cluster's one Event mark, in a Period: how many Events its Places have (`n` formatted), `name` the Cluster's ("Jerusalem +3"). */
  map_cluster_events_label: (count: number, n: string, name: string) => `${count === 1 ? `${n} Event` : `${n} Events`} at ${name}`,
  /** The list that mark opens: each Event with its Place. */
  map_cluster_events_list: (name: string) => `Events at ${name}`,
  /** The height read from the bundled terrain, `metres` already formatted; "about" as the data is approximate. */
  map_card_height: (metres: string, side: "above" | "below") =>
    side === "above" ? `about ${metres} m above sea level` : `about ${metres} m below sea level`,
  period_slider: "Period slider",
  period_slider_from: "Start of the Period",
  period_slider_to: "End of the Period",
  period_slider_middle: "Move the Period",
  period_slider_close: "Close the slider",
  tl_mini_events: "Events",
  // The Timeline's axis labels. A Date's written era words come from the
  // engine (`date_words`), not from here.
  bce: "BCE",
  ce: "CE",
  outline: "Outline",
  backlinks: "Backlinks",
  no_backlinks: "Nothing links here yet.",
  backlink_mentions: (n: number) => `${n} mention${n === 1 ? "" : "s"}`,
  backlink_expand: "Show every mention",
  backlink_collapse: "Hide the mentions",
  via_more: (n: number) => `+${n}`,
  unlinked_mentions: "Unlinked mentions",
  unlinked_mentions_hint:
    "Documents that write this name without linking it. Documents that already link it are listed under Backlinks.",
  no_unlinked_mentions: "Nothing writes this name without linking it.",
  link_mention: "Link",
  link_moved: "Those words have changed since the list was built.",
  link_all: "Link all",
  link_all_title: (n: number) =>
    `Link ${n} document${n === 1 ? "" : "s"}?`,
  link_all_body:
    "The first mention in each of these documents becomes a link. Their text is not otherwise changed.",
  linked_toast: (n: number) =>
    `Linked ${n} document${n === 1 ? "" : "s"}.`,
  linked_skipped: (n: number) =>
    `${n} skipped: changed on disk since it was indexed.`,
  /** Merging two Places into one (ADR 0032). */
  merge: {
    action: "Merge with another Place…",
    title: "Merge with another Place",
    intro:
      "One page is kept. It takes the other's text after its own, its names as Aliases, its Tags and the Properties it lacks. The other page is deleted.",
    other: "The other Place",
    search: "Search your Places",
    keep: "Page to keep",
    keep_this: (title: string) => `Keep ${title}`,
    values: "Both pages set these differently. Choose the value to keep:",
    location: "Location",
    files: (n: number) => (n === 1 ? "1 file will change" : `${n} files will change`),
    change_kept: "Takes the other page's text and names",
    change_removed: "Deleted",
    change_links: "Its links follow the kept page",
    loading: "Gathering the files that will change…",
    confirm: "Merge",
    done: (other: string, kept: string) => `Merged ${other} into ${kept}.`,
    failed: (e: string) => `Nothing was merged: ${e}`,
    partly: (files: string[], e: string) =>
      `The merge failed, and these files could not be put back as they were: ${files.join(", ")}. Check them before you merge again. ${e}`,
    refused: (page: string, property: string) =>
      `These pages cannot be merged as they are written: the Merge cannot rewrite the Property “${property}” of ${page} so that it reads back. Correct it by hand in that page's frontmatter, then try again.`,
    undone_skipped: (names: string[]) =>
      `Undone, except what changed since the merge: ${names.join(", ")}.`,
    undone_failed: (names: string[]) => `These files could not be put back: ${names.join(", ")}.`,
    other_site: "The position not chosen stays on the page as a possible site.",
  },
  undo: "Undo",
  undone: "Undone.",
  unlinked_more: (n: number) => `Showing the first 200 of ${n}.`,
  linkables: "Linkable names",
  linkables_hint:
    "Subjects and Sources this document names without linking. Linking one inserts a link and leaves the words as they are.",
  no_linkables: "No unlinked names in this document.",
  linkable_count: (n: number) => `${n}×`,
  /** Bible places the document names that the Vault does not hold (PLAN §51). */
  named_places: "Bible places",
  named_places_hint: "Bible places this document names that your Vault does not hold yet.",
  named_places_more: (n: number) => `Show ${n} more`,
  named_places_fewer: "Show fewer",
  named_place_make: (name: string) => `Make the Place ${name} and link it`,
  named_place_pick: "More than one Bible place has this name. Pick one:",
  named_place_hide: (name: string) => `Hide ${name} in this Vault`,
  named_place_hidden: (name: string) => `${name} hidden for this Vault`,
  named_place_hide_failed: (name: string, error: string) => `Could not hide ${name}: ${error}`,
  named_place_show_failed: (name: string, error: string) => `Could not show ${name} again: ${error}`,
  named_places_hidden: (n: string) => `Hidden names (${n})`,
  named_place_show_again: "Show again",
  named_place_show: (name: string) => `Show again: ${name}`,
  ambiguous_pick: "More than one page goes by this name. Pick one:",
  ambiguous_titles: "Ambiguous titles",
  /** Places that look like the same one, in the list of shared titles (spec #486). */
  duplicates: {
    heading: "Places that look like one",
    none: "No duplicates",
    merge: "Merge",
    not_same: "Not the same",
    merge_label: (a: string, b: string) => `Merge ${a} and ${b}`,
    not_same_label: (a: string, b: string) => `${a} and ${b} are not the same`,
  },
  via: "via",
  inferred: "inferred",
  dates: "Dates",
  events: "Events",
  no_events: "No Event names this page yet.",
  ties_characters: "People here",
  ties_places: "Places",
  tie_lifelong: "Whole life",
  // Where an Event shows (ADR 0028): the line on its Hub, above the switch.
  event_shows_everyone: "Shown on everyone's timeline",
  event_shows_only: (names: string[]) =>
    names.length === 1
      ? `Shown on ${names[0]}'s timeline only`
      : `Shown on the timelines of ${new Intl.ListFormat("en").format(names)} only`,
  event_shows_failed: "Could not save where this Event shows",
  /**
   * A Hub's tie sections (spec #362): an Event's Place and its Characters,
   * each with a picker that searches pages and creates what is missing. Shared by every tie section;
   * the words naming one kind of page are per section.
   */
  ties_edit: {
    add_place: "Add Place",
    change_place: "Change Place",
    search_places: "Search Places or Bible places…",
    create_place: (name: string) => `Create Place “${name}”`,
    not_a_place: "Not a Place",
    add_character: "Add Person",
    search_characters: "Search People…",
    create_character: (name: string) => `Create Person “${name}”`,
    not_a_character: "Not a Person",
    /** An entry written as a plain name: the engine ties only what a link names. */
    not_a_link: "Not a link to a page",
    no_page: "No page by this name",
    remove: (name: string) => `Remove ${name}`,
    /** Why Add cannot write: the value is left as it is, editable under Properties. */
    unreadable: (property: string) =>
      `${property} is written in a form the app cannot change without risk. Edit it under Properties.`,
    save_failed: "Could not save this change",
    /** On a Place's Hub, why Add Character or × wrote nothing: that Character's `places` is left as it is. */
    places_unreadable: (character: string) =>
      `${character}'s Places are written in a form the app cannot change without risk. Edit them on ${character}'s page.`,
    /** Under a `born_place` / `died_place` row in Properties: why it is not beside its Date. */
    life_place_unread: "Not one link to a Place, so it is not shown beside its Date.",
    // A Character's or a Place's Events on its Hub (spec #363).
    add_event: "Add Event",
    search_events: "Search Events…",
    /** The picker's row for a name that matches no Event: it opens the short form. */
    new_event: (name: string) => `New Event “${name}”…`,
    event_form: "New Event",
    event_create_failed: (detail: string) => `Could not create this Event: ${detail}`,
    // A Date on a Character turned into an Event (spec #355).
    /** On each Date of a Character but Born and Died: opens the short form, filled in from the Date. */
    turn_into_event: "Turn into an Event",
    turn_into_event_label: (date: string) => `Turn ${date} into an Event`,
    /** The Event was written, but removing the Date from the Character failed. */
    date_kept: (date: string, character: string) =>
      `The Event was created, but the Date “${date}” is still on ${character}.`,
    /** A row's ×: this page leaves the Event; the Event itself stays. */
    leave_event: (event: string) => `Take this page out of ${event}`,
    /** On a Place's Hub, an Event that already has another Place: shown in Add Event, not offered. */
    event_elsewhere: (place: string) => `Not available: in ${place}`,
    /** On a Place's Hub, why picking an Event wrote nothing: its Place names another page, or a name with no page, and is never replaced. */
    event_has_place: "This Event already has a Place",
    /** Why Add Event or a row's × wrote nothing: that Event's Property (Characters, Place) is left as it is. */
    event_unreadable: (event: string, property: string) =>
      `The app cannot change ${property} in ${event} without risk, as it is written. Edit ${event}'s page instead.`,
  },
  /** A Character's Hub, Relations section (CONTEXT.md, Relation; PLAN §32). */
  relations: {
    title: "Relations",
    /** "mentor:" on the Character naming the other; the label is the Property's own word. */
    named: (label: string) => `${label}:`,
    /** "mentor of:" on the Character named. */
    named_by: (label: string) => `${label} of:`,
  },
  /** A Character's Hub, Family section (ADR 0024). */
  family: {
    title: "Family",
    father: "Father",
    mother: "Mother",
    spouses: "Spouses",
    children: "Children",
    siblings: "Siblings",
    /** Those this Character descends from, the generations between unknown (ADR 0027). */
    ancestors: "Ancestors",
    /** Those naming this Character among their ancestors. */
    descendants: "Descendants",
    /** An empty Father or Mother slot. */
    not_named: "Not named",
    /** Children grouped under the other parent each names. */
    with_other: (name: string) => `With ${name}`,
    mother_not_named: "Mother not named",
    father_not_named: "Father not named",
    /** Siblings grouped by the parents they share. */
    through: (names: string) => `Through ${names}`,
    and: " and ",
    warn_not_character: (property: string, target: string) =>
      `${property} names ${target}, which is not a Person. It is left out of the family.`,
    warn_two_values: (property: string, targets: string) =>
      `${property} holds more than one link (${targets}). A Person has only one, so neither is shown.`,
    warn_cycle: (path: string) =>
      `This Person is their own ancestor: ${path}. Those ties are left out of the family.`,
    /** An `ancestors` link closing a circle: only that link is left out (ADR 0027). */
    warn_cycle_ancestor: (path: string, ancestor: string) =>
      `This Person would be their own ancestor: ${path}. ${ancestor} is left out of their ancestors; father and mother stay.`,
    // Editing (#152).
    /** An empty Father or Mother slot's button, opening the Character picker. */
    choose: "Choose…",
    choose_father: "Choose the father",
    choose_mother: "Choose the mother",
    clear_father: "Clear the father",
    clear_mother: "Clear the mother",
    add_spouse: "Add spouse",
    add_child: "Add child",
    remove_spouse: (name: string) => `Remove ${name} from the spouses`,
    /** Add ancestor writes this Character's `ancestors`; Add descendant the picked Character's (#350). */
    add_ancestor: "Add ancestor",
    add_descendant: "Add descendant",
    remove_ancestor: (name: string) => `Remove ${name} from the ancestors`,
    /** A Kinship value with something the app cannot write back unchanged: nothing is written. */
    unsafe_value: (property: string, character: string) =>
      `${character}’s ${property} holds something Synesis cannot write back unchanged, so nothing was written. Edit it in the file.`,
    /** The Character picker's search box. */
    search: "Search People…",
    /** The picker's row when no Character has the typed name. */
    create_character: (name: string) => `Create Person “${name}”`,
    /** Add child, the first time: which parent this Character is. */
    role_question: (parent: string, child: string) => `Is ${parent} the father or the mother of ${child}?`,
    refused_father: (child: string, existing: string) =>
      `${child} already has a father: ${existing}. Nothing was written.`,
    refused_mother: (child: string, existing: string) =>
      `${child} already has a mother: ${existing}. Nothing was written.`,
    /** A Father, Mother or Spouse change the file did not take. */
    save_failed: "The change could not be saved. It is kept here and will be saved with your next edit.",
  },
  /** The Family tree view (PLAN §32). */
  family_tree: {
    counts: (people: number, families: number) =>
      `${people} ${people === 1 ? "Person" : "People"} · ${families} ${families === 1 ? "family" : "families"}`,
    /** A person's box, for a screen reader: it opens their card. */
    person: (name: string) => `${name}: show the card`,
    /** The Command and the Hub's button (#155). */
    show_in: "Show in Family tree",
    focus_title: (name: string) => `Family tree: ${name}`,
    up: "Ancestors",
    down: "Descendants",
    all: "All",
    everyone: "Everyone",
    focus_here: "Focus here",
    open_hub: "Open Hub",
    born: (date: string) => `born ${date}`,
    died: (date: string) => `died ${date}`,
    search: "Find a Person",
    search_none: "No one by that name in this tree.",
    /** Read out by a screen reader as the search's matches change. */
    search_count: (n: number) => (n === 1 ? "1 match" : `${n} matches`),
    no_kin: (name: string) =>
      `${name} has no kin yet. Name their father, mother or spouses under Family on their Hub, and their family is drawn here.`,
    gone: "This Person is no longer in the Vault.",
    empty: "No Person has kin yet. Name a Person's father, mother or spouses under Family on their Hub, and their family is drawn here.",
    empty_tutorial: "Show me how",
    load_failed: "The Family tree could not be read from the Vault.",
    draw_failed: "The family tree could not be drawn.",
    retry: "Try again",
  },
  start: "Start",
  end: "End",
  versions: "Versions",
  versions_hint:
    "Named moments of this Composition. Open one to compare with the current text or restore it.",
  no_versions: "No Version saved yet.",
  save_version: "Save version",
  version_label_placeholder: "As delivered, 2026-09-20",
  browse_history: "Browse history",
  no_history: "No history yet.",
  history_point: (ops: number) => `${ops} change${ops === 1 ? "" : "s"}`,
  open_version: "Open",
  delete_version: "Delete version",
  restore_version: "Restore this text",
  version_diff_hint:
    "Lines the Version has that the current text lacks are marked −; lines added since are marked +.",
  version_same: "Identical to the current text.",
  properties: "Properties",
  add_property: "Add property",
  remove_property: "Remove property",
  property_type: "Property type",
  property_types: {
    text: "Text",
    number: "Number",
    date: "Date (Bible)",
    calendar: "Calendar date",
    link: "Link",
    list: "List",
    checkbox: "Checkbox",
  },
  /**
   * What a built-in Property is called, keyed by its name in the front matter.
   *
   * The name in the file never changes — the vault stays Obsidian-compatible
   * (ADR 0003) and a file written here opens the same on a Device in another
   * language. Only the label does. A Property the user invented has no entry:
   * the app did not name it and cannot translate it, so `propertyLabel`
   * humanizes its name instead (`reign_start` → "Reign start").
   *
   * Every name in `BUILTIN` (crates/engine/src/properties.rs) belongs here; a
   * Vitest test fails when one is missing, because TypeScript cannot check it
   * — Property names reach the UI as runtime strings, not as a union.
   */
  property_labels: {
    aliases: "Also known as",
    ancestors: "Ancestors",
    bible_place: "Bible place",
    border: "Border",
    born: "Born",
    born_place: "Birthplace",
    carries: "Carries",
    characters: "People",
    cover: "Cover",
    created: "Created",
    // A Source's own date, not the calendar word: "published" is what the user
    // is being asked for.
    date: "Published",
    died: "Died",
    died_place: "Place of death",
    duration: "Duration (minutes)",
    end: "End",
    father: "Father",
    // An Artifact's facts (ADR 0038): when it was found, as text, and where.
    found: "Found",
    found_at: "Found at",
    holds: "Holds",
    kept_at: "Kept at",
    kind: "Kind",
    language: "Language",
    lat: "Latitude",
    locator: "Locator",
    lon: "Longitude",
    made: "Made",
    made_at: "Made at",
    made_from: "Made from",
    modern_name: "Modern name",
    mother: "Mother",
    occasion: "Occasion",
    on_all_timelines: "Show on everyone's timeline",
    original_text: "Original-language text",
    parent: "Part of",
    place: "Place",
    places: "Places",
    possible_sites: "Other possible sites",
    site_certainty: "How sure the site is",
    source: "Source",
    sources: "Sources",
    spouses: "Spouses",
    start: "Start",
    url: "URL",
  },
  /**
   * A built-in Property a page calls by another name, by the page's type:
   * `cover` is a Source's Cover, but an Artifact's main picture (spec #668).
   * Read through `propertyLabel(name, t, type)`.
   */
  property_labels_by_type: {
    artifact: { cover: "Picture" },
  } as Partial<Record<DocType, Record<string, string>>>,
  date_placeholder: "c. 1513 BCE",
  /** A calendar date field's placeholder: the ISO form a pick writes. */
  calendar_placeholder: "YYYY-MM-DD",
  /** The Date picker beside a Date field. */
  calendar_picker: {
    open: "Pick a day",
    today: "Today",
    clear: "Clear",
  },
  date_picker: {
    open: "Pick a Date",
    /** The three-way choice of how sure a Date is (ADR 0025). */
    certainty: "Certainty",
    exact: "Exact",
    approximate: "Approximate (c.)",
    guess: "Guess (?)",
    year: "Year",
    year_invalid: "Year must be 1 or more",
    /** Opened on a range, which the picker cannot show (ADR 0036). */
    range: "This Date is a range. Picking a year replaces it.",
    era: "Era",
    month: "Month",
    day: "Day",
    no_month: "No month",
    no_day: "No day",
    calendar: "Calendar",
    civil: "Civil",
    hebrew: "Hebrew",
  },
  add_date: "Add Date",
  add_lifespan: "Add lifespan",
  add_span: "Add Span",
  add_date_half: (label: string) => `Add ${label}`,
  add_date_named: "Date…",
  date_name_placeholder: "Name, e.g. anointed",
  date_name_add: "Add",
  date_name_taken: (name: string, type: string) =>
    `“${name}” is already a ${type} Property in this vault. A name has one type everywhere; choose another.`,
  date_name_reserved: (name: string) =>
    `“${name}” is reserved and cannot be a Property.`,
  /**
   * Why a new Property name was refused (`checkNewProperty`): the name is
   * saved as typed (ADR 0026), so one YAML would read as syntax is refused.
   */
  property_name_errors: {
    contains: (what: string) =>
      `A Property name can’t contain ${what}: it would break the document’s properties.`,
    quoted: (char: string) => `“${char}”`,
    tab: "a tab",
    line_break: "a line break",
    starts: (char: string) =>
      `A Property name can’t start with “${char}”: it would break the document’s properties.`,
    value: (name: string) => `“${name}” reads as a value, not a name. Choose another.`,
  },
  date_precision: { year: "year", month: "month", day: "day" },
  /**
   * The line under a Date field when the Date is a range: one moment within
   * its years, not a Span (ADR 0036). `from` and `to` are the years, the era
   * after the first only when the range crosses eras.
   */
  date_range: {
    exact: (from: string, to: string) =>
      `One moment between ${from} and ${stop(to)} For a start and an end, use two Dates.`,
    approximate: (from: string, to: string) =>
      `Approximate: one moment between ${from} and ${stop(to)} For a start and an end, use two Dates.`,
    guess: (from: string, to: string) =>
      `A guess: one moment between ${from} and ${stop(to)} For a start and an end, use two Dates.`,
  },
  /** Why a Date field's value is not a Date, under the field as you type. */
  date_errors: {
    no_era: "Not a Date: no era. Add BCE or CE, as in “c. 1513 BCE”.",
    unknown_month: "Not a Date: unknown month. Write it like “14 Nisan 33 CE”.",
    range_of_days:
      "Not a Date: a range is of years or centuries, not days or months. Write one day, like “14 Nisan 33 CE”, or a range of years, like “180–100 BCE”.",
    backwards_range:
      "Not a Date: this range runs backwards. Put the earlier year first, as in “180–100 BCE”.",
    unreadable:
      "Not a Date the app can read. Write it like “c. 1513 BCE” or “14 Nisan 33 CE”.",
  },
  candidates: "Candidate material",
  candidates_hint:
    "Notes and Clippings sharing Tags or Passages with this Composition, not yet linked from it.",
  candidates_more: (shown: string, total: string) =>
    `Showing ${shown} of ${total}`,
  no_candidates:
    "Add Tags or Passages to this Composition to see related material.",
  used_material: "Used in this Composition",
  used_material_hint:
    "Shared material this Composition already links, embeds or tags.",
  board_diff: {
    added: "added",
    removed: "removed",
    moved: "moved",
    changed: "edited",
  },
  version_restores_board: "Restoring this Version restores the Diagram too.",
  board: "Diagram",
  board_tab_talk: "Talk",
  board_tab_board: "Diagram",
  board_tab_split: "Split",
  split_divider: "Resize talk and Diagram",
  split_command: "Split talk and Diagram",
  pane_open_other: "Open in other Pane",
  pane_close: "Close Pane",
  pane_swap: "Swap Panes",
  pane_divider: "Resize the Panes",
  /** Tabs (spec #642): what is open together in a Window, one shown at a time. */
  tab_new: "New tab",
  tab_open_new: "Open in new tab",
  tab_row: "Tabs",
  tab_close: "Close tab",
  /** The × on a tab, named after the tab it closes. */
  tab_close_named: (name: string) => `Close “${name}”`,
  tab_next: "Next tab",
  tab_previous: "Previous tab",
  window_open: "Open in new Window",
  reading_mode: "Reading mode",
  reading_mode_on: "Reading mode is on: nothing here can be edited. Unlock to write.",
  reading_unlock: "Unlock to edit",
  reading_locked: "Reading mode is on. Unlock to edit.",
  deliver: "Deliver",
  deliver_command: "Deliver this Composition",
  duplicate_command: "Duplicate as new Composition",
  /** The title a duplicated Composition starts with; renamed like any other. */
  copy_title: (title: string) => `${title} (copy)`,
  delivery_exit: "Exit",
  delivery_face: "Show",
  timer_start: "Start",
  timer_pause: "Pause",
  timer_reset: "Reset",
  timer_hint_duration: (m: number) => `${m} min`,
  timer_no_duration: "Add a duration Property to count down",
  text_smaller: "Smaller text",
  text_larger: "Larger text",
  screen_may_sleep: "This screen may go to sleep",
  board_empty:
    "Nothing on this Diagram yet. Add a note, or drag material in from the right.",
  board_note_empty: "Empty note",
  board_note_text: "Note text",
  board_add_note: "Add note",
  board_add_group: "Add group",
  board_group: "Group",
  board_group_label: "Group label",
  board_edge_label: "Edge label",
  board_draw_edge: "Draw a connection",
  board_resize: "Resize",
  board_mode_read: "Reading",
  board_mode_read_hint: "Click a card to open its document. Nothing moves.",
  board_mode_edit: "Arranging",
  board_mode_edit_hint:
    "Click to select, drag to move. Switch to Reading to open a document.",
  board_fit: "Fit to Diagram",
  board_zoom_in: "Zoom in",
  board_zoom_out: "Zoom out",
  board_color: "Colour",
  board_color_none: "No colour",
  board_missing: "Missing from the Vault",
  board_section_missing: "This section is gone; showing the opening instead",
  board_mentions: (n: number) => `${n} mention${n === 1 ? "" : "s"}`,
  board_material: "Material",
  board_material_hint:
    "Notes and Clippings sharing Tags or Passages with this Composition. Click to place one.",
  board_search: "Search the Vault",
  board_search_hint: "Click a result to place it on the Diagram.",
  board_add_material: "Place on the Diagram",
  placed_on_board: (label: string) => `Placed on the Diagram: ${label}`,
  board_already: "Already on the Diagram",
  board_on: "on the Diagram",
  board_selected: (n: number) => `${n} selected`,
  on_board: "On the Diagram",
  on_board_hint:
    "Material placed on this Composition's Diagram, not yet used in the talk.",
  boards: "Diagrams",
  boards_hint: "Compositions whose Diagram references this document.",
  add_to_board: "Add to the Diagram",
  board_export: "Export the Diagram",
  board_export_failed: "The Diagram could not be shown to export it.",
  board_not_saved: "Not saved",
  board_save_failed:
    "The Diagram could not be saved. Your change is kept here and will be saved with your next edit.",
  board_load_failed: "The Diagram could not be read from the Vault.",
  board_load_retry: "Try again",
  /** A Dashboard's own page (spec #614): its Edit toggle, introduction and cards. */
  dashboard: {
    /** The Dashboards line on a Source's or a Subject's page (spec #634). */
    about_title: "Dashboards",
    about_label: "Dashboards about this page",
    /** The Command that starts one from a Source's or a Subject's page (#638); the line's button reads `new_type.dashboard`. */
    new_about: "New Dashboard about this page",
    edit: "Edit",
    intro: "Introduction",
    intro_placeholder: "Write an introduction: what this study is about and what it gathers.",
    cards: "Cards",
    cards_unreadable: "This Dashboard's cards file could not be read. It is left as it is.",
    cards_retry: "Try again",
    save_failed: "This change could not be saved.",
    list_empty: "No Dashboards yet. A Dashboard gathers what you chose for one study, to open again later.",
    list_label: "Dashboards, the last used on this Device first",
    done: "Done",
    add_card: "Add card",
    cards_empty: "No cards yet. A card shows what you choose for this study.",
    kinds: { document: "Document", list: "List", map: "Map", timeline: "Timeline" },
    card_not_set_up: "This card shows nothing yet.",
    card_setup: "Set up",
    card_title: "Card title",
    card_move: "Move card",
    card_arrange: "Arrange card",
    card_resize: "Resize card",
    card_pin: "Pin card at the top",
    card_fold: "Card content",
    card_remove: "Remove card",
    card_removed: "Card removed.",
    cards_save_failed: "The cards could not be saved.",
    document_pick: "Find a page by its title",
    document_missing: (title: string) => `“${title}” is no longer in this Vault: it was deleted.`,
    document_missing_unnamed: "The page this card showed is no longer in this Vault: it was deleted.",
    /** The List card's Set up (spec #616). */
    list_setup: "What this card lists",
    list_hint: "Every kind of choice you make must match; with several Tags, any one of them is enough. A choice left empty narrows nothing.",
    list_source: "Source",
    list_source_pick: "Find a Source by its title",
    list_subject: "Subject",
    list_subject_pick: "Find a Place, Person, Concept, Event, Journey or Translation",
    list_tags: "Tags",
    list_no_tags: "No page carries a Tag yet.",
    list_kinds: "Kinds of page",
    list_save: "Show what matches",
    list_nothing: "Nothing matches this card's choices.",
    list_missing_source: (title: string) => `“${title}”, the Source this card lists from, is no longer in this Vault: it was deleted.`,
    list_missing_source_unnamed: "The Source this card listed from is no longer in this Vault: it was deleted.",
    list_missing_subject: (title: string) => `“${title}”, the Subject this card lists from, is no longer in this Vault: it was deleted.`,
    list_missing_subject_unnamed: "The Subject this card listed from is no longer in this Vault: it was deleted.",
    list_items: (name: string) => `What “${name}” lists`,
    card_move_up: "Move card up",
    card_move_down: "Move card down",
    card_shorter: "Make card shorter",
    card_taller: "Make card taller",
    /** Said after a card moved from the keyboard, on a computer. */
    card_place: (col: number, row: number) => `Column ${col}, row ${row}`,
    /** Said after a card was resized from the keyboard, on a computer. */
    card_size: (w: number, h: number) =>
      `${w} column${w === 1 ? "" : "s"} wide, ${h} row${h === 1 ? "" : "s"} tall`,
    /** Said after a card moved up or down, in one column. */
    card_position: (n: number, total: number) => `Card ${n} of ${total}`,
    /** Said after a card got shorter or taller, in one column. */
    card_height: (h: number) => `${h} row${h === 1 ? "" : "s"} tall`,
    /** A Map card's setup: its filters are its own, never the main Map's. */
    map_setup_hint: "Choose what this Map shows. Nothing chosen shows nothing.",
    map_journeys_none: "No Journey in this Vault yet.",
    map_empty: "Nothing matches this card's filters.",
    map_placeless: (name: string) => `${name} has no Place that can be drawn on the Map.`,
    map_tap_to_move: "Tap to move the map",
    map_click_to_move: "Click to move the map",
    map_drawing: "Drawing the map…",
    map_not_drawn: "This map could not be drawn here.",
    enlarge: "Enlarge",
    enlarged_close: "Close",
    /** Shared by Map and Timeline cards. The line of a card's chosen filters. */
    chosen: "Chosen filters",
    characters_search: "Find a Person",
    characters_none: "No Person matches.",
    /** Back to everything a card shows. */
    fit_all: "Show everything",
    map_keep_view: "Keep this view",
    map_view_hint: "Move the map, then keep the view it opens on.",
    /** A Timeline card's setup (spec #628): its filters are its own, never the main Timeline's. */
    timeline_setup_hint: "Choose what this Timeline shows. Nothing chosen shows nothing.",
    timeline_title: "Title contains",
    timeline_title_placeholder: "Part of a title",
    timeline_drawing: "Drawing the Timeline…",
    timeline_empty: "Nothing matches this card's filters.",
    timeline_out_of_view: "Nothing this card shows is in these years.",
    timeline_tap_to_move: "Tap to move the Timeline",
  },
  reading_trail: "Reading trail",
  no_trail: "Nothing cited from this Source yet.",
  child_sources: "Contains",
  unresolved: "Unresolved links",
  create_page: "Create page",
  open_page: "Open page",
  mentions_count: (n: number) => `${n} mention${n === 1 ? "" : "s"}`,
  nothing_written: "Nothing written about this verse yet.",
  title: "Title",
  create: "Create",
  cancel: "Cancel",
  save: "Save",
  delete: "Delete",
  rename: "Rename",
  confirm_delete: (t: string) =>
    `Delete “${t}”? The file is removed from the vault.`,
  quick_capture: "Quick capture",
  quick_capture_hint: "Jot the thought. A Note is created with today’s date.",
  quick_capture_box: "Quick capture text",
  clipping_text: "Clipped text",
  clipping_url: "URL",
  fetch_metadata: "Fetch",
  source: "Source",
  source_new: "New Source from URL",
  source_existing: "Existing Source",
  locator: "Locator (paragraph, page, timestamp)",
  kind: "Kind",
  cover: "Cover",
  cover_choose: "Choose a picture…",
  cover_save_copy: "Save a copy",
  cover_on_create: "Saved into the vault when this Source is created",
  cover_saved: "Saved to the vault",
  cover_remove: "Remove",
  library_empty: "No Sources yet. Add a book, a magazine or a video and it will stand here.",
  clippings_hint:
    "Every Clipping you have kept, newest first. The Library asks what you have read; this asks where a quote came from.",
  clippings_empty:
    "No Clippings yet. Keep a passage from a Source and it will appear here.",
  clippings_filter_source: "Source",
  clippings_all_sources: "Every Source",
  shelf_unshelved: "Unshelved",
  shelf_unshelved_hint:
    "These need filing: a kind the app does not know, or a part whose parent is missing.",
  add_child: "Add a part",
  add_child_to: (n: string) => `Add a part to ${n}`,
  add_child_placeholder: "Title, then Enter",
  add_many_confirm: (n: number) => `Create ${n} Sources?`,
  add_many_hint: "Paste a list of titles to create them all at once.",
  create_named: (n: string) => `Create “${n}”`,
  /** The Source picker's last row when a Source already has the title typed. */
  create_another_named: (n: string) => `Create another “${n}”`,
  /** The Source picker's second line: where a Source sits, its parents joined by › (spec #324). */
  source_within: (parents: string) => `in ${parents}`,
  /** The Source picker's button that takes the chosen Source back. */
  source_clear: "Clear the Source",
  /** A Note's `source` Property: the button that empties it, leaving the picker to choose again (spec #326). */
  source_remove: "Remove",
  /** A `source` Property naming something that is not a Source (a Character, a page never written). */
  not_a_source: "Not a Source in this Vault",
  /** A picker's row for a document with the typed name that cannot be chosen here. */
  picker_excluded: "Not available here",
  child_count: (n: number) => (n === 1 ? "1 part" : `${n} parts`),
  scroll_left: "Scroll left",
  scroll_right: "Scroll right",
  /** A Translation's page (spec #685). */
  translation: {
    /** The type line of a Translation marked as an original-language text. */
    original_text: "Original-language text",
    language: "Language",
    language_placeholder: "Latin, Hebrew and Aramaic…",
    original_text_hint: "A text in the languages the Bible was written in, such as the Masoretic Text.",
  },
  /** An Artifact's page (spec #667): its kind and its facts. */
  artifact: {
    kind_none: "No kind",
    kinds: {
      manuscript: "Manuscript",
      inscription: "Inscription",
      seal: "Seal",
      coin: "Coin",
      object: "Object",
    },
    /** The sidebar's groups of Artifacts, one per kind in use (spec #669). */
    kind_groups: {
      manuscript: "Manuscripts",
      inscription: "Inscriptions",
      seal: "Seals",
      coin: "Coins",
      object: "Objects",
    },
    /** The last group: no kind, or a word that is not one of the five. */
    kind_group_none: "Without a kind",
    /** The button of an empty fact. */
    add: "Add",
    /** Its accessible name: the button says "Add" under the fact's name. */
    add_fact: (fact: string) => `Add ${fact}`,
    edit_fact: (fact: string) => `Edit ${fact}`,
    done: "Done",
    /** On the page, `url` is its web address. */
    url: "Web address",
    open_url: "Open the web address",
    /** Its button, pressed on an address that is not a web page's. */
    url_not_web: "Only an address that starts with https:// or http:// opens in the browser.",
    found_placeholder: "1947",
    kept_at_placeholder: "Israel Museum, Jerusalem",
    url_placeholder: "https://…",
    holds_hint: "One thing per line, such as Isaiah or Exodus 20:2–17.",
    /** Beside a line of Holds that is not a Passage, kept as typed. */
    holds_unread: "Not read as a Passage",
    /** Its main picture, `cover` on disk, across the top of its page (spec #668). */
    picture: {
      add: "Add a picture",
      change: "Change the picture",
      remove: "Remove the picture",
      device: "From this device",
      url_placeholder: "https://… the picture's web address",
      use: "Use",
      cancel: "Cancel",
      save_copy: "Save a copy",
      /** A stored picture the Vault does not hold (any more). */
      missing: (path: string) => `The picture ${path} is not in the Vault.`,
      /** A web picture that did not load: gone, blocked, or the Device offline. */
      unreachable: (url: string) => `The picture at ${url} could not be loaded. It may have moved, or you may be offline.`,
      not_saved: (why: string) => `The picture could not be saved: ${why}`,
      /** The picture on the page is a button that shows it full screen (ticket #676). */
      open_fullscreen: "Show the picture full screen",
    },
  },
  /** A Translation's Descent on its page (spec #686): Made from, and the Translations made from it. */
  descent: {
    made_from_empty: "Not made from another Translation yet.",
    made_from_it: "Translations made from it",
    made_from_it_empty: "Nothing made from it yet.",
    add: "Add Translation",
    /** Under Translations made from it: picking one writes this page into its Made from. */
    add_made_from_it: "Add a Translation made from it",
    /** Why adding a Translation made from it wrote nothing: that Translation's Made from is left as it is. */
    made_from_unreadable: (translation: string) =>
      `${translation}'s Made from is written in a form the app cannot change without risk. Edit it on ${translation}'s page.`,
    search: "Search Translations…",
    create: (name: string) => `Create Translation “${name}”`,
    /** A Made from link to the page itself, left out of the list; the file keeps it. */
    self_link: (title: string) => `Made from names ${title}, this Translation itself. It is left out.`,
    /** A Made from link to a page of another type, left out of the list. */
    not_a_translation: (title: string) => `Made from names ${title}, which is not a Translation. It is left out.`,
  },
  /** Carries (spec #688): the Translations an Artifact carries, and on a Translation's page the Artifacts that carry it. */
  carries: {
    add: "Add Translation",
    /** Beside a Carries link to a page of another type. */
    not_a_translation: "Not a Translation",
    carried_by: "Artifacts that carry it",
    carried_by_empty: "No Artifact carries it yet.",
  },
  kinds: {
    article: "Article",
    video: "Video",
    book: "Book",
    chapter: "Chapter",
    talk: "Talk",
    periodical: "Periodical",
    issue: "Issue",
    podcast: "Podcast",
    other: "Other",
  },
  url: "URL",
  date: "Date",
  parent_source: "Part of",
  // The sidebar's folders, one per Shelf (PLAN §28.5).
  shelf_folders: {
    book: "Books",
    periodical: "Periodicals",
    video: "Videos",
    talk: "Talks",
    podcast: "Podcasts",
    article: "Articles",
    other: "Other",
  },
  parts_show: "Show its parts",
  parts_hide: "Hide its parts",
  part_of_change: "Change what this is part of",
  part_of_clear: "Not part of anything",
  part_of_ask: "What is this part of?",
  part_of_ask_hint: "Without one, it waits on Unshelved.",
  kind_unknown: (k: string) =>
    `“${k}” is not a kind Synesis knows, so this waits on Unshelved. Pick one to file it.`,
  lat: "Latitude",
  lon: "Longitude",
  graph_level: "Scripture level",
  graph_filter: "Show",
  local_graph: "Open local graph",
  local_graph_title: (label: string) => `Local graph: ${label}`,
  local_graph_depth: "How far out",
  local_graph_depth_n: (n: number): string => (n === 1 ? "Neighbours" : "Two steps"),
  local_graph_whole: "Whole graph",
  local_graph_missing: "This page is not on the graph at this level yet.",
  coverage_title: "Coverage",
  coverage_hint:
    "Chapters shaded by how many documents mention them. Click a chapter to open its page.",
  map_hint:
    "Places with coordinates. Create a Place and set lat / lon to see it here.",
  no_places: "No Places with coordinates yet.",
  map_credits: "Heights: Copernicus WorldDEM-30, Mapzen Terrain Tiles (SRTM, GMTED2010, ETOPO1) · Shapes: Natural Earth",
  // MapLibre's own names: the ⓘ button that folds the credits, and a marker that has none of its own.
  map_credits_toggle: "Show or hide the credits",
  map_marker: "Map marker",
  // Where the map cannot be drawn (#424): a title, why, and the lists below it.
  map_cannot_draw: "The Map cannot be drawn here",
  map_cannot_draw_why:
    "Drawing the Map needs WebGL2, which this device does not offer (on a Mac it came with Safari 15). Your Places and Journeys are listed below instead: each opens its page.",
  map_cannot_draw_none: "None yet.",
  map_filter_books: "Mentioned in",
  map_filter_mentioned: "Only Places something mentions",
  map_filter_search: "Search Places",
  /** The Map's search (spec #534): it goes to a Place and hides nothing. */
  map_search_none: (q: string) => `No Place matches “${q}”`,
  /** A Place found by one of its Aliases, after its kind. */
  map_search_alias: (name: string) => `also “${name}”`,
  /** A match with no coordinates and no Border: choosing it opens its Hub. */
  map_search_unplaced: "No position on the Map: opens its Hub",
  map_filtered_empty: "No Place matches the filters.",
  map_show_all: "Show all",
  map_show_all_hint: "Fit every Place shown",
  /** The Map's Journeys button and the list it opens (PLAN §19.3). */
  map_journeys: "Journeys",
  map_journeys_hint: "Switch a Journey on to draw its route.",
  map_journeys_empty: "No Journeys yet. A Journey is a route through your Places, in the order they were visited.",
  map_journeys_none_in_period: "No Journey falls in this Period.",
  map_follow: "Follow",
  map_follow_label: (title: string) => `Follow ${title} from Stop to Stop`,
  map_follow_panel: (title: string) => `Following ${title}`,
  map_follow_previous: "Previous",
  map_follow_next: "Next",
  map_follow_close: "Stop following",
  map_follow_edit: "Edit Stops",
  map_follow_stops: "Stops",
  /** The hidden status line: which Stop is current, for a screen reader. */
  map_follow_status: (n: string, total: string, title: string) => `Stop ${n} of ${total}: ${title}`,
  /** Following a Character (spec #545): their Places, in date order. */
  map_follow_places: "Places",
  map_follow_place_status: (n: string, total: string, title: string) => `Place ${n} of ${total}: ${title}`,
  /** An Event of theirs with no Date, listed last. */
  map_follow_undated: "Undated",
  /** The heading over the Places of their whole life, listed apart. */
  map_follow_lifelong: "All their life",
  map_follow_open_character: "Open their page",
  map_follow_km: (n: string) => `${n} km`,
  map_follow_mi: (n: string) => `${n} mi`,
  map_follow_distance_past: (d: string, from: string) => `${d} from ${from}, the last Stop drawn`,
  map_follow_climb: (m: string) => `Climb of ${m} m`,
  map_follow_descent: (m: string) => `Descent of ${m} m`,
  map_follow_level: "Level with the Stop before",
  map_follow_why: {
    no_coords: "Not drawn: it has no coordinates yet",
    unresolved: "Not drawn: no page answers this link",
    not_a_place: "Not drawn: this page is not a Place",
  } as Record<Exclude<StopStatus, "ok">, string>,
  map_filter_books_button: "Books",
  /** The built-in Place kinds (PLAN §27.3). */
  place_kind: {
    settlement: "Settlement",
    mountain: "Mountain",
    water: "Water",
    region: "Region",
    site: "Site",
  } as Record<string, string>,
  place_kind_none: "No kind",
  kind_new: "New kind…",
  kind_new_for: (name: string) => `Give “${name}” a pin…`,
  kind_new_name: "Name",
  kind_icon: "Icon",
  kind_create: "Create kind",
  kind_taken: "A kind with this name already exists.",
  kind_undefined: "no pin yet",
  place_kinds_title: "Place kinds",
  place_kinds_hint:
    "The kinds you added, beside the five that come with the app. A Place keeps its kind when you delete one; it just draws the plain pin.",
  place_kinds_empty: "No kinds of your own yet. Make one from a Place's kind picker.",
  kind_label: "Label",
  kind_delete: (name: string) => `Delete ${name}`,
  fill_kinds: "Fill in Place kinds from the gazetteer",
  link_places: "Link my Places to the Bible places list",
  link_places_body:
    "Each ticked Place gets the ID of its Bible place and, only where missing, its name in the other language, position, modern name and kind. Titles, text and what is already written stay as they are.",
  link_places_loading: "Searching the Bible places list…",
  link_places_none: "Every Place already has an ID, or has a name the Bible places list does not know.",
  link_places_count: (n: number, ticked: number) => `${n === 1 ? "1 Place" : `${n} Places`} found, ${ticked} ticked`,
  link_places_doubt:
    "Several Bible places have this name, or the Place's position is missing or far from it: pick the one it is, if any.",
  link_places_tick: (title: string) => `Link ${title}`,
  link_places_confirm: (n: number) => (n === 1 ? "Link 1 Place" : `Link ${n} Places`),
  link_places_done: (n: number) =>
    n === 1 ? "1 Place linked to the Bible places list." : `${n} Places linked to the Bible places list.`,
  link_places_skipped: (n: number, list: string) => `${n} skipped: ${list}.`,
  link_places_none_skipped: "None skipped.",
  link_places_no_alias: (n: number, list: string) =>
    `No Alias added to ${list}: ${n === 1 ? "its list is" : "their lists are"} written in a way that cannot be added to without rewriting ${n === 1 ? "it" : "them"}.`,
  bible_places_list: "Bible places list",
  place_link_none: "This Place has no ID from the Bible places list, so it gets none of what the list knows.",
  link_place: "Link to the Bible places list",
  link_places_mention: "Places made before may have no ID either:",
  link_places_mention_close: "Got it",
  link_places_failed: "Could not link the Places; nothing more was written.",
  link_places_kept: (n: number, list: string) =>
    `Undone, except ${list}, which ${n === 1 ? "has" : "have"} changed since.`,
  border: "Border",
  border_draw: "Draw Border",
  border_edit: "Edit Border",
  border_delete: "Delete Border",
  border_save: "Save Border",
  border_undo: "Undo last corner",
  // A corner's handle on the Map, as a screen reader names it.
  border_corner: (n: number) => `Border corner ${n}`,
  border_hint:
    "Click to place corners, drag a corner to move it, double-click to close.",
  border_pick: "Region",
  border_pick_none: "Pick a region",
  border_no_regions: "No region yet. Give a Place the kind region first.",
  border_none:
    "No Border yet. Without one the region is shown on the Map by its name, and no Place lies inside it.",
  border_not_region:
    "Only a region has a Border. Give this Place the kind region to draw or import one.",
  border_file: (path: string) => `Kept in ${path}`,
  border_saved: "Border saved.",
  border_deleted: "Border deleted.",
  border_import: "Import Border",
  border_imported: "Border imported.",
  border_import_failed: (error: string) => `Border not imported. ${error}`,
  border_rough: "Use a rough Border",
  border_rough_used: "Rough Border added.",
  border_rough_failed: (error: string) => `Border not added. ${error}`,
  border_rough_about:
    "This Border is approximate: it says about where the region was, not where its edge ran. It comes from OpenBible.info. Edit it to make it your own.",
  border_delete_title: "Delete this Border?",
  border_delete_body:
    "This file is removed from the Vault, and the region is shown on the Map by its name alone.",
  border_missing: (path: string) => `The Border file ${path} is not in the Vault.`,
  border_malformed: (error: string) => `The Border file cannot be drawn: ${error}`,
  border_downloading: "The Border file is still downloading from iCloud.",
  border_pieces:
    "This Border has several pieces or a hole, so it cannot be edited corner by corner. Draw it again to replace it.",
  fill_kinds_short: (n: number) => `Fill in ${n} from the gazetteer`,
  fill_kinds_title: "Fill in Place kinds?",
  fill_kinds_body: (n: number) =>
    `${n === 1 ? "This Place has" : `These ${n} Places have`} no kind yet, and the Bible-place gazetteer knows ${n === 1 ? "it" : "them"}. Each gets a kind line in its file; nothing else changes.`,
  fill_kinds_confirm: (n: number) => (n === 1 ? "Fill in 1 kind" : `Fill in ${n} kinds`),
  fill_kinds_done: (n: number) => (n === 1 ? "1 Place has its kind." : `${n} Places have their kind.`),
  fill_kinds_none: "Every Place the gazetteer knows already has a kind.",
  map_color_by: "Colour by",
  map_color_by_opts: { kind: "Kind", tag: "Tag", book: "Book", none: "None" } as Record<string, string>,
  map_color_pick: "Pick up to five to compare",
  map_color_other: "Other",
  map_color_remove: (name: string) => `Stop colouring ${name}`,
  map_legend: "Legend",
  map_panel: "Display",
  map_panel_hide: "Hide the map type, colours and legend",
  map_legend_kinds: "Kinds",
  map_legend_colour: "Colour",
  /** The legend's part on doubt (ADR 0033, PLAN §46): a dashed pin, a rough Border's soft edge. */
  map_legend_doubt: "How sure",
  map_legend_uncertain_site: "Uncertain site",
  map_legend_rough_border: "Rough Border: about where a region was",
  map_type: "Map type",
  map_type_opts: { atlas: "Atlas", topographic: "Topographic" } as Record<string, string>,
  /** Offered by a right-click, or a finger held still, on empty land on the Map (#567). */
  map_new_place_here: "New Place here",
  journey_stops: "Stops",
  journey_stops_hint:
    "The Places this Journey passes through, in order of travel.",
  journey_undrawable: (n: number) =>
    `${n} Stop${n === 1 ? "" : "s"} cannot be drawn on the Map.`,
  journey_stop_no_coords: "No coordinates yet",
  journey_stop_unresolved: "No such page",
  journey_stop_not_a_place: "Not a Place",
  journey_add_stop: "Add a Stop",
  journey_remove_stop: "Remove this Stop",
  journey_move_up: "Move earlier",
  journey_move_down: "Move later",
  journey_stop_search: "Find a Place, yours or a Bible place",
  journey_stop_new: "New Place",
  journey_stop_nothing: "No Place by that name.",
  journey_stop_done: "Done",
  no_journey_stops: "No Stops yet. Add the Places this Journey passes through.",
  language: "Language",
  vault: "Vault",
  settings_map: "Map",
  settings_distance_unit: "Distances",
  settings_distance_unit_hint: "Between a Journey's Stops, and when measuring on the Map, in a straight line. Heights stay in metres.",
  settings_distance_unit_opts: { kilometres: "Kilometres", miles: "Miles" } as Record<DistanceUnit, string>,
  change_vault: "Open another vault",
  documents: (n: number) => `${n} document${n === 1 ? "" : "s"}`,
  shortcut_capture: "Quick capture: ⌘⇧N (Ctrl+Shift+N)",
  shortcut_search: "Search: ⌘K",
  saving: "Saving…",
  saved: "Saved",
  empty_doc:
    "Start writing. Scripture references like Ro 8:28 become links as you type.",
  embed_missing: (t: string) => `Embed not found: ${t}`,
  picture_missing: (t: string) => `Picture not found: ${t}`,
  picture_refused: "Only pictures (jpg, png, gif, webp) can go in text.",
  picture_failed: (e: string) => `Could not add the picture: ${e}`,
  book_order: "In Bible order",
  other_docs: "Other",
  today: "Today",
  more: "More",
  close: "Close",
  shared_tags: "Tags",
  shared_passages: "Passages",
  /**
   * What goes before a Source's title on a Candidate it came in through
   * ("from *Title*"), space included: a function, since French elides before
   * a vowel ("d’*Insight*").
   */
  candidate_from: (_title: string) => "from ",
  /** The Sources row at the top of a Composition's Candidates (spec #205). */
  sources_row: "Sources",
  sources_row_hint: "Attach the Sources you're preparing from; what cites them becomes Candidates.",
  add_source: "Add Source",
  add_source_hint: "Only Sources not yet attached to this Composition are offered.",
  add_source_placeholder: "Find a Source…",
  add_source_done: "Done",
  remove_source: (title: string) => `Remove ${title}`,
  source_not_open: "Open the Composition to attach a Source.",
  source_unresolved: "Not a Source in this Vault",
  type: "Type",
  folder: "Folder",
  hover_open: "Open",
  untitled: "Untitled",
  back: "Back",
  up: "Up one level",
  previous: "Previous",
  next: "Next",
  toggle_panel: "Toggle side panel",
  views_label: "Views",
  app_info: {
    title: "About",
    version: "Version",
    commit: "Commit",
    committed: "Committed",
    built: "Built",
    unknown: "unknown",
    copy: "Copy",
    copied: "Copied",
  },
  updater: {
    title: "Updates",
    current: (v: string) => `This is Synesis ${v}.`,
    auto: "Check for updates automatically",
    auto_hint: "Looks for a new version when Synesis starts. Nothing is installed until you say so.",
    check: "Check for updates",
    checking: "Checking…",
    up_to_date: "Synesis is up to date.",
    available: (v: string) => `Synesis ${v} is available`,
    install: "Install & restart",
    installing: (v: string) => `Installing Synesis ${v}…`,
    later: "Later",
    failed: (m: string) => `The update did not work: ${m}`,
    check_failed: (m: string) => `Could not check for updates: ${m}`,
  },
  licence: {
    free: "Free software under the GNU AGPL v3",
    free_body:
      "Use it, change it and share it. Whoever passes Synesis on, changed or not, installed or hosted, must offer its full source under the same licence.",
    source: "Source code",
    licence_text: "Licence text",
    third_party: "Third-party licences",
    third_party_body: "Synesis is built with free software by others. Each package below keeps its own licence.",
    third_party_error: "The notices could not be loaded.",
    data_title: "Bundled data",
    data: {
      openbible: "Bible places and the rough Borders of regions, by Stephen Smith, CC BY 4.0",
      acai: "French names of Bible places, by Mission Mutual, CC BY-SA 4.0",
      natural_earth: "the Map's other coasts, lakes and rivers, public domain",
      mapzen: "the Map's other terrain heights, from which it draws relief, contours and the shores of the Sea of Galilee, the Dead Sea and the coast of Israel (SRTM, GMTED2010, ETOPO1; public domain)",
      copernicus: "the Map's close-up heights around Israel, the Jordan valley and fourteen places of the Bible's world, ",
      // After the Copernicus notice (`COPERNICUS_NOTICE`, shown as it is).
      copernicus_end: ".",
      copernicus_liability:
        "The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.",
    },
    about_command: "About Synesis",
    source_command: "Synesis source code",
  },
  shortcuts: "Keyboard shortcuts",
  no_results: "No results",
  create_new: (q: string) => `Create “${q}”`,
  loading: "Loading…",
  load_failed: "Could not read from the vault",
  titles: "Titles",
  content: "Content",
  open: "Open",
  new_doc: "New document",
  toggle_sidebar: "Toggle sidebar",
  go_to: "Go to",
  forward: "Forward",
  open_passage: "Open a Passage…",
  goto_passage_placeholder: "John 3:16, Ro 8, Ps 23…",
  not_a_passage: "No Passage recognised.",
  random_note: "Open a random Note",
  live_preview: "Live Preview",
  source_mode: "Source mode",
  cmd_palette: "Command palette",
  cmd_hint: "Type > for commands, or pick a kind to search only that.",
  // Folders inside Notes and Compositions (PLAN §31).
  folders: {
    menu: (name: string) => `Actions for “${name}”`,
    group_menu: (group: string) => `${group}: more actions`,
    new_folder: "New folder",
    new_folder_in: (name: string) => `New folder in “${name}”`,
    name: "Name",
    delete: "Delete folder",
    new_here: { note: "New Note here", composition: "New Composition here" } as Record<"note" | "composition", string>,
    in_folder: (name: string) => `In “${name}”`,
    move_command: "Move to folder…",
    move_title: (title: string) => `Move “${title}” to…`,
    rename: "Rename",
    rename_title: (name: string) => `Rename “${name}”`,
    move_folder_title: (name: string) => `Move “${name}” to…`,
    move_none_found: "No folder has that name.",
    move_find: "Find a folder",
    move_here: "where it is",
    move_here_folder: "where it is",
    move_clash: (name: string, folder: string) => `“${folder}” already holds “${name}”.`,
    move_none: "Only a Note or a Composition goes in a folder.",
    doc_menu: (title: string) => `Actions for “${title}”`,
    empty_name: "A folder needs a name.",
    dot: "A folder name cannot start with a dot.",
    char: (c: string) => `A folder name cannot contain “${c}”.`,
    taken: (name: string) => `“${name}” is already there.`,
    not_empty: (name: string, files: string[]) => {
      const shown = files.slice(0, 3).map((f) => `“${f}”`).join(", ");
      const more = files.length > 3 ? ` and ${files.length - 3} more` : "";
      return `“${name}” still holds ${shown}${more}. Only an empty folder can be deleted.`;
    },
  },
  tutorials: {
    command: (title: string) => `Tutorial: ${title}`,
    open: "Tutorials for this view",
    list_title: "Tutorials",
    all: "All tutorials",
    step_of: (n: number, total: number) => `Step ${n} of ${total}`,
    back: "Back",
    next: "Next",
    done: "I did it",
    finished: "Finished",
    again: "Start again",
    close: "Close tutorial",
    expand: "Show the tutorial",
    collapse: "Shrink the tutorial",
    unavailable: "Not available on this page",
    show_me: "Show me how",
  },
  groups: { create: "Create", navigate: "Navigate", editor: "Editor", help: "Tutorials" },
  editor_cmds: {
    bold: "Bold",
    italic: "Italic",
    strike: "Strikethrough",
    code: "Inline code",
    heading: "Cycle heading",
    bullet: "Toggle bullet list",
    quote: "Toggle quote",
    task: "Toggle checkbox",
    link: "Insert link",
    embed: "Insert embed",
    picture: "Insert picture",
    tag: "Insert tag",
  },
  recent_docs: "Recent",
  in_progress: "Compositions in progress",
  nothing_yet: "Nothing here yet.",
  candidates_n: (n: number) => `${n} candidate${n === 1 ? "" : "s"}`,
  documents_tab: "Documents",
  tags_tab: "Tags",
  no_tags: "No Tags yet. Add #tags to a document.",
  title_placeholder: "Untitled",
  add_tag: "Add tag",
  edited_ago: (s: string) => `edited ${s}`,
  ago: {
    now: "just now",
    m: (n: number) => `${n} min ago`,
    h: (n: number) => `${n} h ago`,
    d: (n: number) => `${n} d ago`,
  },
  about: "About",
  about_prompt: {
    source:
      "Add a note about this work: what it argues, why you read it, your verdict…",
    subject: (n: string) => `Add a note about ${n}…`,
  },
  open_url: "Open link",
  new_clipping_from: "New Clipping from this Source",
  new_note_from: "New Note from this Source",
  capture_here: "Capture from this Source",
  // The one Note written alongside a whole Source (spec #244).
  study_note: "Study note",
  study_note_title: (source: string) => `Notes — ${source}`,
  study_note_locked: "No Study note yet. Turn off Reading mode to start one.",
  capture_hint: "Keep a passage, or write down a thought, without leaving.",
  capture_from: (n: string) => `From ${n}`,
  capture_clipping_placeholder: "Paste or type the words you are keeping.",
  capture_note_placeholder: "What you make of it.",
  capture_note_text: "Note text",
  capture_note_title: "Title (optional)",
  capture_failed: (e: string) => `Could not write this: ${e}`,
  mentions: "Mentions",
  whole_unit_mentions: (n: string) => `Mentions of ${n} as a whole`,
  chapters: "Chapters",
  verses: "Verses",
  aliases: "Aliases",
  add_alias: "Add alias",
  alias_n: (n: number) => `Alias ${n}`,
  alias_remove: (name: string) => `Remove the Alias ${name}`,
  no_mentions: "Nothing mentions this yet.",
  show_on_map: "Show on map",
  /** Show Places on map (#563): the Map on the Places a page links to, the others dimmed. */
  places_on_map: "Show Places on map",
  /** The same entry, off: the page links to no Place in its text (a Board's do not count). */
  places_on_map_none: "This page links to no Place",
  /** The same on a Chapter's or a Book's page (#564): nothing citing it links to a Place. */
  places_on_map_none_cited: "Nothing citing this links to a Place",
  /** The strip at the top of the Map while it shows the Places of a page. */
  map_places_of: (title: string) => `Places of ${title}`,
  /** Its count of the page's Places with no position, which opens their list. */
  map_places_unplaced: (n: string) => `${n} with no position`,
  /** The same when none of them has one: the Map stays where it was. */
  map_places_unplaced_all: "None has a position on the Map",
  map_places_close: "Show every Place again",
  set_location: "Set location",
  use_location: "Use this location",
  lookup_place: "Look up a Bible place",
  gazetteer_hint:
    "Places from OpenBible.info (CC BY 4.0), found by their name, another Bible spelling, their modern name or a Passage that names them (“Acts 13”). Pick one to fill the coordinates.",
  place_row_verses: (n: number) => (n === 1 ? "1 verse" : `${n} verses`),
  /** The New Place dialog's notice: the Vault already has a Place of the name typed (PLAN §43). */
  place_known: (title: string) => `You already have this Place: ${title}`,
  /** The same when Bible places share the name: the Vault has one of them. */
  place_known_one: (title: string) => `You already have one of the places of this name: ${title}`,
  place_known_open: "Open it",
  /** The missing-page dialog's × beside the Bible place picked: undo the pick. */
  place_pick_remove: (name: string) => `Remove the pick: ${name}`,
  /** A picker row for a Place the Vault holds that is this Bible place (PLAN §43). */
  place_in_vault: "In your Vault",
  /** The question when the user's Place lies near two Bible places of its name (PLAN §43). */
  place_question_title: (title: string) => `Which place is your “${title}”?`,
  place_question_body: "It lies within 50 km of more than one Bible place of this name. Which one is it?",
  place_question_neither: "Neither of these",
  place_map_hint:
    "Click the map to set the location, look the place up above, or type its coordinates.",
  place_map_hint_no_map:
    "Look the place up above, or type its coordinates.",
  coordinates: "Coordinates",
  coordinates_expected:
    "Type a latitude and a longitude, such as 31.7794, 35.2397.",
  coordinates_range:
    "Latitude goes from -90 to 90 and longitude from -180 to 180.",
  // Where a small map cannot be drawn (#431): no working WebGL2.
  small_map_cannot_draw:
    "This map cannot be drawn here: it needs WebGL2, which this device does not offer (on a Mac it came with Safari 15).",
  set_location_cannot_draw:
    "The map cannot be drawn here: it needs WebGL2, which this device does not offer. Look the place up above, or type its coordinates below.",
  from_source: (n: string) => `from ${n}`,
  wizard: {
    step_welcome: "Welcome",
    step_sync: "Devices",
    step_vault: "Vault",
    step_done: "Done",
    intro: "Synesis keeps your Bible study in a folder of plain markdown files you own. Notes, Clippings and talks link to every verse they mention.",
    pillars: [
      { title: "A vault is a folder", body: "Every page is a markdown file. Obsidian opens the same folder; nothing is locked in." },
      { title: "Verses become links", body: "Type Ro 8:28 and it links to that Verse, its page and everything else you wrote about it." },
      { title: "Sync without a service", body: "Put the folder where your devices already sync; Synesis merges edits from all of them." },
    ],
    get_started: "Get started",
    sync_title: "Which devices will you use?",
    sync_body: "Pick every device you plan to use. Synesis recommends the free way to keep them in sync and walks you through it.",
    skip_sync: "Only this device",
    vault_title: "Where should the vault live?",
    vault_body: "Create it anywhere you like, or open a folder you already have.",
    vault_body_synced: (m: string) => `Create it inside the ${m} folder so every device sees it.`,
    found_title: "Vaults found in your synced folders",
    synced_from: (d: string) => `Synced from ${d}`,
    create_title: "Create a new vault",
    create_body: "Edit the path if you prefer another place. The folder is created if it does not exist.",
    choose: "Choose a folder…",
    create_here: "Use this folder",
    // Step 1, once this Device holds Vaults: open one instead of making another.
    open_title: "Your vaults",
    open_body: "Open one, or start another.",
    new_vault: "New vault",
    // Step 2 is a chooser and nothing else: one card per way in, and the card
    // is the button (PLAN §21.1).
    choose_title: "How do you want to start?",
    choose_body: "Pick one. You can change it later in Settings.",
    route_pairing: "Pair with another device",
    route_pairing_body: "You already use Synesis somewhere else. Scan its code and this device joins the same vault.",
    route_folder: "Use a synced folder",
    route_folder_body: "A folder another app keeps in sync, like Syncthing or a Drive-sync tool. Good if you also use a computer.",
    route_local: "Just this device",
    route_local_body: "Start a vault here. You can pair or add syncing whenever you like.",
    // Each route's own screen.
    pairing_title: "Pair with another device",
    folder_title: "Use a synced folder",
    local_title: "Start a vault on this device",
    local_body: "Name it. Synesis puts it somewhere you can find again.",
    name_label: "Vault name",
    name_placeholder: "My vault",
    lands_in: "Your vault will live in",
    lands_visible: "You can open this folder in Files, and Obsidian can open the vault.",
    lands_hidden: "This folder is hidden from the Files app, and other apps cannot open the vault in it.",
    grant_access: "Allow access to Documents",
    grant_hint: "Synesis asks for file access so your vault is a folder you own, not something locked inside the app.",
    create_vault: "Create vault",
    // The folder route tells the sync tool where to look, rather than hunting
    // for wherever it happens to keep its folder (PLAN §21.6).
    point_tool_here: (p: string) => `Add ${p} as a folder in your sync app, on this device and on the others.`,
    icloud_here: "Synesis keeps this vault in iCloud Drive › Synesis, where your Mac and your other Apple devices find it.",
    icloud_unavailable: "iCloud is not available to Synesis on this device, so this vault will stay on this device only. To sync it, sign in to iCloud, turn on iCloud Drive, and allow Synesis under Settings › [your name] › iCloud, then come back here.",
    done_title: "You're set.",
    done_body: "A few things to try once the vault opens.",
    try_capture: "Quick capture",
    try_capture_body: "Jot a thought from anywhere; a Note is created with today's date.",
    try_palette: "Command palette",
    try_palette_body: "Search everything. Type > to run a command.",
    try_passage: "Write a Passage",
    try_passage_body: "Type “Ro 8:28” in any Note and click it: that verse's page gathers everything you wrote about it.",
    try_sync: "Check that sync works",
    try_sync_body: "Write a test Note here and watch it arrive on your other Device.",
    open_vault: "Open the vault",
  },
  sync: {
    title: "Sync",
    setup_command: "Set up sync",
    setup_other: "Set up sync on another device",
    dialog_body: "Tick the devices you use; the tutorial for the recommended method follows.",
    which_devices: "Which devices will you use?",
    this_device: "this device",
    single_device: "One device: nothing to set up. Add another one above to see how to keep them in sync for free.",
    recommended: "Recommended",
    best: "best fit",
    impossible: "There is no free method that reaches both an iPhone/iPad and an Android device: iCloud Drive has no Android app and Syncthing has no free iOS app. Choose one phone platform, or use a paid tool such as Möbius Sync on iOS.",
    devices: { mac: "Mac", windows: "Windows", linux: "Linux", ios: "iPhone / iPad", android: "Android" },
    methods: { pairing: "Pairing", icloud: "iCloud Drive", syncthing: "Syncthing", provider: "OneDrive / Google Drive / Dropbox", none: "None" },
    folder_section: "Use a folder you already sync (iCloud, OneDrive, Google Drive, Dropbox, Syncthing)",
    folder_devices: "Devices seen through the synced folder",
    reasons: {
      icloud: "Included with your Apple ID and the only free option that reaches iPhone and iPad.",
      syncthing: "Free on every platform except iOS, no account, devices talk to each other directly.",
      provider: "You probably already have one of these; the desktop app mirrors the vault folder between computers.",
    },
    no_tutorial: "No tutorial for this platform yet.",
    method_is: (m: string) => `This device syncs the vault with ${m}.`,
    method_none: "This device does not sync the vault. Set it up to use Synesis on another device.",
    unknown_device: "Unknown device",
    evict_device: "Stop syncing",
    evict_device_title: (name: string) => `Stop syncing with ${name}?`,
    evict_device_body: "Its sync history is removed from this vault, and it is not trusted again if its folder comes back. Your documents stay.",
    evict_device_confirm: "Stop syncing",
    last_snapshot: "last change",
  },
  pairing: {
    title: "Pair your devices",
    intro: "Show a code on a device that has the vault; scan or paste it on the other one; tap Allow. From then on they sync directly whenever both are online. Nothing to install, no account.",
    show_code: "Show pairing code",
    show_hint: "Creates this vault's code. It stays valid until you revoke it; every join still needs your approval.",
    scan_hint: "On the other device, choose “Join from another device” and scan this code (or paste the text).",
    copy: "Copy code",
    revoke: "Revoke and make a new code",
    wants_to_join: (n: string) => `Allow “${n}” to join this vault?`,
    request_body: (p: string) => `A device (${p}) used your pairing code. Allow it and it receives the vault and stays in sync.`,
    allow: "Allow",
    deny: "Deny",
    remove: "Remove device",
    online: "online",
    offline: "offline",
    connecting: "connecting…",
    paste_code: "Paste the pairing code, or scan it",
    scan: "Scan",
    join_path: "Where to keep the vault on this device",
    join: "Join from another device",
    waiting: "Waiting for approval…",
    waiting_on: (d: string) => `Tap Allow on ${d}.`,
    waiting_hint: "Tap Allow on the device that showed the code. It must be online.",
    denied: "The other device denied the request.",
    invite_expired: "This code has expired or was already used. Ask the other device for a new one.",
    code_expired: "The code expired. Show a new one to pair another device.",
    background: "Keep syncing in the background",
    background_hint: "Closing the window leaves Synesis in the tray so your other devices can still sync with this one.",
    relay: "Relay server (optional)",
    relay_placeholder: "Leave empty for Iroh's public relays",
    sync_now: "Sync now",
    connected_n: (n: number) => `${n} device${n === 1 ? "" : "s"} connected`,
    no_peer_online: "No paired device online right now",
    received_n: (n: number) => `received ${n} change${n === 1 ? "" : "s"}`,
  },
  appearance: {
    title: "Appearance",
    mode: "Mode",
    modes: { light: "Light", dark: "Dark", system: "System" },
    text_scale: "Text size on this device",
    skin: "Skin",
    skin_hint: "Every device that opens this vault wears the same Skin. Mode and text size are this device's own.",
    builtin_names: { "builtin:synesis": "Synesis", "builtin:sepia": "Sepia", "builtin:high-contrast": "High contrast" } as Record<string, string>,
    builtin_badge: "Built in",
    customize: "Customize",
    customize_hint: "Built-in Skins can't be changed. Customizing makes your own copy.",
    new_skin: "New Skin",
    duplicate: "Duplicate",
    import: "Import…",
    export: "Export…",
    delete: "Delete",
    delete_title: (name: string) => `Delete “${name}”?`,
    delete_body: "It goes from every device that shares this vault. Export it first to keep a copy.",
    import_same_title: (name: string) => `“${name}” is already here`,
    import_same_body: "Replace the Skin in this vault with the imported one, or keep both?",
    import_replace: "Replace",
    import_keep_both: "Keep both",
    import_failed: (msg: string) => `Could not import: ${msg}`,
    gallery: "Gallery",
    gallery_title: "Skin gallery",
    gallery_hint: "Skins shared by the Synesis community. Tap one to try it on; nothing changes until you install it.",
    gallery_command: "Browse Skin gallery",
    gallery_loading: "Loading the gallery…",
    gallery_failed: "Couldn't reach the gallery.",
    gallery_empty: "No Skins in the gallery yet.",
    gallery_retry: "Retry",
    gallery_close: "Close the gallery",
    gallery_by: (author: string) => `by ${author}`,
    gallery_install: "Install",
    gallery_installed: "Installed",
    gallery_wear: "Wear",
    gallery_wearing: "Wearing",
    gallery_reinstall: "Install again",
    gallery_trying: "Trying on",
    gallery_install_failed: (msg: string) => `Could not install: ${msg}`,
    copy_of: (name: string) => `${name} copy`,
    name: "Name",
    author: "Author",
    side_light: "Light side",
    side_dark: "Dark side",
    background: "Background",
    text: "Text",
    accent: "Accent",
    reset: "Reset",
    type_chroma: "Colour intensity",
    type_chroma_hint: "How vivid document-type, route and highlight colours are.",
    contrast: (ratio: string) => `${ratio}:1`,
    contrast_low: "Hard to read",
    typography: "Typography",
    prose_font: "Writing font",
    ui_font: "Interface font",
    font_default: "Default",
    font_system_serif: "System serif",
    font_system_sans: "System sans-serif",
    font_system_mono: "System monospace",
    font_kind_serif: "Serif",
    font_kind_sans: "Sans serif",
    font_kind_mono: "Monospace",
    font_custom: "Other installed font…",
    font_custom_placeholder: "Font name",
    prose_size: "Writing size",
    line_height: "Line spacing",
    line_width: "Line width",
    advanced: "All colours",
    advanced_hint: "Set any colour directly. It wins over what the three colours above derive.",
    unknown_overrides: (names: string) => `Ignored, not known to this version: ${names}`,
    revert: "Undo changes",
    groups: { surface: "Surfaces", text: "Text", accent: "Accent", line: "Lines", status: "Status", type: "Document types", route: "Journey routes", map: "Map pins", atlas: "Map atlas", cover: "Generated covers", editor: "Editor" },
    tokens: {
      "surface.background": "Page",
      "surface.card": "Cards",
      "surface.popover": "Menus",
      "surface.sidebar": "Sidebar",
      "surface.muted": "Muted areas",
      "surface.hover": "Hover",
      "surface.sidebarHover": "Sidebar hover",
      "text.default": "Text",
      "text.muted": "Secondary text",
      "accent.default": "Accent",
      "accent.text": "Text on accent",
      "accent.ring": "Focus ring",
      "line.border": "Borders",
      "line.input": "Field borders",
      "status.danger": "Danger",
      "type.scripture": "Scripture",
      "editor.passage": "Passage",
      "editor.passageInferred": "Inferred Passage",
      "editor.link": "Link",
      "editor.tag": "Tag",
      "editor.unresolved": "Unresolved link",
      "map.settlement": "Settlements",
      "map.mountain": "Mountains",
      "map.water": "Water",
      "map.region": "Regions",
      "map.site": "Sites",
      "map.custom1": "Custom kind 1",
      "map.custom2": "Custom kind 2",
      "map.custom3": "Custom kind 3",
      "map.custom4": "Custom kind 4",
      "map.muted": "Not highlighted",
      "atlas.land": "Land",
      "atlas.water": "Sea and lakes",
      "atlas.coast": "Coastline",
      "atlas.river": "Rivers",
    } as Record<string, string>,
    route_n: (n: string) => `Route ${n}`,
    cover_n: (n: string) => `Cover ${n}`,
  },
  /** A Place's possible sites, on its page (ADR 0033). */
  sites: {
    title: "Possible sites",
    main: "Main site",
    own: "Yours",
    /** A main site at a position the user set, which has no name of its own. */
    position: "The position you set",
    levels: { well_established: "Well established", likely: "Likely", uncertain: "Uncertain" },
    /** The word is the list's or the user's own, and says whose it is. */
    by_list: (word: string) => `${word}, says the list of Bible places`,
    by_user: (word: string) => `${word}, in your judgement`,
    /** The word when no section says which site it is of. */
    sure_of: (said: string) => `How sure the main site is: ${said}`,
    use_main: "Use as main site",
    use_main_label: (name: string) => `Use as main site: ${name}`,
    /** The main site's button for the user's own word; the list rates it, or nobody does. */
    change_sure: "Change how sure",
    say_sure: "Say how sure it is",
    /** The way back from the user's word: to the list's, or to none. */
    back_to_list: (word: string) => `Back to the list: ${word}`,
    back_to_none: "Remove my judgement",
    add: "Add a possible site",
    edit: "Edit",
    edit_label: (name: string) => `Edit ${name}`,
    edit_title: "Edit a possible site",
    remove: "Remove",
    remove_label: (name: string) => `Remove ${name}`,
    /** The dialog's name field, and what it says when it is empty. */
    name: "Name of the site",
    name_expected: "Give the site a name.",
    save_add: "Add this site",
    save_edit: "Save this site",
    /** Added again: nothing is written. */
    already: "Nothing was added: this site is already one of this Place's sites.",
    /** Edited here while another device or app took it out of the file. */
    gone: "Nothing was saved: this site is no longer in the file. You can add it as a new one.",
    /** A choice waited for the one before it, which left it without its site. */
    changed: "Nothing was changed: this Place's sites are no longer as they were when you chose. Look at them and choose again.",
    show_more: "Show more possible sites",
    show_fewer: "Show fewer",
    /** Under `possible_sites` / `site_certainty` in Properties: why it is there. */
    unread: "An entry could not be read as a site. Write each as Har Karkom (30.28, 34.73).",
    certainty_unread: "Ignored. Write well established, likely or uncertain.",
  },
  /** The verses that name a Place, on its page. They are not Mentions. */
  place_verses: {
    title: "Named in the Bible",
    count: (n: number, shown: string) => (n === 1 ? "1 verse" : `${shown} verses`),
    translations: "These verses follow English translations, so another Bible may name this place in slightly different ones.",
    /** What the check mark on a verse means, and what a screen reader says after that verse. */
    legend: "Cited in one of your documents",
    cited: (verse: string) => `${verse}, cited in one of your documents`,
  },
  close_vault: "Close this vault",
  vaults: "Vaults on this device",
  vault_name: "Vault name",
  switch_vault: "Open",
  move_vault: "Move to Documents",
  move_vault_badge: "Hidden from the Files app",
  move_vault_hint: "This vault sits in a folder Android hides from the Files app, so Obsidian cannot open it either. Moving it puts it beside your other vaults.",
  move_vault_busy: "Moving…",
  forget_vault: "Forget",
  forget_vault_hint: "Stops listing it here. The folder and its documents stay where they are.",
  leave_vault: "Leave",
  leave_vault_hint: "Takes this device out of the vault. Your other devices keep it, and stop syncing with this one.",
  leave_vault_title: (name: string) => `Leave “${name}”?`,
  leave_vault_body: "This device stops sharing the vault. Your other devices keep it, and this one's sync history for it is removed.",
  leave_vault_keep: "Leave, keep the documents",
  leave_vault_keep_hint: "The folder stays as it is. Obsidian still opens it; only syncing stops.",
  leave_vault_delete: "Leave and delete the documents",
  leave_vault_delete_hint: "Removes the Vault's documents, Diagrams and pictures from this device; other files in its folder stay. This cannot be undone, and takes any work no other device has seen.",
  leave_vault_confirm: (name: string) => `Type ${name} to confirm`,
  vault_occupied: (folder: string, name: string) =>
    `${folder} already holds the vault “${name}”. Joining here would merge the two permanently.`,
  join_into: (name: string) => `Join “${name}” into`,
  vault_in_main_window: "Vaults are opened and closed in the main window.",
  close_vault_hint: "Returns to the start screen, where you can open another vault or pair with a different device.",
  waiting_for_documents: "Waiting for documents from your paired devices. Open Synesis on one of them so the two can talk.",
};
export type Dict = typeof en;
