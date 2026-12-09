import type { AuthConfig } from "convex/server";

// Convex trusts JWTs issued by our Clerk instance (Clerk → Convex integration).
// CLERK_FRONTEND_API_URL is set in the Convex env by `npm run setup`.
export default {
  providers: [
    {
      domain: process.env.CLERK_FRONTEND_API_URL!,
      applicationID: "convex",
    },
  ],
} satisfies AuthConfig;
