# Twiggy Genie — Order Food from Any AI Assistant over MCP

Twiggy Genie is a full-stack AI food-ordering platform built with Next.js (App Router, TypeScript), SQLite (`node:sqlite`), Tailwind CSS, and the official `@modelcontextprotocol/sdk` Streamable HTTP server. It seeds 120 restaurants and 3,000 dishes from the Twiggy Genie v1 dataset and exposes all ordering capabilities to both the built-in Genie chat UI and external MCP clients.

## Local Setup

1. **Install dependencies**
   ```bash
   npm install
   ```
2. **Configure environment**
   Copy `.env.example` to `.env` (optional: add `GEMINI_API_KEY` to enable Gemini tool calling; without it, Genie runs in deterministic MCP mode).
   ```bash
   cp .env.example .env
   ```
3. **Seed the database**
   ```bash
   npm run seed
   ```
4. **Run the development server**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

## Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `DATABASE_PATH` | `./data/twiggy.db` | SQLite database file path |
| `LLM_PROVIDER` | `gemini` | `gemini` or `deterministic` |
| `GEMINI_API_KEY` | _(empty)_ | Google Gemini API key |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Gemini model name |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` | Public base URL |

## Test Login & Evaluation Token Generation

- **Demo User**: `demo@twiggy.ai` / `password123` (created by `npm run seed`).
- **Evaluation Token Endpoint** (`POST /api/eval/token`):
  ```bash
  curl -X POST http://localhost:3000/api/eval/token \
    -H "Content-Type: application/json" \
    -d '{"diet":"veg","allergens":["peanuts"],"city":"Bengaluru","budget":500}'
  ```
  Returns `{"token":"tg_..."}` for an independent evaluation user.

## MCP Connection Instructions

- **Endpoint**: `http://localhost:3000/mcp` (Streamable HTTP)
- **Auth**: `Authorization: Bearer <token>`
- **Client Config**: See [mcp-client-config.example.json](./mcp-client-config.example.json).
- **Verify with curl (`tools/list`)**:
  ```bash
  curl -X POST http://localhost:3000/mcp \
    -H "Content-Type: application/json" \
    -H "Accept: application/json, text/event-stream" \
    -H "Authorization: Bearer <token>" \
    -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
  ```

## Deployment Instructions

A production [Dockerfile](./Dockerfile) using `node:24-slim` is included for single-container deployment on Render, Railway, Fly.io, or any Docker host:
```bash
docker build -t twiggy-genie .
docker run -p 3000:3000 -e GEMINI_API_KEY=your_key twiggy-genie
```
Health check endpoint: `GET /api/health` (returns `restaurants: 120`, `dishes: 3000`).

## Live Feature Status

| Feature | Status | Notes |
| :--- | :--- | :--- |
| Commerce Backend & SQLite Seeding | Implemented | 120 restaurants, 3,000 dishes (`R001`–`R120`, `D0001`–`D3000`) |
| `POST /api/eval/token` Contract | Implemented | Independent users, normalized allergens, Bearer tokens |
| MCP Server (`/mcp`, 8 tools) | Implemented | Streamable HTTP, Bearer auth, Zod schemas |
| Order Confirmation Security | Implemented | Server-side `confirmation_id`, `cart_hash`, atomic transaction, >₹2000 re-confirm |
| Deterministic Guardrails | Implemented | Diet, allergens, closed restaurants, budget, prompt-injection stripping |
| Order Lifecycle Simulator | Implemented | Deterministic `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` |
| Genie Chat UI + SSE Streaming | Implemented | Tool-call traces, live cart, confirmation card, order tracker |

## Test & Evaluation Results

- **Automated Tests (`npm test`)**: **9/9 passed** (`tests/twiggy.test.ts`), covering dataset integrity, `/api/eval/token`, diet/allergen/closed-restaurant guardrails, prompt injection stripping, confirmation invalidation/atomicity, >₹2,000 re-confirmation, order lifecycle, and `/mcp` tool exposure.
- **Intent Evaluation (`npm run eval`)**: Executed **40/40** intents from `dataset/twiggy_genie_v1/intents.json` in **`deterministic`** mode (no `GEMINI_API_KEY` set in local environment) against the real MCP server and SQLite backend:
  - **Task Success Rate**: `100.0%` (40/40)
  - **Constraint Violation Rate**: `0.0%`
  - **Average Tool Calls / Task**: `2.27`
  - **Average Latency**: `9 ms`
  - **Estimated Total Tokens**: `2,845`

## AI Usage Disclosure & Known Limitations

- Built autonomously using AI coding assistance; all commerce logic, guardrails, tests, and evaluations were executed and verified locally.
- **Limitations**:
  - Local evaluation ran in `deterministic` agent mode because `GEMINI_API_KEY` was not configured in the environment; setting `GEMINI_API_KEY` enables Gemini tool-calling mode automatically.
  - SQLite (`node:sqlite`) stores state on local disk; for multi-instance cloud hosting, mount a persistent volume at `/app/data` or swap `src/lib/db.ts` to PostgreSQL.
