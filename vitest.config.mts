import { defineConfig } from "vitest/config";

// Convex function tests run in the edge runtime (same as Convex) with convex-test's mock backend.
export default defineConfig({
  test: {
    environment: "edge-runtime",
    include: ["convex/**/*.test.ts"],
    server: { deps: { inline: ["convex-test"] } },
  },
});
