import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateRequest } from "@/lib/auth";
import { addToCart, clearCart, updateCartItemQuantity, viewCart } from "@/lib/commerce";

const AddToCartSchema = z.object({
  dish_id: z.string().min(1),
  quantity: z.number().int().min(1).max(50).default(1),
  replace_cart: z.boolean().default(false),
});

const PatchCartSchema = z.object({
  dish_id: z.string().min(1),
  quantity: z.number().int().min(0).max(50),
});

export async function GET(req: Request) {
  const user = authenticateRequest(req);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(viewCart(user));
}

export async function POST(req: Request) {
  const user = authenticateRequest(req);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = await req.json();
    const parsed = AddToCartSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid cart request", details: parsed.error.flatten() }, { status: 400 });
    }
    const cart = addToCart(
      user,
      parsed.data.dish_id,
      parsed.data.quantity,
      parsed.data.replace_cart
    );
    return NextResponse.json(cart);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to add to cart" },
      { status: 400 }
    );
  }
}

export async function PATCH(req: Request) {
  const user = authenticateRequest(req);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = await req.json();
    const parsed = PatchCartSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid update", details: parsed.error.flatten() }, { status: 400 });
    }
    const cart = updateCartItemQuantity(user, parsed.data.dish_id, parsed.data.quantity);
    return NextResponse.json(cart);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update cart" },
      { status: 400 }
    );
  }
}

export async function DELETE(req: Request) {
  const user = authenticateRequest(req);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(clearCart(user));
}
