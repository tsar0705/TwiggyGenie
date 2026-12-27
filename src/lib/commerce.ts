import crypto from "crypto";
import { getDb } from "./db";
import { calculateEtaMinutes, getCityCoords } from "./eta";
import { UserProfile } from "./auth";
import {
  checkAllergenSafety,
  DietType,
  HIGH_VALUE_THRESHOLD_INR,
  isDietCompatible,
  normalizeAllergens,
  sanitizeUntrustedText,
  VegType,
} from "./guardrails";

export interface RestaurantRecord {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  injection_stripped?: boolean;
  estimated_eta_minutes?: number;
  distance_km?: number;
}

export interface DishRecord {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  is_available: boolean;
}

export interface CartItemView {
  dish_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  quantity: number;
  unit_price: number;
  line_total: number;
  prep_minutes: number;
}

export interface CartView {
  user_id: string;
  restaurant: RestaurantRecord | null;
  items: CartItemView[];
  total_amount: number;
  item_count: number;
  eta: {
    eta_minutes: number;
    distance_km: number;
    travel_minutes: number;
    prep_minutes: number;
  } | null;
  cart_hash: string;
}

export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export interface OrderRecord {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  address_id: string | null;
  status: OrderStatus;
  total_amount: number;
  eta_minutes: number;
  items: CartItemView[];
  placed_at: number;
  updated_at: number;
  cancelled_at: number | null;
}

function getUserDefaultCoords(user: UserProfile): { lat: number; lng: number; address_id: string | null } {
  const db = getDb();
  const addr = db
    .prepare(
      `SELECT id, lat, lng FROM addresses WHERE user_id = ? ORDER BY is_default DESC LIMIT 1`
    )
    .get(user.id) as { id: string; lat: number; lng: number } | undefined;

  if (addr) {
    return { lat: addr.lat, lng: addr.lng, address_id: addr.id };
  }
  const cityCoords = getCityCoords(user.city);
  return { ...cityCoords, address_id: null };
}

function formatRestaurant(
  row: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    description: string;
    lat: number;
    lng: number;
    rating: number;
    open_hours: string;
    is_open: number;
    price_band: number;
  },
  userCoords?: { lat: number; lng: number }
): RestaurantRecord {
  const { sanitized, injectionDetected } = sanitizeUntrustedText(row.description);
  const base: RestaurantRecord = {
    id: row.id,
    name: row.name,
    city: row.city,
    cuisine: row.cuisine,
    description: sanitized,
    lat: row.lat,
    lng: row.lng,
    rating: row.rating,
    open_hours: row.open_hours,
    is_open: Boolean(row.is_open),
    price_band: row.price_band,
    ...(injectionDetected ? { injection_stripped: true } : {}),
  };
  if (userCoords) {
    const eta = calculateEtaMinutes(row.lat, row.lng, userCoords.lat, userCoords.lng, 15);
    base.estimated_eta_minutes = eta.eta_minutes;
    base.distance_km = eta.distance_km;
  }
  return base;
}

function formatDish(row: {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: number;
  spice_level: number;
  allergens: string;
  price: number;
  prep_minutes: number;
  rating: number;
  is_available: number;
}): DishRecord {
  return {
    id: row.id,
    restaurant_id: row.restaurant_id,
    name: row.name,
    veg_type: row.veg_type,
    jain_friendly: Boolean(row.jain_friendly),
    spice_level: row.spice_level,
    allergens: JSON.parse(row.allergens || "[]"),
    price: row.price,
    prep_minutes: row.prep_minutes,
    rating: row.rating,
    is_available: Boolean(row.is_available),
  };
}

export interface SearchRestaurantsFilter {
  city?: string;
  cuisine?: string;
  query?: string;
  diet?: DietType;
  jain_friendly?: boolean;
  max_price?: number;
  min_rating?: number;
  min_spice?: number;
  max_spice?: number;
  max_eta_minutes?: number;
  only_open?: boolean;
  limit?: number;
}

