'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { setAuth } from '@/lib/auth';

export default function SignupPage() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (name.trim().length < 2) {
      setError('Name must be at least 2 characters.');
      return;
    }
    if (!email.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not create account.');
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
          <span className="badge badge-teal" style={{ alignSelf: 'flex-start', marginBottom: 14 }}>
            FREE FAN ACCOUNT
          </span>
          <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 38, margin: '0 0 10px' }}>
            Join the live match centre
          </h1>
          <p className="muted" style={{ margin: 0 }}>
            Predict the next over, earn points on the leaderboard, and chat with fans in real time.
          </p>
        </div>

        <div className="card">
          <h2 className="card-title">Sign up</h2>
          {error && <div className="banner banner-error">{error}</div>}
          <form onSubmit={submit} style={{ display: 'grid', gap: 14 }}>
            <div>
              <label className="label" htmlFor="signup-name">Name</label>
              <input
                id="signup-name"
                type="text"
                className="input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="signup-email">Email</label>
              <input
                id="signup-email"
                type="email"
                className="input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="signup-password">Password</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  id="signup-password"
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
              {busy ? 'Creating account…' : 'Create account'}
            </button>
          </form>
          <p className="muted" style={{ fontSize: 13, marginTop: 14 }}>
            Already have an account? <Link href="/login" style={{ color: 'var(--accent-teal)', textDecoration: 'underline' }}>Log in</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
