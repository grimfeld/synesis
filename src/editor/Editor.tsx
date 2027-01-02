import { useEffect, useRef } from "react";
import {
  Annotation,
  EditorState,
  Compartment,
  Prec,
  Transaction,
} from "@codemirror/state";
import {
  EditorView,
  keymap,
  drawSelection,
  placeholder as cmPlaceholder,
  tooltips,
} from "@codemirror/view";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import {
  markdown,
  markdownKeymap,
  markdownLanguage,
} from "@codemirror/lang-markdown";
import { searchKeymap } from "@codemirror/search";
import {
  closeBrackets,
  closeBracketsKeymap,
  closeCompletion,
  completionKeymap,
} from "@codemirror/autocomplete";
import { markdownHighlight } from "./highlight";
import {
  embedField,
  envFacet,
  interactions,
  linkDecorations,
  namesChanged,
  passageField,
  setPassages,
  type EditorEnv,
} from "./decorations";
import { livePreview } from "./livePreview";
import { pictureDisplay, pictureHost, pictureInput } from "./pictures";
import { docDrop, docDropHost } from "./docDrop";
import { useT } from "@/i18n";
import { lockFor, throughLock } from "./lock";
import { makeAutocomplete } from "./autocomplete";
import {
  EDITOR_COMMANDS,
  claimWhileFocused,
  releaseActiveEditor,
  setActiveEditor,
} from "./active";
import { toCodeMirrorKey } from "@/lib/keys";
import { api, type DetectedRange, type TagCount } from "@/lib/api";
import type { NameIndex } from "@/lib/names";
import type { LiveBody, LiveMember } from "@/lib/liveDocument";
import { textChanges } from "./textChange";

/** A change that came from another editor on the same live document. */
const fromLive = Annotation.define<true>();

interface Props {
  value: string;
  /** Changes whenever `value` was replaced wholesale, even to an equal text. */
  revision?: number;
  /** The text as typed here. Not called when the editor has joined `live`. */
  onChange: (text: string) => void;
  /**
   * The document's live text, shared with every other editor on it (another
   * Pane, issue #50). Typing goes to it instead of `onChange`, the other
   * editors' typing arrives from it, and `value` is then only read when
   * `revision` changes.
   */
  live?: LiveBody;
  onDetected?: (ranges: DetectedRange[]) => void;
  env: EditorEnv;
  names: NameIndex;
  tags: TagCount[];
  placeholder?: string;
  autofocus?: boolean;
  /** Raw markdown when true; Live Preview otherwise. */
  sourceMode?: boolean;
  /** Reading mode: the text cannot change, bar a checkbox (PLAN §23.5). */
  readOnly?: boolean;
  /** Locked, may a checkbox still be ticked? Not in the Delivery view (§23.7). */
  checkboxes?: boolean;
  /**
   * Whether this is the editor Commands act on. Not the Delivery view's: it
   * opens over the page's editor, and unregistering on close would leave the
   * page with no active editor.
   */
  register?: boolean;
  /**
   * An editor embedded in a capture box (spec #206): the one Commands act on
   * only while it has focus (or while focus is in the Command palette opened
   * from it), then the Writing page again. It never registers as the page's
   * editor, whatever `register` says. The other embedded-box options (submit
   * key, no navigation on click, growing height, accessible name) belong next
   * to it. Escape in a dialog is the dialog's: `closeBoxPopup`.
   */
  activeWhileFocused?: boolean;
  /**
   * A capture box's submit key (spec #206): Ctrl/⌘+Enter calls this instead
   * of inserting a blank line. Enter stays a new line, and picks the
   * completion while the autocomplete popup is open.
   */
  onSubmit?: () => void;
  /**
   * Escape inside the editor (a Board bubble closing, spec #207). The
   * autocomplete popup has Escape first: with it open, Escape only closes it.
   * Return false to leave the key to the editor's other bindings.
   */
  onEscape?: () => boolean | void;
  /**
   * The text box's accessible name (a capture box, spec #206), on the
   * editable content, which is what a screen reader announces as the
   * textbox. `ariaLabelledBy` names it after a visible label's id instead.
   * A Writing page sets neither.
   */
  ariaLabel?: string;
  ariaLabelledBy?: string;
  /**
   * False in a capture box, whose text is unsaved (spec #206): clicking a
   * link, Tag, Passage or Embed title places the cursor and opens nothing.
   * Hover cards still show.
   */
  navigate?: boolean;
  /**
   * A capture box's height in lines (spec #206): it starts `min` lines tall,
   * grows with its text to `max`, then scrolls inside. Also gives it a box's
   * slim padding and the full width of its container.
   */
  lines?: { min: number; max: number };
  /**
   * A Board bubble at rest (spec #207): rendered as when reading, every line
   * in Live Preview, and locked, checkboxes too; a press passes through to
   * the Board (the editor neither selects nor takes focus), so the bubble
   * still moves and selects. A click on a link, Tag or Passage still opens
   * it. Turned off, the same editor is editable in place.
   */
  still?: boolean;
  /**
   * A Board bubble's layout (spec #207): the editor fills its container's
   * height and scrolls inside, with no padding of its own. Read once at mount.
   */
  fill?: boolean;
  /**
   * The autocomplete popup and other tooltips go on `document.body` rather
   * than beside the editor: a Board bubble sits in a scaled SVG
   * `foreignObject`, where a popup beside it would be zoomed and clipped.
   * Read once at mount.
   */
  tooltipsOnBody?: boolean;
  /**
   * Prose size in CSS pixels, when not the editor's own: the Delivery view's
   * adjustable size (PLAN §23.11).
   */
  fontSize?: number;
  /** Short bottom padding and full width, for an editor embedded in a page (Hub "About"). */
  compact?: boolean;
  /**
   * Called once with a function that selects and scrolls to a range, so a
   * panel can put the cursor on what it is listing. Offsets are UTF-16 over
   * the editor's own text.
   */
  onReady?: (select: (from: number, to: number) => void) => void;
  /**
   * Called with the editor's view once it exists, and with null when it is
   * gone: what a page needs to scroll it (`scrollToHeading.ts`).
   */
  onView?: (view: EditorView | null) => void;
  /**
   * The title a Picture dropped here is named after (ADR 0019): the
   * document's, its Hub's for an About, its Source's for a Clipping.
   */
  pictureTitle?: string;
  /**
   * The Composition whose dragged material this editor accepts (spec #202):
   * its own id, in the editor of a Composition. Absent everywhere else, so a
   * drag from the Candidates panel lands only in the text it belongs to.
   */
  dropOwner?: string;
}

