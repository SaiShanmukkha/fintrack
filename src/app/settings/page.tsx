import type { Metadata } from 'next';
import { FinancePage } from '@/features/finance/finance-page';
import { SettingsPage } from '@/features/settings/settings-page';

export const metadata: Metadata = {
  title: 'Settings | FinTrack',
  robots: { index: false, follow: false },
};

export default function SettingsRoute() {
  return (
    <FinancePage>
      <SettingsPage />
    </FinancePage>
  );
}
