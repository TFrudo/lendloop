import { timeAgo } from "@/lib/format";

type Activity = {
  kind: "request_notification" | "overdue_reminder" | "workflow_error";
  status: "sent" | "failed";
  at: number;
} | null;

const TEXT = {
  request_notification: { sent: "Notified", failed: "Notification failed" },
  overdue_reminder: { sent: "Reminder sent", failed: "Reminder failed" },
  workflow_error: { sent: "Automation ran", failed: "Automation error" },
} as const;

/** N7: latest automation event for a loan, e.g. "Reminder sent 2 days ago". */
export function ActivityLine({ activity }: { activity: Activity }) {
  if (!activity) return <span className="text-xs text-muted-foreground">No notifications yet</span>;
  const failed = activity.status === "failed";
  return (
    <span className={failed ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
      {TEXT[activity.kind][activity.status]} {timeAgo(activity.at)}
    </span>
  );
}
