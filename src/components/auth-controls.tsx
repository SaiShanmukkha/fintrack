'use client';

import { signIn, signOut, useSession } from 'next-auth/react';
import { usePathname } from 'next/navigation';
import { useAuthConfigured } from './auth-session-provider';

export function useCanManageFinance(): boolean {
  const { data: session, status } = useSession();
  return status === 'authenticated' && session.user.roles.includes('fintrack-admin');
}

export function AuthControls() {
  const { data: session, status } = useSession();
  const pathname = usePathname();
  const authConfigured = useAuthConfigured();

  if (!authConfigured) {
    return (
      <span className="auth-status" role="status">
        Sign-in is not configured
      </span>
    );
  }

  if (status === 'loading') return <span className="auth-status">Checking sign-in…</span>;

  if (!session?.user) {
    return (
      <button
        className="auth-button"
        type="button"
        onClick={() => void signIn('keycloak', { redirectTo: pathname }, { prompt: 'login' })}
      >
        Sign in
      </button>
    );
  }

  const isAdmin = session.user.roles.includes('fintrack-admin');
  return (
    <div className="auth-controls">
      <span className="auth-status">
        <strong>{session.user.name ?? 'Signed in'}</strong>
        <small>{isAdmin ? 'Admin' : 'View only'}</small>
      </span>
      <button
        className="auth-button"
        type="button"
        onClick={() => void signOut({ redirectTo: '/' })}
      >
        Sign out
      </button>
    </div>
  );
}
