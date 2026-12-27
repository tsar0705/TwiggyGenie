import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth";
import { cancelOrder } from "@/lib/commerce";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = authenticateRequest(req);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const { id } = await context.params;
    const order = cancelOrder(user, id);
    return NextResponse.json({ order });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Cancellation failed";
    const status = msg.includes("Unauthorized") ? 403 : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}
