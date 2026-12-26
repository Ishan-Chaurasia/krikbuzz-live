import Link from 'next/link';

export const metadata = {
  title: 'Krikbuzz Live: ball-by-ball demo cricket match centre',
  description:
    'Watch a looping fictional demo cricket match in real time with WebSocket updates, predictions, fan chat, and grounded AI commentary.',
};

export default function HomePage() {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'Krikbuzz Live',
    url: siteUrl,
    description:
      'Real-time demo cricket match centre with ball-by-ball feed, over predictions, fan chat, and grounded AI.',
  };

  return (
    <div className="container">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <section className="card" style={{ padding: '32px 28px', marginBottom: 20 }}>
        <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
          <span className="badge badge-live">LIVE FEED</span>
          <span className="badge badge-demo">FICTIONAL DEMO</span>
          <span className="badge badge-teal">WS &lt; 1s</span>
        </div>
        <h1
          style={{
            fontFamily: 'var(--font-display)',
            fontSize: 'clamp(34px, 5vw, 54px)',
            lineHeight: 1.05,
            margin: '0 0 14px',
          }}
        >
          Every ball in under a second. Never miss a delivery.
        </h1>
        <p className="muted" style={{ maxWidth: 680, fontSize: 16, margin: '0 0 24px' }}>
          Krikbuzz Live streams an always-on fictional cricket match (<strong>Indigo Knights vs Amber Mavericks</strong>)
          with sequence-numbered WebSocket replay, over-run predictions, live leaderboard, moderated fan chat, and
          grounded AI commentary &amp; Q&amp;A.
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
          <Link href="/matches/demo" className="btn btn-primary">
            Open Live Match Centre
          </Link>
          <Link href="/matches" className="btn btn-secondary">
            Browse Matches
          </Link>
          <Link href="/signup" className="btn btn-secondary">
            Create Fan Account
          </Link>
        </div>
      </section>

      <section className="grid-3">
        <div className="card">
          <h2 className="card-title">Reconnect Replay</h2>
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>
            Every delivery is saved with an increasing sequence number before broadcast. Reconnect with{' '}
            <code>?since=&lt;seq&gt;</code> and receive every missed ball in order with zero duplicates.
          </p>
        </div>
        <div className="card">
          <h2 className="card-title">Over Predictions</h2>
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>
            Spin the accessible radial dial to predict the next over&apos;s runs bucket (<code>0-5</code>,{' '}
            <code>6-10</code>, <code>11+</code>). Locked at over start, 10 pts exact, 3 pts adjacent.
          </p>
        </div>
        <div className="card">
          <h2 className="card-title">Grounded AI</h2>
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>
            Async ball-by-ball commentary checks every number against ball data, and &ldquo;Ask the match&rdquo;
            answers strictly from stored records — refusing anything the data cannot prove.
          </p>
        </div>
      </section>
    </div>
  );
}
