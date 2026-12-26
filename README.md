# Krikbuzz Live

A mobile-first, real-time demo cricket match centre built for the **India AI Open · Full Stack Developer (Build)** Round 2 challenge.

Teams and players are fictional (**Indigo Knights vs Amber Mavericks**), and the looping demo match (`id: "demo"`) is clearly labelled as a demo.

## Features
- **Live Match Feed (M2, M3):** Single Node service serving Next.js, Express `/api/*`, and `ws` `/ws?matchId=<id>&since=<seq>` on one port. Every ball is saved with a strictly increasing integer `seq` **before** broadcast. Reconnecting clients catch up without gaps or duplicates.
- **Auth & Roles (M1):** bcrypt password hashing, JWT Bearer auth, server-side `fan` and `admin` role enforcement (`POST /api/matches/:id/simulate` returns `403` for fans).
- **Predictions & Leaderboard (M4):** Accessible half-circle radial dial for predicting the next over's runs bucket (`0-5`, `6-10`, `11+`). Locked once the over begins, unique per `(user, match, cycle, innings, over)`, scored **10 pts exact / 3 pts adjacent**.
- **Fan Chat (M5):** Realtime match chat with a **5 messages / 10 seconds** sliding-window rate limit (`HTTP 429`) and fast blocklist + optional AI moderation (`HTTP 422`).
- **Grounded AI (M6):**
  - Async one-line commentary (Gemini → Groq → cached deterministic templates) with a **number-grounding guardrail** that rejects any line with a number not present in the ball data.
  - **"Ask the match"** maps questions to allowed read-only queries against stored match data and explicitly refuses unanswerable questions.
- **Good to Have & Bonuses:**
  - **G1:** Optional Redis pub/sub (`REDIS_URL`) for scaling WebSocket fan-out across multiple instances.
  - **G2:** AI innings summary (3 factual highlights) when each innings ends.
  - **Voice Ask:** Browser Web Speech API microphone button next to the Ask input.
  - **Offline PWA Scorecard:** Service worker + `localStorage` caches the last scorecard with timestamp.
  - **Wicket Alerts:** Web Push subscription support (`VAPID_*` keys) with in-tab Notification fallback.

## Quick Start (Local)
```bash
npm install
cp .env.example .env
npm run dev
```
Open [http://localhost:3000/matches/demo](http://localhost:3000/matches/demo).

> **Zero-config local mode:** If `MONGODB_URI` is left blank, the app runs with its built-in in-memory store. If `GEMINI_API_KEY` / `GROQ_API_KEY` are left blank, commentary & summaries use deterministic templates and moderation uses the local blocklist.

## Seeded Admin Account
Configurable via environment variables:
- `ADMIN_EMAIL` (default: `admin@krikbuzz.demo`)
- `ADMIN_PASSWORD` (default: `admin1234`)

## Required API Contract
| Endpoint | Description |
| :--- | :--- |
| `GET /api/health` | Returns `{ "status": "ok", ... }` |
| `POST /api/auth/signup` | `{ email, password, name }` → `{ token, user }` |
| `POST /api/auth/login` | `{ email, password }` → `{ token, user }` |
| `GET /api/matches` | Lists matches including live scorecard summary |
| `GET /api/matches/:id/balls?since=<seq>` | Returns `{ "balls": [...] }` strictly after `seq` |
| `WS /ws?matchId=<id>&since=<seq>` | Streams `{ "type": "ball", "seq": <int>, ... }` with replay |
| `POST /api/matches/:id/predictions` | Auth; `{ innings, over, bucket }` |
| `GET /api/matches/:id/leaderboard` | Returns `{ "leaderboard": [...] }` |
| `POST /api/matches/:id/chat` | Auth; `{ text }` (`429` rate limit, `422` moderation) |
| `POST /api/matches/:id/ask` | `{ question }` → `{ "answer": "...", "intent": "..." }` |
| `POST /api/matches/:id/simulate` | Admin only (`403` for fans) |

## Running Tests
```bash
# Unit tests (scorecard, extras, prediction scoring, AI guardrails, moderation)
npm test

# End-to-end contract + 50-client WS latency & reconnect replay test
# (start server first, or pass TEST_BASE_URL=https://your-live-link)
npm run test:contract
```

## Production Build & Deployment
```bash
npm run build
npm start
```
Deploy on an always-on Node host (e.g. Railway, Render paid/always-on web service, Fly.io, or a VPS) so the custom Express + `ws` + Next.js server stays awake with persistent WebSockets and background simulator ticks.
