import { useEffect, useState } from "preact/hooks";
import type { GroceryItem } from "../api";
import { addedMessage, groceries, useGroceries } from "../groceries";
import { IconCalendar, IconCheck, IconDown, IconMore, IconPlus, IconTrash, IconUp } from "../icons";
import { Sheet } from "./Sheet";

function ItemRow(props: { item: GroceryItem; onEdit: () => void }) {
  const { item } = props;
  const toggle = () => groceries.change({ type: "check", item: item.id, checked: !item.checked });
  const extra = [item.note, item.sources.length ? `for ${item.sources.join(", ")}` : ""].filter(Boolean).join(" · ");
  return (
    <li class={`grocery-item ${item.checked ? "done" : ""}`}>
      <button type="button" class="grocery-hit" onClick={toggle} aria-pressed={item.checked}>
        <span class="grocery-check" aria-hidden="true">{item.checked && <IconCheck size={16} />}</span>
        <span class="grocery-text">
          <span class="grocery-line">
            <span class="grocery-name">{item.name}</span>
            {item.amount && <span class="grocery-amount">{item.amount}</span>}
          </span>
          {extra && !item.checked && <span class="grocery-extra">{extra}</span>}
        </span>
      </button>
      {!item.checked && (
        <button type="button" class="grocery-more" aria-label={`Edit ${item.name}`} onClick={props.onEdit}>
          <IconMore size={18} />
        </button>
      )}
    </li>
  );
}

function EditSheet(props: { item: GroceryItem | null; aisles: string[]; onClose: () => void }) {
  const { item } = props;
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  useEffect(() => {
    setName(item?.name ?? "");
    setAmount(item?.amount ?? "");
  }, [item?.id]);

  const save = (e: Event) => {
    e.preventDefault();
    if (!item || !name.trim()) return;
    if (name.trim() !== item.name || amount.trim() !== (item.amount ?? "")) {
      groceries.change({ type: "edit", item: item.id, name: name.trim(), amount: amount.trim() || undefined });
    }
    props.onClose();
  };

  return (
    <Sheet open={!!item} title={item?.name} onClose={props.onClose}>
      {item && (
        <form class="grocery-edit" onSubmit={save}>
          <label>
            <span>Item</span>
            <input value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
          </label>
          <label>
            <span>Amount</span>
            <input value={amount} placeholder="e.g. 2 lb" onInput={(e) => setAmount((e.target as HTMLInputElement).value)} />
          </label>
          {item.sources.length > 0 && <p class="small-note">For {item.sources.join(", ")}</p>}
          <button class="btn primary wide" type="submit">Save</button>

          <h4>Aisle</h4>
          <p class="small-note">Moving it is remembered: next time it goes on the list, it lands here.</p>
          <div class="chip-wrap">
            {props.aisles.map((a) => (
              <button
                type="button"
                class={`chip chip-btn ${a === item.aisle ? "on" : ""}`}
                onClick={() => {
                  if (a !== item.aisle) groceries.change({ type: "move", item: item.id, aisle: a });
                  props.onClose();
                }}
              >
                {a}
              </button>
            ))}
          </div>

          <button
            type="button"
            class="btn ghost wide danger"
            onClick={() => {
              groceries.change({ type: "remove", item: item.id });
              props.onClose();
            }}
          >
            <IconTrash size={18} /> Remove from list
          </button>
        </form>
      )}
    </Sheet>
  );
}

