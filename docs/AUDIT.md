# Code audit — part 1

## Area 3 — Time and dates

Checked: `src/lib/schedule/dates.ts` (UTC-only parse/format/addDays/diffInDays/addMonths), `src/lib/schedule/windows.ts` (window resolution, including the Dec–Jan wrap), `src/lib/schedule/london.ts`, `src/lib/schedule/status.ts`, `src/lib/schedule/alerts.ts`, `src/lib/schedule/schedule.ts`, `src/lib/format/dates.ts`, `src/lib/format/day-phrases.ts`, `src/lib/format/greeting.ts`, `src/lib/data/timeline.ts`, `src/lib/data/build-dashboard.ts` (`Done this month`), `src/lib/data/build-stage-rows.ts`, `src/lib/schedule-page/build-schedule-page.ts`, `src/lib/email/plan.ts` and `src/lib/email/render.ts`, every `todayInLondon(new Date())` call site (pages, loaders, server actions, photo upload, test-email), the four `date` columns in `supabase/migrations/0001_schema.sql`, `vercel.json`, and the date tests in `src/lib/schedule/schedule.test.ts` and `src/lib/format/dates.test.ts`.

Conclusion: date-only handling itself is sound. Every calendar date is parsed with `Date.UTC` and never through a local-time `Date`, so there is no UTC-to-local day shift; month-end clamping (`31 May + 3 months = 31 Aug`, `30 Nov + 3 months = 28/29 Feb`) and the leap-day tests are correct; the dry-season window resolves across the year boundary correctly; UI pages, the dashboard, the schedule page and the alert job all derive "today" from `todayInLondon`. The problems are in the scheduling of the job around the send hour, not in the arithmetic.

### A-001 — Exact-hour gate means one missed invocation loses the whole day, silently

- **Severity:** HIGH
- **File:** `src/lib/alerts-job/run.ts:36-38`, `src/lib/schedule/london.ts:13-14`, `vercel.json:2-5`
- **What is wrong:** The job only runs when `isSendHourInLondon(now, settings.sendHourLondon)` is exactly true, i.e. the London civil hour equals 8. With the two UTC crons, exactly one invocation per day can satisfy that: in summer (BST) only the 07:00 UTC run is 08:00 London; in winter (GMT) only the 08:00 UTC run is 08:00 London. There is no "already ran today" or "at or after 08:00" fallback, and a run outside the hour returns HTTP 200 with `{ ok: true, skipped: "not send hour" }`.
- **Why it matters:** If the one viable invocation is delayed past its hour, retried later, or fails before the gate, no alerts go out that day and nothing reports an error — the route logs `daily_alerts_complete` and the dashboard still shows the stage as due. The two cron entries look like redundancy but are not: each day has a single usable slot.
- **Smallest fix:** Gate on "at or after the send hour on a London date for which the job has not sent yet" (e.g. `londonHour(now) >= sendHour`, plus the existing per-occurrence claim for repeat protection), or move the decision into the database using a `last_run_on` date. Idempotency already prevents double sends, so a wider window is safe.
- **Fix size:** S (one comparison plus a test), M if a persisted last-run date is preferred.
- **Status:** confirmed by reading. The platform delay itself is Vercel behaviour, not code; the code's dependence on it is confirmed. **Fixed** in `99771da` and `71bfcdd`: the job runs for any London hour from `send_hour_london` to three hours later, and `vercel.json` now fires at 07:00, 08:00, 09:00 and 10:00 UTC so the later calls retry inside the same window.

### A-002 — "Now" is read after the data load, so a slow load can skip the day

- **Severity:** MEDIUM
- **File:** `src/lib/alerts-job/run.ts:35-38`
- **What is wrong:** `const data = await deps.loadData();` runs before `const now = deps.now();`. A run that starts at 07:59:5x UTC in summer (or 08:59 in winter on the alternate cron) can finish loading after the hour rolls over, at which point the London hour is 9 and the job skips.
- **Why it matters:** The gate is evaluated against a later instant than the invocation, so the job's eligibility depends on database latency. Combined with A-001 there is no second chance that day.
- **Smallest fix:** Take `const now = deps.now();` as the first statement of `runDailyAlerts`, before `loadData`, and pass that instant through.
- **Fix size:** S
- **Status:** confirmed by reading. **Fixed** in `5f0e5da`: `now` is read once as the first statement of the run, before `loadData`, and that single instant drives the date, the window gate and the rendered email.

### A-003 — `schedule_anchor_date` database default is the UTC date, not the London date

