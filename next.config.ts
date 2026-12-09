import type { NextConfig } from "next";

// In GitHub Codespaces the browser reaches the dev server on https://<codespace>-3000.app.github.dev,
// which Next.js blocks for dev assets unless allowed here. Outside Codespaces this list is empty.
const codespacesDomain = process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN;

const nextConfig: NextConfig = {
  allowedDevOrigins: codespacesDomain ? [`*.${codespacesDomain}`] : [],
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
