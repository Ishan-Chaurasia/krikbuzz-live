import MatchCentre from '@/components/MatchCentre';

export const metadata = {
  title: 'Fan Chat',
  description: 'Moderated realtime fan chat for the Krikbuzz Live demo match.',
};

export default function ChatPage() {
  return <MatchCentre matchId="demo" focusSection="chat" />;
}