- **Severity:** LOW
- **File:** `supabase/migrations/0001_schema.sql:48`, `supabase/migrations/0004_farm_functions.sql:19,85`
- **What is wrong:** The column defaults to `current_date`, which Postgres evaluates in the database time zone (UTC), while every app path passes `p_anchor_date` from `todayInLondon`. Between 23:00 and 00:00 UTC in summer the London date is already the next day, so a farm inserted outside `create_farm`/`create_farms_bulk` would get an anchor one day early.
- **Why it matters:** The anchor drives `resolveWindow` for the clearing and planting windows. One day rarely changes the resolved window, but the two sources of "today" disagree, which is exactly the class of bug the project rules forbid. Both current insert paths pass an explicit value, so this only bites a future or manual insert.
- **Smallest fix:** Drop the default, or replace it with a comment and make `p_anchor_date` required on every insert path; alternatively set the default from `(now() at time zone 'Europe/London')::date`.
- **Fix size:** S (migration)
- **Status:** confirmed by reading; no current app path reaches the default.

## Area 4 — Correctness and hidden bugs

Checked: mark done / undo / manual dates / planting-date changes (`src/lib/mark-done/actions.ts`, `src/lib/mark-done/logic.ts`, `supabase/migrations/0006_mark_done.sql`, `0009_order_seedlings_and_nudge.sql`), farm creation (`0004_farm_functions.sql`), the double-submit paths (`mark-done-provider.tsx`), the claim/send/finish flow (`src/lib/alerts-job/run.ts`, `server.ts`, `supabase/migrations/0011_alert_send_claims.sql`, `src/lib/email/plan.ts`), stage-template edits (`0007_lifecycle_editor.sql`, `src/lib/actions/lifecycle.ts`, `lifecycle-screen.tsx`), recipient and farm deletion, and a scan for `any`, `@ts-ignore`, `@ts-expect-error`, array-index assumptions and non-null assertions. All non-null assertions are guarded by the surrounding `kind` check; there is no `any` or TypeScript suppression in `src/`; `buildFarmSummary`'s `dueDate!` is behind a null filter. Undo of a planting stage is correctly blocked while after-planting stages are done, and `mark_stage_done`'s `and fs.is_done = false` predicate makes a second concurrent mark fail rather than overwrite.

### A-004 — Edited "days after anchor" offsets are never saved, but the app reports success

- **Severity:** HIGH
- **File:** `supabase/migrations/0007_lifecycle_editor.sql:55`, `src/lib/actions/lifecycle.ts:40`, `src/components/settings/lifecycle-screen.tsx:19-21,35`
- **What is wrong:** The lifecycle editor lets you change the offset for an `after_stage_done` stage ("5 days after Land clearing is done"). `commitEdit` writes it to `offset_days`, `previewLifecycleImpact` previews it, and `saveLifecycle` sends it, but `save_lifecycle` updates only `name` and `offset_months`:
  `update public.stage_templates t set name=..., offset_months=...` — there is no `offset_days` column in the update.
- **Why it matters:** The UI shows "Lifecycle saved", marks the draft as not dirty (`setOriginal(draft)`), and the "Unsaved" badge disappears, but a reload shows the old value. The preview dialog also claims farm dates will change when they will not. The order-seedlings stage is the only current `after_stage_done` stage, so its one editable timing is silently read-only.
- **Smallest fix:** Add `offset_days=nullif(s.value->>'offset_days','null')::integer` to the update in `save_lifecycle`, and validate 0–365 server-side for `after_stage_done` stages (and null otherwise), matching `validateLifecycleDraft`. Add a test that saves a changed `offset_days` and re-reads it.
- **Fix size:** S (new migration) + S (test)
- **Status:** confirmed by reading both the caller and the SQL. **Fixed**: the latest definition (migration 0009) already wrote `offset_days`, so the live database is not silently reverting it; migration 0014 restates that definition and raises `save_mismatch` if a submitted value does not persist, and `saveLifecycle` now re-reads both tables and reports success only when the saved rows equal the submitted draft.

### A-005 — A send that succeeds but is not recorded is re-sent on a later day

