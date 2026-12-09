"use client";

import { useConvexAuth, useMutation } from "convex/react";
import { useEffect, useState } from "react";
import { api } from "@/convex/_generated/api";

/**
 * After sign-in, make sure the caller has a users row in Convex (users.store).
 * Returns true once the row exists, so pages can wait before running userQuery functions.
 */
export function useStoreUser(): { isLoading: boolean; isStored: boolean } {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const store = useMutation(api.users.store);
  const [stored, setStored] = useState(false);

  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    store()
      .then(() => !cancelled && setStored(true))
      .catch((err) => console.error("users.store failed", err));
    return () => {
      cancelled = true;
      setStored(false);
    };
  }, [isAuthenticated, store]);

  return { isLoading: isLoading || (isAuthenticated && !stored), isStored: isAuthenticated && stored };
}
