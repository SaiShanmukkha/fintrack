'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AuthControls } from './auth-controls';
import { FinanceMobileNav, FinanceSidebar } from './finance-navigation';
import { ThemeToggle } from './theme-toggle';
import { DashboardIcon } from './dashboard-icon';

export function FinanceShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="app-shell">
      <FinanceSidebar />
      <div className="main-column">
        <header className="topbar">
          <div className="mobile-brand">
            <span className="brand-mark">
              <DashboardIcon name="activity" size={18} />
            </span>
            <strong>fintrack</strong>
          </div>
          <div className="topbar-spacer" />
          <Link
            className={`topbar-settings ${pathname === '/settings' ? 'is-active' : ''}`}
            href="/settings"
            aria-label="Settings"
            aria-current={pathname === '/settings' ? 'page' : undefined}
          >
            <DashboardIcon name="settings" size={17} />
            <span>Settings</span>
          </Link>
          <ThemeToggle />
          <AuthControls />
        </header>
        <main className="management-main route-content">{children}</main>
      </div>
      <FinanceMobileNav />
    </div>
  );
}
