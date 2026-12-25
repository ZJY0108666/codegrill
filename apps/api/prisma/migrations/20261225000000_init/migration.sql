-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "TargetRole" AS ENUM ('frontend', 'backend', 'fullstack');

-- CreateEnum
CREATE TYPE "SessionStatus" AS ENUM ('PENDING_PARSE', 'PARSING', 'INTERVIEWING', 'GENERATING_REPORT', 'COMPLETED', 'FAILED');

-- CreateTable
CREATE TABLE "RepoSnapshot" (
    "id" TEXT NOT NULL,
    "owner" TEXT NOT NULL,
    "repo" TEXT NOT NULL,
    "commitSha" TEXT NOT NULL,
    "languageSummary" JSONB NOT NULL,
    "repoMap" TEXT NOT NULL,
    "indexedFiles" JSONB NOT NULL,
    "importHubsJson" JSONB,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RepoSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InterviewSession" (
    "id" TEXT NOT NULL,
    "repoSnapshotId" TEXT,
    "clientIdHash" TEXT,
    "owner" TEXT NOT NULL,
    "repo" TEXT NOT NULL,
    "commitSha" TEXT NOT NULL,
    "targetRole" "TargetRole" NOT NULL,
    "strictness" TEXT NOT NULL DEFAULT 'standard',
    "focusNote" TEXT NOT NULL DEFAULT '',
    "jdText" TEXT NOT NULL,
    "status" "SessionStatus" NOT NULL DEFAULT 'INTERVIEWING',
    "currentTurn" INTEGER NOT NULL DEFAULT 1,
    "maxTurns" INTEGER NOT NULL DEFAULT 6,
    "overallScore" INTEGER,
    "llmMode" TEXT NOT NULL DEFAULT 'mock',
    "stateJson" JSONB NOT NULL,
    "clientFingerprintHash" TEXT,
    "tokenUsed" INTEGER NOT NULL DEFAULT 0,
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InterviewSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InterviewTurn" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "turnIndex" INTEGER NOT NULL,
    "evidenceJson" JSONB NOT NULL,
    "questionText" TEXT NOT NULL,
    "intentText" TEXT NOT NULL,
    "userAnswer" TEXT,
    "depthScore" INTEGER,
    "gapSummary" TEXT,
    "nextAction" TEXT,
    "referenceAnswerHint" TEXT,
    "turnEvaluationJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answeredAt" TIMESTAMP(3),

    CONSTRAINT "InterviewTurn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiagnosticReport" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "overallScore" INTEGER NOT NULL,
    "summary" TEXT NOT NULL,
    "strengthsJson" JSONB NOT NULL,
    "blindSpotsJson" JSONB NOT NULL,
    "starRewritesJson" JSONB NOT NULL,
    "markdownCache" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DiagnosticReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RepoSnapshot_expiresAt_idx" ON "RepoSnapshot"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "RepoSnapshot_owner_repo_commitSha_key" ON "RepoSnapshot"("owner", "repo", "commitSha");

-- CreateIndex
CREATE INDEX "InterviewSession_clientIdHash_createdAt_idx" ON "InterviewSession"("clientIdHash", "createdAt");

-- CreateIndex
CREATE INDEX "InterviewSession_owner_repo_createdAt_idx" ON "InterviewSession"("owner", "repo", "createdAt");

-- CreateIndex
CREATE INDEX "InterviewSession_status_createdAt_idx" ON "InterviewSession"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "InterviewTurn_sessionId_turnIndex_key" ON "InterviewTurn"("sessionId", "turnIndex");

-- CreateIndex
CREATE UNIQUE INDEX "DiagnosticReport_sessionId_key" ON "DiagnosticReport"("sessionId");

-- AddForeignKey
ALTER TABLE "InterviewSession" ADD CONSTRAINT "InterviewSession_repoSnapshotId_fkey" FOREIGN KEY ("repoSnapshotId") REFERENCES "RepoSnapshot"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterviewTurn" ADD CONSTRAINT "InterviewTurn_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "InterviewSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiagnosticReport" ADD CONSTRAINT "DiagnosticReport_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "InterviewSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

