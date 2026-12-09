"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState } from "@/components/empty-state";
import { ListSkeleton } from "@/components/list-skeleton";
import { PageHeader } from "@/components/page-header";
import { ToolFormDialog, type ToolValues } from "@/components/tool-form";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useUserReady } from "@/hooks/use-store-user";
import { availabilityLabel, categoryLabel, conditionLabel } from "@/lib/format";

/** My listings (A1, R4): add, edit, delete own tools. The server enforces "own tools only". */
export default function MyListingsPage() {
  const { isStored } = useUserReady();
  const tools = useQuery(api.tools.mine, isStored ? {} : "skip");
  const remove = useMutation(api.tools.remove);

  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<{ id: Id<"tools">; values: ToolValues } | null>(null);
  const [deleting, setDeleting] = useState<{ id: Id<"tools">; name: string } | null>(null);

  return (
    <>
      <PageHeader
        title="My listings"
        description="Tools you lend to neighbours."
        action={<Button onClick={() => setAdding(true)}>List a tool</Button>}
      />

      {tools === undefined ? (
        <ListSkeleton rows={4} />
      ) : tools.length === 0 ? (
        <EmptyState title="You haven't listed any tools yet">
          <Button className="mt-2" variant="outline" onClick={() => setAdding(true)}>
            List your first tool
          </Button>
        </EmptyState>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Category</TableHead>
              <TableHead>Condition</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tools.map((tool) => (
              <TableRow key={tool._id}>
                <TableCell className="font-medium">{tool.name}</TableCell>
                <TableCell>{categoryLabel(tool.category)}</TableCell>
                <TableCell>{conditionLabel(tool.condition)}</TableCell>
                <TableCell>{availabilityLabel(tool.availability)}</TableCell>
                <TableCell className="space-x-2 text-right">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setEditing({
                        id: tool._id,
                        values: {
                          name: tool.name,
                          category: tool.category,
                          condition: tool.condition,
                          description: tool.description,
                        },
                      })
                    }
                  >
                    Edit
                  </Button>
                  {/* Disabled while lent out or booked (see Status). Cosmetic: the server refuses too (lib/tools.ts). */}
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={tool.availability.status !== "available"}
                    onClick={() => setDeleting({ id: tool._id, name: tool.name })}
                  >
                    Delete
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <ToolFormDialog open={adding} onOpenChange={setAdding} />
      {editing && (
        <ToolFormDialog
          key={editing.id}
          open
          onOpenChange={(open) => !open && setEditing(null)}
          toolId={editing.id}
          initial={editing.values}
        />
      )}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete ${deleting?.name ?? "listing"}?`}
        description="Open requests for it will be declined. You can't delete a tool that is lent out or booked."
        confirmLabel="Delete"
        successMessage="Listing deleted"
        onConfirm={() => remove({ toolId: deleting!.id })}
      />
    </>
  );
}
