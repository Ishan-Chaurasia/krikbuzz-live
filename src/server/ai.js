/**
 * Grounded AI layer:
 * Provider chain: Gemini -> Groq -> Deterministic code templates.
 * Guardrails:
 * 1. Commentary uses ONLY the ball payload; any AI line with an unexpected number is rejected.
 * 2. Commentary is cached by scriptKey so looping demo matches never burn free-tier quota.
 * 3. "Ask the match" maps the question to an allowed read-only query; code reads DB/stats and writes the answer.
 * 4. Moderation runs a fast local blocklist first, then optional LLM classification (short timeout).
 * 5. Innings summary picks 3 highlights in code; LLM only phrases them (with number guardrail).
 */

const { pickInningsHighlights } = require('./cricket');

const LOCAL_ABUSE_PATTERNS = [
  /\b(fuck|fucking|shit|bitch|asshole|bastard|idiot|stupid|moron|loser|trash|scam|kill\s+yourself|die\s+you|slut|whore|cunt|dickhead|motherfucker)\b/i,
  /\b(hate\s+you|shut\s+up|go\s+die|f\*+k|s\*+t|b\*+ch)\b/i,
];

const ALLOWED_INTENTS = [
  'top_scorer',
  'best_bowler',
  'current_score',
  'run_rate',
  'last_wicket',
  'recent_balls',
  'boundaries',
  'extras',
  'phase_summary',
  'unknown',
];

function extractNumbers(text) {
  return (String(text || '').match(/\d+(?:\.\d+)?/g) || []).map((n) => Number(n));
}

function numbersAreGrounded(generatedText, allowedNumbers) {
  const found = extractNumbers(generatedText);
  if (found.length === 0) return true;
  const allowedSet = new Set(allowedNumbers.map((n) => Number(n)));
  return found.every((n) => allowedSet.has(n));
}

async function callGemini(prompt, timeoutMs = 4000) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 120 },
      }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    return text || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function callGroq(prompt, timeoutMs = 4000) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return null;
  const model = process.env.GROQ_MODEL || 'openai/gpt-oss-20b';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.2,
        max_tokens: 300,
      }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content?.trim();
    return text || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function callLLMWithFallback(prompt, timeoutMs = 4000) {
  const gemini = await callGemini(prompt, timeoutMs);
  if (gemini) return { text: gemini, provider: 'gemini' };
  const groq = await callGroq(prompt, timeoutMs);
  if (groq) return { text: groq, provider: 'groq' };
  return { text: null, provider: 'template' };
}

function buildTemplateCommentary(ball) {
  const overLabel = `${Math.max(0, ball.over - 1)}.${ball.ball}`;
  if (ball.wicket?.out) {
    return `${overLabel} — WICKET! ${ball.bowler} removes ${ball.batter} (${ball.wicket.kind}). Big moment!`;
  }
  if (ball.extras?.type === 'wide') {
    return `${overLabel} — Wide ball from ${ball.bowler}. Extra ${ball.extras.runs} run added to the total.`;
  }
  if (ball.extras?.type === 'noball') {
    return `${overLabel} — No-ball called on ${ball.bowler}! ${ball.extras.runs} extra run and pressure builds.`;
  }
  if (ball.extras?.type === 'legbye' || ball.extras?.type === 'bye') {
    return `${overLabel} — ${ball.extras.runs} ${ball.extras.type} run taken by ${ball.batter}.`;
  }
  if (ball.runs === 6) {
    return `${overLabel} — SIX! ${ball.batter} launches ${ball.bowler} over the ropes!`;
  }
  if (ball.runs === 4) {
    return `${overLabel} — FOUR! ${ball.batter} finds the boundary off ${ball.bowler}.`;
  }
  if (ball.runs === 0) {
    return `${overLabel} — Dot ball. ${ball.bowler} keeps ${ball.batter} quiet.`;
  }
  return `${overLabel} — ${ball.batter} takes ${ball.runs} run${ball.runs === 1 ? '' : 's'} off ${ball.bowler}.`;
}

