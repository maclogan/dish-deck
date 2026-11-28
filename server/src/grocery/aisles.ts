// Which aisle an item is in. A built-in list covers common groceries; anything the household moves is
// remembered (and wins), and with AI on, unknown items are asked about once and remembered too.

import { canonical, containsPhrase } from "../util.js";
import type { ParsedLine } from "./parse.js";

/** Default aisle order (roughly a walk around a US grocery store). The household can reorder it. */
export const AISLES = [
  "Produce",
  "Bakery",
  "Meat & Seafood",
  "Dairy & Eggs",
  "Canned Goods",
  "Pasta, Rice & Grains",
  "Condiments & Sauces",
  "International",
  "Baking",
  "Spices & Seasonings",
  "Snacks",
  "Drinks",
  "Frozen",
  "Household",
  "Other",
] as const;
export type Aisle = (typeof AISLES)[number];
export const OTHER: Aisle = "Other";
export const isAisle = (s: string): s is Aisle => (AISLES as readonly string[]).includes(s);

const WORDS: Record<Exclude<Aisle, "Other">, string[]> = {
  Produce: [
    "apple", "apricot", "arugula", "asparagus", "avocado", "banana", "basil", "bean sprout", "beet", "bell pepper", "berry",
    "blackberry", "blueberry", "bok choy", "broccoli", "broccolini", "brussels sprout", "butternut squash", "cabbage", "cantaloupe",
    "carrot", "cauliflower", "celery", "chard", "cherry", "chive", "cilantro", "coriander leaf", "collard", "corn", "corn on the cob",
    "cucumber", "daikon", "dill", "eggplant", "aubergine", "endive", "enoki", "fennel", "fig", "garlic", "ginger", "grape",
    "grapefruit", "green bean", "green onion", "scallion", "spring onion", "herb", "jalapeno", "jalapeño", "serrano", "habanero",
    "poblano", "chile", "chili", "chilli", "thai chili", "kale", "kiwi", "leek", "lemon", "lemongrass", "lettuce", "romaine",
    "lime", "mango", "melon", "mint", "mushroom", "shiitake", "oyster mushroom", "napa cabbage", "nectarine", "okra", "onion",
    "shallot", "orange", "papaya", "parsley", "parsnip", "pea pod", "snap pea", "snow pea", "peach", "pear", "pepper",
    "persimmon", "pineapple", "plantain", "plum", "pomegranate", "potato", "sweet potato", "yam", "pumpkin", "radish", "raspberry",
    "rhubarb", "salad green", "spinach", "sprout", "squash", "strawberry", "tomatillo", "tomato", "cherry tomato", "turnip",
    "watercress", "watermelon", "zucchini", "courgette", "lemon juice", "lime juice", "lemon zest", "lime zest", "microgreen",
    "perilla", "perilla leaf", "korean radish", "mu", "curry leaf", "fresh herb", "baby spinach", "mixed green", "coleslaw mix",
    "lemon wedge", "lime wedge", "kabocha", "jicama", "artichoke", "garlic clove", "galangal", "kaffir lime leaf", "makrut lime leaf",
  ],
  Bakery: [
    "bread", "baguette", "bun", "hamburger bun", "hot dog bun", "roll", "dinner roll", "brioche", "ciabatta", "croissant",
    "english muffin", "bagel", "pita", "naan", "flatbread", "lavash", "tortilla", "flour tortilla", "corn tortilla", "sourdough",
    "focaccia", "sandwich bread", "sub roll", "hoagie roll", "simit", "challah", "taco shell", "wrap",
  ],
  "Meat & Seafood": [
    "beef", "ground beef", "steak", "sirloin", "ribeye", "flank steak", "skirt steak", "chuck", "brisket", "short rib", "oxtail",
    "pork", "pork belly", "pork shoulder", "pork chop", "pork loin", "tenderloin", "ground pork", "bacon", "ham", "sausage",
    "italian sausage", "chorizo", "prosciutto", "pancetta", "salami", "pepperoni", "hot dog", "kielbasa", "sucuk",
    "chicken", "chicken breast", "chicken thigh", "chicken drumstick", "chicken wing", "whole chicken", "ground chicken",
    "rotisserie chicken", "turkey", "ground turkey", "turkey breast", "duck", "lamb", "ground lamb", "lamb chop", "lamb shoulder",
    "veal", "goat", "mutton", "fish", "salmon", "tuna steak", "cod", "tilapia", "halibut", "trout", "mahi mahi", "sea bass",
    "snapper", "catfish", "haddock", "swordfish", "shrimp", "prawn", "scallop", "crab", "crab meat", "lobster", "clam",
    "mussel", "oyster", "squid", "calamari", "octopus", "anchovy fillet", "white fish", "pollock", "mackerel", "rib", "bone-in",
    "thinly sliced beef", "bulgogi beef", "ribeye steak", "deli meat", "deli turkey",
  ],
  "Dairy & Eggs": [
    "milk", "whole milk", "skim milk", "buttermilk", "cream", "heavy cream", "whipping cream", "half and half", "half-and-half",
    "sour cream", "creme fraiche", "crème fraîche", "yogurt", "greek yogurt", "butter", "unsalted butter", "salted butter", "ghee",
    "egg", "egg yolk", "egg white", "cheese", "cheddar", "mozzarella", "parmesan", "parmigiano", "pecorino", "feta", "goat cheese",
    "ricotta", "cream cheese", "cottage cheese", "swiss", "provolone", "monterey jack", "pepper jack", "gruyere", "gouda",
    "brie", "blue cheese", "gorgonzola", "mascarpone", "halloumi", "paneer", "queso fresco", "cotija", "american cheese",
    "colby", "shredded cheese", "string cheese", "oat milk", "almond milk", "soy milk", "plant milk", "labneh", "kaymak",
    "beyaz peynir", "kasar", "tofu", "firm tofu", "silken tofu", "extra firm tofu", "tempeh", "orange juice", "dahi", "curd",
  ],
  "Canned Goods": [
    "canned tomato", "diced tomato", "crushed tomato", "tomato sauce", "tomato paste", "tomato puree", "whole peeled tomato",
    "san marzano", "fire roasted tomato", "black bean", "kidney bean", "pinto bean", "cannellini", "white bean", "navy bean",
    "great northern bean", "chickpea", "garbanzo", "refried bean", "baked bean", "lentil soup", "broth", "stock",
    "chicken broth", "beef broth", "vegetable broth", "chicken stock", "beef stock", "bouillon", "bouillon cube",
    "better than bouillon", "soup", "cream of mushroom", "cream of chicken", "canned corn", "canned tuna", "tuna",
    "canned salmon", "sardine", "evaporated milk", "sweetened condensed milk", "condensed milk", "pumpkin puree",
    "artichoke heart", "roasted red pepper", "pimento", "green chile", "diced green chile", "olive", "kalamata olive",
    "black olive", "caper", "water chestnut", "bamboo shoot", "coconut cream", "jackfruit", "fruit cocktail", "pineapple chunk",
    "mandarin orange",
  ],
  "Pasta, Rice & Grains": [
    "pasta", "spaghetti", "penne", "rigatoni", "fusilli", "linguine", "fettuccine", "macaroni", "elbow macaroni", "orzo",
    "farfalle", "lasagna noodle", "lasagna", "egg noodle", "noodle", "ramen", "ramen noodle", "udon", "soba", "rice noodle",
    "glass noodle", "sweet potato noodle", "dangmyeon", "vermicelli", "lo mein", "rice", "white rice", "brown rice",
    "jasmine rice", "basmati rice", "arborio", "sushi rice", "short grain rice", "glutinous rice", "sticky rice", "wild rice",
    "quinoa", "couscous", "bulgur", "farro", "barley", "freekeh", "oat", "rolled oat", "oatmeal", "polenta", "grits", "cornmeal",
    "lentil", "red lentil", "green lentil", "brown lentil", "split pea", "dal", "toor dal", "chana dal", "moong dal", "urad dal",
    "masoor dal", "dried bean", "breadcrumb", "panko", "crouton", "cereal", "granola", "poha", "semolina", "sooji", "rice cake",
    "tteok", "gnocchi", "tortellini", "ravioli",
  ],
  "Condiments & Sauces": [
    "ketchup", "mustard", "dijon", "dijon mustard", "whole grain mustard", "mayonnaise", "mayo", "relish", "hot sauce",
    "sriracha", "bbq sauce", "barbecue sauce", "worcestershire", "worcestershire sauce", "soy sauce", "low sodium soy sauce",
    "tamari", "teriyaki sauce", "salsa", "pasta sauce", "marinara", "pesto", "ranch", "dressing", "salad dressing", "vinaigrette",
    "vinegar", "white vinegar", "apple cider vinegar", "red wine vinegar", "balsamic", "balsamic vinegar", "white wine vinegar",
    "oil", "olive oil", "vegetable oil", "canola oil", "avocado oil", "sesame oil", "toasted sesame oil", "peanut oil",
    "coconut oil", "cooking spray", "honey", "maple syrup", "syrup", "jam", "jelly", "preserves", "peanut butter",
    "almond butter", "nutella", "pickle", "dill pickle", "sauerkraut", "horseradish", "steak sauce", "buffalo sauce",
    "chili sauce", "sweet chili sauce", "tahini", "hummus", "guacamole", "liquid smoke", "molasses", "pomegranate molasses",
    "date syrup", "pekmez", "sauce",
  ],
  International: [
    "gochujang", "gochugaru", "korean chili flake", "korean red pepper flake", "doenjang", "ssamjang", "kimchi", "fish sauce",
    "oyster sauce", "hoisin", "hoisin sauce", "rice vinegar", "rice wine", "mirin", "sake", "shaoxing", "shaoxing wine",
    "cooking wine", "miso", "white miso", "red miso", "dashi", "bonito flake", "kombu", "nori", "seaweed", "wakame",
    "furikake", "rice paper", "wonton wrapper", "dumpling wrapper", "gyoza wrapper", "egg roll wrapper", "spring roll wrapper",
    "chili crisp", "chili oil", "black bean sauce", "doubanjiang", "chili bean paste", "sichuan peppercorn", "five spice",
    "curry paste", "red curry paste", "green curry paste", "yellow curry paste", "massaman curry paste", "coconut milk",
    "tamarind", "tamarind paste", "palm sugar", "sambal", "sambal oelek", "kecap manis", "sweet soy sauce", "ponzu", "yuzu",
    "katsu sauce", "tonkatsu sauce", "japanese mayo", "kewpie", "corn syrup korean", "rice syrup", "oligodang", "anchovy",
    "dried anchovy", "fish cake", "eomuk", "tofu skin", "chipotle", "chipotle in adobo", "adobo sauce", "enchilada sauce",
    "mole", "taco seasoning", "masa", "masa harina", "tostada", "achiote", "garam masala", "tandoori masala", "chaat masala",
    "curry powder", "kasuri methi", "asafoetida", "hing", "papad", "pickle indian", "mango pickle", "biber salcasi",
    "pepper paste", "turkish pepper paste", "sumac", "za'atar", "zaatar", "pul biber", "urfa biber", "aleppo pepper",
    "harissa", "preserved lemon", "rose water", "orange blossom water", "phyllo", "filo", "yufka", "grape leaf", "vine leaf",
  ],
  Baking: [
    "flour", "all purpose flour", "all-purpose flour", "bread flour", "cake flour", "whole wheat flour", "self rising flour",
    "almond flour", "rice flour", "glutinous rice flour", "chickpea flour", "besan", "atta", "cornstarch", "corn starch",
    "potato starch", "tapioca", "tapioca starch", "arrowroot", "sugar", "granulated sugar", "brown sugar", "powdered sugar",
    "confectioners sugar", "icing sugar", "cane sugar", "coconut sugar", "baking soda", "baking powder", "yeast",
    "active dry yeast", "instant yeast", "vanilla", "vanilla extract", "almond extract", "cocoa", "cocoa powder", "chocolate",
    "chocolate chip", "dark chocolate", "white chocolate", "sprinkle", "food coloring", "gelatin", "shortening", "crisco",
    "pie crust", "graham cracker", "marshmallow", "cake mix", "brownie mix", "pancake mix", "bisquick", "coconut flake",
    "shredded coconut", "raisin", "dried cranberry", "dried apricot", "date", "medjool date", "nut", "almond", "walnut", "pecan",
    "cashew", "pistachio", "hazelnut", "pine nut", "peanut", "sesame seed", "chia seed", "flax", "flaxseed", "pumpkin seed",
    "sunflower seed", "poppy seed", "jaggery",
  ],
  "Spices & Seasonings": [
    "spice", "seasoning", "black pepper", "peppercorn", "salt", "kosher salt", "sea salt", "garlic powder", "onion powder",
    "garlic salt", "paprika", "smoked paprika", "sweet paprika", "cayenne", "cayenne pepper", "chili powder", "chili flake",
    "red pepper flake", "crushed red pepper", "cumin", "ground cumin", "cumin seed", "coriander", "ground coriander",
    "coriander seed", "turmeric", "ginger powder", "ground ginger", "cinnamon", "cinnamon stick", "nutmeg", "clove ground",
    "ground clove", "whole clove", "allspice", "cardamom", "cardamom pod", "star anise", "fennel seed", "mustard seed",
    "fenugreek", "fenugreek seed", "nigella seed", "kalonji", "ajwain", "bay leaf", "oregano", "dried oregano", "thyme",
    "dried thyme", "rosemary", "sage", "marjoram", "tarragon", "dried basil", "dried parsley", "dill weed", "italian seasoning",
    "herbes de provence", "cajun seasoning", "old bay", "everything bagel seasoning", "lemon pepper", "msg", "bouillon powder",
    "chicken bouillon powder", "dashida", "white pepper", "saffron", "powder", "msg seasoning", "kashmiri chili powder",
    "red chili powder", "deggi mirch", "mace", "dried mint", "isot", "kirmizi biber", "chili pepper flake", "pepper flake",
  ],
  Snacks: [
    "chip", "tortilla chip", "potato chip", "pretzel", "cracker", "popcorn", "trail mix", "granola bar", "cookie", "candy",
    "rice cracker", "seaweed snack", "dried fruit", "jerky",
  ],
  Drinks: [
    "juice", "apple juice", "soda", "sparkling water", "club soda", "seltzer", "tonic", "coffee", "espresso", "tea", "green tea",
    "black tea", "chai", "wine", "red wine", "white wine", "dry white wine", "beer", "vodka", "rum", "tequila", "bourbon",
    "whiskey", "brandy", "kombucha", "coconut water", "lemonade", "ginger ale", "ginger beer",
  ],
  Frozen: [
    "frozen vegetable", "frozen pea", "frozen corn", "frozen spinach", "frozen fruit", "frozen berry", "ice cream", "frozen pizza",
    "puff pastry", "frozen shrimp", "frozen dumpling", "mandu", "frozen edamame", "edamame", "tater tot", "french fry",
    "hash brown", "frozen waffle", "frozen hash brown", "frozen mixed vegetable", "stir fry vegetable", "stir-fry vegetable",
    "cool whip", "whipped topping", "paratha", "frozen paratha",
  ],
  Household: [
    "paper towel", "toilet paper", "napkin", "aluminum foil", "foil", "plastic wrap", "parchment", "parchment paper", "wax paper",
    "zip bag", "ziploc", "trash bag", "dish soap", "dishwasher detergent", "laundry detergent", "sponge", "bleach", "cleaner",
    "skewer", "toothpick", "shampoo", "soap", "toothpaste", "tissue",
  ],
};

