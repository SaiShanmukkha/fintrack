'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSyncExternalStore } from 'react';
import { DashboardIcon } from './dashboard-icon';

const navItems = [
  { label: 'Overview', icon: 'grid', href: '/' },
  { label: 'Accounts', icon: 'wallet', href: '/accounts' },
  { label: 'Categories', icon: 'receipt', href: '/categories' },
  { label: 'Transactions', icon: 'activity', href: '/transactions' },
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
    localStorage.setItem('fintrack-sidebar', collapsed ? 'expanded' : 'collapsed');
    window.dispatchEvent(new Event('fintrack-sidebar-change'));
  }

  return (
    <aside
      className={`sidebar ${collapsed ? 'sidebar-collapsed' : ''}`}
      aria-label="Main navigation"
    >
      <div className="sidebar-brand-row">
        <Link className="brand" href="/" aria-label="FinTrack home">
          <span className="brand-mark">
            <DashboardIcon name="activity" size={20} />
          </span>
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
          <DashboardIcon name={collapsed ? 'chevron-right' : 'chevron-left'} size={17} />
        </button>
      </div>

      <div className="workspace-switcher" title={collapsed ? 'Personal workspace' : undefined}>
        <span className="workspace-avatar">P</span>
        <span className="workspace-copy">
          <strong>Personal workspace</strong>
          <small>Private to your account</small>
        </span>
        <DashboardIcon name="chevron-down" size={16} />
      </div>

      <nav className="primary-nav" aria-label="Finance sections">
        <SidebarItems compact={collapsed} />
        <p className="nav-caption nav-caption-spaced">PREFERENCES</p>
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
