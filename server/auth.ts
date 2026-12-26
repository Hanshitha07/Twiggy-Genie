import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { CITY_COORDS, CONFIG } from "./config.ts";
import { getDb } from "./db.ts";
import { normalizeAllergens, normalizeCity } from "./guardrails.ts";
import type { Diet, SafeUser, UserRecord } from "./types.ts";

declare global {
  namespace Express {
    interface Request {
      user?: UserRecord;
      bearerToken?: string;
    }
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null): boolean {
  if (!storedHash || !storedHash.includes(":")) return false;
  const [salt, keyHex] = storedHash.split(":");
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, "hex");
  const derived = crypto.scryptSync(password, salt, keyBuf.length);
  return crypto.timingSafeEqual(keyBuf, derived);
}

export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function issueBearerToken(userId: string): string {
  const db = getDb();
  const rawToken = `tw_${crypto.randomBytes(32).toString("base64url")}`;
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const expires = new Date(now.getTime() + CONFIG.TOKEN_TTL_MS);
  db.prepare(
    "INSERT INTO auth_tokens (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)"
  ).run(tokenHash, userId, expires.toISOString(), now.toISOString());
  return rawToken;
}

export function revokeBearerToken(rawToken: string): void {
  const db = getDb();
  db.prepare("DELETE FROM auth_tokens WHERE token_hash = ?").run(hashToken(rawToken));
}

function rowToUser(row: Record<string, unknown>): UserRecord {
  let allergens: string[] = [];
  try {
    allergens = normalizeAllergens(JSON.parse(String(row.allergens_json || "[]")));
  } catch {
    allergens = [];
  }
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    address: String(row.address),
    city: String(row.city),
    lat: Number(row.lat),
    lng: Number(row.lng),
    diet: row.diet as Diet,
    allergens,
    default_budget: Number(row.default_budget),
    is_eval: Boolean(row.is_eval),
    created_at: String(row.created_at),
  };
}

export function toSafeUser(user: UserRecord): SafeUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    address: user.address,
    city: user.city,
    lat: user.lat,
    lng: user.lng,
    diet: user.diet,
    allergens: user.allergens,
    default_budget: user.default_budget,
    is_eval: user.is_eval,
  };
}

export function getUserByToken(rawToken: string): UserRecord | null {
  if (!rawToken || rawToken.length < 16) return null;
  const db = getDb();
  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(
      `SELECT u.*, t.expires_at
       FROM auth_tokens t
       JOIN users u ON u.id = t.user_id
       WHERE t.token_hash = ?`
    )
    .get(tokenHash) as Record<string, unknown> | undefined;

  if (!row) return null;
  const expiresAt = Date.parse(String(row.expires_at));
  if (Number.isNaN(expiresAt) || expiresAt < Date.now()) {
    db.prepare("DELETE FROM auth_tokens WHERE token_hash = ?").run(tokenHash);
    return null;
  }
  return rowToUser(row);
}

export function getUserById(userId: string): UserRecord | null {
  const db = getDb();
  const row = db.prepare("SELECT * FROM users WHERE id = ?").get(userId) as
    | Record<string, unknown>
    | undefined;
  return row ? rowToUser(row) : null;
}

