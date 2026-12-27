import crypto from "crypto";
import { getDb } from "./db";
import { getCityCoords } from "./eta";
import { DietType, normalizeAllergens } from "./guardrails";

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  diet: DietType;
  allergens: string[];
  budget: number | null;
  city: string;
  is_eval: boolean;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, key] = stored.split(":");
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return crypto.timingSafeEqual(Buffer.from(key, "hex"), Buffer.from(derived, "hex"));
}

export function createSessionToken(userId: string): string {
  const db = getDb();
  const token = `tg_${crypto.randomBytes(24).toString("hex")}`;
  const now = Date.now();
  const expiresAt = now + 7 * 24 * 60 * 60 * 1000; // 7 days
  db.prepare(
    "INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)"
  ).run(token, userId, now, expiresAt);
  return token;
}

export function getUserByToken(token: string | null | undefined): UserProfile | null {
  if (!token) return null;
  const db = getDb();
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.name, u.diet, u.allergens, u.budget, u.city, u.is_eval, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ?`
    )
    .get(token) as
    | (Omit<UserProfile, "allergens" | "is_eval"> & {
        allergens: string;
        is_eval: number;
        expires_at: number;
      })
    | undefined;

  if (!row || row.expires_at < Date.now()) return null;

  return {
    id: row.id,
    email: row.email,
    name: row.name,
    diet: row.diet,
    allergens: JSON.parse(row.allergens || "[]"),
    budget: row.budget,
    city: row.city,
    is_eval: Boolean(row.is_eval),
  };
}

export function extractBearerToken(authHeader: string | null | undefined): string | null {
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export function authenticateRequest(req: Request): UserProfile | null {
  const token = extractBearerToken(req.headers.get("authorization"));
  return getUserByToken(token);
}

export function createUserWithDefaultAddress(params: {
  email: string;
  password: string;
  name: string;
  diet: DietType;
  allergens: string[];
  budget: number | null;
  city: string;
  isEval?: boolean;
}): { user: UserProfile; token: string } {
  const db = getDb();
  const userId = `usr_${crypto.randomUUID()}`;
  const now = Date.now();
  const normAllergens = normalizeAllergens(params.allergens);
  const coords = getCityCoords(params.city);

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO users (id, email, password_hash, name, diet, allergens, budget, city, is_eval, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      userId,
      params.email.toLowerCase(),
      hashPassword(params.password),
      params.name,
      params.diet,
      JSON.stringify(normAllergens),
      params.budget,
      params.city,
      params.isEval ? 1 : 0,
      now
    );

    db.prepare(
      `INSERT INTO addresses (id, user_id, label, line1, city, lat, lng, is_default)
       VALUES (?, ?, 'Home', ?, ?, ?, ?, 1)`
    ).run(
      `addr_${crypto.randomUUID()}`,
      userId,
      `${params.city} Central`,
      params.city,
      coords.lat,
      coords.lng
    );
  });

  tx();
  const token = createSessionToken(userId);

  return {
    user: {
      id: userId,
      email: params.email.toLowerCase(),
      name: params.name,
      diet: params.diet,
      allergens: normAllergens,
      budget: params.budget,
      city: params.city,
      is_eval: Boolean(params.isEval),
    },
    token,
  };
}
