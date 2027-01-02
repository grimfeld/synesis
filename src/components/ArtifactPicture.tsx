// An Artifact's main picture (spec #668): the `cover` Property a Source's
// Cover uses, called Picture on this page, shown large across the top of it.
// Added from the device or a web address, the way a Source's Cover is; a web
// picture can be saved into the Vault. Without one the page starts at its
// title and only Add is offered, under it: no empty frame, nothing drawn.
import { useEffect, useId, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import { Download, ImageOff, ImagePlus, Pencil, X } from "lucide-react";
import { toast } from "sonner";
import { api, fmString, type DocumentPayload } from "@/lib/api";
import { editFrontmatter } from "@/lib/editFrontmatter";
import { readField, removeField, setField } from "@/lib/frontmatter";
import { live } from "@/lib/live";
import { useStore } from "@/lib/store";
import { coverKind, PICTURE_EXTENSIONS } from "@/lib/library";
import { useQuery } from "@/lib/useQuery";
import { propertyLabel, useT } from "@/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PictureFullScreen } from "@/components/PictureFullScreen";

/** The picture's buttons: their labels wrap rather than widen the row. */
const SMALL = "h-auto min-h-8 max-w-full text-left whitespace-normal";

/**
 * Where the focus goes once the picture's editor closes, it is removed or
 * saved: to the picture's Change button, or to Add. The two stand in
 * different places of the header, so the header holds this between them.
 */
export type PictureFocus = "picture" | "add" | null;

interface Props {
  doc: DocumentPayload;
  /** The page's live front matter: what is written to. */
  fm: string;
  onFmChange: (fm: string) => void;
  focus: PictureFocus;
  setFocus: Dispatch<SetStateAction<PictureFocus>>;
}

/** The picture as the live front matter holds it, so a write shows at once. */
function coverOf(doc: DocumentPayload, fm: string): string {
  const live = readField(fm, "cover");
  return (typeof live === "string" ? live : live === null ? "" : fmString(doc.frontmatter.cover)).trim();
}

/**
 * Write `cover` once a picture is saved, which takes a while (a download, a
 * copy from the device): on the page's front matter as it is then, never the
 * one read when the button was pressed, so what the page wrote meanwhile is
 * kept. `apply` gets that front matter and answers what to write.
 */
function useLateCoverWrite(doc: DocumentPayload) {
  const { announceChanged } = useStore();
  return (apply: (latest: string) => string) =>
    editFrontmatter({ engine: api, live, announce: announceChanged }, doc.summary.id, apply);
}

/** Focus `el` when the header asks for `want`, once it exists. */
function useFocusWhen(want: PictureFocus, focus: PictureFocus, setFocus: Props["setFocus"]) {
  const el = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (focus === want && el.current) {
      el.current.focus();
      setFocus(null);
    }
  });
  return el;
}

/**
 * The picture, large and full width at the top of the page, with Change,
 * Save a copy (a web picture) and Remove under it; nothing at all without
 * one. A stored picture the Vault does not hold, or a web picture the engine
 * cannot fetch (gone, refused, offline), says which in its place.
 *
 * A click, a tap, Enter or Space on the picture shows it full screen
 * (ticket #676); closing that returns the focus to the picture.
 *
 * Test ids: `hub-artifact-picture` the whole, `-open` (the picture's button),
 * `-image`, `-fullscreen`, `-fullscreen-image`, `-fullscreen-close`,
 * `-missing`, `-change`, `-save-copy`, `-remove`, and the editor's
 * (`PictureEditor`).
 */
