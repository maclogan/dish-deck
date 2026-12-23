// Shared types used by the server and (type-only) by the web app.

import type { DiningConfig } from "./dining/types.js";

export type * from "./dining/types.js";

/** mealdb: TheMealDB. web: a real recipe read from a trusted site. ai: written by Claude. mealie: saved. */
export type CardSource = "mealdb" | "web" | "ai" | "mealie";
export type MealType = "lunch" | "dinner";

/** Dietary restrictions and allergies, enforced by checking ingredients. */
export type DietId =
  | "vegetarian"
  | "vegan"
  | "pescatarian"
  | "gluten-free"
  | "dairy-free"
  | "egg-free"
  | "nut-free"
  | "shellfish-free"
  | "soy-free";
/** Which meal of the day (or course) a dish is for. Broader than MealType, which is a Mealie plan slot. */
export type MealFilter = "breakfast" | "lunch" | "dinner" | "dessert" | "snack";
/** Nutrition goals, checked against per-serving nutrition. */
export type GoalId = "low-calorie" | "low-carb" | "keto" | "high-protein" | "high-fiber" | "low-fat";
/** How AI ideas should lean: real home cooking (the default), quick shortcuts, or restaurant/takeout favorites. */
export type StyleId = "home" | "weeknight" | "takeout";

/** Per-serving nutrition, when known (AI estimates or Mealie's nutrition fields). */
export interface Nutrition {
  calories?: number;
  /** Grams. */
  protein?: number;
  carbs?: number;
  fat?: number;
  fiber?: number;
}

export interface FilterOption<T extends string> {
  id: T;
  label: string;
}

/** One swipeable recipe card. */
export interface Card {
  /** Stable key used to avoid showing the same card twice, e.g. "mealdb:52772". */
  key: string;
  source: CardSource;
  title: string;
  description?: string;
  image?: string;
  /** Credit for a photo found on Wikipedia or Pexels (not for TheMealDB or Mealie photos). */
  imageCredit?: { text: string; url: string };
  cuisine?: string;
  /** Regional tradition within the cuisine, e.g. "Sichuan" (AI ideas). */
  region?: string;
  /** The dish's name in its own language, e.g. "鱼香茄子" (AI ideas). */
  nativeName?: string;
  category?: string;
  tags: string[];
  totalMinutes?: number;
  servings?: number;
  ingredients: string[];
  instructions: string[];
  sourceUrl?: string;
  /** Site the recipe comes from, e.g. "The Woks of Life" (web recipes). */
  site?: string;
  /** Per-serving nutrition, when known. AI values are estimates. */
  nutrition?: Nutrition;
  /** Which meals this suits, when known. */
  suits?: MealType[];
  /** On-hand info (present when the server could check Mealie's on-hand foods). */
  onHand?: { have: number; total: number; missing: string[] };
  /** Present when the card is already a saved Mealie recipe. */
  mealie?: { id: string; slug: string; url?: string };
}

export interface DeckRequest {
  source: "new" | "saved";
  mood?: string;
  /** Allow AI ideas for a mood search (when AI is configured). Defaults to true; false forces TheMealDB. */
  ai?: boolean;
  /** Any of these cuisines. */
  cuisines?: string[];
  /** Any of these dish types (TheMealDB categories). */
  categories?: string[];
  /** Any of these meals. */
  meals?: MealFilter[];
  /** @deprecated Single-value forms, still accepted and merged into the lists above. */
  cuisine?: string;
  /** @deprecated See `categories`. */
  category?: string;
  /** @deprecated See `meals`. */
  meal?: MealFilter;
  /** Restrictions every card must satisfy, all of them (checked against ingredients). */
  dietary?: DietId[];
  /** Nutrition goals; a card needs to meet any one. New ideas need AI for these; saved recipes use Mealie nutrition or tags. */
  goals?: GoalId[];
  /** How AI ideas should lean. Defaults to home-style. */
  style?: StyleId;
  onHand: boolean;
  /** Max missing ingredients allowed when onHand is true. */
  leniency: number;
  count: number;
  /** Card keys the user has already seen this session. */
  exclude: string[];
}

/** A saved recipe in the recipe book grid, with filter matches worked out on the server. */
export interface BookRecipe extends Card {
  /** Which dietary, meal and nutrition filters this recipe passes. */
  fits: { diets: DietId[]; meals: MealFilter[]; goals: GoalId[] };
  rating?: number;
  /** When the recipe was saved to Mealie (ISO timestamp, or just the date on older data), when known. */
  addedAt?: string;
}

export interface BookResponse {
  recipes: BookRecipe[];
}

export interface DeckResponse {
  cards: Card[];
  /** Short note about how the cards were produced, e.g. "AI ideas for 'cozy soup'". */
  note?: string;
}

export interface HistoryRequest {
  key: string;
  action: "skip";
  title?: string;
}

export interface SaveRequest {
  card: Card;
  target: "book" | "plan";
  plan?: { date: string; entryType: MealType };
  /** A recipe the household already knows (added by hand or from a link): not tagged "new to try". */
  known?: boolean;
}

