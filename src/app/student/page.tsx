import Link from "next/link";

import { auth } from "@/auth";
import { isLockedTest, lockReason, testAccessFor } from "@/lib/batch-tests";
import { formatMarks, markingSummary } from "@/lib/marking";
import {
  addDays,
  formatClock,
  joinState,
  relativeDay,
  sessionsBetween,
  todayIst,
  ymdToDate,
  dateToYmd,
} from "@/lib/lectures";
import { prisma } from "@/lib/prisma";
import { isTestType, TEST_TYPES, testTypeShort } from "@/lib/test-types";
import { getPublishedTests } from "@/lib/tests-data";

import { startAttempt } from "./actions";
import { JoinBatchLink } from "./join-batch-link";
import { LockedTest } from "./locked-test";
import { StartTestButton } from "./start-test-button";

export default async function StudentDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; locked?: string }>;
}) {
  const { type, locked } = await searchParams;
  const session = await auth();
  const studentId = session!.user.id;

  // One parallel step (each database round trip is slow from the host, so
  // sequential queries add up): the student's own attempts are filtered to
  // their exam's tests in memory below.
  const today = todayIst();
  const weekAhead = addDays(today, 7);
  const [student, tests, attempts, access] = await Promise.all([
    prisma.user.findUnique({
      where: { id: studentId },
      select: {
        targetExam: true,
        // The batch and its next week of classes, for the Live classes box.
        batch: {
          select: {
            active: true,
            days: true,
            startTime: true,
            durationMinutes: true,
            overrides: {
              where: { classDate: { gte: ymdToDate(today), lte: ymdToDate(weekAhead) } },
            },
            lectures: {
              where: {
                classDate: { gte: ymdToDate(today), lte: ymdToDate(weekAhead) },
                topic: { not: null },
                published: true,
              },
              orderBy: { part: "asc" },
              select: { classDate: true, topic: true },
            },
          },
        },
      },
    }),
    getPublishedTests(),
    prisma.testAttempt.findMany({
      where: { studentId },
      orderBy: { startedAt: "desc" },
    }),
    testAccessFor(studentId),
  ]);
  const allowedIds = access.allowedIds;
  const myExam = student?.targetExam ?? null;

  // Next class for the Live classes box: the one open now, or the next to come.
  const batch = student?.batch?.active ? student.batch : null;
  const nextClass = batch
    ? sessionsBetween(batch, batch.overrides, today, weekAhead).find((s) => {
        const state = joinState(s);
        return state === "open" || state === "upcoming";
      }) ?? null
    : null;
  const nextTopic = nextClass
    ? batch?.lectures.find((l) => dateToYmd(l.classDate) === nextClass.date)?.topic ?? null
    : null;
  const nextIsOpen = nextClass ? joinState(nextClass) === "open" : false;


  // A batch the admin limited to certain tests overrides the exam filter: the
  // student sees exactly the tests picked for the batch.
  const batchLimited = allowedIds !== null;
  const myExamTests = allowedIds
    ? tests.filter((t) => allowedIds.has(t.id))
    : myExam
      ? tests.filter((t) => t.targetExam === myExam)
      : tests;

  // Locked tests (still listed) and the kinds of test this student can start.
  const lockedCount = myExamTests.filter((t) => isLockedTest(access, t.testType)).length;
  const KIND_NAMES: Record<string, string> = {
    FULL_LENGTH: "full-length mocks",
    SECTIONAL: "sectional tests",
    DIAGNOSTIC: "diagnostic tests",
  };
  const openKinds = TEST_TYPES.filter(
    (t) =>
      myExamTests.some((x) => x.testType === t.value) && !isLockedTest(access, t.value)
  ).map((t) => KIND_NAMES[t.value] ?? t.label.toLowerCase());

  // Type filter (full-length / sectional / diagnostic ...). Only types this
  // student actually has tests in are offered; it is driven by ?type= so it
  // works without JavaScript and survives refresh and the back button.
  const typeOptions = TEST_TYPES.map((t) => ({
    ...t,
    count: myExamTests.filter((x) => x.testType === t.value).length,
  })).filter((t) => t.count > 0);
  const activeType =
    type && isTestType(type) && typeOptions.some((t) => t.value === type)
      ? type
      : null;
  // Tests the student can start or resume come first, locked ones after
  // (the usual order is kept within each group).
  const canOpen = (t: (typeof myExamTests)[number]) =>
    !isLockedTest(access, t.testType) ||
    attempts.some((a) => a.testId === t.id && !a.submittedAt);
  const visibleTests = (
    activeType ? myExamTests.filter((t) => t.testType === activeType) : myExamTests
  )
    .map((t, i) => ({ t, i }))
    .sort((a, b) => Number(canOpen(b.t)) - Number(canOpen(a.t)) || a.i - b.i)
    .map(({ t }) => t);
  const chipClass = (active: boolean) =>
    `rounded-full px-4 py-2 text-sm font-semibold transition-colors ${
      active
        ? "bg-brand-navy text-white"
        : "border border-black/10 bg-white text-brand-ink/70 hover:bg-brand-navy/10"
    }`;

  const firstName = (session!.user.name ?? "").trim().split(/\s+/)[0] || "there";
  const submittedCount = attempts.filter((a) => a.submittedAt).length;
  const inProgressCount = attempts.filter((a) => !a.submittedAt).length;
  const stats = [
    { label: "Tests available", value: myExamTests.length },
    { label: "Tests submitted", value: submittedCount },
    { label: "In progress", value: inProgressCount },
  ];

  return (
    <div>
      {/* Welcome banner */}
      <section
        className="relative overflow-hidden rounded-2xl bg-brand-navy p-6 text-white shadow-[0_12px_32px_rgba(11,29,46,0.18)] sm:p-8"
        style={{
          backgroundImage:
            "radial-gradient(520px 260px at 100% 0%, rgba(244,176,39,0.22), transparent 65%), radial-gradient(420px 240px at 0% 120%, rgba(38,74,118,0.55), transparent 70%)",
        }}
      >
        <p className="heading-flag text-xs font-bold uppercase tracking-[0.14em] text-brand-gold-light">
          Your dashboard
        </p>
        <h1 className="mt-3 text-balance text-2xl font-extrabold leading-tight sm:text-3xl">
          Hi {firstName}, ready to practice?
        </h1>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-brand-grey-cool sm:text-base">
          Pick a test below and take it under a live timer.
          {myExam && !batchLimited && (
            <>
              {" "}
              Showing tests for <span className="font-semibold text-white">{myExam}</span>, the exam you
              registered for.
            </>
          )}
        </p>

        <div className="mt-6 grid grid-cols-3 gap-3 sm:max-w-md">
          {stats.map((stat) => (
            <div key={stat.label} className="rounded-xl border border-white/10 bg-white/[0.07] px-3 py-3 sm:px-4">
              <p className="text-2xl font-extrabold leading-none text-brand-gold sm:text-3xl">{stat.value}</p>
              <p className="mt-1.5 text-[11px] font-medium leading-tight text-brand-grey-cool sm:text-xs">
                {stat.label}
              </p>
            </div>
          ))}
        </div>

        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href="/student/attempts"
            className="inline-flex min-h-11 items-center whitespace-nowrap rounded-lg border border-white/30 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-white/10"
          >
            Attempted tests
          </Link>
        </div>
      </section>

      {/* Tests and Live classes, side by side (stacked on phones) */}
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <section className="flex flex-col rounded-2xl border border-black/5 border-t-4 border-t-brand-gold bg-white p-5 shadow-[0_2px_10px_rgba(11,29,46,0.05)]">
          <h2 className="text-lg font-extrabold text-brand-navy">Tests</h2>
          <p className="mt-2 text-sm text-brand-ink/70">
            <span className="font-semibold text-brand-ink">{myExamTests.length}</span> available
            {inProgressCount > 0 && (
              <>
                {" · "}
                <span className="font-semibold text-brand-ink">{inProgressCount}</span> in progress
              </>
            )}
            {submittedCount > 0 && (
              <>
                {" · "}
                <span className="font-semibold text-brand-ink">{submittedCount}</span> submitted
              </>
            )}
          </p>
          <a
            href="#available-tests"
            className="mt-auto inline-flex min-h-11 items-center self-start pt-4 text-sm font-bold text-brand-navy hover:text-brand-gold-dark"
          >
            Open tests →
          </a>
        </section>

        <section className="flex flex-col rounded-2xl border border-black/5 border-t-4 border-t-brand-navy bg-white p-5 shadow-[0_2px_10px_rgba(11,29,46,0.05)]">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-extrabold text-brand-navy">Live classes</h2>
            {nextIsOpen && (
              <span className="flex items-center gap-1.5 rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-bold text-red-700">
                <span className="h-2 w-2 rounded-full bg-red-600" aria-hidden />
                Live now
              </span>
            )}
          </div>
          {!student?.batch ? (
            <p className="mt-2 text-sm text-brand-ink/70">You haven&apos;t been placed in a batch yet.</p>
          ) : !batch ? (
            <p className="mt-2 text-sm text-brand-ink/70">Your batch is not running classes right now.</p>
          ) : !nextClass ? (
            <p className="mt-2 text-sm text-brand-ink/70">No classes in the next 7 days.</p>
          ) : (
            <div className="mt-2 text-sm">
              <p className="font-semibold text-brand-ink">
                {nextIsOpen ? "Now" : "Next"}: {relativeDay(nextClass.date, today)} ·{" "}
                {formatClock(nextClass.start)} - {formatClock(nextClass.end)}
              </p>
              {nextTopic && <p className="mt-0.5 text-brand-ink/70">{nextTopic}</p>}
            </div>
          )}
          <div className="mt-auto flex flex-wrap items-center gap-x-5 gap-y-2 pt-4">
            {nextIsOpen && (
              <a
                href="/student/lectures/join"
                className="inline-flex min-h-11 items-center rounded-lg bg-brand-gold px-5 py-2 text-sm font-bold text-brand-navy transition-colors hover:bg-brand-gold-light"
              >
                Join class
              </a>
            )}
            <Link
              href="/student/lectures"
              className="inline-flex min-h-11 items-center text-sm font-bold text-brand-navy hover:text-brand-gold-dark"
            >
              Open classes →
            </Link>
          </div>
        </section>
      </div>

      {lockedCount > 0 && (
        <div
          className={`mt-6 flex flex-col items-start gap-3 rounded-xl border px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between ${
            locked
              ? "border-amber-200 bg-amber-50 text-amber-900"
              : "border-brand-navy/10 bg-white text-brand-ink/80"
          }`}
        >
          <p className="min-w-0 sm:flex-1">
            <strong className="text-brand-navy">Some tests are locked for now.</strong>{" "}
            {openKinds.length > 0
              ? `You can take the ${openKinds.join(" and ")} now. `
              : "No tests are open yet. "}
            {access.locksMocks
              ? "Join a batch for the full course."
              : "The rest will open as your course goes on."}
          </p>
          {access.locksMocks && <JoinBatchLink url={access.joinUrl} />}
        </div>
      )}

      <div
        id="available-tests"
        className="mt-8 flex scroll-mt-6 flex-wrap items-center justify-between gap-3"
      >
        <h2 className="text-xl font-extrabold text-brand-navy">Available tests</h2>
        {typeOptions.length > 1 && (
          <nav aria-label="Filter tests by type" className="flex flex-wrap gap-2">
            <Link
              href="/student"
              scroll={false}
              aria-current={activeType ? undefined : "page"}
              className={chipClass(!activeType)}
            >
              All ({myExamTests.length})
            </Link>
            {typeOptions.map((t) => (
              <Link
                key={t.value}
                href={`/student?type=${t.value}`}
                scroll={false}
                aria-current={activeType === t.value ? "page" : undefined}
                className={chipClass(activeType === t.value)}
              >
                {t.short} ({t.count})
              </Link>
            ))}
          </nav>
        )}
      </div>

      {visibleTests.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-dashed border-brand-navy/20 bg-white p-10 text-center text-brand-ink/60">
          {batchLimited
            ? "No tests have been made available for your batch yet - check back soon."
            : myExam
            ? `No ${myExam} tests are published yet - check back soon.`
            : "No tests are published yet - check back soon."}
        </div>
      ) : (
        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          {visibleTests.map((test) => {
            const testAttempts = attempts.filter((a) => a.testId === test.id);
            const inProgress = testAttempts.find((a) => !a.submittedAt);
            const completed = testAttempts.filter((a) => a.submittedAt);
            const questionCount = test.sections.reduce(
              (sum, s) => sum + s._count.questions,
              0
            );

            return (
              <article
                key={test.id}
                className="flex flex-col rounded-2xl border border-black/5 border-t-4 border-t-brand-gold bg-white p-5 shadow-[0_2px_10px_rgba(11,29,46,0.05)] transition duration-200 hover:-translate-y-0.5 hover:shadow-[0_14px_30px_rgba(11,29,46,0.12)] sm:p-6"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-brand-gold/20 px-2.5 py-0.5 text-xs font-semibold text-brand-navy">
                    {test.targetExam}
                  </span>
                  <span className="rounded-full bg-black/5 px-2.5 py-0.5 text-xs font-semibold text-brand-ink/70">
                    {testTypeShort(test.testType)}
                  </span>
                  {inProgress && (
                    <span className="rounded-full bg-brand-navy px-2.5 py-0.5 text-xs font-semibold text-brand-gold">
                      In progress
                    </span>
                  )}
                </div>

                <h3 className="mt-3 text-lg font-extrabold leading-snug text-brand-navy">{test.title}</h3>
                {test.description && (
                  <p className="mt-1.5 line-clamp-3 text-sm leading-relaxed text-brand-ink/70">
                    {test.description}
                  </p>
                )}

                <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-xs font-medium text-brand-ink/60">
                  <li className="flex items-center gap-1.5">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M9 11l3 3L22 4" />
                      <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
                    </svg>
                    {questionCount} questions
                  </li>
                  <li className="flex items-center gap-1.5">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="3" y="3" width="18" height="7" rx="1" />
                      <rect x="3" y="14" width="18" height="7" rx="1" />
                    </svg>
                    {test.sections.length} {test.sections.length === 1 ? "section" : "sections"}
                  </li>
                  <li className="flex items-center gap-1.5">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <circle cx="12" cy="12" r="10" />
                      <polyline points="12 6 12 12 16 14" />
                    </svg>
                    {test.durationMinutes} min
                  </li>
                  {markingSummary(test.targetExam) && (
                    <li className="flex items-center gap-1.5">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <circle cx="12" cy="12" r="10" />
                        <line x1="8" y1="12" x2="16" y2="12" />
                      </svg>
                      Negative marking
                    </li>
                  )}
                </ul>

                {completed.length > 0 && (
                  <div className="mt-4 border-t border-black/5 pt-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-brand-ink/50">
                      Your attempts
                    </p>
                    <ul className="mt-1.5 space-y-1">
                      {completed.map((attempt, index) => (
                        <li key={attempt.id} className="text-sm">
                          <Link
                            href={`/student/attempts/${attempt.id}/results`}
                            className="font-medium text-brand-navy hover:text-brand-gold-dark hover:underline"
                          >
                            Attempt {completed.length - index}: {formatMarks(attempt.score ?? 0)}/
                            {attempt.totalMarks}
                          </Link>{" "}
                          <span className="text-brand-ink/40">
                            {attempt.submittedAt?.toLocaleDateString()}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {lockReason(access, test.testType) && !inProgress ? (
                  <div className="mt-auto pt-5">
                    <LockedTest
                      reason={lockReason(access, test.testType)!}
                      noBatch={access.locksMocks}
                      joinUrl={access.joinUrl}
                    />
                  </div>
                ) : (
                  <form action={startAttempt.bind(null, test.id)} className="mt-auto pt-5">
                    <StartTestButton label={inProgress ? "Resume test" : "Start test"} />
                  </form>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
