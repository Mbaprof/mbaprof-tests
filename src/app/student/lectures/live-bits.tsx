"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

function formatRemaining(ms: number) {
  const totalMinutes = Math.max(0, Math.ceil(ms / 60_000));
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, "0")}m`;
  return `${minutes} min`;
}

// Counts down to a moment, then reloads the page so the Join button appears
// (or the class state changes) without the student refreshing.
export function Countdown({ targetIso, label }: { targetIso: string; label: string }) {
  const router = useRouter();
  const [remaining, setRemaining] = useState<number | null>(null);

  useEffect(() => {
    const target = new Date(targetIso).getTime();
    let refreshed = false;
    const tick = () => {
      const left = target - Date.now();
      setRemaining(left);
      if (left <= 0 && !refreshed) {
        refreshed = true;
        router.refresh();
      }
    };
    tick();
    const id = setInterval(tick, 15_000);
    return () => clearInterval(id);
  }, [targetIso, router]);

  if (remaining === null || remaining <= 0) return null;
  return (
    <span>
      {label} <strong className="font-semibold">{formatRemaining(remaining)}</strong>
    </span>
  );
}

export function CopyButton({
  text,
  label = "Copy",
  onDark = false,
}: {
  text: string;
  label?: string;
  onDark?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          // Clipboard blocked: the text is still visible next to the button.
        }
      }}
      className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs font-semibold ${
        onDark
          ? "border-white/40 text-white hover:bg-white/15"
          : "border-black/10 text-brand-navy hover:bg-brand-cream"
      }`}
    >
      {copied ? "Copied" : label}
    </button>
  );
}

// A plain select inside a GET form that submits the form as soon as it changes.
export function AutoSubmitSelect({
  name,
  defaultValue,
  options,
  ariaLabel,
}: {
  name: string;
  defaultValue: string;
  options: { value: string; label: string }[];
  ariaLabel: string;
}) {
  return (
    <select
      name={name}
      defaultValue={defaultValue}
      aria-label={ariaLabel}
      onChange={(e) => e.currentTarget.form?.requestSubmit()}
      className="cursor-pointer rounded-md border border-black/10 bg-white px-3 py-2 text-sm text-brand-ink focus:border-brand-navy focus:outline-none focus:ring-1 focus:ring-brand-navy"
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
