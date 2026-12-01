"use server";

import { randomUUID } from "node:crypto";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { getAdminSession } from "@/lib/admin";
import { JOIN_PAGE_SETTING, UNLOCKED_TYPES_SETTING } from "@/lib/batch-tests";
import { TEST_TYPE_VALUES } from "@/lib/test-types";
import { ENROLL_BATCH_SETTING } from "@/lib/enroll";
import {
  batchSchema,
  isValidYmd,
  lectureSchema,
  overrideSchema,
  type BatchInput,
  type LectureInput,
  type OverrideInput,
  ymdToDate,
} from "@/lib/lectures";
import { prisma } from "@/lib/prisma";
import {
  createSheetUploadUrl,
  removeSheets,
  SHEET_MAX_BYTES,
  sheetSize,
  storageConfigured,
} from "@/lib/storage";
import { cancelRegistrants, registerParticipant, zoomApiConfigured } from "@/lib/zoom-api";
import { meetingIdFromJoinUrl } from "@/lib/zoom-webhook";

export type ActionState = { error?: string; ok?: boolean } | undefined;

async function requireAdminUser() {
  const session = await getAdminSession();
  if (!session) redirect("/login");
  return session.user;
}

const firstError = (issues: { message: string }[]) =>
  issues[0]?.message ?? "Please check the form";

const cleanDays = (days: number[]) => [...new Set(days)].sort((a, b) => a - b);

// ---- Batches ----------------------------------------------------------------------

export async function createBatch(input: BatchInput): Promise<ActionState> {
  await requireAdminUser();
  const parsed = batchSchema.safeParse(input);
  if (!parsed.success) return { error: firstError(parsed.error.issues) };

  let id: string;
  try {
    const batch = await prisma.batch.create({
      data: {
        ...parsed.data,
        zoomPasscode: parsed.data.zoomPasscode || null,
        days: cleanDays(parsed.data.days),
      },
      select: { id: true },
    });
    id = batch.id;
  } catch (error) {
    console.error("Failed to create batch:", error);
    return { error: "Could not save the batch. Please try again." };
  }
  redirect(`/admin/batches/${id}`);
}

export async function updateBatch(
  batchId: string,
  input: BatchInput
): Promise<ActionState> {
  await requireAdminUser();
  const parsed = batchSchema.safeParse(input);
  if (!parsed.success) return { error: firstError(parsed.error.issues) };

  try {
    await prisma.batch.update({
      where: { id: batchId },
      data: {
        ...parsed.data,
        zoomPasscode: parsed.data.zoomPasscode || null,
        days: cleanDays(parsed.data.days),
      },
    });
  } catch (error) {
    console.error("Failed to update batch:", error);
    return { error: "Could not save the batch. Please try again." };
  }
  return { ok: true };
}

// Deleting a batch also deletes its recordings list, schedule changes and
// attendance; its students are simply left without a batch.
export async function deleteBatch(batchId: string) {
  await requireAdminUser();
  const sheets = await prisma.lectureSheet.findMany({
    where: { lecture: { batchId } },
    select: { storagePath: true },
  });
  await prisma.batch.delete({ where: { id: batchId } });
  await removeSheets(sheets.map((s) => s.storagePath));
  redirect("/admin/batches");
}

// ---- Putting students in batches ------------------------------------------------------

// Bulk action from the Students list: <form action={assignStudentsToBatch}>.
export async function assignStudentsToBatch(formData: FormData) {
  await requireAdminUser();

  const ids = [...new Set(formData.getAll("ids").map(String))].filter(Boolean);
  const batchValue = String(formData.get("batchId") ?? "");
  const returnTo = String(formData.get("returnTo") ?? "/admin/students");
  const safeReturn = returnTo.startsWith("/admin/students") ? returnTo : "/admin/students";

  if (ids.length === 0 || !batchValue) redirect(safeReturn);

  let batchId: string | null = null;
  if (batchValue !== "none") {
    const batch = await prisma.batch.findUnique({
      where: { id: batchValue },
      select: { id: true },
    });
    if (!batch) redirect(safeReturn);
    batchId = batch.id;
  }

  // Students leaving a batch lose their personal Zoom link for it, so a link
  // they already hold stops working. Rows are only forgotten once Zoom has
  // confirmed the cancellation.
  const leaving = await prisma.batchRegistration.findMany({
    where: { userId: { in: ids }, ...(batchId ? { batchId: { not: batchId } } : {}) },
    select: {
      id: true,
      zoomRegistrantId: true,
      user: { select: { email: true } },
      batch: { select: { zoomJoinUrl: true } },
    },
  });
  if (leaving.length > 0) {
    const byMeeting = new Map<string, typeof leaving>();
    for (const row of leaving) {
      const meetingId = meetingIdFromJoinUrl(row.batch.zoomJoinUrl);
      if (!meetingId) continue;
      byMeeting.set(meetingId, [...(byMeeting.get(meetingId) ?? []), row]);
    }
    for (const [meetingId, rows] of byMeeting) {
      const result = await cancelRegistrants({
        meetingId,
        registrants: rows.map((r) => ({ id: r.zoomRegistrantId, email: r.user.email })),
      });
      if (result.ok) {
        await prisma.batchRegistration.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
      } else {
        console.error("Could not cancel personal Zoom links:", result.code, result.message);
      }
    }
  }

  // Only ever touches student accounts.
  await prisma.user.updateMany({
    where: { id: { in: ids }, role: "STUDENT" },
    data: { batchId },
  });
  redirect(safeReturn);
}

