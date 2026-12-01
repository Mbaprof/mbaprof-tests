import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { dayStatus, heldClassDays, key } from "@/lib/attendance";
import { dateToYmd, formatClock, formatDay, isValidYmd, todayIst } from "@/lib/lectures";
import { prisma } from "@/lib/prisma";

import { AttendanceRegister, type RegisterRow } from "./attendance-register";
import { AttendanceUpload } from "./attendance-upload";

export const metadata: Metadata = { title: "Attendance | MBAProf Tests" };

export default async function AttendancePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ date?: string }>;
}) {
  const { id } = await params;
  const { date: dateParam } = await searchParams;
  const today = todayIst();

  const [batch, students, overrides, allMarks, allJoins, firstLecture] = await Promise.all([
    prisma.batch.findUnique({ where: { id } }),
    prisma.user.findMany({
      where: { batchId: id, role: "STUDENT" },
      select: { id: true, name: true, email: true, phone: true },
      orderBy: { name: "asc" },
    }),
    prisma.classOverride.findMany({ where: { batchId: id } }),
    prisma.attendanceMark.findMany({
      where: { batchId: id },
      select: { userId: true, classDate: true, present: true, source: true },
    }),
    prisma.lectureJoin.findMany({
      where: { batchId: id },
      select: { userId: true, classDate: true, joinedAt: true },
    }),
    prisma.lecture.findFirst({
      where: { batchId: id },
      orderBy: { classDate: "asc" },
      select: { classDate: true },
    }),
  ]);
  if (!batch) notFound();

  // The course starts at the first class with any record (a topic, recording,
  // join or mark); before that, scheduled days were not real classes.
  const firstDates = [
    firstLecture?.classDate,
    ...allJoins.map((j) => j.classDate),
    ...allMarks.map((m) => m.classDate),
  ]
    .filter((d): d is Date => !!d)
    .map(dateToYmd)
    .sort();
  const courseStart = firstDates[0] ?? todayIst(batch.createdAt);
  const heldDays = heldClassDays(batch, overrides, courseStart, today);

  const date =
    dateParam && isValidYmd(dateParam) ? dateParam : heldDays[0] ?? today;

  const markByKey = new Map(allMarks.map((m) => [key(m.userId, m.classDate), m]));
  const joinByKey = new Map(allJoins.map((j) => [key(j.userId, j.classDate), j]));

  const rows: RegisterRow[] = students.map((s) => {
    const mark = markByKey.get(key(s.id, date));
    const join = joinByKey.get(key(s.id, date));
    return {
      userId: s.id,
      name: s.name,
      email: s.email,
      phone: s.phone,
      joinedAt: join ? formatClock(join.joinedAt) : null,
      mark: mark ? { present: mark.present, source: mark.source } : null,
    };
  });

  // Summary over every class held so far.
  const summary = students
    .map((s) => {
      const attended = heldDays.filter(
        (d) => dayStatus(markByKey.get(key(s.id, d)), joinByKey.has(key(s.id, d))).present
      ).length;
      return { ...s, attended };
    })
    .sort((a, b) => a.attended - b.attended || a.name.localeCompare(b.name));
  const held = heldDays.length;

  const dayOptions = heldDays.includes(date) ? heldDays : [date, ...heldDays];

  return (
    <div className="mx-auto max-w-4xl">
      <Link href={`/admin/batches/${batch.id}`} className="text-sm text-brand-navy hover:underline">
        ← Back to {batch.name}
      </Link>
      <h1 className="mt-2 text-2xl font-bold text-brand-navy">Attendance · {batch.name}</h1>
      <p className="mt-1 text-sm text-brand-ink/60">
        Students who pressed Join on the site are counted present automatically. Mark anyone by hand
        or upload a sheet; your marks always win over the automatic record.
      </p>

      <form method="get" className="mt-6 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="day" className="block text-xs font-medium text-brand-ink/70">
            Class day
          </label>
          <select
            id="day"
            name="date"
            defaultValue={date}
            className="mt-1 rounded-md border border-black/10 bg-white px-3 py-2 text-sm"
          >
            {dayOptions.map((d) => (
              <option key={d} value={d}>
                {formatDay(d)}
                {d === today ? " (today)" : ""}
              </option>
            ))}
          </select>
        </div>
        <button
          type="submit"
          className="cursor-pointer rounded-md border border-brand-navy/20 px-4 py-2 text-sm font-semibold text-brand-navy hover:bg-brand-navy hover:text-white"
        >
          Open
        </button>
      </form>
      <form method="get" className="mt-2 flex flex-wrap items-center gap-2 text-xs text-brand-ink/60">
        <label htmlFor="other-date">Another date (an extra class):</label>
        <input
          id="other-date"
          type="date"
          name="date"
          max={today}
          className="rounded-md border border-black/10 bg-white px-2 py-1 text-sm"
        />
        <button type="submit" className="cursor-pointer font-semibold text-brand-navy hover:underline">
          Open
        </button>
      </form>

      <section className="mt-6 rounded-2xl border border-black/5 bg-white p-5 shadow-[0_2px_10px_rgba(11,29,46,0.05)] sm:p-6">
        <h2 className="text-base font-semibold text-brand-navy">Register for {formatDay(date)}</h2>
        {students.length === 0 ? (
          <p className="mt-3 text-sm text-brand-ink/60">No students in this batch yet.</p>
        ) : (
          <AttendanceRegister
            // Start afresh whenever the saved marks change (after Save, Clear or an upload).
            key={`${date}:${rows.map((r) => (r.mark ? (r.mark.present ? "p" : "a") : "-")).join("")}`}
            batchId={batch.id}
            date={date}
            rows={rows}
          />
        )}
      </section>

      {students.length > 0 && (
        <section className="mt-6 rounded-2xl border border-black/5 bg-white p-5 shadow-[0_2px_10px_rgba(11,29,46,0.05)] sm:p-6">
          <h2 className="text-base font-semibold text-brand-navy">Upload a sheet for {formatDay(date)}</h2>
          <p className="mt-1 text-sm text-brand-ink/60">
            Excel (.xlsx) or CSV with an <strong>Email</strong> or <strong>Phone</strong> column (Name
            also works), and optionally a <strong>Status</strong> column (P / A, Present / Absent).
            Without a Status column, everyone listed is marked present. Zoom&apos;s participant report
            works as it is.
          </p>
          <AttendanceUpload
            key={date}
            batchId={batch.id}
            date={date}
            batchName={batch.name}
            students={students.map((s) => ({ name: s.name, email: s.email, phone: s.phone ?? "" }))}
          />
        </section>
      )}

      <section className="mt-6 rounded-2xl border border-black/5 bg-white p-5 shadow-[0_2px_10px_rgba(11,29,46,0.05)] sm:p-6">
        <h2 className="text-base font-semibold text-brand-navy">Summary</h2>
        <p className="mt-1 text-sm text-brand-ink/60">
          {held === 0
            ? "No classes held yet."
            : `${held} class${held === 1 ? "" : "es"} held since ${formatDay(courseStart)}. Lowest attendance first.`}
        </p>
        {held > 0 && students.length > 0 && (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[28rem] text-sm">
              <thead>
                <tr className="border-b border-black/10 text-left text-xs uppercase tracking-wide text-brand-ink/50">
                  <th className="py-2 pr-3 font-semibold">Student</th>
                  <th className="py-2 pr-3 font-semibold">Attended</th>
                  <th className="py-2 font-semibold">%</th>
                </tr>
              </thead>
              <tbody>
                {summary.map((s) => {
                  const pct = Math.round((s.attended / held) * 100);
                  return (
                    <tr key={s.id} className="border-b border-black/5 last:border-0">
                      <td className="py-2 pr-3">
                        <p className="font-medium text-brand-ink">{s.name}</p>
                        <p className="text-xs text-brand-ink/50">{s.email}</p>
                      </td>
                      <td className="py-2 pr-3 text-brand-ink/80">
                        {s.attended} of {held}
                      </td>
                      <td className="py-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                            pct >= 75
                              ? "bg-green-100 text-green-700"
                              : pct >= 50
                                ? "bg-amber-100 text-amber-700"
                                : "bg-red-100 text-red-700"
                          }`}
                        >
                          {pct}%
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
