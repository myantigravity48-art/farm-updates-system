import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getSupabaseConfig } from "./config";
import { authCookieOptions } from "./cookie-options";
import type { Database } from "./database.types";

/**
 * Creates a Supabase client for use in server components and route handlers.
 * Must be called per-request (never cached or shared across requests).
 */
export async function createClient() {
  const { url, publishableKey } = getSupabaseConfig();
  const cookieStore = await cookies();

  return createServerClient<Database>(url, publishableKey, {
    cookieOptions: authCookieOptions(),
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // setAll can be called from a server component where cookies
          // are read-only. The proxy will handle the refresh instead.
        }
      },
    },
  });
}
