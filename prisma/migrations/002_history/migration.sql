-- CreateTable
CREATE TABLE "Delivery" (
    "id" TEXT NOT NULL,
    "owner" TEXT NOT NULL,
    "job" TEXT NOT NULL,
    "device" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "accepted" TIMESTAMP(3),
    "opened" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "created" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Delivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Attachment" (
    "id" TEXT NOT NULL,
    "owner" TEXT NOT NULL,
    "task" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "content" BYTEA NOT NULL,
    "created" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Attachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanSnapshot" (
    "id" TEXT NOT NULL,
    "task" TEXT NOT NULL,
    "owner" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "day" DATE,
    "minutes" INTEGER,
    "list" TEXT NOT NULL,
    "done" BOOLEAN NOT NULL,
    "deleted" BOOLEAN NOT NULL,
    "recorded" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlanSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RequestLimit" (
    "id" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "expires" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RequestLimit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Delivery_owner_created_idx" ON "Delivery"("owner", "created");

-- CreateIndex
CREATE UNIQUE INDEX "Delivery_job_device_key" ON "Delivery"("job", "device");

-- CreateIndex
CREATE INDEX "Attachment_owner_task_idx" ON "Attachment"("owner", "task");

-- CreateIndex
CREATE INDEX "PlanSnapshot_owner_day_idx" ON "PlanSnapshot"("owner", "day");

-- CreateIndex
CREATE UNIQUE INDEX "PlanSnapshot_task_version_key" ON "PlanSnapshot"("task", "version");

-- CreateIndex
CREATE INDEX "RequestLimit_expires_idx" ON "RequestLimit"("expires");

