'use client';

import type { ReactNode } from 'react';
import { AuthControls } from './auth-controls';
import { FinanceMobileNav, FinanceSidebar } from './finance-navigation';
import { ThemeToggle } from './theme-toggle';
import { BrandMark } from './brand-mark';

export function FinanceShell({ children }: { children: ReactNode }) {
  return (
    <div className="app-shell">
      <FinanceSidebar />
      <div className="main-column">
        <header className="topbar">
          <div className="mobile-brand">
            <BrandMark />
            <strong>fintrack</strong>
          </div>
          <div className="topbar-spacer" />
          <ThemeToggle />
          <AuthControls />
        </header>
        <main className="management-main route-content">{children}</main>
      </div>
      <FinanceMobileNav />
    </div>
  );
}
