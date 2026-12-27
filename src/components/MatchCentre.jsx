'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import RadialDial from '@/components/RadialDial';
import {
  authHeaders,
  getAuth,
  getWsUrl,
  loadOfflineScorecard,
  saveOfflineScorecard,
} from '@/lib/auth';

const ALERT_PREF_KEY = 'krikbuzz_wicket_alerts';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function showBrowserNotification(title, options) {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, options);
        return;
      }
    }
    new Notification(title, options);
  } catch {
    // Fallback quietly if browser blocks programmatic notifications
  }
}

const SAMPLE_QUESTIONS = [
  'Who is the top scorer?',
  'Who is the best bowler?',
  'What is the current run rate?',
];

function formatBallBadge(ball) {
  if (ball.wicket?.out) return { text: 'W', cls: 'wicket' };
  if (ball.extras?.type === 'wide') return { text: `Wd+${ball.extras.runs}`, cls: 'extra' };
  if (ball.extras?.type === 'noball') return { text: `Nb+${ball.extras.runs}`, cls: 'extra' };
  if (ball.extras?.type === 'legbye') return { text: `Lb+${ball.extras.runs}`, cls: 'extra' };
  if (ball.extras?.type === 'bye') return { text: `B+${ball.extras.runs}`, cls: 'extra' };
  if (ball.runs === 6) return { text: '6', cls: 'six' };
  if (ball.runs === 4) return { text: '4', cls: 'four' };
  return { text: String(ball.runs), cls: '' };
}

