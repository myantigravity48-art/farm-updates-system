const londonHourFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", hourCycle: "h23" });

/** Number of London civil hours after the earliest send hour during which the job may run. */
export const SEND_WINDOW_HOURS = 4;

/** Returns the Europe/London civil hour (0-23) for an explicit instant. */
export function londonHour(now: Date): number {
  return Number(londonHourFormat.formatToParts(now).find((part) => part.type === "hour")?.value);
}

/** True from the earliest send hour up to, but not including, four hours later in London. */
export function isWithinSendWindow(now: Date, sendHour: number): boolean {
  const hour = londonHour(now);
  return hour >= sendHour && hour < sendHour + SEND_WINDOW_HOURS;
}