- **Severity:** HIGH
- **File:** `src/lib/alerts-job/run.ts:29-31,56,69-91`, `src/lib/alerts-job/server.ts:83-86`
- **What is wrong:** The flow is claim → send → finish. If Resend accepts the message and then `finish` throws (or the process dies between send and finish), the rows stay `status = 'pending'`. `claim_alert_rows` re-claims pending rows older than 30 minutes, so a later run sends them again. The Resend `Idempotency-Key` includes `today` (`recipientId:today:digest`), so a retry after midnight London produces a different key and Resend does not deduplicate. In the crash case the `catch` at lines 88-91 also calls `finish(ids, "failed", ...)` when the throw came from `finish` itself.
- **Why it matters:** The project rule is "never send the same alert twice". A Supabase blip immediately after a successful send, or a function termination in that window, produces a duplicate reminder/overdue email. The window is small but the job runs unattended.
- **Smallest fix:** Make the idempotency key stable for the occurrence set (drop `today` from `buildAlertIdempotencyKey`) so a retry with the same claimed rows reuses the provider key, and treat a `finish` failure after a successful send as "leave pending, log and continue" instead of marking `failed`; retry `finish` once in-process.
- **Fix size:** S
- **Status:** confirmed by reading the control flow and the SQL. Whether the duplicate is actually delivered depends on Resend's 24-hour idempotency retention, which is provider behaviour. **Fixed** in `b005011`: the `Idempotency-Key` is the recipient plus a digest of the sorted claimed row IDs with no date; a failed finish after a successful send is retried once and then the rows are left pending instead of marked failed; a pending row from an earlier London day is closed as `expired` and its key is never claimed again.

### A-006 — Marking planting done does not check the later stages' completion dates

- **Severity:** MEDIUM
- **File:** `supabase/migrations/0009_order_seedlings_and_nudge.sql:101-111`, compare `supabase/migrations/0006_mark_done.sql:154-162`
- **What is wrong:** `set_planting_date` refuses a new planting date when an `after_planting` stage is already done before it. `mark_stage_done` does not: when the planting stage is marked done it writes `farms.planting_date = p_done_date` and only validates the target stage. Because an `after_planting` stage can be marked done while `planting_date` is still null (the earlier `before_planting` check is skipped when the planting date is null), a farm can end up with a fertilizer date before its planting date.
- **Why it matters:** The rule "this job can't be done before planting" then holds for the UI but not for the stored data, and the schedule engine will show an inconsistent history that cannot be produced through a planting-date change. It also makes the planting undo path (`later_stages_done`) confusing.
- **Smallest fix:** In `mark_stage_done`, inside the existing `if exists (... window_key = 'planting')` branch, add the same `exists (... trigger_type = 'after_planting' and done_date < p_done_date)` guard used by `set_planting_date` and raise `before_planting`.
- **Fix size:** S (migration)
- **Status:** confirmed by reading.

### A-007 — Done notices are best-effort with no log row, so failures are invisible

- **Severity:** MEDIUM
- **File:** `src/lib/mark-done/actions.ts:47-88,207`, `src/lib/email/done-notice-sender.ts:6-30`
- **What is wrong:** The done notice is scheduled with `after()` and sends directly, without writing a `notification_log` row (`done_notice` is allowed by the `alert_type` check but is never inserted). Send failures are caught and logged; a process recycled after the response but before `after` completes loses the notice with no record at all.
- **Why it matters:** The user is told "Stage marked done" and the other person may never be told. There is no way to see from the database whether a notice was sent, retried, or lost, unlike every scheduled alert.
- **Smallest fix:** Write a `done_notice` row per (farm stage, recipient) through the same claim helper before sending, and mark it sent/failed afterwards; or at minimum record one row per stage with status instead of only logging to the console.
- **Fix size:** M
- **Status:** confirmed by reading.

### A-008 — Permanently failing alerts are retried every day forever

- **Severity:** MEDIUM
- **File:** `supabase/migrations/0011_alert_send_claims.sql:25-28`, `src/lib/alerts-job/run.ts:78-86`, `src/lib/alerts-job/server.ts:64`
- **What is wrong:** `claim_alert_rows` re-claims every `failed` row, and nothing reads the `attempts` column. Only `status = 'sent'` rows are excluded from planning. A hard failure such as `resend_403` (address not allowed) or `resend_422` (bad sender) therefore re-claims, re-sends, fails and logs again every day for as long as the alert occurrence exists.
- **Why it matters:** The same broken recipient produces a daily provider error, a daily failed row update and a daily API call, with no cap and no visible dead letter. At 5 recipients it is noise; it also hides a real configuration failure behind "we tried again".
- **Smallest fix:** Add `and existing.attempts < 5` to the re-claim predicate, and exclude permanent error codes (`resend_403`, `resend_422`) from re-claiming; surface the count on the Alerts page or in the job log.
- **Fix size:** S
- **Status:** confirmed by reading. **Fixed** in `b0c076a` without a migration: the job loads failed rows at five attempts (and `expired` rows) and never passes their keys to `claim_alert_rows`. The planner still plans those occurrences, so each run counts them as `exhaustedCount` and sends nothing. The cap is enforced by the job; the SQL function itself is unchanged.

### A-009 — Double submit on Mark done is only guarded by React state

