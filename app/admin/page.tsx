"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState } from "@/components/empty-state";
import { ListSkeleton } from "@/components/list-skeleton";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { LoanStatus } from "@/convex/lib/validators";
import { useUserReady } from "@/hooks/use-store-user";
import { availabilityLabel, categoryLabel, errorMessage, formatRange, LOAN_STATUS_LABELS, timeAgo } from "@/lib/format";

/**
 * Admin (R1–R3, N6). The role check here only decides what to render;
 * every admin function is adminQuery/adminMutation, so the server returns FORBIDDEN to non-admins.
 */
export default function AdminPage() {
  const { isStored } = useUserReady();
  const me = useQuery(api.users.me, isStored ? {} : "skip");

  if (me === undefined) return <ListSkeleton rows={5} />;
  if (me.role !== "admin") {
    return (
      <EmptyState title="Not allowed">This page is for LendLoop admins only.</EmptyState>
    );
  }

  return (
    <>
      <PageHeader title="Admin" description="Listings, loans, lenders and automation health." />
      <Tabs defaultValue="listings">
        <TabsList>
          <TabsTrigger value="listings">Listings</TabsTrigger>
          <TabsTrigger value="loans">Loans</TabsTrigger>
          <TabsTrigger value="users">Users</TabsTrigger>
          <TabsTrigger value="automation">Automation</TabsTrigger>
        </TabsList>
        <TabsContent value="listings" className="pt-4">
          <ListingsTab />
        </TabsContent>
        <TabsContent value="loans" className="pt-4">
          <LoansTab />
        </TabsContent>
        <TabsContent value="users" className="pt-4">
          <UsersTab />
        </TabsContent>
        <TabsContent value="automation" className="pt-4">
          <AutomationTab />
        </TabsContent>
      </Tabs>
    </>
  );
}

