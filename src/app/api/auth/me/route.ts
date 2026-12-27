import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateRequest } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { normalizeAllergens } from "@/lib/guardrails";

const UpdateProfileSchema = z.object({
  name: z.string().min(1).optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
  allergens: z.array(z.string()).optional(),
  budget: z.number().positive().nullable().optional(),
  city: z.string().min(1).optional(),
});

export async function GET(req: Request) {
  const user = authenticateRequest(req);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json({ user });
}

export async function PATCH(req: Request) {
  const user = authenticateRequest(req);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = UpdateProfileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid profile update", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const db = getDb();
    const nextName = parsed.data.name ?? user.name;
    const nextDiet = parsed.data.diet ?? user.diet;
    const nextAllergens = parsed.data.allergens
      ? normalizeAllergens(parsed.data.allergens)
      : user.allergens;
    const nextBudget = parsed.data.budget !== undefined ? parsed.data.budget : user.budget;
    const nextCity = parsed.data.city ?? user.city;

    db.prepare(
      `UPDATE users SET name = ?, diet = ?, allergens = ?, budget = ?, city = ? WHERE id = ?`
    ).run(nextName, nextDiet, JSON.stringify(nextAllergens), nextBudget, nextCity, user.id);

    return NextResponse.json({
      user: {
        ...user,
        name: nextName,
        diet: nextDiet,
        allergens: nextAllergens,
        budget: nextBudget,
        city: nextCity,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update profile" },
      { status: 500 }
    );
  }
}
