'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { DashboardIcon } from '@/components/dashboard-icon';
import { DateTimePicker } from '@/components/date-time-picker';
import {
  FormDiscardDialog,
  FormDraftBanner,
  useUncontrolledFormDraft,
} from '@/components/form-draft-guard';
import { ScrollToTopButton } from '@/components/scroll-to-top-button';
import { useCanManageFinance } from '@/components/auth-controls';
import { StatementViewerModal } from '@/components/statement-viewer-modal';
import { TransactionQuickViewModal } from '@/components/transaction-quick-view-modal';
import { useToast } from '@/components/toast-provider';
import { formatMoney } from '@/lib/format-money';
import type {
  AccountMonthStatementRecord,
  AccountRecord,
  AccountTimelineReport,
  AccountType,
  TimelineMonthNode,
  TimelineMonthStatus,
  TransactionFlag,
} from './types';

const flagLabels: Record<TransactionFlag, string> = {
  flagged: 'Flagged',
  'needs-review': 'Needs review',
  reconciled: 'Cleared',
  'tax-deductible': 'Tax deductible',
  reimbursable: 'Reimbursable',
  disputed: 'Disputed',
};

function flagTone(flag: TransactionFlag): string {
  if (flag === 'flagged' || flag === 'disputed') return 'danger';
  if (flag === 'needs-review' || flag === 'reimbursable') return 'warn';
  return '';
}

const accountTypeLabels: Record<AccountType, string> = {
  checking: 'Checking',
  savings: 'Savings',
  cash: 'Cash',
  'credit-card': 'Credit card',
  'gift-card': 'Gift card',
  investment: 'Investment',
  other: 'Other',
};

function moneyInputValue(minorUnits: number | null, currency: string): string {
  if (minorUnits === null) return '';
  const fractionDigits =
    new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits ?? 2;
  return (minorUnits / 10 ** fractionDigits).toFixed(fractionDigits);
}

function shortMonthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    year: '2-digit',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}

function localTodayDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function localCurrentYearMonth(): string {
  return localTodayDate().slice(0, 7);
}

function previousYearMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  const prev = new Date(Date.UTC(y, m - 2, 1));
  return `${prev.getUTCFullYear()}-${String(prev.getUTCMonth() + 1).padStart(2, '0')}`;
}

function statusLabel(state: TimelineMonthNode['alignmentState']): string {
  switch (state) {
    case 'aligned':
      return 'Done & aligned';
    case 'gap':
      return 'Reconcile failed';
    case 'missing':
      return 'Missing data';
    case 'in-progress':
      return 'In progress';
  }
}