/**
 * A capture box's layout (spec #206): full width, slim padding, `min` lines
 * tall at first, growing to `max` lines and then scrolling inside. Lines are
 * in the prose line height, in the editor's own font size (`em` here).
 */
function boxLayout({ min, max }: { min: number; max: number }) {
  const lh = "var(--prose-line-height)";
  return Prec.high(
    EditorView.theme({
      ".cm-scroller": {
        overflow: "auto",
        padding: "8px 0",
        maxHeight: `calc(${max} * ${lh} * 1em + 16px)`,
      },
      // The whole empty box takes a click, not only its first line.
      ".cm-content": {
        minHeight: `calc(${min} * ${lh} * 1em)`,
        maxWidth: "none",
        padding: "0 12px",
      },
    }),
  );
}

/** A Board bubble's layout (spec #207): its node's height, scrolling inside. */
const fillLayout = Prec.high(
  EditorView.theme({
    "&": { height: "100%" },
    ".cm-scroller": { overflow: "auto", padding: "0" },
    ".cm-content": { maxWidth: "none", padding: "0", minHeight: "100%" },
  }),
);

/**
 * At rest, a press is the Board's: CodeMirror neither selects nor focuses.
 * Nor is it a text box to assistive technology (CodeMirror's own role): it
 * is the text it shows.
 */
const passPresses = [
  EditorView.domEventHandlers({ mousedown: () => true }),
  EditorView.contentAttributes.of({ role: "document" }),
];
/** The content's accessible name, when one is given; nothing otherwise. */
function nameAttrs(label?: string, labelledBy?: string) {
  if (!label && !labelledBy) return [];
  return EditorView.contentAttributes.of({
    ...(label ? { "aria-label": label } : {}),
    ...(labelledBy ? { "aria-labelledby": labelledBy } : {}),
  });
}

