/**
 * End-to-end contract & realtime test suite.
 * Run against a running server:
 *   TEST_BASE_URL=http://localhost:3000 node --test tests/contract.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { WebSocket } = require('ws');

const BASE_URL = (process.env.TEST_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const WS_BASE = BASE_URL.replace(/^http/, 'ws');
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@krikbuzz.demo';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin1234';

async function jsonReq(path, options = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, body };
}

test('Contract: health, auth, RBAC, balls, ask, chat limits, moderation, predictions', async () => {
  // 1. Health
  const health = await jsonReq('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.body.status, 'ok');

  // 2. Signup fan
  const fanEmail = `fan_${Date.now()}@test.local`;
  const signup = await jsonReq('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email: fanEmail, password: 'password123', name: 'Test Fan' }),
  });
  assert.equal(signup.status, 201);
  assert.ok(signup.body.token);
  const fanHeaders = { Authorization: `Bearer ${signup.body.token}` };

  // 3. Fan calling admin simulate gets 403
  const simFan = await jsonReq('/api/matches/demo/simulate', {
    method: 'POST',
    headers: fanHeaders,
    body: JSON.stringify({ action: 'tick' }),
  });
  assert.equal(simFan.status, 403);

  // 4. Admin login & simulate succeeds
  const adminLogin = await jsonReq('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
  });
  assert.equal(adminLogin.status, 200);
  const adminHeaders = { Authorization: `Bearer ${adminLogin.body.token}` };

  // 5. Matches & balls?since=0
  const matches = await jsonReq('/api/matches');
  assert.equal(matches.status, 200);
  assert.ok(Array.isArray(matches.body.matches));
  assert.ok(matches.body.matches.some((m) => m.id === 'demo'));

  const ballsRes = await jsonReq('/api/matches/demo/balls?since=0');
  assert.equal(ballsRes.status, 200);
  assert.ok(Array.isArray(ballsRes.body.balls));

  // 6. Leaderboard
  const lb = await jsonReq('/api/matches/demo/leaderboard');
  assert.equal(lb.status, 200);
  assert.ok(Array.isArray(lb.body.leaderboard));

  // 7. Ask the match
  const askOk = await jsonReq('/api/matches/demo/ask', {
    method: 'POST',
    body: JSON.stringify({ question: 'Who is the top scorer?' }),
  });
  assert.equal(askOk.status, 200);
  assert.equal(typeof askOk.body.answer, 'string');

  // 8. Chat moderation (422) & rate limit (6th message in 10s -> 429)
  const abuse = await jsonReq('/api/matches/demo/chat', {
    method: 'POST',
    headers: fanHeaders,
    body: JSON.stringify({ text: 'you idiot total trash' }),
  });
  assert.equal(abuse.status, 422);

  const statuses = [];
  for (let i = 1; i <= 6; i++) {
    const r = await jsonReq('/api/matches/demo/chat', {
      method: 'POST',
      headers: fanHeaders,
      body: JSON.stringify({ text: `Go Knights ${i}!` }),
    });
    statuses.push(r.status);
  }
  assert.equal(statuses.slice(0, 5).every((s) => s === 201), true);
  assert.equal(statuses[5], 429);

  // 9. Admin tick works
  const tick = await jsonReq('/api/matches/demo/simulate', {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ action: 'tick' }),
  });
  assert.equal(tick.status, 200);
  assert.ok(tick.body.ball?.seq >= 1);
});

test('Realtime: 50 WebSocket clients receive ball within 1s and reconnect replays cleanly', async () => {
  const adminLogin = await jsonReq('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
  });
  const adminHeaders = { Authorization: `Bearer ${adminLogin.body.token}` };

  // Open 50 clients
  const sockets = [];
  const receivedBallSeqs = Array.from({ length: 50 }, () => []);
  const receivedTimes = new Array(50).fill(null);

  await Promise.all(
    Array.from({ length: 50 }).map(
      (_, idx) =>
        new Promise((resolve, reject) => {
          const ws = new WebSocket(`${WS_BASE}/ws?matchId=demo`);
          sockets.push(ws);
          ws.on('open', resolve);
          ws.on('error', reject);
          ws.on('message', (raw) => {
            try {
              const msg = JSON.parse(String(raw));
              if (msg.type === 'ball') {
                receivedBallSeqs[idx].push(msg.seq);
                if (receivedTimes[idx] === null) receivedTimes[idx] = Date.now();
              }
            } catch {
              // ignore
            }
          });
        })
    )
  );

  // Trigger a delivery and measure fan-out latency
  const sentAt = Date.now();
  const tick = await jsonReq('/api/matches/demo/simulate', {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ action: 'tick' }),
  });
  const targetSeq = tick.body.ball.seq;

  await new Promise((r) => setTimeout(r, 950));
  for (const ws of sockets) ws.close();

  const missedClients = receivedBallSeqs.filter((arr) => !arr.includes(targetSeq)).length;
  assert.equal(missedClients, 0, `${missedClients}/50 clients missed ball seq ${targetSeq} within 1s`);

  // Verify latency of first receipt on all 50 clients
  const maxLatency = Math.max(...receivedTimes.map((t) => (t ? t - sentAt : 9999)));
  assert.ok(maxLatency < 1000, `Expected fan-out < 1000ms, got ${maxLatency}ms`);

  // Reconnect replay test: request since = targetSeq - 1
  const replaySince = Math.max(0, targetSeq - 1);
  const replayedSeqs = [];
  await new Promise((resolve, reject) => {
    const ws = new WebSocket(`${WS_BASE}/ws?matchId=demo&since=${replaySince}`);
    const timer = setTimeout(() => {
      ws.close();
      resolve();
    }, 600);
    ws.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    ws.on('message', (raw) => {
      const msg = JSON.parse(String(raw));
      if (msg.type === 'ball') replayedSeqs.push(msg.seq);
    });
  });

  assert.ok(replayedSeqs.includes(targetSeq), 'Reconnect replay did not include missed ball');
  // Strictly ascending with no duplicates
  for (let i = 1; i < replayedSeqs.length; i++) {
    assert.ok(replayedSeqs[i] > replayedSeqs[i - 1], 'Replay sequence had duplicates or out-of-order balls');
  }
});
