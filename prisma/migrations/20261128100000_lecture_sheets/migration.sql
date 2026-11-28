-- Class sheets (PDFs) for each class day. Additive: the running site ignores this table.
CREATE TABLE "LectureSheet" (
    "id" TEXT NOT NULL,
    "lectureId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "storagePath" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LectureSheet_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LectureSheet_storagePath_key" ON "LectureSheet"("storagePath");

CREATE INDEX "LectureSheet_lectureId_idx" ON "LectureSheet"("lectureId");

ALTER TABLE "LectureSheet" ADD CONSTRAINT "LectureSheet_lectureId_fkey" FOREIGN KEY ("lectureId") REFERENCES "Lecture"("id") ON DELETE CASCADE ON UPDATE CASCADE;
