import { useEffect, useState } from "preact/hooks";
import { api, type Card, type MealType, type PlanDay } from "../api";
import { Sheet } from "./Sheet";

const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function dayLabel(date: string, weekday: number, today: string) {
  if (date === today) return "Today";
  const d = Number(date.slice(8, 10));
  return `${DAY[weekday]} ${d}`;
}

/** "Today", "Thu 3": for any date, not just this week's. */
export function dateLabel(date: string, today: string) {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return dayLabel(date, new Date(Date.UTC(y, m - 1, d)).getUTCDay(), today);
}

export function PlanSheet(props: {
  card: Card | null;
  days: PlanDay[] | null;
  today: string;
  busy: boolean;
  onPick: (date: string, entryType: MealType) => void;
  onClose: () => void;
}) {
  const { card } = props;
  const [week, setWeek] = useState<0 | 1>(0);
  const [nextWeek, setNextWeek] = useState<PlanDay[] | null>(null);
  useEffect(() => setWeek(0), [card?.key]);
  useEffect(() => {
    if (week === 1 && card) api.week(1).then((w) => setNextWeek(w.days)).catch(() => setNextWeek([]));
  }, [week, card?.key]);
  const days = week === 0 ? props.days : nextWeek;
  const suits = card?.suits?.length ? card.suits : ["lunch", "dinner"];
  // Suggest the first open slot this dish suits, preferring dinner.
  let suggested: string | null = null;
  for (const type of ["dinner", "lunch"] as MealType[]) {
    if (suggested || !suits.includes(type)) continue;
    const d = days?.find((day) => day[type].kind === "empty");
    if (d) suggested = `${d.date}|${type}`;
  }

  return (
    <Sheet open={!!card} title={card ? `Add "${card.title}" to…` : ""} onClose={props.onClose}>
      <div class="segmented plan-weeks" role="tablist">
        <button role="tab" type="button" aria-selected={week === 0} class={week === 0 ? "on" : ""} onClick={() => setWeek(0)}>
          This week
        </button>
        <button role="tab" type="button" aria-selected={week === 1} class={week === 1 ? "on" : ""} onClick={() => setWeek(1)}>
          Next week
        </button>
      </div>
      {!days ? (
        <p class="muted">Loading…</p>
      ) : (
        <div class="plan-grid">
          {days.map((day) => (
            <div class="plan-row" key={day.date}>
              <div class="plan-day">
                <strong>{dayLabel(day.date, day.weekday, props.today)}</strong>
                {day.busy && <span class="tiny">busy</span>}
              </div>
              {(["lunch", "dinner"] as MealType[]).map((type) => {
                const slot = day[type];
                const key = `${day.date}|${type}`;
                const filled = slot.kind !== "empty";
                return (
                  <button
                    key={type}
                    class={`slot-btn ${filled ? "filled" : ""} ${key === suggested ? "suggested" : ""}`}
                    disabled={props.busy}
                    onClick={() => props.onPick(day.date, type)}
                  >
                    <span class="slot-type">{type === "lunch" ? "Lunch" : "Dinner"}</span>
                    <span class="slot-name">{filled ? `+ with ${slot.name}` : "Open"}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </Sheet>
  );
}
