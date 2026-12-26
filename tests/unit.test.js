const test = require('node:test');
const assert = require('node:assert/strict');

const {
  formatOvers,
  calculateRunRate,
  getBucketForRuns,
  scorePrediction,
  computeScorecard,
} = require('../src/server/cricket');
const {
  numbersAreGrounded,
  answerMatchQuestion,
  moderateChatMessage,
  buildTemplateCommentary,
} = require('../src/server/ai');

test('formatOvers counts only legal balls', () => {
  assert.equal(formatOvers(0), '0.0');
  assert.equal(formatOvers(5), '0.5');
  assert.equal(formatOvers(6), '1.0');
  assert.equal(formatOvers(10), '1.4');
});

test('calculateRunRate computes runs per over accurately', () => {
  assert.equal(calculateRunRate(12, 6), 12);
  assert.equal(calculateRunRate(9, 6), 9);
  assert.equal(calculateRunRate(0, 0), 0);
});

test('prediction bucket classification and scoring (10 exact, 3 adjacent)', () => {
  assert.equal(getBucketForRuns(0), '0-5');
  assert.equal(getBucketForRuns(5), '0-5');
  assert.equal(getBucketForRuns(6), '6-10');
  assert.equal(getBucketForRuns(10), '6-10');
  assert.equal(getBucketForRuns(11), '11+');

  assert.equal(scorePrediction('0-5', 4), 10);
  assert.equal(scorePrediction('6-10', 4), 3);
  assert.equal(scorePrediction('11+', 4), 0);
  assert.equal(scorePrediction('11+', 9), 3);
  assert.equal(scorePrediction('11+', 15), 10);
});

test('computeScorecard matches recount including wides, noballs, and wickets', () => {
  const match = {
    id: 'demo',
    title: 'Demo',
    isDemo: true,
    cycle: 1,
    oversPerInnings: 4,
    teamA: { name: 'Indigo Knights', short: 'INDK' },
    teamB: { name: 'Amber Mavericks', short: 'AMBM' },
  };
  const balls = [
    { seq: 1, innings: 1, over: 1, ball: 1, legalBall: true, runs: 4, extras: { type: null, runs: 0 }, wicket: { out: false }, batter: 'A', bowler: 'X' },
    { seq: 2, innings: 1, over: 1, ball: 1, legalBall: false, runs: 0, extras: { type: 'wide', runs: 1 }, wicket: { out: false }, batter: 'A', bowler: 'X' },
    { seq: 3, innings: 1, over: 1, ball: 2, legalBall: true, runs: 0, extras: { type: null, runs: 0 }, wicket: { out: true, kind: 'bowled', playerOut: 'A' }, batter: 'A', bowler: 'X' },
    { seq: 4, innings: 1, over: 1, ball: 3, legalBall: true, runs: 6, extras: { type: null, runs: 0 }, wicket: { out: false }, batter: 'B', bowler: 'X' },
  ];
  const sc = computeScorecard(match, balls);
  assert.equal(sc.runs, 11);
  assert.equal(sc.wickets, 1);
  assert.equal(sc.overs, '0.3');
  assert.equal(sc.legalBalls, 3);
  assert.equal(sc.runRate, 22);
  assert.equal(sc.innings1.extras.wide, 1);
  assert.equal(sc.innings1.batters[0].name, 'B');
  assert.equal(sc.innings1.batters[0].runs, 6);
});

test('AI number guardrail rejects invented numbers', () => {
  assert.equal(numbersAreGrounded('FOUR! Great shot for 4 runs.', [4, 1, 0]), true);
  assert.equal(numbersAreGrounded('He reaches 50 off 18 balls!', [4, 1, 0]), false);
});

test('Ask the match uses stored data and refuses unanswerable questions', async () => {
  const match = {
    id: 'demo',
    title: 'Demo',
    cycle: 1,
    oversPerInnings: 4,
    teamA: { name: 'Indigo Knights', short: 'INDK' },
    teamB: { name: 'Amber Mavericks', short: 'AMBM' },
  };
  const balls = [
    { seq: 1, innings: 1, over: 1, ball: 1, legalBall: true, runs: 6, extras: { type: null, runs: 0 }, wicket: { out: false }, batter: 'Arjun Rao', bowler: 'Harshvardhan Sen' },
  ];
  const sc = computeScorecard(match, balls);

  const top = await answerMatchQuestion('Who is the top scorer?', sc, balls);
  assert.match(top.answer, /Arjun Rao/);
  assert.match(top.answer, /6 runs/);

  const unknown = await answerMatchQuestion('What is the weather in Tokyo tomorrow?', sc, balls);
  assert.equal(unknown.intent, 'unknown');
  assert.match(unknown.answer, /can't answer/i);
});

test('Moderation blocklist catches abusive chat offline', async () => {
  const blocked = await moderateChatMessage('you are an idiot and trash');
  assert.equal(blocked.allowed, false);
  const ok = await moderateChatMessage('What a cracking cover drive!');
  assert.equal(ok.allowed, true);
});

test('Template commentary includes delivery details cleanly', () => {
  const line = buildTemplateCommentary({
    over: 1,
    ball: 3,
    runs: 6,
    batter: 'Arjun Rao',
    bowler: 'Harshvardhan Sen',
    extras: { type: null, runs: 0 },
    wicket: { out: false },
  });
  assert.match(line, /SIX/);
  assert.match(line, /Arjun Rao/);
});