// ---- Recordings (one row per class day) ----------------------------------------------

export async function saveLecture(
  batchId: string,
  input: LectureInput
): Promise<ActionState> {
  await requireAdminUser();
  const parsed = lectureSchema.safeParse(input);
  if (!parsed.success) return { error: firstError(parsed.error.issues) };

  const data = {
    topic: parsed.data.topic || null,
    recordingUrl: parsed.data.recordingUrl || null,
    recordingPasscode: parsed.data.recordingPasscode || null,
    published: parsed.data.published,
  };
  try {
    await prisma.lecture.upsert({
      where: {
        batchId_classDate_part: {
          batchId,
          classDate: ymdToDate(parsed.data.classDate),
          part: parsed.data.part,
        },
      },
      create: {
        batchId,
        classDate: ymdToDate(parsed.data.classDate),
        part: parsed.data.part,
        ...data,
      },
      update: data,
    });
  } catch (error) {
    console.error("Failed to save lecture:", error);
    return { error: "Could not save this lecture. Please try again." };
  }
  return { ok: true };
}

export async function deleteLecture(lectureId: string) {
  await requireAdminUser();
  const sheets = await prisma.lectureSheet.findMany({
    where: { lectureId },
    select: { storagePath: true },
  });
  await prisma.lecture.delete({ where: { id: lectureId } });
  await removeSheets(sheets.map((s) => s.storagePath));
}

// ---- Class sheets (PDFs) for a class day ----------------------------------------------
// The browser uploads each PDF straight to storage with a one-time URL from
// startSheetUploads, then finishSheetUploads checks the file arrived and records it.

const MAX_SHEETS_PER_UPLOAD = 10;

const sheetTitle = (fileName: string) =>
  fileName.replace(/\.pdf$/i, "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 150) ||
  "Class sheet";

export type SheetUploadTicket = { name: string; path: string; uploadUrl: string };

export async function startSheetUploads(
  batchId: string,
  classDate: string,
  files: { name: string; size: number; type: string }[]
): Promise<{ error?: string; tickets?: SheetUploadTicket[] }> {
  await requireAdminUser();
  if (!isValidYmd(classDate)) return { error: "Pick a valid class date." };
  if (!Array.isArray(files) || files.length === 0) return { error: "Choose at least one PDF." };
  if (files.length > MAX_SHEETS_PER_UPLOAD) {
    return { error: `You can upload up to ${MAX_SHEETS_PER_UPLOAD} PDFs at a time.` };
  }
  for (const f of files) {
    const isPdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name);
    if (!isPdf) return { error: `"${f.name}" is not a PDF.` };
    if (f.size > SHEET_MAX_BYTES) return { error: `"${f.name}" is larger than 25 MB.` };
    if (f.size === 0) return { error: `"${f.name}" is empty.` };
  }
  if (!storageConfigured()) return { error: "File storage is not configured on the server yet." };
  const batch = await prisma.batch.findUnique({ where: { id: batchId }, select: { id: true } });
  if (!batch) return { error: "Batch not found." };

  const tickets: SheetUploadTicket[] = [];
  for (const f of files) {
    const path = `${batchId}/${classDate}/${randomUUID()}.pdf`;
    const uploadUrl = await createSheetUploadUrl(path);
    if (!uploadUrl) return { error: "Could not prepare the upload. Please try again." };
    tickets.push({ name: f.name, path, uploadUrl });
  }
  return { tickets };
}