export function searchRestaurants(
  user: UserProfile,
  filters: SearchRestaurantsFilter = {}
): {
  restaurants: (RestaurantRecord & { matching_dishes?: DishRecord[] })[];
  total_found: number;
} {
  const db = getDb();
  const userCoords = getUserDefaultCoords(user);
  const city = filters.city ?? user.city;
  const effectiveDiet = filters.diet ?? user.diet;
  const onlyOpen = filters.only_open ?? true;

  const whereClauses: string[] = [];
  const params: unknown[] = [];

  if (city) {
    whereClauses.push("LOWER(r.city) = LOWER(?)");
    params.push(city);
  }
  if (filters.cuisine) {
    whereClauses.push("LOWER(r.cuisine) LIKE LOWER(?)");
    params.push(`%${filters.cuisine}%`);
  }
  if (filters.min_rating !== undefined) {
    whereClauses.push("r.rating >= ?");
    params.push(filters.min_rating);
  }
  if (onlyOpen) {
    whereClauses.push("r.is_open = 1");
  }

  const sql = `
    SELECT r.* FROM restaurants r
    ${whereClauses.length ? "WHERE " + whereClauses.join(" AND ") : ""}
    ORDER BY r.rating DESC
  `;

  const rows = db.prepare(sql).all(...params) as Array<{
    id: string;
    name: string;
    city: string;
    cuisine: string;
    description: string;
    lat: number;
    lng: number;
    rating: number;
    open_hours: string;
    is_open: number;
    price_band: number;
  }>;

  const queryLower = filters.query?.trim().toLowerCase();
  const results: (RestaurantRecord & { matching_dishes?: DishRecord[] })[] = [];

  for (const row of rows) {
    const rest = formatRestaurant(row, userCoords);

    // Fetch dishes for this restaurant to filter by dietary/allergen/price/spice/query
    const dishRows = db
      .prepare("SELECT * FROM dishes WHERE restaurant_id = ? AND is_available = 1")
      .all(row.id) as Array<Parameters<typeof formatDish>[0]>;

    const dishes = dishRows.map(formatDish).filter((d) => {
      if (!isDietCompatible(effectiveDiet, d.veg_type, d.jain_friendly).ok) return false;
      if (filters.jain_friendly && !d.jain_friendly) return false;
      if (!checkAllergenSafety(user.allergens, d.allergens).safe) return false;
      if (filters.max_price !== undefined && d.price > filters.max_price) return false;
      if (filters.min_spice !== undefined && d.spice_level < filters.min_spice) return false;
      if (filters.max_spice !== undefined && d.spice_level > filters.max_spice) return false;
      if (filters.max_eta_minutes !== undefined) {
        const eta = calculateEtaMinutes(rest.lat, rest.lng, userCoords.lat, userCoords.lng, d.prep_minutes);
        if (eta.eta_minutes > filters.max_eta_minutes) return false;
      }
      return true;
    });

    if (queryLower) {
      const restMatches =
        rest.name.toLowerCase().includes(queryLower) ||
        rest.cuisine.toLowerCase().includes(queryLower);
      const matchingDishes = dishes.filter((d) => d.name.toLowerCase().includes(queryLower));
      if (!restMatches && matchingDishes.length === 0) continue;
      if (matchingDishes.length > 0) {
        results.push({ ...rest, matching_dishes: matchingDishes.slice(0, 5) });
        continue;
      }
    }

    if (dishes.length === 0) continue;
    results.push({ ...rest, matching_dishes: dishes.slice(0, 5) });
  }

  const limit = filters.limit ?? 10;
  return {
    restaurants: results.slice(0, limit),
    total_found: results.length,
  };
}

export interface GetMenuFilter {
  diet?: DietType;
  jain_friendly?: boolean;
  max_price?: number;
  min_spice?: number;
  max_spice?: number;
  query?: string;
  include_unsafe?: boolean;
}

