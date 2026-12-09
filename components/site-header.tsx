"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Show, SignInButton, UserButton } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import { useUserReady } from "@/hooks/use-store-user";
import { cn } from "@/lib/utils";

function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  const pathname = usePathname();
  const active = pathname === href || pathname.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground",
        active && "bg-muted font-medium text-foreground",
      )}
    >
      {children}
    </Link>
  );
}

/** Links for signed-in users. The Admin link is cosmetic: admin pages are protected by Convex. */
function SignedInNav() {
  const { isStored } = useUserReady();
  const me = useQuery(api.users.me, isStored ? {} : "skip");
  const incoming = useQuery(api.loans.incoming, isStored ? {} : "skip");
  const pending = incoming?.filter((l) => l.status === "pending").length ?? 0;

  return (
    <nav className="flex flex-wrap items-center gap-1" aria-label="Main">
      <NavLink href="/tools">Browse</NavLink>
      <NavLink href="/my/listings">My listings</NavLink>
      <NavLink href="/my/requests">My requests</NavLink>
      <NavLink href="/my/incoming">
        Incoming
        {pending > 0 && (
          <Badge className="h-5 min-w-5 px-1.5" aria-label={`${pending} pending`}>
            {pending}
          </Badge>
        )}
      </NavLink>
      {me?.role === "admin" && <NavLink href="/admin">Admin</NavLink>}
    </nav>
  );
}

export function SiteHeader() {
  return (
    <header className="border-b">
      <div className="mx-auto flex min-h-14 max-w-[1100px] flex-wrap items-center justify-between gap-2 px-4 py-2">
        <div className="flex flex-wrap items-center gap-4">
          <Link href="/" className="text-lg font-semibold tracking-tight">
            LendLoop
          </Link>
          <Show when="signed-in">
            <SignedInNav />
          </Show>
        </div>
        <Show when="signed-out">
          <SignInButton mode="modal">
            <Button size="sm">Sign in</Button>
          </SignInButton>
        </Show>
        <Show when="signed-in">
          <UserButton />
        </Show>
      </div>
    </header>
  );
}
