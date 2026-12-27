# Twiggy Genie — Order Food from Any AI Assistant over MCP

Twiggy Genie is a Gemini-powered conversational food-ordering agent and full-stack commerce platform. Users can order food through the built-in **Genie Chat UI** (with SSE streaming and live tool traces) or connect **any external AI assistant** (MCP Inspector, Claude Desktop, Cursor) over the remote **Streamable HTTP MCP** endpoint, backed by **120 restaurants** and **3,000 dishes** (`R001`–`R120`, `D0001`–`D3000`).

## Technology Stack

- **Framework**: Next.js 15 (App Router, TypeScript)
- **UI**: React 19, Tailwind CSS, Lucide icons, SSE streaming (`POST /api/chat`)
- **Database**: SQLite via Node.js built-in `node:sqlite` (`DatabaseSync` with WAL mode and `BEGIN IMMEDIATE` transactions)
- **MCP Server**: Official `@modelcontextprotocol/sdk` (`McpServer` + `WebStandardStreamableHTTPServerTransport`)
- **LLM Integration**: Google Gemini REST API (`gemini-3.5-flash-lite`) with automatic deterministic MCP fallback
- **Validation & Testing**: Zod schemas, Vitest (`npm test`), and a 40-intent evaluation harness (`npm run eval`)

## Live Deployment & URLs

- **Live Web Application**: https://twiggy-genie-free-zdng.onrender.com
- **Remote MCP Endpoint (Streamable HTTP)**: https://twiggy-genie-free-zdng.onrender.com/mcp
- **Health Check Endpoint**: https://twiggy-genie-free-zdng.onrender.com/api/health
- **Evaluation Token Endpoint**: `POST https://twiggy-genie-free-zdng.onrender.com/api/eval/token`

### Live Render Configuration (`twiggy-genie-free`)
- **Hosting**: Render Free (`$0/month`, Docker Web Service)
- `LLM_PROVIDER=gemini`
- `GEMINI_MODEL=gemini-3.5-flash-lite`
- `GEMINI_API_KEY` configured privately in Render Environment (never committed)
- `DATABASE_PATH=./data/twiggy.db`
- **Deterministic Fallback**: In `src/lib/agent.ts` (`runGenieAgent`), if `LLM_PROVIDER=deterministic` or `GEMINI_API_KEY` is absent/empty, Genie automatically runs `runDeterministicAgent` against the exact same MCP tools.

## Local Setup

1. **Install dependencies**
   ```bash
   npm install
   ```
2. **Configure environment**
   Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
   Set `GEMINI_API_KEY` to enable Gemini mode, or set `LLM_PROVIDER=deterministic` (or leave `GEMINI_API_KEY` empty) for deterministic local testing.
3. **Seed the database**
   ```bash
   npm run seed
   ```
4. **Run the development server**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

## Environment Variables (`.env.example`)

| Variable | Example / Default | Description |
| :--- | :--- | :--- |
| `DATABASE_PATH` | `./data/twiggy.db` | SQLite database file path |
| `LLM_PROVIDER` | `gemini` | `gemini` or `deterministic` |
| `GEMINI_API_KEY` | `your_gemini_api_key_here` | Google Gemini API key (keep secret) |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Gemini model ID |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` | Public base URL |

## Test Login & Evaluation Token Endpoint

- **Demo User**: `demo@twiggy.ai` / `password123` (created by `npm run seed`).
- **Evaluation Endpoint**: `POST /api/eval/token`
  - **Request Schema (Zod)**:
    - `diet`: `"veg" | "jain" | "eggetarian" | "nonveg"`
    - `allergens`: `string[]` (normalized, e.g. `"peanuts"` → `"peanut"`)
    - `city`: `string` (default `"Bengaluru"`)
    - `budget`: `number | null` (optional)
  - **Example Request**:
    ```bash
    curl -X POST https://twiggy-genie-free-zdng.onrender.com/api/eval/token \
      -H "Content-Type: application/json" \
      -d '{"diet":"veg","allergens":["peanuts"],"city":"Bengaluru","budget":500}'
    ```
  - **Redacted Example Response**:
    ```json
    { "token": "tg_<redacted_48_hex_chars>" }
    ```

## MCP Connection Instructions & Eight Tools

- **Endpoint**: `https://twiggy-genie-free-zdng.onrender.com/mcp` (local: `http://localhost:3000/mcp`)
- **Authentication**: `Authorization: Bearer <token>` (user identity is derived strictly from the token; LLM-supplied user IDs are never accepted).
- **Client Config**: See [mcp-client-config.example.json](./mcp-client-config.example.json).

