/**
 * WebSocket hub at /ws?matchId=<id>&since=<seq>
 *
 * Guarantees:
 * - Reconnecting client sends ?since=<lastSeq>.
 * - Socket enters REPLAYING mode with a pendingBuffer while DB replay runs.
 * - Missed balls (seq > since) are streamed strictly in ascending seq order.
 * - Any live balls arriving mid-replay are buffered, deduplicated against lastSentSeq,
 *   and flushed in order before switching the socket to LIVE mode.
 * - Optional Redis pub/sub (REDIS_URL) fans out events across multiple instances (G1).
 */

const { WebSocketServer, WebSocket } = require('ws');

class WsHub {
  constructor(store) {
    this.store = store;
    this.wss = null;
    this.clientsByMatch = new Map(); // matchId -> Set<clientState>
    this.redisPub = null;
    this.redisSub = null;
    this.redisChannelPrefix = 'krikbuzz:match:';
    this.heartbeatInterval = null;
  }

  async initRedis() {
    const redisUrl = process.env.REDIS_URL;
    if (!redisUrl || !redisUrl.trim()) return;
    try {
      const { createClient } = require('redis');
      this.redisPub = createClient({ url: redisUrl });
      this.redisSub = this.redisPub.duplicate();
      this.redisPub.on('error', (err) => console.warn('[redis-pub]', err.message));
      this.redisSub.on('error', (err) => console.warn('[redis-sub]', err.message));
      await Promise.all([this.redisPub.connect(), this.redisSub.connect()]);
      await this.redisSub.pSubscribe(`${this.redisChannelPrefix}*`, (raw, channel) => {
        const matchId = channel.slice(this.redisChannelPrefix.length);
        try {
          const payload = JSON.parse(raw);
          this._deliverLocal(matchId, payload);
        } catch {
          // ignore malformed payload
        }
      });
      console.log('[ws] Redis pub/sub enabled for multi-instance fan-out');
    } catch (err) {
      console.warn(`[ws] Redis unavailable (${err.message}). Running single-instance fan-out.`);
      this.redisPub = null;
      this.redisSub = null;
    }
  }

  attach(httpServer) {
    this.wss = new WebSocketServer({ noServer: true });

    httpServer.on('upgrade', (req, socket, head) => {
      const parsed = new URL(req.url || '', 'http://localhost');
      if (parsed.pathname !== '/ws') {
        return; // Let Next.js HMR or other upgrade handlers take it
      }
      const query = Object.fromEntries(parsed.searchParams.entries());
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.wss.emit('connection', ws, req, query);
      });
    });

    this.wss.on('connection', async (ws, _req, query = {}) => {
      const matchId = String(query.matchId || 'demo');
      const rawSince = query.since;
      const hasSince = rawSince !== undefined && rawSince !== null && rawSince !== '';
      const parsedSince = hasSince ? Number(rawSince) : null;
      const sinceSeq = Number.isFinite(parsedSince) && parsedSince >= 0 ? parsedSince : null;

      const state = {
        ws,
        matchId,
        mode: 'REPLAYING',
        lastSentSeq: sinceSeq !== null ? sinceSeq : 0,
        pendingBuffer: [],
        isAlive: true,
      };

      if (!this.clientsByMatch.has(matchId)) {
        this.clientsByMatch.set(matchId, new Set());
      }
      this.clientsByMatch.get(matchId).add(state);

      ws.on('pong', () => {
        state.isAlive = true;
      });

      ws.on('close', () => {
        this._removeClient(state);
      });

      ws.on('error', () => {
        this._removeClient(state);
      });

      // Handle client-sent sync ping or reconnect message if needed
      ws.on('message', (data) => {
        try {
          const msg = JSON.parse(String(data));
          if (msg.type === 'ping') {
            this._sendSafe(ws, { type: 'pong', ts: Date.now() });
          }
        } catch {
          // ignore non-JSON frames
        }
      });

      // Replay missed balls when ?since=<seq> is provided
      try {
        if (sinceSeq !== null) {
          const missed = await this.store.getBallsSince(matchId, sinceSeq);
          for (const ball of missed) {
            if (ws.readyState !== WebSocket.OPEN) break;
            if (ball.seq > state.lastSentSeq) {
              this._sendSafe(ws, { type: 'ball', ...ball, replayed: true });
              state.lastSentSeq = ball.seq;
            }
          }
        } else {
          // Fresh connection without since: send current seq watermark via meta frame
          const match = await this.store.getMatch(matchId);
          this._sendSafe(ws, {
            type: 'connected',
            matchId,
            lastSeq: match?.lastSeq || 0,
          });
        }

        // Flush any live events buffered during replay, preserving order & deduping balls
        const buffered = state.pendingBuffer.splice(0, state.pendingBuffer.length);
        for (const evt of buffered) {
          if (ws.readyState !== WebSocket.OPEN) break;
          if (evt.type === 'ball') {
            if (evt.seq > state.lastSentSeq) {
              this._sendSafe(ws, evt);
              state.lastSentSeq = evt.seq;
            }
          } else {
            this._sendSafe(ws, evt);
          }
        }
      } catch (err) {
        console.error('[ws] Replay error:', err.message);
      } finally {
        state.mode = 'LIVE';
      }
    });

    this.heartbeatInterval = setInterval(() => {
      for (const clients of this.clientsByMatch.values()) {
        for (const state of clients) {
          if (!state.isAlive) {
            state.ws.terminate();
            this._removeClient(state);
            continue;
          }
          state.isAlive = false;
          if (state.ws.readyState === WebSocket.OPEN) {
            state.ws.ping();
          }
        }
      }
    }, 25000);
  }

  _removeClient(state) {
    const set = this.clientsByMatch.get(state.matchId);
    if (set) {
      set.delete(state);
      if (set.size === 0) {
        this.clientsByMatch.delete(state.matchId);
      }
    }
  }

  _sendSafe(ws, payload) {
    if (ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // ignore closed socket race
    }
  }

  _deliverLocal(matchId, payload) {
    const clients = this.clientsByMatch.get(matchId);
    if (!clients || clients.size === 0) return;

    const raw = JSON.stringify(payload);
    for (const state of clients) {
      if (state.ws.readyState !== WebSocket.OPEN) continue;

      if (state.mode === 'REPLAYING') {
        state.pendingBuffer.push(payload);
        continue;
      }

      if (payload.type === 'ball') {
        if (payload.seq <= state.lastSentSeq) continue;
        state.lastSentSeq = payload.seq;
      }

      try {
        state.ws.send(raw);
      } catch {
        // ignore closed socket race
      }
    }
  }

  broadcast(matchId, payload) {
    if (this.redisPub) {
      this.redisPub
        .publish(`${this.redisChannelPrefix}${matchId}`, JSON.stringify(payload))
        .catch(() => this._deliverLocal(matchId, payload));
      return;
    }
    this._deliverLocal(matchId, payload);
  }

  getConnectionCount(matchId) {
    if (matchId) return this.clientsByMatch.get(matchId)?.size || 0;
    let total = 0;
    for (const set of this.clientsByMatch.values()) total += set.size;
    return total;
  }

  async close() {
    if (this.heartbeatInterval) clearInterval(this.heartbeatInterval);
    if (this.wss) {
      await new Promise((resolve) => this.wss.close(resolve));
    }
    if (this.redisSub) await this.redisSub.quit().catch(() => {});
    if (this.redisPub) await this.redisPub.quit().catch(() => {});
  }
}

module.exports = { WsHub };
