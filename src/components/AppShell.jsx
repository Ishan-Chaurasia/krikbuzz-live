'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { getAuth } from '@/lib/auth';

const NAV_ITEMS = [
  { href: '/matches/demo', label: 'Live' },
  { href: '/matches', label: 'Matches' },
  { href: '/predictions', label: 'Predictions' },
  { href: '/leaderboard', label: 'Leaderboard' },
  { href: '/chat', label: 'Chat' },
  { href: '/ask', label: 'Ask' },
  { href: '/profile', label: 'Profile' },
];

function BrandLogo() {
  return (
    <Link href="/" className="brand-mark" aria-label="Krikbuzz Live home">
      <svg width="42" height="42" viewBox="0 0 128 128" aria-hidden="true">
        <circle cx="64" cy="64" r="56" fill="none" stroke="#14B8A6" strokeWidth="6" />
        <circle cx="64" cy="64" r="42" fill="#D7263D" />
        <path d="M38 34 C56 52, 56 76, 38 94" fill="none" stroke="#FFF4E6" strokeWidth="3.5" strokeDasharray="4 4" />
        <path d="M90 34 C72 52, 72 76, 90 94" fill="none" stroke="#FFF4E6" strokeWidth="3.5" strokeDasharray="4 4" />
        <text
          x="64"
          y="80"
          fontFamily="Roboto Condensed, Arial Narrow, sans-serif"
          fontWeight="700"
          fontSize="52"
          fill="#FFFFFF"
          textAnchor="middle"
        >
          K
        </text>
      </svg>
      <div>
        <div className="brand-title">Krikbuzz</div>
        <div className="brand-sub">Live Demo Match</div>
      </div>
    </Link>
  );
}

export default function AppShell({ children }) {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [user, setUser] = useState(null);

  useEffect(() => {
    const syncUser = () => setUser(getAuth().user);
    syncUser();
    window.addEventListener('krikbuzz-auth-change', syncUser);
    return () => window.removeEventListener('krikbuzz-auth-change', syncUser);
  }, []);

  // Register PWA service worker for offline scorecard & push notifications
  useEffect(() => {
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }, []);

  const isActive = (href) => {
    if (href === '/matches/demo') return pathname === '/' || pathname === '/matches/demo';
    return pathname === href || pathname?.startsWith(`${href}/`);
  };

  return (
    <div className="app-shell">
      {/* Floodlit background art */}
      <div className="stadium-bg" aria-hidden="true">
        <div className="floodlight floodlight-left" />
        <div className="floodlight floodlight-right" />
      </div>
      <svg className="pitch-lines" viewBox="0 0 1200 800" preserveAspectRatio="none" aria-hidden="true">
        <line x1="120" y1="0" x2="120" y2="800" stroke="#ffffff" strokeWidth="2" />
        <line x1="1080" y1="0" x2="1080" y2="800" stroke="#ffffff" strokeWidth="2" />
        <circle cx="600" cy="400" r="320" fill="none" stroke="#ffffff" strokeWidth="2" strokeDasharray="10 10" />
        <rect x="470" y="310" width="260" height="180" rx="8" fill="none" stroke="#ffffff" strokeWidth="2" />
      </svg>

      {/* Desktop torn-edge gradient sidebar */}
      <aside className="sidebar" aria-label="Primary navigation">
        <BrandLogo />
        <nav>
          <ul className="nav-list">
            {NAV_ITEMS.map((item) => (
              <li className="nav-item" key={item.href}>
                <Link
                  href={item.href}
                  className="nav-link"
                  aria-current={isActive(item.href) ? 'page' : undefined}
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="sidebar-footer">
          {user ? (
            <div>
              Signed in as <strong>{user.name}</strong> ({user.role})
              {user.role === 'admin' && (
                <div style={{ marginTop: 8 }}>
                  <Link href="/admin" style={{ textDecoration: 'underline', fontWeight: 600 }}>
                    Admin Simulator
                  </Link>
                </div>
              )}
            </div>
          ) : (
            <div style={{ display: 'flex', gap: 10 }}>
              <Link href="/login" style={{ textDecoration: 'underline', fontWeight: 600 }}>
                Log in
              </Link>
              <span>·</span>
              <Link href="/signup" style={{ textDecoration: 'underline', fontWeight: 600 }}>
                Sign up
              </Link>
            </div>
          )}
        </div>

        <svg className="torn-edge-right" viewBox="0 0 16 1000" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="tornGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#E83E78" />
              <stop offset="48%" stopColor="#B13D48" />
              <stop offset="100%" stopColor="#7A4300" />
            </linearGradient>
          </defs>
          <path
            d="M0,0 L12,0 L6,28 L15,52 L8,85 L14,120 L5,158 L13,190 L9,225 L16,260 L6,298 L14,335 L8,370 L15,412 L6,450 L13,492 L7,535 L15,575 L5,612 L13,655 L9,690 L16,730 L6,770 L14,812 L8,855 L15,895 L6,935 L12,970 L10,1000 L0,1000 Z"
            fill="url(#tornGrad)"
          />
        </svg>
      </aside>

      {/* Mobile top bar */}
      <header className="mobile-topbar">
        <Link href="/" style={{ fontFamily: 'var(--font-display)', fontSize: 22, fontWeight: 700 }}>
          Krikbuzz Live
        </Link>
        <button
          type="button"
          className="btn"
          style={{ background: 'rgba(0,0,0,0.22)', color: '#fff', minHeight: 40, padding: '6px 12px' }}
          aria-expanded={drawerOpen}
          aria-label="Open navigation menu"
          onClick={() => setDrawerOpen(true)}
        >
          Menu
        </button>
      </header>

      {drawerOpen && (
        <>
          <div className="drawer-backdrop" onClick={() => setDrawerOpen(false)} />
          <div className="mobile-drawer" role="dialog" aria-modal="true" aria-label="Navigation drawer">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <BrandLogo />
              <button
                type="button"
                className="btn"
                style={{ background: 'rgba(0,0,0,0.2)', color: '#fff', minHeight: 40 }}
                onClick={() => setDrawerOpen(false)}
              >
                Close
              </button>
            </div>
            <ul className="nav-list">
              {NAV_ITEMS.map((item) => (
                <li className="nav-item" key={item.href}>
                  <Link
                    href={item.href}
                    className="nav-link"
                    aria-current={isActive(item.href) ? 'page' : undefined}
                    onClick={() => setDrawerOpen(false)}
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
            <div className="sidebar-footer">
              {user ? (
                <Link href="/profile" onClick={() => setDrawerOpen(false)}>
                  Signed in as <strong>{user.name}</strong>
                </Link>
              ) : (
                <div style={{ display: 'flex', gap: 12 }}>
                  <Link href="/login" onClick={() => setDrawerOpen(false)} style={{ textDecoration: 'underline' }}>
                    Log in
                  </Link>
                  <Link href="/signup" onClick={() => setDrawerOpen(false)} style={{ textDecoration: 'underline' }}>
                    Sign up
                  </Link>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      <main className="main-area" id="main-content">
        {children}
      </main>
    </div>
  );
}
