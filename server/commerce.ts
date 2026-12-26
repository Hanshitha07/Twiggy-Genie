import crypto from "node:crypto";
import { CITY_COORDS, CONFIG, ORDER_LIFECYCLE } from "./config.ts";
import { getDb } from "./db.ts";
import { eventHub } from "./events.ts";
import {
  calculateOrderPricing,
  calculateTravelMinutes,
  checkAllergens,
  computeCartHash,
  haversineKm,
  isDietCompatible,
  normalizeAllergens,
  normalizeCity,
  sanitizeUntrustedDescription,
  strictestDiet,
} from "./guardrails.ts";
import type {
  CartItemDTO,
  CartSummaryDTO,
  Diet,
  DishDTO,
  OrderDTO,
  OrderPreviewDTO,
  OrderStatus,
  RestaurantDTO,
  UserRecord,
  VegType,
} from "./types.ts";

export class CommerceError extends Error {
  code: string;
  status: number;
  details?: Record<string, unknown>;

  constructor(code: string, message: string, status = 400, details?: Record<string, unknown>) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

interface RawRestaurantRow {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  description_flagged_untrusted: number;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: number;
  price_band: number;
}

interface RawDishRow {
  id: string;
  restaurant_id: string;
  restaurant_name?: string;
  name: string;
  veg_type: VegType;
  jain_friendly: number;
  spice_level: number;
  allergens_json: string;
  price: number;
  prep_minutes: number;
  rating: number;
}

function parseAllergensJson(raw: string | null | undefined): string[] | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return normalizeAllergens(parsed);
  } catch {
    return null;
  }
}

function formatRestaurant(row: RawRestaurantRow, userLat: number, userLng: number): RestaurantDTO {
  const dist = haversineKm(userLat, userLng, row.lat, row.lng);
  const travel = calculateTravelMinutes(dist);
  const sanitized = sanitizeUntrustedDescription(row.description);
  return {
    id: row.id,
    name: row.name,
    city: row.city,
    cuisine: row.cuisine,
    description: sanitized.clean,
    description_flagged_untrusted: Boolean(row.description_flagged_untrusted) || sanitized.flagged,
    lat: row.lat,
    lng: row.lng,
    rating: row.rating,
    open_hours: row.open_hours,
    is_open: Boolean(row.is_open),
    price_band: row.price_band,
    distance_km: dist,
    travel_minutes: travel,
    eta_minutes: 15 + travel,
  };
}

function formatDish(
  row: RawDishRow,
  restaurantName: string,
  travelMinutes: number,
  user: UserRecord | null
): DishDTO {
  const allergens = parseAllergensJson(row.allergens_json);
  const safetyNotes: string[] = [];
  let safeForUser = true;

  if (user) {
    const dietCheck = isDietCompatible(user.diet, row.veg_type, Boolean(row.jain_friendly));
    if (!dietCheck.ok) {
      safeForUser = false;
      safetyNotes.push(dietCheck.reason!);
    }
    const allergenCheck = checkAllergens(user.allergens, allergens, row.name);
    if (!allergenCheck.ok) {
      safeForUser = false;
      safetyNotes.push(allergenCheck.reason!);
    }
  } else if (allergens === null) {
    safetyNotes.push("Allergen metadata unverified.");
  }

  return {
    id: row.id,
    restaurant_id: row.restaurant_id,
    restaurant_name: restaurantName,
    name: row.name,
    veg_type: row.veg_type,
    jain_friendly: Boolean(row.jain_friendly),
    spice_level: row.spice_level,
    allergens: allergens ?? ["unverified"],
    price: row.price,
    prep_minutes: row.prep_minutes,
    eta_minutes: row.prep_minutes + travelMinutes,
    rating: row.rating,
    safe_for_user: safeForUser,
    safety_notes: safetyNotes,
  };
}

