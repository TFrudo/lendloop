// HMAC-SHA256 request signing, same scheme both directions (PLAN.md §2.8).
//
//   headers:  X-LendLoop-Timestamp: <unix seconds>
//             X-LendLoop-Signature: sha256=<hex>
//   signed:   "<timestamp>\n<METHOD>\n<path+query>\n<raw body or empty string>"
//
// The receiver rejects a timestamp more than 300 s away (replay window) and compares in constant time.
// Web Crypto only (crypto.subtle), so it runs in Convex queries, mutations, actions and HTTP actions.

export const TIMESTAMP_HEADER = "X-LendLoop-Timestamp";
export const SIGNATURE_HEADER = "X-LendLoop-Signature";
export const MAX_SKEW_SECONDS = 300;

const encoder = new TextEncoder();

function signedString(timestamp: string, method: string, path: string, body: string): string {
  return `${timestamp}\n${method.toUpperCase()}\n${path}\n${body}`;
}

async function hmacHex(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(data));
  return Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** "sha256=<hex>" for this request. */
export async function sign(secret: string, timestamp: string, method: string, path: string, body: string): Promise<string> {
  return `sha256=${await hmacHex(secret, signedString(timestamp, method, path, body))}`;
}

/** Compare two strings without stopping at the first difference (no timing hint for attackers). */
export function constantTimeEqual(a: string, b: string): boolean {
  const x = encoder.encode(a);
  const y = encoder.encode(b);
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export async function verify(args: {
  secret: string;
  timestamp: string | null;
  signature: string | null;
  method: string;
  path: string;
  body: string;
  nowSeconds?: number;
}): Promise<boolean> {
  const { secret, timestamp, signature, method, path, body } = args;
  if (!secret || !timestamp || !signature || !/^\d{1,12}$/.test(timestamp)) return false;
  const now = args.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - Number(timestamp)) > MAX_SKEW_SECONDS) return false;
  const expected = await sign(secret, timestamp, method, path, body);
  return constantTimeEqual(expected, signature);
}
