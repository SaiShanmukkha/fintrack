import Link from 'next/link';
import { LoanManagement } from '@/features/finance/loan-management';

export default function LoansPage() {
  return (
    <div className="management-route">
      <header className="management-route-header">
        <Link className="management-brand" href="/">
          <span className="brand-mark">F</span>
          <strong>fintrack</strong>
        </Link>
        <nav aria-label="Finance sections">
          <Link href="/">Overview</Link>
          <Link href="/accounts">Accounts</Link>
          <Link href="/categories">Categories</Link>
          <Link href="/transactions">Transactions</Link>
          <Link href="/recurring">Recurring</Link>
          <Link className="current" href="/loans" aria-current="page">
            Loans
          </Link>
          <Link href="/reports">Reports</Link>
        </nav>
        <span className="local-workspace-label">
          <i /> Local workspace
        </span>
      </header>
      <main className="management-main">
        <LoanManagement />
      </main>
      <nav className="management-mobile-nav" aria-label="Mobile finance sections">
        <Link href="/">Overview</Link>
        <Link href="/accounts">Accounts</Link>
        <Link href="/transactions">Transactions</Link>
        <Link href="/recurring">Recurring</Link>
        <Link className="current" href="/loans" aria-current="page">
          Loans
        </Link>
        <Link href="/reports">Reports</Link>
      </nav>
    </div>
  );
}
