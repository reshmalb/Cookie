import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Admin tool — do not fail the build on lint/type issues during rapid iteration.
  eslint: { ignoreDuringBuilds: true },
  typescript: { ignoreBuildErrors: false },
};

export default nextConfig;
