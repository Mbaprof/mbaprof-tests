import type { LockReason } from "@/lib/batch-tests";

import { JoinBatchLink } from "./join-batch-link";

// What a locked test shows in place of its Start button.
export function LockedTest({
  reason,
  noBatch,
  joinUrl,
}: {
  reason: LockReason;
  noBatch: boolean;
  joinUrl: string | null;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-brand-cream/60 px-3 py-2.5">
      <p className="flex items-center gap-2 text-sm font-semibold text-brand-navy">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="4" y="11" width="16" height="10" rx="2" />
          <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </svg>
        {reason === "batch" ? "Locked: for batch students" : "Locked: opens soon"}
      </p>
      {noBatch && <JoinBatchLink url={joinUrl} />}
    </div>
  );
}
