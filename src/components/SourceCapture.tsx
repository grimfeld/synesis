// The quick box (spec #581): keep a Clipping or write a Note, with its
// Locator, for one Source without leaving where it stands. On the Source's
// page (HubView) and on a List card set to that Source alone (spec #635).
import { useRef, useState, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { cn } from "cn";
import type { DocSummary } from "@/lib/api";
import { quoteBody } from "@/lib/clippingBody";
import { captureRest } from "@/lib/captureRest";
import { sourceLink } from "@/lib/docPicker";
import { shortcut } from "@/lib/keys";
import { useStore } from "@/lib/store";
import { useBoxText } from "@/lib/useBoxText";
import { useOnce } from "@/lib/useOnce";
import { useT } from "@/i18n";
import { CaptureBox } from "@/components/CaptureBox";
import { stamp } from "@/components/Dialogs";
import { TypeDot } from "@/components/DocLink";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";

/**
 * Keep a Clipping or write a Note without leaving the Source.
 *
 * The Source is settled by where the box stands (its page, or a List card set
 * to it alone), so it is shown rather than picked: the fast path should not
 * re-ask a question already answered. The full Clipping dialog is where a
 * Clipping goes to another Source, or carries a URL and a Cover.
 */
export function SourceCapture({
  source,
  testId = "hub-capture",
  className,
}: {
  source: DocSummary;
  /** `hub-capture` on the Source's page. */
  testId?: string;
  /** The caller's spacing around the box. */
  className?: string;
}) {
  const s = useStore();
  const t = useT();
  const [type, setType] = useState<"clipping" | "note">("clipping");
  const { text, textRef, change } = useBoxText();
  const [locator, setLocator] = useState("");
  // The Locator was left by the last Note, not typed since: only a Note takes
  // it, so switching to Clipping drops it (a quotation filed under the wrong
  // Locator is hard to notice later).
  const keptFromNote = useRef(false);
  const [title, setTitle] = useState("");
  const { busy, once } = useOnce();
  // Bumped to empty the box after a capture without losing its focus.
  const [revision, setRevision] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const clipping = type === "clipping";

  const save = async () => {
    const submitted = textRef.current;
    if (!submitted.trim()) return;
    try {
      const fields: Record<string, string> = {
        source: sourceLink(source, s.docs),
      };
      if (locator.trim()) fields.locator = locator.trim();
      await s.createDoc(
        type,
        // A Clipping has no title: the engine names the file from the
        // Citation in these fields (ADR 0013).
        clipping ? "" : title.trim() || stamp(),
        fields,
        // Typed bare, stored quoted on every line, markdown kept inside.
        clipping ? quoteBody(submitted) : submitted.trim() + "\n",
        // Stay where the box is: capturing five passages from one chapter is the
        // point, and opening each one defeats it.
        false,
      );
      // The box stays editable meanwhile: keep what was typed since.
      change(captureRest(submitted, textRef.current));
      setRevision((r) => r + 1);
      // A run of Notes on one paragraph keeps its Locator; a Clipping's empties.
      if (clipping) setLocator("");
      keptFromNote.current = !clipping && locator.trim() !== "";
      setTitle("");
    } catch (e) {
      // What was typed stays in the box, to try again.
      toast.error(t.capture_failed(String(e)));
    } finally {
      // Back to the box for the next one, also from the button or the
      // Locator's Enter. A failed create keeps the text there.
      requestAnimationFrame(() =>
        boxRef.current?.querySelector<HTMLElement>(".cm-content")?.focus(),
      );
    }
  };
  const submit = () => once(save);
  const submitOnEnter = (e: KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submit();
    }
  };

  return (
    <section
      data-testid={testId}
      className={cn(
        className,
        "min-w-0 rounded-lg border-l-2 bg-card p-3",
        clipping ? "border-l-type-clipping" : "border-l-type-note",
      )}
    >
      <div className="mb-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <div className="flex gap-1">
          {(["clipping", "note"] as const).map((k) => (
            <Button
              key={k}
              size="sm"
              variant={type === k ? "default" : "ghost"}
              className="h-auto min-h-7 px-2 text-xs whitespace-normal"
              data-testid={`capture-as-${k}`}
              aria-pressed={type === k}
              onClick={() => {
                if (k === "clipping" && keptFromNote.current) {
                  setLocator("");
                  keptFromNote.current = false;
                }
                setType(k);
              }}
            >
              <TypeDot type={k} />
              {t.types[k]}
            </Button>
          ))}
        </div>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {t.capture_from(source.title)}
        </span>
      </div>
      {/* The editor (spec #206). A Picture is named after the Source in
          either mode (ADR 0019). Keyed by mode so the placeholder follows. */}
      <div ref={boxRef} className="min-w-0">
        <CaptureBox
          key={type}
          data-testid="capture-text"
          value={text}
          revision={revision}
          onChange={change}
          onSubmit={submit}
          placeholder={
            clipping ? t.capture_clipping_placeholder : t.capture_note_placeholder
          }
          ariaLabel={clipping ? t.clipping_text : t.capture_note_text}
          minLines={3}
          maxLines={12}
          pictureTitle={source.title}
        />
      </div>
      {/* The Locator for either; a Note's optional title beside it. On a
          phone each field and Create take a row of their own. */}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Input
          data-testid="capture-locator"
          className="h-8 min-w-0 flex-1 basis-48 text-sm"
          placeholder={t.locator}
          aria-label={t.locator}
          value={locator}
          disabled={busy}
          onChange={(e) => {
            keptFromNote.current = false;
            setLocator(e.target.value);
          }}
          onKeyDown={submitOnEnter}
        />
        {!clipping && (
          <Input
            data-testid="capture-title"
            className="h-8 min-w-0 flex-1 basis-48 text-sm"
            placeholder={t.capture_note_title}
            aria-label={t.capture_note_title}
            value={title}
            disabled={busy}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={submitOnEnter}
          />
        )}
        <Button
          size="sm"
          data-testid="capture-submit"
          className="h-auto min-h-8 whitespace-normal"
          disabled={!text.trim() || busy}
          onClick={submit}
        >
          {t.create}
          <Kbd className="bg-primary-foreground/20 text-primary-foreground">
            {shortcut("↵")}
          </Kbd>
        </Button>
      </div>
    </section>
  );
}
