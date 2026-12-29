// A Character's or a Place's Events on its Hub (spec #363): each Event with
// its Date as written, its Place and its other Characters; Add Event, which
// picks an Event or, for a name that matches nothing, opens a short form in
// place; and each row's ×, which takes this page out of that Event. The rows
// and the edits are `src/lib/hubEvents.ts`; a write to an Event's file goes
// through `useTieWrite`, so typing in that Event's own Pane is kept. Read-only
// on a Journey's or a Concept's Hub.
import { useCallback, useMemo, useState, type FormEvent } from "react";
import { Plus, X } from "lucide-react";
import { toast } from "sonner";
import { api, type DocSummary, type DocumentPayload, type Frontmatter } from "@/lib/api";
import type { FrontmatterEdit } from "@/lib/editFrontmatter";
import { eventDateText } from "@/lib/events";
import {
  eventFormFields,
  eventLeavable,
  eventRows,
  eventWriteError,
  joinEvent,
  leaveEvent,
  linksByEvent,
  newEventForm,
  otherPlace,
  type EventForm,
  type HubSide,
} from "@/lib/hubEvents";
import { tieEntry } from "@/lib/tieList";
import { useNames } from "@/lib/useNames";
import { useOnce } from "@/lib/useOnce";
import { useQuery } from "@/lib/useQuery";
import { useStore } from "@/lib/store";
import { useTieWrite } from "@/lib/useTieWrite";
import { propertyLabel, useT } from "@/i18n";
import { DocPicker, SpanFields } from "@/components/Dialogs";
import { TypeDot } from "@/components/DocLink";
import { Field, FieldError, PanelTitle } from "@/components/Field";
import { IconButton, REMOVE_BUTTON } from "@/components/IconButton";
import { PickerShell } from "@/components/PickerShell";
import { CharacterPicker, PlacePicker, TieListField } from "@/components/TieSection";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const EVENT: DocSummary["type"][] = ["event"];
const CHIP =
  "inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-full border bg-background px-2 py-0.5 text-left text-xs transition-colors hover:bg-accent hover:text-accent-foreground";

/**
 * The Events naming the page `doc`, listed on its Hub, by date, undated last
 * (the engine's order). `side` says whose Hub it is: on a Character's, Add
 * Event and each row's × write the Event's `characters`; on a Place's, its
 * `place` (`joinEvent`, `leaveEvent`). A row's × shows only when that
 * Property names this page (`eventLeavable`). On a Place's Hub an Event that
 * already has another Place shows in the picker as not available, with that
 * Place's name (`otherPlace`): its Place is never replaced from here. A write
 * that changes nothing says why (`eventWriteError`).
 *
 * Without `side` (a Journey's or a Concept's Hub) the list is read-only, no
 * Add and no ×, and shows only when an Event names the page.
 *
 * Test ids: `hub-events` the section; `hub-event-row` each Event (`data-id`)
 * with its `event-date`, `hub-event-row-place` its Place,
 * `hub-event-row-character` each other Character and `hub-event-remove` its
 * ×; `hub-events-add` the button, `hub-events-picker` the open picker
 * (`tie-picker-input` its box, `picker-unavailable` an Event in another
 * Place); `hub-event-form` the form (`EventFormView`).
 */
