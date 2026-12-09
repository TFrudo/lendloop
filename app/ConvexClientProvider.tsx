"use client";

import { useAuth } from "@clerk/nextjs";
import { ConvexReactClient } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import type { ReactNode } from "react";
import { useStoreUser } from "@/hooks/use-store-user";

const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
if (!convexUrl) {
  throw new Error("NEXT_PUBLIC_CONVEX_URL is not set. Run `npx convex dev` first.");
}
const convex = new ConvexReactClient(convexUrl);

// Passes the Clerk session token to Convex so every query/mutation knows who is calling.
export function ConvexClientProvider({ children }: { children: ReactNode }) {
  return (
    <ConvexProviderWithClerk client={convex} useAuth={useAuth}>
      <StoreUser />
      {children}
    </ConvexProviderWithClerk>
  );
}

// Creates the caller's users row once after sign-in (see hooks/use-store-user.ts).
function StoreUser() {
  useStoreUser();
  return null;
}
