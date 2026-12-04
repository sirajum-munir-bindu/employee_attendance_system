-- DropIndex
DROP INDEX "EmployeeRoster_employeeId_rosterDate_key";

-- AlterTable
ALTER TABLE "EmployeeRoster" ADD COLUMN     "endTime" TEXT NOT NULL DEFAULT '18:00',
ADD COLUMN     "startTime" TEXT NOT NULL DEFAULT '09:00';

-- CreateIndex
CREATE INDEX "EmployeeRoster_employeeId_rosterDate_idx" ON "EmployeeRoster"("employeeId", "rosterDate");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeRoster_employeeId_rosterDate_startTime_endTime_key" ON "EmployeeRoster"("employeeId", "rosterDate", "startTime", "endTime");

