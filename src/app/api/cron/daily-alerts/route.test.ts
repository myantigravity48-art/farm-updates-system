import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { runDailyAlerts } = vi.hoisted(() => ({
  runDailyAlerts: vi.fn(async () => ({ ok: true, skipped: "not send hour" })),
}));

vi.mock("@/lib/alerts-job/run", () => ({ runDailyAlerts }));
vi.mock("@/lib/alerts-job/server", () => ({ createAlertJobDependencies: () => ({}) }));

import { GET, maxDuration } from "./route";

const ENV: Record<string, string> = {
  NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
  RESEND_API_KEY: "test-resend-key",
  ALERT_FROM_ADDRESS: "alerts@example.com",
  APP_URL: "https://example.com",
  CRON_SECRET: "test-cron-secret",
};
const previous: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const [name, value] of Object.entries(ENV)) {
    previous[name] = process.env[name];
    process.env[name] = value;
  }
  runDailyAlerts.mockClear();
});

afterEach(() => {
  for (const name of Object.keys(ENV)) {
    if (previous[name] === undefined) delete process.env[name];
    else process.env[name] = previous[name];
  }
});

function call(url = "https://example.com/api/cron/daily-alerts", authorization?: string) {
  return GET(new Request(url, authorization === undefined ? undefined : { headers: { authorization } }));
}

describe("daily alert cron route", () => {
  it("allows a 60 second function budget", () => {
    expect(maxDuration).toBe(60);
  });

  it("runs with the exact bearer header", async () => {
    const response = await call(undefined, "Bearer test-cron-secret");
    expect(response.status).toBe(200);
    expect(runDailyAlerts).toHaveBeenCalledOnce();
  });

  it("accepts a distinguishing query string on the shared path", async () => {
    const response = await call("https://example.com/api/cron/daily-alerts?slot=second", "Bearer test-cron-secret");
    expect(response.status).toBe(200);
    expect(runDailyAlerts).toHaveBeenCalledOnce();
  });

  it.each([
    ["wrong bearer", "Bearer wrong-secret"],
    ["missing header", undefined],
    ["bare secret", "test-cron-secret"],
    ["lowercase scheme", "bearer test-cron-secret"],
    ["scheme only", "Bearer"],
    ["double space", "Bearer  test-cron-secret"],
  ])("rejects %s with a bare 401", async (_label, authorization) => {
    const response = await call(undefined, authorization);
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Unauthorized." });
    expect(runDailyAlerts).not.toHaveBeenCalled();
  });
});
