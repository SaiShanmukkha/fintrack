'use client';

import Link from 'next/link';
import { signIn } from 'next-auth/react';
import { DashboardIcon } from './dashboard-icon';
import { ThemeToggle } from './theme-toggle';
import { useAuthConfigured } from './auth-session-provider';

const highlights = [
  ['wallet', 'Know where you stand', 'See accounts, income, and spending in one calm overview.'],
  ['calendar', 'Plan ahead', 'Keep recurring bills and loan payments visible before they are due.'],
  ['shield', 'Private by design', 'Your finance data is protected behind role-aware sign-in.'],
] as const;

export function PublicHome() {
  const financeConfigured = useAuthConfigured('finance');
  const identityAdminConfigured = useAuthConfigured('identity-admin');
  return (
    <main className="public-home">
      <header className="public-header">
        <Link className="public-brand" href="/" aria-label="FinTrack home">
          <span className="brand-mark">
            <DashboardIcon name="activity" size={19} />
          </span>
          <span>fintrack</span>
        </Link>
        <div className="public-header-actions">
          <ThemeToggle />
          {financeConfigured ? (
            <button
              className="primary-button"
              type="button"
              onClick={() => void signIn('keycloak', { redirectTo: '/' }, { prompt: 'login' })}
            >
              Sign in <DashboardIcon name="arrow-up" size={16} />
            </button>
          ) : null}
          {identityAdminConfigured && (
            <Link className="public-admin-link" href="/admin">
              Admin
            </Link>
          )}
        </div>
      </header>
      <section className="public-hero">
        <span className="public-kicker">
          <DashboardIcon name="sparkle" size={15} /> A clearer picture of your money
        </span>
        <h1>
          Make your money
          <br />
          <span>make more sense.</span>
        </h1>
        <p>
          Track the everyday details and the bigger plans in one thoughtful personal finance
          workspace.
        </p>
        {financeConfigured && (
          <button
            className="public-cta"
            type="button"
            onClick={() => void signIn('keycloak', { redirectTo: '/' }, { prompt: 'login' })}
          >
            Continue to FinTrack <DashboardIcon name="arrow-up" size={17} />
          </button>
        )}
        <div className="public-preview" aria-label="FinTrack finance workspace preview">
          <div className="preview-sidebar">
            <i />
            <i />
            <i />
            <i />
            <i />
          </div>
          <div className="preview-content">
            <div className="preview-title">
              <span />
              <span />
            </div>
            <div className="preview-metrics">
              <i />
              <i />
              <i />
            </div>
            <div className="preview-chart">
              <span />
              <span />
              <span />
              <span />
              <span />
              <span />
              <span />
            </div>
          </div>
        </div>
      </section>
      <section className="public-highlights" aria-label="FinTrack features">
        {highlights.map(([icon, title, description]) => (
          <article className="public-feature" key={title}>
            <span className="public-feature-icon">
              <DashboardIcon name={icon} size={20} />
            </span>
            <h2>{title}</h2>
            <p>{description}</p>
          </article>
        ))}
      </section>
      <footer className="public-footer">
        <span>FinTrack</span>
        <span>Your financial life, in focus.</span>
      </footer>
    </main>
  );
}
