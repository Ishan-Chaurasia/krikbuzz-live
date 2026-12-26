/**
 * Single-process Node server uniting:
 * - Express REST API (/api/*)
 * - WebSocket hub (/ws?matchId=<id>&since=<seq>)
 * - Next.js App Router frontend (all other routes)
 * on one PORT so pages, /api, and /ws share a single live link.
 */

require('dotenv').config();

const http = require('http');
const express = require('express');
const cors = require('cors');
const next = require('next');

const { DataStore } = require('./src/server/store');
const { WsHub } = require('./src/server/wsHub');
const { MatchSimulator } = require('./src/server/simulator');
const { createApiRouter } = require('./src/server/api');
const { hashPassword } = require('./src/server/auth');
const { initPush } = require('./src/server/push');

const dev = process.env.NODE_ENV !== 'production';
const hostname = '0.0.0.0';
const port = Number(process.env.PORT || 3000);

async function seedAdmin(store) {
  const email = (process.env.ADMIN_EMAIL || 'admin@krikbuzz.demo').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || 'admin1234';
  const name = process.env.ADMIN_NAME || 'Match Admin';
  const existing = await store.findUserByEmail(email);
  if (!existing) {
    const passwordHash = await hashPassword(password);
    await store.createUser({ email, passwordHash, name, role: 'admin' });
    console.log(`[auth] Seeded admin account: ${email}`);
  }
}

async function main() {
  const nextApp = next({ dev, hostname, port });
  const handle = nextApp.getRequestHandler();

  await nextApp.prepare();

  initPush();

  const store = new DataStore();
  await store.init();
  await seedAdmin(store);

  const wsHub = new WsHub(store);
  await wsHub.initRedis();

  const simulator = new MatchSimulator(store, wsHub);
  await simulator.init();

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', createApiRouter({ store, wsHub, simulator }));

  // Hand all non-API routes to Next.js
  app.all('*', (req, res) => handle(req, res));

  const server = http.createServer(app);
  wsHub.attach(server);

  server.listen(port, hostname, () => {
    console.log(`[krikbuzz] Ready on http://localhost:${port} (mode: ${dev ? 'dev' : 'production'}, store: ${store.mode})`);
  });

  const shutdown = async () => {
    console.log('[krikbuzz] Shutting down gracefully...');
    simulator.stop();
    await wsHub.close();
    await store.close();
    server.close(() => process.exit(0));
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[krikbuzz] Fatal startup error:', err);
  process.exit(1);
});
