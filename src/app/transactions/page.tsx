import Link from 'next/link';
import { TransactionManagement } from '@/features/finance/transaction-management';

export default function TransactionsPage() {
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
          <Link className="current" href="/transactions" aria-current="page">
            Transactions
          </Link>
          <Link href="/recurring">Recurring</Link>
          <Link href="/loans">Loans</Link>
          <Link href="/reports">Reports</Link>
        </nav>
        <span className="local-workspace-label">
          <i /> Local workspace
        </span>
      </header>
      <main className="management-main">
        <TransactionManagement />
      </main>
      <nav className="management-mobile-nav" aria-label="Mobile finance sections">
        <Link href="/">Overview</Link>
        <Link href="/accounts">Accounts</Link>
        <Link href="/categories">Categories</Link>
        <Link className="current" href="/transactions" aria-current="page">
          Transactions
        </Link>
        <Link href="/recurring">Recurring</Link>
        <Link href="/loans">Loans</Link>
        <Link href="/reports">Reports</Link>
      </nav>
    </div>
  );
}
