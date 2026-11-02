-- Which tests each batch can take. Additive: the running site ignores all of this.
ALTER TABLE "Batch" ADD COLUMN "restrictTests" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "BatchTest" (
    "batchId" TEXT NOT NULL,
    "testId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BatchTest_pkey" PRIMARY KEY ("batchId","testId")
);

CREATE INDEX "BatchTest_testId_idx" ON "BatchTest"("testId");

ALTER TABLE "BatchTest" ADD CONSTRAINT "BatchTest_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "BatchTest" ADD CONSTRAINT "BatchTest_testId_fkey" FOREIGN KEY ("testId") REFERENCES "Test"("id") ON DELETE CASCADE ON UPDATE CASCADE;
