"use client";

import Link from "next/link";
import { Show, SignInButton } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import { EmptyState } from "@/components/empty-state";
import { ListSkeleton } from "@/components/list-skeleton";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import { categoryLabel } from "@/lib/format";

/** Public page (P1–P3): name, tagline, and tools free today — name + category only. */
export default function Home() {
  const tools = useQuery(api.tools.listPublic, {});

  return (
    <div className="space-y-10">
      <section className="space-y-4 py-6">
        <h1 className="text-4xl font-semibold tracking-tight">LendLoop</h1>
        <p className="text-lg text-muted-foreground">Borrow what you need. Lend what you don&apos;t.</p>
        <Show when="signed-out">
          <SignInButton mode="modal">
            <Button size="lg">Sign in to lend or borrow</Button>
          </SignInButton>
        </Show>
        <Show when="signed-in">
          <Link href="/tools" className={buttonVariants({ size: "lg" })}>
            Browse tools
          </Link>
        </Show>
      </section>

      <section>
        <h2 className="mb-4 text-lg font-medium">Available now</h2>
        {tools === undefined ? (
          <ListSkeleton variant="cards" rows={6} />
        ) : tools.length === 0 ? (
          <EmptyState title="No tools available right now">Sign in and be the first to list one.</EmptyState>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {tools.map((tool) => (
              <li key={tool._id}>
                <Card size="sm">
                  <CardHeader>
                    <CardTitle>{tool.name}</CardTitle>
                    <div>
                      <Badge variant="secondary">{categoryLabel(tool.category)}</Badge>
                    </div>
                  </CardHeader>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
