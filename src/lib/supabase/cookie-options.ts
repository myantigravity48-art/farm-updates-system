import type { CookieOptions } from "@supabase/ssr";

/**
 * Options for the Supabase auth cookies. `@supabase/ssr` defaults to no
 * `Secure` flag, so state it explicitly in production. The browser client
 * needs `httpOnly: false`, which stays a library default.
 */
export function authCookieOptions(): CookieOptions {
  return {
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  };
}
