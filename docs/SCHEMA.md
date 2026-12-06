# Database schema

## How to apply

1. Open the Supabase dashboard → SQL Editor.
2. Paste and run `supabase/migrations/0001_schema.sql`. This creates all tables, indexes, the auto-create trigger, the storage bucket, RLS policies, and grants.
3. Paste and run `supabase/migrations/0002_seed.sql`. This inserts the 8 stage templates, 2 season windows, and 1 alert_settings row.
4. Paste and run `supabase/migrations/0004_farm_functions.sql`. This creates the transactional farm-creation functions and their execute grants.
5. Paste and run `supabase/migrations/0005_notes_photos_author.sql`. This adds `author_name` to notes and photos, the newest-first indexes, and the photo storage path check.
6. In the SQL Editor, paste and run `supabase/checks/0005_checks.sql` to verify only the 0005 changes.
7. Paste and run `supabase/migrations/0006_mark_done.sql` to add completion author names and the stage action functions.
8. In the SQL Editor, paste and run `supabase/checks/0006_checks.sql` to verify only the 0006 changes.
9. Run `supabase/checks.sql` when you need to recheck the original schema security rules. It is not a substitute for migration-specific check files.
10. After 0007 and 0008, paste and run `supabase/migrations/0009_order_seedlings_and_nudge.sql`.
11. Run `supabase/checks/0009_checks.sql` to verify the lifecycle as it stood after migration 0009 (the historical check expects its then-current 9-stage set), farm-stage coverage, privileges, alert settings and function grants.
12. Paste and run `supabase/migrations/0010_recipient_phone.sql` to add the optional recipient phone reference. It preserves authenticated CRUD on recipients and leaves the existing RLS policy unchanged; anon remains excluded.
13. Run `supabase/checks/0010_checks.sql` to verify the phone column, anon exclusion and phone constraint.
14. Paste and run `supabase/migrations/0011_alert_send_claims.sql` to add alert claims, retry tracking and the service-role-only claim/finish functions.
15. Run `supabase/checks/0011_checks.sql` to verify the constraints, functions, grants and columns.
16. Paste and run `supabase/migrations/0012_done_notice_setting.sql` to add the default-on `alert_settings.done_notice_enabled` switch.
17. Run `supabase/checks/0012_checks.sql` to verify the required column, default value and anonymous privilege exclusion.
18. Confirm `public.farms` is empty before applying `supabase/migrations/0013_merge_herbicide_into_weeding.sql`. This migration refuses to run when farms exist; do not delete farm data just to apply it.
19. Run `supabase/checks/0013_checks.sql` to verify the eight-stage lifecycle and farm-stage coverage.
20. Paste and run `supabase/migrations/0014_persist_lifecycle_offset_days.sql` to replace `save_lifecycle` with the current definition that persists `offset_days` and raises `save_mismatch` if a submitted stage or window value does not reach its table. This agent wrote the migration and its checks but did not apply them to Supabase.
21. Run `supabase/checks/0014_checks.sql` to verify the function keeps its security settings, a changed days offset persists and reads back, and execute stays authenticated-only.

## Tables

| Table | Purpose |
|-------|---------|
| `season_windows` | Recurring date ranges for season-triggered stages. PK is the key (`dry_season`, `planting`). |
| `stage_templates` | The current eight-stage lifecycle definition (after migration 0013). Position is unique. Season-window rows use `window_key`; after-planting rows use `offset_months`; after-stage-done rows use `anchor_window_key` and `offset_days`. |
| `farms` | One row per farm plot. Unique index on `lower(name)`. `schedule_anchor_date` defaults to today but the app sets it explicitly. `created_by` references `auth.users`. |
| `farm_stages` | One row per farm per stage template (auto-created by trigger). Tracks done state, done date, completion author and name, note, and due-date override. Unique on `(farm_id, template_id)`. |
| `notes` | Free-text notes on a farm or a specific stage. `author_name` stores the writer's display name at the time of writing. |
| `photos` | Photo metadata. The file lives in the `farm-photos` storage bucket; `storage_path` points to it. `author_name` stores the uploader's display name. |
| `recipients` | Email recipients for alerts, with an optional phone reference. Unique index on `lower(email)`. Alerts are sent by email only. |
| `alert_settings` | Single-row config table (PK is `boolean default true check (id)`). Controls heads-up days, reminder days, weekly overdue repeat, 14-day window nudges (0–60; 0 disables them), London send hour, and whether marked-done notices are enabled. |
| `notification_log` | One row per alert (`heads_up`, `reminder`, `overdue`, `window_open`, or `done_notice`) with `pending`, `sent` or `failed` status. Unique on `(farm_stage_id, recipient_id, alert_type, occurrence_key)` to enforce idempotency. |

