/**
 * Express REST API router matching the exact Round 2 required contract:
 *   GET  /api/health                              -> { status: "ok" }
 *   POST /api/auth/signup                         -> { token, user }
 *   POST /api/auth/login                          -> { token, user }
 *   GET  /api/auth/me                             -> { user }
 *   GET  /api/matches                             -> { matches: [...] }
 *   GET  /api/matches/:id                         -> { match, scorecard, summaries }
 *   GET  /api/matches/:id/balls?since=<seq>       -> { balls: [...] }
 *   GET  /api/matches/:id/leaderboard             -> { leaderboard: [...] }
 *   GET  /api/matches/:id/predictions             -> { predictions: [...] } (auth)
 *   POST /api/matches/:id/predictions             -> { prediction } (auth)
 *   GET  /api/matches/:id/chat                    -> { messages: [...] }
 *   POST /api/matches/:id/chat                    -> { message } (auth, 429 rate limit, 422 moderation)
 *   POST /api/matches/:id/ask                     -> { answer, intent } (auth optional? Wait: allow fan or public? Keep public/auth-friendly!)
 *   POST /api/matches/:id/simulate                -> admin only (403 for fan)
 *   GET  /api/push/public-key                     -> { publicKey }
 *   POST /api/push/subscribe                      -> { ok: true }
 */

const express = require('express');
const { hashPassword, verifyPassword, signToken, createAuthMiddleware } = require('./auth');
const { computeScorecard, VALID_BUCKETS, getStartedOvers } = require('./cricket');
const { answerMatchQuestion, moderateChatMessage } = require('./ai');
const { getPublicVapidKey } = require('./push');

function createRateLimiter({ max = 5, windowMs = 10000 }) {
  const buckets = new Map(); // userId -> Array<timestampMs>
  return function checkLimit(key, consume = true) {
    const now = Date.now();
    const list = (buckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (list.length >= max) {
      const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - list[0])) / 1000));
      return { allowed: false, retryAfterSec };
    }
    if (consume) {
      list.push(now);
      buckets.set(key, list);
    }
    return { allowed: true, retryAfterSec: 0 };
  };
}

