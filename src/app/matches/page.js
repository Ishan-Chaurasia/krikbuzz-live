'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

export default function MatchesPage() {
  const [matches, setMatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/matches');
      if (!res.ok) throw new Error('Failed to load matches.');
      const data = await res.json();
      setMatches(data.matches || []);
    } catch (err) {
      setError(err.message || 'Unable to fetch matches.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="container">
      <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 36, margin: '0 0 18px' }}>
        Matches
      </h1>
      {error && (
        <div className="banner banner-error" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{error}</span>
          <button type="button" className="btn btn-secondary" onClick={load}>Retry</button>
        </div>
      )}
      {loading ? (
        <div className="grid-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="card">
              <div className="skeleton" style={{ height: 22, width: 120, marginBottom: 12 }} />
              <div className="skeleton" style={{ height: 34, width: '80%', marginBottom: 10 }} />
              <div className="skeleton" style={{ height: 20, width: 160 }} />
            </div>
          ))}
        </div>
      ) : matches.length === 0 ? (
        <div className="card muted">No matches yet.</div>
      ) : (
        <div className="grid-2">
          {matches.map((m) => (
            <Link key={m.id} href={`/matches/${m.id}`} className="card" style={{ display: 'block' }}>
              <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                <span className="badge badge-live">{m.status}</span>
                {m.isDemo && <span className="badge badge-demo">DEMO</span>}
              </div>
              <h2 className="card-title" style={{ marginBottom: 6 }}>{m.title}</h2>
              {m.scorecard && (
                <div className="tabular" style={{ fontSize: 22, fontWeight: 700, marginBottom: 6 }}>
                  {m.scorecard.battingTeam?.short}: {m.scorecard.runs}/{m.scorecard.wickets}{' '}
                  <span className="muted" style={{ fontSize: 15, fontWeight: 500 }}>
                    ({m.scorecard.overs} ov · RR {m.scorecard.runRate})
                  </span>
                </div>
              )}
              <div className="muted" style={{ fontSize: 13 }}>Open live match centre →</div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
