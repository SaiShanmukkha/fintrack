'use client';

import { SessionProvider } from 'next-auth/react';
import type { ReactNode } from 'react';
import type { Session } from 'next-auth';

export function AuthSessionProvider({
  children,
  testSession,
}: {
  children: ReactNode;
  testSession?: Session;
}) {
  if (testSession) return <SessionProvider session={testSession}>{children}</SessionProvider>;
  return <SessionProvider>{children}</SessionProvider>;
}
