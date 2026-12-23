// Turning recipe ingredient lines into shopping items: "1 1/2 cups chopped onion, divided" ->
// { qty: 1.5, unit: "cup", name: "onion" }, and adding amounts up ("1 lb" + "8 oz" = "1½ lb").

import { canonical, normalize } from "../util.js";

export interface Amount {
  qty: number;
  /** A unit id from UNITS; undefined for plain counts ("2 eggs"). */
  unit?: string;
}

export interface ParsedLine {
  /** What to buy, cleaned up for display: "Yellow onion". */
  name: string;
  /** Matching key: canonical words without prep or size words ("yellow onion"). */
  key: string;
  amount?: Amount;
  /** Useful extras kept from the line: "14 oz", "to taste", "optional". */
  notes: string[];
  /** Words that hint where it's sold, removed from the name: fresh, dried, frozen, canned. */
  form?: "fresh" | "dried" | "frozen" | "canned";
}

type Family = "volume" | "weight" | "other";
interface UnitDef {
  family: Family;
  /** Size in the family's base unit (ml or g); 1 for "other" units, which only add to themselves. */
  base: number;
  one: string;
  many: string;
  words: string[];
}

export const UNITS: Record<string, UnitDef> = {
  tsp: { family: "volume", base: 4.92892, one: "tsp", many: "tsp", words: ["tsp", "tsps", "teaspoon", "teaspoons", "t"] },
  tbsp: { family: "volume", base: 14.7868, one: "tbsp", many: "tbsp", words: ["tbsp", "tbsps", "tbs", "tbl", "tablespoon", "tablespoons"] },
  cup: { family: "volume", base: 236.588, one: "cup", many: "cups", words: ["cup", "cups", "c"] },
  floz: { family: "volume", base: 29.5735, one: "fl oz", many: "fl oz", words: [] },
  pint: { family: "volume", base: 473.176, one: "pint", many: "pints", words: ["pint", "pints", "pt"] },
  quart: { family: "volume", base: 946.353, one: "quart", many: "quarts", words: ["quart", "quarts", "qt"] },
  gallon: { family: "volume", base: 3785.41, one: "gallon", many: "gallons", words: ["gallon", "gallons", "gal"] },
  ml: { family: "volume", base: 1, one: "ml", many: "ml", words: ["ml", "milliliter", "milliliters", "millilitre", "millilitres"] },
  l: { family: "volume", base: 1000, one: "l", many: "l", words: ["l", "liter", "liters", "litre", "litres"] },
  g: { family: "weight", base: 1, one: "g", many: "g", words: ["g", "gram", "grams", "gr"] },
  kg: { family: "weight", base: 1000, one: "kg", many: "kg", words: ["kg", "kilo", "kilos", "kilogram", "kilograms"] },
  oz: { family: "weight", base: 28.3495, one: "oz", many: "oz", words: ["oz", "ounce", "ounces"] },
  lb: { family: "weight", base: 453.592, one: "lb", many: "lb", words: ["lb", "lbs", "pound", "pounds"] },
  clove: { family: "other", base: 1, one: "clove", many: "cloves", words: ["clove", "cloves"] },
  can: { family: "other", base: 1, one: "can", many: "cans", words: ["can", "cans", "tin", "tins"] },
  jar: { family: "other", base: 1, one: "jar", many: "jars", words: ["jar", "jars"] },
  package: { family: "other", base: 1, one: "package", many: "packages", words: ["package", "packages", "pkg", "pkgs", "pack", "packs", "packet", "packets", "envelope", "envelopes"] },
  bag: { family: "other", base: 1, one: "bag", many: "bags", words: ["bag", "bags"] },
  box: { family: "other", base: 1, one: "box", many: "boxes", words: ["box", "boxes"] },
  bottle: { family: "other", base: 1, one: "bottle", many: "bottles", words: ["bottle", "bottles"] },
  bunch: { family: "other", base: 1, one: "bunch", many: "bunches", words: ["bunch", "bunches"] },
  head: { family: "other", base: 1, one: "head", many: "heads", words: ["head", "heads"] },
  stalk: { family: "other", base: 1, one: "stalk", many: "stalks", words: ["stalk", "stalks", "rib", "ribs"] },
  sprig: { family: "other", base: 1, one: "sprig", many: "sprigs", words: ["sprig", "sprigs"] },
  slice: { family: "other", base: 1, one: "slice", many: "slices", words: ["slice", "slices"] },
  stick: { family: "other", base: 1, one: "stick", many: "sticks", words: ["stick", "sticks"] },
  piece: { family: "other", base: 1, one: "piece", many: "pieces", words: ["piece", "pieces", "pc", "pcs"] },
  fillet: { family: "other", base: 1, one: "fillet", many: "fillets", words: ["fillet", "fillets", "filet", "filets"] },
  sheet: { family: "other", base: 1, one: "sheet", many: "sheets", words: ["sheet", "sheets"] },
  block: { family: "other", base: 1, one: "block", many: "blocks", words: ["block", "blocks"] },
  container: { family: "other", base: 1, one: "container", many: "containers", words: ["container", "containers", "carton", "cartons", "tub", "tubs"] },
  ear: { family: "other", base: 1, one: "ear", many: "ears", words: ["ear", "ears"] },
  loaf: { family: "other", base: 1, one: "loaf", many: "loaves", words: ["loaf", "loaves"] },
  handful: { family: "other", base: 1, one: "handful", many: "handfuls", words: ["handful", "handfuls"] },
  pinch: { family: "other", base: 1, one: "pinch", many: "pinches", words: ["pinch", "pinches"] },
  dash: { family: "other", base: 1, one: "dash", many: "dashes", words: ["dash", "dashes"] },
};

