'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { setAuth } from '@/lib/auth';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!email.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Invalid credentials.');
        return;
      }
      setAuth(data.token, data.user);
      router.push('/matches/demo');
    } catch {
      setError('Server is unreachable. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="container" style={{ maxWidth: 920 }}>
      <div className="grid-2" style={{ alignItems: 'stretch' }}>
        <div
          className="card"
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            background: 'linear-gradient(155deg, #10202e 0%, #0e3b2e 100%)',
          }}
        >
          <span className="badge badge-demo" style={{ alignSelf: 'flex-start', marginBottom: 14 }}>
            DEMO MATCH CENTRE
          </span>
          <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 38, margin: '0 0 10px' }}>
            Welcome back to the stands
          </h1>
          <p className="muted" style={{ margin: 0 }}>
            Log in to lock over predictions, climb the live leaderboard, and join the moderated fan chat.
          </p>
        </div>

        <div className="card">
          <h2 className="card-title">Log in</h2>
          {error && <div className="banner banner-error">{error}</div>}
          <form onSubmit={submit} style={{ display: 'grid', gap: 14 }}>
            <div>
              <label className="label" htmlFor="login-email">Email</label>
              <input
                id="login-email"
                type="email"
                className="input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="login-password">Password</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  id="login-password"
                  type={showPw ? 'text' : 'password'}
                  className="input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ minWidth: 68 }}
                  onClick={() => setShowPw((v) => !v)}
                >
                  {showPw ? 'Hide' : 'Show'}
                </button>
              </div>
            </div>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Signing in…' : 'Log in'}
            </button>
          </form>
          <p className="muted" style={{ fontSize: 13, marginTop: 14 }}>
            New here? <Link href="/signup" style={{ color: 'var(--accent-teal)', textDecoration: 'underline' }}>Create a fan account</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