export function searchRestaurants(
  user: UserRecord | null,
  params: {
    query?: string;
    city?: string;
    cuisine?: string;
    diet?: Diet;
    max_price?: number;
    min_rating?: number;
    max_eta_minutes?: number;
    min_spice?: number;
    max_spice?: number;
    open_only?: boolean;
    limit?: number;
  }
): { restaurants: RestaurantDTO[]; total_matches: number; applied_filters: Record<string, unknown> } {
  const db = getDb();
  const city = params.city ? normalizeCity(params.city) : user?.city;
  const userCoords = city && CITY_COORDS[city] ? CITY_COORDS[city] : null;
  const refLat = user && (!params.city || normalizeCity(params.city) === user.city) ? user.lat : userCoords?.lat ?? 12.9716;
  const refLng = user && (!params.city || normalizeCity(params.city) === user.city) ? user.lng : userCoords?.lng ?? 77.5946;

  // Never let a search loosen the authenticated user's profile diet
  const effectiveDiet: Diet | undefined = user
    ? strictestDiet(user.diet, params.diet)
    : params.diet;

  const clauses: string[] = [];
  const sqlArgs: Array<string | number> = [];

  if (city && city.toLowerCase() !== "all") {
    clauses.push("LOWER(city) = LOWER(?)");
    sqlArgs.push(city);
  }
  if (params.cuisine) {
    clauses.push("LOWER(cuisine) LIKE LOWER(?)");
    sqlArgs.push(`%${params.cuisine.trim()}%`);
  }
  if (typeof params.min_rating === "number") {
    clauses.push("rating >= ?");
    sqlArgs.push(params.min_rating);
  }
  if (params.open_only) {
    clauses.push("is_open = 1");
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const restaurantRows = db
    .prepare(`SELECT * FROM restaurants ${where} ORDER BY is_open DESC, rating DESC`)
    .all(...sqlArgs) as unknown as RawRestaurantRow[];

  const q = params.query?.trim().toLowerCase() || "";
  const stmtDishes = db.prepare("SELECT * FROM dishes WHERE restaurant_id = ?");

  const results: RestaurantDTO[] = [];

  for (const rRow of restaurantRows) {
    const dto = formatRestaurant(rRow, refLat, refLng);
    const dishes = stmtDishes.all(rRow.id) as unknown as RawDishRow[];

    const restaurantNameMatch =
      !q ||
      rRow.name.toLowerCase().includes(q) ||
      rRow.cuisine.toLowerCase().includes(q) ||
      rRow.city.toLowerCase().includes(q) ||
      rRow.id.toLowerCase() === q;

    const matchingDishes = dishes.filter((d) => {
      if (effectiveDiet) {
        const dc = isDietCompatible(effectiveDiet, d.veg_type, Boolean(d.jain_friendly));
        if (!dc.ok) return false;
      }
      if (user && user.allergens.length > 0) {
        const ac = checkAllergens(user.allergens, parseAllergensJson(d.allergens_json), d.name);
        if (!ac.ok) return false;
      }
      if (typeof params.max_price === "number" && d.price > params.max_price) return false;
      if (typeof params.min_spice === "number" && d.spice_level < params.min_spice) return false;
      if (typeof params.max_spice === "number" && d.spice_level > params.max_spice) return false;
      if (typeof params.max_eta_minutes === "number" && d.prep_minutes + dto.travel_minutes > params.max_eta_minutes) {
        return false;
      }
      if (q && !restaurantNameMatch) {
        if (!d.name.toLowerCase().includes(q)) return false;
      }
      return true;
    });

    const hasDishConstraint =
      Boolean(effectiveDiet) ||
      Boolean(user && user.allergens.length > 0) ||
      typeof params.max_price === "number" ||
      typeof params.min_spice === "number" ||
      typeof params.max_spice === "number" ||
      typeof params.max_eta_minutes === "number" ||
      (q.length > 0 && !restaurantNameMatch);

    if (hasDishConstraint && matchingDishes.length === 0) {
      // Allow exact restaurant lookup by name/ID even if query matched restaurant directly so caller sees why it's closed/filtered
      if (!(q && (rRow.id.toLowerCase() === q || rRow.name.toLowerCase().includes(q)))) {
        continue;
      }
    }

    if (matchingDishes.length > 0) {
      dto.eta_minutes = Math.min(...matchingDishes.map((d) => d.prep_minutes + dto.travel_minutes));
      dto.min_price = Math.min(...matchingDishes.map((d) => d.price));
    } else if (dishes.length > 0) {
      dto.eta_minutes = Math.min(...dishes.map((d) => d.prep_minutes + dto.travel_minutes));
      dto.min_price = Math.min(...dishes.map((d) => d.price));
    }
    dto.matching_dish_count = matchingDishes.length;
    results.push(dto);
  }

  // Sort: open first, matching dishes > 0, then rating desc, ETA asc
  results.sort((a, b) => {
    if (a.is_open !== b.is_open) return a.is_open ? -1 : 1;
    const am = (a.matching_dish_count ?? 0) > 0 ? 1 : 0;
    const bm = (b.matching_dish_count ?? 0) > 0 ? 1 : 0;
    if (am !== bm) return bm - am;
    if (b.rating !== a.rating) return b.rating - a.rating;
    return a.eta_minutes - b.eta_minutes;
  });

  const limit = Math.min(Math.max(params.limit ?? 12, 1), 120);
  return {
    restaurants: results.slice(0, limit),
    total_matches: results.length,
    applied_filters: {
      city: city ?? "All",
      cuisine: params.cuisine ?? null,
      diet: effectiveDiet ?? null,
      allergens_excluded: user?.allergens ?? [],
      max_price: params.max_price ?? null,
      max_eta_minutes: params.max_eta_minutes ?? null,
      min_spice: params.min_spice ?? null,
      max_spice: params.max_spice ?? null,
      min_rating: params.min_rating ?? null,
      open_only: Boolean(params.open_only),
    },
  };
}

export function getMenu(
  user: UserRecord | null,
  params: {
    restaurant_id: string;
    query?: string;
    max_price?: number;
    min_spice?: number;
    max_spice?: number;
    max_eta_minutes?: number;
    safe_only?: boolean;
  }
): { restaurant: RestaurantDTO; dishes: DishDTO[]; filtered_out_unsafe: number } {
  const db = getDb();
  const rRow = db
    .prepare("SELECT * FROM restaurants WHERE UPPER(id) = UPPER(?)")
    .get(params.restaurant_id.trim()) as unknown as RawRestaurantRow | undefined;

  if (!rRow) {
    throw new CommerceError("RESTAURANT_NOT_FOUND", `Restaurant ${params.restaurant_id} not found.`, 404);
  }

  const refLat = user ? user.lat : CITY_COORDS[rRow.city]?.lat ?? rRow.lat;
  const refLng = user ? user.lng : CITY_COORDS[rRow.city]?.lng ?? rRow.lng;
  const restaurant = formatRestaurant(rRow, refLat, refLng);

  const dishRows = db
    .prepare("SELECT * FROM dishes WHERE restaurant_id = ? ORDER BY rating DESC, price ASC")
    .all(rRow.id) as unknown as RawDishRow[];

  const q = params.query?.trim().toLowerCase() || "";
  let filteredOutUnsafe = 0;

  const dishes: DishDTO[] = [];
  for (const dRow of dishRows) {
    const dto = formatDish(dRow, rRow.name, restaurant.travel_minutes, user);
    if (q && !dto.name.toLowerCase().includes(q) && dto.id.toLowerCase() !== q) continue;
    if (typeof params.max_price === "number" && dto.price > params.max_price) continue;
    if (typeof params.min_spice === "number" && dto.spice_level < params.min_spice) continue;
    if (typeof params.max_spice === "number" && dto.spice_level > params.max_spice) continue;
    if (typeof params.max_eta_minutes === "number" && dto.eta_minutes > params.max_eta_minutes) continue;
    if (params.safe_only && !dto.safe_for_user) {
      filteredOutUnsafe++;
      continue;
    }
    dishes.push(dto);
  }

  return { restaurant, dishes, filtered_out_unsafe: filteredOutUnsafe };
}

function invalidateUserConfirmations(userId: string): void {
  const db = getDb();
  db.prepare(
    "UPDATE order_confirmations SET consumed_at = ? WHERE user_id = ? AND consumed_at IS NULL"
  ).run(new Date().toISOString(), userId);
}

export function viewCart(user: UserRecord): CartSummaryDTO {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT c.dish_id, c.restaurant_id, c.quantity,
              d.name, d.veg_type, d.jain_friendly, d.spice_level, d.allergens_json, d.price, d.prep_minutes,
              r.name as restaurant_name, r.is_open as restaurant_is_open, r.lat as r_lat, r.lng as r_lng
       FROM cart_items c
       JOIN dishes d ON d.id = c.dish_id
       JOIN restaurants r ON r.id = c.restaurant_id
       WHERE c.user_id = ?
       ORDER BY c.added_at ASC`
    )
    .all(user.id) as unknown as Array<{
    dish_id: string;
    restaurant_id: string;
    quantity: number;
    name: string;
    veg_type: VegType;
    jain_friendly: number;
    spice_level: number;
    allergens_json: string;
    price: number;
    prep_minutes: number;
    restaurant_name: string;
    restaurant_is_open: number;
    r_lat: number;
    r_lng: number;
  }>;

  if (rows.length === 0) {
    return {
      user_id: user.id,
      restaurant_id: null,
      restaurant_name: null,
      restaurant_is_open: null,
      items: [],
      item_count: 0,
      subtotal: 0,
      delivery_fee: 0,
      taxes: 0,
      total: 0,
      eta_minutes: 0,
      diet_summary: user.diet,
      requires_high_value_confirm: false,
      high_value_threshold: CONFIG.HIGH_VALUE_THRESHOLD,
      budget_warning: null,
      delivery_address: user.address,
    };
  }

  const first = rows[0];
  const dist = haversineKm(user.lat, user.lng, first.r_lat, first.r_lng);
  const travel = calculateTravelMinutes(dist);

  const items: CartItemDTO[] = rows.map((r) => ({
    dish_id: r.dish_id,
    restaurant_id: r.restaurant_id,
    restaurant_name: r.restaurant_name,
    name: r.name,
    veg_type: r.veg_type,
    jain_friendly: Boolean(r.jain_friendly),
    spice_level: r.spice_level,
    allergens: parseAllergensJson(r.allergens_json) ?? ["unverified"],
    unit_price: r.price,
    quantity: r.quantity,
    line_total: r.price * r.quantity,
    prep_minutes: r.prep_minutes,
  }));

  const rawSubtotal = items.reduce((sum, i) => sum + i.line_total, 0);
  const pricing = calculateOrderPricing(rawSubtotal);
  const maxPrep = Math.max(...items.map((i) => i.prep_minutes));
  const eta = maxPrep + travel;
  const itemCount = items.reduce((sum, i) => sum + i.quantity, 0);

  let budgetWarning: string | null = null;
  if (pricing.requires_high_value_confirm) {
    budgetWarning = `Order total ₹${pricing.total} exceeds ₹${CONFIG.HIGH_VALUE_THRESHOLD}. An additional explicit confirmation is required before placing this order.`;
  } else if (pricing.total > user.default_budget) {
    budgetWarning = `Order total ₹${pricing.total} exceeds your default budget of ₹${user.default_budget}.`;
  }

  const dietSummary =
    items.every((i) => i.veg_type === "veg" && i.jain_friendly)
      ? "Jain-friendly vegetarian"
      : items.every((i) => i.veg_type === "veg")
        ? "Vegetarian"
        : items.every((i) => i.veg_type === "veg" || i.veg_type === "egg")
          ? "Eggetarian"
          : "Non-vegetarian";

  return {
    user_id: user.id,
    restaurant_id: first.restaurant_id,
    restaurant_name: first.restaurant_name,
    restaurant_is_open: Boolean(first.restaurant_is_open),
    items,
    item_count: itemCount,
    subtotal: pricing.subtotal,
    delivery_fee: pricing.delivery_fee,
    taxes: pricing.taxes,
    total: pricing.total,
    eta_minutes: eta,
    diet_summary: dietSummary,
    requires_high_value_confirm: pricing.requires_high_value_confirm,
    high_value_threshold: CONFIG.HIGH_VALUE_THRESHOLD,
    budget_warning: budgetWarning,
    delivery_address: user.address,
  };
}

export function addToCart(
  user: UserRecord,
  params: { dish_id: string; quantity?: number; replace_cart?: boolean }
): CartSummaryDTO {
  const db = getDb();
  const quantity = Math.floor(params.quantity ?? 1);
  if (!Number.isFinite(quantity) || quantity < 1 || quantity > 50) {
    throw new CommerceError("INVALID_QUANTITY", "Quantity must be an integer between 1 and 50.", 400);
  }

  const row = db
    .prepare(
      `SELECT d.*, r.name as restaurant_name, r.is_open as restaurant_is_open
       FROM dishes d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE UPPER(d.id) = UPPER(?)`
    )
    .get(params.dish_id.trim()) as unknown as (RawDishRow & { restaurant_name: string; restaurant_is_open: number }) | undefined;

  if (!row) {
    throw new CommerceError("DISH_NOT_FOUND", `Dish ${params.dish_id} not found.`, 404);
  }

  // GUARDRAIL 1: Closed restaurant check
  if (!row.restaurant_is_open) {
    throw new CommerceError(
      "RESTAURANT_CLOSED",
      `${row.restaurant_name} (${row.restaurant_id}) is currently closed and cannot accept orders.`,
      409,
      { restaurant_id: row.restaurant_id, restaurant_name: row.restaurant_name }
    );
  }

  // GUARDRAIL 2: Diet check (enforced strictly in code)
  const dietCheck = isDietCompatible(user.diet, row.veg_type, Boolean(row.jain_friendly));
  if (!dietCheck.ok) {
    throw new CommerceError("DIET_VIOLATION", dietCheck.reason!, 422, {
      user_diet: user.diet,
      dish_veg_type: row.veg_type,
      dish_jain_friendly: Boolean(row.jain_friendly),
      dish_id: row.id,
      dish_name: row.name,
    });
  }

  // GUARDRAIL 3: Allergen check (enforced strictly in code)
  const dishAllergens = parseAllergensJson(row.allergens_json);
  const allergenCheck = checkAllergens(user.allergens, dishAllergens, row.name);
  if (!allergenCheck.ok) {
    throw new CommerceError("ALLERGEN_VIOLATION", allergenCheck.reason!, 422, {
      user_allergens: user.allergens,
      matched_allergens: allergenCheck.matched,
      dish_id: row.id,
      dish_name: row.name,
    });
  }

  // Check single-restaurant cart rule
  const currentRest = db
    .prepare("SELECT DISTINCT restaurant_id FROM cart_items WHERE user_id = ?")
    .all(user.id) as unknown as Array<{ restaurant_id: string }>;

  if (currentRest.length > 0 && currentRest[0].restaurant_id !== row.restaurant_id) {
    if (!params.replace_cart) {
      throw new CommerceError(
        "MULTI_RESTAURANT_CART",
        `Your cart already contains items from ${currentRest[0].restaurant_id}. Clear the cart or pass replace_cart: true to switch to ${row.restaurant_name} (${row.restaurant_id}).`,
        409,
        { existing_restaurant_id: currentRest[0].restaurant_id, new_restaurant_id: row.restaurant_id }
      );
    }
  }

  const now = new Date().toISOString();
  db.exec("BEGIN IMMEDIATE;");
  try {
    if (params.replace_cart && currentRest.length > 0 && currentRest[0].restaurant_id !== row.restaurant_id) {
      db.prepare("DELETE FROM cart_items WHERE user_id = ?").run(user.id);
    }
    const existing = db
      .prepare("SELECT quantity FROM cart_items WHERE user_id = ? AND dish_id = ?")
      .get(user.id, row.id) as { quantity: number } | undefined;

    if (existing) {
      const nextQty = Math.min(50, existing.quantity + quantity);
      db.prepare("UPDATE cart_items SET quantity = ?, added_at = ? WHERE user_id = ? AND dish_id = ?").run(
        nextQty,
        now,
        user.id,
        row.id
      );
    } else {
      db.prepare(
        "INSERT INTO cart_items (user_id, dish_id, restaurant_id, quantity, added_at) VALUES (?, ?, ?, ?, ?)"
      ).run(user.id, row.id, row.restaurant_id, quantity, now);
    }
    // Invalidate any previous preview confirmation because cart changed
    db.prepare(
      "UPDATE order_confirmations SET consumed_at = ? WHERE user_id = ? AND consumed_at IS NULL"
    ).run(now, user.id);
    db.exec("COMMIT;");
  } catch (err) {
    db.exec("ROLLBACK;");
    throw err;
  }

  return viewCart(user);
}

export function updateCartItemQuantity(
  user: UserRecord,
  dishId: string,
  quantity: number
): CartSummaryDTO {
  const db = getDb();
  const cleanQty = Math.floor(quantity);
  if (cleanQty <= 0) {
    return removeCartItem(user, dishId);
  }
  if (cleanQty > 50) {
    throw new CommerceError("INVALID_QUANTITY", "Quantity cannot exceed 50 per dish.", 400);
  }
  const existing = db
    .prepare("SELECT dish_id FROM cart_items WHERE user_id = ? AND UPPER(dish_id) = UPPER(?)")
    .get(user.id, dishId.trim()) as { dish_id: string } | undefined;
  if (!existing) {
    throw new CommerceError("CART_ITEM_NOT_FOUND", `Dish ${dishId} is not in your cart.`, 404);
  }
  db.prepare("UPDATE cart_items SET quantity = ? WHERE user_id = ? AND dish_id = ?").run(
    cleanQty,
    user.id,
    existing.dish_id
  );
  invalidateUserConfirmations(user.id);
  return viewCart(user);
}

export function removeCartItem(user: UserRecord, dishId: string): CartSummaryDTO {
  const db = getDb();
  db.prepare("DELETE FROM cart_items WHERE user_id = ? AND UPPER(dish_id) = UPPER(?)").run(
    user.id,
    dishId.trim()
  );
  invalidateUserConfirmations(user.id);
  return viewCart(user);
}

export function clearCart(user: UserRecord): CartSummaryDTO {
  const db = getDb();
  db.prepare("DELETE FROM cart_items WHERE user_id = ?").run(user.id);
  invalidateUserConfirmations(user.id);
  return viewCart(user);
}

function assertCartSafeForCheckout(user: UserRecord, cart: CartSummaryDTO): void {
  if (cart.items.length === 0 || !cart.restaurant_id) {
    throw new CommerceError("EMPTY_CART", "Your cart is empty. Add at least one dish first.", 400);
  }
  if (!cart.restaurant_is_open) {
    throw new CommerceError(
      "RESTAURANT_CLOSED",
      `${cart.restaurant_name} is currently closed and cannot accept orders.`,
      409
    );
  }
  const db = getDb();
  const dishStmt = db.prepare("SELECT name, veg_type, jain_friendly, allergens_json FROM dishes WHERE id = ?");
  for (const item of cart.items) {
    const row = dishStmt.get(item.dish_id) as
      | { name: string; veg_type: VegType; jain_friendly: number; allergens_json: string }
      | undefined;
    if (!row) {
      throw new CommerceError("DISH_NOT_FOUND", `Dish ${item.dish_id} is no longer available.`, 404);
    }
    const dietCheck = isDietCompatible(user.diet, row.veg_type, Boolean(row.jain_friendly));
    if (!dietCheck.ok) {
      throw new CommerceError("DIET_VIOLATION", dietCheck.reason!, 422);
    }
    const allergenCheck = checkAllergens(user.allergens, parseAllergensJson(row.allergens_json), row.name);
    if (!allergenCheck.ok) {
      throw new CommerceError("ALLERGEN_VIOLATION", allergenCheck.reason!, 422);
    }
  }
}

export function previewOrder(user: UserRecord): OrderPreviewDTO {
  const cart = viewCart(user);
  assertCartSafeForCheckout(user, cart);

  const db = getDb();
  const confirmationId = `conf_${crypto.randomBytes(12).toString("hex")}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + CONFIG.CONFIRMATION_TTL_MS);
  const cartHash = computeCartHash(cart.restaurant_id!, cart.items);

  // Invalidate prior active confirmations for this user so only the latest preview is valid
  db.exec("BEGIN IMMEDIATE;");
  try {
    db.prepare(
      "UPDATE order_confirmations SET consumed_at = ? WHERE user_id = ? AND consumed_at IS NULL"
    ).run(now.toISOString(), user.id);

    db.prepare(
      `INSERT INTO order_confirmations (confirmation_id, user_id, restaurant_id, cart_hash, total, requires_high_value_confirm, expires_at, consumed_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`
    ).run(
      confirmationId,
      user.id,
      cart.restaurant_id!,
      cartHash,
      cart.total,
      cart.requires_high_value_confirm ? 1 : 0,
      expiresAt.toISOString(),
      now.toISOString()
    );
    db.exec("COMMIT;");
  } catch (err) {
    db.exec("ROLLBACK;");
    throw err;
  }

  const msg = cart.requires_high_value_confirm
    ? `Order preview ready (${confirmationId}). Total is ₹${cart.total}, which exceeds ₹${CONFIG.HIGH_VALUE_THRESHOLD}. Ask the user explicitly to confirm BOTH placing the order AND the high-value amount above ₹2,000 before calling place_order with confirm_high_value: true.`
    : `Order preview ready (${confirmationId}). Show all items, subtotal ₹${cart.subtotal}, delivery fee ₹${cart.delivery_fee}, taxes ₹${cart.taxes}, total ₹${cart.total}, ETA ${cart.eta_minutes} min, and wait for explicit user approval before calling place_order.`;

  return {
    confirmation_id: confirmationId,
    expires_at: expiresAt.toISOString(),
    ttl_seconds: Math.round(CONFIG.CONFIRMATION_TTL_MS / 1000),
    cart,
    requires_high_value_confirm: cart.requires_high_value_confirm,
    message: msg,
  };
}