All `auth.users` references (`created_by` and `done_by`) are nullable and use `ON DELETE SET NULL`, preserving farm records, notes, and photos when a user is deleted.

## Auto-create trigger

When a row is inserted into `farms`, a trigger function inserts one `farm_stages` row (is_done = false) for every row in `stage_templates`. The function uses `security invoker` and `set search_path = ''` with all objects schema-qualified.

## Farm functions

`0004_farm_functions.sql` adds two transactional functions. Both use `security invoker` and `set search_path = ''`, and every object name is schema-qualified, so row-level security and `auth.uid()` apply to the signed-in user.

| Function | Arguments | Returns | Purpose |
|----------|-----------|---------|---------|
| `create_farm` | `p_name text, p_location text, p_size_value numeric, p_size_unit text, p_notes text, p_current_position int, p_planting_date date, p_anchor_date date` | `uuid` | Inserts one farm, lets the trigger create its stages, then marks every stage before `p_current_position` as done. The planting stage is found by `stage_templates.window_key = 'planting'`, never by a position literal. When planting is already past, its `done_date` is set to `p_planting_date`. |
| `create_farms_bulk` | `p_rows jsonb, p_anchor_date date` | `int` | Creates each row at the minimum template position by calling `create_farm`. All rows succeed or none do. Rejects more than 100 rows. A duplicate name returns `row N: a farm with that name already exists`. |

`create_farm` rejects a blank name, a position outside the minimum to maximum `stage_templates.position`, a missing planting date when the chosen stage is after planting, and a planting date when the chosen stage is not after planting. Migration 0013 replaces the original literal lower bound with the data-driven minimum.

`execute` is revoked from `public` and `anon`, and granted to `authenticated` only. The existing checks confirm both functions exist and that `anon` and `public` cannot execute them.

## Storage

- Bucket: `farm-photos`, private (public = false), 10 MB file size limit, allowed MIME types: jpeg, png, webp, gif.
- Storage policies: authenticated users can select, insert, update, and delete objects in the bucket. Each policy also rejects anonymous JWTs, so anonymous sign-ins cannot access it.
- Object paths are `<farm_id>/<uuid>.jpg`. The server action generates the UUID and returns the path; the browser uploads the re-encoded JPEG with the user's session.
- The Farm detail page never renders a public URL. Signed URLs are created server-side in one batch call with a 1 hour expiry, and a photo whose signature fails shows a placeholder tile.
- A database check (`photos_storage_path_prefix_check`) rejects any row whose `storage_path` does not start with its own `farm_id` and a slash.

## Farm detail additions (0005)

`0005_notes_photos_author.sql` adds:

| Change | Detail |
|--------|--------|
| `notes.author_name` | Nullable text. The display name captured when the note was added, so the record survives a user being deleted. |
| `photos.author_name` | Nullable text. The display name captured when the photo was added. |
| `notes_farm_created_at_idx` | `(farm_id, created_at desc)` for the newest-first note list. |
| `photos_farm_created_at_idx` | `(farm_id, created_at desc)` for the newest-first photo grid. |
| `photos_storage_path_prefix_check` | `left(storage_path, length(farm_id::text) + 1) = farm_id::text || '/'`. |

