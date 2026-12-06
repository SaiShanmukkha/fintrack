'use client';

import { useState } from 'react';
import Link from 'next/link';
import { formatMoney } from '@/lib/format-money';
import { DashboardIcon } from './dashboard-icon';

const navItems = [
  { label: 'Overview', icon: 'grid', active: true },
  { label: 'Transactions', icon: 'activity' },
  { label: 'Accounts', icon: 'wallet' },
  { label: 'Recurring', icon: 'calendar' },
  { label: 'Loans', icon: 'credit-card' },
  { label: 'Reports', icon: 'chart' },
] as const;

const transactions = [
  {
    merchant: 'Whole Foods Market',
    category: 'Groceries',
    date: 'Today, 10:42 AM',
    amount: -8645,
    icon: 'basket',
    tone: 'mint',
    account: 'Everyday checking',
  },
  {
    merchant: 'Monthly salary',
    category: 'Salary',
    date: 'Today, 8:00 AM',
    amount: 425000,
    icon: 'briefcase',
    tone: 'lavender',
    account: 'Everyday checking',
  },
  {
    merchant: 'Blue Bottle Coffee',
    category: 'Coffee & dining',
    date: 'Yesterday',
    amount: -1275,
    icon: 'coffee',
    tone: 'peach',
    account: 'Travel rewards',
  },
  {
    merchant: 'Electricity bill',
    category: 'Utilities',
    date: 'Earlier this month',
    amount: -9280,
    icon: 'bolt',
    tone: 'yellow',
    account: 'Everyday checking',
  },
] as const;

const spending = [
  { label: 'Home & bills', amount: 108420, percent: 72, tone: 'forest' },
  { label: 'Food & dining', amount: 62430, percent: 52, tone: 'lime' },
  { label: 'Transportation', amount: 28750, percent: 35, tone: 'lavender' },
  { label: 'Shopping', amount: 18700, percent: 23, tone: 'peach' },
] as const;

const upcoming = [
  {
    title: 'Home rent',
    account: 'Everyday checking',
    date: 'In 6 days',
    amount: 185000,
    icon: 'home',
    tone: 'mint',
  },
  {
    title: 'Internet',
    account: 'Everyday checking',
    date: 'In 8 days',
    amount: 6599,
    icon: 'wifi',
    tone: 'lavender',
  },
  {
    title: 'Health insurance',
    account: 'Everyday checking',
    date: 'In 10 days',
    amount: 14200,
    icon: 'heart',
    tone: 'peach',
  },
] as const;

const weeklyFlow = [
  { day: 'Mon', income: 20, spending: 35 },
  { day: 'Tue', income: 32, spending: 28 },
  { day: 'Wed', income: 24, spending: 48 },
  { day: 'Thu', income: 56, spending: 34 },
  { day: 'Fri', income: 39, spending: 62 },
  { day: 'Sat', income: 70, spending: 45 },
  { day: 'Sun', income: 48, spending: 31 },
] as const;

function money(minorUnits: number) {
  return formatMoney(minorUnits, 'USD');
}

function NavIcon({ item }: { item: (typeof navItems)[number] }) {
  if (item.icon === 'credit-card') return <DashboardIcon name="credit-card" />;
  return <DashboardIcon name={item.icon} />;
}

