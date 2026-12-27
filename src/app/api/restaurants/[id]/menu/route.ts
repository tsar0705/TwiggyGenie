import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth";
import { getMenu } from "@/lib/commerce";
import { DietType } from "@/lib/guardrails";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = authenticateRequest(req);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const { id } = await context.params;
    const sp = new URL(req.url).searchParams;
    const result = getMenu(user, id, {
      diet: (sp.get("diet") as DietType | null) ?? undefined,
      jain_friendly: sp.get("jain_friendly") === "true" ? true : undefined,
      max_price: sp.get("max_price") ? Number(sp.get("max_price")) : undefined,
      min_spice: sp.get("min_spice") ? Number(sp.get("min_spice")) : undefined,
      max_spice: sp.get("max_spice") ? Number(sp.get("max_spice")) : undefined,
      query: sp.get("query") ?? undefined,
      include_unsafe: sp.get("include_unsafe") === "true",
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Menu lookup failed" },
      { status: 404 }
    );
  }
}
