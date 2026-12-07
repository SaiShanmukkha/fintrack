import Link from 'next/link';
import { AccountManagement } from '@/features/finance/account-management';

export default function AccountsPage() {
  return (
    <div className="management-route">
      <header className="management-route-header">
        <Link className="management-brand" href="/">
          <span className="brand-mark">F</span>
          <strong>fintrack</strong>
        </Link>
        <nav aria-label="Finance sections">
          <Link href="/">Overview</Link>
          <Link className="current" href="/accounts" aria-current="page">
            Accounts
          </Link>
          <Link href="/categories">Categories</Link>
          <Link href="/transactions">Transactions</Link>
          <Link href="/recurring">Recurring</Link>
          <Link href="/loans">Loans</Link>
          <Link href="/reports">Reports</Link>
        </nav>
        <span className="local-workspace-label">
          <i /> Local workspace
        </span>
      </header>
      <main className="management-main">
        <AccountManagement />
      </main>
      <nav className="management-mobile-nav" aria-label="Mobile finance sections">
        <Link href="/">Overview</Link>
        <Link className="current" href="/accounts" aria-current="page">
          Accounts
        </Link>
        <Link href="/categories">Categories</Link>
        <Link href="/transactions">Transactions</Link>
        <Link href="/recurring">Recurring</Link>
        <Link href="/loans">Loans</Link>
        <Link href="/reports">Reports</Link>
      </nav>
    </div>
  );
}
