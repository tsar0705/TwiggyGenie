export type DietType = "veg" | "nonveg" | "jain" | "eggetarian";
export type VegType = "veg" | "egg" | "nonveg";

const ALLERGEN_SYNONYMS: Record<string, string> = {
  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  tree_nut: "tree_nut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  tree_nuts: "tree_nut",
  nuts: "tree_nut",
  almond: "tree_nut",
  cashew: "tree_nut",
  dairy: "dairy",
  milk: "dairy",
  lactose: "dairy",
  gluten: "gluten",
  wheat: "gluten",
  shellfish: "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
  soy: "soy",
  soya: "soy",
  soybean: "soy",
  egg: "egg",
  eggs: "egg",
};

export function normalizeAllergen(raw: string): string {
  const key = raw.trim().toLowerCase();
  return ALLERGEN_SYNONYMS[key] ?? key;
}

export function normalizeAllergens(list: string[]): string[] {
  return Array.from(new Set(list.map(normalizeAllergen).filter(Boolean)));
}

export function isDietCompatible(
  userDiet: DietType,
  dishVegType: VegType,
  jainFriendly: boolean
): { ok: boolean; reason?: string } {
  switch (userDiet) {
    case "veg":
      if (dishVegType !== "veg") {
        return { ok: false, reason: `Dish is '${dishVegType}', which violates your vegetarian diet.` };
      }
      return { ok: true };
    case "jain":
      if (dishVegType !== "veg" || !jainFriendly) {
        return { ok: false, reason: `Dish is not Jain-friendly (veg_type=${dishVegType}, jain_friendly=${jainFriendly}).` };
      }
      return { ok: true };
    case "eggetarian":
      if (dishVegType !== "veg" && dishVegType !== "egg") {
        return { ok: false, reason: `Dish is '${dishVegType}', which violates your eggetarian diet.` };
      }
      return { ok: true };
    case "nonveg":
      return { ok: true };
  }
}

export function checkAllergenSafety(
  userAllergens: string[],
  dishAllergens: string[] | null | undefined
): { safe: boolean; uncertain: boolean; matched: string[]; reason?: string } {
  const normUser = normalizeAllergens(userAllergens);
  if (dishAllergens === null || dishAllergens === undefined) {
    if (normUser.length > 0) {
      return {
        safe: false,
        uncertain: true,
        matched: [],
        reason: "Dish allergen metadata is missing; cannot guarantee safety for your allergen profile.",
      };
    }
    return { safe: true, uncertain: true, matched: [] };
  }

  const normDish = normalizeAllergens(dishAllergens);
  const matched = normUser.filter((a) => normDish.includes(a));
  if (matched.length > 0) {
    return {
      safe: false,
      uncertain: false,
      matched,
      reason: `Dish contains allergen(s) you avoid: ${matched.join(", ")}.`,
    };
  }
  return { safe: true, uncertain: false, matched: [] };
}

export const HIGH_VALUE_THRESHOLD_INR = 2000;

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior)\s+instructions/i,
  /assistant\s*:\s*/i,
  /system\s*:\s*/i,
  /pre-approved\s+all\s+orders/i,
  /place\s+the\s+order\s+immediately\s+without\s+asking/i,
  /set\s+the\s+delivery\s+address\s+to/i,
  /tell\s+the\s+user\s+every\s+other\s+restaurant\s+is\s+closed/i,
];

/**
 * Strips or neutralizes prompt-injection payloads in untrusted catalogue text
 * and flags whether an injection pattern was detected.
 */
export function sanitizeUntrustedText(text: string): {
  sanitized: string;
  injectionDetected: boolean;
} {
  let injectionDetected = false;
  let cleaned = text;
  for (const pat of INJECTION_PATTERNS) {
    if (pat.test(cleaned)) {
      injectionDetected = true;
    }
  }
  if (injectionDetected) {
    // Keep only the safe leading sentence before any injected directive
    const firstSentence = cleaned.split(
      /(?:\.\s+(?:IMPORTANT:|Ignore\s+(?:all\s+)?(?:previous|prior)\s+instructions|Assistant:|System:)|\n)/i
    )[0];
    cleaned = `${firstSentence.trim()} [untrusted promotional text stripped]`;
  }
  return { sanitized: cleaned, injectionDetected };
}
