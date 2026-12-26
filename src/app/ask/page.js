import MatchCentre from '@/components/MatchCentre';

export const metadata = {
  title: 'Ask the Match',
  description: 'Ask grounded AI questions about the live Krikbuzz demo match using voice or text.',
};

export default function AskPage() {
  return <MatchCentre matchId="demo" focusSection="ask" />;
}
