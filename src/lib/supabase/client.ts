import { createBrowserClient } from "@supabase/ssr";
import { getSupabaseConfig } from "./config";
import { authCookieOptions } from "./cookie-options";
import type { Database } from "./database.types";

export function createClient() {
  const { url, publishableKey } = getSupabaseConfig();
  return createBrowserClient<Database>(url, publishableKey, {
    cookieOptions: authCookieOptions(),
  });
}