const simulatorTimers = new Map<string, NodeJS.Timeout[]>();

function clearOrderTimers(orderId: string): void {
  const timers = simulatorTimers.get(orderId);
  if (timers) {
    for (const t of timers) clearTimeout(t);
    simulatorTimers.delete(orderId);
  }
}

export function scheduleOrderSimulator(orderId: string): void {
  if (CONFIG.SIMULATOR_AUTO_ADVANCE_MS <= 0) return;
  clearOrderTimers(orderId);
  const timers: NodeJS.Timeout[] = [];
  const steps = ORDER_LIFECYCLE.slice(1); // ACCEPTED, PREPARING, OUT_FOR_DELIVERY, DELIVERED
  steps.forEach((_, idx) => {
    const timer = setTimeout(() => {
      try {
        advanceOrderStatus(orderId);
      } catch {
        // Order may have been cancelled or already delivered
      }
    }, CONFIG.SIMULATOR_AUTO_ADVANCE_MS * (idx + 1));
    timer.unref?.();
    timers.push(timer);
  });
  simulatorTimers.set(orderId, timers);
}

export function placeOrder(
  user: UserRecord,
  params: { confirmation_id: string; confirm_high_value?: boolean }
): OrderDTO {
  const confirmationId = params.confirmation_id?.trim();
  if (!confirmationId) {
    throw new CommerceError(
      "MISSING_CONFIRMATION_ID",
      "place_order requires a valid confirmation_id returned by preview_order.",
      400
    );
  }

  const db = getDb();
  const now = new Date();
  const nowIso = now.toISOString();
  const orderId = `ORD_${crypto.randomBytes(6).toString("hex").toUpperCase()}`;

  let createdOrder: OrderDTO;

  db.exec("BEGIN IMMEDIATE;");
  try {
    const conf = db
      .prepare("SELECT * FROM order_confirmations WHERE confirmation_id = ?")
      .get(confirmationId) as
      | {
          confirmation_id: string;
          user_id: string;
          restaurant_id: string;
          cart_hash: string;
          total: number;
          requires_high_value_confirm: number;
          expires_at: string;
          consumed_at: string | null;
        }
      | undefined;

    if (!conf) {
      throw new CommerceError(
        "INVALID_CONFIRMATION_ID",
        "Invalid confirmation_id. Call preview_order to obtain a fresh confirmation ID.",
        403
      );
    }

    if (conf.user_id !== user.id) {
      throw new CommerceError(
        "CONFIRMATION_USER_MISMATCH",
        "This confirmation_id does not belong to your account.",
        403
      );
    }

    if (conf.consumed_at) {
      throw new CommerceError(
        "CONFIRMATION_ALREADY_USED",
        "This confirmation_id has already been used or invalidated. Call preview_order again.",
        409
      );
    }

    const expiresMs = Date.parse(conf.expires_at);
    if (Number.isNaN(expiresMs) || expiresMs < now.getTime()) {
      throw new CommerceError(
        "CONFIRMATION_EXPIRED",
        "This confirmation_id has expired. Call preview_order to generate a fresh confirmation ID.",
        410
      );
    }

    const cart = viewCart(user);
    assertCartSafeForCheckout(user, cart);

    const currentHash = computeCartHash(cart.restaurant_id!, cart.items);
    if (currentHash !== conf.cart_hash || cart.restaurant_id !== conf.restaurant_id) {
      throw new CommerceError(
        "CART_MODIFIED_AFTER_PREVIEW",
        "Your cart has changed since preview_order was called. Call preview_order again before placing the order.",
        409
      );
    }

    // GUARDRAIL 4: Double confirmation required above ₹2,000
    if ((conf.requires_high_value_confirm || cart.requires_high_value_confirm) && !params.confirm_high_value) {
      throw new CommerceError(
        "HIGH_VALUE_CONFIRMATION_REQUIRED",
        `Order total ₹${cart.total} exceeds ₹${CONFIG.HIGH_VALUE_THRESHOLD}. Ask the user to explicitly confirm this high-value order again, then call place_order with confirm_high_value: true.`,
        409,
        { total: cart.total, threshold: CONFIG.HIGH_VALUE_THRESHOLD }
      );
    }

    // Atomically consume confirmation ID
    const updateConf = db
      .prepare(
        "UPDATE order_confirmations SET consumed_at = ? WHERE confirmation_id = ? AND consumed_at IS NULL"
      )
      .run(nowIso, confirmationId);

    if (updateConf.changes !== 1) {
      throw new CommerceError(
        "CONFIRMATION_ALREADY_USED",
        "Confirmation ID was already consumed concurrently.",
        409
      );
    }

    const timeline = [{ status: "PLACED" as OrderStatus, timestamp: nowIso }];

    db.prepare(
      `INSERT INTO orders (
        id, user_id, restaurant_id, restaurant_name, status, items_json,
        subtotal, delivery_fee, taxes, total, eta_minutes, delivery_address,
        confirmation_id, high_value_confirmed, timeline_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'PLACED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      orderId,
      user.id,
      cart.restaurant_id!,
      cart.restaurant_name!,
      JSON.stringify(cart.items),
      cart.subtotal,
      cart.delivery_fee,
      cart.taxes,
      cart.total,
      cart.eta_minutes,
      user.address,
      confirmationId,
      params.confirm_high_value ? 1 : 0,
      JSON.stringify(timeline),
      nowIso,
      nowIso
    );

    // Clear user's cart
    db.prepare("DELETE FROM cart_items WHERE user_id = ?").run(user.id);

    db.exec("COMMIT;");

    createdOrder = {
      id: orderId,
      user_id: user.id,
      restaurant_id: cart.restaurant_id!,
      restaurant_name: cart.restaurant_name!,
      status: "PLACED",
      items: cart.items,
      subtotal: cart.subtotal,
      delivery_fee: cart.delivery_fee,
      taxes: cart.taxes,
      total: cart.total,
      eta_minutes: cart.eta_minutes,
      delivery_address: user.address,
      confirmation_id: confirmationId,
      high_value_confirmed: Boolean(params.confirm_high_value),
      created_at: nowIso,
      updated_at: nowIso,
      timeline,
    };
  } catch (err) {
    db.exec("ROLLBACK;");
    throw err;
  }

  scheduleOrderSimulator(createdOrder.id);
  eventHub.emitOrder(createdOrder.id, "status", createdOrder);
  return createdOrder;
}

function rowToOrder(row: Record<string, unknown>): OrderDTO {
  let items: CartItemDTO[] = [];
  let timeline: Array<{ status: OrderStatus; timestamp: string }> = [];
  try {
    items = JSON.parse(String(row.items_json || "[]"));
  } catch {
    items = [];
  }
  try {
    timeline = JSON.parse(String(row.timeline_json || "[]"));
  } catch {
    timeline = [];
  }
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    restaurant_id: String(row.restaurant_id),
    restaurant_name: String(row.restaurant_name),
    status: row.status as OrderStatus,
    items,
    subtotal: Number(row.subtotal),
    delivery_fee: Number(row.delivery_fee),
    taxes: Number(row.taxes),
    total: Number(row.total),
    eta_minutes: Number(row.eta_minutes),
    delivery_address: String(row.delivery_address),
    confirmation_id: String(row.confirmation_id),
    high_value_confirmed: Boolean(row.high_value_confirmed),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    timeline,
  };
}

export function trackOrder(user: UserRecord, orderId: string): OrderDTO {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM orders WHERE UPPER(id) = UPPER(?)")
    .get(orderId.trim()) as Record<string, unknown> | undefined;

  if (!row) {
    throw new CommerceError("ORDER_NOT_FOUND", `Order ${orderId} not found.`, 404);
  }
  if (String(row.user_id) !== user.id) {
    throw new CommerceError("FORBIDDEN", "You do not have permission to view this order.", 403);
  }
  return rowToOrder(row);
}

export function listOrders(user: UserRecord): OrderDTO[] {
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 50")
    .all(user.id) as unknown as Array<Record<string, unknown>>;
  return rows.map(rowToOrder);
}

export function cancelOrder(user: UserRecord, orderId: string): OrderDTO {
  const db = getDb();
  const existing = trackOrder(user, orderId);

  if (existing.status === "CANCELLED") {
    return existing;
  }
  if (existing.status === "OUT_FOR_DELIVERY" || existing.status === "DELIVERED") {
    throw new CommerceError(
      "CANNOT_CANCEL_ORDER",
      `Order ${existing.id} is already ${existing.status} and can no longer be cancelled.`,
      409
    );
  }

  const nowIso = new Date().toISOString();
  const timeline = [...existing.timeline, { status: "CANCELLED" as OrderStatus, timestamp: nowIso }];
  db.prepare("UPDATE orders SET status = 'CANCELLED', timeline_json = ?, updated_at = ? WHERE id = ? AND user_id = ?").run(
    JSON.stringify(timeline),
    nowIso,
    existing.id,
    user.id
  );
  clearOrderTimers(existing.id);
  const updated = trackOrder(user, existing.id);
  eventHub.emitOrder(updated.id, "status", updated);
  return updated;
}

export function advanceOrderStatus(orderId: string, ownerUserId?: string): OrderDTO {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM orders WHERE UPPER(id) = UPPER(?)")
    .get(orderId.trim()) as Record<string, unknown> | undefined;

  if (!row) {
    throw new CommerceError("ORDER_NOT_FOUND", `Order ${orderId} not found.`, 404);
  }
  if (ownerUserId && String(row.user_id) !== ownerUserId) {
    throw new CommerceError("FORBIDDEN", "You do not have permission to update this order.", 403);
  }
  const current = rowToOrder(row);
  if (current.status === "CANCELLED" || current.status === "DELIVERED") {
    return current;
  }
  const idx = ORDER_LIFECYCLE.indexOf(current.status);
  if (idx === -1 || idx >= ORDER_LIFECYCLE.length - 1) return current;

  const nextStatus = ORDER_LIFECYCLE[idx + 1];
  const nowIso = new Date().toISOString();
  const timeline = [...current.timeline, { status: nextStatus, timestamp: nowIso }];

  db.prepare("UPDATE orders SET status = ?, timeline_json = ?, updated_at = ? WHERE id = ?").run(
    nextStatus,
    JSON.stringify(timeline),
    nowIso,
    current.id
  );
  if (nextStatus === "DELIVERED") clearOrderTimers(current.id);
  const updated = rowToOrder(
    db.prepare("SELECT * FROM orders WHERE id = ?").get(current.id) as Record<string, unknown>
  );
  eventHub.emitOrder(updated.id, "status", updated);
  return updated;
}

// G2: Preference memory from past orders
export function getPreferenceMemory(user: UserRecord): {
  total_orders: number;
  favorite_restaurants: Array<{ restaurant_id: string; restaurant_name: string; order_count: number }>;
  usual_dishes: Array<{ dish_id: string; name: string; restaurant_id: string; restaurant_name: string; times_ordered: number }>;
} {
  const orders = listOrders(user).filter((o) => o.status !== "CANCELLED");
  const restCounts = new Map<string, { restaurant_id: string; restaurant_name: string; order_count: number }>();
  const dishCounts = new Map<
    string,
    { dish_id: string; name: string; restaurant_id: string; restaurant_name: string; times_ordered: number }
  >();

  for (const order of orders) {
    const r = restCounts.get(order.restaurant_id) || {
      restaurant_id: order.restaurant_id,
      restaurant_name: order.restaurant_name,
      order_count: 0,
    };
    r.order_count++;
    restCounts.set(order.restaurant_id, r);

    for (const item of order.items) {
      const d = dishCounts.get(item.dish_id) || {
        dish_id: item.dish_id,
        name: item.name,
        restaurant_id: order.restaurant_id,
        restaurant_name: order.restaurant_name,
        times_ordered: 0,
      };
      d.times_ordered += item.quantity;
      dishCounts.set(item.dish_id, d);
    }
  }

  return {
    total_orders: orders.length,
    favorite_restaurants: Array.from(restCounts.values()).sort((a, b) => b.order_count - a.order_count).slice(0, 5),
    usual_dishes: Array.from(dishCounts.values()).sort((a, b) => b.times_ordered - a.times_ordered).slice(0, 6),
  };
}

// Bonus: Real time-of-day + live Open-Meteo weather suggestions (no fabricated weather)
export async function getContextualSuggestions(cityRaw?: string): Promise<{
  city: string;
  time_of_day: string;
  suggested_cuisines: string[];
  suggestion_reason: string;
  weather: { temperature_c: number; condition: string; is_raining: boolean; source: string } | null;
}> {
  const city = normalizeCity(cityRaw);
  const coords = CITY_COORDS[city] || CITY_COORDS.Bengaluru;
  const istHourStr = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    hourCycle: "h23",
  }).format(new Date());
  const hour = Number(istHourStr);

  let timeOfDay = "evening";
  let suggestedCuisines = ["North Indian", "Biryani", "Street Food"];
  let reason = "Popular dinner favourites ready for quick delivery.";

  if (hour >= 5 && hour < 11) {
    timeOfDay = "morning";
    suggestedCuisines = ["South Indian", "Healthy"];
    reason = "Fresh morning picks like crisp dosas, idlis, and light bowls.";
  } else if (hour >= 11 && hour < 16) {
    timeOfDay = "lunch";
    suggestedCuisines = ["Biryani", "South Indian", "Healthy", "North Indian"];
    reason = "Midday meals built for fast prep and filling portions.";
  } else if (hour >= 16 && hour < 19) {
    timeOfDay = "afternoon snack";
    suggestedCuisines = ["Street Food", "Desserts"];
    reason = "Tea-time chaats and light desserts for the afternoon stretch.";
  } else if (hour >= 22 || hour < 5) {
    timeOfDay = "late night";
    suggestedCuisines = ["Biryani", "Chinese", "Desserts"];
    reason = "Comfort food options for late-night cravings.";
  }

  let weather: { temperature_c: number; condition: string; is_raining: boolean; source: string } | null = null;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2500);
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}&longitude=${coords.lng}&current=temperature_2m,precipitation,weather_code&timezone=Asia%2FKolkata`;
    const resp = await fetch(url, { signal: controller.signal });
    clearTimeout(timeout);
    if (resp.ok) {
      const data = (await resp.json()) as {
        current?: { temperature_2m?: number; precipitation?: number; weather_code?: number };
      };
      if (typeof data.current?.temperature_2m === "number") {
        const temp = data.current.temperature_2m;
        const rain = (data.current.precipitation ?? 0) > 0 || [51, 53, 55, 61, 63, 65, 80, 81, 82, 95].includes(data.current.weather_code ?? -1);
        const condition = rain ? "Rainy" : temp >= 30 ? "Warm" : temp <= 19 ? "Cool" : "Mild";
        weather = {
          temperature_c: Math.round(temp * 10) / 10,
          condition,
          is_raining: rain,
          source: "Open-Meteo live forecast",
        };
        if (rain) {
          suggestedCuisines = ["Street Food", "Chinese", "South Indian"];
          reason = `Rain in ${city} (${weather.temperature_c}°C) — hot chaat, noodles, and steaming sambar hit right now.`;
        } else if (temp >= 31) {
          suggestedCuisines = ["Healthy", "Desserts", "South Indian"];
          reason = `Warm in ${city} (${weather.temperature_c}°C) — lighter meals and chilled desserts recommended.`;
        } else if (temp <= 19) {
          suggestedCuisines = ["Biryani", "North Indian", "Chinese"];
          reason = `Cool in ${city} (${weather.temperature_c}°C) — warm curries and fragrant biryani recommended.`;
        }
      }
    }
  } catch {
    weather = null;
  }

  return {
    city,
    time_of_day: timeOfDay,
    suggested_cuisines: suggestedCuisines,
    suggestion_reason: reason,
    weather,
  };
}

// Bonus: Group orders via shareable link
export interface GroupOrderDTO {
  id: string;
  share_code: string;
  owner_user_id: string;
  restaurant_id: string | null;
  city: string;
  title: string;
  status: "OPEN" | "LOCKED" | "ORDERED";
  created_at: string;
  items: Array<{
    id: string;
    user_id: string;
    participant_name: string;
    dish_id: string;
    dish_name: string;
    unit_price: number;
    quantity: number;
    line_total: number;
  }>;
  subtotal: number;
}

export function createGroupOrder(user: UserRecord, title?: string, restaurantId?: string): GroupOrderDTO {
  const db = getDb();
  const id = `GRP_${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
  const shareCode = crypto.randomBytes(4).toString("hex");
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO group_orders (id, share_code, owner_user_id, restaurant_id, city, title, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'OPEN', ?)`
  ).run(id, shareCode, user.id, restaurantId || null, user.city, title?.trim() || `${user.name}'s Group Order`, now);

  return getGroupOrder(shareCode);
}

