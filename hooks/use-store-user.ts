"use client";

import { useConvexAuth, useMutation } from "convex/react";
import { createContext, createElement, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "@/convex/_generated/api";

type UserReady = { isLoading: boolean; isStored: boolean };

const UserReadyContext = createContext<UserReady>({ isLoading: true, isStored: false });

/**
 * After sign-in, make sure the caller has a users row in Convex (users.store), once per session.
 * Pages read useUserReady() and only run signed-in queries once isStored is true.
 */
export function StoreUserProvider({ children }: { children: ReactNode }) {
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

  const value = { isLoading: isLoading || (isAuthenticated && !stored), isStored: isAuthenticated && stored };
  return createElement(UserReadyContext.Provider, { value }, children);
}

export function useUserReady(): UserReady {
  return useContext(UserReadyContext);
}
