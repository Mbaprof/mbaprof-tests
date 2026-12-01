import { dateToYmd, todayIst } from "@/lib/lectures";
import { prisma } from "@/lib/prisma";

// A class sheet this user may read: students only from their own batch, once
// the class day has come and the class is published; admins any sheet.
export async function readableSheet(sheetId: string, userId: string) {
  const [me, sheet] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { role: true, batchId: true, name: true, email: true, phone: true },
    }),
    prisma.lectureSheet.findUnique({
      where: { id: sheetId },
      select: {
        title: true,
        storagePath: true,
        lecture: {
          select: {
            batchId: true,
            classDate: true,
            topic: true,
            published: true,
            batch: { select: { active: true } },
          },
        },
      },
    }),
  ]);
  if (!me || !sheet) return null;
  const allowed =
    me.role === "ADMIN" ||
    (me.batchId === sheet.lecture.batchId &&
      sheet.lecture.published &&
      sheet.lecture.batch.active &&
      dateToYmd(sheet.lecture.classDate) <= todayIst());
  return allowed ? { me, sheet } : null;
}
