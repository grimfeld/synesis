// An Artifact's page (spec #667): its kind under the title, and its facts,
// each empty one offering Add. Made at and Found at are links to Places, with
// the Place picker (`TieSection`); Holds shows its Passages as links to their
// pages and keeps any other text as typed, marked not read (ADR 0038). Every
// value is written as the user typed it: nothing here rewrites their text.
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type Ref,
} from "react";
import { ExternalLink, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { api, fmString, type DocumentPayload } from "@/lib/api";
import { ARTIFACT_KINDS, artifactKind } from "@/lib/artifactKinds";
import { openExternal } from "@/lib/links";
import { setField } from "@/lib/frontmatter";
import { ARTIFACT_TIES } from "@/lib/tieList";
import { useQuery } from "@/lib/useQuery";
import { useStore } from "@/lib/store";
import { propertyLabel, useT } from "@/i18n";
import { DatePicker } from "@/components/DatePicker";
import { DatePreview } from "@/components/DatePreview";
import { PanelTitle } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { PlacePicker, TieSection } from "@/components/TieSection";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/**
 * The Properties an Artifact's page edits with controls of its own, so the
 * Properties section does not offer them again. Made at and Found at are left
 * out by `tiesLeftOut` while they can be read back; `cover` is its picture
 * (`ArtifactPicture`).
 */
export const ARTIFACT_OWNED = ["kind", "made", "found", "kept_at", "holds", "url", "cover"];

/** The Select's value for "no kind": never a word a file holds. */
const NONE = "\u0000none";

interface Props {
  doc: DocumentPayload;
  /** The page's live front matter: what is written to. */
  fm: string;
  onFmChange: (fm: string) => void;
}

/**
 * The kind, as a picker of the five and none. A word that is not one of them
 * is kept and shown as typed, until another is picked.
 *
 * Test ids: `hub-artifact-kind` the picker, `artifact-kind-<kind>` each
 * choice, `artifact-kind-none` none.
 */
export function ArtifactKindLine({ doc, fm, onFmChange }: Props) {
  const t = useT();
  const raw = fmString(doc.frontmatter.kind).trim();
  const known = artifactKind(raw);
  const value = !raw ? NONE : (known ?? raw);
  return (
    <div className="mt-2 flex min-w-0 items-center gap-2" data-testid="hub-artifact-kind-line">
      <span className="w-14 shrink-0 text-xs text-muted-foreground">{t.kind}</span>
      <Select value={value} onValueChange={(k) => onFmChange(setField(fm, "kind", k === NONE ? "" : k))}>
        <SelectTrigger
          size="sm"
          data-testid="hub-artifact-kind"
          aria-label={t.kind}
          className="h-auto min-h-7 max-w-full min-w-0 text-xs whitespace-normal"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE} data-testid="artifact-kind-none">
            {t.artifact.kind_none}
          </SelectItem>
          {ARTIFACT_KINDS.map((k) => (
            <SelectItem key={k} value={k} data-testid={`artifact-kind-${k}`}>
              {t.artifact.kinds[k]}
            </SelectItem>
          ))}
          {raw && known === null && (
            <SelectItem value={raw} data-testid="artifact-kind-other">
              {raw}
            </SelectItem>
          )}
        </SelectContent>
      </Select>
    </div>
  );
}

/**
 * Made, Made at, Found, Found at, Kept at, Holds and the web address, in that
 * order: each pair says when, then where. One column at phone width.
 *
 * Test ids: `hub-artifact-facts` the section; per fact `hub-artifact-<name>`
 * (its Property's name), and in it `-add`, `-value`, `-edit`, `-input`;
 * `-row` / `-remove` for a Place (`TieSection`); `hub-artifact-url-open`;
 * `hub-artifact-holds-item` (`data-read`), `-passage`, `-unread`, `-done`.
 */
