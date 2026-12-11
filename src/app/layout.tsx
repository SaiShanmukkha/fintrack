import type { Metadata } from 'next';
import type { Session } from 'next-auth';
import { connection } from 'next/server';
import { Suspense, type ReactNode } from 'react';
import Script from 'next/script';
import { AuthSessionProvider } from '@/components/auth-session-provider';
import { isFinanceAuthConfigured, isIdentityAdminAuthConfigured } from '@/auth-config';
import './globals.css';

export const metadata: Metadata = {
  title: 'FinTrack | Personal finance, in focus',
  description: 'A clear, thoughtful view of your income, spending, accounts, and financial plans.',
};

function hasCiTestSession(): boolean {
  const runId = process.env.GITHUB_RUN_ID;
  const runAttempt = process.env.GITHUB_RUN_ATTEMPT;
  return Boolean(
    process.env.GITHUB_ACTIONS === 'true' &&
    runId &&
    runAttempt &&
    process.env.FINTRACK_E2E_RUN_ID === `${runId}:${runAttempt}`,
  );
}

function ciTestSession(): Session {
  const runId = process.env.GITHUB_RUN_ID as string;
  const runAttempt = process.env.GITHUB_RUN_ATTEMPT as string;
  return {
    expires: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    user: {
      id: `fintrack-e2e-${runId}-${runAttempt}`,
      name: 'E2E Admin',
      roles: ['fintrack-admin'],
      identityAdmin: false,
    },
  };
}

async function RequestSession({ children }: { children: ReactNode }) {
  const testSessionEnabled = hasCiTestSession();
  if (testSessionEnabled) await connection();

  return (
    <AuthSessionProvider
      testSession={testSessionEnabled ? ciTestSession() : undefined}
      financeAuthConfigured={isFinanceAuthConfigured()}
      identityAdminAuthConfigured={isIdentityAdminAuthConfigured()}
    >
      {children}
    </AuthSessionProvider>
  );
}

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className="h-full antialiased" suppressHydrationWarning>
      <body className="min-h-full flex flex-col">
        <Script id="fintrack-theme-init" strategy="beforeInteractive">
          {`try{var t=localStorage.getItem('fintrack-theme');if(t==='dark'||t==='light'){document.documentElement.dataset.theme=t}else if(window.matchMedia('(prefers-color-scheme: dark)').matches){document.documentElement.dataset.theme='dark'}}catch{}`}
        </Script>
        <Suspense fallback={null}>
          <RequestSession>{children}</RequestSession>
        </Suspense>
      </body>
    </html>
  );
}
