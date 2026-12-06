import { afterEach, describe, expect, it, vi } from "vitest";
import { authCookieOptions } from "./cookie-options";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("authCookieOptions", () => {
  it("marks the auth cookies Secure in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(authCookieOptions()).toEqual({ path: "/", sameSite: "lax", secure: true });
  });

  it("omits Secure outside production so local http still works", () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(authCookieOptions()).toEqual({ path: "/", sameSite: "lax", secure: false });
  });
});
