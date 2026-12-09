// HTTP endpoints for n8n (PLAN.md §2.8). Every request is HMAC-verified FIRST; the handlers
// then call internal functions only.

import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verify } from "./lib/hmac";
import { automationKind, automationStatus, type AutomationKind, type AutomationStatus } from "./lib/validators";

// Allowed values, read from the same validators the schema uses (one source of truth).
const KINDS: readonly string[] = automationKind.members.map((m) => m.value);
const STATUSES: readonly string[] = automationStatus.members.map((m) => m.value);

const http = httpRouter();

const json = (status: number, body: unknown) => Response.json(body, { status });

/** Verify the n8n → Convex signature over the raw body. */
async function isSigned(request: Request, rawBody: string): Promise<boolean> {
  const url = new URL(request.url);
  return verify({
    secret: process.env.HMAC_SECRET_N8N_TO_CONVEX ?? "",
    timestamp: request.headers.get(TIMESTAMP_HEADER),
    signature: request.headers.get(SIGNATURE_HEADER),
    method: request.method,
    path: url.pathname + url.search,
    body: rawBody,
  });
}

const isStr = (x: unknown, max: number): x is string => typeof x === "string" && x.length > 0 && x.length <= max;

/** Parse and check the write-back body by hand, so a bad body is a clean 400 (not a 500). */
function parseWriteBack(raw: string) {
  let b: Record<string, unknown>;
  try {
    b = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof b !== "object" || b === null) return null;
  if (!isStr(b.idempotencyKey, 200) || !isStr(b.workflow, 100) || !isStr(b.executionId, 100)) return null;
  if (typeof b.kind !== "string" || !KINDS.includes(b.kind)) return null;
  if (typeof b.status !== "string" || !STATUSES.includes(b.status)) return null;
  if (b.loanId != null && !isStr(b.loanId, 100)) return null;
  if (b.detail != null && typeof b.detail !== "string") return null;
  return {
    idempotencyKey: b.idempotencyKey,
    kind: b.kind as AutomationKind,
    status: b.status as AutomationStatus,
    workflow: b.workflow,
    executionId: b.executionId,
    loanId: (b.loanId as string | null | undefined) ?? undefined,
    detail: (b.detail as string | null | undefined) ?? undefined,
  };
}

/** n8n's daily overdue run asks which borrowers to remind today. */
http.route({
  path: "/n8n/overdue-loans",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    if (!(await isSigned(request, ""))) return json(401, { error: "invalid signature" });
    return json(200, await ctx.runQuery(internal.automation.overdueLoans, {}));
  }),
});

/** n8n reports what it did for a loan (or a workflow error). Idempotent on idempotencyKey. */
http.route({
  path: "/n8n/automation-events",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const raw = await request.text();
    if (!(await isSigned(request, raw))) return json(401, { error: "invalid signature" });
    const body = parseWriteBack(raw);
    if (!body) return json(400, { error: "invalid body" });
    const result = await ctx.runMutation(internal.automation.record, body);
    if (result === "invalid") return json(400, { error: "unknown loanId" });
    return result === "created" ? json(201, { result }) : json(200, { result });
  }),
});

export default http;
