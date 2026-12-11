'use client';

import { useSyncExternalStore } from 'react';
import { DashboardIcon } from './dashboard-icon';

type Theme = 'light' | 'dark';

function currentTheme(): Theme {
  if (typeof document === 'undefined') return 'light';
  const stored = localStorage.getItem('fintrack-theme');
  if (stored === 'light' || stored === 'dark') return stored;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function ThemeToggle() {
  const theme = useSyncExternalStore(
    (notify) => {
      window.addEventListener('fintrack-theme-change', notify);
      window.addEventListener('storage', notify);
      return () => {
        window.removeEventListener('fintrack-theme-change', notify);
        window.removeEventListener('storage', notify);
      };
    },
    currentTheme,
    () => 'light',
  );

  function toggleTheme() {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    const root = document.documentElement;
    root.dataset.themeTransition = 'true';
    root.dataset.theme = nextTheme;
    root.style.colorScheme = nextTheme;
    localStorage.setItem('fintrack-theme', nextTheme);
    window.dispatchEvent(new Event('fintrack-theme-change'));
    window.setTimeout(() => {
      delete root.dataset.themeTransition;
    }, 220);
  }

  return (
    <button
      className="icon-button theme-toggle"
      type="button"
      onClick={toggleTheme}
      aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
      aria-pressed={theme === 'dark'}
      title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
    >
      <DashboardIcon name={theme === 'dark' ? 'sun' : 'moon'} size={18} />
    </button>
  );
}
