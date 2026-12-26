import MatchCentre from '@/components/MatchCentre';

export const metadata = {
  title: 'Leaderboard',
  description: 'Live prediction leaderboard for the Krikbuzz Live demo match.',
};

export default function LeaderboardPage() {
  return <MatchCentre matchId="demo" focusSection="leaderboard" />;
}
