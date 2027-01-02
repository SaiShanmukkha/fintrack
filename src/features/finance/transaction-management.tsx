'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { DashboardIcon } from '@/components/dashboard-icon';
import { ScrollToTopButton } from '@/components/scroll-to-top-button';
import { useCanManageFinance } from '@/components/auth-controls';
import { TransactionQuickViewModal } from '@/components/transaction-quick-view-modal';
import { useToast } from '@/components/toast-provider';
import { formatMoney } from '@/lib/format-money';
import { markdownPlainPreview } from '@/lib/markdown';
import { TransactionEntryForm } from './transaction-entry-form';
import {
  paymentMethodLabels,
  paymentMethods,
  transactionFlags,
  type AccountRecord,
  type CategoryRecord,
  type CsvImportResult,
  type PaycheckTemplateRecord,
  type SuggestionsPayload,
  type TransactionFlag,
  type TransactionRecord,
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

type FilterDraft = {
  query: string;
  type: string;
  accountId: string;
  merchantId: string;
  flag: string;
  paymentMethod: string;
  from: string;
  to: string;
};
type ParsedCsvRow = {
  transactionDate: string;
  transactionTime: string;
  description: string;
  amount: string;
  type: 'income' | 'expense';
  merchantName: string;
  categoryName: string;
  flag: TransactionFlag | '';
  tags: string[];
  notes: string;
};

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function normalizeCsvDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const slash = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (slash) {
    const month = slash[1].padStart(2, '0');
    const day = slash[2].padStart(2, '0');
    const year = slash[3].length === 2 ? `20${slash[3]}` : slash[3];
    return `${year}-${month}-${day}`;
  }
  return null;
}