- **Severity:** LOW
- **File:** `src/components/mark-done/mark-done-provider.tsx:159-190`
- **What is wrong:** `submit` guards with `pending` and `saved`, both React state. A second click delivered before the re-render (or a retried request) calls `markStageDone` again. The database rejects it correctly, but the second response arrives after the first success and sets an error such as "Someone already marked this done", or flips the panel out of the saved state.
- **Why it matters:** No duplicate data or duplicate notice is created — the SQL predicate and the single `after` call hold — but the user sees a failure message for an action that succeeded.
- **Smallest fix:** Guard with a `useRef` boolean set before the await, and ignore an `already_done` error once a success has been observed.
- **Fix size:** S
- **Status:** confirmed for the server behaviour; the UI race is suspected (React flushes discrete-event state, so it may not reproduce in practice).

### A-010 — Removing a recipient erases their alert history, so re-adding re-sends

- **Severity:** LOW
- **File:** `src/lib/alerts/actions.ts:72-82`, `supabase/migrations/0001_schema.sql:153`
- **What is wrong:** `notification_log.recipient_id` is `on delete cascade`, and `removeRecipient` hard-deletes. Re-adding the same address creates a new recipient id, so every currently eligible occurrence is planned again and sent as if it were new.
- **Why it matters:** "Remove and re-add" is a plausible way to fix a typo in a name, and it produces a burst of duplicate alerts. The 10-recipient cap makes removal the normal way to swap someone.
- **Smallest fix:** Prefer disabling over deleting (the UI already has an off switch), or soft-delete the recipient, or key the log on the lowercased email rather than the recipient id.
- **Fix size:** S
- **Status:** confirmed by reading.

### A-011 — A stage template added after farms exist would be silently dead for those farms

- **Severity:** LOW (latent)
- **File:** `supabase/migrations/0007_lifecycle_editor.sql:20-28`, `src/lib/data/farm-detail.ts:154-159`, `src/lib/email/plan.ts:72-75`
- **What is wrong:** `farm_stages` rows are created only by the trigger on farm insert. The lifecycle editor refuses to add or remove templates, so today this cannot happen, but any future stage addition (a seed migration or phase 2) leaves existing farms with no row for that stage. `stageOptions` omits it, so it cannot be marked done, and `planDailyAlerts` skips it because `state` is missing.
- **Why it matters:** The feature would appear to save and then do nothing for every existing farm, with no error — the same silent-failure shape as A-004.
- **Smallest fix:** When stages are added, backfill `farm_stages` in the same migration, and add a `not exists` check that every farm has a row per template.
- **Fix size:** M (only when stage addition ships)
- **Status:** confirmed by reading; not reachable through the current UI.

**Checked, none found:** farm deletion (there is no delete action or UI for a farm; only the cascade definitions exist), undo of a planting stage while later stages are done (correctly refused), manual overrides surviving a planting-date change (intended, and `computeSchedule` returns the override before any derived date), and the unique key used for alert idempotency (per farm stage, recipient, alert type and occurrence).

## Area 2 — Serverless and runtime

Checked: `src/app/api/cron/daily-alerts/route.ts` (runtime, dynamic, secret check, error handling), `src/lib/alerts-job/server.ts` (pagination, admin client, queries), `src/lib/alerts-job/run.ts` (loop, pacing, failure handling), `src/lib/alerts-job/config.ts`, `src/lib/email/send.ts`, `src/lib/email/plan.ts`, `src/lib/email/done-notice-sender.ts`, the `node:` imports in `src/`, top-level `process.env` and module-scope work, `vercel.json`, and `src/proxy.ts`/`src/lib/auth/public-path.ts` for the cron path.

**Sizing at the stated scale (50 farms, 5 recipients):** the job sends one digest per recipient, not one per farm, so a run is 5 Resend calls, 5 claims and 5 finishes. Planning is 5 × 50 schedule computations over 8 stages (microseconds each), and the 600 ms pause between sends means roughly 4–7 seconds including provider latency. That fits a 10-second function. The cost that grows is the history read, not the farm count.

**Sending pace:** correct. `run.ts:68` pauses 600 ms before every send after the first, in a single sequential loop, so the maximum is about 1.67 requests per second, below Resend's 2 per second. Done notices use the same 600 ms spacing. There is no parallel fan-out, so the limit is respected by construction.

**Runtime configuration:** correct. The route declares `runtime = "nodejs"` and `dynamic = "force-dynamic"`, is listed explicitly in `isPublicPath` (not a wildcard) and enforces `authorizeCron` itself. `node:crypto` is used only inside that Node route, and `server-only` guards the admin client. No network, environment or database work happens at import time; module scope holds only `Intl` formatters and a limiter object.

### A-012 — Each run loads the whole alert history and filters it quadratically

