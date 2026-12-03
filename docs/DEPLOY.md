# Deployment

Pre-deploy checklist for Vercel, Supabase and Cloudflare. This file lists environment variable names and dashboard steps only. Never put a real value in this file or any other tracked file.

The production address below is the placeholder `https://app.example.com`. Replace it with the real app subdomain before carrying out the dashboard steps.

## Environment variables

Set every server-only variable in Vercel for the Production environment. Set the public pair for every environment that serves the app.

| Name | Scope | Read in | Notes |
|------|-------|---------|-------|
| `NEXT_PUBLIC_SUPABASE_URL` | Public | `src/lib/supabase/config.ts`, `src/lib/supabase/admin.ts` | Supabase project URL. It is embedded in the browser bundle. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public | `src/lib/supabase/config.ts` | Publishable (anon) key. Safe in the browser because row-level security applies. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server only | `src/lib/supabase/admin.ts` | Bypasses row-level security. Never prefix it with `NEXT_PUBLIC_`. Only the daily alert job imports the admin client. |
| `RESEND_API_KEY` | Server only | `src/lib/email/send.ts` | Also used as the Supabase custom SMTP password. |
| `ALERT_FROM_ADDRESS` | Server only | `src/lib/email/send.ts`, `src/lib/alerts-job/config.ts` | Sender on the verified Resend domain. |
| `ALERT_REPLY_TO` | Server only, optional | `src/lib/email/send.ts` | Reply-to address for alert email. |
| `APP_URL` | Server only | `src/lib/alerts-job/run.ts`, `src/lib/alerts/actions.ts`, `src/lib/mark-done/actions.ts`, `src/lib/alerts-job/config.ts` | Absolute production URL used in email links. No trailing slash. |
| `CRON_SECRET` | Server only | `src/app/api/cron/daily-alerts/route.ts`, `src/lib/alerts-job/config.ts`, `scripts/trigger-alerts.mjs` | Vercel sends it as `Authorization: Bearer <CRON_SECRET>`. Use a long random value. |
| `ALERTS_BASE_URL` | Local scripts only, optional | `scripts/trigger-alerts.mjs` | Defaults to `http://localhost:3000`. Not needed on Vercel. |
| `NODE_ENV` | Runtime | Next.js and two production guards | Set automatically. Do not configure it in Vercel. |

`.env*` is ignored except `.env.example`, which holds names only. The service-role key appears in exactly one source file, `src/lib/supabase/admin.ts`, and a test enforces that boundary.

## Scheduler

`vercel.json` declares four cron entries for the same path:

| Path | Schedule (UTC) |
|------|----------------|
| `/api/cron/daily-alerts` | `0 7 * * *` |
| `/api/cron/daily-alerts` | `0 8 * * *` |
| `/api/cron/daily-alerts` | `0 9 * * *` |
| `/api/cron/daily-alerts` | `0 10 * * *` |

The job runs when the Europe/London hour is at least `send_hour_london` and less than four hours later. With the seeded value of 8, that is 08:00 to 11:59 London. In summer (BST) the 07:00, 08:00, 09:00 and 10:00 UTC calls are 08:00, 09:00, 10:00 and 11:00 London. In winter (GMT) they are 07:00, 08:00, 09:00 and 10:00 London, so the first call is outside the window and the other three run. Calls outside the window return `skipped: "not send hour"` and send nothing.

The later entries are retries. If a call fails before sending, the next call inside the window loads the same data and sends. If a call already sent, the planner finds the occurrence logged and the atomic claim finds nothing new, so extra calls are no-ops. The window does not widen what is sent; it widens when the same work may be retried.

`send_hour_london` is seeded to 8 and is not editable in the app. It means the earliest send hour, not the only one. If it changes, adjust the four UTC entries so that at least the first hour of the window is covered in both GMT and BST; with the seeded value the entries cover 08:00 to 10:59 London in winter and 08:00 to 11:59 in summer.

A second trigger in the same window is safe. Each recipient's occurrence keys are claimed atomically before rendering, and `notification_log` has a unique key per farm stage, alert type, recipient and occurrence. A repeat run finds nothing left to claim.

If Vercel rejects several entries with an identical path, add a distinguishing query string to the later ones:

```json
{ "path": "/api/cron/daily-alerts?slot=second", "schedule": "0 8 * * *" }
```

No code change is needed for that fallback. The route ignores unknown query parameters, and `isPublicPath` strips the query string before matching, so the call still bypasses the login redirect and still requires the Bearer secret.

## Vercel checklist

1. Open the Vercel dashboard and choose **Add new → Project**.
2. Import the GitHub repository. Keep the root directory at the repository root. The framework preset is Next.js.
3. Before the first production deploy, open **Settings → Environment Variables** and add each server-only name from the table above for **Production**. Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` for **Production** and **Preview** if preview deployments are used.
4. Add `CRON_SECRET` with a long random value. Use the same value nowhere else.
5. Choose **Deploy** and wait for the build to finish.
6. Open **Settings → Domains**, add the app subdomain (`app.example.com`), and apply the DNS record Vercel shows in the Cloudflare steps below.
7. Wait for the domain to show **Valid configuration**.
8. Open **Settings → Cron Jobs** and confirm all four entries from `vercel.json` are listed. Cron jobs run only on production deployments.
9. After 08:00 Europe/London, open **Logs** and look for `daily_alerts_complete`. A run outside the send window logs `skipped: "not send hour"`. The later entries retry a failed run during the same window.
10. Open the production URL in a private window. Confirm `/` redirects to `/login`, `/robots.txt` disallows everything, and `/dev/tokens` and `/dev/emails` return 404.

Vercel cron limits depend on the plan. Confirm the project's plan allows four daily entries; if it does not, reduce the retry entries rather than the first one. Check the current limit before relying on the retries.

## Supabase production Auth settings

1. Open the project, then **Authentication → URL Configuration**.
2. Set **Site URL** to `https://app.example.com`.
3. Add `https://app.example.com/**` to **Redirect URLs**. Add the Vercel preview wildcard only if preview sign-in is needed.
4. Open **Authentication → Providers → Email**. Turn off **Allow new users to sign up**.
5. Open **Authentication → Settings** and turn off anonymous sign-ins.
6. Create the two users with **Authentication → Users → Invite user**. There is no sign-up screen in the app.
7. Open **Authentication → SMTP Settings** (or **Project Settings → Auth → SMTP**) and enable custom SMTP for password reset:
   - Host: `smtp.resend.com`
   - Port: `465` with SSL, or `587` with STARTTLS
   - Username: `resend`
   - Password: the `RESEND_API_KEY` value, entered in the dashboard only
   - Sender address: the same verified address as `ALERT_FROM_ADDRESS`
   - Sender name: `Farm updates system`
8. Keep the built-in email provider off once custom SMTP works. Verify the sender domain in Resend first; until then Resend delivers only to the account owner's address.
9. The app's `/forgot-password` page is still a stub. Custom SMTP prepares password reset but does not replace that page yet.

## Cloudflare DNS for the app subdomain

1. Add the domain to Cloudflare and switch the registrar's nameservers to the pair Cloudflare shows.
2. In **DNS → Records**, add the record Vercel asked for:
   - Type `CNAME`, name `app`, target `cname.vercel-dns.com`, or
   - Type `A`, name `app`, value `76.76.21.21`
3. Set the proxy status to **DNS only** (grey cloud) for the app record. Vercel terminates TLS for the domain; an orange-cloud proxy in front of it causes redirect and certificate loops unless the SSL mode is configured carefully.
4. If the record is proxied anyway, set **SSL/TLS → Overview** to **Full (strict)**.
5. For Resend, add the SPF, DKIM and DMARC records Resend shows for the sending domain. Use the exact names and values Resend displays. Keep them **DNS only**.
6. Wait for Vercel to show **Valid configuration**, then confirm `https://app.example.com/login` loads with a valid certificate.

## Pre-launch checks

- `npm test`, `npm run test:tz`, `npm run lint`, `npx tsc --noEmit` and `npm run build` pass.
- `/robots.txt` returns `Disallow: /`, and the root layout sends `noindex, nofollow`.
- `/dev/tokens` and `/dev/emails` return 404 in production.
- The cron route returns 401 for a missing, wrong or malformed `Authorization` header.
- The Supabase `farm-photos` bucket is private, and every table has row-level security enabled.
- No real secret or real email address is present in a tracked file.
