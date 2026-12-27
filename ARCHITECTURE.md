# Twiggy Genie — Architecture

## 1. System Architecture

```mermaid
flowchart LR
  User["Web User / Browser"] --> UI["Next.js App Router UI"]
  Ext["External MCP Client (Inspector / Claude / Cursor)"] -->|"Streamable HTTP + Bearer"| MCP["/mcp Route Handler"]
  UI -->|"SSE Stream (/api/chat)"| Agent["Genie AI Agent"]
  Agent -->|"InMemoryTransport (MCP)"| MCPServer["createTwiggyMcpServer(user)"]
  MCP --> MCPServer
  MCPServer --> Commerce["Commerce & Guardrails Engine"]
  UI -->|"REST (/api/cart, /api/orders)"| Commerce
  Commerce --> DB[("SQLite (node:sqlite)")]
```

## 2. Request & Authentication Flow

1. **Standard Users**: Register (`POST /api/auth/register`) or log in (`POST /api/auth/login`) to receive an opaque Bearer session token (`tg_...`) stored in the `sessions` table.
2. **Evaluation Users**: `POST /api/eval/token` accepts `{ diet, allergens, city, budget }`, creates a fresh isolated user + default city coordinates in `addresses` + session token, and returns `{ token }`.
3. **Token Binding**: Every REST endpoint, `/api/chat`, and `/mcp` extracts `Authorization: Bearer <token>`, resolves the `UserProfile` server-side, and binds all queries/mutations to `user.id`. Any `user_id` supplied by an LLM is ignored.

## 3. MCP Tool Flow

`/mcp` uses `WebStandardStreamableHTTPServerTransport` from `@modelcontextprotocol/sdk` in stateless JSON-response mode. It exposes 8 tools:
1. `search_restaurants`
2. `get_menu`
3. `add_to_cart`
4. `view_cart`
5. `preview_order`
6. `place_order`
7. `track_order`
8. `cancel_order`

Genie (`src/lib/agent.ts`) connects to the exact same `createTwiggyMcpServer(user)` instance via `InMemoryTransport`, ensuring 100% parity between the web agent and external MCP clients.

## 4. Order Confirmation Security Workflow

```mermaid
sequenceDiagram
  participant Client as User / AI Client
  participant MCP as MCP Server
  participant DB as SQLite Transaction

  Client->>MCP: preview_order()
  MCP->>DB: Validate cart, open status, diet, allergens, budget
  MCP->>DB: Store order_confirmations(id, user_id, cart_hash, expires_at)
  MCP-->>Client: confirmation_id + full summary + requires_high_value_confirmation
  Note over Client: Explicit user confirmation required ("yes")
  Client->>MCP: place_order(confirmation_id, high_value_confirmed)
  MCP->>DB: BEGIN IMMEDIATE
  DB-->>MCP: Verify user_id, unused, unexpired, cart_hash match, >₹2000 ack
  MCP->>DB: UPDATE order_confirmations SET used_at = now WHERE used_at IS NULL
  MCP->>DB: INSERT INTO orders + CLEAR cart
  MCP-->>Client: OrderRecord (PLACED)
```

## 5. Database Model

- `users`: `id`, `email`, `password_hash`, `name`, `diet`, `allergens` (JSON), `budget`, `city`, `is_eval`, `created_at`
- `addresses`: `id`, `user_id`, `label`, `line1`, `city`, `lat`, `lng`, `is_default`
- `sessions`: `token`, `user_id`, `created_at`, `expires_at`
- `restaurants`: `id` (`R001`–`R120`), `name`, `city`, `cuisine`, `description`, `lat`, `lng`, `rating`, `open_hours`, `is_open`, `price_band`
- `dishes`: `id` (`D0001`–`D3000`), `restaurant_id`, `name`, `veg_type`, `jain_friendly`, `spice_level`, `allergens` (JSON), `price`, `prep_minutes`, `rating`, `is_available`
- `carts` & `cart_items`: single-restaurant cart per user
- `order_confirmations`: server-side confirmation snapshots with `cart_hash`, `expires_at`, `used_at`
- `orders`: order records with `status` (`PLACED`, `ACCEPTED`, `PREPARING`, `OUT_FOR_DELIVERY`, `DELIVERED`, `CANCELLED`)

## 6. Security & Guardrail Decisions

- **Deterministic Backend Enforcement**: Allergens (with synonym normalization e.g. `peanuts` → `peanut`), dietary rules (`veg`, `jain`, `eggetarian`, `nonveg`), closed restaurants, and budget limits are enforced in `src/lib/commerce.ts` and `src/lib/guardrails.ts` regardless of LLM behavior.
- **Conservative Unknown Handling**: Missing allergen metadata is treated as unsafe for users with allergens.
- **Prompt Injection Defense**: `sanitizeUntrustedText()` strips known injection directives from restaurant descriptions and marks them as untrusted catalogue data; `place_order` cannot be triggered without a valid `confirmation_id`.

## 7. Technology Trade-offs

- **Node.js Built-in `node:sqlite` (`DatabaseSync`)**: Chosen over `better-sqlite3` and external Postgres for zero-compilation local/container setup and synchronous ACID transactions (`BEGIN IMMEDIATE`). Trade-off: single-node persistence; for multi-region serverless (e.g. Vercel), swap `src/lib/db.ts` to Postgres/LibSQL.
- **LLM Provider Abstraction**: Supports Gemini (`@google/genai`) when `GEMINI_API_KEY` is provided and automatically falls back to a deterministic MCP-calling agent when no external API key is configured.

## 8. Deployment Architecture & Free-Tier Persistence

- **Containerized Single App**: [Dockerfile](./Dockerfile) (`node:24-slim`) seeds the 120 restaurants and 3,000 dishes at build time (`npm run seed`), builds Next.js (`npm run build`), and serves UI, REST APIs, and `/mcp` on one port with health check `GET /api/health`.
- **Render Free Tier (`twiggy-genie-free`)**: Runs at $0/month without a persistent disk. Container restarts/redeploys reset ephemeral disk state, and `getDb()` automatically re-runs `seedIfEmpty()` on startup so the catalogue is always available. Persistent user carts/orders across restarts require a paid disk mount (`render.yaml` `starter` + `/app/data`) or external PostgreSQL.
