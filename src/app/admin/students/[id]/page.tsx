import type { Batch } from "@prisma/client";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { auth } from "@/auth";
import { ProgressTrend } from "@/components/progress-trend";
import { istDate, istDateTime } from "@/lib/admin";
import { dayStatus, heldClassDays } from "@/lib/attendance";
import { dateToYmd, formatDay, todayIst } from "@/lib/lectures";
import { formatMarks } from "@/lib/marking";
import { prisma } from "@/lib/prisma";

export const metadata: Metadata = { title: "Student report | MBAProf Tests" };

export default async function StudentReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // The admin layout redirects too, but it renders alongside the page, so the
  // page checks for itself before reading a student's details.
  const session = await auth();
  if (session?.user?.role !== "ADMIN") redirect("/login");

  const student = await prisma.user.findFirst({
    where: { id, role: "STUDENT" },
    select: {
      name: true,
      email: true,
      phone: true,
      college: true,
      course: true,
      targetExam: true,
      createdAt: true,
      batch: true,
      attempts: {
        orderBy: { startedAt: "desc" },
        select: {
          id: true,
          testId: true,
          startedAt: true,
          submittedAt: true,
          score: true,
          totalMarks: true,
          test: { select: { title: true } },
        },
      },
    },
  });
  if (!student) notFound();

  const attendance = student.batch ? await classAttendance(student.batch, id) : null;

  const submitted = student.attempts.filter((a) => a.submittedAt);

  // Every submitted score on the tests this student has taken, in one query,
  // so each percentile matches the one on the student's own results page.
  const testIds = [...new Set(submitted.map((a) => a.testId))];
  const rows = testIds.length
    ? await prisma.testAttempt.findMany({
        where: { testId: { in: testIds }, submittedAt: { not: null } },
        select: { testId: true, score: true },
      })
    : [];
  const scoresByTest = new Map<string, number[]>();
  for (const row of rows) {
    const list = scoresByTest.get(row.testId) ?? [];
    list.push(row.score ?? 0);
    scoresByTest.set(row.testId, list);
  }
  const percentile = (testId: string, score: number) => {
    const scores = scoresByTest.get(testId) ?? [];
    if (scores.length === 0) return 0;
    return Math.round((scores.filter((s) => s < score).length / scores.length) * 1000) / 10;
  };

  // Newest first, like the list; the graph wants oldest first.
  const scored = submitted
    .filter((a) => a.score !== null && a.totalMarks && a.totalMarks > 0)
    .map((a) => ({
      label: a.test.title,
      date: a.submittedAt!,
      percent: Math.round((a.score! / a.totalMarks!) * 100),
    }));
  const points = [...scored].sort((a, b) => a.date.getTime() - b.date.getTime());

  const average = points.length
    ? `${Math.round(points.reduce((sum, p) => sum + p.percent, 0) / points.length)}%`
    : "-";
  const best = points.length ? `${Math.max(...points.map((p) => p.percent))}%` : "-";
  const latest = points.length ? `${points[points.length - 1].percent}%` : "-";

  const summary = [
    { label: "Tests submitted", value: String(submitted.length) },
    { label: "Started, not submitted", value: String(student.attempts.length - submitted.length) },
    { label: "Average score", value: average },
    { label: "Best score", value: best },
    { label: "Latest score", value: latest },
  ];

  const details = [
    student.email,
    student.phone,
    student.college,
    student.course,
    student.targetExam,
    student.batch ? `Batch ${student.batch.name}` : "No batch",
    `Joined ${istDate.format(student.createdAt)}`,
  ].filter(Boolean);

  return (
    <div>
      <Link href="/admin/students" className="text-sm text-brand-navy hover:underline">
        ← Back to students
      </Link>
      <h1 className="mt-2 text-2xl font-bold text-brand-navy">{student.name}</h1>
      <p className="mt-1 break-words text-sm text-brand-ink/60">{details.join(" · ")}</p>

      <dl className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {summary.map((item) => (
          <div key={item.label} className="rounded-xl border border-black/5 bg-white p-5">
            <dt className="text-xs uppercase tracking-wide text-brand-ink/50">{item.label}</dt>
            <dd className="mt-1 text-2xl font-bold text-brand-navy">{item.value}</dd>
          </div>
        ))}
      </dl>

      {attendance && (
        <section className="mt-8 rounded-xl border border-black/5 bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-brand-navy">Class attendance</h2>
              <p className="mt-0.5 text-sm text-brand-ink/60">
                Every class {student.batch!.name} has held. Present means they pressed Join on the
                site, or an admin marked them.
              </p>
            </div>
            <p className="text-2xl font-bold text-brand-navy">
              {attendance.attended} / {attendance.days.length}
              {attendance.days.length > 0 && (
                <span className="ml-2 text-base text-brand-ink/60">
                  {Math.round((attendance.attended / attendance.days.length) * 100)}%
                </span>
              )}
            </p>
          </div>
          {attendance.days.length === 0 ? (
            <p className="mt-4 text-sm text-brand-ink/60">No class has been held yet.</p>
          ) : (
            <div className="mt-4 max-h-96 overflow-auto">
              <table className="w-full min-w-[30rem] text-left text-sm">
                <thead className="sticky top-0 bg-brand-cream text-xs uppercase tracking-wide text-brand-ink/50">
                  <tr>
                    <th className="px-4 py-2 font-medium">Class day</th>
                    <th className="px-4 py-2 font-medium">Topic</th>
                    <th className="px-4 py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {attendance.days.map((day) => (
                    <tr key={day.date} className="border-b border-black/5 last:border-0">
                      <td className="whitespace-nowrap px-4 py-2 text-brand-ink/70">{formatDay(day.date)}</td>
                      <td className="px-4 py-2 text-brand-ink">{day.topic || "-"}</td>
                      <td className="whitespace-nowrap px-4 py-2">
                        <span className={day.present ? "font-semibold text-green-700" : "font-semibold text-red-700"}>
                          {day.present ? "Present" : "Absent"}
                        </span>
                        {day.source !== "AUTO" && (
                          <span className="ml-1 text-xs text-brand-ink/50">
                            ({day.source === "SHEET" ? "from sheet" : "marked by hand"})
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {points.length >= 2 ? (
        <ProgressTrend
          points={points}
          title="Score over time"
          description={`Score % across ${points.length} submitted attempts, oldest to newest.`}
        />
      ) : (
        <p className="mt-8 text-sm text-brand-ink/60">The score graph appears after two submitted tests.</p>
      )}

      {student.attempts.length === 0 ? (
        <div className="mt-8 rounded-xl border border-dashed border-brand-navy/20 bg-white p-10 text-center text-brand-ink/60">
          This student hasn&apos;t started any test yet.
        </div>
      ) : (
        <div className="mt-8 overflow-x-auto rounded-xl border border-black/5 bg-white">
          <table className="w-full min-w-[36rem] text-left text-sm">
            <thead className="border-b border-black/5 bg-brand-cream/60 text-xs uppercase tracking-wide text-brand-ink/50">
              <tr>
                <th className="px-5 py-3 font-medium">Test</th>
                <th className="px-5 py-3 font-medium">Date</th>
                <th className="px-5 py-3 font-medium">Score</th>
                <th className="px-5 py-3 font-medium">Percentile</th>
              </tr>
            </thead>
            <tbody>
              {student.attempts.map((attempt) => {
                const score = attempt.score ?? 0;
                return (
                  <tr key={attempt.id} className="border-b border-black/5 last:border-0">
                    <td className="px-5 py-4">
                      <Link
                        href={`/admin/tests/${attempt.testId}/results`}
                        className="font-medium text-brand-navy hover:underline"
                      >
                        {attempt.test.title}
                      </Link>
                    </td>
                    <td className="whitespace-nowrap px-5 py-4 text-brand-ink/70">
                      {istDateTime.format(attempt.submittedAt ?? attempt.startedAt)}
                    </td>
                    {attempt.submittedAt ? (
                      <>
                        <td className="whitespace-nowrap px-5 py-4 text-brand-ink/70">
                          {formatMarks(score)} / {attempt.totalMarks}
                        </td>
                        <td className="px-5 py-4 text-brand-ink/70">{percentile(attempt.testId, score)}</td>
                      </>
                    ) : (
                      <td colSpan={2} className="px-5 py-4 text-brand-ink/50">
                        Started, not submitted
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// The classes a batch has held and whether this student was at each one. Counts
// the same way as the batch's attendance page, so the two always agree.
async function classAttendance(batch: Batch, userId: string) {
  const batchId = batch.id;
  const [overrides, marks, joins, lectures, firstMark, firstJoin] = await Promise.all([
    prisma.classOverride.findMany({ where: { batchId } }),
    prisma.attendanceMark.findMany({ where: { batchId, userId } }),
    prisma.lectureJoin.findMany({ where: { batchId, userId }, select: { classDate: true } }),
    prisma.lecture.findMany({
      where: { batchId },
      orderBy: [{ classDate: "asc" }, { part: "asc" }],
      select: { classDate: true, topic: true },
    }),
    prisma.attendanceMark.findFirst({ where: { batchId }, orderBy: { classDate: "asc" }, select: { classDate: true } }),
    prisma.lectureJoin.findFirst({ where: { batchId }, orderBy: { classDate: "asc" }, select: { classDate: true } }),
  ]);

  // The course starts at the first class with any record.
  const courseStart =
    [lectures[0]?.classDate, firstMark?.classDate, firstJoin?.classDate]
      .filter((d): d is Date => !!d)
      .map(dateToYmd)
      .sort()[0] ?? todayIst(batch.createdAt);

  const markByDay = new Map(marks.map((m) => [dateToYmd(m.classDate), m]));
  const joinedDays = new Set(joins.map((j) => dateToYmd(j.classDate)));
  const topicByDay = new Map<string, string>();
  for (const lecture of lectures) {
    const day = dateToYmd(lecture.classDate);
    const topics = [topicByDay.get(day), lecture.topic].filter(Boolean);
    topicByDay.set(day, [...new Set(topics)].join(", "));
  }

  const days = heldClassDays(batch, overrides, courseStart).map((date) => ({
    date,
    topic: topicByDay.get(date),
    ...dayStatus(markByDay.get(date), joinedDays.has(date)),
  }));
  return { days, attended: days.filter((d) => d.present).length };
}
