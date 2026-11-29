// "Show in kitchen": asks Home Assistant to put the kitchen display on the Nest Hub (opened on a recipe),
// or to send the Hub back to photos. The scripts and helpers are in the Home Assistant kitchen display
// package (script.kitchen_display_show / _hide, input_boolean.kitchen_display_on, ...).

import type { KitchenStatus } from "./types.js";

export class KitchenDisplayError extends Error {}

const SHOW = "script.kitchen_display_show";
const HIDE = "script.kitchen_display_hide";
const ON = "input_boolean.kitchen_display_on";
const RECIPE = "input_text.kitchen_display_recipe";
const TIMER = "timer.kitchen_display";

export class KitchenDisplay {
  constructor(
    private url: string,
    private token: string,
    private minutes: number,
    private fetcher: typeof fetch = fetch,
  ) {}

  private async call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await this.fetcher(`${this.url}${path}`, {
        method,
        headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new KitchenDisplayError("Couldn't reach Home Assistant");
    }
    if (res.status === 401 || res.status === 403) throw new KitchenDisplayError("Home Assistant didn't accept the token (HOME_ASSISTANT_TOKEN)");
    if (res.status === 404 || res.status === 400) {
      throw new KitchenDisplayError("Home Assistant doesn't have the kitchen display scripts yet (add the kitchen_display package)");
    }
    if (!res.ok) throw new KitchenDisplayError(`Home Assistant answered ${res.status}`);
    return (await res.json().catch(() => ({}))) as T;
  }

  async status(): Promise<KitchenStatus> {
    const state = (id: string) =>
      this.call<{ state: string; attributes?: Record<string, unknown> }>("GET", `/api/states/${id}`).catch((e) => {
        if (e instanceof KitchenDisplayError && /scripts yet/.test(e.message)) return undefined;
        throw e;
      });
    const [on, recipe, timer] = await Promise.all([state(ON), state(RECIPE), state(TIMER)]);
    if (!on) throw new KitchenDisplayError("Home Assistant doesn't have the kitchen display helpers yet (add the kitchen_display package)");
    const showing = on.state === "on";
    const slug = recipe?.state && !["unknown", "unavailable"].includes(recipe.state) ? recipe.state : "";
    const until = typeof timer?.attributes?.finishes_at === "string" ? timer.attributes.finishes_at : undefined;
    return { showing, recipe: showing && slug ? slug : undefined, until: showing ? until : undefined };
  }

  /** Put the display up, opened on `slug` (or the planned meal when empty). */
  async show(slug?: string): Promise<KitchenStatus> {
    await this.call("POST", "/api/services/script/turn_on", {
      entity_id: SHOW,
      variables: { recipe: slug ?? "", minutes: this.minutes },
    });
    return { showing: true, recipe: slug || undefined, until: new Date(Date.now() + this.minutes * 60_000).toISOString() };
  }

  async hide(): Promise<KitchenStatus> {
    await this.call("POST", "/api/services/script/turn_on", { entity_id: HIDE });
    return { showing: false };
  }
}
