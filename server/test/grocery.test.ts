import { describe, expect, it } from "vitest";
import { aisleFor, builtInAisle } from "../src/grocery/aisles.js";
import { GroceryList } from "../src/grocery/list.js";
import { formatAmounts, formatQty, isStaple, parseLine, parseTyped } from "../src/grocery/parse.js";
import { Store } from "../src/store.js";

const parsed = (line: string) => {
  const p = parseLine(line)!;
  return { name: p.name, qty: p.amount?.qty, unit: p.amount?.unit, notes: p.notes, form: p.form };
};

describe("parseLine", () => {
  it.each([
    ["2 cups chopped onion", { name: "Onion", qty: 2, unit: "cup" }],
    ["1 1/2 lb boneless skinless chicken thighs, cut into 1-inch pieces", { name: "Boneless skinless chicken thighs", qty: 1.5, unit: "lb" }],
    ["½ cup soy sauce", { name: "Soy sauce", qty: 0.5, unit: "cup" }],
    ["1½ tsp kosher salt", { name: "Kosher salt", qty: 1.5, unit: "tsp" }],
    ["2 Tbsp gochujang", { name: "Gochujang", qty: 2, unit: "tbsp" }],
    ["1 t vanilla extract", { name: "Vanilla extract", qty: 1, unit: "tsp" }],
    ["3 garlic cloves, minced", { name: "Garlic", qty: 3, unit: "clove" }],
    ["4 cloves garlic", { name: "Garlic", qty: 4, unit: "clove" }],
    ["2 large eggs", { name: "Eggs", qty: 2, unit: undefined }],
    ["1-2 jalapeños, seeded", { name: "Jalapeños", qty: 2, unit: undefined }],
    ["8 oz enoki mushrooms", { name: "Enoki mushrooms", qty: 8, unit: "oz" }],
    ["1 cup of flour", { name: "Flour", qty: 1, unit: "cup" }],
    ["2 tablespoons extra virgin olive oil", { name: "Olive oil", qty: 2, unit: "tbsp" }],
    ["Freshly ground black pepper", { name: "Ground black pepper", qty: undefined, unit: undefined }],
    ["1/4 cup fresh cilantro leaves", { name: "Cilantro leaves", qty: 0.25, unit: "cup" }],
  ])("%s", (line, want) => {
    expect(parsed(line)).toMatchObject(want);
  });

  it("keeps can sizes and 'to taste' as notes", () => {
    expect(parsed("2 (14.5 oz) cans diced tomatoes")).toMatchObject({ name: "Diced tomatoes", qty: 2, unit: "can", notes: ["14.5 oz"] });
    expect(parsed("1 15-oz can chickpeas, drained")).toMatchObject({ name: "Chickpeas", qty: 1, unit: "can", notes: ["15 oz"] });
    expect(parsed("Salt and pepper, to taste")).toMatchObject({ name: "Salt and pepper", notes: ["to taste"] });
  });

  it("notes how it's sold", () => {
    expect(parsed("1 cup frozen peas").form).toBe("frozen");
    expect(parsed("2 tsp dried oregano").form).toBe("dried");
  });

  it("skips headings and blanks", () => {
    expect(parseLine("For the sauce:")).toBeUndefined();
    expect(parseLine("   ")).toBeUndefined();
  });
});

describe("parseTyped", () => {
  const typed = (text: string, opts?: { amount?: boolean }) => {
    const p = parseTyped(text, opts)!;
    return { name: p.name, key: p.key, qty: p.amount?.qty, unit: p.amount?.unit, form: p.form };
  };

  it("keeps the words the person typed", () => {
    expect(typed("diced tomatoes")).toMatchObject({ name: "Diced tomatoes", key: "diced tomato" });
    expect(typed("large eggs")).toMatchObject({ name: "Large eggs", qty: undefined });
    expect(typed("Lunch meat")).toMatchObject({ name: "Lunch meat" });
  });

  it("still reads an amount in front", () => {
    expect(typed("2 diced tomatoes")).toMatchObject({ name: "Diced tomatoes", qty: 2 });
    expect(typed("1 can crushed tomatoes")).toMatchObject({ name: "Crushed tomatoes", qty: 1, unit: "can" });
    expect(typed("2 lb of ground beef")).toMatchObject({ name: "Ground beef", qty: 2, unit: "lb" });
    expect(typed("frozen peas")).toMatchObject({ name: "Frozen peas", form: "frozen" });
  });

  it("leaves a name alone when there's no amount to read", () => {
    expect(typed("7up", { amount: false })).toMatchObject({ name: "7up", qty: undefined });
    expect(parseTyped("   ")).toBeUndefined();
  });
});

