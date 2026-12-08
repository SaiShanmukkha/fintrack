import type { Metadata } from 'next';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { IdentityAdmin } from '@/components/identity-admin';
import { isIdentityAdminAuthConfigured, isIdentityDirectoryApiConfigured } from '@/auth-config';
import { auth } from '@/auth';

export const metadata: Metadata = {
  title: 'Identity administration | FinTrack',
  robots: { index: false, follow: false },
};

function AdminLoading() {
  return (
    <main
      className="identity-admin-page"
      aria-busy="true"
      aria-label="Loading identity administration"
    >
      <header className="identity-admin-header">
        <div className="skeleton admin-loading-brand" />
        <div className="skeleton admin-loading-theme" />
      </header>
      <section className="identity-admin-card identity-admin-card-wide">
        <div className="skeleton admin-loading-title" />
        <div className="skeleton admin-loading-description" />
        <div className="skeleton identity-users-skeleton" />
        <span className="sr-only">Loading identity administration…</span>
      </section>
    </main>
  );
}

async function AdminContent({
  configured,
  directoryApiConfigured,
}: {
  configured: boolean;
  directoryApiConfigured: boolean;
}) {
  const session = configured ? (await connection(), await auth()) : null;
  return (
    <IdentityAdmin
      configured={configured}
      directoryApiConfigured={directoryApiConfigured && session?.user.identityAdmin === true}
    />
  );
}

export default function AdminPage() {
  const configured = isIdentityAdminAuthConfigured();
  const directoryApiConfigured = isIdentityDirectoryApiConfigured();

  return (
    <Suspense fallback={<AdminLoading />}>
      <AdminContent configured={configured} directoryApiConfigured={directoryApiConfigured} />
    </Suspense>
  );
}
