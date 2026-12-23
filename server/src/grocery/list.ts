// The household's grocery list, kept in the app's SQLite file. Every change arrives as an "op" with an
// id the phone made up, so a phone that was offline can send its queued changes later without any of
// them being applied twice. A revision number tells phones whether anything changed since they last looked.

import type { Store } from "../store.js";
import type { GroceryAddResult as AddResult, GroceryItem, GroceryOp, GroceryState } from "../types.js";
import { AISLES, OTHER, aisleFor, isAisle } from "./aisles.js";
import { type Amount, type ParsedLine, formatAmounts, isStaple, parseLine, parseTyped } from "./parse.js";
import { canonical } from "../util.js";

export const GROCERY_SCHEMA = `
CREATE TABLE IF NOT EXISTS grocery_items (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  amounts TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '[]',
  sources TEXT NOT NULL DEFAULT '[]',
  aisle TEXT NOT NULL,
  checked INTEGER NOT NULL DEFAULT 0,
  added_at INTEGER NOT NULL,
  checked_at INTEGER
);
CREATE INDEX IF NOT EXISTS grocery_items_key ON grocery_items(key, checked);
CREATE TABLE IF NOT EXISTS grocery_aisles (
  key TEXT PRIMARY KEY,
  aisle TEXT NOT NULL,
  source TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS grocery_ops (
  id TEXT PRIMARY KEY,
  at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS grocery_added (
  ref TEXT PRIMARY KEY,
  at INTEGER NOT NULL
);
`;

interface Row {
  id: string;
  key: string;
  name: string;
  amounts: string;
  notes: string;
  sources: string;
  aisle: string;
  checked: number;
  added_at: number;
  checked_at: number | null;
}

const OPS_KEEP_MS = 30 * 86400_000;
const uniq = <T>(xs: T[]) => [...new Set(xs)];

export interface AddOptions {
  /** Recipe the lines are from. */
  source?: string;
  /** Leave out staples (salt, oil, ...) and anything this says is on hand. */
  staples?: string[];
  onHand?: (line: string) => boolean;
}

export class GroceryList {
  constructor(private store: Store, private now: () => number = Date.now) {
    store.db.exec(GROCERY_SCHEMA);
  }

  private get db() {
    return this.store.db;
  }

  rev(): number {
    return Number(this.store.getSetting("grocery.rev") ?? 0);
  }

  private bump() {
    this.store.setSetting("grocery.rev", String(this.rev() + 1));
  }

  aisles(): string[] {
    try {
      const saved = JSON.parse(this.store.getSetting("grocery.aisles") ?? "[]") as string[];
      const known = saved.filter(isAisle);
      return uniq([...known, ...AISLES]);
    } catch {
      return [...AISLES];
    }
  }

  /** Aisles the household (or AI) picked for item names, by matching key. */
  private remembered(): Map<string, string> {
    const rows = this.db.prepare("SELECT key, aisle FROM grocery_aisles").all() as unknown as { key: string; aisle: string }[];
    return new Map(rows.map((r) => [r.key, r.aisle]));
  }

  state(): GroceryState {
    const aisles = this.aisles();
    const order = new Map(aisles.map((a, i) => [a, i]));
    const rows = this.db.prepare("SELECT * FROM grocery_items").all() as unknown as Row[];
    const items = rows.map(toItem).sort((a, b) =>
      a.checked !== b.checked
        ? Number(a.checked) - Number(b.checked)
        : a.checked
          ? (b.checkedAt ?? 0) - (a.checkedAt ?? 0)
          : (order.get(a.aisle) ?? 99) - (order.get(b.aisle) ?? 99) || a.name.localeCompare(b.name),
    );
    return { rev: this.rev(), aisles, items };
  }