- **Severity:** MEDIUM
- **File:** `src/lib/alerts-job/server.ts:37`, `src/lib/email/plan.ts:52-70`
- **What is wrong:** `loadAll<Notification>(... .eq("status","sent") ...)` pages the entire `notification_log` table, every column, with no date bound — the table only ever grows (sent rows are never deleted). The planner then runs, for every recipient and every farm, `input.sent.filter(sent => sent.recipientId === recipient.id && farmStageIds.has(sent.farmStageId))`, i.e. a full scan of that array inside a (recipients × farms) loop, allocating a new array each time. `computeSchedule` is also recomputed per farm per recipient.
- **Why it matters:** At 5 recipients and 50 farms this is already 250 full scans of the history; at a few years of history (tens of thousands of rows) it is millions of comparisons and a multi-megabyte payload per run, twice a day. The farm count stays small, but the log does not.
- **Smallest fix:** Bound the query to keys that can still be relevant (e.g. `sent_at >= today - 40 days`, which covers the longest alert window), and build one `Map<recipientId, Set<string>>` outside the loops instead of filtering per farm. Hoist `computeSchedule` so it runs once per farm, not once per farm per recipient.
- **Fix size:** S–M (query change plus loop restructure)
- **Status:** confirmed by reading.

### A-013 — A failed run has no retry and no catch-up, so the day is lost with only a 500

- **Severity:** MEDIUM
- **File:** `src/app/api/cron/daily-alerts/route.ts:17-29`, `src/lib/alerts-job/run.ts:35`
- **What is wrong:** Any thrown error — a Supabase page failure in `loadAll`, the settings query, a claim RPC error — aborts the run and returns a JSON 500. There is no retry inside the route, no second attempt later in the day, and no "last successful run" state. Together with the single viable invocation described in A-001, one transient error means no alerts until the next day.
- **Why it matters:** The only signal is a `daily_alerts_failed` line in the platform logs, which nobody watches. The dashboard keeps showing the stage as due, so nothing looks broken.
- **Smallest fix:** Wrap `loadData` and the per-recipient loop in a bounded retry (2 attempts with a short backoff), and record a per-day run marker so a later invocation can catch up; at minimum log the London date that was lost.
- **Fix size:** M
- **Status:** confirmed by reading. **Fixed** in `99771da` and `71bfcdd`: the four-hour window and the 07:00–10:00 UTC cron entries give the same day up to four attempts, so a transient failure is retried later without a new run marker. There is still no in-process retry; a failed call returns 500 as before, and the next entry retries the whole run.

### A-014 — The Resend request has no timeout and the route has no duration budget

- **Severity:** MEDIUM
- **File:** `src/lib/email/send.ts:24`, `src/app/api/cron/daily-alerts/route.ts:6-7`
- **What is wrong:** `fetch("https://api.resend.com/emails", ...)` has no `AbortSignal` or timeout, and the route exports no `maxDuration`. A hung connection holds the sequential loop; the platform kills the function after its default limit, leaving the claimed rows `pending` and the later recipients unsent (which then feeds the A-005 duplicate path on the next run).
- **Why it matters:** One stalled provider connection can silently truncate the run for every recipient after the first, with no per-request deadline to recover.
- **Smallest fix:** Pass `signal: AbortSignal.timeout(10_000)` to the fetch, treat an abort as a retryable failure, and set an explicit `maxDuration` on the route with headroom for 5 sends.
- **Fix size:** S
- **Status:** confirmed by reading (the absence of both is visible in the code). **Fixed** in `2d1f9bb`: the request carries `AbortSignal.timeout(10_000)`, a timeout returns `resend_timeout` as a failed send for that recipient only, and the route exports `maxDuration = 60`.

### A-015 — No cap on how many alerts one digest contains

- **Severity:** LOW
- **File:** `src/lib/email/plan.ts:103-110`, `src/lib/alerts-job/run.ts:64-67`
- **What is wrong:** All of a recipient's alerts for the day go into one email with no limit or grouping cap. With 50 farms and weekly overdue repeats, a single digest can carry dozens of lines (roughly a hundred in a bad month), and the HTML grows with it.
- **Why it matters:** Not a failure at the stated scale, but a long email is easy to ignore and the payload grows with farms × stages. There is no truncation or "and N more" rule to fall back on.
- **Smallest fix:** Cap items per digest (for example 20, overdue first) and add a summary line for the remainder, or split by farm count once the cap is hit.
- **Fix size:** S
- **Status:** confirmed by reading; the size estimate is arithmetic, not measured.

### A-016 — Done notices run inside the request's `after()` budget