// Cache commentary across loops by deterministic scriptKey
const commentaryCache = new Map();

async function generateCommentary(ball) {
  const cacheKey = ball.scriptKey || `${ball.innings}_${ball.over}_${ball.ball}_${ball.runs}_${ball.extras?.type || 'n'}_${ball.wicket?.out ? 'w' : 'ok'}`;
  if (commentaryCache.has(cacheKey)) {
    return commentaryCache.get(cacheKey);
  }

  const allowedNums = [
    ball.over,
    Math.max(0, ball.over - 1),
    ball.ball,
    ball.runs,
    ball.extras?.runs || 0,
    ball.innings,
    1,
    4,
    6,
  ];

  const prompt = [
    'Write EXACTLY ONE energetic cricket commentary sentence (max 22 words) using ONLY these ball facts.',
    'Do NOT invent any score totals, strike rates, overs, or extra numbers.',
    `Ball facts: innings=${ball.innings}, over=${ball.over}, ball=${ball.ball}, batter=${ball.batter}, bowler=${ball.bowler}, runs=${ball.runs}, extra=${ball.extras?.type || 'none'} (${ball.extras?.runs || 0}), wicket=${ball.wicket?.out ? ball.wicket.kind : 'no'}, description=${ball.shot || 'normal delivery'}.`,
  ].join('\n');

  const result = await callLLMWithFallback(prompt, 3000);
  if (result.text) {
    const clean = result.text.replace(/^["']|["']$/g, '').split('\n')[0].trim();
    if (clean.length > 0 && clean.length <= 220 && numbersAreGrounded(clean, allowedNums)) {
      const entry = { text: clean, source: result.provider };
      commentaryCache.set(cacheKey, entry);
      return entry;
    }
  }

  const fallback = { text: buildTemplateCommentary(ball), source: 'template' };
  commentaryCache.set(cacheKey, fallback);
  return fallback;
}

function classifyQuestionLocally(question) {
  const q = String(question || '').toLowerCase();
  if (/(top\s*scor|highest\s*scor|most\s*runs|leading\s*batter|who.*most runs|best\s*bat|top\s*bat)/.test(q)) {
    return 'top_scorer';
  }
  if (/(best\s*bowl|most\s*wickets|leading\s*wick|top\s*bowl|who.*most wickets)/.test(q)) {
    return 'best_bowler';
  }
  if (/(run\s*rate|rpo|scoring\s*rate|current\s*rate)/.test(q)) {
    return 'run_rate';
  }
  if (/(last\s*wicket|recent\s*wicket|latest\s*wicket|who\s*got\s*out|dismissal)/.test(q)) {
    return 'last_wicket';
  }
  if (/(recent\s*balls|last\s*balls|last\s*few|what\s*just\s*happened|last\s*over)/.test(q)) {
    return 'recent_balls';
  }
  if (/(boundar|fours|sixes|\b4s\b|\b6s\b)/.test(q)) {
    return 'boundaries';
  }
  if (/(extra|wide|no\s*ball|noball|bye|leg\s*bye)/.test(q)) {
    return 'extras';
  }
  if (/(score|total|how\s*many\s*runs|what\s*is\s*the\s*score|standing|target|overs)/.test(q)) {
    return 'current_score';
  }
  if (/(summary|overview|how\s*is\s*the\s*match|status|highlight)/.test(q)) {
    return 'phase_summary';
  }
  return 'unknown';
}

async function resolveAskIntent(question) {
  const local = classifyQuestionLocally(question);
  if (local !== 'unknown') return local;

  // If local rules don't recognise the question, ask LLM strictly to pick one allowed intent label
  const prompt = [
    `Classify this cricket question into EXACTLY ONE of: ${ALLOWED_INTENTS.join(', ')}.`,
    'If the question asks about anything NOT present in live match ball data (weather, players personal life, future predictions, historical matches, outside trivia, etc.), respond ONLY with: unknown',
    `Question: "${String(question).slice(0, 240)}"`,
  ].join('\n');

  const result = await callLLMWithFallback(prompt, 2500);
  if (result.text) {
    const normalized = result.text.toLowerCase().replace(/[^a-z_]/g, '');
    if (ALLOWED_INTENTS.includes(normalized)) return normalized;
  }
  return 'unknown';
}

async function answerMatchQuestion(question, scorecard, recentBalls) {
  const trimmed = String(question || '').trim();
  if (!trimmed) {
    return { answer: 'Please ask a question about the current match data.', intent: 'unknown' };
  }

  const intent = await resolveAskIntent(trimmed);
  const innings = scorecard.currentInnings === 2 ? scorecard.innings2 : scorecard.innings1;
  const teamName = scorecard.battingTeam?.name || 'Batting side';

  if (intent === 'unknown') {
    return {
      intent: 'unknown',
      answer:
        "I can't answer that from the stored match data. Try asking about the current score, top scorer, best bowler, run rate, last wicket, boundaries, extras, or recent balls.",
    };
  }

  if (scorecard.legalBalls === 0 && scorecard.runs === 0 && (!recentBalls || recentBalls.length === 0)) {
    return {
      intent,
      answer: 'No deliveries have been bowled in this cycle yet, so the match data cannot answer that right now.',
    };
  }

  switch (intent) {
    case 'top_scorer': {
      const top = innings.batters[0];
      if (!top) {
        return { intent, answer: 'Match data does not have batter stats yet.' };
      }
      return {
        intent,
        answer: `${top.name} is the top scorer in innings ${scorecard.currentInnings} with ${top.runs} runs off ${top.balls} balls (${top.fours} fours, ${top.sixes} sixes, strike rate ${top.strikeRate}).`,
      };
    }
    case 'best_bowler': {
      const best = innings.bowlers[0];
      if (!best) {
        return { intent, answer: 'Match data does not have bowler stats yet.' };
      }
      return {
        intent,
        answer: `${best.name} is the leading bowler in innings ${scorecard.currentInnings} with ${best.wickets} wicket${best.wickets === 1 ? '' : 's'} for ${best.runs} runs in ${best.overs} overs (economy ${best.economy}).`,
      };
    }
    case 'run_rate': {
      return {
        intent,
        answer: `${teamName}'s current run rate is ${scorecard.runRate} runs per over (${scorecard.runs}/${scorecard.wickets} in ${scorecard.overs} overs).`,
      };
    }
    case 'last_wicket': {
      const lw = innings.lastWicket || scorecard.innings1?.lastWicket;
      if (!lw) {
        return { intent, answer: 'No wickets have fallen yet in the stored match data for this cycle.' };
      }
      return {
        intent,
        answer: `Last wicket: ${lw.batter} (${lw.kind}) off ${lw.bowler} at ${lw.scoreAtWicket} (over ${Math.max(0, lw.over - 1)}.${lw.ball}).`,
      };
    }
    case 'boundaries': {
      return {
        intent,
        answer: `In innings ${scorecard.currentInnings}, ${teamName} has hit ${innings.fours} four${innings.fours === 1 ? '' : 's'} and ${innings.sixes} six${innings.sixes === 1 ? '' : 'es'}.`,
      };
    }
    case 'extras': {
      const ex = innings.extras;
      return {
        intent,
        answer: `Extras in innings ${scorecard.currentInnings} total ${ex.total} (wides: ${ex.wide}, no-balls: ${ex.noball}, byes: ${ex.bye}, leg-byes: ${ex.legbye}).`,
      };
    }
    case 'recent_balls': {
      const tail = (recentBalls || []).slice(-6);
      if (tail.length === 0) {
        return { intent, answer: 'No recent deliveries are available yet.' };
      }
      const tokens = tail.map((b) => {
        if (b.wicket?.out) return 'W';
        if (b.extras?.type === 'wide') return `Wd+${b.extras.runs}`;
        if (b.extras?.type === 'noball') return `Nb+${b.extras.runs}`;
        return String(b.runs);
      });
      return {
        intent,
        answer: `Last ${tail.length} deliveries: ${tokens.join(', ')}. Current score is ${scorecard.runs}/${scorecard.wickets} in ${scorecard.overs} overs.`,
      };
    }
    case 'phase_summary': {
      const top = innings.batters[0];
      const best = innings.bowlers[0];
      const targetPart = scorecard.target ? ` Target is ${scorecard.target}.` : '';
      return {
        intent,
        answer: `${teamName} is ${scorecard.runs}/${scorecard.wickets} in ${scorecard.overs} overs (run rate ${scorecard.runRate}).${targetPart} Top scorer: ${top ? `${top.name} (${top.runs})` : 'none yet'}. Best bowler: ${best ? `${best.name} (${best.wickets}/${best.runs})` : 'none yet'}.`,
      };
    }
    case 'current_score':
    default: {
      const targetPart = scorecard.target ? ` Chasing a target of ${scorecard.target}.` : '';
      return {
        intent: 'current_score',
        answer: `${teamName} is ${scorecard.runs}/${scorecard.wickets} after ${scorecard.overs} overs (run rate ${scorecard.runRate}).${targetPart}`,
      };
    }
  }
}

async function moderateChatMessage(text) {
  const input = String(text || '').trim();
  if (!input) {
    return { allowed: false, reason: 'Message cannot be empty.' };
  }

  // 1. Local blocklist runs first (fast & deterministic)
  for (const pattern of LOCAL_ABUSE_PATTERNS) {
    if (pattern.test(input)) {
      return { allowed: false, reason: 'Message blocked by moderation: abusive language detected.' };
    }
  }

  // 2. Optional AI moderation check with short timeout (fails open if AI is unreachable)
  if (process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY) {
    const prompt = [
      'You are a strict cricket chat moderator. Reply ONLY with "ALLOW" or "BLOCK".',
      'Reply BLOCK if the message contains insults, slurs, harassment, threats, spam links, or hate speech.',
      `Message: "${input.slice(0, 300)}"`,
    ].join('\n');
    const result = await callLLMWithFallback(prompt, 2000);
    if (result.text && /^block\b/i.test(result.text.trim())) {
      return { allowed: false, reason: 'Message blocked by AI moderation.' };
    }
  }

  return { allowed: true, reason: null };
}

async function generateInningsSummary(inningsStats, teamName) {
  const highlights = pickInningsHighlights(inningsStats);
  const rawLines = highlights.map((h) => h.label);
  const allowedNums = extractNumbers(
    `${inningsStats.runs} ${inningsStats.wickets} ${inningsStats.overs} ${rawLines.join(' ')}`
  );

  if (process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY) {
    const prompt = [
      'Rephrase these 3 factual cricket innings highlights as 3 punchy bullet lines (max 18 words each).',
      'Do NOT change or add any numbers.',
      rawLines.map((l, i) => `${i + 1}. ${l}`).join('\n'),
    ].join('\n');
    const result = await callLLMWithFallback(prompt, 3500);
    if (result.text) {
      const parsed = result.text
        .split('\n')
        .map((l) => l.replace(/^[-*\d.)\s]+/, '').trim())
        .filter(Boolean)
        .slice(0, 3);
      if (parsed.length === 3 && numbersAreGrounded(parsed.join(' '), allowedNums)) {
        return {
          innings: inningsStats.innings,
          team: teamName,
          score: `${inningsStats.runs}/${inningsStats.wickets}`,
          overs: inningsStats.overs,
          highlights: parsed,
          source: result.provider,
        };
      }
    }
  }

  return {
    innings: inningsStats.innings,
    team: teamName,
    score: `${inningsStats.runs}/${inningsStats.wickets}`,
    overs: inningsStats.overs,
    highlights: rawLines,
    source: 'template',
  };
}

module.exports = {
  LOCAL_ABUSE_PATTERNS,
  extractNumbers,
  numbersAreGrounded,
  buildTemplateCommentary,
  generateCommentary,
  classifyQuestionLocally,
  answerMatchQuestion,
  moderateChatMessage,
  generateInningsSummary,
};
