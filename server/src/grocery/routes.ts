// Grocery list API (household only: guests are kept out by the access hook in app.ts).
//   GET  /api/groceries?rev=N   the list, or { unchanged: true } when nothing changed since rev N
//   POST /api/groceries/ops     queued changes from a phone (checks, typed items, moves, edits, ...)
//   POST /api/groceries/lines   a recipe's ingredient lines
//   POST /api/groceries/week    every recipe planned for the next 7 days (or one plan week)

import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Service } from "../service.js";
import type { AiRecipes } from "../sources/ai.js";
import type { GroceryAddResponse, GroceryState } from "../types.js";
import { withTimeout } from "../util.js";
import { AISLES } from "./aisles.js";
import type { GroceryList } from "./list.js";

const id = z.string().min(1).max(100);
const opSchema = z.discriminatedUnion("type", [
  z.object({ id, type: z.literal("add"), text: z.string().min(1).max(300), aisle: z.string().max(60).optional(), item: id.optional() }),
  z.object({ id, type: z.literal("check"), item: id, checked: z.boolean() }),
  z.object({ id, type: z.literal("move"), item: id, aisle: z.string().max(60) }),
  z.object({ id, type: z.literal("edit"), item: id, name: z.string().min(1).max(200), amount: z.string().max(60).optional() }),
  z.object({ id, type: z.literal("remove"), item: id }),
  z.object({ id, type: z.literal("clear"), which: z.enum(["checked", "all"]) }),
  z.object({ id, type: z.literal("order"), aisles: z.array(z.string().max(60)).max(40) }),
]);

const opsSchema = z.object({ ops: z.array(opSchema).max(500), ai: z.boolean().default(false) });
const linesSchema = z.object({
  title: z.string().max(200).optional(),
  lines: z.array(z.string().max(300)).min(1).max(120),
  skipOnHand: z.boolean().default(true),
  ai: z.boolean().default(false),
});
const weekSchema = z.object({
  skipOnHand: z.boolean().default(true),
  ai: z.boolean().default(false),
  /** A plan week (0 = current, 1 = next, ...); without it, the next 7 days. */
  offset: z.number().int().min(0).max(8).optional(),
});

/** How long a request waits for AI to sort unknown items; later answers still land (phones see them on their next check). */
const AI_WAIT_MS = 8_000;

export function registerGroceries(
  app: FastifyInstance,
  deps: { list: GroceryList; service: Service; ai?: AiRecipes; staples: string[]; warn: (m: string) => void },
) {
  const { list, service } = deps;

  const sortUnknown = async (ai: boolean) => {
    if (!ai || !deps.ai) return;
    const names = list.unsorted();
    if (!names.length) return;
    const work = deps.ai
      .sortAisles(names, AISLES)
      .then((picks) => list.rememberAi(picks))
      .catch((err) => {
        deps.warn(`AI couldn't sort grocery items: ${err instanceof Error ? err.message : err}`);
        return 0;
      });
    await withTimeout(work, AI_WAIT_MS, () => 0);
  };

  /** Skip anything Mealie marks as on hand (if Mealie can't be reached, skip nothing). */
  const onHand = async (skip: boolean) => {
    if (!skip) return undefined;
    const foods = await service.onHandFoods().catch(() => undefined);
    if (!foods?.matcher.size) return undefined;
    return (line: string) => foods.matcher.check([line]).have > 0;
  };

  app.get("/api/groceries", async (req): Promise<GroceryState | { rev: number; unchanged: true }> => {
    const since = Number((req.query as { rev?: string } | undefined)?.rev);
    const rev = list.rev();
    if (Number.isFinite(since) && since === rev) return { rev, unchanged: true };
    return list.state();
  });

  app.post("/api/groceries/ops", async (req): Promise<GroceryState> => {
    const body = opsSchema.parse(req.body);
    list.apply(body.ops);
    if (body.ops.some((o) => o.type === "add")) await sortUnknown(body.ai);
    return list.state();
  });

  app.post("/api/groceries/lines", async (req): Promise<GroceryAddResponse> => {
    const body = linesSchema.parse(req.body);
    const result = list.addLines(body.lines, { source: body.title, staples: body.skipOnHand ? deps.staples : undefined, onHand: await onHand(body.skipOnHand) });
    await sortUnknown(body.ai);
    return { result, state: list.state() };
  });

  app.post("/api/groceries/week", async (req): Promise<GroceryAddResponse> => {
    const body = weekSchema.parse(req.body ?? {});
    const meals = await service.plannedMeals(body.offset);
    const already = list.added(meals.map((m) => m.ref));
    const todo = meals.filter((m) => !already.has(m.ref));
    const check = await onHand(body.skipOnHand);
    const result = { added: 0, merged: 0, skipped: [] as string[], meals: todo.length, alreadyAdded: meals.length - todo.length };
    for (const meal of todo) {
      const r = list.addLines(meal.lines, { source: meal.title, staples: body.skipOnHand ? deps.staples : undefined, onHand: check });
      result.added += r.added;
      result.merged += r.merged;
      result.skipped.push(...r.skipped);
    }
    list.markAdded(todo.map((m) => m.ref));
    result.skipped = [...new Set(result.skipped)];
    await sortUnknown(body.ai);
    return { result, state: list.state() };
  });
}