export function TimelineManagement() {
  const canManage = useCanManageFinance();
  const toast = useToast();
  const [accounts, setAccounts] = useState<AccountRecord[]>([]);
  const [showArchivedAccounts, setShowArchivedAccounts] = useState(false);
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [timeline, setTimeline] = useState<AccountTimelineReport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [expandedMonth, setExpandedMonth] = useState<string | null>(null);
  const [pendingScrollMonth, setPendingScrollMonth] = useState<string | null>(null);
  const [quickViewTxId, setQuickViewTxId] = useState<string | null>(null);
  const [activeStatement, setActiveStatement] = useState<AccountMonthStatementRecord | null>(null);
  const [statementStorageConfigured, setStatementStorageConfigured] = useState(false);
  const [uploadingMonth, setUploadingMonth] = useState<string | null>(null);
  const [showAddMonth, setShowAddMonth] = useState(false);
  const [newMonth, setNewMonth] = useState(() => {
    const now = new Date();
    const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    return `${prev.getUTCFullYear()}-${String(prev.getUTCMonth() + 1).padStart(2, '0')}`;
  });
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const timelineMonthDraft = useUncontrolledFormDraft('timeline-month', showAddMonth);
  const accountBarRef = useRef<HTMLDivElement>(null);
  const [canScrollAccountsLeft, setCanScrollAccountsLeft] = useState(false);
  const [canScrollAccountsRight, setCanScrollAccountsRight] = useState(false);

  const updateAccountScrollState = useCallback(() => {
    const el = accountBarRef.current;
    if (!el) {
      setCanScrollAccountsLeft(false);
      setCanScrollAccountsRight(false);
      return;
    }
    setCanScrollAccountsLeft(el.scrollLeft > 4);
    setCanScrollAccountsRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  const scrollAccounts = useCallback((direction: 'left' | 'right') => {
    const el = accountBarRef.current;
    if (!el) return;
    const step = Math.max(240, Math.round(el.clientWidth * 0.72));
    el.scrollBy({
      left: direction === 'left' ? -step : step,
      behavior: 'smooth',
    });
  }, []);

  const loadTimeline = useCallback(
    async (accountId?: string, limit = 6) => {
      if (hasLoaded) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      try {
        const params = new URLSearchParams({ limit: String(Math.min(120, Math.max(6, limit))) });
        if (accountId) params.set('accountId', accountId);
        const response = await fetch(`/api/timeline?${params.toString()}`, { cache: 'no-store' });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? 'Could not load timeline.');
        const loadedAccounts = body.accounts as AccountRecord[];
        const loadedTimeline = (body.timeline ?? null) as AccountTimelineReport | null;
        setAccounts(loadedAccounts);
        setTimeline(loadedTimeline);
        setStatementStorageConfigured(Boolean(body.statementStorageConfigured));
        if (loadedTimeline) {
          setSelectedAccountId(loadedTimeline.account.id);
        }
        setError('');
        setHasLoaded(true);
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : 'Could not load timeline.');
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [hasLoaded],
  );

  useEffect(() => {
    let initialAccountId: string | undefined;
    if (typeof window !== 'undefined' && window.location.search) {
      const rawId = new URLSearchParams(window.location.search).get('accountId');
      if (rawId && /^[a-f\d]{24}$/i.test(rawId)) {
        initialAccountId = rawId;
      }
      window.history.replaceState(null, '', window.location.pathname);
    }
    // Load initial account timeline on mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadTimeline(initialAccountId);
  }, [loadTimeline]);

  async function saveReconciliation(
    yearMonth: string,
    payload: {
      status: TimelineMonthStatus;
      expectedOpening: string;
      expectedClosing: string;
      anchorDateTime: string;
      notes: string;
    },
  ) {
    if (!selectedAccountId) return;
    setIsSaving(true);
    setError('');
    try {
      const response = await fetch('/api/timeline', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId: selectedAccountId,
          yearMonth,
          status: payload.status,
          expectedOpening: payload.expectedOpening.trim() || null,
          expectedClosing: payload.expectedClosing.trim() || null,
          anchorDateTime: payload.anchorDateTime.trim() || null,
          notes: payload.notes.trim(),
          limit: Math.min(
            120,
            Math.max(6, (timeline?.months.length ?? 6) + (showAddMonth ? 1 : 0)),
          ),
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Could not save checkpoint.');
      setTimeline(body.timeline as AccountTimelineReport);
      setExpandedMonth(null);
      timelineMonthDraft.clearDraft(true);
      setShowAddMonth(false);
      toast.success(
        payload.status === 'done'
          ? `Marked ${yearMonth} as done and updated timeline balances.`
          : `Saved checkpoint for ${yearMonth}.`,
      );
    } catch (saveError) {
      const message = saveError instanceof Error ? saveError.message : 'Could not save checkpoint.';
      setError(message);
      toast.error(message);
    } finally {
      setIsSaving(false);
    }
  }

  function handleMonthFormSubmit(event: FormEvent<HTMLFormElement>, yearMonth: string) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const status: TimelineMonthStatus = submitter?.value === 'done' ? 'done' : 'open';
    void saveReconciliation(yearMonth, {
      status,
      expectedOpening: String(form.get('expectedOpening') ?? ''),
      expectedClosing: String(form.get('expectedClosing') ?? ''),
      anchorDateTime: String(form.get('anchorDateTime') ?? ''),
      notes: String(form.get('notes') ?? ''),
    });
  }

  async function loadEarlierMonths() {
    if (!timeline || !timeline.hasMore || !timeline.nextBeforeMonth || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const params = new URLSearchParams({
        accountId: timeline.account.id,
        limit: '6',
        beforeMonth: timeline.nextBeforeMonth,
      });
      const response = await fetch(`/api/timeline?${params.toString()}`, { cache: 'no-store' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Could not load earlier months.');
      const nextPage = body.timeline as AccountTimelineReport;
      setTimeline((current) => {
        if (!current) return nextPage;
        const existing = new Set(current.months.map((m) => m.yearMonth));
        const appended = nextPage.months.filter((m) => !existing.has(m.yearMonth));
        return {
          ...nextPage,
          months: [...current.months, ...appended],
        };
      });
    } catch (loadError) {
      const message =
        loadError instanceof Error ? loadError.message : 'Could not load earlier months.';
      setError(message);
      toast.error(message);
    } finally {
      setIsLoadingMore(false);
    }
  }

  useEffect(() => {
    if (!pendingScrollMonth || !timeline) return;
    const isLoaded = timeline.months.some((m) => m.yearMonth === pendingScrollMonth);
    if (!isLoaded) return;
    const targetMonth = pendingScrollMonth;
    // Defer scrolling to the next paint so the newly mounted month node is in the DOM.
    const rafId = window.requestAnimationFrame(() => {
      const el = document.getElementById(`timeline-month-${targetMonth}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      setExpandedMonth(targetMonth);
      setPendingScrollMonth(null);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [pendingScrollMonth, timeline]);

  async function scrollToMonth(yearMonth: string) {
    const el = document.getElementById(`timeline-month-${yearMonth}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setExpandedMonth(yearMonth);
      return;
    }
    if (!timeline || !timeline.hasMore || !timeline.nextBeforeMonth || isLoadingMore) return;

    setIsLoadingMore(true);
    setPendingScrollMonth(yearMonth);
    try {
      let cursor: string | null = timeline.nextBeforeMonth;
      let hasMore: boolean = timeline.hasMore;
      let latestPage: AccountTimelineReport = timeline;
      const collected = [...timeline.months];
      const seen = new Set(collected.map((m) => m.yearMonth));
      let guard = 0;

      while (hasMore && cursor && !seen.has(yearMonth) && guard < 10) {
        guard += 1;
        const params = new URLSearchParams({
          accountId: timeline.account.id,
          limit: '24',
          beforeMonth: cursor,
        });
        const response = await fetch(`/api/timeline?${params.toString()}`, { cache: 'no-store' });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? 'Could not load earlier months.');
        const nextPage = body.timeline as AccountTimelineReport;
        latestPage = nextPage;
        for (const m of nextPage.months) {
          if (!seen.has(m.yearMonth)) {
            seen.add(m.yearMonth);
            collected.push(m);
          }
        }
        hasMore = nextPage.hasMore;
        cursor = nextPage.nextBeforeMonth;
      }

      setTimeline({
        ...latestPage,
        months: collected,
      });
    } catch (loadError) {
      setPendingScrollMonth(null);
      const message =
        loadError instanceof Error ? loadError.message : 'Could not jump to that month.';
      setError(message);
      toast.error(message);
    } finally {
      setIsLoadingMore(false);
    }
  }

  function openBackfillEarlier() {
    if (timeline?.earliestYearMonth) {
      setNewMonth(previousYearMonth(timeline.earliestYearMonth));
    }
    setShowAddMonth(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function uploadStatement(yearMonth: string, file: File) {
    if (!timeline) return;
    setUploadingMonth(yearMonth);
    setError('');
    try {
      const formData = new FormData();
      formData.set('accountId', timeline.account.id);
      formData.set('yearMonth', yearMonth);
      formData.set('file', file);
      const response = await fetch('/api/timeline/statements', {
        method: 'POST',
        body: formData,
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Could not upload statement.');
      toast.success({
        title: 'Statement uploaded',
        description: `${body.statement.fileName} attached to ${yearMonth}.`,
      });
      await loadTimeline(timeline.account.id, timeline.months.length);
    } catch (uploadError) {
      const message =
        uploadError instanceof Error ? uploadError.message : 'Could not upload statement.';
      setError(message);
      toast.error({ title: 'Upload failed', description: message });
    } finally {
      setUploadingMonth(null);
    }
  }

  async function deleteStatement(statement: AccountMonthStatementRecord) {
    if (!timeline) return;
    const response = await fetch(`/api/timeline/statements/${statement.id}`, {
      method: 'DELETE',
    });
    const body = await response.json();
    if (!response.ok) {
      const message = body.error ?? 'Could not remove statement.';
      toast.error({ title: 'Remove failed', description: message });
      throw new Error(message);
    }
    toast.success({
      title: 'Statement removed',
      description: `${statement.fileName} was removed.`,
    });
    await loadTimeline(timeline.account.id, timeline.months.length);
  }

  function statementKindBadge(contentType: string): string {
    if (contentType === 'application/pdf') return 'PDF';
    if (contentType === 'text/csv') return 'CSV';
    if (contentType === 'text/plain') return 'TXT';
    return 'IMG';
  }

  const currency = timeline?.account.currency ?? 'USD';
  const archivedCount = accounts.filter((acc) => acc.archived).length;
  const visibleAccounts = showArchivedAccounts ? accounts : accounts.filter((acc) => !acc.archived);

  useEffect(() => {
    updateAccountScrollState();
    const el = accountBarRef.current;
    if (!el) return;
    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => updateAccountScrollState())
        : null;
    observer?.observe(el);
    window.addEventListener('resize', updateAccountScrollState);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updateAccountScrollState);
    };
  }, [visibleAccounts.length, showArchivedAccounts, updateAccountScrollState]);

  function toggleArchivedAccounts() {
    const nextShow = !showArchivedAccounts;
    setShowArchivedAccounts(nextShow);
    if (!nextShow && timeline?.account.archived) {
      const firstActive = accounts.find((acc) => !acc.archived);
      if (firstActive) {
        setSelectedAccountId(firstActive.id);
        setExpandedMonth(null);
        setShowAddMonth(false);
        void loadTimeline(firstActive.id);
      }
    }
  }

  return (
    <div className="management-page timeline-page">
      {/* Per-Account Entity Switcher at Top */}
      {accounts.length > 0 && (
        <section className="timeline-account-header" aria-label="Select account timeline">
          <div className="timeline-account-header-row">
            <span className="timeline-flagged-label">Accounts</span>
            {archivedCount > 0 && (
              <button
                type="button"
                role="switch"
                aria-checked={showArchivedAccounts}
                className={`timeline-archived-toggle ${showArchivedAccounts ? 'is-on' : ''}`}
                onClick={toggleArchivedAccounts}
              >
                <span className="timeline-archived-switch" aria-hidden="true">
                  <span className="timeline-archived-thumb" />
                </span>
                <span>Archived</span>
                <span className="timeline-archived-bubble" aria-label={`${archivedCount} archived`}>
                  {archivedCount}
                </span>
              </button>
            )}
          </div>
          <div
            className={`timeline-account-bar-wrap ${canScrollAccountsLeft ? 'has-left-fade' : ''} ${canScrollAccountsRight ? 'has-right-fade' : ''}`}
          >
            {canScrollAccountsLeft && (
              <button
                type="button"
                className="timeline-account-scroll-btn is-left"
                aria-label="Scroll accounts left"
                onClick={() => scrollAccounts('left')}
              >
                <DashboardIcon name="chevron-left" size={16} />
              </button>
            )}
            <div
              ref={accountBarRef}
              className="timeline-account-bar"
              onScroll={updateAccountScrollState}
            >
              {visibleAccounts.map((acc) => {
                const isSelected = acc.id === selectedAccountId;
                return (
                  <button
                    key={acc.id}
                    type="button"
                    className={`timeline-account-chip ${isSelected ? 'is-active' : ''} ${acc.archived ? 'is-archived' : ''}`}
                    aria-pressed={isSelected}
                    onClick={() => {
                      if (acc.id === selectedAccountId) return;
                      setSelectedAccountId(acc.id);
                      setExpandedMonth(null);
                      setShowAddMonth(false);
                      void loadTimeline(acc.id);
                    }}
                  >
                    <span className="timeline-account-chip-top">
                      <span className="timeline-account-chip-title">
                        <strong>{acc.name}</strong>
                        {acc.archived && (
                          <span className="status-pill muted timeline-archived-tag">Archived</span>
                        )}
                      </span>
                      <small>{accountTypeLabels[acc.type]}</small>
                    </span>
                    <span className="timeline-account-chip-bottom">
                      <small>{acc.institution || 'Personal'}</small>
                      <span>{formatMoney(acc.currentBalanceMinorUnits, acc.currency)}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            {canScrollAccountsRight && (
              <button
                type="button"
                className="timeline-account-scroll-btn is-right"
                aria-label="Scroll accounts right"
                onClick={() => scrollAccounts('right')}
              >
                <DashboardIcon name="chevron-right" size={16} />
              </button>
            )}
          </div>
        </section>
      )}

      <div className="management-heading">
        <div>
          <p className="eyebrow">PER-ACCOUNT BACKFILL &amp; RECONCILIATION</p>
          <h1>{timeline ? `${timeline.account.name} timeline` : 'Account timelines'}</h1>
          <p className="heading-subtitle">
            Each account maintains its own monthly timeline and checkpoints. Backfill months in any
            order and track reconciliation mismatches or missing periods live.
          </p>
        </div>
        <div className="account-view-controls">
          {timeline && (
            <Link className="filter-button" href={`/accounts/${timeline.account.id}`}>
              Account details
            </Link>
          )}
          {canManage && selectedAccountId && (
            <button
              className="primary-button"
              type="button"
              onClick={() => {
                if (showAddMonth) {
                  timelineMonthDraft.requestClose(() => setShowAddMonth(false));
                } else {
                  setShowAddMonth(true);
                }
              }}
            >
              <DashboardIcon name="plus" size={16} />
              {showAddMonth ? 'Close' : 'Add past month'}
            </button>
          )}
        </div>
      </div>

      {error && (
        <p className="form-alert error-alert" role="alert">
          {error}
        </p>
      )}

      {canManage && showAddMonth && timeline && (
        <section className="panel entry-panel timeline-add-panel" aria-labelledby="add-month-title">
          <div className="panel-heading">
            <div>
              <h2 id="add-month-title">Add a past month checkpoint for {timeline.account.name}</h2>
              <p>
                Anchor any month (for example, Dec 2026 or Aug 2026) with a known start or statement
                closing balance. Months in between will appear as missing periods until filled.
              </p>
            </div>
          </div>
          <FormDraftBanner
            visible={timelineMonthDraft.hasDraft || timelineMonthDraft.isDirty}
            restored={timelineMonthDraft.draftRestored}
            onClear={() => timelineMonthDraft.clearDraft(true)}
          />
          <form
            ref={(el) => timelineMonthDraft.attachForm(el)}
            className="finance-form"
            onSubmit={(event) => handleMonthFormSubmit(event, newMonth)}
            onInput={timelineMonthDraft.handleFormChange}
            onChange={timelineMonthDraft.handleFormChange}
          >
            <label className="form-field">
              <span>Month *</span>
              <input
                type="month"
                required
                max={localCurrentYearMonth()}
                value={newMonth}
                onChange={(e) => setNewMonth(e.target.value)}
              />
            </label>
            <div className="form-field">
              <span>Start date &amp; time (optional)</span>
              <DateTimePicker
                key={`add-anchor-${newMonth}`}
                mode="datetime"
                name="anchorDateTime"
                defaultValue={`${newMonth}-01T00:00`}
                maxDate={localTodayDate()}
                placeholder="Select start date & time"
                ariaLabel="Start date and time"
              />
            </div>
            <label className="form-field">
              <span>Known start balance ({currency})</span>
              <input
                name="expectedOpening"
                inputMode="decimal"
                pattern="-?[0-9]+(\.[0-9]{1,4})?"
                placeholder="e.g. 5000.00"
              />
            </label>
            <label className="form-field">
              <span>Known end / statement balance ({currency})</span>
              <input
                name="expectedClosing"
                inputMode="decimal"
                pattern="-?[0-9]+(\.[0-9]{1,4})?"
                placeholder="e.g. 5420.00"
              />
            </label>
            <label className="form-field form-field-full">
              <span>Note</span>
              <input
                name="notes"
                maxLength={500}
                placeholder="e.g. Starting balance from Dec 1 statement"
              />
            </label>
            <div className="form-actions">
              <span>You can mark the month done now or leave it open while backfilling.</span>
              <div className="entity-actions">
                <button
                  className="filter-button"
                  type="button"
                  onClick={() => timelineMonthDraft.requestClose(() => setShowAddMonth(false))}
                >
                  Cancel
                </button>
                <button className="filter-button" type="submit" value="open" disabled={isSaving}>
                  Save checkpoint
                </button>
                <button className="primary-button" type="submit" value="done" disabled={isSaving}>
                  Save &amp; mark done
                </button>
              </div>
            </div>
          </form>
        </section>
      )}

      {isLoading && !hasLoaded ? (
        <div className="empty-state panel">
          <span className="loading-orbit" />
          <strong>Building your timeline</strong>
          <p>Calculating chained balances and checking for period gaps...</p>
        </div>
      ) : !timeline ? (
        <div className="empty-state panel">
          <span className="empty-icon">
            <DashboardIcon name="calendar" size={22} />
          </span>
          <strong>No accounts yet</strong>
          <p>Create an account first to track its monthly timeline and balance alignment.</p>
          <Link className="text-link" href="/accounts">
            Go to Accounts &gt;
          </Link>
        </div>
      ) : (
        <div className={`timeline-workspace ${isRefreshing ? 'is-refreshing' : ''}`}>
          {/* KPI Summary Strip */}
          <div className="timeline-summary-grid">
            <article className="panel timeline-kpi">
              <span>Done &amp; aligned</span>
              <strong className="timeline-kpi-ok">
                {timeline.summary.alignedMonths} / {timeline.summary.totalMonths}
              </strong>
              <small>Months verified with zero gap</small>
            </article>
            <article className="panel timeline-kpi">
              <span>Reconcile failed</span>
              <strong
                className={timeline.summary.gapMonths > 0 ? 'timeline-kpi-gap' : 'timeline-kpi-ok'}
              >
                {timeline.summary.gapMonths}
              </strong>
              <small>
                {timeline.summary.totalAbsGapMinorUnits > 0
                  ? `${formatMoney(timeline.summary.totalAbsGapMinorUnits, currency)} total mismatch`
                  : 'All checkpoints matched'}
              </small>
            </article>
            <article className="panel timeline-kpi">
              <span>Missing periods</span>
              <strong
                className={
                  timeline.summary.missingMonths > 0 ? 'timeline-kpi-warn' : 'timeline-kpi-ok'
                }
              >
                {timeline.summary.missingMonths}
              </strong>
              <small>Empty months waiting for data</small>
            </article>
            <article className="panel timeline-kpi">
              <span>Current ledger balance</span>
              <strong>{formatMoney(timeline.account.currentBalanceMinorUnits, currency)}</strong>
              <small>
                {timeline.account.name} · {accountTypeLabels[timeline.account.type]}
              </small>
            </article>
          </div>

          {/* Horizontal Month Heatmap Strip */}
          <section className="panel timeline-strip-panel" aria-label="Month status overview">
            <div className="timeline-strip-header">
              <strong>Period overview for {timeline.account.name}</strong>
              <div className="timeline-legend">
                <span>
                  <i className="timeline-dot aligned" /> Done
                </span>
                <span>
                  <i className="timeline-dot gap" /> Reconcile failed
                </span>
                <span>
                  <i className="timeline-dot missing" /> Missing data
                </span>
                <span>
                  <i className="timeline-dot in-progress" /> Open
                </span>
              </div>
            </div>
            <div className="timeline-pill-strip">
              {timeline.overview.map((m) => (
                <button
                  key={m.yearMonth}
                  type="button"
                  className={`timeline-month-pill ${m.alignmentState} ${
                    expandedMonth === m.yearMonth ? 'is-selected' : ''
                  }`}
                  onClick={() => scrollToMonth(m.yearMonth)}
                  title={`${shortMonthLabel(m.yearMonth)} — ${statusLabel(m.alignmentState)}`}
                >
                  <i className={`timeline-dot ${m.alignmentState}`} />
                  <span>{shortMonthLabel(m.yearMonth)}</span>
                </button>
              ))}
            </div>
          </section>

          {/* Animated Vertical Timeline */}
          <ol className="timeline-track" aria-label="Monthly balance timeline">
            {timeline.months.map((node, index) => {
              const statements = node.statements ?? [];
              const flaggedItems = node.flaggedItems ?? [];
              const transferItems = node.transferItems ?? [];
              const isExpanded = expandedMonth === node.yearMonth;
              const hasOpeningGap =
                node.openingGapMinorUnits !== null && node.openingGapMinorUnits !== 0;
              const hasClosingGap =
                node.closingGapMinorUnits !== null && node.closingGapMinorUnits !== 0;
              const reconcileFailed = hasOpeningGap || hasClosingGap;

              return (
                <li
                  key={node.yearMonth}
                  id={`timeline-month-${node.yearMonth}`}
                  className={`timeline-item ${node.alignmentState}`}
                  style={{ animationDelay: `${Math.min(index * 45, 360)}ms` }}
                >
                  <span
                    className={`timeline-node-marker ${node.alignmentState}`}
                    aria-hidden="true"
                  >
                    {node.alignmentState === 'aligned' ? (
                      <DashboardIcon name="check" size={13} />
                    ) : node.alignmentState === 'gap' ? (
                      <DashboardIcon name="alert" size={13} />
                    ) : null}
                  </span>

                  <article className={`panel timeline-card ${node.alignmentState}`}>
                    <div className="timeline-card-head">
                      <div>
                        <div className="entity-title-row">
                          <h3>{node.label}</h3>
                          <span
                            className={`status-pill ${
                              node.alignmentState === 'gap'
                                ? 'danger'
                                : node.alignmentState === 'missing'
                                  ? 'muted'
                                  : node.alignmentState === 'in-progress'
                                    ? 'warn'
                                    : ''
                            }`}
                          >
                            {statusLabel(node.alignmentState)}
                          </span>
                          <span className="status-pill muted">
                            {node.transactionCount}{' '}
                            {node.transactionCount === 1 ? 'entry' : 'entries'}
                          </span>
                          {flaggedItems.length > 0 && (
                            <span className="status-pill warn">{flaggedItems.length} marked</span>
                          )}
                        </div>
                        {node.anchorDateTime && (
                          <p className="entity-meta">
                            Anchor timestamp:{' '}
                            {new Intl.DateTimeFormat('en-US', {
                              dateStyle: 'medium',
                              timeStyle: 'short',
                            }).format(new Date(node.anchorDateTime))}
                          </p>
                        )}
                        {node.notes && <p className="entity-meta">{node.notes}</p>}
                      </div>
                      <div className="entity-actions">
                        <Link
                          className="filter-button"
                          href={`/transactions?accountId=${timeline.account.id}&from=${node.fromDate}&to=${node.toDate}`}
                        >
                          {node.transactionCount > 0 ? 'View entries' : 'Add entries'}
                        </Link>
                        {canManage && (
                          <button
                            type="button"
                            className={isExpanded ? 'primary-button' : 'filter-button'}
                            onClick={() =>
                              setExpandedMonth((cur) =>
                                cur === node.yearMonth ? null : node.yearMonth,
                              )
                            }
                          >
                            {isExpanded
                              ? 'Close'
                              : node.status === 'done'
                                ? 'Edit checkpoint'
                                : 'Reconcile'}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Balance Flow Metrics */}
                    <div className="timeline-flow-row">
                      <div className="timeline-flow-cell">
                        <span>Start balance</span>
                        <strong>
                          {formatMoney(
                            node.expectedOpeningMinorUnits ?? node.computedOpeningMinorUnits,
                            currency,
                          )}
                        </strong>
                        {node.expectedOpeningMinorUnits !== null && <small>Anchored start</small>}
                      </div>
                      <div className="timeline-flow-cell">
                        <span>Monthly net</span>
                        <strong
                          className={
                            node.netChangeMinorUnits > 0
                              ? 'timeline-kpi-ok'
                              : node.netChangeMinorUnits < 0
                                ? 'timeline-kpi-gap'
                                : ''
                          }
                        >
                          {node.netChangeMinorUnits >= 0 ? '+' : ''}
                          {formatMoney(node.netChangeMinorUnits, currency)}
                        </strong>
                        <small>
                          +{formatMoney(node.inflowMinorUnits, currency)} / −
                          {formatMoney(node.outflowMinorUnits, currency)}
                        </small>
                      </div>
                      <div className="timeline-flow-cell">
                        <span>Computed end</span>
                        <strong>{formatMoney(node.computedClosingMinorUnits, currency)}</strong>
                        {node.expectedClosingMinorUnits !== null && (
                          <small>
                            Statement: {formatMoney(node.expectedClosingMinorUnits, currency)}
                          </small>
                        )}
                      </div>
                    </div>

                    {/* Monthly Statements (Optional PDF, Image, CSV, TXT) */}
                    {(statements.length > 0 || (canManage && statementStorageConfigured)) && (
                      <div className="timeline-statements-section">
                        <div className="timeline-statements-head">
                          <span className="timeline-flagged-label">
                            Statements ({statements.length})
                          </span>
                          {canManage && statementStorageConfigured && (
                            <label className="filter-button timeline-statement-upload">
                              <DashboardIcon name="plus" size={13} />
                              <span>
                                {uploadingMonth === node.yearMonth
                                  ? 'Uploading…'
                                  : 'Attach statement'}
                              </span>
                              <input
                                type="file"
                                accept=".pdf,.csv,.txt,image/jpeg,image/png,image/webp,application/pdf,text/csv,text/plain"
                                disabled={uploadingMonth === node.yearMonth}
                                onChange={(event) => {
                                  const file = event.target.files?.[0];
                                  event.target.value = '';
                                  if (file) void uploadStatement(node.yearMonth, file);
                                }}
                              />
                            </label>
                          )}
                        </div>
                        {statements.length > 0 && (
                          <div className="timeline-flagged-list">
                            {statements.map((stmt) => (
                              <button
                                key={stmt.id}
                                type="button"
                                className="timeline-flagged-chip timeline-statement-chip"
                                onClick={() => setActiveStatement(stmt)}
                                title={`Preview ${stmt.fileName}`}
                              >
                                <span className="status-pill">
                                  {statementKindBadge(stmt.contentType)}
                                </span>
                                <span className="timeline-flagged-desc">{stmt.fileName}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Transfers & Credit Card Statement Payments in this Month */}
                    {transferItems.length > 0 && (
                      <div className="timeline-flagged-section">
                        <span className="timeline-flagged-label">
                          Transfers &amp; card payments ({transferItems.length})
                        </span>
                        <div className="timeline-flagged-list">
                          {transferItems.map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              className="timeline-flagged-chip"
                              onClick={() => setQuickViewTxId(item.id)}
                              title="Open payment / transfer details"
                            >
                              <span className="status-pill">
                                {item.type === 'card-payment'
                                  ? 'Cash payment'
                                  : item.direction === 'in'
                                    ? `From ${item.counterpartyName ?? 'account'}`
                                    : `To ${item.counterpartyName ?? 'account'}`}
                              </span>
                              <span className="timeline-flagged-desc">{item.description}</span>
                              <strong
                                className={
                                  item.direction === 'in' ? 'timeline-kpi-ok' : 'timeline-kpi-gap'
                                }
                              >
                                {item.direction === 'in' ? '+' : '−'}
                                {formatMoney(item.amountMinorUnits, currency)}
                              </strong>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Flagged / Marked Transactions in this Month */}
                    {flaggedItems.length > 0 && (
                      <div className="timeline-flagged-section">
                        <span className="timeline-flagged-label">Marked transactions</span>
                        <div className="timeline-flagged-list">
                          {flaggedItems.map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              className="timeline-flagged-chip"
                              onClick={() => setQuickViewTxId(item.id)}
                              title="Open transaction details and notes"
                            >
                              <span className={`status-pill ${flagTone(item.flag)}`}>
                                {flagLabels[item.flag]}
                              </span>
                              <span className="timeline-flagged-desc">{item.description}</span>
                              {item.hasNotes && (
                                <span className="timeline-flagged-note-dot" title="Has notes">
                                  <DashboardIcon name="file" size={12} />
                                </span>
                              )}
                              <strong>{formatMoney(item.amountMinorUnits, currency)}</strong>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Distinct Block 1: Reconciliation Failed (Mismatch) */}
                    {reconcileFailed && (
                      <div className="timeline-reconcile-failed-block" role="status">
                        <div className="timeline-block-head">
                          <span className="timeline-block-icon danger">
                            <DashboardIcon name="alert" size={16} />
                          </span>
                          <div>
                            <strong>Reconciliation failed — balance mismatch</strong>
                            <p>
                              Recorded transactions do not match your checkpoint balance for{' '}
                              {node.label}. Correct or add missing entries to bring the gap to
                              $0.00.
                            </p>
                          </div>
                        </div>
                        <div className="timeline-mismatch-metrics">
                          {hasOpeningGap && (
                            <div className="timeline-mismatch-pill">
                              <span>Opening gap</span>
                              <strong>
                                {node.openingGapMinorUnits! > 0 ? '+' : ''}
                                {formatMoney(node.openingGapMinorUnits!, currency)}
                              </strong>
                              <small>
                                Prior month ended at{' '}
                                {formatMoney(node.computedOpeningMinorUnits, currency)} vs expected{' '}
                                {formatMoney(node.expectedOpeningMinorUnits!, currency)}
                              </small>
                            </div>
                          )}
                          {hasClosingGap && (
                            <div className="timeline-mismatch-pill">
                              <span>Closing gap</span>
                              <strong>
                                {node.closingGapMinorUnits! > 0 ? '+' : ''}
                                {formatMoney(node.closingGapMinorUnits!, currency)}
                              </strong>
                              <small>
                                Ledger computed{' '}
                                {formatMoney(node.computedClosingMinorUnits, currency)} vs statement{' '}
                                {formatMoney(node.expectedClosingMinorUnits!, currency)}
                              </small>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Distinct Block 2: Zero-Activity Month (Not Wrong — Reconcile with Next Month) */}
                    {node.transactionCount === 0 && !reconcileFailed && node.status !== 'done' && (
                      <div className="timeline-missing-block">
                        <div
                          className="timeline-origin-block"
                          style={{ padding: 0, border: 0, background: 'transparent' }}
                        >
                          <div className="timeline-block-head">
                            <span className="timeline-block-icon muted">
                              <DashboardIcon name="calendar" size={15} />
                            </span>
                            <div>
                              <strong>
                                {node.matchesNextMonth
                                  ? `No transactions in ${node.label} — balance carries forward`
                                  : `No transactions in ${node.label} — does not match next month`}
                              </strong>
                              <p>
                                {node.matchesNextMonth
                                  ? 'Zero activity is completely valid when balances align with the next month. Confirm to mark done, or add entries if you had activity.'
                                  : 'Your carried-forward balance does not match the next month checkpoint. Add missing entries or adjust checkpoints to reconcile.'}
                              </p>
                            </div>
                          </div>
                          {canManage && node.matchesNextMonth && (
                            <button
                              type="button"
                              className="filter-button"
                              disabled={isSaving}
                              onClick={() =>
                                void saveReconciliation(node.yearMonth, {
                                  status: 'done',
                                  expectedOpening: moneyInputValue(
                                    node.expectedOpeningMinorUnits,
                                    currency,
                                  ),
                                  expectedClosing: moneyInputValue(
                                    node.expectedClosingMinorUnits,
                                    currency,
                                  ),
                                  anchorDateTime: node.anchorDateTime ?? '',
                                  notes: node.notes || 'Confirmed no activity',
                                })
                              }
                            >
                              <DashboardIcon name="check" size={14} />
                              Confirm no activity
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Smooth Expandable Reconciliation Drawer */}
                    <div className={`timeline-drawer ${isExpanded ? 'is-open' : ''}`}>
                      <div className="timeline-drawer-inner">
                        {isExpanded && canManage && (
                          <form
                            className="finance-form timeline-reconcile-form"
                            onSubmit={(e) => handleMonthFormSubmit(e, node.yearMonth)}
                          >
                            <div className="form-field">
                              <span>Start date &amp; time (optional)</span>
                              <DateTimePicker
                                key={`anchor-${node.yearMonth}-${node.anchorDateTime ?? ''}`}
                                mode="datetime"
                                name="anchorDateTime"
                                defaultValue={node.anchorDateTime || `${node.yearMonth}-01T00:00`}
                                maxDate={localTodayDate()}
                                placeholder="Select start date & time"
                                ariaLabel="Start date and time"
                              />
                            </div>
                            <label className="form-field">
                              <span>Known start balance ({currency})</span>
                              <input
                                name="expectedOpening"
                                inputMode="decimal"
                                pattern="-?[0-9]+(\.[0-9]{1,4})?"
                                defaultValue={moneyInputValue(
                                  node.expectedOpeningMinorUnits,
                                  currency,
                                )}
                                placeholder="Leave blank to chain automatically"
                              />
                            </label>
                            <label className="form-field">
                              <span>Known end / statement balance ({currency})</span>
                              <input
                                name="expectedClosing"
                                inputMode="decimal"
                                pattern="-?[0-9]+(\.[0-9]{1,4})?"
                                defaultValue={moneyInputValue(
                                  node.expectedClosingMinorUnits,
                                  currency,
                                )}
                                placeholder="e.g. statement closing balance"
                              />
                            </label>
                            <label className="form-field">
                              <span>Reconciliation note</span>
                              <input
                                name="notes"
                                maxLength={500}
                                defaultValue={node.notes}
                                placeholder="e.g. Checked against bank PDF"
                              />
                            </label>
                            <div className="form-actions">
                              <span>
                                Balances and gaps recalculate live across every month when saved.
                              </span>
                              <div className="entity-actions">
                                <button
                                  className="filter-button"
                                  type="submit"
                                  value="open"
                                  disabled={isSaving}
                                >
                                  {node.status === 'done' ? 'Reopen month' : 'Save as open'}
                                </button>
                                <button
                                  className="primary-button"
                                  type="submit"
                                  value="done"
                                  disabled={isSaving}
                                >
                                  Mark month done
                                </button>
                              </div>
                            </div>
                          </form>
                        )}
                      </div>
                    </div>
                  </article>
                </li>
              );
            })}

            {/* Load Earlier Months or No Data Before Earliest Month End-Cap */}
            {timeline.hasMore ? (
              <li className="timeline-item origin">
                <span className="timeline-node-marker origin" aria-hidden="true">
                  <DashboardIcon name="history" size={12} />
                </span>
                <div className="timeline-origin-block">
                  <div className="timeline-block-head">
                    <span className="timeline-block-icon origin">
                      <DashboardIcon name="history" size={16} />
                    </span>
                    <div>
                      <strong>
                        Showing {timeline.months.length} of {timeline.summary.totalMonths} months
                      </strong>
                      <p>Load earlier months on demand to keep the timeline fast and responsive.</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="filter-button"
                    disabled={isLoadingMore}
                    onClick={() => void loadEarlierMonths()}
                  >
                    {isLoadingMore ? 'Loading earlier months…' : 'Load earlier months'}
                  </button>
                </div>
              </li>
            ) : (
              <li className="timeline-item origin">
                <span className="timeline-node-marker origin" aria-hidden="true">
                  <DashboardIcon name="history" size={12} />
                </span>
                <div className="timeline-origin-block">
                  <div className="timeline-block-head">
                    <span className="timeline-block-icon origin">
                      <DashboardIcon name="history" size={16} />
                    </span>
                    <div>
                      <strong>No data before {timeline.earliestLabel}</strong>
                      <p>
                        {timeline.earliestLabel} is the earliest tracked period for{' '}
                        {timeline.account.name}. Earlier months are not loaded yet.
                      </p>
                    </div>
                  </div>
                  {canManage && (
                    <button type="button" className="filter-button" onClick={openBackfillEarlier}>
                      <DashboardIcon name="plus" size={14} />
                      Backfill earlier month
                    </button>
                  )}
                </div>
              </li>
            )}
          </ol>
        </div>
      )}

      <TransactionQuickViewModal
        transactionId={quickViewTxId}
        onClose={() => setQuickViewTxId(null)}
      />

      <StatementViewerModal
        statement={activeStatement}
        canManage={canManage}
        onClose={() => setActiveStatement(null)}
        onDelete={deleteStatement}
      />

      <FormDiscardDialog
        open={timelineMonthDraft.confirmOpen}
        onConfirm={timelineMonthDraft.confirmDiscard}
        onCancel={timelineMonthDraft.cancelDiscard}
      />

      <ScrollToTopButton />
    </div>
  );
}
