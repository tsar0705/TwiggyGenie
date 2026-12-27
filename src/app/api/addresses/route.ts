import crypto from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateRequest } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getCityCoords } from "@/lib/eta";

const AddressSchema = z.object({
  label: z.string().min(1).default("Home"),
  line1: z.string().min(1),
  city: z.string().min(1),
  lat: z.number().optional(),
  lng: z.number().optional(),
  is_default: z.boolean().default(true),
});

export async function GET(req: Request) {
  const user = authenticateRequest(req);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const db = getDb();
  const addresses = db
    .prepare("SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC")
    .all(user.id);
  return NextResponse.json({ addresses });
}

export async function POST(req: Request) {
  const user = authenticateRequest(req);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = await req.json();
    const parsed = AddressSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid address", details: parsed.error.flatten() }, { status: 400 });
    }

    const db = getDb();
    const id = `addr_${crypto.randomUUID()}`;
    const coords =
      parsed.data.lat !== undefined && parsed.data.lng !== undefined
        ? { lat: parsed.data.lat, lng: parsed.data.lng }
        : getCityCoords(parsed.data.city);

    const tx = db.transaction(() => {
      if (parsed.data.is_default) {
        db.prepare("UPDATE addresses SET is_default = 0 WHERE user_id = ?").run(user.id);
      }
      db.prepare(
        `INSERT INTO addresses (id, user_id, label, line1, city, lat, lng, is_default)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        user.id,
        parsed.data.label,
        parsed.data.line1,
        parsed.data.city,
        coords.lat,
        coords.lng,
        parsed.data.is_default ? 1 : 0
      );
    });
    tx();

    return NextResponse.json({ id, ...parsed.data, ...coords }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save address" },
      { status: 500 }
    );
  }
}
