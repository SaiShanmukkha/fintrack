import type { Metadata } from 'next';
import { connection } from 'next/server';
import { IdentityAdmin } from '@/components/identity-admin';
import { isIdentityAdminAuthConfigured, isIdentityDirectoryApiConfigured } from '@/auth-config';
import { auth } from '@/auth';

export const metadata: Metadata = {
  title: 'Identity administration | FinTrack',
  robots: { index: false, follow: false },
};

export default async function AdminPage() {
  const configured = isIdentityAdminAuthConfigured();
  const directoryApiConfigured = isIdentityDirectoryApiConfigured();
  const session = configured ? (await connection(), await auth()) : null;
  return (
    <IdentityAdmin
      configured={configured}
      directoryApiConfigured={directoryApiConfigured && session?.user.identityAdmin === true}
    />
  );
}