export async function finishSheetUploads(
  batchId: string,
  classDate: string,
  uploaded: { name: string; path: string }[]
): Promise<ActionState> {
  await requireAdminUser();
  if (!isValidYmd(classDate)) return { error: "Pick a valid class date." };
  const prefix = `${batchId}/${classDate}/`;
  const date = ymdToDate(classDate);
  try {
    // Sheets belong to the day's first lecture row; a day with no recording or
    // topic yet gets an empty one (Zoom fills it in when the recording arrives).
    let lecture = await prisma.lecture.findFirst({
      where: { batchId, classDate: date },
      orderBy: { part: "asc" },
      select: { id: true },
    });
    for (const item of uploaded) {
      if (!item.path.startsWith(prefix) || !/^[\w-]+\.pdf$/.test(item.path.slice(prefix.length))) {
        return { error: "Upload details did not match this class." };
      }
      const size = await sheetSize(item.path);
      if (size === null) return { error: `"${item.name}" did not finish uploading. Please try again.` };
      if (!lecture) {
        lecture = await prisma.lecture.create({
          data: { batchId, classDate: date, part: 1 },
          select: { id: true },
        });
      }
      await prisma.lectureSheet.upsert({
        where: { storagePath: item.path },
        create: { lectureId: lecture.id, title: sheetTitle(item.name), storagePath: item.path, sizeBytes: size },
        update: {},
      });
    }
  } catch (error) {
    console.error("Failed to record class sheets:", error);
    return { error: "Could not save the class sheets. Please try again." };
  }
  return { ok: true };
}

export async function deleteSheet(sheetId: string): Promise<ActionState> {
  await requireAdminUser();
  const sheet = await prisma.lectureSheet.findUnique({
    where: { id: sheetId },
    select: { storagePath: true },
  });
  if (!sheet) return { ok: true };
  await prisma.lectureSheet.delete({ where: { id: sheetId } });
  await removeSheets([sheet.storagePath]);
  return { ok: true };
}

// ---- Planned topics for upcoming classes --------------------------------------
// A topic with no recording yet is stored as a lecture row without a link; the
// Zoom webhook later fills that same row with the recording.

export async function saveTopics(
  batchId: string,
  items: { classDate: string; topic: string }[]
): Promise<ActionState> {
  await requireAdminUser();
  if (!Array.isArray(items) || items.length === 0 || items.length > 31) {
    return { error: "Nothing to save" };
  }

  const cleaned: { classDate: string; topic: string }[] = [];
  for (const item of items) {
    const date = z.string().refine(isValidYmd).safeParse(item.classDate);
    const topic = z.string().trim().max(150, "Topics can be up to 150 characters").safeParse(item.topic ?? "");
    if (!date.success) return { error: "Pick valid dates" };
    if (!topic.success) return { error: firstError(topic.error.issues) };
    cleaned.push({ classDate: date.data, topic: topic.data });
  }

  try {
    for (const { classDate, topic } of cleaned) {
      const date = ymdToDate(classDate);
      const target = await prisma.lecture.findFirst({
        where: { batchId, classDate: date },
        orderBy: { part: "asc" },
        select: { id: true, recordingUrl: true, zoomUuid: true, _count: { select: { sheets: true } } },
      });
      if (topic) {
        if (target) {
          await prisma.lecture.update({ where: { id: target.id }, data: { topic } });
        } else {
          await prisma.lecture.create({ data: { batchId, classDate: date, part: 1, topic } });
        }
      } else if (target) {
        if (target.recordingUrl || target.zoomUuid || target._count.sheets > 0) {
          await prisma.lecture.update({ where: { id: target.id }, data: { topic: null } });
        } else {
          // A topic-only placeholder with nothing else on it: remove it.
          await prisma.lecture.delete({ where: { id: target.id } });
        }
      }
    }
  } catch (error) {
    console.error("Failed to save topics:", error);
    return { error: "Could not save the topics. Please try again." };
  }
  return { ok: true };
}

// ---- Cancel or change a single day --------------------------------------------------------

