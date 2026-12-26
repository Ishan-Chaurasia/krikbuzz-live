/**
 * Deterministic looping ball simulator for match id="demo".
 * - Saves every delivery to persistent storage with strictly increasing seq BEFORE broadcasting.
 * - Fires commentary asynchronously so live ball fan-out is never delayed.
 * - Scores predictions when an over completes and generates an AI innings summary when an innings ends.
 * - Sends Web Push wicket alerts (Bonus) when VAPID keys are configured.
 */

const { buildDemoScript, TEAM_A, TEAM_B } = require('./demoScript');
const { computeScorecard, scorePrediction, getBucketForRuns } = require('./cricket');
const { generateCommentary, generateInningsSummary } = require('./ai');
const { sendWicketPush } = require('./push');

const DEMO_MATCH_ID = 'demo';

class MatchSimulator {
  constructor(store, wsHub) {
    this.store = store;
    this.wsHub = wsHub;
    this.oversPerInnings = Math.max(2, Number(process.env.DEMO_OVERS_PER_INNINGS || 4));
    this.intervalMs = Math.min(2900, Math.max(500, Number(process.env.DEMO_BALL_INTERVAL_MS || 2500)));
    this.script = buildDemoScript(this.oversPerInnings);
    this.cursor = 0;
    this.timer = null;
    this.paused = false;
    this.processing = false;
  }

  async init() {
    const match = await this.store.ensureMatch({
      id: DEMO_MATCH_ID,
      title: 'Indigo Knights vs Amber Mavericks (Demo)',
      isDemo: true,
      status: 'live',
      cycle: 1,
      oversPerInnings: this.oversPerInnings,
      teamA: { name: TEAM_A.name, short: TEAM_A.short },
      teamB: { name: TEAM_B.name, short: TEAM_B.short },
    });

    // Resume cursor based on existing balls in current cycle
    const existing = await this.store.getCycleBalls(DEMO_MATCH_ID, match.cycle || 1);
    this.cursor = existing.length % this.script.length;

    if (process.env.AUTO_START_SIMULATOR !== 'false') {
      this.start();
    }
  }

  start() {
    if (this.timer) return;
    this.paused = false;
    this.timer = setInterval(() => {
      if (!this.paused) {
        this.tick().catch((err) => console.error('[simulator] tick error:', err.message));
      }
    }, this.intervalMs);
    console.log(`[simulator] Started demo match every ${this.intervalMs}ms (${this.script.length} balls/cycle)`);
  }

  pause() {
    this.paused = true;
    this.store.updateMatch(DEMO_MATCH_ID, { status: 'paused' }).catch(() => {});
  }