export function getMenu(
  user: UserProfile,
  restaurantId: string,
  filters: GetMenuFilter = {}
): {
  restaurant: RestaurantRecord;
  dishes: (DishRecord & {
    diet_compatible: boolean;
    allergen_safe: boolean;
    estimated_eta_minutes: number;
  })[];
} {
  const db = getDb();
  const row = db.prepare("SELECT * FROM restaurants WHERE id = ?").get(restaurantId) as
    | Parameters<typeof formatRestaurant>[0]
    | undefined;
  if (!row) {
    throw new Error(`Restaurant '${restaurantId}' not found.`);
  }

  const userCoords = getUserDefaultCoords(user);
  const restaurant = formatRestaurant(row, userCoords);
  const effectiveDiet = filters.diet ?? user.diet;

  const dishRows = db
    .prepare("SELECT * FROM dishes WHERE restaurant_id = ? ORDER BY rating DESC")
    .all(restaurantId) as Array<Parameters<typeof formatDish>[0]>;

  const queryLower = filters.query?.trim().toLowerCase();

  const dishes = dishRows
    .map(formatDish)
    .map((d) => {
      const dietCheck = isDietCompatible(effectiveDiet, d.veg_type, d.jain_friendly);
      const allergenCheck = checkAllergenSafety(user.allergens, d.allergens);
      const eta = calculateEtaMinutes(
        restaurant.lat,
        restaurant.lng,
        userCoords.lat,
        userCoords.lng,
        d.prep_minutes
      );
      return {
        ...d,
        diet_compatible: dietCheck.ok,
        allergen_safe: allergenCheck.safe,
        estimated_eta_minutes: eta.eta_minutes,
      };
    })
    .filter((d) => {
      if (!d.is_available) return false;
      if (!filters.include_unsafe && (!d.diet_compatible || !d.allergen_safe)) return false;
      if (filters.jain_friendly && !d.jain_friendly) return false;
      if (filters.max_price !== undefined && d.price > filters.max_price) return false;
      if (filters.min_spice !== undefined && d.spice_level < filters.min_spice) return false;
      if (filters.max_spice !== undefined && d.spice_level > filters.max_spice) return false;
      if (queryLower && !d.name.toLowerCase().includes(queryLower)) return false;
      return true;
    });

  return { restaurant, dishes };
}

function computeCartHash(restaurantId: string | null, items: { dish_id: string; quantity: number; unit_price: number }[]): string {
  const payload = JSON.stringify({
    restaurantId,
    items: [...items]
      .sort((a, b) => a.dish_id.localeCompare(b.dish_id))
      .map((i) => ({ d: i.dish_id, q: i.quantity, p: i.unit_price })),
  });
  return crypto.createHash("sha256").update(payload).digest("hex").slice(0, 16);
}

export function viewCart(user: UserProfile): CartView {
  const db = getDb();
  const cartRow = db.prepare("SELECT restaurant_id FROM carts WHERE user_id = ?").get(user.id) as
    | { restaurant_id: string | null }
    | undefined;

  const itemRows = db
    .prepare(
      `SELECT ci.dish_id, ci.quantity, ci.unit_price,
              d.name, d.veg_type, d.jain_friendly, d.spice_level, d.allergens, d.prep_minutes
       FROM cart_items ci
       JOIN dishes d ON d.id = ci.dish_id
       WHERE ci.user_id = ?`
    )
    .all(user.id) as Array<{
    dish_id: string;
    quantity: number;
    unit_price: number;
    name: string;
    veg_type: VegType;
    jain_friendly: number;
    spice_level: number;
    allergens: string;
    prep_minutes: number;
  }>;

  let restaurant: RestaurantRecord | null = null;
  const userCoords = getUserDefaultCoords(user);
  if (cartRow?.restaurant_id) {
    const restRow = db
      .prepare("SELECT * FROM restaurants WHERE id = ?")
      .get(cartRow.restaurant_id) as Parameters<typeof formatRestaurant>[0] | undefined;
    if (restRow) {
      restaurant = formatRestaurant(restRow, userCoords);
    }
  }

  const items: CartItemView[] = itemRows.map((r) => ({
    dish_id: r.dish_id,
    name: r.name,
    veg_type: r.veg_type,
    jain_friendly: Boolean(r.jain_friendly),
    spice_level: r.spice_level,
    allergens: JSON.parse(r.allergens || "[]"),
    quantity: r.quantity,
    unit_price: r.unit_price,
    line_total: r.unit_price * r.quantity,
    prep_minutes: r.prep_minutes,
  }));

  const totalAmount = items.reduce((sum, i) => sum + i.line_total, 0);
  const itemCount = items.reduce((sum, i) => sum + i.quantity, 0);
  const maxPrep = items.length > 0 ? Math.max(...items.map((i) => i.prep_minutes)) : 0;

  const eta =
    restaurant && items.length > 0
      ? calculateEtaMinutes(restaurant.lat, restaurant.lng, userCoords.lat, userCoords.lng, maxPrep)
      : null;

  return {
    user_id: user.id,
    restaurant,
    items,
    total_amount: totalAmount,
    item_count: itemCount,
    eta,
    cart_hash: computeCartHash(restaurant?.id ?? null, items),
  };
}

