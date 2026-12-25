import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@codegrill/shared'],
  reactStrictMode: true,
};

export default nextConfig;