export async function saveOverride(
  batchId: string,
  input: OverrideInput
): Promise<ActionState> {
  await requireAdminUser();
  const parsed = overrideSchema.safeParse(input);
  if (!parsed.success) return { error: firstError(parsed.error.issues) };

  const custom = parsed.data.kind === "CUSTOM";
  const data = {
    kind: parsed.data.kind,
    startTime: custom ? parsed.data.startTime || null : null,
    durationMinutes: custom ? parsed.data.durationMinutes ?? null : null,
    note: parsed.data.note || null,
  };
  try {
    await prisma.classOverride.upsert({
      where: {
        batchId_classDate: { batchId, classDate: ymdToDate(parsed.data.classDate) },
      },
      create: { batchId, classDate: ymdToDate(parsed.data.classDate), ...data },
      update: data,
    });
  } catch (error) {
    console.error("Failed to save class change:", error);
    return { error: "Could not save this change. Please try again." };
  }
  return { ok: true };
}

export async function deleteOverride(overrideId: string) {
  await requireAdminUser();
  await prisma.classOverride.delete({ where: { id: overrideId } });
}

// ---- Personal Zoom links ---------------------------------------------------------------

export type PrepareResult = {
  error?: string;
  processed: number;
  failed: number;
  remaining: number;
};

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

const missingLink = (batchId: string) => ({
  batchId,
  role: "STUDENT" as const,
  zoomRegistrations: { none: { batchId } },
});

// Creates personal links for up to 25 students who do not have one yet. The
// admin page calls this repeatedly until nobody is left, so a batch is ready
// before class instead of every student triggering a Zoom request at 7:00 pm.
export async function prepareLinks(batchId: string): Promise<PrepareResult> {
  await requireAdminUser();
  const none = { processed: 0, failed: 0, remaining: 0 };

  const batch = await prisma.batch.findUnique({
    where: { id: batchId },
    select: { zoomJoinUrl: true },
  });
  if (!batch) return { ...none, error: "Batch not found." };
  const meetingId = meetingIdFromJoinUrl(batch.zoomJoinUrl);
  if (!meetingId) return { ...none, error: "The Zoom link on this batch has no meeting number." };
  if (!zoomApiConfigured()) {
    return { ...none, error: "The Zoom connection is not set up on the server yet." };
  }

  const pending = await prisma.user.findMany({
    where: missingLink(batchId),
    select: { id: true, name: true, email: true },
    orderBy: { name: "asc" },
    take: 25,
  });

  let processed = 0;
  let failed = 0;
  let firstError: string | undefined;
  for (const student of pending) {
    const result = await registerParticipant({
      meetingId,
      email: student.email,
      name: student.name,
    });
    if (result.ok) {
      await prisma.batchRegistration.upsert({
        where: { userId_batchId: { userId: student.id, batchId } },
        create: {
          userId: student.id,
          batchId,
          zoomRegistrantId: result.registrantId,
          joinUrl: result.joinUrl,
        },
        update: { zoomRegistrantId: result.registrantId, joinUrl: result.joinUrl },
      });
      processed += 1;
    } else {
      failed += 1;
      firstError ??= result.message;
      // Setup problems will fail for everyone: stop and tell the admin.
      if (result.code !== "zoom_error" && result.code !== "rate_limited") {
        const remaining = await prisma.user.count({ where: missingLink(batchId) });
        return { processed, failed, remaining, error: result.message };
      }
    }
    await pause(150);
  }

  const remaining = await prisma.user.count({ where: missingLink(batchId) });
  return {
    processed,
    failed,
    remaining,
    error: failed > 0 && processed === 0 ? firstError : undefined,
  };
}

// Registers the admin themself and immediately cancels it again: proves the
// Zoom connection, permissions and the meeting's Registration setting work,
// without touching any student.
export async function testPersonalLink(
  batchId: string
): Promise<{ ok: boolean; message: string }> {
  const admin = await requireAdminUser();
  const batch = await prisma.batch.findUnique({
    where: { id: batchId },
    select: { zoomJoinUrl: true },
  });
  if (!batch) return { ok: false, message: "Batch not found." };
  const meetingId = meetingIdFromJoinUrl(batch.zoomJoinUrl);
  if (!meetingId) {
    return { ok: false, message: "The Zoom link on this batch has no meeting number." };
  }
  const me = await prisma.user.findUnique({
    where: { id: admin.id },
    select: { name: true, email: true },
  });
  if (!me) return { ok: false, message: "Could not find your account." };

  const result = await registerParticipant({ meetingId, email: me.email, name: me.name });
  if (!result.ok) return { ok: false, message: result.message };

  await cancelRegistrants({
    meetingId,
    registrants: [{ id: result.registrantId, email: me.email }],
  });
  return {
    ok: true,
    message: "Working. Zoom created a personal link for you (and it was cancelled again, nothing is left over).",
  };
}

