/**
 * Unified persistence layer:
 * - Uses MongoDB (Mongoose) when MONGODB_URI is provided (with unique indexes).
 * - Falls back cleanly to an in-memory store for local dev / zero-config demos.
 */

const mongoose = require('mongoose');
const crypto = require('crypto');

const userSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    name: { type: String, required: true, trim: true },
    role: { type: String, enum: ['fan', 'admin'], default: 'fan' },
  },
  { timestamps: true }
);

const matchSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  title: { type: String, required: true },
  isDemo: { type: Boolean, default: true },
  status: { type: String, enum: ['live', 'paused', 'completed'], default: 'live' },
  cycle: { type: Number, default: 1 },
  oversPerInnings: { type: Number, default: 4 },
  teamA: { name: String, short: String },
  teamB: { name: String, short: String },
  lastSeq: { type: Number, default: 0 },
  summaries: { type: [mongoose.Schema.Types.Mixed], default: [] },
});

const ballSchema = new mongoose.Schema({
  matchId: { type: String, required: true, index: true },
  seq: { type: Number, required: true },
  cycle: { type: Number, required: true, index: true },
  innings: { type: Number, required: true },
  over: { type: Number, required: true },
  ball: { type: Number, required: true },
  legalBall: { type: Boolean, required: true },
  runs: { type: Number, default: 0 },
  extras: {
    type: { type: String, default: null },
    runs: { type: Number, default: 0 },
  },
  wicket: {
    out: { type: Boolean, default: false },
    kind: { type: String, default: null },
    playerOut: { type: String, default: null },
  },
  batter: { type: String, default: '' },
  bowler: { type: String, default: '' },
  shot: { type: String, default: '' },
  scriptKey: { type: String, default: null },
  commentary: { type: String, default: null },
  commentarySource: { type: String, default: null },
  timestamp: { type: String, required: true },
});
ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });

const predictionSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true },
    userName: { type: String, required: true },
    matchId: { type: String, required: true },
    cycle: { type: Number, required: true },
    innings: { type: Number, required: true },
    over: { type: Number, required: true },
    bucket: { type: String, enum: ['0-5', '6-10', '11+'], required: true },
    scored: { type: Boolean, default: false },
    actualRuns: { type: Number, default: null },
    points: { type: Number, default: 0 },
  },
  { timestamps: true }
);
predictionSchema.index(
  { userId: 1, matchId: 1, cycle: 1, innings: 1, over: 1 },
  { unique: true }
);

const chatSchema = new mongoose.Schema({
  matchId: { type: String, required: true, index: true },
  userId: { type: String, required: true },
  userName: { type: String, required: true },
  text: { type: String, required: true },
  createdAt: { type: String, required: true },
});

const pushSubSchema = new mongoose.Schema({
  matchId: { type: String, required: true, index: true },
  endpoint: { type: String, required: true, unique: true },
  subscription: { type: mongoose.Schema.Types.Mixed, required: true },
  createdAt: { type: String, required: true },
});

let UserModel;
let MatchModel;
let BallModel;
let PredictionModel;
let ChatModel;
let PushSubModel;

class DataStore {
  constructor() {
    this.mode = 'memory';
    this.users = new Map(); // email -> user
    this.usersById = new Map(); // id -> user
    this.matches = new Map(); // id -> match
    this.balls = []; // sorted by seq
    this.predictions = []; // array of predictions
    this.chats = []; // array of chat messages
    this.pushSubs = new Map(); // endpoint -> sub record
  }

  async init() {
    const uri = process.env.MONGODB_URI;
    if (uri && uri.trim()) {
      try {
        await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
        UserModel = mongoose.models.User || mongoose.model('User', userSchema);
        MatchModel = mongoose.models.Match || mongoose.model('Match', matchSchema);
        BallModel = mongoose.models.Ball || mongoose.model('Ball', ballSchema);
        PredictionModel = mongoose.models.Prediction || mongoose.model('Prediction', predictionSchema);
        ChatModel = mongoose.models.Chat || mongoose.model('Chat', chatSchema);
        PushSubModel = mongoose.models.PushSub || mongoose.model('PushSub', pushSubSchema);
        await Promise.all([
          UserModel.syncIndexes(),
          MatchModel.syncIndexes(),
          BallModel.syncIndexes(),
          PredictionModel.syncIndexes(),
        ]);
        this.mode = 'mongodb';
        console.log('[store] Connected to MongoDB');
        return;
      } catch (err) {
        console.warn(`[store] MongoDB connection failed (${err.message}). Falling back to in-memory store.`);
      }
    }
    this.mode = 'memory';
    console.log('[store] Running in memory mode (set MONGODB_URI for persistent MongoDB storage)');
  }

