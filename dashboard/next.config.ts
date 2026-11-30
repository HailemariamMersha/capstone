import type { NextConfig } from 'next';
import path from 'node:path';
const config: NextConfig = {
  poweredByHeader: false,
  outputFileTracingRoot: process.cwd(),
  webpack(config) {
    // Shared collector files are outside dashboard/. Resolve these dependencies
    // from this deployable app, including the server prerender compilation.
    config.resolve.alias = {
      ...config.resolve.alias,
      '@noble/hashes': path.resolve(
        process.cwd(),
        'node_modules/@noble/hashes',
      ),
      buffer: path.resolve(process.cwd(), 'node_modules/buffer/index.js'),
    };
    return config;
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      },
    ];
  },
};
export default config;
