import { Badge } from "@/components/ui/badge";
import { LOAN_STATUS_LABELS } from "@/lib/format";
import type { LoanStatus } from "@/convex/lib/validators";

const VARIANT: Record<LoanStatus, "default" | "secondary" | "outline" | "destructive"> = {
  pending: "outline",
  approved: "default",
  declined: "secondary",
  cancelled: "secondary",
  returned: "secondary",
};

export function StatusBadge({ status, overdue = false }: { status: LoanStatus; overdue?: boolean }) {
  return (
    <span className="inline-flex gap-1">
      <Badge variant={VARIANT[status]}>{LOAN_STATUS_LABELS[status]}</Badge>
      {overdue && <Badge variant="destructive">Overdue</Badge>}
    </span>
  );
}
