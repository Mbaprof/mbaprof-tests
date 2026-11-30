"use server";

import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { isLockedTest, testAccessFor } from "@/lib/batch-tests";
import { prisma } from "@/lib/prisma";

export async function startAttempt(testId: string) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const test = await prisma.test.findUnique({ where: { id: testId } });
  if (!test || !test.published) {
    throw new Error("Test not available");
  }

  const existing = await prisma.testAttempt.findFirst({
    where: { testId, studentId: session.user.id, submittedAt: null },
  });

  // A student can finish a test they already started, but can only begin a new
  // one if their batch includes it. Students with no batch cannot start
  // full-length mocks.
  if (!existing) {
    const access = await testAccessFor(session.user.id);
    if (access.allowedIds && !access.allowedIds.has(testId)) {
      // Most likely a page that was left open while the batch's tests changed:
      // send them back to a fresh list instead of an error screen.
      redirect("/student");
    }
    if (isLockedTest(access, test.testType)) redirect("/student?locked=1");
  }

  const attempt =
    existing ??
    (await prisma.testAttempt.create({
      data: { testId, studentId: session.user.id },
    }));

  redirect(`/exam/${attempt.id}`);
}