// ---- Enrollment ---------------------------------------------------------------------

// Which kinds of test students may start. All kinds ticked removes the
// setting (= everything open); none ticked locks every test.
export async function setUnlockedTypes(types: string[]): Promise<ActionState> {
  await requireAdminUser();
  const valid = TEST_TYPE_VALUES.filter((t) => Array.isArray(types) && types.includes(t));
  try {
    if (valid.length === TEST_TYPE_VALUES.length) {
      await prisma.setting.deleteMany({ where: { key: UNLOCKED_TYPES_SETTING } });
    } else {
      const value = valid.join(",");
      await prisma.setting.upsert({
        where: { key: UNLOCKED_TYPES_SETTING },
        create: { key: UNLOCKED_TYPES_SETTING, value },
        update: { value },
      });
    }
    return { ok: true };
  } catch (error) {
    console.error("Failed to save unlocked test types:", error);
    return { error: "Could not save. Please try again." };
  }
}

// The page "Join a batch" opens for students with no batch (who can see but
// not start full mocks). An empty value clears it.
export async function setJoinPageUrl(url: string): Promise<ActionState> {
  await requireAdminUser();
  const value = (url ?? "").trim();
  try {
    if (!value) {
      await prisma.setting.deleteMany({ where: { key: JOIN_PAGE_SETTING } });
      return { ok: true };
    }
    const parsed = z.string().url().max(500).safeParse(value);
    if (!parsed.success || !/^https:\/\//i.test(value)) {
      return { error: "Paste the full page address, starting with https://" };
    }
    await prisma.setting.upsert({
      where: { key: JOIN_PAGE_SETTING },
      create: { key: JOIN_PAGE_SETTING, value },
      update: { value },
    });
    return { ok: true };
  } catch (error) {
    console.error("Failed to save join page link:", error);
    return { error: "Could not save. Please try again." };
  }
}

// Which batch students who enroll in CET Basic from the enroll page are placed
// in. An empty id clears it (they are then created without a batch).
export async function setEnrollBatch(batchId: string): Promise<ActionState> {
  await requireAdminUser();
  try {
    if (!batchId) {
      await prisma.setting.deleteMany({ where: { key: ENROLL_BATCH_SETTING } });
      return { ok: true };
    }
    const batch = await prisma.batch.findUnique({ where: { id: batchId }, select: { active: true } });
    if (!batch) return { error: "That batch no longer exists." };
    if (!batch.active) return { error: "Switch the batch to Active first." };
    await prisma.setting.upsert({
      where: { key: ENROLL_BATCH_SETTING },
      create: { key: ENROLL_BATCH_SETTING, value: batchId },
      update: { value: batchId },
    });
    return { ok: true };
  } catch (error) {
    console.error("Failed to save enrollment batch:", error);
    return { error: "Could not save. Please try again." };
  }
}

// ---- Tests for a batch ---------------------------------------------------------------

// Saves which tests a batch can take. With `restrict` off, the batch sees every
// published test (the list of ticked tests is kept but not used).
export async function saveBatchTests(
  batchId: string,
  restrict: boolean,
  testIds: string[]
): Promise<ActionState> {
  await requireAdminUser();
  if (restrict && testIds.length === 0) {
    return { error: "Tick at least one test, or switch back to \"All published tests\"." };
  }
  try {
    const batch = await prisma.batch.findUnique({ where: { id: batchId }, select: { id: true } });
    if (!batch) return { error: "That batch no longer exists." };

    // Only ids of tests that really exist (a test may have been deleted meanwhile).
    const wanted = [...new Set(testIds)];
    const existing = await prisma.test.findMany({
      where: { id: { in: wanted } },
      select: { id: true },
    });

    await prisma.$transaction([
      prisma.batchTest.deleteMany({ where: { batchId } }),
      prisma.batchTest.createMany({
        data: existing.map((t) => ({ batchId, testId: t.id })),
      }),
      prisma.batch.update({ where: { id: batchId }, data: { restrictTests: restrict } }),
    ]);
    revalidatePath(`/admin/batches/${batchId}`);
    revalidatePath("/admin/batches");
    return { ok: true };
  } catch (error) {
    console.error("Failed to save batch tests:", error);
    return { error: "Could not save. Please try again." };
  }
}
