import path from 'node:path';
import type { NextConfig } from 'next';

const apiOrigin = (
  process.env.API_PROXY_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:5000'
).replace(/\/+$/, '');

const nextConfig: NextConfig = {
  // This app lives in an npm workspace, so the repository root is the build root.
  turbopack: { root: path.join(__dirname, '../..') },

  // Authentication goes through this origin, so the refresh cookie is first-party.
  // Everything else calls the API directly with a bearer token.
  async rewrites() {
    return [{ source: '/api/v1/auth/:path*', destination: `${apiOrigin}/api/v1/auth/:path*` }];
  },

  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
    ];
  },
};

export default nextConfig;
