import { prisma } from "@/lib/prisma";

// Which tests a student may see and start, decided by their batch.
//   null            -> no limit (no batch, or a batch that allows every published test)
//   Set of test ids -> only these tests
// Read straight from the database (not the cached test list) so an admin's change
// shows up for students immediately.
export async function allowedTestIdsFor(userId: string): Promise<Set<string> | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      batch: {
        select: { restrictTests: true, tests: { select: { testId: true } } },
      },
    },
  });
  const batch = user?.batch;
  if (!batch || !batch.restrictTests) return null;
  return new Set(batch.tests.map((t) => t.testId));
}