export function ArtifactFacts({ doc, fm, onFmChange }: Props) {
  const t = useT();
  const write = (name: string) => (value: string) => onFmChange(setField(fm, name, value));
  const url = fmString(doc.frontmatter.url).trim();
  const place = (key: keyof typeof ARTIFACT_TIES) => (
    <TieSection
      doc={doc}
      fm={fm}
      tie={ARTIFACT_TIES[key]}
      testId={`hub-artifact-${key}`}
      words={{ add: t.ties_edit.add_place, change: t.ties_edit.change_place, wrongType: t.ties_edit.not_a_place }}
      picker={(p) => <PlacePicker {...p} />}
    />
  );
  return (
    <section data-testid="hub-artifact-facts" className="grid min-w-0 gap-6 sm:grid-cols-2">
      <TextFact
        key={`${doc.summary.id}-made`}
        name="made"
        label={propertyLabel("made", t)}
        value={fmString(doc.frontmatter.made)}
        placeholder={t.date_placeholder}
        date
        onCommit={write("made")}
      />
      {place("made_at")}
      <TextFact
        key={`${doc.summary.id}-found`}
        name="found"
        label={propertyLabel("found", t)}
        value={fmString(doc.frontmatter.found)}
        placeholder={t.artifact.found_placeholder}
        onCommit={write("found")}
      />
      {place("found_at")}
      <TextFact
        key={`${doc.summary.id}-kept_at`}
        name="kept_at"
        label={propertyLabel("kept_at", t)}
        value={fmString(doc.frontmatter.kept_at)}
        placeholder={t.artifact.kept_at_placeholder}
        onCommit={write("kept_at")}
      />
      <TextFact
        key={`${doc.summary.id}-url`}
        name="url"
        label={t.artifact.url}
        value={fmString(doc.frontmatter.url)}
        placeholder={t.artifact.url_placeholder}
        breakAll
        onCommit={write("url")}
        extra={
          url && (
            <IconButton
              label={t.artifact.open_url}
              size="icon-xs"
              data-testid="hub-artifact-url-open"
              onClick={() => {
                // Only a web page opens: anything else would do nothing, so it
                // says why, and the address stays as typed.
                if (/^https?:\/\//i.test(url)) openExternal(url);
                else toast.error(t.artifact.url_not_web, { testId: "hub-artifact-url-refused" });
              }}
            >
              <ExternalLink />
            </IconButton>
          )
        }
      />
      <HoldsFact key={`${doc.summary.id}-holds`} doc={doc} fm={fm} onFmChange={onFmChange} />
    </section>
  );
}

/** Which of a fact's buttons takes the focus once its field closes. */
type FocusNext = "edit" | "add" | null;

/**
 * The focus, moved on purpose when a fact's field closes: to its Edit button
 * when it holds a value, else to its Add. Tried after each render, since the
 * button only exists once the page shows what was written.
 */
function useFocusAfter() {
  const next = useRef<FocusNext>(null);
  const edit = useRef<HTMLButtonElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const el = next.current === "edit" ? edit.current : next.current === "add" ? add.current : null;
    if (el) {
      el.focus();
      next.current = null;
    }
  });
  return { next, edit, add };
}

/**
 * A fact's field, written and closed once the focus has left its whole
 * editor: the field, the buttons beside it and, while it is open, the Date
 * picker, whose Popover or Sheet stands elsewhere in the page but whose focus
 * events reach the editor through React. Asked a moment after the focus
 * leaves, once it has landed; landing on the page itself (WebKit, clicking
 * something that is not a field) is leaving too.
 *
 * `editor` goes on the editor's box, `onBlur` on the same box; the picker
 * reports through `pickerOpenChange` and `pickerCloseAutoFocus`, and `reset`
 * is called on opening.
 */
function useLeave(leave: () => void, field: { current: HTMLElement | null }) {
  const editor = useRef<HTMLDivElement>(null);
  const pickerOpen = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef(leave);
  useLayoutEffect(() => {
    latest.current = leave;
  });
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const inEditor = () => {
    const active = document.activeElement;
    return !!active && active !== document.body && !!editor.current?.contains(active);
  };
  return {
    editor,
    reset: () => {
      window.clearTimeout(timer.current);
      pickerOpen.current = false;
    },
    onBlur: () => {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        // While the picker is open the field is still being edited.
        if (pickerOpen.current || inEditor()) return;
        latest.current();
      });
    },
    // Still open while closing: the phone Sheet's focus trap holds the focus
    // until it has gone, and would pull back a focus moved any sooner.
    pickerOpenChange: (open: boolean) => {
      if (open) pickerOpen.current = true;
    },
    // The closed picker has let go of the focus. Dropped on the page (Escape,
    // the Sheet's X, a tap beside it): back to the field, so the editor still
    // holds it. Moved to another control by a click: that is leaving.
    pickerCloseAutoFocus: (e: Event) => {
      e.preventDefault();
      pickerOpen.current = false;
      const active = document.activeElement;
      if (!active || active === document.body) field.current?.focus();
      else if (!inEditor()) latest.current();
    },
  };
}

