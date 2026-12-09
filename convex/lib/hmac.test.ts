import { describe, expect, test } from "vitest";
import { constantTimeEqual, sign, verify } from "./hmac";

const secret = "test-secret-not-real";
const path = "/n8n/automation-events";
const body = JSON.stringify({ idempotencyKey: "notify:abc", tool: "Säge — café" });
const now = 1_796_850_000;
const ts = String(now);

describe("hmac sign/verify", () => {
  test("known vector: matches Node's createHmac (what n8n's Code node uses)", async () => {
    // node -e 'console.log(require("crypto").createHmac("sha256","k").update("1\nPOST\n/p\n{}").digest("hex"))'
    expect(await sign("k", "1", "POST", "/p", "{}")).toBe(
      "sha256=3c8c0c4e4ea8ba09479f7086f99383df21739b8f4cf29673fc466025d45f5176",
    );
    expect(await sign("k", "1", "post", "/p", "{}")).toBe(await sign("k", "1", "POST", "/p", "{}")); // method upper-cased
  });

  test("valid signature passes", async () => {
    const signature = await sign(secret, ts, "POST", path, body);
    expect(await verify({ secret, timestamp: ts, signature, method: "POST", path, body, nowSeconds: now })).toBe(true);
  });

  test("wrong secret fails", async () => {
    const signature = await sign("other-secret", ts, "POST", path, body);
    expect(await verify({ secret, timestamp: ts, signature, method: "POST", path, body, nowSeconds: now })).toBe(false);
  });

  test("tampered body, path or method fails", async () => {
    const signature = await sign(secret, ts, "POST", path, body);
    const base = { secret, timestamp: ts, signature, method: "POST", path, body, nowSeconds: now };
    expect(await verify({ ...base, body: body.replace("abc", "abd") })).toBe(false);
    expect(await verify({ ...base, path: "/n8n/overdue-loans" })).toBe(false);
    expect(await verify({ ...base, method: "GET" })).toBe(false);
  });

  test("old or future timestamp (> 300 s) fails, edge of window passes", async () => {
    const signature = await sign(secret, ts, "POST", path, body);
    const base = { secret, timestamp: ts, signature, method: "POST", path, body };
    expect(await verify({ ...base, nowSeconds: now + 301 })).toBe(false);
    expect(await verify({ ...base, nowSeconds: now - 301 })).toBe(false);
    expect(await verify({ ...base, nowSeconds: now + 300 })).toBe(true);
  });

  test("missing or malformed headers fail", async () => {
    const signature = await sign(secret, ts, "POST", path, body);
    const base = { secret, timestamp: ts, signature, method: "POST", path, body, nowSeconds: now };
    expect(await verify({ ...base, timestamp: null })).toBe(false);
    expect(await verify({ ...base, signature: null })).toBe(false);
    expect(await verify({ ...base, timestamp: "12abc" })).toBe(false);
    expect(await verify({ ...base, signature: signature.replace("sha256=", "") })).toBe(false);
    expect(await verify({ ...base, secret: "" })).toBe(false);
  });

  test("constantTimeEqual", () => {
    expect(constantTimeEqual("abc", "abc")).toBe(true);
    expect(constantTimeEqual("abc", "abd")).toBe(false);
    expect(constantTimeEqual("abc", "abcd")).toBe(false);
    expect(constantTimeEqual("", "")).toBe(true);
  });
});
