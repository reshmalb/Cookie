import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Admin tool — do not fail the build on lint issues during rapid iteration.
  eslint: { ignoreDuringBuilds: true },
  typescript: { ignoreBuildErrors: false },

  async headers() {
    return [
      {
        // This is an authenticated admin tool — never let a CDN/browser cache pages.
        source: "/((?!_next/static|_next/image|favicon.ico).*)",
        headers: [
          { key: "Cache-Control", value: "no-store, no-cache, must-revalidate" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];
  },
};

export default nextConfig;
