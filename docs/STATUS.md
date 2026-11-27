# Status

Last updated: 2026-11-27

## Recent update
- Pre-deploy pass (Prompt Z6) is complete, one commit per code item: `/dev/tokens` and `/dev/emails` return `notFound()` in production (`7b47338`); `vercel.json` schedules `/api/cron/daily-alerts` at 07:00 and 08:00 UTC, with tests for the London 08:00 gate in winter and summer, a repeat run that sends nothing, and query-string-safe public path handling (`a70a632`); cron auth tests cover the exact bearer, wrong, missing and malformed headers, plus route-level 401s (`39dd740`); `/robots.txt` disallows all and the root layout sends `noindex, nofollow` (`fe45cfe`); `docs/DEPLOY.md` records the environment variable names, the two-cron rationale and the Vercel, Supabase Auth and Cloudflare DNS steps. The read-only security review found no secret values in tracked files, no secret in a `NEXT_PUBLIC_` variable, the service-role key confined to `src/lib/supabase/admin.ts`, no logging of addresses or email bodies, generic user-facing errors, an auth check in every server action, and a private `farm-photos` bucket. Tests: 384 passing; `test:tz`, lint, typecheck and build pass. Nothing was checked in a browser or against a live Vercel project.
- Polish pass 5 (Prompt Z5, final polish) is complete, one commit per item: `/farms` has a name search shared with the farm rail, kept in `?q=`, with a shared empty state and matcher tests (`50ad6cf`); `viewportFit: "cover"` plus top safe-area padding on the shell, fixed panels and full-height dialogs (`789a50d`); the `theme-color` meta now follows the in-app theme, corrected before first paint and on every toggle (`ecc1fce`); code-generated icons at `/icon`, `/apple-icon`, `/icon-192`, `/icon-512` and `/icon-512-maskable`, added to the manifest (`f19e02a`); the login proxy allows the manifest and generated icons, covered by tests (`4f50fc9`); the login photograph is renamed from `login-moss (1).jpg` to `login-moss.jpg` (`963abcf`). Tests: 369 passing; `test:tz`, lint, typecheck and build pass. Nothing was checked in a browser; every visual claim is inferred from code.
- Polish pass 4 (Prompt Z4, system-level polish) is complete, one commit per item: every icon now goes through `src/components/ui/icon.tsx` at a 1.5px stroke, 20px for controls and navigation (`f811bf8`); one interaction-state system with fine-pointer-only hover, a shared 2px focus ring at 2px offset, pressed scale plus opacity, quiet rows that only change opacity, normalised disabled states, `aria-busy` loading regions and a reduced-motion branch (`ea746a1`); sheets, dialogs and toasts fade and lift in 160-200ms with transform and opacity only (`bfa6226`); light and dark `themeColor`, `src/app/manifest.ts`, control-only `user-select: none` and `overscroll-behavior: contain` inside panels (`660ef28`); the photo lightbox and the dialog variant of the shared modal keep top and bottom safe-area padding (`8948967`); the forgot-password title is 36px and the alerts "No one will receive alerts" notice is a due-soon callout with `AlertCircle`, covered by the contrast test (`0204deb`). Tests: 353 passing; `test:tz`, lint, typecheck and build pass. Nothing was checked in a browser; every visual claim is inferred from code. The web manifest had no icons at that point; pass 5 generates them from code.
- Polish pass 3 (Prompt Z3, 11 visible fixes) is complete, one commit per group: dashboard mobile order leads with Needs attention (`e942a61`); farm card status pills keep their full label (`47cf0be`); alert recipient rows stack and the off switch clears contrast (`9f42369`); schedule filters and rows use a two-row filter grid and a shared column grid from 1024px (`e6b50d2`); the truncated header email exposes its full value (`a50dd2e`); stage timeline says "No date recorded" (`782a88e`); one `.numeric` class replaces `tabular-nums` and the type exceptions move to 12/28/36px (`78aec17`); Fraunces headings below 28px use 400 (`78aec17`); the dashboard empty box, farm rail lines and alerts notice use `EmptyState` (`40ab96b`). Tests: 350 passing; `test:tz`, lint, typecheck and build pass. No screen was visually verified; every layout claim is inferred from code.
- Polish step 2 (Batch 1) is complete. Owner decisions are recorded in `docs/POLISH-FINDINGS.md` §8. F-001: light `--due-soon` is now `#7A4E00` in `globals.css`, `DESIGN.md`, `EMAILS.md` and `email-theme.ts`; `src/lib/design/contrast.test.ts` computes the WCAG ratios from the real CSS and fails if they drop below 4.5:1. F-002: shared `SectionStack`/`Section` keep peer sections 24px apart on phones and 32px from 768px up, applied to the page headers and top-level stacks on the dashboard, farms, schedule, alerts, settings and farm detail. F-009: shared `EmptyState` and static `Skeleton` are used by farms, schedule, notes, photos and the Mark done loading state. Lint now ignores the vendored `.agents/` skill scripts. Tests: 347 passing at that point.
- Step 5h Schedule page is complete: `/schedule` uses the shared session-scoped farm snapshot, query-string filters, grouped schedule rows, the shared Mark done panel, and Dashboard links. The Schedule page has no dedicated design and is recorded as plain in `docs/POLISH.md`.
- Step 5i is complete: migration 0013 (herbicide merged into the weeding stages) is APPLIED and checked. Never re-run it.
- Responsive layout fix: Dashboard grid children and progress rows now shrink and long farm and stage names wrap; the bulk-add form uses wrapping row cards instead of a fixed-width scrolling table. Added safe-area and dynamic viewport sizing, 16px form controls, email-preview scroll labels, and a development-only overflow warning. See `docs/POLISH.md` for the viewport matrix and browser console check. Live browser measurements were limited to the open 748px viewport and the supplied 390px findings; device emulation for the full matrix was unavailable.
- Cron route redirect fix: explicitly allow the daily alert route through the login proxy and make the local trigger script handle redirects and non-JSON responses safely.
- Step 6b is complete: migration 0011 and checks are applied.
- Step 6c is complete: migration 0012 and checks are applied.

