import { prisma } from "@/lib/prisma";
import { TEST_TYPE_VALUES } from "@/lib/test-types";

// Admin setting: the page a student without a batch is sent to when they tap
// a locked test ("Join a batch").
export const JOIN_PAGE_SETTING = "batch.joinPageUrl";

// Admin setting: which kinds of test students may start, as a comma-separated
// list of test types ("DIAGNOSTIC,SECTIONAL"). Missing = every type; empty =
// none. Tests of other types are still listed, with a lock.
export const UNLOCKED_TYPES_SETTING = "tests.unlockedTypes";

export type LockReason = "batch" | "closed";

export type TestAccess = {
  // null -> no limit (no batch, or a batch that allows every published test)
  // Set  -> only these tests
  allowedIds: Set<string> | null;
  // A student with no batch can see full-length mocks but not start them.
  locksMocks: boolean;
  // Test types students may start right now (null = all).
  unlockedTypes: Set<string> | null;
  // Admins are never locked out of a test.
  isAdmin: boolean;
  // Where "Join a batch" goes.
  joinUrl: string | null;
};

export function parseUnlockedTypes(value: string | undefined | null): Set<string> | null {
  if (value === undefined || value === null) return null;
  return new Set(
    value
      .split(",")
      .map((t) => t.trim())
      .filter((t) => (TEST_TYPE_VALUES as readonly string[]).includes(t))
  );
}

// Which tests a student may see and start, decided by their batch and the
// admin's unlocked test types. Read straight from the database (not the cached
// test list) so an admin's change shows up for students immediately.
export async function testAccessFor(userId: string): Promise<TestAccess> {
  const [user, settings] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        role: true,
        batchId: true,
        batch: {
          select: { restrictTests: true, tests: { select: { testId: true } } },
        },
      },
    }),
    prisma.setting.findMany({
      where: { key: { in: [JOIN_PAGE_SETTING, UNLOCKED_TYPES_SETTING] } },
    }),
  ]);
  const setting = (key: string) => settings.find((s) => s.key === key)?.value;
  const batch = user?.batch;
  const isAdmin = user?.role === "ADMIN";
  return {
    allowedIds: batch?.restrictTests ? new Set(batch.tests.map((t) => t.testId)) : null,
    locksMocks: user?.role === "STUDENT" && !user.batchId,
    unlockedTypes: parseUnlockedTypes(setting(UNLOCKED_TYPES_SETTING)),
    isAdmin,
    joinUrl: setting(JOIN_PAGE_SETTING) ?? null,
  };
}

// Why a test is locked for this user, or null when they can start it.
//   "closed" - this kind of test is locked for every student for now
//   "batch"  - full-length mocks need a batch
export function lockReason(access: TestAccess, testType: string): LockReason | null {
  if (access.isAdmin) return null;
  if (access.unlockedTypes && !access.unlockedTypes.has(testType)) return "closed";
  if (access.locksMocks && testType === "FULL_LENGTH") return "batch";
  return null;
}

export const isLockedTest = (access: TestAccess, testType: string) =>
  lockReason(access, testType) !== null;
