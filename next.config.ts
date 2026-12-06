import type { NextConfig } from 'next';

// Headers sent with every response. The Content Security Policy is set per
// request in src/proxy.ts because it carries a nonce.
const securityHeaders = [
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  experimental: {
    // Room for one 10 MB document upload plus form fields.
    serverActions: { bodySizeLimit: '11mb' },
  },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      // Personal data must never be cached by browsers or proxies.
      {
        source: '/((?!_next/static|brand/|fonts/|app-icons/|favicon.svg).*)',
        headers: [{ key: 'Cache-Control', value: 'private, no-store' }],
      },
    ];
  },
};

export default nextConfig;