- **Severity:** LOW
- **File:** `src/lib/email/done-notice-sender.ts:21-29`, `src/lib/mark-done/actions.ts:207`
- **What is wrong:** Up to 10 recipients are sent sequentially with a 600 ms pause each inside `after()`, which shares the server action's function lifetime. At 5 recipients that is about 4 seconds; at the 10-recipient cap with slow responses it approaches the default function limit, and the loop stops wherever it is.
- **Why it matters:** The mark-done result is already returned, so a cut-off notice is invisible (A-007). Today's recipient cap keeps it safe; a higher cap would not.
- **Smallest fix:** Move done notices onto the same logged, batched path as the daily alerts, or add a deadline check before each send.
- **Fix size:** M (with A-007) / S (deadline check alone)
- **Status:** confirmed by reading; no measurement of actual provider latency.

## Area 5 — Auth, security and data access

Checked: `src/proxy.ts`, `src/lib/auth/public-path.ts`, `src/lib/auth/next-path.ts`, `src/lib/auth/session.ts`, `src/lib/auth/actions.ts`, `src/lib/auth/messages.ts`, `src/lib/auth/password.ts`, `src/lib/auth/display-name.ts`, `src/lib/supabase/config.ts`, `src/lib/supabase/server.ts`, `src/lib/supabase/client.ts`, `src/lib/supabase/admin.ts`, every server action under `src/lib/*/actions.ts`, every data loader under `src/lib/data`, the `/login`, `/forgot-password` and `(app)` layouts, the cron route and its public-path entry, and migrations `0001_schema.sql`, `0004_farm_functions.sql`, `0005_notes_photos_author.sql`, `0006_mark_done.sql`, `0007_lifecycle_editor.sql`, `0009_order_seedlings_and_nudge.sql`, `0011_alert_send_claims.sql`, `0012_done_notice_setting.sql`, `0013_merge_herbicide_into_weeding.sql` and `0014_persist_lifecycle_offset_days.sql` for grants, RLS, function security and storage policies. Also checked `src/lib/alerts-job/security.test.ts`, which enforces the service-role boundary.

Conclusion: the access model is sound. Every one of the 9 tables has row-level security enabled, with policies for authenticated non-anonymous users only; there are no grants to `anon`; there are no `security definer` functions (all functions are `security invoker` with `search_path = ''`); the service-role key is read only in `src/lib/supabase/admin.ts` and imported only by `src/lib/alerts-job/server.ts`; every server action calls `auth.getUser()` before doing work; the app never calls `signUp`, password reset or an OAuth provider; there is no `/auth/callback` route and no `localhost` or `http://` literal in `src/`; the `farm-photos` bucket is private with authenticated-only policies and a farm-prefix check. The cron path is matched exactly (no wildcard), strips query and fragment first, and the route enforces its own timing-safe bearer check. The one real defect is the cookie flag; the other is a public-path looseness that the layout currently covers.

### A-017 — Supabase session cookies are written without the `Secure` flag

- **Severity:** HIGH
- **File:** `src/proxy.ts:48-68`, `src/lib/supabase/server.ts:14-30`, `src/lib/supabase/client.ts:7`
- **What is wrong:** All three `createServerClient`/`createBrowserClient` calls pass no `cookieOptions`, and the `@supabase/ssr` defaults (verified in `node_modules/@supabase/ssr/dist/main/utils/constants.js:4-11`) set only `path: "/"`, `sameSite: "lax"`, `httpOnly: false` and a 400-day `maxAge` — there is no `secure`. The auth access and refresh cookies are therefore issued without `Secure`, and the proxy copies back whatever options the library supplies.
- **Why it matters:** The app is served over HTTPS, but a non-`Secure` cookie may also be set or sent over a plain-HTTP request (an accidental `http://` link, a proxy or a downgrade), which exposes the session and refresh tokens. The browser client must keep `httpOnly: false` to read the session, so the missing flag is the one avoidable weakness in the cookie.
- **Smallest fix:** Add a shared `authCookieOptions()` returning `{ path: "/", sameSite: "lax", secure: process.env.NODE_ENV === "production" }` and pass it as `cookieOptions` to all three client factories.
- **Fix size:** S (one helper, three call sites, one test)
- **Status:** confirmed by reading both the call sites and the installed defaults. **Fixed** in `5dc076e`: a shared `authCookieOptions()` now sets `path: "/"`, `sameSite: "lax"` and `secure` in production, and is passed to the proxy, server and browser factories, with a test for both environments. Supabase's signed URLs, the cron secret and the admin key are unaffected.

### A-018 — `isPublicPath` treats `/` as public even though the home page needs a session