  // ---- Users ----
  async findUserByEmail(email) {
    const key = String(email || '').toLowerCase().trim();
    if (this.mode === 'mongodb') {
      const doc = await UserModel.findOne({ email: key }).lean();
      return doc ? { id: String(doc._id), email: doc.email, passwordHash: doc.passwordHash, name: doc.name, role: doc.role } : null;
    }
    return this.users.get(key) || null;
  }

  async findUserById(id) {
    if (this.mode === 'mongodb') {
      if (!mongoose.Types.ObjectId.isValid(id)) return null;
      const doc = await UserModel.findById(id).lean();
      return doc ? { id: String(doc._id), email: doc.email, name: doc.name, role: doc.role } : null;
    }
    const u = this.usersById.get(id);
    return u ? { id: u.id, email: u.email, name: u.name, role: u.role } : null;
  }

  async createUser({ email, passwordHash, name, role = 'fan' }) {
    const key = String(email || '').toLowerCase().trim();
    if (this.mode === 'mongodb') {
      const doc = await UserModel.create({ email: key, passwordHash, name: name.trim(), role });
      return { id: String(doc._id), email: doc.email, name: doc.name, role: doc.role };
    }
    if (this.users.has(key)) {
      const err = new Error('Email already registered');
      err.code = 11000;
      throw err;
    }
    const user = { id: crypto.randomUUID(), email: key, passwordHash, name: name.trim(), role };
    this.users.set(key, user);
    this.usersById.set(user.id, user);
    return { id: user.id, email: user.email, name: user.name, role: user.role };
  }

  // ---- Matches ----
  async ensureMatch(matchData) {
    if (this.mode === 'mongodb') {
      let doc = await MatchModel.findOne({ id: matchData.id }).lean();
      if (!doc) {
        doc = (await MatchModel.create(matchData)).toObject();
      }
      return {
        id: doc.id,
        title: doc.title,
        isDemo: doc.isDemo,
        status: doc.status,
        cycle: doc.cycle,
        oversPerInnings: doc.oversPerInnings,
        teamA: doc.teamA,
        teamB: doc.teamB,
        lastSeq: doc.lastSeq || 0,
        summaries: doc.summaries || [],
      };
    }
    if (!this.matches.has(matchData.id)) {
      this.matches.set(matchData.id, { ...matchData, lastSeq: 0, summaries: [] });
    }
    return this.matches.get(matchData.id);
  }

  async listMatches() {
    if (this.mode === 'mongodb') {
      return MatchModel.find({}, { _id: 0, __v: 0 }).lean();
    }
    return Array.from(this.matches.values());
  }

  async getMatch(id) {
    if (this.mode === 'mongodb') {
      return MatchModel.findOne({ id }, { _id: 0, __v: 0 }).lean();
    }
    return this.matches.get(id) || null;
  }

  async updateMatch(id, patch) {
    if (this.mode === 'mongodb') {
      return MatchModel.findOneAndUpdate({ id }, { $set: patch }, { new: true, projection: { _id: 0, __v: 0 } }).lean();
    }
    const existing = this.matches.get(id);
    if (!existing) return null;
    const updated = { ...existing, ...patch };
    this.matches.set(id, updated);
    return updated;
  }

  async nextSeq(matchId) {
    if (this.mode === 'mongodb') {
      const updated = await MatchModel.findOneAndUpdate(
        { id: matchId },
        { $inc: { lastSeq: 1 } },
        { new: true }
      ).lean();
      return updated.lastSeq;
    }
    const m = this.matches.get(matchId);
    m.lastSeq = (m.lastSeq || 0) + 1;
    return m.lastSeq;
  }

