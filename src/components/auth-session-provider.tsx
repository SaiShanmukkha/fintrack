'use client';

import { SessionProvider } from 'next-auth/react';
import { createContext, useContext, type ReactNode } from 'react';
import type { Session } from 'next-auth';
import { ToastProvider } from './toast-provider';

const AuthAvailabilityContext = createContext({ finance: true, identityAdmin: false });

export function useAuthConfigured(area: 'finance' | 'identity-admin' = 'finance') {
  const availability = useContext(AuthAvailabilityContext);
  return area === 'finance' ? availability.finance : availability.identityAdmin;
}

export function AuthSessionProvider({
  children,
  testSession,
  financeAuthConfigured = false,
  identityAdminAuthConfigured = false,
}: {
  children: ReactNode;
  testSession?: Session;
  financeAuthConfigured?: boolean;
  identityAdminAuthConfigured?: boolean;
}) {
  const authAvailable =
    financeAuthConfigured || identityAdminAuthConfigured || Boolean(testSession);
  return (
    <AuthAvailabilityContext.Provider
      value={{
        finance: financeAuthConfigured || Boolean(testSession),
        identityAdmin: identityAdminAuthConfigured,
      }}
    >
      {testSession ? (
        <SessionProvider session={testSession}>
          <ToastProvider>{children}</ToastProvider>
        </SessionProvider>
      ) : !authAvailable ? (
        <SessionProvider session={null}>
          <ToastProvider>{children}</ToastProvider>
        </SessionProvider>
      ) : (
        <SessionProvider>
          <ToastProvider>{children}</ToastProvider>
        </SessionProvider>
      )}
    </AuthAvailabilityContext.Provider>
  );
}
