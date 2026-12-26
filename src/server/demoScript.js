/**
 * Deterministic fictional demo match script (Indigo Knights vs Amber Mavericks).
 * Clearly fictional teams & players, marked as a DEMO match.
 * Designed so every loop reuses predictable ball keys for AI commentary caching.
 */

const TEAM_A = {
  name: 'Indigo Knights',
  short: 'INDK',
  batters: ['Arjun Rao', 'Kabir Sethi', 'Dev Patel', 'Rohan Verma', 'Nikhil Nair', 'Sameer Roy'],
  bowlers: ['Vikram Gill', 'Taraq Khan', 'Manav Joshi', 'Siddharth Rao'],
};

const TEAM_B = {
  name: 'Amber Mavericks',
  short: 'AMBM',
  batters: ['Ishaan Mehta', 'Zaid Ansari', 'Karan Bhatia', 'Pranav Das', 'Yash Kapoor', 'Omar Sheikh'],
  bowlers: ['Harshvardhan Sen', 'Neeraj Kulkarni', 'Raghav Menon', 'Anirudh Bose'],
};

// Base delivery outcomes per over (6 legal balls each, with a couple realistic extras mixed in)
const OVER_PATTERNS = [
  // Over 1
  [
    { runs: 1, shot: 'nudged into mid-on' },
    { runs: 0, shot: 'tight length ball defended' },
    { runs: 4, shot: 'crisp cover drive to the rope' },
    { runs: 0, extras: { type: 'wide', runs: 1 }, shot: 'drifts down leg, wide called' },
    { runs: 2, shot: 'tucked away to deep square leg' },
    { runs: 1, shot: 'dabbed down to third' },
    { runs: 0, shot: 'beats the outside edge' },
  ],
  // Over 2
  [
    { runs: 6, shot: 'lofted clean over long-on for a maximum' },
    { runs: 1, shot: 'rotated neatly to point' },
    { runs: 0, wicket: { out: true, kind: 'caught' }, shot: 'skied high and taken at deep mid-wicket' },
    { runs: 0, shot: 'watchful forward defense' },
    { runs: 4, shot: 'pulled powerfully through square leg' },
    { runs: 1, shot: 'clipped off the pads for a single' },
  ],
  // Over 3
  [
    { runs: 0, shot: 'yorker dug out at the crease' },
    { runs: 2, shot: 'driven hard between extra cover and mid-off' },
    { runs: 0, extras: { type: 'noball', runs: 1 }, shot: 'overstepped, free hit coming up' },
    { runs: 4, shot: 'slashed past backward point for four' },
    { runs: 6, shot: 'heaved over cow corner into the stands' },
    { runs: 0, wicket: { out: true, kind: 'bowled' }, shot: 'crashes straight into the off stump' },
    { runs: 1, shot: 'pushed to long-off' },
  ],
  // Over 4
  [
    { runs: 4, shot: 'late cut races away to the boundary' },
    { runs: 0, extras: { type: 'legbye', runs: 1 }, shot: 'off the thigh pad, leg bye taken' },
    { runs: 6, shot: 'monstrous strike straight down the ground' },
    { runs: 1, shot: 'angled behind square' },
    { runs: 2, shot: 'slogged into the gap at deep cover' },
    { runs: 4, shot: 'smashed straight back past the bowler' },
  ],
];

// Slight variation for innings 2 so both innings feel distinct and dramatic
const INNINGS_2_VARIATION = [
  [
    { runs: 2, shot: 'whipped cleanly off the hips' },
    { runs: 4, shot: 'punched through the covers for four' },
    { runs: 0, shot: 'good bounce, well left' },
    { runs: 1, shot: 'worked to fine leg' },
    { runs: 0, wicket: { out: true, kind: 'lbw' }, shot: 'trapped plumb in front of middle stump' },
    { runs: 1, shot: 'guided softly to backward point' },
  ],
  [
    { runs: 0, shot: 'back-of-a-length, tapped back to bowler' },
    { runs: 4, shot: 'flicked effortlessly to deep backward square' },
    { runs: 6, shot: 'launched high over deep extra cover' },
    { runs: 0, extras: { type: 'wide', runs: 1 }, shot: 'wide outside off stump' },
    { runs: 1, shot: 'dropped at mid-off for a quick single' },
    { runs: 2, shot: 'driven into the wide space at long-on' },
    { runs: 0, shot: 'sharp bouncer, ducks under safely' },
  ],
  [
    { runs: 1, shot: 'opened the face to short third' },
    { runs: 1, shot: 'pulled softly to deep square' },
    { runs: 0, shot: 'slower ball deceives the batter' },
    { runs: 4, shot: 'inside-out loft bounces over the rope' },
    { runs: 1, shot: 'flicked down to long-on' },
    { runs: 0, wicket: { out: true, kind: 'caught' }, shot: 'edged cleanly to the keeper' },
  ],
  [
    { runs: 6, shot: 'crunched over mid-wicket with authority' },
    { runs: 0, shot: 'nails the wide yorker' },
    { runs: 4, shot: 'carved through extra cover' },
    { runs: 2, shot: 'pushed deep into the leg-side pocket' },
    { runs: 1, shot: 'scrambled single to cover' },
    { runs: 4, shot: 'finishes with a roaring straight drive' },
  ],
];

function buildDemoScript(oversPerInnings = 4) {
  const script = [];

  for (let innings = 1; innings <= 2; innings++) {
    const battingTeam = innings === 1 ? TEAM_A : TEAM_B;
    const bowlingTeam = innings === 1 ? TEAM_B : TEAM_A;
    const patterns = innings === 1 ? OVER_PATTERNS : INNINGS_2_VARIATION;

    let strikerIdx = 0;
    let nonStrikerIdx = 1;
    let nextBatterIdx = 2;

    for (let overIdx = 0; overIdx < oversPerInnings; overIdx++) {
      const overNumber = overIdx + 1;
      const pattern = patterns[overIdx % patterns.length];
      const bowler = bowlingTeam.bowlers[overIdx % bowlingTeam.bowlers.length];
      let legalBallCount = 0;

      for (const template of pattern) {
        const extraType = template.extras?.type || null;
        const isLegal = extraType !== 'wide' && extraType !== 'noball';
        if (isLegal) legalBallCount += 1;
        const ballNumber = isLegal ? legalBallCount : Math.max(1, legalBallCount);

        const batter = battingTeam.batters[strikerIdx % battingTeam.batters.length];
        const wicket = template.wicket
          ? { out: true, kind: template.wicket.kind, playerOut: batter }
          : { out: false, kind: null, playerOut: null };

        const extras = template.extras
          ? { type: template.extras.type, runs: template.extras.runs }
          : { type: null, runs: 0 };

        const scriptKey = `i${innings}_o${overNumber}_b${ballNumber}_${extraType || 'legal'}_${template.runs}_${wicket.out ? 'w' : 'ok'}`;

        script.push({
          scriptKey,
          innings,
          over: overNumber,
          ball: ballNumber,
          legalBall: isLegal,
          runs: template.runs,
          extras,
          wicket,
          batter,
          bowler,
          shot: template.shot,
        });

        if (wicket.out) {
          strikerIdx = nextBatterIdx;
          nextBatterIdx += 1;
        } else if (template.runs % 2 === 1) {
          [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];
        }
      }

      // Swap strike at end of over
      [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];
    }
  }

  return script;
}

module.exports = {
  TEAM_A,
  TEAM_B,
  buildDemoScript,
};