- **Severity:** LOW
- **File:** `src/lib/auth/public-path.ts:22`
- **What is wrong:** `path === "/"` is in the public set, so the proxy never redirects a signed-out visitor away from `/`. The home page is inside the `(app)` route group, so `readSession` eventually redirects, but that happens after the layout has rendered its Suspense fallback and after a server round trip to Supabase.
- **Why it matters:** The guard is weaker than the route it protects. Today a second check catches it; if the root page ever moves outside `(app)` or the layout check is refactored, `/` becomes an unauthenticated page by accident. It also shows a loading shell before the redirect.
- **Smallest fix:** Remove `path === "/"` from `isPublicPath` and add a test that `/` is not public.
- **Fix size:** S
- **Status:** confirmed by reading the proxy and the `(app)/layout.tsx` session check.

**Checked, none found:** RLS coverage and policy predicates on all 9 tables; absence of `anon` grants; function security (all invoker, empty `search_path`); the service-role boundary (enforced by test); `safeNextPath` (rejects schemes, `//`, backslashes and control characters); password length rules; the login page's handling of `next`; storage bucket privacy and farm-prefix policy; recipient and farm ownership checks in `0004`/`0009`; the exact cron path and timing-safe comparison; the absence of sign-up, reset and OAuth routes; and the absence of secrets or email addresses in logged output.

## Area 6 — Error handling

Checked: `src/app/api/cron/daily-alerts/route.ts` (catch and status codes), `src/lib/alerts-job/run.ts` and `server.ts` (per-recipient failure isolation, finish failure), `src/lib/email/send.ts` and `done-notice-sender.ts`, `src/lib/auth/actions.ts` and `session.ts`, `src/lib/mark-done/actions.ts`, `src/lib/alerts/actions.ts`, `src/lib/actions/lifecycle.ts`, the Mark done and Alerts client components, `src/app/(app)/alerts/page.tsx`, `src/lib/data/alerts.ts` and `farm-detail.ts`, and every `console.*` call in `src/`. There is no `error.tsx`, `global-error.tsx` or `not-found.tsx` anywhere under `src/app` (listed in full).

Conclusion: server-side failures are mostly converted into user-facing messages and never leak tokens or addresses; the alert job isolates a failed recipient and only logs an error code. The gaps are at the React boundary (no error pages, unguarded action calls in client components) and in two message choices that misdescribe the cause.

### A-019 — No `error.tsx`, `global-error.tsx` or `not-found.tsx`

- **Severity:** HIGH
- **File:** `src/app/` (absent: `error.tsx`, `global-error.tsx`, `not-found.tsx`)
- **What is wrong:** The App Router has no error boundary and no custom not-found page. A page that throws (`getFarmDetail` in `src/app/(app)/farms/[id]/page.tsx:15` is unguarded, as is any future page) falls through to Next's default error screen, which in production is a bare "Application error" with no way back into the app; an unknown URL or a `notFound()` call shows Next's default 404.
- **Why it matters:** The operator has no in-app recovery: no retry button, no link to the dashboard, and no page that matches the product's calm copy or theme. A single render error strands the user until they edit the URL by hand.
- **Smallest fix:** Add `src/app/error.tsx` (client, `reset` button plus a dashboard link), `src/app/global-error.tsx` (client, own `<html>`/`<body>`, imports `./globals.css` for the tokens) and `src/app/not-found.tsx` (short copy plus a dashboard link). Show a fixed message, never `error.message` or a stack, and use the existing `buttonClass` and tokens.
- **Fix size:** S (three small files plus a source test)
- **Status:** confirmed by reading the full `src/app` tree. **Fixed** in `6e6e08a`: `src/app/error.tsx`, `src/app/global-error.tsx` and `src/app/not-found.tsx` now render a fixed message with a retry (route boundary only) and a dashboard link, using the existing tokens and button styles, with a source test that asserts the files exist and never render `error.message` or a stack.

### A-020 — A failed server-action request leaves client components stuck, with no message

- **Severity:** MEDIUM
- **File:** `src/components/mark-done/mark-done-provider.tsx:171-179,192-195`, `src/components/alerts/alerts-screen.tsx:55-58,77-82,119-122`, `src/components/farms/stage-timeline.tsx:152-153`
- **What is wrong:** The components assume the server action always resolves to an `ActionResult`. `submit` sets `pending` to true and then `const result = await markStageDone(...)` with no `try`; `undo`, the Alerts saves and the timeline undo do the same. If the request itself rejects (connection drop, expired deployment, a proxy error page instead of a server-action response), the rejection is unhandled, `setPending(false)` and the error state never run, and the panel stays in its in-flight state.
- **Why it matters:** On the Mark done sheet the panel stays on "Saving…" and the typed note is lost; on Alerts a save appears to do nothing; the user has no way to tell a failure from a slow request. The server actions catch their own errors, so this needs a transport failure — but that is exactly the case the UI must survive.
- **Smallest fix:** Wrap each `await <action>` in `try`/`catch`/`finally`, set a short "Could not save. Check your connection and try again." message on rejection, and always clear the pending state in `finally`.
- **Fix size:** S–M (four call sites, no new dependency)
- **Status:** confirmed by reading every call site. The exact browser behaviour on a rejected server action is framework code, not measured here.

