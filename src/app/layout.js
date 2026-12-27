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
  icons: {
    icon: [{ url: '/icon.svg', type: 'image/svg+xml' }],
    shortcut: '/icon.svg',
    apple: '/icon.svg',
  },
  openGraph: {
    title: 'Krikbuzz Live: ball-by-ball demo cricket match centre',
    description:
      'Follow a looping demo cricket match in real time with grounded AI commentary, predictions, and chat.',
    type: 'website',
    url: SITE_URL,
    images: [{ url: '/icon.svg', width: 128, height: 128, alt: 'Krikbuzz Live logo' }],
  },
  twitter: {
    card: 'summary',
    title: 'Krikbuzz Live',
    description: 'Floodlit demo cricket match centre with real-time updates and grounded AI.',
    images: ['/icon.svg'],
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