/**
 * Keeps the focus where it is while a button is pressed: WebKit does not focus
 * a clicked button, so the focus would leave the editor for the page before
 * the click. Only for a press on the element itself, not on a picker it opened
 * (portalled, but its events pass through here).
 */
function keepFocus(e: MouseEvent) {
  if (e.currentTarget.contains(e.target as Node)) e.preventDefault();
}

/** What an empty fact offers: Add, opening its field. */
function AddButton({
  name,
  label,
  button,
  onClick,
}: {
  name: string;
  label: string;
  button: Ref<HTMLButtonElement>;
  onClick: () => void;
}) {
  const t = useT();
  return (
    <Button
      ref={button}
      type="button"
      variant="outline"
      size="sm"
      data-testid={`hub-artifact-${name}-add`}
      aria-label={t.artifact.add_fact(label)}
      className="h-auto min-h-7 max-w-full text-left whitespace-normal"
      onClick={onClick}
    >
      <Plus />
      {t.artifact.add}
    </Button>
  );
}

/**
 * One fact written as one line of text: shown as written with its Edit
 * button, or Add when empty; the field writes on Enter or when left, and
 * Escape closes it without writing what was typed. A Date shows the picker
 * and the line reading it; each pick is written at once, so Escape after a
 * pick keeps it, as the Dates section's field does.
 */
function TextFact({
  name,
  label,
  value,
  placeholder,
  date,
  breakAll,
  extra,
  onCommit,
}: {
  name: string;
  label: string;
  value: string;
  placeholder?: string;
  date?: boolean;
  /** A web address has no spaces to wrap at. */
  breakAll?: boolean;
  extra?: ReactNode;
  onCommit: (value: string) => void;
}) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [typed, setTyped] = useState(value);
  const field = useRef<HTMLInputElement>(null);
  const closing = useRef(false);
  const focus = useFocusAfter();
  const close = (text: string | null, moveFocus: boolean) => {
    if (closing.current) return;
    closing.current = true;
    const next = text === null ? value : text.trim();
    if (text !== null && next !== value.trim()) onCommit(next);
    if (moveFocus) focus.next.current = next ? "edit" : "add";
    setEditing(false);
  };
  const leaving = useLeave(() => close(typed, false), field);
  const open = () => {
    setTyped(value);
    closing.current = false;
    leaving.reset();
    setEditing(true);
  };
  const shown = value.trim();
  return (
    <div data-testid={`hub-artifact-${name}`} className="min-w-0">
      <PanelTitle className="mb-3">{label}</PanelTitle>
      {editing ? (
        <div ref={leaving.editor} className="min-w-0 space-y-1" onBlur={leaving.onBlur}>
          <div className="flex min-w-0 items-center gap-2">
            <Input
              ref={field}
              autoFocus
              data-testid={`hub-artifact-${name}-input`}
              className="h-8 min-w-0 flex-1 text-sm"
              aria-label={label}
              placeholder={placeholder}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  close(e.currentTarget.value, true);
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  close(null, true);
                }
              }}
            />
            {date && (
              <span className="contents" onMouseDown={keepFocus}>
                <DatePicker
                  text={typed}
                  testId={`date-picker-${name}`}
                  onOpenChange={leaving.pickerOpenChange}
                  onCloseAutoFocus={leaving.pickerCloseAutoFocus}
                  // Each pick is written at once, the field staying open for
                  // the next, as the Dates section's field does.
                  onPick={(text) => {
                    setTyped(text);
                    const next = text.trim();
                    if (next !== value.trim()) onCommit(next);
                  }}
                />
              </span>
            )}
          </div>
          {date && <DatePreview text={typed} testId={`date-preview-${name}`} />}
        </div>
      ) : shown ? (
        <div className="flex min-w-0 items-start gap-1.5">
          <span
            data-testid={`hub-artifact-${name}-value`}
            className={breakAll ? "min-w-0 text-sm break-all" : "min-w-0 text-sm break-words"}
          >
            {value}
          </span>
          <IconButton
            ref={focus.edit}
            label={t.artifact.edit_fact(label)}
            size="icon-xs"
            data-testid={`hub-artifact-${name}-edit`}
            className="shrink-0"
            onClick={open}
          >
            <Pencil />
          </IconButton>
          {extra}
        </div>
      ) : (
        <AddButton name={name} label={label} button={focus.add} onClick={open} />
      )}
    </div>
  );
}