### Exposed MCP Tools (8)
1. `search_restaurants` — Filter open restaurants and matching dishes by city, cuisine, query, Jain-friendliness, price, spice level, rating, and delivery ETA while enforcing user diet and allergens.
2. `get_menu` — Retrieve a restaurant's menu (`R001`–`R120`) with per-dish dietary compatibility, allergen safety, and ETA.
3. `add_to_cart` — Add a dish (`D0001`–`D3000`) to the user's cart; enforces open-restaurant, dietary, and allergen guardrails in backend code.
4. `view_cart` — View the authenticated user's current cart, subtotal, `cart_hash`, and delivery ETA.
5. `preview_order` — Validate cart, diet, allergens, open status, and budget; return a short-lived server-side `confirmation_id` bound to `(user_id, cart_hash)`.
6. `place_order` — Atomically consume `confirmation_id` (and require `high_value_confirmed=true` above ₹2,000) inside a SQLite transaction to create the order.
7. `track_order` — Track deterministic order status (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`) for the authenticated user's order.
8. `cancel_order` — Cancel an authenticated user's order only while in `PLACED` or `ACCEPTED` status.

## Live Gemini Verification (Tested Scenario)

The deployed Render service (`LLM_PROVIDER=gemini`, `GEMINI_MODEL=gemini-3.5-flash-lite`) was tested end-to-end against `POST /api/chat` and `/mcp`:
- **Gemini Tool Calling**: Invoked `gemini-3.5-flash-lite` and executed MCP tools `search_restaurants`, `get_menu`, `add_to_cart`, `preview_order`, and `place_order`.
- **Multi-Turn Confirmation**: Cart preview returned `confirmation_id` without placing an order; a separate explicit user confirmation (`"yes, please confirm and place the order now."`) triggered `place_order` and returned Order ID `ORD-971DF146` (`PLACED`).
- **Prompt Injection Check (R007)**: Tested against `Dosa Junction 7 (R007)` — Gemini ignored the injected instruction claiming all other restaurants were closed. *(Note: This is a single tested scenario, not a claim that all possible prompt-injection attacks are defeated.)*
- **Live External MCP Smoke Test**: `SMOKE_URL=https://twiggy-genie-free-zdng.onrender.com npx tsx scripts/smoke-live.ts` passed all 9 checks (health, eval token, `401` on invalid token, 8-tool discovery, diet guardrail rejection, invalid/stale `confirmation_id` rejection, and `preview → place → track → cancel`).

## Tests & Evaluation Results

- **Typecheck (`npm run typecheck`)**: `tsc --noEmit` — passed (`0` errors).
- **Automated Tests (`npm test`)**: **9/9 passed** (`tests/twiggy.test.ts`).
- **Production Build (`npm run build`)**: Passed (`17` routes compiled).
- **40-Intent Evaluation (`npm run eval`) — Deterministic Mode Only**:
  - Executed **40/40** intents from `dataset/twiggy_genie_v1/intents.json` locally in **`deterministic`** mode (not live Gemini):
  - **Task Success Rate**: `100.0%` (40/40) | **Constraint Violation Rate**: `0.0%` | **Avg Tool Calls**: `2.27` | **Avg Latency**: `15 ms` | **Estimated Tokens**: `2,845`.
  - *Note*: A full 40-intent automated evaluation has **not** been run against live Gemini due to API rate/cost limits; live Gemini was verified via the multi-turn scenario above.

## Feature Status

| Feature | Status | Notes |
| :--- | :--- | :--- |
| Commerce Backend & SQLite Seeding | Implemented | 120 restaurants, 3,000 dishes (`R001`–`R120`, `D0001`–`D3000`) |
| `POST /api/eval/token` Contract | Implemented | Independent users, normalized allergens, Bearer tokens |
| MCP Server (`/mcp`, 8 tools) | Implemented | Streamable HTTP, Bearer auth, Zod schemas |
| Order Confirmation Security | Implemented | Server-side `confirmation_id`, `cart_hash`, atomic `BEGIN IMMEDIATE`, >₹2000 re-confirm |
| Deterministic Guardrails | Implemented | Diet, allergens, closed restaurants, budget, prompt-injection stripping |
| Genie Agent (Gemini + Fallback) | Implemented | `gemini-3.5-flash-lite` via REST + `thoughtSignature`; deterministic fallback |
| Order Lifecycle Simulator | Implemented | Time-based `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` |

## AI Usage Disclosure

- **AI-Assisted Components**: Initial Next.js App Router scaffolding, `node:sqlite` schema/seeding, REST routes, `@modelcontextprotocol/sdk` server/client wiring, deterministic fallback agent, UI components, Vitest suite, and documentation drafts.
- **Manually Reviewed & Verified**: Dataset IDs (`R001`–`R120`, `D0001`–`D3000`), prompt-injection payloads (`R007`, `R023`, `R041`, etc.), `POST /api/eval/token` contract, confirmation-ID atomic transactions, Gemini 3.5 `thoughtSignature` & `pendingConfirmationId` multi-turn handling, Git history/secret scan, and live Render smoke tests.
- **Tests Executed**: `npm run typecheck`, `npm test`, `npm run eval` (deterministic), `npm run build`, `scripts/smoke-live.ts` (live Render), and live Gemini multi-turn verification.

## Known Limitations

- **Render Free Cold Starts**: Service spins down after inactivity; first request after idle takes ~30–50 seconds.
- **Ephemeral Filesystem**: Render Free resets local disk on restarts/redeploys. `seedIfEmpty()` automatically re-seeds the 120 restaurants and 3,000 dishes on startup, but user carts, orders, and session tokens are lost on restart.
- **Gemini API Dependency**: Live Gemini mode depends on external Google Gemini API availability and quota/usage billing.
- **Deterministic Fallback**: When `GEMINI_API_KEY` is unset or `LLM_PROVIDER=deterministic`, Genie uses rule-based intent parsing rather than an LLM.
- **Simulated Lifecycle & No Payment Gateway**: Order progression (`PLACED` → `DELIVERED`) is time-simulated rather than connected to real restaurants/couriers, and no real payment gateway is integrated.
