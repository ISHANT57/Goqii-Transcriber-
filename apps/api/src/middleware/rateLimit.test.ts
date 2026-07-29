import { describe, expect, it } from "vitest";
import type { Request } from "express";
import { doctorOrIpKey } from "./rateLimit.js";

function fakeReq(authHeader: string | undefined, ip: string): Request {
  return {
    headers: authHeader ? { authorization: authHeader } : {},
    ip,
  } as unknown as Request;
}

function fakeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "none" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.signature`;
}

describe("doctorOrIpKey", () => {
  it("keys by doctor id when a well-formed bearer token with a sub claim is present", () => {
    const token = fakeJwt({ sub: "doctor-123" });
    const req = fakeReq(`Bearer ${token}`, "1.2.3.4");
    expect(doctorOrIpKey(req)).toBe("doctor:doctor-123");
  });

  it("falls back to IP when there is no Authorization header", () => {
    const req = fakeReq(undefined, "1.2.3.4");
    expect(doctorOrIpKey(req)).toBe("ip:1.2.3.4");
  });

  it("falls back to IP when the token is malformed (not three dot-separated parts)", () => {
    const req = fakeReq("Bearer not-a-real-jwt", "1.2.3.4");
    expect(doctorOrIpKey(req)).toBe("ip:1.2.3.4");
  });

  it("falls back to IP when the payload segment isn't valid base64url JSON", () => {
    const req = fakeReq("Bearer header.%%%not-base64%%%.sig", "1.2.3.4");
    expect(doctorOrIpKey(req)).toBe("ip:1.2.3.4");
  });

  it("falls back to IP when the decoded payload has no sub claim", () => {
    const token = fakeJwt({ email: "doc@example.com" });
    const req = fakeReq(`Bearer ${token}`, "1.2.3.4");
    expect(doctorOrIpKey(req)).toBe("ip:1.2.3.4");
  });

  it("this is bucketing only, not authentication — a forged token still doesn't bypass requireAuth elsewhere", () => {
    // Documents the security boundary: doctorOrIpKey never verifies a
    // signature, so anyone can claim any `sub` for rate-limit bucketing
    // purposes. That's fine because requireAuth (a separate middleware,
    // verifying the signature) still gates every real route regardless of
    // what bucket a request landed in here.
    const forged = fakeJwt({ sub: "someone-elses-id" });
    const req = fakeReq(`Bearer ${forged}`, "1.2.3.4");
    expect(doctorOrIpKey(req)).toBe("doctor:someone-elses-id");
  });
});
