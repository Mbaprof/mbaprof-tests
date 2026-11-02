"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";

import { testTypeShort } from "@/lib/test-types";

import { saveBatchTests } from "./actions";

export type TestChoice = {
  id: string;
  title: string;
  targetExam: string;
  testType: string;
  published: boolean;
};

const inputClass =
  "w-full rounded-md border border-black/15 bg-white px-3 py-2 text-base text-brand-ink placeholder:text-brand-ink/40 focus:border-brand-navy focus:outline-none focus:ring-2 focus:ring-brand-navy/20 sm:text-sm";

// "Tests for this batch": everything, or only the ticked tests.
export function BatchTestsPanel({
  batchId,
  restrictTests,
  selectedIds,
  tests,
}: {
  batchId: string;
  restrictTests: boolean;
  selectedIds: string[];
  tests: TestChoice[];
}) {
  const router = useRouter();
  const [restrict, setRestrict] = useState(restrictTests);
  const [selected, setSelected] = useState<Set<string>>(new Set(selectedIds));
  const [search, setSearch] = useState("");
  const [exam, setExam] = useState("All");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  const exams = useMemo(() => [...new Set(tests.map((t) => t.targetExam))].sort(), [tests]);
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tests.filter(
      (t) => (exam === "All" || t.targetExam === exam) && (!q || t.title.toLowerCase().includes(q))
    );
  }, [tests, search, exam]);

  const savedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const dirty =
    restrict !== restrictTests ||
    selected.size !== savedSet.size ||
    [...selected].some((id) => !savedSet.has(id));
  const draftsSelected = tests.filter((t) => selected.has(t.id) && !t.published).length;

  function toggle(id: string) {
    setMessage(null);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function setShown(on: boolean) {
    setMessage(null);
    setSelected((prev) => {
      const next = new Set(prev);
      for (const t of visible) {
        if (on) next.add(t.id);
        else next.delete(t.id);
      }
      return next;
    });
  }

  function save() {
    setMessage(null);
    startTransition(async () => {
      const result = await saveBatchTests(batchId, restrict, [...selected]);
      if (result?.error) {
        setMessage({ ok: false, text: result.error });
      } else {
        setMessage({ ok: true, text: "Saved. Students in this batch see the change straight away." });
        router.refresh();
      }
    });
  }

  const option = (checked: boolean, onChange: () => void, title: string, hint: string) => (
    <label
      className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors ${
        checked ? "border-brand-gold bg-brand-gold-tint" : "border-black/10 hover:bg-black/[0.02]"
      }`}
    >
      <input
        type="radio"
        name="test-scope"
        checked={checked}
        onChange={onChange}
        className="mt-1 h-[18px] w-[18px] flex-none accent-[#0b1d2e]"
      />
      <span>
        <span className="block text-sm font-semibold text-brand-navy">{title}</span>
        <span className="mt-0.5 block text-sm text-brand-ink/65">{hint}</span>
      </span>
    </label>
  );

  return (
    <div>
      <div className="space-y-3">
        {option(
          !restrict,
          () => {
            setRestrict(false);
            setMessage(null);
          },
          "All published tests",
          "Students in this batch see every test that is published, like students who are not in a batch."
        )}
        {option(
          restrict,
          () => {
            setRestrict(true);
            setMessage(null);
          },
          "Only the tests I tick below",
          "Students in this batch see, and can start, only these tests. Results of tests they already took stay visible."
        )}
      </div>

      {restrict && (
        <div className="mt-5">
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="min-w-0 flex-1">
              <label htmlFor="bt-search" className="sr-only">
                Search tests
              </label>
              <input
                id="bt-search"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search tests by name"
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="bt-exam" className="sr-only">
                Filter by exam
              </label>
              <select
                id="bt-exam"
                value={exam}
                onChange={(e) => setExam(e.target.value)}
                className={`${inputClass} sm:w-56`}
              >
                <option value="All">All exams</option>
                {exams.map((x) => (
                  <option key={x} value={x}>
                    {x}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
            <p className="font-semibold text-brand-navy">
              {selected.size} of {tests.length} test{tests.length === 1 ? "" : "s"} ticked
            </p>
            <div className="flex gap-4 font-medium">
              <button
                type="button"
                onClick={() => setShown(true)}
                className="cursor-pointer text-brand-navy underline hover:no-underline"
              >
                Tick all shown
              </button>
              <button
                type="button"
                onClick={() => setShown(false)}
                className="cursor-pointer text-brand-navy underline hover:no-underline"
              >
                Clear shown
              </button>
            </div>
          </div>

          {visible.length === 0 ? (
            <p className="mt-3 rounded-lg border border-dashed border-black/15 p-6 text-center text-sm text-brand-ink/60">
              No tests match.
            </p>
          ) : (
            <ul className="mt-3 max-h-[26rem] divide-y divide-black/5 overflow-y-auto rounded-xl border border-black/10">
              {visible.map((t) => (
                <li key={t.id}>
                  <label className="flex min-h-12 cursor-pointer items-start gap-3 px-4 py-3 hover:bg-black/[0.02]">
                    <input
                      type="checkbox"
                      checked={selected.has(t.id)}
                      onChange={() => toggle(t.id)}
                      className="mt-0.5 h-[18px] w-[18px] flex-none accent-[#0b1d2e]"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-brand-ink">{t.title}</span>
                      <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="rounded-full bg-brand-gold/20 px-2 py-0.5 font-semibold text-brand-navy">
                          {t.targetExam}
                        </span>
                        <span className="rounded-full bg-black/5 px-2 py-0.5 font-semibold text-brand-ink/70">
                          {testTypeShort(t.testType)}
                        </span>
                        {!t.published && (
                          <span className="rounded-full bg-red-50 px-2 py-0.5 font-semibold text-red-700">
                            Draft: hidden until published
                          </span>
                        )}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}

          {draftsSelected > 0 && (
            <p className="mt-3 text-xs text-brand-ink/60">
              {draftsSelected} ticked test{draftsSelected === 1 ? " is" : "s are"} still a draft, so students will not
              see {draftsSelected === 1 ? "it" : "them"} until you publish.
            </p>
          )}
        </div>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={isPending || !dirty}
          className="min-h-11 cursor-pointer rounded-md bg-brand-navy px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-navy-light disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isPending ? "Saving..." : "Save"}
        </button>
        {dirty && !isPending && <span className="text-xs text-brand-ink/60">You have unsaved changes.</span>}
        {message && (
          <p role={message.ok ? "status" : "alert"} className={`text-sm ${message.ok ? "text-green-700" : "text-red-700"}`}>
            {message.text}
          </p>
        )}
      </div>
    </div>
  );
}
