import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useLang, useT } from "@/i18n";
import type { DocSummary, GazetteerHit } from "@/lib/api";
import { placeRow, type BiblePlaceChoice, type BookNames, type PlaceQuestion as Question } from "@/lib/map";
import { TypeDot } from "@/components/DocLink";
import { PlaceRowText } from "@/components/PlaceRowText";
import { Button } from "@/components/ui/button";

/** A Bible place picked that the app asks about first. */
export type AskedChoice = BiblePlaceChoice & { ask: Question };

/**
 * The which-place question of a Place picker searching `q` (PLAN §42), the
 * same in the Stop picker and the shared Place picker. `ask(choice)` opens it
 * for a pick; it belongs to the search it was asked from, so a changed `q`
 * drops it for good (deleting the letter typed does not bring it back).
 * Dropped while rendering, not by an effect on `q`, which set state on every
 * keystroke and hit React's update-depth limit. Every answer puts the focus
 * back in the search (`refocus`) before linking or creating, so a failed
 * create leaves it there; `question` is the element to show, or null.
 */
export function usePlaceQuestion(
  q: string,
  books: BookNames,
  {
    refocus,
    onLink,
    onCreate,
  }: {
    refocus: () => void;
    /** Their Place is the picked Bible place. */
    onLink: (doc: DocSummary) => void;
    /** Make the picked Bible place as a new Place, asking nothing more. */
    onCreate: (choice: BiblePlaceChoice) => void;
  },
): { asking: AskedChoice | null; ask: (choice: AskedChoice) => void; question: ReactNode } {
  const [asked, setAsked] = useState<{ q: string; choice: AskedChoice } | null>(null);
  if (asked && asked.q !== q) setAsked(null);
  const asking = asked?.q === q ? asked.choice : null;
  const ask = useCallback((choice: AskedChoice) => setAsked({ q, choice }), [q]);
  const close = () => {
    setAsked(null);
    refocus();
  };
  return {
    asking,
    ask,
    question: asking && (
      <PlaceQuestion
        ask={asking.ask}
        hit={asking.hit}
        books={books}
        onLink={() => {
          close();
          onLink(asking.ask.doc);
        }}
        onCreate={() => {
          close();
          onCreate(asking);
        }}
        onCancel={close}
      />
    ),
  };
}

/**
 * "Which place is your Jericho?" (PLAN §42), asked in a Place picker before a
 * pick of `hit`, when the Vault's Place of that name lies within 50 km of two
 * or more Bible places of it. The app does not guess: each candidate is shown
 * with its verses and the user says which one their Place is. Answering the
 * picked one links the pick to their Place; another one, or none, makes a new
 * Place from the pick. Nothing is written to the existing Place.
 *
 * The first candidate takes the focus when it opens; the caller moves it back
 * to its search box once answered or cancelled.
 *
 * Test ids: `place-question`, `place-question-option` (`data-id`, the Bible
 * place's ID), `place-question-neither`, `place-question-cancel`.
 */
export function PlaceQuestion({
  ask,
  hit,
  books,
  onLink,
  onCreate,
  onCancel,
}: {
  ask: Question;
  /** The Bible place the user picked. */
  hit: GazetteerHit;
  books: BookNames;
  /** Their Place is the picked one: link to it. */
  onLink: () => void;
  /** Their Place is another one, or none of them: make the picked one. */
  onCreate: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  const lang = useLang();
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  const titleId = `place-question-${hit.id}`;
  const option = "flex h-auto min-h-8 w-full min-w-0 items-start justify-start gap-2 whitespace-normal py-1.5 text-left";
  return (
    <div
      role="group"
      aria-labelledby={titleId}
      data-testid="place-question"
      className="grid min-w-0 gap-1.5 rounded-lg border bg-popover p-2 text-sm text-popover-foreground"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onCancel();
        }
      }}
    >
      <p id={titleId} className="min-w-0 font-medium break-words">
        {t.place_question_title(ask.doc.title)}
      </p>
      <p className="min-w-0 text-xs break-words text-muted-foreground">{t.place_question_body}</p>
      {ask.near.map((h, i) => (
        <Button
          key={h.id}
          ref={i === 0 ? first : undefined}
          type="button"
          variant="outline"
          data-testid="place-question-option"
          data-id={h.id}
          className={option}
          onClick={() => (h.id === hit.id ? onLink() : onCreate())}
        >
          <TypeDot type="place" className="mt-1.5" />
          <PlaceRowText row={placeRow(h, books, lang)} />
        </Button>
      ))}
      <div className="flex min-w-0 flex-wrap gap-1.5">
        <Button
          type="button"
          size="sm"
          variant="outline"
          data-testid="place-question-neither"
          className="h-auto min-h-8 whitespace-normal"
          onClick={onCreate}
        >
          {t.place_question_neither}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          data-testid="place-question-cancel"
          className="h-auto min-h-8 whitespace-normal"
          onClick={onCancel}
        >
          {t.cancel}
        </Button>
      </div>
    </div>
  );
}