`supabase/checks/0005_checks.sql` contains four numbered checks for the columns, indexes, constraint and existing photo rows. Each query has an exact `EXPECT:` result above it.

## Mark done additions (0006)

`0006_mark_done.sql` adds nullable `farm_stages.done_by_name` and four `SECURITY INVOKER` functions with an empty search path and fully qualified objects. They keep RLS in force, revoke execution from `public` and `anon`, and grant it to `authenticated` only:

| Function | Purpose |
|----------|---------|
| `mark_stage_done` | Records a completion and updates `farms.planting_date` when the planting stage is completed. |
| `undo_stage_done` | Clears completion fields; planting cannot be undone while a later after-planting stage is done. |
| `set_planting_date` | Updates a completed planting stage and farm date when completed later work remains on or after that date. |
| `set_stage_due_override` | Sets or clears an open stage's manual due date. |

Function exceptions begin with stable codes for friendly app messages. `supabase/checks/0006_checks.sql` verifies the four functions, execute grants, and the author-name column.

## RLS policies

## Stage-name cleanup (0008)

`0008_shorten_stage_names.sql` shortens the seeded stage at position 1 to `Land clearing` when its current name exceeds 60 characters. It is safe to run after the app-side rename. Run `supabase/checks/0008_checks.sql`; it should return no stage names over 60 characters or blank names.

## Lifecycle editor additions (0007)

`0007_lifecycle_editor.sql` adds nullable `updated_at` and `updated_by_name` columns to `stage_templates` and `season_windows`. Migration `0009_order_seedlings_and_nudge.sql` adds the Order seedlings trigger, nudge settings and updated lifecycle save/mark/undo functions. Authenticated UPDATE on stage templates is restricted to `name`, `offset_months`, `offset_days`, `updated_at`, and `updated_by_name`.

Migration 0009 inserted Order seedlings at position 2, found its clearing anchor by `dry_season`, backfilled one farm-stage row per existing farm, and made `save_lifecycle` validate `offset_days` (0–365) for after-stage-done rows. Its migration-specific check verifies the lifecycle as it stood after 0009; migration 0013 changes the live lifecycle to eight stages. `mark_stage_done` rejects completion before a dated anchor with `before_anchor`; `undo_stage_done` rejects undoing an anchor with completed dependent work. It changes overdue repeats to 7 days and adds `window_nudge_days` with a 14-day default and a 0–60 check. The migration also allows `window_open` in `notification_log.alert_type`.

The `SECURITY INVOKER` function `public.save_lifecycle(jsonb,jsonb,text)` validates the full lifecycle and updates both tables atomically. It calls `public.lifecycle_days_in_month(integer)`, an immutable SQL helper that uses February = 28 for window validation. The helper and save function revoke execution from `public` and `anon`, and grant it to `authenticated`. Migration 0009 replaces `save_lifecycle` while preserving its validation rules and adding `offset_days` validation.

Migration `0010_recipient_phone.sql` adds nullable `recipients.phone` with a trimmed length check of 1–30 characters when present. The original table-level grant gives authenticated users CRUD on all columns, including this one. Migration 0010 explicitly preserves that grant, revokes anon/public table privileges, and does not alter recipient RLS policies. `supabase/checks/0010_checks.sql` contains only its numbered checks.

The timings described as placeholders in `PRODUCT.md` are now editable in the app. `src/lib/schedule/defaults.ts` remains only a seed and test reference and may differ from the live database values.

Migration `0012_done_notice_setting.sql` adds `done_notice_enabled boolean not null default true`. It does not change grants or policies. The original `0001_schema.sql` grants `SELECT, UPDATE` to `authenticated` and defines the authenticated read/update policies for `alert_settings`; the same migration revokes table privileges from `anon` and `public`. This was confirmed by inspecting those statements; the 0012 checks query separately confirms there are no `anon` table grants.