/**
 * Whether the autocomplete popup is on screen. Not `completionStatus`, which
 * says "pending" both with no popup yet and with one being refreshed; the
 * editor names its popup's listbox only while there is one.
 */
const popupOpen = (view: EditorView) => view.contentDOM.getAttribute("aria-haspopup") === "listbox";

/** Shortcuts from the Command registry, bound inside the editor so they win over CodeMirror's defaults. */
const editorKeymap = keymap.of(
  EDITOR_COMMANDS.filter((c) => c.shortcut).map((c) => ({
    key: toCodeMirrorKey(c.shortcut!),
    run: c.run,
  })),
);

export function Editor({
  value,
  revision,
  onChange,
  live,
  onDetected,
  env,
  names,
  tags,
  placeholder,
  autofocus,
  sourceMode = false,
  readOnly = false,
  checkboxes = true,
  register = true,
  activeWhileFocused = false,
  onSubmit,
  onEscape,
  ariaLabel,
  ariaLabelledBy,
  navigate = true,
  lines,
  still = false,
  fill = false,
  tooltipsOnBody = false,
  fontSize,
  compact = false,
  onReady,
  onView,
  pictureTitle = "",
  dropOwner,
}: Props) {
  const t = useT();
  const onViewRef = useRef(onView);
  onViewRef.current = onView;
  const pictureTitleRef = useRef(pictureTitle);
  pictureTitleRef.current = pictureTitle;
  const dropOwnerRef = useRef(dropOwner);
  dropOwnerRef.current = dropOwner;
  const tRef = useRef(t);
  tRef.current = t;
  const onSubmitRef = useRef(onSubmit);
  onSubmitRef.current = onSubmit;
  const onEscapeRef = useRef(onEscape);
  onEscapeRef.current = onEscape;
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const host = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const member = useRef<LiveMember | null>(null);
  const lastValue = useRef(value);
  /** The texts this editor has handed to `onChange` since it was last synced from outside, newest last. */
  const emitted = useRef<string[]>([]);
  const syncedRevision = useRef(revision);
  const envRef = useRef(env);
  envRef.current = env;
  const namesRef = useRef(names);
  const tagsRef = useRef(tags);
  const detectTimer = useRef<number | undefined>(undefined);
  const envCompartment = useRef(new Compartment());
  const modeCompartment = useRef(new Compartment());
  const lockCompartment = useRef(new Compartment());
  const stillCompartment = useRef(new Compartment());
  const labelCompartment = useRef(new Compartment());

  useEffect(() => {
    if (!host.current) return;
    const runDetect = (text: string) => {
      window.clearTimeout(detectTimer.current);
      detectTimer.current = window.setTimeout(async () => {
        try {
          const ranges = await api.detectPassages(text);
          const v = viewRef.current;
          if (!v || v.state.doc.toString() !== text) return;
          v.dispatch({ effects: setPassages.of(ranges) });
          onDetected?.(ranges);
        } catch (e) {
          console.error(e);
        }
      }, 180);
    };
    const proxyEnv: EditorEnv = {
      get names() {
        return namesRef.current;
      },
      // A capture box opens nothing: leaving would lose its unsaved text.
      onOpenLink: (t, o) => {
        if (navigateRef.current) envRef.current.onOpenLink(t, o);
      },
      onOpenPassage: (p, a) => {
        if (navigateRef.current) envRef.current.onOpenPassage(p, a);
      },
      tabs: () => navigateRef.current && (envRef.current.tabs?.() ?? false),
      onPassageHover: (i) => envRef.current.onPassageHover(i),
      onLinkHover: (i) => envRef.current.onLinkHover(i),
      embedText: (t) => envRef.current.embedText(t),
    };
    const state = EditorState.create({
      doc: value,
      extensions: [
        envCompartment.current.of(envFacet.of(proxyEnv)),
        modeCompartment.current.of(sourceMode ? [] : [livePreview, pictureDisplay]),
        pictureHost.of({
          title: () => pictureTitleRef.current,
          text: () => ({
            missing: tRef.current.picture_missing,
            refused: tRef.current.picture_refused,
            failed: tRef.current.picture_failed,
          }),
        }),
        pictureInput,
        docDropHost.of({ owner: () => dropOwnerRef.current }),
        docDrop,
        lockCompartment.current.of(lockFor(readOnly, still, checkboxes)),
        stillCompartment.current.of(still ? passPresses : []),
        tooltipsOnBody ? tooltips({ parent: document.body }) : [],
        history(),
        drawSelection(),
        EditorView.lineWrapping,
        lines ? boxLayout(lines) : [],
        fill ? fillLayout : [],
        labelCompartment.current.of(nameAttrs(ariaLabel, ariaLabelledBy)),
        // Layout that must outrank CodeMirror's base theme: prose font, centred column, outer scrolling.
        EditorView.theme({
          // Through variables, so a caller can size the prose from the host
          // without a second theme racing this one (the Delivery view, §23.11);
          // otherwise the Skin's size, which the Text scale reaches (§24.4).
          "&": { fontSize: "var(--editor-size, calc(0.96875rem * var(--prose-scale)))" },
          ".cm-scroller": {
            fontFamily: "var(--font-prose-stack)",
            lineHeight: "var(--prose-line-height)",
            overflow: "visible",
            padding: compact ? "14px 0 18px" : "12px 0 40vh",
          },
          ".cm-content": {
            flex: "0 0 auto",
            width: "100%",
            maxWidth: compact ? "none" : "var(--editor-measure, var(--prose-width))",
            margin: "0 auto",
            padding: compact ? "0 20px" : "0 32px",
            caretColor: "var(--foreground)",
          },
          // drawSelection() paints the caret itself; the base theme makes it black.
          ".cm-cursor, .cm-dropCursor": {
            borderLeft: "2px solid var(--foreground)",
          },
          "&.cm-focused > .cm-scroller > .cm-cursorLayer .cm-cursor": {
            borderLeftColor: "var(--foreground)",
          },
        }),
        markdown({ base: markdownLanguage, addKeymap: false }),
        markdownHighlight,
        closeBrackets(),
        linkDecorations,
        passageField,
        embedField,
        interactions,
        // Before the autocomplete, whose Escape also takes the key while it is
        // only looking for completions, with no popup to close: right after
        // typing, Escape would do nothing. An open popup still has it first.
        Prec.highest(
          keymap.of([
            {
              key: "Escape",
              run: (view) => {
                const escape = onEscapeRef.current;
                if (!escape || popupOpen(view)) return false;
                closeCompletion(view);
                return escape() !== false;
              },
            },
          ]),
        ),
        makeAutocomplete(
          () => namesRef.current,
          () => tagsRef.current,
        ),
        cmPlaceholder(placeholder ?? ""),
        // A capture box's own key. The autocomplete popup's keymap is higher
        // still, so Enter reaches it first while it is open.
        Prec.high(
          keymap.of([
            {
              key: "Mod-Enter",
              run: () => {
                const submit = onSubmitRef.current;
                if (!submit) return false;
                submit();
                return true;
              },
            },
          ]),
        ),
        editorKeymap,
        keymap.of([
          ...closeBracketsKeymap,
          ...completionKeymap,
          ...defaultKeymap,
          ...historyKeymap,
          ...searchKeymap,
          ...markdownKeymap,
          indentWithTab,
        ]),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) {
            const text = u.state.doc.toString();
            lastValue.current = text;
            runDetect(text);
            // Another editor's typing is already in the live document.
            if (u.transactions.some((tr) => tr.annotation(fromLive))) return;
            if (member.current) {
              member.current.write(text);
              return;
            }
            emitted.current.push(text);
            if (emitted.current.length > 64) emitted.current.shift();
            onChange(text);
          }
        }),
      ],
    });
    const view = new EditorView({ state, parent: host.current });
    viewRef.current = view;
    if (register && !activeWhileFocused) setActiveEditor(view);
    const unclaim = activeWhileFocused ? claimWhileFocused(view) : undefined;
    runDetect(view.state.doc.toString());
    if (autofocus) view.focus();
    onViewRef.current?.(view);
    return () => {
      onViewRef.current?.(null);
      window.clearTimeout(detectTimer.current);
      unclaim?.();
      releaseActiveEditor(view);
      view.destroy();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Join the live document: what the other editors type is applied here as
  // the smallest changes, one per region that differs, out of this editor's
  // undo history, so the caret and Undo here stay where they were, even
  // between two places a merged edit changed. Through the lock: a Pane in Reading mode
  // still shows what is typed elsewhere.
  useEffect(() => {
    if (!live) return;
    const m = live.join((body) => {
      const v = viewRef.current;
      if (!v) return;
      const changes = textChanges(v.state.doc.toString(), body);
      if (!changes.length) return;
      v.dispatch({
        changes,
        annotations: [
          fromLive.of(true),
          throughLock.of("external"),
          Transaction.addToHistory.of(false),
        ],
      });
    });
    member.current = m;
    return () => {
      m.leave();
      member.current = null;
    };
  }, [live]);

  // With two Panes, Commands act on the editor in the last-used one: the
  // flag moves as the user moves between them (spec #35).
  useEffect(() => {
    const v = viewRef.current;
    if (activeWhileFocused || !v) return;
    if (register) setActiveEditor(v);
    else releaseActiveEditor(v);
  }, [register, activeWhileFocused]);

  // Live Preview <-> Source mode.
  useEffect(() => {
    viewRef.current?.dispatch({
      effects: modeCompartment.current.reconfigure(
        sourceMode ? [] : [livePreview, pictureDisplay],
      ),
    });
  }, [sourceMode]);

  // The accessible name follows the app language.
  useEffect(() => {
    viewRef.current?.dispatch({
      effects: labelCompartment.current.reconfigure(nameAttrs(ariaLabel, ariaLabelledBy)),
    });
  }, [ariaLabel, ariaLabelledBy]);

  // Reading mode on and off; a Board bubble opened for editing and closed.
  useEffect(() => {
    viewRef.current?.dispatch({
      effects: [
        lockCompartment.current.reconfigure(lockFor(readOnly, still, checkboxes)),
        stillCompartment.current.reconfigure(still ? passPresses : []),
      ],
    });
  }, [readOnly, checkboxes, still]);

  // External value changes (reload from disk, a restored Version). Through the
  // lock: the text changing under a reader is not the reader editing it.
  useEffect(() => {
    const v = viewRef.current;
    if (!v) return;
    const replaced = revision !== syncedRevision.current;
    syncedRevision.current = revision;
    // CodeMirror keeps its text with "\n" line breaks, so a file saved with
    // CRLF never compares equal to it. Writing it back would mark the page as
    // edited and rewrite the file just for being opened.
    if (v.state.doc.toString() === value.replace(/\r\n?/g, "\n")) return;
    // Joined to the live document, typing (here or elsewhere) arrives
    // through it, never late through a render; only a wholesale replacement
    // comes this way.
    if (live && !replaced) return;
    // Typing fast, the page can render a keystroke behind: `value` is then a
    // text this editor produced itself, and writing it back would undo what
    // was typed since (a "##" left as "#"). Only a wholesale replacement, or a
    // text the editor never produced, is news.
    if (!replaced && emitted.current.includes(value)) return;
    emitted.current = [];
    lastValue.current = value;
    v.dispatch({
      changes: { from: 0, to: v.state.doc.length, insert: value },
      annotations: throughLock.of("external"),
    });
  }, [value, revision]);

  useEffect(() => {
    namesRef.current = names;
    tagsRef.current = tags;
    // Names arrive while the user types, and an update drops what the browser
    // has put in the page but CodeMirror has not read yet. It reads it all before
    // it measures, even a composed change on iOS, which it otherwise leaves for a
    // frame. No update is allowed while it measures: hence the microtask.
    viewRef.current?.requestMeasure({
      key: namesChanged,
      read: () => queueMicrotask(() => viewRef.current?.dispatch({ effects: namesChanged.of(null) })),
    });
  }, [names, tags]);

  useEffect(() => {
    onReady?.((from, to) => {
      const v = viewRef.current;
      if (!v) return;
      const max = v.state.doc.length;
      if (from > max || to > max) return;
      v.dispatch({ selection: { anchor: from, head: to }, scrollIntoView: true });
      v.focus();
    });
  }, [onReady]);

  // A set size also widens the column, in ems, so large type keeps a
  // readable line rather than a few words.
  const style = fontSize
    ? ({
        "--editor-size": `${fontSize}px`,
        "--editor-measure": "36em",
      } as React.CSSProperties)
    : undefined;
  return <div ref={host} style={style} className={fill ? "h-full" : undefined} />;
}
