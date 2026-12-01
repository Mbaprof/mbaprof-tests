import type { Metadata } from "next";
import Link from "next/link";

import { auth } from "@/auth";
import {
  addDays,
  dateToYmd,
  formatClock,
  formatDay,
  formatLongDay,
  joinOpensAt,
  joinState,
  relativeDay,
  sessionsBetween,
  todayIst,
  ymdToDate,
  daysSummary,
  istInstant,
  lectureSection,
  LECTURE_SECTIONS,
  recordingLink,
} from "@/lib/lectures";
import { prisma } from "@/lib/prisma";

import { AutoSubmitSelect, Countdown, CopyButton } from "./live-bits";

export const metadata: Metadata = { title: "Live classes | MBAProf Tests" };

const PAGE_SIZE = 12;

const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

type SearchParams = {
  batch?: string;
  q?: string;
  section?: string;
  page?: string;
  notice?: string;
};

export default async function LecturesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const sp = await searchParams;
  const session = await auth();

  const me = await prisma.user.findUnique({
    where: { id: session!.user.id },
    select: { role: true, batch: true },
  });
  const isAdmin = me?.role === "ADMIN";
  const previewId = isAdmin ? sp.batch : undefined;
  const batch = previewId
    ? await prisma.batch.findUnique({ where: { id: previewId } })
    : me?.batch ?? null;

  if (!batch || !batch.active) {
    return (
      <div>
        <h1 className="text-2xl font-bold text-brand-navy">Live classes</h1>
        <div className="mt-8 rounded-xl border border-dashed border-brand-navy/20 bg-white p-10 text-center text-brand-ink/70">
          {isAdmin ? (
            <>
              Pick a batch to preview its student view.{" "}
              <Link href="/admin/batches" className="font-semibold text-brand-navy hover:underline">
                Go to batches
              </Link>
            </>
          ) : batch && !batch.active ? (
            "Your batch is not running classes right now. We'll let you know when it starts."
          ) : (
            "You haven't been placed in a batch yet. Please contact us and we'll add you."
          )}
        </div>
      </div>
    );
  }

  const today = todayIst();
  const q = (sp.q ?? "").trim().slice(0, 80);
  const section = LECTURE_SECTIONS.find((s) => s.id === sp.section);
  const page = Math.max(1, Math.floor(Number(sp.page)) || 1);
  // Past classes that have a recording, class sheets, or both.
  const recordingWhere = {
    batchId: batch.id,
    published: true,
    classDate: { lte: ymdToDate(today) },
    OR: [{ recordingUrl: { not: null } }, { sheets: { some: {} } }],
    AND: [
      ...(q ? [{ topic: { contains: q, mode: "insensitive" as const } }] : []),
      ...(section
        ? [{ OR: section.starts.map((p) => ({ topic: { startsWith: p.trim() } })) }]
        : []),
    ],
  };

  const [overrides, recordingCount, recordings, weekTopics, batchTopics] = await Promise.all([
    prisma.classOverride.findMany({
      where: { batchId: batch.id, classDate: { gte: ymdToDate(today) } },
    }),
    prisma.lecture.count({ where: recordingWhere }),
    prisma.lecture.findMany({
      where: recordingWhere,
      orderBy: [{ classDate: "desc" }, { part: "asc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        sheets: {
          orderBy: { createdAt: "asc" },
          select: { id: true, title: true, sizeBytes: true },
        },
      },
    }),
    // Planned topics for the coming week (topic-only rows count too).
    prisma.lecture.findMany({
      where: {
        batchId: batch.id,
        published: true,
        topic: { not: null },
        classDate: { gte: ymdToDate(today), lte: ymdToDate(addDays(today, 7)) },
      },
      orderBy: { part: "asc" },
      select: { classDate: true, topic: true },
    }),
    // Every topic in this batch, to offer only the sections it actually has.
    prisma.lecture.findMany({
      where: { batchId: batch.id, published: true, topic: { not: null } },
      distinct: ["topic"],
      select: { topic: true },
    }),
  ]);
  const presentSections = new Set(batchTopics.map((t) => lectureSection(t.topic)));
  const sectionOptions = LECTURE_SECTIONS.filter((s) => presentSections.has(s.id));

  const topicByDate = new Map<string, string>();
  for (const t of weekTopics) {
    const d = dateToYmd(t.classDate);
    if (t.topic && !topicByDate.has(d)) topicByDate.set(d, t.topic);
  }

  const now = new Date();
  const week = sessionsBetween(batch, overrides, today, addDays(today, 7));
  const upcoming = week.filter((s) => {
    const state = joinState(s, now);
    return state === "open" || state === "upcoming";
  });
  const current = upcoming[0];
  const currentState = current ? joinState(current, now) : null;
  const todaysCancelled = week.find((s) => s.date === today && s.status === "cancelled");

  const joinHref = previewId
    ? `/student/lectures/join?batch=${batch.id}`
    : "/student/lectures/join";
  const pageCount = Math.max(1, Math.ceil(recordingCount / PAGE_SIZE));
  const qs = (overrides: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams();
    const merged: Record<string, string | number | undefined> = {
      batch: previewId,
      q,
      section: section?.id,
      ...overrides,
    };
    for (const [k, v] of Object.entries(merged)) {
      const text = v === undefined ? "" : String(v);
      if (text !== "" && !(k === "page" && text === "1")) p.set(k, text);
    }
    const s = p.toString();
    return s ? `?${s}` : "";
  };

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-brand-navy">Live classes</h1>
          <p className="mt-1 text-sm text-brand-ink/60">
            {batch.name} · {daysSummary(batch.days)} ·{" "}
            {formatClock(istInstant(today, batch.startTime))} IST
            {previewId && " · (admin preview)"}
          </p>
        </div>
        <a
          href={`/student/lectures/calendar${previewId ? `?batch=${batch.id}` : ""}`}
          className="whitespace-nowrap rounded-md border border-brand-navy/20 px-4 py-2 text-sm font-semibold text-brand-navy transition-colors hover:bg-brand-navy hover:text-white"
        >
          Add to calendar
        </a>
      </div>

      {sp.notice === "link-error" && (
        <p className="mt-6 rounded-md bg-red-50 px-4 py-3 text-sm text-red-800">
          We couldn&apos;t prepare your personal class link just now. Please press Join again in
          a moment, and tell us if it keeps happening.
        </p>
      )}

      {sp.notice === "sheet-missing" && (
        <p className="mt-6 rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-800">
          That class sheet isn&apos;t available any more.
        </p>
      )}

      {sp.notice === "sheet-error" && (
        <p className="mt-6 rounded-md bg-red-50 px-4 py-3 text-sm text-red-800">
          We couldn&apos;t open that class sheet just now. Please try again in a moment.
        </p>
      )}

      {sp.notice === "not-open" && (
        <p className="mt-6 rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-800">
          The class isn&apos;t open yet. Joining unlocks 15 minutes before it starts.
        </p>
      )}

      {/* Next / live class */}
      <section className="mt-6 overflow-hidden rounded-2xl border border-black/5 bg-white shadow-[0_2px_10px_rgba(11,29,46,0.05)]">
        {current && currentState === "open" ? (
          <div className="bg-brand-navy p-5 text-white sm:p-6">
            <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-brand-gold-light">
              <span className="h-2 w-2 animate-pulse rounded-full bg-green-400" />
              Class is open
            </p>
            <p className="mt-2 text-xl font-bold">
              {relativeDay(current.date, today)} · {formatClock(current.start)} -{" "}
              {formatClock(current.end)}
            </p>
            {topicByDate.get(current.date) && (
              <p className="mt-1 text-sm font-medium text-brand-gold-light">
                Topic: {topicByDate.get(current.date)}
              </p>
            )}
            {current.note && <p className="mt-1 text-sm text-white/80">{current.note}</p>}
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <a
                href={joinHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center rounded-md bg-brand-gold px-6 py-2.5 text-sm font-bold text-brand-navy transition-colors hover:bg-brand-gold-light"
              >
                Join class on Zoom
              </a>
              {batch.zoomPasscode && !batch.personalLinks && (
                <span className="flex items-center gap-2 text-sm text-white/90">
                  Passcode if asked: <strong>{batch.zoomPasscode}</strong>
                  <CopyButton text={batch.zoomPasscode} onDark />
                </span>
              )}
            </div>
            <p className="mt-3 text-xs text-white/60">
              {batch.personalLinks
                ? "This is your personal link, made just for you. Please don't share it - it won't work for anyone else while you are in class."
                : "It opens in the Zoom app or your browser. Please join with your own name."}
            </p>
          </div>
        ) : current ? (
          <div className="p-5 sm:p-6">
            <p className="heading-flag text-xs font-semibold uppercase tracking-wide text-brand-navy">
              Next class
            </p>
            <p className="mt-2 text-xl font-bold text-brand-navy">
              {relativeDay(current.date, today)} · {formatClock(current.start)} -{" "}
              {formatClock(current.end)}
            </p>
            {topicByDate.get(current.date) && (
              <p className="mt-1 text-sm font-medium text-brand-navy">
                Topic: {topicByDate.get(current.date)}
              </p>
            )}
            {current.note && (
              <p className="mt-1 text-sm text-brand-ink/70">{current.note}</p>
            )}
            <p className="mt-3 text-sm text-brand-ink/70">
              <Countdown targetIso={joinOpensAt(current).toISOString()} label="Join opens in" />
              {" "}
              <span className="text-brand-ink/50">
                (15 minutes before the start)
              </span>
            </p>
            <span
              aria-disabled="true"
              className="mt-4 inline-flex min-h-11 cursor-not-allowed items-center rounded-md bg-black/10 px-6 py-2.5 text-sm font-semibold text-brand-ink/40"
            >
              Join class on Zoom
            </span>
          </div>
        ) : (
          <div className="p-5 text-sm text-brand-ink/70 sm:p-6">
            No class is scheduled in the next 7 days.
          </div>
        )}
        {todaysCancelled && (
          <p className="border-t border-black/5 bg-red-50 px-5 py-3 text-sm text-red-800 sm:px-6">
            Today&apos;s class is cancelled
            {todaysCancelled.note ? `: ${todaysCancelled.note}` : "."}
          </p>
        )}
      </section>

      {/* This week */}
      <section className="mt-8">
        <h2 className="text-base font-semibold text-brand-navy">This week</h2>
        {week.length === 0 ? (
          <p className="mt-3 text-sm text-brand-ink/60">No classes this week.</p>
        ) : (
          <ul className="mt-3 divide-y divide-black/5 overflow-hidden rounded-2xl border border-black/5 bg-white shadow-[0_2px_10px_rgba(11,29,46,0.05)]">
            {week.map((s) => (
              <li
                key={s.date}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
              >
                <span className="font-medium text-brand-ink">
                  {relativeDay(s.date, today)}
                  {s.date === today || s.date === addDays(today, 1) || s.date === addDays(today, -1)
                    ? ` (${formatDay(s.date)})`
                    : ""}
                </span>
                {s.status === "cancelled" ? (
                  <span className="font-semibold text-red-700">
                    Cancelled{s.note ? ` - ${s.note}` : ""}
                  </span>
                ) : (
                  <span className="text-brand-ink/70">
                    {formatClock(s.start)} - {formatClock(s.end)}
                    {s.status === "changed" && (
                      <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-700">
                        Changed
                      </span>
                    )}
                  </span>
                )}
                {s.status !== "cancelled" && topicByDate.get(s.date) && (
                  <p className="w-full text-xs text-brand-ink/70">
                    <span className="font-semibold text-brand-navy">Topic:</span>{" "}
                    {topicByDate.get(s.date)}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Recordings */}
      <section className="mt-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-base font-semibold text-brand-navy">
            Recordings and class sheets
          </h2>
          <form method="get" className="flex w-full flex-wrap gap-2 sm:w-auto sm:flex-nowrap">
            {previewId && <input type="hidden" name="batch" value={previewId} />}
            {sectionOptions.length > 1 && (
              <AutoSubmitSelect
                name="section"
                defaultValue={section?.id ?? ""}
                ariaLabel="Section"
                options={[
                  { value: "", label: "All sections" },
                  ...sectionOptions.map((s) => ({ value: s.id, label: s.label })),
                ]}
              />
            )}
            <input
              name="q"
              defaultValue={q}
              placeholder="Search by topic"
              className="min-w-0 flex-1 rounded-md border border-black/10 bg-white px-3 py-2 text-sm focus:border-brand-navy focus:outline-none focus:ring-1 focus:ring-brand-navy sm:w-56"
            />
            <button
              type="submit"
              className="cursor-pointer rounded-md border border-brand-navy/20 px-4 py-2 text-sm font-semibold text-brand-navy hover:bg-brand-navy hover:text-white"
            >
              Search
            </button>
          </form>
        </div>

        {recordings.length === 0 ? (
          <div className="mt-3 rounded-xl border border-dashed border-brand-navy/20 bg-white p-8 text-center text-sm text-brand-ink/60">
            {q || section
              ? "No classes match that search."
              : "Recordings and class sheets will appear here after each class."}
          </div>
        ) : (
          <ul className="mt-3 divide-y divide-black/5 overflow-hidden rounded-2xl border border-black/5 bg-white shadow-[0_2px_10px_rgba(11,29,46,0.05)]">
            {recordings.map((r) => {
              const rec = r.recordingUrl ? recordingLink(r.recordingUrl, r.recordingPasscode) : null;
              return (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-4">
                <div className="min-w-0">
                  <p className="font-medium text-brand-ink">
                    {r.topic || (r.recordingUrl ? "Class recording" : "Class sheets")}
                    {r.part > 1 ? ` (Part ${r.part})` : ""}
                  </p>
                  <p className="text-xs text-brand-ink/60">
                    {formatLongDay(dateToYmd(r.classDate))}
                  </p>
                  {rec?.showPasscode && (
                    <p className="mt-1 flex items-center gap-2 text-xs text-brand-ink/70">
                      Passcode: <strong>{rec.showPasscode}</strong>
                      <CopyButton text={rec.showPasscode} />
                    </p>
                  )}
                </div>
                {rec && (
                  <a
                    href={rec.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-10 items-center rounded-md bg-brand-navy px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-navy-light"
                  >
                    Watch recording
                  </a>
                )}
                {r.sheets.length > 0 && (
                  <ul className="w-full space-y-2 border-t border-black/5 pt-3">
                    {r.sheets.map((s) => {
                      const href = `/student/lectures/sheets/${s.id}`;
                      return (
                        <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                          <span className="flex min-w-0 items-center gap-2 text-brand-ink">
                            <span
                              aria-hidden
                              className="shrink-0 rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-bold text-red-700"
                            >
                              PDF
                            </span>
                            <span className="min-w-0 break-words">{s.title}</span>
                            <span className="shrink-0 text-xs text-brand-ink/50">
                              {formatSize(s.sizeBytes)}
                            </span>
                          </span>
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-9 shrink-0 items-center rounded-md border border-brand-navy/20 px-3 py-1.5 text-xs font-semibold text-brand-navy hover:bg-brand-navy hover:text-white"
                          >
                            Open
                          </a>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
              );
            })}
          </ul>
        )}

        {pageCount > 1 && (
          <div className="mt-4 flex items-center justify-between text-sm">
            {page > 1 ? (
              <Link
                href={`/student/lectures${qs({ page: page - 1 })}`}
                className="rounded-md border border-black/10 bg-white px-3 py-1.5 font-medium text-brand-navy hover:bg-brand-cream"
              >
                Newer
              </Link>
            ) : (
              <span />
            )}
            <span className="text-brand-ink/60">
              Page {page} of {pageCount}
            </span>
            {page < pageCount ? (
              <Link
                href={`/student/lectures${qs({ page: page + 1 })}`}
                className="rounded-md border border-black/10 bg-white px-3 py-1.5 font-medium text-brand-navy hover:bg-brand-cream"
              >
                Older
              </Link>
            ) : (
              <span />
            )}
          </div>
        )}
      </section>
    </div>
  );
}
