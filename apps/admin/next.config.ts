import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants';
import { resolve } from 'node:path';

export default function nextConfig(phase: string): NextConfig {
  const e2eMode = phase === PHASE_DEVELOPMENT_SERVER && process.env.ADMIN_E2E === 'true';
  return {
    experimental: { globalNotFound: true },
    output: 'standalone',
    outputFileTracingRoot: resolve(process.cwd(), '../..'),
    ...(e2eMode ? { distDir: '.next-e2e' } : {}),
  };
}