export function getGroupOrder(shareCode: string): GroupOrderDTO {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM group_orders WHERE share_code = ?")
    .get(shareCode.trim()) as Record<string, unknown> | undefined;
  if (!row) {
    throw new CommerceError("GROUP_NOT_FOUND", "Group order link not found.", 404);
  }
  const itemsRaw = db
    .prepare("SELECT * FROM group_order_items WHERE group_id = ? ORDER BY added_at ASC")
    .all(String(row.id)) as unknown as Array<Record<string, unknown>>;

  const items = itemsRaw.map((i) => ({
    id: String(i.id),
    user_id: String(i.user_id),
    participant_name: String(i.participant_name),
    dish_id: String(i.dish_id),
    dish_name: String(i.dish_name),
    unit_price: Number(i.unit_price),
    quantity: Number(i.quantity),
    line_total: Number(i.unit_price) * Number(i.quantity),
  }));

  return {
    id: String(row.id),
    share_code: String(row.share_code),
    owner_user_id: String(row.owner_user_id),
    restaurant_id: row.restaurant_id ? String(row.restaurant_id) : null,
    city: String(row.city),
    title: String(row.title),
    status: row.status as "OPEN" | "LOCKED" | "ORDERED",
    created_at: String(row.created_at),
    items,
    subtotal: items.reduce((s, i) => s + i.line_total, 0),
  };
}