function ListingsTab() {
  const tools = useQuery(api.admin.allTools, {});
  const removeTool = useMutation(api.admin.removeTool);
  const [removing, setRemoving] = useState<{ id: Id<"tools">; name: string } | null>(null);

  if (tools === undefined) return <ListSkeleton rows={4} />;
  if (tools.length === 0) return <EmptyState title="No listings yet" />;
  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Category</TableHead>
            <TableHead>Owner</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {tools.map((tool) => (
            <TableRow key={tool._id} className={tool.removedAt ? "text-muted-foreground" : undefined}>
              <TableCell className="font-medium">{tool.name}</TableCell>
              <TableCell>{categoryLabel(tool.category)}</TableCell>
              <TableCell>{tool.ownerFirstName}</TableCell>
              <TableCell>
                {tool.removedAt ? `Removed ${timeAgo(tool.removedAt)}` : availabilityLabel(tool.availability)}
              </TableCell>
              <TableCell className="text-right">
                {!tool.removedAt && (
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={tool.availability.status !== "available"}
                    onClick={() => setRemoving({ id: tool._id, name: tool.name })}
                  >
                    Remove
                  </Button>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={`Remove ${removing?.name ?? "listing"}?`}
        description="The listing is hidden for everyone and open requests are declined. The record is kept for the audit trail."
        confirmLabel="Remove"
        successMessage="Listing removed"
        onConfirm={() => removeTool({ toolId: removing!.id })}
      />
    </>
  );
}

const ALL = "all";
const statusItems = [
  { value: ALL, label: "All statuses" },
  ...Object.entries(LOAN_STATUS_LABELS).map(([value, label]) => ({ value, label })),
];

function LoansTab() {
  const [status, setStatus] = useState<string>(ALL);
  const loans = useQuery(api.admin.allLoans, status === ALL ? {} : { status: status as LoanStatus });

  return (
    <div className="space-y-4">
      <Select items={statusItems} value={status} onValueChange={(v) => setStatus(v ?? ALL)}>
        <SelectTrigger className="w-48" aria-label="Filter by status">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {statusItems.map((s) => (
            <SelectItem key={s.value} value={s.value}>
              {s.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {loans === undefined ? (
        <ListSkeleton rows={4} />
      ) : loans.length === 0 ? (
        <EmptyState title="No loans with this status" />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Tool</TableHead>
              <TableHead>Owner</TableHead>
              <TableHead>Borrower</TableHead>
              <TableHead>Dates</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loans.map((loan) => (
              <TableRow key={loan._id}>
                <TableCell className="font-medium">{loan.toolName}</TableCell>
                <TableCell>{loan.ownerFirstName}</TableCell>
                <TableCell>{loan.borrowerFirstName}</TableCell>
                <TableCell>{formatRange(loan.startDate, loan.endDate)}</TableCell>
                <TableCell>
                  <StatusBadge status={loan.status} overdue={loan.isOverdue} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

function UsersTab() {
  const users = useQuery(api.admin.users, {});
  const setTrusted = useMutation(api.admin.setTrustedLender);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function toggle(userId: Id<"users">, trusted: boolean) {
    setBusyId(userId);
    try {
      await setTrusted({ userId, trusted });
      toast.success(trusted ? "Marked as Trusted Lender" : "Trusted Lender removed");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  if (users === undefined) return <ListSkeleton rows={4} />;
  if (users.length === 0) return <EmptyState title="No users yet" />;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>First name</TableHead>
          <TableHead>Role</TableHead>
          <TableHead>Trusted Lender</TableHead>
          <TableHead className="text-right">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {users.map((user) => (
          <TableRow key={user._id}>
            <TableCell className="font-medium">{user.firstName}</TableCell>
            <TableCell>{user.role === "admin" ? <Badge>Admin</Badge> : "User"}</TableCell>
            <TableCell>{user.trustedLender ? <Badge variant="outline">Trusted Lender</Badge> : "—"}</TableCell>
            <TableCell className="text-right">
              <Button
                size="sm"
                variant="outline"
                disabled={busyId === user._id}
                aria-pressed={user.trustedLender}
                onClick={() => toggle(user._id, !user.trustedLender)}
              >
                {user.trustedLender ? "Remove Trusted Lender" : "Mark Trusted Lender"}
              </Button>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function AutomationTab() {
  const failed = useQuery(api.admin.failedAutomation, {});
  const retry = useMutation(api.admin.retryOutbox);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function retryRow(outboxId: Id<"outbox">) {
    setBusyId(outboxId);
    try {
      await retry({ outboxId });
      toast.success("Queued for another try");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  if (failed === undefined) return <ListSkeleton rows={4} />;
  return (
    <div className="space-y-8">
      <section>
        <h2 className="mb-1 text-lg font-medium">Undelivered notifications</h2>
        <p className="mb-3 text-sm text-muted-foreground">
          Loan events that n8n did not accept after all retries. Retry keeps the same event id, so n8n won&apos;t send twice.
        </p>
        {failed.outbox.length === 0 ? (
          <EmptyState title="All notifications delivered" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Event</TableHead>
                <TableHead>Attempts</TableHead>
                <TableHead>Last error</TableHead>
                <TableHead>Created</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {failed.outbox.map((row) => (
                <TableRow key={row._id}>
                  <TableCell className="font-mono text-xs">{row.type}</TableCell>
                  <TableCell>{row.attempts}</TableCell>
                  <TableCell className="max-w-64 truncate">{row.lastError ?? "—"}</TableCell>
                  <TableCell>{timeAgo(row._creationTime)}</TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="outline" disabled={busyId === row._id} onClick={() => retryRow(row._id)}>
                      Retry
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>

      <section>
        <h2 className="mb-1 text-lg font-medium">Failed workflow runs</h2>
        <p className="mb-3 text-sm text-muted-foreground">Reported by n8n (reminder or notification failures, workflow errors).</p>
        {failed.events.length === 0 ? (
          <EmptyState title="No failed runs" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Workflow</TableHead>
                <TableHead>Kind</TableHead>
                <TableHead>Execution</TableHead>
                <TableHead>Detail</TableHead>
                <TableHead>When</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {failed.events.map((e) => (
                <TableRow key={e._id}>
                  <TableCell>{e.workflow}</TableCell>
                  <TableCell className="font-mono text-xs">{e.kind}</TableCell>
                  <TableCell className="font-mono text-xs">{e.executionId}</TableCell>
                  <TableCell className="max-w-64 truncate">{e.detail ?? "—"}</TableCell>
                  <TableCell>{timeAgo(e.at)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
    </div>
  );
}
