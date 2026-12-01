import {
  dateToYmd,
  joinState,
  sessionsBetween,
  todayIst,
  type BatchSchedule,
  type OverrideRow,
} from "@/lib/lectures";

// A student's attendance on one class day: the admin's mark if there is one,
// otherwise whether they pressed Join on the site.
export type DayStatus = { present: boolean; source: "MANUAL" | "SHEET" | "AUTO" };

export function dayStatus(
  mark: { present: boolean; source: string } | undefined,
  joined: boolean
): DayStatus {
  if (mark) return { present: mark.present, source: mark.source === "SHEET" ? "SHEET" : "MANUAL" };
  return { present: joined, source: "AUTO" };
}

// Class days that have started (not cancelled) between two dates, newest first.
export function heldClassDays(
  batch: BatchSchedule,
  overrides: OverrideRow[],
  fromYmd: string,
  toYmd = todayIst()
): string[] {
  if (fromYmd > toYmd) return [];
  return sessionsBetween(batch, overrides, fromYmd, toYmd)
    .filter((s) => s.status !== "cancelled" && joinState(s) !== "upcoming")
    .map((s) => s.date)
    .reverse();
}

export const key = (userId: string, date: Date | string) =>
  `${userId}|${typeof date === "string" ? date : dateToYmd(date)}`;