/** Holds' items as written: a list, or one plain value as a list of one. */
function heldItems(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(fmString).filter((x) => x.trim());
  const one = fmString(v);
  return one.trim() ? [one] : [];
}

/**
 * Holds (ADR 0038): each thing held, its Passages as links to their pages, or
 * as typed and marked not read when it is not all Passages. Edited one thing
 * per line; Done or leaving the box writes it, Escape closes it unwritten.
 */
function HoldsFact({ doc, fm, onFmChange }: Props) {
  const t = useT();
  const s = useStore();
  const label = propertyLabel("holds", t);
  const items = heldItems(doc.frontmatter.holds);
  const { data } = useQuery({
    key: [fm],
    // Nothing but the front matter it is given: no other document matters.
    deps: { none: true },
    fetch: () => api.artifactFacts(fm),
    enabled: items.length > 0,
  });
  const held = data?.holds ?? [];
  const [editing, setEditing] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const closing = useRef(false);
  const focus = useFocusAfter();
  const hint = useId();
  const close = (text: string | null, moveFocus: boolean) => {
    if (closing.current) return;
    closing.current = true;
    const next = text === null ? items : text.split("\n").map((x) => x.trim()).filter(Boolean);
    if (text !== null && next.join("\n") !== items.join("\n"))
      onFmChange(setField(fm, "holds", next, { block: true }));
    if (moveFocus) focus.next.current = next.length ? "edit" : "add";
    setEditing(false);
  };
  const leaving = useLeave(() => close(box.current?.value ?? null, false), box);
  const open = () => {
    closing.current = false;
    leaving.reset();
    setEditing(true);
  };
  return (
    <div data-testid="hub-artifact-holds" className="min-w-0 sm:col-span-2">
      <PanelTitle className="mb-3">{label}</PanelTitle>
      {editing ? (
        <div ref={leaving.editor} className="grid min-w-0 gap-2" onBlur={leaving.onBlur}>
          <Textarea
            ref={box}
            autoFocus
            data-testid="hub-artifact-holds-input"
            className="min-w-0 text-sm"
            rows={Math.max(3, items.length + 1)}
            aria-label={label}
            aria-describedby={hint}
            defaultValue={items.join("\n")}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                close(null, true);
              }
            }}
          />
          <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
            <p id={hint} className="min-w-0 flex-1 text-xs break-words text-muted-foreground">
              {t.artifact.holds_hint}
            </p>
            <Button
              type="button"
              size="sm"
              data-testid="hub-artifact-holds-done"
              className="h-auto min-h-7 max-w-full whitespace-normal"
              onMouseDown={keepFocus}
              onClick={() => close(box.current?.value ?? "", true)}
            >
              {t.artifact.done}
            </Button>
          </div>
        </div>
      ) : items.length > 0 ? (
        <div className="flex min-w-0 items-start gap-1.5">
          <ul className="flex min-w-0 flex-1 flex-wrap items-start gap-1.5">
            {held.map((h, i) => (
              <li
                key={`${i}-${h.text}`}
                data-testid="hub-artifact-holds-item"
                data-read={h.read}
                className={
                  h.read
                    ? "inline-flex max-w-full min-w-0 flex-wrap items-center gap-x-1.5 rounded-full border bg-background px-2.5 py-0.5 text-sm"
                    : "inline-flex max-w-full min-w-0 flex-col rounded-2xl border border-dashed px-2.5 py-0.5 text-sm"
                }
              >
                {h.read ? (
                  h.passages.map((p, j) => (
                    <button
                      key={j}
                      type="button"
                      data-testid="hub-artifact-holds-passage"
                      className="min-w-0 text-left break-words text-link underline-offset-4 hover:underline"
                      onClick={() => void s.openPassage(p)}
                    >
                      {p.display}
                    </button>
                  ))
                ) : (
                  <>
                    <span className="min-w-0 break-words">{h.text}</span>
                    <span data-testid="hub-artifact-holds-unread" className="min-w-0 text-xs break-words text-muted-foreground">
                      {t.artifact.holds_unread}
                    </span>
                  </>
                )}
              </li>
            ))}
          </ul>
          <IconButton
            ref={focus.edit}
            label={t.artifact.edit_fact(label)}
            size="icon-xs"
            data-testid="hub-artifact-holds-edit"
            className="shrink-0"
            onClick={open}
          >
            <Pencil />
          </IconButton>
        </div>
      ) : (
        <AddButton name="holds" label={label} button={focus.add} onClick={open} />
      )}
    </div>
  );
}
