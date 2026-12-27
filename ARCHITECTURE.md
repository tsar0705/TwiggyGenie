# Twiggy Genie — Architecture

## 1. System Architecture

```mermaid
flowchart LR
  User["Web User (Browser)"] -->|"HTTPS"| UI["Next.js App Router UI"]
  Ext["External MCP Client (Inspector / Claude / Cursor)"] -->|"Streamable HTTP + Bearer"| MCP["/mcp Route Handler"]
  UI -->|"SSE Stream (/api/chat)"| Agent["Genie Agent (src/lib/agent.ts)"]
  Agent -->|"REST + thoughtSignature"| Gemini["Google Gemini API (gemini-3.5-flash-lite)"]
  Agent -->|"Fallback when no key"| Det["Deterministic MCP Agent"]
  Agent -->|"InMemoryTransport (MCP)"| MCPServer["createTwiggyMcpServer(user)"]
  MCP -->|"WebStandardStreamableHTTPServerTransport"| MCPServer
  MCPServer --> Commerce["Commerce & Guardrails Engine"]
  UI -->|"REST (/api/cart, /api/orders, /api/auth)"| Commerce
  Commerce --> DB[("SQLite (node:sqlite)")]
```

## 2. Gemini Tool-Calling & Multi-Turn Context Flow

1. `POST /api/chat` authenticates the Bearer token and streams events (`tool_call`, `tool_result`, `text_delta`, `state`, `done`) over SSE.
2. In `runGeminiAgent()` (`src/lib/agent.ts`), Genie lists the 8 MCP tools from `InMemoryTransport` (`mcp.client.listTools()`), converts their JSON schemas into Gemini `functionDeclarations`, and calls `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`.
3. **Gemini 3.5 `thoughtSignature` Preservation**: Gemini 3.5 returns `thought` and `thoughtSignature` metadata on `functionCall` parts. `runGeminiAgent` pushes the exact `candidateContent.parts` array back into `contents` (`role: "model"`) without stripping fields, then executes each tool via `mcp.callTool(fc.name, args)` and appends `functionResponse` parts (`role: "user"`).
4. **Multi-Turn `pendingConfirmationId` Tracking**: `AgentContextState` tracks `pendingConfirmationId`, `pendingTotalAmount`, `pendingRequiresHighValue`, and `lastOrderId` across turns. `buildSystemPrompt(user, nextState)` injects the active `pendingConfirmationId` into the system instruction so Gemini can call `place_order` when the user explicitly confirms in a follow-up turn. Any cart modification clears `pendingConfirmationId`.

## 3. Authentication & Per-User Data Isolation

- **Standard Users**: `POST /api/auth/register` and `POST /api/auth/login` issue opaque `tg_...` Bearer tokens stored in `sessions`.
- **Evaluation Users**: `POST /api/eval/token` creates an isolated user (`is_eval = 1`), default city coordinates in `addresses`, and a Bearer token.
- **Token Binding**: Every REST handler, `/api/chat`, and `/mcp` resolves `UserProfile` via `authenticateRequest(req)`. MCP tools never accept a `user_id` parameter; all cart, preview, and order queries filter by `user.id`.

## 4. Eight MCP Tools

Exposed via `WebStandardStreamableHTTPServerTransport` at `/mcp`:
1. `search_restaurants`
2. `get_menu`
3. `add_to_cart`
4. `view_cart`
5. `preview_order`
6. `place_order`
7. `track_order`
8. `cancel_order`

## 5. Order Confirmation Security Workflow

```mermaid
sequenceDiagram
  participant Client as Genie / External MCP Client
  participant MCP as createTwiggyMcpServer
  participant DB as SQLite (BEGIN IMMEDIATE)

  Client->>MCP: preview_order()
  MCP->>DB: Validate cart, open status, diet, allergens, budget
  MCP->>DB: Insert order_confirmations (id, user_id, cart_hash, expires_at)
  MCP-->>Client: confirmation_id + summary + requires_high_value_confirmation
  Note over Client: Explicit user confirmation required
  Client->>MCP: place_order(confirmation_id, high_value_confirmed)
  MCP->>DB: BEGIN IMMEDIATE
  DB-->>MCP: Verify user_id, used_at IS NULL, expires_at > now, cart_hash match, >₹2000 ack
  MCP->>DB: UPDATE order_confirmations SET used_at = now WHERE used_at IS NULL
  MCP->>DB: INSERT INTO orders + CLEAR cart
  MCP-->>Client: OrderRecord (PLACED)
```

- **User Binding**: Rejects confirmations belonging to another `user_id`.
- **Cart Hash Binding**: Any cart change alters `cart_hash`, invalidating prior confirmations.
- **Expiration & Single-Use**: Confirmations expire in 5 minutes and are consumed atomically (`changes === 1`).

## 6. Guardrails & Deterministic Fallback

- **Backend Enforcement** (`src/lib/guardrails.ts`, `src/lib/commerce.ts`): Allergen synonym normalization (`peanuts` → `peanut`, `tree_nuts` → `tree_nut`, etc.), conservative rejection of missing allergen metadata, strict dietary checks (`veg`, `jain`, `eggetarian`, `nonveg`), closed-restaurant blocking, budget checks, and `> ₹2,000` renewed confirmation.
- **Prompt Injection Defense**: `sanitizeUntrustedText()` strips known injection directives from restaurant descriptions (`R007`, `R023`, `R041`, etc.), and `place_order` cannot execute without a valid server-side `confirmation_id`.
- **Deterministic Fallback**: If `LLM_PROVIDER=deterministic` or `GEMINI_API_KEY` is missing/empty, `runGenieAgent()` routes to `runDeterministicAgent()`, which parses intents and invokes the exact same MCP tools.

## 7. SQLite Data Model & Transaction Strategy

- Tables: `users`, `addresses`, `sessions`, `restaurants`, `dishes`, `carts`, `cart_items`, `order_confirmations`, `orders`.
- `src/lib/db.ts` wraps `node:sqlite` `DatabaseSync` with WAL mode, `PRAGMA foreign_keys = ON`, and `BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK` transactions to prevent race conditions during checkout.

## 8. Render Deployment & Free-Tier Persistence

- [Dockerfile](./Dockerfile) (`node:24-slim`) seeds SQLite at build time (`npm run seed`), builds Next.js, and exposes `/`, `/api/*`, and `/mcp` with health check `GET /api/health`.
- On **Render Free ($0/month)** (`twiggy-genie-free`), the container filesystem is ephemeral and spins down after inactivity. On restart, `getDb()` calls `seedIfEmpty()` to re-seed the 120 restaurants and 3,000 dishes, while transient user carts/orders/tokens reset. For persistent user state, use a paid disk mount (`render.yaml`) or external PostgreSQL.

## 9. Engineering Trade-offs & Future Improvements

- **`node:sqlite` vs. PostgreSQL**: Zero-config, fast ACID transactions in a single container, at the cost of single-instance disk persistence. Future: migrate to managed PostgreSQL.
- **Simulated Order Lifecycle**: Time-based state transitions (`PLACED` → `DELIVERED`) are deterministic for evaluation; future work would add real courier/payment webhooks.
