import { prisma } from "@/lib/prisma";

// Admin setting: the page a student without a batch is sent to when they tap
// a locked mock ("Join a batch").
export const JOIN_PAGE_SETTING = "batch.joinPageUrl";

export type TestAccess = {
  // null -> no limit (no batch, or a batch that allows every published test)
  // Set  -> only these tests
  allowedIds: Set<string> | null;
  // A student with no batch can see full-length mocks but not start them.
  locksMocks: boolean;
  // Where "Join a batch" goes (only looked up when mocks are locked).
  joinUrl: string | null;
};

// Which tests a student may see and start, decided by their batch.
// Read straight from the database (not the cached test list) so an admin's change
// shows up for students immediately.
export async function testAccessFor(userId: string): Promise<TestAccess> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      role: true,
      batchId: true,
      batch: {
        select: { restrictTests: true, tests: { select: { testId: true } } },
      },
    },
  });
  const batch = user?.batch;
  const allowedIds = batch?.restrictTests ? new Set(batch.tests.map((t) => t.testId)) : null;
  const locksMocks = user?.role === "STUDENT" && !user.batchId;
  const joinUrl = locksMocks
    ? ((await prisma.setting.findUnique({ where: { key: JOIN_PAGE_SETTING } }))?.value ?? null)
    : null;
  return { allowedIds, locksMocks, joinUrl };
}

export const isLockedTest = (access: TestAccess, testType: string) =>
  access.locksMocks && testType === "FULL_LENGTH";
