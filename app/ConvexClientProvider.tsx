"use client";

import { useAuth } from "@clerk/nextjs";
import { ConvexReactClient } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import type { ReactNode } from "react";
import { StoreUserProvider } from "@/hooks/use-store-user";
import { convexLogger } from "@/lib/convex-logger";

const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
if (!convexUrl) {
  throw new Error("NEXT_PUBLIC_CONVEX_URL is not set. Run `npx convex dev` first.");
}
// Custom logger: expected refusals (ConvexError from a mutation) are shown as toasts, not logged as errors.
const convex = new ConvexReactClient(convexUrl, { logger: convexLogger });

// Passes the Clerk session token to Convex so every query/mutation knows who is calling.
export function ConvexClientProvider({ children }: { children: ReactNode }) {
  return (
    <ConvexProviderWithClerk client={convex} useAuth={useAuth}>
      <StoreUserProvider>{children}</StoreUserProvider>
    </ConvexProviderWithClerk>
  );
}
