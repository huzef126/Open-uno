import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Card Clash',
    short_name: 'Card Clash',
    description: 'A fast multiplayer card game — Classic, No Mercy and custom rules. Play online with friends or offline against the computer.',
    start_url: '/?source=pwa',
    scope: '/',
    display: 'standalone',
    orientation: 'landscape',
    background_color: '#04170f',
    theme_color: '#083425',
    categories: ['games', 'entertainment'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    ],
    shortcuts: [
      { name: 'Play offline', url: '/play/offline', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
      { name: 'Join a room', url: '/online/join', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
    ],
  };
}
