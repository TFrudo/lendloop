import { v, type Infer } from "convex/values";

// Shared literal types. One place for every allowed value, used by the schema,
// function args/returns and the UI (labels).

export const category = v.union(
  v.literal("power_tools"),
  v.literal("hand_tools"),
  v.literal("garden"),
  v.literal("kitchen"),
  v.literal("camping"),
  v.literal("cleaning"),
  v.literal("other"),
);

export const condition = v.union(v.literal("like_new"), v.literal("good"), v.literal("fair"), v.literal("worn"));

export const loanStatus = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("declined"),
  v.literal("cancelled"),
  v.literal("returned"),
);

export const role = v.union(v.literal("user"), v.literal("admin"));

export const outboxType = v.union(
  v.literal("loan.requested"),
  v.literal("loan.approved"),
  v.literal("loan.declined"),
  v.literal("loan.cancelled"),
  v.literal("loan.returned"),
);

export const outboxStatus = v.union(v.literal("pending"), v.literal("delivered"), v.literal("failed"));

export const automationKind = v.union(
  v.literal("request_notification"),
  v.literal("overdue_reminder"),
  v.literal("workflow_error"),
);

export const automationStatus = v.union(v.literal("sent"), v.literal("failed"));

export type Category = Infer<typeof category>;
export type Condition = Infer<typeof condition>;
export type LoanStatus = Infer<typeof loanStatus>;
export type Role = Infer<typeof role>;
export type OutboxType = Infer<typeof outboxType>;
export type AutomationKind = Infer<typeof automationKind>;
export type AutomationStatus = Infer<typeof automationStatus>;

// UI labels. Record<…> makes the compiler flag a missing label when a value is added.

export const CATEGORY_LABELS: Record<Category, string> = {
  power_tools: "Power tools",
  hand_tools: "Hand tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
  cleaning: "Cleaning",
  other: "Other",
};

export const CONDITION_LABELS: Record<Condition, string> = {
  like_new: "Like new",
  good: "Good",
  fair: "Fair",
  worn: "Worn",
};

export const LOAN_STATUS_LABELS: Record<LoanStatus, string> = {
  pending: "Pending",
  approved: "Approved",
  declined: "Declined",
  cancelled: "Cancelled",
  returned: "Returned",
};

// Return shape of rules.availabilityFor (used in query `returns` validators).
export const availability = v.union(
  v.object({ status: v.literal("available") }),
  v.object({ status: v.literal("on_loan"), until: v.string() }),
  v.object({ status: v.literal("booked"), from: v.string() }),
);
