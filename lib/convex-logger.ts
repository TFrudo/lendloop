import type { ConvexReactClientOptions } from "convex/react";

// convex doesn't export its Logger type; take it from the client options (logger?: Logger | boolean).
type Logger = Exclude<NonNullable<ConvexReactClientOptions["logger"]>, boolean>;

/**
 * The Convex client logs every failed mutation/action with console.error, including expected
 * business-rule refusals (ConvexError, e.g. "This tool is lent out…"). Our UI already catches
 * those and shows them as a toast, so they are not errors worth logging.
 *
 * This logger drops ONLY lines for a mutation/action ("[CONVEX M(…)]" / "[CONVEX A(…)]") that
 * failed with a ConvexError. Everything else — unexpected server errors, query errors,
 * warnings, function console.log lines — still goes to the console.
 */
const EXPECTED_REFUSAL = /^\[CONVEX [MA]\([^)]*\)\][\s\S]*\bConvexError\b/;

export function isExpectedRefusal(args: unknown[]): boolean {
  return typeof args[0] === "string" && EXPECTED_REFUSAL.test(args[0]);
}

export const convexLogger: Logger = {
  logVerbose: () => {},
  log: (...args) => console.log(...args),
  warn: (...args) => console.warn(...args),
  error: (...args) => {
    if (isExpectedRefusal(args)) return;
    console.error(...args);
  },
};
