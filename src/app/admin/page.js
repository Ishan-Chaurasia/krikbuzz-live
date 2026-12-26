'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { authHeaders, getAuth } from '@/lib/auth';

export default function AdminPage() {
  const [user, setUser] = useState(null);
  const [status, setStatus] = useState(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setUser(getAuth().user);
    fetch('/api/health')
      .then((r) => r.json())
      .then((d) => setStatus(d.simulator))
      .catch(() => {});
  }, []);

  const runAction = async (action) => {
    setBusy(true);
    setMsg('');
    setError('');
    try {
      const res = await fetch('/api/matches/demo/simulate', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || `Request failed (${res.status})`);
        return;
      }
      setStatus(data.status);
      setMsg(action === 'tick' ? `Bowled ball seq #${data.ball?.seq}` : `Simulator action "${action}" complete.`);
    } catch {
      setError('Unable to reach server.');
    } finally {
      setBusy(false);
    }
  };

  if (!user || user.role !== 'admin') {
    return (
      <div className="container" style={{ maxWidth: 640 }}>
        <div className="card" style={{ textAlign: 'center', padding: 36 }}>
          <div className="badge badge-live" style={{ marginBottom: 14 }}>403 FORBIDDEN</div>
          <h1 className="card-title">Admin access required</h1>
          <p className="muted">
            Only administrators can control the live ball simulator. Server-side role checks enforce this on{' '}
            <code>POST /api/matches/:id/simulate</code>.
          </p>
          <Link href="/matches/demo" className="btn btn-primary">Return to live match</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="container" style={{ maxWidth: 720 }}>
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <h1 className="card-title" style={{ margin: 0 }}>Admin Ball Simulator</h1>
          <span className="badge badge-teal">{status?.running ? 'RUNNING' : 'PAUSED'}</span>
        </div>
        {msg && <div className="banner banner-ok">{msg}</div>}
        {error && <div className="banner banner-error">{error}</div>}
        {status && (
          <div className="muted tabular" style={{ fontSize: 14, marginBottom: 18 }}>
            Interval: <strong>{status.intervalMs}ms</strong> · Cursor: <strong>{status.cursor}/{status.scriptLength}</strong> · Overs/innings: <strong>{status.oversPerInnings}</strong>
          </div>
        )}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => runAction('tick')}>
            Bowl Next Ball Now
          </button>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => runAction('pause')}>
            Pause Simulator
          </button>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => runAction('resume')}>
            Resume Simulator
          </button>
        </div>
      </div>
    </div>
  );
}
