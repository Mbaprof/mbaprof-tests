"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { formatDay } from "@/lib/lectures";

import {
  deleteBatch,
  deleteLecture,
  deleteOverride,
  saveLecture,
  saveOverride,
  prepareLinks,
  saveTopics,
  testPersonalLink,
} from "./actions";
import { SheetList, SheetUploader, type SheetItem } from "./sheet-uploader";

const inputClass =
  "mt-1 w-full rounded-md border border-black/10 bg-white px-3 py-2 text-sm focus:border-brand-navy focus:outline-none focus:ring-1 focus:ring-brand-navy";

const primaryButton =
  "cursor-pointer rounded-md bg-brand-navy px-4 py-2 text-sm font-semibold text-white hover:bg-brand-navy-light disabled:opacity-50";

// ---- Cancel or change one day --------------------------------------------------------

export type OverrideItem = {
  id: string;
  date: string; // YYYY-MM-DD
  kind: string;
  startTime: string | null;
  durationMinutes: number | null;
  note: string | null;
};

export function OverridesPanel({
  batchId,
  overrides,
  today,
}: {
  batchId: string;
  overrides: OverrideItem[];
  today: string;
}) {
  const router = useRouter();
  const [classDate, setClassDate] = useState(today);
  const [kind, setKind] = useState<"CANCELLED" | "CUSTOM">("CANCELLED");
  const [startTime, setStartTime] = useState("19:00");
  const [duration, setDuration] = useState(120);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await saveOverride(batchId, {
        classDate,
        kind,
        startTime: kind === "CUSTOM" ? startTime : "",
        durationMinutes: kind === "CUSTOM" ? duration : undefined,
        note,
      });
      if (result?.error) setError(result.error);
      else {
        setNote("");
        router.refresh();
      }
    });
  }

  function remove(id: string) {
    startTransition(async () => {
      await deleteOverride(id);
      router.refresh();
    });
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-4">
        <div>
          <label className="block text-xs font-medium text-brand-ink/70">Date</label>
          <input
            type="date"
            value={classDate}
            onChange={(e) => setClassDate(e.target.value)}
            className={inputClass}
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-brand-ink/70">What happens</label>
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as "CANCELLED" | "CUSTOM")}
            className={inputClass}
          >
            <option value="CANCELLED">Class is cancelled</option>
            <option value="CUSTOM">Different time / extra class</option>
          </select>
        </div>
        {kind === "CUSTOM" && (
          <>
            <div>
              <label className="block text-xs font-medium text-brand-ink/70">
                Start (IST)
              </label>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-brand-ink/70">
                Length (min)
              </label>
              <input
                type="number"
                min={15}
                max={480}
                value={duration}
                onChange={(e) => setDuration(Number(e.target.value))}
                className={inputClass}
              />
            </div>
          </>
        )}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[14rem] flex-1">
          <label className="block text-xs font-medium text-brand-ink/70">
            Note shown to students (optional)
          </label>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Holiday - class resumes on Monday"
            className={inputClass}
          />
        </div>
        <button type="button" disabled={isPending} onClick={save} className={primaryButton}>
          {isPending ? "Saving..." : "Save change"}
        </button>
      </div>
      {error && <p className="text-sm text-red-700">{error}</p>}

      {overrides.length === 0 ? (
        <p className="text-sm text-brand-ink/60">No upcoming changes.</p>
      ) : (
        <ul className="divide-y divide-black/5 rounded-lg border border-black/5">
          {overrides.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <div>
                <span className="font-medium text-brand-ink">{formatDay(o.date)}</span>
                {" - "}
                {o.kind === "CANCELLED" ? (
                  <span className="font-semibold text-red-700">Cancelled</span>
                ) : (
                  <span className="font-semibold text-amber-700">
                    Changed to {o.startTime}
                    {o.durationMinutes ? ` (${o.durationMinutes} min)` : ""}
                  </span>
                )}
                {o.note && <span className="text-brand-ink/60"> - {o.note}</span>}
              </div>
              <button
                type="button"
                disabled={isPending}
                onClick={() => remove(o.id)}
                className="cursor-pointer text-red-700 hover:underline disabled:opacity-50"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---- Recordings ----------------------------------------------------------------------

export type LectureItem = {
  id: string;
  date: string;
  part: number;
  auto: boolean;
  topic: string | null;
  recordingUrl: string | null;
  recordingPasscode: string | null;
  published: boolean;
  sheets: SheetItem[];
};

export function RecordingsPanel({
  batchId,
  lectures,
  today,
}: {
  batchId: string;
  lectures: LectureItem[];
  today: string;
}) {
  const router = useRouter();
  const [classDate, setClassDate] = useState(today);
  const [part, setPart] = useState(1);
  const [topic, setTopic] = useState("");
  const [recordingUrl, setRecordingUrl] = useState("");
  const [recordingPasscode, setRecordingPasscode] = useState("");
  const [published, setPublished] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  // Class sheets belong to a day: offer the upload on the first row of each day.
  const firstRowOfDay = new Set<string>();
  const seenDays = new Set<string>();
  for (const l of lectures) {
    if (!seenDays.has(l.date)) {
      seenDays.add(l.date);
      firstRowOfDay.add(l.id);
    }
  }

  function edit(item: LectureItem) {
    setClassDate(item.date);
    setPart(item.part);
    setTopic(item.topic ?? "");
    setRecordingUrl(item.recordingUrl ?? "");
    setRecordingPasscode(item.recordingPasscode ?? "");
    setPublished(item.published);
    setError(null);
    window.scrollTo({ top: document.getElementById("recording-form")?.offsetTop ?? 0, behavior: "smooth" });
  }

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await saveLecture(batchId, {
        classDate,
        part,
        topic,
        recordingUrl,
        recordingPasscode,
        published,
      });
      if (result?.error) setError(result.error);
      else {
        setPart(1);
        setTopic("");
        setRecordingUrl("");
        setRecordingPasscode("");
        setPublished(true);
        router.refresh();
      }
    });
  }

  function remove(id: string) {
    startTransition(async () => {
      await deleteLecture(id);
      setConfirmDelete(null);
      router.refresh();
    });
  }

  function togglePublished(item: LectureItem) {
    startTransition(async () => {
      await saveLecture(batchId, {
        classDate: item.date,
        part: item.part,
        topic: item.topic ?? "",
        recordingUrl: item.recordingUrl ?? "",
        recordingPasscode: item.recordingPasscode ?? "",
        published: !item.published,
      });
      router.refresh();
    });
  }

  return (
    <div className="space-y-5">
      <div id="recording-form" className="grid gap-4 sm:grid-cols-4">
        <div>
          <label className="block text-xs font-medium text-brand-ink/70">Class date</label>
          <input
            type="date"
            value={classDate}
            onChange={(e) => setClassDate(e.target.value)}
            className={inputClass}
          />
        </div>
        <div className="sm:col-span-3">
          <label className="block text-xs font-medium text-brand-ink/70">
            Topic (optional)
          </label>
          <input
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="e.g. Quant - Percentages and Profit & Loss"
            className={inputClass}
          />
        </div>
        <div className="sm:col-span-3">
          <label className="block text-xs font-medium text-brand-ink/70">
            Recording link (paste from Zoom)
          </label>
          <input
            value={recordingUrl}
            onChange={(e) => setRecordingUrl(e.target.value)}
            placeholder="https://us02web.zoom.us/rec/share/..."
            className={inputClass}
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-brand-ink/70">
            Recording passcode
          </label>
          <input
            value={recordingPasscode}
            onChange={(e) => setRecordingPasscode(e.target.value)}
            className={inputClass}
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-sm text-brand-ink">
          <input
            type="checkbox"
            checked={published}
            onChange={(e) => setPublished(e.target.checked)}
            className="h-4 w-4 accent-brand-navy"
          />
          Visible to students
        </label>
        <button type="button" disabled={isPending} onClick={save} className={primaryButton}>
          {isPending ? "Saving..." : "Save recording"}
        </button>
      </div>
      <p className="text-xs text-brand-ink/50">
        Recordings from Zoom appear here by themselves once class ends.
        {part > 1 ? ` You are editing part ${part} of this day.` : " Saving a date that already has a recording updates it."}
      </p>
      {error && <p className="text-sm text-red-700">{error}</p>}

      <div className="border-t border-black/5 pt-5">
        <h3 className="text-sm font-semibold text-brand-navy">Upload class sheets (PDF)</h3>
        <p className="mt-1 mb-3 text-xs text-brand-ink/60">
          For a day that is not in the list below yet. You can also add PDFs from any class row.
        </p>
        <SheetUploader batchId={batchId} />
      </div>

      {lectures.length === 0 ? (
        <p className="text-sm text-brand-ink/60">No recordings added yet.</p>
      ) : (
        <ul className="divide-y divide-black/5 rounded-lg border border-black/5">
          {lectures.map((item) => (
            <li key={item.id} className="space-y-2 px-4 py-3 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium text-brand-ink">
                    {formatDay(item.date)}
                    {item.part > 1 ? ` · Part ${item.part}` : ""}
                    {item.topic ? ` - ${item.topic}` : ""}
                    {item.auto && (
                      <span className="ml-2 rounded-full bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-700">
                        From Zoom
                      </span>
                    )}
                  </p>
                  <p className="break-all text-xs text-brand-ink/60">
                    {item.recordingUrl ?? "No recording link yet"}
                    {item.recordingPasscode ? ` · passcode ${item.recordingPasscode}` : ""}
                  </p>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    item.published
                      ? "bg-green-100 text-green-700"
                      : "bg-amber-100 text-amber-700"
                  }`}
                >
                  {item.published ? "Visible" : "Hidden"}
                </span>
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
                <button type="button" onClick={() => edit(item)} className="cursor-pointer text-brand-navy hover:underline">
                  Edit
                </button>
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => togglePublished(item)}
                  className="cursor-pointer text-brand-navy hover:underline disabled:opacity-50"
                >
                  {item.published ? "Hide" : "Show"}
                </button>
                {confirmDelete === item.id ? (
                  <span className="flex flex-wrap gap-3">
                    <span className="text-red-700">
                      Delete this class
                      {item.sheets.length > 0
                        ? ` and its ${item.sheets.length} class sheet${item.sheets.length === 1 ? "" : "s"}`
                        : ""}
                      ?
                    </span>
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => remove(item.id)}
                      className="cursor-pointer font-semibold text-red-700 hover:underline disabled:opacity-50"
                    >
                      {isPending ? "Deleting..." : "Yes, delete"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(null)}
                      className="cursor-pointer text-brand-ink/60 hover:underline"
                    >
                      Keep
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => setConfirmDelete(item.id)}
                    className="cursor-pointer text-red-700 hover:underline disabled:opacity-50"
                  >
                    Delete
                  </button>
                )}
                {firstRowOfDay.has(item.id) && (
                  <SheetUploader batchId={batchId} classDate={item.date} compact />
                )}
              </div>
              <SheetList sheets={item.sheets} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---- Delete batch --------------------------------------------------------------------

export function DeleteBatchButton({ batchId, studentCount }: { batchId: string; studentCount: number }) {
  const [confirming, setConfirming] = useState(false);
  const [isPending, startTransition] = useTransition();

  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className="cursor-pointer text-sm font-medium text-red-700 hover:underline"
      >
        Delete this batch
      </button>
    );
  }
  return (
    <div className="space-y-2 rounded-lg border border-red-200 bg-red-50 p-4 text-sm">
      <p className="text-red-800">
        Delete this batch with its recordings, schedule changes and attendance?
        {studentCount > 0
          ? ` ${studentCount} student${studentCount === 1 ? "" : "s"} will be left without a batch.`
          : ""}
      </p>
      <div className="flex gap-4">
        <button
          type="button"
          disabled={isPending}
          onClick={() => startTransition(async () => { await deleteBatch(batchId); })}
          className="cursor-pointer font-semibold text-red-700 hover:underline disabled:opacity-50"
        >
          Yes, delete
        </button>
        <button type="button" onClick={() => setConfirming(false)} className="cursor-pointer text-brand-ink/70 hover:underline">
          Cancel
        </button>
      </div>
    </div>
  );
}

// ---- Topics for upcoming classes -----------------------------------------------------

export type TopicRow = {
  date: string; // YYYY-MM-DD
  label: string;
  time: string;
  cancelled: boolean;
  topic: string;
};

export function TopicsPanel({ batchId, rows }: { batchId: string; rows: TopicRow[] }) {
  const router = useRouter();
  const [values, setValues] = useState<Record<string, string>>(
    Object.fromEntries(rows.map((r) => [r.date, r.topic]))
  );
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [isPending, startTransition] = useTransition();

  const changed = rows.filter((r) => (values[r.date] ?? "").trim() !== r.topic.trim());

  function save() {
    setError(null);
    setSaved(false);
    startTransition(async () => {
      const result = await saveTopics(
        batchId,
        changed.map((r) => ({ classDate: r.date, topic: values[r.date] ?? "" }))
      );
      if (result?.error) setError(result.error);
      else {
        setSaved(true);
        router.refresh();
      }
    });
  }

  if (rows.length === 0) {
    return <p className="text-sm text-brand-ink/60">No classes in the next two weeks.</p>;
  }

  return (
    <div className="space-y-4">
      <ul className="divide-y divide-black/5 rounded-lg border border-black/5">
        {rows.map((r) => (
          <li key={r.date} className="grid gap-2 px-4 py-3 sm:grid-cols-[11rem_1fr] sm:items-center">
            <div className="text-sm">
              <p className="font-medium text-brand-ink">{r.label}</p>
              <p className="text-xs text-brand-ink/60">
                {r.cancelled ? <span className="text-red-700">Cancelled</span> : r.time}
              </p>
            </div>
            <input
              value={values[r.date] ?? ""}
              onChange={(e) => {
                setSaved(false);
                setValues((prev) => ({ ...prev, [r.date]: e.target.value }));
              }}
              maxLength={150}
              disabled={r.cancelled}
              placeholder={r.cancelled ? "No class" : "e.g. Quant - Percentages"}
              className="w-full rounded-md border border-black/10 bg-white px-3 py-2 text-sm focus:border-brand-navy focus:outline-none focus:ring-1 focus:ring-brand-navy disabled:bg-black/5"
            />
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-brand-ink/60">
          {changed.length > 0
            ? `${changed.length} change${changed.length === 1 ? "" : "s"} not saved yet`
            : saved
              ? "Saved. Students can see these topics now."
              : "Leave a day empty to show no topic."}
        </p>
        <button
          type="button"
          disabled={isPending || changed.length === 0}
          onClick={save}
          className="cursor-pointer rounded-md bg-brand-navy px-4 py-2 text-sm font-semibold text-white hover:bg-brand-navy-light disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isPending ? "Saving..." : "Save topics"}
        </button>
      </div>
      {error && <p className="text-sm text-red-700">{error}</p>}
    </div>
  );
}

// ---- Personal Zoom links ---------------------------------------------------------------

export function PersonalLinksPanel({
  batchId,
  enabled,
  configured,
  hasMeetingId,
  ready,
  total,
}: {
  batchId: string;
  enabled: boolean;
  configured: boolean;
  hasMeetingId: boolean;
  ready: number;
  total: number;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<"prepare" | "test" | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [progress, setProgress] = useState<string | null>(null);

  async function runPrepare() {
    setBusy("prepare");
    setMessage(null);
    let made = 0;
    let failedTotal = 0;
    try {
      for (let round = 0; round < 40; round++) {
        const r = await prepareLinks(batchId);
        made += r.processed;
        failedTotal += r.failed;
        setProgress(`${made} links created, ${r.remaining} to go...`);
        if (r.error) {
          setMessage({ ok: false, text: r.error });
          break;
        }
        if (r.remaining === 0) {
          setMessage({ ok: failedTotal === 0, text: failedTotal === 0 ? `All done. ${made} new link${made === 1 ? "" : "s"} created.` : `${made} created, ${failedTotal} failed. Press the button again to retry those.` });
          break;
        }
        if (r.processed === 0) {
          setMessage({ ok: false, text: "Some students could not get a link. Press the button again to retry." });
          break;
        }
      }
    } catch {
      setMessage({ ok: false, text: "Something went wrong. Please try again." });
    }
    setProgress(null);
    setBusy(null);
    router.refresh();
  }

  async function runTest() {
    setBusy("test");
    setMessage(null);
    try {
      const r = await testPersonalLink(batchId);
      setMessage({ ok: r.ok, text: r.message });
    } catch {
      setMessage({ ok: false, text: "Something went wrong. Please try again." });
    }
    setBusy(null);
  }

  return (
    <div className="space-y-4">
      {!enabled && (
        <p className="rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Personal links are <strong>off</strong> for this batch, so students use the shared
          Zoom link. Turn on &quot;Give each student a personal Zoom link&quot; above and save.
        </p>
      )}
      {!configured && (
        <p className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-800">
          The Zoom connection isn&apos;t set up on the server yet (needs ZOOM_ACCOUNT_ID,
          ZOOM_CLIENT_ID and ZOOM_CLIENT_SECRET). Until then, turn personal links off or
          students will not be able to join.
        </p>
      )}
      {!hasMeetingId && (
        <p className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-800">
          The Zoom link saved for this batch has no meeting number, so personal links can&apos;t
          be created. Paste the full meeting link (it contains /j/ and a long number).
        </p>
      )}

      <p className="text-sm text-brand-ink/80">
        Personal links ready: <strong>{ready}</strong> of <strong>{total}</strong> students.
        Students who don&apos;t have one yet get theirs automatically the first time they press
        Join.
      </p>

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          disabled={busy !== null || !configured || !hasMeetingId}
          onClick={runPrepare}
          className="cursor-pointer rounded-md bg-brand-navy px-4 py-2 text-sm font-semibold text-white hover:bg-brand-navy-light disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy === "prepare" ? "Creating links..." : "Create links for all students now"}
        </button>
        <button
          type="button"
          disabled={busy !== null || !configured || !hasMeetingId}
          onClick={runTest}
          className="cursor-pointer rounded-md border border-brand-navy/20 px-4 py-2 text-sm font-semibold text-brand-navy hover:bg-brand-navy hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy === "test" ? "Testing..." : "Test the Zoom connection"}
        </button>
      </div>
      {progress && <p className="text-sm text-brand-ink/70">{progress}</p>}
      {message && (
        <p className={`rounded-md px-4 py-3 text-sm ${message.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"}`}>
          {message.text}
        </p>
      )}

      <details className="rounded-lg border border-black/10 p-4 text-sm text-brand-ink/80">
        <summary className="cursor-pointer font-medium text-brand-navy">
          Zoom settings this needs (one-time)
        </summary>
        <ol className="mt-3 list-decimal space-y-1.5 pl-5">
          <li>In Zoom, edit this batch&apos;s recurring meeting and set <strong>Registration</strong> to <strong>Required</strong>.</li>
          <li>Choose <strong>Attendees register once and can attend any of the occurrences</strong>.</li>
          <li>Set approval to <strong>Automatically approve</strong>.</li>
          <li>Under registration options turn <strong>off</strong> &quot;Allow attendees to join from multiple devices&quot; so a shared link only works for one device at a time.</li>
          <li>Turn off Zoom&apos;s confirmation emails to registrants if you don&apos;t want students to get one.</li>
          <li>Then press <strong>Test the Zoom connection</strong> above.</li>
        </ol>
      </details>
    </div>
  );
}