export default function MatchCentre({ matchId = 'demo', focusSection = 'all' }) {
  const [scorecard, setScorecard] = useState(null);
  const [balls, setBalls] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [chats, setChats] = useState([]);
  const [summaries, setSummaries] = useState([]);
  const [myPredictions, setMyPredictions] = useState([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [offlineInfo, setOfflineInfo] = useState(null);
  const [wsState, setWsState] = useState('connecting'); // connecting | live | reconnecting
  const [announcement, setAnnouncement] = useState('');
  const [burst, setBurst] = useState(null);
  const [user, setUser] = useState(null);

  // Prediction state
  const [bucket, setBucket] = useState('6-10');
  const [predStatus, setPredStatus] = useState({ type: '', text: '' });
  const [predBusy, setPredBusy] = useState(false);

  // Chat state
  const [chatText, setChatText] = useState('');
  const [chatStatus, setChatStatus] = useState({ type: '', text: '' });
  const [chatBusy, setChatBusy] = useState(false);

  // Ask state (with Voice Ask bonus)
  const [question, setQuestion] = useState('');
  const [askAnswer, setAskAnswer] = useState('');
  const [askError, setAskError] = useState('');
  const [askBusy, setAskBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState('');

  // Wicket alert opt-in (Bonus)
  const [alertsEnabled, setAlertsEnabled] = useState(false);
  const [alertMessage, setAlertMessage] = useState('');

  const lastSeqRef = useRef(0);
  const seenSeqsRef = useRef(new Set());
  const wsRef = useRef(null);
  const reconnectTimerRef = useRef(null);
  const burstTimerRef = useRef(null);
  const recognitionRef = useRef(null);
  const alertsEnabledRef = useRef(false);

  useEffect(() => {
    alertsEnabledRef.current = alertsEnabled;
  }, [alertsEnabled]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const saved = window.localStorage.getItem(ALERT_PREF_KEY) === '1';
    if (saved && 'Notification' in window && Notification.permission === 'granted') {
      setAlertsEnabled(true);
      alertsEnabledRef.current = true;
    }
  }, []);

  const triggerBurst = useCallback((label, bg, fg = '#fff') => {
    setBurst({ label, bg, fg });
    if (burstTimerRef.current) clearTimeout(burstTimerRef.current);
    burstTimerRef.current = setTimeout(() => setBurst(null), 2200);
  }, []);

  const loadInitialData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [matchRes, ballsRes, lbRes, chatRes] = await Promise.all([
        fetch(`/api/matches/${matchId}`),
        fetch(`/api/matches/${matchId}/balls?since=0`),
        fetch(`/api/matches/${matchId}/leaderboard`),
        fetch(`/api/matches/${matchId}/chat`),
      ]);

      if (!matchRes.ok) throw new Error('Could not load match data.');
      const matchData = await matchRes.json();
      setScorecard(matchData.scorecard);
      setSummaries(matchData.summaries || []);
      saveOfflineScorecard(matchId, matchData.scorecard);
      setOfflineInfo(null);

      if (ballsRes.ok) {
        const bData = await ballsRes.json();
        const incoming = bData.balls || [];
        const sorted = [...incoming].sort((a, b) => a.seq - b.seq);
        seenSeqsRef.current = new Set(sorted.map((b) => b.seq));
        lastSeqRef.current = sorted.length > 0 ? sorted[sorted.length - 1].seq : 0;
        setBalls(sorted.slice(-30).reverse());
      }

      if (lbRes.ok) {
        const lData = await lbRes.json();
        setLeaderboard(lData.leaderboard || []);
      }
      if (chatRes.ok) {
        const cData = await chatRes.json();
        setChats(cData.messages || []);
      }

      const auth = getAuth();
      if (auth.token) {
        const pRes = await fetch(`/api/matches/${matchId}/predictions`, {
          headers: authHeaders(),
        });
        if (pRes.ok) {
          const pData = await pRes.json();
          setMyPredictions(pData.predictions || []);
        }
      }
    } catch (err) {
      const cached = loadOfflineScorecard(matchId);
      if (cached?.scorecard) {
        setScorecard(cached.scorecard);
        setOfflineInfo(`Offline view — cached scorecard from ${new Date(cached.savedAt).toLocaleTimeString()}`);
      } else {
        setError(err.message || 'Unable to reach match server.');
      }
    } finally {
      setLoading(false);
    }
  }, [matchId]);

  useEffect(() => {
    const syncUser = () => setUser(getAuth().user);
    syncUser();
    window.addEventListener('krikbuzz-auth-change', syncUser);
    return () => window.removeEventListener('krikbuzz-auth-change', syncUser);
  }, []);

  useEffect(() => {
    loadInitialData();
  }, [loadInitialData]);

  // Realtime WebSocket with reconnect replay (?since=<lastSeq>)
  useEffect(() => {
    let cancelled = false;
    let attempt = 0;

    const connect = () => {
      if (cancelled) return;
      const since = lastSeqRef.current > 0 ? lastSeqRef.current : 0;
      const ws = new WebSocket(getWsUrl(matchId, since));
      wsRef.current = ws;
      setWsState(attempt === 0 ? 'connecting' : 'reconnecting');

      ws.onopen = () => {
        if (cancelled) return;
        attempt = 0;
        setWsState('live');
      };

      ws.onmessage = (event) => {
        if (cancelled) return;
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'ball') {
            if (!seenSeqsRef.current.has(msg.seq)) {
              seenSeqsRef.current.add(msg.seq);
              if (msg.seq > lastSeqRef.current) lastSeqRef.current = msg.seq;
              setBalls((prev) => [msg, ...prev].slice(0, 30));

              if (!msg.replayed) {
                if (msg.wicket?.out) {
                  triggerBurst('WICKET!', '#E83E78', '#fff');
                  setAnnouncement(`Wicket! ${msg.batter} is out (${msg.wicket.kind}).`);
                } else if (msg.runs === 6) {
                  triggerBurst('SIX!', '#14B8A6', '#04201c');
                  setAnnouncement(`Six! ${msg.batter} hit a maximum.`);
                } else if (msg.runs === 4) {
                  triggerBurst('FOUR!', '#F4B942', '#1c1300');
                  setAnnouncement(`Four! ${msg.batter} hit a boundary.`);
                }
              }
            }
          } else if (msg.type === 'commentary') {
            setBalls((prev) =>
              prev.map((b) =>
                b.seq === msg.seq
                  ? { ...b, commentary: msg.commentary, commentarySource: msg.source }
                  : b
              )
            );
          } else if (msg.type === 'scorecard' && msg.scorecard) {
            setScorecard(msg.scorecard);
            saveOfflineScorecard(matchId, msg.scorecard);
            setOfflineInfo(null);
          } else if (msg.type === 'chat' && msg.message) {
            setChats((prev) => {
              if (prev.some((c) => c.id === msg.message.id)) return prev;
              return [...prev, msg.message].slice(-60);
            });
          } else if (msg.type === 'prediction_scored') {
            if (msg.leaderboard) setLeaderboard(msg.leaderboard);
            setAnnouncement(
              `Over ${msg.over} complete (${msg.actualRuns} runs, bucket ${msg.actualBucket}). Leaderboard updated.`
            );
            if (getAuth().token) {
              fetch(`/api/matches/${matchId}/predictions`, { headers: authHeaders() })
                .then((r) => (r.ok ? r.json() : null))
                .then((d) => d && setMyPredictions(d.predictions || []))
                .catch(() => {});
            }
          } else if (msg.type === 'innings_summary' && msg.summary) {
            setSummaries((prev) => [
              ...prev.filter((s) => s.innings !== msg.summary.innings),
              msg.summary,
            ]);
          } else if (msg.type === 'wicket' && alertsEnabledRef.current) {
            showBrowserNotification('WICKET! Krikbuzz Live', {
              body: `${msg.batter} (${msg.kind}) off ${msg.bowler} — ${msg.score}`,
              icon: '/icon.svg',
              badge: '/icon.svg',
              tag: `wicket-${msg.seq}`,
            });
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        if (cancelled) return;
        setWsState('reconnecting');
        attempt += 1;
        const delay = Math.min(8000, 600 * Math.pow(1.6, attempt));
        reconnectTimerRef.current = setTimeout(connect, delay);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();
    return () => {
      cancelled = true;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (burstTimerRef.current) clearTimeout(burstTimerRef.current);
      if (wsRef.current) wsRef.current.close();
    };
  }, [matchId, triggerBurst]);

  const submitPrediction = async () => {
    setPredStatus({ type: '', text: '' });
    if (!getAuth().token) {
      setPredStatus({ type: 'error', text: 'Please log in to submit a prediction.' });
      return;
    }
    const next = scorecard?.nextPredictable;
    if (!next) {
      setPredStatus({ type: 'error', text: 'No upcoming over is open for predictions right now.' });
      return;
    }
    setPredBusy(true);
    try {
      const res = await fetch(`/api/matches/${matchId}/predictions`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ innings: next.innings, over: next.over, bucket }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPredStatus({ type: 'error', text: data.error || 'Prediction rejected.' });
        return;
      }
      setMyPredictions((prev) => [data.prediction, ...prev]);
      setPredStatus({
        type: 'ok',
        text: `Locked "${bucket}" for Innings ${next.innings}, Over ${next.over}!`,
      });
    } catch {
      setPredStatus({ type: 'error', text: 'Network error. Your choice is kept — please retry.' });
    } finally {
      setPredBusy(false);
    }
  };

  const sendChat = async (e) => {
    e.preventDefault();
    setChatStatus({ type: '', text: '' });
    if (!getAuth().token) {
      setChatStatus({ type: 'error', text: 'Please log in to join fan chat.' });
      return;
    }
    const text = chatText.trim();
    if (!text) return;
    setChatBusy(true);
    try {
      const res = await fetch(`/api/matches/${matchId}/chat`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ text }),
      });
      const data = await res.json();
      if (!res.ok) {
        setChatStatus({ type: 'error', text: data.error || 'Message could not be sent.' });
        return; // Keep user text in input on error!
      }
      setChatText('');
      if (data.message) {
        setChats((prev) => (prev.some((c) => c.id === data.message.id) ? prev : [...prev, data.message].slice(-60)));
      }
    } catch {
      setChatStatus({ type: 'error', text: 'Network error. Your text is kept — please retry.' });
    } finally {
      setChatBusy(false);
    }
  };

  const askMatch = async (qOverride = null) => {
    const q = (qOverride !== null ? qOverride : question).trim();
    if (!q) return;
    if (qOverride !== null) setQuestion(qOverride);
    setAskError('');
    setAskBusy(true);
    try {
      const res = await fetch(`/api/matches/${matchId}/ask`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAskError(data.error || 'Could not answer right now.');
      } else {
        setAskAnswer(data.answer);
      }
    } catch {
      setAskError('Match Q&A is temporarily unavailable.');
    } finally {
      setAskBusy(false);
    }
  };

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore cleanup error
        }
        recognitionRef.current = null;
      }
    };
  }, []);

  const stopVoiceAsk = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore stop error
      }
    }
    setListening(false);
    setVoiceNote('');
  }, []);

  const startVoiceAsk = () => {
    if (typeof window === 'undefined') return;

    // Toggle off if already listening
    if (listening && recognitionRef.current) {
      stopVoiceAsk();
      return;
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setAskError(
        'Voice input is not supported in this browser. Use Chrome or Edge, or type your question.'
      );
      return;
    }

    if (!window.isSecureContext && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
      setAskError('Microphone access requires HTTPS (or localhost).');
      return;
    }

    const recognition = new SpeechRecognition();
    recognitionRef.current = recognition;
    recognition.lang = navigator.language || 'en-US';
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    let finalTranscript = '';
    let latestTranscript = '';
    let submitted = false;
    let hadError = false;

    setAskError('');
    setVoiceNote('Listening… speak your question now.');
    setListening(true);

    recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const chunk = event.results[i]?.[0]?.transcript || '';
        if (event.results[i].isFinal) {
          finalTranscript += chunk;
        } else {
          interim += chunk;
        }
      }
      const combined = (finalTranscript || interim).trim();
      latestTranscript = combined;
      if (combined) {
        setQuestion(combined);
      }
      if (finalTranscript.trim() && !submitted) {
        submitted = true;
        setVoiceNote('');
        askMatch(finalTranscript.trim());
      }
    };

    recognition.onerror = (event) => {
      const code = event?.error;
      if (code === 'aborted') {
        setVoiceNote('');
        return;
      }
      hadError = true;
      setVoiceNote('');
      const messages = {
        'not-allowed':
          'Microphone permission blocked. Allow mic access in your browser address bar and try again.',
        'service-not-allowed':
          'Speech recognition service is blocked in this browser. Try Chrome/Edge or type your question.',
        'no-speech':
          'No speech detected. Click Mic and speak closer to your microphone.',
        'audio-capture':
          'No microphone found. Check your audio input device and try again.',
        network:
          'Speech recognition network error. Chrome/Edge requires internet access for voice recognition.',
        'language-not-supported':
          'Your browser speech language is not supported. You can type your question instead.',
      };
      setAskError(
        messages[code] || `Could not capture audio (${code || 'unknown error'}). Please try typing your question.`
      );
    };

    recognition.onend = () => {
      recognitionRef.current = null;
      setListening(false);
      setVoiceNote('');
      if (!submitted && !hadError && latestTranscript.trim()) {
        submitted = true;
        askMatch(latestTranscript.trim());
      }
    };

    try {
      recognition.start();
    } catch (err) {
      recognitionRef.current = null;
      setListening(false);
      setVoiceNote('');
      setAskError(
        err?.message
          ? `Could not start microphone: ${err.message}`
          : 'Could not start microphone. Please try again.'
      );
    }
  };

  const enableWicketAlerts = async () => {
    setAlertMessage('');

    // Toggle OFF cleanly if already enabled
    if (alertsEnabled) {
      setAlertsEnabled(false);
      alertsEnabledRef.current = false;
      if (typeof window !== 'undefined') window.localStorage.setItem(ALERT_PREF_KEY, '0');
      setAlertMessage('Wicket alerts turned off.');
      return;
    }

    if (typeof window === 'undefined' || !('Notification' in window)) {
      setAlertMessage('Notifications are not supported in this browser.');
      return;
    }

    try {
      const perm =
        Notification.permission === 'granted'
          ? 'granted'
          : await Notification.requestPermission();

      if (perm !== 'granted') {
        setAlertMessage(
          perm === 'denied'
            ? 'Notifications blocked — allow them in your browser site settings.'
            : 'Notification permission dismissed.'
        );
        return;
      }

      setAlertsEnabled(true);
      alertsEnabledRef.current = true;
      window.localStorage.setItem(ALERT_PREF_KEY, '1');
      setAlertMessage('Wicket alerts enabled — you will be notified on every wicket!');

      // Fire an immediate confirmation notification so the user knows it works
      await showBrowserNotification('Krikbuzz Live alerts enabled', {
        body: 'You will get a live alert whenever a wicket falls.',
        icon: '/icon.svg',
        badge: '/icon.svg',
        tag: 'wicket-alerts-ready',
      });

      // Also attempt Web Push subscription if VAPID key is configured on server
      const keyRes = await fetch('/api/push/public-key');
      if (keyRes.ok) {
        const { publicKey } = await keyRes.json();
        if (publicKey && 'serviceWorker' in navigator) {
          const reg = await navigator.serviceWorker.ready;
          const sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(publicKey),
          });
          await fetch('/api/push/subscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ matchId, subscription: sub }),
          });
        }
      }
    } catch {
      setAlertMessage('Live wicket alerts enabled for this tab!');
    }
  };

  const showFeed = focusSection === 'all';
  const showPredictions = focusSection === 'all' || focusSection === 'predictions';
  const showLeaderboard = focusSection === 'all' || focusSection === 'leaderboard';
  const showChat = focusSection === 'all' || focusSection === 'chat';
  const showAsk = focusSection === 'all' || focusSection === 'ask';

  const currentPred = scorecard?.nextPredictable
    ? myPredictions.find(
        (p) =>
          p.cycle === scorecard.cycle &&
          p.innings === scorecard.nextPredictable.innings &&
          p.over === scorecard.nextPredictable.over
      )
    : null;

  return (
    <div className="container">
      {/* Polite live region for screen readers */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      {/* Top status / reconnect / offline banners */}
      {offlineInfo && <div className="banner banner-warn">{offlineInfo}</div>}
      {wsState === 'reconnecting' && !offlineInfo && (
        <div className="banner banner-warn">
          Reconnecting to live feed (catching up from ball #{lastSeqRef.current}) — last score kept.
        </div>
      )}
      {error && (
        <div className="banner banner-error" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <span>{error}</span>
          <button type="button" className="btn btn-secondary" style={{ minHeight: 36 }} onClick={loadInitialData}>
            Retry
          </button>
        </div>
      )}

      {/* Scoreboard header */}
      <section className="card" style={{ marginBottom: 16 }}>
        {loading && !scorecard ? (
          <div>
            <div className="skeleton" style={{ height: 22, width: 180, marginBottom: 14 }} />
            <div className="skeleton" style={{ height: 52, width: 260, marginBottom: 10 }} />
            <div className="skeleton" style={{ height: 18, width: 220 }} />
          </div>
        ) : scorecard ? (
          <>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 14 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                <span className="badge badge-live">{wsState === 'live' ? 'LIVE' : wsState.toUpperCase()}</span>
                {scorecard.isDemo && <span className="badge badge-demo">DEMO MATCH</span>}
                <span className="badge badge-teal">Cycle #{scorecard.cycle}</span>
              </div>
              {focusSection === 'all' && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ minHeight: 38, padding: '6px 12px', fontSize: 13 }}
                  onClick={enableWicketAlerts}
                >
                  {alertsEnabled ? 'Wicket alerts ON' : 'Enable wicket alerts'}
                </button>
              )}
            </div>
            {alertMessage && (
              <div className="muted" style={{ fontSize: 12, marginBottom: 10 }}>
                {alertMessage}
              </div>
            )}

            <div className="score-hero">
              <div style={{ minWidth: 0 }}>
                <h1 style={{ margin: '0 0 6px', fontFamily: 'var(--font-display)', fontSize: 'clamp(26px, 3.2vw, 34px)' }}>
                  {scorecard.teamA?.name} vs {scorecard.teamB?.name}
                </h1>
                <div className="muted" style={{ fontSize: 14 }}>
                  Innings {scorecard.currentInnings}: <strong>{scorecard.battingTeam?.name}</strong> batting
                  {scorecard.target ? ` · Target ${scorecard.target}` : ''}
                </div>
              </div>

              <div className="score-panel">
                <div className="burst-slot">
                  {burst && (
                    <div
                      className="event-burst"
                      style={{ background: burst.bg, color: burst.fg }}
                    >
                      {burst.label}
                    </div>
                  )}
                </div>
                <div className="score-big tabular">
                  {scorecard.runs}/{scorecard.wickets}
                </div>
                <div className="muted score-meta">
                  Overs <strong>{scorecard.overs}</strong> / {scorecard.oversPerInnings}.0 · RR{' '}
                  <strong>{scorecard.runRate.toFixed(2)}</strong>
                </div>
              </div>
            </div>

            <div className="stat-strip">
              <div className="stat-tile">
                <div className="stat-label">Overs</div>
                <div className="stat-value">
                  {scorecard.overs} <span className="muted" style={{ fontSize: 14 }}>/ {scorecard.oversPerInnings}.0</span>
                </div>
              </div>
              <div className="stat-tile">
                <div className="stat-label">Run Rate</div>
                <div className="stat-value" style={{ color: 'var(--accent-gold)' }}>
                  {scorecard.runRate.toFixed(2)}
                </div>
              </div>
              <div className="stat-tile">
                <div className="stat-label">{scorecard.target ? 'Target' : 'Innings'}</div>
                <div className="stat-value" style={{ color: 'var(--accent-teal)' }}>
                  {scorecard.target ? scorecard.target : `${scorecard.currentInnings} of 2`}
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className="muted">No live match found.</div>
        )}
      </section>

      {/* AI Innings Summary (G2) */}
      {showFeed && summaries.length > 0 && (
        <section className="card" style={{ marginBottom: 16, borderColor: 'rgba(20,184,166,0.4)' }}>
          <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span>Innings Summary</span>
            <span className="badge badge-teal">AI Highlights</span>
          </h2>
          <div className="grid-2">
            {summaries.map((s) => (
              <div key={s.innings} style={{ background: 'var(--card-bg-alt)', borderRadius: 12, padding: 14 }}>
                <div style={{ fontWeight: 700, marginBottom: 6 }}>
                  Innings {s.innings} — {s.team} ({s.score} in {s.overs} ov)
                </div>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14 }} className="muted">
                  {(s.highlights || []).map((h, i) => (
                    <li key={i} style={{ marginBottom: 4 }}>{h}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Main grid */}
      <div className={focusSection === 'all' ? 'match-grid' : ''}>
        {/* Left column: Ball-by-ball feed */}
        {showFeed && (
          <section className="card">
            <h2 className="card-title">Ball-by-ball feed</h2>
            {loading && balls.length === 0 ? (
              <div style={{ display: 'grid', gap: 10 }}>
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="skeleton" style={{ height: 52 }} />
                ))}
              </div>
            ) : balls.length === 0 ? (
              <p className="muted">Waiting for the first ball…</p>
            ) : (
              <div className="feed-scroll">
                {balls.map((b) => {
                  const badge = formatBallBadge(b);
                  const isBoundary = !b.wicket?.out && (b.runs === 4 || b.runs === 6);
                  return (
                    <article
                      key={b.seq}
                      className={`ball-card${b.wicket?.out ? ' is-wicket' : isBoundary ? ' is-boundary' : ''}`}
                    >
                      <div style={{ textAlign: 'center' }}>
                        <span className={`ball-pill tabular ${badge.cls}`}>{badge.text}</span>
                        <div className="muted tabular" style={{ fontSize: 11, marginTop: 4 }}>
                          {Math.max(0, b.over - 1)}.{b.ball}
                        </div>
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 14, fontWeight: 600 }}>
                          {b.bowler} to {b.batter}{' '}
                          <span className="muted tabular" style={{ fontWeight: 400, fontSize: 12 }}>
                            · seq #{b.seq}
                          </span>
                        </div>
                        <div className="ball-commentary">
                          {b.commentary || b.shot || 'Delivery bowled.'}
                        </div>
                        <div className="muted" style={{ fontSize: 11, marginTop: 4, minHeight: 16 }}>
                          {b.commentarySource ? `Commentary: ${b.commentarySource}` : 'Commentary: live'}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Right column: Predictions, Leaderboard, Chat, Ask */}
        <div style={{ display: 'grid', gap: 16 }}>
          {showPredictions && (
            <section className="card">
              <h2 className="card-title">Predict Next Over</h2>
              {scorecard?.nextPredictable ? (
                <>
                  <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>
                    Innings <strong>{scorecard.nextPredictable.innings}</strong>, Over{' '}
                    <strong>{scorecard.nextPredictable.over}</strong> · Exact bucket: <strong>10 pts</strong>,
                    adjacent: <strong>3 pts</strong>.
                  </p>
                  <RadialDial
                    value={currentPred ? currentPred.bucket : bucket}
                    onChange={setBucket}
                    disabled={Boolean(currentPred) || predBusy}
                  />
                  <div style={{ marginTop: 12 }}>
                    {currentPred ? (
                      <div className="banner banner-ok" style={{ marginBottom: 0 }}>
                        Locked choice: <strong>{currentPred.bucket}</strong> runs for over {currentPred.over}.
                      </div>
                    ) : user ? (
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ width: '100%' }}
                        disabled={predBusy}
                        onClick={submitPrediction}
                      >
                        {predBusy ? 'Locking…' : `Lock "${bucket}" for Over ${scorecard.nextPredictable.over}`}
                      </button>
                    ) : (
                      <Link href="/login" className="btn btn-secondary" style={{ width: '100%' }}>
                        Log in to predict
                      </Link>
                    )}
                  </div>
                </>
              ) : (
                <p className="muted" style={{ margin: 0 }}>Opens next over.</p>
              )}

              {predStatus.text && (
                <div
                  className={`banner ${predStatus.type === 'ok' ? 'banner-ok' : 'banner-error'}`}
                  style={{ marginTop: 10, marginBottom: 0 }}
                >
                  {predStatus.text}
                </div>
              )}

              {myPredictions.length > 0 && (
                <div style={{ marginTop: 14 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }} className="muted">
                    YOUR RECENT PREDICTIONS
                  </div>
                  <div style={{ display: 'grid', gap: 6 }}>
                    {myPredictions.slice(0, 4).map((p) => (
                      <div
                        key={p.id}
                        className="tabular"
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          fontSize: 13,
                          padding: '6px 10px',
                          background: 'var(--card-bg-alt)',
                          borderRadius: 8,
                        }}
                      >
                        <span>
                          Inn {p.innings} Ov {p.over}: <strong>{p.bucket}</strong>
                        </span>
                        <span style={{ color: p.scored ? 'var(--accent-gold)' : 'var(--text-muted)' }}>
                          {p.scored ? `${p.points} pts (${p.actualRuns} runs)` : 'Locked'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {showLeaderboard && (
            <section className="card">
              <h2 className="card-title">Leaderboard</h2>
              {loading && leaderboard.length === 0 ? (
                <div style={{ display: 'grid', gap: 8 }}>
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} className="skeleton" style={{ height: 32 }} />
                  ))}
                </div>
              ) : leaderboard.length === 0 ? (
                <p className="muted" style={{ margin: 0 }}>
                  No scores yet. Lock a prediction before the next over starts!
                </p>
              ) : (
                <div style={{ display: 'grid', gap: 6 }}>
                  {leaderboard.map((row) => (
                    <div key={row.userId} className="lb-row">
                      <strong style={{ color: row.rank <= 3 ? 'var(--accent-gold)' : 'var(--text-muted)' }}>
                        #{row.rank}
                      </strong>
                      <span className="lb-name">{row.name}</span>
                      <strong style={{ whiteSpace: 'nowrap' }}>{row.points} pts</strong>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {showAsk && (
            <section className="card">
              <h2 className="card-title">Ask the match</h2>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                {SAMPLE_QUESTIONS.map((sq) => (
                  <button
                    key={sq}
                    type="button"
                    className="btn btn-secondary"
                    style={{ minHeight: 34, padding: '4px 10px', fontSize: 12 }}
                    onClick={() => askMatch(sq)}
                  >
                    {sq}
                  </button>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  askMatch();
                }}
                style={{ display: 'flex', gap: 8 }}
              >
                <input
                  className="input"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Ask about score, top scorer, run rate…"
                  aria-label="Ask a question about the match"
                />
                <button
                  type="button"
                  className={listening ? 'btn btn-danger' : 'btn btn-secondary'}
                  aria-label={listening ? 'Stop voice input' : 'Voice ask'}
                  aria-pressed={listening}
                  title={listening ? 'Stop listening' : 'Speak your question'}
                  onClick={startVoiceAsk}
                  style={{ minWidth: 56, padding: '0 10px' }}
                >
                  {listening ? 'Stop' : 'Mic'}
                </button>
                <button type="submit" className="btn btn-primary" disabled={askBusy}>
                  {askBusy ? '…' : 'Ask'}
                </button>
              </form>
              {voiceNote && (
                <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>
                  {voiceNote}
                </div>
              )}
              {askError && (
                <div className="banner banner-error" style={{ marginTop: 10, marginBottom: 0 }}>
                  {askError}
                </div>
              )}
              {askAnswer && (
                <div
                  style={{
                    marginTop: 10,
                    padding: 12,
                    borderRadius: 10,
                    background: 'var(--card-bg-alt)',
                    border: '1px solid rgba(20,184,166,0.35)',
                    fontSize: 14,
                  }}
                >
                  {askAnswer}
                </div>
              )}
            </section>
          )}

          {showChat && (
            <section className="card">
              <h2 className="card-title">Fan Chat</h2>
              <div className="chat-scroll">
                {chats.length === 0 ? (
                  <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                    Start the chat! (5 messages per 10s, AI moderated)
                  </p>
                ) : (
                  chats.map((m) => (
                    <div
                      key={m.id}
                      style={{
                        background: 'var(--card-bg-alt)',
                        borderRadius: 10,
                        padding: '8px 10px',
                        fontSize: 13,
                      }}
                    >
                      <strong style={{ color: 'var(--accent-teal)' }}>{m.userName}</strong>{' '}
                      <span className="muted" style={{ fontSize: 11 }}>
                        {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                      <div style={{ marginTop: 2 }}>{m.text}</div>
                    </div>
                  ))
                )}
              </div>

              {chatStatus.text && (
                <div className="banner banner-error" style={{ marginBottom: 8 }}>
                  {chatStatus.text}
                </div>
              )}

              <form onSubmit={sendChat} style={{ display: 'flex', gap: 8 }}>
                <input
                  className="input"
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  placeholder={user ? 'Say something to the crowd…' : 'Log in to chat'}
                  aria-label="Fan chat message"
                />
                <button type="submit" className="btn btn-primary" disabled={chatBusy}>
                  {chatBusy ? '…' : 'Send'}
                </button>
              </form>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
