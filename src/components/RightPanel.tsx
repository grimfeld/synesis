import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronRight, LayoutDashboard, Link2, Trash2, X } from "lucide-react";
import { cn } from "cn";
import {
  api,
  fmString,
  propertyLinks,
  type Backlink,
  type BacklinkKind,
  type Candidate,
  type CandidateList,
  type DetectedRange,
  type DocSummary,
  type DocumentPayload,
  type DocType,
  type HistoryPoint,
  type Linkable,
  type NamedPlace,
  type NamedPlaces as NamedPlacesAnswer,
  type GazetteerHit,
  type PropertyType,
  type Version,
  type TrailEntry,
  type UnlinkedMention,
  type UnlinkedMentions as UnlinkedMentionsData,
  PROPERTY_TYPES,
  RESERVED_PROPERTIES,
  CREATABLE_TYPES,
  LINKABLE_TARGET_TYPES,
  SUBJECT_TYPES,
  WRITING_TYPES,
  unpackVerse,
} from "@/lib/api";
import {
  groupBacklinks,
  viaSummary,
  type BacklinkGroup,
} from "@/lib/backlinks";
import { removeField, setField } from "@/lib/frontmatter";
import { splitSites } from "@/lib/placeSites";
import { checkNewProperty, nameProblem, nameTyped, panelShows } from "@/lib/propertyName";
import { inputTypeFor, isNumberText } from "@/lib/propertyValue";
import { resolve } from "@/lib/findOccurrence";
import { CRUMB, sectionEntries, wholeExcerpt } from "@/lib/sections";
import { groupUnlinked, type UnlinkedGroup } from "@/lib/unlinked";
import { SectionEntries, SectionLabel } from "@/components/SectionEntries";
import { linkInBody } from "@/lib/linkText";
import { useQuery } from "@/lib/useQuery";
import { useStore } from "@/lib/store";
import { placeOnBoard } from "@/lib/activeBoard";
import { IconButton } from "@/components/IconButton";
import { OpenLink } from "@/components/OpenLink";
import { propertyLabel, useFormat, useLang, useT } from "@/i18n";
import { pickedPlace, placeRow } from "@/lib/map";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DocLink, EventDate, TypeDot } from "./DocLink";
import { useDocDrag } from "@/lib/useDocDrag";
import { DatePreview } from "./DatePreview";
import { CalendarPicker } from "./CalendarPicker";
import { DatePicker } from "./DatePicker";
import { PropertyMenu } from "./PropertyMenu";
import { SourcePropertyRow } from "./SourceProperty";
import { StackedLabels, propertyLayout, usePropertyLayout } from "./propertyLayout";
import { propertyRemovable, sourcePropertyPlace } from "@/lib/sourcePicker";
import { FieldError, PanelTitle } from "./Field";
import { SourcesRow } from "./CompositionSources";
import { OutlineList } from "./Outline";
import { outline } from "@/lib/outline";
import { hideNamedPlace, onHiddenPlacesChanged, showNamedPlace } from "@/lib/hiddenPlaces";
import { getActiveEditor } from "@/editor/active";
import type { EditorView } from "@codemirror/view";

interface Props {
  doc: DocumentPayload;
  /** Inside the mobile Sheet the panel fills it instead of being a fixed column. */
  inSheet?: boolean;
  fm: string;
  onFmChange: (fm: string) => void;
  detected: DetectedRange[];
  /** The body being edited, and a way to write back into it, for Linkables. */
  body?: string;
  onBodyChange?: (text: string) => void;
  /** Put the cursor on one occurrence so the writer can read it in context. */
  onReveal?: (from: number, to: number) => void;
  /** Replace the page's text with a restored Version. */
  onRestore?: (text: string) => void;
  /** Save pending edits before a Version is named. */
  flush?: () => Promise<void>;
  /**
   * Reading mode: Properties are fixed, and nothing here writes the body —
   * no Link on a Linkable name, no Version restore (PLAN §23.5). Everything
   * that only reads stays.
   */
  locked?: boolean;
  /**
   * The Outline's way onto the editor (PLAN §35.3): the editor, to read its
   * top visible line, the element that scrolls it, and the jump to a heading.
   * Without `onJump` a Writing shows no Outline.
   */
  editorView?: EditorView | null;
  scroller?: HTMLElement | null;
  onJump?: (pos: number) => void;
}

