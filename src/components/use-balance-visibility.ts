'use client';

import { useSyncExternalStore } from 'react';

const preferenceKey = 'fintrack-hide-balances';
const changeEvent = 'fintrack-balance-visibility-change';

function showBalances() {
  return localStorage.getItem(preferenceKey) !== 'true';
}

export function useBalanceVisibility(): [boolean, (show: boolean) => void] {
  const visible = useSyncExternalStore(
    (notify) => {
      window.addEventListener(changeEvent, notify);
      window.addEventListener('storage', notify);
      return () => {
        window.removeEventListener(changeEvent, notify);
        window.removeEventListener('storage', notify);
      };
    },
    showBalances,
    () => true,
  );

  function setVisible(show: boolean) {
    localStorage.setItem(preferenceKey, String(!show));
    window.dispatchEvent(new Event(changeEvent));
  }

  return [visible, setVisible];
}
