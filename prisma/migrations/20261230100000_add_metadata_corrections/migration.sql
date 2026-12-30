CREATE TABLE "MetadataCorrection" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "trackName" TEXT NOT NULL,
    "artistName" TEXT NOT NULL,
    "releaseName" TEXT,
    "recordingMbid" TEXT,
    "previousMetadataId" TEXT,
    "newMetadataId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revertedAt" TIMESTAMP(3),
    CONSTRAINT "MetadataCorrection_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "MetadataCorrection_userId_createdAt_idx" ON "MetadataCorrection"("userId", "createdAt");
ALTER TABLE "MetadataCorrection" ADD CONSTRAINT "MetadataCorrection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