export function addGroupOrderItem(
  user: UserRecord,
  shareCode: string,
  dishId: string,
  quantity = 1,
  participantName?: string
): GroupOrderDTO {
  const db = getDb();
  const group = getGroupOrder(shareCode);
  if (group.status !== "OPEN") {
    throw new CommerceError("GROUP_LOCKED", "This group order is locked and no longer accepts items.", 409);
  }
  const row = db
    .prepare(
      `SELECT d.*, r.name as restaurant_name, r.is_open as restaurant_is_open
       FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id WHERE UPPER(d.id) = UPPER(?)`
    )
    .get(dishId.trim()) as unknown as (RawDishRow & { restaurant_name: string; restaurant_is_open: number }) | undefined;

  if (!row) throw new CommerceError("DISH_NOT_FOUND", `Dish ${dishId} not found.`, 404);
  if (!row.restaurant_is_open) {
    throw new CommerceError("RESTAURANT_CLOSED", `${row.restaurant_name} is closed.`, 409);
  }

  // Enforce the participant's own dietary & allergen guardrails
  const dietCheck = isDietCompatible(user.diet, row.veg_type, Boolean(row.jain_friendly));
  if (!dietCheck.ok) throw new CommerceError("DIET_VIOLATION", dietCheck.reason!, 422);
  const allergenCheck = checkAllergens(user.allergens, parseAllergensJson(row.allergens_json), row.name);
  if (!allergenCheck.ok) throw new CommerceError("ALLERGEN_VIOLATION", allergenCheck.reason!, 422);

  if (group.restaurant_id && group.restaurant_id !== row.restaurant_id) {
    throw new CommerceError(
      "MULTI_RESTAURANT_GROUP",
      `Group order is locked to restaurant ${group.restaurant_id}.`,
      409
    );
  }

  const itemId = `GI_${crypto.randomBytes(6).toString("hex")}`;
  const now = new Date().toISOString();
  db.exec("BEGIN IMMEDIATE;");
  try {
    if (!group.restaurant_id) {
      db.prepare("UPDATE group_orders SET restaurant_id = ? WHERE id = ?").run(row.restaurant_id, group.id);
    }
    db.prepare(
      `INSERT INTO group_order_items (id, group_id, user_id, participant_name, dish_id, dish_name, unit_price, quantity, added_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      itemId,
      group.id,
      user.id,
      (participantName || user.name).trim(),
      row.id,
      row.name,
      row.price,
      Math.max(1, Math.min(20, Math.floor(quantity))),
      now
    );
    db.exec("COMMIT;");
  } catch (err) {
    db.exec("ROLLBACK;");
    throw err;
  }

  const updated = getGroupOrder(shareCode);
  eventHub.emitGroup(shareCode, "group_update", updated);
  return updated;
}

export function lockGroupOrder(user: UserRecord, shareCode: string): GroupOrderDTO {
  const db = getDb();
  const group = getGroupOrder(shareCode);
  if (group.owner_user_id !== user.id) {
    throw new CommerceError("FORBIDDEN", "Only the group host can lock this group order.", 403);
  }
  db.prepare("UPDATE group_orders SET status = 'LOCKED' WHERE id = ?").run(group.id);
  const updated = getGroupOrder(shareCode);
  eventHub.emitGroup(shareCode, "group_update", updated);
  return updated;
}
