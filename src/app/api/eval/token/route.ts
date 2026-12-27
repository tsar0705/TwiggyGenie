import crypto from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createUserWithDefaultAddress } from "@/lib/auth";

const EvalTokenSchema = z.object({
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]),
  allergens: z.array(z.string()).default([]),
  city: z.string().min(1).default("Bengaluru"),
  budget: z.number().positive().nullable().optional(),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = EvalTokenSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid evaluation profile", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { diet, allergens, city, budget } = parsed.data;
    const uniqueSuffix = crypto.randomBytes(6).toString("hex");
    const { token } = createUserWithDefaultAddress({
      email: `eval_${uniqueSuffix}@eval.twiggy.local`,
      password: crypto.randomBytes(16).toString("hex"),
      name: `Eval User (${diet})`,
      diet,
      allergens,
      budget: budget ?? null,
      city,
      isEval: true,
    });

    return NextResponse.json({ token }, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create eval token" },
      { status: 500 }
    );
  }
}
