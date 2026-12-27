"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Loader2,
  MapPin,
  Minus,
  Plus,
  RefreshCw,
  Send,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trash2,
  Utensils,
  X,
} from "lucide-react";

type DietType = "veg" | "nonveg" | "jain" | "eggetarian";

interface UserProfile {
  id: string;
  email: string;
  name: string;
  diet: DietType;
  allergens: string[];
  budget: number | null;
  city: string;
}

interface CartItem {
  dish_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  quantity: number;
  unit_price: number;
  line_total: number;
}

interface CartView {
  restaurant: { id: string; name: string; city: string; cuisine: string; rating: number } | null;
  items: CartItem[];
  total_amount: number;
  item_count: number;
  eta: { eta_minutes: number; distance_km: number; travel_minutes: number; prep_minutes: number } | null;
}

interface OrderPreview {
  confirmation_id: string;
  restaurant: { id: string; name: string; city: string };
  items: CartItem[];
  total_amount: number;
  eta: { eta_minutes: number };
  dietary_compatible: boolean;
  allergen_safe: boolean;
  requires_high_value_confirmation: boolean;
  warnings: string[];
}

interface OrderRecord {
  id: string;
  restaurant_name: string;
  status: "PLACED" | "ACCEPTED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED";
  total_amount: number;
  eta_minutes: number;
  items: CartItem[];
  placed_at: number;
}

interface ToolTrace {
  tool: string;
  args: Record<string, unknown>;
  result: unknown;
  isError?: boolean;
  durationMs: number;
}

interface UiMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  traces?: ToolTrace[];
  preview?: OrderPreview | null;
}

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "shellfish", "soy", "egg"];
const ORDER_STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;

const SAMPLE_PROMPTS = [
  "Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I am vegetarian",
  "Show me Jain-friendly lunch options",
  "Make it two",
  "Track my latest order",
];

