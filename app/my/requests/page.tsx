"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { ActivityLine } from "@/components/activity-line";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState } from "@/components/empty-state";
import { ListSkeleton } from "@/components/list-skeleton";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useUserReady } from "@/hooks/use-store-user";
import { formatRange } from "@/lib/format";

/** My requests (A6, N7): tools I asked to borrow, their status and the latest notification. */
export default function MyRequestsPage() {
  const { isStored } = useUserReady();
  const loans = useQuery(api.loans.myRequests, isStored ? {} : "skip");
  const cancel = useMutation(api.loans.cancel);
  const [cancelling, setCancelling] = useState<{ id: Id<"loans">; name: string } | null>(null);

  return (
    <>
      <PageHeader title="My requests" description="Tools you asked to borrow." />

      {loans === undefined ? (
        <ListSkeleton rows={4} />
      ) : loans.length === 0 ? (
        <EmptyState title="No requests yet">Find something to borrow under Browse.</EmptyState>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Tool</TableHead>
              <TableHead>Owner</TableHead>
              <TableHead>Dates</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Activity</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loans.map((loan) => (
              <TableRow key={loan._id}>
                <TableCell className="font-medium">{loan.toolName}</TableCell>
                <TableCell>{loan.otherFirstName}</TableCell>
                <TableCell>{formatRange(loan.startDate, loan.endDate)}</TableCell>
                <TableCell>
                  <StatusBadge status={loan.status} overdue={loan.isOverdue} />
                </TableCell>
                <TableCell>
                  <ActivityLine activity={loan.lastAutomation} />
                </TableCell>
                <TableCell className="text-right">
                  {loan.status === "pending" && (
                    <Button size="sm" variant="outline" onClick={() => setCancelling({ id: loan._id, name: loan.toolName })}>
                      Cancel
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <ConfirmDialog
        open={cancelling !== null}
        onOpenChange={(open) => !open && setCancelling(null)}
        title={`Cancel your request for ${cancelling?.name ?? "this tool"}?`}
        description="The owner will be told you no longer need it."
        confirmLabel="Cancel request"
        successMessage="Request cancelled"
        onConfirm={() => cancel({ loanId: cancelling!.id })}
      />
    </>
  );
}
