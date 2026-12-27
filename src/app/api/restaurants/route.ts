import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth";
import { searchRestaurants } from "@/lib/commerce";
import { DietType } from "@/lib/guardrails";

export async function GET(req: Request) {
  const user = authenticateRequest(req);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const url = new URL(req.url);
  const sp = url.searchParams;

  const result = searchRestaurants(user, {
    city: sp.get("city") ?? undefined,
    cuisine: sp.get("cuisine") ?? undefined,
    query: sp.get("query") ?? undefined,
    diet: (sp.get("diet") as DietType | null) ?? undefined,
    jain_friendly: sp.get("jain_friendly") === "true" ? true : undefined,
    max_price: sp.get("max_price") ? Number(sp.get("max_price")) : undefined,
    min_rating: sp.get("min_rating") ? Number(sp.get("min_rating")) : undefined,
    min_spice: sp.get("min_spice") ? Number(sp.get("min_spice")) : undefined,
    max_spice: sp.get("max_spice") ? Number(sp.get("max_spice")) : undefined,
    max_eta_minutes: sp.get("max_eta_minutes") ? Number(sp.get("max_eta_minutes")) : undefined,
    only_open: sp.get("only_open") === "false" ? false : true,
    limit: sp.get("limit") ? Number(sp.get("limit")) : 20,
  });

  return NextResponse.json(result);
}
