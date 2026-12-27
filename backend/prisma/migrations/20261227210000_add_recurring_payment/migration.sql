-- CreateTable
CREATE TABLE "RecurringPayment" (
    "id" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "dayOfMonth" INTEGER NOT NULL DEFAULT 10,
    "selfCovers" BOOLEAN NOT NULL DEFAULT true,
    "startMonth" TEXT NOT NULL,
    "installmentStart" INTEGER NOT NULL DEFAULT 1,
    "installmentTotal" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecurringPayment_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "recurringMonth" TEXT,
ADD COLUMN     "recurringPaymentId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Payment_recurringPaymentId_recurringMonth_key" ON "Payment"("recurringPaymentId", "recurringMonth");

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_recurringPaymentId_fkey" FOREIGN KEY ("recurringPaymentId") REFERENCES "RecurringPayment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringPayment" ADD CONSTRAINT "RecurringPayment_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
