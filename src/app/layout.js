import './globals.css';
import AppShell from '@/components/AppShell';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';

export const metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: 'Krikbuzz Live: ball-by-ball demo cricket match centre',
    template: '%s | Krikbuzz Live',
  },
  description:
    'Live demo cricket match centre with real-time WebSocket ball-by-ball updates, over predictions, leaderboard, fan chat, and grounded AI commentary & Q&A. Teams and players are fictional.',
  manifest: '/manifest.json',
  openGraph: {
    title: 'Krikbuzz Live: ball-by-ball demo cricket match centre',
    description:
      'Follow a looping demo cricket match in real time with grounded AI commentary, predictions, and chat.',
    type: 'website',
    url: SITE_URL,
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Krikbuzz Live',
    description: 'Floodlit demo cricket match centre with real-time updates and grounded AI.',
  },
};

export const viewport = {
  themeColor: '#140F12',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
