import MatchCentre from '@/components/MatchCentre';

export async function generateMetadata({ params }) {
  const { id } = await params;
  return {
    title: `Match ${id} — Live Scorecard`,
    description: `Real-time ball-by-ball commentary, over predictions, leaderboard, fan chat, and grounded AI Q&A for demo match ${id}.`,
  };
}

export default async function MatchDetailPage({ params }) {
  const { id } = await params;
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'SportsEvent',
    name: 'Indigo Knights vs Amber Mavericks (Demo Match)',
    sport: 'Cricket',
    eventStatus: 'https://schema.org/EventScheduled',
    url: `${siteUrl}/matches/${id}`,
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <MatchCentre matchId={id} focusSection="all" />
    </>
  );
}
