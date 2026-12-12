'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { signIn, signOut, useSession } from 'next-auth/react';
import { usePathname } from 'next/navigation';
import { useAuthConfigured } from './auth-session-provider';
import { DashboardIcon } from './dashboard-icon';

export function useCanManageFinance(): boolean {
  const { data: session, status } = useSession();
  return status === 'authenticated' && session.user.roles.includes('fintrack-admin');
}

function initialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'FT';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function AuthControls() {
  const { data: session, status } = useSession();
  const pathname = usePathname();
  const authConfigured = useAuthConfigured();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | null>(null);
  const openedByHover = useRef(false);

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
      if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    };
  }, []);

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
  const displayName = session.user.name ?? 'Signed in';
  const roleLabel = isAdmin ? 'Finance admin' : 'View only';

  function handleMouseEnter() {
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
    if (!open) {
      openedByHover.current = true;
      setOpen(true);
    }
  }

  function handleMouseLeave() {
    closeTimer.current = window.setTimeout(() => {
      openedByHover.current = false;
      setOpen(false);
    }, 160);
  }

  function handleTriggerClick() {
    if (open && openedByHover.current) {
      openedByHover.current = false;
      return;
    }
    openedByHover.current = false;
    setOpen((current) => !current);
  }

  return (
    <div
      className={`profile-menu ${open ? 'is-open' : ''}`}
      ref={menuRef}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <button
        className="profile-menu-trigger"
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Account menu for ${displayName}`}
        onClick={handleTriggerClick}
      >
        <span className="profile-menu-avatar" aria-hidden="true">
          {initialsFromName(displayName)}
        </span>
        <span className="profile-menu-meta">
          <strong>{displayName}</strong>
          <small>{isAdmin ? 'Admin' : 'View only'}</small>
        </span>
        <DashboardIcon name="chevron-down" size={14} className="profile-menu-chevron" />
      </button>

      {open && (
        <div className="profile-menu-dropdown" role="menu" aria-label="Account options">
          <div className="profile-menu-header">
            <strong>{displayName}</strong>
            <span>{session.user.email ?? 'Keycloak managed account'}</span>
            <small className="profile-menu-role">{roleLabel}</small>
          </div>
          <div className="profile-menu-divider" />
          <Link
            className={`profile-menu-item ${pathname === '/profile' ? 'is-active' : ''}`}
            href="/profile"
            role="menuitem"
            onClick={() => setOpen(false)}
          >
            <DashboardIcon name="user" size={15} />
            <span>Profile</span>
          </Link>
          <Link
            className={`profile-menu-item ${pathname === '/settings' ? 'is-active' : ''}`}
            href="/settings"
            role="menuitem"
            onClick={() => setOpen(false)}
          >
            <DashboardIcon name="settings" size={15} />
            <span>Settings</span>
          </Link>
          <div className="profile-menu-divider" />
          <button
            className="profile-menu-item profile-menu-signout"
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              void signOut({ redirectTo: '/' });
            }}
          >
            <DashboardIcon name="logout" size={15} />
            <span>Sign out</span>
          </button>
        </div>
      )}
    </div>
  );
}