function MenuSheet(props: { open: boolean; aisles: string[]; checkedCount: number; total: number; onClose: () => void }) {
  const [confirmAll, setConfirmAll] = useState(false);
  const [skip, setSkip] = useState(groceries.skipOnHand);
  useEffect(() => setConfirmAll(false), [props.open]);
  const move = (i: number, by: number) => {
    const next = props.aisles.slice();
    const [a] = next.splice(i, 1);
    next.splice(i + by, 0, a!);
    groceries.change({ type: "order", aisles: next });
  };
  return (
    <Sheet open={props.open} title="Grocery list" onClose={props.onClose}>
      <div class="grocery-menu">
        <label class="toggle">
          <input
            type="checkbox"
            checked={skip}
            onChange={(e) => {
              const on = (e.target as HTMLInputElement).checked;
              setSkip(on);
              groceries.setSkipOnHand(on);
            }}
          />
          <span class="switch" />
          <span>Leave out staples and what's on hand</span>
        </label>
        <p class="small-note">When adding recipes: skips salt, oil and the like, and foods marked on hand in Mealie.</p>

        <div class="grocery-menu-actions">
          <button
            type="button"
            class="btn"
            disabled={!props.checkedCount}
            onClick={() => {
              groceries.change({ type: "clear", which: "checked" });
              props.onClose();
            }}
          >
            Clear {props.checkedCount || ""} checked
          </button>
          <button
            type="button"
            class={`btn ${confirmAll ? "primary" : ""}`}
            disabled={!props.total}
            onClick={() => {
              if (!confirmAll) return setConfirmAll(true);
              groceries.change({ type: "clear", which: "all" });
              props.onClose();
            }}
          >
            <IconTrash size={18} /> {confirmAll ? "Tap again to clear everything" : "Clear the whole list"}
          </button>
        </div>

        <h4>Aisle order</h4>
        <p class="small-note">Put the aisles in the order you walk your store.</p>
        <ol class="aisle-order">
          {props.aisles.map((a, i) => (
            <li key={a}>
              <span>{a}</span>
              <button type="button" class="icon-btn" aria-label={`Move ${a} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                <IconUp size={18} />
              </button>
              <button type="button" class="icon-btn" aria-label={`Move ${a} down`} disabled={i === props.aisles.length - 1} onClick={() => move(i, 1)}>
                <IconDown size={18} />
              </button>
            </li>
          ))}
        </ol>
      </div>
    </Sheet>
  );
}

export function Groceries(props: { notify: (message: string, link?: string, error?: boolean) => void }) {
  const { state, offline, pending } = useGroceries();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<GroceryItem | null>(null);
  const [menu, setMenu] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);

  const items = state?.items ?? [];
  const aisles = state?.aisles ?? [];
  const toGet = items.filter((i) => !i.checked);
  const inCart = items.filter((i) => i.checked).sort((a, b) => (b.checkedAt ?? 0) - (a.checkedAt ?? 0));
  const byAisle = [...aisles, ...new Set(toGet.map((i) => i.aisle).filter((a) => !aisles.includes(a)))]
    .map((aisle) => ({ aisle, items: toGet.filter((i) => i.aisle === aisle) }))
    .filter((g) => g.items.length);

  const submit = (e: Event) => {
    e.preventDefault();
    if (!text.trim()) return;
    groceries.add(text);
    setText("");
  };

  const addWeek = async () => {
    setBusy(true);
    try {
      props.notify(addedMessage(await groceries.addWeek()));
    } catch (err) {
      props.notify(err instanceof Error ? err.message : "Couldn't add this week's meals", undefined, true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="groceries">
      <div class="week-head">
        <h2>
          Groceries {toGet.length > 0 && <span class="grocery-count">{toGet.length} to get</span>}
        </h2>
        <button type="button" class="icon-btn" aria-label="List options" onClick={() => setMenu(true)}>
          <IconMore size={18} />
        </button>
      </div>

      {offline && pending > 0 && (
        <p class="grocery-offline" role="status">
          Offline: {pending} change{pending === 1 ? "" : "s"} will sync when you're back online.
        </p>
      )}

      <form class="grocery-add" onSubmit={submit}>
        <input
          type="text"
          enterKeyHint="done"
          placeholder="Add an item, e.g. 2 lb ground beef"
          value={text}
          onInput={(e) => setText((e.target as HTMLInputElement).value)}
          aria-label="Add an item"
        />
        <button class="icon-btn add" type="submit" aria-label="Add" disabled={!text.trim()}>
          <IconPlus size={20} />
        </button>
      </form>

      <button type="button" class="btn wide" disabled={busy} onClick={addWeek}>
        <IconCalendar size={18} /> {busy ? "Adding…" : "Add this week's meals"}
      </button>

      {!state && <div class="empty"><div class="spinner" /></div>}

      {state && !items.length && (
        <div class="empty">
          <p>The list is empty.</p>
          <p class="small-note">Add this week's meals, add ingredients from any recipe, or type items above.</p>
        </div>
      )}

      {byAisle.map((g) => (
        <section class="grocery-aisle" key={g.aisle}>
          <h3>
            {g.aisle} <span>{g.items.length}</span>
          </h3>
          <ul>
            {g.items.map((i) => (
              <ItemRow key={i.id} item={i} onEdit={() => setEditing(i)} />
            ))}
          </ul>
        </section>
      ))}

      {state && items.length > 0 && !toGet.length && <p class="grocery-done">Everything's in the cart.</p>}

      {inCart.length > 0 && (
        <section class="grocery-aisle cart">
          <h3>
            <button type="button" class="link-btn plain" onClick={() => setCartOpen(!cartOpen)} aria-expanded={cartOpen}>
              In the cart <span>{inCart.length}</span>
            </button>
            <button type="button" class="link-btn" onClick={() => groceries.change({ type: "clear", which: "checked" })}>
              Clear
            </button>
          </h3>
          {(cartOpen || !toGet.length) && (
            <ul>
              {inCart.map((i) => (
                <ItemRow key={i.id} item={i} onEdit={() => setEditing(i)} />
              ))}
            </ul>
          )}
        </section>
      )}

      <EditSheet item={editing} aisles={aisles} onClose={() => setEditing(null)} />
      <MenuSheet open={menu} aisles={aisles} checkedCount={inCart.length} total={items.length} onClose={() => setMenu(false)} />
    </div>
  );
}