## Done
- Rendering fix 1: removed unused Cache Components and dependent partial-prefetching config so authenticated, time-dependent pages render per request. Removed non-function exports from `"use server"` modules, and the display-name action now reports `Name saved.`.
- Rendering fix 2: Dashboard now combines the London-hour greeting with the authenticated user's optional display name and renders the heading in both the populated and no-farms/error states. Greeting tests cover the named and unnamed forms.
- Rendering fix 3: the shared shell offsets desktop content beyond the icon rail and farm panel, with 24px desktop and 16px mobile gutters. Settings is centred at 640px max width and its account, display-name and password inputs fill the column.
- Product defined: lifecycle, alert rules, v1 scope (see `PRODUCT.md`)
- Design direction approved: dark-first deep forest with moss green, equal light mode (see `DESIGN.md`)
- Designs made for all v1 screens: Dashboard, Farm detail, Add farm, Mark done, Alert settings, Stage template, Login
- Project scaffold: Next.js, TypeScript, Tailwind, light and dark theme tokens, responsive app shell (icon rail, farm panel, bottom tabs), placeholder routes, StatusPill and StatusDot, `/dev/tokens` (commit f9de7dd)
- Schedule engine in `src/lib/schedule` with Vitest tests (15 tests, all passing), `test:tz` script, pure module with no database calls. See `docs/ENGINE.md` for details.
- Folder renamed from `designs/` to `design/`
- Database schema written and security-reviewed, then applied in Supabase (`0001_schema.sql`, `0002_seed.sql`, `checks.sql`). See `docs/SCHEMA.md` for tables, RLS, grants, storage bucket, and how to apply.
- Auth and login: route groups `(auth)` and `(app)`, login and forgot-password screens, proxy session refresh and redirects, server-side `getUser()` validation, sign out, Account section with change password, `next` sanitiser and password validator tests. See `docs/AUTH.md`.
- Step 5a built: data layer (`src/lib/data`) with a pure row mapper and summary builder, real farm panel, `/farms` grid, Add farm dialog/sheet, bulk add, Edit farm, Toast, UK date formatting, pure validation and bulk parsing, and the 0004 farm functions with checks. Mock farms removed. All 89 tests pass, including the original 30.
- Step 5b built: the Dashboard at "/" (`src/app/(app)/page.tsx`, `src/components/dashboard/`, `src/lib/data/dashboard.ts`, `build-dashboard.ts`, `timeline.ts`, and phrase/greeting pure functions in `src/lib/format/`). Real data through the existing session-scoped Supabase server client. `buildDashboard(input, today)` is pure and tested, plus `buildSeasonTimeline`, window/date stage phrases, and the London-hour greeting. Screen matches the Dashboard exports: KPI cards (Overdue, Next 14 days, Done this month, Farms), Needs attention, Farm progress, Season timeline, Coming up, both themes, 8-row caps with "+ N more" and "View all N farms". Add farm and Edit farm already revalidate "/" and "/farms" via `refreshFarmLists`.
- Step 5c built: the Farm detail page at `/farms/[id]` (header, stage timeline, Notes and Photos). `getFarmDetail` loads the farm, templates, windows, alert settings, stages, 50 newest notes and 60 newest photos in parallel, then runs the schedule engine. `buildStageRows` is pure and tested (rule text from templates, done with and without dates, date and window text, overrides, unscheduled, overdue, open window, next up, all done). Photos use server-signed URLs in one batch with a 1 hour expiry. Notes and photos are added and deleted through server actions that call `auth.getUser()`, validate with pure functions, and revalidate the farm page. The upload flow shrinks each image in the browser to 1600px JPEG at 0.8, asks the server for a UUID path, uploads with the user's session, then registers the row with `author_name`; failures delete the object. Settings has a Display name field. The `unscheduled` StatusPill variant is added.
- Step 5d built: Mark done, undo, manual stage dates, planting-date changes, Dashboard actions, completion author names, notes and photo linking, plus migration-specific checks.
- Step 5e built: `/alerts` loads recipients and timing through the signed-in Supabase session, supports recipient changes and timing saves, shows an email preview from the pure plain-text email renderers, and handles missing alert settings with the required seed migration message. `src/lib/email/` and `src/lib/alerts/validate.ts` have focused Vitest coverage. No SQL or sending code was added. The Alert settings export images were not present in `design/` when checked; the page follows `DESIGN.md` and `EMAILS.md`.
- Step 5f built: lifecycle editor, server validation and impact preview, and migration `0007_lifecycle_editor.sql`. Timing values are editable in the app; `src/lib/schedule/defaults.ts` is a test and seed reference and may differ from live values.
- Step 5g-1 done: Order seedlings lifecycle, weekly overdue reminders, clearing-window nudges, and migration `0009_order_seedlings_and_nudge.sql` are applied.
- Step 5h done: the Schedule page and Dashboard links are built. All v1 screens are complete.
- Step 6a done: HTML email rendering, the daily alert planner and the `/dev/emails` preview are implemented. The preview should be removed before launch.
- Migrations 0001–0013 are applied to the live database.

