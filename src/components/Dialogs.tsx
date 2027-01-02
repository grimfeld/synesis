import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { FolderPicker } from "@/components/FolderPicker";
import { leaf } from "@/lib/folders";
import { PICTURE_EXTENSIONS } from "@/lib/library";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  BookOpenText,
  ChevronRight,
  Download,
  Globe,
  ImagePlus,
  Plus,
  X,
} from "lucide-react";
import { CalendarPicker } from "@/components/CalendarPicker";
import { AddSource } from "@/components/CompositionSources";
import { CharacterPicker, PlaceField, TieListField } from "@/components/TieSection";
import { cn } from "cn";
import {
  api,
  namesApi,
  CREATABLE_TYPES,
  type DocSummary,
  type DocType,
  type Frontmatter,
  type GazetteerHit,
  type SearchHit,
  type SyncLocations,
  type NameEntry,
} from "@/lib/api";
import { diffBoards, type BoardChange } from "@/lib/board";
import { matchesCommand, useCommands, type Command, type CommandGroup } from "@/lib/commands";
import { formatShortcut, shortcut } from "@/lib/keys";
import { FRONTMATTER, SPAN, eventPlaceFields, formAliases, titleFor, withPlaceLink } from "@/lib/docTypes";
import { useBoxText } from "@/lib/useBoxText";
import { useOnce } from "@/lib/useOnce";
import { useQuery } from "@/lib/useQuery";
import { hold, useCombobox } from "@/lib/useCombobox";
import { enterPick } from "@/lib/combobox";
import { NameIndex } from "@/lib/names";
import {
  canCreate as offersCreate,
  enterChoice,
  searchPicker,
  sourceLink,
} from "@/lib/docPicker";
import {
  paletteTypeNames,
  parsePaletteQuery,
  toggleTypeFilter,
  TYPE_FILTERS,
} from "@/lib/paletteQuery";
import { useStore } from "@/lib/store";
import {
  aliasesUnder,
  knownPlaces,
  pickedPlace,
  pickedPlaceForm,
  placeRow,
  type LatLon,
  type PickedPlace,
  type PlaceRow,
} from "@/lib/map";
import { useNames } from "@/lib/useNames";
import { focusOpenedTitle, KnownPlaceNotice } from "./KnownPlaceNotice";
import { PlaceRowText } from "./PlaceRowText";
import { IconButton, REMOVE_BUTTON } from "./IconButton";
import { KindPicker } from "@/components/KindPicker";
import { formatCoordinates, readCoordinates } from "@/lib/coordinates";
import { quoteBody } from "@/lib/clippingBody";
import { snippetParts } from "@/lib/snippet";
import { propertyLabel, useLang, useT } from "@/i18n";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Command as CommandRoot,
  CommandEmpty,
  CommandGroup as CommandGroupUi,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CaptureBox, closeBoxPopup } from "@/components/CaptureBox";
import { SourcePicker, closePickerList, createSource, type SourcePickerHandle } from "@/components/SourcePicker";
import { CLIPPING_SOURCE, NOTE_SOURCE, PART_OF_SOURCE, type SourceDraft } from "@/lib/sourcePicker";
import { keepZoneClosed } from "@/editor/active";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { SmallMapCannotDraw, placePinHtml, useSmallMap } from "./SmallMap";
import { diffLines, diffStats } from "@/lib/diff";
import { highlightedRow, movedTo, type Moved } from "@/lib/paletteHighlight";
import { Field, FieldError } from "./Field";
import { SyncSetup } from "./SyncSetup";
import { PairingPanel } from "./Pairing";
import { EventDate, TypeDot } from "./DocLink";
import { DatePicker } from "./DatePicker";
import { LinkPlacesDialog } from "./LinkPlacesDialog";
import { MergePlaces } from "./MergePlaces";

export function Dialogs() {
  const s = useStore();
  const d = s.dialog;
  if (!d) return null;
  const close = () => s.setDialog(null);
  switch (d.kind) {
    case "new":
      return (
        <NewDocument
          type={d.type}
          title={d.title}
          body={d.body}
          fields={d.fields}
          folder={d.folder}
          open={d.open}
          onCreated={d.onCreated}
          returnFocus={d.returnFocus}
          onClose={close}
        />
      );
    case "move-to-folder":
      return <FolderPicker id={d.id} anchor={d.anchor} onClose={close} />;
    case "quick":
      return <QuickCapture onClose={close} />;
    case "search":
      return <Palette initial={d.query ?? ""} onClose={close} />;
    case "goto-passage":
      return <GotoPassage onClose={close} />;
    case "sync":
      return <SyncDialog onClose={close} />;
    case "pairing-request":
      return <PairingRequest node={d.node} name={d.name} platform={d.platform} onClose={close} />;
    case "create-link":
      return <CreateLink target={d.target} onClose={close} />;
    case "add-source":
      return <AddSource id={d.id} onClose={close} />;
    case "delete":
      return <ConfirmDelete id={d.id} onClose={close} />;
    case "merge-places":
      return (
        <MergePlaces
          id={d.id}
          otherId={d.other}
          returnFocus={d.returnFocus}
          onClose={close}
        />
      );
    case "confirm":
      return (
        <ConfirmBatch
          title={d.title}
          body={d.body}
          items={d.items}
          confirmLabel={d.confirmLabel}
          onConfirm={d.onConfirm}
          onClose={close}
        />
      );
    case "set-location":
      return <SetLocation id={d.id} onPick={d.onPick} onClose={close} />;
    case "link-places":
      return <LinkPlacesDialog ids={d.ids} onClose={close} />;
    case "version":
      return (
        <VersionDialog
          id={d.id}
          frontier={d.frontier}
          label={d.label}
          onRestore={d.onRestore}
          onClose={close}
        />
      );
  }
}

