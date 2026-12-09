"use client";

import { useMutation, useQuery } from "convex/react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { ActivityLine } from "@/components/activity-line";
import { EmptyState } from "@/components/empty-state";
import { ListSkeleton } from "@/components/list-skeleton";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/convex/_generated/api";
import type { FunctionReturnType } from "convex/server";
import { useUserReady } from "@/hooks/use-store-user";
import { errorMessage, formatRange } from "@/lib/format";

type Loan = FunctionReturnType<typeof api.loans.incoming>[number];

/** Incoming requests (A3, A4, A6, N7): approve/decline, mark returned. Updates live. */
export default function IncomingPage() {
  const { isStored } = useUserReady();
  const loans = useQuery(api.loans.incoming, isStored ? {} : "skip");
  const approve = useMutation(api.loans.approve);
  const decline = useMutation(api.loans.decline);
  const markReturned = useMutation(api.loans.markReturned);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function act(loan: Loan, action: () => Promise<unknown>, done: string) {
    setBusyId(loan._id);
    try {
      await action();
      toast.success(done);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  if (loans === undefined) {
    return (
      <>
        <PageHeader title="Incoming requests" description="Requests to borrow your tools." />
        <ListSkeleton rows={4} />
      </>
    );
  }

  const pending = loans.filter((l) => l.status === "pending");
  const active = loans.filter((l) => l.status === "approved");
  const history = loans.filter((l) => l.status !== "pending" && l.status !== "approved");

  return (
    <div className="space-y-8">
      <PageHeader title="Incoming requests" description="Requests to borrow your tools." />

      <Section title="Pending" empty="No requests waiting for you." loans={pending}>
        {(loan) => (
          <span className="space-x-2">
            <Button
              size="sm"
              disabled={busyId === loan._id}
              onClick={() => act(loan, () => approve({ loanId: loan._id }), `Approved: ${loan.toolName}`)}
            >
              Approve
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busyId === loan._id}
              onClick={() => act(loan, () => decline({ loanId: loan._id }), `Declined: ${loan.toolName}`)}
            >
              Decline
            </Button>
          </span>
        )}
      </Section>

      <Section title="Active loans" empty="Nothing lent out right now." loans={active}>
        {(loan) => (
          <Button
            size="sm"
            variant="outline"
            disabled={busyId === loan._id}
            onClick={() => act(loan, () => markReturned({ loanId: loan._id }), `Returned: ${loan.toolName}`)}
          >
            Mark returned
          </Button>
        )}
      </Section>

      <Section title="History" empty="No past requests yet." loans={history} />
    </div>
  );
}

function Section({
  title,
  empty,
  loans,
  children,
}: {
  title: string;
  empty: string;
  loans: Loan[];
  children?: (loan: Loan) => ReactNode;
}) {
  return (
    <section>
      <h2 className="mb-3 text-lg font-medium">
        {title} <span className="text-muted-foreground">({loans.length})</span>
      </h2>
      {loans.length === 0 ? (
        <EmptyState title={empty} />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Tool</TableHead>
              <TableHead>Borrower</TableHead>
              <TableHead>Dates</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Activity</TableHead>
              {children && <TableHead className="text-right">Actions</TableHead>}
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
                {children && <TableCell className="text-right">{children(loan)}</TableCell>}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}
