'use client';

import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { DashboardIcon } from '@/components/dashboard-icon';
import { ThemeToggle } from '@/components/theme-toggle';
import { useToast } from '@/components/toast-provider';
import { useBalanceVisibility } from '@/components/use-balance-visibility';

export function SettingsPage() {
  const { data: session } = useSession();
  const toast = useToast();
  const [showBalances, setShowBalances] = useBalanceVisibility();
  const role = session?.user.roles.includes('fintrack-admin') ? 'Finance admin' : 'View only';

  return (
    <div className="management-page settings-page">
      <div className="management-heading">
        <div>
          <p className="eyebrow">MAKE FINTRACK YOURS</p>
          <h1>Settings</h1>
          <p className="heading-subtitle">
            Choose how FinTrack looks and what it shows on this device.
          </p>
        </div>
      </div>

      <section className="settings-section" aria-labelledby="settings-appearance-heading">
        <h2 id="settings-appearance-heading">Appearance</h2>
        <article className="panel settings-card">
          <span className="settings-card-icon appearance-setting-icon">
            <DashboardIcon name="sun" size={18} />
          </span>
          <div className="settings-card-copy">
            <h3>Color theme</h3>
            <p>Switch between light and dark appearance.</p>
          </div>
          <ThemeToggle />
        </article>
      </section>

      <section className="settings-section" aria-labelledby="settings-privacy-heading">
        <h2 id="settings-privacy-heading">Privacy</h2>
        <article className="panel settings-card">
          <span className="settings-card-icon privacy-setting-icon">
            <DashboardIcon name="hide" size={18} />
          </span>
          <div className="settings-card-copy">
            <h3>Hide amounts on the overview</h3>
            <p>Keep balances, income, spending, and payment amounts hidden on your dashboard.</p>
          </div>
          <label className="settings-switch">
            <span className="sr-only">Hide amounts on the overview</span>
            <input
              type="checkbox"
              role="switch"
              checked={!showBalances}
              onChange={(event) => {
                const hide = event.target.checked;
                setShowBalances(!hide);
                toast.info({
                  title: hide ? 'Amounts hidden' : 'Amounts visible',
                  description: hide
                    ? 'Overview balances and totals are now hidden on this browser.'
                    : 'Overview balances and totals are visible again.',
                });
              }}
            />
            <span className="settings-switch-track" aria-hidden="true" />
          </label>
        </article>
        <p className="settings-footnote">
          These preferences are saved in this browser and do not change your financial records.
        </p>
      </section>

      <section className="settings-section" aria-labelledby="settings-account-heading">
        <h2 id="settings-account-heading">Account</h2>
        <article className="panel settings-account-card">
          <span className="settings-card-icon account-setting-icon">
            <DashboardIcon name="shield" size={18} />
          </span>
          <div className="settings-card-copy">
            <h3>{session?.user.name ?? 'Signed-in account'}</h3>
            <p>{session?.user.email ?? 'Your account is managed by your identity provider.'}</p>
          </div>
          <span className="settings-role">{role}</span>
          <p className="settings-account-note">
            Password and sign-in methods are managed by your organization’s identity provider.{' '}
            <Link className="detail-inline-link" href="/profile">
              View your profile
            </Link>
          </p>
        </article>
      </section>
    </div>
  );
}
