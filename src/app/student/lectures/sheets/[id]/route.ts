import { NextResponse } from "next/server";

import { auth } from "@/auth";
import { siteUrl, todayIst, dateToYmd } from "@/lib/lectures";
import { prisma } from "@/lib/prisma";
import { signedSheetUrl } from "@/lib/storage";

export const dynamic = "force-dynamic";

// Class sheets live in a private bucket. Opening one comes here: we check the
// student belongs to that batch (admins can open any), then send them to a
// link that works for ten minutes. ?download=1 saves the file instead.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const base = siteUrl();
  const session = await auth();
  if (!session?.user) return NextResponse.redirect(new URL("/login", base));

  const { id } = await params;
  const [me, sheet] = await Promise.all([
    prisma.user.findUnique({
      where: { id: session.user.id },
      select: { role: true, batchId: true },
    }),
    prisma.lectureSheet.findUnique({
      where: { id },
      select: {
        title: true,
        storagePath: true,
        lecture: {
          select: { batchId: true, classDate: true, published: true, batch: { select: { active: true } } },
        },
      },
    }),
  ]);
  if (!me) return NextResponse.redirect(new URL("/login", base));

  const isAdmin = me.role === "ADMIN";
  const allowed =
    sheet &&
    (isAdmin ||
      (me.batchId === sheet.lecture.batchId &&
        sheet.lecture.published &&
        sheet.lecture.batch.active &&
        dateToYmd(sheet.lecture.classDate) <= todayIst()));
  if (!allowed) {
    return NextResponse.redirect(new URL("/student/lectures?notice=sheet-missing", base));
  }

  const download = new URL(request.url).searchParams.get("download") === "1";
  const url = await signedSheetUrl(sheet.storagePath, 600, download ? `${sheet.title}.pdf` : undefined);
  if (!url) {
    return NextResponse.redirect(new URL("/student/lectures?notice=sheet-error", base));
  }
  return NextResponse.redirect(url);
}