const UNIT_WORDS = new Map<string, string>();
for (const [id, u] of Object.entries(UNITS)) for (const w of u.words) UNIT_WORDS.set(w, id);

/** Countable things a recipe names after the food ("3 garlic cloves"): moved into the unit. */
const TRAILING_UNITS = new Set(["clove", "stalk", "sprig", "head", "bunch", "fillet", "slice"]);

const FRACTIONS: Record<string, number> = {
  "½": 1 / 2, "⅓": 1 / 3, "⅔": 2 / 3, "¼": 1 / 4, "¾": 3 / 4, "⅕": 1 / 5, "⅖": 2 / 5, "⅗": 3 / 5, "⅘": 4 / 5,
  "⅙": 1 / 6, "⅚": 5 / 6, "⅛": 1 / 8, "⅜": 3 / 8, "⅝": 5 / 8, "⅞": 7 / 8,
};
const FRACTION_CHARS = Object.keys(FRACTIONS).join("");

/** How to cut something up: never part of what you buy. */
const PREP = new Set([
  "chopped", "minced", "diced", "sliced", "peeled", "seeded", "deseeded", "cubed", "halved", "quartered", "trimmed",
  "rinsed", "drained", "softened", "melted", "beaten", "divided", "julienned", "cored", "pitted", "deveined",
  "finely", "roughly", "coarsely", "thinly", "thickly", "lightly", "loosely", "firmly", "packed", "heaping", "level",
  "about", "approximately", "roughly", "cut", "torn", "smashed", "bruised", "crumbled", "zested", "juiced", "scrubbed",
  "room", "temperature", "chilled", "virgin", "dusting", "frying", "brushing", "greasing", "drizzling", "sprinkling", "toasted", "cooked", "uncooked", "raw", "leftover",
  "large", "medium", "small", "extra", "jumbo", "big", "little", "good", "quality", "best", "plus", "more", "needed",
  "into", "inch", "inches", "cm", "piece", "pieces", "chunk", "chunks", "strip", "strips", "wedge", "wedges", "ring", "rings",
  "for", "serving", "garnish", "optional", "taste", "desired", "as", "if", "such", "like", "preferably", "ideally",
]);
const PACKAGED = new Set(["can", "jar", "package", "bag", "box", "container", "bottle"]);
const SOLD_CUT = new Set(["diced", "chopped", "sliced", "minced", "crushed", "cubed", "halved"]);
const FORMS = { fresh: "fresh", freshly: "fresh", dried: "dried", dry: "dried", frozen: "frozen", canned: "canned", tinned: "canned" } as const;
/** Joining words dropped at the edges of a name ("of flour" -> "flour"). */
const EDGE_WORDS = new Set(["of", "a", "an", "the", "and", "or", "to", "with", "in", "about"]);

