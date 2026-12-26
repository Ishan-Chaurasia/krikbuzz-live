'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { clearAuth, getAuth } from '@/lib/auth';

export default function ProfilePage() {
  const router = useRouter();
  const [user, setUser] = useState(null);

  useEffect(() => {
    const sync = () => setUser(getAuth().user);
    sync();
    window.addEventListener('krikbuzz-auth-change', sync);
    return () => window.removeEventListener('krikbuzz-auth-change', sync);
  }, []);

  if (!user) {
    return (
      <div className="container" style={{ maxWidth: 600 }}>
        <div className="card">
          <h1 className="card-title">Profile</h1>
          <p className="muted">You are browsing as a guest. Log in or sign up to track predictions and chat.</p>
          <div style={{ display: 'flex', gap: 10 }}>
            <Link href="/login" className="btn btn-primary">Log in</Link>
            <Link href="/signup" className="btn btn-secondary">Sign up</Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="container" style={{ maxWidth: 640 }}>
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <h1 className="card-title" style={{ margin: 0 }}>Your Profile</h1>
          <span className="badge badge-teal">{user.role}</span>
        </div>
        <div style={{ display: 'grid', gap: 8, marginBottom: 20 }}>
          <div><span className="muted">Name:</span> <strong>{user.name}</strong></div>
          <div><span className="muted">Email:</span> <strong>{user.email}</strong></div>
          <div><span className="muted">Role:</span> <strong>{user.role}</strong></div>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <Link href="/matches/demo" className="btn btn-primary">Back to Live Match</Link>
          {user.role === 'admin' && (
            <Link href="/admin" className="btn btn-secondary">Open Admin Simulator</Link>
          )}
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => {
              clearAuth();
              router.push('/');
            }}
          >
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
