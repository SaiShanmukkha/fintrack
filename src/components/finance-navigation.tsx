'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSyncExternalStore } from 'react';
import { DashboardIcon } from './dashboard-icon';
import { BrandMark } from './brand-mark';

const navItems = [
  { label: 'Overview', icon: 'grid', href: '/' },
  { label: 'Accounts', icon: 'wallet', href: '/accounts' },
  { label: 'Categories', icon: 'receipt', href: '/categories' },
  { label: 'Merchants', icon: 'bag', href: '/merchants' },
  { label: 'Transactions', icon: 'activity', href: '/transactions' },
  { label: 'Timeline', icon: 'history', href: '/timeline' },
  { label: 'Budgets', icon: 'shield', href: '/budgets' },
  { label: 'Recurring', icon: 'calendar', href: '/recurring' },
  { label: 'Loans', icon: 'credit-card', href: '/loans' },
  { label: 'Reports', icon: 'chart', href: '/reports' },
] as const;

function SidebarItems({ compact = false }: { compact?: boolean }) {
  const pathname = usePathname();

  return (
    <>
      <p className="nav-caption">WORKSPACE</p>
      {navItems.map((item) => (
        <Link
          className={`nav-item ${pathname === item.href ? 'is-active' : ''}`}
          href={item.href}
          aria-label={item.label}
          aria-current={pathname === item.href ? 'page' : undefined}
          title={compact ? item.label : undefined}
          key={item.label}
        >
          <DashboardIcon name={item.icon} />
          <span>{item.label}</span>
        </Link>
      ))}
    </>
  );
}

export function FinanceSidebar() {
  const collapsed = useSyncExternalStore(
    (notify) => {
      window.addEventListener('fintrack-sidebar-change', notify);
      return () => window.removeEventListener('fintrack-sidebar-change', notify);
    },
    () => localStorage.getItem('fintrack-sidebar') === 'collapsed',
    () => false,
  );

  function toggleSidebar() {
    const next = collapsed ? 'expanded' : 'collapsed';
    localStorage.setItem('fintrack-sidebar', next);
    if (next === 'collapsed') {
      document.documentElement.dataset.sidebar = 'collapsed';
    } else {
      delete document.documentElement.dataset.sidebar;
    }
    window.dispatchEvent(new Event('fintrack-sidebar-change'));
  }

  return (
    <aside
      className={`sidebar ${collapsed ? 'sidebar-collapsed' : ''}`}
      aria-label="Main navigation"
    >
      <div className="sidebar-brand-row">
        <Link className="brand" href="/" aria-label="FinTrack home">
          <BrandMark />
          <span className="brand-copy">
            <strong>fintrack</strong>
            <small>PERSONAL FINANCE</small>
          </span>
        </Link>
        <button
          className="sidebar-toggle"
          type="button"
          onClick={toggleSidebar}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-pressed={collapsed}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          <DashboardIcon name="chevron-left" size={16} />
        </button>
      </div>

      <nav className="primary-nav" aria-label="Finance sections">
        <SidebarItems compact={collapsed} />
      </nav>

      <div className="sidebar-bottom">
        <div className="help-card">
          <span className="help-icon">
            <DashboardIcon name="sparkle" size={17} />
          </span>
          <strong>Your finances, in focus</strong>
          <p>A calmer view of your money, all in one place.</p>
        </div>
      </div>
    </aside>
  );
}

export function FinanceMobileNav() {
  const pathname = usePathname();
  return (
    <nav className="mobile-nav" aria-label="Mobile finance navigation">
      {navItems.map((item) => (
        <Link
          className={`mobile-nav-item ${pathname === item.href ? 'is-active' : ''}`}
          href={item.href}
          aria-current={pathname === item.href ? 'page' : undefined}
          key={item.label}
        >
          <DashboardIcon name={item.icon} />
          <span>{item.label}</span>
        </Link>
      ))}
    </nav>
  );
}