export function ArtifactPicture({ doc, fm, onFmChange, focus, setFocus }: Props) {
  const t = useT();
  const cover = coverOf(doc, fm);
  const resolved = coverKind(cover);
  // Both read through the engine, as data URLs: the app's policy loads no
  // picture from the web itself (`img-src 'self' data:`). Quiet: a picture
  // the Vault does not hold, or one offline, is said in place, not as a fault.
  const read = useQuery<string>({
    key: [cover],
    deps: { none: true },
    enabled: resolved.kind !== "generated",
    quiet: true,
    fetch: () =>
      resolved.kind === "remote"
        ? api.loadWebPicture(resolved.url)
        : api.readAttachment(resolved.kind === "attachment" ? resolved.path : ""),
  });
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [cover]);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const change = useFocusWhen("picture", focus, setFocus);
  const opener = useRef<HTMLButtonElement>(null);
  const [full, setFull] = useState(false);
  const lateWrite = useLateCoverWrite(doc);
  if (!cover) return null;

  const src = read.data;
  const missing = failed || read.status === "error";
  const saveCopy = async () => {
    if (resolved.kind !== "remote") return;
    const url = resolved.url;
    setBusy(true);
    try {
      const rel = await api.saveRemoteCover(doc.summary.title, url, "artifact");
      // Only over the address saved: a picture removed or changed meanwhile stays so.
      await lateWrite((latest) => (coverOf(doc, latest) === url ? setField(latest, "cover", rel) : latest));
    } catch (e) {
      toast.error(t.artifact.picture.not_saved(String(e)), { id: "artifact-picture-not-saved" });
    } finally {
      setBusy(false);
      setFocus("picture");
    }
  };
  return (
    <div data-testid="hub-artifact-picture" className="-mx-6 -mt-6 min-w-0 md:col-span-2">
      <div className="overflow-hidden rounded-t-2xl bg-muted">
        {missing ? (
          <p
            data-testid="hub-artifact-picture-missing"
            role="status"
            className="flex min-w-0 items-start gap-2 p-6 text-sm text-muted-foreground [overflow-wrap:anywhere]"
          >
            <ImageOff className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span className="min-w-0">
              {resolved.kind === "remote" ? t.artifact.picture.unreachable(resolved.url) : t.artifact.picture.missing(cover)}
            </span>
          </p>
        ) : src ? (
          <>
            <button
              ref={opener}
              type="button"
              data-testid="hub-artifact-picture-open"
              aria-label={t.artifact.picture.open_fullscreen}
              // The ring is drawn on an overlay above the picture, which
              // would hide one on the button itself.
              className="relative block w-full cursor-zoom-in outline-none after:pointer-events-none after:absolute after:inset-0 focus-visible:after:inset-ring-3 focus-visible:after:inset-ring-ring"
              onClick={() => setFull(true)}
            >
              <img
                data-testid="hub-artifact-picture-image"
                src={src}
                alt={doc.summary.title}
                className="mx-auto block max-h-[70vh] w-full object-contain"
                onError={() => setFailed(true)}
              />
            </button>
            <PictureFullScreen
              src={src}
              alt={doc.summary.title}
              open={full}
              onOpenChange={setFull}
              returnFocus={opener}
              testId="hub-artifact-picture-fullscreen"
            />
          </>
        ) : (
          // Reading the picture: its place is kept, so the page does not
          // jump when it arrives.
          <div className="aspect-[3/2] max-h-[70vh] w-full" />
        )}
      </div>
      <div className="px-6 pt-3">
        {editing ? (
          <PictureEditor
            doc={doc}
            fm={fm}
            onFmChange={onFmChange}
            initial={resolved.kind === "remote" ? resolved.url : ""}
            onClose={() => {
              setEditing(false);
              setFocus("picture");
              // A picture that failed is tried again, at the same address too.
              if (missing) {
                setFailed(false);
                read.refetch();
              }
            }}
          />
        ) : (
          <div className="flex min-w-0 flex-wrap justify-end gap-2">
            <Button
              ref={change}
              type="button"
              size="sm"
              variant="outline"
              data-testid="hub-artifact-picture-change"
              className={SMALL}
              onClick={() => setEditing(true)}
            >
              <Pencil />
              {t.artifact.picture.change}
            </Button>
            {resolved.kind === "remote" && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid="hub-artifact-picture-save-copy"
                className={SMALL}
                disabled={busy}
                onClick={saveCopy}
              >
                <Download />
                {t.artifact.picture.save_copy}
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              data-testid="hub-artifact-picture-remove"
              className={SMALL}
              onClick={() => {
                onFmChange(removeField(fm, "cover"));
                setFocus("add");
              }}
            >
              <X />
              {t.artifact.picture.remove}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Add a picture, under the title, when the page has none: a button that opens
 * the editor in its place. Nothing when there is a picture.
 *
 * Test id: `hub-artifact-picture-add`.
 */
export function ArtifactPictureAdd({ doc, fm, onFmChange, focus, setFocus }: Props) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const add = useFocusWhen("add", focus, setFocus);
  if (coverOf(doc, fm)) return null;
  return (
    <div className="mt-3 min-w-0">
      {editing ? (
        <PictureEditor
          doc={doc}
          fm={fm}
          onFmChange={onFmChange}
          initial=""
          onClose={(written) => {
            setEditing(false);
            setFocus(written ? "picture" : "add");
          }}
        />
      ) : (
        <Button
          ref={add}
          type="button"
          size="sm"
          variant="outline"
          data-testid="hub-artifact-picture-add"
          className={SMALL}
          onClick={() => setEditing(true)}
        >
          <ImagePlus />
          {t.artifact.picture.add}
        </Button>
      )}
    </div>
  );
}

/**
 * The picture's web address, or one from the device, the way a Source's Cover
 * is picked. Enter or Use writes the address; Escape or Cancel closes it
 * unwritten. A picture from the device is copied into the Vault at once,
 * named after the Artifact, and kept large (spec #668).
 *
 * Test ids: `hub-artifact-picture-editor`, `-url`, `-use`, `-device`, `-cancel`.
 */
function PictureEditor({
  doc,
  fm,
  onFmChange,
  initial,
  onClose,
}: {
  doc: DocumentPayload;
  fm: string;
  onFmChange: (fm: string) => void;
  initial: string;
  /** `written`: whether the page now has the picture picked. */
  onClose: (written: boolean) => void;
}) {
  const t = useT();
  const id = useId();
  const [typed, setTyped] = useState(initial);
  const [busy, setBusy] = useState(false);
  // From this device is disabled while it copies, which drops the focus; on
  // a failure it goes back to it once it is enabled again.
  const device = useRef<HTMLButtonElement>(null);
  const [refocus, setRefocus] = useState(false);
  useEffect(() => {
    if (refocus && !busy) {
      device.current?.focus();
      setRefocus(false);
    }
  }, [refocus, busy]);
  const label = propertyLabel("cover", t, "artifact");
  const lateWrite = useLateCoverWrite(doc);
  const use = () => {
    const next = typed.trim();
    if (!next) return onClose(false);
    if (next !== coverOf(doc, fm)) onFmChange(setField(fm, "cover", next));
    onClose(true);
  };
  const fromDevice = async () => {
    const picked = await openFileDialog({
      multiple: false,
      filters: [{ name: label, extensions: PICTURE_EXTENSIONS }],
    });
    if (typeof picked !== "string") return;
    setBusy(true);
    try {
      const rel = await api.attachImage(doc.summary.title, picked, "artifact");
      await lateWrite((latest) => setField(latest, "cover", rel));
      onClose(true);
    } catch (e) {
      toast.error(t.artifact.picture.not_saved(String(e)), { id: "artifact-picture-not-saved" });
      setRefocus(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div data-testid="hub-artifact-picture-editor" className="grid min-w-0 gap-2">
      <label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {label}
      </label>
      <Input
        id={id}
        autoFocus
        data-testid="hub-artifact-picture-url"
        className="h-8 min-w-0 text-sm"
        placeholder={t.artifact.picture.url_placeholder}
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            use();
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            onClose(false);
          }
        }}
      />
      <div className="flex min-w-0 flex-wrap gap-2">
        <Button type="button" size="sm" data-testid="hub-artifact-picture-use" className={SMALL} disabled={busy} onClick={use}>
          {t.artifact.picture.use}
        </Button>
        <Button
          ref={device}
          type="button"
          size="sm"
          variant="outline"
          data-testid="hub-artifact-picture-device"
          className={SMALL}
          disabled={busy}
          onClick={fromDevice}
        >
          <ImagePlus />
          {t.artifact.picture.device}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          data-testid="hub-artifact-picture-cancel"
          className={SMALL}
          onClick={() => onClose(false)}
        >
          {t.artifact.picture.cancel}
        </Button>
      </div>
    </div>
  );
}
