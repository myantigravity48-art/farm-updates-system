import { createHash } from "node:crypto";
import { todayInLondon } from "@/lib/schedule";
import { planDailyAlerts, type DailyAlertPlanInput, type PlannedRecipientAlerts, type SentAlertKey } from "@/lib/email/plan";
import { renderAlertEmail } from "@/lib/email/render";
import { renderAlertEmailHtml } from "@/lib/email/render-html";
import { isWithinSendWindow } from "./window";

export interface ClaimedAlert extends Pick<SentAlertKey, "farmStageId" | "recipientId" | "alertType" | "occurrenceKey"> { id: string }
/**
 * An unfinished log row. Pending rows are claims whose finish never landed; failed rows are
 * those that must never be claimed again. Neither is treated as sent by the planner.
 */
export interface OpenAlertRow extends Pick<SentAlertKey, "recipientId" | "farmStageId" | "alertType" | "occurrenceKey"> {
  id: string;
  status: "pending" | "failed";
  attempts: number;
  claimedAt: string;
  error: string | null;
}
export interface AlertJobData extends Omit<DailyAlertPlanInput, "today" | "sent"> {
  settings: DailyAlertPlanInput["settings"] & { sendHourLondon: number };
  recipients: Array<DailyAlertPlanInput["recipients"][number] & { email: string }>;
  sent: SentAlertKey[];
  openRows?: OpenAlertRow[];
}
export interface AlertJobDependencies {
  now: () => Date;
  loadData: () => Promise<AlertJobData>;
  claim: (recipientId: string, keys: PlannedRecipientAlerts["keys"]) => Promise<ClaimedAlert[]>;
  send: (input: { recipientId: string; email: string; subject: string; html: string; text: string; idempotencyKey: string }) => Promise<{ ok: true; id: string } | { ok: false; retry: boolean; errorCode: string }>;
  finish: (ids: string[], status: "sent" | "failed", providerMessageId: string | null, error: string | null) => Promise<void>;
}

export interface AlertJobOptions { dryRun: boolean; force: boolean }

/** A row is claimed at most this many times in total; the fifth failure is terminal. */
export const MAX_SEND_ATTEMPTS = 5;

const pause = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));
const FINISH_ATTEMPTS = 2;

function openRowKey(row: Pick<OpenAlertRow, "recipientId" | "farmStageId" | "alertType" | "occurrenceKey">): string {
  return `${row.recipientId}|${row.farmStageId}|${row.alertType}|${row.occurrenceKey}`;
}

/** Retries the finish call once in process. Returns false when both attempts failed. */
async function finishOnce(deps: AlertJobDependencies, ids: string[], status: "sent" | "failed", providerMessageId: string | null, error: string | null): Promise<boolean> {
  for (let attempt = 0; attempt < FINISH_ATTEMPTS; attempt += 1) {
    try {
      await deps.finish(ids, status, providerMessageId, error);
      return true;
    } catch {
      continue;
    }
  }
  return false;
}

function matchEntry(entry: PlannedRecipientAlerts["entries"][number], row: ClaimedAlert): boolean {
  return entry.key.farmStageId === row.farmStageId && entry.key.alertType === row.alertType && entry.key.occurrenceKey === row.occurrenceKey;
}

/** Stable for the same claimed rows on any day, so a retry reuses the provider idempotency key. */
export function buildAlertIdempotencyKey(recipientId: string, claimedIds: string[]): string {
  const idDigest = createHash("sha256").update(claimedIds.slice().sort().join("\n")).digest("hex");
  return `${recipientId}:${idDigest}`;
}