## Decisions
- Alerts are email only (Resend). WhatsApp and SMS are dropped.
- Round-weeding and herbicide are combined at months 3, 7 and 11; first fertilizer is at month 4; second fertilizer is at month 12. The owner confirmed these timings and herbicide treatment.
- Planting dates for the four existing farms are approximate; see `PRODUCT.md`. Uzor Timber and Obaoba need monitoring only, with no yearly lifecycle repeat.
- Dry-season months remain pending owner confirmation.
- No public sign-up. The two users are invited from the Supabase dashboard; the app only calls `signInWithPassword`.

## Next (in order)
1. Deploy.
2. Compress `public/login-moss.jpg` below 300 KB and confirm its licence before launch.

The dev pages now return 404 in production. Delete `/dev/tokens` and `/dev/emails` when they are no longer useful in development.

## Waiting on
- Apply `supabase/migrations/0013_merge_herbicide_into_weeding.sql` and run `supabase/checks/0013_checks.sql` to complete step 5i; the migration requires zero farms.
- The corrected dry-season months and whether a monitoring reminder is wanted later, as listed in `PRODUCT.md`.
- Project domain, so Resend can send verified email
- Resend configured as custom SMTP, so real password reset can replace the forgot-password stub
- Phase 2 designs (Costs, Workers) not made yet

## Open items
- The Schedule farm filter is still a native select. A searchable picker is deferred until it can be built with existing primitives; see `docs/POLISH.md`.
- The Farms density switch is deferred until the farm count approaches 25; search shipped now by owner decision.
- `renderDoneNotice` inputs omit `farmId`, while the email-link rule says each message links to `/farms/${farmId}`. The current done notice links to `appUrl` until that contract is clarified.
- `/forgot-password` is a stub with no email. Replace it after Resend SMTP is set up (TODO in the page and `docs/AUTH.md`).
- The login desktop panel uses `public/login-moss.jpg`, which is now present. The file is 375 KB, above the 300 KB guidance in `docs/POLISH.md`; compress it before launch.
- The Farms page has no dedicated design export. It reuses the shared cards and tokens for now and is on the polish list in `docs/POLISH.md`.
- The Farm detail page shows the 50 newest notes and 60 newest photos with no paging yet. Revisit when farms collect more.

## Notes for the next agent
- Dry-season months are still pending owner confirmation. Keep timings editable in `stage_templates` and `season_windows`.
- The screen exports folder is `design/`. If references to `designs/` remain anywhere, fix them.
- Read `docs/ENGINE.md` for the schedule engine rules, public API, and alert key format.
- Read `docs/SCHEMA.md` for the database schema, security policies and migration-specific check files.
- Read `docs/AUTH.md` for the login flow, route groups, session validation, display name, and the no-sign-up rules.
- Read `docs/STATUS.md` and `docs/POLISH.md` before starting a screen.
- Photos live in the private `farm-photos` bucket. Sign paths on the server with `createSignedUrls`; never store or render a public URL.
- The database types in `src/lib/supabase/database.types.ts` are hand-written. Regenerate with `npx supabase gen types typescript` once the CLI is connected.
