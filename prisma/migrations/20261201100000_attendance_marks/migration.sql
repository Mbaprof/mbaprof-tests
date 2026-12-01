-- Attendance marked by an admin (by hand or from a sheet). Additive: the running site ignores this table.
CREATE TABLE "AttendanceMark" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "classDate" DATE NOT NULL,
    "present" BOOLEAN NOT NULL,
    "source" TEXT NOT NULL,
    "markedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AttendanceMark_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AttendanceMark_userId_batchId_classDate_key" ON "AttendanceMark"("userId", "batchId", "classDate");

CREATE INDEX "AttendanceMark_batchId_classDate_idx" ON "AttendanceMark"("batchId", "classDate");

ALTER TABLE "AttendanceMark" ADD CONSTRAINT "AttendanceMark_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AttendanceMark" ADD CONSTRAINT "AttendanceMark_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