export async function runDailyAlerts(deps: AlertJobDependencies, options: AlertJobOptions) {
  const now = deps.now();
  const today = todayInLondon(now);
  const data = await deps.loadData();
  if (!options.force && !isWithinSendWindow(now, data.settings.sendHourLondon)) return { ok: true, skipped: "not send hour" } as const;
  const plans = planDailyAlerts({ ...data, today, recipients: data.recipients });
  const recipientById = new Map(data.recipients.map((recipient) => [recipient.id, recipient]));
  if (!data.recipients.some((recipient) => recipient.enabled) || plans.length === 0) return { ok: true, skipped: "nothing to send" } as const;
  if (options.dryRun) {
    const alertsByType: Record<string, number> = {};
    for (const plan of plans) for (const item of plan.items) alertsByType[item.type] = (alertsByType[item.type] ?? 0) + 1;
    return { ok: true, dryRun: true, recipientsWithAlerts: plans.length, alertsByType } as const;
  }

  let sentCount = 0;
  let failedCount = 0;
  let expiredCount = 0;
  let exhaustedCount = 0;
  let rateLimited = false;
  let hasSent = false;
  const openRows = data.openRows ?? [];
  const claimedOnEarlierDay = (row: OpenAlertRow) => row.status === "pending" && todayInLondon(new Date(row.claimedAt)) < today;

  const stalePending = openRows.filter(claimedOnEarlierDay);
  if (stalePending.length) {
    const closed = await finishOnce(deps, stalePending.map((row) => row.id), "failed", null, "expired");
    if (closed) expiredCount = stalePending.length;
    else console.error(JSON.stringify({ event: "alert_expire_failed", rows: stalePending.length }));
  }
  const blocked = new Set(openRows.filter((row) => (row.status === "failed" && (row.error === "expired" || row.attempts >= MAX_SEND_ATTEMPTS)) || claimedOnEarlierDay(row)).map(openRowKey));

  const recipients: Array<{ index: number; alertCount: number; status: "sent" | "failed" | "skipped" }> = [];
  for (let index = 0; index < plans.length; index += 1) {
    const plan = plans[index];
    const recipient = recipientById.get(plan.recipientId)!;
    const claimableKeys = plan.keys.filter((key) => !blocked.has(openRowKey({ recipientId: plan.recipientId, ...key })));
    exhaustedCount += plan.keys.length - claimableKeys.length;
    if (!claimableKeys.length) {
      recipients.push({ index: index + 1, alertCount: 0, status: "skipped" });
      continue;
    }
    const claimed = await deps.claim(plan.recipientId, claimableKeys);
    const ids = claimed.map((row) => row.id);
    try {
      const entries = plan.entries.filter((entry) => claimed.some((row) => matchEntry(entry, row)));
      if (!claimed.length || !entries.length) {
        recipients.push({ index: index + 1, alertCount: 0, status: "skipped" });
        continue;
      }
      const items = entries.map(({ item }) => item);
      const common = { alerts: items, today, appUrl: process.env.APP_URL ?? "" };
      const plain = renderAlertEmail(common);
      const html = renderAlertEmailHtml(common);
      if (hasSent) await pause(600);
      const result = await deps.send({
        recipientId: recipient.id,
        email: recipient.email,
        subject: plain.subject,
        html: html.html,
        text: plain.text,
        idempotencyKey: buildAlertIdempotencyKey(recipient.id, ids),
      });
      hasSent = true;
      if (result.ok) {
        const recorded = await finishOnce(deps, ids, "sent", result.id, null);
        if (!recorded) console.error(JSON.stringify({ event: "alert_finish_failed", rows: ids.length }));
        sentCount += entries.length;
        recipients.push({ index: index + 1, alertCount: entries.length, status: "sent" });
      } else {
        await deps.finish(ids, "failed", null, result.errorCode);
        failedCount += entries.length;
        recipients.push({ index: index + 1, alertCount: entries.length, status: "failed" });
        if (result.retry && result.errorCode === "resend_429") { rateLimited = true; break; }
      }
    } catch (error) {
      await deps.finish(ids, "failed", null, error instanceof Error ? "job_exception" : "job_unknown_error");
      throw error;
    }
  }
  return { ok: failedCount === 0, sentCount, failedCount, expiredCount, exhaustedCount, rateLimited, recipients } as const;
}
