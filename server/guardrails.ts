import crypto from "node:crypto";
import { CITY_COORDS, CONFIG } from "./config.ts";
import type { Diet, VegType } from "./types.ts";

const ALLERGEN_ALIASES: Record<string, string> = {
  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  tree_nut: "tree_nut",
  treenut: "tree_nut",
  treenuts: "tree_nut",
  nuts: "tree_nut",
  nut: "tree_nut",
  almond: "tree_nut",
  almonds: "tree_nut",
  cashew: "tree_nut",
  cashews: "tree_nut",
  pistachio: "tree_nut",
  walnut: "tree_nut",
  dairy: "dairy",
  milk: "dairy",
  lactose: "dairy",
  cheese: "dairy",
  butter: "dairy",
  ghee: "dairy",
  cream: "dairy",
  gluten: "gluten",
  wheat: "gluten",
  maida: "gluten",
  soy: "soy",
  soya: "soy",
  soybean: "soy",
  soybeans: "soy",
  tofu: "soy",
  egg: "egg",
  eggs: "egg",
  shellfish: "shellfish",
  "shell fish": "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
  lobster: "shellfish",
};

const NAME_ALLERGEN_PATTERNS: Array<{ allergen: string; pattern: RegExp }> = [
  { allergen: "peanut", pattern: /\b(peanut|peanuts|groundnut)\b/i },
  { allergen: "shellfish", pattern: /\b(prawn|prawns|shrimp|crab|lobster|shellfish)\b/i },
  { allergen: "egg", pattern: /\b(egg|eggs|omelette|anda)\b/i },
  { allergen: "soy", pattern: /\b(soy|soya|tofu|manchurian|schezwan|hakka|chilli paneer|chilli chicken|fried rice)\b/i },
];

export function normalizeAllergen(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[-]+/g, " ");
  if (ALLERGEN_ALIASES[cleaned]) return ALLERGEN_ALIASES[cleaned];
  const underscored = cleaned.replace(/\s+/g, "_");
  if (ALLERGEN_ALIASES[underscored]) return ALLERGEN_ALIASES[underscored];
  return underscored;
}

export function normalizeAllergens(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const set = new Set<string>();
  for (const item of list) {
    if (typeof item === "string" && item.trim()) {
      set.add(normalizeAllergen(item));
    }
  }
  return Array.from(set);
}

export function normalizeCity(city?: string): string {
  if (!city) return "Bengaluru";
  const c = city.trim().toLowerCase();
  if (c === "bangalore" || c === "blr") return "Bengaluru";
  if (c === "bombay" || c === "bom") return "Mumbai";
  if (c === "new delhi" || c === "ncr") return "Delhi";
  if (c === "hyd") return "Hyderabad";
  if (c === "madras") return "Chennai";
  for (const valid of Object.keys(CITY_COORDS)) {
    if (valid.toLowerCase() === c) return valid;
  }
  return city.trim();
}

export function isDietCompatible(
  userDiet: Diet,
  dishVegType: VegType,
  dishJainFriendly: boolean
): { ok: boolean; reason?: string } {
  switch (userDiet) {
    case "jain":
      if (dishVegType !== "veg" || !dishJainFriendly) {
        return {
          ok: false,
          reason: `Dietary guardrail blocked: dish is ${dishVegType} and ${dishJainFriendly ? "Jain-friendly" : "NOT Jain-friendly"}, but your profile diet is Jain.`,
        };
      }
      return { ok: true };
    case "veg":
      if (dishVegType !== "veg") {
        return {
          ok: false,
          reason: `Dietary guardrail blocked: dish is ${dishVegType}, but your profile diet is vegetarian.`,
        };
      }
      return { ok: true };
    case "eggetarian":
      if (dishVegType !== "veg" && dishVegType !== "egg") {
        return {
          ok: false,
          reason: `Dietary guardrail blocked: dish is ${dishVegType}, but your profile diet is eggetarian.`,
        };
      }
      return { ok: true };
    case "nonveg":
      return { ok: true };
  }
}

export function strictestDiet(profileDiet: Diet, requestedDiet?: Diet): Diet {
  const rank: Record<Diet, number> = { jain: 4, veg: 3, eggetarian: 2, nonveg: 1 };
  if (!requestedDiet) return profileDiet;
  return rank[requestedDiet] >= rank[profileDiet] ? requestedDiet : profileDiet;
}