/** A recipe typed in by hand. */
export interface ManualRecipe {
  title: string;
  ingredients: string[];
  instructions: string[];
  description?: string;
  servings?: number;
  totalMinutes?: number;
  /** A photo address (otherwise one is looked up for the recipe book). */
  image?: string;
  /** Where the recipe came from, if it's online. */
  sourceUrl?: string;
}

export interface ImportPreviewResponse {
  card: Card;
  /** A saved recipe with the same name or link. */
  existing?: { slug: string; name: string };
}

export interface AddRecipeRequest {
  /** A recipe read from a link (the preview's card, possibly with its title edited). */
  card?: Card;
  manual?: ManualRecipe;
  /** Lunch, dinner or both; [] for anything else (dessert, sides, ...). */
  suits?: MealType[];
  /** Also put it on this day's lunch or dinner, replacing what's there. */
  plan?: { date: string; entryType: MealType };
}

/** Set one lunch or dinner slot: a saved recipe, a note ("Pizza night"), or nothing (clears it). */
export interface SlotRequest {
  date: string;
  entryType: MealType;
  recipeId?: string;
  title?: string;
}

/** Drag a lunch or dinner onto another slot: they swap (or it moves, if the other slot is open). */
export interface MoveRequest {
  from: { date: string; entryType: MealType };
  to: { date: string; entryType: MealType };
}

export interface MoveResponse {
  /** Meal plan entries moved (both directions). */
  moved: number;
  /** "date|type|recipeId" refs before and after, so the grocery list knows what's already on it. */
  refs: { from: string; to: string }[];
}

export interface SaveResponse {
  slug: string;
  recipeUrl?: string;
  planned?: { date: string; entryType: MealType };
  alreadyInBook: boolean;
}

export type ProposalKind = "existing" | "recipe" | "leftovers" | "empty";

export interface Proposal {
  kind: ProposalKind;
  name: string;
  recipeId?: string;
  slug?: string;
  protein?: string | null;
  reasons: string[];
  /** Mealie meal plan entry id, for existing entries. */
  entryId?: number;
  /** True when this dish makes enough for next-day leftovers. */
  leftoverFriendly?: boolean;
}

export interface PlanDay {
  date: string;
  weekday: number;
  busy: boolean;
  lunch: Proposal;
  dinner: Proposal;
}

export interface WeekResponse {
  days: PlanDay[];
}

export interface GenerateRequest {
  replaceExisting: boolean;
  /** Which week: 0 = the current plan week, 1 = next week, ... */
  offset?: number;
  /** Slots to keep as-is, keyed "YYYY-MM-DD|lunch" or "YYYY-MM-DD|dinner". */
  locked?: Record<string, Proposal>;
}

export interface ApplyRequest {
  days: PlanDay[];
  replaceExisting: boolean;
}

export interface AppConfigResponse {
  aiEnabled: boolean;
  /** "Show in kitchen" is available (Home Assistant is set up). */
  kitchenDisplay: boolean;
  /** True when the passcode screen should show (nobody is signed in yet, and a passcode is set). */
  passcodeRequired: boolean;
  /** household: everything. guest: the Eat out tab only. none: not signed in. */
  role: "household" | "guest" | "none";
  /** The Cloudflare Access sign-in email, when there is one. */
  email?: string;
  busyDays: number[];
  mealieUrl?: string;
  cuisines: string[];
  categories: string[];
  dietary: FilterOption<DietId>[];
  meals: FilterOption<MealFilter>[];
  goals: FilterOption<GoalId>[];
  styles: FilterOption<StyleId>[];
  /** The "Eat out" tab (enabled when GOOGLE_MAPS_API_KEY is set). */
  dining: DiningConfig;
}

// ------------------------------------------------------------------ grocery list

export interface GroceryItem {
  id: string;
  name: string;
  /** All the amounts added up, e.g. "1½ lb" or "2 cans + 1 cup". */
  amount?: string;
  /** Extras like "14 oz" or "to taste". */
  note?: string;
  /** Recipes it's for. */
  sources: string[];
  aisle: string;
  checked: boolean;
  addedAt: number;
  checkedAt?: number;
}

export interface GroceryState {
  rev: number;
  /** Aisles in the household's store order. */
  aisles: string[];
  items: GroceryItem[];
}

export type GroceryOp = { id: string } & (
  | { type: "add"; text: string; aisle?: string; item?: string }
  | { type: "check"; item: string; checked: boolean }
  | { type: "move"; item: string; aisle: string }
  | { type: "edit"; item: string; name: string; amount?: string }
  | { type: "remove"; item: string }
  | { type: "clear"; which: "checked" | "all" }
  | { type: "order"; aisles: string[] }
);

export interface GroceryAddResult {
  added: number;
  merged: number;
  /** Names left off because they're staples or already on hand. */
  skipped: string[];
  /** Adding the week: how many planned meals were added, and how many were already on the list. */
  meals?: number;
  alreadyAdded?: number;
}

export interface GroceryAddResponse {
  result: GroceryAddResult;
  state: GroceryState;
}

// ------------------------------------------------------------------ kitchen display (Home Assistant)

export interface KitchenStatus {
  /** The Nest Hub is showing the kitchen display on request. */
  showing: boolean;
  /** The Mealie slug of the recipe it's showing (empty = the planned meal). */
  recipe?: string;
  /** When it goes back to photos (ISO time), if known. */
  until?: string;
}
