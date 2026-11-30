"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { setJoinPageUrl } from "./actions";

export function JoinPageForm({ current }: { current: string }) {
  const router = useRouter();
  const [value, setValue] = useState(current);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  function save() {
    setMessage(null);
    startTransition(async () => {
      const result = await setJoinPageUrl(value);
      if (result?.error) setMessage({ ok: false, text: result.error });
      else {
        setMessage({ ok: true, text: value.trim() ? "Saved" : "Cleared" });
        router.refresh();
      }
    });
  }

  return (
    <div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          id="join-page-url"
          type="url"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="https://mbaprof.in/..."
          className="w-full rounded-md border border-black/10 bg-white px-3 py-2 text-sm text-brand-ink focus:outline-none focus:ring-2 focus:ring-brand-navy/30 sm:w-96"
        />
        <button
          type="button"
          disabled={isPending || value.trim() === current}
          onClick={save}
          className="cursor-pointer rounded-md bg-brand-navy px-4 py-2 text-sm font-semibold text-white hover:bg-brand-navy-light disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isPending ? "Saving..." : "Save"}
        </button>
      </div>
      {message && (
        <p className={`mt-1 text-xs ${message.ok ? "text-green-700" : "text-red-700"}`}>{message.text}</p>
      )}
    </div>
  );
}
