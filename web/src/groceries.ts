// The grocery list on this phone: the last copy from the server (kept for offline use), plus changes
// made here that haven't reached the server yet. Changes show instantly and are sent in order; if the
// phone is offline (say, at the back of the store), they wait and go out when it's back online.
// While the list is on screen it checks the server every few seconds for the other phone's changes.

import { useEffect, useState } from "preact/hooks";
import { api, storageGet, storageSet, type GroceryAddResult, type GroceryItem, type GroceryOp, type GroceryState } from "./api";

const STATE_KEY = "dishdeck.groceries";
const QUEUE_KEY = "dishdeck.groceryQueue";
const SKIP_KEY = "dishdeck.grocerySkipOnHand";
const POLL_MS = 4_000;
const RETRY_MS = 6_000;

function load<T>(key: string, fallback: T): T {
  try {
    const raw = storageGet(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

let server: GroceryState | null = load<GroceryState | null>(STATE_KEY, null);
let queue: GroceryOp[] = load<GroceryOp[]>(QUEUE_KEY, []);
let offline = false;
let sending: Promise<void> | null = null;
let ai = false;
let skipOnHand = storageGet(SKIP_KEY) !== "off";
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((l) => l());
const save = () => {
  storageSet(STATE_KEY, server ? JSON.stringify(server) : null);
  storageSet(QUEUE_KEY, queue.length ? JSON.stringify(queue) : null);
};

const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

/** The server's list with this phone's unsent changes applied on top (a best guess until the server answers). */
function view(): GroceryState | null {
  if (!server) return queue.length ? apply({ rev: 0, aisles: [], items: [] }, queue) : null;
  return queue.length ? apply(server, queue) : server;
}

function apply(base: GroceryState, ops: GroceryOp[]): GroceryState {
  let items = base.items.map((i) => ({ ...i }));
  let aisles = base.aisles;
  const now = Date.now();
  for (const op of ops) {
    const item = "item" in op ? items.find((i) => i.id === op.item) : undefined;
    switch (op.type) {
      case "add":
        items.push({ id: op.item ?? op.id, name: op.text, sources: [], aisle: op.aisle ?? "Other", checked: false, addedAt: now, pending: true } as GroceryItem);
        break;
      case "check":
        if (item) Object.assign(item, { checked: op.checked, checkedAt: op.checked ? now : undefined });
        break;
      case "move":
        if (item) item.aisle = op.aisle;
        break;
      case "edit":
        if (item) Object.assign(item, { name: op.name, amount: op.amount || undefined });
        break;
      case "remove":
        items = items.filter((i) => i.id !== op.item);
        break;
      case "clear":
        items = op.which === "all" ? [] : items.filter((i) => !i.checked);
        break;
      case "order":
        aisles = [...new Set([...op.aisles, ...aisles])];
        break;
    }
  }
  return { ...base, aisles, items };
}

/** Send queued changes (one batch at a time, in order). */
function flush(): Promise<void> {
  if (sending) return sending;
  if (!queue.length) return Promise.resolve();
  const batch = queue.slice();
  sending = api.groceries
    .ops(batch, ai)
    .then((state) => {
      queue = queue.slice(batch.length);
      server = state;
      offline = false;
    })
    .catch(() => {
      offline = true;
      setTimeout(() => void flush(), RETRY_MS);
    })
    .finally(() => {
      sending = null;
      save();
      emit();
      if (queue.length && !offline) void flush();
    });
  return sending;
}

/** Fetch the latest list if it changed (skipped while changes are waiting to be sent). */
async function refresh(): Promise<void> {
  if (queue.length) return flush();
  try {
    const res = await api.groceries.get(server?.rev);
    offline = false;
    if (!("unchanged" in res) && !queue.length) {
      server = res;
      save();
    }
  } catch {
    offline = true;
  }
  emit();
}

type NewOp = GroceryOp extends unknown ? (GroceryOp extends infer T ? (T extends GroceryOp ? Omit<T, "id"> : never) : never) : never;

export const groceries = {
  change(op: NewOp) {
    queue.push({ ...op, id: newId() } as GroceryOp);
    save();
    emit();
    void flush();
  },
  add(text: string) {
    groceries.change({ type: "add", text: text.trim(), item: newId() });
  },
  /** Add a recipe's ingredients (needs a connection). */
  async addRecipe(title: string, lines: string[]): Promise<GroceryAddResult> {
    await flush();
    const res = await api.groceries.lines({ title, lines, skipOnHand, ai });
    server = res.state;
    save();
    emit();
    return res.result;
  },
  /** Add every recipe planned for the next 7 days (needs a connection). */
  async addWeek(): Promise<GroceryAddResult> {
    await flush();
    const res = await api.groceries.week({ skipOnHand, ai });
    server = res.state;
    save();
    emit();
    return res.result;
  },
  setAi(on: boolean) {
    ai = on;
  },
  get skipOnHand() {
    return skipOnHand;
  },
  setSkipOnHand(on: boolean) {
    skipOnHand = on;
    storageSet(SKIP_KEY, on ? null : "off");
    emit();
  },
  refresh,
};

/** "Added 6 to groceries (2 combined) · left out 3 you have" */
export function addedMessage(r: GroceryAddResult): string {
  if (r.meals === 0 && r.alreadyAdded) return "This week's meals are already on the list";
  if (r.meals === 0) return "Nothing planned in the next 7 days";
  const n = r.added + r.merged;
  const parts = [
    n ? `Added ${n} item${n === 1 ? "" : "s"} to groceries${r.merged ? ` (${r.merged} combined with what's there)` : ""}` : "Nothing new to add",
    r.skipped.length ? `left out ${r.skipped.length} you have` : "",
    r.alreadyAdded ? `${r.alreadyAdded} meal${r.alreadyAdded === 1 ? " was" : "s were"} already on the list` : "",
  ];
  return parts.filter(Boolean).join(" · ");
}

/** The list for a component, kept fresh while it's on screen (pass poll = false to only listen). */
export function useGroceries(poll = true) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const l = () => setTick((t) => t + 1);
    listeners.add(l);
    if (!poll) return () => void listeners.delete(l);
    void refresh();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, POLL_MS);
    const back = () => void refresh();
    window.addEventListener("online", back);
    document.addEventListener("visibilitychange", back);
    return () => {
      listeners.delete(l);
      clearInterval(timer);
      window.removeEventListener("online", back);
      document.removeEventListener("visibilitychange", back);
    };
  }, [poll]);
  return { state: view(), offline, pending: queue.length, skipOnHand };
}
