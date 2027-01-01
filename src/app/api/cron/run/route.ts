import { timingSafeEqual } from 'node:crypto';
import { connection } from 'next/server';
import { requireFinanceAdmin } from '@/features/finance/authorization';
import {
  assertSameOrigin,
  errorResponse,
  jsonResponse,
  readObjectJson,
} from '@/features/finance/http';
import {
  getScheduledJobsStatus,
  isSchedulerEnabled,
  runScheduledJobs,
  scheduledJobNames,
  type ScheduledJobName,
} from '@/features/finance/scheduler';
import { InputValidationError } from '@/features/finance/validation';

function hasValidCronSecret(request: Request): boolean {
  const configured = process.env.CRON_SECRET?.trim();
  if (!configured) return false;
  const authHeader = request.headers.get('authorization')?.trim();
  if (!authHeader?.startsWith('Bearer ')) return false;
  const provided = authHeader.slice('Bearer '.length).trim();
  const expectedBuf = Buffer.from(configured, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (expectedBuf.length !== providedBuf.length) return false;
  return timingSafeEqual(expectedBuf, providedBuf);
}

export async function GET(request: Request) {
  await connection();
  try {
    if (!hasValidCronSecret(request)) {
      await requireFinanceAdmin();
    }
    const jobs = await getScheduledJobsStatus();
    return jsonResponse({
      schedulerEnabled: isSchedulerEnabled(),
      jobs,
    });
  } catch (error) {
    return errorResponse(error, 'cron.status');
  }
}

export async function POST(request: Request) {
  try {
    const usedCronSecret = hasValidCronSecret(request);
    if (!usedCronSecret) {
      assertSameOrigin(request);
      await requireFinanceAdmin();
    }

    let force = false;
    let jobNames: ScheduledJobName[] | undefined;

    const contentLength = request.headers.get('content-length');
    if (contentLength && contentLength !== '0') {
      const body = (await readObjectJson(request)) as Record<string, unknown>;
      if (body.force !== undefined) {
        if (typeof body.force !== 'boolean') {
          throw new InputValidationError('force must be a boolean.');
        }
        force = body.force;
      }
      if (body.jobs !== undefined) {
        if (!Array.isArray(body.jobs)) {
          throw new InputValidationError('jobs must be an array of valid job names.');
        }
        const validated: ScheduledJobName[] = [];
        for (const item of body.jobs) {
          if (typeof item !== 'string' || !scheduledJobNames.includes(item as ScheduledJobName)) {
            throw new InputValidationError('Unknown scheduled job name.');
          }
          validated.push(item as ScheduledJobName);
        }
        jobNames = validated;
      }
    }

    const results = await runScheduledJobs({ force, jobNames });
    return jsonResponse({ results });
  } catch (error) {
    return errorResponse(error, 'cron.run');
  }
}
