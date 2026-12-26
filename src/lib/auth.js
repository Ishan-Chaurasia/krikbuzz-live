'use client';

const TOKEN_KEY = 'krikbuzz_token';
const USER_KEY = 'krikbuzz_user';
const CACHE_SCORECARD_KEY = 'krikbuzz_offline_scorecard_';

export function getAuth() {
  if (typeof window === 'undefined') return { token: null, user: null };
  try {
    const token = window.localStorage.getItem(TOKEN_KEY);
    const rawUser = window.localStorage.getItem(USER_KEY);
    const user = rawUser ? JSON.parse(rawUser) : null;
    return { token, user };
  } catch {
    return { token: null, user: null };
  }
}

export function setAuth(token, user) {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(TOKEN_KEY, token);
  window.localStorage.setItem(USER_KEY, JSON.stringify(user));
  window.dispatchEvent(new Event('krikbuzz-auth-change'));
}

export function clearAuth() {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(TOKEN_KEY);
  window.localStorage.removeItem(USER_KEY);
  window.dispatchEvent(new Event('krikbuzz-auth-change'));
}

export function authHeaders(extra = {}) {
  const { token } = getAuth();
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
}

export function saveOfflineScorecard(matchId, scorecard) {
  if (typeof window === 'undefined' || !scorecard) return;
  try {
    window.localStorage.setItem(
      `${CACHE_SCORECARD_KEY}${matchId}`,
      JSON.stringify({ scorecard, savedAt: new Date().toISOString() })
    );
  } catch {
    // storage quota ignored
  }
}

export function loadOfflineScorecard(matchId) {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${CACHE_SCORECARD_KEY}${matchId}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function getWsUrl(matchId, sinceSeq = null) {
  if (typeof window === 'undefined') return '';
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const params = new URLSearchParams({ matchId });
  if (sinceSeq !== null && sinceSeq !== undefined) {
    params.set('since', String(sinceSeq));
  }
  return `${proto}//${window.location.host}/ws?${params.toString()}`;
}
