"use client";

import { useMutation } from "convex/react";
import { useState } from "react";
import type { DateRange } from "react-day-picker";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { todayUTC } from "@/convex/lib/dates";
import { loanLengthDays, MAX_LOAN_DAYS } from "@/convex/lib/rules";
import { errorMessage, formatRange } from "@/lib/format";

/** Calendar Date (picked as a local calendar day) → "YYYY-MM-DD". */
function toISO(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "YYYY-MM-DD" → a local Date on that calendar day (for the calendar's disabled range). */
function fromISO(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** Request to borrow: pick a date range (today in UTC or later, up to 14 days). The server re-checks everything. */
export function RequestDialog({
  open,
  onOpenChange,
  toolId,
  toolName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  toolId: Id<"tools">;
  toolName: string;
}) {
  const request = useMutation(api.loans.request);
  const [range, setRange] = useState<DateRange | undefined>();
  const [busy, setBusy] = useState(false);

  const startDate = range?.from ? toISO(range.from) : undefined;
  const endDate = range?.to ? toISO(range.to) : startDate;
  const tooLong = !!startDate && !!endDate && loanLengthDays({ startDate, endDate }) > MAX_LOAN_DAYS;

  async function submit() {
    if (!startDate || !endDate) return;
    setBusy(true);
    try {
      await request({ toolId, startDate, endDate });
      toast.success(`Request sent for ${toolName}`);
      setRange(undefined);
      onOpenChange(false);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-fit">
        <DialogHeader>
          <DialogTitle>Borrow {toolName}</DialogTitle>
          <DialogDescription>Pick the first and last day (up to {MAX_LOAN_DAYS} days).</DialogDescription>
        </DialogHeader>
        <Calendar
          mode="range"
          selected={range}
          onSelect={setRange}
          disabled={{ before: fromISO(todayUTC()) }}
          className="mx-auto rounded-lg border"
        />
        <p className="min-h-5 text-sm" aria-live="polite">
          {tooLong ? (
            <span className="text-destructive">That is more than {MAX_LOAN_DAYS} days.</span>
          ) : startDate && endDate ? (
            formatRange(startDate, endDate)
          ) : (
            <span className="text-muted-foreground">No dates picked yet</span>
          )}
        </p>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy || !startDate || tooLong}>
            Send request
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
