import type { Metadata } from 'next';
import { FinanceShell } from '@/components/finance-shell';
import { CategoryManagement } from '@/features/finance/category-management';
import { requireFinancePageAccess } from '@/features/finance/page-access';

export const metadata: Metadata = {
  title: 'Categories | FinTrack',
  robots: { index: false, follow: false },
};
export default async function CategoriesPage() {
  await requireFinancePageAccess();
  return (
    <FinanceShell>
      <CategoryManagement />
    </FinanceShell>
  );
}
