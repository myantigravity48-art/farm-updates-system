const AUTH_PATHS = new Set(["/login", "/forgot-password"]);
const PUBLIC_ASSET_PATHS = new Set([
  "/favicon.ico",
  "/robots.txt",
  "/manifest.webmanifest",
  "/icon",
  "/apple-icon",
  "/icon-192",
  "/icon-512",
  "/icon-512-maskable",
]);
const STATIC_PATH = /(?:^|\/)(?:_next\/static|_next\/image|favicon\.ico)(?:\/|$)|\.[^/]+$/;

export function isPublicPath(pathname: string): boolean {
  // Cron entries may carry a distinguishing query string when two schedules
  // share one path, so ignore any query or fragment before matching.
  const path = pathname.split(/[?#]/)[0];
  if (path === "/api/cron/daily-alerts" || path === "/api/cron/daily-alerts/") return true;
  if (path.split("/").some((part) => part === "." || part === "..")) return false;
  return (
    AUTH_PATHS.has(path) ||
    path === "/" ||
    PUBLIC_ASSET_PATHS.has(path) ||
    STATIC_PATH.test(path)
  );
}
