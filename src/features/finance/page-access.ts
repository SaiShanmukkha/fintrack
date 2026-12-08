import 'server-only';

import { connection } from 'next/server';
import { redirect } from 'next/navigation';
import { isFinanceAuthConfigured } from '@/auth-config';
import { isIdentitySessionRevoked } from '@/features/identity/session-revocation';

function hasCiE2ePrincipal() {
  const runId = process.env.GITHUB_RUN_ID;
  const attempt = process.env.GITHUB_RUN_ATTEMPT;
  return Boolean(
    process.env.GITHUB_ACTIONS === 'true' &&
    runId &&
    attempt &&
    process.env.FINTRACK_E2E_RUN_ID === `${runId}:${attempt}`,
  );
}

export async function requireFinancePageAccess() {
  if (hasCiE2ePrincipal()) return;
  if (!isFinanceAuthConfigured()) redirect('/');
  await connection();
  const { auth } = await import('@/auth');
  const session = await auth();
  if (
    !session?.user?.id ||
    !session.user.roles.some((role) => role === 'fintrack-admin' || role === 'fintrack-viewer') ||
    typeof session.user.sessionIssuedAt !== 'number' ||
    (await isIdentitySessionRevoked(session.user.id, session.user.sessionIssuedAt))
  ) {
    redirect('/');
  }
}
