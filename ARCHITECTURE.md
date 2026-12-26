# Krikbuzz Live — Architecture

This document explains how Krikbuzz Live guarantees low-latency delivery, gap-free reconnects, grounded AI outputs, and how the system scales.

## 1. High-Level Topology

One Node HTTP server (`server.js`) serves all three surfaces on the same `PORT`:
- **Next.js App Router** for server-rendered public pages (`/`, `/matches`, `/matches/[id]`, etc.)
- **Express REST API** under `/api/*`
- **WebSocket Hub (`ws`)** at `/ws?matchId=<id>&since=<seq>`

```text
Ball Simulator (demo, 2.5s tick)
        │
        ▼  1. Allocate strictly increasing seq & persist FIRST
   DataStore (MongoDB / in-memory fallback)
        │
        ├──▶ 2. Broadcast { type: "ball", seq, ... } ──▶ WsHub (optional Redis pub/sub) ──▶ Connected Fans
        │
        └──▶ 3. Async Commentary Worker (Gemini → Groq → Template, cached by scriptKey)
                  └──▶ Saves commentary & emits separate { type: "commentary", seq, ... }
```

Because commentary runs asynchronously after the ball is saved and broadcast, an AI outage or slow LLM response **never delays** delivery of live balls.

## 2. Reconnect Replay Algorithm (Zero Gaps, Zero Duplicates)

When a client reconnects to `/ws?matchId=demo&since=42`:
1. The socket is registered immediately in `REPLAYING` mode with `lastSentSeq = 42` and an empty `pendingBuffer`.
2. Any live balls broadcast while the database query runs are pushed into `pendingBuffer` instead of being sent out of order.
3. All stored balls with `seq > 42` are fetched sorted ascending and sent to the client, updating `lastSentSeq`.
4. `pendingBuffer` is drained in order; any event with `seq <= lastSentSeq` is skipped (deduplication).
5. The socket transitions to `LIVE` mode.

On the client (`src/components/MatchCentre.jsx`), `lastSeqRef` tracks the highest seen `seq` and `seenSeqsRef` prevents duplicate rendering across reconnect races.

## 3. Looping Demo Match & Prediction Isolation

- `seq` increases **forever** across loops so reconnect replay always works deterministically.
- Every loop increments `cycle` on the match document.
- Predictions carry a compound unique index on `(userId, matchId, cycle, innings, over)`.
- Clients only send `{ innings, over, bucket }`; the server automatically binds it to the active `cycle`, rejects picks once that over has begun, and rejects duplicates with `409 Conflict`.
- When the 6th legal ball of an over is persisted, pending predictions are scored immediately (`10` exact, `3` adjacent) and the updated leaderboard is broadcast.

## 4. Stopping AI from Inventing Stats

1. **Ball Commentary:** The prompt receives only that single ball's fields (no scoreboard totals). A regex number-guardrail (`numbersAreGrounded`) rejects any generated line containing a number not present in the ball input and falls back to a deterministic template. Commentary is cached by deterministic `scriptKey` so loops reuse lines without hitting API rate limits.
2. **"Ask the match":** The LLM never writes raw cricket numbers. Questions are classified into a strict allow-list of read-only intents (`top_scorer`, `best_bowler`, `run_rate`, `last_wicket`, `boundaries`, `extras`, `recent_balls`, `phase_summary`, `current_score`, `unknown`). Code reads the computed scorecard from stored deliveries and formats the response. Unrecognised or out-of-scope questions return `unknown` and are explicitly refused.
3. **Chat Moderation:** A deterministic local blocklist runs first (0 ms, works offline), followed by an optional LLM classifier with a short timeout. Abusive messages return `HTTP 422`.
4. **Innings Summary:** Code selects the 3 factual highlights (top batter, best bowler, biggest over); the LLM only phrases them and passes through the same number-grounding check.

## 5. What Breaks First at 100,000 Fans

1. **Single Node process WebSocket memory & event-loop fan-out:** Holding 100k TLS/WS connections and serializing JSON 100k times on one CPU core saturates memory and drives fan-out latency past 1 second.
2. **Mitigation path:**
   - Place multiple stateless WS gateway nodes behind a load balancer.
   - Enable Redis pub/sub (`REDIS_URL`, already wired in `src/server/wsHub.js`) so each ball is published once and fanned out locally by each node using pre-serialized JSON buffers.
   - Serve recent replay windows (`since=<seq>`) from a Redis sorted set / in-memory ring buffer so reconnect storms do not hammer MongoDB.
   - Decouple the ball simulator into a single leader worker (e.g., Redis lock / dedicated process) so scaling API/WS replicas never double-bowls balls.
   - Move chat rate limiting from process memory to Redis atomic counters (`INCR` + `EXPIRE`).