export function RightPanel({
  doc,
  inSheet,
  fm,
  onFmChange,
  detected,
  body,
  onBodyChange,
  onReveal,
  onRestore,
  flush,
  locked = false,
  editorView,
  scroller,
  onJump,
}: Props) {
  const t = useT();
  const id = doc.summary.id;
  const type = doc.summary.type;
  const writing = WRITING_TYPES.includes(type);

  // Anything written anywhere may point here, so the panel's lists move with
  // the whole vault — and with this document's own mtime, because saving the
  // page you are looking at is the commonest way to change what they say.
  const { data: backlinksData } = useQuery<Backlink[]>({
    key: [id, doc.summary.mtime],
    deps: { any: true },
    fetch: () => api.backlinks(id),
  });
  const { data: candidatesData } = useQuery<CandidateList>({
    key: [id, doc.summary.mtime],
    deps: { any: true },
    enabled: type === "composition",
    fetch: () => api.candidates(id),
  });
  const { data: trailData } = useQuery<TrailEntry[]>({
    key: [id, doc.summary.mtime],
    deps: { types: ["clipping", "note", "source"] },
    enabled: type === "source",
    fetch: () => api.sourceTrail(id),
  });
  const { data: childrenData } = useQuery<DocSummary[]>({
    key: [id, doc.summary.mtime],
    deps: { types: ["source"] },
    enabled: type === "source",
    fetch: () => api.sourceChildren(id),
  });
  const backlinks = useMemo(() => backlinksData ?? [], [backlinksData]);
  const candidates = useMemo(() => candidatesData?.items ?? [], [candidatesData]);
  const trail = useMemo(() => trailData ?? [], [trailData]);
  const children = useMemo(() => childrenData ?? [], [childrenData]);

  // What the editor holds, which is not quite what is on disk: CodeMirror
  // normalises every line ending to "\n" when it loads a document. A file
  // written on Windows is CRLF, so offsets measured against the file are one
  // character per preceding line ahead of the same text in the editor — which
  // put the selection a few characters off and the insert on the wrong words.
  // Everything here works in the editor's own text, so the offsets the engine
  // returns are the offsets the editor understands.
  const editorBody = useMemo(() => body?.replace(/\r\n/g, "\n"), [body]);

  // The Outline follows the text as typed, so it is read from the editor's
  // text, not the index (PLAN §35.3).
  const outlineEntries = useMemo(
    () => (writing && editorBody ? outline(editorBody) : []),
    [writing, editorBody],
  );

  // Linkables follow the text, so they are debounced and stale-guarded the way
  // Passage detection is: the answer is thrown away if the text moved on while
  // the engine was working.
  const { data: linkablesData } = useQuery<Linkable[]>({
    key: [id, editorBody ?? ""],
    deps: { types: LINKABLE_TARGET_TYPES },
    enabled: writing && editorBody != null,
    debounce: 180,
    fetch: () => api.linkables(id, editorBody!),
  });
  const linkables = useMemo(() => linkablesData ?? [], [linkablesData]);
  // Bible places the text names and the Vault does not hold (PLAN §51): the
  // same text, the same wait. Any page's title or Alias can hold a name.
  const namedPlacesOn = writing && editorBody != null && !locked;
  const { data: namedPlacesData, refetch: refetchNamedPlaces } = useQuery<NamedPlacesAnswer>({
    key: [editorBody ?? ""],
    deps: { any: true },
    enabled: namedPlacesOn,
    debounce: 180,
    fetch: () => api.namedPlaces(editorBody!),
  });
  const namedPlaces = useMemo(() => namedPlacesData?.places ?? [], [namedPlacesData]);
  // A name was hidden or shown, here (from any panel: Undo can come after
  // another document opened) or on a Paired Device (the hidden names are a
  // synced settings file): ask again, while the group is shown.
  const namedPlacesOnNow = useRef(namedPlacesOn);
  namedPlacesOnNow.current = namedPlacesOn;
  useEffect(() => {
    const again = () => {
      if (namedPlacesOnNow.current) refetchNamedPlaces();
    };
    const offLocal = onHiddenPlacesChanged(again);
    let un: (() => void) | undefined;
    let gone = false;
    api
      .onConfigChanged((names) => {
        if (names.includes("hidden-places.json")) again();
      })
      .then((u) => (gone ? u() : (un = u)))
      .catch(() => {});
    return () => {
      gone = true;
      offLocal();
      un?.();
    };
  }, [refetchNamedPlaces]);
  // The text as it is when a Place made from one of them is linked: the
  // Place is written first, and the user may type meanwhile.
  const bodyNow = useRef(editorBody);
  bodyNow.current = editorBody;
  const { docs, createDoc, announceBoardSaved } = useStore();
  const lang = useLang();
  // One click on a Bible place (PLAN §51): the Place as picking it from the
  // New Place list makes it, then a link at its first occurrence, through
  // the editor like a Linkable's, so one undo takes it out. Nothing is
  // linked when the Place could not be made.
  const makeNamedPlace = async (n: NamedPlace, hit: GazetteerHit): Promise<boolean> => {
    const places = docs.filter((d) => d.type === "place");
    const p = pickedPlace(hit, lang, places);
    let made: DocSummary;
    try {
      made = (await createDoc("place", p.title, p.fields, undefined, false)).summary;
    } catch (e) {
      toast.error(String(e));
      return false;
    }
    const body = bodyNow.current;
    if (body == null || !onBodyChange) return true;
    // A page already titled so makes the title ambiguous: linked by its path.
    const twins = docs.filter((d) => d.id !== made.id && d.title.toLowerCase() === made.title.toLowerCase());
    const next = linkInBody(body, { ...n, ambiguous: twins.length ? [made, ...twins] : [] }, made);
    if (!next) toast(t.link_moved);
    else onBodyChange(next.body);
    return true;
  };

  // The Candidates panel's way onto the Board (PLAN §17.10). The card goes
  // through the Board when it is on screen beside the talk; otherwise the
  // Board is written here and announced, so the Candidate moves to "On the
  // Board" without the Board ever being opened.
  const placeCandidate = (c: Candidate) => {
    placeOnBoard(id, c.doc, api)
      .then((wrote) => {
        if (wrote) announceBoardSaved();
        toast(t.placed_on_board(c.doc.label));
      })
      .catch((e) => toast.error(String(e)));
  };

  return (
    <aside
      data-testid="right-panel"
      // Which document it describes: with two Panes, the last-used one's.
      data-doc={doc.summary.id}
      className={cn(
        "thin-scroll flex flex-col overflow-y-auto bg-sidebar text-sidebar-foreground",
        inSheet ? "h-full w-full" : "w-80 shrink-0 border-l",
      )}
    >
      <Properties doc={doc} fm={fm} onFmChange={onFmChange} locked={locked} />
      {outlineEntries.length > 0 && onJump && (
        // Reading mode too: choosing a heading only scrolls (PLAN §35.3).
        <div data-testid="outline">
          <Section title={t.outline} count={outlineEntries.length}>
            <OutlineList
              entries={outlineEntries}
              text={editorBody!}
              view={editorView}
              scroller={scroller}
              onJump={onJump}
            />
          </Section>
        </div>
      )}
      {writing && editorBody != null && onBodyChange && !locked && (
        <Linkables
          items={linkables}
          // Both actions resolve the position the same way, so the words the
          // label selects are always the words the icon would link. Reading
          // the offset raw in one place and re-finding it in the other is how
          // they came to disagree by a few characters.
          onReveal={(l) => {
            const at = resolve(editorBody, l);
            if (at == null) return void toast(t.link_moved);
            onReveal?.(at, at + l.matched.length);
          }}
          onLink={(l, target) => {
            const next = linkInBody(editorBody, l, target);
            if (!next) return void toast(t.link_moved);
            onBodyChange(next.body);
          }}
        />
      )}
      {writing && editorBody != null && onBodyChange && !locked && (
        <NamedPlaces
          items={namedPlaces}
          hidden={namedPlacesData?.hidden ?? []}
          onReveal={(n) => {
            const at = resolve(editorBody, n);
            if (at == null) return void toast(t.link_moved);
            onReveal?.(at, at + n.matched.length);
          }}
          onLink={makeNamedPlace}
          onHide={hideNamedPlace}
          onShow={showNamedPlace}
        />
      )}
      {type === "composition" && (
        <Candidates
          sources={
            <SourcesRow
              composition={id}
              fm={fm}
              parsed={doc.frontmatter.sources}
              refs={candidatesData?.sources}
              onFmChange={onFmChange}
              locked={locked}
            />
          }
          items={candidates}
          total={candidatesData?.total ?? 0}
          detected={detected}
          composition={id}
          locked={locked}
          // Placing a card is an edit to the Board, so not while locked.
          onPlace={locked ? undefined : (c) => placeCandidate(c)}
        />
      )}
      {type === "composition" && onRestore && (
        <Versions
          id={id}
          mtime={doc.summary.mtime}
          // A Version can still be read and compared while locked; restoring
          // it is an edit (PLAN §23.5).
          onRestore={locked ? undefined : onRestore}
          flush={flush}
        />
      )}
      {type === "source" && (
        <SourceTrail trail={trail} childrenDocs={children} />
      )}
      <Backlinks items={backlinks} subject={SUBJECT_TYPES.includes(type)} />
    </aside>
  );
}