  /** Add recipe lines (or typed items). Same item, still unchecked: amounts add up instead of a new row. */
  addLines(lines: string[], opts: AddOptions = {}): AddResult {
    const result: AddResult = { added: 0, merged: 0, skipped: [] };
    const remembered = this.remembered();
    this.tx(() => {
      for (const line of lines) {
        const parsed = parseLine(line);
        if (!parsed) continue;
        if ((opts.staples && isStaple(parsed.key, opts.staples)) || opts.onHand?.(line)) {
          result.skipped.push(parsed.name);
          continue;
        }
        if (this.addParsed(parsed, opts.source, remembered)) result.merged++;
        else result.added++;
      }
      if (result.added || result.merged) this.bump();
    });
    result.skipped = uniq(result.skipped);
    return result;
  }

  /** Returns true when merged into an existing item. */
  private addParsed(p: ParsedLine, source: string | undefined, remembered: Map<string, string>, opts: { id?: string; aisle?: string } = {}): boolean {
    const existing = this.db.prepare("SELECT * FROM grocery_items WHERE key = ? AND checked = 0 LIMIT 1").get(p.key) as Row | undefined;
    if (existing) {
      const amounts = [...(JSON.parse(existing.amounts) as Amount[]), ...(p.amount ? [p.amount] : [])];
      const notes = uniq([...(JSON.parse(existing.notes) as string[]), ...p.notes]).slice(0, 4);
      const sources = uniq([...(JSON.parse(existing.sources) as string[]), ...(source ? [source] : [])]);
      this.db
        .prepare("UPDATE grocery_items SET amounts = ?, notes = ?, sources = ? WHERE id = ?")
        .run(JSON.stringify(amounts), JSON.stringify(notes), JSON.stringify(sources), existing.id);
      return true;
    }
    const aisle = opts.aisle && isAisle(opts.aisle) ? opts.aisle : aisleFor(p, (k) => remembered.get(k)).aisle;
    this.db
      .prepare("INSERT INTO grocery_items (id, key, name, amounts, notes, sources, aisle, checked, added_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)")
      .run(
        opts.id ?? crypto.randomUUID(),
        p.key,
        p.name,
        JSON.stringify(p.amount ? [p.amount] : []),
        JSON.stringify(p.notes),
        JSON.stringify(source ? [source] : []),
        aisle,
        this.now(),
      );
    return false;
  }

  /** Apply changes from a phone, skipping any it already sent. Returns how many were new. */
  apply(ops: GroceryOp[]): number {
    let applied = 0;
    this.tx(() => {
      const seen = this.db.prepare("SELECT 1 FROM grocery_ops WHERE id = ?");
      const mark = this.db.prepare("INSERT INTO grocery_ops (id, at) VALUES (?, ?)");
      for (const op of ops) {
        if (seen.get(op.id)) continue;
        mark.run(op.id, this.now());
        this.applyOne(op);
        applied++;
      }
      if (applied) this.bump();
      this.db.prepare("DELETE FROM grocery_ops WHERE at < ?").run(this.now() - OPS_KEEP_MS);
    });
    return applied;
  }