function parseBankCsv(text: string): ParsedCsvRow[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];
  const header = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
  const dateIdx = header.findIndex((h) => h.includes('date'));
  const timeIdx = header.findIndex((h) => h === 'time' || h.includes('time'));
  const descIdx = header.findIndex(
    (h) => h.includes('desc') || h.includes('payee') || h.includes('name') || h.includes('memo'),
  );
  const amtIdx = header.findIndex((h) => h.includes('amount') || h.includes('value'));
  const typeIdx = header.findIndex((h) => h === 'type');
  const merchantIdx = header.findIndex((h) => h.includes('merchant') || h.includes('store'));
  const categoryIdx = header.findIndex((h) => h.includes('category'));
  const flagIdx = header.findIndex((h) => h === 'flag' || h === 'mark');
  const tagsIdx = header.findIndex((h) => h === 'tags' || h === 'tag');
  const notesIdx = header.findIndex((h) => h.includes('note'));
  if (dateIdx < 0 || descIdx < 0 || amtIdx < 0) return [];

  const rows: ParsedCsvRow[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cells = parseCsvLine(lines[i]);
    const rawDateCell = (cells[dateIdx] ?? '').trim();
    const dtParts = rawDateCell.match(/^(\S+)[T ](\d{2}:\d{2})(?::\d{2})?/);
    const date = normalizeCsvDate(dtParts ? dtParts[1] : rawDateCell);
    const rawTimeCell = timeIdx >= 0 ? (cells[timeIdx] ?? '').trim() : '';
    const timeMatch = (rawTimeCell || dtParts?.[2] || '').match(/^(\d{2}:\d{2})/);
    const transactionTime = timeMatch ? timeMatch[1] : '';
    const description = (cells[descIdx] ?? '').slice(0, 120);
    const rawAmount = (cells[amtIdx] ?? '').replace(/[$,\s]/g, '');
    const num = Number(rawAmount);
    if (!date || !description || !Number.isFinite(num) || num === 0) continue;
    const explicitType = typeIdx >= 0 ? (cells[typeIdx] ?? '').toLowerCase() : '';
    const type: 'income' | 'expense' =
      explicitType === 'income' || explicitType === 'credit'
        ? 'income'
        : explicitType === 'expense' || explicitType === 'debit'
          ? 'expense'
          : num > 0
            ? 'income'
            : 'expense';
    const rawFlag = flagIdx >= 0 ? (cells[flagIdx] ?? '').toLowerCase().trim() : '';
    const flag: TransactionFlag | '' = transactionFlags.includes(rawFlag as TransactionFlag)
      ? (rawFlag as TransactionFlag)
      : '';
    const rawTags = tagsIdx >= 0 ? (cells[tagsIdx] ?? '') : '';
    const tags = rawTags
      .split(/[;|]/)
      .map((t) => t.trim().replace(/^#+/, '').slice(0, 32))
      .filter(Boolean)
      .slice(0, 10);
    rows.push({
      transactionDate: date,
      transactionTime,
      description,
      amount: Math.abs(num).toFixed(2),
      type,
      merchantName: merchantIdx >= 0 ? (cells[merchantIdx] ?? '').slice(0, 80) : '',
      categoryName: categoryIdx >= 0 ? (cells[categoryIdx] ?? '').trim() : '',
      flag,
      tags,
      notes: notesIdx >= 0 ? (cells[notesIdx] ?? '').slice(0, 4000) : '',
    });
  }
  return rows;
}

const emptySuggestions: SuggestionsPayload = {
  institutions: [],
  merchants: [],
  deductions: [],
  descriptions: [],
  tags: [],
};

function localDateString(date: Date): string {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}

const emptyFilters: FilterDraft = {
  query: '',
  type: '',
  accountId: '',
  merchantId: '',
  flag: '',
  paymentMethod: '',
  from: '',
  to: '',
};

function initialFiltersFromUrl(): FilterDraft {
  if (typeof window === 'undefined') return emptyFilters;
  const params = new URLSearchParams(window.location.search);
  const merchantParam = params.get('merchantId');
  const accountParam = params.get('accountId');
  const fromParam = params.get('from');
  const toParam = params.get('to');
  return {
    ...emptyFilters,
    accountId: accountParam && /^[a-f\d]{24}$/i.test(accountParam) ? accountParam : '',
    merchantId: merchantParam && /^[a-f\d]{24}$/i.test(merchantParam) ? merchantParam : '',
    from: fromParam && /^\d{4}-\d{2}-\d{2}$/.test(fromParam) ? fromParam : '',
    to: toParam && /^\d{4}-\d{2}-\d{2}$/.test(toParam) ? toParam : '',
  };
}

function initialEntryPrefillFromUrl(): { openForm: boolean; accountId: string } {
  if (typeof window === 'undefined') return { openForm: false, accountId: '' };
  const params = new URLSearchParams(window.location.search);
  const openForm = params.get('new') === '1';
  const rawAccountId = params.get('prefillAccountId') ?? params.get('accountId');
  const accountId = rawAccountId && /^[a-f\d]{24}$/i.test(rawAccountId) ? rawAccountId : '';
  return { openForm, accountId };
}

function defaultDateForFilters(filters: FilterDraft): string {
  const todayStr = localDateString(new Date());
  if (filters.from && (todayStr < filters.from || (filters.to && todayStr > filters.to))) {
    return filters.from;
  }
  return todayStr;
}

export function TransactionManagement() {
  const router = useRouter();
  const canManage = useCanManageFinance();
  const toast = useToast();
  const [accounts, setAccounts] = useState<AccountRecord[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [receiptStorageConfigured, setReceiptStorageConfigured] = useState(false);
  const [total, setTotal] = useState(0);
  const [voidedCount, setVoidedCount] = useState(0);
  const [showVoided, setShowVoided] = useState(false);
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [initialPrefill] = useState(initialEntryPrefillFromUrl);
  const initialPrefillRef = useRef(initialPrefill);
  const [showForm, setShowForm] = useState(initialPrefill.openForm);
  const [refundTarget, setRefundTarget] = useState<TransactionRecord | null>(null);
  const [paycheckTemplates, setPaycheckTemplates] = useState<PaycheckTemplateRecord[]>([]);
  const [showCsvImport, setShowCsvImport] = useState(false);
  const [csvRows, setCsvRows] = useState<ParsedCsvRow[]>([]);
  const [csvAccountId, setCsvAccountId] = useState('');
  const [csvExpenseCategoryId, setCsvExpenseCategoryId] = useState('');
  const [csvIncomeCategoryId, setCsvIncomeCategoryId] = useState('');
  const [isImportingCsv, setIsImportingCsv] = useState(false);
  const [suggestions, setSuggestions] = useState<SuggestionsPayload>(emptySuggestions);
  const [draftFilters, setDraftFilters] = useState<FilterDraft>(initialFiltersFromUrl);
  const [activeFilters, setActiveFilters] = useState<FilterDraft>(initialFiltersFromUrl);
  const initialFiltersRef = useRef(activeFilters);
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const [quickViewTxId, setQuickViewTxId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const activeAccounts = useMemo(() => accounts.filter((account) => !account.archived), [accounts]);
  const activeFilterCount = [
    activeFilters.type,
    activeFilters.accountId,
    activeFilters.merchantId,
    activeFilters.flag,
    activeFilters.paymentMethod,
    activeFilters.from,
    activeFilters.to,
  ].filter(Boolean).length;
  const hasDraftFilters = Boolean(
    draftFilters.query.trim() ||
    draftFilters.type ||
    draftFilters.accountId ||
    draftFilters.merchantId ||
    draftFilters.flag ||
    draftFilters.paymentMethod ||
    draftFilters.from ||
    draftFilters.to,
  );
  const hasActiveFilters = Boolean(activeFilters.query.trim() || activeFilterCount > 0);

  const loadTransactions = useCallback(
    async (requestedPage = 1, append = false) => {
      if (append) {
        setIsLoadingMore(true);
      }
      const params = new URLSearchParams({
        page: String(requestedPage),
        includeVoided: String(showVoided),
      });
      if (activeFilters.query.trim()) params.set('q', activeFilters.query.trim());
      if (activeFilters.type) params.set('type', activeFilters.type);
      if (activeFilters.accountId) params.set('accountId', activeFilters.accountId);
      if (activeFilters.merchantId) params.set('merchantId', activeFilters.merchantId);
      if (activeFilters.flag) params.set('flag', activeFilters.flag);
      if (activeFilters.paymentMethod) params.set('paymentMethod', activeFilters.paymentMethod);
      if (activeFilters.from) params.set('from', activeFilters.from);
      if (activeFilters.to) params.set('to', activeFilters.to);
      try {
        const response = await fetch(`/api/transactions?${params.toString()}`, {
          cache: 'no-store',
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? 'Could not load transactions.');
        const incoming = body.transactions as TransactionRecord[];
        setTransactions((current) => {
          if (!append) return incoming;
          const seen = new Set(current.map((item) => item.id));
          return [...current, ...incoming.filter((item) => !seen.has(item.id))];
        });
        setPage(requestedPage);
        setTotal(body.total as number);
        setVoidedCount(Number(body.voidedCount ?? 0));
        setReceiptStorageConfigured(Boolean(body.receiptStorageConfigured));
        setError('');
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : 'Could not load transactions.');
      } finally {
        setIsLoading(false);
        setIsLoadingMore(false);
      }
    },
    [activeFilters, showVoided],
  );

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.search) {
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, []);

  useEffect(() => {
    // The request resolves after rendering and populates the transaction history.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadTransactions(1, false);
  }, [loadTransactions]);

  useEffect(() => {
    let cancelled = false;
    async function loadReferenceData() {
      try {
        const [accountResponse, categoryResponse, suggestionsResponse, templateResponse] =
          await Promise.all([
            fetch('/api/accounts', { cache: 'no-store' }),
            fetch('/api/categories', { cache: 'no-store' }),
            fetch('/api/suggestions', { cache: 'no-store' }),
            fetch('/api/paycheck-templates', { cache: 'no-store' }),
          ]);
        const [accountBody, categoryBody, suggestionsBody, templateBody] = await Promise.all([
          accountResponse.json(),
          categoryResponse.json(),
          suggestionsResponse.ok ? suggestionsResponse.json() : Promise.resolve(emptySuggestions),
          templateResponse.ok ? templateResponse.json() : Promise.resolve({ templates: [] }),
        ]);
        if (!accountResponse.ok) throw new Error(accountBody.error ?? 'Could not load accounts.');
        if (!categoryResponse.ok)
          throw new Error(categoryBody.error ?? 'Could not load categories.');
        if (cancelled) return;
        const loadedAccounts = accountBody.accounts as AccountRecord[];
        const loadedCategories = categoryBody.categories as CategoryRecord[];
        setAccounts(loadedAccounts);
        setCategories(loadedCategories);
        setSuggestions(suggestionsBody as SuggestionsPayload);
        setPaycheckTemplates((templateBody.templates ?? []) as PaycheckTemplateRecord[]);
        const firstActiveAccountId = loadedAccounts.find((account) => !account.archived)?.id ?? '';
        const firstExpenseCatId =
          loadedCategories.find((category) => !category.archived && category.type === 'expense')
            ?.id ?? '';
        const firstIncomeCatId =
          loadedCategories.find((category) => !category.archived && category.type === 'income')
            ?.id ?? '';
        const initFilters = initialFiltersRef.current;
        const requestedAccountId = initialPrefillRef.current.accountId || initFilters.accountId;
        const preferredAccount = requestedAccountId
          ? loadedAccounts.find((account) => account.id === requestedAccountId && !account.archived)
          : undefined;
        const preferredAccountId = preferredAccount?.id ?? firstActiveAccountId;
        setCsvAccountId(preferredAccountId);
        setCsvExpenseCategoryId(firstExpenseCatId);
        setCsvIncomeCategoryId(firstIncomeCatId);
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : 'Could not load form options.');
        }
      }
    }
    void loadReferenceData();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleCsvFileChange(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    const parsed = parseBankCsv(text);
    if (parsed.length === 0) {
      toast.error(
        'No valid rows found. Ensure your CSV has Date, Description, and Amount columns.',
      );
      return;
    }
    setCsvRows(parsed);
  }

  async function downloadImportAsset(mode: 'import-template' | 'import-guide') {
    try {
      const response = await fetch('/api/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error ?? 'Could not download file.');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download =
        mode === 'import-template'
          ? 'fintrack-import-template.csv'
          : 'fintrack-csv-import-guide.md';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (downloadError) {
      const message =
        downloadError instanceof Error ? downloadError.message : 'Could not download file.';
      toast.error(message);
    }
  }

  async function handleExportCsv() {
    try {
      const response = await fetch('/api/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'transactions',
          filters: {
            q: activeFilters.query.trim(),
            type: activeFilters.type,
            accountId: activeFilters.accountId,
            merchantId: activeFilters.merchantId,
            flag: activeFilters.flag,
            paymentMethod: activeFilters.paymentMethod,
            from: activeFilters.from,
            to: activeFilters.to,
            includeVoided: String(showVoided),
          },
        }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error ?? 'Could not export transactions.');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `fintrack-transactions-${localDateString(new Date())}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (exportError) {
      const message =
        exportError instanceof Error ? exportError.message : 'Could not export transactions.';
      toast.error(message);
    }
  }

  async function runCsvImport() {
    if (!csvAccountId || csvRows.length === 0) return;
    setIsImportingCsv(true);
    setError('');
    try {
      const rows = csvRows.map((row) => {
        const matchedCategory = row.categoryName
          ? categories.find(
              (c) =>
                !c.archived &&
                c.type === row.type &&
                c.name.toLowerCase() === row.categoryName.toLowerCase(),
            )
          : undefined;
        return {
          type: row.type,
          accountId: csvAccountId,
          categoryId:
            matchedCategory?.id ??
            (row.type === 'income' ? csvIncomeCategoryId : csvExpenseCategoryId),
          ...(row.merchantName ? { merchantName: row.merchantName } : {}),
          amount: row.amount,
          description: row.description,
          ...(row.notes ? { notes: row.notes } : {}),
          ...(row.flag ? { flag: row.flag } : {}),
          ...(row.tags.length > 0 ? { tags: row.tags } : {}),
          transactionDate: row.transactionDate,
          ...(row.transactionTime ? { transactionTime: row.transactionTime } : {}),
        };
      });
      const response = await fetch('/api/transactions/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows }),
      });
      const body = (await response.json()) as CsvImportResult & { error?: string };
      if (!response.ok) throw new Error(body.error ?? 'CSV import failed.');
      const summary = `Imported ${body.imported} transactions${
        body.skippedDuplicates > 0 ? ` (${body.skippedDuplicates} duplicates skipped)` : ''
      }${body.errors.length > 0 ? ` · ${body.errors.length} failed` : ''}.`;
      setSuccess(summary);
      toast.success(summary);
      setCsvRows([]);
      setShowCsvImport(false);
      setPage(1);
      const [accountResponse, suggestionsResponse] = await Promise.all([
        fetch('/api/accounts', { cache: 'no-store' }),
        fetch('/api/suggestions', { cache: 'no-store' }),
        loadTransactions(1),
      ]);
      if (accountResponse.ok) {
        const accountBody = await accountResponse.json();
        setAccounts(accountBody.accounts as AccountRecord[]);
      }
      if (suggestionsResponse.ok) {
        setSuggestions((await suggestionsResponse.json()) as SuggestionsPayload);
      }
      router.refresh();
    } catch (importError) {
      const message = importError instanceof Error ? importError.message : 'CSV import failed.';
      setError(message);
      toast.error(message);
    } finally {
      setIsImportingCsv(false);
    }
  }

  async function handleTransactionSaved(message: string) {
    setSuccess(message);
    setShowForm(false);
    setRefundTarget(null);
    setPage(1);
    const [accountResponse, suggestionsResponse] = await Promise.all([
      fetch('/api/accounts', { cache: 'no-store' }),
      fetch('/api/suggestions', { cache: 'no-store' }),
      loadTransactions(1),
    ]);
    const accountBody = await accountResponse.json();
    if (accountResponse.ok) setAccounts(accountBody.accounts as AccountRecord[]);
    if (suggestionsResponse.ok) {
      setSuggestions((await suggestionsResponse.json()) as SuggestionsPayload);
    }
    router.refresh();
  }

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setActiveFilters({ ...draftFilters });
    setFiltersExpanded(false);
  }

  function clearFilters() {
    setPage(1);
    setDraftFilters(emptyFilters);
    setActiveFilters(emptyFilters);
  }

  function startRefund(transaction: TransactionRecord) {
    setRefundTarget(transaction);
    setShowCsvImport(false);
    setShowForm(true);
    setError('');
    setSuccess('');
  }

  const remainingCount = Math.max(0, total - transactions.length);
  const preferredDefaultAccountId = activeFilters.accountId || initialPrefill.accountId || '';

  return (
    <div className="management-page transaction-page">
      <div className="management-heading">
        <div>
          <p className="eyebrow">YOUR MONEY, IN CONTEXT</p>
          <h1>Transactions</h1>
          <p className="heading-subtitle">
            Record the movement of money and keep each account balance up to date.
          </p>
        </div>
        <div className="account-view-controls">
          <button className="filter-button" type="button" onClick={() => void handleExportCsv()}>
            <DashboardIcon name="download" size={14} />
            Export CSV
          </button>
          {canManage && (
            <button
              className="filter-button"
              type="button"
              onClick={() => {
                setShowCsvImport((open) => !open);
                setShowForm(false);
                setError('');
              }}
            >
              <DashboardIcon name="upload" size={14} />
              {showCsvImport ? 'Close import' : 'Import CSV'}
            </button>
          )}
          {canManage && (
            <button
              className="primary-button"
              type="button"
              onClick={() => {
                if (showForm) {
                  setShowForm(false);
                  setRefundTarget(null);
                } else {
                  setShowCsvImport(false);
                  setRefundTarget(null);
                  setShowForm(true);
                }
                setError('');
              }}
            >
              <DashboardIcon name="plus" size={18} />
              {showForm ? 'Close form' : 'Add transaction'}
            </button>
          )}
        </div>
      </div>

      {canManage && showCsvImport && (
        <section className="panel entry-panel" aria-labelledby="csv-import-title">
          <div className="panel-heading">
            <div>
              <h2 id="csv-import-title">Import CSV bank statement</h2>
              <p>
                Backfill past months quickly. Columns: Date, Type, Description, Amount, Merchant,
                Category, Flag, Tags, Notes — exact duplicates are skipped automatically.
              </p>
            </div>
            <div className="entity-actions">
              <button
                type="button"
                className="filter-button"
                onClick={() => void downloadImportAsset('import-template')}
              >
                <DashboardIcon name="download" size={14} />
                Empty CSV template
              </button>
              <button
                type="button"
                className="filter-button"
                onClick={() => void downloadImportAsset('import-guide')}
              >
                <DashboardIcon name="file" size={14} />
                AI / CSV guide (.md)
              </button>
            </div>
          </div>
          <div className="finance-form">
            <label className="form-field">
              <span>Account *</span>
              <select value={csvAccountId} onChange={(e) => setCsvAccountId(e.target.value)}>
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} · {a.currency}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-field">
              <span>Default expense category *</span>
              <select
                value={csvExpenseCategoryId}
                onChange={(e) => setCsvExpenseCategoryId(e.target.value)}
              >
                {categories
                  .filter((c) => !c.archived && c.type === 'expense')
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="form-field">
              <span>Default income category *</span>
              <select
                value={csvIncomeCategoryId}
                onChange={(e) => setCsvIncomeCategoryId(e.target.value)}
              >
                {categories
                  .filter((c) => !c.archived && c.type === 'income')
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="form-field">
              <span>CSV file *</span>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => void handleCsvFileChange(e.target.files?.[0])}
              />
            </label>
            {csvRows.length > 0 && (
              <div className="form-field form-field-full">
                <span>Preview ({csvRows.length} rows ready)</span>
                <table className="csv-preview-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Type</th>
                      <th>Description</th>
                      <th>Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {csvRows.slice(0, 5).map((r, i) => (
                      <tr key={`${r.transactionDate}-${r.description}-${i}`}>
                        <td>{r.transactionDate}</td>
                        <td>{r.type}</td>
                        <td>{r.description}</td>
                        <td>{r.amount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="form-actions">
              <span>Negative amounts import as expenses; positive amounts import as income.</span>
              <button
                type="button"
                className="primary-button"
                disabled={isImportingCsv || csvRows.length === 0 || !csvAccountId}
                onClick={() => void runCsvImport()}
              >
                {isImportingCsv ? 'Importing…' : `Import ${csvRows.length} rows`}
              </button>
            </div>
          </div>
        </section>
      )}

      <div className="management-note">
        <span className="sample-dot" /> Income, expenses, refunds, and same-currency transfers are
        private to your signed-in profile.
      </div>

      {error && (
        <p className="form-alert error-alert" role="alert">
          {error}
        </p>
      )}
      {success && (
        <p className="form-alert success-alert" role="status">
          {success}
        </p>
      )}

      {canManage && showForm && (
        <section className="panel entry-panel transaction-entry-panel">
          <TransactionEntryForm
            key={refundTarget?.id ?? 'new-tx-inline'}
            accounts={accounts}
            categories={categories}
            suggestions={suggestions}
            paycheckTemplates={paycheckTemplates}
            receiptStorageConfigured={receiptStorageConfigured}
            defaultAccountId={preferredDefaultAccountId}
            defaultDate={defaultDateForFilters(activeFilters)}
            refundTarget={refundTarget}
            draftKey="transaction"
            onTemplatesChange={setPaycheckTemplates}
            onSaved={handleTransactionSaved}
            onCancel={() => {
              setShowForm(false);
              setRefundTarget(null);
              setError('');
            }}
          />
        </section>
      )}

      <section className="transaction-overview">
        <div className="section-title-row">
          <div>
            <h2>
              Ledger <span className="count-pill">{total}</span>
            </h2>
            <p>Newest entries first. Use filters to find a specific item.</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={showVoided}
            className={`timeline-archived-toggle ${showVoided ? 'is-on' : ''}`}
            onClick={() => {
              setPage(1);
              setShowVoided((current) => !current);
            }}
          >
            <span className="timeline-archived-switch" aria-hidden="true">
              <span className="timeline-archived-thumb" />
            </span>
            <span>{showVoided ? 'Showing voided' : 'Show voided'}</span>
            {voidedCount > 0 && (
              <span className="timeline-archived-bubble" aria-label={`${voidedCount} voided`}>
                {voidedCount}
              </span>
            )}
          </button>
        </div>
        <form className="transaction-filters panel" onSubmit={applyFilters}>
          <div className="transaction-filter-toolbar">
            <label className="transaction-search-field">
              <DashboardIcon name="search" size={16} />
              <input
                value={draftFilters.query}
                onChange={(event) =>
                  setDraftFilters({ ...draftFilters, query: event.target.value })
                }
                maxLength={80}
                placeholder="Search descriptions and notes"
                aria-label="Search transactions"
              />
            </label>
            <button
              className={`transaction-filter-toggle ${filtersExpanded || activeFilterCount > 0 ? 'is-active' : ''}`}
              type="button"
              aria-expanded={filtersExpanded}
              aria-controls="transaction-advanced-filters"
              onClick={() => setFiltersExpanded((expanded) => !expanded)}
            >
              <DashboardIcon name="sliders" size={15} />
              <span>Filters</span>
              {activeFilterCount > 0 && (
                <span className="transaction-filter-count">{activeFilterCount}</span>
              )}
              <DashboardIcon name="chevron-down" size={14} className="transaction-filter-chevron" />
            </button>
            <button className="primary-button transaction-search-submit" type="submit">
              Search
            </button>
          </div>
          <div
            className="transaction-advanced-filters"
            id="transaction-advanced-filters"
            hidden={!filtersExpanded}
          >
            <label className="transaction-filter-group">
              <span className="transaction-filter-label">Type</span>
              <span className="transaction-filter-field">
                <select
                  aria-label="Filter by transaction type"
                  value={draftFilters.type}
                  onChange={(event) =>
                    setDraftFilters({ ...draftFilters, type: event.target.value })
                  }
                >
                  <option value="">All types</option>
                  <option value="income">Income</option>
                  <option value="expense">Expenses</option>
                  <option value="transfer">Transfers</option>
                  <option value="refund">Refunds</option>
                  <option value="loan-payment">Loan payments</option>
                </select>
              </span>
            </label>
            <label className="transaction-filter-group">
              <span className="transaction-filter-label">Account</span>
              <span className="transaction-filter-field">
                <select
                  aria-label="Filter by account"
                  value={draftFilters.accountId}
                  onChange={(event) =>
                    setDraftFilters({ ...draftFilters, accountId: event.target.value })
                  }
                >
                  <option value="">All accounts</option>
                  {activeAccounts.map((account) => (
                    <option value={account.id} key={account.id}>
                      {account.name}
                    </option>
                  ))}
                </select>
              </span>
            </label>
            <label className="transaction-filter-group">
              <span className="transaction-filter-label">Flag</span>
              <span className="transaction-filter-field">
                <select
                  aria-label="Filter by flag"
                  value={draftFilters.flag}
                  onChange={(event) =>
                    setDraftFilters({ ...draftFilters, flag: event.target.value })
                  }
                >
                  <option value="">All flags</option>
                  {transactionFlags.map((flag) => (
                    <option value={flag} key={flag}>
                      {flagLabels[flag]}
                    </option>
                  ))}
                </select>
              </span>
            </label>
            <label className="transaction-filter-group">
              <span className="transaction-filter-label">Payment method</span>
              <span className="transaction-filter-field">
                <select
                  aria-label="Filter by payment method"
                  value={draftFilters.paymentMethod}
                  onChange={(event) =>
                    setDraftFilters({ ...draftFilters, paymentMethod: event.target.value })
                  }
                >
                  <option value="">All methods</option>
                  {paymentMethods.map((method) => (
                    <option value={method} key={method}>
                      {paymentMethodLabels[method]}
                    </option>
                  ))}
                </select>
              </span>
            </label>
            <label className="transaction-filter-group">
              <span className="transaction-filter-label">From date</span>
              <span className="transaction-filter-field date-filter-field">
                <input
                  type="date"
                  aria-label="From date"
                  value={draftFilters.from}
                  onChange={(event) =>
                    setDraftFilters({ ...draftFilters, from: event.target.value })
                  }
                />
              </span>
            </label>
            <label className="transaction-filter-group">
              <span className="transaction-filter-label">To date</span>
              <span className="transaction-filter-field date-filter-field">
                <input
                  type="date"
                  aria-label="To date"
                  value={draftFilters.to}
                  onChange={(event) => setDraftFilters({ ...draftFilters, to: event.target.value })}
                />
              </span>
            </label>
            {(hasDraftFilters || hasActiveFilters) && (
              <div className="transaction-filter-footer">
                <button className="transaction-filter-clear" type="button" onClick={clearFilters}>
                  Clear filters
                </button>
              </div>
            )}
          </div>
        </form>

        {isLoading ? (
          <div className="empty-state panel">
            <span className="loading-orbit" />
            <strong>Loading your ledger</strong>
            <p>Getting your latest activity...</p>
          </div>
        ) : transactions.length === 0 ? (
          <div className="empty-state panel transaction-empty-state">
            <span className="empty-icon">
              <DashboardIcon name="activity" size={22} />
            </span>
            <strong>
              {total === 0 && voidedCount > 0 && !showVoided
                ? 'Only voided transactions in this view'
                : total === 0
                  ? 'Your ledger starts here'
                  : 'No transactions match those filters'}
            </strong>
            <p>
              {total === 0 && voidedCount > 0 && !showVoided
                ? `${voidedCount} voided ${voidedCount === 1 ? 'entry is' : 'entries are'} currently hidden.`
                : total === 0
                  ? 'Add your first income, expense, or transfer to see account balances update.'
                  : 'Try changing the search, account, type, or date range.'}
            </p>
            {total === 0 && voidedCount > 0 && !showVoided ? (
              <button
                className="text-link"
                type="button"
                onClick={() => {
                  setPage(1);
                  setShowVoided(true);
                }}
              >
                Show voided transactions
              </button>
            ) : total === 0 && activeAccounts.length === 0 ? (
              <Link className="text-link" href="/accounts">
                Add an account
              </Link>
            ) : total === 0 ? (
              <button className="text-link" type="button" onClick={() => setShowForm(true)}>
                Add your first transaction
              </button>
            ) : null}
          </div>
        ) : (
          <div className="transaction-ledger panel" aria-label="Transactions">
            {transactions.map((transaction) => (
              <article
                className={`ledger-row ${transaction.voidedAt ? 'is-voided' : ''}`}
                key={transaction.id}
              >
                <span className={`ledger-type-icon ${transaction.type}`}>
                  <DashboardIcon
                    name={
                      transaction.type === 'income' || transaction.type === 'refund'
                        ? 'arrow-down'
                        : transaction.type === 'transfer'
                          ? 'repeat'
                          : 'arrow-up'
                    }
                    size={17}
                  />
                </span>
                <span className="ledger-primary">
                  <Link className="ledger-title-link" href={`/transactions/${transaction.id}`}>
                    <strong>{transaction.description}</strong>
                  </Link>
                  {transaction.voidedAt && <span className="status-pill danger">Voided</span>}
                  {transaction.paymentMethod && (
                    <span className="status-pill muted">
                      {paymentMethodLabels[transaction.paymentMethod]}
                    </span>
                  )}
                  {transaction.flag && (
                    <span className={`status-pill ${flagTone(transaction.flag)}`}>
                      {flagLabels[transaction.flag]}
                    </span>
                  )}
                  {transaction.tags.map((tag) => (
                    <span className="status-pill muted" key={tag}>
                      #{tag}
                    </span>
                  ))}
                  {transaction.splits.length > 0 && (
                    <span className="status-pill muted">{transaction.splits.length} splits</span>
                  )}
                  <small>
                    {transaction.type === 'transfer' ? (
                      <>
                        <Link
                          className="ledger-account-link"
                          href={`/accounts/${transaction.accountId}`}
                        >
                          {transaction.accountName}
                        </Link>{' '}
                        to{' '}
                        {transaction.destinationAccountId ? (
                          <Link
                            className="ledger-account-link"
                            href={`/accounts/${transaction.destinationAccountId}`}
                          >
                            {transaction.destinationAccountName}
                          </Link>
                        ) : (
                          transaction.destinationAccountName
                        )}
                      </>
                    ) : transaction.type === 'card-payment' ? (
                      <>
                        <span className="ledger-account-badge">{transaction.accountName}</span>
                        <span className="status-pill">Card payment (cash)</span>
                      </>
                    ) : transaction.type === 'loan-payment' ? (
                      <>
                        {transaction.loanName} |{' '}
                        <Link
                          className="ledger-account-link"
                          href={`/accounts/${transaction.accountId}`}
                        >
                          {transaction.accountName}
                        </Link>
                      </>
                    ) : (
                      <>
                        {transaction.categoryName}
                        {transaction.merchantName ? ` · ${transaction.merchantName}` : ''} |{' '}
                        <Link
                          className="ledger-account-link"
                          href={`/accounts/${transaction.accountId}`}
                        >
                          {transaction.accountName}
                        </Link>
                      </>
                    )}
                    {transaction.receiptCount > 0 && (
                      <span className="ledger-receipt-pill">
                        <DashboardIcon name="paperclip" size={11} />
                        {transaction.receiptCount}
                      </span>
                    )}
                  </small>
                  {transaction.notes && (
                    <small className="ledger-notes">
                      {markdownPlainPreview(transaction.notes, 110)}
                    </small>
                  )}
                  {transaction.type === 'income' && transaction.grossAmountMinorUnits !== null && (
                    <small className="ledger-refund-summary">
                      Gross {formatMoney(transaction.grossAmountMinorUnits, transaction.currency)} ·{' '}
                      {transaction.incomeDeductions.length}{' '}
                      {transaction.incomeDeductions.length === 1 ? 'deduction' : 'deductions'}
                    </small>
                  )}
                  {transaction.type === 'loan-payment' && (
                    <small className="ledger-refund-summary">
                      Principal {formatMoney(transaction.principalMinorUnits, transaction.currency)}{' '}
                      / Interest {formatMoney(transaction.interestMinorUnits, transaction.currency)}
                    </small>
                  )}
                  {transaction.type === 'expense' && transaction.refundedMinorUnits > 0 && (
                    <small className="ledger-refund-summary">
                      Refunded {formatMoney(transaction.refundedMinorUnits, transaction.currency)} ·{' '}
                      {formatMoney(
                        transaction.amountMinorUnits - transaction.refundedMinorUnits,
                        transaction.currency,
                      )}{' '}
                      remaining
                    </small>
                  )}
                  {transaction.type === 'expense' &&
                    !transaction.voidedAt &&
                    canManage &&
                    transaction.refundedMinorUnits < transaction.amountMinorUnits && (
                      <button
                        className="ledger-refund-action"
                        type="button"
                        aria-label={`Record refund for ${transaction.description}`}
                        onClick={() => startRefund(transaction)}
                      >
                        Record refund
                      </button>
                    )}
                  <button
                    className="ledger-refund-action"
                    type="button"
                    aria-label={`Quick view ${transaction.description}`}
                    onClick={() => setQuickViewTxId(transaction.id)}
                  >
                    Quick view
                  </button>
                </span>
                <time className="ledger-date" dateTime={transaction.transactionDate}>
                  {new Intl.DateTimeFormat('en-US', {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                    timeZone: 'UTC',
                  }).format(new Date(`${transaction.transactionDate}T00:00:00Z`))}
                  {transaction.transactionTime ? ` · ${transaction.transactionTime}` : ''}
                </time>
                <div className="ledger-row-end">
                  <strong className={`ledger-amount ${transaction.type}`}>
                    {transaction.type === 'income' ||
                    transaction.type === 'refund' ||
                    transaction.type === 'card-payment'
                      ? '+'
                      : transaction.type === 'expense' || transaction.type === 'loan-payment'
                        ? '−'
                        : '⇄ '}
                    {formatMoney(transaction.amountMinorUnits, transaction.currency)}
                  </strong>
                  <Link className="ledger-detail-link" href={`/transactions/${transaction.id}`}>
                    Details ›
                  </Link>
                </div>
              </article>
            ))}
          </div>
        )}
        {total > 0 && (
          <div className="transaction-pagination">
            <span>
              Showing {transactions.length} of {total}{' '}
              {total === 1 ? 'transaction' : 'transactions'}
            </span>
            {remainingCount > 0 && (
              <button
                type="button"
                className="filter-button"
                disabled={isLoadingMore}
                onClick={() => void loadTransactions(page + 1, true)}
              >
                {isLoadingMore
                  ? 'Loading more...'
                  : `Load more (${Math.min(25, remainingCount)} of ${remainingCount} remaining)`}
              </button>
            )}
          </div>
        )}
      </section>

      <TransactionQuickViewModal
        transactionId={quickViewTxId}
        onClose={() => setQuickViewTxId(null)}
      />

      <ScrollToTopButton />
    </div>
  );
}