export function Dashboard() {
  const [showBalances, setShowBalances] = useState(true);
  const [notice, setNotice] = useState('');
  const displayMoney = (value: number) => (showBalances ? money(value) : 'Hidden');

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="Main navigation">
        <Link className="brand" href="/" aria-label="FinTrack home">
          <span className="brand-mark">
            <DashboardIcon name="activity" size={20} />
          </span>
          <span className="brand-copy">
            <strong>fintrack</strong>
            <small>PERSONAL FINANCE</small>
          </span>
        </Link>

        <div className="workspace-switcher">
          <span className="workspace-avatar">S</span>
          <span className="workspace-copy">
            <strong>Sarah&apos;s space</strong>
            <small>Personal workspace</small>
          </span>
          <DashboardIcon name="chevron-down" size={16} />
        </div>

        <nav className="primary-nav" aria-label="Finance sections">
          <p className="nav-caption">WORKSPACE</p>
          {navItems.map((item) =>
            item.label === 'Overview' ? (
              <a
                className="nav-item is-active"
                href="#overview"
                aria-current="page"
                key={item.label}
              >
                <NavIcon item={item} />
                <span>{item.label}</span>
              </a>
            ) : (
              <span
                className="nav-item is-disabled"
                aria-disabled="true"
                title="Coming soon"
                key={item.label}
              >
                <NavIcon item={item} />
                <span>{item.label}</span>
                <small className="nav-soon">Soon</small>
              </span>
            ),
          )}
          <p className="nav-caption nav-caption-spaced">PREFERENCES</p>
          <span className="nav-item is-disabled" aria-disabled="true" title="Coming soon">
            <DashboardIcon name="settings" />
            <span>Settings</span>
            <small className="nav-soon">Soon</small>
          </span>
        </nav>

        <div className="sidebar-bottom">
          <div className="help-card">
            <span className="help-icon">
              <DashboardIcon name="sparkle" size={17} />
            </span>
            <strong>A clearer money picture</strong>
            <p>Your finances, thoughtfully in one place.</p>
            <span className="help-progress">
              <i />
            </span>
            <small>Getting started Â· 1 of 5</small>
          </div>
          <button
            className="profile-button"
            type="button"
            onClick={() => setNotice('Profile settings will be available in a later step.')}
          >
            <span className="profile-avatar">SC</span>
            <span className="profile-copy">
              <strong>Sarah Chen</strong>
              <small>Personal account</small>
            </span>
            <DashboardIcon name="more" size={18} />
          </button>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <div className="mobile-brand">
            <span className="brand-mark">
              <DashboardIcon name="activity" size={18} />
            </span>
            <strong>fintrack</strong>
          </div>
          <div className="topbar-spacer" />
          <label className="search-field">
            <DashboardIcon name="search" size={17} />
            <input aria-label="Search" placeholder="Search anything..." />
            <kbd>âŒ˜ K</kbd>
          </label>
          <span className="topbar-divider" />
          <button
            className="icon-button notification-button"
            type="button"
            aria-label="Notifications"
            onClick={() => setNotice('Youâ€™re all caught up.')}
          >
            <DashboardIcon name="bell" size={19} />
            <i />
          </button>
          <button
            className="topbar-avatar"
            type="button"
            aria-label="Open Sarah Chen profile"
            onClick={() => setNotice('Profile settings will be available in a later step.')}
          >
            SC
          </button>
        </header>

        <main className="dashboard-main" id="overview">
          <div className="sample-banner">
            <span className="sample-dot" /> SAMPLE DASHBOARD{' '}
            <span className="sample-divider">Â·</span> Your financial data hasn&apos;t been
            connected yet
          </div>

          <section className="page-heading">
            <div>
              <p className="eyebrow">MONTHLY OVERVIEW</p>
              <h1>
                Good morning, Sarah{' '}
                <span className="wave" aria-hidden="true">
                  âœ¦
                </span>
              </h1>
              <p className="heading-subtitle">Here&apos;s what&apos;s happening with your money.</p>
            </div>
            <button
              className="primary-button"
              type="button"
              onClick={() => setNotice('Transaction entry is coming in the next feature.')}
            >
              <DashboardIcon name="plus" size={18} />
              <span>New transaction</span>
            </button>
          </section>

          <section className="summary-grid" aria-label="Financial summary">
            <article className="balance-card">
              <div className="balance-card-glow" />
              <div className="balance-topline">
                <div className="balance-label">
                  <span className="balance-icon">
                    <DashboardIcon name="wallet" size={18} />
                  </span>
                  <span>Total balance</span>
                </div>
                <button
                  className="balance-visibility"
                  type="button"
                  onClick={() => setShowBalances((visible) => !visible)}
                  aria-label={showBalances ? 'Hide balances' : 'Show balances'}
                  aria-pressed={!showBalances}
                >
                  <DashboardIcon name="hide" size={17} />
                </button>
              </div>
              <p className="balance-amount">{displayMoney(1842050)}</p>
              <p className="balance-description">
                Across 3 accounts <span>Â·</span> updated just now
              </p>
              <div className="balance-bottomline">
                <span className="balance-change">
                  <DashboardIcon name="arrow-up" size={14} /> 8.2%
                </span>
                <span className="balance-period">vs. last month</span>
                <svg
                  className="balance-sparkline"
                  viewBox="0 0 150 40"
                  role="img"
                  aria-label="Balance trending upward"
                >
                  <path d="M1 31 C12 30 14 24 24 26 S37 33 45 25 57 27 67 18 81 24 91 16 105 20 115 12 129 17 149 3" />
                  <path
                    className="sparkline-fill"
                    d="M1 31 C12 30 14 24 24 26 S37 33 45 25 57 27 67 18 81 24 91 16 105 20 115 12 129 17 149 3 V40 H1Z"
                  />
                </svg>
              </div>
            </article>

            <article className="metric-card income-card">
              <div className="metric-heading">
                <span className="metric-icon income-icon">
                  <DashboardIcon name="arrow-down" size={17} />
                </span>
                <span>Income</span>
                <button
                  className="more-button"
                  aria-label="Income details"
                  type="button"
                  onClick={() =>
                    setNotice('Income details will be available with transaction tracking.')
                  }
                >
                  <DashboardIcon name="dots" size={18} />
                </button>
              </div>
              <p className="metric-amount">{displayMoney(524000)}</p>
              <div className="metric-foot">
                <span className="trend-positive">â†— 12.5%</span>
                <span>vs. last month</span>
              </div>
              <div className="mini-bars income-bars" aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
                <i />
                <i />
                <i />
                <i />
                <i />
                <i />
                <i />
                <i />
              </div>
            </article>

            <article className="metric-card spending-card">
              <div className="metric-heading">
                <span className="metric-icon spending-icon">
                  <DashboardIcon name="arrow-up" size={17} />
                </span>
                <span>Spent</span>
                <button
                  className="more-button"
                  aria-label="Spending details"
                  type="button"
                  onClick={() =>
                    setNotice('Spending details will be available with transaction tracking.')
                  }
                >
                  <DashboardIcon name="dots" size={18} />
                </button>
              </div>
              <p className="metric-amount">{displayMoney(218400)}</p>
              <div className="metric-foot">
                <span className="trend-positive">â†“ 4.3%</span>
                <span>vs. last month</span>
              </div>
              <div className="mini-bars spending-bars" aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
                <i />
                <i />
                <i />
                <i />
                <i />
                <i />
                <i />
                <i />
              </div>
            </article>

            <article className="metric-card savings-card">
              <div className="metric-heading">
                <span className="metric-icon savings-icon">
                  <DashboardIcon name="chart" size={17} />
                </span>
                <span>Saved this month</span>
                <button
                  className="more-button"
                  aria-label="Savings details"
                  type="button"
                  onClick={() => setNotice('Savings details will be available soon.')}
                >
                  <DashboardIcon name="dots" size={18} />
                </button>
              </div>
              <p className="metric-amount">{displayMoney(86750)}</p>
              <div className="savings-meter">
                <span style={{ width: '68%' }} />
              </div>
              <div className="metric-foot">
                <span>68% of your monthly goal</span>
              </div>
            </article>
          </section>

          <section className="middle-grid" aria-label="Money analytics">
            <article className="panel cashflow-panel">
              <div className="panel-heading">
                <div>
                  <h2>Cash flow</h2>
                  <p>Your income and spending at a glance</p>
                </div>
                <button
                  className="select-button"
                  type="button"
                  onClick={() => setNotice('Time-period filters are coming soon.')}
                >
                  <span>This week</span>
                  <DashboardIcon name="chevron-down" size={15} />
                </button>
              </div>
              <div className="cashflow-summary">
                <div>
                  <span className="legend-dot legend-income" />
                  Income <strong>{displayMoney(182400)}</strong>
                </div>
                <div>
                  <span className="legend-dot legend-spending" />
                  Spending <strong>{displayMoney(72450)}</strong>
                </div>
                <span className="cashflow-net">
                  Net <strong>{displayMoney(109950)}</strong>
                </span>
              </div>
              <div
                className="chart-area"
                role="img"
                aria-label="Bar chart comparing income and spending from Monday through Sunday"
              >
                <div className="chart-y-axis">
                  <span>$3k</span>
                  <span>$2k</span>
                  <span>$1k</span>
                  <span>$0</span>
                </div>
                <div className="chart-plot">
                  <div className="chart-gridlines">
                    <i />
                    <i />
                    <i />
                    <i />
                  </div>
                  {weeklyFlow.map((day) => (
                    <div className="chart-day" key={day.day}>
                      <div className="bar-pair">
                        <i className="bar-income" style={{ height: `${day.income}%` }} />
                        <i className="bar-spending" style={{ height: `${day.spending}%` }} />
                      </div>
                      <span>{day.day}</span>
                    </div>
                  ))}
                </div>
              </div>
            </article>

            <article className="panel spending-panel">
              <div className="panel-heading">
                <div>
                  <h2>Where it goes</h2>
                  <p>Your top spending categories</p>
                </div>
                <button
                  className="more-button panel-more"
                  type="button"
                  aria-label="More spending options"
                  onClick={() => setNotice('Category details are coming soon.')}
                >
                  <DashboardIcon name="dots" size={19} />
                </button>
              </div>
              <div className="spending-total">
                <span>Total this month</span>
                <strong>{displayMoney(218400)}</strong>
              </div>
              <div className="category-list">
                {spending.map((category) => (
                  <div className="category-row" key={category.label}>
                    <div className="category-top">
                      <span>
                        <i className={`category-dot ${category.tone}`} />
                        {category.label}
                      </span>
                      <strong>{displayMoney(category.amount)}</strong>
                    </div>
                    <div className="category-track">
                      <i className={category.tone} style={{ width: `${category.percent}%` }} />
                    </div>
                  </div>
                ))}
              </div>
              <button
                className="text-link"
                type="button"
                onClick={() => setNotice('Your full spending report will be available soon.')}
              >
                View spending report <span aria-hidden="true">â†’</span>
              </button>
            </article>
          </section>

          <section className="bottom-grid" aria-label="Recent activity and upcoming payments">
            <article className="panel transactions-panel" id="recent-activity">
              <div className="panel-heading">
                <div>
                  <h2>Recent activity</h2>
                  <p>Your latest transactions</p>
                </div>
                <button
                  className="text-link panel-link"
                  type="button"
                  onClick={() =>
                    setNotice('Your full transaction list is coming in the next feature.')
                  }
                >
                  See all <span aria-hidden="true">â†’</span>
                </button>
              </div>
              <div className="transaction-list">
                {transactions.map((transaction) => (
                  <div className="transaction-row" key={transaction.merchant}>
                    <span className={`transaction-icon ${transaction.tone}`}>
                      <TransactionSymbol symbol={transaction.icon} />
                    </span>
                    <span className="transaction-info">
                      <strong>{transaction.merchant}</strong>
                      <small>
                        {transaction.category} <i>Â·</i> {transaction.date}
                      </small>
                    </span>
                    <span className="transaction-account">{transaction.account}</span>
                    <strong
                      className={`transaction-amount ${transaction.amount > 0 ? 'positive' : ''}`}
                    >
                      {transaction.amount > 0 ? '+' : 'âˆ’'}
                      {displayMoney(Math.abs(transaction.amount))}
                    </strong>
                  </div>
                ))}
              </div>
            </article>

            <article className="panel upcoming-panel">
              <div className="panel-heading">
                <div>
                  <h2>Coming up</h2>
                  <p>Upcoming recurring payments</p>
                </div>
                <span className="upcoming-count">3</span>
              </div>
              <div className="upcoming-list">
                {upcoming.map((payment) => (
                  <div className="upcoming-row" key={payment.title}>
                    <span className={`upcoming-icon ${payment.tone}`}>
                      <UpcomingSymbol symbol={payment.icon} />
                    </span>
                    <span className="upcoming-info">
                      <strong>{payment.title}</strong>
                      <small>{payment.account}</small>
                    </span>
                    <span className="upcoming-due">
                      <strong>{displayMoney(payment.amount)}</strong>
                      <small>{payment.date}</small>
                    </span>
                  </div>
                ))}
              </div>
              <div className="upcoming-footer">
                <span className="upcoming-calendar">
                  <DashboardIcon name="calendar" size={15} />
                </span>
                <span>You&apos;re looking ahead. Nice.</span>
                <DashboardIcon name="check" size={15} />
              </div>
            </article>
          </section>

          <footer className="dashboard-footer">
            <span>FinTrack preview</span>
            <span>
              <i /> All data shown is sample data
            </span>
            <span>Made for a clearer money picture</span>
          </footer>
        </main>
      </div>

      <nav className="mobile-nav" aria-label="Mobile finance navigation">
        {navItems.slice(0, 4).map((item) =>
          item.label === 'Overview' ? (
            <a
              className="mobile-nav-item is-active"
              href="#overview"
              aria-current="page"
              key={item.label}
            >
              <NavIcon item={item} />
              <span>{item.label}</span>
            </a>
          ) : (
            <span
              className="mobile-nav-item is-disabled"
              aria-disabled="true"
              title={`${item.label} coming soon`}
              key={item.label}
            >
              <NavIcon item={item} />
              <span>{item.label}</span>
            </span>
          ),
        )}
      </nav>

      {notice && (
        <div className="toast" role="status">
          <span className="toast-icon">
            <DashboardIcon name="check" size={16} />
          </span>
          {notice}
          <button type="button" aria-label="Dismiss notification" onClick={() => setNotice('')}>
            Ã—
          </button>
        </div>
      )}
    </div>
  );
}

function TransactionSymbol({ symbol }: { symbol: string }) {
  if (symbol === 'basket') return <DashboardIcon name="cards" size={18} />;
  if (symbol === 'briefcase') return <DashboardIcon name="wallet" size={18} />;
  if (symbol === 'coffee') return <span aria-hidden="true">â˜•</span>;
  return <span aria-hidden="true">ÏŸ</span>;
}

function UpcomingSymbol({ symbol }: { symbol: string }) {
  if (symbol === 'home') return <span aria-hidden="true">âŒ‚</span>;
  if (symbol === 'wifi') return <span aria-hidden="true">âŒ</span>;
  return <span aria-hidden="true">â™¡</span>;
}
