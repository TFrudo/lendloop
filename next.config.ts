import type { NextConfig } from "next";

// In GitHub Codespaces the browser reaches the dev server on https://<codespace>-3000.app.github.dev,
// which Next.js blocks for dev assets unless allowed here. Outside Codespaces this list is empty.
const codespacesDomain = process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN;

const nextConfig: NextConfig = {
  allowedDevOrigins: codespacesDomain ? [`*.${codespacesDomain}`] : [],
  // Codespaces port forwarding sends Origin "localhost:3000" with X-Forwarded-Host "<codespace>-3000…",
  // which Next's Server Actions CSRF check rejects (Clerk uses a Server Action on sign-out).
  // Allow that one origin, in Codespaces only.
  experimental: {
    serverActions: { allowedOrigins: codespacesDomain ? ["localhost:3000"] : [] },
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
