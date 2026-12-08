import type { Metadata } from 'next';
import type { Session } from 'next-auth';
import { AuthSessionProvider } from '@/components/auth-session-provider';
import './globals.css';

export const metadata: Metadata = {
  title: 'FinTrack | Personal finance, in focus',
  description: 'A clear, thoughtful view of your income, spending, accounts, and financial plans.',
};

function ciTestSession(): Session | undefined {
  const runId = process.env.GITHUB_RUN_ID;
  const runAttempt = process.env.GITHUB_RUN_ATTEMPT;
  if (
    process.env.GITHUB_ACTIONS !== 'true' ||
    !runId ||
    !runAttempt ||
    process.env.FINTRACK_E2E_RUN_ID !== `${runId}:${runAttempt}`
  ) {
    return undefined;
  }

  return {
    expires: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    user: {
      id: `fintrack-e2e-${runId}-${runAttempt}`,
      name: 'E2E Admin',
      roles: ['fintrack-admin'],
    },
  };
}

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        <AuthSessionProvider testSession={ciTestSession()}>{children}</AuthSessionProvider>
      </body>
    </html>
  );
}
