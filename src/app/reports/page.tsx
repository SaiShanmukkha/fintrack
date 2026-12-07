import Link from 'next/link';
import { ReportManagement } from '@/features/finance/report-management';

export default function ReportsPage() {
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
          <Link href="/loans">Loans</Link>
          <Link className="current" href="/reports" aria-current="page">
            Reports
          </Link>
        </nav>
        <span className="local-workspace-label">
          <i /> Local workspace
        </span>
      </header>
      <main className="management-main">
        <ReportManagement />
      </main>
      <nav className="management-mobile-nav" aria-label="Mobile finance sections">
        <Link href="/">Overview</Link>
        <Link href="/accounts">Accounts</Link>
        <Link href="/categories">Categories</Link>
        <Link href="/transactions">Transactions</Link>
        <Link href="/recurring">Recurring</Link>
        <Link href="/loans">Loans</Link>
        <Link className="current" href="/reports" aria-current="page">
          Reports
        </Link>
      </nav>
    </div>
  );
}
