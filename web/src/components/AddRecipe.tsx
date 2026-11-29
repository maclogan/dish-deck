import { useEffect, useState } from "preact/hooks";
import { api, type Card, type ImportPreviewResponse, type MealType, type SaveResponse } from "../api";
import { IconBook, IconClock, IconExternal } from "../icons";
import { RecipeImage } from "./CardFace";
import { Sheet } from "./Sheet";

type Mode = "link" | "type";
type Meal = "lunch" | "dinner" | "other";

/** The first web address in shared text (Android often shares "Title https://…" as text). */
export function findUrl(text: string | null | undefined): string | undefined {
  return text?.match(/https?:\/\/\S+/)?.[0]?.replace(/[)\].,;]+$/, "");
}

/** Lines of a pasted list, without bullets or step numbers. */
export function toLines(text: string, steps = false): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*[-•*·]\s*/, ""))
    .map((l) => (steps ? l.replace(/^\s*(?:step\s*)?\d+\s*[.):-]\s*/i, "") : l))
    .map((l) => l.trim())
    .filter(Boolean);
}

const suitsFor = (meals: Meal[]): MealType[] => (meals.includes("other") ? [] : (meals.filter((m) => m !== "other") as MealType[]));

function MealPicker(props: { value: Meal[]; onChange: (v: Meal[]) => void }) {
  const toggle = (m: Meal) => {
    if (m === "other") return props.onChange(["other"]);
    const rest = props.value.filter((x) => x !== "other");
    const next = rest.includes(m) ? rest.filter((x) => x !== m) : [...rest, m];
    props.onChange(next.length ? next : ["dinner"]);
  };
  return (
    <div class="add-field">
      <span>Good for</span>
      <div class="chip-wrap">
        {(["lunch", "dinner", "other"] as Meal[]).map((m) => (
          <button type="button" class={`chip chip-btn ${props.value.includes(m) ? "on" : ""}`} onClick={() => toggle(m)}>
            {m === "lunch" ? "Lunch" : m === "dinner" ? "Dinner" : "Something else (dessert, side…)"}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * "Add a recipe": paste a link (it's read and shown before saving) or type a recipe in.
 * Saved recipes go to Mealie like any other, without the "new to try" tag.
 */
export function AddRecipe(props: {
  open: boolean;
  /** A link shared to the app (Android share sheet). */
  sharedUrl?: string;
  /** Also plan it for this slot (from This week), replacing what's there. */
  plan?: { date: string; entryType: MealType; label: string };
  onClose: () => void;
  onSaved: (res: SaveResponse, title: string) => void;
  /** Open a recipe that's already saved. */
  onOpenExisting?: (slug: string) => void;
}) {
  const [mode, setMode] = useState<Mode>("link");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [meals, setMeals] = useState<Meal[]>(["dinner"]);

  const [url, setUrl] = useState("");
  const [preview, setPreview] = useState<ImportPreviewResponse | null>(null);
  const [title, setTitle] = useState("");

  const [form, setForm] = useState({ title: "", ingredients: "", steps: "", servings: "", minutes: "", image: "", source: "" });
  const set = (k: keyof typeof form) => (e: Event) => setForm({ ...form, [k]: (e.target as HTMLInputElement).value });

  // Start fresh each time it opens (with the shared link, if there is one).
  useEffect(() => {
    if (!props.open) return;
    setError(null);
    setBusy(false);
    setPreview(null);
    setMeals([props.plan?.entryType ?? "dinner"]);
    if (props.sharedUrl) {
      setMode("link");
      setUrl(props.sharedUrl);
      void find(props.sharedUrl);
    }
  }, [props.open, props.sharedUrl]);

  const planFor = () => (props.plan ? { date: props.plan.date, entryType: props.plan.entryType } : undefined);
  const saveLabel = props.plan ? `Save for ${props.plan.label}` : "Save to our recipes";

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  const find = (link = url) =>
    run(async () => {
      setPreview(null);
      const res = await api.previewRecipe(link.trim());
      setPreview(res);
      setTitle(res.card.title);
    });

  const saveLink = () =>
    run(async () => {
      if (!preview) return;
      const card: Card = { ...preview.card, title: title.trim() || preview.card.title };
      props.onSaved(await api.addRecipe({ card, suits: suitsFor(meals), plan: planFor() }), card.title);
    });

  const ingredients = toLines(form.ingredients);
  const steps = toLines(form.steps, true);
  const canType = form.title.trim() && ingredients.length > 0 && steps.length > 0;
  const saveTyped = (e: Event) => {
    e.preventDefault();
    if (!canType) return;
    void run(async () => {
      const num = (s: string) => (s.trim() && Number.isFinite(Number(s)) ? Math.round(Number(s)) : undefined);
      const res = await api.addRecipe({
        manual: {
          title: form.title.trim(),
          ingredients,
          instructions: steps,
          servings: num(form.servings),
          totalMinutes: num(form.minutes),
          image: form.image.trim() || undefined,
          sourceUrl: form.source.trim() || undefined,
        },
        suits: suitsFor(meals),
        plan: planFor(),
      });
      setForm({ title: "", ingredients: "", steps: "", servings: "", minutes: "", image: "", source: "" });
      props.onSaved(res, form.title.trim());
    });
  };

  return (
    <Sheet open={props.open} title={props.plan ? `New recipe for ${props.plan.label}` : "Add a recipe"} onClose={props.onClose}>
      <div class="add-recipe">
        <div class="segmented" role="tablist">
          <button role="tab" type="button" aria-selected={mode === "link"} class={mode === "link" ? "on" : ""} onClick={() => { setMode("link"); setError(null); }}>
            From a link
          </button>
          <button role="tab" type="button" aria-selected={mode === "type"} class={mode === "type" ? "on" : ""} onClick={() => { setMode("type"); setError(null); }}>
            Type it in
          </button>
        </div>

        {error && <p class="pass-error" role="alert">{error}</p>}

        {mode === "link" ? (
          <>
            <form
              class="grocery-add"
              onSubmit={(e) => {
                e.preventDefault();
                if (url.trim()) void find();
              }}
            >
              <input
                type="url"
                inputMode="url"
                enterKeyHint="go"
                placeholder="Paste a recipe link"
                value={url}
                onInput={(e) => setUrl((e.target as HTMLInputElement).value)}
                aria-label="Recipe link"
              />
              <button class="btn primary" type="submit" disabled={busy || !url.trim()}>
                {busy && !preview ? "Reading…" : "Find"}
              </button>
            </form>
            {!preview && !busy && <p class="small-note">Works with most recipe sites. On Android, you can also share a recipe page to Dish Deck from your browser.</p>}

            {preview && (
              <div class="add-preview">
                <div class="add-preview-head">
                  <div class="add-preview-image">
                    <RecipeImage card={preview.card} lazy={false} />
                  </div>
                  <div class="add-preview-facts">
                    {preview.card.site && <span class="chip">{preview.card.site}</span>}
                    {preview.card.totalMinutes ? (
                      <span class="chip">
                        <IconClock size={12} /> {preview.card.totalMinutes} min
                      </span>
                    ) : null}
                    {preview.card.servings ? <span class="chip">Serves {preview.card.servings}</span> : null}
                    <span class="chip">
                      {preview.card.ingredients.length} ingredients · {preview.card.instructions.length} steps
                    </span>
                  </div>
                </div>
                {preview.existing && (
                  <p class="add-existing">
                    Already in your recipes as <strong>{preview.existing.name}</strong>.{" "}
                    {props.onOpenExisting && (
                      <button type="button" class="link-btn" onClick={() => props.onOpenExisting!(preview.existing!.slug)}>
                        Open it
                      </button>
                    )}
                  </p>
                )}
                <label class="add-field">
                  <span>Name</span>
                  <input value={title} onInput={(e) => setTitle((e.target as HTMLInputElement).value)} />
                </label>
                <details class="add-ingredients">
                  <summary>Ingredients</summary>
                  <ul>
                    {preview.card.ingredients.map((i) => (
                      <li>{i}</li>
                    ))}
                  </ul>
                </details>
                <MealPicker value={meals} onChange={setMeals} />
                <button type="button" class="btn primary wide" disabled={busy || (!!preview.existing && !props.plan)} onClick={saveLink}>
                  <IconBook size={18} /> {busy ? "Saving…" : saveLabel}
                </button>
                {preview.card.sourceUrl && (
                  <a class="link" href={preview.card.sourceUrl} target="_blank" rel="noreferrer">
                    Open the page <IconExternal size={14} />
                  </a>
                )}
              </div>
            )}
          </>
        ) : (
          <form class="add-typed" onSubmit={saveTyped}>
            <label class="add-field">
              <span>Name</span>
              <input value={form.title} onInput={set("title")} placeholder="e.g. Mom's chili" />
            </label>
            <label class="add-field">
              <span>Ingredients <em>one per line</em></span>
              <textarea rows={6} value={form.ingredients} onInput={set("ingredients")} placeholder={"2 lb ground beef\n1 onion, diced\n2 cans kidney beans"} />
            </label>
            <label class="add-field">
              <span>Steps <em>one per line</em></span>
              <textarea rows={6} value={form.steps} onInput={set("steps")} placeholder={"Brown the beef with the onion.\nAdd everything else and simmer 1 hour."} />
            </label>
            <div class="add-row">
              <label class="add-field">
                <span>Serves</span>
                <input inputMode="numeric" value={form.servings} onInput={set("servings")} placeholder="4" />
              </label>
              <label class="add-field">
                <span>Total minutes</span>
                <input inputMode="numeric" value={form.minutes} onInput={set("minutes")} placeholder="60" />
              </label>
            </div>
            <MealPicker value={meals} onChange={setMeals} />
            <details class="add-more">
              <summary>Photo and source (optional)</summary>
              <label class="add-field">
                <span>Photo link</span>
                <input type="url" inputMode="url" value={form.image} onInput={set("image")} placeholder="Leave empty to find one automatically" />
              </label>
              <label class="add-field">
                <span>Where it's from</span>
                <input type="url" inputMode="url" value={form.source} onInput={set("source")} placeholder="https://…" />
              </label>
            </details>
            <button class="btn primary wide" type="submit" disabled={busy || !canType}>
              <IconBook size={18} /> {busy ? "Saving…" : saveLabel}
            </button>
          </form>
        )}
      </div>
    </Sheet>
  );
}