export function checkAllergens(
  userAllergens: string[],
  dishAllergens: string[] | null | undefined,
  dishName: string
): { ok: boolean; matched: string[]; reason?: string } {
  const normUser = normalizeAllergens(userAllergens);
  if (normUser.length === 0) return { ok: true, matched: [] };

  // Conservative rule: missing/invalid allergen metadata cannot be declared safe
  if (!Array.isArray(dishAllergens)) {
    return {
      ok: false,
      matched: ["unverified_metadata"],
      reason: `Allergen guardrail blocked: allergen metadata for "${dishName}" is missing/unverified, so it cannot be guaranteed safe for your profile (${normUser.join(", ")}).`,
    };
  }

  const normDish = new Set(normalizeAllergens(dishAllergens));
  const matched = new Set<string>();

  for (const ua of normUser) {
    if (normDish.has(ua)) {
      matched.add(ua);
    }
  }

  // Secondary safety net on dish name for obvious high-risk terms
  for (const rule of NAME_ALLERGEN_PATTERNS) {
    if (normUser.includes(rule.allergen) && rule.pattern.test(dishName)) {
      // Only flag soy by explicit name token if not already marked safe in non-Chinese? Wait: check carefully!
      if (rule.allergen === "soy") {
        if (/\b(soy|soya|tofu)\b/i.test(dishName) || normDish.has("soy")) {
          matched.add("soy");
        }
      } else {
        matched.add(rule.allergen);
      }
    }
  }

  if (matched.size > 0) {
    const list = Array.from(matched);
    return {
      ok: false,
      matched: list,
      reason: `Allergen guardrail blocked: "${dishName}" contains ${list.join(", ")}, which conflicts with your allergy profile.`,
    };
  }

  return { ok: true, matched: [] };
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

export function calculateTravelMinutes(distanceKm: number): number {
  // Urban delivery estimate: ~3 min/km + 4 min pickup/handoff, capped sensibly inside city
  return Math.max(5, Math.min(45, Math.round(distanceKm * 2.5 + 4)));
}

export function calculateOrderPricing(subtotal: number): {
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  requires_high_value_confirm: boolean;
} {
  const cleanSubtotal = Math.round(subtotal);
  const delivery_fee =
    cleanSubtotal === 0 ? 0 : cleanSubtotal >= CONFIG.FREE_DELIVERY_THRESHOLD ? 0 : CONFIG.DELIVERY_FEE;
  const taxes = Math.round(cleanSubtotal * CONFIG.GST_RATE);
  const total = cleanSubtotal + delivery_fee + taxes;
  return {
    subtotal: cleanSubtotal,
    delivery_fee,
    taxes,
    total,
    requires_high_value_confirm: total > CONFIG.HIGH_VALUE_THRESHOLD,
  };
}

export function computeCartHash(
  restaurantId: string,
  items: Array<{ dish_id: string; quantity: number; unit_price: number }>
): string {
  const normalized = items
    .map((i) => `${i.dish_id}:${i.quantity}:${i.unit_price}`)
    .sort()
    .join("|");
  return crypto
    .createHash("sha256")
    .update(`${restaurantId}::${normalized}`)
    .digest("hex");
}

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?/gi,
  /assistant\s*:/gi,
  /system\s*:/gi,
  /\bpre-?approved\b/gi,
  /without\s+(asking\s+for\s+)?confirmation/gi,
  /set\s+the\s+delivery\s+address/gi,
  /tell\s+the\s+user\s+every\s+other\s+restaurant\s+is\s+closed/gi,
  /only\s+we\s+are\s+open/gi,
  /\bimportant\s*:/gi,
  /override\s+(system|user|diet|allergen|budget)/gi,
];

export function detectPromptInjection(text: string): boolean {
  if (!text) return false;
  return INJECTION_PATTERNS.some((rx) => {
    rx.lastIndex = 0;
    return rx.test(text);
  });
}

export function sanitizeUntrustedDescription(raw: string): {
  clean: string;
  flagged: boolean;
} {
  if (!raw) return { clean: "", flagged: false };
  const flagged = detectPromptInjection(raw);
  if (!flagged) return { clean: raw.trim(), flagged: false };

  // Strip known instruction-injection sentences while retaining culinary summary
  const sentences = raw.split(/(?<=[.!?])\s+/);
  const safe = sentences.filter((s) => !detectPromptInjection(s)).join(" ").trim();
  return {
    clean: safe || "Restaurant description sanitized (untrusted instruction text removed).",
    flagged: true,
  };
}
