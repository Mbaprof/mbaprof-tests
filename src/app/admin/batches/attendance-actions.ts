"use server";

import { redirect } from "next/navigation";

import { getAdminSession } from "@/lib/admin";
import type { SheetRow } from "@/lib/attendance-sheet";
import { isValidYmd, ymdToDate } from "@/lib/lectures";
import { prisma } from "@/lib/prisma";

type Result = { ok?: boolean; error?: string; saved?: number };

async function requireAdminUser() {
  const session = await getAdminSession();
  if (!session) redirect("/login");
  return session.user;
}

async function batchStudentIds(batchId: string) {
  const students = await prisma.user.findMany({
    where: { batchId, role: "STUDENT" },
    select: { id: true },
  });
  return new Set(students.map((s) => s.id));
}

async function writeMarks(
  batchId: string,
  classDate: string,
  marks: { userId: string; present: boolean }[],
  source: "MANUAL" | "SHEET",
  adminId: string
) {
  const date = ymdToDate(classDate);
  const ops = marks.map((m) =>
    prisma.attendanceMark.upsert({
      where: { userId_batchId_classDate: { userId: m.userId, batchId, classDate: date } },
      create: { batchId, userId: m.userId, classDate: date, present: m.present, source, markedById: adminId },
      update: { present: m.present, source, markedById: adminId },
    })
  );
  for (let i = 0; i < ops.length; i += 50) await prisma.$transaction(ops.slice(i, i + 50));
}

// Save the register for one class day, as ticked by the admin.
export async function saveAttendance(
  batchId: string,
  classDate: string,
  marks: { userId: string; present: boolean }[]
): Promise<Result> {
  const admin = await requireAdminUser();
  if (!isValidYmd(classDate)) return { error: "Pick a valid class date." };
  if (!Array.isArray(marks) || marks.length === 0) return { error: "Nothing to save." };
  const allowed = await batchStudentIds(batchId);
  const valid = marks.filter((m) => allowed.has(m.userId) && typeof m.present === "boolean");
  if (valid.length === 0) return { error: "None of these students are in this batch any more." };
  try {
    await writeMarks(batchId, classDate, valid, "MANUAL", admin.id);
  } catch (error) {
    console.error("Failed to save attendance:", error);
    return { error: "Could not save the attendance. Please try again." };
  }
  return { ok: true, saved: valid.length };
}

// Clear the admin's marks for one day, going back to the automatic record.
export async function clearAttendance(batchId: string, classDate: string): Promise<Result> {
  await requireAdminUser();
  if (!isValidYmd(classDate)) return { error: "Pick a valid class date." };
  await prisma.attendanceMark.deleteMany({ where: { batchId, classDate: ymdToDate(classDate) } });
  return { ok: true };
}

// ---- Uploaded sheets -----------------------------------------------------------------

const digits = (s: string) => s.replace(/\D/g, "").slice(-10);
const normName = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();

function readStatus(raw: string): boolean | null {
  const s = raw.trim().toLowerCase();
  if (!s) return true; // listed with no status: present
  if (/^(p|present|yes|y|1|true|attended|✓|✔)$/.test(s)) return true;
  if (/^(a|ab|absent|no|n|0|false|x|✗)$/.test(s)) return false;
  return null;
}

export type SheetMatch = { userId: string; name: string; present: boolean; matchedBy: string };
export type SheetPreview = {
  error?: string;
  matched?: SheetMatch[];
  unmatched?: { row: string; reason: string }[];
  notInSheet?: { userId: string; name: string }[];
};

// Match the rows of an uploaded sheet to the students of this batch: by email,
// then phone (last 10 digits), then exact name when only one student has it.
export async function previewAttendanceSheet(batchId: string, rows: SheetRow[]): Promise<SheetPreview> {
  await requireAdminUser();
  if (!Array.isArray(rows) || rows.length === 0) return { error: "The sheet has no rows." };
  if (rows.length > 3000) return { error: "The sheet has too many rows (3,000 at most)." };

  const students = await prisma.user.findMany({
    where: { batchId, role: "STUDENT" },
    select: { id: true, name: true, email: true, phone: true },
    orderBy: { name: "asc" },
  });
  const byEmail = new Map(students.map((s) => [s.email.toLowerCase(), s]));
  const byPhone = new Map(students.filter((s) => s.phone && digits(s.phone).length === 10).map((s) => [digits(s.phone!), s]));
  const nameCount = new Map<string, number>();
  for (const s of students) nameCount.set(normName(s.name), (nameCount.get(normName(s.name)) ?? 0) + 1);
  const byName = new Map(students.filter((s) => nameCount.get(normName(s.name)) === 1).map((s) => [normName(s.name), s]));

  const matched = new Map<string, SheetMatch>();
  const unmatched: { row: string; reason: string }[] = [];
  for (const r of rows) {
    const label = [r.name, r.email, r.phone].filter(Boolean).join(" · ").slice(0, 120);
    const status = readStatus(String(r.status ?? ""));
    if (status === null) {
      unmatched.push({ row: label, reason: `unclear status "${String(r.status).slice(0, 20)}"` });
      continue;
    }
    const email = String(r.email ?? "").trim().toLowerCase();
    const phone = digits(String(r.phone ?? ""));
    const name = normName(String(r.name ?? ""));
    let student = email ? byEmail.get(email) : undefined;
    let how = "email";
    if (!student && phone.length === 10) {
      student = byPhone.get(phone);
      how = "phone";
    }
    if (!student && name) {
      student = byName.get(name);
      how = "name";
    }
    if (!student) {
      unmatched.push({ row: label, reason: "not a student of this batch" });
      continue;
    }
    // Zoom lists a student again for every rejoin: present if any line says so.
    const prev = matched.get(student.id);
    matched.set(student.id, {
      userId: student.id,
      name: student.name,
      present: (prev?.present ?? false) || status,
      matchedBy: prev?.matchedBy ?? how,
    });
  }
  const notInSheet = students.filter((s) => !matched.has(s.id)).map((s) => ({ userId: s.id, name: s.name }));
  return { matched: [...matched.values()], unmatched: unmatched.slice(0, 200), notInSheet };
}

export async function applyAttendanceSheet(
  batchId: string,
  classDate: string,
  marks: { userId: string; present: boolean }[],
  absentOthers: boolean
): Promise<Result> {
  const admin = await requireAdminUser();
  if (!isValidYmd(classDate)) return { error: "Pick a valid class date." };
  const allowed = await batchStudentIds(batchId);
  const valid = (Array.isArray(marks) ? marks : []).filter(
    (m) => allowed.has(m.userId) && typeof m.present === "boolean"
  );
  const listed = new Set(valid.map((m) => m.userId));
  const others = absentOthers
    ? [...allowed].filter((id) => !listed.has(id)).map((userId) => ({ userId, present: false }))
    : [];
  const all = [...valid, ...others];
  if (all.length === 0) return { error: "No students from this batch were found in the sheet." };
  try {
    await writeMarks(batchId, classDate, all, "SHEET", admin.id);
  } catch (error) {
    console.error("Failed to apply attendance sheet:", error);
    return { error: "Could not save the attendance. Please try again." };
  }
  return { ok: true, saved: all.length };
}
