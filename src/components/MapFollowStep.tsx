// What a Stop's row in the follow panel says under its name (spec #544): why
// it cannot be drawn, else the straight-line distance from the Stop before,
// in the unit Settings chose, and the climb or descent in metres; then the
// Events there that belong to the Journey (`stepEvents`). Plain text: the row
// is itself the button that goes to the Stop.
import { useFormat, useT } from "@/i18n";
import { heightLine } from "@/lib/mapCard";
import { inUnit, type DistanceUnit, type FollowStep, type StepEvent, type StepLeg } from "@/lib/mapFollow";

export interface MapFollowStepProps {
  step: FollowStep;
  /** How it was reached, or null: the first Stop drawn, or one that cannot be. */
  leg: StepLeg | null;
  /** The title of the Stop the leg is counted from, said when it is not the one before. */
  fromTitle: string | null;
  /** That Stop's Place id. */
  fromPlace: string | null;
  events: StepEvent[];
  unit: DistanceUnit;
}

export function MapFollowStep({ step, leg, fromTitle, fromPlace, events, unit }: MapFollowStepProps) {
  const t = useT();
  const fmt = useFormat();
  const climb = leg?.climb == null ? null : Math.round(leg.climb);
  // Rounded as the card rounds a height: to ten metres, to the metre on low ground.
  const metres = climb == null ? null : (heightLine(climb)?.metres ?? 0);
  const way = climb == null || metres === 0 ? "level" : climb > 0 ? "climb" : "descent";
  const amount = leg ? Math.round(inUnit(leg.km, unit)) : 0;
  const length = (unit === "miles" ? t.map_follow_mi : t.map_follow_km)(fmt.number(amount));
  return (
    <>
      {step.status !== "ok" ? (
        <span data-testid="map-follow-why" data-status={step.status} className="min-w-0 text-xs break-words">
          {t.map_follow_why[step.status]}
        </span>
      ) : (
        leg && (
          <span className="flex min-w-0 flex-wrap gap-x-2 text-xs text-muted-foreground">
            <span
              data-testid="map-follow-distance"
              data-distance={amount}
              data-from={leg.past ? (fromPlace ?? "") : undefined}
              className="min-w-0 break-words"
            >
              {leg.past && fromTitle ? t.map_follow_distance_past(length, fromTitle) : length}
            </span>
            {metres != null && (
              <span data-testid="map-follow-climb" data-way={way} data-metres={metres} className="min-w-0 break-words">
                {way === "level"
                  ? t.map_follow_level
                  : (way === "climb" ? t.map_follow_climb : t.map_follow_descent)(fmt.number(metres))}
              </span>
            )}
          </span>
        )
      )}
      {events.length > 0 && (
        <span className="mt-0.5 grid min-w-0 gap-0.5">
          {events.map((e) => (
            <span
              key={e.doc.id}
              data-testid="map-follow-event"
              data-id={e.doc.id}
              data-names={String(e.names)}
              className="min-w-0 border-l-2 pl-1.5 text-xs break-words"
            >
              {e.doc.title}
            </span>
          ))}
        </span>
      )}
    </>
  );
}

/**
 * What a Character's step says under its Place's name (spec #545): why it
 * cannot be drawn, when it cannot; each way they are there, as written
 * ("Born here · 2 BCE", an Event and its Dates); and Undated for an Event
 * with no Date. No distance: nothing was travelled between their Places.
 */
export function MapFollowLifeStep({ step }: { step: FollowStep }) {
  const t = useT();
  return (
    <>
      {step.status !== "ok" && (
        <span data-testid="map-follow-why" data-status={step.status} className="min-w-0 text-xs break-words">
          {t.map_follow_why[step.status]}
        </span>
      )}
      {step.mark === "undated" && (
        <span data-testid="map-follow-undated" className="min-w-0 text-xs break-words text-muted-foreground italic">
          {t.map_follow_undated}
        </span>
      )}
      {(step.ties ?? []).some((w) => w.kind !== "places") && (
        <span className="mt-0.5 grid min-w-0 gap-0.5">
          {(step.ties ?? []).map((w, i) =>
            w.kind === "places" ? null : (
              <span
                key={i}
                data-testid="map-follow-tie"
                data-kind={w.kind}
                data-id={w.event?.id}
                className="min-w-0 border-l-2 pl-1.5 text-xs break-words"
              >
                {w.kind === "born"
                  ? t.map_card_tie.born(w.when, null)
                  : w.kind === "died"
                    ? t.map_card_tie.died(w.when, null)
                    : w.when
                      ? `${w.event?.title ?? ""} · ${w.when}`
                      : (w.event?.title ?? "")}
              </span>
            ),
          )}
        </span>
      )}
    </>
  );
}