/** A Version side by side with the current text, as a line diff; Restore writes it back as a new edit. */
function VersionDialog({
  id,
  frontier,
  label,
  onRestore,
  onClose,
}: {
  id: string;
  frontier: string;
  label: string;
  onRestore?: (text: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [old, setOld] = useState<string | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [boardOps, setBoardOps] = useState<BoardChange[]>([]);
  const [tab, setTab] = useState<"text" | "board">("text");
  useEffect(() => {
    let alive = true;
    Promise.all([api.textAt(id, frontier), api.getDocument(id)])
      .then(([o, c]) => {
        if (!alive) return;
        setOld(o);
        setCurrent(c.text);
      })
      .catch((e) => alive && setError(String(e)));
    // A Version covers the talk and its Board together, so the diff shows both
    // and restoring is never a surprise (PLAN §17.17).
    Promise.all([api.boardAt(id, frontier), api.getBoard(id)])
      .then(([o, c]) => alive && setBoardOps(diffBoards(o, c)))
      .catch(console.error);
    return () => {
      alive = false;
    };
  }, [id, frontier]);
  const ops = useMemo(
    () => (old != null && current != null ? diffLines(old, current) : []),
    [old, current],
  );
  const stats = useMemo(() => diffStats(ops), [ops]);
  return (
    <Shell
      title={label}
      description={t.version_diff_hint}
      wide
      onClose={onClose}
    >
      <div data-testid="version-dialog" className="grid gap-2">
        {error && <div className="text-sm text-destructive">{error}</div>}
        {boardOps.length > 0 && (
          <div className="flex items-center rounded-md border p-0.5 justify-self-start">
            {(["text", "board"] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={tab === k}
                data-testid={`version-tab-${k}`}
                className={cn(
                  "rounded px-2 py-0.5 text-xs transition-colors",
                  tab === k
                    ? "bg-accent text-accent-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
                onClick={() => setTab(k)}
              >
                {k === "text" ? t.board_tab_talk : t.board}
              </button>
            ))}
          </div>
        )}
        {tab === "board" ? (
          <ul
            className="thin-scroll max-h-[50vh] overflow-auto rounded-lg border bg-muted/30 p-2 text-xs"
            data-testid="version-board-diff"
          >
            {boardOps.map((o) => (
              <li key={o.id} className="flex items-baseline gap-2 px-1 py-0.5">
                <span
                  className={cn(
                    "w-16 shrink-0 text-[10px] uppercase",
                    o.kind === "added" && "text-emerald-600 dark:text-emerald-400",
                    o.kind === "removed" && "text-rose-600 dark:text-rose-400",
                    (o.kind === "moved" || o.kind === "changed") &&
                      "text-muted-foreground",
                  )}
                >
                  {t.board_diff[o.kind]}
                </span>
                <span className="min-w-0 flex-1 truncate">
                  {o.label || t.board_note_empty}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          old != null && current != null && (
          <>
            <div
              className="text-xs text-muted-foreground tabular-nums"
              data-testid="version-stats"
            >
              {stats.added === 0 && stats.removed === 0
                ? t.version_same
                : `+${stats.added} −${stats.removed}`}
            </div>
            <pre
              className="thin-scroll max-h-[50vh] overflow-auto rounded-lg border bg-muted/30 p-2 font-mono text-xs leading-5 whitespace-pre-wrap"
              data-testid="version-diff"
            >
              {ops.map((o, i) => (
                <div
                  key={i}
                  className={cn(
                    "px-1",
                    o.kind === "add" &&
                      "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
                    o.kind === "del" &&
                      "bg-rose-500/15 text-rose-700 line-through dark:text-rose-300",
                  )}
                >
                  <span className="mr-2 inline-block w-3 select-none text-muted-foreground">
                    {o.kind === "add" ? "+" : o.kind === "del" ? "−" : " "}
                  </span>
                  {o.text || " "}
                </div>
              ))}
            </pre>
          </>
          )
        )}
        {boardOps.length > 0 && (
          <p className="text-xs text-muted-foreground">
            {t.version_restores_board}
          </p>
        )}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          {t.cancel}
        </Button>
        {onRestore && (
          <Button
            type="button"
            data-testid="version-restore"
            disabled={old == null || old === current}
            onClick={() => {
              if (old != null) onRestore(old);
              onClose();
            }}
          >
            {t.restore_version}
          </Button>
        )}
      </DialogFooter>
    </Shell>
  );
}

/**
 * The Bible-place lookup's box marks itself so the dialog's Escape closes
 * only its open list (`closeLookupList`), as a Source picker's does.
 */
const LOOKUP = "data-place-lookup";

/** A dialog's Escape with the Bible-place lookup's list open: the list closes, the dialog stays. */
function closeLookupList(e: KeyboardEvent): boolean {
  return e.target instanceof Element && e.target.matches(`[${LOOKUP}][aria-expanded=true]`);
}

/**
 * Type a Bible place name, pick a hit from the bundled gazetteer; the pick
 * comes with the title and Aliases a Place made from it gets, in the app's
 * language (`pickedPlace`, PLAN §43).
 * A combobox like `DocPicker`'s: the arrows move through the rows, Enter
 * picks the one pointed at (or the only one), Escape closes the list.
 */
export function GazetteerPicker({
  onPick,
  autoFocus,
  page,
  name,
  onOpen,
  initial,
  inlineList,
}: {
  onPick: (hit: GazetteerHit, picked: PickedPlace) => void;
  autoFocus?: boolean;
  /** What the box holds as it opens, already searched: a missing page's link name. */
  initial?: string;
  /** The page it is opened for, whose Passages put the places they name first. */
  page?: string;
  /** The title the Place would get, checked against the Vault while nothing is searched. */
  name?: string;
  /**
   * Open one of the Vault's Places the notice names (`KnownPlaceNotice`);
   * without it there is no notice (Set location, on a Place that exists).
   */
  onOpen?: (doc: DocSummary) => void;
  /** The list in the flow, as `DocPicker`'s: in a dialog that scrolls, which would cut it off. */
  inlineList?: boolean;
}) {
  const t = useT();
  const lang = useLang();
  const s = useStore();
  const vaultNames = useNames();
  const box = useCombobox(initial ?? "");
  const { q, setDraft } = box;
  // The name the notice checks: the one searched, else the title (PLAN §43).
  const asked = q || (onOpen ? (name?.trim() ?? "") : "");
  // Which of these the Vault holds is part of the answer, so any change asks again.
  const { data: hitsData } = useQuery<GazetteerHit[]>({
    key: [asked, page ?? null],
    deps: { any: true },
    enabled: asked !== "",
    fetch: () => api.gazetteer(asked, 8, page ?? null),
  });
  const answered = useMemo(() => (asked ? (hitsData ?? []) : []), [asked, hitsData]);
  const hits = useMemo(() => (q ? answered : []), [q, answered]);
  const places = useMemo(() => s.docs.filter((d) => d.type === "place"), [s.docs]);
  const known = useMemo(
    () => knownPlaces(asked, places, vaultNames.entries, answered),
    [asked, places, vaultNames, answered],
  );
  const recognized = (h: GazetteerHit) => h.vault.some((v) => v.tie === "same");
  const pick = (h: GazetteerHit) => {
    onPick(h, pickedPlace(h, lang, places));
    setDraft("");
    box.close();
  };
  const { open, inputProps, listProps, optionProps } = box.bind({
    value: "",
    count: hits.length,
    listed: hits.length > 0,
    // The dialog has let this Escape through (`closeLookupList`).
    escapeClosesList: true,
    onType: () => {},
    onEnter: (active) => {
      const i = enterPick(active, hits.length);
      if (i !== null) pick(hits[i]);
    },
  });
  return (
    <div className="relative" data-testid="gazetteer">
      {/* Above the box, so the open list never covers it. */}
      {onOpen && <KnownPlaceNotice known={known} onOpen={onOpen} />}
      <Input
        {...inputProps}
        {...{ [LOOKUP]: "" }}
        placeholder={t.lookup_place}
        aria-label={t.lookup_place}
        autoFocus={autoFocus}
      />
      {open && (
        <ul
          {...listProps}
          className={cn(
            "mt-1 max-h-56 w-full overflow-auto rounded-lg border bg-popover p-1 text-popover-foreground",
            inlineList ? "min-w-0" : "absolute z-20 shadow-md",
          )}
        >
          {hits.map((h, i) => (
            <li
              key={h.id}
              {...optionProps(i)}
              data-testid="gazetteer-option"
              data-id={h.id}
              data-recognized={recognized(h) || undefined}
              className={cn(
                "flex w-full min-w-0 cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent",
                box.active === i && "bg-accent text-accent-foreground",
              )}
              onClick={() => pick(h)}
            >
              <TypeDot type="place" className="mt-1.5" />
              {/* A Bible place the Vault holds says so, and can still be picked for a second one. */}
              <PlaceRowText row={placeRow(h, s.books, lang)} tag={recognized(h) ? t.place_in_vault : undefined} />
            </li>
          ))}
        </ul>
      )}
      <p className="mt-1 text-[11px] text-muted-foreground">
        {t.gazetteer_hint}
      </p>
    </div>
  );
}

/**
 * Pick a Place's coordinates on a map, from the gazetteer or typed in the
 * coordinates field; the page applies them (PLAN §27.16).
 */
function SetLocation({
  id,
  onPick,
  onClose,
}: {
  id: string;
  onPick: (lat: number, lon: number, modernName: string | null) => void;
  onClose: () => void;
}) {
  const t = useT();
  const doc = useStore().docsById.get(id);
  const at: LatLon | null = doc?.lat != null && doc?.lon != null ? [doc.lat, doc.lon] : null;
  return (
    <PositionDialog
      title={t.set_location}
      page={id}
      start={at ?? NO_POSITION}
      zoom={at ? 7 : 5}
      use={t.use_location}
      onUse={(lat, lon, modernName) => {
        onPick(lat, lon, modernName);
        onClose();
      }}
      onClose={onClose}
    />
  );
}

/** Where a map with no position to show opens. */
export const NO_POSITION: LatLon = [31.8, 35.2];

/**
 * Pick a position on a map, from the gazetteer or typed in the coordinates
 * field: Set location, and a Place's possible site (`SiteDialog`), whose name
 * is `children`. It stays open on `onUse`: the caller closes it.
 */
export function PositionDialog({
  title,
  page,
  start,
  near,
  zoom,
  use,
  busy,
  children,
  onLookup,
  valid,
  onUse,
  onClose,
  onCloseAutoFocus,
}: {
  title: string;
  /** The page it is opened for (`GazetteerPicker`). */
  page: string;
  /** The position it opens with; `null` for none, to be picked: no pin, an empty field. */
  start: LatLon | null;
  /** Where the map opens when there is no `start`. */
  near?: LatLon;
  zoom: number;
  /** The label of the button that uses the position. */
  use: string;
  /** What `onUse` started is not over: the button waits. */
  busy?: boolean;
  /** More fields, under the lookup. */
  children?: ReactNode;
  onLookup?: (hit: GazetteerHit, picked: PickedPlace) => void;
  /** Whether those fields hold what they need; it says so in them, and takes the focus, when not. */
  valid?: () => boolean;
  /** The position to four decimals. */
  onUse: (lat: number, lon: number, modernName: string | null) => void;
  onClose: () => void;
  onCloseAutoFocus?: (e: Event) => void;
}) {
  const t = useT();
  const lang = useLang();
  const [pos, setPos] = useState<LatLon | null>(start);
  const [modern, setModern] = useState<string | null>(null);
  // The coordinates field: what the user typed, and what is wrong with it once
  // they leave it, press Enter or try to use it. A wrong value keeps its text.
  const [text, setText] = useState(() =>
    pos ? formatCoordinates(pos[0], pos[1], lang) : "",
  );
  const [wrong, setWrong] = useState<"format" | "range" | null>(null);
  const field = useRef<HTMLInputElement | null>(null);
  const fieldId = useId();
  // The position before the text being typed: typing passes through prefixes
  // that read as positions (`31, 2` on the way to `31, 200`), and a text found
  // wrong puts the pin back here.
  const kept = useRef({ pos, modern });
  /** The lookup or a click picked a position: the field shows it. */
  const picked = (lat: number, lon: number, modernName: string | null) => {
    setPos([lat, lon]);
    setModern(modernName);
    kept.current = { pos: [lat, lon], modern: modernName };
    setText(formatCoordinates(lat, lon, lang));
    setWrong(null);
  };
  // The Map's base map in the chosen map type (#431); a click picks a position.
  const small = useSmallMap({
    center: pos ?? near ?? NO_POSITION,
    zoom,
    pinHtml: pos ? placePinHtml(null, null) : "",
    pinTestId: "set-location-pin",
    onClick: (lat, lon) => picked(lat, lon, null),
  });
  const { map, pin } = small;
  useEffect(() => {
    if (pos) pin.current?.setLngLat([pos[1], pos[0]]);
  }, [pos, pin]);
  /** Typed or pasted: a position moves the pin and the map; anything else changes nothing. */
  const onTyped = (value: string) => {
    setText(value);
    const r = readCoordinates(value);
    if (!r.ok) return;
    setWrong(null);
    setPos([r.lat, r.lon]);
    setModern(null);
    const m = map.current?.map;
    m?.jumpTo({ center: [r.lon, r.lat], zoom: Math.max(m.getZoom(), 7) });
  };
  /**
   * Says what is wrong with the field's text, and puts the pin back where it
   * was before it; true when it is a position, which is then kept.
   */
  const check = () => {
    const r = readCoordinates(text);
    setWrong(r.ok ? null : r.error);
    if (r.ok) {
      kept.current = { pos: [r.lat, r.lon], modern };
      return true;
    }
    const before = kept.current;
    setPos(before.pos);
    setModern(before.modern);
    if (before.pos) map.current?.map.jumpTo({ center: [before.pos[1], before.pos[0]] });
    return false;
  };
  const save = () => {
    if (busy) return;
    const others = valid?.() ?? true;
    if (!check() || !pos) {
      if (others) field.current?.focus();
      return;
    }
    if (others) onUse(Number(pos[0].toFixed(4)), Number(pos[1].toFixed(4)), modern);
  };
  const errorId = `${fieldId}-error`;
  return (
    <Shell
      title={title}
      description={small.cannotDraw ? t.place_map_hint_no_map : t.place_map_hint}
      wide
      // With the map, the field and its message it is taller than a small phone.
      className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      <div
        data-testid="set-location"
        // Where the pin is, also where the map cannot draw it.
        data-position={pos ? `${pos[0]}, ${pos[1]}` : ""}
        className="grid gap-3"
      >
        <GazetteerPicker
          autoFocus
          page={page}
          onPick={(h, place) => {
            picked(h.lat, h.lon, h.modern_name);
            onLookup?.(h, place);
            map.current?.map.flyTo({ center: [h.lon, h.lat], zoom: 7 });
          }}
        />
        {children}
        {small.cannotDraw ? (
          // The lookup above and the coordinates below still set the position.
          <SmallMapCannotDraw
            testId="set-location-map-cannot-draw"
            text={t.set_location_cannot_draw}
            className="h-auto min-h-24 rounded-xl border"
          />
        ) : (
          <div
            ref={small.ref}
            data-testid="set-location-map"
            className="h-72 w-full overflow-hidden rounded-xl border"
          />
        )}
        <div className="grid min-w-0 gap-1.5">
          <Field label={t.coordinates} className="min-w-0">
            <Input
              ref={field}
              id={fieldId}
              data-testid="set-location-coords"
              className="w-full min-w-0 tabular-nums"
              // The full keyboard: a phone's decimal keypad has no space,
              // comma or semicolon to part the two numbers.
              autoCapitalize="off"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
              value={text}
              aria-invalid={wrong ? true : undefined}
              aria-describedby={wrong ? errorId : undefined}
              onChange={(e) => onTyped(e.target.value)}
              // Passed by before a position is picked: nothing is wrong yet.
              onBlur={() => (text.trim() || kept.current.pos ? check() : setPos(null))}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  check();
                }
              }}
            />
          </Field>
          {wrong && (
            <FieldError id={errorId} testId="set-location-coords-error">
              {wrong === "range" ? t.coordinates_range : t.coordinates_expected}
            </FieldError>
          )}
        </div>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          {t.cancel}
        </Button>
        <Button type="button" data-testid="set-location-use" aria-disabled={busy} onClick={save}>
          {use}
        </Button>
      </DialogFooter>
    </Shell>
  );
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}
export function stamp(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}.${pad(d.getMinutes())}`;
}

/** A modal shell: always open while mounted, closes through onClose. */
export function Shell({
  title,
  description,
  wide,
  className,
  focusOnOpen,
  onCloseAutoFocus,
  onClose,
  showCloseButton = true,
  children,
}: {
  title: string;
  description?: string;
  wide?: boolean;
  className?: string;
  /** What takes the focus as it opens, rather than the first control. */
  focusOnOpen?: RefObject<HTMLElement | null>;
  /** As it closes; `preventDefault()` keeps the focus from going back where it was. */
  onCloseAutoFocus?: (e: Event) => void;
  onClose: () => void;
  /** The × in the corner; hidden while the dialog cannot close. */
  showCloseButton?: boolean;
  children: ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className={cn(wide && "sm:max-w-2xl", className)}
        showCloseButton={showCloseButton}
        onOpenAutoFocus={(e) => {
          if (!focusOnOpen?.current) return;
          e.preventDefault();
          focusOnOpen.current.focus();
        }}
        onCloseAutoFocus={onCloseAutoFocus}
        // A capture box's autocomplete popup has Escape first: the first
        // Escape closes only the popup, the next one the dialog (spec #206).
        onEscapeKeyDown={(e) => {
          if (closeBoxPopup(e) || closePickerList(e) || closeLookupList(e)) e.preventDefault();
        }}
      >
        <DialogHeader className="shrink-0">
          <DialogTitle>{title}</DialogTitle>
          {description ? (
            <DialogDescription>{description}</DialogDescription>
          ) : (
            <DialogDescription className="sr-only">{title}</DialogDescription>
          )}
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

function TypePicker({
  value,
  onChange,
}: {
  value: DocType;
  onChange: (t: DocType) => void;
}) {
  const t = useT();
  return (
    <ToggleGroup
      type="single"
      value={value}
      onValueChange={(v) => v && onChange(v as DocType)}
      variant="outline"
      size="sm"
      spacing={1}
      className="flex-wrap justify-start"
    >
      {CREATABLE_TYPES.map((x) => (
        <ToggleGroupItem
          key={x}
          value={x}
          data-testid={`new-doc-type-${x}`}
          className="gap-1.5 data-[state=on]:bg-accent"
        >
          <TypeDot type={x} />
          {t.types[x]}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/** A row of a `DocPicker`'s caller, after its matches (`extras`). */
export interface PickerExtra {
  key: string;
  label: string;
  /** Beside the label, muted: "Modern name · new". */
  detail?: string;
  /** A Bible place's row, shown instead of the label, with `detail` as its tag. */
  place?: PlaceRow;
  /** Its dot's colour; none for a row that picks no page (a translator as text), marked with `icon`. */
  type?: DocType;
  /** In place of the dot, for a row with no `type`. */
  icon?: ReactNode;
  /** Its `data-kind`: which of the caller's rows it is, for tests. */
  kind?: string;
  /** The document it picks, when it is one: left out when the matches already list it. */
  doc?: string;
  onPick: () => void;
}

/**
 * Pick an existing document, or say explicitly that you are creating one.
 *
 * Not a free-text box that looks like a picker. The old one wrote whatever was
 * typed straight into a `[[wikilink]]` and dropped the id of anything picked,
 * so a typo produced a dangling link and a rename broke a real one. Here every
 * accepted value is either a document (`doc` is passed, and with it the id) or
 * a deliberate "Create X" — nothing becomes a link by accident.
 */
export function DocPicker({
  types,
  value,
  onChange,
  onCreate,
  placeholder,
  testId,
  filter,
  unavailable,
  autoFocus,
  aliases,
  createLabel,
  inlineList,
  extras,
  onQuery,
}: {
  types: DocType[];
  /** Narrows the candidates further, e.g. a Source never inside itself. */
  filter?: (d: DocSummary) => boolean;
  /**
   * Why a candidate cannot be picked here, or `null` when it can: such a
   * candidate is shown greyed with that reason after the matches (an Event
   * already in Babylon, on Jerusalem's Hub), never chosen, and its exact name
   * offers no Create.
   */
  unavailable?: (d: DocSummary) => string | null;
  autoFocus?: boolean;
  value: string;
  onChange: (v: string, doc?: DocSummary) => void;
  /** Offered as an explicit row when the typed name matches nothing. */
  onCreate?: (title: string) => void;
  placeholder?: string;
  testId?: string;
  /**
   * Also find a document by its Aliases, accent-insensitive (`matchByName`):
   * "Israel" finds Jacob. Off, the title alone is searched, as it always was.
   */
  aliases?: boolean;
  /** The words of the "Create" row; `Create “X”` when not given. */
  createLabel?: (title: string) => string;
  /**
   * The candidates below the box in the flow, not floating over what follows:
   * inside a Popover or a phone Sheet, which then grows to hold them.
   */
  inlineList?: boolean;
  /**
   * Rows of the caller's own after the matches, before Create: the Place
   * picker's Bible places to look up. Reached by the arrows like the rest;
   * Enter alone never picks one.
   */
  extras?: PickerExtra[];
  /** What is typed, trimmed, as it changes: for a caller computing `extras`. */
  onQuery?: (q: string) => void;
}) {
  const s = useStore();
  const t = useT();
  // Every document of the picker's types, the filtered-out ones too: a name
  // one of them already has is no name to create (`searchPicker`).
  const all = useMemo(() => s.docs.filter((d) => types.includes(d.type)), [s.docs, types]);
  const box = useCombobox(value);
  const { setDraft, q } = box;
  useEffect(() => setDraft(value), [value, setDraft]);
  const [names, setNames] = useState<NameEntry[]>([]);
  useEffect(() => {
    if (!aliases) return;
    namesApi.names().then(setNames).catch(console.error);
  }, [aliases, s.docs]);

  const found = useMemo(
    () => searchPicker(all, q, { allowed: filter, unavailable, entries: aliases ? names : null }),
    [all, q, filter, unavailable, aliases, names],
  );
  const matches = found.matches.map((m) => m.doc);
  const exact = found.exact?.doc ?? null;
  const canCreate = offersCreate(found, q, !!onCreate);
  const more = useMemo(() => {
    const listed = new Set([...found.matches, ...found.unavailable].map((m) => m.doc.id));
    return (extras ?? []).filter((x) => !x.doc || !listed.has(x.doc));
  }, [extras, found]);
  // A caller's row for a document the matches list: a Place recognized as a
  // Bible place (PLAN §43) shows that row there instead of its bare label.
  const marks = useMemo(
    () => new Map((extras ?? []).flatMap((x) => (x.doc && x.place ? [[x.doc, x] as const] : []))),
    [extras],
  );
  const queried = useRef(onQuery);
  queried.current = onQuery;
  useEffect(() => queried.current?.(q), [q]);
  // The options: the matches, the ones not available here (reached, never
  // chosen), the caller's own rows, then the Create row.
  const greyed = found.unavailable.length;
  const extrasFrom = matches.length + greyed;
  const createAt = extrasFrom + more.length;
  const count = createAt + (canCreate ? 1 : 0);

  // A floating list keeps one line per row; one in the flow (a phone Sheet)
  // wraps, so a long name to create is read whole.
  const label = inlineList ? "min-w-0 break-words" : "truncate";
  const row = "flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm";

  const pick = (d: DocSummary) => {
    setDraft(d.title);
    box.close();
    onChange(d.title, d);
  };
  const pickExtra = (x: PickerExtra) => {
    box.close();
    x.onPick();
  };
  const create = () => {
    if (!canCreate) return;
    box.close();
    onCreate!(q);
  };
  const { open, inputProps, listProps, optionProps } = box.bind({
    value,
    count,
    listed: count > 0 || !!found.excluded,
    // Typing clears any previous pick: the value is only ever a document the
    // user chose, never the characters they left behind.
    onType: () => {
      if (value) onChange("");
    },
    onEnter: (active) => {
      const choice = enterChoice(matches, exact, canCreate, active, more.length, greyed);
      if (choice?.kind === "doc") pick(choice.doc);
      else if (choice?.kind === "extra") pickExtra(more[choice.index]);
      else if (choice?.kind === "create") create();
    },
  });
  const { active } = box;

  return (
    <div className="relative">
      <Input {...inputProps} placeholder={placeholder} data-testid={testId} autoFocus={autoFocus} />
      {open && (
        <ul
          {...listProps}
          className={cn(
            "mt-1 max-h-48 w-full overflow-auto rounded-lg border bg-popover p-1 text-popover-foreground",
            inlineList ? "min-w-0" : "absolute z-20 shadow-md",
          )}
        >
          {found.matches.map(({ doc: d, alias }, i) => {
            const mark = marks.get(d.id);
            return (
              <li
                key={d.id}
                {...optionProps(i)}
                data-testid="picker-option"
                data-id={d.id}
                data-recognized={mark ? "" : undefined}
                className={cn(
                  row,
                  "hover:bg-accent",
                  mark && "items-start",
                  active === i && "bg-accent text-accent-foreground",
                )}
                onClick={() => pick(d)}
              >
                <TypeDot type={d.type} className={mark && "mt-1.5"} />
                {mark?.place ? (
                  <PlaceRowText row={mark.place} tag={mark.detail} />
                ) : (
                  <>
                    <span className={label}>{d.label}</span>
                    {alias && <span className={cn(label, "text-xs text-muted-foreground")}>{alias}</span>}
                  </>
                )}
              </li>
            );
          })}
          {found.unavailable.map(({ doc: d, reason }, j) => {
            const i = matches.length + j;
            return (
              <li
                key={d.id}
                {...optionProps(i)}
                aria-disabled
                data-testid="picker-unavailable"
                data-id={d.id}
                className={cn(
                  row,
                  "cursor-default text-muted-foreground",
                  inlineList && "flex-wrap",
                  active === i && "bg-accent/50",
                )}
              >
                <TypeDot type={d.type} />
                <span className={label}>{d.label}</span>
                <span data-testid="picker-unavailable-reason" className={cn(label, "text-xs")}>
                  {reason}
                </span>
              </li>
            );
          })}
          {found.excluded && (
            <li
              role="option"
              aria-selected={false}
              aria-disabled
              data-testid="picker-excluded"
              data-id={found.excluded.doc.id}
              className={cn(row, "cursor-default text-muted-foreground")}
              onMouseDown={hold}
            >
              <TypeDot type={found.excluded.doc.type} />
              <span className={label}>{found.excluded.doc.label}</span>
              <span className={cn(label, "text-xs")}>{t.picker_excluded}</span>
            </li>
          )}
          {more.map((x, j) => {
            const i = extrasFrom + j;
            return (
              <li
                key={x.key}
                {...optionProps(i)}
                data-testid="picker-extra"
                data-kind={x.kind}
                data-recognized={x.doc && x.place ? "" : undefined}
                className={cn(
                  row,
                  "hover:bg-accent",
                  x.place && "items-start",
                  active === i && "bg-accent text-accent-foreground",
                )}
                onClick={() => pickExtra(x)}
              >
                {x.type ? <TypeDot type={x.type} className={x.place && "mt-1.5"} /> : x.icon}
                {x.place ? (
                  <PlaceRowText row={x.place} tag={x.detail} />
                ) : (
                  <>
                    <span className={label}>{x.label}</span>
                    {x.detail && <span className={cn(label, "text-xs text-muted-foreground")}>{x.detail}</span>}
                  </>
                )}
              </li>
            );
          })}
          {canCreate && (
            <li
              {...optionProps(createAt)}
              data-testid="picker-create"
              className={cn(row, "hover:bg-accent", active === createAt && "bg-accent text-accent-foreground")}
              onClick={create}
            >
              <Plus className="size-3.5 shrink-0" />
              <span className={label}>{(createLabel ?? t.create_named)(q)}</span>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

/**
 * A Source's Cover: a URL, a picture in the vault, or nothing (ADR 0012).
 *
 * The URL path is the quick one — `Fetch` fills it from `og:image` — and
 * "Save a copy" turns it into a picture the vault owns, because a remote Cover
 * renders only online and rots when the site reorganises. Downloading is
 * always the user's choice, never a side effect of fetching metadata.
 */
function CoverField({
  title,
  value,
  onChange,
  onStage,
  staged,
}: {
  /** The Source's title, or "" while the user is still typing it. */
  title: string;
  value: string;
  onChange: (v: string) => void;
  /**
   * Hold a picture back until the Source is written, when its title is final.
   * Absent on a Source that already exists, where copying can happen at once.
   */
  onStage?: (from: { path?: string; url?: string } | null) => void;
  staged?: { path?: string; url?: string } | null;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const remote = /^https?:\/\//i.test(value.trim());
  const stored = !!value.trim() && !remote;

  const choose = async () => {
    const picked = await openDialog({
      multiple: false,
      filters: [
        { name: "Image", extensions: PICTURE_EXTENSIONS },
      ],
    });
    if (typeof picked !== "string") return;
    // Staged, not copied: the title decides the file name, and in a New
    // dialog it is not settled until submit — copying now names the picture
    // after whatever the box happened to hold (ADR 0012).
    if (onStage) {
      onStage({ path: picked });
      return;
    }
    setBusy(true);
    try {
      onChange(await api.attachImage(title, picked));
    } finally {
      setBusy(false);
    }
  };

  const saveCopy = async () => {
    if (onStage) {
      onStage({ url: value.trim() });
      return;
    }
    setBusy(true);
    try {
      onChange(await api.saveRemoteCover(title, value.trim()));
    } finally {
      setBusy(false);
    }
  };

  // A staged picture is shown as a pending choice rather than a path that does
  // not exist yet, so the field never claims the vault holds something it does
  // not.
  if (staged) {
    return (
      <div className="flex min-w-0 items-center gap-2">
        <span
          data-testid="cover-staged"
          className="min-w-0 flex-1 truncate rounded-md border border-dashed px-3 py-2 text-sm text-muted-foreground"
        >
          {t.cover_on_create}
        </span>
        <Button
          type="button"
          variant="ghost"
          aria-label={t.cover_remove}
          onClick={() => onStage?.(null)}
        >
          <X />
        </Button>
      </div>
    );
  }

  return (
    <div className="flex gap-2">
      <Input
        className="min-w-0 flex-1"
        data-testid="cover-input"
        value={value}
        placeholder="https:// · Attachments/…"
        onChange={(e) => onChange(e.target.value)}
      />
      {remote && (
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={saveCopy}
          data-testid="cover-save-copy"
        >
          <Download />
          {t.cover_save_copy}
        </Button>
      )}
      {!stored && (
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={choose}
          data-testid="cover-choose"
        >
          <ImagePlus />
        </Button>
      )}
      {!!value.trim() && (
        <Button
          type="button"
          variant="ghost"
          aria-label={t.cover_remove}
          onClick={() => onChange("")}
        >
          <X />
        </Button>
      )}
    </div>
  );
}

function KindSelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  const t = useT();
  const kinds = Object.keys(t.kinds) as (keyof typeof t.kinds)[];
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {kinds.map((k) => (
          <SelectItem key={k} value={k}>
            {t.kinds[k]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * The New dialog's type-specific fields.
 *
 * A total map, so a type added to `DocType` without deciding what its dialog
 * asks for is a compile error rather than a form that silently offers nothing.
 * `null` means the type needs no fields beyond a title.
 *
 * These stay in this file because they reach for the dialog's own pieces — the
 * Source picker, the gazetteer, `createDoc` — and moving the JSX somewhere
 * else would only move those dependencies with it.
 */
/**
 * The two Date fields of a Span (CONTEXT.md), labelled by the Property each
 * writes: `born`/`died` for a Character, `start`/`end` for an Event or a
 * Journey. One component, because it is one concept whichever page it is on.
 */
/**
 * The Span a type suggests, each half its own Date field with its picker:
 * the New dialog's, and a Hub's short New Event form (spec #363). Test ids
 * `${prefix}-${name}` and `${prefix}-date-picker-${name}`.
 */
export function SpanFields({
  f,
  set,
  type,
  prefix = "new",
}: {
  f: Record<string, string>;
  set: (k: string, v: string) => void;
  type: DocType;
  prefix?: string;
}) {
  const t = useT();
  const span = SPAN[type];
  if (!span) return null;
  return (
    <div className="grid grid-cols-2 gap-3">
      {span.map((name) => (
        <Field key={name} label={propertyLabel(name, t)}>
          {/* Each Date its own picker: a Span is two Dates, never a range. */}
          <PickerField
            value={f[name] ?? ""}
            onChange={(v) => set(name, v)}
            placeholder={t.date_placeholder}
            testId={`${prefix}-${name}`}
            picker={
              <DatePicker
                text={f[name] ?? ""}
                onPick={(v) => set(name, v)}
                testId={`${prefix}-date-picker-${name}`}
              />
            }
          />
        </Field>
      ))}
    </div>
  );
}

/**
 * A Cover picked before its document existed, copied in now under `title`:
 * from disk, or a copy of the page's picture (ADR 0012).
 */
const storeCover = (title: string, staged: { path?: string; url?: string }): Promise<string> =>
  staged.path ? api.attachImage(title, staged.path) : api.saveRemoteCover(title, staged.url!);

/** `docs` with `doc` in it: a Source created this instant is not in the store's list yet. */
const withDoc = (docs: DocSummary[], doc: DocSummary | undefined) =>
  doc && !docs.some((d) => d.id === doc.id) ? [...docs, doc] : docs;

const TYPE_FIELDS: Record<
  DocType,
  ((p: {
    f: Record<string, string>;
    set: (k: string, v: string) => void;
    title: string;
    setTitle: (t: string) => void;
    s: ReturnType<typeof useStore>;
    t: ReturnType<typeof useT>;
    /** The Note's Source picker, for the dialog's Create to confirm its panel. */
    sourceRef: RefObject<SourcePickerHandle | null>;
    /** The title box, where the focus goes when the last Alias is removed. */
    titleRef: RefObject<HTMLInputElement | null>;
    /** Close the dialog and open one of the Vault's Places instead (PLAN §43). */
    openPlace: (doc: DocSummary) => void;
  }) => ReactNode) | null
> = {
  note: ({ f, set, s, t, sourceRef }) => (
    <SourcePicker
      label={t.source}
      inlineList
      place={NOTE_SOURCE}
      value={f.source ?? ""}
      valueId={f.source_id}
      onChange={(d) => {
        set("source", d?.title ?? "");
        set("source_id", d?.id ?? "");
      }}
      onCreate={(draft) => createSource(s, draft)}
      handle={sourceRef}
      placeholder="(optional)"
    />
  ),
  composition: ({ f, set, t }) => (
    <div className="grid grid-cols-2 gap-3">
      <Field label="Occasion">
        <Input
          value={f.occasion ?? ""}
          onChange={(e) => set("occasion", e.target.value)}
        />
      </Field>
      <Field label={t.date}>
        <CalendarDateField
          value={f.date ?? ""}
          onChange={(v) => set("date", v)}
        />
      </Field>
    </div>
  ),
  event: ({ f, set, s, t }) => (
    <>
      <SpanFields f={f} set={set} type="event" />
      {/* The page picked is kept, and linked at Create as `tieEntry` links
          it: a path link when another Place shares its title (spec #455). */}
      <PlaceField
        value={f.place ? { id: f.place_id ?? "", title: f.place, entry: f.place_link || f.place } : null}
        onChange={(doc) => {
          for (const [k, v] of Object.entries(eventPlaceFields(doc ?? undefined))) set(k, v);
          // A change here drops an earlier link (the Timeline's Lane, #446):
          // the Place picked is linked at Create (`withPlaceLink`).
          set("place_link", "");
        }}
        testId="new-place"
        // The page open behind the dialog, as for a new Place (PLAN §40).
        page={s.view.kind === "doc" ? s.view.id : undefined}
      />
      {/* Several Characters, each a link (`tieEntry`), written as a list.
          A group, not a <label>: a click on a picked name must not reach
          its ×, the label's first control. */}
      <div role="group" aria-labelledby="new-characters-label" className="grid gap-1.5">
        <span id="new-characters-label" className="text-xs font-medium text-muted-foreground">
          {propertyLabel("characters", t)}
        </span>
        <TieListField
          value={f.characters}
          onChange={(v) => set("characters", v)}
          testId="new-characters"
          add={t.ties_edit.add_character}
          picker={(p) => <CharacterPicker {...p} />}
        />
      </div>
    </>
  ),
  place: ({ f, set, title, setTitle, s, t, titleRef, openPlace }) => (
    <>
    {/* Not a <label>: the notice above the box has a button of its own. The box is named by its aria-label. */}
    <div className="grid min-w-0 gap-1.5">
      <span aria-hidden className="text-xs font-medium text-muted-foreground">{t.lookup_place}</span>
      <GazetteerPicker
        // The title typed or picked is checked too: the Vault may have it.
        name={title}
        onOpen={openPlace}
        // The page open behind the dialog: the places its Passages name come
        // first (PLAN §40). With none open, the order is the search's own.
        page={s.view.kind === "doc" ? s.view.id : undefined}
        onPick={(h, picked) => {
          // A title the user typed stays; one an earlier pick gave follows the new pick.
          const kept = title.trim() && title !== f.picked_title ? title : null;
          if (!kept) setTitle(picked.title);
          set("picked_title", picked.title);
          const form = pickedPlaceForm(h, aliasesUnder(picked, kept ?? picked.title));
          for (const [k, v] of Object.entries(form)) set(k, v);
        }}
      />
    </div>
    <div className="grid grid-cols-2 gap-3">
      <Field label={t.lat}>
        <Input
          type="number"
          step="any"
          data-testid="new-lat"
          value={f.lat ?? ""}
          onChange={(e) => set("lat", e.target.value)}
          placeholder="31.7683"
        />
      </Field>
      <Field label={t.lon}>
        <Input
          type="number"
          step="any"
          data-testid="new-lon"
          value={f.lon ?? ""}
          onChange={(e) => set("lon", e.target.value)}
          placeholder="35.2137"
        />
      </Field>
    </div>
    {/* Filled by a gazetteer pick; chosen or changed here (PLAN §27.12). */}
    <Field label={t.kind}>
      {/* Its own key: the dialog's fields are shared across types, and a
          Source's `kind` (article, book…) must not become a Place's. */}
      <KindPicker value={f.place_kind ?? ""} onChange={(k) => set("place_kind", k ?? "")} />
    </Field>
    <AliasFields value={f.aliases} onChange={(v) => set("aliases", v)} titleRef={titleRef} />
    </>
  ),
  // A Source's and a Clipping's fields are bound up with the URL lookup and
  // the Cover staging above, so they stay in the form itself.
  source: null,
  clipping: null,
  // The Span its type suggests, so a lifespan or a duration can be given when
  // the page is made rather than discovered later in the Properties panel.
  character: ({ f, set }) => <SpanFields f={f} set={set} type="character" />,
  concept: null,
  journey: ({ f, set }) => <SpanFields f={f} set={set} type="journey" />,
  translation: ({ f, set }) => <SpanFields f={f} set={set} type="translation" />,
  // Its facts are added on its page (#672).
  artifact: null,
  book: null,
  chapter: null,
  verse: null,
  dashboard: null,
  other: null,
};

/**
 * A picked Bible place's Aliases in the New Place dialog (PLAN §43): each
 * editable, each removable, before the Place is made. Shown only while there
 * are any. Removing one moves the focus to the next, else the one before,
 * else the title.
 */
function AliasFields({
  value,
  onChange,
  titleRef,
}: {
  /** The form's JSON list (`formAliases`). */
  value: string | undefined;
  onChange: (value: string) => void;
  titleRef: RefObject<HTMLInputElement | null>;
}) {
  const t = useT();
  const aliases = formAliases(value);
  const box = useRef<HTMLDivElement>(null);
  const focusAt = useRef<number | null>(null);
  useEffect(() => {
    const at = focusAt.current;
    if (at === null) return;
    focusAt.current = null;
    const inputs = box.current?.querySelectorAll<HTMLInputElement>("[data-testid=new-doc-alias]") ?? [];
    (inputs[Math.min(at, inputs.length - 1)] ?? titleRef.current)?.focus();
  });
  if (!aliases.length) return null;
  const write = (list: string[]) => onChange(JSON.stringify(list));
  return (
    <div ref={box} role="group" aria-labelledby="new-aliases-label" className="grid min-w-0 gap-1.5" data-testid="new-doc-aliases">
      <span id="new-aliases-label" className="text-xs font-medium text-muted-foreground">
        {t.aliases}
      </span>
      {aliases.map((a, i) => (
        <div key={i} className="flex min-w-0 items-center gap-2">
          <Input
            className="min-w-0 flex-1"
            data-testid="new-doc-alias"
            aria-label={t.alias_n(i + 1)}
            value={a}
            onChange={(e) => write(aliases.map((x, j) => (j === i ? e.target.value : x)))}
          />
          <IconButton
            label={t.alias_remove(a)}
            className={REMOVE_BUTTON}
            data-testid="new-doc-alias-remove"
            onClick={() => {
              focusAt.current = i;
              write(aliases.filter((_, j) => j !== i));
            }}
          >
            <X />
          </IconButton>
        </div>
      ))}
    </div>
  );
}

function NewDocument({
  type: initial,
  title: initialTitle,
  body: initialBody,
  fields,
  folder,
  open = true,
  onCreated,
  returnFocus,
  onClose,
}: {
  type?: DocType;
  title?: string;
  body?: string;
  fields?: Record<string, string>;
  /** "New Note here" (PLAN §31): kept only while the type is the Folder's own. */
  folder?: string;
  /** Open the page once made; false keeps the view behind the dialog (the Map's New Place here, #567). */
  open?: boolean;
  /** Told the new document's id once it is made. */
  onCreated?: (id: string) => void;
  /** Focused when the dialog closes without opening a page (Cancel, Escape). */
  returnFocus?: HTMLElement | null;
  onClose: () => void;
}) {
  const s = useStore();
  const t = useT();
  const [type, setType] = useState<DocType>(initial ?? "note");
  const inFolder = folder && type === initial ? folder : undefined;
  const [title, setTitle] = useState(initialTitle ?? "");
  const { text: body, textRef: bodyRef, change: changeBody } = useBoxText(initialBody);
  const [f, setF] = useState<Record<string, string>>({
    kind: "article",
    ...fields,
  });
  const [fetching, setFetching] = useState(false);
  const { busy: saving, once } = useOnce();
  const busy = fetching || saving;
  const [error, setError] = useState<string | null>(null);
  // A Cover picked before the Source exists waits here: the file it becomes is
  // named after the title, which is not settled until submit (ADR 0012).
  const [stagedCover, setStagedCover] = useState<{
    path?: string;
    url?: string;
  } | null>(null);
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));
  const titleRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  // The Source pickers whose create panel the dialog's Create confirms first.
  const sourceRef = useRef<SourcePickerHandle>(null);
  const parentRef = useRef<SourcePickerHandle>(null);
  const clippingRef = useRef<SourcePickerHandle>(null);
  // The picker whose panel the dialog's Create confirms, by type.
  const pickerFor: Partial<Record<DocType, RefObject<SourcePickerHandle | null>>> = {
    note: sourceRef,
    source: parentRef,
    clipping: clippingRef,
  };
  const clippingLabel = useId();
  // Set when the dialog closes on a page it opened: the focus goes there, not back.
  const afterClose = useRef<(() => void) | null>(null);
  const openPlace = (doc: DocSummary) => {
    afterClose.current = () => focusOpenedTitle(doc.title);
    s.openDoc(doc.id);
    onClose();
  };

  const fetchMeta = async () => {
    if (!f.url) return;
    setFetching(true);
    try {
      const existing = await api.findSourceByUrl(f.url);
      if (existing) {
        set("source", existing.title);
        set("source_id", existing.id);
        if (type === "source") setTitle(existing.title);
      } else {
        const m = await api.fetchUrlMetadata(f.url);
        if (type === "source") {
          if (m.title) setTitle(m.title);
          if (m.date) set("date", m.date);
          // `og:image` is a suggestion, not an answer: often a site logo, and
          // remote until the user asks to keep a copy (ADR 0012).
          if (m.image) set("cover", m.image);
        } else {
          // A page that is not a Source yet: the create panel opens filled
          // with it, and nothing is written until it is confirmed (#331).
          if (m.date) set("date", m.date);
          if (m.image) set("cover", m.image);
          if (m.title) clippingRef.current?.openPanel(m.title);
        }
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setFetching(false);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void once(save);
  };
  const save = async () => {
    const submitted = bodyRef.current;
    setError(null);
    try {
      // An open create panel counts as confirmed: the page is never saved
      // without the Source being made. A failed one shows why in the panel.
      const confirmed = await pickerFor[type]?.current?.confirm();
      if (confirmed === null) return;
      const created = confirmed ?? undefined;
      const docs = withDoc(s.docs, created);
      // The Source picked, or the one a panel has just created: never a name
      // typed and left there (spec #324).
      const pickedSource = (id?: string) => created ?? (id ? s.docsById.get(id) : undefined);
      const fields: Frontmatter = {};
      let finalTitle = title.trim();
      if (type === "clipping") {
        // Linked by `sourceLink`, a path link when its title is shared.
        const picked = pickedSource(f.source_id);
        if (picked) fields.source = sourceLink(picked, docs);
        if (f.locator) fields.locator = f.locator;
        // No title is invented here, and none is sent: the engine names the
        // file from the Citation in these fields (ADR 0013).
        finalTitle = "";
      } else {
        // Every other type's fields are a pure function of the form
        // (src/lib/docTypes.tsx), tested without a dialog or a vault.
        // A Note names the Source picked by the link that opens it, also
        // when its title is shared (`sourceLink`, a path link then).
        // A Source's Part of is linked the same way, and an Event's Place.
        let form = f;
        if (type === "note") {
          const picked = pickedSource(f.source_id);
          if (picked) form = { ...f, source_link: sourceLink(picked, docs) };
        } else if (type === "source") {
          const parent = pickedSource(f.parent_id);
          if (parent) form = { ...f, parent_link: sourceLink(parent, docs) };
        } else if (type === "event") {
          form = withPlaceLink(f, docs);
        }
        Object.assign(fields, FRONTMATTER[type]?.(form) ?? {});
      }
      finalTitle = titleFor(type, finalTitle, stamp, t.untitled);
      // Now the title is final, so the picture can be copied in under a name
      // that identifies it. Before this point there was nothing to name it
      // after (ADR 0012).
      // A Clipping's staged Cover was its new Source's, written with it.
      if (stagedCover && type !== "clipping") fields.cover = await storeCover(finalTitle, stagedCover);
      // Someone else's words are stored as a blockquote, so the file reads as
      // a quotation in Obsidian too (ADR 0013, ADR 0003).
      const made = await s.createDoc(
        type,
        finalTitle,
        fields,
        type === "clipping" ? quoteBody(submitted) : submitted,
        open,
        inFolder,
      );
      onCreated?.(made.summary.id);
      onClose();
    } catch (err) {
      setError(String(err));
    }
  };

  /**
   * A Clipping's new Source, from its picker's panel: its kind and Part of,
   * the page it came from, and the date and Cover the panel holds. A Cover
   * picked from disk is copied in now, named after the Source (ADR 0012).
   */
  const createClippingSource = async (draft: SourceDraft): Promise<DocSummary> => {
    const cover = stagedCover ? await storeCover(draft.title, stagedCover) : f.cover;
    const created = await createSource(s, { ...draft, url: f.url, date: f.date, cover });
    setStagedCover(null);
    return created;
  };

  const urlField = (
    <Field label={type === "source" ? t.url : t.clipping_url}>
      <div className="flex gap-2">
        <Input
          className="flex-1"
          value={f.url ?? ""}
          onChange={(e) => set("url", e.target.value)}
          placeholder="https://"
        />
        <Button
          type="button"
          variant="outline"
          data-testid="fetch-metadata"
          onClick={fetchMeta}
          disabled={busy || !f.url}
        >
          <Globe />
          {t.fetch_metadata}
        </Button>
      </div>
    </Field>
  );
  const sourceMeta = (
    <div className="grid grid-cols-2 gap-3">
      <Field label={t.kind}>
        <KindSelect value={f.kind} onChange={(v) => set("kind", v)} />
      </Field>
      <Field label={t.date}>
        <CalendarDateField
          value={f.date ?? ""}
          onChange={(v) => set("date", v)}
        />
      </Field>
    </div>
  );
  const coverField = (
    <Field label={t.cover}>
      <CoverField
        title={title}
        value={f.cover ?? ""}
        onChange={(v) => set("cover", v)}
        staged={stagedCover}
        onStage={setStagedCover}
      />
    </Field>
  );

  return (
    <Shell
      title={`${t.new} · ${t.types[type]}`}
      focusOnOpen={titleRef}
      onClose={onClose}
      onCloseAutoFocus={(e) => {
        const land = afterClose.current ?? (returnFocus?.isConnected ? () => returnFocus.focus() : null);
        if (!land) return;
        e.preventDefault();
        land();
      }}
      wide={type === "clipping"}
      // A Source picker's create panel, with a Clipping's date and Cover, can
      // make the form taller than the screen: it scrolls, its Create reachable.
      className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
    >
      <form ref={formRef} data-testid="new-doc-form" onSubmit={submit} className="grid gap-4">
        <TypePicker value={type} onChange={setType} />
        {inFolder && (
          <p data-testid="new-doc-folder" className="min-w-0 text-sm break-words text-muted-foreground">
            {t.folders.in_folder(leaf(inFolder))}
          </p>
        )}
        {/* A Clipping has no title: naming someone else's words is the user's
            commentary, not the excerpt, and its file is named by its Citation
            (ADR 0013). */}
        {type !== "clipping" && (
          <Field label={t.title}>
            <Input
              data-testid="new-doc-title"
              ref={titleRef}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={type === "note" ? "(optional)" : ""}
            />
          </Field>
        )}
        {type === "clipping" && (
          <>
            {/* The editor (spec #206), typed bare and quoted on create. Not
                a <label>: the editor is not a form control. A Picture is
                named after the Source, when one is chosen (ADR 0019). */}
            <div className="grid min-w-0 gap-1.5">
              <span id={clippingLabel} className="text-xs font-medium text-muted-foreground">
                {t.clipping_text}
              </span>
              <CaptureBox
                data-testid="clipping-text"
                ariaLabelledBy={clippingLabel}
                value={body}
                onChange={changeBody}
                onSubmit={() => formRef.current?.requestSubmit()}
                minLines={6}
                maxLines={12}
                pictureTitle={f.source?.trim() ?? ""}
                autofocus
              />
            </div>
            {urlField}
            <SourcePicker
              label={t.source}
              inlineList
              place={CLIPPING_SOURCE}
              value={f.source ?? ""}
              valueId={f.source_id}
              onChange={(d) => {
                set("source", d?.title ?? "");
                set("source_id", d?.id ?? "");
              }}
              // Creating the Source here is what the dialog is for; its
              // panel also holds the date and Cover (the page's, after a
              // Fetch), written with the Source on its Create.
              onCreate={createClippingSource}
              handle={clippingRef}
              panelExtra={(name) => (
                <>
                  <Field label={t.date}>
                    <CalendarDateField value={f.date ?? ""} onChange={(v) => set("date", v)} />
                  </Field>
                  <Field label={t.cover}>
                    <CoverField
                      title={name}
                      value={f.cover ?? ""}
                      onChange={(v) => set("cover", v)}
                      staged={stagedCover}
                      onStage={setStagedCover}
                    />
                  </Field>
                </>
              )}
              placeholder={t.source_existing + " / " + t.source_new}
            />
            <Field label={t.locator}>
              <Input
                value={f.locator ?? ""}
                onChange={(e) => set("locator", e.target.value)}
                placeholder="par. 12 · p. 4 · 14:32"
              />
            </Field>
          </>
        )}
        {type === "source" && (
          <>
            {urlField}
            {sourceMeta}
            {coverField}
            <SourcePicker
              label={t.parent_source}
              inlineList
              place={PART_OF_SOURCE}
              testId="parent-picker"
              // Opened from a Source's own page, the parent is already
              // settled; leaving it editable invites changing it by accident.
              disabled={!!fields?.parent_id}
              value={f.parent ?? ""}
              valueId={f.parent_id}
              // The title is what the wikilink needs; the id proves the
              // Source exists, so a typo can never become a parent.
              onChange={(d) => {
                set("parent", d?.title ?? "");
                set("parent_id", d?.id ?? "");
              }}
              onCreate={(draft) => createSource(s, draft)}
              handle={parentRef}
            />
          </>
        )}
        {TYPE_FIELDS[type]?.({ f, set, title, setTitle, s, t, sourceRef, titleRef, openPlace })}
        {error && <div className="text-sm text-destructive">{error}</div>}
        <DialogFooter>
          <Button type="button" variant="outline" data-testid="new-doc-cancel" onClick={onClose}>
            {t.cancel}
          </Button>
          <Button type="submit" data-testid="submit-doc" disabled={busy}>
            {t.create}
          </Button>
        </DialogFooter>
      </form>
    </Shell>
  );
}

function QuickCapture({ onClose }: { onClose: () => void }) {
  const s = useStore();
  const t = useT();
  const { text, textRef, change } = useBoxText();
  const { busy, once } = useOnce();
  const submit = () =>
    once(async () => {
      const submitted = textRef.current;
      if (submitted.trim()) await s.createDoc("note", stamp(), {}, submitted.trim() + "\n");
      onClose();
    });
  return (
    <Shell
      title={t.quick_capture}
      description={t.quick_capture_hint}
      onClose={onClose}
      // Within the screen above an on-screen keyboard (the viewport resizes
      // with it): the box gives up height first, the Create button stays.
      className="flex max-h-[calc(100dvh-2rem)] flex-col"
    >
      {/* The editor (spec #206). Untitled, so a Picture is named by the time
          of the drop (ADR 0019). */}
      <CaptureBox
        data-testid="quick-capture-box"
        className="flex min-h-0 flex-col [&_.cm-editor]:min-h-0"
        value={text}
        onChange={change}
        onSubmit={submit}
        ariaLabel={t.quick_capture_box}
        minLines={6}
        maxLines={12}
        autofocus
      />
      <DialogFooter className="shrink-0">
        <Button variant="outline" onClick={onClose}>
          {t.cancel}
        </Button>
        <Button data-testid="quick-capture-create" onClick={submit} disabled={busy}>
          {t.create}
          <Kbd className="bg-primary-foreground/20 text-primary-foreground">
            {shortcut("↵")}
          </Kbd>
        </Button>
      </DialogFooter>
    </Shell>
  );
}

const GROUP_ORDER: CommandGroup[] = ["create", "navigate", "editor", "help"];

// The palette rows' values. Trimmed, as cmdk trims the ones it hands back.
const typedRow = (d: DocSummary) => `t:${d.id}`;
const titleRow = (n: NameEntry) => `n:${n.id}:${n.name}`.trim();
const contentRow = (h: SearchHit) => `d:${h.doc.id}`;
const CREATE_ROW = "__create__";

/** The Command Palette: documents by default, Commands when the query starts with ">". */
function Palette({
  initial,
  onClose,
}: {
  initial: string;
  onClose: () => void;
}) {
  const s = useStore();
  const t = useT();
  const commands = useCommands();
  // A capture box that lost focus to the palette stays the editor Commands
  // act on while it is open; closing it ends that, wherever focus falls.
  useEffect(() => keepZoneClosed, []);
  const [q, setQ] = useState(initial);
  const [names, setNames] = useState<NameIndex>(() => new NameIndex());
  // The app language's names for each kind of page, so `type:` can be typed
  // in the words the chips show (PLAN §10).
  const typeNames = useMemo(() => paletteTypeNames(t), [t]);
  const parsed = useMemo(() => parsePaletteQuery(q, typeNames), [q, typeNames]);
  const commandMode = parsed.commands;
  const query = parsed.text;
  const types = parsed.types;
  const typesKey = types.join(",");
  useEffect(() => {
    namesApi
      .names()
      .then((n) => setNames(new NameIndex(n)))
      .catch(console.error);
  }, []);
  // Full-text search follows what is being typed, and any document may match.
  const { data: searchData } = useQuery<SearchHit[]>({
    key: [query, commandMode, typesKey],
    deps: { any: true },
    enabled: !commandMode && query !== "",
    debounce: 120,
    fetch: () => api.search(query, 20, types),
  });
  const hits = useMemo(
    () => (commandMode || !query ? [] : (searchData ?? [])),
    [commandMode, query, searchData],
  );
  const titleHits: NameEntry[] = useMemo(() => {
    if (commandMode || !query) return [];
    const seen = new Set<string>();
    const only = typesKey ? typesKey.split(",") : null;
    return names
      .suggest(query, only ? 40 : 8)
      .filter((n) => !only || only.includes(n.type))
      .filter((n) => {
        const k = n.id + "\u0000" + n.name.toLowerCase();
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .slice(0, 6);
  }, [query, names, commandMode, typesKey]);
  // A filter with nothing typed lists that kind of page, newest first: the
  // box answers "my Compositions" as well as "the one about endurance".
  const typedDocs: DocSummary[] = useMemo(() => {
    if (commandMode || query || !typesKey) return [];
    const only = typesKey.split(",");
    return s.docs
      .filter((d) => only.includes(d.type))
      .sort((a, b) => b.mtime - a.mtime)
      .slice(0, 20);
  }, [commandMode, query, typesKey, s.docs]);
  // "Create" offers the filtered kind when there is exactly one to offer.
  const createType =
    types.length === 1 && CREATABLE_TYPES.includes(types[0]) ? types[0] : undefined;
  const seen = new Set(titleHits.map((n) => n.id));
  const contentHits = hits.filter((h) => !seen.has(h.doc.id));
  const go = (id: string) => {
    s.openDoc(id);
    onClose();
  };
  const runCommand = (c: Command) => {
    onClose();
    // Let the dialog unmount before the command opens another one.
    window.setTimeout(c.run, 0);
  };
  const grouped = useMemo(() => {
    const out: { group: CommandGroup; items: Command[] }[] = [];
    for (const g of GROUP_ORDER) {
      const items = commands.filter(
        (c) => c.group === g && matchesCommand(c, query),
      );
      if (items.length) out.push({ group: g, items });
    }
    return out;
  }, [commands, query]);
  // Every row's value, in the order drawn, and the one highlighted.
  const rows = commandMode
    ? grouped.flatMap(({ items }) => items.map((c) => c.id))
    : [
        ...typedDocs.map((d) => typedRow(d)),
        ...titleHits.map((n) => titleRow(n)),
        ...contentHits.map((h) => contentRow(h)),
        ...(query ? [CREATE_ROW] : []),
      ];
  const [moved, setMoved] = useState<Moved | null>(null);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        data-testid="palette"
        // Focus moving here from a capture box keeps the box the editor that
        // Commands act on (src/editor/active.ts, spec #206).
        data-keeps-editor=""
        className="top-[18%] translate-y-0 overflow-hidden p-0 sm:max-w-xl"
        showCloseButton={false}
      >
        <DialogTitle className="sr-only">{t.search}</DialogTitle>
        <DialogDescription className="sr-only">
          {t.search_placeholder}
        </DialogDescription>
        <CommandRoot
          shouldFilter={false}
          value={highlightedRow(rows, moved, q)}
          onValueChange={(v) => setMoved(movedTo(rows, v, q))}
          className="[&_[cmdk-input-wrapper]]:h-12"
        >
          <CommandInput
            placeholder={commandMode ? t.cmd_palette : t.search_placeholder}
            value={q}
            onValueChange={setQ}
            className="text-base"
            autoFocus
          />
          {!commandMode && (
            <div
              data-testid="palette-types"
              className="flex flex-wrap gap-1 border-b px-3 py-2"
            >
              {TYPE_FILTERS.map((f) => {
                const on = parsed.filters.includes(f.key);
                return (
                  <button
                    key={f.key}
                    type="button"
                    data-testid={`palette-type-${f.key}`}
                    aria-pressed={on}
                    className={cn(
                      "inline-flex min-h-6 min-w-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs transition-colors",
                      on
                        ? "border-primary bg-accent text-accent-foreground"
                        : "text-muted-foreground hover:bg-accent hover:text-foreground",
                    )}
                    // Keep the caret in the box: the chip edits its text.
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setQ(toggleTypeFilter(q, f.key, typeNames))}
                  >
                    <TypeDot type={f.types[0]} />
                    {f.key === "scripture" ? t.scripture : t.types_plural[f.types[0]]}
                  </button>
                );
              })}
            </div>
          )}
          <CommandList className="thin-scroll max-h-[50vh]">
            {commandMode ? (
              <>
                <CommandEmpty>{t.no_results}</CommandEmpty>
                {grouped.map(({ group, items }) => (
                  <CommandGroupUi key={group} heading={t.groups[group]}>
                    {items.map((c) => (
                      <CommandItem
                        key={c.id}
                        value={c.id}
                        onSelect={() => runCommand(c)}
                      >
                        {c.icon ? (
                          <c.icon className="text-muted-foreground" />
                        ) : (
                          <ChevronRight className="text-muted-foreground" />
                        )}
                        <span className="truncate">{c.title}</span>
                        {c.shortcut && (
                          <KbdGroup className="ml-auto">
                            {formatShortcut(c.shortcut).map((k, i) => (
                              <Kbd key={i}>{k}</Kbd>
                            ))}
                          </KbdGroup>
                        )}
                      </CommandItem>
                    ))}
                  </CommandGroupUi>
                ))}
              </>
            ) : (
              <>
                {(query || typesKey) && <CommandEmpty>{t.no_results}</CommandEmpty>}
                {!query && !typesKey && (
                  <div className="px-3 py-2 text-xs text-muted-foreground">
                    {t.cmd_hint} <Kbd>{shortcut("⇧P")}</Kbd>
                  </div>
                )}
                {typedDocs.length > 0 && (
                  <CommandGroupUi heading={t.recent_docs}>
                    {typedDocs.map((d) => (
                      <CommandItem
                        key={d.id}
                        value={typedRow(d)}
                        data-testid="palette-doc"
                        onSelect={() => go(d.id)}
                      >
                        <TypeDot type={d.type} />
                        <span data-testid="palette-doc-name" className="truncate font-medium">{d.label}</span>
                        <EventDate doc={d} />
                      </CommandItem>
                    ))}
                  </CommandGroupUi>
                )}
                {titleHits.length > 0 && (
                  <CommandGroupUi heading={t.titles}>
                    {titleHits.map((n) => (
                      <CommandItem
                        key={n.id + ":" + n.name}
                        value={titleRow(n)}
                        data-testid="palette-doc"
                        onSelect={() => go(n.id)}
                      >
                        <TypeDot type={n.type} />
                        <span data-testid="palette-doc-name" className="truncate font-medium">{n.name}</span>
                        {(() => {
                          // Title hits come from the name index, which carries
                          // no Dates; the summary cache does.
                          const d = s.docsById.get(n.id);
                          return d ? <EventDate doc={d} /> : null;
                        })()}
                        {n.alias && (
                          <span className="text-xs text-muted-foreground">
                            alias
                          </span>
                        )}
                      </CommandItem>
                    ))}
                  </CommandGroupUi>
                )}
                {contentHits.length > 0 && (
                  <CommandGroupUi heading={t.content}>
                    {contentHits.map((h) => (
                      <CommandItem
                        key={h.doc.id}
                        value={contentRow(h)}
                        data-testid="palette-doc"
                        onSelect={() => go(h.doc.id)}
                        className="items-start"
                      >
                        <TypeDot type={h.doc.type} className="mt-1.5" />
                        <span className="min-w-0 flex-1">
                          <span data-testid="palette-doc-name" className="font-medium">{h.doc.label}</span>
                          <EventDate doc={h.doc} className="ml-2" />
                          {h.snippet && h.field === "kept_at" && (
                            <span data-testid="palette-hit-kept-at" className="ml-2 text-xs text-muted-foreground">
                              {t.property_labels.kept_at}
                            </span>
                          )}
                          {h.snippet && h.field === "translators" && (
                            <span data-testid="palette-hit-translators" className="ml-2 text-xs text-muted-foreground">
                              {t.property_labels.translators}
                            </span>
                          )}
                          {h.snippet && (
                            <span data-testid="palette-hit-snippet" className="ml-2 text-xs text-muted-foreground [&_mark]:bg-transparent [&_mark]:font-semibold [&_mark]:text-foreground">
                              {snippetParts(h.snippet).map((p, i) =>
                                p.match ? <mark key={i}>{p.text}</mark> : p.text,
                              )}
                            </span>
                          )}
                        </span>
                      </CommandItem>
                    ))}
                  </CommandGroupUi>
                )}
                {query && (
                  <CommandGroupUi>
                    <CommandItem
                      value={CREATE_ROW}
                      data-testid="palette-create"
                      onSelect={() =>
                        s.setDialog({ kind: "new", title: query, type: createType })
                      }
                    >
                      <Plus />
                      <span className="truncate">{t.create_new(query)}</span>
                    </CommandItem>
                  </CommandGroupUi>
                )}
              </>
            )}
          </CommandList>
        </CommandRoot>
      </DialogContent>
    </Dialog>
  );
}

/** "Set up sync on another device": the wizard's sync step, on its own. */
function SyncDialog({ onClose }: { onClose: () => void }) {
  const s = useStore();
  const t = useT();
  const [locations, setLocations] = useState<SyncLocations | null>(null);
  useEffect(() => {
    api.syncLocations().then(setLocations).catch(console.error);
  }, []);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl" data-testid="sync-dialog">
        <DialogHeader>
          <DialogTitle>{t.sync.title}</DialogTitle>
          <DialogDescription>{t.sync.dialog_body}</DialogDescription>
        </DialogHeader>
        <SyncSetup locations={locations} pairing={<PairingPanel />} foldersOpen={!!s.settings?.sync_method && s.settings.sync_method !== "pairing" && s.settings.sync_method !== "none"} onChange={(m) => m && s.settings?.sync_method !== "pairing" && m !== s.settings?.sync_method && s.setSyncMethod(m)} />
      </DialogContent>
    </Dialog>
  );
}

/** "Allow <device> to join?" raised by a pairing join request. */
function PairingRequest({ node, name, platform, onClose }: { node: string; name: string; platform: string; onClose: () => void }) {
  const t = useT();
  const decide = async (allow: boolean) => {
    await api.pairingApprove(node, allow).catch(console.error);
    onClose();
  };
  return (
    <AlertDialog open onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent data-testid="pairing-request">
        <AlertDialogHeader>
          <AlertDialogTitle>{t.pairing.wants_to_join(name || t.sync.unknown_device)}</AlertDialogTitle>
          <AlertDialogDescription>{t.pairing.request_body(platform)}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => decide(false)}>{t.pairing.deny}</AlertDialogCancel>
          <AlertDialogAction onClick={() => decide(true)}>{t.pairing.allow}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function GotoPassage({ onClose }: { onClose: () => void }) {
  const s = useStore();
  const t = useT();
  const [q, setQ] = useState("");
  const [error, setError] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ranges = await api.detectPassages(q.trim());
    const p = ranges[0]?.passages[0];
    if (!p) return setError(true);
    onClose();
    s.openPassage(p);
  };
  return (
    <Shell title={t.open_passage} onClose={onClose}>
      <form data-testid="goto-passage" onSubmit={submit} className="grid gap-3">
        <div className="relative">
          <BookOpenText className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            autoFocus
            className="pl-9"
            placeholder={t.goto_passage_placeholder}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setError(false);
            }}
          />
        </div>
        {error && (
          <div className="text-sm text-destructive">{t.not_a_passage}</div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t.cancel}
          </Button>
          <Button type="submit" disabled={!q.trim()}>
            {t.open}
          </Button>
        </DialogFooter>
      </form>
    </Shell>
  );
}

function CreateLink({
  target,
  onClose,
}: {
  target: string;
  onClose: () => void;
}) {
  const s = useStore();
  const t = useT();
  const lang = useLang();
  const [type, setType] = useState<DocType>("concept");
  // The title the link resolves to: whatever is picked, the page gets this one.
  const title = target.replace(/-/g, " ");
  // A Bible place picked for a new Place: its position, ID and names (PLAN §43).
  const [picked, setPicked] = useState<{ hit: GazetteerHit; place: PickedPlace } | null>(null);
  const pickedRow = picked && placeRow(picked.hit, s.books, lang);
  const afterClose = useRef<(() => void) | null>(null);
  // The lookup and its pick, for the focus once a pick is removed.
  const lookupRef = useRef<HTMLDivElement>(null);
  const openPlace = (doc: DocSummary) => {
    afterClose.current = () => focusOpenedTitle(doc.title);
    s.openDoc(doc.id);
    onClose();
  };
  const create = async () => {
    // The title stays the link's, so the pick's own names become Aliases.
    const fields =
      type === "place" && picked
        ? FRONTMATTER.place?.(pickedPlaceForm(picked.hit, aliasesUnder(picked.place, title)))
        : undefined;
    await s.createDoc(type, title, fields);
    onClose();
  };
  return (
    <Shell
      title={`${t.create_page} · ${title}`}
      onClose={onClose}
      onCloseAutoFocus={(e) => {
        const land = afterClose.current;
        if (!land) return;
        e.preventDefault();
        land();
      }}
      // The lookup, its notice and its pick can make the dialog taller than a
      // short screen: it scrolls, its Create reachable.
      className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
    >
      <div data-testid="create-link" className="grid min-w-0 gap-4">
        <TypePicker value={type} onChange={setType} />
        {type === "place" && (
          // Not a <label>: the notice above the box has a button of its own.
          <div ref={lookupRef} className="grid min-w-0 gap-1.5">
            <span aria-hidden className="text-xs font-medium text-muted-foreground">{t.lookup_place}</span>
            <GazetteerPicker
              // The link's name, searched as the dialog offers the list; the Vault may have it.
              initial={title}
              name={title}
              autoFocus
              inlineList
              onOpen={openPlace}
              page={s.view.kind === "doc" ? s.view.id : undefined}
              onPick={(hit, place) => setPicked({ hit, place })}
            />
            {pickedRow && (
              <div data-testid="create-link-place" className="flex min-w-0 items-start gap-2 rounded-md border px-2 py-1.5 text-sm">
                <TypeDot type="place" className="mt-1.5" />
                <PlaceRowText row={pickedRow} />
                {/* A wrong pick is undone here; the focus goes back to the lookup. */}
                <IconButton
                  label={t.place_pick_remove(pickedRow.name)}
                  className={REMOVE_BUTTON}
                  data-testid="create-link-place-remove"
                  onClick={() => {
                    setPicked(null);
                    lookupRef.current?.querySelector<HTMLInputElement>("[data-testid=gazetteer] input")?.focus();
                  }}
                >
                  <X />
                </IconButton>
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t.cancel}
          </Button>
          <Button data-testid="create-link-create" onClick={create}>
            {t.create}
          </Button>
        </DialogFooter>
      </div>
    </Shell>
  );
}

/**
 * A write that touches several documents at once.
 *
 * The documents are named, not just counted: this is the one action in the app
 * that edits files the user is not looking at, so the extent of it is shown
 * before it runs rather than reported after (ADR 0011).
 */
function ConfirmBatch({
  title,
  body,
  items,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  title: string;
  body: string;
  items: string[];
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <AlertDialog open onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{body}</AlertDialogDescription>
        </AlertDialogHeader>
        <ul className="thin-scroll max-h-48 space-y-0.5 overflow-y-auto rounded-md border p-2 text-sm">
          {items.map((x, i) => (
            <li key={i} className="truncate">
              {x}
            </li>
          ))}
        </ul>
        <AlertDialogFooter>
          <AlertDialogCancel>{t.cancel}</AlertDialogCancel>
          <AlertDialogAction
            data-testid="confirm-batch"
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function ConfirmDelete({ id, onClose }: { id: string; onClose: () => void }) {
  const s = useStore();
  const t = useT();
  const doc = s.docsById.get(id);
  return (
    <AlertDialog open onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t.delete}</AlertDialogTitle>
          <AlertDialogDescription>
            {t.confirm_delete(doc?.title ?? "")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t.cancel}</AlertDialogCancel>
          <AlertDialogAction
            data-testid="confirm-delete"
            variant="destructive"
            onClick={async () => {
              await api.deleteDocument(id);
              await s.refresh();
              onClose();
              s.back();
            }}
          >
            {t.delete}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export async function pickFolder(): Promise<string | null> {
  const dir = await openDialog({ directory: true, multiple: false });
  return typeof dir === "string" ? dir : null;
}

/**
 * A text field in a dialog with its picker beside it: the text as typed is
 * the value, and the picker, given the same value and `onChange`, writes
 * into it.
 */
function PickerField({
  value,
  onChange,
  placeholder,
  testId,
  picker,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  testId: string;
  picker: ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-center gap-1">
      <Input
        className="min-w-0 flex-1"
        data-testid={testId}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
      {picker}
    </div>
  );
}

/**
 * A calendar date in a dialog (a Composition's or Source's `date`): the text
 * as typed, with the calendar date picker beside it.
 */
function CalendarDateField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const t = useT();
  return (
    <PickerField
      value={value}
      onChange={onChange}
      placeholder={t.calendar_placeholder}
      testId="new-doc-date"
      picker={
        <CalendarPicker
          text={value}
          onPick={onChange}
          testId="new-doc-date-picker"
        />
      }
    />
  );
}

