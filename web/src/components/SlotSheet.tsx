import { useEffect, useState } from "preact/hooks";
import { api, type BookRecipe, type MealType, type Proposal } from "../api";
import { IconBook, IconClock, IconPlus, IconSearch, IconTrash } from "../icons";
import { RecipeImage } from "./CardFace";
import { Sheet } from "./Sheet";

export interface SlotTarget {
  date: string;
  type: MealType;
  /** "Mon 30" */
  dayLabel: string;
  current: Proposal;
}

type Tab = "recipes" | "text";

/** Quick notes for nights without a recipe. */
const QUICK = ["Leftovers", "Eat out", "Takeout", "Pizza night", "Fend for yourself"];

// The recipe list is loaded once per visit and shared by every slot.
let bookCache: BookRecipe[] | null = null;

const words = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").split(/[^a-z0-9]+/).filter(Boolean);

/**
 * Tap a lunch or dinner on This week: pick a saved recipe (searchable), add a new one (link or typed),
 * or just write something ("Pizza night"). Whatever's in the slot is replaced.
 */
export function SlotSheet(props: {
  target: SlotTarget | null;
  onClose: () => void;
  /** The slot changed: refresh the week and say so. */
  onDone: (message: string) => void;
  /** Open "Add a recipe" for this slot. */
  onNewRecipe: (target: SlotTarget) => void;
}) {
  const { target } = props;
  const [tab, setTab] = useState<Tab>("recipes");
  const [query, setQuery] = useState("");
  const [text, setText] = useState("");
  const [book, setBook] = useState<BookRecipe[] | null>(bookCache);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    setTab("recipes");
    setQuery("");
    setError(null);
    setBusy(false);
    setText(target.current.kind === "existing" && !target.current.recipeId ? target.current.name : "");
    api
      .recipes()
      .then((r) => {
        bookCache = r.recipes;
        setBook(r.recipes);
      })
      .catch((e) => !bookCache && setError(e instanceof Error ? e.message : "Couldn't load your recipes"));
  }, [target?.date, target?.type]);

  if (!target) return <Sheet open={false} onClose={props.onClose}>{null}</Sheet>;
  const slotName = `${target.dayLabel} ${target.type}`;
  const hasSomething = target.current.kind !== "empty";

  const set = async (req: { recipeId?: string; title?: string }, message: string) => {
    setBusy(true);
    setError(null);
    try {
      await api.setSlot({ date: target.date, entryType: target.type, ...req });
      props.onDone(message);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't change the plan");
      setBusy(false);
    }
  };

  // Recipes good for this meal first, then the rest; every search word has to match.
  const q = words(query);
  const shown = (book ?? [])
    .filter((r) => r.mealie?.id)
    .filter((r) => {
      if (!q.length) return true;
      const hay = words([r.title, r.cuisine, ...(r.tags ?? [])].filter(Boolean).join(" "));
      return q.every((w) => hay.some((h) => h.startsWith(w)));
    })
    .sort((a, b) => Number(!!b.suits?.includes(target.type)) - Number(!!a.suits?.includes(target.type)) || a.title.localeCompare(b.title));

  return (
    <Sheet open title={slotName.charAt(0).toUpperCase() + slotName.slice(1)} onClose={props.onClose}>
      <div class="slot-sheet">
        {hasSomething && (
          <div class="slot-current">
            <span>
              Now: <strong>{target.current.name}</strong>
            </span>
            <button type="button" class="btn small ghost" disabled={busy} onClick={() => set({}, `Cleared ${slotName}`)}>
              <IconTrash size={16} /> Clear
            </button>
          </div>
        )}

        <div class="segmented" role="tablist">
          <button role="tab" type="button" aria-selected={tab === "recipes"} class={tab === "recipes" ? "on" : ""} onClick={() => setTab("recipes")}>
            Our recipes
          </button>
          <button role="tab" type="button" aria-selected={tab === "text"} class={tab === "text" ? "on" : ""} onClick={() => setTab("text")}>
            Just text
          </button>
        </div>

        {error && <p class="pass-error" role="alert">{error}</p>}

        {tab === "recipes" ? (
          <>
            <label class="mood slot-search">
              <IconSearch size={18} />
              <input
                type="text"
                placeholder="Search our recipes"
                value={query}
                onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
                aria-label="Search our recipes"
              />
            </label>
            <button type="button" class="btn ghost slot-new" onClick={() => props.onNewRecipe(target)}>
              <IconPlus size={18} /> New recipe from a link or typed in
            </button>
            {!book && !error && <div class="empty"><div class="spinner" /></div>}
            {book && !shown.length && <p class="small-note">No saved recipes match “{query}”.</p>}
            <ul class="slot-recipes">
              {shown.slice(0, 60).map((r) => (
                <li key={r.key}>
                  <button type="button" disabled={busy} onClick={() => set({ recipeId: r.mealie!.id }, `${r.title} for ${slotName}`)}>
                    <span class="slot-thumb">
                      <RecipeImage card={r} />
                    </span>
                    <span class="slot-recipe-text">
                      <span class="slot-recipe-name">{r.title}</span>
                      {r.totalMinutes ? (
                        <span class="slot-recipe-meta">
                          <IconClock size={12} /> {r.totalMinutes} min
                        </span>
                      ) : null}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <form
            class="slot-text"
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim()) void set({ title: text.trim() }, `${text.trim()} for ${slotName}`);
            }}
          >
            <div class="grocery-add">
              <input
                type="text"
                enterKeyHint="done"
                maxLength={120}
                placeholder="e.g. Pizza night"
                value={text}
                onInput={(e) => setText((e.target as HTMLInputElement).value)}
                aria-label="What's for this meal"
              />
              <button class="btn primary" type="submit" disabled={busy || !text.trim()}>
                Save
              </button>
            </div>
            <div class="chip-wrap">
              {QUICK.map((t) => (
                <button type="button" class="chip chip-btn" disabled={busy} onClick={() => set({ title: t }, `${t} for ${slotName}`)}>
                  {t}
                </button>
              ))}
            </div>
            <p class="small-note">
              <IconBook size={12} /> Notes show on the week but have no ingredients, so they're skipped when adding a week to groceries.
            </p>
          </form>
        )}
      </div>
    </Sheet>
  );
}