describe("amounts", () => {
  it("formats friendly fractions", () => {
    expect(formatQty(1.5)).toBe("1½");
    expect(formatQty(0.333)).toBe("⅓");
    expect(formatQty(2)).toBe("2");
    expect(formatQty(0.75)).toBe("¾");
  });

  it("adds up the same kind of unit", () => {
    expect(formatAmounts([{ qty: 1, unit: "lb" }, { qty: 8, unit: "oz" }])).toBe("1½ lb");
    expect(formatAmounts([{ qty: 1, unit: "cup" }, { qty: 0.5, unit: "cup" }])).toBe("1½ cups");
    expect(formatAmounts([{ qty: 1, unit: "tbsp" }, { qty: 3, unit: "tsp" }])).toBe("2 tbsp");
    expect(formatAmounts([{ qty: 3, unit: "clove" }, { qty: 4, unit: "clove" }])).toBe("7 cloves");
    expect(formatAmounts([{ qty: 2 }, { qty: 1 }])).toBe("3");
    expect(formatAmounts([{ qty: 300, unit: "g" }, { qty: 0.8, unit: "kg" }])).toBe("1.1 kg");
  });

  it("lists different kinds side by side", () => {
    expect(formatAmounts([{ qty: 2, unit: "can" }, { qty: 1, unit: "cup" }])).toBe("1 cup + 2 cans");
  });
});

describe("staples", () => {
  const staples = ["salt", "pepper", "black pepper", "olive oil", "water"];
  it("knows staples, including combined and described ones", () => {
    expect(isStaple("salt and pepper", staples)).toBe(true);
    expect(isStaple("kosher salt", staples)).toBe(true);
    expect(isStaple("ground black pepper", staples)).toBe(true);
    expect(isStaple("water", [])).toBe(true);
    expect(isStaple("salt and lime", staples)).toBe(false);
    expect(isStaple("gochujang", staples)).toBe(false);
  });
});

describe("aisles", () => {
  const aisle = (line: string) => aisleFor(parseLine(line)!, () => undefined).aisle;

  it.each([
    ["2 cups chicken broth", "Canned Goods"],
    ["1 lb chicken breast", "Meat & Seafood"],
    ["1 tsp onion powder", "Spices & Seasonings"],
    ["1 yellow onion", "Produce"],
    ["2 tbsp gochujang", "International"],
    ["1 can coconut milk", "International"],
    ["1 can diced tomatoes", "Canned Goods"],
    ["3 tbsp peanut butter", "Condiments & Sauces"],
    ["2 tbsp butter", "Dairy & Eggs"],
    ["8 oz egg noodles", "Pasta, Rice & Grains"],
    ["1 cup frozen peas", "Frozen"],
    ["1 bunch cilantro", "Produce"],
    ["2 tsp dried oregano", "Spices & Seasonings"],
    ["2 sprigs fresh thyme", "Produce"],
    ["4 bay leaves", "Spices & Seasonings"],
    ["1 cup basmati rice", "Pasta, Rice & Grains"],
    ["1 tbsp garam masala", "International"],
    ["1/2 cup plain greek yogurt", "Dairy & Eggs"],
    ["2 tbsp lemon juice", "Produce"],
    ["1 tbsp ground cumin", "Spices & Seasonings"],
    ["2 dried guajillo chiles", "International"],
    ["something unusual", "Other"],
  ])("%s → %s", (line, want) => {
    expect(aisle(line)).toBe(want);
  });

  it("prefers what the household chose", () => {
    expect(aisleFor(parseLine("2 tbsp soy sauce")!, (k) => (k === "soy sauce" ? "International" : undefined)).aisle).toBe("International");
  });

  it("reads the last word as what the food is", () => {
    expect(builtInAisle("chicken stock").aisle).toBe("Canned Goods");
    expect(builtInAisle("garlic powder").aisle).toBe("Spices & Seasonings");
  });
});

