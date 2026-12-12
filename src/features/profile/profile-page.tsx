'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { signOut, useSession } from 'next-auth/react';
import { DashboardIcon } from '@/components/dashboard-icon';
import { useBalanceVisibility } from '@/components/use-balance-visibility';
import type { ProfileSummary } from '@/features/finance/types';

function initialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'FT';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function ProfilePage() {
  const { data: session } = useSession();
  const [showBalances] = useBalanceVisibility();
  const [summary, setSummary] = useState<ProfileSummary | null>(null);
  const [receiptStorageConfigured, setReceiptStorageConfigured] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  const isAdmin = session?.user.roles.includes('fintrack-admin') ?? false;
  const displayName = session?.user.name ?? 'Signed-in user';
  const email = session?.user.email ?? 'Managed by your Keycloak identity provider';

  useEffect(() => {
    const controller = new AbortController();
    async function loadSummary() {
      try {
        const response = await fetch('/api/profile', {
          cache: 'no-store',
          signal: controller.signal,
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? 'Could not load profile overview.');
        setSummary(body.summary as ProfileSummary);
        setReceiptStorageConfigured(Boolean(body.receiptStorageConfigured));
      } catch (loadError) {
        if (!controller.signal.aborted) {
          setError(
            loadError instanceof Error ? loadError.message : 'Could not load profile overview.',
          );
        }
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }
    void loadSummary();
    return () => controller.abort();
  }, []);

  return (
    <div className="management-page profile-page">
      <div className="management-heading">
        <div>
          <p className="eyebrow">YOUR ACCOUNT</p>
          <h1>Profile</h1>
          <p className="heading-subtitle">
            Identity details, access level, and a live snapshot of your private workspace.
          </p>
        </div>
        <button
          className="auth-button profile-signout-button"
          type="button"
          onClick={() => void signOut({ redirectTo: '/' })}
        >
          <DashboardIcon name="logout" size={15} />
          <span>Sign out</span>
        </button>
      </div>

      <section className="panel profile-hero-card" aria-label="User profile details">
        <div className="profile-hero-avatar" aria-hidden="true">
          {initialsFromName(displayName)}
        </div>
        <div className="profile-hero-copy">
          <div className="profile-hero-title">
            <h2>{displayName}</h2>
            <span className={`profile-role-pill ${isAdmin ? 'is-admin' : ''}`}>
              <DashboardIcon name="shield" size={13} />
              {isAdmin ? 'Finance admin' : 'View only'}
            </span>
          </div>
          <p>{email}</p>
          <div className="profile-hero-meta">
            <span>
              <DashboardIcon name="check" size={13} /> Owner-scoped workspace
            </span>
            <span>
              <DashboardIcon name="hide" size={13} /> Overview amounts:{' '}
              {showBalances ? 'Visible' : 'Hidden'}
            </span>
            <span>
              <DashboardIcon name="paperclip" size={13} /> Receipt storage:{' '}
              {receiptStorageConfigured ? 'S3 connected' : 'Not configured'}
            </span>
          </div>
        </div>
      </section>

      {error && (
        <p className="form-alert error-alert" role="alert">
          {error}
        </p>
      )}

      <section className="profile-section" aria-labelledby="profile-workspace-heading">
        <div className="section-title-row">
          <div>
            <h2 id="profile-workspace-heading">Workspace snapshot</h2>
            <p>Counts across your accounts, ledger entries, schedules, loans, and receipts.</p>
          </div>
        </div>
        {isLoading ? (
          <div className="empty-state panel" role="status">
            <span className="loading-orbit" />
            <strong>Loading your workspace summary</strong>
          </div>
        ) : summary ? (
          <div className="profile-stats-grid">
            <Link className="panel profile-stat-card" href="/accounts">
              <span className="profile-stat-icon green">
                <DashboardIcon name="wallet" size={18} />
              </span>
              <small>Active accounts</small>
              <strong>{summary.activeAccounts}</strong>
              <span className="profile-stat-foot">
                {summary.archivedAccounts} archived · {summary.recycledAccounts} in recycle bin
              </span>
            </Link>
            <Link className="panel profile-stat-card" href="/transactions">
              <span className="profile-stat-icon blue">
                <DashboardIcon name="activity" size={18} />
              </span>
              <small>Transactions</small>
              <strong>{summary.totalTransactions}</strong>
              <span className="profile-stat-foot">{summary.receiptCount} receipts attached</span>
            </Link>
            <Link className="panel profile-stat-card" href="/categories">
              <span className="profile-stat-icon purple">
                <DashboardIcon name="receipt" size={18} />
              </span>
              <small>Active categories</small>
              <strong>{summary.activeCategories}</strong>
              <span className="profile-stat-foot">Income and expense tags</span>
            </Link>
            <Link className="panel profile-stat-card" href="/recurring">
              <span className="profile-stat-icon orange">
                <DashboardIcon name="calendar" size={18} />
              </span>
              <small>Recurring &amp; loans</small>
              <strong>{summary.activeRecurringSchedules + summary.activeLoans}</strong>
              <span className="profile-stat-foot">
                {summary.activeRecurringSchedules} active schedules · {summary.activeLoans} active
                loans
              </span>
            </Link>
          </div>
        ) : null}
      </section>

      <section className="profile-section" aria-labelledby="profile-security-heading">
        <div className="section-title-row">
          <div>
            <h2 id="profile-security-heading">Access &amp; preferences</h2>
            <p>Manage appearance, privacy, and how FinTrack protects your records.</p>
          </div>
        </div>
        <div className="profile-cards-grid">
          <article className="panel profile-info-card">
            <h3>Permissions</h3>
            <p>
              {isAdmin
                ? 'You have full finance admin access to create and update accounts, categories, transactions, receipts, recurring schedules, and loans in your personal workspace.'
                : 'Your role is currently View only. You can inspect balances, transactions, receipts, and reports, while changes are restricted to finance admins.'}
            </p>
          </article>
          <article className="panel profile-info-card">
            <h3>Workspace settings</h3>
            <p>
              Customize your color theme and overview balance visibility preferences for this
              browser.
            </p>
            <Link className="text-link" href="/settings">
              Open settings <span aria-hidden="true">›</span>
            </Link>
          </article>
        </div>
      </section>
    </div>
  );
}
