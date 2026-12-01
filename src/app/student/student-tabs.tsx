import Link from "next/link";

// The two halves of the student area, shown as tabs at the top of each page.
const TABS = [
  { key: "tests", label: "Tests", href: "/student" },
  { key: "classes", label: "Live classes", href: "/student/lectures" },
] as const;

export function StudentTabs({ active }: { active: (typeof TABS)[number]["key"] }) {
  return (
    <nav aria-label="Student area" className="mb-6">
      <div className="grid grid-cols-2 gap-1 rounded-xl border border-black/5 bg-white p-1 shadow-[0_2px_10px_rgba(11,29,46,0.05)] sm:inline-grid sm:min-w-80">
        {TABS.map((tab) => {
          const isActive = tab.key === active;
          return (
            <Link
              key={tab.key}
              href={tab.href}
              aria-current={isActive ? "page" : undefined}
              className={`flex min-h-11 items-center justify-center rounded-lg px-5 py-2 text-sm font-bold transition-colors ${
                isActive
                  ? "bg-brand-navy text-white"
                  : "text-brand-ink/70 hover:bg-brand-navy/10 hover:text-brand-navy"
              }`}
            >
              {tab.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