function createApiRouter({ store, wsHub, simulator }) {
  const router = express.Router();
  const { requireAuth, requireAdmin } = createAuthMiddleware(store);
  const checkChatLimit = createRateLimiter({ max: 5, windowMs: 10000 });

  // ---- Health ----
  router.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      store: store.mode,
      connections: wsHub.getConnectionCount(),
      simulator: simulator.getStatus(),
      uptimeSeconds: Math.floor(process.uptime()),
    });
  });

  // ---- Auth ----
  router.post('/auth/signup', async (req, res) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');
      const name = String(req.body?.name || '').trim();

      if (!email || !email.includes('@')) {
        return res.status(400).json({ error: 'Please provide a valid email address.' });
      }
      if (password.length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters.' });
      }
      if (!name || name.length < 2) {
        return res.status(400).json({ error: 'Please provide your name (at least 2 characters).' });
      }

      const existing = await store.findUserByEmail(email);
      if (existing) {
        return res.status(409).json({ error: 'An account with this email already exists.' });
      }

      const passwordHash = await hashPassword(password);
      const user = await store.createUser({ email, passwordHash, name, role: 'fan' });
      const token = signToken(user);
      return res.status(201).json({ token, user });
    } catch (err) {
      if (err.code === 11000) {
        return res.status(409).json({ error: 'An account with this email already exists.' });
      }
      console.error('[api] signup error:', err);
      return res.status(500).json({ error: 'Unable to create account right now.' });
    }
  });

  router.post('/auth/login', async (req, res) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');
      if (!email || !password) {
        return res.status(400).json({ error: 'Email and password are required.' });
      }

      const userRecord = await store.findUserByEmail(email);
      if (!userRecord) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      const ok = await verifyPassword(password, userRecord.passwordHash);
      if (!ok) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      const user = {
        id: userRecord.id,
        email: userRecord.email,
        name: userRecord.name,
        role: userRecord.role,
      };
      const token = signToken(user);
      return res.json({ token, user });
    } catch (err) {
      console.error('[api] login error:', err);
      return res.status(500).json({ error: 'Unable to sign in right now.' });
    }
  });

  router.get('/auth/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  // ---- Matches ----
  router.get('/matches', async (_req, res) => {
    try {
      const matches = await store.listMatches();
      const enriched = await Promise.all(
        matches.map(async (m) => {
          const cycleBalls = await store.getCycleBalls(m.id, m.cycle || 1);
          const scorecard = computeScorecard(m, cycleBalls);
          return {
            ...m,
            scorecard: {
              runs: scorecard.runs,
              wickets: scorecard.wickets,
              overs: scorecard.overs,
              runRate: scorecard.runRate,
              battingTeam: scorecard.battingTeam,
              bowlingTeam: scorecard.bowlingTeam,
              currentInnings: scorecard.currentInnings,
              target: scorecard.target,
              nextPredictable: scorecard.nextPredictable,
            },
          };
        })
      );
      res.json({ matches: enriched });
    } catch (err) {
      console.error('[api] listMatches error:', err);
      res.status(500).json({ error: 'Failed to load matches.' });
    }
  });

  router.get('/matches/:id', async (req, res) => {
    try {
      const match = await store.getMatch(req.params.id);
      if (!match) return res.status(404).json({ error: 'Match not found.' });
      const cycleBalls = await store.getCycleBalls(match.id, match.cycle || 1);
      const scorecard = computeScorecard(match, cycleBalls);
      res.json({ match, scorecard, summaries: match.summaries || [] });
    } catch (err) {
      console.error('[api] getMatch error:', err);
      res.status(500).json({ error: 'Failed to load match details.' });
    }
  });

  router.get('/matches/:id/balls', async (req, res) => {
    try {
      const match = await store.getMatch(req.params.id);
      if (!match) return res.status(404).json({ error: 'Match not found.' });
      const since = req.query.since !== undefined ? Number(req.query.since) : 0;
      const safeSince = Number.isFinite(since) && since >= 0 ? since : 0;
      const balls = await store.getBallsSince(match.id, safeSince);
      res.json({ balls });
    } catch (err) {
      console.error('[api] getBalls error:', err);
      res.status(500).json({ error: 'Failed to load ball feed.' });
    }
  });

  // ---- Leaderboard ----
  router.get('/matches/:id/leaderboard', async (req, res) => {
    try {
      const match = await store.getMatch(req.params.id);
      if (!match) return res.status(404).json({ error: 'Match not found.' });
      const leaderboard = await store.getLeaderboard(match.id);
      res.json({ leaderboard });
    } catch (err) {
      console.error('[api] leaderboard error:', err);
      res.status(500).json({ error: 'Failed to load leaderboard.' });
    }
  });

  // ---- Predictions ----
  router.get('/matches/:id/predictions', requireAuth, async (req, res) => {
    try {
      const match = await store.getMatch(req.params.id);
      if (!match) return res.status(404).json({ error: 'Match not found.' });
      const predictions = await store.getUserPredictions(match.id, req.user.id);
      res.json({ predictions, cycle: match.cycle || 1 });
    } catch (err) {
      console.error('[api] getPredictions error:', err);
      res.status(500).json({ error: 'Failed to load predictions.' });
    }
  });

  router.post('/matches/:id/predictions', requireAuth, async (req, res) => {
    try {
      const match = await store.getMatch(req.params.id);
      if (!match) return res.status(404).json({ error: 'Match not found.' });

      const innings = Number(req.body?.innings);
      const over = Number(req.body?.over);
      const bucket = String(req.body?.bucket || '').trim();

      if (!Number.isInteger(innings) || (innings !== 1 && innings !== 2)) {
        return res.status(400).json({ error: 'innings must be 1 or 2.' });
      }
      if (!Number.isInteger(over) || over < 1 || over > (match.oversPerInnings || 20)) {
        return res.status(400).json({ error: `over must be an integer between 1 and ${match.oversPerInnings || 20}.` });
      }
      if (!VALID_BUCKETS.includes(bucket)) {
        return res.status(400).json({ error: `bucket must be one of: ${VALID_BUCKETS.join(', ')}.` });
      }

      const cycle = match.cycle || 1;
      const cycleBalls = await store.getCycleBalls(match.id, cycle);

      // Lock rule: reject if that over (or a later innings) has already started
      const hasStartedInnings2 = cycleBalls.some((b) => b.innings === 2);
      if (innings === 1 && hasStartedInnings2) {
        return res.status(400).json({ error: 'Innings 1 has already finished; predictions are locked.' });
      }
      const startedOvers = getStartedOvers(cycleBalls, innings);
      if (startedOvers.has(over)) {
        return res.status(400).json({ error: `Over ${over} has already started; predictions are locked.` });
      }

      const prediction = await store.createPrediction({
        userId: req.user.id,
        userName: req.user.name,
        matchId: match.id,
        cycle,
        innings,
        over,
        bucket,
      });

      return res.status(201).json({ prediction });
    } catch (err) {
      if (err.code === 11000) {
        return res.status(409).json({ error: 'You already submitted a prediction for this over.' });
      }
      console.error('[api] createPrediction error:', err);
      return res.status(500).json({ error: 'Failed to save prediction.' });
    }
  });

  // ---- Chat ----
  router.get('/matches/:id/chat', async (req, res) => {
    try {
      const match = await store.getMatch(req.params.id);
      if (!match) return res.status(404).json({ error: 'Match not found.' });
      const messages = await store.getRecentChats(match.id, 50);
      res.json({ messages });
    } catch (err) {
      console.error('[api] getChat error:', err);
      res.status(500).json({ error: 'Failed to load chat messages.' });
    }
  });

  router.post('/matches/:id/chat', requireAuth, async (req, res) => {
    try {
      const match = await store.getMatch(req.params.id);
      if (!match) return res.status(404).json({ error: 'Match not found.' });

      const text = String(req.body?.text || '').trim();
      if (!text) {
        return res.status(400).json({ error: 'Message text cannot be empty.' });
      }
      if (text.length > 400) {
        return res.status(400).json({ error: 'Message must be 400 characters or fewer.' });
      }

      // 1. Check rate limit without consuming slot yet (5 accepted msgs / 10s -> 429)
      const limit = checkChatLimit(req.user.id, false);
      if (!limit.allowed) {
        res.set('Retry-After', String(limit.retryAfterSec));
        return res.status(429).json({
          error: `Rate limit exceeded (max 5 messages per 10 seconds). Try again in ${limit.retryAfterSec}s.`,
        });
      }

      // 2. Moderation: blocklist + optional AI -> HTTP 422 (does not consume a valid chat slot)
      const mod = await moderateChatMessage(text);
      if (!mod.allowed) {
        return res.status(422).json({ error: mod.reason || 'Message blocked by moderation.' });
      }

      // 3. Consume rate-limit slot now that message passed moderation
      checkChatLimit(req.user.id, true);

      const message = await store.saveChatMessage({
        matchId: match.id,
        userId: req.user.id,
        userName: req.user.name,
        text,
        createdAt: new Date().toISOString(),
      });

      wsHub.broadcast(match.id, { type: 'chat', message });
      return res.status(201).json({ message });
    } catch (err) {
      console.error('[api] postChat error:', err);
      return res.status(500).json({ error: 'Failed to send chat message.' });
    }
  });

  // ---- Ask the match ----
  router.post('/matches/:id/ask', async (req, res) => {
    try {
      const match = await store.getMatch(req.params.id);
      if (!match) return res.status(404).json({ error: 'Match not found.' });
      const question = String(req.body?.question || '').trim();
      if (!question) {
        return res.status(400).json({ error: 'Please provide a question.' });
      }
      const cycleBalls = await store.getCycleBalls(match.id, match.cycle || 1);
      const scorecard = computeScorecard(match, cycleBalls);
      const result = await answerMatchQuestion(question, scorecard, cycleBalls);
      return res.json({ answer: result.answer, intent: result.intent });
    } catch (err) {
      console.error('[api] ask error:', err);
      return res.status(500).json({ error: 'Unable to answer question right now.' });
    }
  });

  // ---- Admin simulator control ----
  router.post('/matches/:id/simulate', requireAuth, requireAdmin, async (req, res) => {
    try {
      const match = await store.getMatch(req.params.id);
      if (!match) return res.status(404).json({ error: 'Match not found.' });

      const action = String(req.body?.action || 'tick').toLowerCase();
      if (action === 'pause') {
        simulator.pause();
        return res.json({ ok: true, status: simulator.getStatus() });
      }
      if (action === 'resume' || action === 'start') {
        simulator.resume();
        simulator.start();
        return res.json({ ok: true, status: simulator.getStatus() });
      }

      const ball = await simulator.tick();
      return res.json({ ok: true, ball, status: simulator.getStatus() });
    } catch (err) {
      console.error('[api] simulate error:', err);
      return res.status(500).json({ error: 'Failed to run simulator action.' });
    }
  });

  // ---- Web Push (Bonus) ----
  router.get('/push/public-key', (_req, res) => {
    res.json({ publicKey: getPublicVapidKey() });
  });

  router.post('/push/subscribe', async (req, res) => {
    try {
      const matchId = String(req.body?.matchId || 'demo');
      const subscription = req.body?.subscription;
      if (!subscription?.endpoint) {
        return res.status(400).json({ error: 'Invalid push subscription.' });
      }
      await store.savePushSubscription(matchId, subscription);
      res.status(201).json({ ok: true });
    } catch (err) {
      console.error('[api] push subscribe error:', err);
      res.status(500).json({ error: 'Failed to save push subscription.' });
    }
  });

  return router;
}

module.exports = { createApiRouter };