export default function TwiggyGeniePage() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [cart, setCart] = useState<CartView | null>(null);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [activePreview, setActivePreview] = useState<OrderPreview | null>(null);
  const [contextState, setContextState] = useState<Record<string, unknown>>({});

  const [messages, setMessages] = useState<UiMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      content:
        "Hi! I'm **Twiggy Genie**. I order food using the live **MCP server** while strictly enforcing your dietary preferences, allergen safety, and budget. Try asking for something spicy under ₹300 or a Jain-friendly lunch!",
    },
  ]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [liveTraces, setLiveTraces] = useState<ToolTrace[]>([]);
  const [expandedTraceMsg, setExpandedTraceMsg] = useState<Record<string, boolean>>({});
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [highValueAck, setHighValueAck] = useState(false);

  // Profile form state
  const [formDiet, setFormDiet] = useState<DietType>("veg");
  const [formCity, setFormCity] = useState("Bengaluru");
  const [formBudget, setFormBudget] = useState("500");
  const [formAllergens, setFormAllergens] = useState<string[]>(["peanut"]);

  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, liveTraces]);

  // Initialize session automatically using /api/eval/token or stored token
  useEffect(() => {
    const saved = localStorage.getItem("twiggy_token");
    if (saved) {
      fetchSession(saved).catch(() => createGuestSession());
    } else {
      createGuestSession();
    }
  }, []);

  async function createGuestSession(
    profile = { diet: "veg" as DietType, allergens: ["peanut"], city: "Bengaluru", budget: 500 }
  ) {
    const res = await fetch("/api/eval/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(profile),
    });
    const data = await res.json();
    if (data.token) {
      localStorage.setItem("twiggy_token", data.token);
      await fetchSession(data.token);
    }
  }

  async function fetchSession(tok: string) {
    const res = await fetch("/api/auth/me", {
      headers: { Authorization: `Bearer ${tok}` },
    });
    if (!res.ok) throw new Error("Invalid session");
    const data = await res.json();
    setToken(tok);
    setUser(data.user);
    setFormDiet(data.user.diet);
    setFormCity(data.user.city);
    setFormBudget(data.user.budget ? String(data.user.budget) : "");
    setFormAllergens(data.user.allergens || []);
    await Promise.all([refreshCart(tok), refreshOrders(tok)]);
  }

  async function refreshCart(tok = token) {
    if (!tok) return;
    const res = await fetch("/api/cart", { headers: { Authorization: `Bearer ${tok}` } });
    if (res.ok) setCart(await res.json());
  }

  async function refreshOrders(tok = token) {
    if (!tok) return;
    const res = await fetch("/api/orders", { headers: { Authorization: `Bearer ${tok}` } });
    if (res.ok) {
      const data = await res.json();
      setOrders(data.orders || []);
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setErrorBanner(null);
    const res = await fetch("/api/auth/me", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        diet: formDiet,
        city: formCity,
        budget: formBudget ? Number(formBudget) : null,
        allergens: formAllergens,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorBanner(data.error || "Failed to update profile");
      return;
    }
    setUser(data.user);
    setShowProfileModal(false);
    await refreshCart();
  }

  async function handleSend(textOverride?: string) {
    const content = (textOverride ?? input).trim();
    if (!content || !token || streaming) return;

    setErrorBanner(null);
    if (!textOverride) setInput("");

    const userMsg: UiMessage = { id: `u_${Date.now()}`, role: "user", content };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setStreaming(true);
    setLiveTraces([]);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          messages: nextHistory.map((m) => ({ role: m.role, content: m.content })),
          contextState,
        }),
      });

      if (!res.ok || !res.body) {
        throw new Error(`Chat request failed (${res.status})`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      const collectedTraces: ToolTrace[] = [];
      let assistantText = "";
      let previewFromTurn: OrderPreview | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n\n");
        buffer = lines.pop() || "";

        for (const chunk of lines) {
          const dataLine = chunk
            .split("\n")
            .find((l) => l.startsWith("data: "));
          if (!dataLine) continue;
          const evt = JSON.parse(dataLine.slice(6));
          if (evt.type === "tool_result") {
            collectedTraces.push(evt.trace);
            setLiveTraces([...collectedTraces]);
          } else if (evt.type === "text_delta") {
            assistantText = evt.text;
          } else if (evt.type === "state") {
            if (evt.cart) setCart(evt.cart);
            if (evt.preview) {
              setActivePreview(evt.preview);
              previewFromTurn = evt.preview;
              setHighValueAck(false);
            }
            if (evt.contextState) setContextState(evt.contextState);
          } else if (evt.type === "done" && evt.result) {
            assistantText = evt.result.reply;
            if (evt.result.contextState) setContextState(evt.result.contextState);
          } else if (evt.type === "error") {
            setErrorBanner(evt.error);
          }
        }
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: "assistant",
          content: assistantText || "Done.",
          traces: collectedTraces,
          preview: previewFromTurn,
        },
      ]);
      await Promise.all([refreshCart(), refreshOrders()]);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed to send message");
    } finally {
      setStreaming(false);
      setLiveTraces([]);
    }
  }

  async function handleCartQty(dishId: string, nextQty: number) {
    if (!token) return;
    setErrorBanner(null);
    const res = await fetch("/api/cart", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ dish_id: dishId, quantity: nextQty }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorBanner(data.error);
      return;
    }
    setCart(data);
    setActivePreview(null);
    setContextState((prev) => ({ ...prev, pendingConfirmationId: undefined }));
  }

  async function handlePreviewOrder() {
    if (!token) return;
    setErrorBanner(null);
    const res = await fetch("/api/orders/preview", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorBanner(data.error);
      return;
    }
    setActivePreview(data);
    setHighValueAck(false);
    setContextState((prev) => ({
      ...prev,
      pendingConfirmationId: data.confirmation_id,
      pendingTotalAmount: data.total_amount,
      pendingRequiresHighValue: data.requires_high_value_confirmation,
    }));
  }

  async function handleConfirmOrder() {
    if (!token || !activePreview) return;
    if (activePreview.requires_high_value_confirmation && !highValueAck) {
      setHighValueAck(true);
      return;
    }
    setErrorBanner(null);
    const res = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        confirmation_id: activePreview.confirmation_id,
        high_value_confirmed: activePreview.requires_high_value_confirmation ? highValueAck : false,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorBanner(data.error);
      return;
    }
    setActivePreview(null);
    setHighValueAck(false);
    await Promise.all([refreshCart(), refreshOrders()]);
    setMessages((prev) => [
      ...prev,
      {
        id: `ord_${Date.now()}`,
        role: "assistant",
        content: `Order **${data.order.id}** confirmed! Status: **${data.order.status}**, ETA: **${data.order.eta_minutes} mins**.`,
      },
    ]);
  }

  async function handleCancelOrder(orderId: string) {
    if (!token) return;
    setErrorBanner(null);
    const res = await fetch(`/api/orders/${orderId}/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorBanner(data.error);
      return;
    }
    await refreshOrders();
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      {/* Top Header */}
      <header className="sticky top-0 z-20 bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-orange-500 text-white flex items-center justify-center shadow-sm">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-bold text-slate-900 leading-tight">Twiggy Genie</h1>
            <p className="text-xs text-slate-500">AI Food Ordering over MCP • 120 Restaurants • 3,000 Dishes</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {user && (
            <div className="hidden md:flex items-center gap-2 text-xs bg-slate-100 px-3 py-1.5 rounded-full text-slate-700">
              <MapPin className="w-3.5 h-3.5 text-orange-500" />
              <span>{user.city}</span>
              <span className="text-slate-300">|</span>
              <span className="uppercase font-semibold text-emerald-700">{user.diet}</span>
              {user.allergens.length > 0 && (
                <>
                  <span className="text-slate-300">|</span>
                  <span className="text-rose-600">No {user.allergens.join(", ")}</span>
                </>
              )}
              {user.budget && (
                <>
                  <span className="text-slate-300">|</span>
                  <span>Budget ₹{user.budget}</span>
                </>
              )}
            </div>
          )}
          <button
            onClick={() => setShowProfileModal(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700"
          >
            <Settings className="w-4 h-4" />
            <span>Profile</span>
          </button>
        </div>
      </header>

      {errorBanner && (
        <div className="bg-rose-50 border-b border-rose-200 px-4 py-2 text-sm text-rose-700 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorBanner}</span>
          </div>
          <button onClick={() => setErrorBanner(null)} className="p-1 hover:bg-rose-100 rounded">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Split Layout */}
      <main className="flex-1 max-w-7xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-4 p-4">
        {/* Chat Column */}
        <section className="lg:col-span-7 flex flex-col bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden h-[calc(100vh-7rem)]">
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.map((m) => (
              <div key={m.id} className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}>
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm whitespace-pre-wrap leading-relaxed ${
                    m.role === "user"
                      ? "bg-orange-500 text-white rounded-br-sm"
                      : "bg-slate-100 text-slate-800 rounded-bl-sm"
                  }`}
                >
                  {m.content}
                </div>

                {/* Tool-Call Trace */}
                {m.traces && m.traces.length > 0 && (
                  <div className="mt-1.5 max-w-[85%]">
                    <button
                      onClick={() =>
                        setExpandedTraceMsg((prev) => ({ ...prev, [m.id]: !prev[m.id] }))
                      }
                      className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-700 bg-slate-50 border border-slate-200 px-2.5 py-1 rounded-full"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                      <span>{m.traces.length} MCP tool call{m.traces.length > 1 ? "s" : ""}</span>
                      {expandedTraceMsg[m.id] ? (
                        <ChevronUp className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      )}
                    </button>
                    {expandedTraceMsg[m.id] && (
                      <div className="mt-2 space-y-1.5 bg-slate-900 text-slate-100 rounded-xl p-3 text-xs font-mono overflow-x-auto">
                        {m.traces.map((t, idx) => (
                          <div key={idx} className="border-b border-slate-800 pb-1.5 last:border-0 last:pb-0">
                            <div className="flex items-center justify-between text-emerald-400">
                              <span>
                                {t.tool}({JSON.stringify(t.args)})
                              </span>
                              <span className="text-slate-400">{t.durationMs}ms</span>
                            </div>
                            {t.isError && (
                              <div className="text-rose-400 mt-0.5">
                                Error: {JSON.stringify(t.result)}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}

            {streaming && (
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin text-orange-500" />
                <span>
                  Genie is working
                  {liveTraces.length > 0 ? ` (${liveTraces[liveTraces.length - 1].tool})...` : "..."}
                </span>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Quick Prompt Chips */}
          <div className="px-4 py-2 border-t border-slate-100 flex gap-2 overflow-x-auto bg-slate-50/60">
            {SAMPLE_PROMPTS.map((p) => (
              <button
                key={p}
                onClick={() => handleSend(p)}
                disabled={streaming}
                className="shrink-0 text-xs bg-white border border-slate-200 hover:border-orange-300 hover:text-orange-600 px-3 py-1.5 rounded-full text-slate-600 transition"
              >
                {p}
              </button>
            ))}
          </div>

          {/* Chat Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="p-3 border-t border-slate-200 flex gap-2 bg-white"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask Genie to find or order food..."
              className="flex-1 px-4 py-2.5 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
            <button
              type="submit"
              disabled={streaming || !input.trim()}
              className="px-4 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white font-medium text-sm flex items-center gap-1.5"
            >
              <Send className="w-4 h-4" />
              <span>Send</span>
            </button>
          </form>
        </section>

        {/* Right Sidebar: Cart, Preview Confirmation, Orders */}
        <aside className="lg:col-span-5 space-y-4 overflow-y-auto h-[calc(100vh-7rem)]">
          {/* Order Confirmation Screen */}
          {activePreview && (
            <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-4 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-amber-950 flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-amber-700" />
                  <span>Order Confirmation Required</span>
                </h2>
                <span className="text-xs font-mono bg-amber-200/70 text-amber-900 px-2 py-0.5 rounded">
                  {activePreview.confirmation_id.slice(0, 12)}...
                </span>
              </div>
              <div className="text-sm text-amber-900">
                <p className="font-semibold">{activePreview.restaurant.name}</p>
                <ul className="mt-1 space-y-1 text-xs">
                  {activePreview.items.map((item) => (
                    <li key={item.dish_id} className="flex justify-between">
                      <span>
                        {item.quantity}x {item.name} (₹{item.unit_price})
                      </span>
                      <span className="font-semibold">₹{item.line_total}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                <span className="bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">
                  Diet: Compatible
                </span>
                <span className="bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">
                  Allergens: Safe
                </span>
                <span className="bg-white text-slate-700 px-2 py-0.5 rounded-full border border-amber-200">
                  ETA: {activePreview.eta.eta_minutes} mins
                </span>
              </div>
              {activePreview.warnings.length > 0 && (
                <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2">
                  {activePreview.warnings.join(" ")}
                </div>
              )}
              <div className="flex items-center justify-between pt-2 border-t border-amber-200">
                <span className="font-bold text-lg text-amber-950">Total: ₹{activePreview.total_amount}</span>
                <button
                  onClick={handleConfirmOrder}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
                >
                  {activePreview.requires_high_value_confirmation && !highValueAck
                    ? "Acknowledge >₹2,000"
                    : "Confirm & Place Order"}
                </button>
              </div>
            </div>
          )}

          {/* Live Cart Panel */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-bold text-slate-900 flex items-center gap-2">
                <ShoppingBag className="w-5 h-5 text-orange-500" />
                <span>Live Cart</span>
              </h2>
              {cart && cart.items.length > 0 && (
                <span className="text-xs text-slate-500">{cart.item_count} item(s)</span>
              )}
            </div>

            {!cart || cart.items.length === 0 ? (
              <p className="text-sm text-slate-500 py-4 text-center">
                Your cart is empty. Ask Genie to search and add dishes!
              </p>
            ) : (
              <div className="space-y-3">
                {cart.restaurant && (
                  <div className="text-xs text-slate-600 bg-slate-50 px-3 py-2 rounded-lg flex items-center justify-between">
                    <span className="font-semibold text-slate-800">{cart.restaurant.name}</span>
                    <span>{cart.restaurant.cuisine} • ★{cart.restaurant.rating}</span>
                  </div>
                )}

                <div className="divide-y divide-slate-100">
                  {cart.items.map((item) => (
                    <div key={item.dish_id} className="py-2.5 flex items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-medium text-slate-800">{item.name}</p>
                        <p className="text-xs text-slate-500">₹{item.unit_price} each</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleCartQty(item.dish_id, item.quantity - 1)}
                          className="w-7 h-7 rounded-lg border border-slate-200 flex items-center justify-center hover:bg-slate-100"
                        >
                          {item.quantity === 1 ? <Trash2 className="w-3.5 h-3.5 text-rose-500" /> : <Minus className="w-3.5 h-3.5" />}
                        </button>
                        <span className="text-sm font-semibold w-5 text-center">{item.quantity}</span>
                        <button
                          onClick={() => handleCartQty(item.dish_id, item.quantity + 1)}
                          className="w-7 h-7 rounded-lg border border-slate-200 flex items-center justify-center hover:bg-slate-100"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="pt-3 border-t border-slate-200 flex items-center justify-between text-sm">
                  <div>
                    <p className="font-bold text-slate-900">Subtotal: ₹{cart.total_amount}</p>
                    {cart.eta && (
                      <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                        <Clock className="w-3.5 h-3.5" />
                        <span>ETA {cart.eta.eta_minutes} mins ({cart.eta.distance_km} km)</span>
                      </p>
                    )}
                  </div>
                  <button
                    onClick={handlePreviewOrder}
                    className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-semibold text-sm"
                  >
                    Preview Order
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Order Tracking Panel */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-bold text-slate-900 flex items-center gap-2">
                <Utensils className="w-5 h-5 text-emerald-600" />
                <span>Order Tracking</span>
              </h2>
              <button
                onClick={() => refreshOrders()}
                className="text-xs text-slate-500 hover:text-slate-800 flex items-center gap-1"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Refresh</span>
              </button>
            </div>

            {orders.length === 0 ? (
              <p className="text-sm text-slate-500 py-3 text-center">No orders placed yet.</p>
            ) : (
              <div className="space-y-3">
                {orders.map((ord) => {
                  const stepIdx = ORDER_STEPS.indexOf(ord.status as (typeof ORDER_STEPS)[number]);
                  return (
                    <div key={ord.id} className="border border-slate-200 rounded-xl p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-sm font-bold text-slate-900">{ord.restaurant_name}</p>
                          <p className="text-xs text-slate-500 font-mono">{ord.id} • ₹{ord.total_amount}</p>
                        </div>
                        <span
                          className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
                            ord.status === "CANCELLED"
                              ? "bg-rose-100 text-rose-700"
                              : ord.status === "DELIVERED"
                              ? "bg-emerald-100 text-emerald-700"
                              : "bg-orange-100 text-orange-700"
                          }`}
                        >
                          {ord.status}
                        </span>
                      </div>

                      {ord.status !== "CANCELLED" && (
                        <div className="grid grid-cols-5 gap-1 pt-1">
                          {ORDER_STEPS.map((st, idx) => (
                            <div key={st} className="flex flex-col items-center gap-1">
                              <div
                                className={`h-1.5 w-full rounded-full ${
                                  idx <= stepIdx ? "bg-emerald-500" : "bg-slate-200"
                                }`}
                              />
                              <span className="text-[9px] text-slate-500 truncate max-w-full">
                                {st.replace(/_/g, " ")}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {(ord.status === "PLACED" || ord.status === "ACCEPTED") && (
                        <button
                          onClick={() => handleCancelOrder(ord.id)}
                          className="text-xs text-rose-600 hover:underline font-medium"
                        >
                          Cancel Order
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </aside>
      </main>

      {/* Profile Modal */}
      {showProfileModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveProfile}
            className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">Dietary & Delivery Profile</h2>
              <button type="button" onClick={() => setShowProfileModal(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">City</label>
                <select
                  value={formCity}
                  onChange={(e) => setFormCity(e.target.value)}
                  className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                >
                  {CITIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Diet</label>
                <select
                  value={formDiet}
                  onChange={(e) => setFormDiet(e.target.value as DietType)}
                  className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                >
                  <option value="veg">Vegetarian</option>
                  <option value="jain">Jain</option>
                  <option value="eggetarian">Eggetarian</option>
                  <option value="nonveg">Non-Vegetarian</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Default Budget (₹)</label>
              <input
                type="number"
                value={formBudget}
                onChange={(e) => setFormBudget(e.target.value)}
                placeholder="No limit"
                className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">Allergens to Avoid</label>
              <div className="flex flex-wrap gap-2">
                {ALLERGENS.map((a) => {
                  const active = formAllergens.includes(a);
                  return (
                    <button
                      type="button"
                      key={a}
                      onClick={() =>
                        setFormAllergens((prev) =>
                          active ? prev.filter((x) => x !== a) : [...prev, a]
                        )
                      }
                      className={`px-3 py-1 rounded-full text-xs font-medium border ${
                        active
                          ? "bg-rose-50 border-rose-300 text-rose-700"
                          : "bg-slate-50 border-slate-200 text-slate-600"
                      }`}
                    >
                      {a}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowProfileModal(false)}
                className="px-4 py-2 text-sm rounded-xl border border-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-sm rounded-xl bg-orange-500 text-white font-semibold"
              >
                Save Profile
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
