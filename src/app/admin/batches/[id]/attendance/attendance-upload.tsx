"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";

import { readAttendanceSheet } from "@/lib/attendance-sheet";

import { applyAttendanceSheet, previewAttendanceSheet, type SheetPreview } from "../../attendance-actions";

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export function AttendanceUpload({
  batchId,
  date,
  batchName,
  students,
}: {
  batchId: string;
  date: string;
  batchName: string;
  students: { name: string; email: string; phone: string }[];
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [preview, setPreview] = useState<SheetPreview | null>(null);
  const [absentOthers, setAbsentOthers] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  // A ready-made sheet with this batch's students; fill in the Status column.
  function downloadTemplate() {
    const lines = [
      "Name,Email,Phone,Status",
      ...students.map((s) => [s.name, s.email, s.phone, ""].map(csvCell).join(",")),
    ];
    const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Attendance ${batchName} ${date}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function choose(file: File | undefined) {
    setError(null);
    setDone(null);
    setPreview(null);
    if (!file) return;
    setFileName(file.name);
    startTransition(async () => {
      try {
        const rows = await readAttendanceSheet(file);
        if (rows.length === 0) {
          setError("No student rows found in this sheet.");
          return;
        }
        const result = await previewAttendanceSheet(batchId, rows);
        if (result.error) setError(result.error);
        else setPreview(result);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not read this file.");
      } finally {
        if (inputRef.current) inputRef.current.value = "";
      }
    });
  }

  function apply() {
    if (!preview?.matched) return;
    startTransition(async () => {
      const result = await applyAttendanceSheet(
        batchId,
        date,
        preview.matched!.map((m) => ({ userId: m.userId, present: m.present })),
        absentOthers
      );
      if (result.error) setError(result.error);
      else {
        setDone(`Saved attendance for ${result.saved} student${result.saved === 1 ? "" : "s"}.`);
        setPreview(null);
        router.refresh();
      }
    });
  }

  const presentCount = preview?.matched?.filter((m) => m.present).length ?? 0;
  const absentCount = (preview?.matched?.length ?? 0) - presentCount;

  return (
    <div className="mt-4 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="hidden"
          onChange={(e) => choose(e.target.files?.[0])}
        />
        <button
          type="button"
          disabled={isPending}
          onClick={() => inputRef.current?.click()}
          className="cursor-pointer rounded-md bg-brand-navy px-4 py-2 text-sm font-semibold text-white hover:bg-brand-navy-light disabled:opacity-50"
        >
          {isPending && !preview ? "Reading..." : "Choose Excel or CSV file"}
        </button>
        <button
          type="button"
          onClick={downloadTemplate}
          className="cursor-pointer text-sm font-semibold text-brand-navy hover:underline"
        >
          Download sheet for this class
        </button>
      </div>

      {error && <p className="text-sm text-red-700">{error}</p>}
      {done && <p className="text-sm text-green-700">{done}</p>}

      {preview?.matched && (
        <div className="rounded-lg border border-black/10 p-4 text-sm">
          <p className="font-semibold text-brand-navy">{fileName}</p>
          <p className="mt-1 text-brand-ink/80">
            Matched <strong>{preview.matched.length}</strong> student{preview.matched.length === 1 ? "" : "s"}:{" "}
            <span className="text-green-700">{presentCount} present</span>
            {absentCount > 0 && <span className="text-red-700">, {absentCount} absent</span>}.
          </p>

          {preview.matched.length > 0 && (
            <details className="mt-2">
              <summary className="cursor-pointer text-brand-navy">Show who was matched</summary>
              <ul className="mt-2 space-y-0.5 text-xs text-brand-ink/80">
                {preview.matched.map((m) => (
                  <li key={m.userId}>
                    {m.name} — {m.present ? "present" : "absent"}{" "}
                    <span className="text-brand-ink/40">(by {m.matchedBy})</span>
                  </li>
                ))}
              </ul>
            </details>
          )}

          {preview.unmatched && preview.unmatched.length > 0 && (
            <details className="mt-2" open={preview.matched.length === 0}>
              <summary className="cursor-pointer text-amber-700">
                {preview.unmatched.length} row{preview.unmatched.length === 1 ? "" : "s"} not matched (will be
                skipped)
              </summary>
              <ul className="mt-2 space-y-0.5 text-xs text-brand-ink/70">
                {preview.unmatched.map((u, i) => (
                  <li key={i}>
                    {u.row || "(empty)"} — {u.reason}
                  </li>
                ))}
              </ul>
            </details>
          )}

          {preview.notInSheet && preview.notInSheet.length > 0 && (
            <label className="mt-3 flex items-start gap-2 text-brand-ink/80">
              <input
                type="checkbox"
                checked={absentOthers}
                onChange={(e) => setAbsentOthers(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-brand-navy"
              />
              <span>
                Mark the {preview.notInSheet.length} student{preview.notInSheet.length === 1 ? " who is" : "s who are"}{" "}
                not in the sheet as absent
                <span className="block text-xs text-brand-ink/50">
                  {preview.notInSheet.slice(0, 8).map((s) => s.name).join(", ")}
                  {preview.notInSheet.length > 8 ? ", ..." : ""}
                </span>
              </span>
            </label>
          )}

          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              disabled={isPending || (preview.matched.length === 0 && !absentOthers)}
              onClick={apply}
              className="cursor-pointer rounded-md bg-brand-navy px-4 py-2 text-sm font-semibold text-white hover:bg-brand-navy-light disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isPending ? "Saving..." : "Save this attendance"}
            </button>
            <button
              type="button"
              onClick={() => setPreview(null)}
              className="cursor-pointer text-sm text-brand-ink/60 hover:underline"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
