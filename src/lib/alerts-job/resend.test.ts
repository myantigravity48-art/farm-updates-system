import { afterEach, describe, expect, it, vi } from "vitest";
import { buildResendRequest, interpretResendResponse, RESEND_TIMEOUT_MS, sendEmail } from "@/lib/email/send";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Resend request and response", () => {
  it("builds the documented JSON shape and only adds reply_to when configured", () => {
    expect(buildResendRequest({ from: "Farm updates <sample.person@example.com>", to: "sample.person@example.com", subject: "Subject", html: "<p>Hi</p>", text: "Hi" })).toEqual({ from: "Farm updates <sample.person@example.com>", to: ["sample.person@example.com"], subject: "Subject", html: "<p>Hi</p>", text: "Hi" });
    expect(buildResendRequest({ from: "Farm updates <sample.person@example.com>", to: "sample.person@example.com", replyTo: "sample.person@example.com", subject: "Subject", html: "<p>Hi</p>", text: "Hi" }).reply_to).toBe("sample.person@example.com");
  });
  it("interprets success, common failures and malformed bodies without exposing addresses", () => {
    expect(interpretResendResponse(200, { id: "mail-1" })).toEqual({ ok: true, id: "mail-1" });
    for (const [status, code] of [[403, "resend_403"], [422, "resend_422"], [429, "resend_429"], [500, "resend_500"]] as const) {
      const result = interpretResendResponse(status, { message: "sample.person@example.com rejected" });
      expect(result).toMatchObject({ ok: false, errorCode: code });
      expect(JSON.stringify(result)).not.toContain("sample.person@example.com");
    }
    expect(interpretResendResponse(200, null)).toEqual({ ok: false, retry: false, errorCode: "resend_invalid_response" });
  });

  it("turns a Resend timeout into a retryable failure without exposing the address", async () => {
    const previous = { RESEND_API_KEY: process.env.RESEND_API_KEY, ALERT_FROM_ADDRESS: process.env.ALERT_FROM_ADDRESS, ALERT_REPLY_TO: process.env.ALERT_REPLY_TO };
    process.env.RESEND_API_KEY = "test-resend-key";
    process.env.ALERT_FROM_ADDRESS = "Farm updates <alerts@example.com>";
    delete process.env.ALERT_REPLY_TO;
    const timeout = new Error("The operation was aborted due to timeout");
    timeout.name = "TimeoutError";
    const fetchMock = vi.fn(async (...args: Parameters<typeof fetch>): Promise<Response> => { void args; throw timeout; });
    vi.stubGlobal("fetch", fetchMock);
    try {
      const result = await sendEmail({ to: "sample.person@example.com", subject: "Subject", html: "<p>Hi</p>", text: "Hi", idempotencyKey: "recipient-1:abc" });
      expect(RESEND_TIMEOUT_MS).toBe(10_000);
      expect(result).toEqual({ ok: false, errorCode: "resend_timeout", retry: true });
      expect(JSON.stringify(result)).not.toContain("sample.person@example.com");
      expect(fetchMock.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
    } finally {
      for (const [name, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  });
});