describe("GroceryList", () => {
  const list = () => new GroceryList(new Store(":memory:"));

  it("adds lines, merging the same item and adding amounts up", () => {
    const g = list();
    const r1 = g.addLines(["1 lb ground beef", "2 cloves garlic", "1 tsp salt"], { source: "Tacos", staples: ["salt"] });
    expect(r1).toEqual({ added: 2, merged: 0, skipped: ["Salt"] });
    const r2 = g.addLines(["8 oz ground beef", "3 garlic cloves"], { source: "Bulgogi" });
    expect(r2).toMatchObject({ added: 0, merged: 2 });
    const items = g.state().items;
    const beef = items.find((i) => i.name === "Ground beef")!;
    expect(beef).toMatchObject({ amount: "1½ lb", sources: ["Tacos", "Bulgogi"], aisle: "Meat & Seafood" });
    expect(items.find((i) => i.name === "Garlic")!.amount).toBe("5 cloves");
  });

  it("sorts by aisle order, checked items last", () => {
    const g = list();
    g.addLines(["1 cup milk", "1 onion", "1 lb chicken thighs"]);
    const s = g.state();
    expect(s.items.map((i) => i.name)).toEqual(["Onion", "Chicken thighs", "Milk"]);
    const onion = s.items[0]!;
    g.apply([{ id: "op1", type: "check", item: onion.id, checked: true }]);
    expect(g.state().items.map((i) => i.name)).toEqual(["Chicken thighs", "Milk", "Onion"]);
  });

  it("applies each change once, even if a phone sends it again", () => {
    const g = list();
    g.apply([{ id: "a1", type: "add", text: "2 lemons", item: "client-1" }]);
    const rev = g.state().rev;
    expect(g.apply([{ id: "a1", type: "add", text: "2 lemons", item: "client-1" }])).toBe(0);
    expect(g.state().rev).toBe(rev);
    expect(g.state().items).toHaveLength(1);
    expect(g.state().items[0]!.id).toBe("client-1");
  });

  it("remembers where the household moves an item", () => {
    const g = list();
    g.addLines(["2 tbsp soy sauce"]);
    const item = g.state().items[0]!;
    expect(item.aisle).toBe("Condiments & Sauces");
    g.apply([{ id: "m1", type: "move", item: item.id, aisle: "International" }, { id: "c1", type: "clear", which: "all" }]);
    g.addLines(["1 tbsp low sodium soy sauce", "1 tbsp soy sauce"]);
    expect(g.state().items.find((i) => i.name === "Soy sauce")!.aisle).toBe("International");
  });

  it("starts a new line for an item already checked off", () => {
    const g = list();
    g.addLines(["1 onion"]);
    g.apply([{ id: "c", type: "check", item: g.state().items[0]!.id, checked: true }]);
    g.addLines(["2 onions"]);
    expect(g.state().items.map((i) => [i.name, i.checked])).toEqual([["Onions", false], ["Onion", true]]);
  });

  it("edits a name and amount, clears checked items, and reorders aisles", () => {
    const g = list();
    g.addLines(["1 onion", "1 cup milk"]);
    const [onion, milk] = g.state().items;
    g.apply([
      { id: "e", type: "edit", item: onion!.id, name: "Red onion", amount: "3" },
      { id: "k", type: "check", item: milk!.id, checked: true },
      { id: "x", type: "clear", which: "checked" },
      { id: "o", type: "order", aisles: ["Dairy & Eggs", "Produce", "Nonsense"] },
    ]);
    const s = g.state();
    expect(s.items).toHaveLength(1);
    expect(s.items[0]).toMatchObject({ name: "Red onion", amount: "3" });
    expect(s.aisles.slice(0, 3)).toEqual(["Dairy & Eggs", "Produce", "Bakery"]);
    expect(s.aisles).not.toContain("Nonsense");
  });

  it("lists unknown items for AI, then files them without overriding the household", () => {
    const g = list();
    g.addLines(["1 jar zhoug", "1 tbsp soy sauce"]);
    expect(g.unsorted()).toEqual(["Zhoug"]);
    expect(g.rememberAi([{ name: "Zhoug", aisle: "International" }, { name: "Nope", aisle: "Bogus" }])).toBe(1);
    expect(g.state().items.find((i) => i.name === "Zhoug")!.aisle).toBe("International");
    expect(g.unsorted()).toEqual([]);
  });

  it("keeps a typed name as typed, and files it where that product is sold", () => {
    const g = list();
    g.apply([
      { id: "t1", type: "add", text: "diced tomatoes", item: "i1" },
      { id: "t2", type: "add", text: "2 tomatoes", item: "i2" },
    ]);
    const items = g.state().items;
    expect(items.find((i) => i.id === "i1")).toMatchObject({ name: "Diced tomatoes", aisle: "Canned Goods" });
    expect(items.find((i) => i.id === "i2")).toMatchObject({ name: "Tomatoes", aisle: "Produce" });
    // A recipe's "tomatoes, diced" is fresh tomatoes: it joins the typed tomatoes, not the canned ones.
    expect(g.addLines(["1 tomato, diced"])).toMatchObject({ merged: 1, added: 0 });
    expect(g.state().items.find((i) => i.id === "i2")!.amount).toBe("3");
    g.apply([{ id: "e1", type: "edit", item: "i2", name: "Chopped tomatoes" }]);
    expect(g.state().items.find((i) => i.id === "i2")!.name).toBe("Chopped tomatoes");
  });

  it("tracks which planned meals were added", () => {
    const g = list();
    g.markAdded(["2026-11-30|dinner|r1"]);
    expect([...g.added(["2026-11-30|dinner|r1", "2026-12-01|dinner|r2"])]).toEqual(["2026-11-30|dinner|r1"]);
  });
});