## Lifecycle merge (0013)

`0013_merge_herbicide_into_weeding.sql` requires that `farms` is empty, removes the after-planting Herbicide template at month 3, and assigns the eight target stage positions by trigger attributes and offsets. It renames the three round-weeding templates and updates their `updated_at` and `updated_by_name` fields. A final assertion rolls back if the ordered template set is not exactly the target lifecycle. It also replaces `create_farm` and `create_farms_bulk` so their initial and lower stage positions come from `stage_templates`, not hard-coded values. Run `supabase/checks/0013_checks.sql` after applying it; the migration itself is not applied by this repository task.

## Lifecycle offset persistence (0014)

`0014_persist_lifecycle_offset_days.sql` replaces `public.save_lifecycle(jsonb,jsonb,text)` with the same security invoker function, empty search path, execute grants and input validation as the 0009 definition. The stage update writes `name`, `offset_months` and `offset_days`; 0009 already included `offset_days`, and 0014 keeps it. After both updates the function raises `save_mismatch` if any submitted value did not reach `stage_templates` or `season_windows`.

The server action `saveLifecycle` re-reads both tables after the RPC and returns the saved rows only when they equal the submitted draft; otherwise it returns a clear error and the editor keeps its form values. `supabase/checks/0014_checks.sql` proves the round-trip with a rolled-back transaction. This repository task wrote 0014 and its checks but did not apply them.

Every table has row-level security enabled. No table is accessible to the `anon` role. Every authenticated policy (including storage) also rejects a JWT whose `is_anonymous` claim is true, so anonymous sign-ins cannot read or write data.

| Table | authenticated | service_role |
|-------|--------------|--------------|
| `farms` | select, insert, update, delete | all |
| `farm_stages` | select, insert, update, delete | all |
| `notes` | select, insert, update, delete | all |
| `photos` | select, insert, update, delete | all |
| `recipients` | select, insert, update, delete | all |
| `stage_templates` | select, update | all |
| `season_windows` | select, update | all |
| `alert_settings` | select, update | all |
| `notification_log` | select | all |

The two invited users have equal permissions. The alert job writes to `notification_log` using the service-role key in `src/lib/supabase/admin.ts`, imported only by the daily alert job.

## Grants

- `anon` and `public`: all privileges revoked on the public schema's tables, sequences, functions, and schema itself.
- `authenticated`: granted only the operations matching the RLS policies above.
- `service_role`: full access to all tables, sequences, and functions.
- Schema usage granted to `authenticated` and `service_role`.

## App wiring

- `src/lib/supabase/client.ts` — browser client using `createBrowserClient` from `@supabase/ssr`.
- `src/lib/supabase/server.ts` — server client using `createServerClient` with Next.js `cookies()`.
- `src/lib/supabase/database.types.ts` — hand-written types mirroring the schema through migration 0012. Regenerate later with `npx supabase gen types typescript`.
- `.env.example` — placeholder variable names. Copy to `.env.local` and fill in real values.

## Environment variables

| Variable | Where to find it |
|----------|-----------------|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase dashboard → Settings → API → Project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase dashboard → Settings → API → Publishable key |

## Dashboard settings

After applying the migrations, disable public sign-up and anonymous sign-ins in the Supabase dashboard. Invite the two users instead; they have the same authenticated permissions. Keep the service-role key only in server-side deployment secrets, never in the app or repository.

## Alert claim additions (0011)

Migration `0011_alert_send_claims.sql` adds `claimed_at` and `attempts`. Claiming is one atomic upsert: failed alerts can be reclaimed immediately, and pending claims become reclaimable after 30 minutes. Fresh pending and sent rows are not returned. `finish_alert_rows` updates pending rows only and accepts only sent or failed outcomes. Both functions are `SECURITY INVOKER`, use an empty search path, and are executable only by `service_role`. The existing RLS and table grants are unchanged. `supabase/checks/0011_checks.sql` verifies only these migration additions.