const QTY = `(?:\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d*\\.?\\d+\\s*[${FRACTION_CHARS}]?|[${FRACTION_CHARS}])`;
const QTY_RE = new RegExp(`^(${QTY})(?:\\s*(?:-|–|to)\\s*(${QTY}))?\\s*(?:x\\s+)?`, "i");

function parseQty(s: string): number {
  s = s.trim();
  const mixed = /^(\d+)\s+(\d+)\/(\d+)$/.exec(s);
  if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  const frac = /^(\d+)\/(\d+)$/.exec(s);
  if (frac) return Number(frac[1]) / Number(frac[2]);
  const uni = new RegExp(`^(\\d*\\.?\\d*)\\s*([${FRACTION_CHARS}])$`).exec(s);
  if (uni) return Number(uni[1] || 0) + FRACTIONS[uni[2]!]!;
  return Number(s);
}

/** Read the unit at the start of `rest` (case matters for "T" vs "t"). */
function takeUnit(rest: string): { unit?: string; rest: string } {
  const fl = /^(fl\.?\s*oz\.?|fluid\s+ounces?)\b\s*/i.exec(rest);
  if (fl) return { unit: "floz", rest: rest.slice(fl[0].length) };
  const m = /^([A-Za-z]+)\.?(?=\s|$|,|\))\s*/.exec(rest);
  if (!m) return { rest };
  const raw = m[1]!;
  if (raw === "T" || raw === "Tb" || raw === "Tbs") return { unit: "tbsp", rest: rest.slice(m[0].length) };
  const id = UNIT_WORDS.get(raw.toLowerCase());
  // A lone "c", "l", "t" or "g" only counts as a unit when another word follows.
  if (!id || (raw.length === 1 && !/\s\S/.test(rest.slice(raw.length)))) return { rest };
  return { unit: id, rest: rest.slice(m[0].length) };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Parse one ingredient line. Returns undefined for headings and empty lines. */
