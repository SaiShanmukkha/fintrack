import 'server-only';

import { createHash, randomUUID } from 'node:crypto';
import type { Db, ObjectId } from 'mongodb';
import { logger } from '@/lib/logger';
import { applyFinanceMigrations } from './migrations';
import { getDatabase } from './mongodb';
import {
  deleteReceiptObject,
  isReceiptStorageConfigured,
  listReceiptObjects,
} from './receipt-storage';
import {
  permanentlyDeleteRecycledAccount,
  permanentlyDeleteRecycledCategory,
  permanentlyDeleteRecycledMerchant,
  recordRecurringPayment,
} from './repository';

export const scheduledJobNames = [
  'recurring-auto-post',
  'recycle-bin-purge',
  'orphan-receipt-cleanup',
] as const;

export type ScheduledJobName = (typeof scheduledJobNames)[number];

export type ScheduledJobRunResult = {
  jobName: ScheduledJobName;
  ran: boolean;
  status: 'ok' | 'skipped' | 'error';
  summary: string;
  durationMs: number;
};

export type ScheduledJobStatusRecord = {
  jobName: ScheduledJobName;
  intervalMinutes: number;
  lastRunAt: string | null;
  lastStatus: 'ok' | 'error' | null;
  lastDurationMs: number | null;
  lastSummary: string | null;
  lastError: string | null;
  lockedUntil: string | null;
};

type ScheduledJobDocument = {
  jobName: ScheduledJobName;
  lockedUntil: Date | null;
  lockedBy: string | null;
  lastRunAt: Date | null;
  lastStatus: 'ok' | 'error' | null;
  lastDurationMs: number | null;
  lastSummary: string | null;
  lastError: string | null;
  updatedAt: Date;
};

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const JOB_CONFIG: Record<ScheduledJobName, { intervalMs: number; leaseMs: number }> = {
  'recurring-auto-post': { intervalMs: 15 * MINUTE_MS, leaseMs: 5 * MINUTE_MS },
  'recycle-bin-purge': { intervalMs: DAY_MS, leaseMs: 10 * MINUTE_MS },
  'orphan-receipt-cleanup': { intervalMs: DAY_MS, leaseMs: 10 * MINUTE_MS },
};

const SCHEDULER_TICK_MS = 5 * MINUTE_MS;
const INITIAL_BOOT_DELAY_MS = 15_000;
const MAX_CATCHUP_OCCURRENCES_PER_SCHEDULE = 12;
const ORPHAN_GRACE_PERIOD_MS = DAY_MS;
const MAX_ORPHAN_DELETIONS_PER_RUN = 100;

const SCHEDULER_ACTOR = {
  id: 'system:scheduler',
  name: 'FinTrack Scheduler',
};

export function deterministicAutoPostKey(scheduleId: string, dueDateIso: string): string {
  const bytes = createHash('sha256')
    .update(`fintrack:auto-post:${scheduleId}:${dueDateIso}`)
    .digest()
    .subarray(0, 16);
  // Set RFC 4122 UUID version 4 and variant bits so it passes strict UUIDv4 validation.
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function parseRetentionDays(raw?: string): number {
  if (!raw || !raw.trim()) return 90;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed) || parsed < 0) return 90;
  return Math.min(parsed, 3650);
}

export function isSchedulerEnabled(): boolean {
  if (!process.env.MONGODB_URI?.trim()) return false;
  if (process.env.NODE_ENV === 'test') return false;
  const flag = process.env.FINTRACK_SCHEDULER_ENABLED?.trim().toLowerCase();
  return flag !== 'false' && flag !== '0' && flag !== 'off';
}

export function isJobDue(lastRunAt: Date | null, intervalMs: number, now: Date): boolean {
  if (!lastRunAt) return true;
  return now.getTime() - lastRunAt.getTime() >= intervalMs;
}

