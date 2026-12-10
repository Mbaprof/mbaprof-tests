import { prisma } from "@/lib/prisma";

// Email addresses are not case-sensitive, but the database column is, and phones
// often capitalise the first letter. Look accounts up ignoring case so
// "Name@gmail.com" finds "name@gmail.com". A few older emails exist twice with
// different capitals, so this returns every match, the exact spelling first.
export async function findUsersByEmail(email: string) {
  const typed = email.trim();
  // Raw SQL on purpose: Prisma's case-insensitive filter treats "_" in an
  // address as a wildcard.
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM "User" WHERE lower(email) = lower(${typed})
  `;
  if (rows.length === 0) return [];
  const users = await prisma.user.findMany({
    where: { id: { in: rows.map((row) => row.id) } },
  });
  return users.sort((a, b) => Number(b.email === typed) - Number(a.email === typed));
}