  private applyOne(op: GroceryOp) {
    const now = this.now();
    switch (op.type) {
      case "add": {
        // Typed by hand: keep the person's words ("diced tomatoes" isn't cut down to "tomatoes").
        const p = parseTyped(op.text);
        if (p) this.addParsed(p, undefined, this.remembered(), { id: op.item, aisle: op.aisle });
        return;
      }
      case "check":
        this.db
          .prepare("UPDATE grocery_items SET checked = ?, checked_at = ? WHERE id = ?")
          .run(op.checked ? 1 : 0, op.checked ? now : null, op.item);
        return;
      case "move": {
        if (!isAisle(op.aisle)) return;
        const row = this.db.prepare("SELECT key FROM grocery_items WHERE id = ?").get(op.item) as { key: string } | undefined;
        if (!row) return;
        this.db.prepare("UPDATE grocery_items SET aisle = ? WHERE id = ?").run(op.aisle, op.item);
        // Remember it: next time this item goes on the list, it lands in the same aisle.
        this.db.prepare("INSERT OR REPLACE INTO grocery_aisles (key, aisle, source, at) VALUES (?, ?, 'user', ?)").run(row.key, op.aisle, now);
        return;
      }
      case "edit": {
        const p = parseTyped(op.name, { amount: false });
        const row = this.db.prepare("SELECT * FROM grocery_items WHERE id = ?").get(op.item) as Row | undefined;
        if (!p || !row) return;
        // The amount is typed on its own ("2 lb", "1 bunch"); read it as if it came before a name.
        const amount = op.amount?.trim() ? parseLine(`${op.amount.trim()} x`)?.amount : undefined;
        const aisle = p.key === row.key ? row.aisle : aisleFor(p, (k) => this.remembered().get(k)).aisle;
        this.db
          .prepare("UPDATE grocery_items SET key = ?, name = ?, amounts = ?, aisle = ? WHERE id = ?")
          .run(p.key, p.name, JSON.stringify(amount ? [amount] : []), aisle, op.item);
        return;
      }
      case "remove":
        this.db.prepare("DELETE FROM grocery_items WHERE id = ?").run(op.item);
        return;
      case "clear":
        if (op.which === "all") {
          this.db.exec("DELETE FROM grocery_items; DELETE FROM grocery_added;");
        } else {
          this.db.prepare("DELETE FROM grocery_items WHERE checked = 1").run();
        }
        return;
      case "order":
        this.store.setSetting("grocery.aisles", JSON.stringify(uniq(op.aisles.filter(isAisle))));
        return;
    }
  }

  /** Names still in "Other" with no remembered aisle: the ones worth asking AI about. */
  unsorted(): string[] {
    const rows = this.db
      .prepare("SELECT DISTINCT i.name AS name FROM grocery_items i LEFT JOIN grocery_aisles a ON a.key = i.key WHERE i.aisle = ? AND i.checked = 0 AND a.key IS NULL")
      .all(OTHER) as unknown as { name: string }[];
    return rows.map((r) => r.name);
  }

  /** Store AI's aisle picks (never over the household's own) and move matching items. */
  rememberAi(picks: { name: string; aisle: string }[]) {
    let moved = 0;
    this.tx(() => {
      for (const pick of picks) {
        if (!isAisle(pick.aisle)) continue;
        // Names come from unsorted(), and every item's key is its name in canonical form.
        const key = canonical(pick.name);
        if (!key) continue;
        this.db.prepare("INSERT OR IGNORE INTO grocery_aisles (key, aisle, source, at) VALUES (?, ?, 'ai', ?)").run(key, pick.aisle, this.now());
        if (pick.aisle === OTHER) continue;
        moved += Number(this.db.prepare("UPDATE grocery_items SET aisle = ? WHERE key = ? AND aisle = ?").run(pick.aisle, key, OTHER).changes);
      }
      if (moved) this.bump();
    });
    return moved;
  }

  /** Which meal plan entries ("date|type|recipeId") are already on the list. */
  added(refs: string[]): Set<string> {
    const q = this.db.prepare("SELECT 1 FROM grocery_added WHERE ref = ?");
    return new Set(refs.filter((r) => q.get(r)));
  }

  markAdded(refs: string[]) {
    const ins = this.db.prepare("INSERT OR IGNORE INTO grocery_added (ref, at) VALUES (?, ?)");
    for (const r of refs) ins.run(r, this.now());
  }

  private tx(fn: () => void) {
    this.db.exec("BEGIN");
    try {
      fn();
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }
}

function toItem(r: Row): GroceryItem {
  const notes = JSON.parse(r.notes) as string[];
  return {
    id: r.id,
    name: r.name,
    amount: formatAmounts(JSON.parse(r.amounts) as Amount[]),
    note: notes.length ? notes.join(", ") : undefined,
    sources: JSON.parse(r.sources) as string[],
    aisle: r.aisle,
    checked: !!r.checked,
    addedAt: r.added_at,
    checkedAt: r.checked_at ?? undefined,
  };
}
