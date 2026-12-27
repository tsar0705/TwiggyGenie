import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";

export async function GET() {
  try {
    const db = getDb();
    const restCount = (db.prepare("SELECT COUNT(*) as c FROM restaurants").get() as { c: number }).c;
    const dishCount = (db.prepare("SELECT COUNT(*) as c FROM dishes").get() as { c: number }).c;
    return NextResponse.json({
      status: "ok",
      service: "twiggy-genie",
      restaurants: restCount,
      dishes: dishCount,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      { status: "error", error: err instanceof Error ? err.message : "Database error" },
      { status: 500 }
    );
  }
}
