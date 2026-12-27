import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateRequest } from "@/lib/auth";
import { previewOrder } from "@/lib/commerce";

const PreviewSchema = z
  .object({
    allow_over_budget: z.boolean().optional(),
  })
  .optional();

export async function POST(req: Request) {
  const user = authenticateRequest(req);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    let options: { allow_over_budget?: boolean } = {};
    try {
      const body = await req.json();
      const parsed = PreviewSchema.safeParse(body);
      if (parsed.success && parsed.data) options = parsed.data;
    } catch {
      // empty body is fine
    }

    const preview = previewOrder(user, options);
    return NextResponse.json(preview);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Preview failed" },
      { status: 400 }
    );
  }
}
