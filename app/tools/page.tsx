"use client";

import { useQuery } from "convex/react";
import { useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { ListSkeleton } from "@/components/list-skeleton";
import { PageHeader } from "@/components/page-header";
import { RequestDialog } from "@/components/request-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { Category } from "@/convex/lib/validators";
import { useUserReady } from "@/hooks/use-store-user";
import { availabilityLabel, CATEGORY_LABELS, categoryLabel, conditionLabel } from "@/lib/format";

const ALL = "all";
const filterItems = [
  { value: ALL, label: "All categories" },
  ...Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ value, label })),
];

/** Browse (A2, A5): every tool with availability, filter by category, request to borrow. */
export default function ToolsPage() {
  const { isStored } = useUserReady();
  const [filter, setFilter] = useState<string>(ALL);
  const tools = useQuery(
    api.tools.list,
    isStored ? (filter === ALL ? {} : { category: filter as Category }) : "skip",
  );
  const [requesting, setRequesting] = useState<{ id: Id<"tools">; name: string } | null>(null);

  return (
    <>
      <PageHeader
        title="Browse tools"
        description="Request a tool for the days you need it. The owner approves or declines."
        action={
          <Select items={filterItems} value={filter} onValueChange={(v) => setFilter(v ?? ALL)}>
            <SelectTrigger className="w-48" aria-label="Filter by category">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {filterItems.map((c) => (
                <SelectItem key={c.value} value={c.value}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      />

      {tools === undefined ? (
        <ListSkeleton variant="cards" rows={6} />
      ) : tools.length === 0 ? (
        <EmptyState title={filter === ALL ? "No tools listed yet" : "No tools in this category"}>
          {filter === ALL ? "List one under My listings." : "Try another category."}
        </EmptyState>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {tools.map((tool) => (
            <li key={tool._id}>
              <Card className="h-full">
                <CardHeader>
                  <CardTitle>{tool.name}</CardTitle>
                  <CardDescription>
                    {tool.isMine ? "Your listing" : `Lent by ${tool.ownerFirstName}`}
                    {tool.ownerTrustedLender && (
                      <Badge variant="outline" className="ml-2">
                        Trusted Lender
                      </Badge>
                    )}
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex-1 space-y-3 text-sm">
                  <div className="flex flex-wrap gap-1.5">
                    <Badge variant="secondary">{categoryLabel(tool.category)}</Badge>
                    <Badge variant="outline">{conditionLabel(tool.condition)}</Badge>
                  </div>
                  {tool.description && <p className="text-muted-foreground">{tool.description}</p>}
                </CardContent>
                <CardFooter className="flex items-center justify-between gap-2">
                  <span
                    className={
                      tool.availability.status === "available" ? "text-sm text-primary" : "text-sm text-muted-foreground"
                    }
                  >
                    {availabilityLabel(tool.availability)}
                  </span>
                  {!tool.isMine && (
                    <Button size="sm" onClick={() => setRequesting({ id: tool._id, name: tool.name })}>
                      Request to borrow
                    </Button>
                  )}
                </CardFooter>
              </Card>
            </li>
          ))}
        </ul>
      )}

      {requesting && (
        <RequestDialog
          key={requesting.id}
          open
          onOpenChange={(open) => !open && setRequesting(null)}
          toolId={requesting.id}
          toolName={requesting.name}
        />
      )}
    </>
  );
}
