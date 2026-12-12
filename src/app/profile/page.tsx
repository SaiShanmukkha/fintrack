import type { Metadata } from 'next';
import { FinancePage } from '@/features/finance/finance-page';
import { ProfilePage } from '@/features/profile/profile-page';

export const metadata: Metadata = {
  title: 'Profile | FinTrack',
  description: 'Review your FinTrack profile, workspace overview, and sign-in details.',
};

export default function ProfileRoute() {
  return (
    <FinancePage>
      <ProfilePage />
    </FinancePage>
  );
}
