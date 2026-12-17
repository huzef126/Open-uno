import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Providers } from '@/components/providers';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Card Clash', template: '%s · Card Clash' },
  description:
    'Card Clash — a fast multiplayer card game inspired by classic shedding card games. Play Classic, No Mercy or your own house rules with friends or against the computer, online or offline.',
  applicationName: 'Card Clash',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'Card Clash', statusBarStyle: 'black-translucent' },
  icons: {
    icon: [
      { url: '/icons/icon.svg', type: 'image/svg+xml' },
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180' }],
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: '#083425',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  colorScheme: 'dark',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="font-sans antialiased">
        <a href="#main" className="sr-only-focusable fixed left-2 top-2 z-[100] rounded-lg bg-white px-3 py-2 font-semibold text-black">
          Skip to content
        </a>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