/** Herbs sold both fresh (produce) and dried (spices). */
const HERBS = new Set(["basil", "parsley", "cilantro", "mint", "dill", "chive", "thyme", "oregano", "rosemary", "sage", "tarragon", "marjoram", "bay leaf", "curry leaf"].map(canonical));
const CHILES = new Set(["chile", "chili", "chilli", "thai chili", "pepper", "habanero", "serrano", "jalapeno", "poblano"].map(canonical));
const FRESH_UNITS = new Set(["sprig", "bunch", "handful"]);

interface Entry {
  phrase: string;
  aisle: Aisle;
}
const ENTRIES: Entry[] = Object.entries(WORDS).flatMap(([aisle, words]) =>
  words.map((w) => ({ phrase: canonical(w), aisle: aisle as Aisle })),
);

/**
 * The aisle for a name from the built-in list. The matching phrase that ends latest wins (the last word
 * of a food name says what it is: "chicken broth" is broth, "onion powder" is a spice), then the longest.
 */
export function builtInAisle(name: string): { aisle: Aisle; phrase?: string } {
  const text = canonical(name);
  const words = text.split(" ");
  let best: { entry: Entry; end: number } | undefined;
  for (const entry of ENTRIES) {
    if (!containsPhrase(text, entry.phrase)) continue;
    // Where the phrase ends (in words); a phrase can appear more than once, take its last appearance.
    const pw = entry.phrase.split(" ");
    let end = -1;
    for (let i = 0; i + pw.length <= words.length; i++) {
      if (pw.every((w, j) => words[i + j] === w)) end = i + pw.length;
    }
    if (!best || end > best.end || (end === best.end && entry.phrase.length > best.entry.phrase.length)) best = { entry, end };
  }
  return best ? { aisle: best.entry.aisle, phrase: best.entry.phrase } : { aisle: OTHER };
}

