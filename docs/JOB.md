# Daily alert job

The job loads farms, farm stages, templates, season windows, alert settings, enabled recipients, previously sent log rows and unfinished log rows. Each table query pages in blocks of 1,000 until the final short page. The planner computes eligible occurrences using today's Europe/London calendar date. Unless `force=1` is supplied, the job sends only during the four-hour Europe/London window that starts at the configured send hour.

For each recipient, the job atomically claims eligible occurrence keys before rendering and sending one digest email (or a single-alert email). A 600 ms pause separates recipient sends. It records the provider message ID on success and a short error code on failure. Failed rows can be retried immediately, up to five claims in total. A row that has failed on its fifth claim is never claimed again: the planner still plans the occurrence, and the run reports it as `exhaustedCount` and skips it without an email. A pending claim is reclaimable after 30 minutes if a process stopped before finishing it. The database unique key and claim function prevent concurrent jobs from sending the same occurrence.

The Resend request carries an `Idempotency-Key` derived from the recipient and the sorted claimed row IDs. The date is not part of the key, so a retry of the same claim reuses the same provider key. If the send succeeds but recording it fails, the job retries the finish call once in process, then leaves the rows pending and continues with the next recipient. A pending row met again on the same London day is not emailed again unless the 30-minute claim window has passed, and the provider key is the same either way. At the start of a run, a pending row claimed on an earlier London day is closed as failed with error `expired`, counted as `expiredCount`, and never claimed or sent again. The planner still plans the occurrence, so the run reports a skip instead of losing it silently.

If Resend returns HTTP 429, the current recipient's claims are marked failed and the remaining recipients are not sent during that run. Other failures are recorded and the job continues. Each Resend request is aborted after 10 seconds; a timeout is recorded as `resend_timeout` for that recipient only and the loop continues with the next one. The cron route declares a 60-second budget, which leaves headroom for the sequential sends and the 600 ms pauses. An exception after claiming marks those rows failed before it is rethrown. Results and logs contain counts and codes, never recipient addresses or names.

## Environment variable names

- `NEXT_PUBLIC_SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `RESEND_API_KEY`
- `ALERT_FROM_ADDRESS`
- `ALERT_REPLY_TO` (optional)
- `APP_URL`
- `CRON_SECRET`
- `ALERTS_BASE_URL` (optional; defaults to localhost)

## Trigger locally

Set variables in the ignored `.env.local` file. The npm scripts load it with Node's `--env-file` flag, so the secret is not entered in the command or printed.

- `npm run alerts:dry` runs with `dryRun=1&force=1`; it reports counts and sends nothing.
- `npm run alerts:send` runs with `force=1` and sends eligible email.

Both scripts call `POST /api/cron/daily-alerts`. They refuse a non-localhost base URL unless `--allow-remote` is passed directly to the script.

The proxy explicitly exempts only `/api/cron/daily-alerts` (with or without a trailing slash) from the logged-out login redirect. The route still requires its own constant-time Bearer secret check and returns 401 when it is missing or wrong. No other API path is public.

## Other email sending

The shared sender in `src/lib/email/send.ts` builds the Resend request and reads `RESEND_API_KEY`, `ALERT_FROM_ADDRESS` and optional `ALERT_REPLY_TO` at runtime. The daily job and the Alerts page test button use it. The test button sends the Alerts preview digest with current stored timing values. Its best-effort limiter allows one test per recipient per 60 seconds and ten total per hour **per server instance**; multiple instances do not share rate-limit state.

After a successful Mark done action, the app sends a `done_notice` to each other enabled recipient, excluding the signed-in actor by case-insensitive email comparison. `done_notice_enabled` controls sending. Messages include the saved completion name/date and the next stage and date state. Sending is best-effort, sequential with a 600 ms pause, never written to `notification_log`, and never runs for undo or manual date changes. Missing configuration skips sending; provider failures do not change the Mark done result.

Until the Resend domain is verified, any email (including test emails and done notices) can only be delivered to the address used to create the Resend account.

## Schedule

The gate uses `Europe/London`, including daylight saving. The job runs when the London hour is at least the stored `send_hour_london` and less than four hours later. With the seeded value of 8, that is 08:00 to 11:59 London.

A scheduler needs four UTC entries, 07:00, 08:00, 09:00 and 10:00, because London's 08:00 is 08:00 UTC in winter and 07:00 UTC in summer. In summer all four calls fall inside the window; in winter the 07:00 UTC call is 07:00 London and exits without sending. The later entries are retries: a failed run is picked up by the next call inside the window, and a run that already sent finds nothing left to claim. `send_hour_london` keeps its meaning as the earliest send hour.

## Resend limits

Resend's free plan currently allows 100 emails per day. Until a sending domain is verified, Resend restricts recipients to the account owner's own address. Verify a domain and configure its DNS before sending to the alert list.
