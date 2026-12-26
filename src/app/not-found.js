import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="container" style={{ maxWidth: 640, paddingTop: 48 }}>
      <div className="card" style={{ textAlign: 'center', padding: 40 }}>
        <div className="badge badge-demo" style={{ marginBottom: 16 }}>404</div>
        <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 42, margin: '0 0 12px' }}>
          Out of the ground!
        </h1>
        <p className="muted" style={{ margin: '0 0 24px' }}>
          That delivery went way over the stands. Head back to the live match centre to catch the next ball.
        </p>
        <Link href="/matches/demo" className="btn btn-primary">
          Back to live match
        </Link>
      </div>
    </div>
  );
}