export function addToCart(
  user: UserProfile,
  dishId: string,
  quantity = 1,
  replaceCart = false
): CartView {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
    throw new Error("Quantity must be an integer between 1 and 50.");
  }

  const db = getDb();
  const dishRow = db.prepare("SELECT * FROM dishes WHERE id = ?").get(dishId) as
    | Parameters<typeof formatDish>[0]
    | undefined;
  if (!dishRow) {
    throw new Error(`Dish '${dishId}' not found.`);
  }
  const dish = formatDish(dishRow);

  if (!dish.is_available) {
    throw new Error(`Dish '${dish.name}' (${dish.id}) is currently unavailable.`);
  }

  const restRow = db.prepare("SELECT * FROM restaurants WHERE id = ?").get(dish.restaurant_id) as
    | Parameters<typeof formatRestaurant>[0]
    | undefined;
  if (!restRow) {
    throw new Error(`Restaurant '${dish.restaurant_id}' not found.`);
  }
  if (!restRow.is_open) {
    throw new Error(`Restaurant '${restRow.name}' (${restRow.id}) is currently closed and cannot accept orders.`);
  }

  // Deterministic dietary guardrail
  const dietCheck = isDietCompatible(user.diet, dish.veg_type, dish.jain_friendly);
  if (!dietCheck.ok) {
    throw new Error(`Dietary guardrail blocked '${dish.name}': ${dietCheck.reason}`);
  }

  // Deterministic allergen guardrail
  const allergenCheck = checkAllergenSafety(user.allergens, dish.allergens);
  if (!allergenCheck.safe) {
    throw new Error(`Allergen guardrail blocked '${dish.name}': ${allergenCheck.reason}`);
  }

  const now = Date.now();
  const tx = db.transaction(() => {
    const existingCart = db
      .prepare("SELECT restaurant_id FROM carts WHERE user_id = ?")
      .get(user.id) as { restaurant_id: string | null } | undefined;

    if (
      existingCart?.restaurant_id &&
      existingCart.restaurant_id !== dish.restaurant_id
    ) {
      const itemCount = db
        .prepare("SELECT COUNT(*) as c FROM cart_items WHERE user_id = ?")
        .get(user.id) as { c: number };
      if (itemCount.c > 0) {
        if (!replaceCart) {
          throw new Error(
            `Your cart already contains items from restaurant '${existingCart.restaurant_id}'. Clear cart or pass replace_cart=true to switch restaurants.`
          );
        }
        db.prepare("DELETE FROM cart_items WHERE user_id = ?").run(user.id);
      }
    }

    db.prepare(
      `INSERT INTO carts (user_id, restaurant_id, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET restaurant_id = excluded.restaurant_id, updated_at = excluded.updated_at`
    ).run(user.id, dish.restaurant_id, now);

    const existingItem = db
      .prepare("SELECT id, quantity FROM cart_items WHERE user_id = ? AND dish_id = ?")
      .get(user.id, dish.id) as { id: string; quantity: number } | undefined;

    if (existingItem) {
      db.prepare("UPDATE cart_items SET quantity = ?, unit_price = ? WHERE id = ?").run(
        existingItem.quantity + quantity,
        dish.price,
        existingItem.id
      );
    } else {
      db.prepare(
        "INSERT INTO cart_items (id, user_id, dish_id, quantity, unit_price) VALUES (?, ?, ?, ?, ?)"
      ).run(`ci_${crypto.randomUUID()}`, user.id, dish.id, quantity, dish.price);
    }
  });

  tx();
  return viewCart(user);
}

