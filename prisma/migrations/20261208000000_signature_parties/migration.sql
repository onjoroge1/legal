-- AlterTable
ALTER TABLE "DocumentSignature" ADD COLUMN     "consentText" TEXT,
ADD COLUMN     "contentHash" TEXT,
ADD COLUMN     "ipAddress" TEXT,
ADD COLUMN     "partyId" TEXT,
ADD COLUMN     "signerEmail" TEXT,
ADD COLUMN     "signerName" TEXT,
ADD COLUMN     "userAgent" TEXT,
ALTER COLUMN "userId" DROP NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "DocumentSignature_documentId_partyId_key" ON "DocumentSignature"("documentId", "partyId");

-- AddForeignKey
ALTER TABLE "DocumentSignature" ADD CONSTRAINT "DocumentSignature_partyId_fkey" FOREIGN KEY ("partyId") REFERENCES "DocumentParty"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

