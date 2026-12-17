import path from 'node:path';
import type { NextConfig } from 'next';

// `||`, not `??`: Docker passes an empty string when the CC_BUILD_ID build arg is not set.
const buildId = process.env.CC_BUILD_ID || `b${Date.now().toString(36)}`;

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
];

const nextConfig: NextConfig = {
  output: 'standalone',
  // The monorepo root, so standalone output traces workspace packages.
  outputFileTracingRoot: path.resolve(import.meta.dirname, '../..'),
  transpilePackages: [
    '@card-clash/game-config',
    '@card-clash/game-engine',
    '@card-clash/ai-engine',
    '@card-clash/shared-types',
  ],
  generateBuildId: async () => buildId,
  env: { NEXT_PUBLIC_BUILD_ID: buildId },
  poweredByHeader: false,
  reactStrictMode: true,
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      {
        // The service worker must always be revalidated so updates are detected.
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
      { source: '/precache-manifest.json', headers: [{ key: 'Cache-Control', value: 'no-cache' }] },
      { source: '/api/:path*', headers: [{ key: 'Cache-Control', value: 'no-store' }] },
    ];
  },
};

export default nextConfig;
