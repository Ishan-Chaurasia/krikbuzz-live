import MatchCentre from '@/components/MatchCentre';

export const metadata = {
  title: 'Predictions',
  description: 'Predict the next over runs bucket (0-5, 6-10, 11+) on Krikbuzz Live.',
};

export default function PredictionsPage() {
  return <MatchCentre matchId="demo" focusSection="predictions" />;
}
