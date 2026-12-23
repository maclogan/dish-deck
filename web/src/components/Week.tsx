import { useEffect, useState } from "preact/hooks";
import { api, type MealType, type PlanDay, type Proposal } from "../api";
import { addedMessage, groceries } from "../groceries";
import { kitchen, untilText, useKitchen } from "../kitchen";
import { IconCart, IconCheck, IconImage, IconLeft, IconMonitor, IconRefresh, IconRight, IconShuffle } from "../icons";
import { AddRecipe } from "./AddRecipe";
import { dayLabel } from "./PlanSheet";
import { SlotSheet, type SlotTarget } from "./SlotSheet";
import { useSlotDrag } from "./useSlotDrag";

/** How far back and ahead the week arrows go. */
const MIN_OFFSET = -8;
const MAX_OFFSET = 8;

export function weekTitle(offset: number) {
  if (offset === 0) return "This week";
  if (offset === 1) return "Next week";
  if (offset === -1) return "Last week";
  return offset > 1 ? `In ${offset} weeks` : `${-offset} weeks ago`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Nov 30 – Dec 6" */
export function rangeLabel(days: PlanDay[]) {
  const f = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;
  const a = days[0]?.date;
  const b = days[days.length - 1]?.date;
  if (!a || !b) return "";
  return a.slice(5, 7) === b.slice(5, 7) ? `${f(a)} – ${Number(b.slice(8, 10))}` : `${f(a)} – ${f(b)}`;
}

const BADGE: Record<Proposal["kind"], string> = {
  existing: "Planned",
  recipe: "New",
  leftovers: "Leftovers",
  empty: "Open",
};

interface SlotDrag {
  /** "YYYY-MM-DD|lunch": makes this row a drop target. */
  id: string;
  /** Start a press that becomes a drag after a short hold (only for slots with a meal in them). */
  onPress?: (e: PointerEvent) => void;
  state?: "source" | "over";
}

function SlotRow(props: { type: MealType; slot: Proposal; preview: boolean; busy: boolean; onReroll?: () => void; onOpen?: () => void; drag?: SlotDrag }) {
  const { slot, drag } = props;
  const canReroll = props.preview && (slot.kind === "recipe" || slot.kind === "leftovers");
  const note = slot.kind === "existing" && !slot.recipeId;
  const label = (
    <>
      <div class="slot-type">{props.type === "lunch" ? "Lunch" : "Dinner"}</div>
      <div class="slot-main">
        <div class={`slot-name ${note ? "note" : ""}`}>{slot.kind === "empty" ? (props.onOpen ? "Add something" : "Nothing planned") : slot.name}</div>
        {props.preview && slot.reasons.length > 0 && <div class="slot-reasons">{slot.reasons.join(" · ")}</div>}
      </div>
    </>
  );
  if (props.onOpen && !props.preview) {
    return (
      <button
        type="button"
        class={`week-slot kind-${slot.kind} tappable ${drag?.state ? `drag-${drag.state}` : ""}`}
        disabled={props.busy}
        onClick={props.onOpen}
        data-slot={drag?.id}
        onPointerDown={drag?.onPress}
        onContextMenu={drag ? (e) => e.preventDefault() : undefined}
      >
        {label}
        <IconRight size={18} class="slot-go" />
      </button>
    );
  }
  return (
    <div class={`week-slot kind-${slot.kind}`}>
      {label}
      {props.preview && <span class={`badge badge-${slot.kind}`}>{BADGE[slot.kind]}</span>}
      {canReroll && (
        <button class="icon-btn" aria-label="Pick something else" disabled={props.busy} onClick={props.onReroll}>
          <IconRefresh size={18} />
        </button>
      )}
    </div>
  );
}

export function Week(props: {
  days: PlanDay[] | null;
  today: string;
  refreshWeek: () => void;
  notify: (message: string, link?: string, error?: boolean) => void;
}) {
  const [preview, setPreview] = useState<PlanDay[] | null>(null);
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [offset, setOffset] = useState(0);
  /** Other weeks are loaded here; the current week comes from the app (it's shared with Discover). */
  const [other, setOther] = useState<{ offset: number; days: PlanDay[] } | null>(null);

  const loadOther = (o: number) =>
    api
      .week(o)
      .then((w) => setOther({ offset: o, days: w.days }))
      .catch((e) => props.notify(e instanceof Error ? e.message : "Couldn't load that week", undefined, true));

  useEffect(() => {
    setPreview(null);
    if (offset !== 0) void loadOther(offset);
  }, [offset]);

  // Tap a slot: pick a saved recipe, add a new one, or write a note.
  const [slotFor, setSlotFor] = useState<SlotTarget | null>(null);
  const [newFor, setNewFor] = useState<SlotTarget | null>(null);
  const slotDone = (message: string) => {
    setSlotFor(null);
    setNewFor(null);
    props.notify(message);
    refresh();
  };

  const { enabled: kitchenOn, status: kitchenNow } = useKitchen();
  const toggleKitchen = () =>
    run(async () => {
      try {
        await (kitchenNow?.showing ? kitchen.hide() : kitchen.show());
      } catch (e) {
        props.notify(e instanceof Error ? e.message : "Couldn't reach the kitchen display", undefined, true);
      }
    });

  const weekDays = offset === 0 ? props.days : other?.offset === offset ? other.days : null;
  /** The week as it'll look after a drag-and-drop, until Mealie confirms it. */
  const [moved, setMoved] = useState<PlanDay[] | null>(null);
  useEffect(() => setMoved(null), [weekDays, offset]);
  const [moving, setMoving] = useState(false);
  const shown = preview ?? moved ?? weekDays;
  const past = offset < 0;
  const refresh = () => (offset === 0 ? props.refreshWeek() : void loadOther(offset));

  const run = async <T,>(fn: () => Promise<T>) => {
    setBusy(true);
    try {
      return await fn();
    } catch (e) {
      props.notify(e instanceof Error ? e.message : "Something went wrong", undefined, true);
      return undefined;
    } finally {
      setBusy(false);
    }
  };

  const randomize = () =>
    run(async () => {
      const res = await api.generate({ replaceExisting, offset });
      setPreview(res.days);
    });

  const reroll = (date: string, type: MealType) =>
    run(async () => {
      if (!preview) return;
      const locked: Record<string, Proposal> = {};
      preview.forEach((day, i) => {
        for (const t of ["lunch", "dinner"] as MealType[]) {
          if (day.date === date && t === type) continue;
          // Rerolling a dinner changes what the next day's leftovers are, so free that lunch too.
          const prevDay = preview[i - 1];
          if (t === "lunch" && day[t].kind === "leftovers" && type === "dinner" && prevDay?.date === date) continue;
          if (day[t].kind !== "empty") locked[`${day.date}|${t}`] = day[t];
        }
      });
      const res = await api.generate({ replaceExisting, locked, offset });
      setPreview(res.days);
    });

  const save = () =>
    run(async () => {
      if (!preview) return;
      const res = await api.apply({ days: preview, replaceExisting });
      const extra = [
        res.removed ? `replaced ${res.removed}` : "",
        res.skipped ? `skipped ${res.skipped} already planned` : "",
      ].filter(Boolean);
      props.notify(
        res.created === 0
          ? "Nothing new to add"
          : `Added ${res.created} meal${res.created === 1 ? "" : "s"} to Mealie${extra.length ? ` (${extra.join(", ")})` : ""}`,
      );
      setPreview(null);
      refresh();
    });

  // Long-press a meal and drop it on another lunch or dinner: they swap, or it moves into an open slot.
  const moveMeal = (fromId: string, toId: string) => {
    const days = weekDays;
    if (!days) return;
    const [fd, ft] = fromId.split("|") as [string, MealType];
    const [td, tt] = toId.split("|") as [string, MealType];
    const fromDay = days.find((d) => d.date === fd);
    const toDay = days.find((d) => d.date === td);
    const a = fromDay?.[ft];
    const b = toDay?.[tt];
    if (!fromDay || !toDay || !a || !b || a.kind === "empty") return;
    setMoved(
      days.map((day) => {
        let next = day;
        if (day.date === fd) next = { ...next, [ft]: b };
        if (day.date === td) next = { ...next, [tt]: a };
        return next;
      }),
    );
    const where = `${dayLabel(td, toDay.weekday, props.today)} ${tt}`;
    setMoving(true);
    api
      .moveSlot({ from: { date: fd, entryType: ft }, to: { date: td, entryType: tt } })
      .then(() => props.notify(b.kind === "empty" ? `Moved ${a.name} to ${where}` : `Swapped ${a.name} and ${b.name}`))
      .catch((e) => {
        setMoved(null);
        props.notify(e instanceof Error ? e.message : "Couldn't move that meal", undefined, true);
      })
      .finally(() => {
        setMoving(false);
        refresh();
      });
  };
  // The action buttons and tab bar stay pinned over the bottom of the list: auto-scroll starts above them.
  const drag = useSlotDrag(moveMeal, () => document.querySelector(".week-actions")?.getBoundingClientRect().top ?? window.innerHeight);
  const canDrag = !preview && !busy && !moving && !!weekDays;
  const dragFor = (date: string, type: MealType, slot: Proposal): SlotDrag | undefined => {
    if (!canDrag) return undefined;
    const id = `${date}|${type}`;
    return {
      id,
      onPress: slot.kind === "empty" ? undefined : (e) => drag.start(e, id, slot.name),
      state: drag.view?.from === id ? "source" : drag.view && drag.view.over === id ? "over" : undefined,
    };
  };
  const hasMeals = !!weekDays?.some((d) => d.lunch.kind !== "empty" || d.dinner.kind !== "empty");

  const newCount = preview?.reduce((n, d) => n + [d.lunch, d.dinner].filter((p) => p.kind === "recipe" || p.kind === "leftovers").length, 0) ?? 0;

  return (
    <div
      class="week"
      onClickCapture={(e) => {
        if (drag.wasDrag()) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      <div class="week-nav">
        <button class="icon-btn" aria-label="Previous week" disabled={busy || !!preview || offset <= MIN_OFFSET} onClick={() => setOffset(offset - 1)}>
          <IconLeft size={20} />
        </button>
        <div class="week-nav-title">
          <h2>{preview ? `Proposed: ${weekTitle(offset).toLowerCase()}` : weekTitle(offset)}</h2>
          <span>{shown ? rangeLabel(shown) : " "}</span>
        </div>
        <button class="icon-btn" aria-label="Next week" disabled={busy || !!preview || offset >= MAX_OFFSET} onClick={() => setOffset(offset + 1)}>
          <IconRight size={20} />
        </button>
      </div>
      {offset !== 0 && !preview && (
        <button type="button" class="link-btn week-back" onClick={() => setOffset(0)}>
          Back to this week
        </button>
      )}
      {kitchenOn && offset === 0 && !preview && (
        <div class="kitchen-row">
          <span>{kitchenNow?.showing ? untilText(kitchenNow) : "Kitchen display"}</span>
          <button type="button" class="btn small" disabled={busy} onClick={toggleKitchen}>
            {kitchenNow?.showing ? <IconImage size={16} /> : <IconMonitor size={16} />}
            {kitchenNow?.showing ? "Back to photos" : "Show today's meal"}
          </button>
        </div>
      )}
      <div class="week-head">
        {!preview && !past && (
          <label class="toggle small">
            <input type="checkbox" checked={replaceExisting} onChange={(e) => setReplaceExisting((e.target as HTMLInputElement).checked)} />
            <span class="switch" />
            <span>Replace planned meals</span>
          </label>
        )}
      </div>

      {!shown && <div class="empty"><div class="spinner" /></div>}

      {shown?.map((day) => (
        <section class={`week-day ${day.date === props.today ? "today" : ""}`} key={day.date}>
          <header>
            <strong>{dayLabel(day.date, day.weekday, props.today)}</strong>
            {day.busy && <span class="tiny">busy day</span>}
          </header>
          {(["lunch", "dinner"] as const).map((type) => (
            <SlotRow
              type={type}
              slot={day[type]}
              preview={!!preview}
              busy={busy}
              onReroll={() => reroll(day.date, type)}
              onOpen={() => setSlotFor({ date: day.date, type, dayLabel: dayLabel(day.date, day.weekday, props.today), current: day[type] })}
              drag={dragFor(day.date, type, day[type])}
            />
          ))}
        </section>
      ))}

      <div class="week-actions">
        {preview ? (
          <>
            <button class="btn ghost" disabled={busy} onClick={() => setPreview(null)}>Discard</button>
            <button class="btn ghost" disabled={busy} onClick={randomize}>
              <IconShuffle size={18} /> Reshuffle
            </button>
            <button class="btn primary" disabled={busy || newCount === 0} onClick={save}>
              <IconCheck size={18} /> Save {newCount || ""}
            </button>
          </>
        ) : past ? null : (
          <>
            <button class="btn primary wide" disabled={busy || !weekDays} onClick={randomize}>
              <IconShuffle size={18} /> {busy ? "Working…" : "Randomize lunches & dinners"}
            </button>
            <button
              class="btn wide"
              disabled={busy || !weekDays}
              onClick={() => run(async () => props.notify(addedMessage(await groceries.addWeek(offset))))}
            >
              <IconCart size={18} /> Add {offset === 0 ? "this week" : offset === 1 ? "next week" : "that week"} to groceries
            </button>
          </>
        )}
      </div>
      {!preview && hasMeals && <p class="hint">Press and hold a meal to drag it to another day.</p>}
      {drag.view && (
        <div class="slot-ghost" style={{ left: `${drag.view.x}px`, top: `${drag.view.y}px` }} aria-hidden="true">
          {drag.view.name}
        </div>
      )}
      {preview && <p class="hint">Fills open slots from your saved recipes: leftovers become next-day lunches, proteins rotate, recent meals are avoided.</p>}
      <SlotSheet
        target={slotFor}
        onClose={() => setSlotFor(null)}
        onDone={slotDone}
        onNewRecipe={(t) => {
          setSlotFor(null);
          setNewFor(t);
        }}
      />
      <AddRecipe
        open={!!newFor}
        plan={newFor ? { date: newFor.date, entryType: newFor.type, label: `${newFor.dayLabel} ${newFor.type}` } : undefined}
        onClose={() => setNewFor(null)}
        onSaved={(_res, title) => newFor && slotDone(`${title} for ${newFor.dayLabel} ${newFor.type}`)}
      />
    </div>
  );
}
