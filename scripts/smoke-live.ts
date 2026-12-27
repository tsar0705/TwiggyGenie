import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const BASE_URL = process.env.SMOKE_URL || "http://localhost:3000";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

function parseToolResult<T = Record<string, unknown>>(res: unknown): T {
  const arr = (res as { content: Array<{ text: string }> }).content;
  return JSON.parse(arr[0].text) as T;
}

async function main() {
  console.log(`Running live smoke & MCP protocol test against ${BASE_URL}...`);

  // 1. Health check
  const healthRes = await fetch(`${BASE_URL}/api/health`);
  assert(healthRes.status === 200, `Health status ${healthRes.status}`);
  const health = await healthRes.json();
  assert(health.restaurants === 120 && health.dishes === 3000, `Unexpected counts: ${JSON.stringify(health)}`);
  console.log("1. Health check OK:", health);

  // 2. Eval token creation
  const evalRes = await fetch(`${BASE_URL}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ diet: "veg", allergens: ["peanuts"], city: "Bengaluru", budget: 1000 }),
  });
  assert(evalRes.status === 200, `Eval token status ${evalRes.status}`);
  const { token } = await evalRes.json();
  assert(typeof token === "string" && token.startsWith("tg_"), "Invalid token format");
  console.log("2. Eval token created OK");

  // 3. Invalid token rejected on /mcp
  const badMcp = await fetch(`${BASE_URL}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer invalid_token_123",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  assert(badMcp.status === 401, `Expected 401 for invalid token, got ${badMcp.status}`);
  console.log("3. Invalid token rejected (401) OK");

  // 4. Connect official MCP StreamableHTTPClientTransport
  const transport = new StreamableHTTPClientTransport(new URL(`${BASE_URL}/mcp`), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });
  const client = new Client({ name: "smoke-mcp-client", version: "1.0.0" });
  await client.connect(transport);

  const listed = await client.listTools();
  const toolNames = listed.tools.map((t) => t.name);
  assert(toolNames.length === 8, `Expected 8 tools, got ${toolNames.length}`);
  console.log("4. MCP tools/list OK:", toolNames.join(", "));

  // 5. search_restaurants & get_menu
  const searchRes = await client.callTool({
    name: "search_restaurants",
    arguments: { city: "Bengaluru", limit: 3 },
  });
  assert(!searchRes.isError, "search_restaurants failed");

  const menuRes = await client.callTool({
    name: "get_menu",
    arguments: { restaurant_id: "R001" },
  });
  assert(!menuRes.isError, "get_menu R001 failed");
  console.log("5. MCP search_restaurants & get_menu OK");

  // 6. Negative test: diet violation (D0002 is Chettinad Chicken, nonveg)
  const dietFail = await client.callTool({
    name: "add_to_cart",
    arguments: { dish_id: "D0002", quantity: 1 },
  });
  assert(dietFail.isError, "Expected nonveg dish D0002 to be blocked for veg user");
  console.log("6. MCP diet guardrail rejection OK");

  // 7. Negative test: place_order without valid confirmation_id
  const noConf = await client.callTool({
    name: "place_order",
    arguments: { confirmation_id: "conf_invalid_123" },
  });
  assert(noConf.isError, "Expected invalid confirmation_id to be rejected");
  console.log("7. MCP invalid confirmation_id rejection OK");

  // 8. Add D0001 -> preview_order -> modify cart -> stale confirmation rejected
  const add1 = await client.callTool({
    name: "add_to_cart",
    arguments: { dish_id: "D0001", quantity: 1 },
  });
  assert(!add1.isError, "add_to_cart D0001 failed");

  const prev1 = await client.callTool({ name: "preview_order", arguments: {} });
  assert(!prev1.isError, "preview_order failed");
  const prev1Data = parseToolResult<{ confirmation_id: string }>(prev1);

  // Modify cart
  await client.callTool({ name: "add_to_cart", arguments: { dish_id: "D0001", quantity: 1 } });
  const staleRes = await client.callTool({
    name: "place_order",
    arguments: { confirmation_id: prev1Data.confirmation_id },
  });
  assert(staleRes.isError, "Expected stale confirmation_id to be rejected after cart change");
  console.log("8. MCP stale confirmation rejection OK");

  // 9. Fresh preview -> place_order -> track_order -> cancel_order
  const prev2 = await client.callTool({ name: "preview_order", arguments: {} });
  const prev2Data = parseToolResult<{ confirmation_id: string }>(prev2);
  const placed = await client.callTool({
    name: "place_order",
    arguments: { confirmation_id: prev2Data.confirmation_id },
  });
  assert(!placed.isError, "place_order failed");
  const placedData = parseToolResult<{ order: { id: string } }>(placed);
  const orderId = placedData.order.id;

  const tracked = await client.callTool({ name: "track_order", arguments: { order_id: orderId } });
  assert(!tracked.isError, "track_order failed");

  const cancelled = await client.callTool({ name: "cancel_order", arguments: { order_id: orderId } });
  assert(!cancelled.isError, "cancel_order failed");
  console.log(`9. MCP full order flow OK (order ${orderId} placed, tracked, cancelled)`);

  await client.close();
  console.log("ALL LIVE MCP & SMOKE CHECKS PASSED!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
