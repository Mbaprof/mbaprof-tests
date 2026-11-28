"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";

import { deleteSheet, finishSheetUploads, startSheetUploads } from "./actions";

export type SheetItem = { id: string; title: string; sizeBytes: number };

export const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;

// PUT one file to its one-time storage URL, reporting progress (0-1).
function putFile(url: string, file: File, onProgress: (fraction: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("content-type", "application/pdf");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error(`Upload failed (${xhr.status})`));
    xhr.onerror = () => reject(new Error("Network error while uploading"));
    xhr.send(file);
  });
}

// Upload one or more PDFs for a class day. With `classDate` fixed it is the
// small button on a recording row; without it the admin picks the date.
export function SheetUploader({
  batchId,
  classDate,
  compact = false,
}: {
  batchId: string;
  classDate?: string;
  compact?: boolean;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [date, setDate] = useState(classDate ?? "");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function upload(files: File[]) {
    const day = classDate ?? date;
    setError(null);
    if (!day) {
      setError("Pick the class date first.");
      return;
    }
    if (files.length === 0) return;
    setBusy(true);
    try {
      const started = await startSheetUploads(
        batchId,
        day,
        files.map((f) => ({ name: f.name, size: f.size, type: f.type }))
      );
      if (started.error || !started.tickets) {
        setError(started.error ?? "Could not start the upload.");
        return;
      }
      const done: { name: string; path: string }[] = [];
      const failed: string[] = [];
      for (let i = 0; i < files.length; i++) {
        const ticket = started.tickets[i];
        const label = files.length > 1 ? `${i + 1} of ${files.length}: ` : "";
        try {
          await putFile(ticket.uploadUrl, files[i], (f) =>
            setStatus(`Uploading ${label}${files[i].name} (${Math.round(f * 100)}%)`)
          );
          done.push({ name: ticket.name, path: ticket.path });
        } catch {
          failed.push(files[i].name);
        }
      }
      if (done.length > 0) {
        setStatus("Saving...");
        const saved = await finishSheetUploads(batchId, day, done);
        if (saved?.error) {
          setError(saved.error);
          return;
        }
      }
      if (failed.length > 0) setError(`Could not upload: ${failed.join(", ")}. Please try those again.`);
      router.refresh();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
      setStatus(null);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div className={compact ? "" : "rounded-lg border border-dashed border-brand-navy/25 bg-brand-cream/30 p-4"}>
      <div className="flex flex-wrap items-end gap-3">
        {!classDate && (
          <div>
            <label className="block text-xs font-medium text-brand-ink/70">Class date</label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="mt-1 rounded-md border border-black/10 bg-white px-3 py-2 text-sm focus:border-brand-navy focus:outline-none focus:ring-1 focus:ring-brand-navy"
            />
          </div>
        )}
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          className="hidden"
          onChange={(e) => upload(Array.from(e.target.files ?? []))}
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          className={
            compact
              ? "cursor-pointer text-brand-navy hover:underline disabled:opacity-50"
              : "cursor-pointer rounded-md bg-brand-navy px-4 py-2 text-sm font-semibold text-white hover:bg-brand-navy-light disabled:opacity-50"
          }
        >
          {busy ? "Uploading..." : compact ? "Add class sheet PDFs" : "Choose PDFs to upload"}
        </button>
      </div>
      {!compact && (
        <p className="mt-2 text-xs text-brand-ink/50">
          PDF only, up to 25 MB each, up to 10 at a time. Students in this batch see them under
          that day&apos;s class once the day has come.
        </p>
      )}
      {status && <p className="mt-2 text-xs text-brand-ink/70">{status}</p>}
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
    </div>
  );
}

export function SheetList({ sheets }: { sheets: SheetItem[] }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [confirmId, setConfirmId] = useState<string | null>(null);

  if (sheets.length === 0) return null;
  return (
    <ul className="space-y-1">
      {sheets.map((s) => (
        <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span className="rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-bold text-red-700">PDF</span>
          <a
            href={`/student/lectures/sheets/${s.id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="min-w-0 break-words text-brand-navy hover:underline"
          >
            {s.title}
          </a>
          <span className="text-brand-ink/50">{formatSize(s.sizeBytes)}</span>
          {confirmId === s.id ? (
            <span className="flex gap-2">
              <button
                type="button"
                disabled={isPending}
                onClick={() =>
                  startTransition(async () => {
                    await deleteSheet(s.id);
                    setConfirmId(null);
                    router.refresh();
                  })
                }
                className="cursor-pointer font-semibold text-red-700 hover:underline disabled:opacity-50"
              >
                {isPending ? "Deleting..." : "Yes, delete"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmId(null)}
                className="cursor-pointer text-brand-ink/60 hover:underline"
              >
                Keep
              </button>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmId(s.id)}
              className="cursor-pointer text-red-700 hover:underline"
            >
              Delete
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
