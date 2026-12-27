import { NextResponse } from "next/server";
import { z } from "zod";
import { createSessionToken, verifyPassword } from "@/lib/auth";
import { getDb } from "@/lib/db";

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = LoginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid credentials format" }, { status: 400 });
    }

    const db = getDb();
    const row = db
      .prepare("SELECT * FROM users WHERE email = ?")
      .get(parsed.data.email.toLowerCase()) as
      | {
          id: string;
          email: string;
          password_hash: string;
          name: string;
          diet: string;
          allergens: string;
          budget: number | null;
          city: string;
          is_eval: number;
        }
      | undefined;

    if (!row || !verifyPassword(parsed.data.password, row.password_hash)) {
      return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
    }

    const token = createSessionToken(row.id);
    return NextResponse.json({
      token,
      user: {
        id: row.id,
        email: row.email,
        name: row.name,
        diet: row.diet,
        allergens: JSON.parse(row.allergens || "[]"),
        budget: row.budget,
        city: row.city,
        is_eval: Boolean(row.is_eval),
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Login failed" },
      { status: 500 }
    );
  }
}