export function parseLine(line: string): ParsedLine | undefined {
  let text = line.replace(/^[\s•*·\-–]+/, "").replace(/\s+/g, " ").trim();
  if (!text || /:$/.test(text) || /^for the\b/i.test(text)) return undefined;
  const notes: string[] = [];

  // "(14 oz)" and "(optional)": keep sizes as a note, drop the rest.
  text = text.replace(/\(([^)]*)\)/g, (_, inner: string) => {
    const t = inner.trim();
    if (/\d/.test(t) && /\b(oz|ounce|g|gram|ml|lb|pound|inch|in)\b/i.test(t)) notes.push(t.replace(/\.$/, ""));
    else if (/optional/i.test(t)) notes.push("optional");
    return " ";
  });
  // Everything after the first comma is how to prepare it ("onion, finely chopped").
  const comma = text.indexOf(",");
  let tail = "";
  if (comma > 0) {
    tail = text.slice(comma + 1);
    text = text.slice(0, comma);
  }
  for (const phrase of ["to taste", "optional", "for serving", "for garnish", "as needed"]) {
    if (new RegExp(`\\b${phrase}\\b`, "i").test(`${text} ${tail}`)) {
      if (!notes.includes(phrase)) notes.push(phrase);
      text = text.replace(new RegExp(`\\b${phrase}\\b`, "ig"), " ");
    }
  }
  text = text.replace(/\s+/g, " ").trim();

  let amount: Amount | undefined;
  const q = QTY_RE.exec(text);
  if (q) {
    const low = parseQty(q[1]!);
    const high = q[2] ? parseQty(q[2]) : low;
    if (Number.isFinite(high) && high > 0) amount = { qty: high };
    text = text.slice(q[0].length);
    // "2 (14 oz) cans" leaves the size in notes; "1 14-oz can" too.
    const size = /^(\d+(?:\.\d+)?)[-\s]?(oz|ounce|g|gram|ml)\b\.?\s*/i.exec(text);
    if (size) {
      notes.push(`${size[1]} ${size[2]!.toLowerCase()}`);
      text = text.slice(size[0].length);
    }
  }
  const u = takeUnit(text);
  if (u.unit) {
    amount = amount ? { ...amount, unit: u.unit } : { qty: 1, unit: u.unit };
    text = u.rest;
  }

  let form: ParsedLine["form"];
  let words = text.replace(/[^\p{L}\p{N}'&\s-]/gu, " ").split(/\s+/).filter(Boolean);
  // Canned and packaged goods are sold already cut: "1 can diced tomatoes", "1 bag shredded cheese".
  const packaged = !!amount?.unit && PACKAGED.has(amount.unit);
  words = words.filter((w) => {
    const lw = w.toLowerCase();
    if (packaged && SOLD_CUT.has(lw)) return true;
    if (lw in FORMS) {
      form ??= FORMS[lw as keyof typeof FORMS];
      return false;
    }
    return !PREP.has(lw) && !/^\d/.test(lw);
  });
  // A countable word after the food: "3 garlic cloves", "2 celery stalks".
  const lastUnit = UNIT_WORDS.get(words[words.length - 1]?.toLowerCase() ?? "");
  if (words.length > 1 && lastUnit && TRAILING_UNITS.has(lastUnit)) {
    words.pop();
    if (amount && !amount.unit) amount = { ...amount, unit: lastUnit };
  }
  while (words.length && EDGE_WORDS.has(words[0]!.toLowerCase())) words.shift();
  while (words.length && EDGE_WORDS.has(words[words.length - 1]!.toLowerCase())) words.pop();

  const name = words.join(" ").trim();
  if (!name) return undefined;
  return { name: cap(name), key: canonical(name), amount, notes, form };
}

/**
 * A typed list item ("2 diced tomatoes", "1 can coconut milk", "Lunch meat"). The amount is read like a
 * recipe line, but the name keeps the words the person typed: unlike a recipe's "2 tomatoes, diced",
 * "diced tomatoes" on a list means the canned kind, so it stays "Diced tomatoes".
 * With `amount: false` (a name typed on its own, as in the edit sheet) nothing is read as an amount,
 * so "7up" stays "7up".
 */
export function parseTyped(text: string, opts: { amount?: boolean } = {}): ParsedLine | undefined {
  const clean = text.replace(/^[\s•*·\-–]+/, "").replace(/\s+/g, " ").trim();
  if (!clean) return undefined;
  const withAmount = opts.amount !== false;
  const parsed = withAmount ? parseLine(clean) : undefined;
  let rest = clean;
  if (withAmount) {
    const q = QTY_RE.exec(rest);
    if (q) {
      rest = rest.slice(q[0].length);
      const size = /^(\d+(?:\.\d+)?)[-\s]?(oz|ounce|g|gram|ml)\b\.?\s*/i.exec(rest);
      if (size) rest = rest.slice(size[0].length);
    }
    const u = takeUnit(rest);
    if (u.unit) rest = u.rest;
    rest = rest.replace(/^of\s+/i, "").trim();
  }
  // Just an amount ("2 lb"): nothing better to name it with.
  if (!normalize(rest)) return parsed;
  let form = parsed?.form;
  if (!form) {
    for (const w of normalize(rest).split(" ")) {
      if (w in FORMS) {
        form = FORMS[w as keyof typeof FORMS];
        break;
      }
    }
  }
  return { name: cap(rest), key: canonical(rest), amount: parsed?.amount, notes: parsed?.notes ?? [], form };
}

// ---------------------------------------------------------------------------------------------
// Adding up and showing amounts

const NICE: [number, string][] = [[0, ""], [1 / 8, "⅛"], [1 / 4, "¼"], [1 / 3, "⅓"], [1 / 2, "½"], [2 / 3, "⅔"], [3 / 4, "¾"], [1, ""]];

/** 1.5 -> "1½", 0.333 -> "⅓", 2.4 -> "2.4". */
export function formatQty(n: number, metric = false): string {
  if (n >= 10) return String(Math.round(n));
  if (metric) return String(Math.round(n * 10) / 10);
  const whole = Math.floor(n);
  const frac = n - whole;
  for (const [v, s] of NICE) {
    if (Math.abs(frac - v) < 0.04) {
      const w = v === 1 ? whole + 1 : whole;
      return s ? `${w || ""}${s}` : String(w);
    }
  }
  return String(Math.round(n * 10) / 10);
}

const unitLabel = (id: string, qty: number) => (qty > 1 ? UNITS[id]!.many : UNITS[id]!.one);

/** Pick a friendly unit for a total volume (ml) or weight (g), preferring the units the recipes used. */
function bestUnit(family: "volume" | "weight", total: number, used: Set<string>): string {
  if (family === "weight") {
    const metric = [...used].every((u) => u === "g" || u === "kg");
    if (metric) return total >= 1000 ? "kg" : "g";
    return total >= UNITS.lb!.base * 0.99 ? "lb" : "oz";
  }
  const metric = [...used].every((u) => u === "ml" || u === "l");
  if (metric) return total >= 1000 ? "l" : "ml";
  if (used.size === 1) return [...used][0]!;
  if (total < UNITS.tbsp!.base * 0.99) return "tsp";
  if (total < UNITS.cup!.base / 4 - 0.5) return "tbsp";
  return "cup";
}

/** Add up amounts: "1 lb" + "8 oz" = "1½ lb"; "2 cans" + "1 cup" = "2 cans + 1 cup". */
export function formatAmounts(amounts: Amount[]): string | undefined {
  if (!amounts.length) return undefined;
  const fam = { volume: { total: 0, used: new Set<string>() }, weight: { total: 0, used: new Set<string>() } };
  const others = new Map<string, number>();
  let count = 0;
  for (const a of amounts) {
    const def = a.unit ? UNITS[a.unit] : undefined;
    if (!def) count += a.qty;
    else if (def.family === "other") others.set(a.unit!, (others.get(a.unit!) ?? 0) + a.qty);
    else {
      fam[def.family].total += a.qty * def.base;
      fam[def.family].used.add(a.unit!);
    }
  }
  const parts: string[] = [];
  if (count) parts.push(formatQty(count));
  for (const family of ["weight", "volume"] as const) {
    const f = fam[family];
    if (!f.total) continue;
    const unit = bestUnit(family, f.total, f.used);
    const qty = f.total / UNITS[unit]!.base;
    parts.push(`${formatQty(qty, ["g", "kg", "ml", "l"].includes(unit))} ${unitLabel(unit, qty)}`);
  }
  for (const [unit, qty] of others) parts.push(`${formatQty(qty)} ${unitLabel(unit, qty)}`);
  return parts.join(" + ");
}

/** Words that don't change which staple it is: "kosher salt" is salt, "ground black pepper" is black pepper. */
const STAPLE_WORDS = new Set(["kosher", "sea", "fine", "coarse", "flaky", "table", "ground", "cracked", "iodized"]);

/** True when every part of the name is a staple ("salt and pepper", "olive oil"). */
export function isStaple(key: string, staples: string[]): boolean {
  const set = new Set(staples.map(canonical));
  set.add("water");
  set.add("ice");
  set.add("ice cube");
  set.add("boiling water");
  const plain = (p: string) => p.split(" ").filter((w) => !STAPLE_WORDS.has(w)).join(" ");
  const parts = normalize(key).split(/\s+(?:and|or)\s+|\s*&\s*/).map(canonical).filter(Boolean);
  return parts.length > 0 && parts.every((p) => set.has(p) || (plain(p) !== "" && set.has(plain(p))));
}
