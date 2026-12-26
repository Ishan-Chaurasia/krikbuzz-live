/**
 * Pure cricket domain helpers:
 * - Legal ball counting, overs formatting (e.g. "2.4"), run rate
 * - Scorecard computation directly from stored deliveries (extras included)
 * - Prediction bucket classification and scoring (10 exact, 3 adjacent)
 */

const VALID_BUCKETS = ['0-5', '6-10', '11+'];

function isLegalBall(ball) {
  const extraType = ball?.extras?.type || null;
  return extraType !== 'wide' && extraType !== 'noball';
}

function formatOvers(legalBalls) {
  const completed = Math.floor(legalBalls / 6);
  const remainder = legalBalls % 6;
  return `${completed}.${remainder}`;
}

function calculateRunRate(runs, legalBalls) {
  if (!legalBalls || legalBalls <= 0) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

function getBucketForRuns(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

/**
 * 10 points for exact bucket, 3 points for adjacent bucket, 0 otherwise.
 */
function scorePrediction(predictedBucket, actualRuns) {
  const actualBucket = getBucketForRuns(actualRuns);
  if (predictedBucket === actualBucket) return 10;
  const pIdx = VALID_BUCKETS.indexOf(predictedBucket);
  const aIdx = VALID_BUCKETS.indexOf(actualBucket);
  if (pIdx === -1 || aIdx === -1) return 0;
  return Math.abs(pIdx - aIdx) === 1 ? 3 : 0;
}

function computeInningsStats(balls, inningsNumber) {
  const inningsBalls = balls.filter((b) => b.innings === inningsNumber);
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let fours = 0;
  let sixes = 0;
  const extras = { total: 0, wide: 0, noball: 0, bye: 0, legbye: 0 };
  const batters = new Map();
  const bowlers = new Map();
  const overTotals = new Map();
  let lastWicket = null;

  for (const b of inningsBalls) {
    const batRuns = Number(b.runs || 0);
    const extraRuns = Number(b.extras?.runs || 0);
    const extraType = b.extras?.type || null;
    const totalBallRuns = batRuns + extraRuns;
    const legal = isLegalBall(b);

    runs += totalBallRuns;
    if (extraRuns > 0) {
      extras.total += extraRuns;
      if (extraType && extras[extraType] !== undefined) {
        extras[extraType] += extraRuns;
      }
    }
    if (legal) legalBalls += 1;
    if (batRuns === 4 && !extraType) fours += 1;
    if (batRuns === 6 && !extraType) sixes += 1;

    // Over runs map (0-indexed or 1-indexed over preserved as stored)
    overTotals.set(b.over, (overTotals.get(b.over) || 0) + totalBallRuns);

    // Batter stats
    if (b.batter) {
      if (!batters.has(b.batter)) {
        batters.set(b.batter, { name: b.batter, runs: 0, balls: 0, fours: 0, sixes: 0, out: false });
      }
      const stat = batters.get(b.batter);
      if (extraType !== 'wide') {
        stat.balls += 1;
      }
      stat.runs += batRuns;
      if (batRuns === 4 && !extraType) stat.fours += 1;
      if (batRuns === 6 && !extraType) stat.sixes += 1;
      if (b.wicket?.out) {
        stat.out = true;
      }
    }

    // Bowler stats
    if (b.bowler) {
      if (!bowlers.has(b.bowler)) {
        bowlers.set(b.bowler, { name: b.bowler, runs: 0, legalBalls: 0, wickets: 0 });
      }
      const bStat = bowlers.get(b.bowler);
      // Byes and legbyes aren't charged to the bowler
      if (extraType !== 'bye' && extraType !== 'legbye') {
        bStat.runs += totalBallRuns;
      }
      if (legal) bStat.legalBalls += 1;
      if (b.wicket?.out && b.wicket?.kind !== 'run out') {
        bStat.wickets += 1;
      }
    }

    if (b.wicket?.out) {
      wickets += 1;
      lastWicket = {
        batter: b.wicket.playerOut || b.batter,
        bowler: b.bowler,
        kind: b.wicket.kind || 'out',
        over: b.over,
        ball: b.ball,
        scoreAtWicket: `${runs}/${wickets}`,
      };
    }
  }

  const batterList = Array.from(batters.values())
    .map((x) => ({
      ...x,
      strikeRate: x.balls > 0 ? Number(((x.runs * 100) / x.balls).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.runs - a.runs || a.balls - b.balls);

  const bowlerList = Array.from(bowlers.values())
    .map((x) => ({
      ...x,
      overs: formatOvers(x.legalBalls),
      economy: x.legalBalls > 0 ? Number(((x.runs * 6) / x.legalBalls).toFixed(2)) : 0,
    }))
    .sort((a, b) => b.wickets - a.wickets || a.runs - b.runs);

  const oversBreakdown = Array.from(overTotals.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([over, overRuns]) => ({ over, runs: overRuns, bucket: getBucketForRuns(overRuns) }));

  return {
    innings: inningsNumber,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(runs, legalBalls),
    fours,
    sixes,
    extras,
    batters: batterList,
    bowlers: bowlerList,
    oversBreakdown,
    lastWicket,
    totalDeliveries: inningsBalls.length,
  };
}

function computeScorecard(match, cycleBalls) {
  const innings1 = computeInningsStats(cycleBalls, 1);
  const innings2 = computeInningsStats(cycleBalls, 2);
  const latestBall = cycleBalls.length > 0 ? cycleBalls[cycleBalls.length - 1] : null;
  const currentInningsNumber = latestBall ? latestBall.innings : 1;
  const active = currentInningsNumber === 2 ? innings2 : innings1;

  // Determine the next predictable over (1-indexed overs in our match)
  const oversPerInnings = match.oversPerInnings || 4;
  let nextPredictable = null;
  if (active.legalBalls < oversPerInnings * 6) {
    const startedOvers = new Set(
      cycleBalls.filter((b) => b.innings === currentInningsNumber).map((b) => b.over)
    );
    const highestStarted = startedOvers.size > 0 ? Math.max(...startedOvers) : 0;
    const candidateOver = highestStarted + 1;
    if (candidateOver <= oversPerInnings) {
      nextPredictable = { innings: currentInningsNumber, over: candidateOver };
    } else if (currentInningsNumber === 1) {
      nextPredictable = { innings: 2, over: 1 };
    }
  } else if (currentInningsNumber === 1) {
    nextPredictable = { innings: 2, over: 1 };
  }

  return {
    matchId: match.id,
    title: match.title,
    isDemo: Boolean(match.isDemo),
    status: match.status || 'live',
    cycle: match.cycle || 1,
    oversPerInnings,
    teamA: match.teamA,
    teamB: match.teamB,
    currentInnings: currentInningsNumber,
    battingTeam: currentInningsNumber === 1 ? match.teamA : match.teamB,
    bowlingTeam: currentInningsNumber === 1 ? match.teamB : match.teamA,
    runs: active.runs,
    wickets: active.wickets,
    overs: active.overs,
    legalBalls: active.legalBalls,
    runRate: active.runRate,
    target: currentInningsNumber === 2 ? innings1.runs + 1 : null,
    nextPredictable,
    lastBall: latestBall,
    innings1,
    innings2,
    updatedAt: latestBall?.timestamp || new Date().toISOString(),
  };
}

function getStartedOvers(cycleBalls, innings) {
  return new Set(
    cycleBalls.filter((b) => b.innings === innings).map((b) => b.over)
  );
}

function pickInningsHighlights(inningsStats) {
  const highlights = [];
  if (inningsStats.batters.length > 0) {
    const top = inningsStats.batters[0];
    highlights.push({
      type: 'top_batter',
      label: `${top.name} top-scored with ${top.runs} off ${top.balls} balls (${top.fours}x4, ${top.sixes}x6).`,
    });
  }
  if (inningsStats.bowlers.length > 0) {
    const best = inningsStats.bowlers[0];
    highlights.push({
      type: 'best_bowler',
      label: `${best.name} led the attack with ${best.wickets}/${best.runs} in ${best.overs} overs.`,
    });
  }
  if (inningsStats.oversBreakdown.length > 0) {
    const biggest = [...inningsStats.oversBreakdown].sort((a, b) => b.runs - a.runs)[0];
    highlights.push({
      type: 'biggest_over',
      label: `Over ${biggest.over} was the most explosive, producing ${biggest.runs} runs (bucket ${biggest.bucket}).`,
    });
  } else {
    highlights.push({
      type: 'total',
      label: `Innings finished at ${inningsStats.runs}/${inningsStats.wickets} in ${inningsStats.overs} overs.`,
    });
  }
  return highlights.slice(0, 3);
}

module.exports = {
  VALID_BUCKETS,
  isLegalBall,
  formatOvers,
  calculateRunRate,
  getBucketForRuns,
  scorePrediction,
  computeInningsStats,
  computeScorecard,
  getStartedOvers,
  pickInningsHighlights,
};