### A-021 — A Supabase outage during sign-in is reported as a wrong password

- **Severity:** MEDIUM
- **File:** `src/lib/auth/actions.ts:31-37`
- **What is wrong:** `signInWithPassword` does not throw on a network or 5xx failure; it returns an `AuthRetryableFetchError` in `error` (confirmed in `node_modules/@supabase/auth-js/dist/main/GoTrueClient.js:929-974`). Line 35 therefore returns `GENERIC_SIGN_IN_ERROR`, "That email and password don't match. Try again.", for an outage. `NETWORK_ERROR` in the `catch` is only reached for thrown errors such as a missing client.
- **Why it matters:** During a Supabase incident every user is told their credentials are wrong. The likely response is to retry the password or start a reset, which cannot work, and the real cause is invisible.
- **Smallest fix:** Check the returned error before choosing the message: if it is an `AuthRetryableFetchError` (or has `status === 0`, or `name === "AuthRetryableFetchError"`), return `NETWORK_ERROR`; otherwise return the generic credential message.
- **Fix size:** S
- **Status:** confirmed by reading the installed client and the action.

### A-022 — The Alerts page prints the raw error text, including a migration filename

- **Severity:** LOW
- **File:** `src/app/(app)/alerts/page.tsx:9-10`, `src/lib/data/alerts.ts:31`
- **What is wrong:** The page catches any loader error and renders `error.message` verbatim. The loader's messages include "Alert settings are missing. Apply supabase/migrations/0002_seed.sql." and other internal wording; an unexpected thrown error would print whatever its message is.
- **Why it matters:** It leaks implementation detail (a migration path) into the UI and breaks the calm-copy rule. The operator cannot act on a filename, and a future error could expose a query or table name.
- **Smallest fix:** Map known conditions to short user-facing sentences in the page and log the detail only in development; never render `error.message` directly.
- **Fix size:** S
- **Status:** confirmed by reading the page and the loader.

### A-023 — Session expiry mid-action is a dead end

- **Severity:** LOW
- **File:** `src/lib/mark-done/actions.ts:166,217`, `src/lib/alerts/actions.ts:24,43,63,75,87,112`, `src/components/mark-done/mark-done-provider.tsx:174-178`
- **What is wrong:** When the session has expired, every action returns `{ ok: false, message: "Your session has ended. Sign in again." }`. The client shows that sentence in the sheet or form but does not send the user to `/login`, and the current page keeps its stale data. Only the next navigation triggers the proxy redirect.
- **Why it matters:** The instruction is accurate but not actionable in place; a user who does not navigate is stuck retrying an action that cannot succeed.
- **Smallest fix:** Treat the session-ended result as a redirect: send the browser to `/login?next=<current path>` (or render a "Sign in again" link beside the message) instead of only showing text.
- **Fix size:** S
- **Status:** confirmed by reading the actions and their callers.

### A-024 — `readSession` reports a Supabase outage as signed out

- **Severity:** LOW
- **File:** `src/lib/auth/session.ts:39-44`
- **What is wrong:** The `catch` returns `{ status: "signed-out" }` for every error that is not `MissingSupabaseConfigError`, including a retryable network failure from `auth.getUser()`. The `(app)` layout then redirects to `/login`, so a signed-in user is treated as logged out during an outage.
- **Why it matters:** The user is bounced to a sign-in screen that cannot work either, while their session may still be valid, and the cause is misreported — the same shape as A-021.
- **Smallest fix:** Add an `unavailable` state for retryable fetch errors and render a short "Could not reach the server. Try again." panel instead of redirecting; keep `signed-out` for real auth errors.
- **Fix size:** S
- **Status:** confirmed by reading the session helper; the retryable-error shape is the same one verified for A-021.

**Checked, none found:** the cron route's catch (logs only a sanitised `errorCode` and returns a generic body), per-recipient failure isolation and the finish-failure path in `src/lib/alerts-job/run.ts`, `send.ts` (10-second abort, mapped provider codes), `ignoreNoticeSendFailure` (`src/lib/email/workflows.ts:34-41`, notices never affect the mark-done result), `signPhotoPaths` (`src/lib/data/farm-detail.ts:218-232`, failed signing falls back to placeholder tiles), the proxy's catch around `getClaims` (`src/proxy.ts:71-78`), the photo-upload failure handling in `mark-done-provider.tsx` (per-file message plus a live-region summary), the lifecycle save flow (tries, catches and a flow state), and every `console.*` call in `src/` (no token, email address or email body is logged).

Areas 1, 7, 8: not yet audited (part 3)