function utcToday(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

async function getSchedulerDb(): Promise<Db> {
  const db = await getDatabase();
  await applyFinanceMigrations(db);
  return db;
}

async function acquireJobLock(
  db: Db,
  jobName: ScheduledJobName,
  workerId: string,
  leaseMs: number,
  intervalMs: number,
  force: boolean,
  now: Date,
): Promise<boolean> {
  const collection = db.collection<ScheduledJobDocument>('scheduled_jobs');
  try {
    await collection.updateOne(
      { jobName },
      {
        $setOnInsert: {
          jobName,
          lockedUntil: null,
          lockedBy: null,
          lastRunAt: null,
          lastStatus: null,
          lastDurationMs: null,
          lastSummary: null,
          lastError: null,
          updatedAt: now,
        },
      },
      { upsert: true },
    );
  } catch (error) {
    // Ignore duplicate key race when two instances initialize simultaneously.
    if ((error as { code?: number }).code !== 11000) throw error;
  }

  const conditions: Record<string, unknown>[] = [
    { jobName },
    { $or: [{ lockedUntil: null }, { lockedUntil: { $lte: now } }] },
  ];
  if (!force) {
    const dueBefore = new Date(now.getTime() - intervalMs);
    conditions.push({ $or: [{ lastRunAt: null }, { lastRunAt: { $lte: dueBefore } }] });
  }

  const claimed = await collection.findOneAndUpdate(
    { $and: conditions },
    {
      $set: {
        lockedUntil: new Date(now.getTime() + leaseMs),
        lockedBy: workerId,
        updatedAt: now,
      },
    },
    { returnDocument: 'after' },
  );
  return claimed !== null;
}

async function releaseJobLock(
  db: Db,
  jobName: ScheduledJobName,
  workerId: string,
  outcome: {
    status: 'ok' | 'error';
    durationMs: number;
    summary: string;
    error: string | null;
  },
): Promise<void> {
  const now = new Date();
  await db.collection<ScheduledJobDocument>('scheduled_jobs').updateOne(
    { jobName, lockedBy: workerId },
    {
      $set: {
        lockedUntil: null,
        lockedBy: null,
        lastRunAt: now,
        lastStatus: outcome.status,
        lastDurationMs: outcome.durationMs,
        lastSummary: outcome.summary.slice(0, 500),
        lastError: outcome.error ? outcome.error.slice(0, 500) : null,
        updatedAt: now,
      },
    },
  );
}

async function runRecurringAutoPostJob(db: Db): Promise<string> {
  const todayUtc = utcToday();
  const schedulesCollection = db.collection<{
    _id: ObjectId;
    ownerId: string;
    status: 'active' | 'paused';
    autoPost?: boolean;
    nextDueDate: Date;
  }>('recurring_schedules');

  const dueSchedules = await schedulesCollection
    .find(
      {
        status: 'active',
        autoPost: true,
        nextDueDate: { $lte: todayUtc },
      },
      { projection: { _id: 1, ownerId: 1, nextDueDate: 1 } },
    )
    .sort({ nextDueDate: 1 })
    .limit(200)
    .toArray();

  let postedCount = 0;
  let skippedCount = 0;
  const affectedOwners = new Set<string>();

  for (const schedule of dueSchedules) {
    const scheduleId = schedule._id.toHexString();
    let currentDue: Date | null = schedule.nextDueDate;
    let occurrences = 0;

    while (
      currentDue &&
      currentDue <= todayUtc &&
      occurrences < MAX_CATCHUP_OCCURRENCES_PER_SCHEDULE
    ) {
      occurrences += 1;
      try {
        const key = deterministicAutoPostKey(scheduleId, currentDue.toISOString());
        await recordRecurringPayment(
          schedule.ownerId,
          scheduleId,
          currentDue,
          currentDue,
          key,
          SCHEDULER_ACTOR,
        );
        postedCount += 1;
        affectedOwners.add(schedule.ownerId);

        const refreshed = await schedulesCollection.findOne(
          { _id: schedule._id, ownerId: schedule.ownerId, status: 'active', autoPost: true },
          { projection: { nextDueDate: 1 } },
        );
        if (!refreshed || refreshed.nextDueDate.getTime() === currentDue.getTime()) {
          break;
        }
        currentDue = refreshed.nextDueDate;
      } catch (error) {
        skippedCount += 1;
        logger.warn(
          {
            jobName: 'recurring-auto-post',
            scheduleId,
            error: error instanceof Error ? error.message : String(error),
          },
          'Skipped auto-posting due recurring schedule',
        );
        break;
      }
    }
  }

  return `Posted ${postedCount} recurring transaction(s) across ${affectedOwners.size} user(s)${skippedCount ? `, skipped ${skippedCount}` : ''}.`;
}

async function runRecycleBinPurgeJob(db: Db): Promise<string> {
  const retentionDays = parseRetentionDays(process.env.RECYCLE_BIN_RETENTION_DAYS);
  if (retentionDays === 0) {
    return 'Recycle bin auto-purge is disabled (RECYCLE_BIN_RETENTION_DAYS=0).';
  }
  const cutoff = new Date(Date.now() - retentionDays * DAY_MS);

  const [accounts, categories, merchants] = await Promise.all([
    db
      .collection<{ _id: ObjectId; ownerId: string }>('accounts')
      .find({ recycledAt: { $ne: null, $lte: cutoff } }, { projection: { _id: 1, ownerId: 1 } })
      .limit(100)
      .toArray(),
    db
      .collection<{ _id: ObjectId; ownerId: string }>('categories')
      .find({ recycledAt: { $ne: null, $lte: cutoff } }, { projection: { _id: 1, ownerId: 1 } })
      .limit(100)
      .toArray(),
    db
      .collection<{ _id: ObjectId; ownerId: string }>('merchants')
      .find({ recycledAt: { $ne: null, $lte: cutoff } }, { projection: { _id: 1, ownerId: 1 } })
      .limit(100)
      .toArray(),
  ]);

  let purgedAccounts = 0;
  let purgedCategories = 0;
  let purgedMerchants = 0;

  for (const item of accounts) {
    try {
      if (await permanentlyDeleteRecycledAccount(item.ownerId, item._id.toHexString())) {
        purgedAccounts += 1;
      }
    } catch {
      // Keep items that still have non-zero balance or associated transactions.
    }
  }
  for (const item of categories) {
    try {
      if (await permanentlyDeleteRecycledCategory(item.ownerId, item._id.toHexString())) {
        purgedCategories += 1;
      }
    } catch {
      // Keep items that still have associated transactions.
    }
  }
  for (const item of merchants) {
    try {
      if (await permanentlyDeleteRecycledMerchant(item.ownerId, item._id.toHexString())) {
        purgedMerchants += 1;
      }
    } catch {
      // Keep items that still have associated transactions.
    }
  }

  return `Purged ${purgedAccounts} account(s), ${purgedCategories} category(ies), ${purgedMerchants} merchant(s) older than ${retentionDays}d.`;
}

async function runOrphanReceiptCleanupJob(db: Db): Promise<string> {
  if (!isReceiptStorageConfigured()) {
    return 'Receipt storage not configured; skipped orphan cleanup.';
  }

  const objects = await listReceiptObjects('receipts/', 500);
  if (objects.length === 0) {
    return 'No receipt objects found in storage.';
  }

  const cutoffMs = Date.now() - ORPHAN_GRACE_PERIOD_MS;
  const candidates = objects.filter(
    (obj) => obj.lastModified !== null && obj.lastModified.getTime() <= cutoffMs,
  );
  if (candidates.length === 0) {
    return `Checked ${objects.length} stored receipt(s); none older than 24h.`;
  }

  const candidateKeys = candidates.map((obj) => obj.key);
  const referencedDocs = await db
    .collection<{ storageKey: string }>('transaction_receipts')
    .find({ storageKey: { $in: candidateKeys } }, { projection: { storageKey: 1 } })
    .toArray();
  const referencedKeys = new Set(referencedDocs.map((doc) => doc.storageKey));

  const orphans = candidateKeys.filter((key) => !referencedKeys.has(key));
  let deletedCount = 0;
  for (const key of orphans.slice(0, MAX_ORPHAN_DELETIONS_PER_RUN)) {
    try {
      await deleteReceiptObject(key);
      deletedCount += 1;
    } catch (error) {
      logger.warn(
        {
          jobName: 'orphan-receipt-cleanup',
          error: error instanceof Error ? error.message : String(error),
        },
        'Failed to delete orphaned receipt object',
      );
    }
  }

  return `Scanned ${candidates.length} receipt object(s), removed ${deletedCount} orphan(s).`;
}

async function executeJob(db: Db, jobName: ScheduledJobName): Promise<string> {
  switch (jobName) {
    case 'recurring-auto-post':
      return runRecurringAutoPostJob(db);
    case 'recycle-bin-purge':
      return runRecycleBinPurgeJob(db);
    case 'orphan-receipt-cleanup':
      return runOrphanReceiptCleanupJob(db);
  }
}

export async function runScheduledJobs(options?: {
  force?: boolean;
  jobNames?: ScheduledJobName[];
}): Promise<ScheduledJobRunResult[]> {
  const force = options?.force === true;
  const jobsToRun = options?.jobNames?.length ? options.jobNames : [...scheduledJobNames];
  const db = await getSchedulerDb();
  const workerId = `fintrack-${process.pid}-${randomUUID().slice(0, 8)}`;
  const results: ScheduledJobRunResult[] = [];

  for (const jobName of jobsToRun) {
    const config = JOB_CONFIG[jobName];
    const startedAt = Date.now();
    const now = new Date();
    const acquired = await acquireJobLock(
      db,
      jobName,
      workerId,
      config.leaseMs,
      config.intervalMs,
      force,
      now,
    );
    if (!acquired) {
      results.push({
        jobName,
        ran: false,
        status: 'skipped',
        summary: 'Not due yet or currently locked by another worker.',
        durationMs: Date.now() - startedAt,
      });
      continue;
    }

    try {
      const summary = await executeJob(db, jobName);
      const durationMs = Date.now() - startedAt;
      await releaseJobLock(db, jobName, workerId, {
        status: 'ok',
        durationMs,
        summary,
        error: null,
      });
      logger.info({ jobName, durationMs, summary }, 'Scheduled job completed');
      results.push({ jobName, ran: true, status: 'ok', summary, durationMs });
    } catch (error) {
      const durationMs = Date.now() - startedAt;
      const message = error instanceof Error ? error.message : String(error);
      await releaseJobLock(db, jobName, workerId, {
        status: 'error',
        durationMs,
        summary: 'Job failed.',
        error: message,
      });
      logger.error({ jobName, durationMs, error: message }, 'Scheduled job failed');
      results.push({ jobName, ran: true, status: 'error', summary: message, durationMs });
    }
  }

  return results;
}

export async function getScheduledJobsStatus(): Promise<ScheduledJobStatusRecord[]> {
  const db = await getSchedulerDb();
  const docs = await db.collection<ScheduledJobDocument>('scheduled_jobs').find({}).toArray();
  const byName = new Map(docs.map((doc) => [doc.jobName, doc]));
  return scheduledJobNames.map((jobName) => {
    const doc = byName.get(jobName);
    return {
      jobName,
      intervalMinutes: Math.round(JOB_CONFIG[jobName].intervalMs / MINUTE_MS),
      lastRunAt: doc?.lastRunAt ? doc.lastRunAt.toISOString() : null,
      lastStatus: doc?.lastStatus ?? null,
      lastDurationMs: doc?.lastDurationMs ?? null,
      lastSummary: doc?.lastSummary ?? null,
      lastError: doc?.lastError ?? null,
      lockedUntil: doc?.lockedUntil ? doc.lockedUntil.toISOString() : null,
    };
  });
}

const globalScheduler = globalThis as typeof globalThis & {
  __fintrackSchedulerStarted?: boolean;
};

export function startInAppScheduler(): void {
  if (!isSchedulerEnabled()) return;
  if (globalScheduler.__fintrackSchedulerStarted) return;
  globalScheduler.__fintrackSchedulerStarted = true;

  const runTick = () => {
    void runScheduledJobs().catch((error) => {
      logger.error(
        { error: error instanceof Error ? error.message : String(error) },
        'In-app scheduler tick failed',
      );
    });
  };

  const bootTimer = setTimeout(runTick, INITIAL_BOOT_DELAY_MS);
  bootTimer.unref();

  const intervalTimer = setInterval(runTick, SCHEDULER_TICK_MS);
  intervalTimer.unref();

  logger.info(
    { tickMinutes: SCHEDULER_TICK_MS / MINUTE_MS, jobs: scheduledJobNames },
    'In-app background scheduler initialized',
  );
}