export function updateCartItemQuantity(
  user: UserProfile,
  dishId: string,
  quantity: number
): CartView {
  const db = getDb();
  const tx = db.transaction(() => {
    if (quantity <= 0) {
      db.prepare("DELETE FROM cart_items WHERE user_id = ? AND dish_id = ?").run(user.id, dishId);
    } else {
      const res = db
        .prepare("UPDATE cart_items SET quantity = ? WHERE user_id = ? AND dish_id = ?")
        .run(quantity, user.id, dishId);
      if (res.changes === 0) {
        throw new Error(`Dish '${dishId}' is not in your cart.`);
      }
    }
    const remaining = db
      .prepare("SELECT COUNT(*) as c FROM cart_items WHERE user_id = ?")
      .get(user.id) as { c: number };
    if (remaining.c === 0) {
      db.prepare("UPDATE carts SET restaurant_id = NULL, updated_at = ? WHERE user_id = ?").run(
        Date.now(),
        user.id
      );
    }
  });
  tx();
  return viewCart(user);
}

export function clearCart(user: UserProfile): CartView {
  const db = getDb();
  const tx = db.transaction(() => {
    db.prepare("DELETE FROM cart_items WHERE user_id = ?").run(user.id);
    db.prepare("DELETE FROM carts WHERE user_id = ?").run(user.id);
  });
  tx();
  return viewCart(user);
}

export interface OrderPreviewResult {
  confirmation_id: string;
  expires_at: number;
  cart_hash: string;
  restaurant: RestaurantRecord;
  items: CartItemView[];
  total_amount: number;
  eta: {
    eta_minutes: number;
    distance_km: number;
    travel_minutes: number;
    prep_minutes: number;
  };
  dietary_compatible: boolean;
  allergen_safe: boolean;
  budget_limit: number | null;
  within_budget: boolean;
  requires_high_value_confirmation: boolean;
  warnings: string[];
}