  // ---- Balls ----
  async saveBall(ball) {
    if (this.mode === 'mongodb') {
      const doc = await BallModel.create(ball);
      const plain = doc.toObject();
      delete plain._id;
      delete plain.__v;
      return plain;
    }
    const exists = this.balls.some((b) => b.matchId === ball.matchId && b.seq === ball.seq);
    if (exists) {
      const err = new Error('Duplicate ball seq');
      err.code = 11000;
      throw err;
    }
    const saved = { ...ball };
    this.balls.push(saved);
    // Keep memory bounded across very long runs while retaining recent thousands of balls
    if (this.balls.length > 5000) {
      this.balls.splice(0, this.balls.length - 5000);
    }
    return saved;
  }

  async updateBallCommentary(matchId, seq, commentary, source) {
    if (this.mode === 'mongodb') {
      await BallModel.updateOne(
        { matchId, seq },
        { $set: { commentary, commentarySource: source } }
      );
      return;
    }
    const b = this.balls.find((x) => x.matchId === matchId && x.seq === seq);
    if (b) {
      b.commentary = commentary;
      b.commentarySource = source;
    }
  }

  async getBallsSince(matchId, sinceSeq = 0) {
    const since = Number.isFinite(Number(sinceSeq)) ? Number(sinceSeq) : 0;
    if (this.mode === 'mongodb') {
      return BallModel.find(
        { matchId, seq: { $gt: since } },
        { _id: 0, __v: 0 }
      )
        .sort({ seq: 1 })
        .lean();
    }
    return this.balls
      .filter((b) => b.matchId === matchId && b.seq > since)
      .sort((a, b) => a.seq - b.seq);
  }

  async getCycleBalls(matchId, cycle) {
    if (this.mode === 'mongodb') {
      return BallModel.find({ matchId, cycle }, { _id: 0, __v: 0 }).sort({ seq: 1 }).lean();
    }
    return this.balls
      .filter((b) => b.matchId === matchId && b.cycle === cycle)
      .sort((a, b) => a.seq - b.seq);
  }

  // ---- Predictions ----
  async createPrediction(pred) {
    if (this.mode === 'mongodb') {
      const doc = await PredictionModel.create(pred);
      return {
        id: String(doc._id),
        userId: doc.userId,
        userName: doc.userName,
        matchId: doc.matchId,
        cycle: doc.cycle,
        innings: doc.innings,
        over: doc.over,
        bucket: doc.bucket,
        scored: doc.scored,
        actualRuns: doc.actualRuns,
        points: doc.points,
        createdAt: doc.createdAt?.toISOString() || new Date().toISOString(),
      };
    }
    const dup = this.predictions.some(
      (p) =>
        p.userId === pred.userId &&
        p.matchId === pred.matchId &&
        p.cycle === pred.cycle &&
        p.innings === pred.innings &&
        p.over === pred.over
    );
    if (dup) {
      const err = new Error('Prediction already submitted for this over');
      err.code = 11000;
      throw err;
    }
    const record = {
      id: crypto.randomUUID(),
      ...pred,
      scored: false,
      actualRuns: null,
      points: 0,
      createdAt: new Date().toISOString(),
    };
    this.predictions.push(record);
    return record;
  }