/** Pick the aisle for a parsed line: remembered choice first, then the built-in list with a few rules. */
export function aisleFor(line: Pick<ParsedLine, "name" | "key" | "form" | "amount">, remembered: (key: string) => string | undefined): { aisle: Aisle; known: boolean } {
  const saved = remembered(line.key);
  if (saved && isAisle(saved)) return { aisle: saved, known: true };
  if (line.form === "frozen") return { aisle: "Frozen", known: true };
  const hit = builtInAisle(line.name);
  let aisle = hit.aisle;
  if (hit.phrase && HERBS.has(hit.phrase)) {
    if (line.form === "dried") aisle = "Spices & Seasonings";
    else if (line.form === "fresh" || FRESH_UNITS.has(line.amount?.unit ?? "")) aisle = "Produce";
  }
  // "1 can diced tomatoes", "canned chickpeas": the can decides, unless it's clearly something else.
  if ((line.form === "canned" || line.amount?.unit === "can") && (aisle === "Produce" || aisle === OTHER || aisle === "Meat & Seafood")) {
    aisle = "Canned Goods";
  }
  // Dried chiles sit with the international foods; dried fruit with baking (next to the nuts and raisins).
  if (line.form === "dried" && aisle === "Produce" && !HERBS.has(hit.phrase ?? "")) aisle = CHILES.has(hit.phrase ?? "") ? "International" : "Baking";
  return { aisle, known: aisle !== OTHER };
}
