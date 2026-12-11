import type { Metadata } from 'next';
import { CategoryManagement } from '@/features/finance/category-management';
import { FinancePage } from '@/features/finance/finance-page';

export const metadata: Metadata = {
  title: 'Categories | FinTrack',
  robots: { index: false, follow: false },
};
export default function CategoriesPage() {
  return (
    <FinancePage>
      <CategoryManagement />
    </FinancePage>
  );
}