  async getUserPredictions(matchId, userId, cycle) {
    if (this.mode === 'mongodb') {
      const q = { matchId, userId };
      if (cycle !== undefined) q.cycle = cycle;
      const docs = await PredictionModel.find(q).sort({ createdAt: -1 }).lean();
      return docs.map((d) => ({
        id: String(d._id),
        userId: d.userId,
        userName: d.userName,
        matchId: d.matchId,
        cycle: d.cycle,
        innings: d.innings,
        over: d.over,
        bucket: d.bucket,
        scored: d.scored,
        actualRuns: d.actualRuns,
        points: d.points,
        createdAt: d.createdAt?.toISOString() || '',
      }));
    }
    return this.predictions
      .filter(
        (p) => p.matchId === matchId && p.userId === userId && (cycle === undefined || p.cycle === cycle)
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getUnscoredPredictionsForOver(matchId, cycle, innings, over) {
    if (this.mode === 'mongodb') {
      const docs = await PredictionModel.find({
        matchId,
        cycle,
        innings,
        over,
        scored: false,
      }).lean();
      return docs.map((d) => ({ ...d, id: String(d._id) }));
    }
    return this.predictions.filter(
      (p) => p.matchId === matchId && p.cycle === cycle && p.innings === innings && p.over === over && !p.scored
    );
  }

  async markPredictionScored(id, actualRuns, points) {
    if (this.mode === 'mongodb') {
      await PredictionModel.updateOne(
        { _id: id },
        { $set: { scored: true, actualRuns, points } }
      );
      return;
    }
    const p = this.predictions.find((x) => x.id === id);
    if (p) {
      p.scored = true;
      p.actualRuns = actualRuns;
      p.points = points;
    }
  }

  async getLeaderboard(matchId, limit = 50) {
    if (this.mode === 'mongodb') {
      const rows = await PredictionModel.aggregate([
        { $match: { matchId } },
        {
          $group: {
            _id: '$userId',
            name: { $first: '$userName' },
            points: { $sum: '$points' },
            predictions: { $sum: 1 },
            correct: { $sum: { $cond: [{ $eq: ['$points', 10] }, 1, 0] } },
          },
        },
        { $sort: { points: -1, correct: -1, predictions: 1 } },
        { $limit: limit },
      ]);
      return rows.map((r, i) => ({
        rank: i + 1,
        userId: r._id,
        name: r.name,
        points: r.points,
        predictions: r.predictions,
        correct: r.correct,
      }));
    }

    const byUser = new Map();
    for (const p of this.predictions) {
      if (p.matchId !== matchId) continue;
      if (!byUser.has(p.userId)) {
        byUser.set(p.userId, { userId: p.userId, name: p.userName, points: 0, predictions: 0, correct: 0 });
      }
      const entry = byUser.get(p.userId);
      entry.points += p.points || 0;
      entry.predictions += 1;
      if (p.points === 10) entry.correct += 1;
    }
    return Array.from(byUser.values())
      .sort((a, b) => b.points - a.points || b.correct - a.correct || a.predictions - b.predictions)
      .slice(0, limit)
      .map((r, i) => ({ rank: i + 1, ...r }));
  }

  // ---- Chat ----
  async saveChatMessage(msg) {
    if (this.mode === 'mongodb') {
      const doc = await ChatModel.create(msg);
      return {
        id: String(doc._id),
        matchId: doc.matchId,
        userId: doc.userId,
        userName: doc.userName,
        text: doc.text,
        createdAt: doc.createdAt,
      };
    }
    const saved = { id: crypto.randomUUID(), ...msg };
    this.chats.push(saved);
    if (this.chats.length > 500) {
      this.chats.splice(0, this.chats.length - 500);
    }
    return saved;
  }

  async getRecentChats(matchId, limit = 50) {
    if (this.mode === 'mongodb') {
      const docs = await ChatModel.find({ matchId }).sort({ createdAt: -1 }).limit(limit).lean();
      return docs.reverse().map((d) => ({
        id: String(d._id),
        matchId: d.matchId,
        userId: d.userId,
        userName: d.userName,
        text: d.text,
        createdAt: d.createdAt,
      }));
    }
    return this.chats.filter((c) => c.matchId === matchId).slice(-limit);
  }

  // ---- Web Push Subscriptions ----
  async savePushSubscription(matchId, subscription) {
    const endpoint = subscription?.endpoint;
    if (!endpoint) return null;
    const record = { matchId, endpoint, subscription, createdAt: new Date().toISOString() };
    if (this.mode === 'mongodb') {
      await PushSubModel.findOneAndUpdate({ endpoint }, { $set: record }, { upsert: true });
      return record;
    }
    this.pushSubs.set(endpoint, record);
    return record;
  }

  async getPushSubscriptions(matchId) {
    if (this.mode === 'mongodb') {
      return PushSubModel.find({ matchId }).lean();
    }
    return Array.from(this.pushSubs.values()).filter((s) => s.matchId === matchId);
  }

  async removePushSubscription(endpoint) {
    if (this.mode === 'mongodb') {
      await PushSubModel.deleteOne({ endpoint });
      return;
    }
    this.pushSubs.delete(endpoint);
  }

  async close() {
    if (this.mode === 'mongodb') {
      await mongoose.disconnect();
    }
  }
}

module.exports = { DataStore };