export function HubEventsSection({ doc, side }: { doc: DocumentPayload; side?: HubSide }) {
  const t = useT();
  const s = useStore();
  const names = useNames();
  const id = doc.summary.id;
  const [open, setOpen] = useState(false);
  const { busy, write } = useTieWrite();
  const [form, setForm] = useState<EventForm | null>(null);

  const { data } = useQuery({
    key: [id, doc.summary.mtime],
    deps: { types: ["event"] },
    fetch: async () => {
      const [events, links] = await Promise.all([api.eventsNaming(id), api.eventLinks()]);
      return { events, links: linksByEvent(links) };
    },
  });
  // Titles from the store, so a renamed Place or Character shows at once.
  const rows = useMemo(
    () =>
      data
        ? eventRows(
            data.events.map((e) => s.docsById.get(e.id) ?? e),
            data.links,
            s.docsById,
            id,
          )
        : [],
    [data, s.docsById, id],
  );
  const exclude = useMemo(() => new Set(rows.map((r) => r.event.id)), [rows]);
  // On a Place's Hub: an Event in another Place is shown, with that Place, never offered.
  const unavailable = useMemo(() => {
    if (side !== "place" || !data) return undefined;
    return (e: DocSummary) => {
      const other = otherPlace(e.id, data.links, s.docsById, id);
      return other ? t.ties_edit.event_elsewhere(other.label) : null;
    };
  }, [side, data, s.docsById, id, t]);

  if (!side && rows.length === 0) return null;

  /** Write Event `event`'s Property on this side, saying why when nothing was written. */
  const writeEvent = (event: DocSummary, edit: FrontmatterEdit) => {
    if (!side) return;
    void write(event.id, edit).then((outcome) => {
      const error = outcome && eventWriteError(outcome, side, event.label, t);
      if (error) toast.error(error, { id: "tie-save-failed" });
    });
  };
  const pick = (event: DocSummary) => {
    if (!side) return;
    setOpen(false);
    writeEvent(event, joinEvent(side, doc.summary, s.docs));
  };
  const create = (title: string) => {
    if (!side) return;
    setOpen(false);
    setForm(newEventForm(side, title, doc.summary, s.docs));
  };

  return (
    <section data-testid="hub-events" className="min-w-0">
      <PanelTitle className="mb-3">{t.events}</PanelTitle>
      {rows.length > 0 && (
        <ul className="mb-2 min-w-0 space-y-1">
          {rows.map(({ event, place, characters }) => {
            const date = eventDateText(event);
            return (
              <li
                key={event.id}
                data-testid="hub-event-row"
                data-id={event.id}
                className="flex min-w-0 items-start gap-1"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-1 rounded-md px-2 py-1">
                  <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                    <button
                      type="button"
                      onClick={s.openDocOnClick(event.id)}
                      title={event.path}
                      className="inline-flex max-w-full min-w-0 items-center gap-2 text-left text-sm hover:underline"
                    >
                      <TypeDot type="event" />
                      <span className="min-w-0 break-words">{event.label}</span>
                    </button>
                    {date && (
                      <span data-testid="event-date" className="min-w-0 text-xs break-words text-muted-foreground tabular-nums">
                        {date}
                      </span>
                    )}
                  </div>
                  {(place || characters.length > 0) && (
                    <div className="flex min-w-0 flex-wrap items-center gap-1 pl-4">
                      {place && (
                        <button
                          type="button"
                          data-testid="hub-event-row-place"
                          data-id={place.id}
                          onClick={s.openDocOnClick(place.id)}
                          title={place.path}
                          className={CHIP}
                        >
                          <TypeDot type="place" />
                          <span className="min-w-0 break-words">{place.label}</span>
                        </button>
                      )}
                      {characters.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          data-testid="hub-event-row-character"
                          data-id={c.id}
                          onClick={s.openDocOnClick(c.id)}
                          title={c.path}
                          className={CHIP}
                        >
                          <TypeDot type="character" />
                          <span className="min-w-0 break-words">{c.label}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {side && data && eventLeavable(event.id, data.links, id, side) && (
                  <IconButton
                    label={t.ties_edit.leave_event(event.label)}
                    size="icon-xs"
                    data-testid="hub-event-remove"
                    className={REMOVE_BUTTON}
                    disabled={busy}
                    onClick={() => writeEvent(event, leaveEvent(side, id, s.docs, names))}
                  >
                    <X />
                  </IconButton>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {side && !form && (
        <PickerShell
          label={t.ties_edit.add_event}
          testId="hub-events-picker"
          open={open}
          onOpenChange={setOpen}
          disabled={busy}
          trigger={
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="hub-events-add"
              disabled={busy}
              className="h-auto min-h-7 max-w-full text-left whitespace-normal"
            >
              <Plus />
              {t.ties_edit.add_event}
            </Button>
          }
        >
          <div className="grid min-w-0 gap-2">
            <EventPicker exclude={exclude} unavailable={unavailable} onPick={pick} onCreate={create} />
          </div>
        </PickerShell>
      )}
      {side && form && <EventFormView page={id} form={form} onChange={setForm} onDone={() => setForm(null)} />}
    </section>
  );
}

/**
 * The Event picker: the Vault's Events by title or Alias, leaving out those
 * already listed and greying those `unavailable` says why it cannot take,
 * then "New Event “X”…", which opens the form rather than creating anything.
 */
function EventPicker({
  exclude,
  unavailable,
  onPick,
  onCreate,
}: {
  exclude: Set<string>;
  unavailable?: (d: DocSummary) => string | null;
  onPick: (d: DocSummary) => void;
  onCreate: (title: string) => void;
}) {
  const t = useT();
  const filter = useCallback((d: DocSummary) => !exclude.has(d.id), [exclude]);
  return (
    <DocPicker
      types={EVENT}
      value=""
      testId="tie-picker-input"
      placeholder={t.ties_edit.search_events}
      filter={filter}
      unavailable={unavailable}
      aliases
      inlineList
      autoFocus
      createLabel={t.ties_edit.new_event}
      // Only a pick writes: typing writes nothing.
      onChange={(_, d) => d && onPick(d)}
      onCreate={onCreate}
    />
  );
}

/**
 * The short form that makes a missing Event in place: Title, Start, End,
 * Place and Characters, with the Hub's page already filled in. Create writes
 * the Event and stays on the Hub; Cancel drops the form and writes nothing.
 * A failed write keeps what was typed and says why under the form.
 *
 * `create` replaces what Create does once the Event is written as typed (Turn
 * into an Event, on a Character's Dates, then removes the Date); whatever it
 * throws is said under the form, and the form stays.
 *
 * Test ids, each after `prefix` (`hub-event-form` by default): the form
 * itself, `-title`, `-start` / `-end` (and their `-date-picker-*`), `-place`
 * (`-row`, `-remove`, `-add`, `-picker`), `-characters` (as
 * `TieListField`), `-create`, `-cancel`, `-error`.
 */
export function EventFormView({
  form,
  onChange,
  onDone,
  create,
  prefix = "hub-event-form",
  page,
}: {
  /** The page the form is on, whose Passages put the Bible places they name first. */
  page?: string;
  form: EventForm;
  onChange: (form: EventForm) => void;
  onDone: () => void;
  /** Writes the Event from `fields`, in place of `createDoc` alone. */
  create?: (title: string, fields: Frontmatter) => Promise<void>;
  prefix?: string;
}) {
  const t = useT();
  const s = useStore();
  const { busy, once } = useOnce();
  const [error, setError] = useState<string | null>(null);
  const [placeOpen, setPlaceOpen] = useState(false);
  const set = (patch: Partial<EventForm>) => onChange({ ...form, ...patch });
  const ready = form.title.trim() !== "";

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    void once(async () => {
      setError(null);
      try {
        const title = form.title.trim();
        const fields = eventFormFields(form);
        if (create) await create(title, fields);
        else await s.createDoc("event", title, fields, undefined, false);
        onDone();
      } catch (err) {
        console.error(err);
        setError(t.ties_edit.event_create_failed(String(err)));
      }
    });
  };

  return (
    <form
      data-testid={prefix}
      aria-label={t.ties_edit.event_form}
      onSubmit={submit}
      className="grid min-w-0 gap-3 rounded-lg border p-3"
    >
      <Field label={t.title}>
        <Input
          data-testid={`${prefix}-title`}
          value={form.title}
          onChange={(e) => set({ title: e.target.value })}
          autoFocus
        />
      </Field>
      <SpanFields
        f={{ start: form.start, end: form.end }}
        set={(k, v) => set(k === "start" ? { start: v } : { end: v })}
        type="event"
        prefix={prefix}
      />
      {/* Groups, not <label>s: a click on a picked name must not reach its ×. */}
      <div role="group" aria-labelledby={`${prefix}-place-label`} className="grid min-w-0 gap-1.5">
        <span id={`${prefix}-place-label`} className="text-xs font-medium text-muted-foreground">
          {t.types.place}
        </span>
        <div data-testid={`${prefix}-place`} className="flex min-w-0 flex-wrap items-center gap-1.5">
          {form.place && (
            <span data-testid={`${prefix}-place-row`} data-id={form.place.id} className="inline-flex max-w-full min-w-0 items-center">
              <span
                title={form.place.entry}
                className="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-full border bg-background px-2.5 py-0.5 text-sm"
              >
                <TypeDot type="place" />
                <span className="min-w-0 break-words">{form.place.title}</span>
              </span>
              <IconButton
                label={t.ties_edit.remove(form.place.title)}
                size="icon-xs"
                data-testid={`${prefix}-place-remove`}
                className={REMOVE_BUTTON}
                onClick={() => set({ place: null })}
              >
                <X />
              </IconButton>
            </span>
          )}
          <PickerShell
            label={form.place ? t.ties_edit.change_place : t.ties_edit.add_place}
            testId={`${prefix}-place-picker`}
            open={placeOpen}
            onOpenChange={setPlaceOpen}
            trigger={
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid={`${prefix}-place-add`}
                className="h-auto min-h-7 max-w-full text-left whitespace-normal"
              >
                <Plus />
                {form.place ? t.ties_edit.change_place : t.ties_edit.add_place}
              </Button>
            }
          >
            <div className="grid min-w-0 gap-2">
              <PlacePicker
                page={page}
                exclude={new Set(form.place ? [form.place.id] : [])}
                onPick={(d) => {
                  setPlaceOpen(false);
                  set({ place: { id: d.id, title: d.title, entry: tieEntry(d, s.docs) } });
                }}
              />
            </div>
          </PickerShell>
        </div>
      </div>
      <div role="group" aria-labelledby={`${prefix}-characters-label`} className="grid min-w-0 gap-1.5">
        <span id={`${prefix}-characters-label`} className="text-xs font-medium text-muted-foreground">
          {propertyLabel("characters", t)}
        </span>
        <TieListField
          value={form.characters}
          onChange={(v) => set({ characters: v })}
          testId={`${prefix}-characters`}
          add={t.ties_edit.add_character}
          picker={(p) => <CharacterPicker {...p} />}
        />
      </div>
      {error && (
        <FieldError id={`${prefix}-error`} testId={`${prefix}-error`}>
          {error}
        </FieldError>
      )}
      <div className="flex min-w-0 flex-wrap justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-testid={`${prefix}-cancel`}
          onClick={onDone}
          className="h-auto min-h-8 max-w-full whitespace-normal"
        >
          {t.cancel}
        </Button>
        <Button
          type="submit"
          size="sm"
          data-testid={`${prefix}-create`}
          disabled={!ready || busy}
          className="h-auto min-h-8 max-w-full whitespace-normal"
        >
          {t.create}
        </Button>
      </div>
    </form>
  );
}
