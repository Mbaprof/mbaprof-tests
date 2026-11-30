// "Join a batch": the enrolment page set in Admin > Batches, or a plain note
// when no page has been set yet.
export function JoinBatchLink({ url }: { url: string | null }) {
  if (!url) {
    return (
      <span className="text-sm font-semibold text-brand-navy">
        Contact MBAProf to join a batch
      </span>
    );
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-10 shrink-0 items-center whitespace-nowrap rounded-lg bg-brand-gold px-4 py-2 text-sm font-bold text-brand-navy transition-colors hover:bg-brand-gold-light"
    >
      Join a batch
    </a>
  );
}