  resume() {
    this.paused = false;
    this.store.updateMatch(DEMO_MATCH_ID, { status: 'live' }).catch(() => {});
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tick(overrideDelivery = null) {
    if (this.processing) return null;
    this.processing = true;

    try {
      let match = await this.store.getMatch(DEMO_MATCH_ID);
      if (!match) return null;

      // If we reached the end of the match script and not using a manual override, start a new cycle
      if (!overrideDelivery && this.cursor >= this.script.length) {
        this.cursor = 0;
        const nextCycle = (match.cycle || 1) + 1;
        match = await this.store.updateMatch(DEMO_MATCH_ID, { cycle: nextCycle, summaries: [] });
        this.wsHub.broadcast(DEMO_MATCH_ID, {
          type: 'new_cycle',
          matchId: DEMO_MATCH_ID,
          cycle: nextCycle,
        });
      }

      const template = overrideDelivery || this.script[this.cursor];
      if (!overrideDelivery) {
        this.cursor += 1;
      }

      // 1. Allocate strictly increasing seq & SAVE BEFORE BROADCAST
      const seq = await this.store.nextSeq(DEMO_MATCH_ID);
      const ballRecord = {
        matchId: DEMO_MATCH_ID,
        seq,
        cycle: match.cycle || 1,
        innings: template.innings,
        over: template.over,
        ball: template.ball,
        legalBall: template.legalBall !== undefined ? template.legalBall : true,
        runs: Number(template.runs || 0),
        extras: template.extras || { type: null, runs: 0 },
        wicket: template.wicket || { out: false, kind: null, playerOut: null },
        batter: template.batter || 'Arjun Rao',
        bowler: template.bowler || 'Harshvardhan Sen',
        shot: template.shot || 'manual delivery',
        scriptKey: template.scriptKey || null,
        commentary: null,
        commentarySource: null,
        timestamp: new Date().toISOString(),
      };

      const savedBall = await this.store.saveBall(ballRecord);

      // 2. Broadcast ball immediately (never wait for AI commentary)
      this.wsHub.broadcast(DEMO_MATCH_ID, { type: 'ball', ...savedBall });

      // 3. Recompute scorecard & broadcast update
      const cycleBalls = await this.store.getCycleBalls(DEMO_MATCH_ID, match.cycle || 1);
      const scorecard = computeScorecard(match, cycleBalls);
      this.wsHub.broadcast(DEMO_MATCH_ID, { type: 'scorecard', scorecard });

      // 4. Fire async commentary worker (separate WS message, never delays ball)
      this._emitCommentaryAsync(savedBall).catch(() => {});

      // 5. Wicket alert (WS + Web Push bonus)
      if (savedBall.wicket?.out) {
        this.wsHub.broadcast(DEMO_MATCH_ID, {
          type: 'wicket',
          matchId: DEMO_MATCH_ID,
          seq: savedBall.seq,
          batter: savedBall.wicket.playerOut || savedBall.batter,
          bowler: savedBall.bowler,
          kind: savedBall.wicket.kind,
          score: `${scorecard.runs}/${scorecard.wickets}`,
        });
        sendWicketPush(this.store, DEMO_MATCH_ID, {
          title: 'WICKET! Krikbuzz Live',
          body: `${savedBall.wicket.playerOut || savedBall.batter} (${savedBall.wicket.kind}) off ${savedBall.bowler} — ${scorecard.runs}/${scorecard.wickets}`,
          url: `/matches/${DEMO_MATCH_ID}`,
        }).catch(() => {});
      }

      // 6. If this legal ball completes an over, score predictions for that over
      const overBalls = cycleBalls.filter(
        (b) => b.innings === savedBall.innings && b.over === savedBall.over
      );
      const legalCountInOver = overBalls.filter((b) => b.legalBall).length;
      if (savedBall.legalBall && legalCountInOver === 6) {
        await this._scoreCompletedOver(DEMO_MATCH_ID, match.cycle || 1, savedBall.innings, savedBall.over, overBalls);
      }

      // 7. If innings just completed, emit AI innings summary (G2)
      const inningsStats = savedBall.innings === 1 ? scorecard.innings1 : scorecard.innings2;
      if (savedBall.legalBall && inningsStats.legalBalls === this.oversPerInnings * 6) {
        const teamName = savedBall.innings === 1 ? match.teamA.name : match.teamB.name;
        this._emitInningsSummaryAsync(match, inningsStats, teamName).catch(() => {});
      }

      return savedBall;
    } finally {
      this.processing = false;
    }
  }

  async _scoreCompletedOver(matchId, cycle, innings, over, overBalls) {
    const actualRuns = overBalls.reduce(
      (sum, b) => sum + Number(b.runs || 0) + Number(b.extras?.runs || 0),
      0
    );
    const actualBucket = getBucketForRuns(actualRuns);
    const pending = await this.store.getUnscoredPredictionsForOver(matchId, cycle, innings, over);
    if (pending.length === 0) return;

    for (const pred of pending) {
      const pts = scorePrediction(pred.bucket, actualRuns);
      await this.store.markPredictionScored(pred.id, actualRuns, pts);
    }

    const leaderboard = await this.store.getLeaderboard(matchId);
    this.wsHub.broadcast(matchId, {
      type: 'prediction_scored',
      matchId,
      innings,
      over,
      actualRuns,
      actualBucket,
      scoredCount: pending.length,
      leaderboard,
    });
  }

  async _emitCommentaryAsync(ball) {
    const { text, source } = await generateCommentary(ball);
    await this.store.updateBallCommentary(ball.matchId, ball.seq, text, source);
    this.wsHub.broadcast(ball.matchId, {
      type: 'commentary',
      matchId: ball.matchId,
      seq: ball.seq,
      commentary: text,
      source,
    });
  }

  async _emitInningsSummaryAsync(match, inningsStats, teamName) {
    const summary = await generateInningsSummary(inningsStats, teamName);
    const current = await this.store.getMatch(match.id);
    const summaries = [...(current?.summaries || []).filter((s) => s.innings !== inningsStats.innings), summary];
    await this.store.updateMatch(match.id, { summaries });
    this.wsHub.broadcast(match.id, {
      type: 'innings_summary',
      matchId: match.id,
      summary,
    });
  }

  getStatus() {
    return {
      running: Boolean(this.timer) && !this.paused,
      paused: this.paused,
      intervalMs: this.intervalMs,
      oversPerInnings: this.oversPerInnings,
      cursor: this.cursor,
      scriptLength: this.script.length,
    };
  }
}

module.exports = { MatchSimulator, DEMO_MATCH_ID };