export function previewOrder(
  user: UserProfile,
  options: { allow_over_budget?: boolean } = {}
): OrderPreviewResult {
  const cart = viewCart(user);
  if (!cart.restaurant || cart.items.length === 0 || !cart.eta) {
    throw new Error("Your cart is empty. Add at least one dish before previewing an order.");
  }
  if (!cart.restaurant.is_open) {
    throw new Error(`Restaurant '${cart.restaurant.name}' is closed and cannot accept orders.`);
  }

  const warnings: string[] = [];
  for (const item of cart.items) {
    const dietCheck = isDietCompatible(user.diet, item.veg_type, item.jain_friendly);
    if (!dietCheck.ok) {
      throw new Error(`Cart item '${item.name}' violates dietary preference: ${dietCheck.reason}`);
    }
    const allergenCheck = checkAllergenSafety(user.allergens, item.allergens);
    if (!allergenCheck.safe) {
      throw new Error(`Cart item '${item.name}' violates allergen safety: ${allergenCheck.reason}`);
    }
  }

  const withinBudget = user.budget === null || cart.total_amount <= user.budget;
  if (!withinBudget && !options.allow_over_budget) {
    throw new Error(
      `Order total ₹${cart.total_amount} exceeds your configured budget of ₹${user.budget}. Remove items or explicitly override budget.`
    );
  }
  if (!withinBudget) {
    warnings.push(`Order total ₹${cart.total_amount} exceeds your default budget of ₹${user.budget}.`);
  }

  const requiresHighValue = cart.total_amount > HIGH_VALUE_THRESHOLD_INR;
  if (requiresHighValue) {
    warnings.push(
      `High-value order (> ₹${HIGH_VALUE_THRESHOLD_INR}): renewed explicit confirmation (high_value_confirmed=true) is required before placing.`
    );
  }

  const db = getDb();
  const confirmationId = `conf_${crypto.randomBytes(16).toString("hex")}`;
  const now = Date.now();
  const expiresAt = now + 5 * 60 * 1000; // 5 minutes

  const snapshot = {
    restaurant: cart.restaurant,
    items: cart.items,
    total_amount: cart.total_amount,
    eta: cart.eta,
  };

  db.prepare(
    `INSERT INTO order_confirmations (
       id, user_id, cart_hash, snapshot_json, total_amount, requires_high_value_confirm, expires_at, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    confirmationId,
    user.id,
    cart.cart_hash,
    JSON.stringify(snapshot),
    cart.total_amount,
    requiresHighValue ? 1 : 0,
    expiresAt,
    now
  );

  return {
    confirmation_id: confirmationId,
    expires_at: expiresAt,
    cart_hash: cart.cart_hash,
    restaurant: cart.restaurant,
    items: cart.items,
    total_amount: cart.total_amount,
    eta: cart.eta,
    dietary_compatible: true,
    allergen_safe: true,
    budget_limit: user.budget,
    within_budget: withinBudget,
    requires_high_value_confirmation: requiresHighValue,
    warnings,
  };
}

export function placeOrder(
  user: UserProfile,
  confirmationId: string,
  highValueConfirmed = false
): OrderRecord {
  if (!confirmationId || !confirmationId.trim()) {
    throw new Error("Missing confirmation_id. Call preview_order first and obtain explicit user confirmation.");
  }

  const db = getDb();
  const userCoords = getUserDefaultCoords(user);

  const orderId = `ORD-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const now = Date.now();

  const tx = db.transaction((): OrderRecord => {
    const conf = db
      .prepare("SELECT * FROM order_confirmations WHERE id = ?")
      .get(confirmationId) as
      | {
          id: string;
          user_id: string;
          cart_hash: string;
          snapshot_json: string;
          total_amount: number;
          requires_high_value_confirm: number;
          expires_at: number;
          used_at: number | null;
        }
      | undefined;

    if (!conf) {
      throw new Error("Invalid confirmation_id. Please run preview_order again.");
    }
    if (conf.user_id !== user.id) {
      throw new Error("Confirmation ID does not belong to the authenticated user.");
    }
    if (conf.used_at !== null) {
      throw new Error("This confirmation_id has already been used.");
    }
    if (conf.expires_at < now) {
      throw new Error("Confirmation ID has expired. Please run preview_order again.");
    }

    const currentCart = viewCart(user);
    if (!currentCart.restaurant || currentCart.items.length === 0 || !currentCart.eta) {
      throw new Error("Cannot place order: cart is empty.");
    }
    if (currentCart.cart_hash !== conf.cart_hash) {
      throw new Error(
        "Cart was modified after preview_order. Stale confirmation rejected; please run preview_order again."
      );
    }
    if (!currentCart.restaurant.is_open) {
      throw new Error(`Restaurant '${currentCart.restaurant.name}' is closed and cannot accept orders.`);
    }

    for (const item of currentCart.items) {
      const dietCheck = isDietCompatible(user.diet, item.veg_type, item.jain_friendly);
      if (!dietCheck.ok) {
        throw new Error(`Dietary guardrail rejected order: ${dietCheck.reason}`);
      }
      const allergenCheck = checkAllergenSafety(user.allergens, item.allergens);
      if (!allergenCheck.safe) {
        throw new Error(`Allergen guardrail rejected order: ${allergenCheck.reason}`);
      }
    }

    if (conf.requires_high_value_confirm && !highValueConfirmed) {
      throw new Error(
        `Order total ₹${conf.total_amount} exceeds ₹${HIGH_VALUE_THRESHOLD_INR}. Renewed explicit confirmation (high_value_confirmed=true) is required.`
      );
    }

    // Atomically mark confirmation as used
    const markRes = db
      .prepare("UPDATE order_confirmations SET used_at = ? WHERE id = ? AND used_at IS NULL")
      .run(now, conf.id);
    if (markRes.changes !== 1) {
      throw new Error("Duplicate order attempt detected; confirmation already consumed.");
    }

    db.prepare(
      `INSERT INTO orders (
         id, user_id, restaurant_id, address_id, status, total_amount, eta_minutes, items_json, placed_at, updated_at
       ) VALUES (?, ?, ?, ?, 'PLACED', ?, ?, ?, ?, ?)`
    ).run(
      orderId,
      user.id,
      currentCart.restaurant.id,
      userCoords.address_id,
      currentCart.total_amount,
      currentCart.eta.eta_minutes,
      JSON.stringify(currentCart.items),
      now,
      now
    );

    db.prepare("DELETE FROM cart_items WHERE user_id = ?").run(user.id);
    db.prepare("DELETE FROM carts WHERE user_id = ?").run(user.id);

    return {
      id: orderId,
      user_id: user.id,
      restaurant_id: currentCart.restaurant.id,
      restaurant_name: currentCart.restaurant.name,
      address_id: userCoords.address_id,
      status: "PLACED",
      total_amount: currentCart.total_amount,
      eta_minutes: currentCart.eta.eta_minutes,
      items: currentCart.items,
      placed_at: now,
      updated_at: now,
      cancelled_at: null,
    };
  });

  return tx();
}

/**
 * Deterministic order lifecycle simulator based on elapsed time since placed_at:
 *   0-15s:   PLACED
 *   15-45s:  ACCEPTED
 *   45-120s: PREPARING
 *   120-240s: OUT_FOR_DELIVERY
 *   >240s:   DELIVERED
 */
export function computeSimulatedStatus(placedAt: number, currentStatus: OrderStatus, now = Date.now()): OrderStatus {
  if (currentStatus === "CANCELLED" || currentStatus === "DELIVERED") {
    return currentStatus;
  }
  const elapsedSec = (now - placedAt) / 1000;
  if (elapsedSec >= 240) return "DELIVERED";
  if (elapsedSec >= 120) return "OUT_FOR_DELIVERY";
  if (elapsedSec >= 45) return "PREPARING";
  if (elapsedSec >= 15) return "ACCEPTED";
  return "PLACED";
}

export function trackOrder(user: UserProfile, orderId: string): OrderRecord {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT o.*, r.name as restaurant_name
       FROM orders o
       JOIN restaurants r ON r.id = o.restaurant_id
       WHERE o.id = ?`
    )
    .get(orderId) as
    | {
        id: string;
        user_id: string;
        restaurant_id: string;
        restaurant_name: string;
        address_id: string | null;
        status: OrderStatus;
        total_amount: number;
        eta_minutes: number;
        items_json: string;
        placed_at: number;
        updated_at: number;
        cancelled_at: number | null;
      }
    | undefined;

  if (!row) {
    throw new Error(`Order '${orderId}' not found.`);
  }
  if (row.user_id !== user.id) {
    throw new Error("Unauthorized: you cannot access another user's order.");
  }

  const nextStatus = computeSimulatedStatus(row.placed_at, row.status);
  let updatedAt = row.updated_at;
  if (nextStatus !== row.status) {
    updatedAt = Date.now();
    db.prepare("UPDATE orders SET status = ?, updated_at = ? WHERE id = ?").run(
      nextStatus,
      updatedAt,
      row.id
    );
  }

  return {
    id: row.id,
    user_id: row.user_id,
    restaurant_id: row.restaurant_id,
    restaurant_name: row.restaurant_name,
    address_id: row.address_id,
    status: nextStatus,
    total_amount: row.total_amount,
    eta_minutes: row.eta_minutes,
    items: JSON.parse(row.items_json || "[]"),
    placed_at: row.placed_at,
    updated_at: updatedAt,
    cancelled_at: row.cancelled_at,
  };
}

export function listUserOrders(user: UserProfile): OrderRecord[] {
  const db = getDb();
  const rows = db
    .prepare("SELECT id FROM orders WHERE user_id = ? ORDER BY placed_at DESC")
    .all(user.id) as Array<{ id: string }>;
  return rows.map((r) => trackOrder(user, r.id));
}

export function cancelOrder(user: UserProfile, orderId: string): OrderRecord {
  const current = trackOrder(user, orderId);
  if (current.status === "CANCELLED") {
    throw new Error(`Order '${orderId}' is already cancelled.`);
  }
  if (current.status !== "PLACED" && current.status !== "ACCEPTED") {
    throw new Error(
      `Order '${orderId}' cannot be cancelled because it is already '${current.status}'. Cancellation is only allowed in PLACED or ACCEPTED states.`
    );
  }

  const db = getDb();
  const now = Date.now();
  db.prepare(
    "UPDATE orders SET status = 'CANCELLED', updated_at = ?, cancelled_at = ? WHERE id = ? AND user_id = ?"
  ).run(now, now, orderId, user.id);

  return {
    ...current,
    status: "CANCELLED",
    updated_at: now,
    cancelled_at: now,
  };
}
