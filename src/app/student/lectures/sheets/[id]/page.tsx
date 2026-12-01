import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { dateToYmd, formatLongDay } from "@/lib/lectures";
import { storageConfigured } from "@/lib/storage";

import { readableSheet } from "../access";
import { SheetViewer } from "./sheet-viewer";

export const metadata: Metadata = { title: "Class sheet | MBAProf Tests" };

// View-only class sheet: pages are drawn inside the site, with no download,
// save or print, and the reader's name faintly across each page.
export default async function SheetPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const { id } = await params;
  const found = await readableSheet(id, session.user.id);
  if (!found) redirect("/student/lectures?notice=sheet-missing");
  if (!storageConfigured()) redirect("/student/lectures?notice=sheet-error");

  const { me, sheet } = found;
  const subtitle = [sheet.lecture.topic, formatLongDay(dateToYmd(sheet.lecture.classDate))]
    .filter(Boolean)
    .join(" · ");

  return (
    <SheetViewer
      sheetId={id}
      title={sheet.title}
      subtitle={subtitle}
      watermark={[me.name, me.email || me.phone].filter(Boolean).join(" · ")}
    />
  );
}
