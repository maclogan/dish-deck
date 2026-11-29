import { useEffect, useState } from "preact/hooks";
import type { Card } from "../api";
import { addedMessage, groceries } from "../groceries";
import { kitchen, untilText, useKitchen } from "../kitchen";
import { canonicalWords } from "../text";
import { IconBook, IconCalendar, IconCart, IconCheck, IconExternal, IconImage, IconMonitor, IconX } from "../icons";
import { OnHandBadge, RecipeImage } from "./CardFace";
import { Sheet } from "./Sheet";
import type { Action } from "./Deck";

export function DetailSheet(props: {
  card: Card | null;
  onClose: () => void;
  onAction: (card: Card, action: Action) => void;
  /** Browsing the recipe book: there's nothing to skip, so hide that button. */
  hideSkip?: boolean;
}) {
  const { card } = props;
  const missing = new Set((card?.onHand?.missing ?? []).map(canonicalWords));
  const isMissing = (line: string) => [...missing].some((m) => m && canonicalWords(line).includes(m));
  const [shop, setShop] = useState<{ busy?: boolean; done?: string; error?: string }>({});
  useEffect(() => setShop({}), [card?.key]);

  // "Show in kitchen" (saved recipes only: the Nest Hub reads them from Mealie).
  const { enabled: kitchenOn, status: kitchenNow } = useKitchen(!!card);
  const [kitchenBusy, setKitchenBusy] = useState(false);
  const [kitchenError, setKitchenError] = useState<string | null>(null);
  useEffect(() => setKitchenError(null), [card?.key]);
  const slug = card?.mealie?.slug;
  const onDisplay = !!slug && !!kitchenNow?.showing && kitchenNow.recipe === slug;
  const toggleKitchen = async () => {
    setKitchenBusy(true);
    setKitchenError(null);
    try {
      await (onDisplay ? kitchen.hide() : kitchen.show(slug));
    } catch (err) {
      setKitchenError(err instanceof Error ? err.message : "Couldn't reach the kitchen display");
    } finally {
      setKitchenBusy(false);
    }
  };
  const addToList = async () => {
    if (!card) return;
    setShop({ busy: true });
    try {
      setShop({ done: addedMessage(await groceries.addRecipe(card.title, card.ingredients)) });
    } catch (err) {
      setShop({ error: err instanceof Error ? err.message : "Couldn't add to groceries" });
    }
  };

  return (
    <Sheet open={!!card} title={card?.title} onClose={props.onClose}>
      {card && (
        <div class="detail">
          <div class="detail-image">
            <RecipeImage card={card} lazy={false} />
            {card.imageCredit && (
              <a class="photo-credit" href={card.imageCredit.url} target="_blank" rel="noreferrer">
                {card.imageCredit.text}
              </a>
            )}
          </div>
          {card.nativeName && <p class="native-name" lang="und">{card.nativeName}</p>}
          <div class="chips">
            {card.cuisine && <span class="chip">{card.cuisine}</span>}
            {card.region && card.region !== card.cuisine && <span class="chip">{card.region}</span>}
            {card.category && <span class="chip">{card.category}</span>}
            {card.totalMinutes ? <span class="chip">{card.totalMinutes} min</span> : null}
            {card.servings ? <span class="chip">Serves {card.servings}</span> : null}
            <OnHandBadge card={card} />
          </div>
          {card.description && <p>{card.description}</p>}
          {card.nutrition && (
            <p class="nutrition">
              {[
                card.nutrition.calories !== undefined && `${card.nutrition.calories} kcal`,
                card.nutrition.protein !== undefined && `${card.nutrition.protein}g protein`,
                card.nutrition.carbs !== undefined && `${card.nutrition.carbs}g carbs`,
                card.nutrition.fat !== undefined && `${card.nutrition.fat}g fat`,
                card.nutrition.fiber !== undefined && `${card.nutrition.fiber}g fiber`,
              ]
                .filter(Boolean)
                .join(" · ")}
              <span> per serving{card.source === "ai" ? " (estimated)" : ""}</span>
            </p>
          )}

          <h4>Ingredients</h4>
          <ul class="ingredients">
            {card.ingredients.map((i) => (
              <li class={isMissing(i) ? "missing" : ""}>{i}</li>
            ))}
          </ul>
          {card.onHand && card.onHand.missing.length > 0 && (
            <p class="tiny">Highlighted items aren't marked on hand in Mealie.</p>
          )}
          {kitchenOn && slug && (
            <div class="add-groceries">
              <button type="button" class="btn ghost" disabled={kitchenBusy} onClick={toggleKitchen}>
                {onDisplay ? <IconImage size={18} /> : <IconMonitor size={18} />}
                {kitchenBusy ? "One moment…" : onDisplay ? "Back to photos" : "Show in kitchen"}
              </button>
              {(onDisplay || kitchenError) && <p class={`small-note ${kitchenError ? "pass-error" : ""}`}>{kitchenError ?? untilText(kitchenNow)}</p>}
            </div>
          )}
          {card.ingredients.length > 0 && (
            <div class="add-groceries">
              <button type="button" class="btn ghost" disabled={shop.busy || !!shop.done} onClick={addToList}>
                {shop.done ? <IconCheck size={18} /> : <IconCart size={18} />}
                {shop.busy ? "Adding…" : shop.done ? "On the grocery list" : "Add ingredients to groceries"}
              </button>
              {(shop.done || shop.error) && <p class={`small-note ${shop.error ? "pass-error" : ""}`}>{shop.done ?? shop.error}</p>}
            </div>
          )}

          <h4>Steps</h4>
          <ol class="steps">
            {card.instructions.map((s) => (
              <li>{s}</li>
            ))}
          </ol>

          {(card.mealie?.url || card.sourceUrl) && (
            <a class="link" href={card.mealie?.url ?? card.sourceUrl} target="_blank" rel="noreferrer">
              {card.mealie?.url ? "Open in Mealie" : card.site ? `View on ${card.site}` : "Original recipe"} <IconExternal size={14} />
            </a>
          )}

          <div class="detail-actions">
            {!props.hideSkip && (
              <button class="btn ghost" onClick={() => props.onAction(card, "skip")}>
                <IconX size={18} /> Skip
              </button>
            )}
            {card.source !== "mealie" && (
              <button class="btn sage" onClick={() => props.onAction(card, "book")}>
                <IconBook size={18} /> Save
              </button>
            )}
            <button class="btn amber" onClick={() => props.onAction(card, "plan")}>
              <IconCalendar size={18} /> Plan it
            </button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