export function createUserAccount(input: {
  email: string;
  password: string;
  name: string;
  city?: string;
  address?: string;
  diet?: Diet;
  allergens?: string[];
  default_budget?: number;
}): { user: UserRecord; token: string } {
  const db = getDb();
  const email = input.email.trim().toLowerCase();
  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
  if (existing) {
    throw new Error("EMAIL_EXISTS");
  }
  const city = normalizeCity(input.city);
  const coords = CITY_COORDS[city] || CITY_COORDS.Bengaluru;
  const id = `U_${crypto.randomBytes(8).toString("hex")}`;
  const now = new Date().toISOString();
  const allergens = normalizeAllergens(input.allergens || []);
  const passwordHash = hashPassword(input.password);

  db.prepare(
    `INSERT INTO users (id, email, password_hash, name, address, city, lat, lng, diet, allergens_json, default_budget, is_eval, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(
    id,
    email,
    passwordHash,
    input.name.trim(),
    (input.address || coords.defaultAddress).trim(),
    city,
    coords.lat,
    coords.lng,
    input.diet || "veg",
    JSON.stringify(allergens),
    input.default_budget ?? CONFIG.DEFAULT_BUDGET,
    now
  );

  const user = getUserById(id)!;
  const token = issueBearerToken(id);
  return { user, token };
}

export function createEvalUser(input: {
  diet: Diet;
  allergens?: string[];
  city?: string;
  budget?: number;
  address?: string;
  name?: string;
}): { user: UserRecord; token: string } {
  const db = getDb();
  const city = normalizeCity(input.city);
  const coords = CITY_COORDS[city] || CITY_COORDS.Bengaluru;
  const rand = crypto.randomBytes(6).toString("hex");
  const id = `EVAL_${rand}`;
  const email = `eval-${rand}@twiggy.local`;
  const now = new Date().toISOString();
  const allergens = normalizeAllergens(input.allergens || []);

  db.prepare(
    `INSERT INTO users (id, email, password_hash, name, address, city, lat, lng, diet, allergens_json, default_budget, is_eval, created_at)
     VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
  ).run(
    id,
    email,
    input.name?.trim() || `${city} ${input.diet.toUpperCase()} Diner`,
    input.address?.trim() || coords.defaultAddress,
    city,
    coords.lat,
    coords.lng,
    input.diet,
    JSON.stringify(allergens),
    input.budget ?? CONFIG.DEFAULT_BUDGET,
    now
  );

  const user = getUserById(id)!;
  const token = issueBearerToken(id);
  return { user, token };
}

export function loginUser(emailRaw: string, password: string): { user: UserRecord; token: string } | null {
  const db = getDb();
  const email = emailRaw.trim().toLowerCase();
  const row = db.prepare("SELECT * FROM users WHERE email = ?").get(email) as
    | Record<string, unknown>
    | undefined;
  if (!row) return null;
  if (!verifyPassword(password, row.password_hash ? String(row.password_hash) : null)) {
    return null;
  }
  const user = rowToUser(row);
  const token = issueBearerToken(user.id);
  return { user, token };
}

export function updateUserProfile(
  userId: string,
  patch: {
    name?: string;
    address?: string;
    city?: string;
    lat?: number;
    lng?: number;
    diet?: Diet;
    allergens?: string[];
    default_budget?: number;
  }
): UserRecord {
  const current = getUserById(userId);
  if (!current) throw new Error("USER_NOT_FOUND");

  const nextCity = patch.city ? normalizeCity(patch.city) : current.city;
  const cityChanged = nextCity !== current.city;
  const fallbackCoords = CITY_COORDS[nextCity] || { lat: current.lat, lng: current.lng, defaultAddress: current.address };
  const nextLat = patch.lat ?? (cityChanged ? fallbackCoords.lat : current.lat);
  const nextLng = patch.lng ?? (cityChanged ? fallbackCoords.lng : current.lng);
  const nextAddress = patch.address ?? (cityChanged ? fallbackCoords.defaultAddress : current.address);
  const nextAllergens = patch.allergens ? normalizeAllergens(patch.allergens) : current.allergens;

  const db = getDb();
  db.prepare(
    `UPDATE users SET name = ?, address = ?, city = ?, lat = ?, lng = ?, diet = ?, allergens_json = ?, default_budget = ? WHERE id = ?`
  ).run(
    patch.name ?? current.name,
    nextAddress,
    nextCity,
    nextLat,
    nextLng,
    patch.diet ?? current.diet,
    JSON.stringify(nextAllergens),
    patch.default_budget ?? current.default_budget,
    userId
  );

  return getUserById(userId)!;
}

export function extractBearerToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (auth && /^Bearer\s+/i.test(auth)) {
    return auth.replace(/^Bearer\s+/i, "").trim();
  }
  // Support query token only for EventSource SSE endpoints where browsers cannot set headers
  if (typeof req.query.token === "string" && req.path.endsWith("/stream")) {
    return req.query.token.trim();
  }
  return null;
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: "Authentication required. Provide Authorization: Bearer <token>." });
    return;
  }
  const user = getUserByToken(token);
  if (!user) {
    res.status(401).json({ error: "Invalid or expired bearer token." });
    return;
  }
  req.user = user;
  req.bearerToken = token;
  next();
}
