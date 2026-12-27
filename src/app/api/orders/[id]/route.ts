import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth";
import { trackOrder } from "@/lib/commerce";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = authenticateRequest(req);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const { id } = await context.params;
    const order = trackOrder(user, id);
    return NextResponse.json({ order });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Order lookup failed";
    const status = msg.includes("Unauthorized") ? 403 : 404;
    return NextResponse.json({ error: msg }, { status });
  }
}
