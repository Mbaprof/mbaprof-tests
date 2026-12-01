"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { clearAttendance, saveAttendance } from "../../attendance-actions";

export type RegisterRow = {
  userId: string;
  name: string;
  email: string;
  phone: string | null;
  joinedAt: string | null; // pressed Join on the site, IST clock time
  mark: { present: boolean; source: string } | null;
};

export function AttendanceRegister({
  batchId,
  date,
  rows,
}: {
  batchId: string;
  date: string;
  rows: RegisterRow[];
}) {
  const router = useRouter();
  // Start from the admin's marks, else from the automatic record.
  const initial = Object.fromEntries(
    rows.map((r) => [r.userId, r.mark ? r.mark.present : r.joinedAt !== null])
  );
  const [present, setPresent] = useState<Record<string, boolean>>(initial);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();
  const marked = rows.some((r) => r.mark);
  const changed = rows.some((r) => present[r.userId] !== initial[r.userId]);
  const count = rows.filter((r) => present[r.userId]).length;

  const setAll = (value: boolean) => {
    setMessage(null);
    setPresent(Object.fromEntries(rows.map((r) => [r.userId, value])));
  };

  function save() {
    setMessage(null);
    startTransition(async () => {
      const result = await saveAttendance(
        batchId,
        date,
        rows.map((r) => ({ userId: r.userId, present: present[r.userId] }))
      );
      if (result.error) setMessage({ ok: false, text: result.error });
      else {
        setMessage({ ok: true, text: `Saved for ${result.saved} student${result.saved === 1 ? "" : "s"}.` });
        router.refresh();
      }
    });
  }

  function clear() {
    setMessage(null);
    startTransition(async () => {
      const result = await clearAttendance(batchId, date);
      if (result.error) setMessage({ ok: false, text: result.error });
      else {
        setMessage({ ok: true, text: "Marks cleared: this day uses the automatic record again." });
        router.refresh();
      }
    });
  }

  return (
    <div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-brand-ink/70">
          <span className="font-semibold text-brand-ink">{count}</span> of {rows.length} present
        </p>
        <div className="flex flex-wrap gap-2 text-sm">
          <button
            type="button"
            onClick={() => setAll(true)}
            className="cursor-pointer rounded-md border border-black/10 px-3 py-1.5 font-medium text-brand-navy hover:bg-brand-cream"
          >
            All present
          </button>
          <button
            type="button"
            onClick={() => setAll(false)}
            className="cursor-pointer rounded-md border border-black/10 px-3 py-1.5 font-medium text-brand-navy hover:bg-brand-cream"
          >
            All absent
          </button>
        </div>
      </div>

      <ul className="mt-3 divide-y divide-black/5 rounded-lg border border-black/5">
        {rows.map((r) => {
          const isPresent = present[r.userId];
          return (
            <li key={r.userId} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5">
              <div className="min-w-0">
                <p className="font-medium text-brand-ink">{r.name}</p>
                <p className="text-xs text-brand-ink/50">
                  {r.joinedAt ? `Pressed Join at ${r.joinedAt}` : "Did not press Join on the site"}
                  {r.mark && (
                    <span className="ml-2 rounded-full bg-blue-50 px-2 py-0.5 font-semibold text-blue-700">
                      {r.mark.source === "SHEET" ? "From sheet" : "Marked by hand"}
                    </span>
                  )}
                </p>
              </div>
              <div className="flex overflow-hidden rounded-lg border border-black/10 text-sm font-semibold">
                <button
                  type="button"
                  aria-pressed={isPresent}
                  onClick={() => setPresent((p) => ({ ...p, [r.userId]: true }))}
                  className={`min-h-10 cursor-pointer px-4 ${
                    isPresent ? "bg-green-600 text-white" : "bg-white text-brand-ink/60 hover:bg-green-50"
                  }`}
                >
                  Present
                </button>
                <button
                  type="button"
                  aria-pressed={!isPresent}
                  onClick={() => setPresent((p) => ({ ...p, [r.userId]: false }))}
                  className={`min-h-10 cursor-pointer border-l border-black/10 px-4 ${
                    !isPresent ? "bg-red-600 text-white" : "bg-white text-brand-ink/60 hover:bg-red-50"
                  }`}
                >
                  Absent
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      <div className="mt-4 flex flex-wrap items-center gap-4">
        <button
          type="button"
          disabled={isPending || (!changed && marked)}
          onClick={save}
          className="cursor-pointer rounded-md bg-brand-navy px-5 py-2 text-sm font-semibold text-white hover:bg-brand-navy-light disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isPending ? "Saving..." : "Save attendance"}
        </button>
        {marked && (
          <button
            type="button"
            disabled={isPending}
            onClick={clear}
            className="cursor-pointer text-sm text-brand-ink/60 hover:underline disabled:opacity-50"
          >
            Clear marks for this day
          </button>
        )}
      </div>
      {message && (
        <p className={`mt-2 text-sm ${message.ok ? "text-green-700" : "text-red-700"}`}>{message.text}</p>
      )}
    </div>
  );
}
