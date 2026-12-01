"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { setUnlockedTypes } from "./actions";

// Tick the kinds of test students may start; the rest stay listed with a lock.
export function UnlockedTypesForm({
  types,
  current,
}: {
  types: { value: string; label: string }[];
  current: string[];
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>(current);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();
  const changed =
    selected.length !== current.length || selected.some((t) => !current.includes(t));

  function toggle(value: string) {
    setMessage(null);
    setSelected((s) => (s.includes(value) ? s.filter((x) => x !== value) : [...s, value]));
  }

  function save() {
    startTransition(async () => {
      const result = await setUnlockedTypes(selected);
      if (result?.error) setMessage({ ok: false, text: result.error });
      else {
        setMessage({ ok: true, text: "Saved. Students see the change straight away." });
        router.refresh();
      }
    });
  }

  return (
    <div>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        {types.map((t) => (
          <label key={t.value} className="flex min-h-10 items-center gap-2 text-sm text-brand-ink">
            <input
              type="checkbox"
              checked={selected.includes(t.value)}
              onChange={() => toggle(t.value)}
              className="h-4 w-4 accent-brand-navy"
            />
            {t.label}
          </label>
        ))}
      </div>
      <button
        type="button"
        disabled={isPending || !changed}
        onClick={save}
        className="mt-3 cursor-pointer rounded-md bg-brand-navy px-4 py-2 text-sm font-semibold text-white hover:bg-brand-navy-light disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isPending ? "Saving..." : "Save"}
      </button>
      {message && (
        <p className={`mt-1 text-xs ${message.ok ? "text-green-700" : "text-red-700"}`}>{message.text}</p>
      )}
    </div>
  );
}
