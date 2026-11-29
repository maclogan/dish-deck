// "Show in kitchen": put the kitchen display on the Nest Hub (via Home Assistant), or send it back to photos.
// Shared by the recipe card and This week, so both buttons agree on what's showing.

import { useEffect, useState } from "preact/hooks";
import { api, type KitchenStatus } from "./api";

let enabled = false;
let status: KitchenStatus | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

async function refresh() {
  if (!enabled) return;
  try {
    status = await api.kitchen.status();
  } catch {
    status = null;
  }
  emit();
}

export const kitchen = {
  setEnabled(on: boolean) {
    if (on === enabled) return;
    enabled = on;
    status = null;
    emit();
    if (on && listeners.size) void refresh();
  },
  /** Show a saved recipe (Mealie slug), or the planned meal when there's none. */
  async show(slug?: string) {
    status = await api.kitchen.show(slug);
    emit();
  },
  async hide() {
    status = await api.kitchen.hide();
    emit();
  },
};

/** "On the kitchen display until 7:30" */
export function untilText(s: KitchenStatus | null): string {
  if (!s?.until) return "On the kitchen display";
  const t = new Date(s.until);
  return Number.isNaN(t.getTime())
    ? "On the kitchen display"
    : `On the kitchen display until ${t.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}

let timer: ReturnType<typeof setInterval> | undefined;

/** Whether the button should show, and what's on the display now (one shared check a minute while in use). */
export function useKitchen(active = true) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const l = () => setTick((t) => t + 1);
    listeners.add(l);
    void refresh();
    timer ??= setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 60_000);
    return () => {
      listeners.delete(l);
      if (!listeners.size && timer) {
        clearInterval(timer);
        timer = undefined;
      }
    };
  }, [active]);
  return { enabled, status };
}