export function Section({
  title,
  count,
  countTestId,
  triggerTestId,
  hint,
  children,
  defaultOpen = true,
}: {
  title: string;
  count?: number;
  /** For a test to read the count by. */
  countTestId?: string;
  /** For a test to open or close the Section by, whatever the language. */
  triggerTestId?: string;
  hint?: string;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  return (
    <Collapsible defaultOpen={defaultOpen} className="border-b">
      <CollapsibleTrigger data-testid={triggerTestId} className="group flex w-full items-center gap-1.5 px-3 py-2.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase transition-colors hover:text-foreground">
        <ChevronRight className="size-3.5 transition-transform group-data-[state=open]:rotate-90" />
        <span className="flex-1 text-left">{title}</span>
        {count != null && (
          <span className="font-normal tabular-nums" data-testid={countTestId}>{count}</span>
        )}
      </CollapsibleTrigger>
      <CollapsibleContent className="px-3 pb-3">
        {hint && <p className="mb-2 text-xs text-muted-foreground">{hint}</p>}
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}

export function Properties({
  doc,
  fm,
  onFmChange,
  inline,
  hide,
  onAddDate,
  hints,
  locked = false,
  columnsBy = "window",
}: {
  doc: DocumentPayload;
  fm: string;
  onFmChange: (fm: string) => void;
  inline?: boolean;
  /**
   * Inline, what decides two columns: the window's width, or that of the
   * nearest `@container` (a Dashboard card, however narrow, in a wide window).
   */
  columnsBy?: "window" | "container";
  /** Reading mode: every value shown, none editable (PLAN §23.5). */
  locked?: boolean;
  /**
   * Properties another part of this screen is editing, left out so the same
   * value is not offered twice.
   *
   * Hidden because *owned here*, not because of what the Property is: a Hub
   * hands over every Date its Dates section edits (`propertiesLeftOut`), while
   * the same document in the editor's panel — where no Dates section exists —
   * still shows them, so
   * a Property is never left with nothing to edit it.
   */
  hide?: readonly string[];
  /**
   * Where a Date named in "Add property" goes instead of the file, on a Hub
   * whose Dates section edits it: there it opens an empty field, and nothing
   * is written, type included, until a value is typed. Beside a Writing there
   * is none, and the Date is written at once, empty, like any other type.
   */
  onAddDate?: (name: string) => void;
  /** A line shown under a Property's row, by name: why it is here and not elsewhere. */
  hints?: Readonly<Record<string, string>>;
}) {
  const s = useStore();
  const t = useT();
  const [adding, setAdding] = useState("");
  const [addingType, setAddingType] = useState<PropertyType>("text");
  // Why the name just submitted was refused; cleared as soon as it is edited.
  const [addError, setAddError] = useState<string | null>(null);
  const addErrorId = useId();
  const hidden = useMemo(() => new Set(hide ?? []), [hide]);
  const entries = useMemo(
    () =>
      Object.entries(doc.frontmatter).filter(
        ([k]) => panelShows(doc.summary.type, k) && !hidden.has(k),
      ),
    [doc.frontmatter, doc.summary.type, hidden],
  );
  const set = (k: string, v: string) => onFmChange(setField(fm, k, v));
  const isScripture =
    doc.summary.type === "book" ||
    doc.summary.type === "chapter" ||
    doc.summary.type === "verse";
  const check = checkNewProperty(adding, s.schema.types);
  const newName = nameTyped(check);
  const knownType = check.ok ? check.known : undefined;
  const stacked = inline === true && columnsBy === "container";
  const layout = propertyLayout(stacked);
  // Not a component defined inline: that would remount every input on each render.
  // A disabled fieldset turns off every control inside it — inputs, selects,
  // the type menus — so no widget needs to learn about the lock one by one.
  const body = (
    <fieldset
      disabled={locked}
      data-testid="properties"
      data-locked={locked || undefined}
      className={
        inline
          ? cn("grid min-w-0 gap-1.5", columnsBy === "window" ? "sm:grid-cols-2" : "@lg:grid-cols-2")
          : "min-w-0 space-y-1.5"
      }
    >
      <div className={cn(layout.row, "text-sm")}>
        <span className={cn(layout.label, "shrink-0 truncate text-xs text-muted-foreground")}>
          {t.type}
        </span>
        {isScripture ? (
          <span className="flex items-center gap-2 text-xs">
            <TypeDot type={doc.summary.type} />
            {t.types[doc.summary.type]}
          </span>
        ) : (
          <Select
            value={fmString(doc.frontmatter.type) || "note"}
            onValueChange={(v) => set("type", v)}
          >
            <SelectTrigger size="sm" className="h-7 flex-1 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CREATABLE_TYPES.map((x) => (
                <SelectItem key={x} value={x}>
                  <TypeDot type={x} />
                  {t.types[x]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
      {entries
        .filter(([k]) => k !== "type")
        .map(([k, v]) => (
          <PropertyRow
            key={k}
            name={k}
            value={v}
            propType={s.schema.types[k] ?? "text"}
            fm={fm}
            onFmChange={onFmChange}
            docType={doc.summary.type}
            locked={locked}
            hint={hints?.[k]}
          />
        ))}
      {!locked && (
      <form
        className="flex min-w-0 flex-wrap items-center gap-1 pt-1"
        data-testid="add-property"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!check.ok) {
            setAddError(nameProblem(check, t));
            return;
          }
          // `Born` on a page holding `born` is that Property, already here:
          // adding it again would blank its value.
          if (Object.hasOwn(doc.frontmatter, newName)) {
            setAdding("");
            setAddingType("text");
            return;
          }
          const type = knownType ?? addingType;
          if (type === "date" && onAddDate) {
            onAddDate(newName);
          } else {
            if (!knownType) await s.setPropertyType(newName, type);
            onFmChange(
              setField(
                fm,
                newName,
                type === "checkbox" ? false : type === "list" ? [] : "",
              ),
            );
          }
          setAdding("");
          setAddingType("text");
        }}
      >
        <Input
          className="h-7 min-w-0 flex-1 text-xs"
          placeholder={`+ ${t.add_property}`}
          value={adding}
          onChange={(e) => {
            setAdding(e.target.value);
            setAddError(null);
          }}
          data-testid="add-property-input"
          aria-invalid={addError ? true : undefined}
          aria-describedby={addError ? addErrorId : undefined}
        />
        {newName &&
          (knownType ? (
            <span className="shrink-0 text-[10px] text-muted-foreground">
              {t.property_types[knownType]}
            </span>
          ) : (
            <Select
              value={addingType}
              onValueChange={(v) => setAddingType(v as PropertyType)}
            >
              <SelectTrigger
                size="sm"
                className="h-7 w-24 shrink-0 text-xs"
                aria-label={t.property_type}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PROPERTY_TYPES.map((x) => (
                  <SelectItem key={x} value={x} data-testid={`property-type-${x}`}>
                    {t.property_types[x]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ))}
        {addError && (
          <FieldError id={addErrorId} testId="add-property-error">
            {addError}
          </FieldError>
        )}
      </form>
      )}
    </fieldset>
  );
  if (!inline) return <Section title={t.properties}>{body}</Section>;
  return stacked ? <StackedLabels.Provider value>{body}</StackedLabels.Provider> : body;
}

/** The hint an empty Property field shows, by its type. */
function placeholderFor(
  propType: PropertyType,
  t: ReturnType<typeof useT>,
): string | undefined {
  switch (propType) {
    case "date":
      return t.date_placeholder;
    case "calendar":
      return t.calendar_placeholder;
    case "link":
      return "[[…]]";
    default:
      return undefined;
  }
}

/** One Property: widget chosen by its type (ADR 0006); the key opens a menu to retype it. */
function PropertyRow({
  name,
  value,
  propType,
  fm,
  onFmChange,
  docType,
  locked,
  hint,
}: {
  name: string;
  value: unknown;
  propType: PropertyType;
  fm: string;
  onFmChange: (fm: string) => void;
  /** The page's type: a Note's or a Clipping's `source` is the Source picker (spec #326). */
  docType: DocType;
  locked: boolean;
  /** A line under the row, indented past the label. */
  hint?: string;
}) {
  const t = useT();
  const layout = usePropertyLayout();
  const sourcePlace = sourcePropertyPlace(docType, name);
  // A Clipping's Source stays: no "Remove property", no Remove (spec #326).
  const removable = propertyRemovable(docType, name);
  const shown = Array.isArray(value)
    ? value.map(fmString).join(", ")
    : fmString(value);
  // What a Date or calendar date field holds as typed, for its preview and
  // picker; the field itself stays uncontrolled and commits on blur like
  // every other Property.
  const tracksTyped = propType === "date" || propType === "calendar";
  const [typed, setTyped] = useState(shown);
  useEffect(() => setTyped(shown), [shown]);
  const links = propertyLinks(value, propType === "link");
  /** A picker's pick: the field shows it and it is written at once. */
  const pickText = (text: string) => {
    setTyped(text);
    commit(text);
  };
  const commit = (val: string) => {
    if (val === shown) return;
    switch (propType) {
      case "list":
        onFmChange(
          setField(
            fm,
            name,
            // A site's position has a comma of its own (ADR 0033).
            name === "possible_sites"
              ? splitSites(val, Array.isArray(value) ? value.map(fmString) : [])
              : val
                  .split(",")
                  .map((x) => x.trim())
                  .filter(Boolean),
          ),
        );
        break;
      case "number": {
        const text = val.trim();
        onFmChange(setField(fm, name, isNumberText(text) ? Number(text) : val));
        break;
      }
      case "checkbox": {
        const text = val.trim();
        onFmChange(
          setField(fm, name, text === "true" || text === "false" ? text === "true" : val),
        );
        break;
      }
      case "link":
        onFmChange(
          setField(
            fm,
            name,
            val.trim() && !/^\[\[.*\]\]$/.test(val.trim())
              ? `[[${val.trim()}]]`
              : val,
          ),
        );
        break;
      default:
        onFmChange(setField(fm, name, val));
    }
  };
  const inputType = inputTypeFor(propType, shown);
  // What the field itself held when it was entered. An input can hold less than
  // `shown` (a text input drops line breaks), so only a difference from this is
  // an edit; leaving an untouched field writes nothing.
  const entered = useRef<string | null>(null);
  const retypable = !RESERVED_PROPERTIES.includes(name);
  // The label is translated for a built-in; the tooltip keeps the front-matter
  // name, so what to search the vault for is always a hover away.
  const label = (
    <span
      className={cn(layout.label, "shrink-0 truncate text-xs text-muted-foreground")}
      title={`${name} · ${t.property_types[propType]}`}
    >
      {propertyLabel(name, t, docType)}
    </span>
  );
  const menu = retypable ? (
    <PropertyMenu
      name={name}
      propType={propType}
      onRemove={removable ? () => onFmChange(removeField(fm, name)) : undefined}
      className={layout.label}
    >
      {label}
    </PropertyMenu>
  ) : (
    label
  );
  const plain = (
    <div
      className="min-w-0 space-y-0.5"
      data-testid={`property-${name}`}
      data-prop-type={propType}
    >
      <div className={cn(layout.row, "text-sm")}>
        {menu}
        {inputType === "checkbox" ? (
          <input
            type="checkbox"
            className="size-4"
            aria-label={propertyLabel(name, t, docType)}
            checked={value === true || shown === "true"}
            onChange={(e) => onFmChange(setField(fm, name, e.target.checked))}
          />
        ) : (
          <Input
            className="h-7 min-w-0 flex-1 text-xs"
            key={name + shown}
            defaultValue={shown}
            aria-label={propertyLabel(name, t, docType)}
            type={inputType}
            step={inputType === "number" ? "any" : undefined}
            placeholder={placeholderFor(propType, t)}
            onChange={tracksTyped ? (e) => setTyped(e.target.value) : undefined}
            onFocus={(e) => {
              entered.current = e.target.value;
            }}
            onBlur={(e) => {
              // A number left half-typed ("5e") reads as "", like a field
              // emptied on purpose: put the value back rather than blank it.
              if (e.target.validity.badInput) e.target.value = shown;
              else if (e.target.value !== entered.current) commit(e.target.value);
            }}
          />
        )}
        {propType === "date" && (
          <DatePicker text={typed} testId={`date-picker-${name}`} onPick={pickText} />
        )}
        {propType === "calendar" && (
          <CalendarPicker
            text={typed}
            testId={`calendar-picker-${name}`}
            onPick={pickText}
          />
        )}
        {links.length === 1 && <OpenLink target={links[0].target} testId={`property-${name}-open`} />}
      </div>
      {locked && links.length > 1 && (
        // Several pages, in a field that can't be used: each by its name.
        <div className={cn(layout.pastLabel, "flex min-w-0 flex-wrap gap-x-3 gap-y-0.5 text-xs")}>
          {links.map((l) => (
            <OpenLink key={l.target} target={l.target} testId={`property-${name}-open`}>
              {l.shown}
            </OpenLink>
          ))}
        </div>
      )}
      {propType === "date" && (
        // Indented past the label (w-24 + gap-2), under the value it reads;
        // not indented where the label is above the value.
        <DatePreview
          text={typed}
          testId={`date-preview-${name}`}
          className={layout.pastLabel}
        />
      )}
      {hint && (
        <p data-testid={`property-hint-${name}`} className={cn(layout.pastLabel, "text-xs break-words text-muted-foreground")}>
          {hint}
        </p>
      )}
    </div>
  );
  if (!sourcePlace) return plain;
  // A value that is one link, or nothing, is chosen with the Source picker; a
  // list or plain text keeps the plain field.
  return (
    <SourcePropertyRow
      name={name}
      value={value}
      propType={propType}
      place={sourcePlace}
      removable={removable}
      label={menu}
      fm={fm}
      onFmChange={onFmChange}
      locked={locked}
      plain={plain}
    />
  );
}

function kindLabel(b: Backlink, via: string, inferred: string): string {
  if (b.kind === "mention" && b.via)
    return `${via} ${b.via}${b.inferred ? ` · ${inferred}` : ""}`;
  if (b.kind === "tag") return "#";
  if (b.kind === "property") return b.property ?? "";
  if (b.kind === "embed") return "![[ ]]";
  return "";
}

function BacklinkItem({ b }: { b: Backlink }) {
  const s = useStore();
  const t = useT();
  const label = kindLabel(b, t.via, t.inferred);
  return (
    <li>
      <button
        type="button"
        className="w-full rounded-md px-2 py-1.5 text-left transition-colors hover:bg-accent"
        {...s.openDocClicks(b.doc.id)}
      >
        <div className="flex items-center gap-2 text-sm">
          <TypeDot type={b.doc.type} />
          <span className="min-w-0 flex-1 truncate font-medium">
            {b.doc.label}
          </span>
          <EventDate doc={b.doc} />
          {label && (
            <Badge
              variant="outline"
              className="h-4 shrink-0 px-1 text-[10px] font-normal text-muted-foreground"
            >
              {label}
            </Badge>
          )}
        </div>
        {b.excerpt && (
          <div className="mt-0.5 line-clamp-2 pl-4 text-xs text-muted-foreground">
            {b.excerpt}
          </div>
        )}
      </button>
    </li>
  );
}

/**
 * One document that Mentions this page, however many times it does so.
 *
 * The row opens the document, as it always has. A document that Mentions the
 * page more than once also gets a chevron, which reveals the occurrences —
 * each with its own excerpt and marker, exactly as the list showed them when
 * every occurrence was a row of its own. The chevron is a sibling of the main
 * button rather than a child: a button inside a button is invalid markup, and
 * the Linkables rows already pair a label button with an icon button this way.
 */
function BacklinkGroupItem({ g }: { g: BacklinkGroup }) {
  const s = useStore();
  const t = useT();
  const [open, setOpen] = useState(false);
  const many = g.items.length > 1;
  const { shown, more } = viaSummary(g.via);
  // The row speaks for the whole Note; each Section gets its own entry.
  const excerpt = wholeExcerpt(g.items);
  const entries = useMemo(() => sectionEntries(g.items), [g.items]);
  return (
    <li data-testid="backlink-row">
      <div className="flex items-start gap-1">
        <button
          type="button"
          className="min-w-0 flex-1 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-accent"
          {...s.openDocClicks(g.first.doc.id)}
        >
          <div className="flex items-center gap-2 text-sm">
            <TypeDot type={g.first.doc.type} />
            <span className="min-w-0 flex-1 truncate font-medium">
              {g.first.doc.label}
            </span>
            <EventDate doc={g.first.doc} />
            {many && (
              <span
                data-testid="backlink-count"
                className="shrink-0 text-[10px] text-muted-foreground tabular-nums"
              >
                {t.backlink_mentions(g.items.length)}
              </span>
            )}
          </div>
          {(g.kinds.length > 0 || shown.length > 0) && (
            <div className="mt-0.5 flex flex-wrap items-center gap-1 pl-4">
              {g.kinds.map((k) => (
                <Badge
                  key={k}
                  variant="outline"
                  className="h-4 shrink-0 px-1 text-[10px] font-normal text-muted-foreground"
                >
                  {kindMarker(k, g.first.property)}
                </Badge>
              ))}
              {shown.length > 0 && (
                <Badge
                  variant="outline"
                  className="h-4 min-w-0 px-1 text-[10px] font-normal text-muted-foreground"
                >
                  <span className="truncate">
                    {t.via} {shown.join(", ")}
                    {more > 0 ? ` ${t.via_more(more)}` : ""}
                    {g.inferred ? ` · ${t.inferred}` : ""}
                  </span>
                </Badge>
              )}
            </div>
          )}
          {excerpt && (
            <div className="mt-0.5 line-clamp-2 pl-4 text-xs text-muted-foreground">
              {excerpt}
            </div>
          )}
        </button>
        {many && (
          <Button
            variant="ghost"
            size="icon-xs"
            className="mt-1 shrink-0"
            aria-label={open ? t.backlink_collapse : t.backlink_expand}
            aria-expanded={open}
            data-testid="backlink-expand"
            onClick={() => setOpen((x) => !x)}
          >
            <ChevronRight
              className={cn("transition-transform", open && "rotate-90")}
            />
          </Button>
        )}
      </div>
      <SectionEntries docId={g.first.doc.id} entries={entries} />
      {open && (
        <ul className="ml-4 border-l pl-1" data-testid="backlink-occurrences">
          {g.items.map((b, i) => (
            <BacklinkItem key={i} b={b} />
          ))}
        </ul>
      )}
    </li>
  );
}

/** The marker for one kind, without the `via` label a Mention carries. */
function kindMarker(kind: BacklinkKind, property: string | null): string {
  if (kind === "tag") return "#";
  if (kind === "property") return property ?? "";
  if (kind === "embed") return "![[ ]]";
  return "";
}

export function Backlinks({
  items,
  subject,
  inline,
}: {
  items: Backlink[];
  subject: boolean;
  inline?: boolean;
}) {
  const s = useStore();
  const t = useT();
  // One row per document (ADR-free, but see CONTEXT.md "Backlink"): the engine
  // still returns one row per Mention, and the panel collapses them here.
  const rows = useMemo(() => groupBacklinks(items), [items]);
  const groups = useMemo(() => {
    if (!subject) return [{ label: null as string | null, items: rows }];
    const byBook = new Map<number, BacklinkGroup[]>();
    const other: BacklinkGroup[] = [];
    // `first_verse` belongs to the document, so every Mention a document makes
    // falls in the same Book and a grouped row has exactly one.
    for (const g of rows) {
      if (g.first.doc.first_verse == null) other.push(g);
      else {
        const bk = unpackVerse(g.first.doc.first_verse).book;
        byBook.set(bk, [...(byBook.get(bk) ?? []), g]);
      }
    }
    const out = [...byBook.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([bk, its]) => ({
        label: s.books.find((x) => x.number === bk)?.name ?? String(bk),
        items: its.sort(
          (a, b) =>
            (a.first.doc.first_verse ?? 0) - (b.first.doc.first_verse ?? 0),
        ),
      }));
    if (other.length) out.push({ label: t.other_docs, items: other });
    return out;
  }, [rows, subject, s.books, t.other_docs]);
  const content =
    rows.length === 0 ? (
      <div className="text-xs text-muted-foreground">{t.no_backlinks}</div>
    ) : (
      groups.map((g, i) => (
        <div key={i} className="mb-2 last:mb-0">
          {g.label && (
            <div className="mb-1 px-2 text-xs font-semibold text-muted-foreground">
              {g.label}
            </div>
          )}
          <ul className="space-y-0.5">
            {g.items.map((row, j) => (
              <BacklinkGroupItem key={j} g={row} />
            ))}
          </ul>
        </div>
      ))
    );
  if (inline)
    return (
      <section data-testid="backlinks">
        <PanelTitle className="mb-3">
          {t.backlinks}
          {rows.length > 0 && (
            <span className="ml-2 font-normal tabular-nums">{rows.length}</span>
          )}
        </PanelTitle>
        {subject && rows.length > 0 && (
          <p className="mb-2 text-xs text-muted-foreground">{t.book_order}</p>
        )}
        {content}
      </section>
    );
  return (
    <div data-testid="backlinks">
      <Section
        title={t.backlinks}
        count={rows.length}
        hint={subject && rows.length ? t.book_order : undefined}
      >
        {content}
      </Section>
    </div>
  );
}

/**
 * One document that writes the Hub's name without linking it (PLAN §35.2).
 *
 * The row's link button links its first occurrence, each Section entry's the
 * first in that Section. A document that writes the name more than once also
 * gets a chevron, as a Backlinks row does, revealing every occurrence with
 * its own excerpt and link button, so none is out of reach.
 */
function UnlinkedGroupItem({
  g,
  busy,
  link,
}: {
  g: UnlinkedGroup;
  busy: boolean;
  link: (list: UnlinkedMention[]) => void;
}) {
  const s = useStore();
  const t = useT();
  const [open, setOpen] = useState(false);
  const many = g.items.length > 1;
  const label = g.first.doc.label;
  const linkButton = (
    m: UnlinkedMention,
    testid: string,
    where: string[],
    className: string,
  ) => (
    <Button
      variant="ghost"
      size="icon-xs"
      className={cn("shrink-0 text-muted-foreground hover:text-link", className)}
      disabled={busy}
      aria-label={`${t.link_mention}: ${[label, ...where].join(CRUMB)}`}
      data-testid={testid}
      data-target={label}
      onClick={() => link([m])}
    >
      <Link2 />
    </Button>
  );
  return (
    <li data-testid="unlinked-row">
      <div className="flex items-start gap-1">
        <button
          type="button"
          className="min-w-0 flex-1 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-accent"
          {...s.openDocClicks(g.first.doc.id)}
        >
          <div className="flex items-center gap-2 text-sm">
            <TypeDot type={g.first.doc.type} />
            <span className="min-w-0 flex-1 truncate font-medium">{label}</span>
          </div>
          {g.excerpt && (
            <div className="mt-0.5 line-clamp-2 pl-4 text-xs text-muted-foreground">
              {g.excerpt}
            </div>
          )}
        </button>
        {many && (
          <Button
            variant="ghost"
            size="icon-xs"
            className="mt-1 shrink-0"
            aria-label={open ? t.backlink_collapse : t.backlink_expand}
            aria-expanded={open}
            data-testid="unlinked-expand"
            onClick={() => setOpen((x) => !x)}
          >
            <ChevronRight
              className={cn("transition-transform", open && "rotate-90")}
            />
          </Button>
        )}
        {linkButton(g.first, "unlinked-link", [], "mt-1")}
      </div>
      <SectionEntries
        docId={g.first.doc.id}
        entries={g.sections}
        action={(e) =>
          linkButton(e.first, "unlinked-section-link", e.section, "mt-0.5")
        }
      />
      {open && (
        <ul className="ml-4 border-l pl-1" data-testid="unlinked-occurrences">
          {g.items.map((m) => {
            const section = m.section ?? [];
            return (
              <li
                key={m.start}
                data-testid="unlinked-occurrence"
                className="flex items-start gap-1"
              >
                <button
                  type="button"
                  className="min-w-0 flex-1 rounded-md px-2 py-1 text-left transition-colors hover:bg-accent"
                  {...s.openDocClicks(
                    m.doc.id,
                    section.length ? section : undefined,
                  )}
                >
                  {section.length > 0 && <SectionLabel path={section} />}
                  <div className="mt-0.5 line-clamp-2 text-xs text-muted-foreground break-words">
                    {m.excerpt}
                  </div>
                </button>
                {linkButton(m, "unlinked-occurrence-link", section, "mt-0.5")}
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}

/**
 * Documents that write this Hub's name without linking it (ADR 0011).
 *
 * Rendered where Backlinks are: `inline` in a Hub's pane, since a Hub does not
 * use the right panel. The two sections are adjacent on purpose — they are the
 * same question asked twice — and their contents never overlap, because a
 * document that already links is a Backlink and nothing else.
 */
export function UnlinkedMentions({
  target,
  data,
  inline,
  onChanged,
}: {
  target: DocSummary;
  data: UnlinkedMentionsData;
  inline?: boolean;
  /**
   * Refetch after a write. The vault watcher also fires, but it arrives as a
   * Tauri event, which does not exist when the UI runs in a plain browser
   * against the dev bridge — so the list refreshes from the call it just made
   * rather than waiting for news of its own edit.
   */
  onChanged: () => void;
}) {
  const s = useStore();
  const t = useT();
  const [busy, setBusy] = useState(false);
  const { items, total } = data;

  // One row per document, with an entry per Section the name is written in
  // (PLAN §35.2). "Link all" takes only the first occurrence in each
  // document, because repeating a link every paragraph is bad writing rather
  // than a gap.
  const groups = useMemo(() => groupUnlinked(items), [items]);
  const firstPerDoc = useMemo(() => groups.map((g) => g.first), [groups]);

  const link = async (list: UnlinkedMention[]) => {
    if (busy || list.length === 0) return;
    setBusy(true);
    try {
      const r = await api.linkMentions(
        target.id,
        list.map((m) => ({
          docId: m.doc.id,
          start: m.start,
          end: m.end,
          matched: m.matched,
        })),
      );
      const msg = [
        t.linked_toast(r.linked.length),
        r.skipped.length ? t.linked_skipped(r.skipped.length) : "",
      ]
        .filter(Boolean)
        .join(" ");
      toast(msg, {
        action: r.linked.length
          ? {
              label: t.undo,
              onClick: () => {
                api
                  .undoLinkMentions(r.linked.map((e) => [e.id, e.before]))
                  .then(() => {
                    toast(t.undone);
                    onChanged();
                  })
                  .catch(console.error);
              },
            }
          : undefined,
      });
      onChanged();
    } catch (e) {
      console.error(e);
    } finally {
      setBusy(false);
    }
  };

  const confirmAll = () =>
    s.setDialog({
      kind: "confirm",
      title: t.link_all_title(firstPerDoc.length),
      body: t.link_all_body,
      items: firstPerDoc.map((m) => m.doc.title),
      confirmLabel: t.link_all,
      onConfirm: () => link(firstPerDoc),
    });

  const content = (
    <>
      {firstPerDoc.length > 1 && (
        <Button
          variant="outline"
          size="sm"
          className="mb-2 min-h-7 w-full"
          disabled={busy}
          onClick={confirmAll}
          data-testid="link-all"
        >
          {t.link_all}
        </Button>
      )}
      {items.length === 0 ? (
        <div className="text-xs text-muted-foreground">
          {t.no_unlinked_mentions}
        </div>
      ) : (
        <ul className="space-y-0.5">
          {groups.map((g) => (
            <UnlinkedGroupItem
              key={g.first.doc.id}
              g={g}
              busy={busy}
              link={link}
            />
          ))}
        </ul>
      )}
      {total > items.length && (
        <p className="mt-2 text-xs text-muted-foreground">
          {t.unlinked_more(total)}
        </p>
      )}
    </>
  );

  if (inline)
    return (
      <section data-testid="unlinked-mentions">
        <PanelTitle className="mb-3">
          {t.unlinked_mentions}
          {total > 0 && (
            <span className="ml-2 font-normal tabular-nums">{total}</span>
          )}
        </PanelTitle>
        <p className="mb-2 text-xs text-muted-foreground">
          {t.unlinked_mentions_hint}
        </p>
        {content}
      </section>
    );
  return (
    <div data-testid="unlinked-mentions">
      <Section
        title={t.unlinked_mentions}
        count={total}
        hint={t.unlinked_mentions_hint}
      >
        {content}
      </Section>
    </div>
  );
}

/**
 * Names in the document being written that could become Mentions.
 *
 * One row per target, not per occurrence: the decision is "should this
 * document link to Barnabas", asked once. Clicking the row selects the
 * occurrence in the editor; the icon inserts the link there, through the
 * editor's own dispatch so the user's undo works normally.
 */
export function Linkables({
  items,
  onLink,
  onReveal,
}: {
  items: Linkable[];
  onLink: (l: Linkable, target: DocSummary) => void;
  onReveal: (l: Linkable) => void;
}) {
  const t = useT();
  const root = useRef<HTMLDivElement>(null);
  // The row whose menu linked a page: its menu's trigger goes with the row,
  // so the focus moves on to the next row's link, else the previous one's,
  // else the section's header (CLAUDE.md, Keyboard focus).
  const picked = useRef<number | null>(null);
  const focusAfterPick = (e: Event) => {
    const i = picked.current;
    picked.current = null;
    if (i == null) return;
    e.preventDefault();
    const links = root.current?.querySelectorAll<HTMLElement>("[data-testid=linkable-link]") ?? [];
    const next = links[i + 1] ?? links[i - 1] ?? root.current?.querySelector<HTMLElement>("button");
    next?.focus();
  };
  return (
    <div ref={root}>
      <Section title={t.linkables} count={items.length} hint={t.linkables_hint}>
        <div data-testid="linkables" />
        {items.length === 0 ? (
          <div className="text-xs text-muted-foreground">{t.no_linkables}</div>
        ) : (
          <ul className="space-y-0.5">
            {items.map((l, i) => (
              <li key={l.doc.id} className="flex items-start gap-1">
                <button
                  type="button"
                  className="min-w-0 flex-1 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-accent"
                  onClick={() => onReveal(l)}
                >
                  <div className="flex items-center gap-2 text-sm">
                    <TypeDot type={l.doc.type} />
                    {/* A name several pages share is named as written: which
                        page it means is the user's pick, not one shown here. */}
                    <span className="min-w-0 flex-1 truncate font-medium">
                      {l.ambiguous.length > 1 ? l.matched : l.doc.label}
                    </span>
                    {l.count > 1 && (
                      <span className="shrink-0 text-[10px] text-muted-foreground tabular-nums">
                        {t.linkable_count(l.count)}
                      </span>
                    )}
                  </div>
                  {l.ambiguous.length <= 1 && l.matched !== l.doc.title && (
                    <div className="mt-0.5 truncate pl-4 text-xs text-muted-foreground">
                      “{l.matched}”
                    </div>
                  )}
                </button>
                {/* An ambiguous title is never resolved on the user's behalf. */}
                {l.ambiguous.length > 1 ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      {/* Marked, because a click here opens a menu rather than
                          linking: without the mark it reads as a button that
                          did nothing. */}
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        className="mt-1 shrink-0 text-amber-600 hover:text-link"
                        aria-label={`${t.link_mention}: ${l.matched} (${t.ambiguous_pick})`}
                        data-testid="linkable-link"
                        data-target={l.matched}
                        data-shared=""
                        title={t.ambiguous_pick}
                      >
                        <Link2 />
                      </Button>
                    </DropdownMenuTrigger>
                    {/* Each page by its title and its path, which is what
                        tells two of one name apart; the words written stay
                        as they are whichever is picked. */}
                    <DropdownMenuContent align="end" className="max-w-[min(20rem,calc(100vw-2rem))]" onCloseAutoFocus={focusAfterPick}>
                      <DropdownMenuLabel className="whitespace-normal">{t.ambiguous_pick}</DropdownMenuLabel>
                      {l.ambiguous.map((d) => (
                        <DropdownMenuItem
                          key={d.id}
                          data-testid="linkable-pick"
                          data-id={d.id}
                          className="flex min-w-0 items-start gap-2"
                          onSelect={() => {
                            picked.current = i;
                            onLink(l, d);
                          }}
                        >
                          <TypeDot type={d.type} className="mt-1.5" />
                          <span className="grid min-w-0 flex-1">
                            <span className="break-words">{d.label}</span>
                            <span className="text-xs break-all text-muted-foreground">{d.path}</span>
                          </span>
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : (
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className="mt-1 shrink-0 text-muted-foreground hover:text-link"
                    aria-label={`${t.link_mention}: ${l.doc.label}`}
                    data-testid="linkable-link"
                    data-target={l.doc.label}
                    onClick={() => onLink(l, l.doc)}
                  >
                    <Link2 />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

/** How many Bible places named in the text show before Show more (PLAN §51). */
const NAMED_PLACES_SHOWN = 5;

/**
 * The Bible places the text names that the Vault does not hold (PLAN §51),
 * below the Linkable names: by name, in the order written, each with a verse
 * that names it. Clicking one selects where it is written; its icon makes
 * the Place and links the word, asking first which place a shared name
 * means, the places the text's Passages cite first. Its ✕ hides the name for
 * the whole Vault, with Undo; a line at the bottom, "Hidden names (n)", lists
 * the document's hidden names, each with Show again (spec #515).
 */
export function NamedPlaces({
  items,
  hidden = [],
  onReveal,
  onLink,
  onHide,
  onShow,
}: {
  items: NamedPlace[];
  /** The names this text would offer that are hidden for the Vault. */
  hidden?: string[];
  onReveal: (n: NamedPlace) => void;
  /** Make the Place `hit` and link `n`; false when nothing was made. */
  onLink: (n: NamedPlace, hit: GazetteerHit) => Promise<boolean>;
  /** Hide the name for the whole Vault; rejects when it could not be. */
  onHide: (name: string) => Promise<void>;
  /** Offer a hidden name again (Undo, Show again); rejects when it could not be. */
  onShow: (name: string) => Promise<void>;
}) {
  const t = useT();
  const lang = useLang();
  const { books } = useStore();
  const fmt = useFormat();
  const [more, setMore] = useState(false);
  const [hiddenOpen, setHiddenOpen] = useState(false);
  const listId = useId();
  const hiddenId = useId();
  const root = useRef<HTMLDivElement>(null);
  const shown = more ? items : items.slice(0, NAMED_PLACES_SHOWN);
  const rowButtons = (kind: "link" | "hide") => [
    ...(root.current?.querySelectorAll<HTMLElement>(`[data-testid=named-place-${kind}]`) ?? []),
  ];
  // The Bible places being made or made, by place, so a second click (or a
  // second name of the same place) does not make a second Place: held until
  // the Vault's answer no longer offers the place.
  const making = useRef(new Set<string>());
  // The row made a Place, until the Vault's answer takes it out: the focus
  // then goes to the row that takes its place, else the last one left, else
  // the Linkable names it sits under, which stay (CLAUDE.md, Keyboard focus).
  // A row hidden goes the same way, the focus on the ✕ of the row that takes
  // its place, else the last ✕ left, else the group's header while it stays.
  const gone = useRef<{ name: string; i: number; via: "link" | "hide" } | null>(null);
  // The name Undo or Show again brings back, until the first answer after the
  // show: the focus then goes to its row, else (the text no longer names it)
  // to the group's header. An answer while the show is still on its way only
  // moves the focus if it already offers the name. A name another panel
  // brought back (Undo after another document opened) is resolved already.
  const back = useRef<{ name: string; resolved: boolean } | null>(null);
  const itemsNow = useRef(items);
  itemsNow.current = items;
  const focusAfterGone = () => {
    const g = gone.current;
    if (!g || itemsNow.current.some((n) => n.name === g.name)) return;
    gone.current = null;
    const all = rowButtons(g.via);
    (all[g.i] ?? all.at(-1) ?? header())?.focus();
  };
  // The group's header, else the Linkable names' while the group is gone.
  const header = () =>
    root.current?.querySelector<HTMLElement>("button") ??
    root.current?.previousElementSibling?.querySelector<HTMLElement>("button");
  const focusBack = () => {
    const b = back.current;
    if (b == null) return;
    const i = itemsNow.current.findIndex((n) => n.name === b.name);
    if (i < 0) {
      if (!b.resolved) return;
      back.current = null;
      (header() ?? getActiveEditor())?.focus();
      return;
    }
    back.current = null;
    if (i >= NAMED_PLACES_SHOWN) setMore(true);
    // After the render that shows it.
    requestAnimationFrame(() => rowButtons("hide").find((h) => h.dataset.target === b.name)?.focus());
  };
  useEffect(() => {
    const offered = new Set(items.flatMap((n) => n.places.map((p) => p.id)));
    for (const id of making.current) if (!offered.has(id)) making.current.delete(id);
    focusAfterGone();
    focusBack();
  }, [items]);
  // The list closes with its last name, so the next one hidden starts closed.
  useEffect(() => {
    if (hidden.length === 0) setHiddenOpen(false);
  }, [hidden.length]);
  // Show again, and Undo: the focus goes to the restored row once the Vault's
  // answer offers it (see `back`); on failure the name stays hidden, the focus
  // where it was.
  const showAgain = async (name: string) => {
    const b = { name, resolved: false };
    back.current = b;
    try {
      await onShow(name);
    } catch (e) {
      if (back.current === b) back.current = null;
      toast.error(t.named_place_show_failed(name, String(e)));
      return;
    }
    if (back.current !== b) return;
    // The answer after the show is on its way; one that already offers the
    // name moves the focus now.
    if (itemsNow.current.some((n) => n.name === name)) focusBack();
    else b.resolved = true;
  };
  // Undo from a toast that outlived the panel which hid the name: the panel
  // on screen takes the focus to the restored row with its next answer. The
  // panel that asked already waits for it, and does not take it twice.
  useEffect(
    () =>
      onHiddenPlacesChanged((restored) => {
        if (restored == null) return;
        if (back.current?.name !== restored) back.current = { name: restored, resolved: true };
        return true;
      }),
    [],
  );
  const hide = async (n: NamedPlace, i: number) => {
    try {
      await onHide(n.name);
    } catch (e) {
      toast.error(t.named_place_hide_failed(n.name, String(e)));
      return;
    }
    gone.current = { name: n.name, i, via: "hide" };
    focusAfterGone();
    toast(t.named_place_hidden(n.name), {
      action: {
        label: t.undo,
        onClick: () => {
          // Sonner hands the focus back to where it was before the toast
          // once the focus leaves it, which would undo the move to the
          // restored row: let it do so now, before the row is back.
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
          void showAgain(n.name);
        },
      },
    });
  };
  // The place a row's menu picked: made once the menu has handed the focus
  // back to its trigger, so the focus moves on from there, not from the menu.
  const picked = useRef<{ n: NamedPlace; i: number; hit: GazetteerHit } | null>(null);
  const link = async (n: NamedPlace, i: number, hit: GazetteerHit) => {
    if (making.current.has(hit.id)) return;
    making.current.add(hit.id);
    let made = false;
    try {
      made = await onLink(n, hit);
    } finally {
      if (!made) making.current.delete(hit.id);
    }
    if (!made) return;
    gone.current = { name: n.name, i, via: "link" };
    // The answer may have come while the Place was being made.
    focusAfterGone();
  };
  // Kept mounted while nothing is left to suggest, so the focus can still
  // move on when one Place takes the last rows with it.
  if (items.length === 0 && hidden.length === 0) return <div ref={root} />;
  return (
    <div data-testid="named-places" ref={root}>
      <Section
        title={t.named_places}
        count={items.length > 0 ? items.length : undefined}
        countTestId="named-places-count"
        hint={items.length > 0 ? t.named_places_hint : undefined}
      >
        <ul id={listId} className="space-y-0.5">
          {shown.map((n, i) => {
            const verse = n.places[0] && placeRow(n.places[0], books, lang).verses[0];
            return (
              <li key={n.name} data-testid="named-place" className="flex items-start gap-1">
                <button
                  type="button"
                  className="min-w-0 flex-1 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-accent"
                  onClick={() => onReveal(n)}
                >
                  <div className="flex items-center gap-2 text-sm">
                    <TypeDot type="place" />
                    <span className="min-w-0 flex-1 font-medium break-words" data-testid="named-place-name">
                      {n.name}
                    </span>
                    {n.count > 1 && (
                      <span className="shrink-0 text-[10px] text-muted-foreground tabular-nums">
                        {t.linkable_count(n.count)}
                      </span>
                    )}
                  </div>
                  {verse && (
                    <div className="mt-0.5 pl-4 text-xs break-words text-muted-foreground" data-testid="named-place-verse">
                      {verse}
                    </div>
                  )}
                </button>
                {n.places.length > 1 ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      {/* Marked, as a shared Linkable is: a click asks first. */}
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        className="mt-1 shrink-0 text-amber-600 hover:text-link"
                        aria-label={`${t.named_place_make(n.name)} (${t.named_place_pick})`}
                        title={t.named_place_pick}
                        data-testid="named-place-link"
                        data-target={n.name}
                        data-shared=""
                      >
                        <Link2 />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="end"
                      className="max-w-[min(20rem,calc(100vw-2rem))]"
                      onCloseAutoFocus={(e) => {
                        const p = picked.current;
                        picked.current = null;
                        if (!p) return;
                        e.preventDefault();
                        rowButtons("link")[p.i]?.focus();
                        void link(p.n, p.i, p.hit);
                      }}
                    >
                      <DropdownMenuLabel className="whitespace-normal">{t.named_place_pick}</DropdownMenuLabel>
                      {n.places.map((hit) => {
                        const row = placeRow(hit, books, lang);
                        const what = [row.note, row.verses[0]].filter(Boolean).join(" · ");
                        return (
                          <DropdownMenuItem
                            key={hit.id}
                            data-testid="named-place-pick"
                            data-id={hit.id}
                            className="flex min-w-0 items-start gap-2"
                            onSelect={() => {
                              picked.current = { n, i, hit };
                            }}
                          >
                            <TypeDot type="place" className="mt-1.5" />
                            <span className="grid min-w-0 flex-1">
                              <span className="break-words">{row.name}</span>
                              {what && <span className="text-xs break-words text-muted-foreground">{what}</span>}
                            </span>
                          </DropdownMenuItem>
                        );
                      })}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : (
                  n.places[0] && (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      className="mt-1 shrink-0 text-muted-foreground hover:text-link"
                      aria-label={t.named_place_make(n.name)}
                      title={t.named_place_make(n.name)}
                      data-testid="named-place-link"
                      data-target={n.name}
                      onClick={() => void link(n, i, n.places[0])}
                    >
                      <Link2 />
                    </Button>
                  )
                )}
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="mt-1 shrink-0 text-muted-foreground hover:text-foreground"
                  aria-label={t.named_place_hide(n.name)}
                  title={t.named_place_hide(n.name)}
                  data-testid="named-place-hide"
                  data-target={n.name}
                  onClick={() => void hide(n, i)}
                >
                  <X />
                </Button>
              </li>
            );
          })}
        </ul>
        {items.length > NAMED_PLACES_SHOWN && (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="mt-1 h-auto min-h-6 max-w-full text-left whitespace-normal text-muted-foreground"
            data-testid="named-places-more"
            aria-expanded={more}
            aria-controls={listId}
            onClick={() => setMore(!more)}
          >
            {more ? t.named_places_fewer : t.named_places_more(items.length - NAMED_PLACES_SHOWN)}
          </Button>
        )}
        {hidden.length > 0 && (
          <div className="mt-1 border-t pt-1">
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="h-auto min-h-6 max-w-full text-left whitespace-normal text-muted-foreground"
              data-testid="named-places-hidden-toggle"
              aria-expanded={hiddenOpen}
              aria-controls={hiddenId}
              onClick={() => setHiddenOpen(!hiddenOpen)}
            >
              {t.named_places_hidden(fmt.number(hidden.length))}
            </Button>
            {hiddenOpen && (
              <ul id={hiddenId} className="mt-0.5 space-y-0.5" data-testid="named-places-hidden">
                {hidden.map((name) => (
                  <li key={name} data-testid="named-place-hidden" className="flex items-start gap-1 pl-2">
                    <span
                      className="min-w-0 flex-1 py-1 text-sm break-words text-muted-foreground"
                      data-testid="named-place-hidden-name"
                    >
                      {name}
                    </span>
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      className="h-auto min-h-6 max-w-[60%] shrink-0 text-left whitespace-normal"
                      aria-label={t.named_place_show(name)}
                      data-testid="named-place-show"
                      data-target={name}
                      onClick={() => void showAgain(name)}
                    >
                      {t.named_place_show_again}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Section>
    </div>
  );
}

export function Candidates({
  sources,
  items,
  total,
  detected,
  composition,
  locked = false,
  onPlace,
}: {
  /** The Sources row at the top (spec #205). */
  sources?: ReactNode;
  items: Candidate[];
  /** How many Candidates match in all; more than `items` when the list is cut. */
  total: number;
  detected: DetectedRange[];
  /** The Composition whose text the rows drag into (spec #202). */
  composition?: string;
  /** Reading mode: the text takes nothing, so no row is draggable. */
  locked?: boolean;
  /** Put an unused Candidate on the Composition's Board; absent while locked. */
  onPlace?: (c: Candidate) => void;
}) {
  const t = useT();
  const fmt = useFormat();
  const live = detected.length;
  // Three states, not two: material on the Board is placed but not committed,
  // so it stays a Candidate and is marked rather than moved away (PLAN §17.6).
  const unused = items.filter((c) => !c.used && !c.on_board);
  const placed = items.filter((c) => !c.used && c.on_board);
  const used = items.filter((c) => c.used);
  return (
    <>
      <Section
        title={t.candidates}
        count={unused.length}
        hint={t.candidates_hint}
      >
        {sources}
        <div data-testid="candidates" />
        {unused.length === 0 ? (
          <div className="text-xs text-muted-foreground">
            {live ? t.loading : t.no_candidates}
          </div>
        ) : (
          <CandidateList items={unused} composition={composition} onPlace={onPlace} locked={locked} />
        )}
        {total > items.length && (
          <p
            className="mt-2 min-w-0 text-xs text-muted-foreground"
            data-testid="candidates-more"
          >
            {t.candidates_more(fmt.number(items.length), fmt.number(total))}
          </p>
        )}
      </Section>
      {placed.length > 0 && (
        <Section
          title={t.on_board}
          triggerTestId="on-board-toggle"
          count={placed.length}
          hint={t.on_board_hint}
          defaultOpen={false}
        >
          <div data-testid="on-board" />
          <CandidateList items={placed} composition={composition} locked={locked} />
        </Section>
      )}
      {used.length > 0 && (
        <Section
          title={t.used_material}
          count={used.length}
          hint={t.used_material_hint}
          defaultOpen={false}
        >
          <div data-testid="used-material" />
          <CandidateList items={used} composition={composition} locked={locked} />
        </Section>
      )}
    </>
  );
}

function CandidateList({
  items,
  composition,
  locked,
  onPlace,
}: {
  items: Candidate[];
  composition?: string;
  locked: boolean;
  onPlace?: (c: Candidate) => void;
}) {
  return (
    <ul className="space-y-0.5">
      {items.map((c) => (
        <CandidateRow
          key={c.doc.id}
          c={c}
          composition={composition}
          locked={locked}
          onPlace={onPlace}
        />
      ))}
    </ul>
  );
}

/**
 * One Candidate: a click opens it, a drag brings it into the Composition's
 * text (spec #202), in every section alike.
 */
function CandidateRow({
  c,
  composition,
  locked,
  onPlace,
}: {
  c: Candidate;
  composition?: string;
  locked: boolean;
  onPlace?: (c: Candidate) => void;
}) {
  const s = useStore();
  const t = useT();
  // Reading mode removes the drag, as it hides "Place on the Board".
  const drag = useDocDrag(c.doc, composition, !locked);
  return (
    <li className="flex items-start gap-0.5" data-testid="candidate" data-doc={c.doc.id}>
      <button
        type="button"
        data-testid="candidate-open"
        className={cn(
          "min-w-0 flex-1 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-accent",
          drag.props.draggable && "cursor-grab active:cursor-grabbing",
          drag.dragging && "opacity-40",
        )}
        {...s.openDocClicks(c.doc.id)}
        {...drag.props}
      >
        <div className="flex items-center gap-2 text-sm">
          <TypeDot type={c.doc.type} />
          <span className="min-w-0 flex-1 truncate font-medium">
            {c.doc.label}
          </span>
          <EventDate doc={c.doc} />
        </div>
        <div className="mt-0.5 flex flex-wrap gap-1 pl-4">
          {c.shared_tags.map((x) => (
            <Badge
              key={"t" + x}
              variant="secondary"
              className="h-4 px-1 text-[10px] font-normal text-tag"
            >
              #{x}
            </Badge>
          ))}
          {c.shared_passages.map((x) => (
            <Badge
              key={"p" + x}
              variant="secondary"
              className="h-4 px-1 text-[10px] font-normal text-passage"
            >
              {x}
            </Badge>
          ))}
          {c.shared_sources.map((x) => (
            <Badge
              key={"s" + x}
              variant="secondary"
              data-testid="candidate-from-source"
              className="h-auto min-h-4 max-w-full shrink px-1 text-[10px] font-normal text-from-source"
            >
              <span className="min-w-0 truncate">
                {t.candidate_from(x)}
                <em>{x}</em>
              </span>
            </Badge>
          ))}
        </div>
      </button>
      {onPlace && (
        <IconButton
          label={t.board_add_material}
          data-testid="candidate-place"
          size="icon-xs"
          className="mt-1 shrink-0 text-muted-foreground"
          onClick={() => onPlace(c)}
        >
          <LayoutDashboard />
        </IconButton>
      )}
    </li>
  );
}

/** Named Versions of a Composition (ADR 0007) and a browser over its unnamed history. */
function Versions({
  id,
  mtime,
  onRestore,
  flush,
}: {
  id: string;
  mtime: number;
  /** Absent while locked: the Version can be read, not restored. */
  onRestore?: (text: string) => void;
  flush?: () => Promise<void>;
}) {
  const s = useStore();
  const t = useT();
  const fmt = useFormat();
  const [versions, setVersions] = useState<Version[]>([]);
  const [history, setHistory] = useState<HistoryPoint[] | null>(null);
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const reload = () => {
    api.versions(id).then(setVersions).catch(console.error);
    if (history) api.history(id).then(setHistory).catch(console.error);
  };
  useEffect(() => {
    let alive = true;
    api
      .versions(id)
      .then((v) => alive && setVersions(v))
      .catch(console.error);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, mtime]);
  const open = (frontier: string, title: string) =>
    s.setDialog({ kind: "version", id, frontier, label: title, onRestore });
  const when = (ms: number) => fmt.dateTime(ms);
  return (
    <Section title={t.versions} count={versions.length} hint={t.versions_hint}>
      <div data-testid="versions" />
      <form
        className="mb-2 flex items-center gap-1"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          try {
            await flush?.();
            await api.saveVersion(id, label.trim() || when(Date.now()));
            setLabel("");
            reload();
          } catch (err) {
            console.error(err);
          } finally {
            setBusy(false);
          }
        }}
      >
        <Input
          className="h-7 min-w-0 flex-1 text-xs"
          placeholder={t.version_label_placeholder}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          aria-label={t.save_version}
        />
        <Button
          type="submit"
          size="sm"
          variant="outline"
          className="h-7 shrink-0"
          disabled={busy}
        >
          {t.save_version}
        </Button>
      </form>
      {versions.length === 0 ? (
        <div className="text-xs text-muted-foreground">{t.no_versions}</div>
      ) : (
        <ul className="space-y-0.5">
          {versions.map((v) => (
            <li
              key={v.key}
              className="flex items-center gap-1"
              data-testid="version-item"
            >
              <button
                type="button"
                className="min-w-0 flex-1 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-accent"
                onClick={() => open(v.frontier, v.label)}
              >
                <div className="truncate text-sm font-medium">{v.label}</div>
                <div className="text-[11px] text-muted-foreground tabular-nums">
                  {when(v.created)}
                </div>
              </button>
              <Button
                variant="ghost"
                size="icon-xs"
                className="shrink-0 text-muted-foreground hover:text-destructive"
                aria-label={`${t.delete_version}: ${v.label}`}
                onClick={() =>
                  api.deleteVersion(id, v.key).then(reload).catch(console.error)
                }
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Collapsible
        className="mt-2"
        onOpenChange={(o) => {
          if (o && !history)
            api.history(id).then(setHistory).catch(console.error);
        }}
      >
        <CollapsibleTrigger className="group flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground">
          <ChevronRight className="size-3 transition-transform group-data-[state=open]:rotate-90" />
          {t.browse_history}
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div data-testid="history" />
          {!history ? null : history.length === 0 ? (
            <div className="mt-1 text-xs text-muted-foreground">
              {t.no_history}
            </div>
          ) : (
            <ul className="mt-1 max-h-48 space-y-0.5 overflow-y-auto">
              {history.map((h) => (
                <li key={h.frontier}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs transition-colors hover:bg-accent"
                    onClick={() =>
                      open(
                        h.frontier,
                        h.timestamp
                          ? when(h.timestamp * 1000)
                          : t.history_point(h.ops),
                      )
                    }
                  >
                    <span className="min-w-0 flex-1 truncate tabular-nums">
                      {h.timestamp ? when(h.timestamp * 1000) : "—"}
                    </span>
                    <span className="shrink-0 text-muted-foreground">
                      {t.history_point(h.ops)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </CollapsibleContent>
      </Collapsible>
    </Section>
  );
}

export function SourceTrail({
  trail,
  childrenDocs,
}: {
  trail: TrailEntry[];
  childrenDocs: DocSummary[];
}) {
  const s = useStore();
  const t = useT();
  return (
    <>
      {childrenDocs.length > 0 && (
        <Section title={t.child_sources} count={childrenDocs.length}>
          <ul className="space-y-0.5">
            {childrenDocs.map((d) => (
              <li key={d.id}>
                <DocLink doc={d} />
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title={t.reading_trail} count={trail.length}>
        {trail.length === 0 ? (
          <div className="text-xs text-muted-foreground">{t.no_trail}</div>
        ) : (
          <ul className="space-y-0.5">
            {trail.map((e, i) => (
              <li key={i}>
                <button
                  type="button"
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-sm transition-colors hover:bg-accent"
                  {...s.openDocClicks(e.doc.id)}
                >
                  <span className="w-14 shrink-0 truncate text-xs text-muted-foreground tabular-nums">
                    {e.locator ?? "—"}
                  </span>
                  <TypeDot type={e.doc.type} />
                  <span className="min-w-0 flex-1 truncate">{e.doc.label}</span>
                  {e.source.id !== trail[0]?.source.id && (
                    <span className="ml-1 truncate text-xs text-muted-foreground">
                      {e.source.title}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}
